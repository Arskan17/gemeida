// All sound effects are sine waves from the Web Audio API.
import type { GameEvent } from './game.js';

export class Sfx {
  private ctx: AudioContext | null = null;

  // Browsers only start audio after a user gesture; call this on any input.
  unlock() {
    try {
      if (!this.ctx) this.ctx = new AudioContext();
      if (this.ctx.state === 'suspended') void this.ctx.resume();
    } catch { /* no audio available */ }
  }

  private tone(freq: number, dur: number, opts: { to?: number; gain?: number; delay?: number } = {}) {
    const ctx = this.ctx;
    if (!ctx || ctx.state !== 'running') return;
    const t0 = ctx.currentTime + (opts.delay ?? 0);
    const osc = ctx.createOscillator();
    const amp = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq, t0);
    if (opts.to) osc.frequency.exponentialRampToValueAtTime(opts.to, t0 + dur);
    const peak = opts.gain ?? 0.15;
    amp.gain.setValueAtTime(0, t0);
    amp.gain.linearRampToValueAtTime(peak, t0 + 0.008);
    amp.gain.exponentialRampToValueAtTime(0.0008, t0 + dur);
    osc.connect(amp).connect(ctx.destination);
    osc.start(t0);
    osc.stop(t0 + dur + 0.02);
  }

  play(e: GameEvent) {
    switch (e.type) {
      case 'jump': this.tone(420, 0.09, { to: 640, gain: 0.08 }); break;
      case 'spit': this.tone(e.acid ? 560 : 330, 0.08, { to: e.acid ? 380 : 210, gain: 0.1 }); break;
      case 'empty': case 'deny': this.tone(130, 0.06, { gain: 0.08 }); break;
      case 'dive': this.tone(700, 0.12, { to: 260, gain: 0.08 }); break;
      case 'thud': this.tone(110, 0.1, { to: 70, gain: 0.14 }); break;
      case 'slamHit': this.tone(200, 0.16, { to: 85, gain: 0.22 }); this.tone(760, 0.07, { gain: 0.08 }); break;
      case 'clink': this.tone(1200, 0.06, { gain: 0.1 }); this.tone(160, 0.12, { to: 100, gain: 0.14 }); break;
      case 'kill': this.tone(520, 0.07, { gain: 0.1 }); this.tone(780, 0.1, { gain: 0.1, delay: 0.06 }); break;
      case 'shove': case 'splash': this.tone(260, 0.07, { to: 160, gain: 0.07 }); break;
      case 'hurt': case 'pitfall': this.tone(240, 0.28, { to: 100, gain: 0.2 }); break;
      case 'death': [330, 262, 196, 131].forEach((f, i) => this.tone(f, 0.2, { delay: i * 0.14, gain: 0.16 })); break;
      case 'refill': [392, 494, 587].forEach((f, i) => this.tone(f, 0.1, { delay: i * 0.07, gain: 0.12 })); break;
      case 'checkpoint': this.tone(523, 0.1, { gain: 0.1 }); this.tone(784, 0.16, { delay: 0.09, gain: 0.1 }); break;
      case 'door': this.tone(98, 0.4, { to: 62, gain: 0.2 }); break;
      case 'leap': this.tone(150, 0.25, { to: 300, gain: 0.1 }); break;
      case 'bossLand': this.tone(90, 0.22, { to: 50, gain: 0.25 }); break;
      // Each gulp is a lower note as the Slime Monster fills.
      case 'gulp': {
        const f = 392 * Math.pow(2, -3 * ((e.n ?? 1) - 1) / 12);
        this.tone(f, 0.3, { to: f * 0.9, gain: 0.24 });
        break;
      }
      case 'burst':
        for (let i = 0; i < 10; i++) this.tone(200 + Math.random() * 900, 0.18, { delay: i * 0.03, gain: 0.1 });
        break;
      case 'core': [523, 659, 784, 1047, 1319].forEach((f, i) => this.tone(f, 0.16, { delay: i * 0.08, gain: 0.12 })); break;
      // A hit with the yellow solution scatters short, high notes.
      case 'acidHit':
        for (let i = 0; i < 7; i++) this.tone(1400 + Math.random() * 1600, 0.05, { delay: Math.random() * 0.3, gain: 0.07 });
        break;
      case 'mix': for (let i = 0; i < 6; i++) this.tone((e.acid ? 500 : 900) + (e.acid ? 1 : -1) * i * 130 + Math.random() * 60, 0.07, { delay: i * 0.05, gain: 0.09 }); break;
      case 'keep': this.tone(392, 0.1, { gain: 0.1 }); this.tone(330, 0.14, { delay: 0.09, gain: 0.1 }); break;
      case 'noReaction': this.tone(150, 0.09, { gain: 0.1 }); break;
      case 'fizzle': for (let i = 0; i < 4; i++) this.tone(1600 + Math.random() * 1200, 0.04, { delay: Math.random() * 0.2, gain: 0.04 }); break;
      case 'holeOpen': this.tone(880, 0.12, { delay: 0.3, gain: 0.12 }); this.tone(1320, 0.22, { delay: 0.42, gain: 0.12 }); break;
      case 'holeSlam': this.tone(220, 0.5, { to: 55, gain: 0.3 }); this.tone(1047, 0.3, { delay: 0.1, gain: 0.1 }); break;
      // A critical landing is a low downward pitch sweep.
      case 'critLand': this.tone(170, 0.8, { to: 32, gain: 0.4 }); break;
      case 'clear': [523, 659, 784, 1047, 784, 1047, 1319].forEach((f, i) => this.tone(f, 0.2, { delay: i * 0.12, gain: 0.13 })); break;
    }
  }
}
