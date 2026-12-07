// Browser entry: start screen, fixed-step loop, input wiring, audio and drawing.
import { createGame, step, replay, Game, StartOptions } from './game.js';
import { T, DIFFICULTY_ORDER } from './tuning.js';
import { InputMerger, readKeys, readPad, KEYS } from './input.js';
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
  T,
};

window.addEventListener('keydown', (e) => {
  if (KEYS[e.code]) e.preventDefault();
  keys.add(e.code);
  sfx.unlock();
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

let last = performance.now();
let acc = 0;
let lastDir = 0;

function frame(now: number) {
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;

  input.poll(readKeys(keys), readPad(firstPad()));
  if (input.anyPressed) sfx.unlock();
  fitCanvas();

  if (screen === 'title') {
    // Left/right moves the slider one notch per press; jump or confirm starts.
    const inp = input.consume();
    const dir = Math.abs(inp.moveX) > 0.5 ? Math.sign(inp.moveX) : 0;
    if (dir !== 0 && dir !== lastDir) setDifficulty(difficulty + dir);
    lastDir = dir;
    if (inp.confirm) startGame();
    renderer.drawTitle(game, dt, input.device, difficulty);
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
