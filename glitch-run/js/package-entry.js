import { GlitchRunGame } from './game.js';

/**
 * GLITCH RUN Game Package Entry — implements the GLITCH RUNTIME Game API contract.
 * Exposes: initialize, start, pause, resume, stop, dispose, getVersion, healthCheck.
 */
export function createGlitchRunPackage(packageVersion = '1.0.0') {
  let instance = null;
  let runtimeCtx = null;
  let initialized = false;

  return {
    async initialize(ctx) {
      runtimeCtx = ctx || null;
      if (runtimeCtx && runtimeCtx.dryRun) {
        initialized = true;
        return;
      }
      if (!instance && typeof document !== 'undefined' && document.getElementById('game-canvas')) {
        instance = new GlitchRunGame();
      }
      // Sync user-data from isolated runtime storage if available
      if (runtimeCtx && runtimeCtx.userData && instance) {
        const savedScores = await runtimeCtx.userData.read('high-scores.json', null);
        if (savedScores && typeof savedScores.bestScore === 'number') {
          if (savedScores.bestScore > instance.storage.data.bestScore) {
            instance.storage.data.bestScore = savedScores.bestScore;
            instance.storage.data.bestDistance = savedScores.bestDistance || 0;
            instance.ui.refreshMenuRecords();
          }
        }
      }
      initialized = true;
    },

    start() {
      if (!initialized) throw new Error('Game package not initialized');
      if (instance && instance.rafId === null) {
        instance.startLoop();
      }
    },

    pause() {
      if (instance && instance.state === 'PLAYING') {
        instance.togglePause();
      }
    },

    resume() {
      if (instance && instance.state === 'PAUSED') {
        instance.resumeRun();
      }
    },

    stop() {
      if (instance && instance.rafId !== null) {
        cancelAnimationFrame(instance.rafId);
        instance.rafId = null;
      }
    },

    dispose() {
      if (instance) {
        if (instance.rafId !== null) {
          cancelAnimationFrame(instance.rafId);
          instance.rafId = null;
        }
        window.removeEventListener('resize', instance._onResize);
        window.removeEventListener('orientationchange', instance._onResize);
        document.removeEventListener('visibilitychange', instance._onVisibility);
        instance = null;
      }
      initialized = false;
    },

    getVersion() {
      return packageVersion;
    },

    healthCheck() {
      const hasEngine = Boolean(initialized);
      const hasCanvas =
        runtimeCtx && runtimeCtx.dryRun
          ? true
          : Boolean(instance && instance.canvas && instance.ctx && instance.player && instance.obstacles);
      return {
        ok: hasEngine && hasCanvas,
        version: packageVersion,
        systems: {
          engine: hasEngine,
          renderer: hasCanvas,
        },
      };
    },
  };
}
