/**
 * The broadcast: puts the players, the stadium, the crowd, the lights and the cameras together on
 * one canvas and draws what happens on the `Stage`: a match the director acts out, or one that the
 * user plays by hand. It adapts to the device: strong graphics
 * cards get the full TV picture; weaker ones drop effects first, then shadows and sharpness — so
 * the match always runs smoothly. Browser-only (three.js, no React).
 */
import * as THREE from "three";

import { graphicsCard, levelFor, type Level } from "@/lib/match3d/device";
import type { Stage } from "@/lib/match3d/stage";

import { CameraCrew } from "./cameras";
import { Crowd, photographCrowd } from "./crowd";
import { Confetti, Marks, MatchBall, NameTag, Streak } from "./extras";
import { Floodlights, Picture } from "./light";
import { People } from "./people";
import type { Squad } from "./squad";
import { seats, Stadium } from "./stadium";

const SETTINGS: Record<Level, { sharp: number; crowd: number; shadows: boolean; picture: boolean; detail: "high" | "low" }> = {
  3: { sharp: 1.75, crowd: 1, shadows: true, picture: true, detail: "high" },
  2: { sharp: 1.25, crowd: 0.85, shadows: true, picture: false, detail: "high" },
  1: { sharp: 0.9, crowd: 0.5, shadows: false, picture: false, detail: "low" },
  0: { sharp: 0.5, crowd: 0.08, shadows: false, picture: false, detail: "low" },
};
/** Pictures a second below which a level is too much for the device. */
const TOO_SLOW: Record<Level, number> = { 3: 36, 2: 27, 1: 0, 0: 0 };

export type ShowOptions = {
  homeTeam: string;
  awayTeam: string;
  homeColor: string;
  awayColor: string;
  /** Not above this level (after the device could not keep up). */
  atMost?: Level;
};

/** Lets the page breathe between two heavy steps (buttons keep working while the stadium is built). */
const breath = () => new Promise<void>((r) => setTimeout(r, 0));

export class Show {
  readonly crew: CameraCrew;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(30, 16 / 9, 0.3, 500);
  private readonly tag: NameTag;
  private readonly confetti: Confetti;
  private readonly ball: MatchBall;
  private readonly streak = new Streak();
  private readonly marks = new Marks();
  private readonly lights: Floodlights;
  private picture: Picture | null = null;
  private crowd: Crowd | null = null;
  private stadium: Stadium | null = null;
  private people: People | null = null;
  private photo: THREE.WebGLRenderTarget | null = null;
  private width = 1280;
  private height = 720;
  private pace = { t: -1.5, frames: 0 };
  private partying = false;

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
    this.scene.background = new THREE.Color("#050912");
    this.scene.fog = new THREE.Fog("#101a2e", 90, 330);
    this.lights = new Floodlights(gl, this.scene, { shadows, reflections: level > 0 });
    this.crew = new CameraCrew(stage, this.camera);
    this.ball = new MatchBall(shadows);
    const colours = { home: o.homeColor, away: o.awayColor };
    this.tag = new NameTag(colours);
    this.confetti = new Confetti(colours);
    this.scene.add(this.lights.group, this.ball.group, this.streak.mesh, this.marks.group, this.tag.sprite, this.confetti.mesh);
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
      onPart?.(Math.min(1, part++ / 13));
      await breath();
      if (!wanted()) throw new Gone();
    };
    try {
      const s = SETTINGS[show.level];
      const look = { homeTeam: o.homeTeam, awayTeam: o.awayTeam, homeColor: o.homeColor, awayColor: o.awayColor, shadows: s.shadows };
      await go();
      const people = (show.people = new People(squad, stage, { ...look, detail: s.detail }));
      show.scene.add(people.group);
      await go();
      show.stadium = new Stadium(look);
      show.scene.add(show.stadium.group);
      await go();
      show.photo = await photographCrowd(gl, squad, people.kits.home, people.kits.away, go);
      show.crowd = new Crowd(seats(s.crowd), show.photo.texture);
      show.scene.add(show.crowd.group);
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
    this.marks.update(d, sceneDt);
    this.tag.update(delta, d, live, (i, out) => people.headOf(i, out), (p) => crew.heightAt(p), Math.max(0.05, Math.min(0.13, 34 / this.height)) * (d.pointer === undefined ? 1 : 0.8));
    this.confetti.update(d, this.camera.position);
    // The crowd: up when their side scores, restless when a goal is near, on their feet at kick-off.
    const danger = Math.max(0, (Math.abs(d.ball.pos.x) - 30) / 22) * 0.25;
    const party = d.sinceGoal < 7 ? 1 : 0;
    const base = waiting || d.camera === "kickoff" ? 0.4 : 0.05;
    const joy = (side: "home" | "away") => (party ? (d.possession === side ? 1 : 0) : Math.max(base, d.possession === side ? danger : 0));
    this.crowd?.update(delta, { home: joy("home"), away: joy("away") }, crew.soft);
    this.stadium?.update(delta, { x: d.ball.pos.x, y: d.ball.y, z: d.ball.pos.z, netted: d.ball.netted }, crew.soft);
  }

  draw(delta: number) {
    if (this.picture) this.picture.render(delta, this.width / this.height);
    else this.gl.render(this.scene, this.camera);
    this.keepPace(delta);
  }

  /** Too slow for a few seconds: one level down. */
  private keepPace(delta: number) {
    const p = this.pace;
    if (document.hidden || delta <= 0) return;
    p.t += delta;
    if (p.t < 0) return; // the first pictures are always slow
    p.frames++;
    if (p.t < 3) return;
    if (p.frames / p.t < TOO_SLOW[this.level]) this.lower();
    p.t = 0;
    p.frames = 0;
  }

  private lower() {
    this.level = Math.max(1, this.level - 1) as Level;
    this.pace.t = -1.5;
    const s = SETTINGS[this.level];
    if (!s.picture && this.picture) {
      this.picture.dispose();
      this.picture = null;
    }
    if (!s.shadows && this.gl.shadowMap.enabled) {
      this.gl.shadowMap.enabled = false;
      this.lights.setShadows(false);
      this.people?.setShadows(false);
      this.ball.setShadows(false);
    }
    this.resize(this.width, this.height);
  }

  dispose() {
    this.picture?.dispose();
    this.crowd?.dispose();
    this.stadium?.dispose();
    this.people?.dispose();
    this.photo?.dispose();
    this.ball.dispose();
    this.streak.dispose();
    this.marks.dispose();
    this.tag.dispose();
    this.confetti.dispose();
    this.lights.dispose();
    this.gl.dispose();
    this.gl.forceContextLoss(); // free the graphics memory at once
  }
}

class Gone extends Error {}
