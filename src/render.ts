// Canvas 2D drawing. Bright cartoon shapes with dark outlines, plus all the visual feedback ("juice").
import type { Game, GameEvent, Hopper } from './game.js';
import { solidsOf } from './game.js';
import { T, DIFFICULTY, DIFFICULTY_ORDER } from './tuning.js';
import { LEVEL, GROUND, VIEW_W, VIEW_H, WORLD_W, SLIME, slimeTrail } from './level.js';
import { GLYPHS, Device } from './input.js';

// Palette and feel values. Change freely.
const C = {
  out: '#1d0f3a', // outline colour for every sprite
  sky: ['#241663', '#6b2fa0', '#ff5f9e', '#ffb86b'],
  hills: ['#8f4fc9', '#5a34a8', '#2a8c82'],
  cloud: '#ffa8cf', moon: '#fff3b0',
  dirt: '#43277a', dirtDark: '#34205f', grass: '#8dff6a', grassLight: '#d6ffb0', grassDark: '#3fbf4a',
  water: '#5fd0ff', acid: '#ffd93d',
  player: '#ff5d8f', playerLight: '#ffb3cc',
  hoppers: ['#7dff5a', '#3df2c2', '#c8f53d', '#5ad1ff', '#a6ff8f'],
  slime: '#7dff5a', slimeDark: '#2fae4a',
  camel: '#f4a259', camelDark: '#c97b3a', heart: '#ff4d6d',
  chalkBody: '#7b4fd6', chalkCells: ['#ffffff', '#ffd6e8', '#cdeffd', '#fff3b0', '#d9f8c4'],
  text: '#ffffff', dim: '#cbb8f0', panel: 'rgba(29,15,58,0.88)',
  confetti: ['#ff5d8f', '#ffd93d', '#5fd0ff', '#7dff5a', '#b388ff', '#ff9f43'],
};
const FONT = '"Arial Rounded MT Bold", "Trebuchet MS", system-ui, sans-serif';
const KEY_FONT = 'ui-monospace, Menlo, Consolas, monospace';
// Start-screen layout in game units; main.ts uses the same numbers for mouse hit-testing.
export const TITLE_UI = { slider: { x: 330, y: 268, w: 300 }, start: { x: 340, y: 352, w: 280, h: 58 } };
const FREEZE = { slamHit: 0.06, critLand: 0.12, holeSlam: 0.15, hurt: 0.05, burst: 0.12 } as Record<string, number>;

interface Particle { x: number; y: number; vx: number; vy: number; life: number; max: number; color: string; size: number; grav: number; rect?: boolean; spin?: number }
interface Popup { text: string; x: number; y: number; life: number; color: string; size: number }
interface Ring { x: number; y: number; life: number; max: number; radius: number; color: string }
interface Decor { x: number; y: number; kind: number; hue: number }

const hash = (n: number) => { const s = Math.sin(n * 127.1) * 43758.5453; return s - Math.floor(s); };

export class Renderer {
  scale = 1; // backing-store pixels per game unit; main.ts sets it from the display size
  freeze = 0; // hit-pause in seconds; main.ts stops the sim while this runs
  private parts: Particle[] = [];
  private confetti: Particle[] = [];
  private popups: Popup[] = [];
  private rings: Ring[] = [];
  private decor: Decor[] = [];
  private shake = 0;
  private flash = 0;
  private camX = 0;
  private t = 0;
  private px = 0; private py = 0; // last player position, for events without coordinates
  private wasGrounded = true;
  private landT = 0;
  private heartT = 0;
  private gulpT = 0;
  private hudPop = 0;
  private ph = 7; // shown pH, eased toward the tank's real value
  private lab: { x: number; kind: number; hue: number }[] = [];

  constructor(private ctx: CanvasRenderingContext2D) {
    // Lab equipment behind the last stretch: vats and flasks, kept out of the boss arena floor.
    for (let x = 4660; x < 6900; x += 130) {
      if (x > LEVEL.arena.x1 + 10 && x < LEVEL.arena.x2 - 10) continue;
      this.lab.push({ x: x + hash(x) * 30, kind: hash(x + 5) < 0.5 ? 0 : 1, hue: Math.floor(hash(x + 9) * 4) });
    }
    // Mushrooms, flowers and grass tufts on every stretch of ground.
    for (const s of LEVEL.solids) {
      if (s.x < 0 || s.x >= WORLD_W || s.w < 120) continue;
      for (let x = s.x + 26; x < s.x + s.w - 20; x += 44) {
        const h = hash(x);
        const inArena = x > LEVEL.arena.x1 && x < LEVEL.arena.x2;
        const kind = inArena ? 2 : h < 0.22 ? 0 : h < 0.45 ? 1 : h < 0.8 ? 2 : 3;
        if (kind < 3) this.decor.push({ x: x + hash(x + 1) * 16, y: s.y, kind, hue: Math.floor(hash(x + 2) * 5) });
      }
    }
  }

  private burst(x: number, y: number, n: number, color: string | string[], speed = 220, size = 4, grav = 900) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2, s = speed * (0.3 + Math.random() * 0.7);
      const col = Array.isArray(color) ? color[Math.floor(Math.random() * color.length)] : color;
      this.parts.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s - speed * 0.4, life: 0, max: 0.4 + Math.random() * 0.5, color: col, size: size * (0.6 + Math.random() * 0.8), grav });
    }
  }
  private dust(x: number, y: number, n = 6) {
    for (let i = 0; i < n; i++) this.parts.push({ x: x + (Math.random() - 0.5) * 20, y, vx: (Math.random() - 0.5) * 160, vy: -20 - Math.random() * 60, life: 0, max: 0.35, color: '#ffffff', size: 4 + Math.random() * 3, grav: 0 });
  }
  private pop(text: string, x: number, y: number, color = C.text, size = 20) { this.popups.push({ text, x, y, life: 0, color, size }); }
  private ring(x: number, y: number, radius: number, color: string, max = 0.35) { this.rings.push({ x, y, life: 0, max, radius, color }); }

  onEvent(e: GameEvent) {
    const x = e.x ?? this.px, y = e.y ?? this.py;
    const liquid = e.acid ? C.acid : C.water;
    if (FREEZE[e.type]) this.freeze = Math.max(this.freeze, FREEZE[e.type]);
    switch (e.type) {
      case 'jump': this.dust(this.px, this.py + 36, 5); break;
      case 'thud': this.dust(this.px, this.py + 36, 10); this.shake = Math.max(this.shake, 0.08); break;
      case 'spit': this.burst(this.px, this.py + 14, 4, liquid, 120, 3); break;
      case 'empty': this.pop('empty!', this.px, this.py - 10, C.dim, 14); break;
      case 'slamHit': this.shake = Math.max(this.shake, 0.2); this.ring(x, y, 70, '#ffffff'); this.pop('SLAM!', x, y - 24, '#ffffff', 24); break;
      case 'kill': this.burst(x, y + 10, 18, C.hoppers, 300, 6); this.pop(e.n && e.n >= T.critKills ? 'CRIT READY!' : `+${e.n ?? 1}`, x, y - 4, C.acid, 18); this.hudPop = 0.3; break;
      case 'shove': this.burst(x, y, 10, liquid, 200, 4); this.pop('splash!', x, y - 14, liquid, 14); break;
      case 'splash': this.burst(x, y, 7, liquid, 160, 4); break;
      case 'clink': this.burst(x, y, 8, '#ffffff', 200, 3); this.pop('clonk', x, y - 20, C.dim, 16); break;
      case 'refill': this.burst(x, y, 16, liquid, 220, 5, 300); if (e.n) this.pop(`+${e.n} ${e.acid ? 'acid' : 'water'}`, x, y - 30, liquid, 22); else this.pop('full', x, y - 30, C.dim, 16); this.hudPop = 0.3; break;
      case 'hurt': case 'pitfall': this.flash = 0.12; this.shake = Math.max(this.shake, 0.2); this.heartT = 0.5; this.pop('ouch!', this.px, this.py - 12, C.heart, 20); this.burst(this.px, this.py + 10, 8, C.heart, 200, 4); break;
      case 'death': this.pop('try again!', this.px, this.py - 30, C.heart, 24); break;
      case 'checkpoint': this.pop('checkpoint!', this.px, this.py - 30, C.acid, 18); this.burst(this.px, this.py - 20, 20, C.confetti, 260, 5); break;
      case 'door': this.shake = 0.25; this.pop('SLIME MONSTER!', this.px + 200, 150, C.slime, 34); break;
      case 'leap': this.dust(x, GROUND, 8); break;
      case 'bossLand': this.shake = Math.max(this.shake, 0.3); this.ring(x, y, 150, C.slime, 0.4); this.dust(x - 40, y, 8); this.dust(x + 40, y, 8); break;
      case 'gulp': this.gulpT = 0.35; this.burst(x, y + 30, 10, C.water, 180, 4); this.pop(`GULP ${e.n}/${T.bossGulps}`, x, y - 20, C.water, 24); break;
      case 'burst': this.burst(x, y, 90, C.hoppers, 560, 8); this.burst(x, y, 40, C.water, 420, 5); this.ring(x, y, 260, C.slime, 0.6); this.shake = 0.6; this.flash = 0.2; this.pop('POP!', x, y - 60, '#ffffff', 44); break;
      case 'core': this.flash = 0.25; this.ring(this.px, this.py, 200, C.acid, 0.6); this.burst(this.px, this.py, 40, [C.acid, '#fff6d0'], 320, 5, 200); this.pop('FIZZ CORE!', this.px, this.py - 40, C.acid, 30); break;
      case 'acidHit': this.burst(x, y + 10, 18, C.chalkCells, 240, 6); this.burst(x, y + 10, 14, '#ffffff', 120, 4, -260); this.pop('chalk + acid = fizz!', x, y - 24, C.acid, 18); this.pop('CO\u2082', x + 34, y - 52, '#ffffff', 13); break;
      case 'noReaction': this.burst(x, y + 14, 6, C.water, 140, 3); this.pop('no reaction', x, y - 20, C.dim, 18); break;
      case 'fizzle': this.burst(x, y + 6, 8, C.acid, 90, 3, -160); this.pop('fizz', x, y - 10, C.acid, 14); break;
      case 'mix': this.ring(this.px, this.py + 18, 60, liquid); this.burst(this.px, this.py + 16, 16, [liquid, '#ffffff'], 150, 4, -220); this.pop(e.acid ? 'carbonic acid!' : 'back to water', this.px, this.py - 14, liquid, 20); this.hudPop = 0.3; break;
      case 'keep': this.pop('core in the satchel', this.px, this.py - 14, C.dim, 18); break;
      case 'holeOpen': this.burst(x, y, 26, C.chalkCells, 300, 6); this.ring(x, y, 80, C.acid); break;
      case 'holeSlam': this.burst(x, y + 20, 70, C.chalkCells, 480, 7); this.burst(x, y + 20, 24, C.chalkBody, 320, 6); this.ring(x, y, 220, '#ffffff', 0.5); this.shake = 0.6; this.flash = 0.2; this.pop('CRACK!', x, y - 50, '#ffffff', 40); break;
      case 'critLand': this.shake = 0.8; this.flash = 0.25; this.ring(x, y, T.critRadius, C.acid, 0.5); this.ring(x, y, T.critRadius * 0.6, '#ffffff', 0.35); this.burst(x, y, 60, C.confetti, 600, 6, 400); this.pop('CRITICAL!', x, y - 80, C.acid, 44); break;
      case 'clear': for (let i = 0; i < 120; i++) this.spawnConfetti(true); break;
    }
  }

  private spawnConfetti(anywhere = false) {
    this.confetti.push({ x: Math.random() * VIEW_W, y: anywhere ? Math.random() * VIEW_H - VIEW_H : -10, vx: (Math.random() - 0.5) * 80, vy: 80 + Math.random() * 140, life: 0, max: 6, color: C.confetti[Math.floor(Math.random() * C.confetti.length)], size: 6 + Math.random() * 6, grav: 0, rect: true, spin: Math.random() * 6 });
  }

  // Filled shape with the dark cartoon outline behind it.
  private pill(x: number, y: number, w: number, h: number, r: number, color: string) {
    const ctx = this.ctx;
    ctx.fillStyle = C.out; ctx.beginPath(); ctx.roundRect(x - 2.5, y - 2.5, w + 5, h + 5, r + 2.5); ctx.fill();
    ctx.fillStyle = color; ctx.beginPath(); ctx.roundRect(x, y, w, h, r); ctx.fill();
  }
  private dome(cx: number, bottom: number, rx: number, ry: number, color: string) {
    const ctx = this.ctx;
    ctx.fillStyle = C.out; ctx.beginPath(); ctx.ellipse(cx, bottom, rx + 2.5, ry + 2.5, 0, Math.PI, 0); ctx.fill();
    ctx.fillRect(cx - rx - 2.5, bottom - 1, rx * 2 + 5, 3);
    ctx.fillStyle = color; ctx.beginPath(); ctx.ellipse(cx, bottom, rx, ry, 0, Math.PI, 0); ctx.fill();
  }
  private eye(x: number, y: number, r: number, lookX: number, lookY = 0, shut = false) {
    const ctx = this.ctx;
    if (shut) { ctx.fillStyle = C.out; ctx.fillRect(x - r, y - 1, r * 2, 2.5); return; }
    ctx.fillStyle = C.out; ctx.beginPath(); ctx.arc(x, y, r + 1.5, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#ffffff'; ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = C.out; ctx.beginPath(); ctx.arc(x + lookX * r * 0.4, y + lookY * r * 0.4, r * 0.55, 0, Math.PI * 2); ctx.fill();
  }
  private outlined(text: string, x: number, y: number, color: string, size: number, align: CanvasTextAlign = 'center') {
    const ctx = this.ctx;
    ctx.font = `${size}px ${FONT}`; ctx.textAlign = align;
    ctx.lineWidth = Math.max(4, size / 4); ctx.strokeStyle = C.out; ctx.lineJoin = 'round';
    ctx.strokeText(text, x, y); ctx.fillStyle = color; ctx.fillText(text, x, y);
  }
  // Text where {braced} parts are the action and key: drawn in the key colour and a bold monospace font.
  // Pass draw=false to measure only. Returns the total width.
  private rich(text: string, x: number, y: number, size: number, align: 'left' | 'center' | 'right' = 'center', draw = true): number {
    const ctx = this.ctx;
    const parts = text.split(/[{}]/).map((str, i) => ({ str, key: i % 2 === 1 })).filter((q) => q.str);
    const fontOf = (key: boolean) => (key ? `bold ${size + 2}px ${KEY_FONT}` : `${size}px ${FONT}`);
    const widths = parts.map((q) => { ctx.font = fontOf(q.key); return ctx.measureText(q.str).width; });
    const total = widths.reduce((a, b) => a + b, 0);
    if (!draw) return total;
    let cx = align === 'center' ? x - total / 2 : align === 'right' ? x - total : x;
    ctx.textAlign = 'left';
    parts.forEach((q, i) => {
      ctx.font = fontOf(q.key); ctx.fillStyle = q.key ? C.acid : C.text;
      ctx.fillText(q.str, cx, y);
      cx += widths[i];
    });
    return total;
  }
  private sign(text: string, x: number, y: number) {
    const ctx = this.ctx;
    const w = this.rich(text, 0, 0, 15, 'left', false) + 28;
    ctx.fillStyle = C.panel; ctx.beginPath(); ctx.roundRect(x - w / 2, y - 20, w, 30, 15); ctx.fill();
    this.rich(text, x, y, 15);
  }

  draw(g: Game, dt: number, device: Device) {
    const ctx = this.ctx, p = g.player, glyph = GLYPHS[device];
    this.t += dt;
    for (const k of ['shake', 'flash', 'landT', 'heartT', 'gulpT', 'hudPop'] as const) this[k] = Math.max(0, this[k] - dt);
    this.px = p.x + p.w / 2; this.py = p.y;

    // Landing dust and squash.
    if (p.grounded && !this.wasGrounded && p.state !== 'auto') { this.landT = 0.14; this.dust(this.px, p.y + p.h, 6); }
    this.wasGrounded = p.grounded;
    // Dive trails.
    if (p.state === 'dive' || p.state === 'auto') this.parts.push({ x: this.px + (Math.random() - 0.5) * 16, y: p.y, vx: 0, vy: -60, life: 0, max: 0.25, color: '#ffffff', size: 5, grav: 0 });
    if (p.state === 'critDive' || p.state === 'critRise') this.burst(this.px, p.y + 10, 2, C.confetti, 120, 5, 0);
    for (const s of g.shots) if (Math.random() < 0.6) this.parts.push({ x: s.x + s.w / 2, y: s.y + s.h / 2 + (Math.random() - 0.5) * 6, vx: -s.vx * 0.1, vy: 20, life: 0, max: 0.25, color: s.acid ? C.acid : C.water, size: 3, grav: 300 });

    const target = Math.max(0, Math.min(WORLD_W - VIEW_W, this.px - VIEW_W * 0.42));
    this.camX += (target - this.camX) * Math.min(1, dt * 10);
    if (Math.abs(target - this.camX) > 600) this.camX = target; // respawn jump-cut
    const sx = this.shake > 0 ? (Math.random() - 0.5) * 24 * this.shake : 0;
    const sy = this.shake > 0 ? (Math.random() - 0.5) * 24 * this.shake : 0;
    const cam = Math.round(this.camX);

    ctx.setTransform(this.scale, 0, 0, this.scale, 0, 0);
    this.drawSky(cam);
    ctx.translate(-cam + sx, sy);
    const visible = (x: number, pad = 80) => x > cam - pad && x < cam + VIEW_W + pad;

    this.drawLab(visible);

    // Scenery clue: slime drips from the ceiling that thicken toward the arena.
    for (let x = 300; x < LEVEL.arena.x2; x += 70) {
      if (!visible(x)) continue;
      const k = x / LEVEL.arena.x1, n = (x * 7919) % 13;
      if (n / 13 > k * 1.1) continue;
      const w = 6 + k * 10, len = 14 + k * 90 * (0.4 + (n % 5) / 6) + Math.sin(this.t * 1.5 + x) * 4;
      ctx.fillStyle = C.slimeDark; ctx.fillRect(x, 0, w, len);
      ctx.beginPath(); ctx.arc(x + w / 2, len, w / 2 + 1.5, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = C.slime; ctx.fillRect(x + 1.5, 0, w * 0.35, len - 2);
    }
    this.drawJelly(visible);

    // Pits read as dark holes, not as more scenery.
    const pit = ctx.createLinearGradient(0, GROUND, 0, VIEW_H);
    pit.addColorStop(0, 'rgba(22,10,46,0.55)'); pit.addColorStop(1, '#160a2e');
    ctx.fillStyle = pit; ctx.fillRect(cam - 40, GROUND, VIEW_W + 80, VIEW_H - GROUND + 40);

    // Ground and platforms: purple earth with a slimy grass top.
    for (const s of solidsOf(g)) {
      if (s.x + s.w < cam - 40 || s.x > cam + VIEW_W + 40) continue;
      if (s === LEVEL.doorLeft || s === LEVEL.doorRight) { // slime curtain
        ctx.fillStyle = C.slimeDark; ctx.fillRect(s.x, s.y, s.w, s.h);
        ctx.fillStyle = C.slime;
        for (let y = 0; y < GROUND; y += 24) { ctx.beginPath(); ctx.arc(s.x + s.w / 2 + Math.sin(this.t * 3 + y) * 3, y, 9, 0, Math.PI * 2); ctx.fill(); }
        continue;
      }
      ctx.fillStyle = C.dirt; ctx.fillRect(s.x, s.y, s.w, s.h);
      if (s.x < 0 || s.x >= WORLD_W) continue;
      ctx.fillStyle = C.dirtDark;
      const from = Math.max(s.x, cam - 40), to = Math.min(s.x + s.w, cam + VIEW_W + 40);
      for (let gx = Math.ceil(from / 38) * 38; gx < to - 10; gx += 38) for (let gy = s.y + 26; gy < Math.min(s.y + s.h, VIEW_H) - 6; gy += 30) {
        const r = 3 + hash(gx + gy) * 5;
        ctx.beginPath(); ctx.arc(gx + hash(gx * 3 + gy) * 20, gy + hash(gy * 7 + gx) * 10, r, 0, Math.PI * 2); ctx.fill();
      }
      ctx.fillStyle = C.grassDark; ctx.fillRect(s.x, s.y, s.w, 12);
      for (let gx = Math.ceil(from / 22) * 22; gx < to; gx += 22) { // drippy underside
        if (gx - 8 < s.x || gx + 8 > s.x + s.w) continue;
        ctx.beginPath(); ctx.arc(gx, s.y + 11, 6 + hash(gx) * 4, 0, Math.PI); ctx.fill();
      }
      ctx.fillStyle = C.grass; ctx.fillRect(s.x, s.y, s.w, 8);
      ctx.fillStyle = C.grassLight; ctx.fillRect(s.x, s.y, s.w, 2.5);
    }
    this.drawSlimeTrail(cam);

    this.drawDecor(visible);

    // Checkpoint flags.
    LEVEL.checkpoints.forEach((c, i) => {
      if (i === 0 || !visible(c.x)) return;
      const on = g.cp >= i;
      ctx.fillStyle = C.out; ctx.fillRect(c.x - 2.5, c.y - 58, 6, 58);
      ctx.fillStyle = '#ffffff'; ctx.fillRect(c.x - 1, c.y - 56, 3, 56);
      const wave = Math.sin(this.t * 6 + i) * 4;
      ctx.fillStyle = C.out; ctx.beginPath(); ctx.moveTo(c.x + 1, c.y - 60); ctx.lineTo(c.x + 34, c.y - 46 + wave); ctx.lineTo(c.x + 1, c.y - 32); ctx.fill();
      ctx.fillStyle = on ? C.player : '#8d86a8'; ctx.beginPath(); ctx.moveTo(c.x + 3, c.y - 56); ctx.lineTo(c.x + 28, c.y - 46 + wave); ctx.lineTo(c.x + 3, c.y - 36); ctx.fill();
    });

    // World hints.
    this.sign(`Jump off the ledge, then {SLAM [${glyph.slam}]} above the hopper`, 330, 250);
    this.sign(`{SPIT [${glyph.spit}]} shoves hoppers. Shove this one into the pit!`, 860, 330);
    this.sign(`{SLAM [${glyph.slam}]} a camel: +${T.refillShots} water`, 2790, 370);
    this.sign(`Bar full? {CRIT [${glyph.crit}]} ground-pound!`, 4760, 330);
    if (g.boss.state !== 'dead') this.sign(`Dodge the leap, then {SPIT [${glyph.spit}]} into its open mouth`, 5850, 130);
    if (g.hasCore && !g.chalk.dead && !g.chalk.hole) {
      this.sign(g.mixed ? `Acid eats chalk. {SPIT [${glyph.spit}]} at the armor` : `Water does nothing to chalk. {MIX [${glyph.mix}]} the Fizz Core`, 6500, 290);
    }

    this.drawExit(g);

    // Barrel.
    if (g.barrel && !g.barrel.taken) {
      const b = g.barrel, bob = Math.sin(this.t * 4) * 1.5;
      this.pill(b.x, b.y + bob, b.w, b.h - bob, 6, '#3a86ff');
      ctx.fillStyle = C.acid; ctx.fillRect(b.x, b.y + 5 + bob, b.w, 3); ctx.fillRect(b.x, b.y + b.h - 8, b.w, 3);
      ctx.fillStyle = '#ffffff'; ctx.beginPath(); ctx.moveTo(b.x + 13, b.y + 10 + bob); ctx.lineTo(b.x + 18, b.y + 18 + bob); ctx.arc(b.x + 13, b.y + 18 + bob, 5, 0, Math.PI); ctx.fill();
      this.outlined(`+${T.refillShots}`, b.x + 13, b.y - 8 + Math.sin(this.t * 4) * 3, C.water, 16);
    }

    for (const c of g.camels) if (visible(c.x)) this.drawCamel(g, c);
    g.hoppers.forEach((h, i) => { if ((h.alive || h.flung) && visible(h.x, 300)) this.drawHopper(g, h, i); });
    this.drawBoss(g);

    // Fizz Core.
    if (g.core && !g.core.taken) {
      const c = g.core, bob = Math.sin(this.t * 4) * 5, ccx = c.x + 12, ccy = c.y + 12 + bob;
      ctx.save(); ctx.translate(ccx, ccy); ctx.rotate(this.t * 1.5);
      ctx.fillStyle = 'rgba(255,217,61,0.35)';
      for (let i = 0; i < 8; i++) { ctx.rotate(Math.PI / 4); ctx.beginPath(); ctx.moveTo(-5, 0); ctx.lineTo(0, -34); ctx.lineTo(5, 0); ctx.fill(); }
      ctx.restore();
      ctx.fillStyle = C.out; ctx.beginPath(); ctx.arc(ccx, ccy, 15, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = C.acid; ctx.beginPath(); ctx.arc(ccx, ccy, 12.5, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#fff6d0'; ctx.beginPath(); ctx.arc(ccx - 4, ccy - 4, 4, 0, Math.PI * 2); ctx.fill();
      for (let i = 0; i < 3; i++) { ctx.beginPath(); ctx.arc(ccx - 6 + i * 6, ccy + 8 - ((this.t * 30 + i * 7) % 14), 1.8, 0, Math.PI * 2); ctx.fill(); }
    }

    this.drawChalk(g, glyph.slam);

    // Shots: fat droplets with a shine.
    for (const s of g.shots) {
      const mx = s.x + s.w / 2, my = s.y + s.h / 2, d = Math.sign(s.vx);
      ctx.fillStyle = C.out; ctx.beginPath(); ctx.ellipse(mx - d * 3, my, 12, 7.5, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = s.acid ? C.acid : C.water; ctx.beginPath(); ctx.ellipse(mx - d * 3, my, 10, 5.5, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#ffffff'; ctx.beginPath(); ctx.arc(mx + d * 2, my - 2, 2, 0, Math.PI * 2); ctx.fill();
    }

    this.drawPlayer(g);
    this.drawEffects(dt);

    ctx.setTransform(this.scale, 0, 0, this.scale, 0, 0);
    if (this.flash > 0) { ctx.fillStyle = `rgba(255,255,255,${this.flash * 1.5})`; ctx.fillRect(0, 0, VIEW_W, VIEW_H); }
    this.drawHud(g, glyph, dt);
    if (g.mode === 'choice') this.drawChoice(g, glyph);
    if (g.mode === 'clear') this.drawClear(g, glyph, dt);
  }

  private drawSky(cam: number) {
    const ctx = this.ctx;
    const grad = ctx.createLinearGradient(0, 0, 0, VIEW_H);
    grad.addColorStop(0, C.sky[0]); grad.addColorStop(0.42, C.sky[1]); grad.addColorStop(0.72, C.sky[2]); grad.addColorStop(1, C.sky[3]);
    ctx.fillStyle = grad; ctx.fillRect(0, 0, VIEW_W, VIEW_H);
    // Twinkling stars.
    for (let i = 0; i < 46; i++) {
      ctx.globalAlpha = 0.35 + 0.65 * Math.abs(Math.sin(this.t * 1.3 + i * 2.1));
      ctx.fillStyle = '#ffffff';
      const r = 1 + hash(i) * 1.6;
      ctx.beginPath(); ctx.arc((hash(i + 50) * 1400 - cam * 0.03 + 1400) % 1400 - 200, hash(i + 90) * 230, r, 0, Math.PI * 2); ctx.fill();
    }
    ctx.globalAlpha = 1;
    // Moon with a soft glow.
    const mx = 770 - cam * 0.02, my = 105;
    ctx.fillStyle = 'rgba(255,243,176,0.18)'; ctx.beginPath(); ctx.arc(mx, my, 70, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = C.moon; ctx.beginPath(); ctx.arc(mx, my, 44, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = 'rgba(255,184,107,0.5)'; ctx.beginPath(); ctx.arc(mx - 14, my - 8, 9, 0, Math.PI * 2); ctx.arc(mx + 12, my + 14, 6, 0, Math.PI * 2); ctx.fill();
    // Drifting clouds.
    ctx.fillStyle = C.cloud; ctx.globalAlpha = 0.85;
    for (let i = 0; i < 7; i++) {
      const span = VIEW_W + 400;
      const x = ((i * 290 - cam * 0.12 + this.t * (6 + i)) % span + span) % span - 200, y = 60 + hash(i + 7) * 150, s = 0.7 + hash(i + 3) * 0.7;
      ctx.beginPath(); ctx.arc(x, y, 26 * s, 0, Math.PI * 2); ctx.arc(x + 30 * s, y - 12 * s, 32 * s, 0, Math.PI * 2); ctx.arc(x + 66 * s, y, 24 * s, 0, Math.PI * 2); ctx.rect(x, y, 66 * s, 26 * s); ctx.fill();
    }
    ctx.globalAlpha = 1;
    // Three layers of rolling hills.
    const layers = [{ par: 0.2, amp: 150, base: GROUND - 20, f: 0.004 }, { par: 0.4, amp: 110, base: GROUND + 10, f: 0.006 }, { par: 0.65, amp: 60, base: GROUND + 30, f: 0.009 }];
    layers.forEach((l, i) => {
      ctx.fillStyle = C.hills[i];
      ctx.beginPath(); ctx.moveTo(0, VIEW_H);
      for (let x = 0; x <= VIEW_W; x += 12) {
        const wx = x + cam * l.par;
        ctx.lineTo(x, l.base - l.amp * (0.5 + 0.35 * Math.sin(wx * l.f + i * 2) + 0.15 * Math.sin(wx * l.f * 2.7 + i)));
      }
      ctx.lineTo(VIEW_W, VIEW_H); ctx.fill();
    });
  }

  // Scenery clue: ropes of jelly sag from the ceiling, more and thicker toward the arena,
  // and a slime arch hangs over the arena doorway. Drawn behind the ground and every sprite.
  private drawJelly(visible: (x: number, pad?: number) => boolean) {
    const ctx = this.ctx, end = LEVEL.arena.x1;
    ctx.lineCap = 'round';
    for (let a = SLIME.ropesFrom; a < end - 240; a += 150) {
      const k = a / end;
      if (a > SLIME.ropesFrom && hash(a + 3) > k * 1.6 + 0.1) continue; // the first rope always hangs
      const span = 110 + hash(a) * 120;
      if (!visible(a + span / 2, 80 + span)) continue;
      const w = 4 + k * 7;
      const sag = Math.min(SLIME.ropeMaxY - w - 6, 50 + k * 110 * (0.5 + hash(a + 1))) + Math.sin(this.t * 1.2 + a) * 4;
      const mx = a + span / 2 + Math.sin(this.t * 0.9 + a) * 4;
      // The control point sits at twice the sag, so the curve's lowest point is at `sag`.
      ctx.strokeStyle = C.slimeDark; ctx.lineWidth = w;
      ctx.beginPath(); ctx.moveTo(a, -4); ctx.quadraticCurveTo(mx, sag * 2, a + span, -4); ctx.stroke();
      ctx.strokeStyle = C.slime; ctx.lineWidth = w * 0.35;
      ctx.beginPath(); ctx.moveTo(a, -4 - w * 0.2); ctx.quadraticCurveTo(mx, sag * 2 - w * 0.4, a + span, -4 - w * 0.2); ctx.stroke();
      ctx.fillStyle = C.slimeDark; ctx.beginPath(); ctx.arc(mx, sag + w * 0.3, w * 0.75, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = C.slime; ctx.beginPath(); ctx.arc(mx - w * 0.2, sag + w * 0.1, w * 0.25, 0, Math.PI * 2); ctx.fill();
    }
    // Arch over the doorway: short strands in the middle, long ones at the sides.
    const dx = end + 10;
    if (visible(dx, 200)) for (let i = -5; i <= 5; i++) {
      const x = dx + i * 16 - 9, len = 120 + i * i * 8.5 + Math.sin(this.t * 1.4 + i * 1.7) * 4;
      ctx.fillStyle = C.slimeDark; ctx.fillRect(x, 0, 18, len);
      ctx.beginPath(); ctx.arc(x + 9, len, 9, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = C.slime; ctx.fillRect(x + 3, 0, 5, len - 3);
    }
  }

  // Scenery clue: a glossy slime ribbon on the ground, thin on the first ledge and widening
  // until it fills the arena doorway. It sits inside the grass band, below the light top edge,
  // so ledge and pit edges keep their shape.
  private drawSlimeTrail(cam: number) {
    const ctx = this.ctx, end = LEVEL.arena.x1;
    const route = LEVEL.solids.filter(s => s.h >= 100 && s.x >= 0 && s.x < end);
    const low = (x: number, y0: number) => y0 + slimeTrail(x) * (0.85 + 0.15 * Math.sin(x * 0.08));
    ctx.lineJoin = 'round';
    route.forEach((s, i) => {
      // Where the ground steps up or down, the trail runs down the face of the higher side.
      const n = route[i + 1];
      if (n && n.x === s.x + s.w && n.y !== s.y && n.x > cam - 60 && n.x < cam + VIEW_W + 60) {
        const w = slimeTrail(n.x) * 0.8, top = Math.min(s.y, n.y) + 3, bottom = Math.max(s.y, n.y) + 3;
        const fx = s.y < n.y ? n.x - w - 2 : n.x + 2;
        this.pill(fx, top, w, bottom - top, w / 2, C.slime);
        ctx.fillStyle = 'rgba(255,255,255,0.8)'; ctx.fillRect(fx + 1, top + 4, 1.5, bottom - top - 10);
      }
      const a = Math.max(s.x, cam - 40), b = Math.min(s.x + s.w, end, cam + VIEW_W + 40);
      if (b <= a) return;
      const y0 = s.y + 3;
      ctx.beginPath(); ctx.moveTo(a, y0); ctx.lineTo(b, y0); ctx.lineTo(b, low(b, y0));
      for (let x = Math.ceil(b / 8) * 8 - 8; x > a; x -= 8) ctx.lineTo(x, low(x, y0));
      ctx.lineTo(a, low(a, y0)); ctx.closePath();
      ctx.strokeStyle = C.out; ctx.lineWidth = 2.5; ctx.stroke();
      ctx.fillStyle = C.slime; ctx.fill();
      // Hanging drops, more of them toward the arena.
      for (let gx = Math.ceil((a + 10) / 52) * 52; gx < b - 10; gx += 52) {
        if (hash(gx + 7) > gx / end + 0.15) continue;
        const r = slimeTrail(gx) * 0.4, dy = low(gx, y0) + r * 0.5;
        ctx.fillStyle = C.out; ctx.beginPath(); ctx.arc(gx, dy, r + 1.25, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = C.slime; ctx.beginPath(); ctx.arc(gx, dy, r, 0, Math.PI * 2); ctx.fill();
      }
      // Gloss.
      ctx.fillStyle = 'rgba(255,255,255,0.85)';
      for (let gx = Math.ceil((a + 6) / 34) * 34; gx < b - 16; gx += 34) {
        if (hash(gx + 1) < 0.65) ctx.fillRect(gx, y0 + 1.5, 5 + hash(gx) * 9, 1.5);
      }
    });
    // The trail piles up in the doorway.
    if (end > cam - 120 && end < cam + VIEW_W + 120) {
      for (const i of [-3, 3, -2, 2, -1, 1, 0]) {
        this.dome(end + 10 + i * 22, GROUND + 3, 17, 17 - Math.abs(i) * 3.5 + Math.sin(this.t * 2 + i) * 0.8, C.slime);
      }
      ctx.fillStyle = 'rgba(255,255,255,0.85)';
      for (const i of [-2, 0, 1]) { ctx.beginPath(); ctx.arc(end + 5 + i * 22, GROUND - 6 + Math.abs(i) * 3, 2, 0, Math.PI * 2); ctx.fill(); }
    }
  }

  private drawDecor(visible: (x: number) => boolean) {
    const ctx = this.ctx, caps = ['#ff4d6d', '#5fd0ff', '#ff9f43', '#b388ff', '#ffd93d'];
    for (const d of this.decor) {
      if (!visible(d.x)) continue;
      const sway = Math.sin(this.t * 2 + d.x) * 2;
      if (d.kind === 0) { // mushroom
        this.pill(d.x - 3, d.y - 12, 6, 12, 2, '#fff3e0');
        this.dome(d.x, d.y - 10, 11, 10, caps[d.hue]);
        ctx.fillStyle = '#ffffff'; ctx.beginPath(); ctx.arc(d.x - 4, d.y - 14, 2, 0, Math.PI * 2); ctx.arc(d.x + 4, d.y - 16, 1.6, 0, Math.PI * 2); ctx.fill();
      } else if (d.kind === 1) { // flower
        ctx.strokeStyle = C.grassDark; ctx.lineWidth = 3;
        ctx.beginPath(); ctx.moveTo(d.x, d.y); ctx.quadraticCurveTo(d.x, d.y - 12, d.x + sway, d.y - 22); ctx.stroke();
        ctx.fillStyle = caps[d.hue];
        for (let i = 0; i < 5; i++) { const a = i * Math.PI * 0.4 + this.t * 0.5; ctx.beginPath(); ctx.arc(d.x + sway + Math.cos(a) * 5, d.y - 22 + Math.sin(a) * 5, 4, 0, Math.PI * 2); ctx.fill(); }
        ctx.fillStyle = '#fff6d0'; ctx.beginPath(); ctx.arc(d.x + sway, d.y - 22, 3, 0, Math.PI * 2); ctx.fill();
      } else { // grass tuft
        ctx.strokeStyle = C.grass; ctx.lineWidth = 3; ctx.lineCap = 'round';
        for (let i = -1; i <= 1; i++) { ctx.beginPath(); ctx.moveTo(d.x + i * 4, d.y + 2); ctx.lineTo(d.x + i * 7 + sway, d.y - 9 - (i === 0 ? 4 : 0)); ctx.stroke(); }
      }
    }
  }

  private drawExit(g: Game) {
    const ctx = this.ctx, x = LEVEL.exitX + 10;
    if (g.exitOpen) { // rainbow arch
      C.confetti.forEach((col, i) => { ctx.fillStyle = col; ctx.beginPath(); ctx.roundRect(x - 14 + i * 3, GROUND - 100 + i * 3, 78 - i * 6, 100 - i * 3, [40 - i * 3, 40 - i * 3, 0, 0]); ctx.fill(); });
      ctx.fillStyle = '#fff6d0'; ctx.globalAlpha = 0.7 + 0.3 * Math.sin(this.t * 6);
      ctx.beginPath(); ctx.roundRect(x + 4, GROUND - 82, 42, 82, [21, 21, 0, 0]); ctx.fill(); ctx.globalAlpha = 1;
      if (Math.random() < 0.3) this.parts.push({ x: x + 6 + Math.random() * 38, y: GROUND - 10, vx: 0, vy: -90, life: 0, max: 0.8, color: '#ffffff', size: 3, grav: 0 });
    } else {
      ctx.fillStyle = C.out; ctx.beginPath(); ctx.roundRect(x - 6, GROUND - 92, 62, 92, [31, 31, 0, 0]); ctx.fill();
      ctx.fillStyle = '#8d5a2b'; ctx.beginPath(); ctx.roundRect(x - 2, GROUND - 88, 54, 88, [27, 27, 0, 0]); ctx.fill();
      ctx.fillStyle = '#6f4420'; ctx.fillRect(x + 16, GROUND - 86, 3, 86); ctx.fillRect(x + 32, GROUND - 86, 3, 86);
      this.pill(x + 17, GROUND - 50, 16, 14, 3, C.acid); // padlock
      ctx.fillStyle = C.out; ctx.fillRect(x + 23, GROUND - 46, 4, 6);
    }
    this.outlined('EXIT', x + 25, GROUND - 106, g.exitOpen ? C.acid : C.dim, 18);
  }

  private drawPlayer(g: Game) {
    const ctx = this.ctx, p = g.player, f = p.facing;
    const liquid = g.mixed ? C.acid : C.water;
    const diving = p.state === 'dive' || p.state === 'critDive' || p.state === 'auto';
    // Squash and stretch.
    let sxs = 1, sys = 1;
    if (diving) { sxs = 0.8; sys = 1.3; }
    else if (!p.grounded) { const k = Math.min(0.22, Math.abs(p.vy) / 2600); sxs = 1 - k * 0.7; sys = 1 + k; }
    else if (this.landT > 0) { const k = this.landT / 0.14; sxs = 1 + 0.25 * k; sys = 1 - 0.28 * k; }
    else if (Math.abs(p.vx) < 10) sys = 1 + Math.sin(this.t * 4) * 0.02; // idle breathing

    ctx.save();
    ctx.translate(p.x + p.w / 2, p.y + p.h);
    if (p.grace > 0) ctx.globalAlpha = Math.floor(this.t * 16) % 2 ? 0.35 : 0.9; // flicker during the grace period
    if (p.state === 'critDive') { ctx.fillStyle = 'rgba(255,217,61,0.5)'; ctx.beginPath(); ctx.moveTo(-18, -30); ctx.lineTo(0, -110); ctx.lineTo(18, -30); ctx.fill(); }
    ctx.scale(sxs, sys);
    if (diving) { ctx.translate(0, -18); ctx.rotate(Math.PI); ctx.translate(0, 18); } // head-first

    // Feet.
    const walk = p.grounded && Math.abs(p.vx) > 20 ? Math.sin(p.x * 0.14) : 0;
    for (const side of [-1, 1]) {
      const lift = Math.max(0, walk * side) * 5;
      this.pill(side * 6 - 5 + walk * side * 2, -6 - lift, 10, 6, 3, C.out);
    }
    // Body, head tuft, face.
    this.pill(-12, -36, 24, 31, 10, C.player);
    ctx.fillStyle = C.playerLight; ctx.beginPath(); ctx.ellipse(-f * 3, -30, 6, 3, 0, 0, Math.PI * 2); ctx.fill(); // shine
    ctx.strokeStyle = C.out; ctx.lineWidth = 3; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(-f * 2, -37); ctx.quadraticCurveTo(-f * 6, -46, -f * 10, -42 + Math.sin(this.t * 6) * 1.5); ctx.stroke();
    const blink = (this.t % 3.2) < 0.12;
    const lookY = p.vy > 200 ? 0.8 : p.vy < -200 ? -0.8 : 0;
    this.eye(f * 1, -26, 4.5, f, lookY, blink);
    this.eye(f * 9, -26, 4.5, f, lookY, blink);
    const alpha = ctx.globalAlpha;
    ctx.fillStyle = '#ff2e6e'; ctx.globalAlpha = alpha * 0.5; ctx.beginPath(); ctx.arc(-f * 5, -20, 3, 0, Math.PI * 2); ctx.fill(); ctx.globalAlpha = alpha;
    // Belly tank shows how much liquid is left.
    ctx.fillStyle = C.out; ctx.beginPath(); ctx.roundRect(-8 - f * 2, -17, 14, 11, 4); ctx.fill();
    const lvl = 9 * g.water / T.maxShots;
    ctx.fillStyle = liquid; ctx.beginPath(); ctx.roundRect(-7 - f * 2, -7 - lvl, 12, lvl, 2); ctx.fill();
    // Mouth.
    if (p.mouth > 0) {
      ctx.fillStyle = C.out; ctx.beginPath(); ctx.ellipse(f * 10, -18, 6, 6, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = liquid; ctx.beginPath(); ctx.ellipse(f * 11, -18, 4, 4, 0, 0, Math.PI * 2); ctx.fill();
    } else { ctx.strokeStyle = C.out; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(f * 6, -20, 3, 0.1, Math.PI - 0.1); ctx.stroke(); }
    ctx.restore();
  }

  private drawHopper(g: Game, h: Hopper, i: number) {
    const ctx = this.ctx, color = C.hoppers[i % C.hoppers.length];
    let sxs = 1, sys = 1;
    if (!h.grounded) { sxs = 0.88; sys = 1.18; }
    else if (h.hopT < 0.2) { sxs = 1.2; sys = 0.72; } // wind-up before a hop
    else sys = 1 + Math.sin(this.t * 5 + i) * 0.05;
    ctx.save();
    ctx.translate(h.x + h.w / 2, h.y + h.h);
    if (h.flung) { ctx.translate(0, -12); ctx.rotate(this.t * 14 + i); ctx.translate(0, 12); }
    ctx.scale(sxs, sys);
    this.dome(0, 0, 14, 25, color);
    ctx.fillStyle = 'rgba(255,255,255,0.55)'; ctx.beginPath(); ctx.ellipse(-6, -17, 4, 2.5, -0.5, 0, Math.PI * 2); ctx.fill();
    const look = Math.sign(g.player.x - h.x);
    this.eye(-5, -11, 4, look, 0, h.flung);
    this.eye(5, -11, 4, look, 0, h.flung);
    ctx.fillStyle = C.out;
    if (h.flung || h.shoved) { ctx.beginPath(); ctx.arc(0, -3.5, 3, 0, Math.PI * 2); ctx.fill(); } // "o" mouth
    else { ctx.beginPath(); ctx.arc(0, -5, 3.5, 0, Math.PI); ctx.fill(); }
    ctx.restore();
  }

  private drawCamel(g: Game, c: Game['camels'][number]) {
    const ctx = this.ctx, full = c.reusable || !c.used;
    const sq = c.bump > 0 ? 6 * (c.bump / 0.25) : 0;
    const liquid = g.mixed ? C.acid : C.water;
    const x = c.x, y = c.y + sq;
    // Legs.
    for (const lx of [6, 16, 30, 40]) this.pill(x + lx, c.y + 24, 5, 12, 2, C.camelDark);
    // Hump: a glass tank of liquid.
    this.dome(x + 22, y + 14, 14, 16 - sq, full ? liquid : '#b9a7c9');
    ctx.fillStyle = 'rgba(255,255,255,0.6)'; ctx.beginPath(); ctx.ellipse(x + 17, y + 5, 3, 5, 0.5, 0, Math.PI * 2); ctx.fill();
    // Body with a striped blanket.
    this.pill(x + 2, y + 12, 44, 15 - sq / 2, 7, C.camel);
    ctx.fillStyle = '#e63946'; ctx.fillRect(x + 12, y + 12, 20, 4); ctx.fillStyle = '#2ec4b6'; ctx.fillRect(x + 12, y + 16, 20, 3);
    // Neck and head.
    this.pill(x + 40, y - 2, 8, 20, 4, C.camel);
    this.pill(x + 40, y - 8, 20, 12, 5, C.camel);
    this.eye(x + 51, y - 4, 2.6, 1, 0, c.bump > 0);
    ctx.fillStyle = C.out; ctx.fillRect(x + 55, y + Math.sin(this.t * 5) * 1, 4, 2); // chewing
    this.pill(x + 41, y - 13, 4, 6, 2, C.camelDark); // ear
    if (full) this.outlined(`+${T.refillShots}`, x + 22, c.y - 14 + Math.sin(this.t * 4 + x) * 3, liquid, 16);
  }

  private drawBoss(g: Game) {
    const ctx = this.ctx, b = g.boss, p = g.player;
    if (b.state === 'dead') return;
    const bcx = b.x + b.w / 2;
    // Shadow on the ground: shows where a leap will land.
    const height = GROUND - (b.y + b.h), sc = Math.max(0.35, 1 - height / 300);
    ctx.fillStyle = 'rgba(29,15,58,0.35)'; ctx.beginPath(); ctx.ellipse(bcx, GROUND + 4, 58 * sc, 9 * sc, 0, 0, Math.PI * 2); ctx.fill();

    const crouch = b.state === 'crouch' ? 20 * (1 - Math.max(0, b.timer) / (T.bossCrouch * g.diff.bossCrouch)) : 0;
    const swell = b.state === 'burst' ? 30 * (1 - Math.max(0, b.timer) / T.bossBurst) : 0;
    const air = b.state === 'leap' ? -12 : 0;
    const wob = Math.sin(this.t * 5) * 3 + this.gulpT * 30;
    const w = b.w + crouch + swell + air + wob, h = b.h - crouch + swell - air - wob * 0.6;
    const jx = (b.state === 'crouch' || b.state === 'burst') ? (Math.random() - 0.5) * 4 : 0;
    const cx0 = bcx + jx, bottom = b.y + b.h;
    this.dome(cx0, bottom, w / 2, h, C.slime);
    ctx.fillStyle = 'rgba(255,255,255,0.5)'; ctx.beginPath(); ctx.ellipse(cx0 - w * 0.24, bottom - h * 0.72, 12, 6, -0.6, 0, Math.PI * 2); ctx.fill();
    // Belly: water rises with each gulp.
    const fill = b.gulps / T.bossGulps, bh = h - 30;
    ctx.save();
    ctx.beginPath(); ctx.ellipse(cx0, bottom - 3, w / 2 - 14, bh, 0, Math.PI, 0); ctx.clip();
    ctx.fillStyle = C.slimeDark; ctx.fillRect(cx0 - w / 2, bottom - h, w, h);
    const lvl = bottom - 3 - bh * fill;
    ctx.fillStyle = C.water; ctx.beginPath(); ctx.moveTo(cx0 - w / 2, bottom);
    for (let x = -w / 2; x <= w / 2; x += 6) ctx.lineTo(cx0 + x, lvl + Math.sin(this.t * 6 + x * 0.15) * 2);
    ctx.lineTo(cx0 + w / 2, bottom); ctx.fill();
    ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 3; ctx.beginPath(); // the belly line
    for (let x = -w / 2; x <= w / 2; x += 6) ctx.lineTo(cx0 + x, lvl + Math.sin(this.t * 6 + x * 0.15) * 2);
    ctx.stroke();
    ctx.restore();
    // Googly eyes and mouth face the player.
    const fx = cx0 + b.face * w * 0.16, ey = bottom - h + 20;
    const lx = Math.sign(p.x - fx), ly = p.y < ey ? -0.5 : 0.5;
    this.eye(fx - 13, ey, 10, lx, ly); this.eye(fx + 13, ey, 10, lx, ly);
    if (b.state === 'open') {
      const my = ey + 24, pulse = 1 + Math.sin(this.t * 10) * 0.06;
      ctx.fillStyle = C.out; ctx.beginPath(); ctx.ellipse(fx, my, 24 * pulse, 15 * pulse, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#ff5d8f'; ctx.beginPath(); ctx.ellipse(fx, my + 6, 13, 7, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#ffffff'; ctx.fillRect(fx - 12, my - 13, 7, 6); ctx.fillRect(fx + 5, my - 13, 7, 6);
      // Arrow that marks the target.
      const ay = bottom - h - 26 + Math.sin(this.t * 8) * 5;
      ctx.fillStyle = C.out; ctx.beginPath(); ctx.moveTo(cx0 - 14, ay - 14); ctx.lineTo(cx0 + 14, ay - 14); ctx.lineTo(cx0, ay + 6); ctx.fill();
      ctx.fillStyle = C.water; ctx.beginPath(); ctx.moveTo(cx0 - 9, ay - 11); ctx.lineTo(cx0 + 9, ay - 11); ctx.lineTo(cx0, ay + 1); ctx.fill();
    } else { ctx.strokeStyle = C.out; ctx.lineWidth = 4; ctx.lineCap = 'round'; ctx.beginPath(); ctx.arc(fx, ey + 16, 12, 0.2, Math.PI - 0.2); ctx.stroke(); }
  }

  private drawChalk(g: Game, slamGlyph: string) {
    const ctx = this.ctx, c = g.chalk;
    if (c.dead) return;
    const jitter = c.flash > 0 || c.hole ? Math.round((Math.random() - 0.5) * 3) : 0;
    const x = Math.round(c.x) + jitter, y = c.y;
    const step = c.hole ? 0 : Math.sin(this.t * 8);
    this.pill(x + 6, y + c.h - 6 - Math.max(0, step) * 3, 10, 6, 3, C.out);
    this.pill(x + 24, y + c.h - 6 - Math.max(0, -step) * 3, 10, 6, 3, C.out);
    this.pill(x + 1, y + 1, c.w - 2, c.h - 6, 8, C.chalkBody);
    this.eye(x + 12, y + 20, 4.5, c.dir, 0); this.eye(x + 28, y + 20, 4.5, c.dir, 0);
    if (c.hole) { ctx.fillStyle = C.out; ctx.beginPath(); ctx.arc(x + 20, y + 33, 4, 0, Math.PI * 2); ctx.fill(); } // worried mouth
    // Chalk armor: 5x6 pastel cells. Acid hits flake clusters away; the third opens a hole on top.
    const gone1 = ['0,0', '4,1', '1,4', '3,5', '0,3'];
    const gone2 = ['4,4', '2,3', '0,5', '4,3', '4,0', '1,5'];
    const hole = ['1,0', '2,0', '3,0', '1,1', '2,1', '3,1'];
    for (let r = 0; r < 6; r++) for (let col = 0; col < 5; col++) {
      const k = `${col},${r}`;
      if (r === 2 && (col === 1 || col === 3)) continue; // eye slits
      if (c.armor >= 1 && gone1.includes(k)) continue;
      if (c.armor >= 2 && gone2.includes(k)) continue;
      if (c.hole && hole.includes(k)) continue;
      ctx.fillStyle = C.out; ctx.fillRect(x + col * 8 - 1, y + r * 8 - 1, 10, 10);
      ctx.fillStyle = C.chalkCells[(col * 3 + r * 2) % C.chalkCells.length];
      ctx.fillRect(x + col * 8 + 0.5, y + r * 8 + 0.5, 7, 7);
    }
    if (c.hole) {
      ctx.strokeStyle = C.acid; ctx.lineWidth = 3; ctx.globalAlpha = 0.6 + 0.4 * Math.sin(this.t * 10);
      ctx.beginPath(); ctx.roundRect(x + 6, y - 3, 28, 20, 5); ctx.stroke(); ctx.globalAlpha = 1;
      // Prompt over the hole shows the slam button.
      const ready = g.slamCd <= 0;
      const bob = Math.sin(this.t * 8) * 4;
      const label = ready ? slamGlyph : `${slamGlyph} ${g.slamCd.toFixed(1)}s`;
      ctx.font = `20px ${FONT}`;
      const bw = Math.max(36, ctx.measureText(label).width + 20);
      this.pill(x + 20 - bw / 2, y - 58 + bob, bw, 32, 10, ready ? C.acid : '#8d86a8');
      ctx.fillStyle = C.out; ctx.beginPath(); ctx.moveTo(x + 12, y - 25 + bob); ctx.lineTo(x + 28, y - 25 + bob); ctx.lineTo(x + 20, y - 12 + bob); ctx.fill();
      ctx.textAlign = 'center'; ctx.fillText(label, x + 20, y - 35 + bob);
    }
  }

  private drawEffects(dt: number) {
    const ctx = this.ctx;
    this.parts = this.parts.filter((q) => {
      q.life += dt; q.vy += q.grav * dt; q.x += q.vx * dt; q.y += q.vy * dt;
      if (q.life >= q.max) return false;
      const k = 1 - q.life / q.max;
      ctx.globalAlpha = Math.min(1, k * 1.5); ctx.fillStyle = q.color;
      ctx.beginPath(); ctx.arc(q.x, q.y, q.size * (0.4 + 0.6 * k), 0, Math.PI * 2); ctx.fill();
      return true;
    });
    this.rings = this.rings.filter((r) => {
      r.life += dt;
      if (r.life >= r.max) return false;
      const k = r.life / r.max, grow = 1 - Math.pow(1 - k, 3);
      ctx.globalAlpha = 1 - k; ctx.strokeStyle = r.color; ctx.lineWidth = 8 * (1 - k) + 1;
      ctx.beginPath(); ctx.ellipse(r.x, r.y, r.radius * grow, r.radius * 0.35 * grow, 0, 0, Math.PI * 2); ctx.stroke();
      return true;
    });
    this.popups = this.popups.filter((q) => {
      q.life += dt;
      if (q.life >= 0.9) return false;
      const k = q.life / 0.9, scale = k < 0.15 ? 0.5 + k / 0.15 * 0.7 : 1.2 - Math.min(0.2, (k - 0.15) * 1.5);
      ctx.globalAlpha = k > 0.7 ? (1 - k) / 0.3 : 1;
      this.outlined(q.text, q.x, q.y - k * 46, q.color, q.size * scale);
      return true;
    });
    ctx.globalAlpha = 1;
  }

  private drawHud(g: Game, glyph: (typeof GLYPHS)[Device], dt: number) {
    const ctx = this.ctx, liquid = g.mixed ? C.acid : C.water;
    ctx.fillStyle = C.out; ctx.beginPath(); ctx.roundRect(8, 8, 316, 158, 18); ctx.fill();
    ctx.fillStyle = C.panel; ctx.strokeStyle = C.player; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.roundRect(11, 11, 310, 152, 15); ctx.fill(); ctx.stroke();
    // Hearts.
    for (let i = 0; i < T.hearts; i++) {
      const on = i < g.hearts;
      const beat = on && i === g.hearts - 1 ? 1 + Math.sin(this.t * 6) * 0.06 : 1;
      const jig = this.heartT > 0 ? (Math.random() - 0.5) * 6 : 0;
      ctx.save(); ctx.translate(36 + i * 32 + jig, 34); ctx.scale(beat, beat);
      for (const [col, s] of [[C.out, 1.25], [on ? C.heart : '#4a3a66', 1]] as const) {
        ctx.fillStyle = col;
        ctx.beginPath(); ctx.arc(-5.5 * s, -3 * s, 7 * s, 0, Math.PI * 2); ctx.arc(5.5 * s, -3 * s, 7 * s, 0, Math.PI * 2); ctx.fill();
        ctx.beginPath(); ctx.moveTo(-12 * s, 0); ctx.lineTo(12 * s, 0); ctx.lineTo(0, 13 * s); ctx.fill();
      }
      if (on) { ctx.fillStyle = 'rgba(255,255,255,0.7)'; ctx.beginPath(); ctx.arc(-6, -5, 2.5, 0, Math.PI * 2); ctx.fill(); }
      ctx.restore();
    }
    // Shots remaining.
    const pop = 1 + this.hudPop;
    for (let i = 0; i < T.maxShots; i++) {
      const on = i < g.water, dx = 30 + i * 17, dy = 70, s = on && i === g.water - 1 ? pop : 1;
      ctx.fillStyle = C.out; ctx.beginPath(); ctx.moveTo(dx, dy - 13 * s); ctx.lineTo(dx + 7.5 * s, dy); ctx.arc(dx, dy, 7.5 * s, 0, Math.PI); ctx.fill();
      ctx.fillStyle = on ? liquid : '#4a3a66'; ctx.beginPath(); ctx.moveTo(dx, dy - 9.5 * s); ctx.lineTo(dx + 5.5 * s, dy); ctx.arc(dx, dy, 5.5 * s, 0, Math.PI); ctx.fill();
    }
    // Satchel: holds the Fizz Core once earned. Next to it, what is in the tank right now.
    this.pill(22, 114, 30, 22, 8, '#a86a32');
    ctx.fillStyle = '#7a4a20'; ctx.beginPath(); ctx.roundRect(22, 114, 30, 9, [8, 8, 4, 4]); ctx.fill();
    if (g.hasCore) {
      const glow = g.mixed ? 1 : 0.55 + 0.25 * Math.sin(this.t * 4);
      ctx.fillStyle = C.out; ctx.beginPath(); ctx.arc(37, 127, 7.5, 0, Math.PI * 2); ctx.fill();
      ctx.globalAlpha = glow; ctx.fillStyle = C.acid; ctx.beginPath(); ctx.arc(37, 127, 5.5, 0, Math.PI * 2); ctx.fill(); ctx.globalAlpha = 1;
    }
    this.outlined(g.mixed ? 'H\u2082O + CO\u2082 = carbonic acid' : 'H\u2082O  water', 62, 131, liquid, 13, 'left');
    // pH strip: 7 for water, about 4 for the fizzy acid.
    this.ph += ((g.mixed ? 4 : 7) - this.ph) * Math.min(1, dt * 6);
    this.outlined(`pH ${this.ph.toFixed(1)}`, 22, 154, liquid, 12, 'left');
    const sx0 = 78, sw = 150;
    ctx.fillStyle = C.out; ctx.beginPath(); ctx.roundRect(sx0 - 2, 143, sw + 4, 12, 6); ctx.fill();
    const strip = ctx.createLinearGradient(sx0, 0, sx0 + sw, 0);
    strip.addColorStop(0, '#ff4d6d'); strip.addColorStop(0.3, '#ffd93d'); strip.addColorStop(0.5, '#7dff5a'); strip.addColorStop(0.75, '#5fd0ff'); strip.addColorStop(1, '#b388ff');
    ctx.fillStyle = strip; ctx.beginPath(); ctx.roundRect(sx0, 145, sw, 8, 4); ctx.fill();
    const mxp = sx0 + sw * this.ph / 14;
    ctx.fillStyle = C.out; ctx.beginPath(); ctx.arc(mxp, 149, 7, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#ffffff'; ctx.beginPath(); ctx.arc(mxp, 149, 4.5, 0, Math.PI * 2); ctx.fill();
    if (g.hasCore) this.rich(`{[${glyph.mix}]} mix`, 312, 154, 12, 'right');
    // Crit charge: a rainbow bar.
    const full = g.crit >= T.critKills;
    ctx.fillStyle = C.out; ctx.beginPath(); ctx.roundRect(22, 86, 176, 16, 8); ctx.fill();
    for (let i = 0; i < T.critKills; i++) {
      ctx.fillStyle = i < g.crit ? `hsl(${i * 32 + (full ? this.t * 200 : 0)}, 95%, 62%)` : '#4a3a66';
      ctx.beginPath(); ctx.roundRect(25 + i * 17, 89, 15, 10, 4); ctx.fill();
    }
    this.outlined(full ? `CRIT [${glyph.crit}]!` : 'CRIT', 206, 100, full ? (Math.floor(this.t * 6) % 2 ? C.acid : '#ffffff') : C.dim, full ? 15 : 13, 'left');
    // Slam readiness.
    const ready = g.slamCd <= 0, cxh = 276, cyh = 46, r = 20 + (ready ? Math.sin(this.t * 5) * 1.5 : 0);
    ctx.lineWidth = 12; ctx.strokeStyle = C.out; ctx.beginPath(); ctx.arc(cxh, cyh, r, 0, Math.PI * 2); ctx.stroke();
    ctx.lineWidth = 7; ctx.strokeStyle = '#4a3a66'; ctx.beginPath(); ctx.arc(cxh, cyh, r, 0, Math.PI * 2); ctx.stroke();
    ctx.strokeStyle = ready ? C.slime : '#ff9f43';
    ctx.beginPath(); ctx.arc(cxh, cyh, r, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * (1 - g.slamCd / T.slamCooldown)); ctx.stroke();
    this.outlined(ready ? glyph.slam : g.slamCd.toFixed(1), cxh, cyh + 6, ready ? C.slime : '#ffffff', ready ? 18 : 15);
    this.outlined('SLAM', cxh, cyh + 44, ready ? C.slime : C.dim, 12);
    // Bindings line.
    const line = this.bindings(glyph, g.hasCore);
    const lw = this.rich(line, 0, 0, 13, 'left', false) + 24;
    ctx.fillStyle = C.panel; ctx.beginPath(); ctx.roundRect(VIEW_W - lw - 10, VIEW_H - 34, lw, 24, 12); ctx.fill();
    this.rich(line, VIEW_W - 22, VIEW_H - 17, 13, 'right');
    if (g.difficulty !== 'normal') this.outlined(g.diff.label.toUpperCase(), 20, 184, C.dim, 12, 'left');
  }

  private bindings(glyph: (typeof GLYPHS)[Device], mix = true) {
    return `Move {${glyph.move}}   Jump {${glyph.jump}}   Spit {${glyph.spit}}   Slam {${glyph.slam}}   Crit {${glyph.crit}}` + (mix ? `   Mix {${glyph.mix}}` : '');
  }

  // Vats, flasks and pipes behind the last stretch of the level. Drawing only.
  private drawLab(visible: (x: number, pad?: number) => boolean) {
    const ctx = this.ctx, liquids = [C.acid, '#ff5d8f', C.water, C.slime];
    const x1 = 4620, x2 = WORLD_W;
    ctx.globalAlpha = 0.8;
    ctx.fillStyle = C.out; ctx.fillRect(x1, 62, x2 - x1, 16);
    ctx.fillStyle = '#8d86a8'; ctx.fillRect(x1, 65, x2 - x1, 10);
    ctx.fillStyle = '#cbb8f0'; ctx.fillRect(x1, 65, x2 - x1, 3);
    for (let x = x1; x < x2; x += 120) { if (visible(x)) this.pill(x, 59, 10, 22, 3, '#6a6390'); }
    for (const it of this.lab) {
      if (!visible(it.x, 120)) continue;
      const col = liquids[it.hue];
      if (it.kind === 0) { // tall vat fed from the pipe
        ctx.fillStyle = C.out; ctx.fillRect(it.x - 5, 76, 10, GROUND - 190);
        ctx.fillStyle = '#8d86a8'; ctx.fillRect(it.x - 3, 76, 6, GROUND - 190);
        this.pill(it.x - 32, GROUND - 116, 64, 116, 12, '#3b2a6e');
        const lvl = 70 + Math.sin(this.t * 1.5 + it.x) * 4;
        ctx.fillStyle = col; ctx.beginPath(); ctx.roundRect(it.x - 28, GROUND - lvl, 56, lvl - 4, [4, 4, 9, 9]); ctx.fill();
        ctx.fillStyle = 'rgba(255,255,255,0.75)';
        for (let i = 0; i < 4; i++) { const by = (this.t * 34 + i * 23 + it.x) % (lvl - 14); ctx.beginPath(); ctx.arc(it.x - 18 + i * 12, GROUND - 10 - by, 2.5 + (i % 2), 0, Math.PI * 2); ctx.fill(); }
        ctx.fillStyle = 'rgba(255,255,255,0.25)'; ctx.fillRect(it.x - 24, GROUND - 108, 6, 96);
      } else { // conical flask with rising bubbles
        ctx.fillStyle = C.out; ctx.beginPath(); ctx.moveTo(it.x - 9, GROUND - 78); ctx.lineTo(it.x + 9, GROUND - 78); ctx.lineTo(it.x + 9, GROUND - 52); ctx.lineTo(it.x + 32, GROUND); ctx.lineTo(it.x - 32, GROUND); ctx.lineTo(it.x - 9, GROUND - 52); ctx.fill();
        ctx.fillStyle = '#3b2a6e'; ctx.beginPath(); ctx.moveTo(it.x - 6, GROUND - 75); ctx.lineTo(it.x + 6, GROUND - 75); ctx.lineTo(it.x + 6, GROUND - 51); ctx.lineTo(it.x + 27, GROUND - 3); ctx.lineTo(it.x - 27, GROUND - 3); ctx.lineTo(it.x - 6, GROUND - 51); ctx.fill();
        ctx.fillStyle = col; ctx.beginPath(); ctx.moveTo(it.x - 15, GROUND - 30); ctx.lineTo(it.x + 15, GROUND - 30); ctx.lineTo(it.x + 27, GROUND - 3); ctx.lineTo(it.x - 27, GROUND - 3); ctx.fill();
        ctx.fillStyle = 'rgba(255,255,255,0.8)';
        for (let i = 0; i < 3; i++) { const by = (this.t * 40 + i * 31 + it.x) % 90; ctx.beginPath(); ctx.arc(it.x + Math.sin(this.t * 3 + i * 2 + it.x) * 4, GROUND - 16 - by, 2 + (i % 2), 0, Math.PI * 2); ctx.fill(); }
      }
    }
    ctx.globalAlpha = 1;
  }

  // Paused card shown when the Fizz Core is picked up: mix it into the tank now, or keep it in the satchel.
  private drawChoice(g: Game, glyph: (typeof GLYPHS)[Device]) {
    const ctx = this.ctx;
    ctx.fillStyle = 'rgba(29,15,58,0.82)'; ctx.fillRect(0, 0, VIEW_W, VIEW_H);
    this.pill(170, 96, 620, 348, 26, '#2b1a5e');
    ctx.strokeStyle = C.acid; ctx.lineWidth = 3; ctx.beginPath(); ctx.roundRect(176, 102, 608, 336, 22); ctx.stroke();
    // The core itself.
    ctx.save(); ctx.translate(VIEW_W / 2, 150); ctx.rotate(this.t * 1.5);
    ctx.fillStyle = 'rgba(255,217,61,0.35)';
    for (let i = 0; i < 8; i++) { ctx.rotate(Math.PI / 4); ctx.beginPath(); ctx.moveTo(-6, 0); ctx.lineTo(0, -40); ctx.lineTo(6, 0); ctx.fill(); }
    ctx.restore();
    ctx.fillStyle = C.out; ctx.beginPath(); ctx.arc(VIEW_W / 2, 150, 21, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = C.acid; ctx.beginPath(); ctx.arc(VIEW_W / 2, 150, 18, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#fff6d0'; ctx.beginPath(); ctx.arc(VIEW_W / 2 - 6, 144, 5, 0, Math.PI * 2); ctx.fill();
    this.outlined('FIZZ CORE', VIEW_W / 2, 214, C.acid, 34);
    this.outlined('H\u2082O + CO\u2082 = carbonic acid, a gentle fizzy acid', VIEW_W / 2, 246, '#ffffff', 16);
    this.outlined('Acid eats armor.  Water shoves sprites and gets swallowed.', VIEW_W / 2, 270, C.dim, 14);
    const opts = [
      { x: 205, label: 'Mix now', sub: 'tank turns to acid', color: C.acid },
      { x: 495, label: 'Keep in satchel', sub: 'tank stays water', color: C.water },
    ];
    opts.forEach((o, i) => {
      const on = g.choiceSel === i, k = on ? 1 + Math.sin(this.t * 6) * 0.03 : 1;
      ctx.save(); ctx.translate(o.x + 130, 322); ctx.scale(k, k);
      ctx.globalAlpha = on ? 1 : 0.5;
      if (on) { ctx.fillStyle = '#ffffff'; ctx.beginPath(); ctx.roundRect(-136, -34, 272, 68, 34); ctx.fill(); }
      this.pill(-130, -28, 260, 56, 28, o.color);
      ctx.fillStyle = C.out; ctx.font = `22px ${FONT}`; ctx.textAlign = 'center'; ctx.fillText(o.label, 0, 8);
      ctx.restore();
      ctx.globalAlpha = on ? 1 : 0.5;
      this.outlined(o.sub, o.x + 130, 378, o.color, 13);
      ctx.globalAlpha = 1;
    });
    this.rich(`{${glyph.move}} choose     {${glyph.confirm}} confirm     switch any time with {[${glyph.mix}]}`, VIEW_W / 2, 418, 14);
  }

  private rainbowTitle(title: string, y: number, size: number) {
    const ctx = this.ctx;
    ctx.font = `${size}px ${FONT}`;
    const widths = [...title].map((ch) => ctx.measureText(ch).width);
    let x = VIEW_W / 2 - widths.reduce((a, b) => a + b, 0) / 2;
    for (let i = 0; i < title.length; i++) {
      this.outlined(title[i], x + widths[i] / 2, y + Math.sin(this.t * 5 + i * 0.6) * 10, `hsl(${i * 30 + this.t * 80}, 95%, 65%)`, size);
      x += widths[i];
    }
  }

  // Start screen: the opening scene behind a tint, the name, the difficulty slider and the start button.
  drawTitle(g: Game, dt: number, device: Device, difficulty: number, pad: { id: string; learned: boolean; standard: boolean } | null) {
    const ctx = this.ctx, glyph = GLYPHS[device];
    this.draw(g, dt, device);
    ctx.setTransform(this.scale, 0, 0, this.scale, 0, 0);
    const grad = ctx.createLinearGradient(0, 0, 0, VIEW_H);
    grad.addColorStop(0, 'rgba(36,22,99,0.93)'); grad.addColorStop(1, 'rgba(107,47,160,0.8)');
    ctx.fillStyle = grad; ctx.fillRect(0, 0, VIEW_W, VIEW_H);

    this.rainbowTitle('gemeida', 130, 92);
    this.outlined('spit, slam, fizz', VIEW_W / 2, 180, C.dim, 20);

    // Difficulty slider with three notches.
    const s = TITLE_UI.slider, name = DIFFICULTY_ORDER[difficulty], d = DIFFICULTY[name];
    const colors = [C.slime, C.acid, C.heart];
    this.outlined('DIFFICULTY', VIEW_W / 2, s.y - 34, '#ffffff', 16);
    this.pill(s.x, s.y - 5, s.w, 10, 5, '#4a3a66');
    this.pill(s.x, s.y - 5, Math.max(10, s.w * difficulty / 2), 10, 5, colors[difficulty]);
    DIFFICULTY_ORDER.forEach((n, i) => {
      const nx = s.x + s.w * i / 2, on = i === difficulty;
      ctx.fillStyle = C.out; ctx.beginPath(); ctx.arc(nx, s.y, on ? 17 : 10, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = on ? colors[i] : '#8d86a8'; ctx.beginPath(); ctx.arc(nx, s.y, on ? 13.5 + Math.sin(this.t * 6) : 7, 0, Math.PI * 2); ctx.fill();
      this.outlined(DIFFICULTY[n].label, nx, s.y + 38, on ? colors[i] : C.dim, on ? 19 : 15);
    });
    this.outlined('\u25C0', s.x - 44, s.y + 8, difficulty > 0 ? '#ffffff' : '#4a3a66', 22);
    this.outlined('\u25B6', s.x + s.w + 44, s.y + 8, difficulty < 2 ? '#ffffff' : '#4a3a66', 22);
    this.outlined(d.blurb, VIEW_W / 2, s.y + 66, '#ffffff', 15);

    // Start button.
    const b = TITLE_UI.start, k = 1 + Math.sin(this.t * 4) * 0.04;
    ctx.save(); ctx.translate(b.x + b.w / 2, b.y + b.h / 2); ctx.scale(k, k);
    this.pill(-b.w / 2, -b.h / 2, b.w, b.h, b.h / 2, C.acid);
    ctx.fillStyle = C.out; ctx.font = `26px ${FONT}`; ctx.textAlign = 'center';
    ctx.fillText(`Start  [${glyph.confirm}]`, 0, 9);
    ctx.restore();

    const line = this.bindings(glyph);
    const lw = this.rich(line, 0, 0, 15, 'left', false) + 36;
    ctx.fillStyle = C.panel; ctx.beginPath(); ctx.roundRect(VIEW_W / 2 - lw / 2, 446, lw, 34, 17); ctx.fill();
    this.rich(line, VIEW_W / 2, 468, 15);
    this.rich(`{${glyph.move}} changes difficulty`, VIEW_W / 2, 504, 13);
    if (pad) {
      const state = pad.learned ? 'set up' : pad.standard ? 'standard layout' : 'not set up';
      this.rich(`Controller ${state}.  {[G]} controller setup`, VIEW_W / 2, 526, 13);
    }
  }

  // Controller setup overlay: asks for one control at a time and shows what the pad is sending.
  drawRemap(ask: string, step: number, total: number, seeing: string, padId: string) {
    const ctx = this.ctx;
    ctx.setTransform(this.scale, 0, 0, this.scale, 0, 0);
    ctx.fillStyle = 'rgba(29,15,58,0.94)'; ctx.fillRect(0, 0, VIEW_W, VIEW_H);
    this.outlined('CONTROLLER SETUP', VIEW_W / 2, 110, C.acid, 40);
    this.outlined(padId.length > 60 ? padId.slice(0, 60) + '...' : padId, VIEW_W / 2, 146, C.dim, 13);
    this.outlined(`Step ${step + 1} of ${total}`, VIEW_W / 2, 210, C.dim, 18);
    const k = 1 + Math.sin(this.t * 5) * 0.03;
    ctx.save(); ctx.translate(VIEW_W / 2, 270); ctx.scale(k, k);
    this.outlined(ask, 0, 0, '#ffffff', 38);
    ctx.restore();
    for (let i = 0; i < total; i++) {
      ctx.fillStyle = C.out; ctx.beginPath(); ctx.arc(VIEW_W / 2 + (i - (total - 1) / 2) * 30, 330, 10, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = i < step ? C.slime : i === step ? C.acid : '#4a3a66'; ctx.beginPath(); ctx.arc(VIEW_W / 2 + (i - (total - 1) / 2) * 30, 330, 7, 0, Math.PI * 2); ctx.fill();
    }
    this.outlined(seeing ? `Controller is sending: ${seeing}` : 'Release everything, then press the control once', VIEW_W / 2, 390, seeing ? C.water : C.dim, 16);
    this.rich('{[Esc]} cancel on the keyboard', VIEW_W / 2, 470, 14);
  }

  private drawClear(g: Game, glyph: (typeof GLYPHS)[Device], dt: number) {
    const confirmGlyph = glyph.confirm;
    const ctx = this.ctx;
    const grad = ctx.createLinearGradient(0, 0, 0, VIEW_H);
    grad.addColorStop(0, 'rgba(36,22,99,0.9)'); grad.addColorStop(1, 'rgba(255,95,158,0.8)');
    ctx.fillStyle = grad; ctx.fillRect(0, 0, VIEW_W, VIEW_H);
    if (Math.random() < 0.5) this.spawnConfetti();
    this.confetti = this.confetti.filter((q) => {
      q.life += dt; q.x += (q.vx + Math.sin(this.t * 3 + q.size) * 40) * dt; q.y += q.vy * dt;
      if (q.y > VIEW_H + 20) return false;
      ctx.save(); ctx.translate(q.x, q.y); ctx.rotate(q.life * (q.spin ?? 3)); ctx.fillStyle = q.color;
      ctx.fillRect(-q.size / 2, -q.size / 4, q.size, q.size / 2); ctx.restore();
      return true;
    });
    // Bouncing rainbow title.
    this.rainbowTitle('LEVEL CLEAR!', 200, 64);
    const mins = Math.floor(g.time / 60), secs = Math.floor(g.time % 60).toString().padStart(2, '0');
    this.outlined(`Time ${mins}:${secs}     Sprites defeated ${g.kills}     Retries ${g.deaths}`, VIEW_W / 2, 262, '#ffffff', 20);
    const s = 1 + Math.sin(this.t * 4) * 0.04;
    ctx.save(); ctx.translate(VIEW_W / 2, 338); ctx.scale(s, s);
    this.pill(-140, -30, 280, 60, 30, C.acid);
    ctx.fillStyle = C.out; ctx.font = `26px ${FONT}`; ctx.textAlign = 'center';
    ctx.fillText(`Replay  [${confirmGlyph}]`, 0, 9);
    ctx.restore();
    this.rich(`{[${glyph.spit}]} Menu and difficulty`, VIEW_W / 2, 412, 16);
    this.outlined(`Difficulty: ${g.diff.label}`, VIEW_W / 2, 290, C.dim, 15);
  }
}
