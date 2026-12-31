/**
 * The neighbourhood around the ground: an old town at sunset, a city quarter at night, a park in
 * the afternoon, or a harbour at dusk. Streets with lamps, parked cars and rows of houses that all
 * look at the pitch, and behind them what the place is known for. Everything is built by code and
 * drawn in a handful of pieces, after the pitch and the stands (see `DRAWN`): what they hide
 * costs nothing. Browser-only (three.js).
 */
import * as THREE from "three";

import type { Level } from "@/lib/match3d/device";
import type { Plan } from "@/lib/match3d/ground";

import { bake, canvas, dice, DRAWN, Glow, halos, join, painted, Pieces, place, type Trash } from "./build";
import { containerTexture, FIELD, graffitiTexture, GRID, leafTexture, shopsTexture, tilesTexture, wallTextures, type WallKind } from "./facades";
import type { Daylight } from "./mood";

type Side = "far" | "near" | "left" | "right";
const SIDES: Side[] = ["far", "near", "left", "right"];
type Leaves = "round" | "needle" | "palm";

/** How one row of houses is built. */
type Row = {
  kind: WallKind;
  /** Metres from the edge of the ground to its walls, and how deep the houses are. */
  off: number;
  deep: number;
  wide: [number, number];
  floors: [number, number];
  roof: "gable" | "flat";
  tints: string[];
  /** What the ground floor and the walls carry. */
  shops?: boolean;
  balconies?: boolean;
  /** How often there is a gap to look through (0–1). */
  alleys?: number;
};

export class Town {
  readonly group = new THREE.Group();
  private readonly trash: Trash = [];
  private readonly time = { value: 0 };
  private readonly r = dice(4242);
  private readonly walls = new Map<WallKind, THREE.BufferGeometry[]>();
  private readonly shops: THREE.BufferGeometry[] = [];
  private readonly tiles: THREE.BufferGeometry[] = [];
  private readonly boxes: THREE.BufferGeometry[] = [];
  private readonly leaves = new Map<Leaves, THREE.BufferGeometry[]>();
  private readonly pools: THREE.BufferGeometry[] = [];
  private readonly stars: { x: number; y: number; z: number; size: number; colour: THREE.Color }[] = [];
  private readonly solid: Pieces;
  private readonly glow = new Glow();
  private readonly edge: Plan["edge"];
  /** The beam of the lighthouse. */
  private beam: THREE.Object3D | null = null;

  constructor(private readonly plan: Plan, private readonly light: Daylight, private readonly detail: Level, clubColour: string) {
    this.solid = new Pieces(light, true);
    this.edge = plan.edge;
    const { design, area, name } = plan.ground;
    if (design === "classic") this.oldTown();
    else if (design === "modern") this.city((area || name || "Football").toLocaleUpperCase("el"), clubColour);
    else if (design === "bowl") this.park();
    else this.harbour();
    this.finish();
  }

  /* ------------------------------------------------------- the four places */

  private oldTown() {
    const { edge, r } = this, warm = ["#e8c48f", "#dba679", "#efdcb8", "#d98f70", "#c9b7a0", "#e6b9a0", "#f0e6d0", "#a9bcc4"];
    this.floor("#8a7b6a");
    this.streets("#5d5750", { lamps: 0.9, cars: 0.55, trees: "round" });
    this.yard("round");
    const church = { x: -edge.x * 0.46, z: -(edge.far + 20) };
    const rows: Row[] = [
      { kind: "plaster", off: 12, deep: 10, wide: [8, 13], floors: [2, 3], roof: "gable", tints: warm, shops: true, balconies: true, alleys: 0.16 },
      { kind: "plaster", off: 27, deep: 11, wide: [9, 14], floors: [3, 5], roof: "gable", tints: warm, balconies: true, alleys: 0.1 },
      { kind: "house", off: 44, deep: 12, wide: [10, 16], floors: [4, 6], roof: "gable", tints: warm, alleys: 0.08 },
    ];
    for (const side of SIDES) this.rows(side, rows, side === "far" ? (x) => Math.abs(x - church.x) < 10 : undefined);
    this.church(church.x, church.z);
    // The hill behind the roofs: houses all the way up, and an old temple on top, lit at dusk.
    this.hill(edge.x * 0.55, -(edge.far + 135), 105, 56, 44, "#7d6f4c", 190, 150);
    this.temple(edge.x * 0.55, 43, -(edge.far + 135));
    this.hill(-edge.x * 1.5, -(edge.far + 150), 90, 50, 27, "#766d4c", 110, 90);
    this.lightsOver("far", 10.4);
    for (let i = 0; i < 26; i++) {
      const side = SIDES[i % 4], a = (r() - 0.5) * 2 * this.reach(side);
      this.tree("needle", ...this.spot(side, a, 25 + r() * 2), 9 + r() * 5);
    }
  }

  private city(name: string, colour: string) {
    const { edge, r, plan } = this, grey = ["#d9d5cc", "#bfc3c6", "#cfc3b0", "#aeb6bd", "#e2ddd3", "#b8a995"];
    this.floor("#55585d");
    this.streets("#34373d", { lamps: 1, cars: 1, trees: null });
    this.yard(null);
    for (const side of SIDES) this.rows(side, [
      { kind: "concrete", off: 12, deep: 13, wide: [12, 18], floors: [4, 7], roof: "flat", tints: grey, shops: true, balconies: true, alleys: 0.12 },
      { kind: "concrete", off: 31, deep: 14, wide: [13, 20], floors: [6, 9], roof: "flat", tints: grey, balconies: false, alleys: 0.14 },
    ]);
    // The skyline.
    for (let i = 0; i < 46; i++) {
      const a = (i / 46) * Math.PI * 2 + r() * 0.1, far = 62 + r() * 75, w = 15 + r() * 11, h = (30 + r() * r() * 82) * (Math.cos(a) < -0.3 ? 0.62 : 1);
      const x = Math.sin(a) * (edge.x + far), z = -Math.cos(a) * ((edge.far + edge.near) / 2 + far);
      this.house("tower", x, z, w, 14 + r() * 9, h, -a + (r() - 0.5) * 0.5, ["#a9b4c6", "#c4bcae", "#8e9cb4"][i % 3]);
      if (h > 66) {
        this.solid.box(0.5, 9, 0.5, x, h, z, "#5a6270");
        this.stars.push({ x, y: h + 9, z, size: 7, colour: new THREE.Color(1.6, 0.12, 0.08) });
      }
    }
    // Neon over the roofs and down the walls.
    const neon = [[1.9, 0.25, 0.7], [0.2, 1.5, 1.9], [1.9, 1.1, 0.2], [0.6, 1.8, 0.5], [1.2, 0.5, 2]].map((c) => new THREE.Color(...(c as [number, number, number])));
    for (let i = 0; i < 16; i++) {
      const side = SIDES[i % 4], a = (r() - 0.5) * 1.7 * this.reach(side), [x, z] = this.spot(side, a, 11.5), y = 6 + r() * 9, tall = 3 + r() * 4, at = place(x, y, z, 0, TURN[side]);
      const c = neon[i % neon.length];
      this.solid.add(new THREE.BoxGeometry(0.25, tall, 1.1), at, "#15181d");
      for (const s of [-1, 1]) this.glow.add(new THREE.PlaneGeometry(0.8, tall - 0.3), at.clone().multiply(place(s * 0.15, 0, 0, 0, (s * Math.PI) / 2)), c.clone().multiplyScalar(0.75));
      this.stars.push({ x, y, z, size: 7, colour: c.clone().multiplyScalar(0.3) });
    }
    // What the neighbourhood thinks of its club, on the wall of the ground.
    const far = plan.stands[0], low = far.side !== "round";
    if (low) this.mural(name, colour, plan.pitch.cage ? 42 : 96);
  }

  private park() {
    const { edge, r, detail } = this;
    this.floor("#76904e");
    this.paths("#c7b48e");
    // Trees: thin along the ground, a wood further out.
    const many = detail === 0 ? 70 : 250;
    for (let i = 0; i < many; i++) {
      const side = SIDES[[0, 0, 1, 2, 3, 0][i % 6]], a = (r() - 0.5) * 2 * (this.reach(side) + 24), off = 11 + Math.sqrt(r()) * 52 + (side === "near" ? 4 : 0);
      if (off > 17.5 && off < 23) continue; // the path
      const [x, z] = this.spot(side, a, off);
      this.tree(i % 6 === 5 ? "needle" : "round", x, z, 7 + r() * 6 + off * 0.06);
    }
    for (const side of SIDES) this.rows(side, [{ kind: "house", off: 72, deep: 11, wide: [10, 15], floors: [2, 3], roof: "gable", tints: ["#efe6d2", "#e4d0b4", "#dfe3de", "#e9c9ae"], alleys: 0.3 }]);
    this.hill(-edge.x * 0.7, -(edge.far + 165), 150, 60, 40, "#5d7443", 14, 330);
    this.hill(edge.x * 1.1, -(edge.far + 175), 120, 60, 27, "#667c4a", 8, 230);
    // Benches along the path, a bandstand, and swings.
    for (const side of SIDES) for (let a = -this.reach(side) + 8; a < this.reach(side); a += 13) {
      const [x, z] = this.spot(side, a, 17), at = place(x, 0, z, 0, TURN[side]);
      this.solid.add(new THREE.BoxGeometry(1.8, 0.07, 0.45), at.clone().multiply(place(0, 0.46, 0)), "#8a5a2e");
      this.solid.add(new THREE.BoxGeometry(1.8, 0.4, 0.06), at.clone().multiply(place(0, 0.75, -0.24)), "#8a5a2e");
      for (const s of [-0.7, 0.7]) this.solid.add(new THREE.BoxGeometry(0.08, 0.46, 0.4), at.clone().multiply(place(s, 0.23, 0)), "#3a3f46");
    }
    this.bandstand(edge.x * 0.5, -(edge.far + 30));
    this.swings(-edge.x * 0.35, -(edge.far + 27));
    this.kites();
  }

  private harbour() {
    const { edge, r } = this, quay = edge.far + 15, paint = ["#c4502c", "#2c6da8", "#3d8a4e", "#b8352f", "#d1a02a", "#e2e4e6", "#61707f", "#2f8f95"];
    this.floor("#6e7276", quay);
    this.streets("#43474d", { lamps: 0.8, cars: 0.4, trees: "palm" }, ["near", "left", "right"]);
    this.yard("palm");
    this.water(quay);
    // The edge of the quay with its bollards, and lamps along the water.
    const long = 2 * (edge.x + 190);
    this.solid.box(long, 2.2, 1.4, 0, -2, -quay, "#8d8a83");
    for (let x = -edge.x - 40; x <= edge.x + 40; x += 9) this.solid.add(new THREE.CylinderGeometry(0.28, 0.22, 0.75, 8), place(x, 0.5, -quay + 0.4), "#22262c");
    for (let x = -edge.x - 28; x <= edge.x + 28; x += 19) this.lamp(x, -quay + 3.4, 0);
    // Containers behind both goals, in stacks.
    for (const s of [-1, 1]) for (let row = 0; row < 3; row++) for (let i = 0; i < 9; i++) {
      const x = s * (edge.x + 15 + row * 8.5), z = -quay + 14 + i * 7.2 + (row % 2) * 2, high = 1 + Math.floor(r() * (2.6 + row));
      if (z > edge.near - 6) continue;
      for (let k = 0; k < high; k++) this.container(x + (r() - 0.5) * 0.4, k * 2.6, z, Math.PI / 2 + (r() < 0.12 ? 0.05 : 0), paint[Math.floor(r() * paint.length)]);
    }
    for (const [x, z, turn] of [[-edge.x * 0.98, -quay + 4, 0], [edge.x * 0.42, -quay + 4, 1], [edge.x + 34, -quay + 4, 0]] as const) this.crane(x, z, turn);
    this.ship(-edge.x * 0.15, -(quay + 34), paint);
    this.ship(edge.x + 105, -(quay + 120), paint);
    this.rows("near", [
      { kind: "shed", off: 13, deep: 18, wide: [18, 30], floors: [2, 3], roof: "gable", tints: ["#8fa3b0", "#b7755a", "#a7adb2", "#7f94a0"], alleys: 0.2 },
      { kind: "plaster", off: 38, deep: 11, wide: [9, 14], floors: [3, 4], roof: "flat", tints: ["#f1ece0", "#e4ddd0", "#cfe0e6"], alleys: 0.15 },
    ]);
    for (const side of ["left", "right"] as const) this.rows(side, [{ kind: "shed", off: 46, deep: 20, wide: [20, 32], floors: [3, 4], roof: "gable", tints: ["#7f94a0", "#b7755a", "#97a4ad"], alleys: 0.25 }], (z) => z < -edge.far);
    this.lighthouse(edge.x * 0.9, -(quay + 95));
    this.hill(-edge.x * 1.6, -(quay + 235), 170, 40, 36, "#4a5560", 150, 40);
    this.hill(edge.x * 2.3, -(quay + 250), 150, 40, 26, "#4d596a", 80, 20);
  }

  /* --------------------------------------------------------------- streets */

  /** Half as long as a side of the neighbourhood is. */
  private reach(side: Side) {
    const { edge } = this;
    return side === "far" || side === "near" ? edge.x + 34 : (edge.far + edge.near) / 2 + 8;
  }

  /** A place `off` metres outside the edge of the ground, `a` metres along that side. */
  private spot(side: Side, a: number, off: number): [number, number] {
    const { edge } = this, middle = (edge.near - edge.far) / 2;
    return side === "far" ? [a, -(edge.far + off)] : side === "near" ? [-a, edge.near + off] : side === "left" ? [-(edge.x + off), middle - a] : [edge.x + off, middle + a];
  }

  /** What everything stands on; `sea`: only as far as the water. */
  private floor(tint: string, sea?: number) {
    const { c, g } = canvas(256, 256), r = dice(3);
    g.fillStyle = "#c9c9c9";
    g.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 5200; i++) {
      const v = Math.floor(120 + r() * 135);
      g.fillStyle = `rgba(${v},${v},${v},.4)`;
      g.fillRect(r() * 256, r() * 256, 1 + r() * 3, 1 + r() * 3);
    }
    for (let i = 0; i < 60; i++) {
      const x = r() * 256, y = r() * 256, s = 14 + r() * 34, k = g.createRadialGradient(x, y, 0, x, y, s), dark = r() < 0.6;
      k.addColorStop(0, dark ? "rgba(60,60,60,.1)" : "rgba(255,255,255,.1)");
      k.addColorStop(1, "rgba(128,128,128,0)");
      g.fillStyle = k;
      g.fillRect(x - s, y - s, 2 * s, 2 * s);
    }
    const map = painted(c), size = 860, near = sea ?? size / 2, shape = new THREE.PlaneGeometry(size, size / 2 + near).rotateX(-Math.PI / 2).translate(0, -0.06, (size / 2 - near) / 2);
    const uv = shape.getAttribute("uv"), p = shape.getAttribute("position");
    for (let i = 0; i < uv.count; i++) uv.setXY(i, p.getX(i) / 9, p.getZ(i) / 9);
    const lit = this.light.outside(new THREE.Vector3(0, 1, 0), 0, new THREE.Color()).multiply(new THREE.Color(tint)), m = new THREE.MeshBasicMaterial({ map, color: lit });
    this.trash.push(map, shape, m);
    const ground = new THREE.Mesh(shape, m);
    ground.renderOrder = DRAWN.floor;
    this.group.add(ground);
  }

  /** A flat strip on the ground, from corner to corner. */
  private strip(x0: number, z0: number, x1: number, z1: number, y: number, tint: THREE.ColorRepresentation) {
    this.solid.add(new THREE.PlaneGeometry(Math.abs(x1 - x0), Math.abs(z1 - z0)), place((x0 + x1) / 2, y, (z0 + z1) / 2, -Math.PI / 2), tint);
  }

  /** The road round the ground: tarmac, kerbs, lamps, cars that are parked for the match, and trees. */
  private streets(tar: string, o: { lamps: number; cars: number; trees: Leaves | null }, sides: Side[] = SIDES) {
    const { edge, r } = this, out = 9, x = edge.x + out, n = edge.near + out, f = edge.far + out, paint = ["#c9ced4", "#22262d", "#8c2f2b", "#2d4c78", "#e8e8e4", "#5b6670", "#b98a2f", "#3e6b52"];
    for (const side of sides) {
      const long = side === "far" || side === "near" ? x + 60 : 0;
      if (side === "far") this.strip(-long, -f, long, -(edge.far + 2), -0.035, tar);
      else if (side === "near") this.strip(-long, edge.near + 2, long, n, -0.035, tar);
      else this.strip((side === "left" ? -1 : 1) * x, -edge.far - (sides.includes("far") ? 2 : 13), (side === "left" ? -1 : 1) * (edge.x + 2), edge.near + 2, -0.035, tar);
      const reach = this.reach(side), turn = TURN[side];
      // Dashes in the middle, and a kerb where the houses begin.
      for (let a = -reach; a < reach; a += 6) {
        const [dx, dz] = this.spot(side, a, 5.6);
        this.solid.add(new THREE.PlaneGeometry(2.4, 0.14), place(dx, -0.02, dz, 0, turn).multiply(place(0, 0, 0, -Math.PI / 2)), "#d8d4c6");
      }
      const [kx, kz] = this.spot(side, 0, 10.4);
      this.solid.add(new THREE.BoxGeometry(2 * reach, 0.2, 2.8), place(kx, 0.02, kz, 0, turn), "#9b958a");
      for (let a = -reach + 7, i = 0; a < reach; a += 16, i++) {
        const [lx, lz] = this.spot(side, a, 9.5);
        if (r() < o.lamps) this.lamp(lx, lz, turn);
        if (o.trees && this.detail > 0) this.tree(o.trees, ...this.spot(side, a + 8, 10.2), o.trees === "palm" ? 7 + r() * 2.5 : 5 + r() * 2);
      }
      for (let a = -reach + 4; a < reach - 4; a += 5.6) if (r() < o.cars * 0.62) this.car(...this.spot(side, a, 8), turn + (r() < 0.5 ? 0 : Math.PI), paint[Math.floor(r() * paint.length)]);
    }
  }

  /** The open ground between the stands and the road: cars for the match, and a tree here and there. */
  private yard(tree: Leaves | null) {
    const { edge, r, plan: { front, stands, club } } = this, paint = ["#c9ced4", "#22262d", "#8c2f2b", "#2d4c78", "#e8e8e4", "#5b6670"];
    if (stands[0].side === "round") return;
    const near = stands.find((s) => s.side === "near"), from = front.z + (near ? near.tiers[0].rows * near.tiers[0].deep : 0) + 3.5;
    for (let z = edge.near - 2.4; z > from; z -= 7.5) for (let x = -front.x + 6; x < front.x - 4; x += 3.1) if (r() < 0.6) this.car(x, z, Math.PI / 2 + (r() < 0.5 ? 0 : Math.PI), paint[Math.floor(r() * paint.length)]);
    if (!tree || this.detail === 0) return;
    for (const s of [-1, 1]) for (let i = 0; i < 5; i++) {
      const x = s * (front.x + 2 + r() * Math.max(0, edge.x - front.x - 3)), z = front.z + 3 + i * 3.6;
      if (z < edge.near - 1) this.tree(tree, x, z, 5 + r() * 2.5);
    }
    if (club.level < 2) this.tree(tree, -(front.x - 6), -(front.z + 2.2), 6.5);
  }

  /** Gravel all the way round, with lamps that are still off. */
  private paths(gravel: string) {
    const { edge } = this;
    for (const [off, wide] of [[18, 4.4]]) {
      const x = edge.x + off, f = edge.far + off, n = edge.near + off;
      this.strip(-x - wide, -f - wide, x + wide, -f, -0.03, gravel);
      this.strip(-x - wide, n, x + wide, n + wide, -0.03, gravel);
      for (const s of [-1, 1]) this.strip(s * x, -f, s * (x + wide), n, -0.03, gravel);
    }
    this.strip(-3, -(edge.far + 18), 3, -(edge.far - 2), -0.03, gravel);
    for (const side of SIDES) for (let a = -this.reach(side) + 5; a < this.reach(side); a += 21) this.lamp(...this.spot(side, a, 23), TURN[side]);
  }

  private lamp(x: number, z: number, turn: number) {
    const { solid, light } = this, on = light.mood.street.lamps[1] > 0, at = place(x, 0, z, 0, turn);
    solid.add(new THREE.CylinderGeometry(0.06, 0.1, 6, 6), at.clone().multiply(place(0, 3, 0)), "#2c3138");
    solid.add(new THREE.BoxGeometry(0.08, 0.08, 1.5), at.clone().multiply(place(0, 6, 0.7)), "#2c3138");
    solid.add(new THREE.BoxGeometry(0.34, 0.14, 0.7), at.clone().multiply(place(0, 5.97, 1.4)), "#4a5059");
    if (!on) return;
    this.glow.add(new THREE.PlaneGeometry(0.28, 0.6), at.clone().multiply(place(0, 5.89, 1.4, Math.PI / 2)), new THREE.Color(3, 2, 1));
    const p = new THREE.Vector3(0, 5.8, 1.4).applyMatrix4(at);
    this.stars.push({ x: p.x, y: p.y, z: p.z, size: 3.6, colour: new THREE.Color(1, 0.62, 0.28).multiplyScalar(0.8) });
    this.pools.push(new THREE.PlaneGeometry(12, 12).applyMatrix4(place(p.x, 0.02, p.z, -Math.PI / 2)));
  }

  private car(x: number, z: number, turn: number, tint: string) {
    const { solid } = this, at = place(x, 0, z, 0, turn), add = (w: number, h: number, d: number, lx: number, y: number, c: string) => solid.add(new THREE.BoxGeometry(w, h, d), at.clone().multiply(place(lx, y, 0)), c);
    add(4.1, 0.62, 1.72, 0, 0.6, tint);
    // A cabin that gets narrower towards its roof.
    const cabin = new THREE.BoxGeometry(2.3, 0.56, 1.52), p = cabin.getAttribute("position");
    for (let i = 0; i < p.count; i++) if (p.getY(i) > 0) p.setXYZ(i, p.getX(i) * 0.74, p.getY(i), p.getZ(i) * 0.86);
    cabin.computeVertexNormals();
    solid.add(cabin, at.clone().multiply(place(-0.15, 1.18, 0)), "#1a2029");
    add(1.66, 0.05, 1.28, -0.15, 1.475, tint);
    for (const s of [-1, 1]) for (const q of [-0.8, 0.8]) solid.add(new THREE.CylinderGeometry(0.33, 0.33, 0.2, 10), at.clone().multiply(place(s * 1.28, 0.33, q, Math.PI / 2)), "#14171b");
    for (const q of [-0.6, 0.6]) {
      add(0.05, 0.16, 0.34, 2.05, 0.68, "#f2efe2");
      this.glow.add(new THREE.PlaneGeometry(0.34, 0.12), at.clone().multiply(place(-2.07, 0.72, q, 0, -Math.PI / 2)), new THREE.Color(0.5, 0.04, 0.03));
    }
  }

  /* ---------------------------------------------------------------- houses */

  /** Rows of houses along one side, which all look at the ground. `not`: places that are taken. */
  private rows(side: Side, rows: Row[], not?: (a: number) => boolean) {
    const { r } = this;
    rows.forEach((row, back) => {
      const reach = this.reach(side) + (side === "far" || side === "near" ? back * 12 : 0);
      for (let a = -reach; a < reach; ) {
        const w = Math.round((row.wide[0] + r() * (row.wide[1] - row.wide[0])) / FIELD) * FIELD, middle = a + w / 2;
        a += w + (r() < 0.25 ? 0.5 : 0);
        if (r() < (row.alleys ?? 0)) a += 4 + r() * 5;
        if (not?.(middle)) continue;
        const floors = row.floors[0] + Math.floor(r() * (row.floors[1] - row.floors[0] + 1)), h = floors * FIELD, deep = row.deep + r() * 2, [x, z] = this.spot(side, middle, row.off + deep / 2 + (r() < 0.3 ? 0.7 : 0)), turn = TURN[side];
        this.house(row.kind, x, z, w, deep, h + (row.shops ? 0.4 : 0), turn, row.tints[Math.floor(r() * row.tints.length)], back === 0 || this.detail > 2 ? row : { ...row, shops: false, balconies: false });
      }
    });
  }

  private house(kind: WallKind, x: number, z: number, w: number, d: number, h: number, turn: number, tint: string, row?: Row) {
    const { r, solid, light } = this, at = place(x, 0, z, 0, turn), on = (lx: number, y: number, lz: number, rx = 0, ry = 0) => at.clone().multiply(place(lx, y, lz, rx, ry));
    // Four walls, with a window in every field.
    const g = new THREE.BoxGeometry(w, h, d), uv = g.getAttribute("uv"), n = g.getAttribute("normal"), sx = Math.floor(r() * GRID) / GRID, sy = Math.floor(r() * GRID) / GRID, field = kind === "tower" ? 9 : FIELD;
    for (let k = 0; k < uv.count; k++) uv.setXY(k, sx + (uv.getX(k) * Math.max(1, Math.round((Math.abs(n.getX(k)) > 0.5 ? d : w) / field))) / GRID, sy + (uv.getY(k) * Math.max(1, Math.round(h / field))) / GRID);
    g.setIndex([...g.index!.array].filter((_, i) => i < 12 || i >= 24)); // no top, no bottom
    g.applyMatrix4(on(0, h / 2, 0));
    const pos = g.getAttribute("position"), col = new Float32Array(pos.count * 3), c = new THREE.Color(), way = new THREE.Vector3(), own = new THREE.Color(tint);
    for (let k = 0; k < pos.count; k++) light.outside(way.fromBufferAttribute(g.getAttribute("normal"), k), pos.getY(k), c).multiply(own).toArray(col, k * 3);
    g.setAttribute("color", new THREE.BufferAttribute(col, 3));
    this.walls.set(kind, [...(this.walls.get(kind) ?? []), g]);
    if (!row) return void solid.add(new THREE.BoxGeometry(w + 0.4, 0.8, d + 0.4), on(0, h + 0.4, 0), "#4a5160");

    const front = d / 2, cols = Math.round(w / FIELD), floors = Math.round(h / FIELD);
    if (row.shops && r() < 0.72) {
      // Shops along the pavement: one or two of eight.
      const units = Math.max(1, Math.round(w / 6)), sw = w / units;
      for (let i = 0; i < units; i++) {
        const s = new THREE.PlaneGeometry(sw - 0.3, 3.3), su = s.getAttribute("uv"), pick = Math.floor(r() * 8);
        for (let k = 0; k < 4; k++) su.setX(k, (pick + su.getX(k)) / 8);
        this.shops.push(s.applyMatrix4(on(-w / 2 + (i + 0.5) * sw, 1.72, front + 0.06)));
      }
    }
    if (row.balconies) {
      const rail = kind === "concrete" ? tint : "#23272d", out = kind === "concrete" ? 1.25 : 0.85;
      for (let f = 1; f < floors; f++) for (let i = 0; i < cols; i++) {
        // On concrete houses they go along the whole floor, on old ones here and there.
        if (kind === "concrete" ? i % 3 === 2 : r() > 0.34) continue;
        const lx = -w / 2 + (i + 0.5) * FIELD, wide = kind === "concrete" ? FIELD : 2.1, y = f * FIELD + (row.shops ? 0.15 : -0.1);
        solid.add(new THREE.BoxGeometry(wide, 0.14, out), on(lx, y, front + out / 2), "#b9b4a8");
        if (kind === "concrete") solid.add(new THREE.BoxGeometry(wide, 0.85, 0.09), on(lx, y + 0.48, front + out), rail);
        else {
          for (let q = 0; q <= 7; q++) solid.add(new THREE.PlaneGeometry(0.045, 0.9), on(lx - wide / 2 + (q * wide) / 7, y + 0.5, front + out), rail);
          solid.add(new THREE.BoxGeometry(wide, 0.05, 0.05), on(lx, y + 0.96, front + out), rail);
        }
        if (r() < 0.22) solid.add(new THREE.BoxGeometry(wide * 0.95, 0.05, out * 1.25), on(lx, y + 2.45, front + out * 0.55, 0.42), ["#3f6e4e", "#c0683a", "#d8caa2", "#5a6f8f"][Math.floor(r() * 4)]);
        if (r() < 0.3) for (let q = 0; q < 3; q++) solid.add(new THREE.IcosahedronGeometry(0.22, 0), on(lx + (q - 1) * 0.45, y + 0.95, front + out), ["#4d7a3a", "#a83a4c", "#5d8a42"][q]);
      }
    }
    if (row.roof === "gable") {
      const high = d * 0.25;
      this.gable(on(0, h, 0), w, d, high, kind === "shed" ? "#8d9aa4" : ["#b98468", "#a8705a", "#c39a80", "#a07a66", "#b58c70"][Math.floor(r() * 5)], tint);
      if (kind !== "shed") solid.add(new THREE.BoxGeometry(0.7, 1.6, 0.7), on((r() - 0.5) * w * 0.6, h + high * 0.75, -d * 0.18), "#b9a58c");
    } else {
      solid.add(new THREE.BoxGeometry(w, 0.1, d), on(0, h, 0), "#8d8c88");
      for (const [bw, bd, bx, bz] of [[w, 0.2, 0, front - 0.1], [w, 0.2, 0, -front + 0.1], [0.2, d, w / 2 - 0.1, 0], [0.2, d, -w / 2 + 0.1, 0]]) solid.add(new THREE.BoxGeometry(bw, 0.9, bd), on(bx, h + 0.45, bz), tint);
      // Up here: the stairs, water heaters in the sun, and aerials.
      solid.add(new THREE.BoxGeometry(3.4, 2.6, 3.2), on(-w * 0.2, h + 1.3, -d * 0.15), tint);
      for (let i = 0; i < 2 + r() * 2; i++) {
        const lx = w * (0.02 + r() * 0.4), lz = (r() - 0.5) * d * 0.6;
        solid.add(new THREE.BoxGeometry(1.1, 0.06, 1.8), on(lx, h + 0.75, lz, 0.7), "#22344f");
        solid.add(new THREE.CylinderGeometry(0.27, 0.27, 1.3, 8).rotateZ(Math.PI / 2), on(lx, h + 1.5, lz - 0.8), "#d4d8dc");
      }
      const ax = (r() - 0.5) * w * 0.7;
      solid.add(new THREE.BoxGeometry(0.05, 4, 0.05), on(ax, h + 2, 0), "#7b8088");
      for (let i = 0; i < 4; i++) solid.add(new THREE.BoxGeometry(1.2 - i * 0.16, 0.035, 0.035), on(ax, h + 2.7 + i * 0.33, 0), "#7b8088");
    }
  }

  /** Two slopes of tiles over a house, and a wall under them at both ends. */
  private gable(at: THREE.Matrix4, w: number, d: number, high: number, tint: string, wall: string) {
    const long = w / 2 + 0.25, out = d / 2 + 0.55, low = -(0.55 * high) / (d / 2), run = Math.hypot(out, high - low), g = new THREE.BufferGeometry(), up = out / run, side = (high - low) / run;
    const pos: number[] = [], nor: number[] = [], uv: number[] = [];
    for (const s of [1, -1]) {
      for (const [x, y, z, v] of [[-long, low, out, 0], [long, low, out, 0], [long, high, 0, run], [-long, high, 0, run]]) {
        pos.push(x * s, y, z * s);
        nor.push(0, up, side * s);
        uv.push(x / 2.4, v / 2.4);
      }
    }
    g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute("normal", new THREE.Float32BufferAttribute(nor, 3));
    g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex([0, 1, 2, 0, 2, 3, 4, 5, 6, 4, 6, 7]);
    this.tiles.push(bake(g.applyMatrix4(at), this.light, new THREE.Color(tint), true));
    const end = new THREE.Shape([new THREE.Vector2(-d / 2, 0), new THREE.Vector2(d / 2, 0), new THREE.Vector2(0, high)]);
    for (const s of [-1, 1]) this.solid.add(new THREE.ShapeGeometry(end), at.clone().multiply(place(s * (w / 2 - 0.02), 0, 0, 0, (s * Math.PI) / 2)), wall);
  }

  /* ----------------------------------------------------------------- trees */

  /** A trunk, and a crown of leaf pictures around it that are lighter where the light comes from. */
  private tree(kind: Leaves, x: number, z: number, high: number) {
    const { r, solid, light } = this, list = this.leaves.get(kind) ?? [], c = new THREE.Color(), n = new THREE.Vector3(), lean = r() * 6.28;
    const card = (size: [number, number], at: THREE.Matrix4, way: THREE.Vector3, y: number, tint: THREE.Color, dark: number) => {
      const g = new THREE.PlaneGeometry(...size).applyMatrix4(at);
      light.outside(way, y + 3, c).multiply(tint).multiplyScalar(dark * 1.28);
      g.setAttribute("color", new THREE.Float32BufferAttribute([c.toArray(), c.toArray(), c.toArray(), c.toArray()].flat(), 3));
      list.push(g);
    };
    const tint = new THREE.Color(kind === "needle" ? "#7d9270" : ["#a3b67c", "#8fa86c", "#b3b683", "#93ab78"][Math.floor(r() * 4)]);
    if (kind === "palm") {
      solid.add(new THREE.CylinderGeometry(0.14, 0.24, high, 7), place(x, high / 2, z), "#8a7355");
      for (let i = 0; i < 11; i++) {
        const a = lean + (i / 11) * 6.28, drop = i % 2 ? 0.55 : 0.1, long = high * 0.42;
        // A frond: from the top outwards, bent down.
        card([long, long * 0.5], place(x, high, z, 0, a).multiply(new THREE.Matrix4().makeRotationZ(-drop)).multiply(place(long / 2, 0, 0, -Math.PI / 2 + 0.5)), n.set(Math.cos(a) * 0.5, 0.85, -Math.sin(a) * 0.5), high, tint, 0.95);
      }
    } else {
      const tall = kind === "needle", rx = tall ? high * 0.12 : high * 0.36, ry = tall ? high * 0.47 : high * 0.33, my = tall ? high * 0.53 : high * 0.66, cards = this.detail > 1 ? (tall ? 9 : 14) : tall ? 6 : 8;
      solid.add(new THREE.CylinderGeometry(high * 0.012 + 0.04, high * 0.022 + 0.05, my, 6), place(x, my / 2, z), "#5a4631");
      for (let i = 0; i < cards; i++) {
        const v = 1 - (2 * (i + 0.5)) / cards, a = lean + i * 2.4, s = Math.sqrt(1 - v * v);
        n.set(Math.cos(a) * s, v, Math.sin(a) * s);
        const size = tall ? high * 0.27 : high * 0.5;
        const at = place(x + n.x * rx * 0.62, my + v * ry * (tall ? 0.86 : 0.7), z + n.z * rx * 0.62, (r() - 0.5) * 0.7, a * 1.7);
        card([size * (tall ? 0.72 : 1), size * (tall ? 1.35 : 0.88)], at, n, my, tint, 0.62 + 0.3 * (v + 1) * 0.5 + r() * 0.16);
      }
    }
    this.leaves.set(kind, list);
  }

  /* ------------------------------------------------------------ landmarks */

  private church(x: number, z: number) {
    const { solid } = this, white = "#f0e4cc", tile = "#a4523a";
    solid.box(13, 9, 17, x, 0, z, white);
    solid.box(9, 3, 9, x, 9, z, white);
    solid.add(new THREE.CylinderGeometry(3.7, 3.7, 3, 16), place(x, 13.4, z), white);
    solid.add(new THREE.SphereGeometry(4.1, 20, 10, 0, 6.29, 0, Math.PI / 2), place(x, 14.8, z), tile);
    const gable = new THREE.Shape([new THREE.Vector2(-7, 0), new THREE.Vector2(0, 3.2), new THREE.Vector2(7, 0)]);
    solid.add(new THREE.ExtrudeGeometry(gable, { depth: 17.6, bevelEnabled: false }), place(x, 9, z - 8.8), tile);
    // The bell tower, open at the top.
    const tx = x + 9.2, tz = z + 5;
    solid.box(4, 16, 4, tx, 0, tz, white);
    for (const [a, b] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) solid.box(0.9, 3.6, 0.9, tx + a * 1.5, 16, tz + b * 1.5, white);
    solid.box(4.5, 0.5, 4.5, tx, 19.6, tz, white);
    solid.add(new THREE.ConeGeometry(3, 3, 4, 1, false, Math.PI / 4), place(tx, 21.6, tz), tile);
    solid.add(new THREE.CylinderGeometry(0.35, 0.75, 1.1, 10), place(tx, 18.2, tz), "#b98a3a");
    for (const [cx, cy, cz] of [[x, 19.4, z], [tx, 23.6, tz]]) {
      solid.box(0.16, 1.7, 0.16, cx, cy - 0.6, cz, "#d9c07a");
      solid.box(0.95, 0.16, 0.16, cx, cy + 0.35, cz, "#d9c07a");
    }
    const lit = new THREE.Color(1.5, 0.98, 0.45);
    for (let i = 0; i < 3; i++) this.glow.add(new THREE.CapsuleGeometry(0.55, 1.7, 2, 8).scale(1, 1, 0.06), place(x - 4 + i * 4, 5, z + 8.53), lit);
    solid.box(2.2, 3.4, 0.2, x, 0, z + 8.5, "#6b3f2a");
  }

  /** A hill in the distance, with houses on it whose windows are lit. */
  private hill(x: number, z: number, rx: number, rz: number, high: number, tint: string, houses: number, green = 0) {
    const { r, solid } = this, g = new THREE.SphereGeometry(1, 72, 22, 0, Math.PI * 2, 0, Math.PI / 2), p = g.getAttribute("position");
    const bump = (a: number, b: number) => 1 + 0.08 * Math.sin(a * 3 + b * 7) + 0.045 * Math.sin(a * 8 + b * 5) + 0.02 * Math.sin(a * 19 + b * 23);
    for (let i = 0; i < p.count; i++) {
      const a = Math.atan2(p.getZ(i), p.getX(i)), y = p.getY(i);
      p.setXYZ(i, p.getX(i) * rx * bump(a, y), y * high * bump(a * 2, y) - 0.5, p.getZ(i) * rz * bump(a, y));
    }
    g.computeVertexNormals();
    solid.add(g, place(x, 0, z), tint);
    const near = this.light.mood.street.windows;
    for (let i = 0; i < houses; i++) {
      const a = (r() - 0.5) * Math.PI * 0.95, v = 0.12 + r() * 0.62, s = Math.sqrt(1 - v * v) * 0.97, hx = x + Math.sin(a) * rx * s, hz = z + Math.cos(a) * rz * s, w = 4 + r() * 4, h = 3 + r() * 3.4;
      solid.box(w, h + 3, 5, hx, v * high - 3, hz, ["#d9c6a4", "#e2dac9", "#c99f82", "#c3c5c2", "#d6b996"][i % 5], a);
      if (i % 3) this.gable(place(hx, v * high + h, hz, 0, a), w, 5, 1.2, "#a8765c", "#cbb594");
      for (let k = 0; k < 2; k++) if (r() < near * 1.5) this.glow.add(new THREE.PlaneGeometry(0.9, 1.1), place(hx, v * high + 0.9 + r() * (h - 2), hz, 0, a).multiply(place((k - 0.5) * w * 0.5, 0, 2.55)), new THREE.Color(1.3, 0.8, 0.36));
    }
    // Bushes and trees in between: far away one picture each is enough.
    const list = this.leaves.get("round") ?? [], c = new THREE.Color(), way = new THREE.Vector3();
    for (let i = 0; i < (this.detail === 0 ? 0 : green); i++) {
      const a = (r() - 0.5) * Math.PI * 1.05, v = 0.03 + r() * 0.9, s = Math.sqrt(1 - v * v) * 1.01, big = 5 + r() * 6;
      this.light.outside(way.set(Math.sin(a) * 0.4, 0.7, Math.cos(a) * 0.4), 9, c).multiply(new THREE.Color("#8c9f6c")).multiplyScalar(0.75 + r() * 0.35);
      const leaf = new THREE.PlaneGeometry(big * 1.25, big).applyMatrix4(place(x + Math.sin(a) * rx * s, v * high * 0.98 + big * 0.3, z + Math.cos(a) * rz * s, 0, a));
      leaf.setAttribute("color", new THREE.Float32BufferAttribute([c.toArray(), c.toArray(), c.toArray(), c.toArray()].flat(), 3));
      list.push(leaf);
    }
    this.leaves.set("round", list);
  }

  private temple(x: number, y: number, z: number) {
    const stone = new THREE.Color(1.25, 0.86, 0.5), dim = stone.clone().multiplyScalar(0.62), box = (w: number, h: number, d: number, bx: number, by: number, bz: number, c = stone) => this.glow.add(new THREE.BoxGeometry(w, h, d), place(x + bx, y + by + h / 2, z + bz), c);
    this.solid.box(52, 7, 30, x, y - 5, z, "#9a8664");
    box(34, 1, 18, 0, 2, 0, dim);
    for (let i = 0; i < 9; i++) for (const s of [-1, 1]) this.glow.add(new THREE.CylinderGeometry(0.75, 0.95, 8, 8), place(x - 15 + i * 3.75, y + 7, z + s * 7.4), s > 0 ? stone : dim);
    box(26, 8, 9, 0, 3, 0, dim.clone().multiplyScalar(0.5));
    box(33, 1.7, 17, 0, 11, 0);
    const gable = new THREE.Shape([new THREE.Vector2(-8.8, 0), new THREE.Vector2(0, 3.4), new THREE.Vector2(8.8, 0)]);
    this.glow.add(new THREE.ExtrudeGeometry(gable, { depth: 33.5, bevelEnabled: false }), place(x - 16.75, y + 12.7, z, 0, Math.PI / 2), dim);
    this.stars.push({ x, y: y + 7, z: z + 9, size: 46, colour: new THREE.Color(0.5, 0.3, 0.12) });
  }

  /** Strings of lamps and little flags across the street. */
  private lightsOver(side: Side, off: number) {
    const reach = this.reach(side), flags = ["#d8453a", "#f0c23c", "#3f7fc4", "#f2ede0", "#4d9a5a"];
    for (let a = -reach + 7; a < reach - 16; a += 16) for (let i = 1; i < 16; i++) {
      const t = i / 16, sag = 5.6 - Math.sin(Math.PI * t) * 1.1, [x, z] = this.spot(side, a + t * 16, off - 1);
      if (i % 2) {
        this.glow.add(new THREE.OctahedronGeometry(0.11), place(x, sag, z), new THREE.Color(2.6, 1.7, 0.7));
      } else this.solid.add(new THREE.CircleGeometry(0.34, 3, -Math.PI / 2 - Math.PI / 3).scale(0.8, 1, 1), place(x, sag - 0.2, z, 0, TURN[side]), flags[(i / 2) % flags.length]);
    }
  }

  private mural(name: string, colour: string, long: number) {
    const { edge, light, trash, solid } = this, map = graffitiTexture(name, colour), high = long / 10.67, z = -(edge.far + 0.9), { tiers: [t] } = this.plan.stands[0], from = Math.max(0, t.base + t.rows * t.high - 0.4), g = new THREE.PlaneGeometry(long, high);
    const c = light.outside(new THREE.Vector3(0, 0, 1), 2, new THREE.Color()).addScalar(0.5), m = new THREE.MeshBasicMaterial({ map, color: c }), wall = new THREE.Mesh(g, m);
    wall.position.set(0, from + high / 2, z);
    this.group.add(wall);
    solid.box(long + 0.4, from + high + 0.12, 0.3, 0, 0, z - 0.2, "#7d7f80");
    trash.push(map, g, m);
  }

  private bandstand(x: number, z: number) {
    const { solid } = this;
    solid.add(new THREE.CylinderGeometry(4.4, 4.6, 0.9, 8), place(x, 0.45, z), "#b9b2a2");
    for (let i = 0; i < 8; i++) solid.box(0.18, 3.6, 0.18, x + Math.cos((i * Math.PI) / 4) * 3.9, 0.9, z + Math.sin((i * Math.PI) / 4) * 3.9, "#f2efe6");
    solid.add(new THREE.ConeGeometry(5.1, 2.3, 8), place(x, 5.6, z), "#3f7a5c");
    solid.add(new THREE.SphereGeometry(0.35, 8, 6), place(x, 6.9, z), "#d9b04a");
  }

  private swings(x: number, z: number) {
    const { solid } = this, red = "#d1483a", blue = "#3a78c2", yellow = "#e6b730";
    for (const s of [-1, 1]) for (const q of [-1, 1]) solid.add(new THREE.CylinderGeometry(0.07, 0.07, 3.3, 6), place(x + s * 2.6, 1.55, z + q * 0.7, q * 0.42), blue);
    solid.box(5.4, 0.12, 0.12, x, 3, z, blue);
    for (const s of [-1.2, 1.2]) {
      for (const q of [-0.22, 0.22]) solid.box(0.02, 2.3, 0.02, x + s + q, 0.7, z, "#8a8f96");
      solid.box(0.55, 0.05, 0.25, x + s, 0.65, z, red);
    }
    // A slide.
    solid.box(1.3, 2, 1.3, x + 7, 0, z, yellow);
    solid.add(new THREE.BoxGeometry(1, 0.08, 3.8), place(x + 7, 1.1, z + 2.2, 0.56), red);
    solid.add(new THREE.ConeGeometry(1.3, 1.1, 4, 1, false, Math.PI / 4), place(x + 7, 4, z), red);
    for (const [a, b] of [[-0.6, -0.6], [0.6, -0.6], [-0.6, 0.6], [0.6, 0.6]]) solid.box(0.09, 1.6, 0.09, x + 7 + a, 2, z + b, blue);
  }

  /** Two hot-air balloons far over the trees. */
  private kites() {
    const { solid, edge } = this;
    for (const [x, y, z, s, a, b] of [[-edge.x * 0.9, 62, -(edge.far + 150), 9, "#d8453a", "#f3ead2"], [edge.x * 1.25, 84, -(edge.far + 190), 8, "#e6a92f", "#2f6fae"]] as const) {
      for (let i = 0; i < 12; i++) solid.add(new THREE.SphereGeometry(s, 3, 14, (i * Math.PI) / 6, Math.PI / 6), place(x, y, z), i % 2 ? a : b);
      solid.add(new THREE.CylinderGeometry(s * 0.72, 0.9, s * 0.9, 12, 1, true), place(x, y - s * 1.12, z), a);
      solid.box(1.7, 1.3, 1.7, x, y - s * 1.12 - s * 0.45 - 2.6, z, "#8a6236");
    }
  }

  private container(x: number, y: number, z: number, turn: number, tint: string) {
    const g = new THREE.BoxGeometry(12.2, 2.55, 2.44), at = place(x, y + 1.28, z, 0, turn), n = new THREE.Vector3(), c = new THREE.Color(), own = new THREE.Color(tint);
    g.applyMatrix4(at);
    const p = g.getAttribute("position"), col = new Float32Array(p.count * 3);
    for (let i = 0; i < p.count; i++) this.light.outside(n.fromBufferAttribute(g.getAttribute("normal"), i), p.getY(i), c).multiply(own).toArray(col, i * 3);
    g.setAttribute("color", new THREE.BufferAttribute(col, 3));
    this.boxes.push(g);
  }

  /** A crane for containers: four legs, a long arm over the water, and lamps. */
  private crane(x: number, z: number, turn: number) {
    const { solid } = this, tint = turn ? "#c8a02c" : "#c2502e", top = 27;
    for (const a of [-5.5, 5.5]) for (const b of [-5, 5]) solid.box(1, top, 1, x + a, 0, z + b, tint);
    for (const a of [-5.5, 5.5]) for (const y of [8, top - 1]) solid.box(0.8, 0.9, 10, x + a, y, z, tint);
    for (const b of [-5, 5]) solid.box(11, 1, 0.8, x, top - 1, z + b, tint);
    solid.box(2.4, 1.8, 58, x, top + 1, z - 15, tint);
    solid.box(1, 13, 1, x, top + 2.6, z + 1, tint);
    for (const [to, y] of [[-40, 0], [12, 0], [-20, 0]] as const) {
      const long = Math.hypot(to, 12), a = Math.atan2(12, Math.abs(to));
      solid.add(new THREE.BoxGeometry(0.16, 0.16, long), place(x, top + 8.8 + y, z + 1 + to / 2, to < 0 ? -a : a), "#6d737b");
    }
    solid.box(4, 3, 5, x, top + 2.8, z + 9, "#d9dde1");
    solid.box(2, 2.2, 2.4, x, top - 1.6, z - 18, "#d9dde1");
    solid.box(0.1, 11, 0.1, x, top - 12, z - 22, "#30353c");
    this.container(x, top - 15, z - 22, 0, "#2c6da8");
    for (const [y, q, red] of [[top + 15.6, 1, 1], [top + 3.4, -43, 1], [top + 0.4, -8, 0], [top + 0.4, -30, 0]] as const) this.stars.push({ x, y, z: z + q, size: red ? 5 : 7, colour: red ? new THREE.Color(1.7, 0.12, 0.08) : new THREE.Color(1, 0.85, 0.6) });
  }

  private ship(x: number, z: number, paint: string[]) {
    const { solid, r } = this;
    // The hull: a long box that comes to a point.
    const hull = new THREE.BoxGeometry(92, 9, 15, 6, 1, 1), p = hull.getAttribute("position");
    for (let i = 0; i < p.count; i++) {
      const t = p.getX(i) / 46, low = p.getY(i) < 0 ? 0.72 : 1;
      p.setZ(i, p.getZ(i) * low * (t > 0.6 ? 1 - (t - 0.6) * 2.3 : 1));
      if (t > 0.9) p.setX(i, p.getX(i) + (p.getY(i) > 0 ? 6 : 0));
    }
    hull.computeVertexNormals();
    solid.add(hull, place(x, 2.6, z), "#27364a");
    solid.box(90, 0.6, 14.4, x, -1.5, z, "#8c2f27");
    for (let i = 0; i < 5; i++) for (let k = 0; k < 2 + Math.floor(r() * 3); k++) for (const q of [-1, 0, 1]) this.container(x - 22 + i * 13, 7.2 + k * 2.6, z + q * 2.7, 0, paint[Math.floor(r() * paint.length)]);
    solid.box(10, 17, 12, x - 37, 7, z, "#e9ecee");
    solid.box(11, 2.4, 14, x - 37, 21, z, "#e9ecee");
    solid.box(4, 6, 4, x - 41, 24, z, "#c4502c");
    for (let f = 0; f < 5; f++) for (let i = 0; i < 4; i++) this.glow.add(new THREE.PlaneGeometry(1.2, 1), place(x - 40.6 + i * 2.4, 9.5 + f * 2.7, z + 6.06), new THREE.Color(1.4, 1, 0.55));
    this.glow.add(new THREE.PlaneGeometry(9.6, 1.1), place(x - 37, 22.4, z + 7.06), new THREE.Color(1.1, 1, 0.75));
    this.stars.push({ x: x - 37, y: 26, z, size: 6, colour: new THREE.Color(1, 0.9, 0.7) }, { x: x + 47, y: 10, z, size: 5, colour: new THREE.Color(0.2, 1.5, 0.4) });
  }

  private lighthouse(x: number, z: number) {
    const { solid } = this;
    solid.add(new THREE.CylinderGeometry(9, 13, 5, 12), place(x, 0, z), "#6d6a64");
    solid.box(80, 3, 7, x + 42, -1.5, z, "#6d6a64");
    for (let i = 0; i < 5; i++) solid.add(new THREE.CylinderGeometry(2.7 - i * 0.24, 2.94 - i * 0.24, 4.4, 14), place(x, 4.7 + i * 4.4, z), i % 2 ? "#c23b2f" : "#f0eee8");
    solid.add(new THREE.CylinderGeometry(2.4, 2.4, 0.4, 14), place(x, 25, z), "#30353c");
    this.glow.add(new THREE.CylinderGeometry(1.1, 1.1, 2, 10), place(x, 26.2, z), new THREE.Color(4, 3.4, 2.2));
    solid.add(new THREE.ConeGeometry(1.7, 1.5, 14), place(x, 28, z), "#c23b2f");
    this.stars.push({ x, y: 26.2, z, size: 26, colour: new THREE.Color(1, 0.85, 0.55) });
    // Its beam goes round over the water.
    const { c, g } = canvas(128, 32), k = g.createLinearGradient(0, 0, 128, 0);
    k.addColorStop(0, "rgba(255,238,200,.5)");
    k.addColorStop(1, "rgba(255,238,200,0)");
    g.fillStyle = k;
    g.fillRect(0, 0, 128, 32);
    const map = painted(c, false), shape = new THREE.BufferGeometry();
    const at: number[] = [], uv: number[] = [];
    for (const s of [1, -1]) for (const [u, w] of [[0, -1], [1, -6], [1, 6], [0, -1], [1, 6], [0, 1]]) {
      at.push(s * u * 110, w * 0.5, 0);
      uv.push(u, 0.5);
    }
    shape.setAttribute("position", new THREE.Float32BufferAttribute(at, 3));
    shape.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
    const m = new THREE.MeshBasicMaterial({ map, transparent: true, opacity: 0.3, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false });
    this.beam = new THREE.Mesh(shape, m);
    this.beam.position.set(x, 26.2, z);
    this.group.add(this.beam);
    this.trash.push(map, shape, m);
  }

  /** The sea: small waves that catch the light of the sky. */
  private water(from: number) {
    const { light: { mood: { sky, haze } }, trash } = this, g = new THREE.PlaneGeometry(900, 400).rotateX(-Math.PI / 2).translate(0, -1.7, -(from + 199));
    const m = new THREE.ShaderMaterial({
      uniforms: { uTime: this.time, uLow: { value: new THREE.Color(sky.low) }, uHigh: { value: new THREE.Color(sky.middle) }, uDeep: { value: new THREE.Color("#0a1a2c") }, uHaze: { value: new THREE.Color(haze.colour) } },
      vertexShader: "varying vec3 vAt; void main() { vAt = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }",
      fragmentShader: `
        uniform float uTime;
        uniform vec3 uLow, uHigh, uDeep, uHaze;
        varying vec3 vAt;
        void main() {
          vec3 eye = cameraPosition - vAt;
          float far = length(eye), calm = exp(-far / 85.);
          eye /= far;
          vec2 p = vAt.xz, slope = vec2(0.);
          // Waves of several lengths, each on its way to somewhere else.
          for (int i = 0; i < 6; i++) {
            float k = .21 * pow(1.72, float(i)), a = float(i) * 2.4 + .5;
            vec2 way = vec2(cos(a), sin(a)), over = vec2(-way.y, way.x);
            // The crests are not straight, and short waves cannot be seen from far away.
            float w = dot(p, way) * k + uTime * (.5 + .3 * float(i)) + sin(dot(p, over) * k * .43 + float(i) * 1.7 + uTime * .2) * 1.9;
            slope += way * cos(w) * .085 * exp(-far * k * .012);
          }
          slope *= .3 + calm;
          vec3 n = normalize(vec3(-slope.x, 1., -slope.y));
          vec3 r = reflect(-eye, n);
          float up = clamp(r.y, 0., 1.), shine = .04 + .96 * pow(1. - max(dot(eye, n), 0.), 4.);
          vec3 col = mix(uDeep, mix(uLow, uHigh, smoothstep(.0, .34, up)), shine);
          col = mix(uHaze, col, exp(-max(far - 120., 0.) / 330.));
          gl_FragColor = vec4(col, 1.);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    });
    trash.push(g, m);
    this.group.add(new THREE.Mesh(g, m));
  }

  /* ------------------------------------------------------- all in one piece */

  private finish() {
    const { group, trash, light } = this, keep = <T extends { dispose(): void }>(x: T) => (trash.push(x), x), { windows } = light.mood.street;
    for (const [kind, list] of this.walls) {
      const { map, lights } = wallTextures(kind, windows), m = keep(new THREE.MeshBasicMaterial({ map: keep(map), vertexColors: true }));
      m.onBeforeCompile = (sh) => {
        sh.uniforms.uLights = { value: lights };
        sh.fragmentShader = sh.fragmentShader.replace("#include <common>", "#include <common>\nuniform sampler2D uLights;").replace("#include <color_fragment>", "#include <color_fragment>\ndiffuseColor.rgb += texture2D(uLights, vMapUv).rgb * 1.15;");
      };
      m.customProgramCacheKey = () => "lit-wall";
      keep(lights);
      group.add(new THREE.Mesh(keep(join(list)), m));
    }
    if (this.shops.length) {
      const words = ["ΚΑΦΕΝΕΙΟ", "BAKERY", "ΠΕΡΙΠΤΕΡΟ", "PIZZA", "ΤΑΒΕΡΝΑ", "BARBER", "ΦΡΟΥΤΑ", "SPORTS"], day = 0.55 + windows * 0.75;
      group.add(new THREE.Mesh(keep(join(this.shops)), keep(new THREE.MeshBasicMaterial({ map: keep(shopsTexture(words)), color: new THREE.Color(day, day, day) }))));
    }
    if (this.tiles.length) group.add(new THREE.Mesh(keep(join(this.tiles)), keep(new THREE.MeshBasicMaterial({ map: keep(tilesTexture()), vertexColors: true, side: THREE.DoubleSide }))));
    if (this.boxes.length) group.add(new THREE.Mesh(keep(join(this.boxes)), keep(new THREE.MeshBasicMaterial({ map: keep(containerTexture()), vertexColors: true }))));
    for (const [kind, list] of this.leaves) if (list.length) group.add(new THREE.Mesh(keep(join(list)), keep(new THREE.MeshBasicMaterial({ map: keep(leafTexture(kind)), vertexColors: true, alphaTest: 0.34, side: THREE.DoubleSide }))));
    if (!this.solid.empty) group.add(new THREE.Mesh(keep(this.solid.one()), keep(new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide }))));
    if (!this.glow.empty) group.add(this.glow.mesh(trash));
    if (this.pools.length) {
      const { c, g } = canvas(64, 64), k = g.createRadialGradient(32, 32, 0, 32, 32, 32), power = 0.32 * light.mood.street.lamps[1];
      k.addColorStop(0, "rgba(255,190,110,1)");
      k.addColorStop(0.5, "rgba(255,170,90,.32)");
      k.addColorStop(1, "rgba(255,160,80,0)");
      g.fillStyle = k;
      g.fillRect(0, 0, 64, 64);
      const m = new THREE.Mesh(keep(join(this.pools)), keep(new THREE.MeshBasicMaterial({ map: keep(painted(c, false)), color: new THREE.Color(power, power, power), blending: THREE.AdditiveBlending, transparent: true, depthWrite: false })));
      m.renderOrder = 1;
      group.add(m);
    }
    if (this.stars.length) group.add(halos(this.stars, trash));
    // Nothing here ever moves by itself: no matrices to work out for every picture.
    group.traverse((x) => {
      if (x === this.beam) return;
      x.updateMatrix();
      x.matrixAutoUpdate = false;
      if (x !== group) x.renderOrder ||= DRAWN.town; // (an order on the group itself would come before all others)
    });
  }

  update(dt: number) {
    this.time.value += dt;
    if (this.beam) this.beam.rotation.y = this.time.value * 0.5;
  }

  dispose() {
    this.trash.forEach((t) => t.dispose());
    this.group.clear();
  }
}

/** A house on that side turns its front to the pitch. */
const TURN: Record<Side, number> = { far: 0, near: Math.PI, left: Math.PI / 2, right: -Math.PI / 2 };
