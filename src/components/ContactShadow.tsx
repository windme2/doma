"use client";

import { forwardRef, useEffect, useImperativeHandle, useMemo, useRef } from "react";
import * as THREE from "three";
import { useFrame, useThree } from "@react-three/fiber";
import { HorizontalBlurShader } from "three/examples/jsm/shaders/HorizontalBlurShader.js";
import { VerticalBlurShader } from "three/examples/jsm/shaders/VerticalBlurShader.js";

type Props = {
  position?: [number, number, number];
  scale?: number;
  far?: number;
  blur?: number;
  resolution?: number;
  color?: string;
};

/**
 * drei's ContactShadows, with one fix. drei blurs the shadow by drawing a quad
 * that sits at the world origin, seen through the shadow camera, which is
 * wherever the shadow group is. Inside a group that moves and scales (our
 * product rig), that camera no longer looks at the quad straight on, so every
 * blur pass shifts and shrinks the shadow until it slides off the edge of the
 * plane (a grey wedge in a corner of the screen, and no shadow under the
 * product). Here the blur passes use their own fixed camera, so the shadow
 * follows the product wherever the rig puts it.
 *
 * Same structure as drei's: group > [plane mesh, shadow camera], so the rig can
 * still fade the plane through `children[0]`.
 */
const ContactShadow = forwardRef<THREE.Group, Props>(function ContactShadow(
  { position, scale = 10, far = 10, blur = 1, resolution = 512, color = "#000000" },
  fref,
) {
  const ref = useRef<THREE.Group>(null!);
  const shadowCamera = useRef<THREE.OrthographicCamera>(null!);
  const scene = useThree((s) => s.scene);
  const gl = useThree((s) => s.gl);
  const size = scale;

  const res = useMemo(() => {
    const target = new THREE.WebGLRenderTarget(resolution, resolution);
    const targetBlur = new THREE.WebGLRenderTarget(resolution, resolution);
    target.texture.generateMipmaps = targetBlur.texture.generateMipmaps = false;

    const plane = new THREE.PlaneGeometry(size, size).rotateX(Math.PI / 2);
    const blurQuad = new THREE.Mesh(plane);
    // looks up at the quad from just below it, framing it exactly
    const blurCamera = new THREE.OrthographicCamera(-size / 2, size / 2, size / 2, -size / 2, 0, 2);
    blurCamera.position.set(0, -1, 0);
    blurCamera.rotation.x = Math.PI / 2;
    blurCamera.updateMatrixWorld();

    const depth = new THREE.MeshDepthMaterial();
    depth.depthTest = depth.depthWrite = false;
    depth.onBeforeCompile = (shader) => {
      shader.uniforms.ucolor = { value: new THREE.Color(color) };
      shader.fragmentShader = shader.fragmentShader
        .replace("void main() {", "uniform vec3 ucolor;\nvoid main() {")
        .replace(
          "vec4( vec3( 1.0 - fragCoordZ ), opacity );",
          "vec4( ucolor * fragCoordZ * 2.0, ( 1.0 - fragCoordZ ) * 1.0 );",
        );
    };

    const hBlur = new THREE.ShaderMaterial(HorizontalBlurShader);
    const vBlur = new THREE.ShaderMaterial(VerticalBlurShader);
    hBlur.depthTest = vBlur.depthTest = false;
    return { target, targetBlur, plane, blurQuad, blurCamera, depth, hBlur, vBlur };
  }, [resolution, size, color]);

  useEffect(
    () => () => {
      res.target.dispose();
      res.targetBlur.dispose();
      res.plane.dispose();
      res.depth.dispose();
      res.hBlur.dispose();
      res.vBlur.dispose();
    },
    [res],
  );

  const blurPass = (amount: number) => {
    const { blurQuad, blurCamera, hBlur, vBlur, target, targetBlur } = res;
    blurQuad.material = hBlur;
    hBlur.uniforms.tDiffuse.value = target.texture;
    hBlur.uniforms.h.value = amount / 256;
    gl.setRenderTarget(targetBlur);
    gl.render(blurQuad, blurCamera);
    blurQuad.material = vBlur;
    vBlur.uniforms.tDiffuse.value = targetBlur.texture;
    vBlur.uniforms.v.value = amount / 256;
    gl.setRenderTarget(target);
    gl.render(blurQuad, blurCamera);
  };

  useFrame(() => {
    const group = ref.current;
    const cam = shadowCamera.current;
    if (!group || !cam) return;
    const background = scene.background;
    const override = scene.overrideMaterial;
    group.visible = false;
    scene.background = null;
    scene.overrideMaterial = res.depth;
    gl.setRenderTarget(res.target);
    gl.render(scene, cam);
    blurPass(blur);
    blurPass(blur * 0.4);
    gl.setRenderTarget(null);
    group.visible = true;
    scene.overrideMaterial = override;
    scene.background = background;
  });

  useImperativeHandle(fref, () => ref.current, []);

  return (
    <group rotation-x={Math.PI / 2} position={position} ref={ref}>
      <mesh geometry={res.plane} scale={[1, -1, 1]} rotation={[-Math.PI / 2, 0, 0]}>
        <meshBasicMaterial transparent map={res.target.texture} depthWrite={false} />
      </mesh>
      <orthographicCamera ref={shadowCamera} args={[-size / 2, size / 2, size / 2, -size / 2, 0, far]} />
    </group>
  );
});

export default ContactShadow;
