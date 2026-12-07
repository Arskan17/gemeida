// Keyboard + Gamepad API merged into one action state with edge detection.
import type { Input } from './game.js';

export type Device = 'keyboard' | 'gamepad';

export interface Actions { moveX: number; jump: boolean; spit: boolean; slam: boolean; crit: boolean; mix: boolean; confirm: boolean }
const NONE: Actions = { moveX: 0, jump: false, spit: false, slam: false, crit: false, mix: false, confirm: false };

export const KEYS: Record<string, keyof Actions | 'left' | 'right'> = {
  KeyA: 'left', ArrowLeft: 'left',
  KeyD: 'right', ArrowRight: 'right',
  Space: 'jump', KeyW: 'jump', ArrowUp: 'jump',
  KeyJ: 'spit', KeyX: 'spit',
  KeyK: 'slam', KeyS: 'slam', ArrowDown: 'slam',
  KeyL: 'crit', KeyC: 'crit',
  KeyE: 'mix', KeyM: 'mix',
  Enter: 'confirm',
};

// Labels shown in prompts.
export const GLYPHS: Record<Device, { jump: string; spit: string; slam: string; crit: string; mix: string; confirm: string; move: string }> = {
  keyboard: { jump: 'Space', spit: 'J', slam: 'K', crit: 'L', mix: 'E', confirm: 'Enter', move: 'A/D' },
  gamepad: { jump: 'A', spit: 'X', slam: 'B', crit: 'Y', mix: 'LB', confirm: 'Start', move: 'Stick' },
};

export function readKeys(down: Set<string>): Actions {
  const a = { ...NONE };
  for (const code of down) {
    const k = KEYS[code];
    if (k === 'left') a.moveX -= 1;
    else if (k === 'right') a.moveX += 1;
    else if (k) (a[k] as boolean) = true;
  }
  a.moveX = Math.max(-1, Math.min(1, a.moveX));
  return a;
}

export interface PadLike { id?: string; mapping?: string; axes: readonly number[]; buttons: readonly { pressed: boolean; value?: number }[] }

// A learned input: a button index, or one direction of an axis.
export type Source = { b: number } | { a: number; dir: 1 | -1 };
export interface PadBinding { left: Source; right: Source; jump: Source; spit: Source; slam: Source; crit: Source; mix: Source; confirm: Source }

// The controller setup asks for these in order.
export const BIND_STEPS: { key: keyof PadBinding; ask: string }[] = [
  { key: 'left', ask: 'Push LEFT (stick or D-pad)' },
  { key: 'right', ask: 'Push RIGHT (stick or D-pad)' },
  { key: 'jump', ask: 'Press A  (Jump)' },
  { key: 'spit', ask: 'Press X  (Spit)' },
  { key: 'slam', ask: 'Press B  (Slam)' },
  { key: 'crit', ask: 'Press Y  (Critical slam)' },
  { key: 'mix', ask: 'Press a shoulder button  (Mix)' },
  { key: 'confirm', ask: 'Press Start / Menu' },
];

const pressed = (pad: PadLike, i: number) => !!pad.buttons[i] && (pad.buttons[i].pressed || (pad.buttons[i].value ?? 0) > 0.5);

// 0..1 strength of a learned input.
export function sourceValue(pad: PadLike, s: Source): number {
  if ('b' in s) return pressed(pad, s.b) ? 1 : 0;
  return Math.max(0, (pad.axes[s.a] ?? 0) * s.dir);
}

// Every input that is active compared with the resting axis values. Used by the setup to learn a pad.
export function activeSources(pad: PadLike, restAxes: readonly number[]): Source[] {
  const out: Source[] = [];
  pad.buttons.forEach((_, i) => { if (pressed(pad, i)) out.push({ b: i }); });
  pad.axes.forEach((v, i) => {
    const d = v - (restAxes[i] ?? 0);
    if (Math.abs(d) > 0.6) out.push({ a: i, dir: d > 0 ? 1 : -1 });
  });
  return out;
}

// With a learned binding, use it. Otherwise standard mapping: A=0 jump, B=1 slam, X=2 spit, Y=3 crit,
// LB/RB=4/5 mix, Start=9 confirm, D-pad 14/15, left stick axis 0. A pad the browser reports as non-standard has no
// reliable D-pad indices, so those are ignored until the pad has been set up.
export function readPad(pad: PadLike | null | undefined, binding?: PadBinding | null): Actions {
  if (!pad) return { ...NONE };
  if (binding) {
    const on = (s: Source) => sourceValue(pad, s) > 0.5;
    const m = sourceValue(pad, binding.right) - sourceValue(pad, binding.left);
    return { moveX: Math.abs(m) > 0.3 ? Math.max(-1, Math.min(1, m)) : 0, jump: on(binding.jump), spit: on(binding.spit), slam: on(binding.slam), crit: on(binding.crit), mix: on(binding.mix), confirm: on(binding.confirm) };
  }
  const b = (i: number) => pressed(pad, i);
  const ax = pad.axes[0] ?? 0;
  let moveX = Math.abs(ax) > 0.3 ? ax : 0;
  if (pad.mapping === undefined || pad.mapping === 'standard') {
    if (b(14)) moveX = -1;
    if (b(15)) moveX = 1;
  }
  return { moveX, jump: b(0), slam: b(1), spit: b(2), crit: b(3), mix: b(4) || b(5), confirm: b(9) };
}

const active = (a: Actions) => a.moveX !== 0 || a.jump || a.spit || a.slam || a.crit || a.mix || a.confirm;

// Turns held states into the sim's Input. Presses are latched until a physics step consumes them,
// so a press is never lost on a frame that runs zero steps or doubled on a frame that runs two.
export class InputMerger {
  device: Device = 'keyboard';
  private prev: Actions = { ...NONE };
  private held: Actions = { ...NONE };
  private latch = { jump: false, spit: false, slam: false, crit: false, mix: false, confirm: false };

  poll(keys: Actions, pad: Actions) {
    if (active(pad)) this.device = 'gamepad';
    else if (active(keys)) this.device = 'keyboard';
    const now: Actions = {
      moveX: pad.moveX !== 0 ? pad.moveX : keys.moveX,
      jump: keys.jump || pad.jump,
      spit: keys.spit || pad.spit,
      slam: keys.slam || pad.slam,
      crit: keys.crit || pad.crit,
      mix: keys.mix || pad.mix,
      confirm: keys.confirm || pad.confirm,
    };
    for (const k of ['jump', 'spit', 'slam', 'crit', 'mix', 'confirm'] as const) {
      if (now[k] && !this.prev[k]) this.latch[k] = true;
    }
    this.prev = now;
    this.held = now;
  }

  // Call once per physics step.
  consume(): Input {
    const l = this.latch;
    const out: Input = {
      moveX: this.held.moveX,
      jumpHeld: this.held.jump,
      jump: l.jump, spit: l.spit, slam: l.slam, crit: l.crit, mix: l.mix,
      confirm: l.confirm || l.jump, // jump also confirms on the level-clear screen
    };
    this.latch = { jump: false, spit: false, slam: false, crit: false, mix: false, confirm: false };
    return out;
  }

  get anyPressed() { return active(this.held); }
}
