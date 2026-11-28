/**
 * Team kits for any human character (e.g. downloaded from Mixamo, where the whole body is one
 * textured material). From the character's T-pose we work out which parts of the body a football
 * kit covers — shirt (torso and short sleeves), shorts, socks — and the shader repaints just those
 * in the team colours, keeping the fabric's light and shade from the original texture. Faces,
 * arms, legs, hair and boots stay as they are. Browser-only.
 */
import * as THREE from "three";

/** Kit zones as fractions of the body height (feet 0 … top of the head 1), for a T-pose. */
export const ZONES = {
  shirt: { from: 0.47, to: 0.815, halfWidth: 0.135 },
  sleeve: { from: 0.74, to: 0.86, inner: 0.12, outer: 0.225 },
  shorts: { from: 0.355, to: 0.5, halfWidth: 0.17 },
  socks: { from: 0.045, to: 0.275, halfWidth: 0.17 },
} as const;
/** Soft edge between zones (fraction of the height) so seams don't look cut out. */
const EDGE = 0.012;

const band = (v: number, from: number, to: number) => {
  const a = Math.min(1, Math.max(0, (v - from) / EDGE + 0.5));
  const b = Math.min(1, Math.max(0, (to - v) / EDGE + 0.5));
  return Math.min(a, b);
};

/** Which kit part a point of the T-posed body belongs to: weights for (shirt, shorts, socks). */
export function kitWeights(h: number, side: number): [number, number, number] {
  const s = ZONES.shirt, sl = ZONES.sleeve, sh = ZONES.shorts, so = ZONES.socks;
  const torso = band(h, s.from, s.to) * band(side, -1, s.halfWidth);
  const sleeve = band(h, sl.from, sl.to) * band(side, sl.inner, sl.outer);
  const shirt = Math.max(torso, sleeve);
  const shorts = band(h, sh.from, sh.to) * band(side, -1, sh.halfWidth) * (1 - shirt);
  const socks = band(h, so.from, so.to) * band(side, -1, so.halfWidth);
  return [shirt, shorts, socks];
}

/**
 * Adds a `kitZone` attribute (shirt, shorts, socks weights) to every mesh of a character, from its
 * bind (T-)pose. Geometry is shared by the clones of the character, so this runs once per model.
 */
export function addKitZones(root: THREE.Object3D) {
  root.updateMatrixWorld(true);
  const meshes: THREE.Mesh[] = [];
  root.traverse((o) => {
    if ((o as THREE.Mesh).isMesh) meshes.push(o as THREE.Mesh);
  });
  // Body frame from all vertices as the skeleton poses them (the T-pose): height along y,
  // side-to-side along x. Skinned vertices go through their bones — the raw geometry can be in
  // other units than the skeleton (e.g. metres vs centimetres).
  const v = new THREE.Vector3();
  const posed = (m: THREE.Mesh, i: number) => {
    const sk = m as THREE.SkinnedMesh;
    if (sk.isSkinnedMesh) return sk.getVertexPosition(i, v).applyMatrix4(m.matrixWorld);
    return v.fromBufferAttribute(m.geometry.attributes.position, i).applyMatrix4(m.matrixWorld);
  };
  for (const m of meshes) (m as THREE.SkinnedMesh).skeleton?.update();
  const box = new THREE.Box3();
  for (const m of meshes) {
    const n = m.geometry.attributes.position.count;
    for (let i = 0; i < n; i++) box.expandByPoint(posed(m, i));
  }
  const H = box.max.y - box.min.y || 1;
  const cx = (box.max.x + box.min.x) / 2;
  for (const m of meshes) {
    const geo = m.geometry;
    if (geo.getAttribute("kitZone")) continue;
    const n = geo.attributes.position.count;
    const out = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      posed(m, i);
      const w = kitWeights((v.y - box.min.y) / H, Math.abs(v.x - cx) / H);
      out.set(w, i * 3);
    }
    geo.setAttribute("kitZone", new THREE.BufferAttribute(out, 3));
  }
}

/**
 * Fabric and skin, not plastic: character materials often come glossy (made for a studio render),
 * which under stadium lights looks like a toy. Rough, non-metallic surfaces read as real cloth.
 */
export function matte<T extends THREE.Material>(m: T): T {
  const std = m as unknown as THREE.MeshStandardMaterial;
  if (std.isMeshStandardMaterial) {
    std.roughness = Math.max(std.roughness, 0.8);
    std.metalness = 0;
  }
  const phong = m as unknown as THREE.MeshPhongMaterial;
  if (phong.isMeshPhongMaterial) {
    phong.shininess = Math.min(phong.shininess, 8);
    phong.specular = new THREE.Color(0x111111);
  }
  return m;
}

export type KitColors = { shirt: string; shorts: string; socks: string };

/** A copy of the character's material that paints the kit zones in the team colours. */
export function kitMaterial(base: THREE.Material, kit: KitColors): THREE.Material {
  const m = matte(base.clone());
  const uniforms = {
    uShirt: { value: new THREE.Color(kit.shirt) },
    uShorts: { value: new THREE.Color(kit.shorts) },
    uSocks: { value: new THREE.Color(kit.socks) },
  };
  m.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nattribute vec3 kitZone;\nvarying vec3 vKitZone;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvKitZone = kitZone;");
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vKitZone;\nuniform vec3 uShirt;\nuniform vec3 uShorts;\nuniform vec3 uSocks;")
      .replace(
        "#include <map_fragment>",
        `#include <map_fragment>
        {
          // Keep the cloth's folds and seams: brightness from the original, colour from the kit.
          float lum = dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114));
          float shade = clamp(0.55 + 0.9 * (lum - 0.35), 0.35, 1.25);
          vec3 kit = uShirt * vKitZone.x + uShorts * vKitZone.y + uSocks * vKitZone.z;
          float w = clamp(vKitZone.x + vKitZone.y + vKitZone.z, 0.0, 1.0);
          diffuseColor.rgb = mix(diffuseColor.rgb, kit * shade, w);
        }`,
      );
  };
  m.customProgramCacheKey = () => "football-kit";
  return m;
}
