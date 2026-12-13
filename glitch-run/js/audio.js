export class AudioEngine {
  constructor(settings) {
    this.ctx = null;
    this.masterGain = null;
    this.ambienceGain = null;
    this.ambienceOsc1 = null;
    this.ambienceOsc2 = null;
    this.ambienceFilter = null;
    this.ambienceRunning = false;

    this.soundEnabled = settings.soundEnabled;
    this.ambienceEnabled = settings.ambienceEnabled;
    this.masterVolume = settings.masterVolume;
  }

  unlock() {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;
      this.ctx = new AudioCtx();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.masterVolume;
      this.masterGain.connect(this.ctx.destination);
    }

    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }

    if (this.ambienceEnabled && this.soundEnabled && !this.ambienceRunning) {
      this._startAmbience();
    }
  }

  applySettings(settings) {
    this.soundEnabled = settings.soundEnabled;
    this.ambienceEnabled = settings.ambienceEnabled;
    this.masterVolume = settings.masterVolume;

    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(
        this.soundEnabled ? this.masterVolume : 0,
        this.ctx.currentTime,
        0.04
      );
    }

    if (this.ambienceEnabled && this.soundEnabled) {
      if (this.ctx && !this.ambienceRunning) {
        this._startAmbience();
      } else if (this.ambienceGain && this.ctx) {
        this.ambienceGain.gain.setTargetAtTime(0.08, this.ctx.currentTime, 0.15);
      }
    } else if (this.ambienceGain && this.ctx) {
      this.ambienceGain.gain.setTargetAtTime(0.0001, this.ctx.currentTime, 0.12);
    }
  }

  setAmbienceMood(glitchActive, sectorIndex) {
    if (!this.ambienceFilter || !this.ctx || !this.ambienceRunning) return;
    const baseFreqs = [130, 175, 220, 95];
    const target = glitchActive ? 420 : baseFreqs[sectorIndex % baseFreqs.length];
    this.ambienceFilter.frequency.setTargetAtTime(target, this.ctx.currentTime, 0.25);
  }

  _startAmbience() {
    if (!this.ctx || !this.masterGain || this.ambienceRunning) return;
    try {
      const now = this.ctx.currentTime;
      this.ambienceFilter = this.ctx.createBiquadFilter();
      this.ambienceFilter.type = 'lowpass';
      this.ambienceFilter.frequency.setValueAtTime(130, now);
      this.ambienceFilter.Q.setValueAtTime(1.5, now);

      this.ambienceGain = this.ctx.createGain();
      this.ambienceGain.gain.setValueAtTime(0.0001, now);
      this.ambienceGain.gain.linearRampToValueAtTime(
        this.ambienceEnabled && this.soundEnabled ? 0.08 : 0.0001,
        now + 0.8
      );

      this.ambienceOsc1 = this.ctx.createOscillator();
      this.ambienceOsc1.type = 'sawtooth';
      this.ambienceOsc1.frequency.setValueAtTime(55, now);

      this.ambienceOsc2 = this.ctx.createOscillator();
      this.ambienceOsc2.type = 'triangle';
      this.ambienceOsc2.frequency.setValueAtTime(82.41, now);

      this.ambienceOsc1.connect(this.ambienceFilter);
      this.ambienceOsc2.connect(this.ambienceFilter);
      this.ambienceFilter.connect(this.ambienceGain);
      this.ambienceGain.connect(this.masterGain);

      this.ambienceOsc1.start(now);
      this.ambienceOsc2.start(now);
      this.ambienceRunning = true;
    } catch (err) {
      // Ignore audio errors on restricted devices
    }
  }

  _canPlay() {
    return Boolean(this.ctx && this.masterGain && this.soundEnabled && this.masterVolume > 0);
  }

  playJump() {
    if (!this._canPlay()) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();

    osc.type = 'triangle';
    osc.frequency.setValueAtTime(220, now);
    osc.frequency.exponentialRampToValueAtTime(580, now + 0.11);

    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.18, now + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.14);

    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.15);
  }

  playLand() {
    if (!this._canPlay()) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();

    osc.type = 'sine';
    osc.frequency.setValueAtTime(125, now);
    osc.frequency.exponentialRampToValueAtTime(42, now + 0.075);

    gain.gain.setValueAtTime(0.14, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.08);

    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.09);
  }

  playCollect() {
    if (!this._canPlay()) return;
    const now = this.ctx.currentTime;
    const freqs = [880, 1318.5];
    freqs.forEach((f, idx) => {
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      const start = now + idx * 0.045;
      osc.type = 'sine';
      osc.frequency.setValueAtTime(f, start);
      gain.gain.setValueAtTime(0.001, start);
      gain.gain.linearRampToValueAtTime(0.13, start + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.001, start + 0.16);
      osc.connect(gain);
      gain.connect(this.masterGain);
      osc.start(start);
      osc.stop(start + 0.17);
    });
  }

  playGlitchActivate() {
    if (!this._canPlay()) return;
    const now = this.ctx.currentTime;

    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(640, now);
    osc.frequency.exponentialRampToValueAtTime(140, now + 0.18);
    osc.frequency.exponentialRampToValueAtTime(480, now + 0.24);

    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.16, now + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.26);

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(900, now);
    filter.Q.setValueAtTime(2.5, now);

    osc.connect(filter);
    filter.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.27);
  }

  playPhasePass() {
    if (!this._canPlay()) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'square';
    osc.frequency.setValueAtTime(520, now);
    osc.frequency.exponentialRampToValueAtTime(1040, now + 0.07);

    gain.gain.setValueAtTime(0.06, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.08);

    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.09);
  }

  playCollision() {
    if (!this._canPlay()) return;
    const now = this.ctx.currentTime;

    // Low impact drop
    const osc = this.ctx.createOscillator();
    const oscGain = this.ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(170, now);
    osc.frequency.exponentialRampToValueAtTime(28, now + 0.34);

    oscGain.gain.setValueAtTime(0.24, now);
    oscGain.gain.exponentialRampToValueAtTime(0.001, now + 0.36);

    osc.connect(oscGain);
    oscGain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.38);

    // Filtered noise shatter
    const bufferSize = Math.floor(this.ctx.sampleRate * 0.22);
    const buffer = this.ctx.createBuffer(1, bufferSize, this.ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) {
      data[i] = (Math.random() * 2 - 1) * (1 - i / bufferSize);
    }

    const noise = this.ctx.createBufferSource();
    noise.buffer = buffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'highpass';
    filter.frequency.setValueAtTime(600, now);

    const noiseGain = this.ctx.createGain();
    noiseGain.gain.setValueAtTime(0.18, now);
    noiseGain.gain.exponentialRampToValueAtTime(0.001, now + 0.22);

    noise.connect(filter);
    filter.connect(noiseGain);
    noiseGain.connect(this.masterGain);
    noise.start(now);
  }

  playClick() {
    if (!this._canPlay()) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(760, now);
    osc.frequency.exponentialRampToValueAtTime(320, now + 0.032);
    gain.gain.setValueAtTime(0.09, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.035);
    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.04);
  }
}
