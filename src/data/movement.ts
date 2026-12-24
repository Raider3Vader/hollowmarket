/** Every number that changes how moving feels. Metres and seconds. */
export const MOVE = {
  radius: 0.3,
  standHeight: 1.8,
  sneakHeight: 1.15,

  walkSpeed: 3.1,
  runSpeed: 5.8,
  sneakSpeed: 1.6,
  aimSpeed: 1.9,
  /** How quickly speed builds and fades: lower feels heavier. */
  accel: 17,
  brake: 21,
  airAccel: 7,
  turnRate: 11,

  gravity: 15,
  jumpSpeed: 5.1,
  maxFall: 30,
  /** Grace after leaving an edge, and for pressing jump just early. */
  coyote: 0.12,
  jumpBuffer: 0.13,

  /** Falls faster than this break stride; faster still stagger you. */
  rollImpact: 8.6,
  heavyImpact: 13,

  /** Obstacle heights, measured up from the feet. */
  vaultMax: 1.3,
  vaultDepth: 1.5,
  mantleMax: 2.35,
  standReach: 2.95,
  runReach: 3.45,
  /** Hanging: how far the hands are above the feet. */
  hangDrop: 1.95,
  hangGap: 0.34,
  hopReach: 2.65,
  shimmySpeed: 1.25,
  climbUp: 1.35,
  climbDown: 1.9,
  leapAway: 5.2,
  leapUp: 4.9,
};
