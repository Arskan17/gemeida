// Browser entry: start screen, fixed-step loop, input wiring, audio and drawing.
import { createGame, step, replay, Game, StartOptions } from './game.js';
import { T, DIFFICULTY_ORDER } from './tuning.js';
import { InputMerger, readKeys, readPad, KEYS, PadBinding, Source, BIND_STEPS, activeSources } from './input.js';
import { Sfx } from './audio.js';
import { Renderer, TITLE_UI } from './render.js';
import { VIEW_W, VIEW_H } from './level.js';

const canvas = document.getElementById('game') as HTMLCanvasElement;
const renderer = new Renderer(canvas.getContext('2d')!);
const sfx = new Sfx();
const input = new InputMerger();
const keys = new Set<string>();

// Debug starts skip the start screen: ?start=pit|step|group|boss|chalk  &shots=3  &crit=10  &seed=7  &difficulty=hard
const q = new URLSearchParams(location.search);
const opts: StartOptions = {};
if (q.has('start')) opts.start = q.get('start') as StartOptions['start'];
if (q.has('shots')) opts.shots = Number(q.get('shots'));
if (q.has('crit')) opts.crit = Number(q.get('crit'));
if (q.has('mixed')) opts.mixed = q.get('mixed') !== '0';
let seed = q.has('seed') ? Number(q.get('seed')) : (Date.now() % 100000);

// The chosen difficulty is remembered between visits.
const STORE = 'gemeida.difficulty';
const load = () => { try { return localStorage.getItem(STORE); } catch { return null; } };
let difficulty = Math.max(0, DIFFICULTY_ORDER.indexOf((q.get('difficulty') ?? load() ?? 'normal') as never));
if (!DIFFICULTY_ORDER[difficulty]) difficulty = 1;
function setDifficulty(i: number) {
  const next = Math.max(0, Math.min(DIFFICULTY_ORDER.length - 1, i));
  if (next === difficulty) return;
  difficulty = next;
  try { localStorage.setItem(STORE, DIFFICULTY_ORDER[difficulty]); } catch { /* private mode */ }
  sfx.play({ type: 'checkpoint' });
}

const newGame = (o: StartOptions = {}) => createGame(seed++, { ...o, difficulty: DIFFICULTY_ORDER[difficulty] });
let screen: 'title' | 'game' = opts.start ? 'game' : 'title';
let game: Game = newGame(opts);
function startGame() {
  game = newGame();
  screen = 'game';
  sfx.play({ type: 'core' });
}
(window as unknown as { gemeida: unknown }).gemeida = {
  get game() { return game; },
  get screen() { return screen; },
  get difficulty() { return DIFFICULTY_ORDER[difficulty]; },
  get remapStep() { return remap ? remap.step : -1; },
  T,
};

window.addEventListener('keydown', (e) => {
  if (KEYS[e.code]) e.preventDefault();
  sfx.unlock();
  if (remap) { if (e.code === 'Escape') cancelRemap(); return; }
  if (screen === 'title' && e.code === 'KeyG') { const pad = firstPad(); if (pad) startRemap(pad); return; }
  keys.add(e.code);
});
window.addEventListener('keyup', (e) => keys.delete(e.code));
window.addEventListener('blur', () => keys.clear());

// Mouse on the start screen: click or drag the slider, click Start.
let dragging = false;
function pointer(e: PointerEvent) {
  const r = canvas.getBoundingClientRect();
  return { x: (e.clientX - r.left) * VIEW_W / r.width, y: (e.clientY - r.top) * VIEW_H / r.height };
}
function slideTo(x: number) {
  const s = TITLE_UI.slider;
  setDifficulty(Math.round((x - s.x) / (s.w / 2)));
}
canvas.addEventListener('pointerdown', (e) => {
  sfx.unlock();
  if (screen !== 'title') return;
  const p = pointer(e), s = TITLE_UI.slider, b = TITLE_UI.start;
  if (p.x > s.x - 60 && p.x < s.x + s.w + 60 && Math.abs(p.y - s.y) < 50) { dragging = true; slideTo(p.x); }
  else if (p.x > b.x && p.x < b.x + b.w && p.y > b.y && p.y < b.y + b.h) startGame();
});
canvas.addEventListener('pointermove', (e) => { if (dragging && screen === 'title') slideTo(pointer(e).x); });
window.addEventListener('pointerup', () => { dragging = false; });

function firstPad(): Gamepad | null {
  for (const pad of navigator.getGamepads?.() ?? []) if (pad && pad.connected) return pad;
  return null;
}

// Draw at the display's real resolution (including high-DPI), so nothing is upscaled and blurry.
function fitCanvas() {
  const rect = canvas.getBoundingClientRect();
  const w = Math.max(VIEW_W, Math.round(rect.width * (window.devicePixelRatio || 1)));
  if (canvas.width !== w) { canvas.width = w; canvas.height = Math.round(w * VIEW_H / VIEW_W); }
  renderer.scale = canvas.width / VIEW_W;
}

// Controller setup: the player presses each control once and the game learns that pad's layout.
// Learned layouts are stored per controller id.
const PAD_STORE = 'gemeida.pad.';
const bindings = new Map<string, PadBinding | null>();
function bindingFor(pad: Gamepad | null): PadBinding | null {
  if (!pad) return null;
  if (!bindings.has(pad.id)) {
    let b: PadBinding | null = null;
    try { b = JSON.parse(localStorage.getItem(PAD_STORE + pad.id) ?? 'null'); } catch { /* ignore */ }
    if (b && !BIND_STEPS.every((st) => (b as PadBinding)[st.key])) b = null; // saved before a control was added: set up again
    bindings.set(pad.id, b);
  }
  return bindings.get(pad.id) ?? null;
}
let remap: { padId: string; step: number; rest: number[]; armed: boolean; stuck: number; got: Partial<PadBinding> } | null = null;
let settle: number[] | null = null;
const skipped = new Set<string>(); // pads whose automatic setup was cancelled this session
function startRemap(pad: Gamepad) {
  remap = { padId: pad.id, step: 0, rest: [...pad.axes], armed: false, stuck: 0, got: {} };
  keys.clear();
}
function cancelRemap() { if (remap) skipped.add(remap.padId); remap = null; }
function updateRemap(pad: Gamepad | null): Source[] {
  if (!remap) return [];
  if (!pad || pad.id !== remap.padId) { remap = null; return []; }
  const active = activeSources(pad, remap.rest);
  // Everything must be released before the next control is learned, so one press never counts twice.
  if (!remap.armed) {
    if (active.length === 0) remap.armed = true;
    // A stick that was held when the setup began would leave a wrong resting value; re-take it after a moment.
    else if (active.every((s) => 'a' in s) && ++remap.stuck > 90) { remap.rest = [...pad.axes]; remap.stuck = 0; }
    return active;
  }
  remap.stuck = 0;
  if (active.length === 0) return active;
  remap.got[BIND_STEPS[remap.step].key] = active[0];
  remap.armed = false;
  remap.step++;
  sfx.play({ type: 'checkpoint' });
  if (remap.step >= BIND_STEPS.length) {
    const done = remap.got as PadBinding;
    bindings.set(remap.padId, done);
    try { localStorage.setItem(PAD_STORE + remap.padId, JSON.stringify(done)); } catch { /* private mode */ }
    settle = remap.rest; // the last press must be released before it counts as game input
    remap = null;
    sfx.play({ type: 'core' });
  }
  return active;
}
const describe = (s: Source) => ('b' in s ? `button ${s.b}` : `axis ${s.a} ${s.dir > 0 ? '+' : '-'}`);

let last = performance.now();
let acc = 0;
let lastDir = 0;

function frame(now: number) {
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;

  const pad = firstPad();
  fitCanvas();
  if (remap) {
    const active = updateRemap(pad);
    if (remap) {
      input.poll(readKeys(keys), readPad(null));
      input.consume();
      renderer.drawTitle(game, dt, input.device, difficulty, null);
      renderer.drawRemap(BIND_STEPS[remap.step].ask, remap.step, BIND_STEPS.length, active.map(describe).join(', '), remap.padId);
      requestAnimationFrame(frame);
      return;
    }
  }
  if (settle && (!pad || activeSources(pad, settle).length === 0)) settle = null;
  input.poll(readKeys(keys), settle ? readPad(null) : readPad(pad, bindingFor(pad)));
  if (input.anyPressed) sfx.unlock();
  // A pad the browser reports with a non-standard layout gets the setup automatically, once.
  if (screen === 'title' && pad && pad.mapping !== 'standard' && !bindingFor(pad) && !skipped.has(pad.id)) startRemap(pad);

  if (screen === 'title') {
    // Left/right moves the slider one notch per press; jump or confirm starts.
    const inp = input.consume();
    const dir = Math.abs(inp.moveX) > 0.5 ? Math.sign(inp.moveX) : 0;
    if (dir !== 0 && dir !== lastDir) setDifficulty(difficulty + dir);
    lastDir = dir;
    if (inp.confirm) startGame();
    renderer.drawTitle(game, dt, input.device, difficulty, pad ? { id: pad.id, learned: !!bindingFor(pad), standard: pad.mapping === 'standard' } : null);
    requestAnimationFrame(frame);
    return;
  }

  // Hit-pause: big impacts freeze the world for a few frames.
  if (renderer.freeze > 0) renderer.freeze -= dt;
  else acc += dt;
  while (renderer.freeze <= 0 && acc >= T.step) {
    acc -= T.step;
    for (const e of step(game, input.consume(), T.step)) {
      sfx.play(e);
      renderer.onEvent(e);
    }
    if (game.restart) game = replay(game);
    else if (game.menu) { game = newGame(); screen = 'title'; lastDir = 0; break; }
  }

  renderer.draw(game, dt, input.device);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
