import { CONFIG } from './config.js';

export class ParticleSystem {
  constructor(maxParticles = 120) {
    this.maxParticles = maxParticles;
    this.particles = [];
    this.pool = [];
    this.ghosts = [];
  }

  reset() {
    while (this.particles.length) this.pool.push(this.particles.pop());
    this.ghosts.length = 0;
  }

  emit(x, y, options = {}) {
    const count = (options.count !== undefined ? options.count : 6);
    for (let i = 0; i < count; i++) {
      let p;
      if (this.particles.length >= this.maxParticles) {
        p = this.particles.shift();
      } else {
        p = this.pool.length ? this.pool.pop() : {};
      }
      const angle =
        options.angle !== undefined
          ? options.angle + (Math.random() - 0.5) * ((options.spread !== undefined ? options.spread : 1.2))
          : Math.random() * Math.PI * 2;
      const speed =
        ((options.minSpeed !== undefined ? options.minSpeed : 40)) +
        Math.random() * (((options.maxSpeed !== undefined ? options.maxSpeed : 180)) - ((options.minSpeed !== undefined ? options.minSpeed : 40)));

      p.x = x + (Math.random() - 0.5) * ((options.jitterX !== undefined ? options.jitterX : 4));
      p.y = y + (Math.random() - 0.5) * ((options.jitterY !== undefined ? options.jitterY : 4));
      p.vx = Math.cos(angle) * speed + ((options.inheritVx !== undefined ? options.inheritVx : 0));
      p.vy = Math.sin(angle) * speed;
      p.size = ((options.minSize !== undefined ? options.minSize : 2)) + Math.random() * (((options.maxSize !== undefined ? options.maxSize : 5)) - ((options.minSize !== undefined ? options.minSize : 2)));
      p.life = ((options.minLife !== undefined ? options.minLife : 0.22)) + Math.random() * (((options.maxLife !== undefined ? options.maxLife : 0.5)) - ((options.minLife !== undefined ? options.minLife : 0.22)));
      p.maxLife = p.life;
      p.color = (options.color !== undefined ? options.color : CONFIG.COLORS.fg);
      p.gravity = (options.gravity !== undefined ? options.gravity : 420);
      p.shape = (options.shape !== undefined ? options.shape : 'square');
      p.rotation = Math.random() * Math.PI;
      p.vRot = (Math.random() - 0.5) * 8;
      this.particles.push(p);
    }
  }

  emitJump(x, y) {
    this.emit(x, y, {
      count: 8,
      angle: -Math.PI / 2,
      spread: 2.2,
      minSpeed: 50,
      maxSpeed: 160,
      minSize: 2,
      maxSize: 4,
      minLife: 0.18,
      maxLife: 0.34,
      color: CONFIG.COLORS.fg,
      gravity: 300,
    });
  }

  emitLand(x, y) {
    this.emit(x, y, {
      count: 10,
      angle: Math.PI,
      spread: 0.7,
      minSpeed: 70,
      maxSpeed: 210,
      minSize: 2,
      maxSize: 3.5,
      minLife: 0.14,
      maxLife: 0.28,
      color: CONFIG.COLORS.muted,
      gravity: 160,
      jitterX: 12,
    });
  }

  emitCollect(x, y) {
    this.emit(x, y, {
      count: 12,
      minSpeed: 80,
      maxSpeed: 260,
      minSize: 2.5,
      maxSize: 5,
      minLife: 0.22,
      maxLife: 0.45,
      color: CONFIG.COLORS.accent,
      gravity: 120,
      shape: 'diamond',
    });
  }

  emitPhase(x, y) {
    this.emit(x, y, {
      count: 10,
      angle: Math.PI,
      spread: 1.4,
      minSpeed: 100,
      maxSpeed: 280,
      minSize: 2,
      maxSize: 6,
      minLife: 0.16,
      maxLife: 0.32,
      color: CONFIG.COLORS.accent,
      gravity: 0,
      shape: 'line',
    });
  }

  emitDeath(x, y) {
    this.emit(x, y, {
      count: 24,
      minSpeed: 120,
      maxSpeed: 480,
      minSize: 3,
      maxSize: 8,
      minLife: 0.4,
      maxLife: 0.9,
      color: CONFIG.COLORS.fg,
      gravity: 820,
      shape: 'diamond',
    });
    this.emit(x, y, {
      count: 12,
      minSpeed: 90,
      maxSpeed: 360,
      minSize: 2,
      maxSize: 6,
      minLife: 0.3,
      maxLife: 0.7,
      color: CONFIG.COLORS.danger,
      gravity: 600,
      shape: 'square',
    });
  }

  addGhost(x, y, w, h, color = CONFIG.COLORS.accent) {
    if (this.ghosts.length > 12) this.ghosts.shift();
    this.ghosts.push({ x, y, w, h, life: 0.22, maxLife: 0.22, color });
  }

  update(dt, worldSpeed = 0) {
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life -= dt;
      p.vy += p.gravity * dt;
      p.x += (p.vx - worldSpeed * 0.25) * dt;
      p.y += p.vy * dt;
      p.rotation += p.vRot * dt;

      if (p.life <= 0 || p.x < -30) {
        this.pool.push(p);
        this.particles[i] = this.particles[this.particles.length - 1];
        this.particles.pop();
      }
    }

    for (let i = this.ghosts.length - 1; i >= 0; i--) {
      const g = this.ghosts[i];
      g.life -= dt;
      g.x -= worldSpeed * dt;
      if (g.life <= 0 || g.x + g.w < -30) {
        this.ghosts[i] = this.ghosts[this.ghosts.length - 1];
        this.ghosts.pop();
      }
    }
  }

  render(ctx) {
    for (let i = 0; i < this.ghosts.length; i++) {
      const g = this.ghosts[i];
      const alpha = (g.life / g.maxLife) * 0.34;
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.strokeStyle = g.color;
      ctx.lineWidth = 1.5;
      ctx.translate(g.x + g.w / 2, g.y + g.h / 2);
      ctx.beginPath();
      ctx.moveTo(0, -g.h * 0.45);
      ctx.lineTo(g.w * 0.42, 0);
      ctx.lineTo(0, g.h * 0.45);
      ctx.lineTo(-g.w * 0.42, 0);
      ctx.closePath();
      ctx.stroke();
      ctx.restore();
    }

    for (let i = 0; i < this.particles.length; i++) {
      const p = this.particles[i];
      const alpha = Math.max(0, p.life / p.maxLife);
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.fillStyle = p.color;
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rotation);

      if (p.shape === 'diamond') {
        const s = p.size * 0.7;
        ctx.beginPath();
        ctx.moveTo(0, -s);
        ctx.lineTo(s, 0);
        ctx.lineTo(0, s);
        ctx.lineTo(-s, 0);
        ctx.closePath();
        ctx.fill();
      } else if (p.shape === 'line') {
        ctx.fillRect(-p.size * 1.6, -1, p.size * 3.2, 2);
      } else {
        ctx.fillRect(-p.size / 2, -p.size / 2, p.size, p.size);
      }
      ctx.restore();
    }
  }
}
