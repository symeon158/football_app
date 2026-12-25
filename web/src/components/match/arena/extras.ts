/**
 * The ball, the streak behind a hard shot, the name over the player on the ball (or the one the
 * user steers), the rings under their feet, and the confetti after a goal. Browser-only (three.js).
 */
import * as THREE from "three";

import type { Vec } from "@/lib/match3d/director";
import type { Stage } from "@/lib/match3d/stage";

/** A real ball has a radius of 11 cm; a touch more reads better on a screen. */
export const BALL_R = 0.125;

/** The classic ball: 12 black pentagons, 20 white hexagons, seams — computed, so sharp at any distance. */
function ballMaterial() {
  const p = (1 + Math.sqrt(5)) / 2, q = 1 / p;
  const pents: number[][] = [], hexes: number[][] = [];
  for (const a of [1, -1]) {
    for (const b of [1, -1]) {
      pents.push([0, a, b * p], [a, b * p, 0], [b * p, 0, a]);
      hexes.push([a * q, 0, b * p], [0, b * p, a * q], [b * p, a * q, 0]);
      for (const c of [1, -1]) hexes.push([a, b, c]);
    }
  }
  const list = (v: number[][], k: number) =>
    v.map((x) => {
      const l = Math.hypot(...x) / k;
      return `vec3(${x.map((n) => (n / l).toFixed(5)).join(",")})`;
    }).join(",");
  const m = new THREE.MeshStandardMaterial({ color: "#ffffff", roughness: 0.38, envMapIntensity: 1.1 });
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>\nvarying vec3 vBall;").replace("#include <begin_vertex>", "#include <begin_vertex>\nvBall = position;");
    sh.fragmentShader = sh.fragmentShader
      .replace("#include <common>", `#include <common>
        varying vec3 vBall;
        // Directions to the panels; pentagons lie a little further out than hexagons.
        const vec3 PENT[12] = vec3[12](${list(pents, 0.97417)});
        const vec3 HEX[20] = vec3[20](${list(hexes, 1)});`)
      .replace("#include <map_fragment>", `
        vec3 bv = normalize(vBall);
        float best = 0., second = 0., pent = 0.;
        for (int i = 0; i < 12; i++) pent = max(pent, dot(bv, PENT[i]));
        for (int i = 0; i < 20; i++) { float h = dot(bv, HEX[i]); if (h > best) { second = best; best = h; } else second = max(second, h); }
        float blur = clamp(length(fwidth(bv)) * .6, .004, .2);
        float black = smoothstep(-blur, blur, pent - best);
        float edge = min(abs(pent - best), best - second);
        float seam = (1. - smoothstep(.004, .012 + blur, edge)) * clamp(.03 / blur, 0., 1.);
        diffuseColor.rgb = mix(mix(vec3(.93, .94, .95), vec3(.018, .02, .026), black), vec3(.12), seam * .55);`);
  };
  m.customProgramCacheKey = () => "match-ball-1";
  return m;
}

export class MatchBall {
  readonly group = new THREE.Group();
  readonly at = new THREE.Vector3();
  private readonly mesh: THREE.Mesh<THREE.SphereGeometry, THREE.MeshStandardMaterial>;
  private readonly spot: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
  private readonly last = new THREE.Vector3();
  private readonly axis = new THREE.Vector3(1, 0, 0);
  private readonly q = new THREE.Quaternion();
  private rate = 0;
  /** Into the hands and out of them the ball glides, it does not jump: what is left of the way. */
  private readonly slip = new THREE.Vector3();
  private inHands = false;
  private cuts = -1;

  constructor(shadows: boolean) {
    this.mesh = new THREE.Mesh(new THREE.SphereGeometry(1, 32, 20), ballMaterial());
    this.mesh.castShadow = shadows;
    const c = document.createElement("canvas");
    c.width = c.height = 32;
    const g = c.getContext("2d")!, r = g.createRadialGradient(16, 16, 1, 16, 16, 16);
    r.addColorStop(0, "rgba(0,0,0,.8)");
    r.addColorStop(0.5, "rgba(0,0,0,.35)");
    r.addColorStop(1, "rgba(0,0,0,0)");
    g.fillStyle = r;
    g.fillRect(0, 0, 32, 32);
    this.spot = new THREE.Mesh(
      new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(c), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3 }),
    );
    this.spot.renderOrder = 2;
    this.group.add(this.mesh, this.spot);
  }

  setShadows(on: boolean) {
    this.mesh.castShadow = on;
  }

  /** `hands`: where a goalkeeper holds it. `px`: metres per pixel at the ball (it never gets smaller than a few pixels). */
  update(dt: number, stage: Stage, hands: { x: number; y: number; z: number } | null, px: number) {
    const b = stage.ball, r = Math.max(BALL_R, Math.min(0.24, px * 3.4));
    if (hands) this.at.set(hands.x, hands.y, hands.z);
    else this.at.set(b.pos.x, Math.max(r, b.y + (r - 0.11)), b.pos.z);
    if (stage.cuts !== this.cuts) this.slip.set(0, 0, 0);
    else if (Boolean(hands) !== this.inHands) this.slip.copy(this.last).sub(this.at).clampLength(0, 1.6);
    else this.slip.multiplyScalar(Math.exp(-dt * 20));
    this.cuts = stage.cuts;
    this.inHands = Boolean(hands);
    this.at.add(this.slip);
    const dx = this.at.x - this.last.x, dz = this.at.z - this.last.z, d = Math.hypot(dx, dz);
    // It rolls over the grass and keeps some of that spin in the air.
    if (!hands && d > 1e-4 && d < 3 && dt > 0) {
      this.axis.set(dz / d, 0, -dx / d);
      this.rate = b.y < 0.2 ? d / r / dt : this.rate * Math.exp(-dt * 0.4);
    } else if (d <= 1e-4 || hands) this.rate = 0;
    if (dt > 0) this.mesh.quaternion.premultiply(this.q.setFromAxisAngle(this.axis, Math.min(2.6, Math.min(this.rate, 45) * dt)));
    this.last.copy(this.at);
    this.mesh.position.copy(this.at);
    this.mesh.scale.setScalar(r);
    this.spot.position.set(this.at.x, 0.016, this.at.z);
    const h = Math.max(0, this.at.y - r);
    this.spot.scale.setScalar(r * 3.2 + h * 0.25);
    this.spot.material.opacity = 0.75 / (1 + h * 2.2);
  }

  dispose() {
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
    this.spot.geometry.dispose();
    this.spot.material.map?.dispose();
    this.spot.material.dispose();
  }
}

/* ------------------------------------------------------------------ streak */

const POINTS = 18;

/** A faint streak behind a hard shot, so the eye can follow it. */
export class Streak {
  readonly mesh: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private readonly trail: THREE.Vector3[] = [];
  private readonly pos = new Float32Array(POINTS * 2 * 3);
  private readonly a = new THREE.Vector3();
  private readonly b = new THREE.Vector3();

  constructor() {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(this.pos, 3));
    const fade = new Float32Array(POINTS * 2), index: number[] = [];
    for (let i = 0; i < POINTS; i++) {
      fade[i * 2] = fade[i * 2 + 1] = 1 - i / (POINTS - 1);
      if (i) index.push(i * 2 - 2, i * 2 - 1, i * 2, i * 2, i * 2 - 1, i * 2 + 1);
    }
    g.setAttribute("fade", new THREE.BufferAttribute(fade, 1));
    g.setIndex(index);
    const m = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, side: THREE.DoubleSide,
      vertexShader: "attribute float fade; varying float vFade; void main() { vFade = fade; gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.); }",
      fragmentShader: "varying float vFade; void main() { gl_FragColor = vec4(1., 1., 1., vFade * vFade * vFade * .24); }",
    });
    this.mesh = new THREE.Mesh(g, m);
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
    this.mesh.renderOrder = 4;
  }

  update(dt: number, fast: boolean, ball: THREE.Vector3, camera: THREE.Camera) {
    const t = this.trail;
    if (dt > 0) {
      if (fast) t.unshift(ball.clone());
      else t.length = Math.max(0, t.length - 2);
      if (t.length > POINTS) t.length = POINTS;
      if (t.length > 1 && t[0].distanceTo(t[1]) > 4) t.length = 0; // a cut
    }
    this.mesh.visible = t.length > 2;
    if (!this.mesh.visible) return;
    for (let i = 0; i < POINTS; i++) {
      const p = t[Math.min(i, t.length - 1)], n = t[Math.min(i + 1, t.length - 1)], m = t[Math.max(0, Math.min(i, t.length - 1) - 1)];
      this.a.subVectors(m, n);
      this.b.subVectors(camera.position, p).cross(this.a).normalize().multiplyScalar(BALL_R * 0.7 * (1 - i / POINTS));
      this.pos.set([p.x + this.b.x, p.y + this.b.y, p.z + this.b.z, p.x - this.b.x, p.y - this.b.y, p.z - this.b.z], i * 6);
    }
    this.mesh.geometry.getAttribute("position").needsUpdate = true;
  }

  dispose() {
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
  }
}

/* ------------------------------------------------------------------- rings */

/** On the grass, in a match played by hand: a ring under the player the user steers, a small one under the team-mate his pass would go to. */
export class Marks {
  readonly group = new THREE.Group();
  private readonly me = ring(0.5, 0.64, "#ffd34d", 0.95);
  private readonly mate = ring(0.4, 0.48, "#ffffff", 0.75);
  private t = 0;

  constructor() {
    this.group.add(this.me, this.mate);
    this.group.visible = false;
  }

  update(stage: Stage, dt: number) {
    const p = stage.pointer, me = p ? stage.agents[p.player] : null, mate = p && p.mate >= 0 ? stage.agents[p.mate] : null;
    this.group.visible = me !== null;
    this.mate.visible = mate !== null;
    this.t += dt;
    if (me) this.me.position.set(me.pos.x, 0.03, me.pos.z);
    if (mate) this.mate.position.set(mate.pos.x, 0.03, mate.pos.z);
    this.me.scale.setScalar(1 + 0.05 * Math.sin(this.t * 6));
  }

  dispose() {
    for (const m of [this.me, this.mate]) {
      m.geometry.dispose();
      m.material.dispose();
    }
  }
}

function ring(inner: number, outer: number, colour: string, opacity: number) {
  const m = new THREE.Mesh(
    new THREE.RingGeometry(inner, outer, 48).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ color: colour, transparent: true, opacity, depthWrite: false, fog: false, toneMapped: false, polygonOffset: true, polygonOffsetFactor: -4 }),
  );
  m.renderOrder = 3;
  return m;
}

/* ---------------------------------------------------------------- name tag */

const TAG = { w: 512, h: 144 };

function tagPicture(name: string, colour: string) {
  const c = document.createElement("canvas");
  c.width = TAG.w;
  c.height = TAG.h;
  const g = c.getContext("2d")!;
  g.font = "800 60px system-ui, 'Segoe UI', sans-serif";
  const label = name.length > 18 ? `${name.slice(0, 17)}…` : name;
  const w = Math.min(TAG.w - 8, g.measureText(label).width + 64), x = (TAG.w - w) / 2;
  g.fillStyle = "rgba(6,10,18,.8)";
  g.beginPath();
  g.roundRect(x, 6, w, 86, 16);
  g.fill();
  g.fillStyle = colour;
  g.beginPath();
  g.roundRect(x, 6, 14, 86, [16, 0, 0, 16]);
  g.fill();
  g.beginPath(); // the pointer
  g.moveTo(TAG.w / 2 - 20, 104);
  g.lineTo(TAG.w / 2 + 20, 104);
  g.lineTo(TAG.w / 2, 138);
  g.closePath();
  g.fill();
  g.strokeStyle = "rgba(255,255,255,.9)";
  g.lineWidth = 4;
  g.stroke();
  g.fillStyle = "#ffffff";
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.fillText(label, TAG.w / 2 + 6, 51);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** The name over the player on the ball; in a match played by hand, over the player under control. */
export class NameTag {
  readonly sprite = new THREE.Sprite(new THREE.SpriteMaterial({ transparent: true, depthTest: false, depthWrite: false, fog: false, toneMapped: false }));
  private readonly pictures = new Map<string, THREE.Texture>();
  private shown = "";
  private o = 0;

  constructor(private readonly colours: { home: string; away: string }) {
    this.sprite.renderOrder = 10;
    this.sprite.center.set(0.5, 0);
    this.sprite.visible = false;
  }

  /** `height`: how many metres tall the label must be to stay readable. */
  update(dt: number, stage: Stage, on: boolean, head: (i: number, out: THREE.Vector3) => THREE.Vector3, heightAt: (p: THREE.Vector3) => number, part: number) {
    const i = stage.pointer === undefined ? stage.ball.owner : (stage.pointer?.player ?? null), a = i === null ? null : stage.agents[i];
    this.o = Math.max(0, Math.min(1, this.o + (a && on ? dt * 7 : -dt * 5)));
    const s = this.sprite;
    s.visible = this.o > 0.02 && Boolean(a);
    if (!a || i === null || !s.visible) return;
    const key = `${a.side}${a.name}`;
    if (key !== this.shown) {
      this.shown = key;
      let p = this.pictures.get(key);
      if (!p) this.pictures.set(key, (p = tagPicture(a.name.trim().split(/\s+/).pop() ?? a.name, this.colours[a.side])));
      s.material.map = p;
      s.material.needsUpdate = true;
      this.o = Math.min(this.o, 0.3);
    }
    head(i, s.position);
    const h = heightAt(s.position) * part;
    s.position.y += 0.24;
    s.scale.set((h * TAG.w) / TAG.h, h, 1);
    s.material.opacity = this.o;
  }

  dispose() {
    this.pictures.forEach((p) => p.dispose());
    this.sprite.material.dispose();
  }
}

/* ---------------------------------------------------------------- confetti */

const PIECES = 700;

/** Paper in the scoring side's colours, thrown from the stand behind the goal. */
export class Confetti {
  readonly mesh: THREE.InstancedMesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
  private readonly seeds = Array.from({ length: PIECES }, () => ({ x: Math.random() - 0.5, z: Math.random() - 0.5, y: Math.random(), v: 0.7 + Math.random() * 0.8, r: Math.random() * 40 }));
  private readonly o = new THREE.Object3D();
  private side = "";
  private spot: Vec = { x: 0, z: 0 };

  constructor(private readonly colours: { home: string; away: string }) {
    this.mesh = new THREE.InstancedMesh(new THREE.PlaneGeometry(0.085, 0.055), new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }), PIECES);
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
  }

  update(stage: Stage, eye: THREE.Vector3) {
    const t = stage.sinceGoal, m = this.mesh;
    m.visible = t < 7;
    if (!m.visible) return;
    if (this.side !== stage.possession || !m.instanceColor) {
      this.side = stage.possession;
      const c = new THREE.Color(), palette = [this.colours[stage.possession], "#ffffff", this.colours[stage.possession], "#ffd34d"];
      for (let i = 0; i < PIECES; i++) m.setColorAt(i, c.set(palette[i % palette.length]));
      if (m.instanceColor) m.instanceColor.needsUpdate = true;
    }
    const p = stage.party ?? this.spot;
    this.spot = p;
    this.seeds.forEach((s, i) => {
      const y = 1.5 + s.y * 13 - t * 1.7 * s.v;
      this.o.position.set(p.x + s.x * 26 + Math.sin(t * 1.4 + s.r) * 0.5, Math.max(0.02, y), p.z + s.z * 24 + Math.cos(t * 1.1 + s.r) * 0.4);
      const turn = y > 0.02 ? t : 0;
      this.o.rotation.set(y > 0.02 ? turn * 4.2 + s.r : Math.PI / 2, turn * 2.6 + s.r, 0);
      // Nothing flutters right in front of the lens.
      const clear = Math.max(0, Math.min(1, (this.o.position.distanceTo(eye) - 6) / 3));
      this.o.scale.setScalar(Math.min(1, t * 3) * Math.min(1, Math.max(0, 7 - t)) * clear);
      this.o.updateMatrix();
      m.setMatrixAt(i, this.o.matrix);
    });
    m.instanceMatrix.needsUpdate = true;
  }

  dispose() {
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
    this.mesh.dispose();
  }
}
