/**
 * Loads the footballers (public/models/footballers): one body in a football kit, 16 heads and the
 * motion-capture library. Everything is free to use and ships with the game — see
 * docs/3D-PLAYERS.md. Browser-only.
 */
import * as THREE from "three";

import { BONES, Skeleton, type Clip } from "@/lib/match3d/motion";

const DIR = "/models/footballers/";

type MeshInfo = { verts: number; pos: number; nor: number; uv: number; bones: number; weights: number; index: { at: number; n: number }[] };
type Manifest = {
  /** Fingerprint of the other files: a new one makes browsers fetch them again. */
  version: string;
  bones: string[];
  joints: number[][];
  skin: [number, number, number];
  body: MeshInfo;
  heads: (MeshInfo & { name: string; hair: boolean; skin: [number, number, number] })[];
  clips: (Omit<Clip, "rot" | "pos" | "feet"> & { rot: number; pos: number; feet: number })[];
};

export type Head = {
  name: string;
  geometry: THREE.BufferGeometry;
  /** Second material group: loose hair with see-through edges. */
  hair: boolean;
  map: THREE.Texture;
  normal: THREE.Texture;
  hairMap: THREE.Texture | null;
  /** Average skin colour (linear), to match arms and legs to the face. */
  skin: THREE.Color;
};

export type Squad = {
  skeleton: Skeleton;
  body: { geometry: THREE.BufferGeometry; map: THREE.Texture; normal: THREE.Texture; skin: THREE.Color };
  heads: Head[];
  clips: Map<string, Clip>;
};

async function get(file: string, how?: RequestInit, tries = 3): Promise<Response> {
  for (let i = 1; ; i++) {
    try {
      const r = await fetch(DIR + file, how);
      if (r.ok) return r;
      if (i >= tries || r.status === 404) throw new Error(`${file}: ${r.status}`);
    } catch (e) {
      if (i >= tries) throw e;
    }
    await new Promise((r) => setTimeout(r, 400 * i));
  }
}

async function texture(file: Response, colour: boolean): Promise<THREE.Texture> {
  const t = new THREE.Texture(await createImageBitmap(await file.blob(), { premultiplyAlpha: "none", colorSpaceConversion: "none" }));
  t.flipY = false; // the meshes' texture coordinates start at the top left, like the image
  t.colorSpace = colour ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.anisotropy = 8;
  t.generateMipmaps = true;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.needsUpdate = true;
  return t;
}

function geometry(bin: ArrayBuffer, m: MeshInfo) {
  const g = new THREE.BufferGeometry();
  const p = new Int16Array(bin, m.pos, m.verts * 3), pos = new Float32Array(m.verts * 3);
  for (let i = 0; i < p.length; i++) pos[i] = p[i] / 16384;
  g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  const n = new Int8Array(bin, m.nor, m.verts * 4), nor = new Float32Array(m.verts * 3), zone = new Float32Array(m.verts);
  for (let i = 0; i < m.verts; i++) {
    for (let k = 0; k < 3; k++) nor[i * 3 + k] = n[i * 4 + k] / 127;
    zone[i] = n[i * 4 + 3];
  }
  g.setAttribute("normal", new THREE.BufferAttribute(nor, 3));
  g.setAttribute("zone", new THREE.BufferAttribute(zone, 1));
  g.setAttribute("uv", new THREE.BufferAttribute(new Uint16Array(bin, m.uv, m.verts * 2), 2, true));
  g.setAttribute("skinIndex", new THREE.BufferAttribute(new Uint8Array(bin, m.bones, m.verts * 4), 4));
  g.setAttribute("skinWeight", new THREE.BufferAttribute(new Uint8Array(bin, m.weights, m.verts * 4), 4, true));
  const index = new Uint16Array(m.index.reduce((s, x) => s + x.n, 0));
  let at = 0;
  m.index.forEach((x, i) => {
    index.set(new Uint16Array(bin, x.at, x.n), at);
    g.addGroup(at, x.n, i);
    at += x.n;
  });
  g.setIndex(new THREE.BufferAttribute(index, 1));
  return g;
}

let pending: Promise<Squad> | null = null;

/** Loads everything once per page. `onProgress` gets 0…1. */
export function loadSquad(onProgress?: (part: number) => void): Promise<Squad> {
  pending ??= load(onProgress).catch((e) => {
    pending = null; // a later attempt starts fresh
    throw e;
  });
  return pending;
}

async function load(onProgress?: (part: number) => void): Promise<Squad> {
  // The list is always checked for a new version; the files it names are kept by the browser for good.
  const m = (await (await get("squad.json", { cache: "no-cache" })).json()) as Manifest;
  const file = (name: string) => get(`${name}?v=${m.version}`);
  if (m.bones.join() !== BONES.join()) throw new Error("The footballer files do not match this version of the game.");
  const total = 4 + m.heads.reduce((s, h) => s + (h.hair ? 3 : 2), 0);
  let done = 0;
  const step = <T,>(p: Promise<T>) => p.then((x) => (onProgress?.(++done / total), x));
  const buffer = (f: string) => step(file(f).then((r) => r.arrayBuffer()));
  const tex = (f: string, colour: boolean) => step(file(f).then((r) => texture(r, colour)));
  const srgb = (c: [number, number, number]) => new THREE.Color().setRGB(c[0], c[1], c[2], THREE.SRGBColorSpace);
  const [mesh, motion, bodyMap, bodyNormal, heads] = await Promise.all([
    buffer("squad.bin"),
    buffer("motion.bin"),
    tex("body.webp", true),
    tex("body-n.webp", false),
    Promise.all(m.heads.map((h) => Promise.all([tex(`${h.name}.webp`, true), tex(`${h.name}-n.webp`, false), h.hair ? tex(`${h.name}-h.webp`, true) : null]))),
  ]);
  return {
    skeleton: new Skeleton(m.joints),
    body: { geometry: geometry(mesh, m.body), map: bodyMap, normal: bodyNormal, skin: srgb(m.skin) },
    heads: m.heads.map((h, i) => ({ name: h.name, geometry: geometry(mesh, h), hair: h.hair, map: heads[i][0], normal: heads[i][1], hairMap: heads[i][2], skin: srgb(h.skin) })),
    clips: new Map(m.clips.map((c) => [c.name, { ...c, rot: new Int16Array(motion, c.rot, c.frames * BONES.length * 4), pos: new Float32Array(motion, c.pos, c.frames * 3), feet: new Uint8Array(motion, c.feet, c.frames) }])),
  };
}
