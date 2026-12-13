import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { GlitchRuntime } from '../runtime/runtime.js';
import { generateEd25519Keypair, signManifest } from '../release-server/tools/sign-release.mjs';

/**
 * Real filesystem-backed App-Private Storage Adapter for deterministic testing
 * (mirrors Capacitor Directory.Data semantics with optional simulated quota).
 */
class NodeFsStorageAdapter {
  constructor(rootDir) {
    this.rootDir = rootDir;
    this.platform = 'node-fs-test';
    this.simulatedFreeBytes = 500 * 1024 * 1024;
  }

  _abs(relPath) {
    return path.join(this.rootDir, 'app-data', relPath);
  }

  async ensureDir(relDir) {
    fs.mkdirSync(this._abs(relDir), { recursive: true });
  }

  async writeText(relPath, content) {
    const abs = this._abs(relPath);
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, String(content), 'utf8');
  }

  async readText(relPath) {
    return fs.readFileSync(this._abs(relPath), 'utf8');
  }

  async writeBytes(relPath, uint8Array) {
    const abs = this._abs(relPath);
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, Buffer.from(uint8Array));
  }

  async readBytes(relPath) {
    return new Uint8Array(fs.readFileSync(this._abs(relPath)));
  }

  async exists(relPath) {
    return fs.existsSync(this._abs(relPath));
  }

  async listDir(relDir) {
    const abs = this._abs(relDir);
    if (!fs.existsSync(abs)) return [];
    return fs.readdirSync(abs);
  }

  async remove(relPath) {
    fs.rmSync(this._abs(relPath), { recursive: true, force: true });
  }

  async move(fromPath, toPath) {
    const src = this._abs(fromPath);
    const dst = this._abs(toPath);
    fs.mkdirSync(path.dirname(dst), { recursive: true });
    fs.renameSync(src, dst);
  }

  async copyFile(fromPath, toPath) {
    const src = this._abs(fromPath);
    const dst = this._abs(toPath);
    fs.mkdirSync(path.dirname(dst), { recursive: true });
    fs.copyFileSync(src, dst);
  }

  async getAvailableSpaceBytes() {
    return this.simulatedFreeBytes;
  }
}

// Node Ed25519 verification bridge
function nodeEd25519Verify(payloadBytes, sigBytes, publicKeySpkiBase64) {
  const pubKey = crypto.createPublicKey({
    key: Buffer.from(publicKeySpkiBase64, 'base64'),
    format: 'der',
    type: 'spki',
  });
  return crypto.verify(null, Buffer.from(payloadBytes), pubKey, Buffer.from(sigBytes));
}

function buildSignedRelease(version, fileContentsMap, privatePem, extra = {}) {
  const files = {};
  const core = [];
  for (const [rel, content] of Object.entries(fileContentsMap)) {
    const buf = Buffer.from(content, 'utf8');
    files[rel] = {
      sha256: crypto.createHash('sha256').update(buf).digest('hex'),
      size: buf.byteLength,
    };
    core.push(rel);
  }
  const unsigned = Object.assign(
    {
      game_id: 'glitch-run',
      version,
      release_channel: 'stable',
      minimum_runtime_version: '1.0.0',
      entry: 'game/main.js',
      modules: { core, ui: [], optional: [] },
      assets: [],
      files,
    },
    extra
  );
  return signManifest(unsigned, privatePem);
}

// Mock remote release server supporting online/offline, corruption, and download counting
class MockReleaseServer {
  constructor() {
    this.offline = false;
    this.latestManifest = null;
    this.packages = {};
    this.corruptNextFile = null;
    this.downloadLog = [];
  }

  publish(manifest, fileContentsMap) {
    this.latestManifest = manifest;
    this.packages[manifest.version] = {};
    for (const [rel, content] of Object.entries(fileContentsMap)) {
      this.packages[manifest.version][rel] = new Uint8Array(Buffer.from(content, 'utf8'));
    }
  }

  asTransport() {
    const self = this;
    return {
      async fetchLatestManifest() {
        if (self.offline) throw new Error('Network offline');
        if (!self.latestManifest) throw new Error('No release published');
        return JSON.parse(JSON.stringify(self.latestManifest));
      },
      async fetchFileBytes(gameId, version, relPath) {
        if (self.offline) throw new Error('Network offline');
        self.downloadLog.push(`${version}:${relPath}`);
        const bytes = self.packages[version] && self.packages[version][relPath];
        if (!bytes) throw new Error(`404 ${version}/${relPath}`);
        if (self.corruptNextFile === relPath) {
          self.corruptNextFile = null;
          const bad = new Uint8Array(bytes);
          bad[0] = bad[0] ^ 0xff;
          return bad;
        }
        return new Uint8Array(bytes);
      },
    };
  }
}

// Package loader reading the verified entry file from app-private storage
async function loadPackageFromStorage(pkgDir, manifest, storage) {
  const entryCode = await storage.readText(`${pkgDir}/${manifest.entry}`);
  const fn = new Function('version', entryCode);
  return fn(manifest.version);
}

function makeGoodGameEntry(extraCheck = '') {
  return `
    let initialized = false;
    let running = false;
    return {
      initialize(ctx) { ${extraCheck} initialized = true; },
      start() { running = true; },
      pause() { running = false; },
      resume() { running = true; },
      stop() { running = false; },
      dispose() { initialized = false; running = false; },
      getVersion() { return version; },
      healthCheck() { return { ok: initialized }; }
    };
  `;
}

async function runAllTests() {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'glitch-runtime-test-'));
  const storage = new NodeFsStorageAdapter(tmpDir);
  const keys = generateEd25519Keypair();
  const wrongKeys = generateEd25519Keypair();
  const server = new MockReleaseServer();
  const statuses = [];

  const makeRuntime = () =>
    new GlitchRuntime({
      gameId: 'glitch-run',
      storage,
      config: {
        runtimeVersion: '1.0.0',
        trustedPublicKeySpkiBase64: keys.publicKeySpkiBase64,
        limits: {
          maxFileSizeBytes: 5 * 1024 * 1024,
          maxPackageSizeBytes: 20 * 1024 * 1024,
          minFreeStorageBytes: 1024 * 1024,
          maxDownloadRetries: 2,
          retryBaseDelayMs: 10,
          requestTimeoutMs: 3000,
        },
      },
      customEd25519Verify: nodeEd25519Verify,
      transport: server.asTransport(),
      packageLoader: loadPackageFromStorage,
      onStatus: (s) => statuses.push(s),
    });

  const results = [];
  const test = async (id, name, fn) => {
    await fn();
    results.push(`PASS [${id}] ${name}`);
    console.log(`PASS [${id}] ${name}`);
  };

  try {
    // A. First installation
    await test('A', 'First installation (no local version -> download, verify, install 1.0.0)', async () => {
      const files100 = {
        'game/main.js': makeGoodGameEntry(),
        'game/physics.js': 'export const GRAVITY = 2700;',
        'game/player.js': 'export const PLAYER_W = 34;',
      };
      server.publish(buildSignedRelease('1.0.0', files100, keys.privatePem), files100);
      const rt = makeRuntime();
      const res = await rt.boot({ checkForUpdates: false });
      assert.equal(res.ok, true);
      assert.equal(res.version, '1.0.0');
      assert.equal(server.downloadLog.length, 3);
    });

    // J (Setup): Save user progress & high scores in isolated user-data/
    const rtForUserData = makeRuntime();
    const userData = rtForUserData.versions.createScopedUserDataAPI();
    await userData.write('high-scores.json', { bestScore: 42500, bestDistance: 1280 });
    await userData.write('settings.json', { soundEnabled: true, masterVolume: 0.8 });

    // B. Normal startup (no re-download)
    await test('B', 'Normal startup (launches installed 1.0.0 without downloading again)', async () => {
      server.downloadLog.length = 0;
      const rt = makeRuntime();
      const res = await rt.boot({ checkForUpdates: true });
      assert.equal(res.ok, true);
      assert.equal(res.version, '1.0.0');
      assert.equal(res.updateResult.status, 'UP_TO_DATE');
      assert.equal(server.downloadLog.length, 0);
    });

    // C. Offline startup
    await test('C', 'Offline startup (launches 1.0.0 with network disabled)', async () => {
      server.offline = true;
      statuses.length = 0;
      const rt = makeRuntime();
      const res = await rt.boot({ checkForUpdates: true });
      assert.equal(res.ok, true);
      assert.equal(res.version, '1.0.0');
      assert.equal(res.updateResult.status, 'OFFLINE');
      assert.ok(statuses.some((s) => s.state === 'RUNNING OFFLINE'));
      server.offline = false;
    });

    // D. Delta Update (1.0.0 -> 1.0.1, only 1 changed file downloaded)
    await test('D', 'Delta update (1.0.0 -> 1.0.1 downloads ONLY the 1 changed file)', async () => {
      server.downloadLog.length = 0;
      const files101 = {
        'game/main.js': makeGoodGameEntry('/* 1.0.1 patch */'),
        'game/physics.js': 'export const GRAVITY = 2700;',
        'game/player.js': 'export const PLAYER_W = 34;',
      };
      server.publish(buildSignedRelease('1.0.1', files101, keys.privatePem), files101);
      const rt = makeRuntime();
      const res = await rt.boot({ checkForUpdates: true });
      assert.equal(res.ok, true);
      assert.equal(res.version, '1.0.1');
      assert.deepEqual(server.downloadLog, ['1.0.1:game/main.js']);
      assert.equal(res.updateResult.reusedFiles.length, 2);
    });

    // E. Invalid signature rejected
    await test('E', 'Invalid Ed25519 signature rejected (1.0.1 stays untouched)', async () => {
      const filesBadSig = {
        'game/main.js': makeGoodGameEntry('/* tampered */'),
        'game/physics.js': 'export const GRAVITY = 2700;',
        'game/player.js': 'export const PLAYER_W = 34;',
      };
      server.publish(buildSignedRelease('1.0.2', filesBadSig, wrongKeys.privatePem), filesBadSig);
      const rt = makeRuntime();
      const res = await rt.boot({ checkForUpdates: true });
      assert.equal(res.ok, true);
      assert.equal(res.version, '1.0.1');
      assert.equal(res.updateResult.status, 'INVALID_SIGNATURE');
    });

    // F. Corrupted download detected via SHA-256
    await test('F', 'Corrupted download rejected via SHA-256 mismatch (1.0.1 untouched)', async () => {
      const files103 = {
        'game/main.js': makeGoodGameEntry('/* 1.0.3 */'),
        'game/physics.js': 'export const GRAVITY = 2700;',
        'game/player.js': 'export const PLAYER_W = 34;',
      };
      server.publish(buildSignedRelease('1.0.3', files103, keys.privatePem), files103);
      server.corruptNextFile = 'game/main.js';
      const rt = makeRuntime();
      const res = await rt.boot({ checkForUpdates: true });
      assert.equal(res.ok, true);
      assert.equal(res.version, '1.0.1');
      assert.equal(res.updateResult.status, 'FAILED');
      assert.match(res.updateResult.reason, /SHA-256 mismatch/);
    });

    // G. Initialization failure -> rejected & previous version preserved
    await test('G', 'Initialization failure automatically rejected & 1.0.1 preserved', async () => {
      const files104 = {
        'game/main.js': makeGoodGameEntry('throw new Error("Simulated init crash");'),
        'game/physics.js': 'export const GRAVITY = 2700;',
        'game/player.js': 'export const PLAYER_W = 34;',
      };
      server.publish(buildSignedRelease('1.0.4', files104, keys.privatePem), files104);
      const rt = makeRuntime();
      const res = await rt.boot({ checkForUpdates: true });
      assert.equal(res.ok, true);
      assert.equal(res.version, '1.0.1');
      assert.equal(res.updateResult.status, 'FAILED');
      assert.match(res.updateResult.reason, /Simulated init crash/);
    });

    // H. Interrupted update during DOWNLOAD/STAGE -> recovered safely on next boot
    await test('H', 'Interrupted update mid-download recovered safely on restart', async () => {
      const rt = makeRuntime();
      await rt.journal.begin('1.0.5', '1.0.1');
      await rt.journal.setPhase('DOWNLOAD');
      await storage.writeText('games/glitch-run/staging/1.0.5/partial.tmp', 'incomplete');

      // Restart offline so we purely verify recovery
      server.offline = true;
      const rt2 = makeRuntime();
      const res = await rt2.boot({ checkForUpdates: false });
      assert.equal(res.ok, true);
      assert.equal(res.version, '1.0.1');
      assert.equal(res.recovery.type, 'INTERRUPTED_UPDATE_CLEANUP');
      assert.equal(await storage.exists('games/glitch-run/staging/1.0.5'), false);
      server.offline = false;
    });

    // I. Application crash immediately after activation -> auto-rollback to 1.0.1
    await test('I', 'Crash immediately after activation automatically rolls back to 1.0.1', async () => {
      const files110 = {
        'game/main.js': makeGoodGameEntry('/* 1.1.0 */'),
        'game/physics.js': 'export const GRAVITY = 2700;',
        'game/player.js': 'export const PLAYER_W = 34;',
      };
      const manifest110 = buildSignedRelease('1.1.0', files110, keys.privatePem);
      server.publish(manifest110, files110);

      // Run updateEngine directly up to ACTIVATE, then simulate sudden app crash before confirmActivationHealthy()
      const rtCrash = makeRuntime();
      const upd = await rtCrash.updateEngine.runUpdate({ deferActivation: false });
      assert.equal(upd.status, 'ACTIVATED');
      assert.equal((await rtCrash.versions.getActiveRecord()).activeVersion, '1.1.0');

      // Next app launch detects pendingHealthConfirmation === true -> rolls back to 1.0.1!
      const rtRecover = makeRuntime();
      const res = await rtRecover.boot({ checkForUpdates: false });
      assert.equal(res.ok, true);
      assert.equal(res.version, '1.0.1');
      assert.equal(res.recovery.type, 'CRASH_AFTER_ACTIVATION_ROLLBACK');
      assert.equal(res.recovery.failedVersion, '1.1.0');
      assert.equal(res.recovery.restoredVersion, '1.0.1');
    });

    // J. User progress survives updates & rollbacks
    await test('J', 'User progress & high scores survive updates and rollbacks intact', async () => {
      const rt = makeRuntime();
      const ud = rt.versions.createScopedUserDataAPI();
      const scores = await ud.read('high-scores.json');
      const settings = await ud.read('settings.json');
      assert.deepEqual(scores, { bestScore: 42500, bestDistance: 1280 });
      assert.deepEqual(settings, { soundEnabled: true, masterVolume: 0.8 });
    });

    // K. Insufficient storage space -> rejects cleanly, active version untouched
    await test('K', 'Insufficient storage rejects update without damaging active 1.0.1', async () => {
      storage.simulatedFreeBytes = 1024; // Way below minFreeStorageBytes
      const files120 = {
        'game/main.js': makeGoodGameEntry('/* 1.2.0 */'),
        'game/physics.js': 'export const GRAVITY = 2700;',
        'game/player.js': 'export const PLAYER_W = 34;',
      };
      server.publish(buildSignedRelease('1.2.0', files120, keys.privatePem), files120);
      const rt = makeRuntime();
      const res = await rt.boot({ checkForUpdates: true });
      assert.equal(res.ok, true);
      assert.equal(res.version, '1.0.1');
      assert.equal(res.updateResult.status, 'INSUFFICIENT_STORAGE');
      storage.simulatedFreeBytes = 500 * 1024 * 1024;
    });

    // L. Repeated sequential updates + retention cleanup (keep current + previous only)
    await test('L', 'Repeated sequential updates (1.0.1 -> 1.1.1 -> 1.2.0 -> 1.3.0) & retention pruning', async () => {
      for (const ver of ['1.1.1', '1.2.0', '1.3.0']) {
        const files = {
          'game/main.js': makeGoodGameEntry(`/* ${ver} */`),
          'game/physics.js': 'export const GRAVITY = 2700;',
          'game/player.js': 'export const PLAYER_W = 34;',
        };
        server.publish(buildSignedRelease(ver, files, keys.privatePem), files);
        const rt = makeRuntime();
        const res = await rt.boot({ checkForUpdates: true });
        assert.equal(res.ok, true);
        assert.equal(res.version, ver);
      }

      const installedDirs = (await storage.listDir('games/glitch-run/versions')).sort();
      assert.deepEqual(installedDirs, ['1.2.0', '1.3.0']);
    });

    console.log(`\nALL ${results.length}/12 RUNTIME SCENARIOS PASSED!`);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

runAllTests().catch((err) => {
  console.error('TEST FAILURE:', err);
  process.exit(1);
});
