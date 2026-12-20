/**
 * Third-person movement maths for the founder's character, kept free of React and three.js so it
 * is easy to reason about. Floor plane: x east, z south; a yaw of 0 looks toward -z (north).
 */

export type MoveInput = {
  /** +1 forward (W / Up), -1 backward (S / Down) */
  forward: number;
  /** +1 right (D / Right), -1 left (A / Left) */
  strafe: number;
};

/** Ground acceleration and braking (m/s²). */
export const MOVEMENT = {
  /** speeding up from a standstill or a walk: brisk, but a step or two, like a person */
  walkAccel: 6,
  runAccel: 9,
  /** turning the velocity toward a new direction while moving */
  steer: 14,
  /** braking from a run down to walking pace */
  runBrake: 12,
  /** the hardest a walk may brake to stop with the feet together */
  stopBrake: 9,
  /** a stop never carries on further than this; past it the character brakes as hard as it may */
  maxStopDistance: 0.75,
};

/**
 * The direction to walk on the floor, relative to where the camera looks. Unit length (or zero),
 * so walking diagonally is no faster than walking straight.
 */
export function wishDirection(input: MoveInput, cameraYaw: number): { x: number; z: number } {
  // camera forward (fx, fz) and right (-fz, fx) on the floor
  const fx = -Math.sin(cameraYaw);
  const fz = -Math.cos(cameraYaw);
  const x = fx * input.forward - fz * input.strafe;
  const z = fz * input.forward + fx * input.strafe;
  const len = Math.hypot(x, z);
  return len > 1e-6 ? { x: x / len, z: z / len } : { x: 0, z: 0 };
}

/**
 * Moves the velocity toward the target at a limited rate: constant acceleration up to speed and
 * while steering, constant braking when slowing down. Frame-rate independent (dt in seconds).
 */
export function approachVelocity(v: { x: number; z: number }, target: { x: number; z: number }, dt: number, accel = MOVEMENT.walkAccel, brake = MOVEMENT.stopBrake) {
  const dx = target.x - v.x;
  const dz = target.z - v.z;
  const gap = Math.hypot(dx, dz);
  if (gap < 1e-6) return;
  const now = Math.hypot(v.x, v.z);
  const want = Math.hypot(target.x, target.z);
  // speeding up uses the acceleration, turning the steering rate, slowing down the braking
  const rate = want > now + 1e-3 ? accel : want < now - 1e-3 ? brake : MOVEMENT.steer;
  const step = rate * dt;
  if (gap <= step) {
    v.x = target.x;
    v.z = target.z;
  } else {
    v.x += (dx / gap) * step;
    v.z += (dz / gap) * step;
  }
}

/** Where the character's legs are in their step cycle (written by the animation each frame). */
export type Gait = {
  /** 0..1 through the cycle of two steps */
  phase: number;
  /** metres travelled per cycle at the current walk / run mix (0 until the model is loaded) */
  cycle: number;
  /** phases where the feet pass each other: side by side, the natural place to stop or start */
  passes: number[];
};

/**
 * How much further to move before standing still, so the feet stop side by side rather than
 * mid-stride: the distance to the next foot pass that the character can reach braking no harder
 * than maxBrake. The animation's step phase is tied to distance travelled, so moving exactly this
 * far puts the legs there, and the switch to the idle pose doesn't drag a foot across the floor.
 */
export function stopDistance(gait: Gait, speed: number, maxBrake = MOVEMENT.stopBrake, maxDistance = MOVEMENT.maxStopDistance): number {
  const shortest = (speed * speed) / (2 * maxBrake);
  if (!gait.passes.length || gait.cycle <= 0) return shortest;
  let best = Infinity;
  for (const p of gait.passes) {
    const ahead = (((p - gait.phase) % 1) + 1) % 1;
    for (let k = 0; k < 3; k++) {
      const d = (ahead + k) * gait.cycle;
      if (d >= shortest && d < best) best = d;
    }
  }
  return best <= maxDistance ? best : shortest;
}

/** The braking (m/s²) that stops from `speed` in exactly `distance`. */
export function brakeFor(speed: number, distance: number) {
  return (speed * speed) / (2 * Math.max(distance, 1e-3));
}

/** Signed smallest turn from one angle to another, in (-π, π]. */
export function shortestAngle(from: number, to: number) {
  return Math.atan2(Math.sin(to - from), Math.cos(to - from));
}

/** Exponential smoothing factor for a rate (1/s) over dt: framerate-independent easing. */
export function damp(rate: number, dt: number) {
  return 1 - Math.exp(-rate * dt);
}

function smoothstep(a: number, b: number, x: number) {
  const t = Math.min(Math.max((x - a) / (b - a), 0), 1);
  return t * t * (3 - 2 * t);
}

/**
 * How much of the idle, walk and run clips to show at a ground speed (they add up to 1), given the
 * speeds the clips were authored at.
 */
export function locomotionWeights(speed: number, walkSpeed: number, runSpeed: number) {
  const moving = smoothstep(0.02, 0.32, speed);
  const running = runSpeed > walkSpeed ? smoothstep(walkSpeed * 1.25, runSpeed * 0.85, speed) : 0;
  return { idle: 1 - moving, walk: moving * (1 - running), run: moving * running };
}
