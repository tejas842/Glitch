import { CONFIG } from './config.js';
import { clamp } from './physics.js';

export class GlitchAbility {
  constructor() {
    this.reset();
  }

  reset() {
    this.energy = CONFIG.GLITCH.initialEnergy;
    this.active = false;
    this.cooldown = 0;
    this.activationFlash = 0;
    this.ghostTimer = 0;
  }

  get isReady() {
    return (
      !this.active &&
      this.cooldown <= 0 &&
      this.energy >= CONFIG.GLITCH.minActivationEnergy
    );
  }

  get energyPercent() {
    return (this.energy / CONFIG.GLITCH.maxEnergy) * 100;
  }

  get timeScale() {
    return this.active ? CONFIG.GLITCH.timeScale : 1.0;
  }

  tryToggle() {
    if (this.active) {
      this.deactivate();
      return { toggled: true, active: false };
    }
    if (!this.isReady) {
      return { toggled: false, active: false };
    }
    this.active = true;
    this.activationFlash = 1.0;
    return { toggled: true, active: true };
  }

  deactivate() {
    if (!this.active) return;
    this.active = false;
    this.cooldown = CONFIG.GLITCH.cooldownDuration;
  }

  addEnergy(amount) {
    this.energy = clamp(this.energy + amount, 0, CONFIG.GLITCH.maxEnergy);
  }

  update(dt) {
    if (this.activationFlash > 0) {
      this.activationFlash = Math.max(0, this.activationFlash - dt * 3.5);
    }

    if (this.active) {
      this.energy -= CONFIG.GLITCH.drainPerSecond * dt;
      if (this.energy <= 0) {
        this.energy = 0;
        this.deactivate();
      }
    } else {
      if (this.cooldown > 0) {
        this.cooldown = Math.max(0, this.cooldown - dt);
      }
      this.energy = clamp(
        this.energy + CONFIG.GLITCH.passiveRechargePerSecond * dt,
        0,
        CONFIG.GLITCH.maxEnergy
      );
    }
  }
}
