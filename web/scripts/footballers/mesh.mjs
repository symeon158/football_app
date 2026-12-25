// Turns the Rocketbox avatars into the game's footballers: one body in a football kit and many
// heads that fit on it, on the 22-bone skeleton (see skeleton.mjs).
import { boneFinder, readFbx, THREE } from "./fbx.mjs";
import { BIPED, BONES, PARENT } from "./skeleton.mjs";

const CM = 0.01;

/** Every other bone of the avatar (fingers, face) moves with its nearest ancestor we keep. */
function boneMap(root, bones) {
  const own = new Map(BONES.map((b, i) => [BIPED[b], i]));
  return bones.map((b) => {
    for (let o = b; o; o = o.parent) if (own.has(o.name)) return own.get(o.name);
    return 0;
  });
}

/** Relaxed hands: the fingers curl a little instead of the splayed modelling pose. */
function curlFingers(root) {
  const find = boneFinder(root);
  const wp = (o) => o.getWorldPosition(new THREE.Vector3());
  for (const S of ["L", "R"]) {
    const hand = find(`Bip01_${S}_Hand`);
    const palm = wp(hand);
    // Across the hand, from the index to the little finger; the fingers curl around this axis.
    const across = wp(find(`Bip01_${S}_Finger4`)).sub(wp(find(`Bip01_${S}_Finger1`))).normalize();
    const along = wp(find(`Bip01_${S}_Finger2`)).sub(palm).normalize();
    const thumb = wp(find(`Bip01_${S}_Finger0`)).sub(palm);
    const normal = new THREE.Vector3().crossVectors(across, along).normalize();
    const palmSide = Math.sign(thumb.dot(normal)) || 1; // the thumb sits on the palm's side
    const axis = new THREE.Vector3().crossVectors(along, normal.multiplyScalar(palmSide)).normalize();
    const turn = (name, angle, ax = axis) => {
      const o = find(name);
      if (!o) return;
      const q = new THREE.Quaternion().setFromAxisAngle(ax, angle);
      const pw = o.parent.getWorldQuaternion(new THREE.Quaternion());
      o.quaternion.premultiply(pw.clone().invert().multiply(q).multiply(pw));
      o.updateMatrixWorld(true);
    };
    // Close the gaps between the fingers: each one swings towards the middle finger's direction.
    const flat = (o, next) => wp(find(next)).sub(wp(find(o))).projectOnPlane(normal).normalize();
    const middle = flat(`Bip01_${S}_Finger2`, `Bip01_${S}_Finger21`);
    const between = (d) => Math.atan2(new THREE.Vector3().crossVectors(d, middle).dot(normal), d.dot(middle));
    [1, 2, 3, 4].forEach((f) => {
      turn(`Bip01_${S}_Finger${f}`, between(flat(`Bip01_${S}_Finger${f}`, `Bip01_${S}_Finger${f}1`)) * 0.85, normal);
      const more = (f - 1) * 0.07; // the little finger closes a bit more than the index
      turn(`Bip01_${S}_Finger${f}`, 0.5 + more);
      turn(`Bip01_${S}_Finger${f}1`, 0.72 + more);
      turn(`Bip01_${S}_Finger${f}2`, 0.42);
    });
    // The thumb rests against the side of the hand.
    turn(`Bip01_${S}_Finger0`, between(flat(`Bip01_${S}_Finger0`, `Bip01_${S}_Finger01`)) * 0.75, normal);
    turn(`Bip01_${S}_Finger0`, 0.28);
    turn(`Bip01_${S}_Finger01`, 0.3);
  }
}

/** Triangles of the chosen materials as an indexed mesh, in metres, on our bones. */
function extract(file, materials) {
  const root = readFbx(file);
  let mesh;
  root.traverse((o) => o.isSkinnedMesh && (mesh = o));
  const map = boneMap(root, mesh.skeleton.bones);
  curlFingers(root);
  mesh.skeleton.update();
  const geo = mesh.geometry, pos = geo.attributes.position, nor = geo.attributes.normal, uv = geo.attributes.uv;
  const si = geo.attributes.skinIndex, sw = geo.attributes.skinWeight;
  const v = new THREE.Vector3(), n = new THREE.Vector3(), t = new THREE.Vector3();
  const keys = new Map();
  const verts = [], index = [], part = [];
  for (const g of geo.groups) {
    const p = materials.findIndex((re) => re.test(mesh.material[g.materialIndex].name));
    if (p < 0) continue;
    for (let i = g.start; i < g.start + g.count; i++) {
      mesh.getVertexPosition(i, v).applyMatrix4(mesh.matrixWorld);
      // The normal through the same skinning: the difference between two skinned points.
      n.fromBufferAttribute(nor, i);
      t.fromBufferAttribute(pos, i).addScaledVector(n, 0.01);
      const keep = [pos.getX(i), pos.getY(i), pos.getZ(i)];
      pos.setXYZ(i, t.x, t.y, t.z);
      mesh.getVertexPosition(i, t).applyMatrix4(mesh.matrixWorld);
      pos.setXYZ(i, ...keep);
      n.subVectors(t, v).normalize();
      const w = new Map();
      for (let k = 0; k < 4; k++) {
        const x = sw.getComponent(i, k);
        if (x > 0) w.set(map[si.getComponent(i, k)], (w.get(map[si.getComponent(i, k)]) ?? 0) + x);
      }
      const bw = [...w].sort((a, b) => b[1] - a[1]).slice(0, 4);
      const sum = bw.reduce((s, x) => s + x[1], 0) || 1;
      const vert = { p: [v.x * CM, v.y * CM, v.z * CM], n: n.toArray(), uv: [uv.getX(i), 1 - uv.getY(i)], b: bw.map((x) => x[0]), w: bw.map((x) => x[1] / sum) };
      const key = [...vert.p.map((x) => x.toFixed(5)), ...vert.uv.map((x) => x.toFixed(5)), ...vert.n.map((x) => x.toFixed(2)), p].join();
      let id = keys.get(key);
      if (id === undefined) {
        id = verts.push(vert) - 1;
        keys.set(key, id);
      }
      index.push(id);
      if ((i - g.start) % 3 === 2) part.push(p);
    }
  }
  return { root, verts, index, part };
}

/** Rest positions of our bones (metres). */
export function restJoints(file) {
  const find = boneFinder(readFbx(file));
  return BONES.map((b) => find(BIPED[b]).getWorldPosition(new THREE.Vector3()).multiplyScalar(CM).toArray());
}

/** Which part of the kit a body vertex belongs to, from its place in the (tidy) texture layout. */
export const ZONE = { skin: 0, shirt: 1, shorts: 2, socks: 3, boots: 4 };
function zoneOf([u, v]) {
  const m = u > 0.5 ? 1 - u : u; // the layout is symmetrical
  if (m > 0.355 && v < 0.85) return ZONE.shirt;
  if (m > 0.318 && v < 0.31) return ZONE.shirt; // under the sleeve
  if (m > 0.262 && v > 0.3 && v < 0.62) return ZONE.shirt; // sleeve
  if (m < 0.32 && v < 0.2045) return ZONE.shorts;
  if (m > 0.285 && v < 0.31) return ZONE.shorts;
  if (m < 0.265 && v < 0.305) return ZONE.skin; // knees
  if (m < 0.26 && v < 0.56) return ZONE.socks;
  if (m < 0.2625 && v > 0.6 && !(m > 0.235 && v > 0.854 && v < 0.882)) return ZONE.skin; // arms and hands
  return ZONE.boots;
}

export function buildBody(file) {
  const { verts, index } = extract(file, [/body/]);
  // One zone per separate piece of the texture layout (by its average place), so no triangle ever
  // mixes two parts of the kit.
  const at = verts.map((_, i) => i);
  const root = (i) => {
    while (at[i] !== i) i = at[i] = at[at[i]];
    return i;
  };
  const same = new Map(); // vertices split only by their shading belong together
  verts.forEach((v, i) => {
    const k = [...v.p, ...v.uv].map((x) => x.toFixed(4)).join();
    if (same.has(k)) at[root(i)] = root(same.get(k));
    else same.set(k, i);
  });
  for (let t = 0; t < index.length; t += 3) for (const k of [1, 2]) at[root(index[t + k])] = root(index[t]);
  const pieces = new Map();
  verts.forEach((v, i) => {
    const p = pieces.get(root(i)) ?? { u: 0, v: 0, n: 0 };
    p.u += v.uv[0]; p.v += v.uv[1]; p.n++;
    pieces.set(root(i), p);
  });
  verts.forEach((v, i) => {
    const p = pieces.get(root(i));
    v.zone = zoneOf([p.u / p.n, p.v / p.n]);
  });
  return { verts, index, collar: collarOf(verts) };
}

/** Height of the shirt collar around the neck (by angle), to fit the heads inside it. */
function collarOf(verts) {
  const ring = verts.filter((v) => v.zone === ZONE.shirt && Math.abs(v.uv[0] - 0.5) < 0.05 && Math.abs(v.uv[1] - 0.473) < 0.035);
  const bins = Array.from({ length: 24 }, () => -Infinity);
  for (const v of ring) {
    const b = Math.floor(((Math.atan2(v.p[0], v.p[2] + 0.015) / (2 * Math.PI) + 1) % 1) * 24);
    bins[b] = Math.max(bins[b], v.p[1]);
  }
  const at = (i) => bins[((i % 24) + 24) % 24];
  return Array.from({ length: 24 }, (_, i) => (Number.isFinite(at(i)) ? at(i) : (at(i - 1) + at(i + 1)) / 2));
}

/**
 * A head (with neck and hair) for the shared body. Skin that would end up under the shirt is cut
 * away, and the neck is extended a few centimetres down inside the collar so no gap ever shows.
 */
export function buildHead(file, collar) {
  const src = extract(file, [/head/, /opacity/]);
  const collarAt = (p) => {
    const a = ((Math.atan2(p[0], p[2] + 0.015) / (2 * Math.PI) + 1) % 1) * 24 - 0.5;
    const i = Math.floor(a), f = a - i;
    return collar[(i + 24) % 24] * (1 - f) + collar[(i + 25) % 24] * f;
  };
  const inMouth = (v) => v.uv[0] < 0.36 && v.uv[1] > 0.6; // eyes, teeth and tongue share a corner of the texture
  const verts = [], index = { skin: [], hair: [] };
  const remap = new Map();
  const use = (i) => {
    if (!remap.has(i)) remap.set(i, verts.push(src.verts[i]) - 1);
    return remap.get(i);
  };
  // Loose hair is made of flat strips: light it like the round head it covers, not like paper.
  const hairVerts = new Set();
  src.part.forEach((p, t) => p === 1 && [0, 1, 2].forEach((k) => hairVerts.add(src.index[t * 3 + k])));
  for (const i of hairVerts) {
    const v = src.verts[i], d = [v.p[0], (v.p[1] - 1.68) * 0.9, v.p[2] - 0.02];
    const l = Math.hypot(...d) || 1;
    v.n = d.map((x) => x / l);
  }
  for (let t = 0; t < src.index.length; t += 3) {
    const tri = [src.index[t], src.index[t + 1], src.index[t + 2]];
    const vs = tri.map((i) => src.verts[i]);
    const opacity = src.part[t / 3] === 1;
    if (!opacity && vs.every((v) => v.p[1] < collarAt(v.p) - 0.012)) continue; // under the shirt
    if (!opacity && vs.some((v) => v.p[1] < 1.4 || Math.abs(v.p[0]) > 0.14)) continue; // stray shoulder skin
    (opacity ? index.hair : index.skin).push(...tri.map(use));
  }
  // Where the neck goes into the shirt it is drawn in a little, so that skin never pokes through.
  for (const i of new Set(index.skin)) {
    const v = verts[i], under = collarAt(v.p) + 0.012 - v.p[1];
    if (under <= 0 || Math.hypot(v.p[0], v.p[2] + 0.015) > 0.14) continue;
    const k = 1 - Math.min(1, under / 0.02) * 0.1;
    v.p = [v.p[0] * k, v.p[1], (v.p[2] + 0.012) * k - 0.012];
  }
  // Open edges at the bottom of the neck → a skirt of skin that goes down inside the collar.
  const place = (i) => verts[i].p.map((x) => x.toFixed(4)).join();
  const edges = new Map();
  for (let t = 0; t < index.skin.length; t += 3) {
    for (let k = 0; k < 3; k++) {
      const a = index.skin[t + k], b = index.skin[t + ((k + 1) % 3)];
      const key = [place(a), place(b)].sort().join("|");
      edges.set(key, edges.has(key) ? null : [a, b]);
    }
  }
  const low = new Map();
  const lower = (i) => {
    if (!low.has(i)) {
      const v = verts[i];
      const k = 0.94;
      low.set(i, verts.push({ ...v, p: [v.p[0] * k, v.p[1] - 0.055, (v.p[2] + 0.012) * k - 0.012], b: [3], w: [1] }) - 1);
    }
    return low.get(i);
  };
  let skirt = 0;
  for (const e of edges.values()) {
    if (!e) continue;
    const [a, b] = e, va = verts[a], vb = verts[b];
    if (inMouth(va) || inMouth(vb)) continue;
    if ([va, vb].some((v) => v.p[1] > collarAt(v.p) + 0.06 || Math.hypot(v.p[0], v.p[2] + 0.015) > 0.13)) continue;
    const la = lower(a), lb = lower(b);
    index.skin.push(b, a, la, b, la, lb);
    skirt++;
  }
  return { verts, index, skirt };
}

export { BONES, PARENT };
