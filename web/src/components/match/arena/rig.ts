/**
 * Optional professional player models for the 3D match. If `/models/players/manifest.json` exists,
 * the match draws every player with that rigged model (glTF/GLB, Mixamo-style skeleton) and its
 * animations; otherwise the built-in players are used. See docs/3D-PLAYERS.md.
 *
 * manifest.json:
 *   {
 *     "model": "player.glb",                       // rigged character (GLB/glTF)
 *     "kitMaterial": "Body",                        // material name (part) recoloured with the team kit
 *     "clips": { "idle": "idle", "run": "run" },    // animations inside the model file, by name
 *     "files": { "kick": "kick.fbx" },              // extra animation files (Mixamo FBX "without skin" or GLB)
 *     "diveTo": "right"                             // which way the dive animation goes
 *   }
 * Roles: idle, walk, run, kick, tackle, dive, celebrate. Any of them may be missing.
 * Browser-only.
 */
import * as THREE from "three";

export type Role = "idle" | "walk" | "run" | "kick" | "tackle" | "dive" | "celebrate";
const ROLES: Role[] = ["idle", "walk", "run", "kick", "tackle", "dive", "celebrate"];

type Manifest = {
  model: string;
  kitMaterial?: string;
  clips?: Partial<Record<Role, string>>;
  files?: Partial<Record<Role, string>>;
  diveTo?: "left" | "right";
};

export type Rig = {
  scene: THREE.Object3D;
  clips: Partial<Record<Role, THREE.AnimationClip>>;
  /** Model units → metres-ish so the player is the same height as the built-in ones. */
  scale: number;
  kitMaterial: string | null;
  diveTo: "left" | "right";
  clone: (o: THREE.Object3D) => THREE.Object3D;
};

export const RIG_DIR = "/models/players/";

/** "mixamorig:LeftUpLeg" / "mixamorigLeftUpLeg" / "LeftUpLeg" → "leftupleg" (so clips from other files fit). */
export const boneKey = (name: string) => name.replace(/^.*mixamorig[^a-z0-9]*/i, "").replace(/[^a-z0-9]/gi, "").toLowerCase();

/**
 * Makes a clip play on our model: track names mapped onto our bones, scale tracks dropped and the
 * hips kept in place (the director moves the players; animations must not walk off on their own).
 */
export function fitClip(clip: THREE.AnimationClip, bones: Map<string, THREE.Object3D>, name: string): THREE.AnimationClip | null {
  const tracks: THREE.KeyframeTrack[] = [];
  for (const t of clip.tracks) {
    const dot = t.name.lastIndexOf(".");
    const node = t.name.slice(0, dot), prop = t.name.slice(dot + 1);
    const key = boneKey(node);
    const bone = bones.get(key);
    if (!bone || prop === "scale") continue;
    if (prop === "position" && key !== "hips") continue;
    const track = t.clone();
    track.name = `${bone.name}.${prop}`;
    if (prop === "position") {
      // In place: keep the rest x/z; scale the height to our model (units may differ between files).
      const v = track.values;
      const ratio = v[1] ? bone.position.y / v[1] : 1;
      for (let i = 0; i < v.length; i += 3) {
        v[i] = bone.position.x;
        v[i + 1] *= ratio;
        v[i + 2] = bone.position.z;
      }
    }
    tracks.push(track);
  }
  return tracks.length ? new THREE.AnimationClip(name, clip.duration, tracks) : null;
}

let pending: Promise<Rig | null> | null = null;

/** Loads the professional player model once per page (null when none is installed). */
export function loadRig(): Promise<Rig | null> {
  pending ??= load().catch((e) => {
    console.warn("3D player model could not be loaded; using the built-in players.", e);
    return null;
  });
  return pending;
}

async function load(): Promise<Rig | null> {
  const res = await fetch(`${RIG_DIR}manifest.json`);
  if (!res.ok) return null;
  const m = (await res.json()) as Manifest;
  const [{ GLTFLoader }, { clone }] = await Promise.all([
    import("three/examples/jsm/loaders/GLTFLoader.js"),
    import("three/examples/jsm/utils/SkeletonUtils.js"),
  ]);
  const gltf = await new GLTFLoader().loadAsync(RIG_DIR + m.model);
  const scene = gltf.scene;

  const bones = new Map<string, THREE.Object3D>();
  scene.traverse((o) => {
    if ((o as THREE.Bone).isBone) bones.set(boneKey(o.name), o);
  });

  const clips: Rig["clips"] = {};
  for (const role of ROLES) {
    const name = m.clips?.[role];
    const clip = name ? gltf.animations.find((a) => a.name === name) : undefined;
    const fitted = clip && fitClip(clip, bones, role);
    if (fitted) clips[role] = fitted;
  }
  // Extra animation files (e.g. downloaded from Mixamo). A missing or broken file is skipped.
  const files = Object.entries(m.files ?? {}) as [Role, string][];
  if (files.length) {
    const { FBXLoader } = await import("three/examples/jsm/loaders/FBXLoader.js");
    await Promise.all(
      files.map(async ([role, file]) => {
        try {
          const src = /\.fbx$/i.test(file) ? (await new FBXLoader().loadAsync(RIG_DIR + file)).animations : (await new GLTFLoader().loadAsync(RIG_DIR + file)).animations;
          const fitted = src[0] && fitClip(src[0], bones, role);
          if (fitted) clips[role] = fitted;
        } catch (e) {
          console.warn(`3D player animation "${file}" could not be loaded.`, e);
        }
      }),
    );
  }

  const box = new THREE.Box3().setFromObject(scene);
  const height = box.max.y - box.min.y || 1;
  return { scene, clips, scale: 1 / height, kitMaterial: m.kitMaterial ?? null, diveTo: m.diveTo ?? "right", clone };
}
