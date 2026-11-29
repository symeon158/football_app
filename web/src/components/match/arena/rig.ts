/**
 * Optional professional player models for the 3D match. If `/models/players/manifest.json` exists,
 * the match draws every player with that rigged model (glTF/GLB, Mixamo-style skeleton) and its
 * animations; otherwise the built-in players are used. See docs/3D-PLAYERS.md.
 *
 * manifest.json:
 *   {
 *     "models": [                      // one or more rigged characters (GLB/glTF or FBX with skin);
 *       { "file": "Striker.fbx", "kitMaterial": "Shirt" }   // players are spread across them.
 *     ],                               // kitMaterial: material name (part) painted in the team kit
 *                                      // colour; leave it out to keep the character's own clothes.
 *     "diveTo": "right",               // which way the dive animation goes (mirrored for the other side)
 *     "animations": {                  // per action, one or more variants:
 *       "run":  [{ "clip": "run" }],                                // a clip inside the model file
 *       "pass": [{ "file": "Soccer Pass.fbx", "contact": 0.43 }]    // a separate file (Mixamo FBX / GLB);
 *     }                                                             // contact = second the ball is met
 *   }
 * Every action is optional. Browser-only.
 */
import * as THREE from "three";

import { addKitZones, matte } from "./kit";

export const ROLES = [
  "idle", "walk", "run", "dribble", "jogBack", "strafe", "diagonal",
  "pass", "chip", "shot", "penalty", "header", "volley", "keeperKick", "receive",
  "tackle", "fall", "getUp", "dive", "catch", "celebrate", "skill",
] as const;
export type Role = (typeof ROLES)[number];

type Source = { clip?: string; file?: string; contact?: number };
type ModelSource = { file: string; kitMaterial?: string; tintOthers?: boolean; autoKit?: boolean; animationsOnly?: boolean };
type Manifest = {
  models?: ModelSource[];
  /** Older form: a single model. */
  model?: string;
  kitMaterial?: string;
  diveTo?: "left" | "right";
  animations?: Partial<Record<Role, Source[]>>;
  /** Older, simpler form: one animation per action. */
  clips?: Partial<Record<Role, string>>;
  files?: Partial<Record<Role, string>>;
};

export type Variant = { clip: THREE.AnimationClip; contact: number };

export type Rig = {
  scene: THREE.Object3D;
  clips: Partial<Record<Role, Variant[]>>;
  /** Model units → 1 unit tall (the renderer scales to the wanted height). */
  scale: number;
  /** Material name (part) painted in the team colour; null keeps the character's own clothes. */
  kitMaterial: string | null;
  /** Also paint the other materials (shorts colour): for plain mannequins, not real characters. */
  tintOthers: boolean;
  /** Paint a football kit (shirt, shorts, socks) over the character's own clothes — see kit.ts. */
  autoKit: boolean;
  diveTo: "left" | "right";
  clone: (o: THREE.Object3D) => THREE.Object3D;
};

/** Every installed character (players are spread across them for variety). */
export type RigSet = { models: Rig[] };

export const RIG_DIR = "/models/players/";

/** "mixamorig:LeftUpLeg" / "mixamorigLeftUpLeg" / "LeftUpLeg" → "leftupleg" (so clips from other files fit). */
export const boneKey = (name: string) => name.replace(/^.*mixamorig[^a-z0-9]*/i, "").replace(/[^a-z0-9]/gi, "").toLowerCase();

/** Rest orientation of each bone in world space, and of its parent (for retargeting). */
export type RestPose = Map<string, { w: THREE.Quaternion; pw: THREE.Quaternion }>;

export function restPose(root: THREE.Object3D): RestPose {
  root.updateMatrixWorld(true);
  const out: RestPose = new Map();
  root.traverse((o) => {
    if (!(o as THREE.Bone).isBone) return;
    const pw = o.parent ? o.parent.getWorldQuaternion(new THREE.Quaternion()) : new THREE.Quaternion();
    out.set(boneKey(o.name), { w: o.getWorldQuaternion(new THREE.Quaternion()), pw });
  });
  return out;
}

/**
 * Makes a clip play on our model: track names mapped onto our bones, scale tracks dropped and the
 * hips kept in place (the director moves the players; animations must not walk off on their own).
 *
 * Retargeting: animation files can store their skeleton with different rest orientations than the
 * model (Mixamo FBX legs, for instance, start rotated 180°). Each bone then keeps the same motion
 * relative to its rest pose in world space: q_target = Wtp⁻¹ · Wsp · q_source · Ws⁻¹ · Wt
 * (W = world rest rotation of the bone, p = of its parent; s = source file, t = our model).
 */
export function fitClip(
  clip: THREE.AnimationClip,
  bones: Map<string, THREE.Object3D>,
  name: string,
  rest?: { source: RestPose; target: RestPose },
): THREE.AnimationClip | null {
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
    const s = rest?.source.get(key), tg = rest?.target.get(key);
    if (prop === "quaternion" && s && tg) {
      const A = tg.pw.clone().invert().multiply(s.pw);
      const B = s.w.clone().invert().multiply(tg.w);
      const v = track.values;
      const q = new THREE.Quaternion(), prev = new THREE.Quaternion();
      for (let i = 0; i < v.length; i += 4) {
        q.fromArray(v, i).premultiply(A).multiply(B);
        if (i && q.dot(prev) < 0) q.set(-q.x, -q.y, -q.z, -q.w); // stay in one hemisphere (smooth blending)
        q.toArray(v, i);
        prev.copy(q);
      }
    }
    if (prop === "position") {
      // In place: keep the rest x/z. Heights are only converted between units (cm ↔ m), as a clip
      // may start crouched or lying down (getting up) and must keep its real heights.
      const v = track.values;
      let top = 0;
      for (let i = 1; i < v.length; i += 3) top = Math.max(top, Math.abs(v[i]));
      const ratio = top && bone.position.y ? 10 ** Math.round(Math.log10(Math.abs(bone.position.y) / top)) : 1;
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

let pending: Promise<RigSet | null> | null = null;

/** Loads the professional player models once per page (null when none is installed). */
export function loadRig(): Promise<RigSet | null> {
  pending ??= load().catch((e) => {
    console.warn("3D player models could not be loaded; using the built-in players.", e);
    return null;
  });
  return pending;
}

/** All the animation sources from a manifest, in either form. */
export function sourcesOf(m: Manifest): [Role, Source][] {
  const out: [Role, Source][] = [];
  for (const [role, list] of Object.entries(m.animations ?? {}) as [Role, Source[]][]) for (const s of list ?? []) out.push([role, s]);
  for (const [role, clip] of Object.entries(m.clips ?? {}) as [Role, string][]) out.push([role, { clip }]);
  for (const [role, file] of Object.entries(m.files ?? {}) as [Role, string][]) out.push([role, { file }]);
  return out.filter(([role]) => (ROLES as readonly string[]).includes(role));
}

type Loaded = { root: THREE.Object3D; animations: THREE.AnimationClip[] };

async function load(): Promise<RigSet | null> {
  const res = await fetch(`${RIG_DIR}manifest.json`);
  if (!res.ok) return null;
  const m = (await res.json()) as Manifest;
  const modelList: ModelSource[] = m.models?.length ? m.models : m.model ? [{ file: m.model, kitMaterial: m.kitMaterial, tintOthers: true }] : [];
  if (!modelList.length) return null;
  const sources = sourcesOf(m);
  const anyFbx = [...modelList.map((x) => x.file), ...sources.map(([, x]) => x.file ?? "")].some((x) => /\.fbx$/i.test(x));
  const [{ GLTFLoader }, { clone }, FBX] = await Promise.all([
    import("three/examples/jsm/loaders/GLTFLoader.js"),
    import("three/examples/jsm/utils/SkeletonUtils.js"),
    anyFbx ? import("three/examples/jsm/loaders/FBXLoader.js").then((x) => x.FBXLoader) : Promise.resolve(null),
  ]);

  // Each file is fetched and parsed once, whatever uses it.
  const cache = new Map<string, Promise<Loaded | null>>();
  const open = (file: string) => {
    if (!cache.has(file)) {
      const url = RIG_DIR + encodeURIComponent(file);
      const job: Promise<Loaded> =
        FBX && /\.fbx$/i.test(file)
          ? new FBX().loadAsync(url).then((g) => ({ root: g as THREE.Object3D, animations: g.animations }))
          : new GLTFLoader().loadAsync(url).then((g) => ({ root: g.scene as THREE.Object3D, animations: g.animations }));
      cache.set(
        file,
        job.catch((e) => {
          console.warn(`3D player file "${file}" could not be loaded.`, e);
          return null;
        }),
      );
    }
    return cache.get(file)!;
  };

  const opened = await Promise.all(modelList.map((x) => open(x.file)));
  const models = modelList.map((x, i) => ({ ...x, loaded: opened[i] })).filter((x): x is ModelSource & { loaded: Loaded } => Boolean(x.loaded));
  if (!models.length) return null;

  // Named clips ("run", "idle"…) may live in any model file: take them from the first that has one.
  const named = (name: string) => {
    for (const x of models) {
      const clip = x.loaded.animations.find((a) => a.name === name);
      if (clip) return { clip, rest: restPose(x.loaded.root), from: x.loaded.root };
    }
    return null;
  };
  const files = await Promise.all(sources.map(([, src]) => (src.file ? open(src.file) : Promise.resolve(null))));

  // "animationsOnly" files lend their clips (run, walk…) but do not appear on the pitch.
  const players = models.filter((x) => !x.animationsOnly);
  if (!players.length) return null;
  const rigs: Rig[] = players.map(({ loaded, kitMaterial, tintOthers, autoKit }) => {
    const scene = loaded.root;
    // Real characters wear the team kit, painted over their own clothes (unless told otherwise).
    const kit = !kitMaterial && !tintOthers && autoKit !== false;
    if (kit) addKitZones(scene);
    // Real characters: cloth and skin, not glossy plastic (plain mannequins keep their look).
    if (!tintOthers) {
      scene.traverse((o) => {
        const mesh = o as THREE.Mesh;
        if (mesh.isMesh) for (const mat of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) matte(mat);
      });
    }
    const bones = new Map<string, THREE.Object3D>();
    scene.traverse((o) => {
      if ((o as THREE.Bone).isBone) bones.set(boneKey(o.name), o);
    });
    const target = restPose(scene);
    const clips: Rig["clips"] = {};
    sources.forEach(([role, src], i) => {
      const label = `${role}:${src.clip ?? src.file}`;
      let fitted: THREE.AnimationClip | null = null;
      if (src.clip) {
        const own = loaded.animations.find((a) => a.name === src.clip);
        const other = own ? null : named(src.clip);
        fitted = own ? fitClip(own, bones, label) : other ? fitClip(other.clip, bones, label, { source: other.rest, target }) : null;
      } else {
        const file = files[i];
        const clip = file?.animations[0];
        fitted = clip && file ? fitClip(clip, bones, label, { source: restPose(file.root), target }) : null;
      }
      // In manifest order, so each player always gets the same variants.
      if (fitted) (clips[role] ??= []).push({ clip: fitted, contact: Math.min(src.contact ?? 0, fitted.duration) });
    });
    const box = new THREE.Box3().setFromObject(scene);
    const height = box.max.y - box.min.y || 1;
    return { scene, clips, scale: 1 / height, kitMaterial: kitMaterial ?? null, tintOthers: Boolean(tintOthers), autoKit: kit, diveTo: m.diveTo ?? "right", clone };
  });
  return { models: rigs };
}
