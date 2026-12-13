/**
 * Persistent Update Transaction Journal for crash-safe atomic updates & recovery.
 * Stored at: games/<gameId>/metadata/journal.json
 */

export class UpdateJournal {
  constructor(storage, gameId) {
    this.storage = storage;
    this.gameId = gameId;
    this.path = `games/${gameId}/metadata/journal.json`;
  }

  async read() {
    try {
      const raw = await this.storage.readText(this.path);
      return JSON.parse(raw);
    } catch (err) {
      return null;
    }
  }

  async begin(targetVersion, previousVersion) {
    const entry = {
      txId: `tx_${Date.now()}_${Math.floor(Math.random() * 10000)}`,
      gameId: this.gameId,
      targetVersion,
      previousVersion: previousVersion || null,
      phase: 'CHECK',
      pendingHealthConfirmation: false,
      startedAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      error: null,
    };
    await this._write(entry);
    return entry;
  }

  async setPhase(phase, extra = {}) {
    const current = (await this.read()) || {};
    const next = Object.assign({}, current, extra, {
      phase,
      updatedAt: new Date().toISOString(),
    });
    await this._write(next);
    return next;
  }

  async markConfirmed() {
    const current = await this.read();
    if (!current) return null;
    const next = Object.assign({}, current, {
      phase: 'COMPLETED',
      pendingHealthConfirmation: false,
      completedAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    });
    await this._write(next);
    return next;
  }

  async markFailed(reason, rolledBack = false) {
    const current = (await this.read()) || {};
    const next = Object.assign({}, current, {
      phase: rolledBack ? 'ROLLED_BACK' : 'FAILED',
      pendingHealthConfirmation: false,
      error: String(reason || 'Unknown error'),
      updatedAt: new Date().toISOString(),
    });
    await this._write(next);
    return next;
  }

  async clear() {
    await this.storage.remove(this.path);
  }

  async _write(obj) {
    await this.storage.writeText(this.path, JSON.stringify(obj, null, 2));
  }
}
