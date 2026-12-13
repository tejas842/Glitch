/**
 * Version & User-Data Manager for GLITCH RUNTIME.
 *
 * Directory layout under app-data/:
 *   games/<gameId>/versions/<version>/
 *   games/<gameId>/metadata/versions.json
 *   games/<gameId>/metadata/active-version.json
 *   games/<gameId>/staging/<version>/
 *   games/<gameId>/failed/<version>-<timestamp>/
 *   user-data/<gameId>/settings.json | progress.json | high-scores.json
 */

export class VersionManager {
  constructor(storage, gameId) {
    this.storage = storage;
    this.gameId = gameId;
    this.base = `games/${gameId}`;
    this.versionsDir = `${this.base}/versions`;
    this.stagingDir = `${this.base}/staging`;
    this.failedDir = `${this.base}/failed`;
    this.activeMetaPath = `${this.base}/metadata/active-version.json`;
    this.versionsMetaPath = `${this.base}/metadata/versions.json`;
    this.userDataBase = `user-data/${gameId}`;
  }

  versionPath(version, relFile = '') {
    return relFile
      ? `${this.versionsDir}/${version}/${relFile}`
      : `${this.versionsDir}/${version}`;
  }

  stagingPath(version, relFile = '') {
    return relFile
      ? `${this.stagingDir}/${version}/${relFile}`
      : `${this.stagingDir}/${version}`;
  }

  async ensureLayout() {
    await this.storage.ensureDir(this.versionsDir);
    await this.storage.ensureDir(`${this.base}/metadata`);
    await this.storage.ensureDir(this.stagingDir);
    await this.storage.ensureDir(this.failedDir);
    await this.storage.ensureDir(this.userDataBase);
  }

  async getActiveRecord() {
    try {
      const raw = await this.storage.readText(this.activeMetaPath);
      return JSON.parse(raw);
    } catch (err) {
      return {
        gameId: this.gameId,
        activeVersion: null,
        previousVersion: null,
        channel: 'stable',
        updatedAt: null,
      };
    }
  }

  async setActiveRecord(record) {
    const next = Object.assign({}, record, {
      gameId: this.gameId,
      updatedAt: new Date().toISOString(),
    });
    await this.storage.writeText(this.activeMetaPath, JSON.stringify(next, null, 2));
    return next;
  }

  async getVersionsRegistry() {
    try {
      const raw = await this.storage.readText(this.versionsMetaPath);
      return JSON.parse(raw);
    } catch (err) {
      return {
        gameId: this.gameId,
        installed: {},
        failed: {},
        rollbackHistory: [],
      };
    }
  }

  async saveVersionsRegistry(reg) {
    await this.storage.writeText(this.versionsMetaPath, JSON.stringify(reg, null, 2));
  }

  async getInstalledManifest(version) {
    if (!version) return null;
    try {
      const raw = await this.storage.readText(this.versionPath(version, 'manifest.json'));
      return JSON.parse(raw);
    } catch (err) {
      return null;
    }
  }

  async hasCompleteVersion(version) {
    if (!version) return false;
    const manifest = await this.getInstalledManifest(version);
    if (!manifest || !manifest.files) return false;
    const files = Object.keys(manifest.files);
    for (let i = 0; i < files.length; i++) {
      const ok = await this.storage.exists(this.versionPath(version, files[i]));
      if (!ok) return false;
    }
    return true;
  }

  async commitStagedVersion(version, manifest) {
    const srcDir = this.stagingPath(version);
    const dstDir = this.versionPath(version);

    if (await this.storage.exists(dstDir)) {
      await this.storage.remove(dstDir);
    }
    await this.storage.move(srcDir, dstDir);

    const active = await this.getActiveRecord();
    const prevVersion =
      active.activeVersion && active.activeVersion !== version
        ? active.activeVersion
        : active.previousVersion;

    const reg = await this.getVersionsRegistry();
    reg.installed[version] = {
      version,
      channel: manifest.release_channel,
      installedAt: new Date().toISOString(),
      status: 'installed',
    };
    await this.saveVersionsRegistry(reg);

    return this.setActiveRecord({
      activeVersion: version,
      previousVersion: prevVersion || null,
      channel: manifest.release_channel,
    });
  }

  async quarantineFailedVersion(version, reason, fromStaging = false) {
    const stamp = Date.now();
    const src = fromStaging ? this.stagingPath(version) : this.versionPath(version);
    const dst = `${this.failedDir}/${version}-${stamp}`;

    if (await this.storage.exists(src)) {
      try {
        await this.storage.move(src, dst);
      } catch (err) {
        await this.storage.remove(src);
      }
    }

    const diag = {
      gameId: this.gameId,
      version,
      reason: String(reason || 'Unknown failure'),
      timestamp: new Date().toISOString(),
    };
    await this.storage.writeText(`${dst}/diagnostic.json`, JSON.stringify(diag, null, 2));

    const reg = await this.getVersionsRegistry();
    delete reg.installed[version];
    reg.failed[version] = diag;
    await this.saveVersionsRegistry(reg);

    return diag;
  }

  async rollbackToPrevious(failedVersion, reason) {
    const active = await this.getActiveRecord();
    const prev = active.previousVersion;

    await this.quarantineFailedVersion(failedVersion, reason, false);

    if (!prev || !(await this.hasCompleteVersion(prev))) {
      await this.setActiveRecord({
        activeVersion: null,
        previousVersion: null,
        channel: active.channel,
      });
      return { restored: false, version: null };
    }

    await this.setActiveRecord({
      activeVersion: prev,
      previousVersion: null,
      channel: active.channel,
    });

    const reg = await this.getVersionsRegistry();
    reg.rollbackHistory.push({
      from: failedVersion,
      to: prev,
      reason: String(reason || 'Activation failure'),
      at: new Date().toISOString(),
    });
    await this.saveVersionsRegistry(reg);

    return { restored: true, version: prev };
  }

  async cleanupObsoleteVersions(activeTransactionVersion = null) {
    const active = await this.getActiveRecord();
    const keep = {};
    if (active.activeVersion) keep[active.activeVersion] = true;
    if (active.previousVersion) keep[active.previousVersion] = true;
    if (activeTransactionVersion) keep[activeTransactionVersion] = true;

    const dirs = await this.storage.listDir(this.versionsDir);
    const removed = [];
    for (let i = 0; i < dirs.length; i++) {
      const ver = dirs[i];
      if (!keep[ver]) {
        await this.storage.remove(this.versionPath(ver));
        removed.push(ver);
      }
    }

    if (removed.length) {
      const reg = await this.getVersionsRegistry();
      removed.forEach((v) => {
        delete reg.installed[v];
      });
      await this.saveVersionsRegistry(reg);
    }

    return removed;
  }

  async cleanStaging() {
    const staged = await this.storage.listDir(this.stagingDir);
    for (let i = 0; i < staged.length; i++) {
      await this.storage.remove(`${this.stagingDir}/${staged[i]}`);
    }
  }

  // Strictly isolated user-data API (never touched by game updates or rollbacks)
  createScopedUserDataAPI() {
    const self = this;
    const allowedFiles = ['settings.json', 'progress.json', 'high-scores.json'];

    const assertAllowed = (name) => {
      if (allowedFiles.indexOf(name) === -1) {
        throw new Error(`Disallowed user-data file: ${name}`);
      }
      return `${self.userDataBase}/${name}`;
    };

    return Object.freeze({
      async read(name, fallback = null) {
        const path = assertAllowed(name);
        try {
          const raw = await self.storage.readText(path);
          return JSON.parse(raw);
        } catch (err) {
          return fallback;
        }
      },
      async write(name, data) {
        const path = assertAllowed(name);
        await self.storage.writeText(path, JSON.stringify(data, null, 2));
      },
    });
  }
}
