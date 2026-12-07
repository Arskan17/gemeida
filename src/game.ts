// Pure simulation. No DOM here, so the same code runs in the browser and in Node playtests.
import { T, DIFFICULTY, DifficultyName } from './tuning.js';
import { LEVEL, GROUND, KILL_Y, Rect } from './level.js';

export interface Input {
  moveX: number; // -1..1
  jumpHeld: boolean;
  jump: boolean; // pressed this step
  spit: boolean;
  slam: boolean;
  crit: boolean;
  mix: boolean;
  confirm: boolean;
}
export const NO_INPUT: Input = { moveX: 0, jumpHeld: false, jump: false, spit: false, slam: false, crit: false, mix: false, confirm: false };

export interface GameEvent { type: string; n?: number; x?: number; y?: number; acid?: boolean }

interface Body extends Rect { vx: number; vy: number; grounded: boolean }

export interface Player extends Body {
  facing: 1 | -1;
  state: 'normal' | 'dive' | 'critRise' | 'critDive' | 'auto';
  rebound: boolean; // keeps horizontal speed until the player steers or lands
  jumping: boolean;
  coyote: number;
  jumpBuf: number;
  pause: number;
  grace: number;
  spitCd: number;
  mouth: number; // visual: time the mouth stays open after a spit
  autoT: number;
  autoX: number;
  autoY: number;
}

export interface Hopper extends Body {
  alive: boolean;
  flung: boolean;
  shoved: boolean;
  min: number;
  max: number;
  hopT: number;
}

export interface Shot extends Rect { vx: number; acid: boolean; left: number }
export interface Camel extends Rect { reusable: boolean; used: boolean; bump: number }
export interface Boss extends Rect {
  vx: number; vy: number;
  state: 'dormant' | 'idle' | 'crouch' | 'leap' | 'open' | 'burst' | 'dead';
  timer: number;
  gulps: number;
  face: 1 | -1;
}
export interface Chalk extends Rect { armor: number; hole: boolean; dead: boolean; dir: 1 | -1; flash: number }

export interface Game {
  seed: number;
  difficulty: DifficultyName;
  diff: (typeof DIFFICULTY)[DifficultyName];
  menu: boolean; // set when the player asks for the start screen from the clear screen
  mode: 'play' | 'choice' | 'clear'; // 'choice' is the paused Fizz Core card
  choiceSel: 0 | 1; // 0 = mix now, 1 = keep in satchel
  choiceArmed: boolean; // direction input counts only after the stick or keys were released once
  choiceWait: number; // short delay before a confirm is accepted, so a held jump cannot skip the card
  time: number;
  player: Player;
  hearts: number;
  water: number;
  hasCore: boolean; // the Fizz Core is in the satchel
  mixed: boolean; // the tank currently holds acid instead of water
  mixCd: number;
  slamCd: number;
  crit: number;
  kills: number;
  deaths: number;
  hoppers: Hopper[];
  shots: Shot[];
  camels: Camel[];
  barrel: (Rect & { taken: boolean }) | null;
  boss: Boss;
  core: (Rect & { taken: boolean }) | null;
  chalk: Chalk;
  cp: number;
  entryWater: number;
  arenaLocked: boolean;
  exitOpen: boolean;
  lastSafe: { x: number; y: number };
  restart: boolean; // set when replay is confirmed on the clear screen
}

export interface StartOptions {
  start?: 'start' | 'pit' | 'step' | 'group' | 'boss' | 'chalk';
  shots?: number;
  crit?: number;
  difficulty?: DifficultyName;
  mixed?: boolean; // for the chalk start: begin on acid (default) or on water
}

const PW = 24, PH = 36;

function mulberry32(a: number) {
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const cx = (r: Rect) => r.x + r.w / 2;
const overlap = (a: Rect, b: Rect) => a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
const approach = (v: number, target: number, amount: number) =>
  v < target ? Math.min(target, v + amount) : Math.max(target, v - amount);
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

function newBoss(): Boss {
  return { x: LEVEL.arena.bossX - 55, y: GROUND - 80, w: 110, h: 80, vx: 0, vy: 0, state: 'dormant', timer: 0, gulps: 0, face: -1 };
}

export function createGame(seed = 1, opts: StartOptions = {}): Game {
  const rand = mulberry32(seed);
  const spot = LEVEL.barrelSpots[Math.floor(rand() * LEVEL.barrelSpots.length)];
  const difficulty = opts.difficulty ?? 'normal';
  const g: Game = {
    seed,
    difficulty,
    diff: DIFFICULTY[difficulty],
    menu: false,
    mode: 'play',
    choiceSel: 0,
    choiceArmed: false,
    choiceWait: 0,
    time: 0,
    player: {
      x: LEVEL.spawn.x - PW / 2, y: LEVEL.spawn.y - PH, w: PW, h: PH, vx: 0, vy: 0, grounded: false,
      facing: 1, state: 'normal', rebound: false, jumping: false, coyote: 0, jumpBuf: 0, pause: 0,
      grace: 0, spitCd: 0, mouth: 0, autoT: 0, autoX: 0, autoY: 0,
    },
    hearts: T.hearts,
    water: T.startShots,
    hasCore: false,
    mixed: false,
    mixCd: 0,
    slamCd: 0,
    crit: 0,
    kills: 0,
    deaths: 0,
    hoppers: LEVEL.hoppers.map((h, i) => ({
      x: h.x - 14, y: h.top - 24, w: 28, h: 24, vx: 0, vy: 0, grounded: false,
      alive: true, flung: false, shoved: false, min: h.min, max: h.max, hopT: 0.3 + (i % 3) * 0.2,
    })),
    shots: [],
    camels: LEVEL.camels.map((c) => ({ x: c.x - 24, y: GROUND - 36, w: 48, h: 36, reusable: c.reusable, used: false, bump: 0 })),
    barrel: { x: spot.x - 13, y: spot.top - 30, w: 26, h: 30, taken: false },
    boss: newBoss(),
    core: null,
    chalk: { x: LEVEL.chalk.x - 20, y: GROUND - 48, w: 40, h: 48, armor: 0, hole: false, dead: false, dir: -1, flash: 0 },
    cp: 0,
    entryWater: T.startShots,
    arenaLocked: false,
    exitOpen: false,
    lastSafe: { x: LEVEL.spawn.x - PW / 2, y: LEVEL.spawn.y - PH },
    restart: false,
  };
  applyStart(g, opts);
  return g;
}

// Debug starts, used by the playtests and by ?start= in the browser.
function applyStart(g: Game, o: StartOptions) {
  const place = (x: number, top = GROUND) => {
    g.player.x = x - PW / 2; g.player.y = top - PH;
    g.lastSafe = { x: g.player.x, y: g.player.y };
  };
  if (o.shots !== undefined) g.water = clamp(o.shots, 0, T.maxShots);
  if (o.crit !== undefined) g.crit = clamp(o.crit, 0, T.critKills);
  switch (o.start) {
    case 'pit': place(800); g.cp = 0; break;
    case 'step': place(1900, 400); g.cp = 1; break;
    case 'group': place(4660); g.cp = 3; break;
    case 'boss': place(5340); g.cp = LEVEL.bossCheckpoint; g.entryWater = g.water; break;
    case 'chalk':
      place(6370); g.cp = LEVEL.chalkCheckpoint;
      g.hasCore = true; g.mixed = o.mixed ?? true; g.boss.state = 'dead'; g.boss.gulps = T.bossGulps;
      break;
  }
}

export function solidsOf(g: Game): Rect[] {
  const s = LEVEL.solids.slice();
  if (g.arenaLocked) s.push(LEVEL.doorLeft);
  if (!g.hasCore) s.push(LEVEL.doorRight);
  return s;
}

function moveBody(b: Body, solids: Rect[], dt: number) {
  b.x += b.vx * dt;
  for (const s of solids) {
    if (!overlap(b, s)) continue;
    if (b.vx > 0) b.x = s.x - b.w;
    else if (b.vx < 0) b.x = s.x + s.w;
    b.vx = 0;
  }
  b.y += b.vy * dt;
  b.grounded = false;
  for (const s of solids) {
    if (!overlap(b, s)) continue;
    if (b.vy > 0) { b.y = s.y - b.h; b.grounded = true; }
    else if (b.vy < 0) b.y = s.y + s.h;
    b.vy = 0;
  }
}

const standingOn = (b: Rect, solids: Rect[]) =>
  solids.find((s) => Math.abs(s.y - (b.y + b.h)) < 0.5 && cx(b) >= s.x && cx(b) <= s.x + s.w);

export function step(g: Game, inp: Input, dt: number = T.step): GameEvent[] {
  const ev: GameEvent[] = [];
  if (g.mode === 'clear') {
    if (inp.confirm) g.restart = true;
    else if (inp.spit) g.menu = true;
    return ev;
  }
  if (g.mode === 'choice') {
    // The world is paused while the player decides what to do with the Fizz Core.
    g.choiceWait = Math.max(0, g.choiceWait - dt);
    if (Math.abs(inp.moveX) < 0.5) g.choiceArmed = true;
    else if (g.choiceArmed) g.choiceSel = inp.moveX < 0 ? 0 : 1;
    if (g.choiceWait > 0) return ev;
    if (inp.mix) g.choiceSel = 0;
    if (inp.confirm || inp.mix) {
      g.mixed = g.choiceSel === 0;
      g.mode = 'play';
      ev.push({ type: g.mixed ? 'mix' : 'keep', acid: g.mixed });
    }
    return ev;
  }
  g.time += dt;
  g.slamCd = Math.max(0, g.slamCd - dt);
  const solids = solidsOf(g);

  updatePlayer(g, inp, dt, solids, ev);
  updateWorld(g, dt, solids, ev);
  updateHoppers(g, dt, solids, ev);
  updateShots(g, dt, solids, ev);
  updateBoss(g, dt, ev);
  updateChalk(g, dt);
  contacts(g, ev);

  if (g.hearts <= 0) respawn(g, ev);
  return ev;
}

function updatePlayer(g: Game, inp: Input, dt: number, solids: Rect[], ev: GameEvent[]) {
  const p = g.player;
  p.grace = Math.max(0, p.grace - dt);
  p.spitCd = Math.max(0, p.spitCd - dt);
  p.mouth = Math.max(0, p.mouth - dt);

  if (p.state === 'auto') return updateAutoSlam(g, dt, ev);

  p.pause = Math.max(0, p.pause - dt);
  const mx = p.pause > 0 ? 0 : Math.abs(inp.moveX) > 0.3 ? Math.sign(inp.moveX) : 0;
  if (mx !== 0) p.facing = mx as 1 | -1;

  // Spit works in every state, including a rebound. Only slams have a cooldown beyond the tiny refire gap.
  if (inp.spit && p.spitCd <= 0) {
    if (g.water > 0) {
      g.water--;
      p.spitCd = T.spitCooldown;
      p.mouth = 0.15;
      g.shots.push({ x: p.facing > 0 ? p.x + p.w : p.x - 12, y: p.y + 10, w: 12, h: 8, vx: p.facing * T.shotSpeed, acid: g.mixed, left: T.shotRange });
      ev.push({ type: 'spit', acid: g.mixed });
    } else ev.push({ type: 'empty' });
  }

  // Mix: swap the tank between water and acid. Needs the Fizz Core in the satchel.
  g.mixCd = Math.max(0, g.mixCd - dt);
  if (inp.mix) {
    if (g.hasCore && g.mixCd <= 0) {
      g.mixed = !g.mixed;
      g.mixCd = T.mixGuard;
      ev.push({ type: 'mix', acid: g.mixed });
    } else if (!g.hasCore) ev.push({ type: 'deny' });
  }

  if (inp.slam && p.pause <= 0) {
    const c = g.chalk;
    if (c.hole && !c.dead && g.slamCd <= 0 && Math.abs(cx(c) - cx(p)) < T.autoSlamRange) {
      // One press: fly through the hole in the chalk armor.
      p.state = 'auto'; p.autoT = 0; p.autoX = p.x; p.autoY = p.y; p.vx = 0; p.vy = 0;
      p.facing = cx(c) >= cx(p) ? 1 : -1;
      ev.push({ type: 'dive' });
      return;
    }
    if (p.state === 'normal' && !p.grounded && g.slamCd <= 0) {
      p.state = 'dive'; p.rebound = false; p.jumping = false;
      ev.push({ type: 'dive' });
    } else if (p.state === 'normal') ev.push({ type: 'deny' });
  }

  if (inp.crit && p.pause <= 0 && p.state === 'normal') {
    if (g.crit >= T.critKills) {
      if (p.grounded) { p.state = 'critRise'; p.vy = -T.critHopVel; p.grounded = false; }
      else p.state = 'critDive';
      p.rebound = false; p.jumping = false;
      ev.push({ type: 'dive' });
    } else ev.push({ type: 'deny' });
  }

  if (p.state === 'dive' || p.state === 'critDive') {
    p.vx = 0;
    p.vy = T.slamDiveSpeed;
  } else {
    if (p.grounded) {
      p.rebound = false;
      p.vx = approach(p.vx, mx * T.runSpeed, T.groundAccel * dt);
    } else if (mx !== 0) {
      p.rebound = false; // steering takes over from the rebound
      p.vx = approach(p.vx, mx * T.runSpeed, T.airAccel * dt);
    } else if (!p.rebound) {
      p.vx = approach(p.vx, 0, T.airDrag * dt);
    }

    if (p.state === 'normal') {
      p.coyote = p.grounded ? T.coyoteTime : Math.max(0, p.coyote - dt);
      p.jumpBuf = inp.jump && p.pause <= 0 ? T.jumpBuffer : Math.max(0, p.jumpBuf - dt);
      if (p.jumpBuf > 0 && p.coyote > 0) {
        p.vy = -T.jumpVel; p.jumping = true; p.coyote = 0; p.jumpBuf = 0; p.grounded = false;
        ev.push({ type: 'jump' });
      }
      if (p.jumping && !inp.jumpHeld && p.vy < -T.jumpCutVel) p.vy = -T.jumpCutVel;
      if (p.vy >= 0) p.jumping = false;
    }
    p.vy += T.gravity * dt;
    if (p.state === 'critRise' && p.vy >= 0) p.state = 'critDive';
  }

  moveBody(p, solids, dt);

  if (p.grounded) {
    if (p.state === 'dive') {
      p.state = 'normal'; p.pause = T.slamWhiffPause;
      ev.push({ type: 'thud' });
    } else if (p.state === 'critDive') critBlast(g, ev);
    else if (p.state === 'normal') {
      const s = standingOn(p, LEVEL.solids);
      if (s) g.lastSafe = { x: clamp(p.x, s.x + 16, s.x + s.w - 16 - p.w), y: s.y - p.h };
    }
  }
}

function updateAutoSlam(g: Game, dt: number, ev: GameEvent[]) {
  const p = g.player, c = g.chalk;
  p.autoT += dt;
  const u = Math.min(1, p.autoT / T.autoSlamTime);
  const tx = cx(c) - p.w / 2, ty = c.y - p.h + 14;
  p.x = p.autoX + (tx - p.autoX) * u;
  p.y = p.autoY + (ty - p.autoY) * u - 4 * T.autoSlamArc * u * (1 - u);
  if (u >= 1) {
    c.dead = true;
    g.kills++;
    g.exitOpen = true;
    g.slamCd = T.slamCooldown;
    p.y = c.y - p.h;
    rebound(p);
    ev.push({ type: 'holeSlam', x: cx(c), y: c.y });
  }
}

function rebound(p: Player) {
  p.state = 'normal';
  p.vy = -T.reboundVy;
  p.vx = -p.facing * T.reboundVx; // backward relative to where the player faces
  p.rebound = true;
  p.jumping = false;
  p.grounded = false;
}

function credit(g: Game, ev: GameEvent[], h: Hopper) {
  h.alive = false;
  g.kills++;
  g.crit = Math.min(T.critKills, g.crit + 1);
  ev.push({ type: 'kill', x: cx(h), y: h.y, n: g.crit });
}

function critBlast(g: Game, ev: GameEvent[]) {
  const p = g.player;
  p.state = 'normal'; p.pause = T.critPause; p.vx = 0; p.vy = 0;
  g.crit = 0;
  ev.push({ type: 'critLand', x: cx(p), y: p.y + p.h });
  for (const h of g.hoppers) {
    if (!h.alive) continue;
    const dx = cx(h) - cx(p);
    if (Math.abs(dx) > T.critRadius || Math.abs(h.y - p.y) > 220) continue;
    credit(g, ev, h);
    h.flung = true;
    h.vx = (dx >= 0 ? 1 : -1) * (380 + Math.abs(dx));
    h.vy = -700;
  }
}

function hurt(g: Game, fromX: number, ev: GameEvent[]) {
  const p = g.player;
  if (p.grace > 0 || p.state === 'auto') return;
  g.hearts--;
  p.grace = T.grace * g.diff.grace;
  p.state = 'normal';
  p.vx = (cx(p) >= fromX ? 1 : -1) * T.hurtVx;
  p.vy = -T.hurtVy;
  p.rebound = true; p.jumping = false; p.grounded = false;
  ev.push({ type: 'hurt' });
}

function refill(g: Game): number {
  const before = g.water;
  g.water = Math.min(T.maxShots, g.water + T.refillShots);
  return g.water - before;
}

function updateWorld(g: Game, dt: number, _solids: Rect[], ev: GameEvent[]) {
  const p = g.player;
  for (const c of g.camels) c.bump = Math.max(0, c.bump - dt);
  g.chalk.flash = Math.max(0, g.chalk.flash - dt);

  // Pit: one heart, back to the last safe ledge.
  if (p.y > KILL_Y) {
    g.hearts--;
    ev.push({ type: 'pitfall' });
    if (g.hearts > 0) {
      p.x = g.lastSafe.x; p.y = g.lastSafe.y; p.vx = 0; p.vy = 0;
      p.state = 'normal'; p.rebound = false; p.grace = T.respawnGrace;
    }
  }

  // Checkpoints up to the boss door activate by walking past them.
  for (let i = g.cp + 1; i <= LEVEL.bossCheckpoint; i++) {
    if (p.grounded && cx(p) >= LEVEL.checkpoints[i].x) {
      g.cp = i;
      if (i === LEVEL.bossCheckpoint) g.entryWater = g.water;
      ev.push({ type: 'checkpoint' });
    }
  }

  if (g.barrel && !g.barrel.taken && overlap(p, g.barrel) && g.water < T.maxShots) {
    g.barrel.taken = true;
    ev.push({ type: 'refill', n: refill(g), acid: g.mixed });
  }

  // The arena door shuts behind the player and the fight starts.
  if (!g.arenaLocked && g.boss.state === 'dormant' && p.x > LEVEL.arena.lockX) {
    g.arenaLocked = true;
    g.entryWater = g.water;
    g.cp = Math.max(g.cp, LEVEL.bossCheckpoint);
    g.boss.state = 'idle'; g.boss.timer = T.bossIdle + 0.4;
    ev.push({ type: 'door' });
  }

  if (g.core && !g.core.taken && overlap(p, g.core)) {
    g.core.taken = true;
    g.hasCore = true;
    g.arenaLocked = false;
    g.cp = LEVEL.chalkCheckpoint;
    refill(g);
    g.mode = 'choice';
    g.choiceSel = 0;
    g.choiceArmed = false;
    g.choiceWait = T.choiceDelay;
    ev.push({ type: 'core' });
  }

  if (g.exitOpen && cx(p) > LEVEL.exitX) {
    g.mode = 'clear';
    ev.push({ type: 'clear' });
  }
}

function updateHoppers(g: Game, dt: number, solids: Rect[], ev: GameEvent[]) {
  const p = g.player;
  for (const h of g.hoppers) {
    if (h.flung) {
      h.vy += T.gravity * dt; h.x += h.vx * dt; h.y += h.vy * dt;
      if (h.y > KILL_Y + 200) h.flung = false;
      continue;
    }
    if (!h.alive) continue;
    h.vy += T.gravity * dt;
    moveBody(h, solids, dt);
    if (h.y > KILL_Y) { credit(g, ev, h); continue; } // shoved or knocked into a pit
    if (!h.grounded) continue;

    if (Math.abs(h.vx) > 5) { // sliding after a shove, or landing from a hop
      h.vx = approach(h.vx, 0, T.hopperFriction * dt * (h.shoved ? 1 : 8));
      continue;
    }
    h.vx = 0;
    const s = standingOn(h, solids);
    if (h.shoved && s) {
      // It survived the shove: re-leash it to wherever it ended up.
      h.shoved = false;
      h.min = Math.max(s.x + 20, cx(h) - 120);
      h.max = Math.min(s.x + s.w - 20, cx(h) + 120);
      h.hopT = T.hopWait * g.diff.hopWait;
    }
    h.hopT -= dt;
    if (h.hopT > 0) continue;
    h.hopT = T.hopWait * g.diff.hopWait;
    const dxp = cx(p) - cx(h);
    const home = (h.min + h.max) / 2;
    let dir = Math.abs(dxp) < T.hopperDetect ? Math.sign(dxp) : Math.abs(home - cx(h)) > 40 ? Math.sign(home - cx(h)) : 0;
    const hopVx = T.hopVx * g.diff.hopSpeed;
    const hopDist = hopVx * (2 * T.hopVy / T.gravity);
    const next = cx(h) + dir * hopDist;
    if (next < h.min || next > h.max) dir = 0;
    h.vx = dir * hopVx;
    h.vy = -T.hopVy;
  }
}

function updateShots(g: Game, dt: number, solids: Rect[], ev: GameEvent[]) {
  const b = g.boss, c = g.chalk;
  g.shots = g.shots.filter((s) => {
    const d = s.vx * dt;
    s.x += d; s.left -= Math.abs(d);
    if (s.left <= 0) return false;
    if (solids.some((r) => overlap(s, r))) { ev.push({ type: 'splash', x: s.x, y: s.y, acid: s.acid }); return false; }
    for (const h of g.hoppers) {
      if (!h.alive || !overlap(s, h)) continue;
      if (s.acid) { // acid is the armor tool: no shove, the hopper just fizzes in place
        h.hopT = Math.max(h.hopT, T.acidStun);
        ev.push({ type: 'fizzle', x: cx(h), y: h.y });
        return false;
      }
      h.vx = Math.sign(s.vx) * T.shoveVx; h.shoved = true;
      if (h.grounded) { h.vy = -T.shoveVy; h.grounded = false; } // no juggling: airborne hits only push sideways
      ev.push({ type: 'shove', x: s.x, y: s.y, acid: s.acid });
      return false;
    }
    if (b.state !== 'dormant' && b.state !== 'dead' && b.state !== 'burst' && overlap(s, b)) {
      if (b.state === 'open' && !s.acid) {
        b.gulps++;
        ev.push({ type: 'gulp', n: b.gulps, x: cx(b), y: b.y });
        if (b.gulps >= T.bossGulps) { b.state = 'burst'; b.timer = T.bossBurst; }
        else { b.state = 'idle'; b.timer = T.bossIdle; } // swallow, mouth closes
      } else ev.push({ type: 'splash', x: s.x, y: s.y, acid: s.acid });
      return false;
    }
    if (!c.dead && overlap(s, c)) {
      if (s.acid && c.armor < T.chalkHits) {
        c.armor++; c.flash = 0.25;
        ev.push({ type: 'acidHit', n: c.armor, x: cx(c), y: c.y + 10 });
        if (c.armor >= T.chalkHits) { c.hole = true; ev.push({ type: 'holeOpen', x: cx(c), y: c.y }); }
      } else if (!s.acid && !c.hole) ev.push({ type: 'noReaction', x: cx(c), y: c.y }); // water does nothing to chalk
      else ev.push({ type: 'splash', x: s.x, y: s.y, acid: s.acid });
      return false;
    }
    return true;
  });
}

function updateBoss(g: Game, dt: number, ev: GameEvent[]) {
  const b = g.boss, p = g.player;
  if (b.state === 'dormant' || b.state === 'dead') return;
  b.timer -= dt;
  if (b.state !== 'leap' && b.state !== 'burst') b.face = cx(p) >= cx(b) ? 1 : -1;
  switch (b.state) {
    case 'idle':
      if (b.timer <= 0) { b.state = 'crouch'; b.timer = T.bossCrouch * g.diff.bossCrouch; }
      break;
    case 'crouch':
      if (b.timer <= 0) {
        // Leap at the spot where the player is standing right now.
        const lo = LEVEL.arena.x1 + 20 + b.w / 2, hi = LEVEL.arena.x2 - b.w / 2;
        const target = clamp(cx(p), lo, hi);
        b.vx = clamp((target - cx(b)) / T.bossLeapTime, -T.bossMaxLeapVx, T.bossMaxLeapVx);
        b.vy = -T.gravity * T.bossLeapTime / 2;
        b.state = 'leap';
        ev.push({ type: 'leap' });
      }
      break;
    case 'leap':
      b.vy += T.gravity * dt;
      b.x += b.vx * dt; b.y += b.vy * dt;
      if (b.y + b.h >= GROUND && b.vy > 0) {
        b.y = GROUND - b.h; b.vx = 0; b.vy = 0;
        b.state = 'open'; b.timer = T.bossMouthOpen * g.diff.bossMouth;
        b.face = cx(p) >= cx(b) ? 1 : -1;
        ev.push({ type: 'bossLand', x: cx(b), y: GROUND });
      }
      break;
    case 'open':
      if (b.timer <= 0) { b.state = 'idle'; b.timer = T.bossIdle; }
      break;
    case 'burst':
      if (b.timer <= 0) {
        b.state = 'dead';
        g.core = { x: cx(b) - 12, y: GROUND - 44, w: 24, h: 24, taken: false };
        ev.push({ type: 'burst', x: cx(b), y: b.y + b.h / 2 });
      }
      break;
  }
}

function updateChalk(g: Game, dt: number) {
  const c = g.chalk;
  if (c.dead || c.hole) return; // an opened sprite stands stunned and fizzing
  c.x += c.dir * T.chalkSpeed * g.diff.chalkSpeed * dt;
  if (cx(c) < LEVEL.chalk.min) c.dir = 1;
  if (cx(c) > LEVEL.chalk.max) c.dir = -1;
}

function contacts(g: Game, ev: GameEvent[]) {
  const p = g.player;
  if (p.state === 'auto') return;
  const diving = p.state === 'dive';
  const hit: Rect = diving ? { x: p.x - T.slamReach, y: p.y, w: p.w + 2 * T.slamReach, h: p.h } : p;

  const bounce = (top: number, type: string, x: number) => {
    p.y = Math.min(p.y, top - p.h);
    rebound(p);
    g.slamCd = T.slamCooldown; // the cooldown starts at impact
    ev.push({ type, x, y: top });
  };

  for (const h of g.hoppers) {
    if (!h.alive || !overlap(hit, h)) continue;
    if (diving) { credit(g, ev, h); bounce(h.y, 'slamHit', cx(h)); return; }
    if (p.state === 'critDive') { critBlast(g, ev); return; }
    hurt(g, cx(h), ev);
  }

  for (const c of g.camels) {
    if (!diving || !overlap(hit, c)) continue;
    if (c.reusable || !c.used) {
      const got = refill(g);
      if (got > 0) c.used = true;
      ev.push({ type: 'refill', n: got, acid: g.mixed });
    }
    c.bump = 0.25;
    bounce(c.y, 'slamHit', cx(c)); // no kill, no crit charge
    return;
  }

  const b = g.boss;
  if (b.state !== 'dormant' && b.state !== 'dead' && b.state !== 'burst' && overlap(hit, b)) {
    if (diving) { bounce(b.y, 'clink', cx(b)); return; }
    if (p.state === 'critDive') { critBlast(g, ev); return; }
    hurt(g, cx(b), ev);
  }

  const c = g.chalk;
  if (!c.dead && overlap(hit, c)) {
    if (diving) { bounce(c.y, 'clink', cx(c)); return; } // armor holds without the hole
    if (p.state === 'critDive') { critBlast(g, ev); return; }
    if (!c.hole) hurt(g, cx(c), ev);
  }
}

function respawn(g: Game, ev: GameEvent[]) {
  const p = g.player;
  g.deaths++;
  g.hearts = T.hearts;
  g.shots = [];
  ev.push({ type: 'death' });

  if (g.hasCore) {
    // Retry the chalk encounter with the core and enough water for three shots.
    g.cp = LEVEL.chalkCheckpoint;
    g.water = Math.max(g.water, T.chalkRetryShots);
    if (!g.chalk.dead) {
      g.chalk.armor = 0; g.chalk.hole = false; g.chalk.x = LEVEL.chalk.x - g.chalk.w / 2; g.chalk.dir = -1;
    }
  } else if (g.cp === LEVEL.bossCheckpoint) {
    // Boss door: full health, the water the player walked in with, and a fresh fight.
    g.water = g.entryWater;
    g.boss = newBoss();
    g.core = null;
    g.arenaLocked = false;
  }
  const c = LEVEL.checkpoints[g.cp];
  p.x = c.x - p.w / 2; p.y = c.y - p.h; p.vx = 0; p.vy = 0;
  p.state = 'normal'; p.rebound = false; p.jumping = false; p.pause = 0; p.facing = 1;
  p.grace = T.respawnGrace;
  g.lastSafe = { x: p.x, y: p.y };
}

// Replay always starts a fresh run with a new barrel roll, on the same difficulty.
export function replay(g: Game): Game {
  return createGame(g.seed + 1, { difficulty: g.difficulty });
}
