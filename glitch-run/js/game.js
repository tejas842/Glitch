import { CONFIG } from './config.js';
import { StorageManager } from './storage.js';
import { AudioEngine } from './audio.js';
import { EnvironmentSystem } from './environment.js';
import { ParticleSystem } from './particles.js';
import { GlitchAbility } from './abilities.js';
import { Player } from './player.js';
import { ObstacleManager } from './obstacles.js';
import { InputController } from './controls.js';
import { UIController } from './ui.js';

export class GlitchRunGame {
  constructor() {
    this.canvas = document.getElementById('game-canvas');
    this.ctx = this.canvas.getContext('2d', { alpha: false, desynchronized: true }) || this.canvas.getContext('2d');

    this.width = 0;
    this.height = 0;
    this.groundY = 0;
    this.dpr = 1;
    this.isMobile = /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent || '') || (window.innerWidth <= 920);
    this.lowPerfMode = false;
    this.slowFrameCount = 0;
    this.portraitBlocked = false;
    this.appVersion = '1.0.0';
    this.pendingUpdate = null;

    this.state = 'MENU'; // MENU | PLAYING | PAUSED | DYING | GAMEOVER
    this.rafId = null;
    this.lastTime = 0;

    this.worldSpeed = CONFIG.PHYSICS.baseSpeed;
    this.distanceMeters = 0;
    this.bonusScore = 0;
    this.score = 0;
    this.survivalTime = 0;
    this.shakeTimer = 0;
    this.shakeIntensity = 0;
    this.deathDelay = 0;

    this.storage = new StorageManager();
    this.audio = new AudioEngine(this.storage.data.settings);
    this.environment = new EnvironmentSystem();
    this.particles = new ParticleSystem();
    this.ability = new GlitchAbility();
    this.player = new Player();
    this.obstacles = new ObstacleManager();

    this.ui = new UIController(this.storage, this.audio, {
      startGame: () => this.startNewRun(),
      togglePause: () => this.togglePause(),
      resumeGame: () => this.resumeRun(),
      returnToMenu: () => this.returnToMenu(),
      requestLandscape: () => this.requestLandscapeLock(true),
      applyUpdate: () => this.applyRemoteUpdate(),
    });

    this.input = new InputController(
      this.canvas,
      document.getElementById('btn-jump'),
      document.getElementById('btn-glitch'),
      {
        onJumpPress: () => this._handleJumpPress(),
        onJumpRelease: () => this._handleJumpRelease(),
        onGlitchPress: () => this._handleGlitchPress(),
        onPauseToggle: () => this._handlePauseKey(),
        onRestartPress: () => this._handleRestartKey(),
        onGamepadStatus: (connected) => this.ui.setGamepadConnected(connected),
      }
    );

    this._onResize = this.resize.bind(this);
    this._onVisibility = this._handleVisibilityChange.bind(this);
    this._loop = this._tick.bind(this);

    window.addEventListener('resize', this._onResize);
    window.addEventListener('orientationchange', this._onResize);
    document.addEventListener('visibilitychange', this._onVisibility);

    this.resize();
    this.player.reset(this.player.x, this.groundY);
    this.ui.showScreen('MENU');
    this.startLoop();
    this.checkRemoteUpdateJson();
  }

  requestLandscapeLock(withFullscreen = false) {
    try {
      const root = document.documentElement;
      const lockOrientation = () => {
        if (screen.orientation && typeof screen.orientation.lock === 'function') {
          screen.orientation.lock('landscape').catch(() => {});
        }
      };

      const reqFs = root.requestFullscreen || root.webkitRequestFullscreen;
      const isFs = Boolean(document.fullscreenElement || document.webkitFullscreenElement);
      if (withFullscreen && reqFs && !isFs) {
        const p = reqFs.call(root);
        if (p && p.then) p.then(lockOrientation).catch(lockOrientation);
        else lockOrientation();
      } else {
        lockOrientation();
      }
    } catch (err) {
      // Orientation lock not supported in this browser context
    }
  }

  resize() {
    const maxDpr = this.isMobile ? 1.5 : 2;
    this.dpr = Math.min(window.devicePixelRatio || 1, maxDpr);
    this.width = window.innerWidth;
    this.height = window.innerHeight;

    this.canvas.width = Math.floor(this.width * this.dpr);
    this.canvas.height = Math.floor(this.height * this.dpr);
    this.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);

    const prevGround = this.groundY;
    this.groundY = Math.round(this.height * (this.height < 520 ? 0.78 : 0.74));
    this.player.setHorizontalAnchor(this.width);

    if (prevGround > 0 && this.player.grounded) {
      this.player.y = this.groundY - this.player.h;
    }

    const isPortrait = this.height > this.width;
    this.portraitBlocked = isPortrait;
    this.ui.setPortraitBlocked(isPortrait);

    if (isPortrait && this.state === 'PLAYING') {
      this.state = 'PAUSED';
      this.ui.showScreen('PAUSED');
    }
  }

  startLoop() {
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
    }
    this.lastTime = performance.now();
    this.rafId = requestAnimationFrame(this._loop);
  }

  startNewRun() {
    if (this.portraitBlocked) {
      this.requestLandscapeLock(true);
      return;
    }
    this.audio.unlock();
    this.requestLandscapeLock(this.isMobile);

    this.state = 'PLAYING';
    this.worldSpeed = CONFIG.PHYSICS.baseSpeed;
    this.distanceMeters = 0;
    this.bonusScore = 0;
    this.score = 0;
    this.survivalTime = 0;
    this.shakeTimer = 0;
    this.deathDelay = 0;

    this.environment.reset();
    this.particles.reset();
    this.ability.reset();
    this.obstacles.reset();
    this.player.setHorizontalAnchor(this.width);
    this.player.reset(this.player.x, this.groundY);

    this.audio.setAmbienceMood(false, 0);
    this.ui.showScreen('PLAYING');
    this.ui.updateHUD(
      0,
      0,
      this.ability.energyPercent,
      this.ability.isReady,
      this.ability.active,
      this.environment.currentSector.name
    );
  }

  togglePause() {
    if (this.portraitBlocked) return;
    if (this.state === 'PLAYING') {
      this.state = 'PAUSED';
      this.ui.showScreen('PAUSED');
    } else if (this.state === 'PAUSED') {
      this.resumeRun();
    }
  }

  resumeRun() {
    if (this.state !== 'PAUSED' || this.portraitBlocked) return;
    this.state = 'PLAYING';
    this.lastTime = performance.now();
    this.ui.showScreen('PLAYING');
  }

  returnToMenu() {
    this.state = 'MENU';
    this.ability.reset();
    this.obstacles.reset();
    this.particles.reset();
    this.environment.reset();
    this.player.reset(this.player.x, this.groundY);
    this.audio.setAmbienceMood(false, 0);
    this.ui.showScreen('MENU');
  }

  _handleVisibilityChange() {
    if (document.hidden && this.state === 'PLAYING') {
      this.state = 'PAUSED';
      this.ui.showScreen('PAUSED');
    }
  }

  _handleJumpPress() {
    if (this.portraitBlocked) return;
    this.audio.unlock();
    if (this.ui.isModalOpen()) return;

    if (this.state === 'MENU' || this.state === 'GAMEOVER') {
      this.startNewRun();
      return;
    }

    if (this.state === 'PLAYING') {
      this.player.requestJump();
    }
  }

  _handleJumpRelease() {
    if (this.state === 'PLAYING') {
      this.player.releaseJump();
    }
  }

  _handleGlitchPress() {
    if (this.portraitBlocked) return;
    this.audio.unlock();
    if (this.state !== 'PLAYING') return;

    const result = this.ability.tryToggle();
    if (result.toggled && result.active) {
      this.audio.playGlitchActivate();
      this.audio.setAmbienceMood(true, this.environment.sectorIndex);
      this._triggerShake(0.16, 6);
      this.input.rumble(110, 0.3, 0.2);
      this.ui.showToast('GLITCH MODE ACTIVE');
    } else if (result.toggled && !result.active) {
      this.audio.setAmbienceMood(false, this.environment.sectorIndex);
    }
  }

  _handlePauseKey() {
    if (this.portraitBlocked) return;
    if (this.ui.isModalOpen()) {
      this.ui.closeModal();
      return;
    }
    this.togglePause();
  }

  _handleRestartKey() {
    if (this.portraitBlocked || this.ui.isModalOpen()) return;
    if (this.state === 'PLAYING' || this.state === 'PAUSED' || this.state === 'GAMEOVER') {
      this.startNewRun();
    }
  }

  _triggerShake(duration, intensity) {
    if (this.storage.data.settings.reducedMotion) return;
    this.shakeTimer = Math.max(this.shakeTimer, duration);
    this.shakeIntensity = Math.max(this.shakeIntensity, intensity);
  }

  _triggerDeath() {
    if (!this.player.alive) return;
    this.player.alive = false;
    this.ability.deactivate();
    this.state = 'DYING';
    this.deathDelay = 0.65;

    this.audio.playCollision();
    this.audio.setAmbienceMood(false, 0);
    this._triggerShake(0.32, 12);
    this.input.rumble(260, 0.5, 0.85);
    this.particles.emitDeath(
      this.player.x + this.player.w * 0.5,
      this.player.y + this.player.h * 0.5
    );
  }

  _tick(now) {
    const rawDt = Math.min(0.05, Math.max(0, (now - this.lastTime) / 1000));
    this.lastTime = now;

    this.input.pollGamepad();
    this._update(rawDt);
    this._render();

    this.rafId = requestAnimationFrame(this._loop);
  }

  _update(rawDt) {
    const reducedMotion = this.storage.data.settings.reducedMotion || this.lowPerfMode;

    if (this.shakeTimer > 0) {
      this.shakeTimer = Math.max(0, this.shakeTimer - rawDt);
    }

    if (this.portraitBlocked) {
      return;
    }

    if (this.state === 'MENU') {
      this.environment.update(rawDt, 160, 0, false, reducedMotion, this.width);
      this.particles.update(rawDt, 160);
      this.player.runPhase += rawDt * 4.5;
      return;
    }

    if (this.state === 'PAUSED' || this.state === 'GAMEOVER') {
      return;
    }

    if (this.state === 'DYING') {
      this.particles.update(rawDt, this.worldSpeed * 0.25);
      this.deathDelay -= rawDt;
      if (this.deathDelay <= 0) {
        this.state = 'GAMEOVER';
        const isNewRecord = this.storage.recordRun({
          score: this.score,
          distance: this.distanceMeters,
          time: this.survivalTime,
        });
        this.ui.showGameOver({
          score: this.score,
          bestScore: this.storage.data.bestScore,
          distance: this.distanceMeters,
          time: this.survivalTime,
          isNewRecord,
        });
      }
      return;
    }

    // PLAYING state
    this.survivalTime += rawDt;
    const wasGlitchActive = this.ability.active;
    this.ability.update(rawDt);

    if (wasGlitchActive && !this.ability.active) {
      this.audio.setAmbienceMood(false, this.environment.sectorIndex);
    }

    const simDt = rawDt * this.ability.timeScale;
    this.worldSpeed = Math.min(
      CONFIG.PHYSICS.maxSpeed,
      CONFIG.PHYSICS.baseSpeed + this.survivalTime * CONFIG.PHYSICS.speedRampPerSecond
    );

    const difficulty = Math.min(
      1,
      (this.worldSpeed - CONFIG.PHYSICS.baseSpeed) /
        (CONFIG.PHYSICS.maxSpeed - CONFIG.PHYSICS.baseSpeed)
    );

    const distDeltaMeters = (this.worldSpeed * simDt) / CONFIG.PHYSICS.pixelsPerMeter;
    this.distanceMeters += distDeltaMeters;
    this.score = this.distanceMeters * CONFIG.SCORING.pointsPerMeter + this.bonusScore;

    const sectorChanged = this.environment.update(
      simDt,
      this.worldSpeed,
      this.distanceMeters,
      this.ability.active,
      reducedMotion,
      this.width
    );

    if (sectorChanged) {
      this.ui.showToast(`SECTOR // ${sectorChanged.name}`);
      this.audio.setAmbienceMood(this.ability.active, this.environment.sectorIndex);
    }

    this.obstacles.update(simDt, this.worldSpeed, this.width, this.groundY, difficulty);

    if (rawDt > 0.025) {
      this.slowFrameCount += 1;
      if (this.slowFrameCount > 18 && !this.lowPerfMode) {
        this.lowPerfMode = true;
        this.particles.maxParticles = 45;
      }
    } else if (this.slowFrameCount > 0) {
      this.slowFrameCount -= 1;
    }

    const { fellInGap } = this.player.update(
      simDt,
      this.groundY,
      this.obstacles.gaps,
      this.worldSpeed,
      this.ability.active,
      this.particles,
      this.audio,
      this.lowPerfMode
    );

    this.particles.update(simDt, this.worldSpeed);

    if (fellInGap) {
      this._triggerDeath();
      return;
    }

    const { hitObstacle, phasedCount, collectedFragments } =
      this.obstacles.checkInteractions(this.player.getHitbox(), this.ability.active);

    if (hitObstacle) {
      this._triggerDeath();
      return;
    }

    if (phasedCount > 0) {
      this.bonusScore += phasedCount * CONFIG.GLITCH.phaseBonusScore;
      this.particles.emitPhase(
        this.player.x + this.player.w * 0.5,
        this.player.y + this.player.h * 0.5
      );
      this.audio.playPhasePass();
      this.input.rumble(60, 0.2, 0.08);
      this.ui.pulseScore();
      this.ui.showToast(`PHASE +${phasedCount * CONFIG.GLITCH.phaseBonusScore}`);
    }

    if (collectedFragments.length > 0) {
      for (let i = 0; i < collectedFragments.length; i++) {
        const f = collectedFragments[i];
        this.bonusScore += CONFIG.SCORING.fragmentPoints;
        this.ability.addEnergy(CONFIG.GLITCH.fragmentEnergy);
        this.particles.emitCollect(f.x, f.y);
      }
      this.audio.playCollect();
      this.ui.pulseScore();
    }

    this.ui.updateHUD(
      this.score,
      this.distanceMeters,
      this.ability.energyPercent,
      this.ability.isReady,
      this.ability.active,
      this.environment.currentSector.name
    );
  }

  _render() {
    const ctx = this.ctx;
    const reducedMotion = this.storage.data.settings.reducedMotion || this.lowPerfMode;

    ctx.save();

    if (this.shakeTimer > 0 && !reducedMotion) {
      const mag = this.shakeIntensity * (this.shakeTimer / 0.32);
      ctx.translate(
        (Math.random() - 0.5) * mag * 2,
        (Math.random() - 0.5) * mag * 2
      );
    }

    this.environment.renderBackground(
      ctx,
      this.width,
      this.height,
      this.groundY,
      this.ability.active,
      reducedMotion
    );

    this.environment.renderGround(
      ctx,
      this.width,
      this.height,
      this.groundY,
      this.obstacles.gaps,
      this.ability.active
    );

    if (this.state !== 'MENU') {
      this.obstacles.render(ctx, this.ability.active);
    }

    this.particles.render(ctx);
    this.player.render(ctx, this.ability.active, reducedMotion);

    if (this.ability.activationFlash > 0 && !reducedMotion) {
      ctx.fillStyle = `rgba(182, 255, 0, ${this.ability.activationFlash * 0.14})`;
      ctx.fillRect(0, 0, this.width, this.height);
    }

    ctx.restore();
  }
}
