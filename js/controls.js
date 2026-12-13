export class InputController {
  constructor(canvas, jumpBtn, glitchBtn, callbacks) {
    this.canvas = canvas;
    this.jumpBtn = jumpBtn;
    this.glitchBtn = glitchBtn;
    this.cb = callbacks;
    this.jumpPointerActive = false;

    this.gamepadConnected = false;
    this.prevPadJump = false;
    this.prevPadGlitch = false;
    this.prevPadPause = false;
    this.prevPadRestart = false;

    this._onKeyDown = this._handleKeyDown.bind(this);
    this._onKeyUp = this._handleKeyUp.bind(this);
    this._onCanvasDown = this._handleCanvasDown.bind(this);
    this._onJumpBtnDown = this._handleJumpBtnDown.bind(this);
    this._onInputUp = this._handleInputUp.bind(this);
    this._onGlitchDown = this._handleGlitchDown.bind(this);
    this._onGamepadConnected = this._handleGamepadConnected.bind(this);
    this._onGamepadDisconnected = this._handleGamepadDisconnected.bind(this);

    window.addEventListener('keydown', this._onKeyDown, false);
    window.addEventListener('keyup', this._onKeyUp, false);

    // Support both modern Pointer Events and Android 6 Touch/Mouse Events
    if (window.PointerEvent) {
      this.canvas.addEventListener('pointerdown', this._onCanvasDown, { passive: false });
      window.addEventListener('pointerup', this._onInputUp);
      window.addEventListener('pointercancel', this._onInputUp);
      if (this.jumpBtn) {
        this.jumpBtn.addEventListener('pointerdown', this._onJumpBtnDown, { passive: false });
      }
      if (this.glitchBtn) {
        this.glitchBtn.addEventListener('pointerdown', this._onGlitchDown, { passive: false });
      }
    } else {
      this.canvas.addEventListener('touchstart', this._onCanvasDown, false);
      this.canvas.addEventListener('mousedown', this._onCanvasDown, false);
      window.addEventListener('touchend', this._onInputUp, false);
      window.addEventListener('touchcancel', this._onInputUp, false);
      window.addEventListener('mouseup', this._onInputUp, false);
      if (this.jumpBtn) {
        this.jumpBtn.addEventListener('touchstart', this._onJumpBtnDown, false);
        this.jumpBtn.addEventListener('mousedown', this._onJumpBtnDown, false);
      }
      if (this.glitchBtn) {
        this.glitchBtn.addEventListener('touchstart', this._onGlitchDown, false);
        this.glitchBtn.addEventListener('mousedown', this._onGlitchDown, false);
      }
    }

    window.addEventListener('gamepadconnected', this._onGamepadConnected);
    window.addEventListener('gamepaddisconnected', this._onGamepadDisconnected);
  }

  _handleKeyDown(e) {
    const code = e.code || '';
    const keyCode = e.keyCode || 0;

    if (code === 'Space' || code === 'ArrowUp' || code === 'KeyW' || keyCode === 32 || keyCode === 38 || keyCode === 87) {
      e.preventDefault();
      if (e.repeat) return;
      this.cb.onJumpPress();
      return;
    }

    if (code === 'ShiftLeft' || code === 'ShiftRight' || code === 'KeyE' || code === 'KeyX' || keyCode === 16 || keyCode === 69 || keyCode === 88) {
      e.preventDefault();
      if (e.repeat) return;
      this.cb.onGlitchPress();
      return;
    }

    if (code === 'Escape' || code === 'KeyP' || keyCode === 27 || keyCode === 80) {
      e.preventDefault();
      if (e.repeat) return;
      this.cb.onPauseToggle();
      return;
    }

    if (code === 'KeyR' || keyCode === 82) {
      e.preventDefault();
      if (e.repeat) return;
      this.cb.onRestartPress();
    }
  }

  _handleKeyUp(e) {
    const code = e.code || '';
    const keyCode = e.keyCode || 0;
    if (code === 'Space' || code === 'ArrowUp' || code === 'KeyW' || keyCode === 32 || keyCode === 38 || keyCode === 87) {
      this.cb.onJumpRelease();
    }
  }

  _handleCanvasDown(e) {
    if (e.type === 'mousedown' && e.button !== 0) return;
    if (e.pointerType === 'mouse' && e.button !== undefined && e.button !== 0) return;
    if (e.cancelable !== false) e.preventDefault();
    this.jumpPointerActive = true;
    this.cb.onJumpPress();
  }

  _handleJumpBtnDown(e) {
    if (e.cancelable !== false) e.preventDefault();
    e.stopPropagation();
    this.jumpPointerActive = true;
    if (this.jumpBtn) this.jumpBtn.classList.add('pressed');
    this.cb.onJumpPress();
  }

  _handleInputUp() {
    if (this.jumpPointerActive) {
      this.jumpPointerActive = false;
      if (this.jumpBtn) this.jumpBtn.classList.remove('pressed');
      this.cb.onJumpRelease();
    }
  }

  _handleGlitchDown(e) {
    if (e.cancelable !== false) e.preventDefault();
    e.stopPropagation();
    this.cb.onGlitchPress();
  }

  _handleGamepadConnected(e) {
    this.gamepadConnected = true;
    if (this.cb.onGamepadStatus) {
      const padId = e && e.gamepad && e.gamepad.id ? e.gamepad.id : 'Controller';
      this.cb.onGamepadStatus(true, padId);
    }
  }

  _handleGamepadDisconnected() {
    const active = this._getActiveGamepad();
    this.gamepadConnected = Boolean(active);
    if (!this.gamepadConnected) {
      this.prevPadJump = false;
      this.prevPadGlitch = false;
      this.prevPadPause = false;
      this.prevPadRestart = false;
      if (this.cb.onGamepadStatus) {
        this.cb.onGamepadStatus(false, '');
      }
    }
  }

  _getActiveGamepad() {
    if (!navigator.getGamepads) return null;
    const pads = navigator.getGamepads();
    if (!pads) return null;
    for (let i = 0; i < pads.length; i++) {
      if (pads[i] && pads[i].connected) return pads[i];
    }
    return null;
  }

  pollGamepad() {
    const pad = this._getActiveGamepad();
    if (!pad) return;

    if (!this.gamepadConnected) {
      this.gamepadConnected = true;
      if (this.cb.onGamepadStatus) {
        this.cb.onGamepadStatus(true, pad.id || 'Controller');
      }
    }

    const pressed = (idx) => Boolean(pad.buttons && pad.buttons[idx] && pad.buttons[idx].pressed);
    const axisUp = Boolean(pad.axes && pad.axes.length > 1 && pad.axes[1] < -0.55);

    const jumpNow = pressed(0) || pressed(12) || axisUp;
    const glitchNow = pressed(2) || pressed(4) || pressed(5) || pressed(6) || pressed(7);
    const pauseNow = pressed(9);
    const restartNow = pressed(3) || pressed(8);

    if (jumpNow && !this.prevPadJump) {
      this.cb.onJumpPress();
    } else if (!jumpNow && this.prevPadJump) {
      this.cb.onJumpRelease();
    }

    if (glitchNow && !this.prevPadGlitch) {
      this.cb.onGlitchPress();
    }

    if (pauseNow && !this.prevPadPause) {
      this.cb.onPauseToggle();
    }

    if (restartNow && !this.prevPadRestart) {
      this.cb.onRestartPress();
    }

    this.prevPadJump = jumpNow;
    this.prevPadGlitch = glitchNow;
    this.prevPadPause = pauseNow;
    this.prevPadRestart = restartNow;
  }

  rumble(durationMs = 120, weak = 0.25, strong = 0.5) {
    const pad = this._getActiveGamepad();
    if (!pad || !pad.vibrationActuator || !pad.vibrationActuator.playEffect) return;
    try {
      const p = pad.vibrationActuator.playEffect('dual-rumble', {
        startDelay: 0,
        duration: durationMs,
        weakMagnitude: weak,
        strongMagnitude: strong,
      });
      if (p && p.catch) p.catch(() => {});
    } catch (err) {
      // Ignore unsupported haptics
    }
  }
}
