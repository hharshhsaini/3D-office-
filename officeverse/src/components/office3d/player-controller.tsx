"use client";

import { Suspense, useEffect, useMemo, useRef } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import * as THREE from "three";
import type { AvatarPlacement, OfficeLayout, OfficeSceneConfig, PlanCollider } from "@/lib/office3d/types";
import { circleBlocked, freeSpot, rayToSolids, type CollisionWorld, type SolidBox } from "@/lib/office3d/collision";
import { MOVEMENT, approachVelocity, brakeFor, damp, shortestAngle, stopDistance, wishDirection, type Gait } from "@/lib/office3d/locomotion";
import { cameraReach, resolveCollisions } from "@/lib/office3d/physics";
import { CHARACTER_LAYER, CharacterProbe, CharacterShadow } from "./character-look";
import { LoadBoundary } from "./error-boundary";
import { PlayableCharacter, type CharacterMotion, type CharacterStatus } from "./playable-character";
import type { DoorBlocker } from "./scene-source";
import { readInput, useMovementKeys } from "./use-movement-keys";

const CAMERA = { minDistance: 1.2, maxDistance: 6.5, startDistance: 3.0, startPitch: 0.3, minPitch: -0.12, maxPitch: 1.2, lookHeight: 1.45 };
/** radians per pixel: dragging (cursor free) and mouse look (pointer locked) */
const LOOK = { dragYaw: 0.0055, dragPitch: 0.004, lockYaw: 0.0026, lockPitch: 0.0021, maxStep: 140, ease: 24 };
/** how fast the character turns toward where it walks (1/s): quick from a standstill, wider arcs at a run */
const TURN = { standing: 12, walking: 9, running: 6 };
/** a stop that would need gentler braking than this keeps walking to the next step first (m/s²) */
const GENTLEST_STOP = 1.4;
/** the longest single move between collision checks (m): no stepping through thin furniture */
const MAX_STEP = 0.08;
/**
 * How far the camera's aim may trail the character (m). The camera stays at least CLOSEST from
 * its aim, so with the trail capped it never gets into the body, where the near plane would cut
 * the mesh open and show its inside.
 */
const MAX_TRAIL = 0.12;
/** the nearest the camera comes to its aim (m); squeezed by a wall, it rises over the head to keep this */
const CLOSEST = 0.6;
/** keyboard-only play: after this long without steering the camera, it drifts back behind the character */
const FOLLOW = { delay: 1.2, rate: 2.2 };
const EMPLOYEE_RADIUS = 0.26;

export type Teleport = { x: number; z: number; yawDeg: number; key: number };

/**
 * The founder's third-person character. WASD / arrow keys walk relative to the camera (Shift
 * runs): constant acceleration and braking, diagonals no faster than straight, and the character
 * turns toward where it walks. Letting go doesn't stop it dead: it brakes so that it comes to rest
 * with its feet side by side (see stopDistance), so no foot slides into the standing pose.
 *
 * The body is a capsule: on the floor plan a circle, kept out of the walls, glass and shut doors,
 * the employees, and the furniture as measured from the office model (chairs, desks, tables,
 * cupboards, plants; office-collision.json). The camera follows smoothly; drag to orbit, or press L
 * to lock the pointer and steer it with the mouse; scroll zooms. It never goes through a wall
 * (it moves in at once) and moves in front of tall furniture that would hide the character. The
 * floor is flat (y = 0) everywhere the founder can walk: the model has no stairs or ramps.
 */
export function PlayerController({
  config,
  layout,
  collision,
  avatars,
  paused,
  teleport,
  onNearby,
  onMove,
  onCharacter,
  doors,
  driveCamera = true,
}: {
  config: OfficeSceneConfig;
  layout: OfficeLayout | null;
  /** walls and furniture, from the layout and office-collision.json */
  collision: CollisionWorld | null;
  avatars: AvatarPlacement[];
  paused: boolean;
  teleport: Teleport | null;
  onNearby: (id: string | null) => void;
  /** the founder's floor position, every frame (doors open for it) */
  onMove?: (x: number, z: number) => void;
  /** loading state of the founder's model, for the HUD */
  onCharacter?: (status: CharacterStatus) => void;
  /** doors: solid until they are open */
  doors?: React.RefObject<DoorBlocker[]>;
  /** false leaves the camera alone (development comparisons with a fixed view) */
  driveCamera?: boolean;
}) {
  const { camera, gl } = useThree();
  const body = useRef<THREE.Group>(null);
  const motion = useRef<CharacterMotion>({ speed: 0, turnRate: 0, turnAhead: 0 });
  const gait = useRef<Gait>({ phase: 0, cycle: 0, passes: [] });
  const { pressed, running } = useMovementKeys();
  const start = config.spawn;
  const state = useRef({
    x: start.x,
    z: start.z,
    velocity: { x: 0, z: 0 },
    heading: ((start.yawDeg + 180) * Math.PI) / 180,
    /** camera yaw and pitch, and where the mouse is steering them (eased toward, never jumped) */
    yaw: (start.yawDeg * Math.PI) / 180,
    pitch: CAMERA.startPitch,
    yawGoal: (start.yawDeg * Math.PI) / 180,
    pitchGoal: CAMERA.startPitch,
    /** seconds since the user last steered the camera */
    lookIdle: 0,
    wanted: CAMERA.startDistance,
    distance: CAMERA.startDistance,
    target: new THREE.Vector3(start.x, CAMERA.lookHeight, start.z),
    nearby: null as string | null,
    /** after a spawn or jump: swing the camera to where there is room once the walls are known */
    reframe: true,
    /** how far the camera has risen over the head because a wall leaves no room behind (m) */
    lift: 0,
    /** where the body is heading while it brakes to a stop (it keeps going straight) */
    stopping: false,
  });
  const fallbackSpeeds = useMemo(() => ({ walk: config.player.walkSpeed, run: config.player.runSpeed }), [config.player.walkSpeed, config.player.runSpeed]);

  const walls = useMemo(() => layout?.colliders ?? [], [layout]);
  // thin colliders are walls and glass: they also stop the camera
  const cameraBlockers = useMemo(() => walls.filter((c) => Math.min(c.x1 - c.x0, c.z1 - c.z0) <= 0.35), [walls]);
  const employees = useMemo<PlanCollider[]>(
    () => avatars.map((a) => ({ x0: a.position[0] - EMPLOYEE_RADIUS, x1: a.position[0] + EMPLOYEE_RADIUS, z0: a.position[2] - EMPLOYEE_RADIUS, z1: a.position[2] + EMPLOYEE_RADIUS })),
    [avatars],
  );
  useEffect(() => {
    if (teleport) place(state.current, teleport.x, teleport.z, teleport.yawDeg);
  }, [teleport]);

  // the character is drawn on its own layer (see CHARACTER_LAYER): the view camera shows it
  useEffect(() => {
    camera.layers.enable(CHARACTER_LAYER);
  }, [camera]);

  // mouse: drag to orbit (cursor free) or mouse look (pointer locked with L); wheel zooms
  useEffect(() => {
    const el = gl.domElement;
    const s = state.current;
    let dragging = false;
    let lastX = 0;
    let lastY = 0;
    const locked = () => document.pointerLockElement === el;
    const steer = (dx: number, dy: number, yawRate: number, pitchRate: number) => {
      s.yawGoal -= dx * yawRate;
      s.pitchGoal = THREE.MathUtils.clamp(s.pitchGoal + dy * pitchRate, CAMERA.minPitch, CAMERA.maxPitch);
      s.lookIdle = 0;
    };
    const onDown = (e: PointerEvent) => {
      if (locked()) return;
      dragging = true;
      lastX = e.clientX;
      lastY = e.clientY;
    };
    const onPointerMove = (e: PointerEvent) => {
      if (!dragging || locked()) return;
      steer(e.clientX - lastX, e.clientY - lastY, LOOK.dragYaw, LOOK.dragPitch);
      lastX = e.clientX;
      lastY = e.clientY;
    };
    const onMouseMove = (e: MouseEvent) => {
      if (!locked()) return;
      // some browsers report a huge jump now and then while locked: cap each event
      const dx = THREE.MathUtils.clamp(e.movementX, -LOOK.maxStep, LOOK.maxStep);
      const dy = THREE.MathUtils.clamp(e.movementY, -LOOK.maxStep, LOOK.maxStep);
      steer(dx, dy, LOOK.lockYaw, LOOK.lockPitch);
    };
    const onUp = () => {
      dragging = false;
    };
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      s.wanted = THREE.MathUtils.clamp(s.wanted * (1 + e.deltaY * 0.0012), CAMERA.minDistance, CAMERA.maxDistance);
    };
    const onContext = (e: Event) => e.preventDefault();
    const onLockChange = () => {
      dragging = false;
    };
    el.addEventListener("pointerdown", onDown);
    window.addEventListener("pointermove", onPointerMove);
    window.addEventListener("pointerup", onUp);
    document.addEventListener("mousemove", onMouseMove);
    document.addEventListener("pointerlockchange", onLockChange);
    el.addEventListener("wheel", onWheel, { passive: false });
    el.addEventListener("contextmenu", onContext);
    return () => {
      el.removeEventListener("pointerdown", onDown);
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerup", onUp);
      document.removeEventListener("mousemove", onMouseMove);
      document.removeEventListener("pointerlockchange", onLockChange);
      el.removeEventListener("wheel", onWheel);
      el.removeEventListener("contextmenu", onContext);
    };
  }, [gl]);

  const tmp = useMemo(() => ({ offset: new THREE.Vector3(), side: new THREE.Vector3(), near: [] as PlanCollider[], solids: [] as SolidBox[] }), []);
  /** everything near (x, z) that stops the body: walls, furniture, shut doors, employees */
  const blockersNear = (x: number, z: number, reach: number): PlanCollider[] => {
    const list = collision ? collision.body.near(x, z, reach, tmp.near) : walls;
    const shut = doors?.current?.filter((d) => !d.isOpen()).map((d) => d.rect) ?? [];
    return shut.length || employees.length ? list.concat(shut, employees) : list;
  };

  useFrame((_, rawDt) => {
    const dt = Math.min(rawDt, 0.05);
    const s = state.current;

    // ---- camera steering: ease toward where the mouse points it (no sudden jumps)
    s.yaw += shortestAngle(s.yaw, s.yawGoal) * damp(LOOK.ease, dt);
    s.pitch += (s.pitchGoal - s.pitch) * damp(LOOK.ease, dt);
    s.lookIdle += dt;

    // ---- movement, relative to where the camera looks
    const input = paused ? { forward: 0, strafe: 0 } : readInput(pressed.current);
    const wish = wishDirection(input, s.yaw);
    const moving = wish.x !== 0 || wish.z !== 0;
    const topSpeed = running.current ? config.player.runSpeed : config.player.walkSpeed;
    const speedNow = Math.hypot(s.velocity.x, s.velocity.z);
    if (moving) {
      s.stopping = false;
      const accel = running.current ? MOVEMENT.runAccel : MOVEMENT.walkAccel;
      approachVelocity(s.velocity, { x: wish.x * topSpeed, z: wish.z * topSpeed }, dt, accel, speedNow > config.player.walkSpeed * 1.1 ? MOVEMENT.runBrake : MOVEMENT.stopBrake);
    } else if (speedNow > 0.02) {
      // let go: carry on straight and come to rest with the feet together
      s.stopping = true;
      const ahead = stopDistance(gait.current, speedNow);
      const brake = brakeFor(speedNow, ahead);
      let speed: number;
      if (brake >= GENTLEST_STOP) speed = Math.max(0, speedNow - brake * dt);
      // the next foot pass is further than a gentle stop: walk on to it, then brake
      else speed = Math.min(speedNow + MOVEMENT.walkAccel * dt, Math.sqrt(2 * GENTLEST_STOP * ahead), config.player.walkSpeed);
      if (ahead < 0.004) speed = 0;
      s.velocity.x *= speed / speedNow;
      s.velocity.z *= speed / speedNow;
    } else {
      s.stopping = false;
      s.velocity.x = s.velocity.z = 0;
    }

    const px = s.x;
    const pz = s.z;
    move(s, s.velocity.x * dt, s.velocity.z * dt, config.player.radius, blockersNear);
    // blocked movement is lost, so walking into a wall doesn't keep the legs going
    if (dt > 0) {
      s.velocity.x = (s.x - px) / dt;
      s.velocity.z = (s.z - pz) / dt;
    }
    const m = motion.current;
    m.speed = Math.hypot(s.velocity.x, s.velocity.z);

    // ---- face where it walks: quick from a standstill, in wider arcs when moving fast
    const turnRate = m.speed < 0.3 ? TURN.standing : m.speed < config.player.walkSpeed * 1.3 ? TURN.walking : TURN.running;
    const before = s.heading;
    m.turnAhead = moving ? shortestAngle(s.heading, Math.atan2(wish.x, wish.z)) : 0;
    if (moving) s.heading += m.turnAhead * damp(turnRate, dt);
    m.turnRate = dt > 0 ? shortestAngle(before, s.heading) / dt : 0;
    m.turnAhead = moving ? shortestAngle(s.heading, Math.atan2(wish.x, wish.z)) : 0;
    onMove?.(s.x, s.z);
    if (body.current) {
      body.current.position.set(s.x, 0, s.z);
      body.current.rotation.y = s.heading;
    }

    // ---- who is close enough to talk to
    let nearest: string | null = null;
    let best = config.interactDistance;
    for (const a of avatars) {
      const d = Math.hypot(a.position[0] - s.x, a.position[2] - s.z);
      if (d < best) {
        best = d;
        nearest = a.employeeId;
      }
    }
    if (nearest !== s.nearby) {
      s.nearby = nearest;
      onNearby(nearest);
    }

    // ---- camera: follow, orbit, and stay inside the walls
    if (!driveCamera) return;
    const ceiling = layout?.ceilingHeight ?? 2.85;
    if (s.reframe && layout) {
      s.reframe = false;
      s.yaw = s.yawGoal = roomiestYaw(s.target, s.yaw, s.pitch, s.wanted, cameraBlockers, ceiling);
    }
    // keyboard-only play: walking forward-ish lets the camera swing back behind the character
    // (only forward, so walking sideways or toward the camera never sends it spinning)
    if (moving && s.lookIdle > FOLLOW.delay && document.pointerLockElement !== gl.domElement) {
      const forwardness = -(wish.x * Math.sin(s.yaw) + wish.z * Math.cos(s.yaw));
      if (forwardness > 0.2) s.yawGoal += shortestAngle(s.yawGoal, s.heading + Math.PI) * damp(FOLLOW.rate * forwardness, dt);
    }
    const follow = damp(12, dt);
    s.target.x += (s.x - s.target.x) * follow;
    s.target.z += (s.z - s.target.z) * follow;
    const trail = Math.hypot(s.x - s.target.x, s.z - s.target.z);
    if (trail > MAX_TRAIL) {
      s.target.x = s.x + ((s.target.x - s.x) * MAX_TRAIL) / trail;
      s.target.z = s.z + ((s.target.z - s.z) * MAX_TRAIL) / trail;
    }
    s.target.y = CAMERA.lookHeight;
    const cp = Math.cos(s.pitch);
    tmp.offset.set(Math.sin(s.yaw) * cp, Math.sin(s.pitch), Math.cos(s.yaw) * cp);
    // walls, glass, the ceiling and tall furniture: the camera never goes through or behind them
    // (it moves in at once and eases back out)
    const wallReach = thickReach(s.target, tmp.offset, s.wanted, cameraBlockers, ceiling, tmp.side);
    const reach = collision ? Math.min(wallReach, Math.max(0, rayToSolids(s.target, tmp.offset, s.wanted, collision.tall, tmp.solids) - 0.22)) : wallReach;
    if (reach < s.distance) s.distance = reach;
    else s.distance += (Math.min(s.wanted, reach) - s.distance) * damp(4, dt);
    // backed against a wall there is no room behind: rather than go through the wall (and show the
    // founder through glass) or into the body, the camera rises over the head
    const d = Math.max(s.distance, 0.06);
    let lift = 0;
    if (d < CLOSEST) {
      const b = d * tmp.offset.y;
      lift = -b + Math.sqrt(b * b - d * d + CLOSEST * CLOSEST);
      lift = Math.max(0, Math.min(lift, ceiling - 0.2 - (s.target.y + tmp.offset.y * d)));
    }
    s.lift = lift > s.lift ? lift : s.lift + (lift - s.lift) * damp(6, dt);
    camera.position.set(s.target.x + tmp.offset.x * d, s.target.y + tmp.offset.y * d + s.lift, s.target.z + tmp.offset.z * d);
    camera.lookAt(s.target);
    // the character is never faded or made see-through, however close the camera gets: it stays a
    // solid, opaque model (see the materials in playable-character.tsx)
  });

  return (
    <group ref={body}>
      <LoadBoundary resetKey={config.founderModelUrl} fallback={null} onError={() => onCharacter?.("failed")}>
        <Suspense fallback={null}>
          <PlayableCharacter url={config.founderModelUrl} motion={motion} gait={gait} collision={collision} fallbackSpeeds={fallbackSpeeds} onStatus={onCharacter} />
        </Suspense>
      </LoadBoundary>
      <CharacterShadow />
      <CharacterProbe target={body} />
    </group>
  );
}

type Body = { x: number; z: number };

/**
 * Moves the body by (dx, dz), in short steps so it can't skip through thin furniture, sliding
 * along whatever it touches. If it ends up overlapping something anyway (a door shutting on it,
 * an employee placed on it, a jump into a tight spot), it goes to the nearest free place.
 */
function move(s: Body, dx: number, dz: number, r: number, near: (x: number, z: number, reach: number) => PlanCollider[]) {
  const steps = Math.max(1, Math.ceil(Math.hypot(dx, dz) / MAX_STEP));
  for (let i = 0; i < steps; i++) {
    const next = { x: s.x + dx / steps, z: s.z + dz / steps };
    const list = near(next.x, next.z, r + MAX_STEP + 0.05);
    resolveCollisions(next, r, list);
    if (circleBlocked(next.x, next.z, r - 0.01, list)) {
      // squeezed between things: stay put rather than be pushed into something else
      if (!circleBlocked(s.x, s.z, r - 0.01, near(s.x, s.z, r + 0.05))) return;
      const spot = freeSpot(s.x, s.z, r, near);
      if (spot) {
        s.x = spot.x;
        s.z = spot.z;
      }
      return;
    }
    s.x = next.x;
    s.z = next.z;
  }
}

/**
 * How far back the camera can go along dir: the centre ray and two rays to either side of where
 * the camera would be, so the edge of a doorway or a wall end beside the camera counts too and the
 * near plane never cuts into it.
 */
function thickReach(target: THREE.Vector3, dir: THREE.Vector3, wanted: number, walls: PlanCollider[], ceiling: number, scratch: THREE.Vector3) {
  let reach = cameraReach(target, dir, wanted, walls, ceiling);
  const sideX = -dir.z;
  const sideZ = dir.x;
  const len = Math.hypot(sideX, sideZ) || 1;
  for (const k of [-0.22, 0.22]) {
    scratch.set(dir.x * wanted + (sideX / len) * k, dir.y * wanted, dir.z * wanted + (sideZ / len) * k);
    const along = scratch.length();
    scratch.divideScalar(along);
    // distance along the side ray, measured back along the centre ray
    const r = cameraReach(target, scratch, along, walls, ceiling) * scratch.dot(dir);
    if (r < reach) reach = Math.max(0, r);
  }
  return reach;
}

type CameraState = { x: number; z: number; velocity: { x: number; z: number }; heading: number; yaw: number; yawGoal: number; target: THREE.Vector3; reframe: boolean };

function place(s: CameraState, x: number, z: number, yawDeg: number) {
  s.x = x;
  s.z = z;
  s.velocity.x = 0;
  s.velocity.z = 0;
  s.yaw = s.yawGoal = (yawDeg * Math.PI) / 180;
  s.heading = ((yawDeg + 180) * Math.PI) / 180;
  s.target.set(x, CAMERA.lookHeight, z);
  s.reframe = true;
}

/** The camera direction closest to "behind" that has room for the wanted distance. */
function roomiestYaw(target: THREE.Vector3, yaw: number, pitch: number, wanted: number, walls: PlanCollider[], ceiling: number) {
  const dir = new THREE.Vector3();
  let best = yaw;
  let bestReach = -1;
  for (const step of [0, 20, -20, 40, -40, 60, -60, 80, -80, 100, -100, 120, -120, 140, -140, 160, -160, 180]) {
    const candidate = yaw + (step * Math.PI) / 180;
    dir.set(Math.sin(candidate) * Math.cos(pitch), Math.sin(pitch), Math.cos(candidate) * Math.cos(pitch));
    const reach = cameraReach(target, dir, wanted, walls, ceiling);
    if (reach >= Math.min(wanted, 2.6) - 0.2) return candidate;
    if (reach > bestReach) {
      bestReach = reach;
      best = candidate;
    }
  }
  return best;
}

/** A camera that doesn't move: for comparing the web scene with a Cycles render of the same view. */
export function FixedCamera({ view }: { view: { position: [number, number, number]; direction: [number, number, number]; fov: number } }) {
  useFrame(({ camera }) => {
    const [x, y, z] = view.position;
    const [dx, dy, dz] = view.direction;
    camera.position.set(x, y, z);
    camera.lookAt(x + dx, y + dy, z + dz);
    if (camera instanceof THREE.PerspectiveCamera && camera.fov !== view.fov) {
      camera.fov = view.fov;
      camera.updateProjectionMatrix();
    }
  });
  return null;
}
