import { CONFIG } from './config.js';

const DEFAULT_DATA = {
  bestScore: 0,
  bestDistance: 0,
  bestTime: 0,
  totalRuns: 0,
  settings: {
    soundEnabled: true,
    ambienceEnabled: true,
    masterVolume: 0.75,
    reducedMotion: false,
  },
};

export class StorageManager {
  constructor() {
    this.data = this.load();
  }

  load() {
    try {
      const raw = window.localStorage.getItem(CONFIG.STORAGE_KEY);
      if (!raw) return this._clone(DEFAULT_DATA);
      const parsed = JSON.parse(raw);
      const s = parsed && parsed.settings ? parsed.settings : {};
      return {
        bestScore: Number(parsed.bestScore) || 0,
        bestDistance: Number(parsed.bestDistance) || 0,
        bestTime: Number(parsed.bestTime) || 0,
        totalRuns: Number(parsed.totalRuns) || 0,
        settings: {
          soundEnabled: typeof s.soundEnabled === 'boolean' ? s.soundEnabled : true,
          ambienceEnabled: typeof s.ambienceEnabled === 'boolean' ? s.ambienceEnabled : true,
          masterVolume:
            typeof s.masterVolume === 'number'
              ? Math.max(0, Math.min(1, s.masterVolume))
              : 0.75,
          reducedMotion: Boolean(s.reducedMotion),
        },
      };
    } catch (err) {
      return this._clone(DEFAULT_DATA);
    }
  }

  save() {
    try {
      window.localStorage.setItem(CONFIG.STORAGE_KEY, JSON.stringify(this.data));
    } catch (err) {
      // Ignore storage quota or sandbox restrictions
    }
  }

  recordRun(run) {
    const score = run.score;
    const distance = run.distance;
    const time = run.time;
    this.data.totalRuns += 1;
    let isNewRecord = false;
    if (score > this.data.bestScore) {
      this.data.bestScore = Math.floor(score);
      isNewRecord = true;
    }
    if (distance > this.data.bestDistance) {
      this.data.bestDistance = Math.floor(distance);
    }
    if (time > this.data.bestTime) {
      this.data.bestTime = time;
    }
    this.save();
    return isNewRecord;
  }

  updateSetting(key, value) {
    this.data.settings[key] = value;
    this.save();
  }

  resetRecords() {
    this.data.bestScore = 0;
    this.data.bestDistance = 0;
    this.data.bestTime = 0;
    this.data.totalRuns = 0;
    this.save();
  }

  _clone(obj) {
    return JSON.parse(JSON.stringify(obj));
  }
}
