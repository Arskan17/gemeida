// Scripted players for headless playtests. They read game state and return inputs, like a person would.
import { step, solidsOf, Game, Input, GameEvent, NO_INPUT } from '../src/game.js';
import { T } from '../src/tuning.js';
import { LEVEL } from '../src/level.js';

export type Policy = (g: Game) => Partial<Input>;
export const cx = (r: { x: number; w: number }) => r.x + r.w / 2;

export class Sim {
  events: GameEvent[] = [];
  constructor(public g: Game) {}

  // Steps the game with the policy until the condition holds. Returns false on timeout.
  run(policy: Policy, until: (g: Game) => boolean, maxSeconds = 30): boolean {
    const n = Math.round(maxSeconds / T.step);
    for (let i = 0; i < n; i++) {
      if (until(this.g)) return true;
      this.events.push(...step(this.g, { ...NO_INPUT, ...policy(this.g) }));
    }
    return until(this.g);
  }
  wait(seconds: number, policy: Policy = () => ({})) {
    let t = 0;
    this.run((g) => { t += T.step; return policy(g); }, () => t >= seconds, seconds + 1);
  }
  count(type: string) { return this.events.filter((e) => e.type === type).length; }
}

// Walk toward x, jumping pits and steps on the way.
export function moveTo(g: Game, tx: number, tolerance = 6): Partial<Input> {
  const p = g.player, pcx = cx(p);
  if (Math.abs(tx - pcx) < tolerance) return {};
  const dir = Math.sign(tx - pcx);
  const out: Partial<Input> = { moveX: dir, jumpHeld: true };
  if (p.grounded) {
    const feet = p.y + p.h, solids = solidsOf(g);
    const ahead = pcx + dir * 12;
    const floor = solids.some((s) => ahead >= s.x && ahead <= s.x + s.w && s.y >= feet - 2 && s.y <= feet + 80);
    const wallX = pcx + dir * 26;
    const wall = solids.some((s) => wallX >= s.x && wallX <= s.x + s.w && feet - 4 >= s.y && feet - 4 <= s.y + s.h);
    if (!floor || wall) out.jump = true;
  }
  return out;
}

// Jump onto a target and dive when directly above it.
function slamOnto(g: Game, target: { x: number; y: number; w: number }): Partial<Input> {
  const p = g.player, dx = cx(target) - cx(p), adx = Math.abs(dx);
  if (p.grounded) {
    if (adx > 110) return moveTo(g, cx(target));
    if (adx < 45) return { moveX: -Math.sign(dx) || -1 };
    return { moveX: Math.sign(dx), jump: true, jumpHeld: true };
  }
  const out: Partial<Input> = { jumpHeld: true, moveX: adx > 6 ? Math.sign(dx) : 0 };
  if (adx < 14 && p.y + p.h < target.y - 8 && p.vy > -250) out.slam = true;
  return out;
}

// Clears the route with slams, waiting out the cooldown at a safe distance, and spends a full crit bar on groups.
export function routeBot(): Policy {
  return (g) => {
    const p = g.player;
    const target = g.hoppers.filter((h) => h.alive).sort((a, b) => a.x - b.x)[0];
    if (!target) return {};
    const near = g.hoppers.filter((h) => h.alive && Math.abs(cx(h) - cx(p)) < T.critRadius - 30).length;
    if (g.crit >= T.critKills && near >= 2 && p.state === 'normal') return { crit: true };
    if (g.slamCd > 0.05 && p.state === 'normal') {
      const left = cx(p) <= cx(target);
      return moveTo(g, left ? target.min - 90 : target.max + 90, 10);
    }
    return slamOnto(g, target);
  };
}

export interface BossBotOptions { waste?: number } // number of shots to throw away first

// Dodges each leap, spits once into the open mouth, and slams the arena camel when the tank is dry.
export function bossBot(o: BossBotOptions = {}): Policy {
  let shot = false, dodge = 0, last = '', waste = o.waste ?? 0;
  return (g) => {
    const p = g.player, b = g.boss, pcx = cx(p), bcx = cx(b);
    const camel = g.camels[1];
    if (b.state === 'dormant') return moveTo(g, LEVEL.arena.lockX + 200);
    if (b.state === 'dead' || b.state === 'burst') return {};
    if (b.state !== 'open') shot = false;
    const entered = b.state !== last;
    last = b.state;
    const dry = g.water === 0;

    if (b.state === 'leap') {
      if (entered) {
        const away = pcx >= bcx ? 1 : -1;
        const room = away > 0 ? LEVEL.arena.x2 - pcx : pcx - (LEVEL.arena.x1 + 20);
        dodge = room > 260 ? away : -away; // cornered: run underneath the leap
        // With an empty tank, end up between the camel and the monster.
        if (dry && pcx - cx(camel) > 260) dodge = -1;
      }
      return { moveX: dodge };
    }

    if (waste > 0 && g.water > 0 && p.spitCd <= 0 && b.state === 'idle') { waste--; return { spit: true }; }

    if (dry && b.state !== 'crouch') {
      const between = pcx > cx(camel) - 10 && pcx < b.x && b.x > cx(camel) + 120;
      if (between && (g.slamCd <= 0 || !p.grounded)) {
        // Approach from the right, facing left, so the rebound carries back toward the fight.
        const dx = pcx - cx(camel);
        if (p.grounded) {
          if (dx > 70) return { moveX: -1 };
          if (dx < 40) return { moveX: 1 };
          return { moveX: -1, jump: true, jumpHeld: true };
        }
        const out: Partial<Input> = { jumpHeld: true, moveX: dx > 4 ? -1 : 0 };
        if (Math.abs(dx) < 10 && p.y + p.h < camel.y - 6) out.slam = true;
        return out;
      }
      if (b.state === 'idle' && pcx > b.x + b.w && pcx < cx(camel) + 300) return { moveX: 1 };
      return {};
    }

    if (b.state === 'open' && !shot && g.water > 0 && p.spitCd <= 0) {
      shot = true;
      return { moveX: Math.sign(bcx - pcx), spit: true }; // turn and shoot
    }
    return {};
  };
}

// Three acid hits from a safe spot, then one slam press once the cooldown allows it, then the exit.
export function chalkBot(): Policy {
  return (g) => {
    const p = g.player, c = g.chalk;
    if (g.mode === 'choice') return { confirm: true }; // default choice on the core card: mix now
    if (c.dead) return moveTo(g, LEVEL.exitX + 60);
    if (!g.mixed) return { mix: true }; // water does nothing to chalk
    const stand = LEVEL.chalk.min - 150;
    if (cx(p) < stand - 8) return moveTo(g, stand);
    if (c.hole) return g.slamCd <= 0 && p.state === 'normal' ? { slam: true } : {};
    if (p.facing < 0) return { moveX: 1 };
    if (g.shots.length === 0 && Math.abs(cx(c) - cx(p)) < T.shotRange - 40) return { spit: true };
    return {};
  };
}
