import * as THREE from "three";
import { describe, expect, it } from "vitest";

import { boneKey, fitClip } from "./rig";

describe("professional player animations", () => {
  it("matches bone names from different exporters", () => {
    expect(boneKey("mixamorig:LeftUpLeg")).toBe("leftupleg");
    expect(boneKey("mixamorigLeftUpLeg")).toBe("leftupleg");
    expect(boneKey("LeftUpLeg")).toBe("leftupleg");
  });

  it("maps tracks onto our bones and keeps the hips in place", () => {
    const hips = new THREE.Bone();
    hips.name = "mixamorigHips";
    hips.position.set(0, 104, 2);
    const leg = new THREE.Bone();
    leg.name = "mixamorigLeftUpLeg";
    const bones = new Map<string, THREE.Object3D>([["hips", hips], ["leftupleg", leg]]);
    const clip = new THREE.AnimationClip("kick", 1, [
      new THREE.VectorKeyframeTrack("mixamorig:Hips.position", [0, 1], [0, 1.04, 0, 3, 0.52, 5]), // metres, moving forward
      new THREE.QuaternionKeyframeTrack("mixamorig:LeftUpLeg.quaternion", [0, 1], [0, 0, 0, 1, 0, 0, 0, 1]),
      new THREE.VectorKeyframeTrack("mixamorig:LeftUpLeg.scale", [0, 1], [1, 1, 1, 1, 1, 1]),
      new THREE.QuaternionKeyframeTrack("SomethingElse.quaternion", [0, 1], [0, 0, 0, 1, 0, 0, 0, 1]),
    ]);
    const fitted = fitClip(clip, bones, "kick")!;
    expect(fitted.tracks.map((t) => t.name)).toEqual(["mixamorigHips.position", "mixamorigLeftUpLeg.quaternion"]);
    const v = Array.from(fitted.tracks[0].values);
    expect(v[0]).toBe(0); // x stays at rest
    expect(v[3]).toBe(0);
    expect(v[5]).toBe(2); // z stays at rest
    expect(v[1]).toBeCloseTo(104); // height rescaled to the model's units
    expect(v[4]).toBeCloseTo(52); // crouch kept
  });

  it("retargets between skeletons with different rest orientations (legs stay legs)", () => {
    // Source file: the thigh bone rests rotated 180° about z (as in Mixamo FBX); our model: no rotation.
    const flip = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), Math.PI);
    const id = new THREE.Quaternion();
    const source = new Map([["leftupleg", { w: flip.clone(), pw: id.clone() }]]);
    const target = new Map([["leftupleg", { w: id.clone(), pw: id.clone() }]]);
    const leg = new THREE.Bone();
    leg.name = "mixamorigLeftUpLeg";
    // A 30° kick forward (about x) applied on top of the source's rest rotation.
    const kick = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), Math.PI / 6);
    const animated = kick.clone().multiply(flip); // world = kick · rest
    const clip = new THREE.AnimationClip("kick", 1, [
      new THREE.QuaternionKeyframeTrack("mixamorig:LeftUpLeg.quaternion", [0, 1], [...flip.toArray(), ...animated.toArray()]),
    ]);
    const fitted = fitClip(clip, new Map([["leftupleg", leg]]), "kick", { source, target })!;
    const v = fitted.tracks[0].values;
    const atRest = new THREE.Quaternion().fromArray(v, 0), kicked = new THREE.Quaternion().fromArray(v, 4);
    expect(atRest.angleTo(id)).toBeCloseTo(0); // the source's rest pose is our rest pose
    expect(kicked.angleTo(kick)).toBeCloseTo(0); // and the same 30° kick
  });

  it("an animation that starts lying down (getting up) keeps its real heights", () => {
    const hips = new THREE.Bone();
    hips.name = "mixamorigHips";
    hips.position.set(0, 104, 0);
    const clip = new THREE.AnimationClip("up", 1, [new THREE.VectorKeyframeTrack("mixamorig:Hips.position", [0, 1], [0, 21, 0, 0, 96, 0])]);
    const v = Array.from(fitClip(clip, new Map([["hips", hips]]), "getUp")!.tracks[0].values);
    expect(v[1]).toBeCloseTo(21); // still on the ground at the start
    expect(v[4]).toBeCloseTo(96);
  });
});
