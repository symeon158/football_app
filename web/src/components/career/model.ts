/**
 * One footballer on a turntable: the same body, kit, face and movements as in a match, close enough
 * to choose his looks. Browser-only (three.js, no React).
 */
import * as THREE from "three";

import { kitsFor, paintKit, paintPrints } from "@/components/match/arena/kits";
import { Floodlights } from "@/components/match/arena/light";
import { bodyMaterial, headMaterials, setFace, type BodyControls, type FaceControls } from "@/components/match/arena/looks";
import { Daylight } from "@/components/match/arena/mood";
import { figure, shapeOf } from "@/components/match/arena/people";
import type { Squad } from "@/components/match/arena/squad";
import { SERIES_COLORS } from "@/components/players/series-colors";
import { restingBall, type Agent } from "@/lib/match3d/director";
import { Footballer, type Surroundings } from "@/lib/match3d/footballer";
import { BOOTS, type Look } from "@/lib/match3d/look";

/** What the picture is about. */
export type Aim = "all" | "face" | "back" | "boots";
/** Where the camera looks (metres above the grass, for somebody of normal size), how many metres of height it shows, and which way the player is turned. */
const AIMS: Record<Aim, { y: number; size: number; turn: number }> = {
  all: { y: 0.93, size: 2.2, turn: 0.35 },
  face: { y: 1.66, size: 0.56, turn: 0.3 },
  back: { y: 1.2, size: 1.25, turn: Math.PI },
  boots: { y: 0.24, size: 0.95, turn: 0.9 },
};
const DISTANCE = 6;

export type Wear = { name: string; number: number; look: Look };

export class PlayerModel {
  aim: Aim = "all";
  private readonly gl: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(20, 1, 0.5, 40);
  private readonly lights: Floodlights;
  private readonly table = new THREE.Group();
  private readonly agent: Agent;
  private readonly body: Footballer;
  private readonly kit: ReturnType<typeof kitsFor>["home"];
  private readonly shirt: THREE.CanvasTexture;
  private readonly around: Surroundings = { ball: restingBall({ x: 0, z: 40 }), onBall: false, arrivalIn: Infinity, cuts: 0, scene: "line-up", dejected: false };
  private person: { root: THREE.Group; look: BodyControls; face: FaceControls; trash: { dispose(): void }[] } | null = null;
  private prints: THREE.CanvasTexture | null = null;
  /**
   * What the last picture was drawn with. It goes only after the next one: a program on the graphics
   * card is thrown away with its last material, and compiling it again would stop the page for a moment.
   * For the same reason the materials of the small pictures stay (`spare`): with and without loose hair.
   */
  private old: { dispose(): void }[] = [];
  private readonly spare: { dispose(): void }[] = [];
  private worn: Wear | null = null;
  private readonly floor: THREE.Mesh<THREE.CircleGeometry, THREE.MeshBasicMaterial>;
  private size = 1;
  /** Turned by hand, on top of what the picture asks for; and the camera on its way to where it should be. */
  private spin = 0;
  private now = { ...AIMS.all };

  constructor(canvas: HTMLCanvasElement, private readonly squad: Squad, club: string, sharp: boolean) {
    const gl = (this.gl = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true }));
    gl.toneMapping = THREE.ACESFilmicToneMapping;
    gl.shadowMap.enabled = sharp;
    gl.shadowMap.type = THREE.PCFShadowMap;
    this.lights = new Floodlights(gl, this.scene, new Daylight("bowl"), { shadows: sharp, reflections: sharp });
    this.lights.follow(0, 0, 1.6);
    this.kit = kitsFor(club, "Visitors", SERIES_COLORS[0], SERIES_COLORS[1]).home;
    this.shirt = paintKit(this.kit, club, sharp ? 2048 : 1024);
    this.agent = {
      side: "home", index: 9, number: 10, name: "", isKeeper: false, base: { x: 0, z: 0 }, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, facing: -Math.PI / 2, seed: 1.1,
      dive: 0, celebrate: false, star: false, kick: 0, kickKind: "pass", aim: null, contactIn: 0, tackle: 0, skill: 0, fall: 0, catching: 0, reachY: 1.1,
    };
    this.body = new Footballer(this.agent, squad.clips, squad.skeleton.joints as number[][], 1);
    this.floor = new THREE.Mesh(new THREE.CircleGeometry(0.62, 40).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: spot(), transparent: true, depthWrite: false }));
    this.scene.add(this.lights.group, this.table, this.floor);
    this.body.step(1 / 60, this.around, true);
  }

  /** His looks, name and number. Only what has changed is made anew. */
  dress(w: Wear) {
    const was = this.worn, { squad, kit } = this, { size, build } = shapeOf(w.look);
    if (!was || was.name !== w.name || was.number !== w.number) {
      if (this.prints) this.old.push(this.prints);
      this.prints = paintPrints([{ name: w.name || " ", number: w.number }], 1024);
    }
    if (this.person) this.old.push(...this.person.trash);
    this.table.clear();
    const head = squad.heads[w.look.head % squad.heads.length];
    const material = bodyMaterial(squad, { kit, kitMap: this.shirt, prints: this.prints, cell: 0, skin: head.skin, build, boots: BOOTS[w.look.boots % BOOTS.length].colour });
    const looks = headMaterials(head), { root, skeleton } = figure(squad, head, this.body.skeleton, material, looks);
    for (const m of root.children) m.castShadow = m.receiveShadow = this.gl.shadowMap.enabled;
    root.scale.setScalar(size);
    this.table.add(root);
    this.person = { root, look: material.userData as BodyControls, face: looks[0].userData as FaceControls, trash: [material, ...looks, skeleton] };
    this.size = size;
    this.worn = { ...w, look: { ...w.look } };
  }

  /** Turned by hand (radians). */
  turn(by: number) {
    this.spin += by;
  }
  /** Back to the side the picture shows. */
  show(aim: Aim) {
    this.aim = aim;
    this.spin = 0;
  }

  resize(width: number, height: number) {
    if (width < 2 || height < 2) return;
    this.gl.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.gl.setSize(width, height, false);
    this.camera.aspect = width / height;
  }

  /** Prepares the programs on the graphics card in the background, so that the first picture does not freeze the page. */
  async ready() {
    await this.gl.compileAsync(this.scene, this.camera);
  }

  /** `calm`: no gliding cameras. */
  draw(dt: number, calm: boolean) {
    const { person: p, body, camera: c, now } = this;
    if (!p) return;
    for (let left = Math.min(dt, 0.1); left > 0; left -= 1 / 60) body.step(Math.min(left, 1 / 60), this.around, false);
    body.step(0, this.around, true);
    p.root.position.set(body.root.x, 0, body.root.z);
    p.root.rotation.y = body.root.yaw;
    p.look.sway.fromArray(body.wear.sway);
    setFace(p.face, body.face);
    const to = AIMS[this.aim], k = calm ? 1 : 1 - Math.exp(-dt * 6);
    now.y += (to.y * this.size - now.y) * k;
    now.size += (to.size * (this.aim === "all" ? Math.max(1, this.size) : 1) - now.size) * k;
    now.turn += (to.turn + this.spin - now.turn) * k;
    this.table.rotation.y = now.turn;
    // At least this wide a piece must fit across, too.
    const tall = Math.max(now.size, (now.size * 0.5) / c.aspect);
    c.fov = THREE.MathUtils.radToDeg(2 * Math.atan(tall / 2 / DISTANCE));
    c.position.set(0, now.y + 0.35, DISTANCE);
    c.lookAt(0, now.y, 0);
    c.updateProjectionMatrix();
    this.gl.render(this.scene, c);
    for (const t of this.old.splice(0)) t.dispose();
  }

  /**
   * Small pictures of all the faces, one after the other (each as a data URL). They are drawn in a
   * corner of the same canvas, with the same programs on the graphics card, so nothing new has to be
   * compiled; the next `draw` paints over them before anybody sees it.
   */
  *portraits(): Generator<string> {
    const { gl, squad } = this, canvas = document.createElement("canvas"), SIZE = 112;
    canvas.width = canvas.height = SIZE;
    const g = canvas.getContext("2d")!, camera = new THREE.PerspectiveCamera(3.3, 1, 0.5, 40), whole = new THREE.Vector2();
    camera.position.set(0.9, 1.72, 5.9);
    camera.lookAt(0, 1.655, 0);
    for (const h of squad.heads) {
      const looks = headMaterials(h), body = bodyMaterial(squad, { kit: this.kit, kitMap: this.shirt, prints: this.prints, cell: 0, skin: h.skin, boots: "#ffffff" });
      const { root, skeleton } = figure(squad, h, this.body.skeleton, body, looks);
      for (const m of root.children) m.castShadow = m.receiveShadow = gl.shadowMap.enabled;
      root.rotation.y = this.body.root.yaw;
      this.table.visible = this.floor.visible = false;
      this.scene.add(root);
      gl.getSize(whole);
      const side = SIZE / gl.getPixelRatio();
      gl.setViewport(0, 0, side, side);
      gl.setScissor(0, 0, side, side);
      gl.setScissorTest(true);
      gl.setClearColor(0x1d2a3d, 1);
      gl.render(this.scene, camera);
      g.drawImage(gl.domElement, 0, gl.domElement.height - SIZE, SIZE, SIZE, 0, 0, SIZE, SIZE);
      gl.setClearColor(0x000000, 0);
      gl.setScissorTest(false);
      gl.setViewport(0, 0, whole.x, whole.y);
      this.scene.remove(root);
      this.table.visible = this.floor.visible = true;
      this.spare.push(body, ...looks);
      skeleton.dispose();
      yield canvas.toDataURL("image/webp", 0.85);
    }
  }

  dispose() {
    for (const t of [...this.old, ...this.spare, ...(this.person?.trash ?? [])]) t.dispose();
    this.prints?.dispose();
    this.shirt.dispose();
    this.floor.geometry.dispose();
    this.floor.material.map?.dispose();
    this.floor.material.dispose();
    this.lights.dispose();
    this.gl.dispose();
    this.gl.forceContextLoss();
  }
}

/** A soft shadow under his feet. */
function spot() {
  const c = document.createElement("canvas");
  c.width = c.height = 128;
  const g = c.getContext("2d")!, r = g.createRadialGradient(64, 64, 4, 64, 64, 64);
  r.addColorStop(0, "rgba(0,0,0,.6)");
  r.addColorStop(0.45, "rgba(0,0,0,.28)");
  r.addColorStop(1, "rgba(0,0,0,0)");
  g.fillStyle = r;
  g.fillRect(0, 0, 128, 128);
  return new THREE.CanvasTexture(c);
}
