// Level 1 layout. x grows to the right, y grows downward.
export interface Rect { x: number; y: number; w: number; h: number }

export const GROUND = 460;
export const KILL_Y = 640; // anything below this has fallen into a pit
export const VIEW_W = 960;
export const VIEW_H = 540;
export const WORLD_W = 7000;

// Scenery only: the slime trail that leads to the Slime Monster. It never affects movement.
// The ground trail starts `thin` and reaches `full` thickness (px) at `fullAt`;
// jelly ropes hang from the ceiling from `ropesFrom` to the arena door, no lower than `ropeMaxY`.
export const SLIME = { thin: 4, full: 14, fullAt: 4600, ropesFrom: 1200, ropeMaxY: 150 };
export const slimeTrail = (x: number): number =>
  SLIME.thin + (SLIME.full - SLIME.thin) * Math.max(0, Math.min(1, x / SLIME.fullAt));

const ground = (x1: number, x2: number, top = GROUND): Rect => ({ x: x1, y: top, w: x2 - x1, h: 700 - top });

export const LEVEL = {
  solids: [
    { x: -40, y: -400, w: 40, h: 1100 }, // left wall
    ground(0, 260, 360), // safe starting ledge
    ground(260, 1100),
    ground(1200, 1800),
    ground(1800, 2300, 400), // raised step; hoppers shoved off it survive below
    ground(2300, 2900),
    ground(3000, 3700),
    { x: 3250, y: 372, w: 150, h: 16 }, // floating platform
    ground(3800, 4500),
    ground(4600, 5400),
    ground(5400, 6300), // boss arena
    ground(6300, 7000), // chalk room
    { x: WORLD_W, y: -400, w: 40, h: 1100 }, // right wall
  ] as Rect[],

  spawn: { x: 80, y: 360 },

  // min/max are leash bounds for the hopper's centre; top is the ground it starts on.
  hoppers: [
    { x: 400, min: 380, max: 470, top: GROUND }, // 1: below the ledge, slam lesson
    { x: 1000, min: 930, max: 1075, top: GROUND }, // 2: next to the pit, shove lesson
    { x: 1480, min: 1400, max: 1560, top: GROUND },
    { x: 2200, min: 2120, max: 2275, top: 400 }, // 4: on the raised step
    { x: 2550, min: 2450, max: 2650, top: GROUND },
    { x: 3200, min: 3150, max: 3300, top: GROUND },
    { x: 3550, min: 3450, max: 3640, top: GROUND },
    { x: 3970, min: 3900, max: 4040, top: GROUND },
    { x: 4190, min: 4120, max: 4260, top: GROUND },
    { x: 4400, min: 4330, max: 4470, top: GROUND }, // 10
    // The group where a full crit charge can be spent
    { x: 4900, min: 4840, max: 5220, top: GROUND },
    { x: 4980, min: 4840, max: 5220, top: GROUND },
    { x: 5060, min: 4840, max: 5220, top: GROUND },
    { x: 5140, min: 4840, max: 5220, top: GROUND },
    { x: 5200, min: 4840, max: 5220, top: GROUND },
  ],

  // One of these gets the barrel each run.
  barrelSpots: [
    { x: 1700, top: GROUND },
    { x: 3325, top: 372 },
    { x: 4720, top: GROUND },
  ],

  camels: [
    { x: 2790, reusable: false }, // on the route
    { x: 5580, reusable: true }, // in the boss arena
  ],

  // Index 0 is the level start. The last two are special: boss door, chalk encounter.
  checkpoints: [
    { x: 80, y: 360 },
    { x: 1260, y: GROUND },
    { x: 3050, y: GROUND },
    { x: 4640, y: GROUND },
    { x: 5330, y: GROUND }, // boss door
    { x: 6370, y: GROUND }, // chalk encounter (activated by the Fizz Core)
  ],
  bossCheckpoint: 4,
  chalkCheckpoint: 5,

  arena: { x1: 5400, x2: 6300, lockX: 5480, bossX: 6100 },
  doorLeft: { x: 5400, y: -400, w: 20, h: 400 + GROUND } as Rect,
  doorRight: { x: 6300, y: -400, w: 20, h: 400 + GROUND } as Rect,

  chalk: { x: 6680, min: 6560, max: 6800 },
  exitX: 6900,
};
