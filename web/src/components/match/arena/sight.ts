/** Where things of the pitch are in the picture of a camera, and the other way round: for fingers on a screen. */
import * as THREE from "three";

type Size = { x: number; y: number };
const POINT = new THREE.Vector3();

/** A point of the pitch in the picture (pixels from its top left corner); null when it is behind the camera. */
export function spotOf(camera: THREE.PerspectiveCamera, size: Size, x: number, y: number, z: number) {
  const p = POINT.set(x, y, z).applyMatrix4(camera.matrixWorldInverse);
  if (p.z > -camera.near) return null;
  p.applyMatrix4(camera.projectionMatrix);
  return { x: ((p.x + 1) / 2) * size.x, y: ((1 - p.y) / 2) * size.y };
}

/** The grass under a point of the picture; null when there is only the sky. */
export function grassAt(camera: THREE.PerspectiveCamera, size: Size, px: number, py: number) {
  const from = camera.position, p = POINT.set((px / size.x) * 2 - 1, 1 - (py / size.y) * 2, 0.5).unproject(camera).sub(from);
  if (p.y > -1e-3) return null;
  const k = -from.y / p.y;
  return { x: from.x + p.x * k, z: from.z + p.z * k };
}
