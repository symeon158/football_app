// Turns motion-capture files (Rocketbox and Mixamo) into clips for the footballer skeleton.
import { boneFinder, readFbx, THREE } from "./fbx.mjs";
import { BIPED, BONES, MIXAMO, PARENT } from "./skeleton.mjs";

const CM = 0.01;
const Q = THREE.Quaternion, V = THREE.Vector3;
const ix = Object.fromEntries(BONES.map((b, i) => [b, i]));

/**
 * What the sources' poses are measured against. Rocketbox animations: the avatars' own rest pose
 * (same skeleton). Mixamo: the file's T-pose; our arms and legs are first turned to that T-pose.
 */
export class Retarget {
  constructor(avatarFile) {
    const find = boneFinder(readFbx(avatarFile));
    this.joints = BONES.map((b) => find(BIPED[b]).getWorldPosition(new V()).multiplyScalar(CM));
    this.bipedRef = BONES.map((b) => find(BIPED[b]).getWorldQuaternion(new Q()).invert());
    this.knuckle = { L: find("Bip01_L_Finger2").getWorldPosition(new V()).multiplyScalar(CM), R: find("Bip01_R_Finger2").getWorldPosition(new V()).multiplyScalar(CM) };
    this.leg = this.joints[ix.thighL].distanceTo(this.joints[ix.calfL]) + this.joints[ix.calfL].distanceTo(this.joints[ix.footL]);
    this.ankle = this.joints[ix.footL].y;
  }

  open(file) {
    const root = readFbx(file);
    const find = boneFinder(root);
    const biped = Boolean(find("Bip01_Pelvis"));
    const names = biped ? BIPED : MIXAMO;
    const bones = BONES.map((b) => find(names[b]));
    const missing = BONES.filter((_, i) => !bones[i]);
    if (missing.length) throw new Error(`${file}: no ${missing.join(", ")}`);
    const at = (o) => o.getWorldPosition(new V()).multiplyScalar(CM);
    const refInv = biped ? this.bipedRef : bones.map((b) => b.getWorldQuaternion(new Q()).invert());
    // Mixamo: how far each of our limbs turns to match the file's T-pose.
    const align = BONES.map(() => new Q());
    const src = bones.map(at);
    if (!biped) {
      const dir = (a, b) => new V().subVectors(b, a).normalize();
      const pairs = [["armL", "foreL"], ["foreL", "handL"], ["armR", "foreR"], ["foreR", "handR"], ["thighL", "calfL"], ["calfL", "footL"], ["footL", "toeL"], ["thighR", "calfR"], ["calfR", "footR"], ["footR", "toeR"]];
      for (const [a, b] of pairs) align[ix[a]].setFromUnitVectors(dir(this.joints[ix[a]], this.joints[ix[b]]), dir(src[ix[a]], src[ix[b]]));
      for (const S of ["L", "R"]) {
        const m = find(`${S === "L" ? "Left" : "Right"}HandMiddle1`);
        if (m) align[ix[`hand${S}`]].setFromUnitVectors(dir(this.joints[ix[`hand${S}`]], this.knuckle[S]), dir(src[ix[`hand${S}`]], at(m)));
        else align[ix[`hand${S}`]].copy(align[ix[`fore${S}`]]);
        align[ix[`toe${S}`]].copy(align[ix[`foot${S}`]]);
      }
    }
    // Sizes: the source's legs → ours.
    const calf = at(bones[ix.calfL]);
    const leg = at(bones[ix.thighL]).distanceTo(calf) + calf.distanceTo(at(bones[ix.footL]));
    const scale = this.leg / leg;
    const ankleSrc = biped ? this.ankle / scale : src[ix.footL].y;
    const clip = root.animations[0];
    const mixer = new THREE.AnimationMixer(root);
    mixer.clipAction(clip).play();
    const world = BONES.map(() => new Q());
    /** Pose at time t: local rotations and the pelvis position (metres, with any walking about). */
    const pose = (t) => {
      mixer.setTime(Math.min(Math.max(0, t), clip.duration - 1e-4));
      root.updateMatrixWorld(true);
      bones.forEach((b, i) => b.getWorldQuaternion(world[i]).multiply(refInv[i]).multiply(align[i]).normalize());
      const q = BONES.map((_, i) => (PARENT[i] < 0 ? world[i].clone() : world[PARENT[i]].clone().invert().multiply(world[i])).normalize());
      const hip = at(bones[ix.thighL]).add(at(bones[ix.thighR])).multiplyScalar(0.5);
      return { q, p: new V(hip.x * scale, (hip.y - ankleSrc) * scale + this.ankle, hip.z * scale) };
    };
    return { file, duration: clip.duration, pose, biped, scale };
  }

  /** Joint positions of our skeleton in a pose. */
  forward({ q, p }) {
    const w = [], pos = [];
    BONES.forEach((_, i) => {
      if (PARENT[i] < 0) {
        w.push(q[i].clone());
        pos.push(p.clone());
        return;
      }
      const k = PARENT[i];
      w.push(w[k].clone().multiply(q[i]));
      pos.push(new V().subVectors(this.joints[i], this.joints[k]).applyQuaternion(w[k]).add(pos[k]));
    });
    // Soles: a point under the heel and one under the toes.
    const sole = (S) => {
      const f = ix[`foot${S}`], t = ix[`toe${S}`];
      const heel = new V(0, -this.ankle, -0.045).applyQuaternion(w[f]).add(pos[f]);
      const toe = new V(0, -0.0, 0.045).applyQuaternion(w[t]).add(pos[t]);
      return { heel, toe };
    };
    return { pos, w, L: sole("L"), R: sole("R") };
  }
}

/**
 * How a walk or run touches the ground: when each foot is planted, how fast the ground passes and
 * how far one full stride goes. Works for clips that travel and for clips made "in place".
 */
export function gait(rt, src, from = 0, to = src.duration) {
  const N = 240, T = to - from;
  const f = Array.from({ length: N + 1 }, (_, i) => rt.forward(src.pose(from + (T * i) / N)));
  const a = src.pose(from).p, b = src.pose(to).p;
  const travel = new V(b.x - a.x, 0, b.z - a.z);
  const moving = travel.length() > 0.4;
  const low = (S) => f.map((x) => Math.min(x[S].heel.y, x[S].toe.y));
  const feet = {};
  for (const S of ["L", "R"]) {
    const h = low(S), min = Math.min(...h);
    // Velocity of the lower contact point of the foot, frame by frame.
    const vel = Array.from({ length: N }, (_, i) => {
      const k = f[i][S].heel.y < f[i][S].toe.y ? "heel" : "toe";
      return new V().subVectors(f[i + 1][S][k], f[i][S][k]).multiplyScalar(N / T);
    });
    feet[S] = { h, min, vel };
  }
  // In place: the planted foot slides back at the speed the player should be moving.
  let ground = new V();
  if (!moving) {
    const s = [];
    for (const S of ["L", "R"]) feet[S].vel.forEach((v, i) => feet[S].h[i] < feet[S].min + 0.012 && s.push(v));
    s.sort((p, q) => p.length() - q.length());
    const mid = s.slice(Math.floor(s.length * 0.3), Math.ceil(s.length * 0.8));
    ground = mid.reduce((m, v) => m.add(v), new V()).multiplyScalar(1 / Math.max(1, mid.length));
    ground.y = 0;
  }
  const speed = moving ? travel.length() / T : ground.length();
  const heading = moving ? travel.clone().normalize() : ground.clone().multiplyScalar(-1).normalize();
  const plant = {};
  for (const S of ["L", "R"]) {
    const on = feet[S].vel.map((v, i) => feet[S].h[i] < feet[S].min + 0.035 && Math.hypot(v.x - ground.x, v.z - ground.z) < Math.max(0.6, speed * 0.22));
    // Longest planted stretch (the clip loops, so it may wrap around).
    let best = [0, 0];
    for (let i = 0; i < N; i++) {
      if (!on[i] || on[(i + N - 1) % N]) continue;
      let k = 0;
      while (k < N && on[(i + k) % N]) k++;
      if (k > best[1]) best = [i, k];
    }
    plant[S] = { from: best[0] / N, length: best[1] / N };
  }
  return { speed, heading, plant, stride: speed * T, T };
}
