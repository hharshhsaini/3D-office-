"use client";

import { useEffect, useMemo } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import {
  HalfFloatType,
  LinearFilter,
  LinearMipmapLinearFilter,
  Matrix4,
  MeshStandardMaterial,
  PerspectiveCamera,
  Plane,
  Vector3,
  Vector4,
  WebGLRenderTarget,
} from "three";
import type { Camera, Mesh, Object3D, Scene, Texture, WebGLProgramParametersWithUniforms, WebGLRenderer } from "three";

/** The office's floors (all at y = 0): they get the reflection. */
const FLOOR = /^(Floor_|Reception_Floor|Eating_Floor)/;
/** Reflection buffer size relative to the canvas: it is blurred anyway. */
const RESOLUTION = 0.5;
/** How strongly each finish mirrors the room, before Fresnel (stronger at grazing angles). */
const STRENGTH = 0.55;

/** Whether a mesh is one of the office floors that mirror the room. */
export const isReflectiveFloor = (o: Object3D) => (o as Mesh).isMesh && FLOOR.test(o.name);

export type ReflectionUniforms = {
  textureMatrix: { value: Matrix4 };
  reflection: { value: Texture };
  levels: { value: number };
};

/**
 * Glossy floors, like the Cycles renders of office.blend: the room is drawn once more per frame,
 * mirrored in the floor plane, into a small buffer; each floor material adds it with a Fresnel
 * falloff and a blur that follows its roughness (a polished tile reflects sharper than the
 * wooden planks). One extra render for all floors, so it is part of the "high" graphics only.
 * The three.js side lives in this class; React only creates it and calls it each frame.
 */
export class FloorMirror {
  readonly target = new WebGLRenderTarget(1, 1, { type: HalfFloatType, minFilter: LinearMipmapLinearFilter, magFilter: LinearFilter });
  readonly uniforms: ReflectionUniforms = { textureMatrix: { value: new Matrix4() }, reflection: { value: this.target.texture }, levels: { value: 1 } };
  private readonly camera = new PerspectiveCamera();
  private readonly plane = new Plane();
  private readonly normal = new Vector3(0, 1, 0);
  private readonly point = new Vector3(0, 0, 0);
  private readonly eye = new Vector3();
  private readonly look = new Vector3();
  private readonly aim = new Vector3();
  private readonly view = new Vector3();
  private readonly rotation = new Matrix4();
  private readonly clip = new Vector4();
  private readonly q = new Vector4();
  private floors: Mesh[] = [];

  constructor() {
    this.target.texture.generateMipmaps = true;
  }

  setScene(scene: Object3D) {
    const list: Mesh[] = [];
    scene.traverse((o) => {
      if (isReflectiveFloor(o)) list.push(o as Mesh);
    });
    this.floors = list;
  }

  setSize(width: number, height: number) {
    this.target.setSize(Math.max(1, Math.round(width * RESOLUTION)), Math.max(1, Math.round(height * RESOLUTION)));
    this.uniforms.levels.value = Math.log2(Math.max(this.target.width, this.target.height));
  }

  /** Draw the room as the floor sees it (as three.js's Reflector does, for the plane y = 0). */
  render(gl: WebGLRenderer, scene: Scene, camera: Camera) {
    if (!this.floors.length) return;
    this.eye.setFromMatrixPosition(camera.matrixWorld);
    if (this.eye.y <= this.point.y) return; // below the floor: nothing to mirror

    this.rotation.extractRotation(camera.matrixWorld);
    this.look.set(0, 0, -1).applyMatrix4(this.rotation).add(this.eye);
    this.aim.copy(this.point).sub(this.look).reflect(this.normal).negate().add(this.point);
    this.view.copy(this.point).sub(this.eye).reflect(this.normal).negate().add(this.point);
    const v = this.camera;
    v.position.copy(this.view);
    v.up.set(0, 1, 0).applyMatrix4(this.rotation).reflect(this.normal);
    v.lookAt(this.aim);
    v.updateMatrixWorld();
    v.projectionMatrix.copy(camera.projectionMatrix);

    // projective lookup for the floor shaders
    this.uniforms.textureMatrix.value.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1);
    this.uniforms.textureMatrix.value.multiply(v.projectionMatrix).multiply(v.matrixWorldInverse);

    // oblique near plane: nothing below the floor ends up in the reflection
    this.plane.setFromNormalAndCoplanarPoint(this.normal, this.point).applyMatrix4(v.matrixWorldInverse);
    this.clip.set(this.plane.normal.x, this.plane.normal.y, this.plane.normal.z, this.plane.constant);
    const p = v.projectionMatrix.elements;
    this.q.set((Math.sign(this.clip.x) + p[8]) / p[0], (Math.sign(this.clip.y) + p[9]) / p[5], -1, (1 + p[10]) / p[14]);
    this.clip.multiplyScalar(2 / this.clip.dot(this.q));
    p[2] = this.clip.x;
    p[6] = this.clip.y;
    p[10] = this.clip.z + 1;
    p[14] = this.clip.w;

    for (const f of this.floors) f.visible = false;
    const previous = gl.getRenderTarget();
    gl.setRenderTarget(this.target);
    gl.clear();
    gl.render(scene, v);
    gl.setRenderTarget(previous);
    for (const f of this.floors) f.visible = true;
  }

  dispose() {
    this.target.dispose();
  }
}

/** One mirror while reflections are on, else null. */
export function useFloorMirror(enabled: boolean): FloorMirror | null {
  const mirror = useMemo(() => (enabled ? new FloorMirror() : null), [enabled]);
  useEffect(() => () => mirror?.dispose(), [mirror]);
  return mirror;
}

/** Keeps the mirror sized to the canvas and redraws it every frame. */
export function ReflectionPass({ scene, mirror }: { scene: Object3D; mirror: FloorMirror }) {
  const size = useThree((s) => s.size);
  const dpr = useThree((s) => s.viewport.dpr);
  useEffect(() => mirror.setScene(scene), [mirror, scene]);
  useEffect(() => mirror.setSize(size.width * dpr, size.height * dpr), [mirror, size, dpr]);
  // after the camera has moved (priority 0) and before the composer draws the frame (priority 1)
  useFrame(({ gl, scene: root, camera }) => mirror.render(gl, root, camera), 0.5);
  return null;
}

/** Makes a (cloned) floor material add the mirrored room on top of its own shading. */
export function addReflection(material: MeshStandardMaterial, shared: ReflectionUniforms) {
  material.onBeforeCompile = (shader: WebGLProgramParametersWithUniforms) => {
    shader.uniforms.reflTextureMatrix = shared.textureMatrix;
    shader.uniforms.reflMap = shared.reflection;
    shader.uniforms.reflLevels = shared.levels;
    shader.uniforms.reflStrength = { value: STRENGTH };
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nuniform mat4 reflTextureMatrix;\nvarying vec4 vReflUv;")
      .replace("#include <project_vertex>", "#include <project_vertex>\nvReflUv = reflTextureMatrix * modelMatrix * vec4(transformed, 1.0);");
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        "#include <common>\nuniform sampler2D reflMap;\nuniform float reflLevels;\nuniform float reflStrength;\nvarying vec4 vReflUv;",
      )
      .replace(
        "#include <opaque_fragment>",
        `{
          // rougher finishes read a blurrier mip of the mirrored room; Schlick Fresnel for a dielectric
          vec2 reflUv = vReflUv.xy / vReflUv.w;
          float lod = clamp(roughnessFactor * roughnessFactor * reflLevels * 0.9, 0.0, reflLevels - 1.0);
          vec3 mirrored = textureLod(reflMap, reflUv, lod).rgb;
          float nv = saturate(dot(normal, normalize(vViewPosition)));
          float fresnel = 0.04 + 0.96 * pow(1.0 - nv, 5.0);
          float gloss = 1.0 - roughnessFactor * 0.6;
          outgoingLight = mix(outgoingLight, mirrored, saturate(fresnel * gloss * reflStrength * 2.0));
        }
        #include <opaque_fragment>`,
      );
  };
  material.customProgramCacheKey = () => "floor-reflection";
  material.needsUpdate = true;
}
