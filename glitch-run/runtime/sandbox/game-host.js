/**
 * Controlled Game Execution Environment (Game Runtime API host).
 *
 * Required Game Package Contract:
 *   initialize(runtimeContext) -> Promise<void> | void
 *   start()                    -> void
 *   pause()                    -> void
 *   resume()                   -> void
 *   stop()                     -> void
 *   dispose()                  -> void
 *   getVersion()               -> string
 *   healthCheck()              -> { ok: boolean, details?: object }
 */

const REQUIRED_METHODS = [
  'initialize',
  'start',
  'pause',
  'resume',
  'stop',
  'dispose',
  'getVersion',
  'healthCheck',
];

export class GameHost {
  constructor() {
    this.activeInstance = null;
    this.activeVersion = null;
    this.state = 'IDLE'; // IDLE | RUNNING | PAUSED | STOPPED
  }

  validatePackageContract(gameModule) {
    if (!gameModule || typeof gameModule !== 'object') {
      return { valid: false, missing: REQUIRED_METHODS.slice() };
    }
    const missing = [];
    for (let i = 0; i < REQUIRED_METHODS.length; i++) {
      if (typeof gameModule[REQUIRED_METHODS[i]] !== 'function') {
        missing.push(REQUIRED_METHODS[i]);
      }
    }
    return { valid: missing.length === 0, missing };
  }

  async launch(gameModule, runtimeContext) {
    const check = this.validatePackageContract(gameModule);
    if (!check.valid) {
      throw new Error('Game package violates Runtime API contract. Missing: ' + check.missing.join(', '));
    }

    if (this.activeInstance) {
      this.teardown();
    }

    await gameModule.initialize(runtimeContext);
    const health = await gameModule.healthCheck();
    if (!health || health.ok !== true) {
      try {
        gameModule.dispose();
      } catch (err) {
        // Ignore cleanup failure
      }
      throw new Error('Game package failed healthCheck() after initialize()');
    }

    gameModule.start();
    this.activeInstance = gameModule;
    this.activeVersion = gameModule.getVersion();
    this.state = 'RUNNING';
    return { ok: true, version: this.activeVersion, health };
  }

  pause() {
    if (this.activeInstance && this.state === 'RUNNING') {
      this.activeInstance.pause();
      this.state = 'PAUSED';
    }
  }

  resume() {
    if (this.activeInstance && this.state === 'PAUSED') {
      this.activeInstance.resume();
      this.state = 'RUNNING';
    }
  }

  teardown() {
    if (!this.activeInstance) return;
    try {
      this.activeInstance.stop();
    } catch (err) {
      // Continue cleanup
    }
    try {
      this.activeInstance.dispose();
    } catch (err) {
      // Continue cleanup
    }
    this.activeInstance = null;
    this.activeVersion = null;
    this.state = 'STOPPED';
  }
}
