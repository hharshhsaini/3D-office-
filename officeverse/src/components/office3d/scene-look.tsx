"use client";

import { useEffect, useMemo } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import { Environment } from "@react-three/drei";
import { Bloom, EffectComposer, N8AO, ToneMapping } from "@react-three/postprocessing";
import { ToneMappingMode } from "postprocessing";
import { AgXToneMapping, NeutralToneMapping, PMREMGenerator } from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";

/**
 * Image-based light for the office: three.js's procedural room (no download), so glass, marble,
 * monitors and metal pick up soft reflections and the shadowed sides aren't flat.
 */
export function OfficeEnvironment({ intensity = 0.35 }: { intensity?: number }) {
  const gl = useThree((s) => s.gl);
  const { generator, map } = useMemo(() => {
    const pmrem = new PMREMGenerator(gl);
    return { generator: pmrem, map: pmrem.fromScene(new RoomEnvironment(), 0.04).texture };
  }, [gl]);
  useEffect(
    () => () => {
      map.dispose();
      generator.dispose();
    },
    [map, generator],
  );
  return <Environment map={map} environmentIntensity={intensity} />;
}

/**
 * Post-processing for "high" graphics: ambient occlusion where things meet (desk legs, chairs,
 * corners), a soft glow on the LED strips and pendants, and tone mapping (the composer turns the
 * renderer's own tone mapping off, so it has to be the last effect). With the baked Cycles light
 * it uses AgX, the view transform office.blend renders with, so highlights roll off the same way;
 * otherwise Khronos PBR Neutral, which keeps the brand colours under the simpler live lights.
 * 4x MSAA replaces the canvas antialiasing.
 */
export function OfficeEffects({ baked }: { baked: boolean }) {
  return (
    <EffectComposer multisampling={4}>
      <N8AO aoRadius={0.6} distanceFalloff={0.6} intensity={baked ? 2 : 3} quality="medium" halfRes />
      <Bloom mipmapBlur luminanceThreshold={baked ? 1.6 : 0.92} luminanceSmoothing={0.1} intensity={0.35} />
      <ToneMapping mode={baked ? ToneMappingMode.AGX : ToneMappingMode.NEUTRAL} />
    </EffectComposer>
  );
}

/**
 * Without post-processing ("fast" graphics) the renderer tone-maps, with the same curve the
 * effects would use. Only mounted while the effects are off (they manage tone mapping
 * themselves).
 */
export function RendererToneMapping({ baked }: { baked: boolean }) {
  useFrame(({ gl }) => {
    const mode = baked ? AgXToneMapping : NeutralToneMapping;
    if (gl.toneMapping !== mode) gl.toneMapping = mode;
  });
  return null;
}
