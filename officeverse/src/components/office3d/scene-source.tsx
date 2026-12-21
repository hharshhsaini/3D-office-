"use client";

import { Suspense, useEffect, useMemo, useRef, useState, type RefObject } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import { Grid, useGLTF } from "@react-three/drei";
import { Box3, BoxGeometry, Mesh as ThreeMesh, MeshStandardMaterial, SRGBColorSpace, TextureLoader, Vector3 } from "three";
import type { Material, Mesh, Object3D, Texture } from "three";
import type { PlanCollider } from "@/lib/office3d/types";
import { LoadBoundary } from "./error-boundary";
import { addReflection, isReflectiveFloor, ReflectionPass, useFloorMirror, type ReflectionUniforms } from "./floor-reflections";

// drei shares one Draco loader between every useGLTF: make the default the decoder served from
// public/draco (copied there by npm run office:export), so no model loads it from Google's CDN
useGLTF.setDecoderPath("/draco/");

export type SceneStatus = "loading" | "loaded" | "failed";
export type PlayerPosition = { x: number; z: number };

/**
 * Doors in office.blend. They are solid while shut: the founder walks up, the door slides or
 * swings open, and only then can they pass; it shuts again behind them. Directions follow the
 * model: the sliding cabin doors run north along their ceiling tracks; the studio and small-cabin
 * doors swing in on their hinges. The main entrance and the washroom stay shut (the layout's
 * colliders already close them).
 */
const DOORS: { name: string; slide?: [number, number, number]; swing?: number; frame?: boolean }[] = [
  { name: "Door_HrFront", slide: [0, 0, -0.96], frame: true },
  { name: "Door_FoundersFront", slide: [0, 0, -0.96], frame: true },
  { name: "Door_TechFront", slide: [0, 0, -0.96], frame: true },
  { name: "Door_ActorsFront", swing: Math.PI / 2 },
  { name: "Door_SmallcabinSouth", swing: Math.PI / 2 },
];
const OPEN_AT = 1.4; // the founder is this close: the door opens
const CLOSE_AT = 2.4; // ...and shuts once they are this far away again
const DOOR_SPEED = 1.6; // full travel in about 0.6 s
const PASSABLE = 0.85; // how far open before the doorway is free

/** A shut door as a floor-plan rectangle, and whether it is open enough to walk through. */
export type DoorBlocker = { rect: PlanCollider; isOpen: () => boolean };

type Door = {
  node: Object3D;
  base: { x: number; y: number; z: number; ry: number };
  centre: PlayerPosition;
  slide?: [number, number, number];
  swing?: number;
  frame: Object3D[];
};

const FRAME = new MeshStandardMaterial({ color: "#131517", roughness: 0.45, metalness: 0.4 });

/** Dark edges round a sliding glass leaf, so it reads as a door, not more glass wall. */
function doorFrame(node: Object3D): Object3D[] {
  const box = new Box3().setFromObject(node);
  const size = box.getSize(new Vector3());
  const centre = box.getCenter(new Vector3()).sub(node.getWorldPosition(new Vector3()));
  const bar = 0.045;
  const bars: [number, number, number, number, number, number][] = [
    // [x, y, z, width x, height y, depth z] in the door's own space
    [centre.x, centre.y, box.min.z - node.position.z + bar / 2, 0.03, size.y, bar],
    [centre.x, centre.y, box.max.z - node.position.z - bar / 2, 0.03, size.y, bar],
    [centre.x, box.min.y + bar / 2, centre.z, 0.03, bar, size.z],
    [centre.x, box.max.y - bar / 2, centre.z, 0.03, bar, size.z],
  ];
  return bars.map(([x, y, z, w, h, d]) => {
    const mesh = new ThreeMesh(new BoxGeometry(w, h, d), FRAME);
    mesh.position.set(x, y, z);
    node.add(mesh);
    return mesh;
  });
}

type Atlas = { texture: Texture; scale: number; objects: Set<string> | null };
/** The baked Cycles lighting: the building's atlas first, then any for the furnishings. */
type Lightmap = Atlas[];
type LightmapMeta = {
  image: string;
  scale: number;
  uv?: number;
  atlases?: { image: string; scale: number; objects?: string[] }[];
};

/** The baked Cycles lighting (office-lightmap.json + its images), or null if there is none. */
function useLightmap(url: string | undefined): Lightmap | null {
  const [lightmap, setLightmap] = useState<Lightmap | null>(null);
  useEffect(() => {
    if (!url) return;
    let cancelled = false;
    const loaded: Texture[] = [];
    const base = new URL(url, window.location.href);
    const loader = new TextureLoader();
    fetch(url)
      .then((r) => (r.ok ? (r.json() as Promise<LightmapMeta>) : null))
      .then(async (meta) => {
        if (!meta || cancelled) return;
        const list = meta.atlases?.length ? meta.atlases : [{ image: meta.image, scale: meta.scale }];
        const atlases = await Promise.all(
          list.map(async (a): Promise<Atlas> => {
            const texture = await loader.loadAsync(new URL(a.image, base).href);
            loaded.push(texture);
            // glTF convention (no flip), second UV set, stored as sRGB 8-bit
            texture.flipY = false;
            texture.channel = meta.uv ?? 1;
            texture.colorSpace = SRGBColorSpace;
            return { texture, scale: a.scale, objects: "objects" in a && a.objects ? new Set(a.objects) : null };
          }),
        );
        if (!cancelled) setLightmap(atlases);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
      for (const t of loaded) t.dispose();
    };
  }, [url]);
  return lightmap;
}

/** The atlas an object's light is in: the one that names it (or one of its parents), else the first. */
function atlasFor(mesh: Object3D, lightmap: Lightmap): Atlas {
  for (let o: Object3D | null = mesh; o; o = o.parent) {
    const hit = lightmap.find((a) => a.objects?.has(o!.name));
    if (hit) return hit;
  }
  return lightmap[0];
}

/** Brightness of the baked light, matched against office.blend's own Cycles renders. */
const LIGHTMAP_EXPOSURE = 0.92;

function glows(m: MeshStandardMaterial) {
  return m.emissiveIntensity > 0 && m.emissive.getHex() !== 0;
}

/**
 * Light every baked surface (meshes with the second, lightmap UV set) from the lightmap, and
 * let the floors mirror the room when reflections are on. The stored image is lighting / scale
 * and three.js multiplies it by albedo / pi, hence the intensity. Glass, film and glowing
 * materials keep their own look; materials are cloned, so meshes sharing them that need
 * neither stay as they were. One effect does both, so the two never undo each other's copies.
 */
function useSurfaceMaterials(scene: Object3D, lightmap: Lightmap | null, reflection: ReflectionUniforms | null) {
  const root = useThree((s) => s.scene);
  useEffect(() => {
    if (!lightmap && !reflection) return;
    const clones = new Map<string, Material>();
    const swapped: [Mesh, Material | Material[]][] = [];
    scene.traverse((o) => {
      const mesh = o as Mesh;
      if (!mesh.isMesh) return;
      const atlas = lightmap?.length && mesh.geometry.getAttribute("uv1") ? atlasFor(mesh, lightmap) : null;
      const bake = Boolean(atlas);
      const reflect = Boolean(reflection && isReflectiveFloor(mesh));
      if (!bake && !reflect) return;
      const list = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      const next = list.map((m) => {
        if (!(m instanceof MeshStandardMaterial) || m.transparent || glows(m)) return m;
        const key = `${m.uuid}:${atlas ? lightmap!.indexOf(atlas) : -1}:${reflect}`;
        let copy = clones.get(key) as MeshStandardMaterial | undefined;
        if (!copy) {
          copy = m.clone();
          if (atlas) {
            copy.lightMap = atlas.texture;
            copy.lightMapIntensity = Math.PI * atlas.scale * LIGHTMAP_EXPOSURE;
            // the baked light already includes the room: keep only a hint of reflections. (The
            // environment is set on the material itself: with only scene.environment, three.js
            // uses the scene's intensity and ignores the material's.)
            copy.envMap = root.environment;
            copy.envMapIntensity = 0.05;
          }
          if (reflect && reflection) addReflection(copy, reflection);
          clones.set(key, copy);
        }
        return copy;
      });
      swapped.push([mesh, mesh.material]);
      mesh.material = Array.isArray(mesh.material) ? next : next[0];
    });
    return () => {
      for (const [mesh, original] of swapped) mesh.material = original;
      for (const m of clones.values()) m.dispose();
    };
  }, [scene, lightmap, reflection, root]);
}

function OfficeGlb({
  url,
  player,
  onDoors,
  lightmapUrl,
  onLightmap,
  reflections,
}: {
  url: string;
  player?: RefObject<PlayerPosition>;
  onDoors?: (doors: DoorBlocker[]) => void;
  lightmapUrl?: string;
  onLightmap?: (baked: boolean) => void;
  reflections?: boolean;
}) {
  // the office's geometry is Draco-compressed (decoder: public/draco, see above)
  const gltf = useGLTF(url, "/draco/");
  const gl = useThree((s) => s.gl);
  const scene = useMemo(() => {
    const anisotropy = Math.min(8, gl.capabilities.getMaxAnisotropy());
    gltf.scene.traverse((o) => {
      // the office never moves: skip per-frame matrix updates for its ~200 objects (doors aside)
      o.updateMatrix();
      o.matrixAutoUpdate = false;
      // floors and walls are seen at grazing angles: keep their textures sharp into the distance
      const mesh = o as Mesh;
      if (!mesh.isMesh) return;
      for (const m of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
        const std = m as MeshStandardMaterial;
        // the colour and the surface detail (bumps, gloss) alike, or the floor's sheen blurs out before its pattern
        for (const map of [std.map, std.normalMap, std.roughnessMap, std.metalnessMap, std.aoMap, std.emissiveMap]) if (map) map.anisotropy = anisotropy;
      }
    });
    return gltf.scene;
  }, [gltf.scene, gl]);

  const lightmap = useLightmap(lightmapUrl);
  const mirror = useFloorMirror(Boolean(reflections));
  useSurfaceMaterials(scene, lightmap, mirror?.uniforms ?? null);
  useEffect(() => onLightmap?.(Boolean(lightmap)), [lightmap, onLightmap]);

  const doors = useRef<Door[]>([]);
  // 0 = shut, 1 = open, and whether each door is opening or closing
  const openness = useRef(new Map<Object3D, number>());
  const opening = useRef(new Map<Object3D, boolean>());
  useEffect(() => {
    scene.updateMatrixWorld(true);
    const found = DOORS.flatMap((d) => {
      const node = scene.getObjectByName(d.name);
      if (!node) return [];
      node.matrixAutoUpdate = true;
      node.traverse((child) => {
        child.matrixAutoUpdate = true;
      });
      const box = new Box3().setFromObject(node);
      const centre = { x: (box.min.x + box.max.x) / 2, z: (box.min.z + box.max.z) / 2 };
      // thin glass still blocks a 0.1 m band
      const half = { x: Math.max((box.max.x - box.min.x) / 2, 0.05), z: Math.max((box.max.z - box.min.z) / 2, 0.05) };
      const rect = { x0: centre.x - half.x, x1: centre.x + half.x, z0: centre.z - half.z, z1: centre.z + half.z };
      const door: Door = {
        node,
        base: { x: node.position.x, y: node.position.y, z: node.position.z, ry: node.rotation.y },
        centre,
        slide: d.slide,
        swing: d.swing,
        frame: d.frame ? doorFrame(node) : [],
      };
      return [{ door, blocker: { rect, isOpen: () => (openness.current.get(node) ?? 0) >= PASSABLE } }];
    });
    doors.current = found.map((f) => f.door);
    onDoors?.(found.map((f) => f.blocker));
    return () => {
      for (const d of doors.current) {
        d.node.position.set(d.base.x, d.base.y, d.base.z);
        d.node.rotation.set(d.node.rotation.x, d.base.ry, d.node.rotation.z);
        for (const bar of d.frame) {
          d.node.remove(bar);
          (bar as Mesh).geometry.dispose();
        }
      }
      onDoors?.([]);
    };
  }, [scene, onDoors]);

  useFrame((_, dt) => {
    const p = player?.current;
    if (!p) return;
    for (const d of doors.current) {
      const dist = Math.hypot(p.x - d.centre.x, p.z - d.centre.z);
      const wasOpening = opening.current.get(d.node) ?? false;
      const isOpening = wasOpening ? dist < CLOSE_AT : dist < OPEN_AT;
      if (isOpening !== wasOpening) opening.current.set(d.node, isOpening);
      const want = isOpening ? 1 : 0;
      const was = openness.current.get(d.node) ?? 0;
      if (want === was) continue;
      const open = was + Math.sign(want - was) * Math.min(Math.abs(want - was), dt * DOOR_SPEED);
      openness.current.set(d.node, open);
      const k = open * open * (3 - 2 * open); // ease in/out
      if (d.slide) d.node.position.set(d.base.x + d.slide[0] * k, d.base.y + d.slide[1] * k, d.base.z + d.slide[2] * k);
      if (d.swing) d.node.rotation.set(d.node.rotation.x, d.base.ry + d.swing * k, d.node.rotation.z);
    }
  });

  return (
    <>
      <primitive object={scene} />
      {mirror ? <ReflectionPass scene={scene} mirror={mirror} /> : null}
    </>
  );
}

/**
 * The office geometry: the GLB exported from blender/office.blend (blender/export_glb.py). If
 * it can't be loaded the founder sees a plain floor grid and an error in the HUD; this never
 * invents walls or furniture.
 */
export function SceneSource({
  url,
  onStatus,
  player,
  onDoors,
  lightmapUrl,
  onLightmap,
  reflections,
}: {
  url: string;
  onStatus: (s: SceneStatus) => void;
  player?: RefObject<PlayerPosition>;
  onDoors?: (doors: DoorBlocker[]) => void;
  lightmapUrl?: string;
  /** whether the office is lit by the baked lightmap (then the live lights step back) */
  onLightmap?: (baked: boolean) => void;
  /** glossy floors that mirror the room (one extra render a frame: "high" graphics only) */
  reflections?: boolean;
}) {
  return (
    <LoadBoundary
      resetKey={url}
      fallback={
        <>
          <PlaceholderFloor />
          <StatusReporter status="failed" onStatus={onStatus} />
        </>
      }
    >
      <Suspense fallback={<StatusReporter status="loading" onStatus={onStatus} />}>
        <OfficeGlb url={url} player={player} onDoors={onDoors} lightmapUrl={lightmapUrl} onLightmap={onLightmap} reflections={reflections} />
        <StatusReporter status="loaded" onStatus={onStatus} />
      </Suspense>
    </LoadBoundary>
  );
}

/** Tells the HUD what the scene loader is doing (rendered inside each loading state). */
function StatusReporter({ status, onStatus }: { status: SceneStatus; onStatus: (s: SceneStatus) => void }) {
  useEffect(() => onStatus(status), [status, onStatus]);
  return null;
}

function PlaceholderFloor() {
  // the HUD says why the office isn't there
  return (
    <Grid
      position={[6.6, 0, 9.7]}
      args={[40, 40]}
      cellSize={1}
      cellThickness={0.6}
      cellColor="#2a3139"
      sectionSize={5}
      sectionThickness={1}
      sectionColor="#3a424c"
      fadeDistance={45}
      fadeStrength={1.2}
      infiniteGrid
    />
  );
}
