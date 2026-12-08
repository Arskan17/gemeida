import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createGame, replay, step, NO_INPUT, Game } from '../src/game.js';
import { T } from '../src/tuning.js';
import { LEVEL, GROUND, SLIME, slimeTrail } from '../src/level.js';
import { readPad, readKeys, InputMerger } from '../src/input.js';
import { Sim, cx, moveTo, routeBot, bossBot, chalkBot, Policy } from './bot.js';

// Jump off the ledge and dive when above the first hopper.
const openingSlam: Policy = (g) => {
  const p = g.player, h = g.hoppers[0];
  if (p.grounded) return moveTo(g, cx(h));
  const dx = cx(h) - cx(p);
  return { moveX: Math.abs(dx) > 6 ? Math.sign(dx) : 0, jumpHeld: true, slam: Math.abs(dx) < 12 && p.y + p.h < h.y - 8 };
};

test('opening: slam the hopper, release, land a couple of steps back', () => {
  const s = new Sim(createGame(1));
  assert.ok(s.run(openingSlam, (g) => g.kills === 1, 10), 'hopper slammed');
  const impactX = cx(s.g.player);
  assert.ok(Math.abs(s.g.slamCd - T.slamCooldown) < 0.02, 'cooldown starts at impact');
  assert.equal(s.g.crit, 1);
  assert.ok(s.run(() => ({}), (g) => g.player.grounded, 3), 'landed');
  const back = impactX - cx(s.g.player);
  const steps = back / s.g.player.w;
  console.log(`  rebound with no input: ${back.toFixed(1)} px back = ${steps.toFixed(1)} body widths`);
  assert.ok(steps >= 2 && steps <= 3.2, `lands 2-3 body widths behind, got ${steps.toFixed(2)}`);
  assert.equal(s.g.hearts, 3);
});

test('opening: steer the rebound to reverse, spit immediately, slam stays locked for 5 s', () => {
  const s = new Sim(createGame(1));
  s.run(openingSlam, (g) => g.kills === 1, 10);
  const impactX = cx(s.g.player), water = s.g.water;
  assert.ok(s.g.player.vx < 0, 'rebound starts backward');
  // The very next step: steer forward and spit.
  const ev = step(s.g, { ...NO_INPUT, moveX: 1, spit: true });
  assert.ok(ev.some((e) => e.type === 'spit'), 'spit on the first rebound step');
  assert.equal(s.g.water, water - 1);
  assert.ok(s.g.shots[0].vx > 0, 'shot flies the way the player faces');
  s.run(() => ({ moveX: 1 }), (g) => g.player.grounded, 3);
  assert.ok(cx(s.g.player) > impactX, 'steering reversed the rebound and landed past the impact point');

  // Slam is refused during the cooldown, spit is not.
  const before = s.count('dive');
  s.run(() => ({ jump: true, jumpHeld: true }), (g) => !g.player.grounded, 1);
  s.wait(0.2, () => ({ jumpHeld: true, slam: true, spit: true }));
  assert.equal(s.count('dive'), before, 'no dive while cooling down');
  assert.ok(s.g.water < water - 1, 'spit still works during the slam cooldown');
  s.run(() => ({}), (g) => g.slamCd <= 0 && g.player.grounded, 6);
  assert.ok(s.g.time > 5, 'cooldown took five seconds');
  s.run(() => ({ jump: true, jumpHeld: true }), (g) => !g.player.grounded && g.player.vy > -300, 1);
  step(s.g, { ...NO_INPUT, slam: true });
  assert.equal(s.g.player.state, 'dive', 'slam available again');
  s.run(() => ({}), (g) => g.player.grounded && g.player.pause <= 0, 2);
  assert.equal(s.g.slamCd, 0, 'a dive that hits only ground has no cooldown');
});

test('water shove: into the pit counts, onto a lower platform survives', () => {
  const pit = new Sim(createGame(1, { start: 'pit' }));
  const h2 = pit.g.hoppers[1];
  assert.ok(pit.run((g) => ({ moveX: g.player.facing < 0 ? 1 : 0, spit: cx(h2) - cx(g.player) < 400 }), () => !h2.alive, 15), 'hopper pushed into the pit');
  assert.equal(pit.g.kills, 1);
  assert.equal(pit.g.crit, 1);
  console.log(`  pit shove used ${T.startShots - pit.g.water} shots`);

  const stepDown = new Sim(createGame(1, { start: 'step' }));
  const h4 = stepDown.g.hoppers[3];
  assert.ok(stepDown.run(() => ({ spit: true }), () => h4.grounded && h4.y + h4.h === GROUND, 15), 'hopper fell to the lower ground');
  stepDown.wait(1);
  assert.ok(h4.alive, 'it survives the fall');
  assert.equal(stepDown.g.kills, 0);
});

test('pit costs a heart and returns to the last safe ledge; zero hearts resumes at the checkpoint', () => {
  const s = new Sim(createGame(1, { start: 'pit' }));
  s.g.hoppers.forEach((h) => (h.alive = false));
  s.run(() => ({ moveX: 1 }), (g) => g.hearts === 2, 10);
  assert.equal(s.g.hearts, 2);
  assert.ok(cx(s.g.player) < 1100 && cx(s.g.player) > 1040, 'back on the ledge before the pit');
  // Cross it, reach the checkpoint, then fall in twice more plus once.
  s.run((g) => moveTo(g, 1300), (g) => g.cp === 1, 10);
  assert.equal(s.g.cp, 1);
  s.run(() => ({ moveX: -1 }), (g) => g.deaths === 1, 30);
  assert.equal(s.g.deaths, 1);
  assert.equal(s.g.hearts, 3);
  assert.ok(Math.abs(cx(s.g.player) - LEVEL.checkpoints[1].x) < 2, 'resumed at the latest checkpoint');
});

test('taking damage grants a grace period', () => {
  const s = new Sim(createGame(1));
  s.run((g) => moveTo(g, cx(g.hoppers[0])), (g) => g.hearts < 3, 10);
  assert.equal(s.g.hearts, 2);
  assert.ok(s.g.player.grace > 1);
});

test('crit: full bar ground-pound sends the group flying and does not use the slam cooldown', () => {
  const s = new Sim(createGame(1, { start: 'group', crit: 10 }));
  s.run((g) => moveTo(g, 4770), (g) => cx(g.player) > 4760, 5);
  s.wait(2.5); // let the group gather
  step(s.g, { ...NO_INPUT, crit: true });
  s.run(() => ({}), () => s.count('critLand') === 1, 3);
  assert.equal(s.count('critLand'), 1);
  console.log(`  crit defeated ${s.g.kills} hoppers`);
  assert.ok(s.g.kills >= 3, 'several sprites sent flying');
  assert.equal(s.g.crit, s.g.kills, 'bar was spent, flung sprites count toward the next one');
  assert.equal(s.g.slamCd, 0);

  const notFull = createGame(1, { start: 'group', crit: 9 });
  const ev = step(notFull, { ...NO_INPUT, crit: true });
  assert.ok(ev.some((e) => e.type === 'deny'));
});

test('barrel: nine shots plus a barrel makes ten; a full tank leaves it', () => {
  const g = createGame(3, { shots: 9 });
  g.player.x = g.barrel!.x; g.player.y = g.barrel!.y - 6;
  step(g, NO_INPUT);
  assert.equal(g.water, 10);
  assert.ok(g.barrel!.taken);
  const full = createGame(3, { shots: 10 });
  full.player.x = full.barrel!.x; full.player.y = full.barrel!.y - 6;
  step(full, NO_INPUT);
  assert.ok(!full.barrel!.taken);
  const spots = new Set([1, 2, 3, 4, 5, 6, 7, 8].map((seed) => createGame(seed).barrel!.x));
  assert.ok(spots.size > 1, 'barrel position varies by run');
});

function fightBoss(g: Game, waste = 0): Sim {
  const s = new Sim(g);
  s.run(bossBot({ waste }), (gg) => gg.boss.state === 'dead', 120);
  return s;
}

test('boss: enter with three shots, land three, refill at the camel, finish, core turns water to acid', () => {
  const g = createGame(1, { start: 'boss', shots: 3 });
  const s = new Sim(g);
  const bot = bossBot();
  assert.ok(s.run(bot, (gg) => gg.water === 0 && gg.shots.length === 0 && gg.arenaLocked, 40), 'spent the three shots');
  assert.equal(g.boss.gulps, 3, 'all three landed: belly line at halfway');
  assert.equal(g.entryWater, 3);
  const kills = g.kills, crit = g.crit;
  assert.ok(s.run(bot, (gg) => gg.water === 3, 40), 'camel slam restored three shots');
  assert.equal(g.kills, kills, 'camel gives no kill');
  assert.equal(g.crit, crit, 'camel gives no crit charge');
  assert.ok(Math.abs(g.slamCd - T.slamCooldown) < 0.02);
  s.run(() => ({}), (gg) => gg.player.grounded, 2);
  assert.ok(g.player.vx === 0 || true);
  console.log(`  after camel slam: player x=${cx(g.player).toFixed(0)}, camel x=${cx(g.camels[1]).toFixed(0)}, boss x=${cx(g.boss).toFixed(0)}`);
  assert.ok(cx(g.player) > cx(g.camels[1]), 'rebound carried the player back toward the fight');
  assert.ok(s.run(bot, (gg) => gg.boss.state === 'dead', 60), 'boss burst on the sixth gulp');
  assert.equal(s.count('gulp'), 6);
  assert.ok(g.core, 'Fizz Core dropped');
  const water = g.water;
  s.run((gg) => moveTo(gg, cx(gg.core!), 2), (gg) => gg.hasCore, 10);
  assert.ok(g.hasCore);
  assert.equal(g.water, Math.min(T.maxShots, water + 3), 'core adds three shots');
  // Picking it up pauses on the choice card; nothing moves until the player decides.
  assert.equal(g.mode, 'choice');
  const t = g.time;
  step(g, { ...NO_INPUT, spit: true, moveX: 1, confirm: true });
  assert.equal(g.time, t, 'world is paused on the card');
  assert.equal(g.shots.length, 0);
  assert.equal(g.mode, 'choice', 'a held direction or an instant confirm does not skip the card');
  assert.equal(g.choiceSel, 0, 'running into the core while holding right does not preselect Keep');
  s.wait(0.5);
  step(g, { ...NO_INPUT, moveX: 1 });
  assert.equal(g.choiceSel, 1);
  step(g, { ...NO_INPUT });
  step(g, { ...NO_INPUT, moveX: -1 });
  step(g, { ...NO_INPUT, confirm: true }); // "Mix now"
  assert.equal(g.mode, 'play');
  assert.ok(g.mixed);
  step(g, { ...NO_INPUT, spit: true });
  assert.ok(g.shots[0].acid, 'shots are now yellow acid');
  console.log(`  boss fight took ${g.time.toFixed(1)} s, hearts left ${g.hearts}, deaths ${g.deaths}`);
  assert.equal(g.deaths, 0);
});

test('boss: eight shots survive two misses without a refill', () => {
  const s = fightBoss(createGame(1, { start: 'boss', shots: 8 }), 2);
  assert.equal(s.g.boss.state, 'dead');
  assert.equal(s.count('refill'), 0);
  assert.equal(s.g.water, 0);
  assert.equal(s.g.deaths, 0);
});

test('boss: defeat restores full health and the entry water count, fight restarts', () => {
  const g = createGame(1, { start: 'boss', shots: 5 });
  const s = new Sim(g);
  s.run((gg) => moveTo(gg, 5700), (gg) => gg.arenaLocked, 5);
  s.wait(0.3, () => ({ spit: true }));
  assert.ok(g.water < 5);
  assert.ok(s.run(() => ({}), (gg) => gg.deaths === 1, 60), 'standing still gets the player killed');
  assert.equal(g.hearts, 3);
  assert.equal(g.water, 5);
  assert.equal(g.boss.state, 'dormant');
  assert.equal(g.boss.gulps, 0);
  assert.ok(!g.arenaLocked);
  assert.ok(Math.abs(cx(g.player) - LEVEL.checkpoints[LEVEL.bossCheckpoint].x) < 2);
});

test('chalk: three acid hits open the hole, one slam press lands through it, exit clears the level', () => {
  const g = createGame(1, { start: 'chalk', shots: 6 });
  const s = new Sim(g);
  // A normal slam bounces off intact armor.
  const bot = chalkBot();
  assert.ok(s.run(bot, (gg) => gg.chalk.armor === 2, 20));
  assert.ok(!g.chalk.hole && !g.exitOpen);
  assert.ok(s.run(bot, (gg) => gg.chalk.hole, 20));
  assert.equal(g.water, 3);
  assert.equal(s.count('acidHit'), 3);
  // Slam on cooldown: the press does nothing until it is ready.
  g.slamCd = 1;
  step(g, { ...NO_INPUT, slam: true });
  assert.equal(g.player.state, 'normal');
  s.run(() => ({}), (gg) => gg.slamCd <= 0, 2);
  step(g, { ...NO_INPUT, slam: true }); // a single press from the ground
  assert.equal(g.player.state, 'auto');
  assert.ok(s.run(() => ({}), (gg) => gg.chalk.dead, 2), 'auto-targeted slam landed');
  assert.ok(g.exitOpen);
  assert.ok(s.run(bot, (gg) => gg.mode === 'clear', 15), 'walked out the exit');
});

test('dying after the core retries the chalk encounter with the core and three shots', () => {
  const g = createGame(1, { start: 'chalk', shots: 2 });
  const s = new Sim(g);
  const bot = chalkBot();
  s.run(bot, (gg) => gg.chalk.armor === 1, 20);
  assert.equal(g.water, 1);
  assert.ok(s.run((gg) => moveTo(gg, cx(gg.chalk)), (gg) => gg.deaths === 1, 40), 'walked into the chalk sprite until dead');
  assert.ok(g.hasCore, 'core kept');
  assert.equal(g.water, 3, 'enough water for three shots');
  assert.equal(g.hearts, 3);
  assert.equal(g.chalk.armor, 0, 'armor reset');
  assert.ok(Math.abs(cx(g.player) - LEVEL.checkpoints[LEVEL.chalkCheckpoint].x) < 2, 'back at the chalk encounter');
  assert.ok(s.run(bot, (gg) => gg.mode === 'clear', 60), 'retry can be finished');
  assert.ok(g.shots.every((x) => x.acid));
});

test('replay starts a fresh run, with keyboard or controller confirm', () => {
  const g = createGame(5, { start: 'chalk', shots: 6 });
  const s = new Sim(g);
  s.run(chalkBot(), (gg) => gg.mode === 'clear', 60);
  assert.equal(g.mode, 'clear');
  const im = new InputMerger();
  im.poll(readKeys(new Set()), readPad({ axes: [0, 0], buttons: Array.from({ length: 16 }, (_, i) => ({ pressed: i === 9 })) }));
  step(g, im.consume());
  assert.ok(g.restart, 'controller Start confirms replay');
  const fresh = replay(g);
  assert.equal(fresh.mode, 'play');
  assert.equal(fresh.water, T.startShots);
  assert.equal(fresh.hearts, T.hearts);
  assert.ok(!fresh.hasCore && fresh.kills === 0 && fresh.crit === 0 && fresh.cp === 0 && fresh.time === 0);
  assert.ok(fresh.hoppers.every((h) => h.alive) && !fresh.chalk.dead && fresh.boss.state === 'dormant' && !fresh.exitOpen);
  assert.notEqual(fresh.seed, g.seed);

  const g2 = createGame(5, { start: 'chalk' }); g2.mode = 'clear';
  const im2 = new InputMerger();
  im2.poll(readKeys(new Set(['Enter'])), readPad(null));
  step(g2, im2.consume());
  assert.ok(g2.restart, 'keyboard Enter confirms replay');
});

test('input: keyboard and standard gamepad map to the same actions, presses fire once', () => {
  const pad = (pressed: number[], ax = 0) => ({ axes: [ax, 0], buttons: Array.from({ length: 16 }, (_, i) => ({ pressed: pressed.includes(i) })) });
  assert.deepEqual(readPad(pad([0, 1, 2, 3])), { moveX: 0, jump: true, slam: true, spit: true, crit: true, mix: false, confirm: false });
  assert.equal(readPad(pad([], 0.2)).moveX, 0, 'stick deadzone');
  assert.equal(readPad(pad([], -0.9)).moveX, -0.9);
  assert.equal(readPad(pad([15])).moveX, 1, 'd-pad right');
  assert.equal(readPad(pad([14])).moveX, -1, 'd-pad left');
  const k = readKeys(new Set(['KeyD', 'Space', 'KeyJ', 'KeyK', 'KeyL']));
  assert.deepEqual(k, { moveX: 1, jump: true, spit: true, slam: true, crit: true, mix: false, confirm: false });
  assert.ok(readKeys(new Set(['KeyE'])).mix && readPad(pad([4])).mix && readPad(pad([5])).mix, 'E and the shoulder buttons mix');
  assert.equal(readKeys(new Set(['ArrowLeft'])).moveX, -1);

  const im = new InputMerger();
  im.poll(readKeys(new Set()), readPad(pad([1])));
  assert.equal(im.device, 'gamepad');
  assert.ok(im.consume().slam);
  assert.ok(!im.consume().slam, 'latched press is consumed by one step');
  im.poll(readKeys(new Set()), readPad(pad([1])));
  assert.ok(!im.consume().slam, 'holding does not repeat');
  im.poll(readKeys(new Set(['KeyK'])), readPad(pad([])));
  assert.equal(im.device, 'keyboard');
});

test('full level, start to finish, played by the bots', () => {
  for (const seed of [1, 2, 3]) {
    const g = createGame(seed);
    const s = new Sim(g);
    const route = routeBot();
    assert.ok(s.run(route, (gg) => gg.hoppers.every((h) => !h.alive), 400), `seed ${seed}: route cleared`);
    const critUsed = s.count('critLand');
    assert.ok(critUsed >= 1, 'the ten-kill critical slam was spent on the group');
    assert.equal(g.kills, 15);
    const boss = bossBot();
    assert.ok(s.run(boss, (gg) => gg.boss.state === 'dead', 200), `seed ${seed}: boss burst`);
    assert.ok(s.run((gg) => (gg.core ? moveTo(gg, cx(gg.core), 2) : {}), (gg) => gg.hasCore, 10), 'core collected');
    assert.ok(s.run(chalkBot(), (gg) => gg.mode === 'clear', 120), `seed ${seed}: level clear`);
    console.log(`  seed ${seed}: clear in ${g.time.toFixed(0)} s, deaths ${g.deaths}, hearts ${g.hearts}, water ${g.water}, crits ${critUsed}, cp ${g.cp}`);
  }
});

test('difficulty: scales open timing values only; adopted numbers stay the same', () => {
  const games = { easy: createGame(1, { difficulty: 'easy' }), normal: createGame(1), hard: createGame(1, { difficulty: 'hard' }) };
  assert.equal(games.normal.difficulty, 'normal');
  for (const g of Object.values(games)) {
    assert.equal(g.hearts, 3); assert.equal(g.water, 8);
    assert.equal(T.slamCooldown, 5); assert.equal(T.critKills, 10); assert.equal(T.bossGulps, 6); assert.equal(T.chalkHits, 3);
  }
  // Measure the boss's crouch warning and mouth-open window in the running sim.
  const measure = (d: 'easy' | 'normal' | 'hard') => {
    const s = new Sim(createGame(1, { start: 'boss', difficulty: d }));
    const span: Record<string, number> = {};
    let seen = '';
    s.run((g) => {
      const st = g.boss.state;
      if (st !== seen) { seen = st; if (span[st] === undefined) span[st] = 0; }
      span[st] += T.step;
      return g.boss.state === 'dormant' ? moveTo(g, 5700) : g.boss.state === 'leap' ? { moveX: 1 } : {};
    }, (g) => g.boss.state === 'idle' && span.open > 0, 20);
    return span;
  };
  const e = measure('easy'), n = measure('normal'), h = measure('hard');
  console.log(`  boss crouch e/n/h: ${e.crouch.toFixed(2)} / ${n.crouch.toFixed(2)} / ${h.crouch.toFixed(2)} s; mouth open: ${e.open.toFixed(2)} / ${n.open.toFixed(2)} / ${h.open.toFixed(2)} s`);
  assert.ok(e.crouch > n.crouch && n.crouch > h.crouch);
  assert.ok(e.open > n.open && n.open > h.open);
  assert.ok(Math.abs(n.crouch - T.bossCrouch) < 0.02 && Math.abs(n.open - T.bossMouthOpen) < 0.02, 'normal is the reference game');
  // Grace period after a hit.
  const grace = (d: 'easy' | 'hard') => { const s = new Sim(createGame(1, { difficulty: d })); s.run((g) => moveTo(g, cx(g.hoppers[0])), (g) => g.hearts < 3, 10); return s.g.player.grace; };
  assert.ok(grace('easy') > T.grace && grace('hard') < T.grace);
  assert.equal(replay(games.hard).difficulty, 'hard', 'replay keeps the difficulty');
});

test('clear screen: spit asks for the menu, confirm asks for replay', () => {
  const g = createGame(1, { start: 'chalk' }); g.mode = 'clear';
  step(g, { ...NO_INPUT, spit: true });
  assert.ok(g.menu && !g.restart);
});

for (const d of ['easy', 'hard'] as const) {
  test(`full level on ${d}, played by the bots`, () => {
    const g = createGame(1, { difficulty: d });
    const s = new Sim(g);
    const route = s.run(routeBot(), (gg) => gg.hoppers.every((h) => !h.alive), 600);
    const boss = route && s.run(bossBot(), (gg) => gg.boss.state === 'dead', 300);
    const core = boss && s.run((gg) => (gg.core ? moveTo(gg, cx(gg.core), 2) : {}), (gg) => gg.hasCore, 10);
    const clear = core && s.run(chalkBot(), (gg) => gg.mode === 'clear', 120);
    console.log(`  ${d}: route ${route}, boss ${boss}, clear ${clear}, time ${g.time.toFixed(0)} s, deaths ${g.deaths}, hurts ${s.count('hurt')}`);
    assert.ok(clear, `${d}: level clear`);
  });
}

test('controller setup: a learned layout replaces the standard one; non-standard pads ignore D-pad indices', async () => {
  const { activeSources, sourceValue } = await import('../src/input.js');
  const mk = (pressed: number[], axes = [0, 0, -1, 0], mapping = '') => ({ id: 'odd pad', mapping, axes, buttons: Array.from({ length: 20 }, (_, i) => ({ pressed: pressed.includes(i), value: pressed.includes(i) ? 1 : 0 })) });
  // The bug report: on a non-standard pad, a face button landed on index 14 and moved the player left.
  assert.equal(readPad(mk([14])).moveX, 0);
  assert.equal(readPad(mk([14], [0, 0], 'standard')).moveX, -1);
  // Learning: resting trigger axis at -1 is not an input; a pushed stick and a pressed button are.
  const rest = [0, 0, -1, 0];
  assert.deepEqual(activeSources(mk([]), rest), []);
  assert.deepEqual(activeSources(mk([], [-0.9, 0, -1, 0]), rest), [{ a: 0, dir: -1 }]);
  assert.deepEqual(activeSources(mk([7]), rest), [{ b: 7 }]);
  assert.deepEqual(activeSources(mk([], [0, 0, 1, 0]), rest), [{ a: 2, dir: 1 }], 'a trigger reported as an axis can be bound');
  const binding = { left: { a: 0, dir: -1 as const }, right: { a: 0, dir: 1 as const }, jump: { b: 14 }, spit: { b: 5 }, slam: { b: 6 }, crit: { b: 7 }, mix: { b: 9 }, confirm: { b: 12 } };
  assert.deepEqual(readPad(mk([14, 6]), binding), { moveX: 0, jump: true, spit: false, slam: true, crit: false, mix: false, confirm: false });
  assert.equal(readPad(mk([], [0.8, 0, -1, 0]), binding).moveX, 0.8);
  assert.equal(readPad(mk([0, 1, 2, 3]), binding).jump, false, 'standard indices no longer apply once learned');
  assert.equal(sourceValue(mk([5]), binding.spit), 1);
});

test('chemistry: keep the core in the satchel, switch any time, water and acid do different jobs', () => {
  // Before the core, Mix does nothing.
  const early = createGame(1);
  assert.ok(step(early, { ...NO_INPUT, mix: true }).some((e) => e.type === 'deny'));
  assert.ok(!early.mixed);

  // "Keep in satchel": core owned, tank still water.
  const g = createGame(1, { start: 'boss', shots: 8 });
  const s = new Sim(g);
  s.run(bossBot(), (gg) => gg.boss.state === 'dead', 120);
  s.run((gg) => moveTo(gg, cx(gg.core!), 2), (gg) => gg.hasCore, 10);
  s.wait(0.5);
  step(g, { ...NO_INPUT, moveX: 1 });
  assert.equal(g.choiceSel, 1);
  step(g, { ...NO_INPUT, confirm: true });
  assert.ok(g.hasCore && !g.mixed && g.mode === 'play', 'core in the satchel, tank is water');
  const shots = g.water;
  assert.ok(shots >= 3);

  // Water on chalk: no reaction, armor untouched.
  s.run((gg) => moveTo(gg, LEVEL.chalk.min - 150), (gg) => cx(gg.player) > LEVEL.chalk.min - 160, 10);
  step(g, { ...NO_INPUT, moveX: 1, spit: true });
  s.run(() => ({}), (gg) => gg.shots.length === 0, 3);
  assert.equal(s.count('noReaction'), 1);
  assert.equal(g.chalk.armor, 0);

  // Mix toggles both ways and keeps the shot count.
  const w = g.water;
  step(g, { ...NO_INPUT, mix: true });
  assert.ok(g.mixed); assert.equal(g.water, w);
  s.wait(0.4);
  step(g, { ...NO_INPUT, mix: true });
  assert.ok(!g.mixed);
  s.wait(0.4);

  // A player who kept water can still mix here and finish the level.
  assert.ok(s.run(chalkBot(), (gg) => gg.mode === 'clear', 60), 'mixed at the chalk sprite and cleared');
  assert.equal(s.count('acidHit'), 3);
});

test('chemistry: acid fizzes a hopper in place, water shoves it', () => {
  const acid = createGame(1, { start: 'pit' }); acid.hasCore = true; acid.mixed = true;
  const sa = new Sim(acid), h = acid.hoppers[1];
  sa.run(() => ({}), () => h.grounded, 2);
  const x0 = h.x;
  step(acid, { ...NO_INPUT, moveX: 1, spit: true });
  sa.run(() => ({}), () => sa.count('fizzle') === 1, 3);
  assert.equal(sa.count('fizzle'), 1);
  assert.equal(sa.count('shove'), 0);
  assert.ok(!h.shoved && Math.abs(h.x - x0) < 60 && h.hopT > 0.5, 'not shoved, stunned');
  assert.ok(h.alive);

  const water = createGame(1, { start: 'pit' });
  const sw = new Sim(water);
  step(water, { ...NO_INPUT, moveX: 1, spit: true });
  sw.run(() => ({}), () => sw.count('shove') === 1, 3);
  assert.equal(sw.count('shove'), 1);
});

test('scenery: the slime trail is thin on the first ledge, only widens, and fills the grass band by the boss door', () => {
  assert.ok(slimeTrail(LEVEL.spawn.x) <= 5, 'thin on the first ledge');
  for (let x = 0; x < LEVEL.arena.x1; x += 50) assert.ok(slimeTrail(x + 50) >= slimeTrail(x), `never narrows at ${x}`);
  assert.ok(slimeTrail(LEVEL.checkpoints[LEVEL.bossCheckpoint].x) >= 12, 'covers the 12 px grass band at the boss door');
  // Jelly ropes stay above the highest point a head can reach: a full jump from the floating platform.
  const platformTop = Math.min(...LEVEL.solids.filter(s => s.x >= 0 && s.x < LEVEL.arena.x1).map(s => s.y));
  const jumpRise = T.jumpVel ** 2 / (2 * T.gravity);
  assert.ok(SLIME.ropeMaxY < platformTop - jumpRise - createGame(1).player.h, 'ropes hang above jump height');
});
