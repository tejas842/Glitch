import { CONFIG } from './config.js';
import { lerp } from './physics.js';

export class EnvironmentSystem {
  constructor() {
    this.sectorIndex = 0;
    this.nextSectorDistance = CONFIG.ENVIRONMENTS[0].durationMeters;
    this.gridOffset = 0;
    this.time = 0;

    this.currentGridAlpha = CONFIG.ENVIRONMENTS[0].gridAlpha;
    this.currentGlitch = CONFIG.ENVIRONMENTS[0].glitchIntensity;
    this.currentMonolithAlpha = CONFIG.ENVIRONMENTS[0].monolithAlpha;
    this.currentAccentPulse = CONFIG.ENVIRONMENTS[0].accentPulse;

    // Streamed parallax monoliths: only keep active viewport + next chunk, forget behind
    this.monoliths = [];
    this.monolithPool = [];
    this.nextMonolithX = 0;
    this.glitchSlices = [];
    this._primeMonoliths(1400);
  }

  reset() {
    this.sectorIndex = 0;
    this.nextSectorDistance = CONFIG.ENVIRONMENTS[0].durationMeters;
    this.gridOffset = 0;
    this.glitchSlices.length = 0;
    this._recycleAllMonoliths();
    this._primeMonoliths(1400);
  }

  _recycleAllMonoliths() {
    while (this.monoliths.length) {
      this.monolithPool.push(this.monoliths.pop());
    }
    this.nextMonolithX = 0;
  }

  _primeMonoliths(maxX) {
    while (this.nextMonolithX < maxX) {
      const m = this.monolithPool.length ? this.monolithPool.pop() : {};
      m.w = 26 + Math.floor(Math.random() * 64);
      m.h = 64 + Math.floor(Math.random() * 170);
      m.x = this.nextMonolithX;
      m.hollow = Math.random() < 0.35;
      m.hasAccent = Math.random() < 0.28;
      this.monoliths.push(m);
      this.nextMonolithX += m.w + 55 + Math.floor(Math.random() * 110);
    }
  }

  get currentSector() {
    return CONFIG.ENVIRONMENTS[this.sectorIndex];
  }

  update(dt, worldSpeed, distanceMeters, glitchActive, reducedMotion, viewportWidth = 1280) {
    this.time += dt;
    const farDx = worldSpeed * 0.14 * dt;
    this.gridOffset = (this.gridOffset + worldSpeed * dt) % 48;
    this.nextMonolithX -= farDx;

    // Stream monoliths forward and forget anything off the left edge
    for (let i = this.monoliths.length - 1; i >= 0; i--) {
      const m = this.monoliths[i];
      m.x -= farDx;
      if (m.x + m.w < -40) {
        this.monolithPool.push(m);
        this.monoliths[i] = this.monoliths[this.monoliths.length - 1];
        this.monoliths.pop();
      }
    }
    this._primeMonoliths(viewportWidth + 260);

    let sectorChanged = null;
    if (distanceMeters >= this.nextSectorDistance) {
      this.sectorIndex = (this.sectorIndex + 1) % CONFIG.ENVIRONMENTS.length;
      this.nextSectorDistance =
        distanceMeters + CONFIG.ENVIRONMENTS[this.sectorIndex].durationMeters;
      // Forget stale glitch slices from the previous sector
      this.glitchSlices.length = 0;
      sectorChanged = this.currentSector;
    }

    const target = this.currentSector;
    const rate = Math.min(1, dt * 1.8);
    this.currentGridAlpha = lerp(this.currentGridAlpha, target.gridAlpha, rate);
    this.currentGlitch = lerp(this.currentGlitch, target.glitchIntensity, rate);
    this.currentMonolithAlpha = lerp(this.currentMonolithAlpha, target.monolithAlpha, rate);
    this.currentAccentPulse = lerp(this.currentAccentPulse, target.accentPulse, rate);

    const effectiveGlitch = reducedMotion ? 0 : Math.max(this.currentGlitch, glitchActive ? 0.85 : 0);
    for (let i = this.glitchSlices.length - 1; i >= 0; i--) {
      this.glitchSlices[i].life -= dt;
      if (this.glitchSlices[i].life <= 0) {
        this.glitchSlices[i] = this.glitchSlices[this.glitchSlices.length - 1];
        this.glitchSlices.pop();
      }
    }

    if (effectiveGlitch > 0.08 && this.glitchSlices.length < 6 && Math.random() < effectiveGlitch * dt * 8) {
      this.glitchSlices.push({
        yRatio: 0.08 + Math.random() * 0.72,
        h: 1 + Math.random() * 4,
        wRatio: 0.12 + Math.random() * 0.45,
        xRatio: Math.random() * 0.85,
        color:
          glitchActive || Math.random() < 0.55
            ? CONFIG.COLORS.accent
            : target.id === 'OVERLOAD'
              ? CONFIG.COLORS.danger
              : CONFIG.COLORS.fg,
        alpha: 0.14 + Math.random() * 0.25,
        life: 0.06 + Math.random() * 0.14,
      });
    }

    return sectorChanged;
  }

  renderBackground(ctx, width, height, groundY, glitchActive, reducedMotion) {
    const sector = this.currentSector;
    ctx.fillStyle = sector.bg;
    ctx.fillRect(0, 0, width, height);

    if (this.currentGridAlpha > 0.02) {
      const spacing = 48;
      ctx.save();
      ctx.strokeStyle = `rgba(255, 255, 255, ${this.currentGridAlpha * 0.22})`;
      ctx.lineWidth = 1;
      ctx.beginPath();

      for (let x = -this.gridOffset; x < width; x += spacing) {
        ctx.moveTo(x, 0);
        ctx.lineTo(x, groundY);
      }
      for (let y = groundY - spacing; y > 0; y -= spacing) {
        ctx.moveTo(0, y);
        ctx.lineTo(width, y);
      }
      ctx.stroke();

      ctx.fillStyle = `rgba(255, 255, 255, ${this.currentGridAlpha * 0.42})`;
      for (let x = -this.gridOffset; x < width; x += spacing * 2) {
        for (let y = groundY - spacing; y > 0; y -= spacing * 2) {
          ctx.fillRect(x - 1, y - 1, 2, 2);
        }
      }
      ctx.restore();
    }

    if (this.currentMonolithAlpha > 0.01) {
      ctx.save();
      for (let i = 0; i < this.monoliths.length; i++) {
        const m = this.monoliths[i];
        if (m.x > width + 20) continue;

        const my = groundY - m.h;
        if (m.hollow) {
          ctx.strokeStyle = `rgba(255, 255, 255, ${this.currentMonolithAlpha * 1.15})`;
          ctx.lineWidth = 1;
          ctx.strokeRect(m.x, my, m.w, m.h);
        } else {
          ctx.fillStyle = `rgba(255, 255, 255, ${this.currentMonolithAlpha * 0.65})`;
          ctx.fillRect(m.x, my, m.w, m.h);
        }

        if (m.hasAccent && (this.currentAccentPulse > 0.05 || glitchActive)) {
          ctx.fillStyle =
            sector.id === 'OVERLOAD' && !glitchActive
              ? `rgba(255, 59, 59, ${0.25 + this.currentAccentPulse * 0.3})`
              : `rgba(182, 255, 0, ${0.22 + this.currentAccentPulse * 0.35})`;
          ctx.fillRect(m.x, my, m.w, 2);
        }
      }
      ctx.restore();
    }

    if (!reducedMotion && this.glitchSlices.length > 0) {
      ctx.save();
      for (let i = 0; i < this.glitchSlices.length; i++) {
        const s = this.glitchSlices[i];
        ctx.globalAlpha = s.alpha;
        ctx.fillStyle = s.color;
        ctx.fillRect(s.xRatio * width, s.yRatio * groundY, s.wRatio * width, s.h);
      }
      ctx.restore();
    }

    if (glitchActive) {
      ctx.save();
      ctx.strokeStyle = 'rgba(182, 255, 0, 0.35)';
      ctx.lineWidth = 3;
      ctx.strokeRect(1.5, 1.5, width - 3, height - 3);
      ctx.restore();
    }
  }

  renderGround(ctx, width, height, groundY, gaps, glitchActive) {
    ctx.save();
    const sortedGaps = gaps.length > 1 ? gaps.slice().sort((a, b) => a.x - b.x) : gaps;
    let cursor = 0;

    const drawSegment = (x1, x2) => {
      if (x2 <= x1) return;
      const segW = x2 - x1;
      ctx.fillStyle = '#09090B';
      ctx.fillRect(x1, groundY, segW, height - groundY);

      ctx.fillStyle = glitchActive ? CONFIG.COLORS.accent : CONFIG.COLORS.fg;
      ctx.fillRect(x1, groundY, segW, 2);

      ctx.fillStyle = 'rgba(255, 255, 255, 0.14)';
      const step = 36;
      const startTick = Math.ceil((x1 + this.gridOffset) / step) * step - this.gridOffset;
      for (let tx = startTick; tx < x2; tx += step) {
        if (tx >= x1) {
          ctx.fillRect(tx, groundY + 8, 1, 6);
        }
      }
    };

    for (let i = 0; i < sortedGaps.length; i++) {
      const g = sortedGaps[i];
      drawSegment(cursor, g.x);

      ctx.fillStyle = 'rgba(255, 59, 59, 0.38)';
      ctx.fillRect(g.x, groundY, 2, 18);
      ctx.fillRect(g.x + g.w - 2, groundY, 2, 18);

      cursor = Math.max(cursor, g.x + g.w);
    }
    drawSegment(cursor, width + 40);
    ctx.restore();
  }
}
