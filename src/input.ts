// Keyboard + Gamepad API merged into one action state with edge detection.
import type { Input } from './game.js';

export type Device = 'keyboard' | 'gamepad';

export interface Actions { moveX: number; jump: boolean; spit: boolean; slam: boolean; crit: boolean; confirm: boolean }
const NONE: Actions = { moveX: 0, jump: false, spit: false, slam: false, crit: false, confirm: false };

export const KEYS: Record<string, keyof Actions | 'left' | 'right'> = {
  KeyA: 'left', ArrowLeft: 'left',
  KeyD: 'right', ArrowRight: 'right',
  Space: 'jump', KeyW: 'jump', ArrowUp: 'jump',
  KeyJ: 'spit', KeyX: 'spit',
  KeyK: 'slam', KeyS: 'slam', ArrowDown: 'slam',
  KeyL: 'crit', KeyC: 'crit',
  Enter: 'confirm',
};

// Labels shown in prompts.
export const GLYPHS: Record<Device, { jump: string; spit: string; slam: string; crit: string; confirm: string; move: string }> = {
  keyboard: { jump: 'Space', spit: 'J', slam: 'K', crit: 'L', confirm: 'Enter', move: 'A/D' },
  gamepad: { jump: 'A', spit: 'X', slam: 'B', crit: 'Y', confirm: 'Start', move: 'Stick' },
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

interface PadLike { axes: readonly number[]; buttons: readonly { pressed: boolean }[] }

// Standard mapping: A=0 jump, B=1 slam, X=2 spit, Y=3 crit, Start=9 confirm, D-pad 14/15, left stick axis 0.
export function readPad(pad: PadLike | null | undefined): Actions {
  if (!pad) return { ...NONE };
  const b = (i: number) => !!pad.buttons[i]?.pressed;
  const ax = pad.axes[0] ?? 0;
  let moveX = Math.abs(ax) > 0.3 ? ax : 0;
  if (b(14)) moveX = -1;
  if (b(15)) moveX = 1;
  return { moveX, jump: b(0), slam: b(1), spit: b(2), crit: b(3), confirm: b(9) };
}

const active = (a: Actions) => a.moveX !== 0 || a.jump || a.spit || a.slam || a.crit || a.confirm;

// Turns held states into the sim's Input. Presses are latched until a physics step consumes them,
// so a press is never lost on a frame that runs zero steps or doubled on a frame that runs two.
export class InputMerger {
  device: Device = 'keyboard';
  private prev: Actions = { ...NONE };
  private held: Actions = { ...NONE };
  private latch = { jump: false, spit: false, slam: false, crit: false, confirm: false };

  poll(keys: Actions, pad: Actions) {
    if (active(pad)) this.device = 'gamepad';
    else if (active(keys)) this.device = 'keyboard';
    const now: Actions = {
      moveX: pad.moveX !== 0 ? pad.moveX : keys.moveX,
      jump: keys.jump || pad.jump,
      spit: keys.spit || pad.spit,
      slam: keys.slam || pad.slam,
      crit: keys.crit || pad.crit,
      confirm: keys.confirm || pad.confirm,
    };
    for (const k of ['jump', 'spit', 'slam', 'crit', 'confirm'] as const) {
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
      jump: l.jump, spit: l.spit, slam: l.slam, crit: l.crit,
      confirm: l.confirm || l.jump, // jump also confirms on the level-clear screen
    };
    this.latch = { jump: false, spit: false, slam: false, crit: false, confirm: false };
    return out;
  }

  get anyPressed() { return active(this.held); }
}
