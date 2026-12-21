"use client";

import { Suspense, useRef, useState } from "react";
import type { ThreeEvent } from "@react-three/fiber";
import type { Group } from "three";
import type { AvatarPlacement } from "@/lib/office3d/types";
import { SeatProbe } from "./character-look";
import { CharacterModel } from "./character-model";
import { LoadBoundary } from "./error-boundary";
import { Mannequin } from "./mannequin";
import { SceneLabel } from "./scene-label";

const DEG = Math.PI / 180;
const PLACEHOLDER_BODY = "#8b96a3";

const TODAY_TAG = {
  submitted: { text: "Report submitted", tone: "ok" },
  draft: { text: "Report in draft", tone: "warn" },
  missing: { text: "No report yet", tone: "bad" },
} as const;

/** Stand-in for an employee whose GLB doesn't exist yet (or failed to load); its label says so. */
function Placeholder({ color }: { color: string }) {
  return <Mannequin body={PLACEHOLDER_BODY} accent={color} />;
}

function Avatar({
  placement,
  selected,
  nearby,
  onSelect,
}: {
  placement: AvatarPlacement;
  selected: boolean;
  nearby: boolean;
  onSelect: (id: string) => void;
}) {
  const [hovered, setHovered] = useState(false);
  const [failed, setFailed] = useState(false);
  const person = useRef<Group>(null);
  const color = placement.label.color ?? "#5ee6c8";
  const [rx, ry, rz] = placement.rotationDeg;
  const highlighted = selected || hovered || nearby;
  const pending = !placement.modelUrl || failed;

  const handleClick = (e: ThreeEvent<MouseEvent>) => {
    e.stopPropagation();
    // a drag that orbits the camera also ends with a click; only real clicks select. With the
    // pointer locked (L) the mouse steers the camera, so its clicks don't pick people.
    if (e.delta > 6 || document.pointerLockElement) return;
    onSelect(placement.employeeId);
  };

  return (
    <group position={placement.position}>
      <group
        ref={person}
        rotation={[rx * DEG, ry * DEG, rz * DEG]}
        scale={placement.scale}
        onClick={handleClick}
        onPointerOver={(e) => {
          e.stopPropagation();
          if (document.pointerLockElement) return;
          setHovered(true);
          document.body.style.cursor = "pointer";
        }}
        onPointerOut={() => {
          setHovered(false);
          document.body.style.cursor = "";
        }}
      >
        {placement.modelUrl ? (
          <LoadBoundary resetKey={placement.modelUrl} fallback={<Placeholder color={color} />} onError={() => setFailed(true)}>
            <Suspense fallback={<Placeholder color={color} />}>
              <CharacterModel url={placement.modelUrl} clip={placement.animation} />
            </Suspense>
          </LoadBoundary>
        ) : (
          <Placeholder color={color} />
        )}
      </group>
      {/* lit by the office's own (baked) light at this spot; chest height when seated */}
      <SeatProbe target={person} height={placement.seated ? 1.0 : 1.2} />
      {/* interaction ring: shows who the founder is close enough to, or hovering */}
      <mesh position={[0, 0.015, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <ringGeometry args={[0.36, highlighted ? 0.48 : 0.41, 48]} />
        <meshBasicMaterial color={color} transparent opacity={highlighted ? 0.95 : 0.35} depthWrite={false} />
      </mesh>
      <SceneLabel
        position={[0, (placement.seated ? 1.62 : 2.08) * placement.scale, 0]}
        title={placement.label.name}
        subtitle={highlighted ? [placement.label.title, placement.label.department].filter(Boolean).join(" · ") || null : null}
        color={color}
        emphasised={highlighted}
        photoUrl={placement.label.photoUrl}
        badge={pending ? (placement.modelUrl ? "Model failed to load" : "3D model pending") : null}
        status={TODAY_TAG[placement.today]}
      />
    </group>
  );
}

export function AvatarLayer({
  avatars,
  selectedId,
  nearbyId,
  onSelect,
}: {
  avatars: AvatarPlacement[];
  selectedId: string | null;
  nearbyId: string | null;
  onSelect: (id: string) => void;
}) {
  return (
    <>
      {avatars.map((a) => (
        <Avatar key={a.employeeId} placement={a} selected={a.employeeId === selectedId} nearby={a.employeeId === nearbyId} onSelect={onSelect} />
      ))}
    </>
  );
}
