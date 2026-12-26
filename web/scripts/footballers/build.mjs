// Builds the match's footballers (public/models/footballers) from free motion-capture and character
// files. See docs/3D-PLAYERS.md for sources and licences.
//
//   node scripts/footballers/build.mjs <cache folder> [meshes] [textures] [motion]
//
// The cache folder holds the downloaded originals (scripts/footballers/fetch.mjs fills it).
// Without a part name everything is built. Needs ffmpeg to read and write pictures.
import { createHash } from "node:crypto";
import { mkdirSync, readdirSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { Worker } from "node:worker_threads";

import { MeshoptEncoder, MeshoptSimplifier } from "meshoptimizer";

import { CLIPS } from "./clips.mjs";
import { HEADS } from "./heads.mjs";
import { BONES, buildBody, buildHead, PARENT, restJoints, ZONE } from "./mesh.mjs";
import { rawToWebp, readAlpha, readRgb, toWebp } from "./textures.mjs";

const [cache, ...only] = process.argv.slice(2);
if (!cache) throw new Error("usage: node scripts/footballers/build.mjs <cache folder> [meshes] [textures] [motion]");
const want = (part) => !only.length || only.includes(part);
const OUT = "public/models/footballers";
mkdirSync(OUT, { recursive: true });
const BODY = "Sports_Male_02";
const fbx = (n) => join(cache, "src", `${n}.fbx`);
const tex = (n) => join(cache, "tex", `${n}.png`);
const manifestFile = join(OUT, "squad.json");
const manifest = existsSync(manifestFile) ? JSON.parse(readFileSync(manifestFile, "utf8")) : {};

/** Appends typed arrays to one binary file; each piece is addressed by byte offset. */
class Pack {
  parts = [];
  size = 0;
  add(typed) {
    const b = Buffer.from(typed.buffer, typed.byteOffset, typed.byteLength);
    const pad = (4 - (this.size % 4)) % 4;
    if (pad) this.parts.push(Buffer.alloc(pad));
    this.size += pad;
    const at = this.size;
    this.parts.push(b);
    this.size += b.length;
    return at;
  }
  save(name) {
    writeFileSync(join(OUT, name), Buffer.concat(this.parts));
    console.log(name, (this.size / 1024).toFixed(0), "KB");
  }
}

/* ---------------------------------------------------------------- meshes */

/**
 * Bytes per vertex: place 3 × int16 and part of the kit int16 (8), normal 3 × int8 (4), texture uint16 (4), bones (4), weights (4).
 * A face has no kit: there it says how much goes with the jaw (low byte) and the corners of the mouth (high byte), and the byte after the normal how much with the eyebrows.
 * In loose hair that byte marks where a strip is cut off.
 */
const STRIDE = 24;
/** Simpler versions of every mesh for people further away: which part of the triangles is left. */
const SIMPLER = [{ part: 0.35 }, { part: 0.13, flags: ["Permissive"] }];

if (want("meshes")) {
  await Promise.all([MeshoptEncoder.ready, MeshoptSimplifier.ready]);
  const pack = new Pack();
  const packed = (bytes) => ({ at: pack.add(bytes), size: bytes.length });
  const triangles = (ix) => ({ ...packed(MeshoptEncoder.encodeIndexBuffer(new Uint8Array(ix.buffer, ix.byteOffset, ix.byteLength), ix.length, 4)), n: ix.length });
  const put = (verts, indices, face = false) => {
    // Vertices in the order in which the triangles use them: quicker to draw, and smaller once packed.
    const [place, n] = MeshoptEncoder.reorderMesh(new Uint32Array(indices.flat()), true, true);
    const ordered = Array(n);
    verts.forEach((v, i) => place[i] !== 0xffffffff && (ordered[place[i]] = v));
    const bytes = new Uint8Array(n * STRIDE), to = new DataView(bytes.buffer);
    ordered.forEach((v, i) => {
      const o = i * STRIDE;
      for (let k = 0; k < 3; k++) {
        to.setInt16(o + k * 2, Math.round(v.p[k] * 16384), true);
        to.setInt8(o + 8 + k, Math.round(v.n[k] * 127));
      }
      if (face) {
        to.setInt16(o + 6, Math.round(v.face[0] * 255) + Math.round(v.face[1] * 127) * 256, true);
        to.setInt8(o + 11, Math.round((v.cut ?? v.face[2]) * 127));
      } else to.setInt16(o + 6, v.zone, true);
      for (let k = 0; k < 2; k++) to.setUint16(o + 12 + k * 2, Math.round(Math.min(1, Math.max(0, v.uv[k])) * 65535), true);
      let left = 255;
      for (let k = 0; k < 4; k++) {
        bytes[o + 16 + k] = v.b[k] ?? 0;
        const x = k === 0 ? 0 : Math.round((v.w[k] ?? 0) * 255);
        bytes[o + 20 + k] = x;
        left -= x;
      }
      bytes[o + 20] = left;
    });
    const full = indices.map((ix) => new Uint32Array(ix.map((i) => place[i])));
    // The simpler versions use some of the same vertices; the outline, folds and edges of the kit count most.
    const pos = new Float32Array(ordered.flatMap((v) => v.p)), look = new Float32Array(ordered.flatMap((v) => [...v.n, ...v.uv]));
    const simpler = ({ part, flags = [] }) => full.map((ix) => MeshoptSimplifier.simplifyWithAttributes(ix, pos, 3, look, 5, [0.35, 0.35, 0.35, 0.6, 0.6], null, Math.floor((ix.length / 3) * part) * 3, 0.5, flags)[0]);
    const lods = [full, ...SIMPLER.map(simpler)];
    console.log("  triangles", lods.map((l) => l.map((ix) => ix.length / 3).join(" + ")).join(" → "));
    return { verts: n, ...packed(MeshoptEncoder.encodeVertexBufferLevel(bytes, n, STRIDE, 3, 0)), lods: lods.map((l) => l.map(triangles)) };
  };
  const body = buildBody(fbx(BODY));
  manifest.bones = BONES;
  manifest.parent = PARENT;
  manifest.joints = restJoints(fbx(BODY)).map((p) => p.map((x) => +x.toFixed(5)));
  manifest.zones = ZONE;
  manifest.body = put(body.verts, [body.index]);
  console.log("body", body.verts.length, "verts", body.index.length / 3, "tris");
  manifest.heads = HEADS.map((h) => {
    const hair = tex(`${h.tex}_opacity_color`), m = buildHead(fbx(h.file), body.collar, existsSync(hair) && readAlpha(hair, 512));
    console.log(h.name.padEnd(10), m.verts.length, "verts", m.index.skin.length / 3, "+", m.index.hair.length / 3, "tris, neck skirt", m.skirt);
    return { name: h.name, hair: m.index.hair.length > 0, skin: manifest.heads?.find((x) => x.name === h.name)?.skin, ...put(m.verts, m.index.hair.length ? [m.index.skin, m.index.hair] : [m.index.skin], true) };
  });
  pack.save("squad.bin");
}

/* -------------------------------------------------------------- textures */

/** Light and shade of the cloth's folds, worked out from the normal map (ridges light, creases dark). */
function clothShade(file, size) {
  const m = readRgb(file, size);
  const gx = new Float32Array(size * size), gy = new Float32Array(size * size);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const nx = m.at(x, y, 0) / 127.5 - 1, ny = -(m.at(x, y, 1) / 127.5 - 1), nz = Math.max(0.3, m.at(x, y, 2) / 127.5 - 1);
    gx[y * size + x] = Math.max(-1, Math.min(1, -nx / nz));
    gy[y * size + x] = Math.max(-1, Math.min(1, -ny / nz));
  }
  const curv = new Float32Array(size * size);
  for (let y = 1; y < size - 1; y++) for (let x = 1; x < size - 1; x++) curv[y * size + x] = (gx[y * size + x + 1] - gx[y * size + x - 1] + gy[(y + 1) * size + x] - gy[(y - 1) * size + x]) / 2;
  const blur = (src, r) => {
    const tmp = new Float32Array(src.length), out = new Float32Array(src.length);
    const k = [];
    const wide = Math.ceil(r * 2);
    for (let i = -wide; i <= wide; i++) k.push(Math.exp(-(i * i) / (2 * r * r)));
    const s = k.reduce((a, b) => a + b, 0);
    const c = (v) => Math.min(size - 1, Math.max(0, v));
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) { let a = 0; for (let i = 0; i < k.length; i++) a += k[i] * src[y * size + c(x + i - wide)]; tmp[y * size + x] = a / s; }
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) { let a = 0; for (let i = 0; i < k.length; i++) a += k[i] * tmp[c(y + i - wide) * size + x]; out[y * size + x] = a / s; }
    return out;
  };
  const out = new Float32Array(size * size).fill(1);
  // Mostly sharp creases; the wide, soft ones would make it look blown up.
  for (const [r, g] of [[0.7, 0.9], [1.6, 1.5], [4, 2.6], [10, 3.2]]) {
    const b = blur(curv, r);
    for (let i = 0; i < out.length; i++) out[i] -= g * b[i];
  }
  return out;
}

/** Light and shade kept for the cloth: soft folds, no dark smudges (most on the plain shorts). */
const cloth = (shade, v) => (v < 0.206 ? Math.max(0.84, Math.min(1.12, 1 + (shade - 1) * 0.7)) : Math.max(0.7, Math.min(1.18, shade)));

/** Average colour of an area of a texture (fractions of its size), in 0…1. */
function mean(file, u0, v0, u1, v1) {
  const m = readRgb(file, 256);
  const s = [0, 0, 0];
  let n = 0;
  for (let y = Math.round(v0 * 256); y < v1 * 256; y++) for (let x = Math.round(u0 * 256); x < u1 * 256; x++, n++) for (let c = 0; c < 3; c++) s[c] += m.at(x, y, c);
  return s.map((x) => +(x / n / 255).toFixed(4));
}

if (want("textures")) {
  // Body: skin and boots keep their photo colours; where the kit goes, the texture stores only the
  // light and shade of the cloth (the kit itself is painted by the game, in the team's colours).
  const N = 1024;
  const color = readRgb(tex("m301_body_color"), N);
  const shade = clothShade(tex("m301_body_normal"), N);
  const out = Buffer.alloc(N * N * 3);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const i = y * N + x, u = (x + 0.5) / N, v = (y + 0.5) / N, m = u > 0.5 ? 1 - u : u;
    const skin = (m < 0.284 && v > 0.2035 && v < 0.3165) || (m < 0.2935 && v > 0.585 && !(m > 0.225 && v > 0.72) && !(m > 0.21 && v > 0.86));
    const boots = !skin && v > 0.7 && m < 0.42 && !(m > 0.32 && v < 0.85);
    for (let c = 0; c < 3; c++) out[i * 3 + c] = skin || boots ? color.at(x, y, c) : Math.max(0, Math.min(255, Math.round(205 * cloth(shade[i], y / N))));
  }
  rawToWebp(out, N, "rgb24", join(OUT, "body.webp"), 88);
  const jobs = [() => toWebp(tex("m301_body_normal"), join(OUT, "body-n.webp"), 1024, 88)];
  manifest.skin = mean(tex("m301_body_color"), 0.06, 0.68, 0.22, 0.8); // forearms: what the heads' skin is matched to
  for (const h of manifest.heads) {
    const s = HEADS.find((x) => x.name === h.name);
    jobs.push(() => toWebp(tex(`${s.tex}_head_color`), join(OUT, `${h.name}.webp`), 1024, 82));
    jobs.push(() => toWebp(tex(`${s.tex}_head_normal`), join(OUT, `${h.name}-n.webp`), 512, 86));
    if (h.hair) jobs.push(() => toWebp(tex(`${s.tex}_opacity_color`), join(OUT, `${h.name}-h.webp`), 512, 84, ",lutrgb=a='max(val,3)'"));
    h.skin = mean(tex(`${s.tex}_head_color`), 0.36, 0.6, 0.64, 0.7); // the front of the neck
  }
  // A few conversions at a time.
  await Promise.all(Array.from({ length: 4 }, async () => {
    while (jobs.length) await jobs.shift()();
  }));
}

/* ---------------------------------------------------------------- motion */

if (want("motion")) {
  // The clips are converted on a few threads (each file is parsed and sampled independently).
  const jobs = CLIPS.map((_, i) => i), done = [];
  await Promise.all(Array.from({ length: 4 }, () => new Promise((resolve, reject) => {
    const w = new Worker(new URL("./convert.mjs", import.meta.url), { workerData: { cache, body: fbx(BODY) } });
    const next = () => (jobs.length ? w.postMessage(jobs.shift()) : w.terminate().then(resolve));
    w.on("message", (m) => {
      if (m.i !== undefined) done[m.i] = m;
      next();
    });
    w.on("error", reject);
  })));
  const pack = new Pack();
  manifest.clips = done.map((m) => ({ ...m.meta, rot: pack.add(m.rot), pos: pack.add(m.pos), feet: pack.add(m.feet) }));
  for (const c of manifest.clips) console.log(c.name.padEnd(12), String(c.frames).padStart(4), "frames", c.duration.toFixed(2) + "s", c.speed ? `speed ${c.speed} stride ${c.stride} heading ${c.heading}` : `feet ${[...done.find((d) => d.meta.name === c.name).feet].map((x) => ".LRB"[x]).join("")}`);
  pack.save("motion.bin");
}

// The version is a fingerprint of the files: browsers keep them until it changes (see squad.ts).
const print = createHash("sha256");
for (const f of readdirSync(OUT).filter((f) => /\.(bin|webp)$/.test(f)).sort()) print.update(f).update(readFileSync(join(OUT, f)));
manifest.version = print.digest("hex").slice(0, 12);
writeFileSync(manifestFile, JSON.stringify(manifest));
console.log("version", manifest.version);
