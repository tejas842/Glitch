import {
  compareSemver,
  validateManifest,
  resolveDeltaPlan,
} from '../manifest/validator.js';

/**
 * Reliable 8-stage atomic Update Engine for GLITCH RUNTIME:
 *   CHECK -> DOWNLOAD -> VERIFY -> STAGE -> INITIALIZE -> HEALTH_CHECK -> COMMIT -> ACTIVATE
 *
 * Guarantees:
 * - Never executes unsigned or unverified releases.
 * - Never overwrites the active working version in place.
 * - Recovers from interrupted downloads/staging and post-activation crashes via UpdateJournal.
 */

export class UpdateEngine {
  constructor({
    gameId,
    runtimeVersion,
    channel,
    limits,
    storage,
    versionManager,
    journal,
    verifier,
    transport,
    packageTester,
    onStatus,
  }) {
    this.gameId = gameId;
    this.runtimeVersion = runtimeVersion;
    this.channel = channel || 'stable';
    this.limits = limits;
    this.storage = storage;
    this.versions = versionManager;
    this.journal = journal;
    this.verifier = verifier;
    this.transport = transport;
    this.packageTester = packageTester;
    this.onStatus = onStatus || (() => {});
  }

  _emit(state, detail = '', progress = null) {
    this.onStatus({ state, detail, progress });
  }

  /**
   * Called at runtime boot BEFORE launching the game.
   * Recovers from:
   * 1. Interrupted DOWNLOAD / VERIFY / STAGE transactions (cleans staging, leaves active intact).
   * 2. Crash immediately after ACTIVATE (pendingHealthConfirmation === true -> rolls back to previous!).
   */
  async recoverFromCrashIfNeeded() {
    const tx = await this.journal.read();
    if (!tx) return { recovered: false };

    if (tx.phase === 'COMPLETED' || tx.phase === 'FAILED' || tx.phase === 'ROLLED_BACK') {
      return { recovered: false };
    }

    if (tx.pendingHealthConfirmation && tx.targetVersion) {
      this._emit('RESTORING PREVIOUS VERSION', `Crash detected after activating ${tx.targetVersion}`);
      const rb = await this.versions.rollbackToPrevious(
        tx.targetVersion,
        'Application crashed before post-activation health confirmation'
      );
      await this.journal.markFailed('Crash after activation — restored previous version', true);
      return {
        recovered: true,
        type: 'CRASH_AFTER_ACTIVATION_ROLLBACK',
        failedVersion: tx.targetVersion,
        restoredVersion: rb.version,
      };
    }

    // Interrupted before COMMIT (CHECK / DOWNLOAD / VERIFY / STAGE / INITIALIZE / HEALTH_CHECK)
    await this.versions.cleanStaging();
    await this.journal.markFailed(`Interrupted during phase ${tx.phase}`, false);
    return {
      recovered: true,
      type: 'INTERRUPTED_UPDATE_CLEANUP',
      interruptedPhase: tx.phase,
      targetVersion: tx.targetVersion,
    };
  }

  /**
   * Executes the full update lifecycle.
   * If `deferActivation` is true (e.g., player is mid-run), stops safely after COMMIT and emits UPDATE READY.
   */
  async runUpdate({ deferActivation = false, allowRollbackFlag = false } = {}) {
    await this.versions.ensureLayout();
    const activeRecord = await this.versions.getActiveRecord();
    const installedVersion = activeRecord.activeVersion;
    const installedManifest = installedVersion
      ? await this.versions.getInstalledManifest(installedVersion)
      : null;

    // 1. CHECK
    this._emit('CHECKING FOR UPDATES', `Channel: ${this.channel}`);
    let remoteManifest;
    try {
      remoteManifest = await this.transport.fetchLatestManifest(this.gameId, this.channel);
    } catch (err) {
      this._emit('RUNNING OFFLINE', 'Unable to reach release server');
      return { status: 'OFFLINE', error: err.message };
    }

    // Strict manifest schema validation
    const schemaCheck = validateManifest(remoteManifest, this.runtimeVersion, this.limits);
    if (!schemaCheck.valid) {
      const reason = 'Manifest validation failed: ' + schemaCheck.errors.join('; ');
      this._emit('UPDATE FAILED', reason);
      return { status: 'REJECTED', reason };
    }

    // Verify Ed25519 signature BEFORE downloading a single byte
    this._emit('VERIFYING RELEASE', `Checking Ed25519 signature for ${remoteManifest.version}`);
    const sigCheck = await this.verifier.verifyManifestSignature(remoteManifest);
    if (!sigCheck.valid) {
      this._emit('UPDATE FAILED', sigCheck.reason);
      return { status: 'INVALID_SIGNATURE', reason: sigCheck.reason };
    }

    // Version comparison & anti-downgrade guard
    if (installedVersion) {
      const cmp = compareSemver(remoteManifest.version, installedVersion);
      if (cmp === 0) {
        return { status: 'UP_TO_DATE', version: installedVersion };
      }
      if (cmp < 0 && !(allowRollbackFlag && remoteManifest.allow_rollback === true)) {
        return {
          status: 'DOWNGRADE_BLOCKED',
          installedVersion,
          remoteVersion: remoteManifest.version,
        };
      }
    }

    const targetVersion = remoteManifest.version;

    // Delta resolution: only download missing or changed files
    const plan = resolveDeltaPlan(remoteManifest, installedManifest, true);
    const sizeLabel = plan.downloadBytes < 1024
      ? `${plan.downloadBytes} B`
      : plan.downloadBytes < 1024 * 1024
        ? `${(plan.downloadBytes / 1024).toFixed(1)} KB`
        : `${(plan.downloadBytes / (1024 * 1024)).toFixed(2)} MB`;
    this._emit('UPDATE AVAILABLE', `v${targetVersion} · ${sizeLabel}`);

    // Pre-flight storage space check (keep existing active version safe)
    const freeBytes = await this.storage.getAvailableSpaceBytes();
    const requiredBytes = plan.downloadBytes + this.limits.minFreeStorageBytes;
    if (freeBytes < requiredBytes) {
      const reason = `Insufficient storage: need ${requiredBytes} bytes, available ${freeBytes} bytes`;
      this._emit('UPDATE FAILED', reason);
      return { status: 'INSUFFICIENT_STORAGE', reason };
    }

    // Begin persistent transaction journal
    await this.journal.begin(targetVersion, installedVersion);
    await this.versions.cleanStaging();

    try {
      // 2. DOWNLOAD & 3. VERIFY & 4. STAGE
      await this.journal.setPhase('DOWNLOAD');
      let downloadedBytes = 0;
      const totalDownloadBytes = Math.max(1, plan.downloadBytes);

      // Copy unchanged verified files from active version into staging
      for (let i = 0; i < plan.toReuse.length; i++) {
        const rel = plan.toReuse[i];
        const srcPath = this.versions.versionPath(installedVersion, rel);
        const dstPath = this.versions.stagingPath(targetVersion, rel);
        const existingBytes = await this.storage.readBytes(srcPath);
        const meta = remoteManifest.files[rel];
        const integrity = await this.verifier.verifyFileIntegrity(
          existingBytes,
          meta.sha256,
          meta.size
        );
        if (integrity.valid) {
          await this.storage.writeBytes(dstPath, existingBytes);
        } else {
          // Local copy didn't match; fall back to downloading it
          plan.toDownload.push(rel);
        }
      }

      // Download changed or missing files with retry & immediate SHA-256 verification
      for (let i = 0; i < plan.toDownload.length; i++) {
        const rel = plan.toDownload[i];
        const meta = remoteManifest.files[rel];
        this._emit(
          'DOWNLOADING',
          `${rel} (${i + 1}/${plan.toDownload.length})`,
          Math.round((downloadedBytes / totalDownloadBytes) * 100)
        );

        const bytes = await this._downloadWithRetry(this.gameId, targetVersion, rel, remoteManifest);

        await this.journal.setPhase('VERIFY');
        this._emit('VERIFYING RELEASE', `Verifying SHA-256 for ${rel}`);
        const check = await this.verifier.verifyFileIntegrity(bytes, meta.sha256, meta.size);
        if (!check.valid) {
          throw new Error(`Integrity check failed for ${rel}: ${check.reason}`);
        }

        await this.journal.setPhase('STAGE');
        await this.storage.writeBytes(this.versions.stagingPath(targetVersion, rel), bytes);
        downloadedBytes += bytes.byteLength;
        this._emit(
          'DOWNLOADING',
          `${rel} verified`,
          Math.min(100, Math.round((downloadedBytes / totalDownloadBytes) * 100))
        );
      }

      // Write signed manifest into staging
      await this.storage.writeText(
        this.versions.stagingPath(targetVersion, 'manifest.json'),
        JSON.stringify(remoteManifest, null, 2)
      );

      // Verify staged package completeness
      for (let i = 0; i < plan.allFiles.length; i++) {
        const exists = await this.storage.exists(
          this.versions.stagingPath(targetVersion, plan.allFiles[i])
        );
        if (!exists) {
          throw new Error(`Staged package incomplete: missing ${plan.allFiles[i]}`);
        }
      }

      // 5. INITIALIZE & 6. HEALTH CHECK (isolated test before COMMIT)
      await this.journal.setPhase('INITIALIZE');
      this._emit('INSTALLING UPDATE', `Testing ${targetVersion} initialization`);

      if (typeof this.packageTester === 'function') {
        const initResult = await this.packageTester(
          this.versions.stagingPath(targetVersion),
          remoteManifest
        );
        if (!initResult || !initResult.ok) {
          throw new Error(
            'Initialization failed: ' + (initResult && initResult.reason ? initResult.reason : 'unknown')
          );
        }

        await this.journal.setPhase('HEALTH_CHECK');
        if (!initResult.healthy) {
          throw new Error('Post-initialization health check failed');
        }
      }

      // 7. COMMIT (atomic switch of active-version pointer, preserving previousVersion)
      await this.journal.setPhase('COMMIT');
      await this.versions.commitStagedVersion(targetVersion, remoteManifest);

      // 8. ACTIVATE (mark pendingHealthConfirmation until runtime confirms live boot)
      await this.journal.setPhase('ACTIVATE', { pendingHealthConfirmation: true });

      if (deferActivation) {
        this._emit('UPDATE READY', `Version ${targetVersion} staged — restart to apply`, 100);
        return {
          status: 'UPDATE_READY_DEFERRED',
          version: targetVersion,
          downloadedFiles: plan.toDownload,
          reusedFiles: plan.toReuse,
        };
      }

      return {
        status: 'ACTIVATED',
        version: targetVersion,
        downloadedFiles: plan.toDownload,
        reusedFiles: plan.toReuse,
      };
    } catch (err) {
      // Failure before COMMIT: quarantine staging, active version remains completely untouched
      await this.versions.quarantineFailedVersion(targetVersion, err.message, true);
      await this.journal.markFailed(err.message, false);
      this._emit('UPDATE FAILED', err.message);
      return {
        status: 'FAILED',
        version: targetVersion,
        reason: err.message,
      };
    }
  }

  /**
   * Confirms that a newly activated version booted and passed live healthCheck(),
   * clearing the crash-rollback latch and pruning obsolete older versions.
   */
  async confirmActivationHealthy() {
    await this.journal.markConfirmed();
    await this.versions.cleanupObsoleteVersions(null);
  }

  async _downloadWithRetry(gameId, version, relPath, manifest) {
    let lastError = null;
    for (let attempt = 1; attempt <= this.limits.maxDownloadRetries; attempt++) {
      try {
        return await this.transport.fetchFileBytes(gameId, version, relPath, manifest);
      } catch (err) {
        lastError = err;
        if (attempt < this.limits.maxDownloadRetries) {
          const delay = this.limits.retryBaseDelayMs * attempt;
          await new Promise((r) => setTimeout(r, delay));
        }
      }
    }
    throw lastError || new Error(`Download failed for ${relPath}`);
  }
}
