/**
 * The footballers on the pitch: 22 players and the referee, each with a face, a kit with name and
 * number, and natural movement (see lib/match3d/footballer.ts). One body and 16 heads are shared by
 * everybody; each person has their own skeleton pose. Browser-only (three.js, no React).
 */
import * as THREE from "three";

import type { Agent, Vec } from "@/lib/match3d/director";
import { Footballer, type Surroundings } from "@/lib/match3d/footballer";
import { B, BONES, type Skeleton } from "@/lib/match3d/motion";
import type { Stage } from "@/lib/match3d/stage";

import { hash, kitsFor, paintKit, paintPrints, PRINT, type Kit } from "./kits";
import type { Head, Squad } from "./squad";

/** Boots: mostly white and black, some bright ones. */
const BOOTS = ["#f4f4f5", "#1b1c20", "#e8f23a", "#f4f4f5", "#ff5a2c", "#26272c", "#37d0f0", "#f4f4f5", "#f0365f", "#1b1c20"];

/**
 * A player keeps his face for life (it comes from his name); within a match no two people on the
 * same side look the same.
 */
export function pickHeads(names: string[], heads: number, taken: number[] = []): number[] {
  const used = new Set(taken);
  return names.map((n) => {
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

const v3 = (hex: string) => new THREE.Color(hex);

type BodyLook = { kit: Kit; kitMap: THREE.Texture; prints: THREE.Texture | null; cell: number; skin: THREE.Color; boots: string };

/** The body: skin in the player's own tone, the kit, name and number, boots, gloves. */
export function bodyMaterial(squad: Squad, look: BodyLook): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ map: squad.body.map, normalMap: squad.body.normal, normalScale: new THREE.Vector2(1, -1), roughness: 0.8, side: THREE.DoubleSide }); // both sides: the inside of the collar and shorts
  const s = squad.body.skin;
  const cx = look.cell % PRINT.cols, cy = Math.floor(look.cell / PRINT.cols);
  const uniforms = {
    uKit: { value: look.kitMap },
    uPrint: { value: look.prints },
    uPrintCell: { value: new THREE.Vector4(cx / PRINT.cols, cy / PRINT.rows, 1 / PRINT.cols, 1 / PRINT.rows) },
    uPrintOn: { value: look.prints ? 1 : 0 },
    uInk: { value: v3(look.kit.ink) },
    uOutline: { value: v3(look.kit.outline) },
    uSkin: { value: new THREE.Color() },
    uBoots: { value: v3(look.boots) },
    uSleeves: { value: v3(look.kit.sleeves ?? "#000000") },
    uGloves: { value: v3(look.kit.gloves ?? "#000000") },
    uLong: { value: new THREE.Vector2(look.kit.sleeves ? 1 : 0, look.kit.gloves ? 1 : 0) },
  };
  // Arms and legs take the tone of the face; a substitute has another face.
  const skin = (c: THREE.Color) => void uniforms.uSkin.value.setRGB(c.r / s.r, c.g / s.g, c.b / s.b);
  skin(look.skin);
  m.userData = { skin };
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, uniforms);
    sh.vertexShader = sh.vertexShader
      .replace("#include <common>", `#include <common>
        attribute float zone;
        varying float vZone;
        varying vec2 vArm;
        float isBone(float a, float b) { vec4 d = step(abs(skinIndex - a), vec4(.5)) + step(abs(skinIndex - b), vec4(.5)); return dot(d, skinWeight); }`)
      .replace("#include <begin_vertex>", `#include <begin_vertex>
        vZone = zone;
        vArm.y = isBone(${B.handL}., ${B.handR}.);
        vArm.x = vArm.y + isBone(${B.foreL}., ${B.foreR}.) + isBone(${B.armL}., ${B.armR}.);`);
    sh.fragmentShader = sh.fragmentShader
      .replace("#include <common>", `#include <common>
        varying float vZone;
        varying vec2 vArm;
        uniform sampler2D uKit, uPrint;
        uniform vec4 uPrintCell;
        uniform float uPrintOn;
        uniform vec3 uInk, uOutline, uSkin, uBoots, uSleeves, uGloves;
        uniform vec2 uLong;
        float gRough;`)
      .replace("#include <map_fragment>", `#include <map_fragment>
        gRough = .62;
        if (vZone < .5) {
          float shade = dot(diffuseColor.rgb, vec3(.35, .5, .15)) * 2.6;
          float sleeve = smoothstep(.45, .55, vArm.x) * uLong.x;
          float glove = smoothstep(.42, .5, vArm.y) * uLong.y;
          diffuseColor.rgb *= uSkin;
          diffuseColor.rgb = mix(diffuseColor.rgb, uSleeves * mix(1., shade, .35), sleeve);
          diffuseColor.rgb = mix(diffuseColor.rgb, uGloves * mix(1., shade, .55), glove);
          gRough = mix(.58, .85, max(sleeve, glove));
        } else if (vZone < 3.5) {
          vec3 cloth = texture2D(uKit, vMapUv).rgb;
          if (vZone < 1.5 && uPrintOn > .5) {
            vec2 p = vec2((${PRINT.x1} - vMapUv.x) / ${(PRINT.x1 - PRINT.x0).toFixed(4)}, (${PRINT.top} - vMapUv.y) / ${(PRINT.top - PRINT.bottom).toFixed(4)});
            if (p.x > 0. && p.x < 1. && p.y > 0. && p.y < 1.) {
              vec2 ink = texture2D(uPrint, uPrintCell.xy + p * uPrintCell.zw).rg;
              cloth = mix(cloth, uOutline, smoothstep(.35, .65, ink.g));
              cloth = mix(cloth, uInk, smoothstep(.35, .65, ink.r));
            }
          }
          diffuseColor.rgb *= cloth * 1.55;
          gRough = vZone > 1.5 && vZone < 2.5 ? .78 : .84;
        } else {
          diffuseColor.rgb *= uBoots;
          gRough = .38;
        }`)
      .replace("#include <roughnessmap_fragment>", "float roughnessFactor = gRough;");
  };
  m.customProgramCacheKey = () => "footballer-body-1";
  return m;
}

/** Hair cards: cut out, seen from both sides, lit as one soft volume. */
export function hairMaterial(map: THREE.Texture): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ map, color: "#d8d4d0", alphaTest: 0.5, alphaToCoverage: true, side: THREE.DoubleSide, roughness: 0.95, envMapIntensity: 0.2 });
  m.onBeforeCompile = (sh) => {
    sh.fragmentShader = sh.fragmentShader
      .replace("#include <normal_fragment_begin>", "vec3 normal = normalize(vNormal * .6 + normalize(vViewPosition)); vec3 nonPerturbedNormal = normal;")
      // From further away the picture's strands blur together: keep the hair as full as up close.
      .replace("#include <map_fragment>", `#include <map_fragment>
        vec2 px = fwidth(vMapUv) * 512.;
        diffuseColor.a *= 1. + clamp(log2(max(max(px.x, px.y), 1.)), 0., 5.) * .16;`);
  };
  m.customProgramCacheKey = () => "footballer-hair-3";
  return m;
}

export type HeadMaterials = THREE.Material[];
/** Skin has a soft shine; the dark hair painted on the same picture has none. */
function faceMaterial(h: Head) {
  const m = new THREE.MeshStandardMaterial({ map: h.map, normalMap: h.normal, normalScale: new THREE.Vector2(1, -1), roughness: 0.66 });
  m.onBeforeCompile = (sh) => {
    sh.fragmentShader = sh.fragmentShader.replace("#include <roughnessmap_fragment>", `float face = smoothstep(.012, .05, dot(diffuseColor.rgb, vec3(.333)));
      float roughnessFactor = mix(1., roughness, face);`)
      .replace("#include <lights_physical_fragment>", `#include <lights_physical_fragment>
      material.specularColor *= mix(.25, 1., face);
      material.specularColorBlended *= mix(.25, 1., face);`);
  };
  m.customProgramCacheKey = () => "footballer-face-1";
  return m;
}

export const headMaterials = (h: Head): HeadMaterials => [
  faceMaterial(h),
  ...(h.hair && h.hairMap ? [hairMaterial(h.hairMap)] : []),
];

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
const OUTLINE = new THREE.Sphere(new THREE.Vector3(0, 0.95, 0), 1.7);

/** One person: body and head on one skeleton. */
export function figure(squad: Squad, head: Head, solved: Skeleton, body: THREE.Material, looks: HeadMaterials) {
  const root = new THREE.Group();
  const skeleton = new PoseSkeleton(solved);
  for (const mesh of [new THREE.SkinnedMesh(squad.body.geometry, body), new THREE.SkinnedMesh(head.geometry, looks.length > 1 ? looks : looks[0])]) {
    mesh.bindMode = THREE.DetachedBindMode;
    mesh.bind(skeleton, new THREE.Matrix4());
    mesh.boundingSphere = OUTLINE;
    root.add(mesh);
  }
  return { root, skeleton };
}

export type Person = { agent: Agent; body: Footballer; root: THREE.Group; head: Head; size: number };

export type PeopleOptions = { homeTeam: string; awayTeam: string; homeColor: string; awayColor: string; shadows: boolean; detail?: "high" | "low" };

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
  private readonly lookOf: (head: number) => HeadMaterials;

  constructor(
    private readonly squad: Squad,
    private readonly stage: Stage,
    o: PeopleOptions,
  ) {
    const kits = (this.kits = kitsFor(o.homeTeam, o.awayTeam, o.homeColor, o.awayColor));
    const px = (this.px = o.detail === "low" ? 512 : 1024);
    const keep = <T extends { dispose(): void }>(x: T) => (this.trash.push(x), x);
    const maps = {
      home: keep(paintKit(kits.home, o.homeTeam, px)),
      away: keep(paintKit(kits.away, o.awayTeam, px)),
      homeKeeper: keep(paintKit(kits.homeKeeper, o.homeTeam, px)),
      awayKeeper: keep(paintKit(kits.awayKeeper, o.awayTeam, px)),
      referee: keep(paintKit(kits.referee, "", 512, false)),
    };
    const team = (side: "home" | "away") => stage.agents.filter((a) => a.side === side);
    const prints = (this.prints = { home: keep(paintPrints(team("home"), px)), away: keep(paintPrints(team("away"), px)) });
    const heads = squad.heads.length;
    const faces = { home: pickHeads(team("home").map((a) => a.name), heads), away: pickHeads(team("away").map((a) => a.name), heads) };
    const headLooks = new Map<number, HeadMaterials>();
    const lookOf = (this.lookOf = (i: number) => {
      let l = headLooks.get(i);
      if (!l) {
        headLooks.set(i, (l = headMaterials(squad.heads[i])));
        l.forEach(keep);
      }
      return l;
    });
    const add = (agent: Agent, kitName: keyof typeof maps, face: number, print: THREE.Texture | null, cell: number) => {
      const seed = hash(agent.name + agent.index);
      // Natural differences in height: goalkeepers and centre-backs are taller, wingers shorter.
      const size = 1.0 + ((seed % 100) / 100 - 0.45) * 0.075 + (agent.isKeeper ? 0.045 : 0);
      const head = squad.heads[face];
      const body = new Footballer(agent, squad.clips, squad.skeleton.joints as number[][], size);
      const material = keep(bodyMaterial(squad, { kit: kits[kitName], kitMap: maps[kitName], prints: print, cell, skin: head.skin, boots: kitName === "referee" ? "#1b1c20" : BOOTS[seed % BOOTS.length] }));
      const { root, skeleton } = figure(squad, head, body.skeleton, material, lookOf(face));
      root.scale.setScalar(size);
      for (const m of root.children) m.castShadow = m.receiveShadow = o.shadows;
      keep(skeleton);
      this.group.add(root);
      this.persons.push({ agent, body, root, head, size });
    };
    for (const side of ["home", "away"] as const)
      team(side).forEach((a, i) => add(a, a.isKeeper ? `${side}Keeper` : side, faces[side][i], prints[side], i));
    // The referee gets a face nobody else is wearing, if there is one left.
    const free = [...Array(heads).keys()].find((i) => !faces.home.includes(i) && !faces.away.includes(i));
    add(stage.referee, "referee", free ?? hash(o.homeTeam) % heads, null, 0);

    const blob = keep(blobTexture());
    const geo = keep(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2));
    const mat = keep(new THREE.MeshBasicMaterial({ map: blob, transparent: true, opacity: o.shadows ? 0.5 : 0.85, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 }));
    this.blobs = new THREE.InstancedMesh(geo, mat, this.persons.length * 3);
    this.blobs.frustumCulled = false;
    this.blobs.renderOrder = 1;
    this.group.add(this.blobs);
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
    const [body, head] = p.root.children as THREE.SkinnedMesh[];
    const looks = this.lookOf(face);
    head.geometry = p.head.geometry;
    head.material = looks.length > 1 ? looks : looks[0];
    ((body.material as THREE.Material).userData as { skin: (c: THREE.Color) => void }).skin(p.head.skin);
  }

  setShadows(on: boolean) {
    for (const p of this.persons) for (const m of p.root.children) m.castShadow = m.receiveShadow = on;
    (this.blobs.material as THREE.MeshBasicMaterial).opacity = on ? 0.5 : 0.85;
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
      s.dejected = d.camera === "celebrate" && a.side !== d.possession && i < d.agents.length;
      p.body.step(dt, s, shown);
      if (!shown) return;
      p.root.position.set(p.body.root.x, 0, p.body.root.z);
      p.root.rotation.y = p.body.root.yaw;
      this.shadowsUnder(p, i);
    });
    if (shown) this.blobs.instanceMatrix.needsUpdate = true;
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
    for (const p of this.persons) p.root.visible = true;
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
