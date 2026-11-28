// Measures when each animation meets the ball, for the "contact" values in public/models/players/manifest.json.
// Usage (from web/): node scripts/anim-timing.mjs "Soccer Pass.fbx" "Header.fbx" …
// Kicks: peak foot speed (rightFoot / leftFoot). Headers: head. Dives: lateral. Tackles: lowest.
import fs from "fs";
import * as THREE from "three";
import { FBXLoader } from "three/examples/jsm/loaders/FBXLoader.js";
globalThis.self = globalThis; globalThis.window = globalThis;
const dir = "public/models/players/";
const files = process.argv.slice(2);
const res = {};
for (const f of files) {
  const buf = fs.readFileSync(dir + f);
  const g = new FBXLoader().parse(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.length), "");
  const clip = g.animations[0];
  const mixer = new THREE.AnimationMixer(g);
  mixer.clipAction(clip).play();
  const find = (n) => { let r = null; g.traverse((o) => { if (!r && o.name.replace(/[^a-z]/gi, "").toLowerCase().endsWith(n)) r = o; }); return r; };
  const parts = { rf: find("righttoebase") ?? find("rightfoot"), lf: find("lefttoebase") ?? find("leftfoot"), head: find("headtopend") ?? find("head"), hips: find("hips") };
  const dt = 1 / 60, v = new THREE.Vector3();
  let prev = null, best = { rf: [0, 0], lf: [0, 0], head: [0, 0], lat: [0, 0] }, low = [Infinity, 0];
  for (let t = 0; t <= clip.duration; t += dt) {
    mixer.setTime(t); g.updateMatrixWorld(true);
    const p = Object.fromEntries(Object.entries(parts).map(([k, o]) => [k, o.getWorldPosition(new THREE.Vector3())]));
    if (prev) {
      for (const k of ["rf", "lf", "head"]) { const s = v.subVectors(p[k], prev[k]).length() / dt; if (s > best[k][0]) best[k] = [s, t]; }
      const lat = Math.abs(p.hips.x - prev.hips.x) / dt; if (lat > best.lat[0]) best.lat = [lat, t];
    }
    if (p.hips.y < low[0]) low = [p.hips.y, t];
    prev = p;
  }
  const r2 = (x) => Math.round(x * 100) / 100;
  res[f] = { dur: r2(clip.duration), rightFoot: r2(best.rf[1]), leftFoot: r2(best.lf[1]), footSpeed: [Math.round(best.rf[0]), Math.round(best.lf[0])], head: r2(best.head[1]), lateral: r2(best.lat[1]), lowest: r2(low[1]) };
}
for (const [k, v] of Object.entries(res)) console.log(k.padEnd(30), JSON.stringify(v));
