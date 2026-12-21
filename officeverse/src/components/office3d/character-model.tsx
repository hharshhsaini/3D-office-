"use client";

import { useEffect, useMemo, useRef, type RefObject } from "react";
import { useFrame } from "@react-three/fiber";
import { useAnimations, useGLTF } from "@react-three/drei";
import { clone as cloneSkinned } from "three/examples/jsm/utils/SkeletonUtils.js";
import type { AnimationAction, Group, Mesh } from "three";
import type { Motion } from "./mannequin";

/**
 * A GLB character (employee avatar or the founder's own model). Loops the named clip, or the
 * first one. With `motion`, it switches between an idle clip and a walk/run clip by speed when
 * the model has them (matched by name).
 */
export function CharacterModel({ url, clip, motion }: { url: string; clip?: string | null; motion?: RefObject<Motion> }) {
  const { scene, animations } = useGLTF(url);
  // skinned meshes need a skeleton-aware clone so several people can share one file
  const model = useMemo(() => {
    const copy = cloneSkinned(scene);
    // hair and eyelash cards come as alpha-blended: cut them out instead, so they sort cleanly
    copy.traverse((o) => {
      const mesh = o as Mesh;
      if (!mesh.isMesh) return;
      // materials of their own: each person is lit by the light where they are (SeatProbe)
      mesh.material = Array.isArray(mesh.material) ? mesh.material.map((m) => m.clone()) : mesh.material.clone();
      for (const m of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
        if (m.transparent && "map" in m && m.map) {
          m.alphaTest = 0.5;
          m.transparent = false;
          m.depthWrite = true;
        }
      }
    });
    return copy;
  }, [scene]);
  const root = useRef<Group>(null);
  const { actions, names } = useAnimations(animations, root);
  const current = useRef<AnimationAction | null>(null);

  const pick = useMemo(() => {
    const find = (re: RegExp) => names.find((n) => re.test(n)) ?? null;
    const idle = (clip && names.includes(clip) ? clip : null) ?? find(/idle|stand|breath/i) ?? names[0] ?? null;
    return { idle, walk: find(/walk/i), run: find(/run|jog/i) };
  }, [names, clip]);

  const play = (name: string | null) => {
    const next = name ? actions[name] ?? null : null;
    if (!next || next === current.current) return;
    next.reset().fadeIn(0.25).play();
    current.current?.fadeOut(0.25);
    current.current = next;
  };

  useEffect(() => {
    play(pick.idle);
    return () => {
      current.current?.stop();
      current.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- restart only when the clip set changes
  }, [pick]);

  useFrame(() => {
    if (!motion?.current) return;
    const speed = motion.current.speed;
    play(speed > 2.6 && pick.run ? pick.run : speed > 0.25 && pick.walk ? pick.walk : pick.idle);
  });

  return (
    <group ref={root}>
      <primitive object={model} />
    </group>
  );
}
