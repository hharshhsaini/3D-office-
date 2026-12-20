"use client";

import { useRef, type RefObject } from "react";
import { useFrame } from "@react-three/fiber";
import type { Group } from "three";

/** Ground speed in m/s, written by whoever moves the figure (0 = standing). */
export type Motion = { speed: number };

/**
 * A simple jointed figure (about 1.8 m) used until a real GLB character exists: the founder's
 * stand-in and the "model pending" placeholder for employees. Faces +Z like a glTF character.
 * Legs and arms swing with ground speed; standing still it only breathes.
 */
export function Mannequin({ body, accent, motion }: { body: string; accent: string; motion?: RefObject<Motion> }) {
  const torso = useRef<Group>(null);
  const legL = useRef<Group>(null);
  const legR = useRef<Group>(null);
  const armL = useRef<Group>(null);
  const armR = useRef<Group>(null);
  const phase = useRef(0);
  const stride = useRef(0);

  useFrame((state, dt) => {
    const speed = motion?.current?.speed ?? 0;
    // ease the stride in and out so starting and stopping don't snap
    stride.current += (Math.min(speed / 1.9, 1.3) - stride.current) * Math.min(1, dt * 10);
    phase.current += dt * (2.2 + speed * 3.4);
    const swing = Math.sin(phase.current) * 0.6 * stride.current;
    if (legL.current) legL.current.rotation.x = swing;
    if (legR.current) legR.current.rotation.x = -swing;
    if (armL.current) armL.current.rotation.x = -swing * 0.8;
    if (armR.current) armR.current.rotation.x = swing * 0.8;
    if (torso.current) {
      const bob = stride.current > 0.05 ? Math.abs(Math.sin(phase.current)) * 0.035 * stride.current : Math.sin(state.clock.elapsedTime * 1.7) * 0.006;
      torso.current.position.y = bob;
    }
  });

  return (
    <group>
      <group ref={torso}>
        {/* torso + hips */}
        <mesh position={[0, 1.24, 0]}>
          <capsuleGeometry args={[0.16, 0.34, 6, 16]} />
          <meshStandardMaterial color={body} roughness={0.55} />
        </mesh>
        <mesh position={[0, 1.33, 0.02]}>
          <cylinderGeometry args={[0.165, 0.165, 0.16, 20, 1, true]} />
          <meshStandardMaterial color={accent} roughness={0.45} />
        </mesh>
        {/* head with a visor so the facing direction reads from any angle */}
        <mesh position={[0, 1.67, 0]}>
          <sphereGeometry args={[0.12, 24, 16]} />
          <meshStandardMaterial color={body} roughness={0.5} />
        </mesh>
        <mesh position={[0, 1.685, 0.085]}>
          <boxGeometry args={[0.15, 0.05, 0.06]} />
          <meshStandardMaterial color={accent} emissive={accent} emissiveIntensity={0.6} roughness={0.3} />
        </mesh>
        <group ref={armL} position={[-0.22, 1.47, 0]}>
          <mesh position={[0, -0.28, 0]}>
            <capsuleGeometry args={[0.052, 0.46, 4, 10]} />
            <meshStandardMaterial color={body} roughness={0.55} />
          </mesh>
        </group>
        <group ref={armR} position={[0.22, 1.47, 0]}>
          <mesh position={[0, -0.28, 0]}>
            <capsuleGeometry args={[0.052, 0.46, 4, 10]} />
            <meshStandardMaterial color={body} roughness={0.55} />
          </mesh>
        </group>
      </group>
      <group ref={legL} position={[-0.085, 0.92, 0]}>
        <mesh position={[0, -0.44, 0]}>
          <capsuleGeometry args={[0.07, 0.74, 4, 10]} />
          <meshStandardMaterial color="#2a3139" roughness={0.7} />
        </mesh>
      </group>
      <group ref={legR} position={[0.085, 0.92, 0]}>
        <mesh position={[0, -0.44, 0]}>
          <capsuleGeometry args={[0.07, 0.74, 4, 10]} />
          <meshStandardMaterial color="#2a3139" roughness={0.7} />
        </mesh>
      </group>
    </group>
  );
}
