// Worker: converts one motion file at a time for build.mjs.
import { join } from "node:path";
import { parentPort, workerData } from "node:worker_threads";

import { CLIPS } from "./clips.mjs";
import { gait, Retarget } from "./motion.mjs";
import { BONES } from "./skeleton.mjs";

const { cache, body } = workerData;
const rt = new Retarget(body);

/** Which feet carry weight at a moment (1 = left, 2 = right): on the ground and not moving over it. */
function feetAt(s, t, ground, wrap) {
  const dt = 0.02;
  const a = rt.forward(s.pose(wrap(t - dt))), b = rt.forward(s.pose(wrap(t + dt)));
  let bits = 0;
  for (const [side, bit] of [["L", 1], ["R", 2]]) {
    const low = Math.min(b[side].heel.y, b[side].toe.y);
    const k = b[side].heel.y < b[side].toe.y ? "heel" : "toe";
    const vx = (b[side][k].x - a[side][k].x) / (2 * dt) - ground.x, vz = (b[side][k].z - a[side][k].z) / (2 * dt) - ground.z;
    if (low < 0.045 && Math.hypot(vx, vz) < 0.75) bits |= bit;
  }
  return bits;
}

function convert(c) {
  const file = c.mixamo ? join("public/models/players", `${c.mixamo}.fbx`) : join(cache, "anim", `${c.rocketbox}.fbx`);
  const s = rt.open(file);
  const from = c.from ?? 0, to = Math.min(c.to ?? s.duration, s.duration), T = to - from;
  const loop = Boolean(c.loop || c.gait);
  let start = from, info = {}, plants = null;
  if (c.gait) {
    const g = gait(rt, s, from, to);
    start = from + g.plant.L.from * T; // every running clip starts as the left foot lands
    const rel = (p) => (p.from - g.plant.L.from + 1) % 1;
    plants = [[0, g.plant.L.length], [rel(g.plant.R), g.plant.R.length]];
    info = { speed: +g.speed.toFixed(3), stride: +(g.stride / c.gait).toFixed(3), cycles: c.gait, heading: +Math.atan2(g.heading.x, g.heading.z).toFixed(4) };
  }
  const fps = c.fps ?? 30;
  const n = loop ? Math.max(8, Math.round(T * fps)) : Math.round(T * fps) + 1;
  const wrap = (t) => (loop ? from + ((((t - from) % T) + T) % T) : t);
  const a = s.pose(from).p, b = s.pose(to).p; // drift over the clip (walking about)
  const rot = new Int16Array(n * BONES.length * 4), pos = new Float32Array(n * 3), feet = new Uint8Array(n);
  let prev = null;
  for (let i = 0; i < n; i++) {
    const t = wrap(loop ? start + (T * i) / n : from + (T * i) / (n - 1));
    const pose = s.pose(t);
    pose.q.forEach((q, k) => {
      if (prev && q.dot(prev[k]) < 0) q.set(-q.x, -q.y, -q.z, -q.w); // smooth blending between frames
      [q.x, q.y, q.z, q.w].forEach((x, j) => (rot[(i * BONES.length + k) * 4 + j] = Math.round(x * 32767)));
    });
    prev = pose.q;
    // Loops stay where they are (their sway is kept). In one-off movements the hips stay over the
    // player's position: the match decides how he travels.
    const f = (t - from) / T;
    const drift = loop ? [a.x + (b.x - a.x) * f, a.z + (b.z - a.z) * f] : [pose.p.x, pose.p.z];
    pos.set([pose.p.x - drift[0], pose.p.y, pose.p.z - drift[1]], i * 3);
    if (plants) {
      const inside = ([p, l]) => ((((i + 0.5) / n - p) % 1) + 1) % 1 < l;
      feet[i] = (inside(plants[0]) ? 1 : 0) | (inside(plants[1]) ? 2 : 0);
    } else feet[i] = feetAt(s, t, { x: 0, z: 0 }, wrap);
  }
  if (loop) {
    // Centre the sway: the player's position is the middle of the movement.
    for (const k of [0, 2]) {
      let m = 0;
      for (let i = 0; i < n; i++) m += pos[i * 3 + k] / n;
      for (let i = 0; i < n; i++) pos[i * 3 + k] -= m;
    }
  }
  return { meta: { name: c.name, frames: n, duration: +T.toFixed(4), loop, ...info, ...(c.contact !== undefined ? { contact: +(c.contact - from).toFixed(3) } : {}) }, rot, pos, feet };
}

parentPort.on("message", (i) => parentPort.postMessage({ i, ...convert(CLIPS[i]) }));
parentPort.postMessage({ ready: true });
