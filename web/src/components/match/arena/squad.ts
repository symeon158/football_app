/**
 * Loads the footballers (public/models/footballers): one body in a football kit, 16 heads and the
 * motion-capture library. Everything is free to use and ships with the game — see
 * docs/3D-PLAYERS.md. Browser-only.
 */
import * as THREE from "three";

import { unpackTriangles, unpackVertices } from "@/lib/match3d/meshopt";
import { BONES, Skeleton, type Clip } from "@/lib/match3d/motion";

const DIR = "/models/footballers/";

type Piece = { at: number; size: number };
/** `lods`: triangles of the full mesh and of its simpler versions, each split by material. */
type MeshInfo = Piece & { verts: number; lods: (Piece & { n: number })[][] };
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

/** One mesh in full detail, then simpler and simpler versions for people further away. */
export type Shapes = THREE.BufferGeometry[];

export type Head = {
  name: string;
  shapes: Shapes;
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
  body: { shapes: Shapes; map: THREE.Texture; normal: THREE.Texture; skin: THREE.Color };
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

/** Bytes per vertex (see STRIDE in scripts/footballers/build.mjs). */
const STRIDE = 24;

/**
 * `zone`: which part of the kit; in a face how much goes with the jaw and the corners of the mouth, and
 * `brow` with the eyebrows. In loose hair `brow` marks the edges where a card is cut off.
 */
function shapes(bin: ArrayBuffer, m: MeshInfo, face = false): Shapes {
  const raw = unpackVertices(new Uint8Array(bin, m.at, m.size), m.verts, STRIDE), from = new DataView(raw.buffer), N = m.verts;
  const pos = new Float32Array(N * 3), nor = new Float32Array(N * 3), zone = new Float32Array(N), brow = new Float32Array(face ? N : 0), uv = new Uint16Array(N * 2), bones = new Uint8Array(N * 4), weights = new Uint8Array(N * 4);
  for (let i = 0; i < N; i++) {
    const o = i * STRIDE;
    for (let k = 0; k < 3; k++) {
      pos[i * 3 + k] = from.getInt16(o + k * 2, true) / 16384;
      nor[i * 3 + k] = from.getInt8(o + 8 + k) / 127;
    }
    zone[i] = from.getInt16(o + 6, true);
    if (face) brow[i] = from.getInt8(o + 11) / 127;
    for (let k = 0; k < 2; k++) uv[i * 2 + k] = from.getUint16(o + 12 + k * 2, true);
    bones.set(raw.subarray(o + 16, o + 20), i * 4);
    weights.set(raw.subarray(o + 20, o + 24), i * 4);
  }
  const shared = { position: new THREE.BufferAttribute(pos, 3), normal: new THREE.BufferAttribute(nor, 3), zone: new THREE.BufferAttribute(zone, 1), uv: new THREE.BufferAttribute(uv, 2, true), skinIndex: new THREE.BufferAttribute(bones, 4), skinWeight: new THREE.BufferAttribute(weights, 4, true), ...(face && { brow: new THREE.BufferAttribute(brow, 1) }) };
  return m.lods.map((parts) => {
    const g = new THREE.BufferGeometry(), index = new Uint16Array(parts.reduce((s, x) => s + x.n, 0));
    for (const [name, a] of Object.entries(shared)) g.setAttribute(name, a);
    let at = 0;
    parts.forEach((x, i) => {
      index.set(unpackTriangles(new Uint8Array(bin, x.at, x.size), x.n), at);
      g.addGroup(at, x.n, i);
      at += x.n;
    });
    g.setIndex(new THREE.BufferAttribute(index, 1));
    return g;
  });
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
    body: { shapes: shapes(mesh, m.body), map: bodyMap, normal: bodyNormal, skin: srgb(m.skin) },
    heads: m.heads.map((h, i) => ({ name: h.name, shapes: shapes(mesh, h, true), hair: h.hair, map: heads[i][0], normal: heads[i][1], hairMap: heads[i][2], skin: srgb(h.skin) })),
    clips: new Map(m.clips.map((c) => [c.name, { ...c, rot: new Int16Array(motion, c.rot, c.frames * BONES.length * 4), pos: new Float32Array(motion, c.pos, c.frames * 3), feet: new Uint8Array(motion, c.feet, c.frames) }])),
  };
}
