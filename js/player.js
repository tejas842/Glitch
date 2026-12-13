import { CONFIG } from './config.js';
import { isOverGap, lerp } from './physics.js';

export class Player {
  constructor() {
    this.w = CONFIG.PLAYER.width;
    this.h = CONFIG.PLAYER.height;
    this.reset(120, 300);
  }

  reset(x, groundY) {
    this.x = x;
    this.y = groundY - this.h;
    this.vy = 0;
    this.grounded = true;
    this.alive = true;

    this.coyoteTimer = 0;
    this.jumpBufferTimer = 0;
    this.jumpHeld = false;

    this.scaleX = 1;
    this.scaleY = 1;
    this.targetScaleX = 1;
    this.targetScaleY = 1;

    this.runPhase = 0;
    this.anticipation = 0;
    this.dustTimer = 0;
    this.ghostTimer = 0;
  }

  setHorizontalAnchor(canvasWidth) {
    const ratio =
      canvasWidth < 640
        ? CONFIG.PLAYER.xRatioMobile
        : CONFIG.PLAYER.xRatioDesktop;
    this.x = Math.round(canvasWidth * ratio);
  }

  requestJump() {
    if (!this.alive) return;
    this.jumpBufferTimer = CONFIG.PHYSICS.jumpBufferTime;
    this.jumpHeld = true;
    if (this.grounded) {
      this.anticipation = 1;
    }
  }

  releaseJump() {
    this.jumpHeld = false;
    if (this.vy < -180) {
      this.vy *= CONFIG.PHYSICS.jumpCutMultiplier;
    }
  }

  getHitbox() {
    return {
      x: this.x + CONFIG.PLAYER.hitboxInsetX,
      y: this.y + CONFIG.PLAYER.hitboxInsetY,
      w: this.w - CONFIG.PLAYER.hitboxInsetX * 2,
      h: this.h - CONFIG.PLAYER.hitboxInsetY * 2,
    };
  }

  update(dt, groundY, gaps, worldSpeed, glitchActive, particles, audio) {
    if (!this.alive) return { fellInGap: false };

    const wasGrounded = this.grounded;
    const overGap = isOverGap(this.x, this.w, gaps);

    if (this.grounded) {
      this.coyoteTimer = CONFIG.PHYSICS.coyoteTime;
    } else {
      this.coyoteTimer = Math.max(0, this.coyoteTimer - dt);
    }

    if (this.jumpBufferTimer > 0) {
      this.jumpBufferTimer = Math.max(0, this.jumpBufferTimer - dt);
    }

    // Execute buffered jump with coyote time
    if (this.jumpBufferTimer > 0 && this.coyoteTimer > 0) {
      this.vy = CONFIG.PHYSICS.jumpVelocity;
      this.grounded = false;
      this.coyoteTimer = 0;
      this.jumpBufferTimer = 0;
      this.scaleX = 0.76;
      this.scaleY = 1.28;
      particles.emitJump(this.x + this.w * 0.5, this.y + this.h);
      audio.playJump();
    }

    // Apply gravity
    if (!this.grounded || overGap) {
      if (this.grounded && overGap) {
        this.grounded = false;
      }
      this.vy = Math.min(
        CONFIG.PHYSICS.maxFallSpeed,
        this.vy + CONFIG.PHYSICS.gravity * dt
      );
      this.y += this.vy * dt;
    }

    // Ground collision check (only when not over a gap and falling from above ground)
    const feetY = this.y + this.h;
    const prevFeetY = feetY - this.vy * dt;
    if (!overGap && this.vy >= 0 && prevFeetY <= groundY + 14 && feetY >= groundY) {
      this.y = groundY - this.h;
      this.vy = 0;
      this.grounded = true;
      if (!wasGrounded) {
        this.scaleX = 1.24;
        this.scaleY = 0.78;
        particles.emitLand(this.x + this.w * 0.5, groundY);
        audio.playLand();
      }
    }

    // Squash & stretch recovery
    const spring = Math.min(1, dt * 15);
    this.scaleX = lerp(this.scaleX, 1, spring);
    this.scaleY = lerp(this.scaleY, 1, spring);
    this.anticipation = Math.max(0, this.anticipation - dt * 10);

    // Running stride phase & subtle foot dust
    if (this.grounded) {
      this.runPhase += dt * (worldSpeed / 36);
      this.dustTimer -= dt;
      if (this.dustTimer <= 0) {
        this.dustTimer = 0.16;
        particles.emit(this.x + 6, groundY - 1, {
          count: 1,
          angle: Math.PI + 0.25,
          spread: 0.4,
          minSpeed: 30,
          maxSpeed: 80,
          minSize: 1.5,
          maxSize: 2.5,
          minLife: 0.14,
          maxLife: 0.24,
          color: glitchActive ? CONFIG.COLORS.accent : 'rgba(255,255,255,0.45)',
          gravity: 80,
        });
      }
    }

    // Glitch Mode ghost trail
    if (glitchActive) {
      this.ghostTimer -= dt;
      if (this.ghostTimer <= 0) {
        this.ghostTimer = 0.032;
        particles.addGhost(this.x, this.y, this.w, this.h, CONFIG.COLORS.accent);
      }
    }

    const fellInGap = this.y > groundY + 110;
    return { fellInGap };
  }

  render(ctx, glitchActive, reducedMotion) {
    if (!this.alive) return;

    const cx = this.x + this.w * 0.5;
    const bottomY = this.y + this.h;

    const bob = this.grounded ? Math.abs(Math.sin(this.runPhase)) * 3.5 : 0;
    const lean = this.grounded ? 0.14 : Math.max(-0.2, Math.min(0.26, this.vy * 0.00035));

    ctx.save();
    ctx.translate(cx, bottomY);
    ctx.scale(this.scaleX, this.scaleY);
    ctx.translate(0, -this.h * 0.5 - bob);
    ctx.rotate(lean);

    // Subtle glitch horizontal slice offset
    const glitchShift = glitchActive && !reducedMotion ? (Math.random() - 0.5) * 4 : 0;

    // Articulated geometric runner legs (minimal crisp vectors)
    const stride = this.grounded ? Math.sin(this.runPhase) : 0.45;
    const strideOpp = this.grounded ? Math.sin(this.runPhase + Math.PI) : -0.35;
    ctx.strokeStyle = glitchActive ? CONFIG.COLORS.accent : CONFIG.COLORS.fg;
    ctx.lineWidth = 2.4;
    ctx.lineCap = 'square';

    // Back leg
    ctx.globalAlpha = 0.55;
    ctx.beginPath();
    ctx.moveTo(-2, 10);
    ctx.lineTo(-2 + strideOpp * 9, 21 - Math.max(0, strideOpp) * 4);
    ctx.stroke();

    // Front leg
    ctx.globalAlpha = 1;
    ctx.beginPath();
    ctx.moveTo(2, 10);
    ctx.lineTo(2 + stride * 10, 21 - Math.max(0, stride) * 4);
    ctx.stroke();

    // Chromatic ghost echo in Glitch Mode
    if (glitchActive && !reducedMotion) {
      ctx.save();
      ctx.globalAlpha = 0.45;
      ctx.strokeStyle = CONFIG.COLORS.accent;
      ctx.lineWidth = 1.5;
      this._drawBodyPath(ctx, -4 + glitchShift, -2);
      ctx.stroke();
      ctx.restore();
    }

    // Core geometric diamond-monolith torso
    this._drawBodyPath(ctx, glitchShift, -2);
    if (glitchActive) {
      ctx.fillStyle = 'rgba(182, 255, 0, 0.18)';
      ctx.fill();
      ctx.strokeStyle = CONFIG.COLORS.accent;
      ctx.lineWidth = 2;
      ctx.stroke();
    } else {
      ctx.fillStyle = CONFIG.COLORS.fg;
      ctx.fill();
    }

    // Inner core slit / visor
    ctx.fillStyle = glitchActive ? '#FFFFFF' : '#050505';
    ctx.fillRect(2 + glitchShift, -10, 7, 3);

    // Subtle electric lime core pulse
    ctx.fillStyle = CONFIG.COLORS.accent;
    ctx.fillRect(-3 + glitchShift, -3, 3, 6);

    ctx.restore();
  }

  _drawBodyPath(ctx, ox, oy) {
    ctx.beginPath();
    ctx.moveTo(ox, oy - 19);
    ctx.lineTo(ox + 13, oy - 5);
    ctx.lineTo(ox + 9, oy + 12);
    ctx.lineTo(ox - 9, oy + 12);
    ctx.lineTo(ox - 13, oy - 5);
    ctx.closePath();
  }
}
