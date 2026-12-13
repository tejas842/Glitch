import { RUNTIME_CONFIG } from './config.js';
import { createDefaultStorageAdapter } from './storage/storage-adapter.js';
import { ReleaseVerifier } from './crypto/verifier.js';
import { UpdateJournal } from './lifecycle/journal.js';
import { VersionManager } from './lifecycle/version-manager.js';
import { UpdateEngine } from './lifecycle/update-engine.js';
import { GameHost } from './sandbox/game-host.js';

/**
 * GLITCH RUNTIME — Self-Updating, Offline-First Modular Game Runtime.
 * Reads signed `update.json` from https://glitchrunner.vercel.app/update.json
 * and downloads only changed/missing verified files into app-private storage.
 */

export class GlitchRuntime {
  constructor(options = {}) {
    this.config = Object.assign({}, RUNTIME_CONFIG, options.config || {});
    this.gameId = options.gameId || this.config.defaultGameId;
    this.channel = options.channel || this.config.defaultChannel;

    this.storage = options.storage || createDefaultStorageAdapter();
    this.verifier =
      options.verifier ||
      new ReleaseVerifier(
        this.config.trustedPublicKeySpkiBase64,
        options.customEd25519Verify || null
      );
    this.versions = new VersionManager(this.storage, this.gameId);
    this.journal = new UpdateJournal(this.storage, this.gameId);
    this.host = new GameHost();

    this.transport =
      options.transport ||
      createHttpTransport(this.config.releaseBaseUrl, this.config.limits, {
        updateManifestPath: this.config.updateManifestPath || 'update.json',
        betaManifestPath: this.config.betaManifestPath || 'update-beta.json',
      });
    this.packageLoader = options.packageLoader;
    this.onStatus = options.onStatus || (() => {});
    this.isGameplayActive = options.isGameplayActive || (() => false);

    this.updateEngine = new UpdateEngine({
      gameId: this.gameId,
      runtimeVersion: this.config.runtimeVersion,
      channel: this.channel,
      limits: this.config.limits,
      storage: this.storage,
      versionManager: this.versions,
      journal: this.journal,
      verifier: this.verifier,
      transport: this.transport,
      packageTester:
        options.packageTester || ((dir, manifest) => this._testPackageInSandbox(dir, manifest)),
      onStatus: this.onStatus,
    });
  }

  async boot({ checkForUpdates = true, container = null } = {}) {
    await this.versions.ensureLayout();

    const recovery = await this.updateEngine.recoverFromCrashIfNeeded();

    let active = await this.versions.getActiveRecord();
    let hasLocal =
      active.activeVersion && (await this.versions.hasCompleteVersion(active.activeVersion));

    if (!hasLocal) {
      const installRes = await this.updateEngine.runUpdate({ deferActivation: false });
      if (installRes.status !== 'ACTIVATED') {
        return {
          ok: false,
          phase: 'FIRST_INSTALL',
          recovery,
          installResult: installRes,
        };
      }
      active = await this.versions.getActiveRecord();
      hasLocal = true;
    }

    const launchRes = await this._launchActiveWithRollback(container);
    if (!launchRes.ok) {
      return { ok: false, phase: 'LAUNCH', recovery, launchResult: launchRes };
    }

    await this.updateEngine.confirmActivationHealthy();

    let updateResult = null;
    if (checkForUpdates) {
      const defer = Boolean(this.isGameplayActive());
      updateResult = await this.updateEngine.runUpdate({ deferActivation: defer });
      if (updateResult.status === 'ACTIVATED' && !defer) {
        const switchRes = await this._launchActiveWithRollback(container);
        if (switchRes.ok) {
          await this.updateEngine.confirmActivationHealthy();
          return {
            ok: true,
            version: switchRes.version,
            recovery,
            updateResult,
          };
        }
      }
    }

    return {
      ok: true,
      version: launchRes.version,
      recovery,
      updateResult,
    };
  }

  async applyDeferredUpdate(container = null) {
    const res = await this._launchActiveWithRollback(container);
    if (res.ok) {
      await this.updateEngine.confirmActivationHealthy();
    }
    return res;
  }

  async _launchActiveWithRollback(container) {
    const active = await this.versions.getActiveRecord();
    const version = active.activeVersion;
    if (!version) {
      return { ok: false, reason: 'No active game version installed' };
    }

    try {
      const manifest = await this.versions.getInstalledManifest(version);
      const pkgDir = this.versions.versionPath(version);
      const gameModule = await this.packageLoader(pkgDir, manifest, this.storage);

      const scopedContext = Object.freeze({
        container,
        version,
        runtimeVersion: this.config.runtimeVersion,
        userData: this.versions.createScopedUserDataAPI(),
      });

      const launched = await this.host.launch(gameModule, scopedContext);
      return { ok: true, version: launched.version };
    } catch (err) {
      this.onStatus({
        state: 'RESTORING PREVIOUS VERSION',
        detail: `Launch of ${version} failed: ${err.message}`,
      });
      const rb = await this.versions.rollbackToPrevious(version, err.message);
      await this.journal.markFailed(err.message, rb.restored);

      if (rb.restored && rb.version) {
        const prevManifest = await this.versions.getInstalledManifest(rb.version);
        const prevDir = this.versions.versionPath(rb.version);
        const prevModule = await this.packageLoader(prevDir, prevManifest, this.storage);
        const scopedContext = Object.freeze({
          container,
          version: rb.version,
          runtimeVersion: this.config.runtimeVersion,
          userData: this.versions.createScopedUserDataAPI(),
        });
        const relaunched = await this.host.launch(prevModule, scopedContext);
        return {
          ok: true,
          version: relaunched.version,
          rolledBackFrom: version,
          rollbackReason: err.message,
        };
      }

      return { ok: false, reason: err.message, rolledBack: false };
    }
  }

  async _testPackageInSandbox(stagedDir, manifest) {
    if (typeof this.packageLoader !== 'function') {
      return { ok: true, healthy: true };
    }
    try {
      const mod = await this.packageLoader(stagedDir, manifest, this.storage);
      const contract = this.host.validatePackageContract(mod);
      if (!contract.valid) {
        return {
          ok: false,
          healthy: false,
          reason: 'Missing methods: ' + contract.missing.join(', '),
        };
      }
      await mod.initialize(
        Object.freeze({
          container: null,
          version: manifest.version,
          runtimeVersion: this.config.runtimeVersion,
          userData: this.versions.createScopedUserDataAPI(),
          dryRun: true,
        })
      );
      const health = await mod.healthCheck();
      mod.dispose();
      return { ok: true, healthy: Boolean(health && health.ok) };
    } catch (err) {
      return { ok: false, healthy: false, reason: err.message };
    }
  }
}

export function createHttpTransport(baseUrl, limits, paths = {}) {
  const cleanBase = String(baseUrl || 'https://glitchrunner.vercel.app').replace(/\/+$/, '');
  const stableManifest = paths.updateManifestPath || 'update.json';
  const betaManifest = paths.betaManifestPath || 'update-beta.json';

  const fetchWithTimeout = async (url, noCache = false) => {
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = controller
      ? setTimeout(() => controller.abort(), limits.requestTimeoutMs)
      : null;
    try {
      const opts = {};
      if (controller) opts.signal = controller.signal;
      if (noCache) opts.cache = 'no-store';
      const res = await fetch(url, opts);
      if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
      return res;
    } finally {
      if (timer) clearTimeout(timer);
    }
  };

  return {
    async fetchLatestManifest(gameId, channel) {
      const manifestFile = channel === 'beta' ? betaManifest : stableManifest;
      const url = `${cleanBase}/${manifestFile}?t=${Date.now()}`;
      const res = await fetchWithTimeout(url, true);
      return res.json();
    },

    async fetchFileBytes(gameId, version, relPath, manifest) {
      let url;
      const fileEntry = manifest && manifest.files ? manifest.files[relPath] : null;
      if (fileEntry && typeof fileEntry.url === 'string' && fileEntry.url.indexOf('https://') === 0) {
        url = fileEntry.url;
      } else if (manifest && typeof manifest.base_url === 'string' && manifest.base_url.indexOf('https://') === 0) {
        url = `${manifest.base_url.replace(/\/+$/, '')}/${relPath}`;
      } else {
        url = `${cleanBase}/${relPath}`;
      }
      const res = await fetchWithTimeout(url, false);
      const buf = await res.arrayBuffer();
      return new Uint8Array(buf);
    },
  };
}
