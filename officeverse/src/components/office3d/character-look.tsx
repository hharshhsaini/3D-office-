"use client";

import { useEffect, useMemo, useRef, type RefObject } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import * as THREE from "three";
import { FullScreenQuad } from "three/examples/jsm/postprocessing/Pass.js";
import { HorizontalBlurShader } from "three/examples/jsm/shaders/HorizontalBlurShader.js";
import { VerticalBlurShader } from "three/examples/jsm/shaders/VerticalBlurShader.js";

/**
 * The founder's meshes live on their own layer: the main camera sees it, the light probe doesn't
 * (so the character doesn't light itself with its own black hoodie), and the contact shadow sees
 * nothing else (so desks and chairs, whose shadows are already baked, don't get a second one).
 */
export const CHARACTER_LAYER = 2;

/**
 * Lights the founder with the office itself. The office's light is baked (Cycles), and the
 * character moves through it, so a small cube camera at chest height renders what is around it
 * (lit walls, ceiling panels, windows, the floor) a few times a second as it moves, and the
 * character's materials reflect that: brighter by the windows, dimmer in a corridor, warm
 * against the wood. The capture is linear HDR, before tone mapping, like the rest of the frame.
 */
export function CharacterProbe({ target, intensity = 1 }: { target: RefObject<THREE.Object3D | null>; intensity?: number }) {
  const gl = useThree((s) => s.gl);
  const scene = useThree((s) => s.scene);
  const probe = useMemo(() => {
    const cube = new THREE.WebGLCubeRenderTarget(64, { type: THREE.HalfFloatType });
    return { cube, camera: new THREE.CubeCamera(0.12, 60, cube), pmrem: new THREE.PMREMGenerator(gl) };
  }, [gl]);
  const state = useRef<{ env: THREE.WebGLRenderTarget | null; at: number; x: number; z: number }>({ env: null, at: -1, x: 0, z: 0 });
  const where = useMemo(() => new THREE.Vector3(), []);

  useEffect(() => {
    const s = state.current;
    return () => {
      probe.cube.dispose();
      probe.pmrem.dispose();
      s.env?.dispose();
      s.env = null;
    };
  }, [probe]);

  useFrame(({ clock }) => {
    const o = target.current;
    if (!o) return;
    o.getWorldPosition(where);
    capture(state.current, probe, gl, scene, o, where, clock.elapsedTime, intensity);
  }, -1);
  return null;
}

type Probe = { cube: THREE.WebGLCubeRenderTarget; camera: THREE.CubeCamera; pmrem: THREE.PMREMGenerator };

function capture(
  s: { env: THREE.WebGLRenderTarget | null; at: number; x: number; z: number },
  probe: Probe,
  gl: THREE.WebGLRenderer,
  scene: THREE.Scene,
  character: THREE.Object3D,
  at: THREE.Vector3,
  now: number,
  intensity: number,
) {
  // a few times a second while moving, and once in a while standing still (doors open, people move)
  const moved = Math.hypot(at.x - s.x, at.z - s.z);
  if (s.env && moved < 0.25 && now - s.at < 1.5) return;
  if (s.env && now - s.at < 0.2) return;
  s.at = now;
  s.x = at.x;
  s.z = at.z;
  probe.camera.position.set(at.x, 1.15, at.z);
  probe.camera.update(gl, scene);
  s.env = probe.pmrem.fromCubemap(probe.cube.texture, s.env);
  const env = s.env.texture;
  character.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh || mesh.userData.ground) return;
    for (const m of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
      const std = m as THREE.MeshStandardMaterial;
      if (!std.isMeshStandardMaterial) continue;
      if (std.envMap !== env) {
        std.envMap = env;
        std.needsUpdate = true;
      }
      std.envMapIntensity = intensity;
    }
  });
}

/**
 * A soft shadow on the floor from the character alone, drawn every frame from its real
 * silhouette (feet lifting, arms swinging): an orthographic camera under the floor looks up at
 * the character's layer only, its depth fades the shadow with height, and two blur passes
 * soften it. Lives inside the character's group, so it follows it.
 */
export function CharacterShadow({ size = 2.4, resolution = 256, darkness = 0.95, blur = 3.2, reach = 1.5 }: { size?: number; resolution?: number; darkness?: number; blur?: number; reach?: number }) {
  const gl = useThree((s) => s.gl);
  const scene = useThree((s) => s.scene);
  const plane = useRef<THREE.Mesh>(null);
  const parts = useMemo(() => {
    const target = new THREE.WebGLRenderTarget(resolution, resolution);
    const blurred = new THREE.WebGLRenderTarget(resolution, resolution);
    target.texture.generateMipmaps = blurred.texture.generateMipmaps = false;
    // under the floor looking up, the character's layer only
    const camera = new THREE.OrthographicCamera(-size / 2, size / 2, size / 2, -size / 2, 0, reach);
    camera.layers.set(CHARACTER_LAYER);
    camera.rotation.x = Math.PI / 2;
    // the part of the body nearest the floor decides how dark a spot is (the feet, not the head above them)
    const depth = new THREE.MeshDepthMaterial();
    depth.onBeforeCompile = (shader) => {
      shader.uniforms.darkness = { value: darkness };
      shader.fragmentShader = `uniform float darkness;\n${shader.fragmentShader.replace(
        "gl_FragColor = vec4( vec3( 1.0 - fragCoordZ ), opacity );",
        // dark where the feet touch the floor, a soft shade under the body, nothing from the head
        "float lift = 1.0 - fragCoordZ; gl_FragColor = vec4( vec3( 0.0 ), ( 0.55 * pow( lift, 4.0 ) + 0.22 * pow( lift, 1.5 ) ) * darkness );",
      )}`;
    };
    const horizontal = new THREE.ShaderMaterial(HorizontalBlurShader);
    const vertical = new THREE.ShaderMaterial(VerticalBlurShader);
    horizontal.depthTest = vertical.depthTest = false;
    const quad = new FullScreenQuad(horizontal);
    const material = new THREE.MeshBasicMaterial({ map: target.texture, transparent: true, depthWrite: false, toneMapped: false });
    // the camera's image runs along +z, the floor plane's texture along -z: flip it to match
    target.texture.repeat.set(1, -1);
    target.texture.offset.set(0, 1);
    return { target, blurred, camera, depth, horizontal, vertical, quad, material };
  }, [size, resolution, darkness, reach]);

  useEffect(
    () => () => {
      parts.target.dispose();
      parts.blurred.dispose();
      parts.depth.dispose();
      parts.horizontal.dispose();
      parts.vertical.dispose();
      parts.quad.dispose();
      parts.material.dispose();
    },
    [parts],
  );

  useEffect(() => {
    // on the character's layer: the light probe doesn't see the shadow either
    plane.current?.layers.set(CHARACTER_LAYER);
  }, []);

  useFrame(() => {
    if (plane.current) drawShadow(parts, plane.current, gl, scene, blur / resolution);
  }, -1);

  return (
    <group>
      <primitive object={parts.camera} />
      <mesh ref={plane} position={[0, 0.004, 0]} rotation={[-Math.PI / 2, 0, 0]} userData={{ ground: true }} renderOrder={1} material={parts.material}>
        <planeGeometry args={[size, size]} />
      </mesh>
    </group>
  );
}

type ShadowParts = {
  target: THREE.WebGLRenderTarget;
  blurred: THREE.WebGLRenderTarget;
  camera: THREE.OrthographicCamera;
  depth: THREE.MeshDepthMaterial;
  horizontal: THREE.ShaderMaterial;
  vertical: THREE.ShaderMaterial;
  quad: FullScreenQuad;
};

const clear = new THREE.Color();

function drawShadow(p: ShadowParts, plane: THREE.Mesh, gl: THREE.WebGLRenderer, scene: THREE.Scene, step: number) {
  const background = scene.background;
  const override = scene.overrideMaterial;
  const previous = gl.getRenderTarget();
  const alpha = gl.getClearAlpha();
  gl.getClearColor(clear);
  plane.visible = false;
  scene.background = null;
  scene.overrideMaterial = p.depth;
  gl.setClearColor(0x000000, 0);
  gl.setRenderTarget(p.target);
  gl.clear();
  gl.render(scene, p.camera);
  scene.overrideMaterial = override;
  scene.background = background;
  // blur across, then down (twice over for a softer edge)
  for (let i = 0; i < 2; i++) {
    p.horizontal.uniforms.tDiffuse.value = p.target.texture;
    p.horizontal.uniforms.h.value = step;
    p.quad.material = p.horizontal;
    gl.setRenderTarget(p.blurred);
    p.quad.render(gl);
    p.vertical.uniforms.tDiffuse.value = p.blurred.texture;
    p.vertical.uniforms.v.value = step;
    p.quad.material = p.vertical;
    gl.setRenderTarget(p.target);
    p.quad.render(gl);
  }
  gl.setRenderTarget(previous);
  gl.setClearColor(clear, alpha);
  plane.visible = true;
}
