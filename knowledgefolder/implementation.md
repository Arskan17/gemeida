---
type: Implementation notes
title: Implementation state and how to build on it
---

# Implementation state and how to build on it

Level 1 is playable from start to finish in the browser: start screen with a difficulty slider, opening ledge, ten hoppers, crit group, Slime Monster, Fizz Core, chalk sprite, exit, level-clear screen and replay. The design spec is [Game concept](game-concept.md). The user confirmed on 2026-12-07 that everything in it is adopted except its "Proposals under discussion" section. On 2026-12-08 they adopted the one proposal that was there, the slime-trail scenery, as scenery only with no effect on movement. This page records what was built, how, and why, so the next agent can extend it or add levels.

State as of 2026-12-08. Verified by scripted playtests and by driving a headless browser with key events. The slime trail and jelly ropes added on 2026-12-08 were checked only against a recording mock canvas (positions and no errors), not looked at in a browser. Not yet verified: a physical controller, the audio by ear, and movement feel beyond one round of feedback from the user (who asked for a more colourful look and a sharp picture on a 1440p monitor; both were done).

## Run, test, debug

```
npm install
npm start        # compiles, then serves http://localhost:5173
npm test         # compiles, then runs the scripted playtests
```

- Node comes from Homebrew (`brew install node`). The only dev dependencies are `typescript` and `@types/node`.
- There is no bundler. `tsc` emits ES modules to `dist/`, and `index.html` loads `dist/src/main.js`. ES modules need http, so `npm start` uses `python3 -m http.server`.
- Debug starts in the URL: `?start=pit|step|group|boss|chalk`, `&shots=3`, `&crit=10`, `&seed=7`, `&difficulty=easy|normal|hard`, `&mixed=0` (chalk start on water instead of acid). Example: `/?start=boss&shots=3`. A `start` parameter skips the start screen.
- In the browser console, `gemeida.game` is the live game state, `gemeida.screen` is `title` or `game`, `gemeida.difficulty` the chosen setting, and `gemeida.T` the tuning object.
- The folder is a git repository. The user asked on 2026-12-07 that every change be committed from then on.

## Bindings

| Action | Keyboard | Controller (standard mapping) |
|---|---|---|
| Move | A/D or arrows | Left stick or D-pad |
| Jump | Space, W or Up | A (button 0) |
| Spit | J or X | X (button 2) |
| Slam | K, S or Down | B (button 1) |
| Critical slam | L or C | Y (button 3) |
| Mix (water or acid) | E or M | LB or RB (buttons 4, 5) |
| Start, and replay on the clear screen | Enter or Space | Start (button 9) or A |
| Change difficulty on the start screen | A/D or arrows, or the mouse | Left stick or D-pad |
| Controller setup on the start screen | G opens, Esc cancels | Opens by itself for a non-standard pad |
| Back to the start screen from the clear screen | J or X | X |

## Code map

| File | Role |
|---|---|
| `src/tuning.ts` | Every gameplay number in one object `T`, plus the `DIFFICULTY` multiplier table |
| `src/level.ts` | Level 1 layout as data: solids, hopper spawns and leashes, barrel spots, camels, checkpoints, arena, chalk room, exit |
| `src/game.ts` | The simulation: `createGame(seed, opts)`, `step(game, input, dt)`, `replay(game)`. No DOM |
| `src/input.ts` | Keyboard and Gamepad API merged into one input with edge detection; prompt labels per device |
| `src/audio.ts` | Web Audio sine-wave effects, one per game event |
| `src/render.ts` | All drawing and visual feedback |
| `src/main.ts` | Browser entry: start screen state, fixed-step loop, wiring, mouse on the start screen, canvas sizing, debug URL parameters |
| `test/bot.ts` | Scripted players (`routeBot`, `bossBot`, `chalkBot`, `moveTo`) |
| `test/playtest.test.ts` | Twenty-three tests: playtests that drive the real simulation, plus one for the slime-trail scenery numbers |

## How it works, and why

**The simulation is separate from the browser.** `step()` takes an input and returns a list of events such as `slamHit`, `gulp` or `critLand`. Audio and rendering only react to those events and read state. Why: the same code runs headless in Node, so bots can play the whole level in milliseconds and every rule in the game concept has a test. Keep this boundary. A new mechanic should change `game.ts`, emit an event, and let `audio.ts` and `render.ts` respond.

**Fixed step.** The loop runs physics at 1/120 s with an accumulator. Presses are latched in `InputMerger` until one physics step consumes them, so a press is never lost or doubled when the frame rate differs from the step rate.

**Physics is axis-aligned boxes.** `moveBody` moves on x, resolves, then moves on y and resolves. Pits are simply gaps between ground rectangles; anything below `KILL_Y` has fallen in.

**Slam.** Pressing slam in the air starts a vertical dive. On contact with a sprite the player snaps to its top and rebounds up and backward relative to the facing direction. A `rebound` flag keeps the backward speed until the player steers or lands; any steering input hands control back to normal air movement, which is what lets the player reverse. Spit is never locked. The cooldown starts at impact. With `reboundVx` 105 and `reboundVy` 560 the no-input landing is about 68 px back, 2.8 body widths.

**Hoppers** hop toward the player inside a leash (`min`/`max` on their centre) and never leave their platform on their own. A shot shoves them. A shoved hopper that lands on lower ground is re-leashed there and lives; one that falls below `KILL_Y` is credited as a kill.

**Slime Monster** cycles idle, crouch, leap, mouth open. The leap targets the player's position at the end of the crouch. A water shot that hits while the mouth is open is a gulp.

**Chalk sprite.** Acid shots raise `armor`; the third sets `hole`. With the hole open and the slam ready, one slam press from ground or air starts a scripted arc (`auto` state) that lands through the hole and opens the exit.

**Respawn rules** are in `respawn()`: after the core, back to the chalk encounter with armor reset; at the boss door, entry water restored and the fight reset; otherwise the latest checkpoint.

**Rendering.** Everything is drawn as vector shapes with a dark outline; there are no image assets. The canvas backing store matches the real display pixels and all drawing is scaled by `renderer.scale`, so it stays sharp at any resolution. The game still thinks in a 960 by 540 view. The palette and hit-pause lengths are constants at the top of `render.ts`. Feedback (pop-up words, shockwave rings, particles, screen shake, hit-pause, confetti) is triggered from events in `Renderer.onEvent`. Hit-pause works by `main.ts` not stepping the simulation while `renderer.freeze` is above zero.

**Slime-trail scenery.** Three things in `render.ts` lead the eye to the Slime Monster, and none of them touches the simulation. `drawSlimeTrail` draws a glossy ribbon on every ground solid up to the arena door; its thickness comes from `slimeTrail(x)` in `level.ts` (4 px on the first ledge, 14 px from x 4600). The ribbon starts 3 px below the surface and only grows downward, so the light top edge of every ledge and pit edge is unchanged. Where the ground steps up or down it runs down the face, and it piles into a low mound in the doorway. `drawJelly` draws the ropes sagging from the ceiling from x 1200 (`SLIME.ropesFrom`), more and thicker toward the arena and never lower than y 150 (`SLIME.ropeMaxY`), plus an arch of strands over the doorway. The older ceiling drips are still drawn. All of it is drawn before the decor and sprites, so nothing is hidden. The floating platform has no trail.

**Start screen.** `main.ts` holds a `screen` state, `title` or `game`. On `title` the simulation is not stepped; `Renderer.drawTitle` draws the opening scene under a tint with the name, slider and start button. The layout numbers live in `TITLE_UI` in `render.ts` and `main.ts` uses the same numbers for mouse hit-testing. Why outside the simulation: the title is browser UI, and keeping it out means every test still starts directly in play. From the clear screen, confirm sets `game.restart` (replay, same difficulty) and spit sets `game.menu` (back to the start screen).

**Difficulty.** `createGame(seed, { difficulty })` stores the chosen row of `DIFFICULTY` on the game as `g.diff`. Six places in `game.ts` multiply an open timing value by it. Normal is all ones, so it is exactly the reference game. The choice is saved in `localStorage` under `gemeida.difficulty`.

**Controller setup.** The user's Google Stadia controller over USB-C was reported by the browser with a non-standard layout: the stick worked, three face buttons did nothing, and A moved the player left (it arrived on the index the standard layout uses for D-pad left). Fixed button numbers cannot work for such pads, so the game learns the layout instead. On the start screen a pad whose `mapping` is not `standard` opens the setup automatically; G opens it for any pad; Esc cancels. The player presses eight controls in order (`BIND_STEPS` in `input.ts`), each stored as a button index or an axis direction, saved in `localStorage` under `gemeida.pad.<controller id>`. `readPad(pad, binding)` uses the learned layout when there is one. Without one, a non-standard pad gets standard face-button indices but no D-pad indices. The setup screen also prints what the pad is sending, which helps diagnose odd controllers.

**Chemistry: satchel and mixing.** The user asked for more emphasis on chemistry and decided the rules (now in the game concept). `hasCore` means the Fizz Core is in the satchel; `mixed` means the tank holds acid. Picking up the core sets `mode = 'choice'`: `step()` returns early, so the world is paused while the card is up. Held directions are ignored until released once (`choiceArmed`) and confirm is ignored for `T.choiceDelay`, because a player usually runs into the core holding a direction. The Mix input toggles `mixed` when the core is owned. A shot's `acid` flag is taken from `mixed` at the moment of spitting, and `updateShots` branches on it: acid on a hopper stuns (`fizzle`), water on chalk does nothing (`noReaction`), water in the open mouth is a gulp. The HUD satchel, recipe label and pH strip, the choice card (`drawChoice`) and the lab scenery (`drawLab`) are all in `render.ts`. A saved controller layout that lacks a newly added control is discarded on load so the setup runs again.

**Hint bubbles.** Sign text uses `{braces}` around the action and key, for example `` `Jump off the ledge, then {SLAM [K]} above the hopper` ``. `Renderer.rich` draws braced parts in the yellow key colour and a bold monospace font. The bindings bar and start screen use the same helper. The user asked for this so the key stands out from the sentence.

**Sound** follows the concept: each gulp is three semitones lower than the last, an acid hit scatters short high notes, a crit landing is a low downward sweep.

## Level 1 layout

Coordinates are pixels; ground top is y 460. See `src/level.ts` for exact values.

| x range | Content |
|---|---|
| 0 to 260 | Safe starting ledge, 100 px above the ground |
| 260 to 1100 | Hopper 1 (slam lesson), hopper 2 beside the first pit (shove lesson) |
| 1200 to 2900 | Checkpoint, hopper 3, raised step with hopper 4 (falls and survives), hopper 5, route camel |
| 3000 to 4500 | Checkpoint, hoppers 6 to 10, floating platform, two more pits |
| 4600 to 5400 | Checkpoint, crit group of five hoppers, boss-door checkpoint |
| 5400 to 6300 | Boss arena with the reusable camel |
| 6300 to 7000 | Chalk checkpoint, chalk sprite, exit |

The barrel appears at one of three spots chosen from the run's seed.

## Implementation choices not yet adopted as design

These were judgment calls made to finish the level. The user has played with them but has not explicitly adopted them, so treat them as proposals until they do.

- A dive that hits only ground costs a 0.2 s pause and no cooldown.
- A slam on the boss or on intact chalk armor bounces off and starts the cooldown.
- The critical slam does not use the slam cooldown. Pressed on the ground, it makes a short hop first. Sprites it flings count toward the next bar.
- The boss swallows one shot per mouth opening.
- The route camel refills once; the arena camel is reusable.
- A full tank leaves the barrel in place.
- Mid-route checkpoints keep the current water; only the boss door restores the entry count.
- The chalk retry gives at least three shots, so a player holding more keeps them.
- A shot that hits an airborne hopper pushes it sideways only. Without this, rapid fire carried a hopper across a pit.
- Hoppers killed before a death stay dead.
- The opened chalk sprite stands still and does not hurt.
- Chemistry details the user did not specify: Mix on E/M and the shoulder buttons, the 0.9 s acid stun on hoppers, the pH numbers shown (7 and 4), the wording on the card and pop-ups, and which lab equipment appears where.
- The visual style: twilight palette, pink player, pop-up words, hit-pause.
- The exact look of the adopted slime trail: its thickness numbers, ropes starting at x 1200, the trail running down step faces, and the mound and arch at the arena door.
- The start screen, and "Menu" on the clear screen. The user asked for a start screen; its exact content is a first version.
- The difficulty slider with three notches. The user said "maybe also difficulty slider". It scales only timing values the concept leaves open, so every adopted number is the same at each setting:

| Value | Easy | Normal | Hard |
|---|---|---|---|
| Hopper wait between hops | ×1.4 | ×1 | ×0.7 |
| Hopper hop speed | ×0.9 | ×1 | ×1.2 |
| Grace period after damage | ×1.5 | ×1 | ×0.8 |
| Boss crouch (leap warning) | ×1.35 | ×1 | ×0.75 |
| Boss mouth-open window | ×1.4 | ×1 | ×0.75 |
| Chalk sprite walk speed | ×0.8 | ×1 | ×1.4 |

  The bots clear the level on all three settings without taking a hit, so Hard may still be mild for a skilled player; it has not been judged by a human yet.

## Building on it

**Tuning.** Change numbers in `src/tuning.ts`, then run `npm test`. The opening test asserts the no-input rebound lands 2 to 3.2 body widths back, so a rebound change may need that range adjusted on purpose.

**Changing level 1.** Edit `src/level.ts`. Rules that the code and bots rely on:
- Keep a hopper's leash at least 20 px inside its platform.
- Pits up to about 100 px wide are comfortably jumpable (a full running jump covers about 154 px and rises 122 px).
- The tests refer to hoppers by index: 0 is the opening hopper, 1 the pit hopper, 3 the step hopper, 10 to 14 the crit group. Reordering breaks them.
- World hint signs and their positions are in `Renderer.draw`.

**Adding a new solution or core.** Today there is one core and a boolean `mixed`. A second core means turning `mixed` into a selected solution (for example an index into the satchel), giving each solution its colour, pH and recipe label, and extending the branches in `updateShots` that decide what a shot does to each target. Mix would then cycle through the satchel.

**Adding a new enemy or pickup.** Add its state to `Game`, update it in `step()`, handle contact in `contacts()`, emit events, add a sound case in `audio.ts`, draw it in `render.ts`, and write a playtest with a debug start.

**Adding a level 2.** This needs a refactor first; the code assumes one level.
- `LEVEL` is a single constant imported directly by `game.ts`, `render.ts` and the tests.
- `Game` has exactly one `boss` and one `chalk`, and their behaviour (leap pattern, gulps, armor, auto-slam) is written inline in `game.ts`.
- `replay()` always restarts level 1.

A reasonable path: turn `LEVEL` into a `LevelDef` type, store the current level on `Game`, pass it to the renderer, and make the boss and the armored sprite data-driven or pluggable per level. Carry the earned cores between levels, since the concept says later bosses need stronger acids made from them. Then give each level its own scenery so it hints at its boss, as the concept requires. Keep level 1's playtests passing throughout.

**Testing a change.** Write a bot policy (a function from game state to input) and run it with `Sim.run(policy, until, maxSeconds)`. `moveTo` walks and jumps pits and steps. For a browser check, load a debug start and read `gemeida.game` from the console.

## Known gaps

- The builder cannot press a physical controller. The standard mapping and the controller setup are tested with simulated gamepad objects, including a non-standard one in a real browser. Whether the setup fixes the user's Stadia controller is unconfirmed until they report back.
- A D-pad that the browser reports as a single hat-switch axis cannot be learned by the setup; the stick can.
- Audio has not been listened to by the builder.
- Keyboard and controller only; no touch input.
- No pause or music.
- The slime trail, jelly ropes and doorway slime have not been seen on screen by the builder. In particular, the trail is nearly the same green as the grass and relies on its dark outline and white gloss to stand out; a human should judge whether it reads.
