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
    this._onCanvasPointerDown = this._handleCanvasPointerDown.bind(this);
    this._onJumpBtnDown = this._handleJumpBtnDown.bind(this);
    this._onPointerUp = this._handlePointerUp.bind(this);
    this._onGlitchPointerDown = this._handleGlitchPointerDown.bind(this);
    this._onGamepadConnected = this._handleGamepadConnected.bind(this);
    this._onGamepadDisconnected = this._handleGamepadDisconnected.bind(this);

    window.addEventListener('keydown', this._onKeyDown, { passive: false });
    window.addEventListener('keyup', this._onKeyUp);
    this.canvas.addEventListener('pointerdown', this._onCanvasPointerDown, { passive: false });
    window.addEventListener('pointerup', this._onPointerUp);
    window.addEventListener('pointercancel', this._onPointerUp);

    if (this.jumpBtn) {
      this.jumpBtn.addEventListener('pointerdown', this._onJumpBtnDown, { passive: false });
    }

    if (this.glitchBtn) {
      this.glitchBtn.addEventListener('pointerdown', this._onGlitchPointerDown, { passive: false });
    }

    window.addEventListener('gamepadconnected', this._onGamepadConnected);
    window.addEventListener('gamepaddisconnected', this._onGamepadDisconnected);
  }

  _handleKeyDown(e) {
    const code = e.code;

    if (code === 'Space' || code === 'ArrowUp' || code === 'KeyW') {
      e.preventDefault();
      if (e.repeat) return;
      this.cb.onJumpPress();
      return;
    }

    if (code === 'ShiftLeft' || code === 'ShiftRight' || code === 'KeyE' || code === 'KeyX') {
      e.preventDefault();
      if (e.repeat) return;
      this.cb.onGlitchPress();
      return;
    }

    if (code === 'Escape' || code === 'KeyP') {
      e.preventDefault();
      if (e.repeat) return;
      this.cb.onPauseToggle();
      return;
    }

    if (code === 'KeyR') {
      e.preventDefault();
      if (e.repeat) return;
      this.cb.onRestartPress();
    }
  }

  _handleKeyUp(e) {
    if (e.code === 'Space' || e.code === 'ArrowUp' || e.code === 'KeyW') {
      this.cb.onJumpRelease();
    }
  }

  _handleCanvasPointerDown(e) {
    if (e.button !== undefined && e.button !== 0 && e.pointerType === 'mouse') {
      return;
    }
    e.preventDefault();
    this.jumpPointerActive = true;
    this.cb.onJumpPress();
  }

  _handleJumpBtnDown(e) {
    e.preventDefault();
    e.stopPropagation();
    this.jumpPointerActive = true;
    if (this.jumpBtn) this.jumpBtn.classList.add('pressed');
    this.cb.onJumpPress();
  }

  _handlePointerUp() {
    if (this.jumpPointerActive) {
      this.jumpPointerActive = false;
      if (this.jumpBtn) this.jumpBtn.classList.remove('pressed');
      this.cb.onJumpRelease();
    }
  }

  _handleGlitchPointerDown(e) {
    e.preventDefault();
    e.stopPropagation();
    this.cb.onGlitchPress();
  }

  _handleGamepadConnected(e) {
    this.gamepadConnected = true;
    if (this.cb.onGamepadStatus) {
      this.cb.onGamepadStatus(true, e.gamepad?.id || 'Controller');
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

    const pressed = (idx) => Boolean(pad.buttons[idx] && pad.buttons[idx].pressed);
    const axisUp = pad.axes && pad.axes.length > 1 && pad.axes[1] < -0.55;

    // Jump: A (0), D-Pad Up (12), Left Stick Up
    const jumpNow = pressed(0) || pressed(12) || axisUp;
    // Glitch: X (2), LB (4), RB (5), LT (6), RT (7)
    const glitchNow = pressed(2) || pressed(4) || pressed(5) || pressed(6) || pressed(7);
    // Pause: Start (9)
    const pauseNow = pressed(9);
    // Restart: Y (3) or Select/Back (8)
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
      pad.vibrationActuator
        .playEffect('dual-rumble', {
          startDelay: 0,
          duration: durationMs,
          weakMagnitude: weak,
          strongMagnitude: strong,
        })
        .catch(() => {});
    } catch {
      // Ignore unsupported haptics
    }
  }
}
