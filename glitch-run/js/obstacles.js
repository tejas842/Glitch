import { CONFIG } from './config.js';
import { aabbOverlap, circleRectOverlap, computeJumpArc } from './physics.js';

export class ObstacleManager {
  constructor() {
    this.obstacles = [];
    this.gaps = [];
    this.fragments = [];

    // Object pools to avoid GC churn on mobile browsers
    this.obstaclePool = [];
    this.gapPool = [];
    this.fragmentPool = [];

    this.nextChunkX = 460;
    this.lastPattern = -1;
    this.animTime = 0;
  }

  reset() {
    this.forgetAll();
    this.nextChunkX = 460;
    this.lastPattern = -1;
    this.animTime = 0;
  }

  forgetAll() {
    while (this.obstacles.length) this.obstaclePool.push(this.obstacles.pop());
    while (this.gaps.length) this.gapPool.push(this.gaps.pop());
    while (this.fragments.length) this.fragmentPool.push(this.fragments.pop());
  }

  forgetBefore(cutoffX) {
    for (let i = this.obstacles.length - 1; i >= 0; i--) {
      const o = this.obstacles[i];
      if (o.x + o.w < cutoffX) {
        this.obstaclePool.push(o);
        this.obstacles[i] = this.obstacles[this.obstacles.length - 1];
        this.obstacles.pop();
      }
    }

    for (let i = this.gaps.length - 1; i >= 0; i--) {
      const g = this.gaps[i];
      if (g.x + g.w < cutoffX) {
        this.gapPool.push(g);
        this.gaps[i] = this.gaps[this.gaps.length - 1];
        this.gaps.pop();
      }
    }

    for (let i = this.fragments.length - 1; i >= 0; i--) {
      const f = this.fragments[i];
      if (f.collected || f.x + f.r < cutoffX) {
        this.fragmentPool.push(f);
        this.fragments[i] = this.fragments[this.fragments.length - 1];
        this.fragments.pop();
      }
    }
  }

  _allocObstacle(props) {
    const obj = this.obstaclePool.length ? this.obstaclePool.pop() : {};
    obj.type = props.type;
    obj.x = props.x;
    obj.y = props.y;
    obj.baseY = props.baseY !== undefined ? props.baseY : props.y;
    obj.w = props.w;
    obj.h = props.h;
    obj.amp = props.amp !== undefined ? props.amp : 0;
    obj.freq = props.freq !== undefined ? props.freq : 0;
    obj.phase = props.phase !== undefined ? props.phase : 0;
    obj.phaseable = props.phaseable !== undefined ? props.phaseable : true;
    obj.phased = false;
    return obj;
  }

  _allocGap(x, w) {
    const obj = this.gapPool.length ? this.gapPool.pop() : {};
    obj.x = x;
    obj.w = w;
    return obj;
  }

  _allocFragment(x, y) {
    const obj = this.fragmentPool.length ? this.fragmentPool.pop() : {};
    obj.x = x;
    obj.y = y;
    obj.r = 8;
    obj.rot = Math.random() * Math.PI;
    obj.collected = false;
    return obj;
  }

  update(dt, worldSpeed, canvasWidth, groundY, difficulty) {
    this.animTime += dt;
    const dx = worldSpeed * dt;
    this.nextChunkX -= dx;

    for (let i = 0; i < this.obstacles.length; i++) {
      const o = this.obstacles[i];
      o.x -= dx;
      if (o.type === 'MOVER') {
        o.y = o.baseY + Math.sin(this.animTime * o.freq + o.phase) * o.amp;
      }
    }

    for (let i = 0; i < this.gaps.length; i++) {
      this.gaps[i].x -= dx;
    }

    for (let i = 0; i < this.fragments.length; i++) {
      const f = this.fragments[i];
      f.x -= dx;
      f.rot += dt * 3.2;
    }

    // Immediately forget passed area behind the left screen edge
    this.forgetBefore(-36);

    // Stream only the next upcoming play chunk within bounded lookahead
    const lookaheadLimit = canvasWidth + 360;
    while (this.nextChunkX < lookaheadLimit) {
      this.nextChunkX = this._streamNextChunk(
        Math.max(this.nextChunkX, canvasWidth + 60),
        groundY,
        worldSpeed,
        difficulty
      );
    }
  }

  _streamNextChunk(spawnX, groundY, worldSpeed, difficulty) {
    const arc = computeJumpArc(
      worldSpeed,
      CONFIG.PHYSICS.jumpVelocity,
      CONFIG.PHYSICS.gravity
    );

    const reactionSec = Math.max(0.5, 0.86 - difficulty * 0.34);
    const minSpacing = Math.max(250, worldSpeed * reactionSec);

    const maxPattern = difficulty < 0.2 ? 3 : difficulty < 0.5 ? 5 : 6;
    let pattern = Math.floor(Math.random() * (maxPattern + 1));
    if (pattern === this.lastPattern) {
      pattern = (pattern + 1) % (maxPattern + 1);
    }
    this.lastPattern = pattern;

    let patternWidth = 0;

    switch (pattern) {
      case 0: {
        const w = 32 + Math.floor(Math.random() * 18);
        const h = 42 + Math.floor(Math.random() * Math.min(34, 16 + difficulty * 26));
        this.obstacles.push(
          this._allocObstacle({ type: 'BLOCK', x: spawnX, y: groundY - h, w, h })
        );
        this._spawnFragmentArc(spawnX + w * 0.5, groundY - h - 54, 3, 44);
        patternWidth = w;
        break;
      }

      case 1: {
        const w = 54 + Math.floor(Math.random() * 24);
        const h = 28 + Math.floor(Math.random() * 12);
        this.obstacles.push(
          this._allocObstacle({ type: 'LOW_BARRIER', x: spawnX, y: groundY - h, w, h })
        );
        this.fragments.push(this._allocFragment(spawnX + w * 0.5, groundY - h - 52));
        patternWidth = w;
        break;
      }

      case 2: {
        const maxSafeGap = Math.min(185, arc.horizontalDistance * 0.5);
        const minGap = Math.min(95, maxSafeGap * 0.72);
        const gapW = Math.round(minGap + Math.random() * (maxSafeGap - minGap));
        this.gaps.push(this._allocGap(spawnX, gapW));
        this._spawnFragmentArc(spawnX + gapW * 0.5, groundY - 76, 3, 42);
        patternWidth = gapW + 95;
        break;
      }

      case 3: {
        const w = 68 + Math.floor(Math.random() * 34);
        const h = 28;
        const clearance = CONFIG.PLAYER.height + 22;
        this.obstacles.push(
          this._allocObstacle({
            type: 'ELEVATED',
            x: spawnX,
            y: groundY - clearance - h,
            w,
            h,
          })
        );
        this.fragments.push(this._allocFragment(spawnX + w * 0.5, groundY - 24));
        patternWidth = w;
        break;
      }

      case 4: {
        const w = 30;
        const h = 40;
        const amp = 32;
        const baseY = groundY - h - 46;
        this.obstacles.push(
          this._allocObstacle({
            type: 'MOVER',
            x: spawnX,
            y: baseY,
            baseY,
            w,
            h,
            amp,
            freq: 2.6 + difficulty * 1.1,
            phase: Math.random() * Math.PI * 2,
          })
        );
        this.fragments.push(this._allocFragment(spawnX + w * 0.5, groundY - 24));
        patternWidth = w + 20;
        break;
      }

      case 5: {
        const w1 = 44;
        const h1 = 32;
        const interGap = Math.max(220, worldSpeed * 0.58);
        const w2 = 34;
        const h2 = 54;
        this.obstacles.push(
          this._allocObstacle({ type: 'LOW_BARRIER', x: spawnX, y: groundY - h1, w: w1, h: h1 })
        );
        this.obstacles.push(
          this._allocObstacle({
            type: 'BLOCK',
            x: spawnX + w1 + interGap,
            y: groundY - h2,
            w: w2,
            h: h2,
          })
        );
        this.fragments.push(
          this._allocFragment(spawnX + w1 + interGap * 0.5, groundY - 26)
        );
        patternWidth = w1 + interGap + w2;
        break;
      }

      case 6: {
        const w = 40;
        const h = 72;
        this.obstacles.push(
          this._allocObstacle({ type: 'BLOCK', x: spawnX, y: groundY - h, w, h })
        );
        this.fragments.push(this._allocFragment(spawnX + w * 0.5, groundY - h - 42));
        patternWidth = w + 30;
        break;
      }
    }

    const variance = Math.random() * 140;
    return spawnX + patternWidth + minSpacing + variance;
  }

  _spawnFragmentArc(centerX, peakY, count, spacing) {
    const half = (count - 1) / 2;
    for (let i = 0; i < count; i++) {
      const offset = i - half;
      this.fragments.push(
        this._allocFragment(centerX + offset * spacing, peakY + offset * offset * 14)
      );
    }
  }

  checkInteractions(playerHitbox, glitchActive) {
    let hitObstacle = false;
    let phasedCount = 0;
    const collectedFragments = [];

    for (let i = 0; i < this.obstacles.length; i++) {
      const o = this.obstacles[i];
      if (aabbOverlap(playerHitbox, o)) {
        if (glitchActive && o.phaseable) {
          if (!o.phased) {
            o.phased = true;
            phasedCount += 1;
          }
        } else {
          hitObstacle = true;
          break;
        }
      }
    }

    for (let i = 0; i < this.fragments.length; i++) {
      const f = this.fragments[i];
      if (!f.collected && circleRectOverlap(f.x, f.y, f.r + 6, playerHitbox)) {
        f.collected = true;
        collectedFragments.push(f);
      }
    }

    return { hitObstacle, phasedCount, collectedFragments };
  }

  render(ctx, glitchActive) {
    for (let i = 0; i < this.obstacles.length; i++) {
      const o = this.obstacles[i];
      ctx.save();

      if (glitchActive && o.phaseable) {
        ctx.strokeStyle = o.phased ? CONFIG.COLORS.accent : 'rgba(255, 255, 255, 0.55)';
        ctx.lineWidth = 1.6;
        ctx.setLineDash([5, 4]);
        ctx.strokeRect(o.x + 1, o.y + 1, o.w - 2, o.h - 2);
        ctx.fillStyle = o.phased
          ? 'rgba(182, 255, 0, 0.14)'
          : 'rgba(255, 255, 255, 0.05)';
        ctx.fillRect(o.x, o.y, o.w, o.h);
      } else {
        ctx.fillStyle = '#141418';
        ctx.fillRect(o.x, o.y, o.w, o.h);

        ctx.strokeStyle = CONFIG.COLORS.fg;
        ctx.lineWidth = 2;
        ctx.strokeRect(o.x + 1, o.y + 1, o.w - 2, o.h - 2);

        ctx.fillStyle = CONFIG.COLORS.danger;
        if (o.type === 'ELEVATED') {
          ctx.fillRect(o.x + 2, o.y + o.h - 4, o.w - 4, 2.5);
        } else if (o.type === 'MOVER') {
          ctx.fillRect(o.x + 2, o.y + 2, o.w - 4, 2.5);
          ctx.fillRect(o.x + 2, o.y + o.h - 4.5, o.w - 4, 2.5);
        } else {
          ctx.fillRect(o.x + 2, o.y + 2, o.w - 4, 3);
        }
      }

      ctx.restore();
    }

    for (let i = 0; i < this.fragments.length; i++) {
      const f = this.fragments[i];
      if (f.collected) continue;

      ctx.save();
      ctx.translate(f.x, f.y);
      ctx.rotate(f.rot);

      ctx.fillStyle = CONFIG.COLORS.accent;
      ctx.beginPath();
      ctx.moveTo(0, -f.r);
      ctx.lineTo(f.r * 0.72, 0);
      ctx.lineTo(0, f.r);
      ctx.lineTo(-f.r * 0.72, 0);
      ctx.closePath();
      ctx.fill();

      ctx.strokeStyle = 'rgba(182, 255, 0, 0.35)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(0, -f.r * 1.45);
      ctx.lineTo(f.r * 1.05, 0);
      ctx.lineTo(0, f.r * 1.45);
      ctx.lineTo(-f.r * 1.05, 0);
      ctx.closePath();
      ctx.stroke();

      ctx.restore();
    }
  }
}
