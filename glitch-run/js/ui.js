export class UIController {
  constructor(storage, audio, actions) {
    this.storage = storage;
    this.audio = audio;
    this.actions = actions;

    this.returnScreen = 'MENU';
    this.resetArmed = false;
    this.resetTimer = null;
    this.toastTimer = null;

    this.lastScoreStr = '';
    this.lastDistStr = '';
    this.lastEnergyInt = -1;
    this.lastGlitchState = '';

    this.els = {
      hud: document.getElementById('hud'),
      hudScore: document.getElementById('hud-score'),
      hudDistance: document.getElementById('hud-distance'),
      hudSectorName: document.getElementById('hud-sector-name'),
      hudGamepad: document.getElementById('hud-gamepad'),
      hudEnergyFill: document.getElementById('hud-energy-fill'),
      hudEnergyPct: document.getElementById('hud-energy-pct'),
      hudToast: document.getElementById('hud-toast'),
      btnPause: document.getElementById('btn-pause'),
      btnJump: document.getElementById('btn-jump'),
      btnGlitch: document.getElementById('btn-glitch'),

      screenMenu: document.getElementById('screen-menu'),
      screenPause: document.getElementById('screen-pause'),
      screenGameover: document.getElementById('screen-gameover'),
      screenHowto: document.getElementById('screen-howto'),
      screenSettings: document.getElementById('screen-settings'),
      screenRotate: document.getElementById('screen-rotate'),
      btnLockLandscape: document.getElementById('btn-lock-landscape'),

      menuUpdateCard: document.getElementById('menu-update-card'),
      updateCardTitle: document.getElementById('update-card-title'),
      updateCardSize: document.getElementById('update-card-size'),
      btnUpdateNow: document.getElementById('btn-update-now'),
      updateProgressWrap: document.getElementById('update-progress-wrap'),
      updateProgressFill: document.getElementById('update-progress-fill'),

      menuBestScore: document.getElementById('menu-best-score'),
      menuBestDist: document.getElementById('menu-best-dist'),
      btnPlay: document.getElementById('btn-play'),
      btnHowto: document.getElementById('btn-howto'),
      btnSettings: document.getElementById('btn-settings'),

      btnResume: document.getElementById('btn-resume'),
      btnPauseRestart: document.getElementById('btn-pause-restart'),
      btnPauseSettings: document.getElementById('btn-pause-settings'),
      btnPauseMenu: document.getElementById('btn-pause-menu'),

      gameoverBadge: document.getElementById('gameover-badge'),
      goScore: document.getElementById('go-score'),
      goBest: document.getElementById('go-best'),
      goDistance: document.getElementById('go-distance'),
      goTime: document.getElementById('go-time'),
      btnRestart: document.getElementById('btn-restart'),
      btnGoMenu: document.getElementById('btn-go-menu'),

      btnHowtoClose: document.getElementById('btn-howto-close'),
      btnHowtoOk: document.getElementById('btn-howto-ok'),

      btnSettingsClose: document.getElementById('btn-settings-close'),
      btnSettingsDone: document.getElementById('btn-settings-done'),
      toggleSound: document.getElementById('toggle-sound'),
      toggleAmbience: document.getElementById('toggle-ambience'),
      toggleMotion: document.getElementById('toggle-motion'),
      sliderVolume: document.getElementById('slider-volume'),
      volumeLabel: document.getElementById('volume-label'),
      btnResetData: document.getElementById('btn-reset-data'),
      resetStatus: document.getElementById('reset-status'),
    };

    this._bindEvents();
    this.syncSettingsUI();
    this.refreshMenuRecords();
  }

  _bindEvents() {
    const click = (el, fn) => {
      if (!el) return;
      el.addEventListener('click', () => {
        this.audio.unlock();
        this.audio.playClick();
        fn();
      });
    };

    click(this.els.btnPlay, () => this.actions.startGame());
    click(this.els.btnHowto, () => this.openModal('HOWTO', 'MENU'));
    click(this.els.btnSettings, () => this.openModal('SETTINGS', 'MENU'));

    click(this.els.btnPause, () => this.actions.togglePause());
    click(this.els.btnResume, () => this.actions.resumeGame());
    click(this.els.btnPauseRestart, () => this.actions.startGame());
    click(this.els.btnPauseSettings, () => this.openModal('SETTINGS', 'PAUSED'));
    click(this.els.btnPauseMenu, () => this.actions.returnToMenu());

    click(this.els.btnRestart, () => this.actions.startGame());
    click(this.els.btnGoMenu, () => this.actions.returnToMenu());

    click(this.els.btnHowtoClose, () => this.closeModal());
    click(this.els.btnHowtoOk, () => this.closeModal());
    click(this.els.btnSettingsClose, () => this.closeModal());
    click(this.els.btnSettingsDone, () => this.closeModal());

    click(this.els.btnUpdateNow, () => {
      if (this.actions.applyUpdate) {
        this.actions.applyUpdate();
      }
    });

    click(this.els.btnLockLandscape, () => {
      if (this.actions.requestLandscape) {
        this.actions.requestLandscape();
      }
    });

    click(this.els.toggleSound, () => {
      const next = !this.storage.data.settings.soundEnabled;
      this.storage.updateSetting('soundEnabled', next);
      this.audio.applySettings(this.storage.data.settings);
      this.syncSettingsUI();
    });

    click(this.els.toggleAmbience, () => {
      const next = !this.storage.data.settings.ambienceEnabled;
      this.storage.updateSetting('ambienceEnabled', next);
      this.audio.applySettings(this.storage.data.settings);
      this.syncSettingsUI();
    });

    click(this.els.toggleMotion, () => {
      const next = !this.storage.data.settings.reducedMotion;
      this.storage.updateSetting('reducedMotion', next);
      this.syncSettingsUI();
    });

    if (this.els.sliderVolume) {
      this.els.sliderVolume.addEventListener('input', (e) => {
        this.audio.unlock();
        const pct = Number(e.target.value);
        this.storage.updateSetting('masterVolume', pct / 100);
        this.audio.applySettings(this.storage.data.settings);
        this.els.volumeLabel.textContent = `${pct}%`;
      });
    }

    click(this.els.btnResetData, () => {
      if (!this.resetArmed) {
        this.resetArmed = true;
        this.els.btnResetData.textContent = 'CONFIRM';
        this.els.resetStatus.textContent = 'Click again to erase records';
        clearTimeout(this.resetTimer);
        this.resetTimer = setTimeout(() => this._disarmReset(), 3500);
      } else {
        this.storage.resetRecords();
        this.refreshMenuRecords();
        this._disarmReset();
        this.els.resetStatus.textContent = 'Records cleared';
      }
    });
  }

  _disarmReset() {
    this.resetArmed = false;
    this.els.btnResetData.textContent = 'RESET';
    this.els.resetStatus.textContent = 'Clear saved high scores';
  }

  syncSettingsUI() {
    const s = this.storage.data.settings;
    this.els.toggleSound.setAttribute('aria-checked', String(s.soundEnabled));
    this.els.toggleAmbience.setAttribute('aria-checked', String(s.ambienceEnabled));
    this.els.toggleMotion.setAttribute('aria-checked', String(s.reducedMotion));
    const pct = Math.round(s.masterVolume * 100);
    this.els.sliderVolume.value = String(pct);
    this.els.volumeLabel.textContent = `${pct}%`;
    document.body.classList.toggle('reduced-motion', s.reducedMotion);
  }

  refreshMenuRecords() {
    this.els.menuBestScore.textContent = this.storage.data.bestScore.toLocaleString();
    this.els.menuBestDist.textContent = `${this.storage.data.bestDistance}m`;
  }

  formatBytes(bytes) {
    const b = Number(bytes) || 0;
    if (b < 1024) return b + ' B';
    if (b < 1024 * 1024) return (b / 1024).toFixed(1) + ' KB';
    return (b / (1024 * 1024)).toFixed(2) + ' MB';
  }

  showUpdateAvailable(version, sizeBytes) {
    if (!this.els.menuUpdateCard) return;
    this.els.updateCardTitle.textContent = 'UPDATE v' + version;
    this.els.updateCardSize.textContent = this.formatBytes(sizeBytes);
    this.els.btnUpdateNow.textContent = 'UPDATE';
    this.els.btnUpdateNow.disabled = false;
    this.els.updateProgressWrap.classList.add('hidden');
    this.els.menuUpdateCard.classList.remove('hidden');
  }

  setUpdateProgress(pct, label) {
    if (!this.els.menuUpdateCard) return;
    this.els.updateProgressWrap.classList.remove('hidden');
    this.els.updateProgressFill.style.width = Math.max(0, Math.min(100, pct)) + '%';
    if (label) this.els.updateCardTitle.textContent = label;
    this.els.btnUpdateNow.disabled = true;
    this.els.btnUpdateNow.textContent = pct >= 100 ? 'READY' : pct + '%';
  }

  hideUpdateCard() {
    if (this.els.menuUpdateCard) {
      this.els.menuUpdateCard.classList.add('hidden');
    }
  }

  setGamepadConnected(connected) {
    if (this.els.hudGamepad) {
      this.els.hudGamepad.classList.toggle('hidden', !connected);
    }
    if (connected) {
      this.showToast('CONTROLLER CONNECTED');
    }
  }

  setPortraitBlocked(blocked) {
    if (!this.els.screenRotate) return;
    this.els.screenRotate.classList.toggle('hidden', !blocked);
    this.els.screenRotate.setAttribute('aria-hidden', String(!blocked));
  }

  _setScreenActive(target) {
    const map = {
      MENU: this.els.screenMenu,
      PAUSED: this.els.screenPause,
      GAMEOVER: this.els.screenGameover,
      HOWTO: this.els.screenHowto,
      SETTINGS: this.els.screenSettings,
    };

    Object.keys(map).forEach((key) => {
      const el = map[key];
      const active = key === target;
      el.classList.toggle('active', active);
      el.setAttribute('aria-hidden', String(!active));
    });
  }

  showScreen(state) {
    if (state === 'PLAYING') {
      this._setScreenActive(null);
      this.els.hud.classList.remove('hidden');
      this.els.hud.setAttribute('aria-hidden', 'false');
    } else if (state === 'MENU') {
      this.refreshMenuRecords();
      this._setScreenActive('MENU');
      this.els.hud.classList.add('hidden');
      this.els.hud.setAttribute('aria-hidden', 'true');
    } else if (state === 'PAUSED') {
      this._setScreenActive('PAUSED');
      this.els.hud.classList.remove('hidden');
    } else if (state === 'GAMEOVER') {
      this._setScreenActive('GAMEOVER');
      this.els.hud.classList.add('hidden');
      this.els.hud.setAttribute('aria-hidden', 'true');
    }
  }

  openModal(modalName, returnTo) {
    this.returnScreen = returnTo;
    this._disarmReset();
    this._setScreenActive(modalName);
  }

  closeModal() {
    this._disarmReset();
    this._setScreenActive(this.returnScreen);
  }

  isModalOpen() {
    return (
      this.els.screenHowto.classList.contains('active') ||
      this.els.screenSettings.classList.contains('active')
    );
  }

  updateHUD(score, distance, energyPct, isReady, isActive, sectorName) {
    const scoreStr = this._padZero(Math.floor(score), 6);
    if (scoreStr !== this.lastScoreStr) {
      this.lastScoreStr = scoreStr;
      this.els.hudScore.textContent = scoreStr;
    }

    const distStr = `${Math.floor(distance)}m`;
    if (distStr !== this.lastDistStr) {
      this.lastDistStr = distStr;
      this.els.hudDistance.textContent = distStr;
    }

    if (this.els.hudSectorName.textContent !== sectorName) {
      this.els.hudSectorName.textContent = sectorName;
    }

    const energyInt = Math.round(energyPct);
    if (energyInt !== this.lastEnergyInt) {
      this.lastEnergyInt = energyInt;
      this.els.hudEnergyFill.style.width = `${energyInt}%`;
      this.els.hudEnergyPct.textContent = `${energyInt}%`;
    }

    const glitchState = isActive ? 'active' : isReady ? 'ready' : 'idle';
    if (glitchState !== this.lastGlitchState) {
      this.lastGlitchState = glitchState;
      this.els.hudEnergyFill.classList.toggle('ready', isReady);
      this.els.hudEnergyFill.classList.toggle('active', isActive);
      this.els.btnGlitch.classList.toggle('ready', isReady);
      this.els.btnGlitch.classList.toggle('active', isActive);
      this.els.btnGlitch.disabled = !isReady && !isActive;
    }
  }

  pulseScore() {
    this.els.hudScore.classList.remove('score-pop');
    void this.els.hudScore.offsetWidth;
    this.els.hudScore.classList.add('score-pop');
  }

  showToast(message) {
    this.els.hudToast.textContent = message;
    this.els.hudToast.classList.add('visible');
    clearTimeout(this.toastTimer);
    this.toastTimer = setTimeout(() => {
      this.els.hudToast.classList.remove('visible');
    }, 1500);
  }

  showGameOver({ score, bestScore, distance, time, isNewRecord }) {
    this.els.goScore.textContent = Math.floor(score).toLocaleString();
    this.els.goBest.textContent = Math.floor(bestScore).toLocaleString();
    this.els.goDistance.textContent = `${Math.floor(distance)}m`;
    this.els.goTime.textContent = this._formatTime(time);
    this.els.gameoverBadge.classList.toggle('hidden', !isNewRecord);
    this.showScreen('GAMEOVER');
  }

  _padZero(val, len) {
    let s = String(val);
    while (s.length < len) s = '0' + s;
    return s;
  }

  _formatTime(seconds) {
    const mins = Math.floor(seconds / 60);
    const secs = Math.floor(seconds % 60);
    return `${this._padZero(mins, 2)}:${this._padZero(secs, 2)}`;
  }
}
