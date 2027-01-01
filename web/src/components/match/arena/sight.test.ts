import * as THREE from "three";
import { describe, expect, it } from "vitest";

import { grassAt, spotOf } from "./sight";

describe("where things are in the picture", () => {
  const size = { x: 800, y: 400 }, camera = new THREE.PerspectiveCamera(30, 2, 0.3, 500);
  const look = (from: [number, number, number], at: [number, number, number]) => {
    camera.position.set(...from);
    camera.lookAt(...at);
    camera.updateMatrixWorld();
  };

  it("finds the same place on the grass again, whichever way the camera looks", () => {
    look([10, 22, 48], [4, 0, 2]);
    const middle = spotOf(camera, size, 4, 0, 2)!;
    expect(middle.x).toBeCloseTo(400);
    expect(middle.y).toBeCloseTo(200);
    for (const [x, z] of [[4, 2], [-6, 10], [12, -14]]) {
      const s = spotOf(camera, size, x, 0, z)!, g = grassAt(camera, size, s.x, s.y)!;
      expect(g.x).toBeCloseTo(x, 4);
      expect(g.z).toBeCloseTo(z, 4);
    }
    // To the right on the pitch is to the right in the picture, nearer is lower, and a head is above its feet.
    expect(spotOf(camera, size, 9, 0, 2)!.x).toBeGreaterThan(middle.x);
    expect(spotOf(camera, size, 4, 0, 9)!.y).toBeGreaterThan(middle.y);
    expect(spotOf(camera, size, 4, 1.8, 2)!.y).toBeLessThan(middle.y);
  });

  it("knows what is behind the camera, and where there is only the sky", () => {
    look([30, 3, 0], [52, 1, 0]); // behind the man who takes a penalty
    expect(spotOf(camera, size, 10, 0, 0)).toBeNull();
    expect(grassAt(camera, size, 400, 5)).toBeNull();
    expect(grassAt(camera, size, 400, 390)!.x).toBeGreaterThan(30);
    expect(spotOf(camera, size, 52, 1, 3)!.x).toBeGreaterThan(400); // right of the goal is towards the viewer of the other camera
  });
});
