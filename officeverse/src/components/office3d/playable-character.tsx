"use client";

import { useEffect, useMemo, useRef, type RefObject } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import { useGLTF } from "@react-three/drei";
import * as THREE from "three";
import { clone as cloneSkinned } from "three/examples/jsm/utils/SkeletonUtils.js";
import type { CollisionWorld, SolidBox } from "@/lib/office3d/collision";
import { sphereOutOfBox } from "@/lib/office3d/collision";
import { damp, locomotionWeights, type Gait } from "@/lib/office3d/locomotion";
import { CHARACTER_LAYER } from "./character-look";

export type CharacterStatus = "loading" | "ready" | "no-animation" | "failed";

/** How the body moves this frame, from the controller. */
export type CharacterMotion = {
  /** ground speed (m/s) the body actually moved at: blocked steps don't count */
  speed: number;
  /** how fast the body is turning (rad/s; + = toward its left) */
  turnRate: number;
  /** how much further the body will turn to face where it is going (rad; + = left) */
  turnAhead: number;
};

type Clips = { idle: THREE.AnimationClip | null; walk: THREE.AnimationClip | null; run: THREE.AnimationClip | null };

function findClips(animations: THREE.AnimationClip[]): Clips {
  const find = (re: RegExp) => animations.find((c) => re.test(c.name)) ?? null;
  return { idle: find(/idle|stand|breath/i), walk: find(/walk/i), run: find(/run|jog|sprint/i) };
}

/** What the model's glTF extras say about its clips (blender/founder_anim.py measures them). */
type ClipInfo = { walkSpeed: number; runSpeed: number; passes: number[] };

function clipInfo(root: THREE.Object3D, fallback: { walk: number; run: number }): ClipInfo {
  const info: ClipInfo = { walkSpeed: fallback.walk, runSpeed: fallback.run, passes: [0.25, 0.75] };
  root.traverse((o) => {
    const d = o.userData;
    if (typeof d.walkSpeed === "number" && d.walkSpeed > 0) info.walkSpeed = d.walkSpeed;
    if (typeof d.runSpeed === "number" && d.runSpeed > 0) info.runSpeed = d.runSpeed;
    if (Array.isArray(d.walkPasses) && d.walkPasses.every((p: unknown) => typeof p === "number")) info.passes = d.walkPasses;
  });
  return info;
}

/**
 * Keeps a material as the model authored it. GLTFLoader maps glTF alpha modes to three.js as
 * BLEND = transparent, MASK = alphaTest, OPAQUE = neither: the founder's single material
 * (skin, hair, hoodie, trousers and shoes on one texture atlas) is OPAQUE, double-sided, and its
 * textures have no alpha channel, so it is drawn fully opaque, writing and testing depth. A BLEND
 * or MASK material (glasses, hair cards in another model) is left as authored.
 */
function solid(material: THREE.Material, anisotropy: number): THREE.Material {
  const m = material as THREE.MeshStandardMaterial;
  if (!m.transparent && m.alphaTest === 0) {
    m.opacity = 1;
    m.depthWrite = true;
    m.depthTest = true;
    m.alphaHash = false;
  }
  // fabric detail stays crisp on the sleeves and legs, seen edge-on
  for (const map of [m.map, m.normalMap, m.roughnessMap]) if (map) map.anisotropy = anisotropy;
  return m;
}

/** Sets a clip's clock and blend weight by hand (the mixer then only evaluates them). */
function drive(action: THREE.AnimationAction, time: number, weight: number) {
  action.time = time;
  action.setEffectiveWeight(weight);
}

type Arm = { upper: THREE.Bone; fore: THREE.Bone; hand: THREE.Bone; fix: THREE.Quaternion };
type Rig = {
  hips: THREE.Bone | null;
  spine: THREE.Bone[];
  neck: THREE.Bone | null;
  arms: Arm[];
};

function findRig(model: THREE.Object3D): Rig {
  const bone = (name: string) => {
    const o = model.getObjectByName(name);
    return o && (o as THREE.Bone).isBone ? (o as THREE.Bone) : null;
  };
  const arms: Arm[] = [];
  for (const side of ["Left", "Right"]) {
    const upper = bone(`${side}Arm`);
    const fore = bone(`${side}ForeArm`);
    const hand = bone(`${side}Hand`);
    if (upper && fore && hand) arms.push({ upper, fore, hand, fix: new THREE.Quaternion() });
  }
  return {
    hips: bone("Hips"),
    spine: [bone("Spine1"), bone("Spine2")].filter((b): b is THREE.Bone => b !== null),
    neck: bone("Neck"),
    arms,
  };
}

const UP = new THREE.Vector3(0, 1, 0);
// scratch objects for the per-frame maths (one character on screen)
const tmp = {
  q: new THREE.Quaternion(),
  p: new THREE.Quaternion(),
  turn: new THREE.Quaternion(),
  a: new THREE.Vector3(),
  b: new THREE.Vector3(),
  s: new THREE.Vector3(),
  e: new THREE.Vector3(),
  w: new THREE.Vector3(),
  push: { x: 0, y: 0, z: 0 },
  best: new THREE.Vector3(),
  point: new THREE.Vector3(),
  near: [] as SolidBox[],
};

/** Turns a bone by a rotation given in world space (its children follow). */
function rotateWorld(bone: THREE.Object3D, q: THREE.Quaternion) {
  if (!bone.parent) return;
  bone.parent.getWorldQuaternion(tmp.p);
  // local' = parent⁻¹ · q · parent · local
  tmp.q.copy(tmp.p).invert().multiply(q).multiply(tmp.p);
  bone.quaternion.premultiply(tmp.q);
  bone.updateMatrixWorld(true);
}

/**
 * How the upper arm has to swing (about the shoulder) to take the forearm, wrist and fingers out
 * of the furniture: the deepest point decides. Identity when the arm is clear.
 */
function armClearance(arm: Arm, boxes: SolidBox[], out: THREE.Quaternion): boolean {
  arm.upper.getWorldPosition(tmp.s);
  arm.fore.getWorldPosition(tmp.e);
  arm.hand.getWorldPosition(tmp.w);
  let deepest = 0;
  // elbow, mid-forearm, wrist and fingertips (the hand runs on past the wrist)
  for (let i = 0; i < 4; i++) {
    if (i === 0) tmp.point.copy(tmp.e);
    else if (i === 1) tmp.point.copy(tmp.e).add(tmp.w).multiplyScalar(0.5);
    else if (i === 2) tmp.point.copy(tmp.w);
    else tmp.point.copy(tmp.w).sub(tmp.e).setLength(0.15).add(tmp.w);
    const r = i === 3 ? 0.04 : 0.05;
    for (const box of boxes) {
      if (!sphereOutOfBox(tmp.point, r, box, tmp.push)) continue;
      const depth = Math.hypot(tmp.push.x, tmp.push.y, tmp.push.z);
      if (depth > deepest) {
        deepest = depth;
        tmp.a.copy(tmp.point).sub(tmp.s);
        tmp.b.set(tmp.point.x + tmp.push.x, tmp.point.y + tmp.push.y, tmp.point.z + tmp.push.z).sub(tmp.s);
      }
    }
  }
  if (deepest < 1e-4 || tmp.a.lengthSq() < 1e-6) {
    out.identity();
    return false;
  }
  // a little past the surface, so the next frame doesn't start touching it
  tmp.point.copy(tmp.b).sub(tmp.a).normalize();
  tmp.b.addScaledVector(tmp.point, 0.01);
  out.setFromUnitVectors(tmp.a.normalize(), tmp.b.normalize());
  return true;
}

type Layers = { lean: number; chest: number; head: number };

/**
 * Procedural layers on top of the clips (after the mixer has posed the skeleton): lean into
 * turns, turn the chest and head ahead of the hips, and keep the arms out of furniture.
 */
function applyLayers(model: THREE.Object3D, rig: Rig, collision: CollisionWorld | null, l: Layers, motion: CharacterMotion | null, speed: number, moving: number, dt: number) {
  // lean into turns (the whole body, pivoting at the feet), more the faster it goes
  const lean = THREE.MathUtils.clamp(-(motion?.turnRate ?? 0) * speed * 0.03, -0.16, 0.16);
  l.lean += (lean - l.lean) * damp(8, dt);
  model.rotation.z = l.lean;

  // the chest and head turn toward where it is going before the hips get there
  const ahead = THREE.MathUtils.clamp(motion?.turnAhead ?? 0, -Math.PI, Math.PI) * moving;
  l.chest += (THREE.MathUtils.clamp(ahead * 0.3, -0.35, 0.35) - l.chest) * damp(10, dt);
  l.head += (THREE.MathUtils.clamp(ahead * 0.6, -0.7, 0.7) - l.head) * damp(10, dt);
  model.updateWorldMatrix(true, true);
  if (Math.abs(l.chest) > 1e-3 && rig.spine.length) {
    tmp.turn.setFromAxisAngle(UP, l.chest / rig.spine.length);
    for (const bone of rig.spine) rotateWorld(bone, tmp.turn);
  }
  if (Math.abs(l.head - l.chest) > 1e-3 && rig.neck) {
    tmp.turn.setFromAxisAngle(UP, l.head - l.chest);
    rotateWorld(rig.neck, tmp.turn);
  }

  // arms: swing in about the shoulder rather than through furniture or walls
  if (!collision || !rig.arms.length) return;
  model.getWorldPosition(tmp.w);
  const near = collision.solids.near(tmp.w.x, tmp.w.z, 1.1, tmp.near);
  for (const arm of rig.arms) {
    armClearance(arm, near, tmp.turn);
    // ease in fast and out slowly, so the arm doesn't flick
    arm.fix.slerp(tmp.turn, damp(tmp.turn.w < arm.fix.w ? 24 : 7, dt));
    rotateWorld(arm.upper, arm.fix);
    // whatever the easing left inside is taken out at once: nothing shows through
    if (armClearance(arm, near, tmp.turn)) rotateWorld(arm.upper, tmp.turn);
  }
}

function writeGait(gait: RefObject<Gait>, phase: number, cycle: number, passes: number[]) {
  const g = gait.current;
  if (!g) return;
  g.phase = phase;
  g.cycle = cycle;
  g.passes = passes;
}

/**
 * The founder's own rigged GLB with motion-captured clips (blender/rig_founder.py).
 *
 * - Locomotion: Idle when standing; Walk and Run blended by ground speed on one shared step
 *   phase (the clips are lined up so the same foot passes the other at the same point). The phase
 *   advances with the distance actually travelled, at the clip's measured stride, so a planted foot
 *   stays planted at any speed. Starting puts the legs at a foot pass (feet together, as when
 *   standing); the controller brakes so a stop also ends at one (see stopDistance).
 * - On top of the clips: the body leans into turns, the chest and head turn toward where it is
 *   going before the hips do, and the arms swing in (about the shoulder) rather than through
 *   chairs, desks and walls: furniture measured from the office model, not guessed.
 */
export function PlayableCharacter({
  url,
  motion,
  gait,
  collision,
  fallbackSpeeds,
  onStatus,
}: {
  url: string;
  motion: RefObject<CharacterMotion>;
  /** written every frame: where the legs are in their step cycle (the controller plans stops with it) */
  gait: RefObject<Gait>;
  collision: CollisionWorld | null;
  /** used when the model doesn't say what speed its clips were made for */
  fallbackSpeeds: { walk: number; run: number };
  onStatus?: (status: CharacterStatus) => void;
}) {
  const { scene, animations } = useGLTF(url);
  const gl = useThree((s) => s.gl);
  const model = useMemo(() => {
    const copy = cloneSkinned(scene);
    const anisotropy = Math.min(4, gl.capabilities.getMaxAnisotropy());
    copy.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh) return;
      // this copy's own materials: the light probe sets them up for this character only, and
      // nothing done to them reaches the cached GLB
      mesh.material = Array.isArray(mesh.material) ? mesh.material.map((m) => solid(m.clone(), anisotropy)) : solid(mesh.material.clone(), anisotropy);
      // the character is always in front of the camera; skip culling against its bind-pose bounds
      mesh.frustumCulled = false;
      // its own layer: the light probe doesn't see it, the contact shadow sees only it
      mesh.layers.set(CHARACTER_LAYER);
    });
    return copy;
  }, [scene, gl]);
  const info = useMemo(() => clipInfo(scene, fallbackSpeeds), [scene, fallbackSpeeds]);
  const clips = useMemo(() => findClips(animations), [animations]);
  const rig = useMemo(() => findRig(model), [model]);
  const mixer = useMemo(() => new THREE.AnimationMixer(model), [model]);
  const actions = useMemo(() => {
    const make = (clip: THREE.AnimationClip | null) => (clip ? mixer.clipAction(clip) : null);
    return { idle: make(clips.idle), walk: make(clips.walk), run: make(clips.run) };
  }, [mixer, clips]);
  const state = useRef({ phase: 0, idleTime: 0, idle: 1, walk: 0, run: 0, lean: 0, chest: 0, head: 0 });

  useEffect(() => {
    const all = [actions.idle, actions.walk, actions.run].filter((a): a is THREE.AnimationAction => a !== null);
    for (const a of all) {
      a.play();
      a.setEffectiveTimeScale(0); // clocks are driven by hand below
      a.setEffectiveWeight(0);
    }
    onStatus?.(all.length ? "ready" : "no-animation");
    return () => {
      mixer.stopAllAction();
    };
  }, [actions, mixer, onStatus]);

  useFrame((_, rawDt) => {
    const dt = Math.min(rawDt, 0.1);
    const { idle, walk, run } = actions;
    if (!idle && !walk && !run) return;
    const b = state.current;
    const m = motion.current;
    const speed = m?.speed ?? 0;

    // ---- clip weights from ground speed; a missing clip hands its share to the nearest one there is
    const t = locomotionWeights(speed, info.walkSpeed, info.runSpeed);
    if (!run) [t.walk, t.run] = [t.walk + t.run, 0];
    if (!walk) [t.run, t.walk] = [t.run + t.walk, 0];
    if (!walk && !run) [t.idle, t.walk, t.run] = [1, 0, 0];
    if (!idle) [t.walk, t.idle] = [t.walk + t.idle, 0];
    const startingOff = b.walk + b.run < 0.04 && t.idle < 0.999;
    const k = damp(10, dt);
    b.idle += (t.idle - b.idle) * k;
    b.walk += (t.walk - b.walk) * k;
    b.run += (t.run - b.run) * k;
    const sum = b.idle + b.walk + b.run || 1;

    // ---- one step phase for Walk and Run, advanced by the distance travelled
    const walkDur = walk?.getClip().duration ?? 1;
    const runDur = run?.getClip().duration ?? 1;
    const moving = b.walk + b.run;
    const runShare = moving > 1e-3 ? b.run / moving : 0;
    const cycle = (1 - runShare) * info.walkSpeed * walkDur + runShare * info.runSpeed * runDur;
    if (startingOff) {
      // set off from standing with the feet together: the first foot pass
      b.phase = info.passes[0] ?? 0;
    }
    b.phase = (b.phase + (speed / Math.max(cycle, 0.1)) * dt) % 1;
    b.idleTime += dt;
    writeGait(gait, b.phase, cycle, info.passes);

    if (idle) drive(idle, b.idleTime % idle.getClip().duration, b.idle / sum);
    if (walk) drive(walk, b.phase * walkDur, b.walk / sum);
    if (run) drive(run, b.phase * runDur, b.run / sum);
    mixer.update(0);
    applyLayers(model, rig, collision, b, m, speed, moving, dt);
  }, -1);

  return <primitive object={model} />;
}
