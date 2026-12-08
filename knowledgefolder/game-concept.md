---
type: Game concept
title: Game concept
---

# Game concept

gemeida is a platform game where the player vomits colored solutions at sprites and can slam down on them from above. The player starts with water. Defeating bosses yields cores that combine with water to make new solutions. Later bosses require stronger acids to expose openings for a slam.

## Browser technology

Use TypeScript compiled to JavaScript for v1. A small fixed-step loop handles movement and collisions. Draw with Canvas 2D, read controllers through the Gamepad API, and generate sine-wave sounds with the Web Audio API.

## Movement and controls

Keep mechanics and physics simple enough for a lightweight 2D platformer. Movement needs gravity, predictable jump and rebound arcs, and basic collision checks for platforms, sprites, and shots. Target desktop browsers with full keyboard and controller support, including replay. Jump, spit, slam, critical slam, and mix have distinct inputs. The player can steer freely in midair and spit horizontally in the direction they face, even during a rebound.

## Level themes

Theme every level around its own final boss. Give the player clues to what lives ahead through the scenery, the sprites they encounter, and the approach to the arena.

## Playable first level

The player has three hearts. A hopping slime takes one heart on contact. A water shot pushes it back, giving the player room to pass, while a slam defeats it and builds crit charge. Start with one hopper below a safe ledge so the player can try a slam and see where the rebound takes them. Place the next hopper near a pit to teach the water shove. A hopper that falls to a lower platform survives. Pushing one into a pit with water or a critical slam defeats it and counts toward the crit bar. Place ten hoppers along the route, followed by a group where the player can spend a full charge.

The scenery leads to the Slime Monster. A thin slime trail crosses the first ledge. Farther in, ropes of jelly hang from the ceiling and the trail widens until it fills the doorway to the arena. The slime is scenery only and does not change movement. The ledges stay solid and their edges stay readable, so the player can follow the trail while lining up a jump.

Show hearts, shots remaining, slam readiness, and crit charge. Taking damage grants a brief grace period. Falling into a pit costs one heart and returns the player to the last safe ledge. At zero hearts, restart the approach or resume at the latest checkpoint.

## Water and the Slime Monster

The player starts with eight shots. A random barrel along the route or a slam onto a passive camel restores three shots, up to a maximum of ten. The player carries the current water supply into the boss arena, where a reusable camel provides refills during the fight. A checkpoint at the boss door restores full health and the entry water count on defeat.

The Slime Monster crouches, leaps toward the spot where the player was standing, then opens its mouth on landing. The player can dodge, turn, and shoot water into its mouth. Only the first Slime Monster gulps water. Its belly line rises with each shot it swallows. On the sixth gulp it bursts and drops the Fizz Core.

A player who arrives with three shots can land all three and see the belly line reach halfway. They can then approach the camel from the side that will send them back toward the fight, slam it for three more shots, and finish the slime from their landing spot. A player arriving with eight shots can miss twice and still win. A player who finds a barrel with nine shots enters with ten.

## Fizz Core and chalk armor

Collecting the Fizz Core adds three shots to the tank, up to the ten-shot cap, and puts the core in the player's satchel. The game pauses on a card that explains the chemistry: carbon dioxide dissolved in water forms some carbonic acid. The player chooses to mix the core into the tank now, or to keep it in the satchel and stay on water. From then on a mix button switches the tank between water and the acidic solution at any time, including after later refills. The tank holds one liquid at a time, and mixing converts all of it. The core pigments the bubbly solution yellow. Pressing shoot makes the player vomit one shot of whatever the tank holds.

Water and acid have different jobs. Water shoves hoppers and is what the Slime Monster gulps. Acid erodes armor and does not shove: a hopper hit by acid fizzes and holds still for a moment. The HUD shows the satchel, the recipe of the liquid in the tank, and a pH strip. Hits show the reaction in plain words, such as "chalk + acid = fizz!" with rising carbon dioxide bubbles, or "no reaction". Lab equipment (pipes, vats, flasks) stands in the scenery from the approach to the arena through to the exit.

Just beyond the boss arena, a sprite wears chalk armor. Water splashes off it with no reaction. On the first two successful hits with the yellow solution, the chalk bubbles and clusters of pixels flake away. The third hit opens a visible hole in the armor, and a prompt over the hole shows the slam button. Once the slam is ready, pressing the slam button automatically targets the exposed sprite and lands the hit through the hole. Keep a refill accessible in case any shots miss. After earning the core, a player who loses all three hearts retries at the chalk encounter with the core and enough water for three shots. Landing the slam opens the exit, leading to a level-clear screen with a replay button.

## Slams and critical hits

Landing a slam launches the player upward and backward. With no steering input, the player lands a couple of steps behind the impact point on level ground. Steering during the rebound lets them change direction and choose their landing spot. They can spit immediately. The five-second cooldown starts at impact and applies only to slams. Ten sprite kills fill the crit bar. Once the bar is full, the player can keep using ordinary slams and choose when to spend the charge on a critical ground-pound. Landing it shakes the screen and sends nearby sprites flying. Camels never attack. Slamming one refills water and awards zero kills or crit charge.

## Sound

Generate sound effects from sine waves. Each gulp plays a lower note as the Slime Monster fills. A hit with the yellow solution scatters short, high notes. A critical landing plays a low downward pitch sweep.

## Proposals under discussion

None at present.
