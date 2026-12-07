// Every tunable number lives here. Distances are pixels, times are seconds.
export const T = {
  step: 1 / 120, // fixed physics step

  // Player movement
  gravity: 2000,
  runSpeed: 220,
  groundAccel: 2600,
  airAccel: 1800,
  airDrag: 500, // slow-down in the air with no input (not applied during a rebound)
  jumpVel: 700,
  jumpCutVel: 260, // upward speed kept when jump is released early
  coyoteTime: 0.1,
  jumpBuffer: 0.1,

  // Slam
  slamCooldown: 5,
  slamDiveSpeed: 1000,
  slamReach: 6, // extra hit width on each side while diving
  slamWhiffPause: 0.2, // landing pause when a dive hits only ground (no cooldown)
  reboundVx: 105, // backward speed after a slam; lands about 2-3 body widths back
  reboundVy: 560,

  // Critical slam
  critKills: 10,
  critHopVel: 520, // auto-hop when crit is pressed on the ground
  critRadius: 260,
  critPause: 0.25,

  // Health
  hearts: 3,
  grace: 1.2,
  respawnGrace: 1.5,
  hurtVx: 180,
  hurtVy: 280,

  // Water
  startShots: 8,
  maxShots: 10,
  refillShots: 3,
  spitCooldown: 0.22,
  shotSpeed: 560,
  shotRange: 440,
  shoveVx: 320,
  shoveVy: 260,
  chalkRetryShots: 3,
  acidStun: 0.9, // acid does not shove a hopper; it fizzes and holds still this long
  choiceDelay: 0.4, // the core card ignores confirm for this long after it opens
  mixGuard: 0.3, // minimum time between two mixes

  // Hopper
  hopVx: 130,
  hopVy: 420,
  hopWait: 0.7,
  hopperDetect: 360,
  hopperFriction: 1400,

  // Slime Monster
  bossGulps: 6,
  bossIdle: 0.7,
  bossCrouch: 0.6,
  bossLeapTime: 0.9,
  bossMaxLeapVx: 700,
  bossMouthOpen: 1.5,
  bossBurst: 0.7,

  // Chalk sprite
  chalkHits: 3,
  chalkSpeed: 50,
  autoSlamRange: 560,
  autoSlamTime: 0.45,
  autoSlamArc: 90,
};

// Difficulty only scales timing values the game concept leaves open. Normal is the reference game;
// hearts, shots, slam cooldown, crit kills, gulps and chalk hits are the same at every setting.
export const DIFFICULTY = {
  easy: { label: 'Easy', blurb: 'Slower hoppers, longer warnings, bigger windows.', hopWait: 1.4, hopSpeed: 0.9, grace: 1.5, bossCrouch: 1.35, bossMouth: 1.4, chalkSpeed: 0.8 },
  normal: { label: 'Normal', blurb: 'The game as designed.', hopWait: 1, hopSpeed: 1, grace: 1, bossCrouch: 1, bossMouth: 1, chalkSpeed: 1 },
  hard: { label: 'Hard', blurb: 'Faster hoppers, short warnings, small windows.', hopWait: 0.7, hopSpeed: 1.2, grace: 0.8, bossCrouch: 0.75, bossMouth: 0.75, chalkSpeed: 1.4 },
};
export type DifficultyName = keyof typeof DIFFICULTY;
export const DIFFICULTY_ORDER: DifficultyName[] = ['easy', 'normal', 'hard'];
