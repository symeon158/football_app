/**
 * The footballers on the pitch: 22 players and the referee, each with a face, a kit with name and
 * number, and natural movement (see lib/match3d/footballer.ts). One body and 16 heads are shared by
 * everybody; each person has their own skeleton pose. Browser-only (three.js, no React).
 */
import * as THREE from "three";

import type { Agent, Vec } from "@/lib/match3d/director";
import { BOOTS as CHOICE } from "@/lib/match3d/look";
import { Footballer, type Surroundings } from "@/lib/match3d/footballer";
import { B, BONES, type Skeleton } from "@/lib/match3d/motion";
import type { Stage } from "@/lib/match3d/stage";

import { hash, kitsFor, paintKit, paintPrints } from "./kits";
import { bodyMaterial, headMaterials, setFace, type BodyControls, type FaceControls, type HeadMaterials } from "./looks";
import type { Head, Squad } from "./squad";

/** Boots: mostly white and black, some bright ones. */
const BOOTS = ["#f4f4f5", "#1b1c20", "#e8f23a", "#f4f4f5", "#ff5a2c", "#26272c", "#37d0f0", "#f4f4f5", "#f0365f", "#1b1c20"];

/**
 * A player keeps his face for life (it comes from his name); within a match no two people on the
 * same side look the same.
 */
export function pickHeads(names: string[], heads: number, taken: number[] = [], chosen: (number | undefined)[] = []): number[] {
  const used = new Set([...taken, ...chosen.filter((c) => c !== undefined)]);
  return names.map((n, k) => {
    if (chosen[k] !== undefined) return chosen[k] % heads; // (he was made with this face)
    let i = hash(n) % heads;
    for (let k = 0; k < heads && used.has(i); k++) i = (i + 1) % heads;
    if (used.size < heads) used.add(i);
    return i;
  });
}

/** Feeds the solved pose straight to the graphics card (no scene-graph bones to walk). */
export class PoseSkeleton extends THREE.Skeleton {
  constructor(private readonly solved: Skeleton) {
    super(BONES.map(() => new THREE.Bone()));
  }
  override update() {
    const m = this.boneMatrices;
    if (!m) return;
    const { wq, wp, joints } = this.solved;
    for (let i = 0; i < BONES.length; i++) {
      const x = wq[i * 4], y = wq[i * 4 + 1], z = wq[i * 4 + 2], w = wq[i * 4 + 3];
      const j = joints[i], o = i * 16;
      const a = 1 - 2 * (y * y + z * z), b = 2 * (x * y - z * w), c = 2 * (x * z + y * w);
      const d = 2 * (x * y + z * w), e = 1 - 2 * (x * x + z * z), f = 2 * (y * z - x * w);
      const g = 2 * (x * z - y * w), h = 2 * (y * z + x * w), k = 1 - 2 * (x * x + y * y);
      m[o] = a; m[o + 1] = d; m[o + 2] = g; m[o + 3] = 0;
      m[o + 4] = b; m[o + 5] = e; m[o + 6] = h; m[o + 7] = 0;
      m[o + 8] = c; m[o + 9] = f; m[o + 10] = k; m[o + 11] = 0;
      m[o + 12] = wp[i * 3] - (a * j[0] + b * j[1] + c * j[2]);
      m[o + 13] = wp[i * 3 + 1] - (d * j[0] + e * j[1] + f * j[2]);
      m[o + 14] = wp[i * 3 + 2] - (g * j[0] + h * j[1] + k * j[2]);
      m[o + 15] = 1;
    }
    if (this.boneTexture) this.boneTexture.needsUpdate = true;
  }
}

/** Soft round shadow where the feet meet the grass. */
function blobTexture() {
  const c = document.createElement("canvas");
  c.width = c.height = 64;
  const g = c.getContext("2d")!;
  const r = g.createRadialGradient(32, 32, 2, 32, 32, 32);
  r.addColorStop(0, "rgba(0,0,0,.75)");
  r.addColorStop(0.45, "rgba(0,0,0,.34)");
  r.addColorStop(1, "rgba(0,0,0,0)");
  g.fillStyle = r;
  g.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
}

/** Everybody's outline, for culling (a dive reaches further than a standing man). */
/** Metres from the grass to the top of the head at size 1. */
const TALL = 1.82;
/** What somebody with a `look` of his own is like: his size, and metres of muscle. */
export const shapeOf = (l: { height: number; build: number }) => ({ size: l.height / 100 / TALL, build: -0.009 + 0.0055 * l.build });

const OUTLINE = new THREE.Sphere(new THREE.Vector3(0, 0.95, 0), 1.7);

/** One person: body and head on one skeleton. `detail`: 0 is the full model, 1 and 2 are simpler ones. */
export function figure(squad: Squad, head: Head, solved: Skeleton, body: THREE.Material, looks: HeadMaterials, detail = 0) {
  const root = new THREE.Group();
  const skeleton = new PoseSkeleton(solved);
  for (const mesh of [new THREE.SkinnedMesh(squad.body.shapes[detail], body), new THREE.SkinnedMesh(head.shapes[detail], looks.length > 1 ? looks : looks[0])]) {
    mesh.bindMode = THREE.DetachedBindMode;
    mesh.bind(skeleton, new THREE.Matrix4());
    mesh.boundingSphere = OUTLINE;
    root.add(mesh);
  }
  return { root, skeleton };
}

export type Person = { agent: Agent; body: Footballer; root: THREE.Group; skeleton: PoseSkeleton; head: Head; size: number; detail: number; /** Sent off. */ gone: boolean; look: BodyControls; face: FaceControls };

/** Pixels per metre in the picture above which a person needs the full model, and the first simpler one: with all effects, and on weaker devices. */
const DETAIL = { rich: [140, 46], plain: [330, 60] };

export type PeopleOptions = { homeTeam: string; awayTeam: string; homeColor: string; awayColor: string; shadows: boolean; /** Pixels across a painted kit. */ cloth: number };

export class People {
  readonly group = new THREE.Group();
  readonly persons: Person[] = [];
  readonly kits: ReturnType<typeof kitsFor>;
  private readonly trash: { dispose(): void }[] = [];
  private readonly blobs: THREE.InstancedMesh;
  private readonly tmp = new THREE.Object3D();
  private readonly around: Surroundings;
  private readonly prints: Record<"home" | "away", THREE.CanvasTexture>;
  private readonly px: number;
  private shaded: boolean;
  /** The card in the referee's hand. */
  private readonly card: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;

  constructor(
    private readonly squad: Squad,
    private readonly stage: Stage,
    o: PeopleOptions,
  ) {
    this.shaded = o.shadows;
    const kits = (this.kits = kitsFor(o.homeTeam, o.awayTeam, o.homeColor, o.awayColor));
    const px = (this.px = o.cloth), plain = Math.min(px, 1024);
    const keep = <T extends { dispose(): void }>(x: T) => (this.trash.push(x), x);
    const maps = {
      home: keep(paintKit(kits.home, o.homeTeam, px)),
      away: keep(paintKit(kits.away, o.awayTeam, px)),
      homeKeeper: keep(paintKit(kits.homeKeeper, o.homeTeam, plain)),
      awayKeeper: keep(paintKit(kits.awayKeeper, o.awayTeam, plain)),
      referee: keep(paintKit(kits.referee, "", 512, false)),
    };
    const team = (side: "home" | "away") => stage.agents.filter((a) => a.side === side);
    const prints = (this.prints = { home: keep(paintPrints(team("home"), px)), away: keep(paintPrints(team("away"), px)) });
    const heads = squad.heads.length;
    const facesOf = (side: "home" | "away") => pickHeads(team(side).map((a) => a.name), heads, [], team(side).map((a) => a.look?.head));
    const faces = { home: facesOf("home"), away: facesOf("away") };
    const add = (agent: Agent, kitName: keyof typeof maps, face: number, print: THREE.Texture | null, cell: number) => {
      const seed = hash(agent.name + agent.index), own = agent.look && shapeOf(agent.look);
      // Natural differences in height: goalkeepers and centre-backs are taller, wingers shorter.
      const size = own?.size ?? 1.0 + ((seed % 100) / 100 - 0.45) * 0.075 + (agent.isKeeper ? 0.045 : 0);
      const head = squad.heads[face];
      const body = new Footballer(agent, squad.clips, squad.skeleton.joints as number[][], size);
      const material = keep(bodyMaterial(squad, { kit: kits[kitName], kitMap: maps[kitName], prints: print, cell, skin: head.skin, build: own?.build ?? ((Math.floor(seed / 100) % 100) / 100) * 0.021 - 0.008 + (agent.isKeeper ? 0.002 : 0), boots: kitName === "referee" ? "#1b1c20" : agent.look ? CHOICE[agent.look.boots % CHOICE.length].colour : BOOTS[seed % BOOTS.length] }));
      const looks = headMaterials(head).map(keep), { root, skeleton } = figure(squad, head, body.skeleton, material, looks);
      root.scale.setScalar(size);
      for (const m of root.children) m.castShadow = m.receiveShadow = o.shadows;
      keep(skeleton);
      this.group.add(root);
      this.persons.push({ agent, body, root, skeleton, head, size, detail: 0, gone: false, look: material.userData as BodyControls, face: looks[0].userData as FaceControls });
    };
    for (const side of ["home", "away"] as const)
      team(side).forEach((a, i) => add(a, a.isKeeper ? `${side}Keeper` : side, faces[side][i], prints[side], i));
    // The referee gets a face nobody else is wearing, if there is one left.
    const free = [...Array(heads).keys()].find((i) => !faces.home.includes(i) && !faces.away.includes(i));
    add(stage.referee, "referee", free ?? hash(o.homeTeam) % heads, null, 0);

    const blob = keep(blobTexture());
    const geo = keep(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2));
    const mat = keep(new THREE.MeshBasicMaterial({ map: blob, transparent: true, opacity: 0.85, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 }));
    this.blobs = new THREE.InstancedMesh(geo, mat, this.persons.length * 3);
    this.blobs.frustumCulled = false;
    this.blobs.renderOrder = 1;
    this.group.add(this.blobs);
    this.card = new THREE.Mesh(keep(new THREE.PlaneGeometry(0.1, 0.14)), keep(new THREE.MeshBasicMaterial({ side: THREE.DoubleSide, toneMapped: false })));
    this.card.visible = false;
    this.group.add(this.card);
    this.around = { ball: stage.ball, onBall: false, arrivalIn: Infinity, cuts: 0, scene: "play", dejected: false };
  }

  /** A substitute has come on for player `i`: his name on the shirt, and another face. */
  substituted(i: number) {
    const p = this.persons[i], side = p.agent.side;
    const mates = this.stage.agents.filter((a) => a.side === side);
    const fresh = paintPrints(mates, this.px); // the names of the whole team are one picture
    this.prints[side].image = fresh.image;
    this.prints[side].needsUpdate = true;
    fresh.dispose();
    const taken = this.persons.filter((q) => q !== p && q.agent.side === side).map((q) => this.squad.heads.indexOf(q.head));
    const [face] = pickHeads([p.agent.name], this.squad.heads.length, taken);
    p.head = this.squad.heads[face];
    const head = p.root.children[1] as THREE.SkinnedMesh;
    const looks = headMaterials(p.head);
    this.trash.push(...looks);
    p.face = looks[0].userData as FaceControls;
    head.geometry = p.head.shapes[p.detail];
    head.material = looks.length > 1 ? looks : looks[0];
    p.look.skin(p.head.skin);
    p.body.wear.sweat = p.body.wear.grass = 0;
  }

  /** Simpler models for people who are small in the picture. `px`: pixels per metre, one metre away from the camera. */
  simplify(eye: THREE.Vector3, px: number, rich: boolean) {
    const need = rich ? DETAIL.rich : DETAIL.plain;
    for (const p of this.persons) {
      const size = px / Math.hypot(eye.x - p.root.position.x, eye.y - 1, eye.z - p.root.position.z);
      let d = p.detail;
      // With some room in between, so that nobody changes to and fro.
      while (d > 0 && size > need[d - 1] * 1.12) d--;
      while (d < 2 && size < need[d] / 1.12) d++;
      if (d === p.detail) continue;
      p.detail = d;
      const [body, head] = p.root.children as THREE.SkinnedMesh[];
      body.geometry = this.squad.body.shapes[d];
      head.geometry = p.head.shapes[d];
    }
  }

  setShadows(on: boolean) {
    for (const p of this.persons) for (const m of p.root.children) m.castShadow = on;
    this.receive(on);
  }

  /** Whether people show the shadows that they and others throw on them. */
  receive(on: boolean) {
    if (on === this.shaded) return;
    this.shaded = on;
    for (const p of this.persons) for (const m of p.root.children) m.receiveShadow = on;
  }

  /** Round spots under the feet, for a device that cannot draw real shadows on the grass. */
  setSpots(on: boolean) {
    this.blobs.visible = on;
  }

  /** Everybody lives through `dt` seconds of match time; their poses are worked out when `shown` (once a picture). */
  update(dt: number, shown: boolean) {
    const d = this.stage, s = this.around;
    s.ball = d.ball;
    s.cuts = d.cuts;
    s.scene = d.liningUp ? "line-up" : "play";
    const owner = d.ball.owner, touch = d.touch ?? null;
    this.persons.forEach((p, i) => {
      const a = p.agent;
      s.onBall = owner !== null && d.agents[owner] === a;
      s.arrivalIn = d.receiver >= 0 && d.agents[d.receiver] === a ? d.arrivalIn : Infinity;
      s.touch = touch && d.agents[touch.player] === a ? touch : null;
      s.dejected = d.booked === i || (d.camera === "celebrate" && a.side !== d.possession && i < d.agents.length);
      p.body.step(dt, s, shown);
      // The faster somebody runs, the more the wind plays with the kit.
      const wind = Math.min(1, Math.hypot(a.vel.x, a.vel.z) / 8);
      p.look.flow.x += dt * (0.35 + wind * 0.9);
      p.look.flow.y += (0.0012 + wind * wind * 0.0095 - p.look.flow.y) * Math.min(1, dt * 5);
      if (!shown) return;
      if (Boolean(a.off) !== p.gone) p.root.visible = !(p.gone = Boolean(a.off));
      p.root.position.set(p.body.root.x, 0, p.body.root.z);
      p.root.rotation.y = p.body.root.yaw;
      setFace(p.face, p.body.face);
      const { sway, sweat, grass } = p.body.wear;
      p.look.sway.fromArray(sway);
      p.look.worn.set(sweat, grass);
      p.face.worn.x = sweat;
      const looks = (p.root.children[1] as THREE.SkinnedMesh).material;
      if (Array.isArray(looks)) (looks[1].userData.sway as THREE.Vector3).fromArray(sway);
      if (this.blobs.visible) this.shadowsUnder(p, i);
    });
    if (shown) this.holdCard();
    if (shown && this.blobs.visible) this.blobs.instanceMatrix.needsUpdate = true;
  }

  /** The card sits between his fingers, and turns towards the man it is for (and the camera behind him). */
  private holdCard() {
    const { card } = this, { referee } = this.stage;
    card.visible = Boolean(referee.card);
    if (!referee.card) return;
    const p = this.persons[this.persons.length - 1], [x, y, z] = p.body.skeleton.position(B.handR);
    p.root.updateMatrix();
    card.position.set(x, y + 0.17, z).applyMatrix4(p.root.matrix);
    card.rotation.y = p.body.root.yaw - 0.5;
    card.material.color.set(referee.card === "red" ? "#e3182d" : "#ffd91a");
  }

  /** One soft shadow under each foot and one under the body; they fade as he leaves the ground. */
  private shadowsUnder(p: Person, i: number) {
    const { wp } = p.body.skeleton, { tmp } = this;
    const c = Math.cos(p.body.root.yaw) * p.size, n = Math.sin(p.body.root.yaw) * p.size;
    const spot = (k: number, bone: number, size: number, reach: number) => {
      const x = wp[bone * 3], y = wp[bone * 3 + 1], z = wp[bone * 3 + 2];
      const f = p.root.visible ? Math.max(0, 1 - y / reach) : 0;
      tmp.position.set(p.body.root.x + x * c + z * n, 0.012 + k * 0.001, p.body.root.z + z * c - x * n);
      tmp.scale.setScalar(size * Math.sqrt(f) + 1e-4);
      tmp.updateMatrix();
      this.blobs.setMatrixAt(i * 3 + k, tmp.matrix);
    };
    spot(0, B.footL, 0.55, 0.6);
    spot(1, B.footR, 0.55, 0.6);
    spot(2, B.pelvis, 1.25, 2.4);
  }

  /** Clears the view from `eye` to `hero` (on his way to `goal`): opponents in between are left out of the picture. `null`: everybody back. */
  clearView(eye: THREE.Vector3 | null, hero?: Agent, goal?: Vec) {
    for (const p of this.persons) p.root.visible = !p.gone;
    if (!eye || !hero || !goal) return;
    const between = (a: Vec, b: Vec, q: Vec) => {
      // Distance of q from the line a–b, and how far along it he stands (0–1).
      const dx = b.x - a.x, dz = b.z - a.z, l = dx * dx + dz * dz || 1;
      const k = ((q.x - a.x) * dx + (q.z - a.z) * dz) / l;
      return { k, off: Math.abs((q.x - a.x) * dz - (q.z - a.z) * dx) / Math.sqrt(l) };
    };
    for (const p of this.persons) {
      if (p.agent === this.stage.referee) p.root.visible = false;
      if (p.agent.side === hero.side) continue;
      for (const to of [hero.pos, goal]) {
        const { k, off } = between(eye, to, p.agent.pos);
        if (k > -0.1 && k < 1.05 && off < 4.5) p.root.visible = false;
      }
    }
  }

  /** The ball in a goalkeeper's hands (world position), or null. */
  handsAt(owner: number | null) {
    return owner === null ? null : (this.persons[owner]?.body.handsAt ?? null);
  }

  /** Where a player's head is (world), for cameras and name tags. */
  headOf(i: number, out: THREE.Vector3) {
    const p = this.persons[i];
    const h = p.body.skeleton.position(B.head);
    p.root.updateMatrix();
    return out.set(h[0], h[1] + 0.1, h[2]).applyMatrix4(p.root.matrix);
  }

  dispose() {
    this.trash.forEach((t) => t.dispose());
    this.blobs.dispose();
    this.group.clear();
  }
}
