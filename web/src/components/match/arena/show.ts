/**
 * The broadcast: puts the players, the stadium, the crowd, the lights and the cameras together on
 * one canvas and draws what happens on the `Stage`: a match the director acts out, or one that the
 * user plays by hand. It adapts to the device: strong graphics
 * cards get the full TV picture; weaker ones drop effects first, then shadows and sharpness — so
 * the match always runs smoothly. Browser-only (three.js, no React).
 */
import * as THREE from "three";

import { graphicsCard, levelFor, type Level } from "@/lib/match3d/device";
import { ANYWHERE, planFor, type Ground, type Plan } from "@/lib/match3d/ground";
import type { Stage } from "@/lib/match3d/stage";

import { CameraCrew } from "./cameras";
import { Crowd, Flags, photographCrowd } from "./crowd";
import { Confetti, MatchBall, NameTag, Streak } from "./extras";
import { Turf } from "./grass";
import { Floodlights, Picture } from "./light";
import { Daylight } from "./mood";
import { People } from "./people";
import { Shade } from "./shade";
import { grassAt, spotOf } from "./sight";
import { Sky } from "./sky";
import type { Squad } from "./squad";
import { seats, Stadium } from "./stadium";
import { Town } from "./town";

/**
 * `shade`: size of the picture with everybody's shadows on the grass (0 = round spots instead).
 * `shadows`: also the shadows people throw on themselves and on each other. `blades`: tufts of grass
 * around a camera that comes down to the pitch. `cloth`: pixels across a painted kit.
 */
const SETTINGS: Record<Level, { sharp: number; crowd: number; shade: number; shadows: boolean; picture: boolean; blades: number; cloth: number }> = {
  3: { sharp: 1.75, crowd: 1, shade: 2048, shadows: true, picture: true, blades: 120_000, cloth: 2048 },
  2: { sharp: 1.25, crowd: 0.85, shade: 1024, shadows: true, picture: false, blades: 30_000, cloth: 1024 },
  1: { sharp: 0.9, crowd: 0.5, shade: 1024, shadows: false, picture: false, blades: 0, cloth: 512 },
  0: { sharp: 0.5, crowd: 0.08, shade: 0, shadows: false, picture: false, blades: 0, cloth: 512 },
};
/** Pictures a second below which a level is too much for the device. */
const TOO_SLOW: Record<Level, number> = { 3: 36, 2: 27, 1: 0, 0: 0 };

export type ShowOptions = {
  homeTeam: string;
  awayTeam: string;
  homeColor: string;
  awayColor: string;
  /** Where they play (left out: in a finished ground somewhere). */
  ground?: Ground;
  /** Not above this level (after the device could not keep up). */
  atMost?: Level;
};

/** The colour of friends in the same team. */
const FRIEND = "#7dd3fc";

/** Lets the page breathe between two heavy steps (buttons keep working while the stadium is built). */
const breath = () => new Promise<void>((r) => setTimeout(r, 0));

export class Show {
  readonly crew: CameraCrew;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(30, 16 / 9, 0.3, 500);
  private readonly tag: NameTag;
  /** Friends in the same team. */
  private readonly friends: NameTag[];
  private time = 0;
  private readonly confetti: Confetti;
  private readonly ball: MatchBall;
  private readonly streak = new Streak();
  private readonly lights: Floodlights;
  private picture: Picture | null = null;
  private crowd: Crowd | null = null;
  private flags: Flags | null = null;
  private shade: Shade | null = null;
  private turf: Turf | null = null;
  private stadium: Stadium | null = null;
  private town: Town | null = null;
  private readonly light: Daylight;
  private readonly plan: Plan;
  private readonly sky: Sky;
  private people: People | null = null;
  private photo: THREE.WebGLRenderTarget | null = null;
  private width = 1280;
  private height = 720;
  private pace = { t: -1.5, frames: 0 };
  private partying = false;
  /** One level down is on its way: the shaders for it that the graphics card is still working on. */
  private coming: { isReady(): boolean }[] | null = null;

  private constructor(
    private readonly gl: THREE.WebGLRenderer,
    private readonly stage: Stage,
    public level: Level,
    o: ShowOptions,
  ) {
    const { shadows } = SETTINGS[this.level];
    gl.shadowMap.enabled = shadows;
    gl.shadowMap.type = THREE.PCFShadowMap;
    gl.toneMapping = THREE.ACESFilmicToneMapping;
    this.plan = planFor(stage.pitch, o.ground);
    this.light = new Daylight((o.ground ?? ANYWHERE).design);
    this.sky = new Sky(this.light);
    const { haze } = this.light.mood;
    this.scene.background = new THREE.Color(haze.colour);
    this.scene.fog = new THREE.Fog(haze.colour, haze.near, haze.far);
    this.lights = new Floodlights(gl, this.scene, this.light, { shadows, reflections: level > 0 });
    this.crew = new CameraCrew(stage, this.camera);
    this.ball = new MatchBall(shadows);
    const colours = { home: o.homeColor, away: o.awayColor };
    this.tag = new NameTag(colours);
    this.friends = Array.from({ length: 3 }, () => new NameTag({ home: FRIEND, away: FRIEND }));
    this.confetti = new Confetti(colours);
    this.scene.add(this.sky.mesh, this.lights.group, this.ball.group, this.streak.mesh, this.tag.sprite, ...this.friends.map((t) => t.sprite), this.confetti.mesh);
  }

  /**
   * Builds everything step by step (`onPart` hears how far it is, 0–1). Returns null when `wanted`
   * says the page has moved on.
   */
  static async create(canvas: HTMLCanvasElement, squad: Squad, stage: Stage, o: ShowOptions, wanted: () => boolean, onPart?: (part: number) => void): Promise<Show | null> {
    const level = Math.min(levelFor(graphicsCard() ?? "", navigator.hardwareConcurrency ?? 8), o.atMost ?? 3) as Level;
    const gl = new THREE.WebGLRenderer({ canvas, antialias: level > 0, powerPreference: "high-performance" });
    const show = new Show(gl, stage, level, o);
    let part = 0;
    const go = async () => {
      onPart?.(Math.min(1, part++ / 14));
      await breath();
      if (!wanted()) throw new Gone();
    };
    try {
      const s = SETTINGS[show.level], { pitch } = stage, { plan, light } = show;
      const look = { homeTeam: o.homeTeam, awayTeam: o.awayTeam, homeColor: o.homeColor, awayColor: o.awayColor, shadows: s.shadows };
      await go();
      const people = (show.people = new People(squad, stage, { ...look, cloth: s.cloth }));
      show.scene.add(people.group);
      await go();
      show.stadium = new Stadium(look, plan, light);
      if (s.shade) show.shade = new Shade(squad, people.persons, s.shade, show.stadium.casters, pitch);
      people.setSpots(!show.shade);
      show.ball.setSpot(!show.shade);
      show.turf = new Turf({ plan, light, shade: show.shade, blades: s.blades });
      show.scene.add(show.turf.group, show.stadium.group);
      await go();
      show.town = new Town(plan, light, show.level, o.homeColor);
      show.scene.add(show.town.group);
      await go();
      show.photo = await photographCrowd(gl, squad, people.kits.home, people.kits.away, go);
      const taken = seats(plan, s.crowd);
      show.crowd = new Crowd(taken, show.photo.texture);
      show.flags = new Flags(taken, o.homeColor, o.awayColor, { x: plan.front.x, z: pitch.halfWidth, y: plan.stands[0].tiers[0].base }, pitch.cage ? 7 : 22);
      show.scene.add(show.crowd.group, show.flags.mesh);
      await go();
      show.resize(canvas.clientWidth || 1280, canvas.clientHeight || 720);
      if (s.picture) show.picture = new Picture(gl, show.scene, show.camera);
      show.update(0, 0, { aside: 0 });
      // Prepare the shaders in the background, so the first picture does not freeze the page.
      gl.setRenderTarget(show.picture?.target ?? null);
      const ready = gl.compileAsync(show.scene, show.camera);
      gl.setRenderTarget(null);
      await ready;
      await go();
      show.draw(0);
      return show;
    } catch (e) {
      show.dispose();
      if (e instanceof Gone) return null;
      throw e;
    }
  }

  resize(width: number, height: number) {
    if (width < 2 || height < 2) return;
    this.width = width;
    this.height = height;
    this.gl.setPixelRatio(Math.min(window.devicePixelRatio || 1, SETTINGS[this.level].sharp));
    this.gl.setSize(width, height, false);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.picture?.resize(this.gl);
  }

  /* Where things are in the picture, for fingers on it (pixels from its top left corner). */

  get size() {
    return { x: this.width, y: this.height };
  }
  spot(x: number, y: number, z: number) {
    return spotOf(this.camera, this.size, x, y, z);
  }
  grass(x: number, y: number) {
    return grassAt(this.camera, this.size, x, y);
  }

  /** `dt` seconds of match time have passed (after every small step of the match, several a picture on slow devices). */
  step(dt: number) {
    this.people?.update(dt, false);
  }

  /** Name and face of a player who has come on. */
  substituted(index: number) {
    this.people?.substituted(index);
  }

  /** Everything around the players: cameras, ball, light, crowd. `delta` real seconds, `sceneDt` seconds of the scene (0 = paused). */
  update(delta: number, sceneDt: number, o: { aside: number; calm?: boolean }) {
    const { stage: d, crew, people } = this;
    if (!people) return;
    people.update(0, true);
    const waiting = d.liningUp;
    const small = this.height < 300;
    crew.update(waiting ? delta : sceneDt, { small, aside: o.aside, calm: Boolean(o.calm) });
    this.camera.updateMatrixWorld();
    if ((d.party !== null) !== this.partying) {
      this.partying = !this.partying;
      if (d.party && d.hero) people.clearView(this.camera.position, d.hero, d.party);
      else people.clearView(null);
    }
    this.lights.follow(crew.at.x, crew.at.z, crew.reach);
    const hands = people.handsAt(d.ball.owner);
    this.ball.update(sceneDt * d.timeScale, d, hands, crew.heightAt(this.ball.at) / this.height);
    this.streak.update(sceneDt, d.ballFast, this.ball.at, this.camera);
    const live = d.camera === "broadcast" || d.camera === "shot";
    this.turf?.mark(d, sceneDt);
    const { pointer } = d, part = Math.max(0.05, Math.min(0.13, 34 / this.height)) * (pointer === undefined ? 1 : 0.8);
    const over = (tag: NameTag, i: number | null, size: number) => tag.update(delta, d, i, live, (k, out) => people.headOf(k, out), (p) => crew.heightAt(p), size);
    over(this.tag, pointer === undefined ? d.ball.owner : (pointer?.player ?? null), part);
    // (Theirs grows and shrinks while they call for the ball.)
    this.time += delta;
    this.friends.forEach((tag, k) => {
      const f = pointer?.friends?.[k];
      over(tag, f?.player ?? null, part * (f?.calling ? 1 + 0.25 * Math.sin(this.time * 14) : 0.8));
    });
    this.confetti.update(d, this.camera.position);
    // The crowd: up when their side scores, restless when a goal is near, on their feet at kick-off.
    const danger = Math.max(0, (Math.abs(d.ball.pos.x) / d.pitch.halfLength - 0.57) / 0.42) * 0.25;
    const party = d.sinceGoal < 7 ? 1 : 0;
    const base = waiting || d.camera === "kickoff" ? 0.4 : 0.05;
    const joy = (side: "home" | "away") => (party ? (d.possession === side ? 1 : 0) : Math.max(base, d.possession === side ? danger : 0));
    const mood = { home: joy("home"), away: joy("away") };
    // The long lens does the blurring; a device without it takes smaller, softer photos of the crowd.
    this.picture?.lens.set(crew.soft, this.camera.position.distanceTo(crew.at));
    const soft = this.picture ? crew.soft * 0.35 : crew.soft;
    this.crowd?.update(delta, mood, soft);
    this.flags?.update(delta, mood);
    // Pixels per metre, one metre away from the camera.
    const px = (this.height * this.gl.getPixelRatio()) / (2 * Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2)));
    people.simplify(this.camera.position, px, this.level > 2);
    this.turf?.update(delta, this.camera, 1 / px);
    this.sky.update(delta, this.camera.position);
    this.town?.update(delta);
    this.stadium?.update(delta, { x: d.ball.pos.x, y: d.ball.y, z: d.ball.pos.z, netted: d.ball.netted }, soft);
  }

  draw(delta: number) {
    if (this.coming?.every((p) => p.isReady())) this.lowered();
    // From far away nobody can see the shadows people throw on themselves: a weaker device saves them.
    const close = this.level > 2 || this.crew.reach < 20;
    this.gl.shadowMap.autoUpdate = close;
    this.people?.receive(close && this.gl.shadowMap.enabled);
    this.shade?.draw(this.gl, this.camera, this.crew.at, { at: this.ball.at, r: this.ball.size });
    if (this.picture) this.picture.render(delta, this.width / this.height);
    else this.gl.render(this.scene, this.camera);
    this.keepPace(delta);
  }

  /** Too slow for a few seconds: one level down. */
  private keepPace(delta: number) {
    const p = this.pace;
    if (document.hidden || delta <= 0 || this.coming) return;
    p.t += delta;
    if (p.t < 0) return; // the first pictures are always slow
    p.frames++;
    if (p.t < 3) return;
    if (p.frames / p.t < TOO_SLOW[this.level]) this.lower();
    p.t = 0;
    p.frames = 0;
  }

  /**
   * One level down needs other shaders, and the page would stand still for seconds while they are
   * made. So they are made in the background, and the match goes on as it is until they are there.
   */
  private lower() {
    const { gl } = this, known = new Set(gl.info.programs), before = gl.shadowMap.enabled, next = SETTINGS[Math.max(1, this.level - 1) as Level];
    this.setShadows(before && next.shadows);
    gl.setRenderTarget(next.picture ? (this.picture?.target ?? null) : null);
    gl.compile(this.scene, this.camera);
    gl.setRenderTarget(null);
    this.setShadows(before);
    this.coming = (gl.info.programs ?? []).filter((p) => !known.has(p)) as unknown as { isReady(): boolean }[];
  }

  private lowered() {
    this.coming = null;
    const before = SETTINGS[this.level].blades;
    this.level = Math.max(1, this.level - 1) as Level;
    this.pace = { t: -1.5, frames: 0 };
    const s = SETTINGS[this.level];
    if (before) this.turf?.thin(s.blades / before);
    if (!s.picture && this.picture) {
      this.picture.dispose();
      this.picture = null;
    }
    this.setShadows(this.gl.shadowMap.enabled && s.shadows);
    this.resize(this.width, this.height);
  }

  private setShadows(on: boolean) {
    if (on === this.gl.shadowMap.enabled) return;
    this.gl.shadowMap.enabled = on;
    this.lights.setShadows(on);
    this.people?.setShadows(on);
    this.ball.setShadows(on);
  }

  dispose() {
    this.picture?.dispose();
    this.crowd?.dispose();
    this.flags?.dispose();
    this.turf?.dispose();
    this.shade?.dispose();
    this.stadium?.dispose();
    this.town?.dispose();
    this.sky.dispose();
    this.people?.dispose();
    this.photo?.dispose();
    this.ball.dispose();
    this.streak.dispose();
    this.tag.dispose();
    this.friends.forEach((t) => t.dispose());
    this.confetti.dispose();
    this.lights.dispose();
    this.gl.dispose();
    this.gl.forceContextLoss(); // free the graphics memory at once
  }
}

class Gone extends Error {}
