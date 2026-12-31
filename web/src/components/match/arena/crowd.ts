/**
 * Supporters: thousands of real-looking people for the stands. When the match loads, the game
 * photographs its own characters (16 faces, a few outfits, four poses) into one picture; every seat
 * then shows one of those photos, always turned to the camera. They stand, clap, and jump with
 * their arms up when their side scores; cameras flash, and flags wave behind the goals.
 * Browser-only (three.js).
 */
import * as THREE from "three";

import { Mixer, Skeleton } from "@/lib/match3d/motion";

import { paintKit, type Kit } from "./kits";
import { bodyMaterial, headMaterials } from "./looks";
import { figure } from "./people";
import type { Squad } from "./squad";

const COLS = 32, ROWS = 6, CW = 64, CH = 96;
const POSES = 4;
/** What a photo shows, in metres: from the thighs to above the raised hands. */
const FRAME = { w: 1.24, h: 1.86, y: 0.5 };
export const PEOPLE = (COLS * ROWS) / POSES;
const faceOf = (person: number, squad: Squad) => (person * 5) % squad.heads.length;

/**
 * Photographs the supporters. Outfits come in thirds: home shirts, away shirts, everyday clothes.
 * `pause` is awaited between the rows, so that the page stays responsive.
 */
export async function photographCrowd(gl: THREE.WebGLRenderer, squad: Squad, home: Kit, away: Kit, pause: () => Promise<void>): Promise<THREE.WebGLRenderTarget> {
  const rt = new THREE.WebGLRenderTarget(COLS * CW, ROWS * CH, { samples: gl.getContextAttributes()?.antialias ? 4 : 0, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter });
  rt.texture.colorSpace = THREE.SRGBColorSpace;
  rt.texture.anisotropy = 4;
  const scene = new THREE.Scene();
  scene.add(new THREE.HemisphereLight("#ffffff", "#5b6472", 2.2));
  const sun = new THREE.DirectionalLight("#ffffff", 2.2);
  sun.position.set(0.5, 2.4, 2);
  scene.add(sun);
  // One big group photo: every person in every pose stands in a cell of a grid.
  const cam = new THREE.OrthographicCamera(0, COLS * FRAME.w, 0, -ROWS * FRAME.h, 0.1, 10);
  cam.position.set(0, 0, 5);

  const plain = (shirt: string, sleeves: string | null, shorts = "#20242c"): Kit => ({ design: "plain", shirt, second: shirt, shorts, socks: "#111111", ink: "#ffffff", outline: "#000000", sleeves, gloves: null });
  const everyday = [plain("#23272f", "#23272f"), plain("#e7e9ec", null), plain("#7b2531", "#7b2531"), plain("#33507a", "#33507a"), plain("#8d8f94", "#8d8f94"), plain("#c9a227", null), plain("#2f5d43", "#2f5d43"), plain("#f0f1f3", "#c9ccd2")];
  const outfits = [home, away, ...everyday].map((kit) => ({ kit, map: paintKit(kit, "", 256, false) }));

  const mixer = new Mixer();
  const poses = (["idle1", "clap", "clap", "armsUp"] as const).map((name) => squad.clips.get(name)!);
  const at = (person: number, pose: number) => {
    const c = poses[pose];
    if (pose === 0) return (person * 0.37) % c.duration;
    if (pose === 3) return Math.min(c.duration, 1.3 + ((person * 0.61) % 1.6));
    return pose === 1 ? 0.1 : 0.25;
  };

  const trash: { dispose(): void }[] = outfits.map((o) => o.map);
  const looks = squad.heads.map((h) => headMaterials(h));
  const materials = Array.from({ length: PEOPLE }, (_, p) => {
    const head = squad.heads[faceOf(p, squad)], third = p % 3;
    const outfit = outfits[third < 2 ? third : 2 + (Math.floor(p / 3) % everyday.length)];
    return bodyMaterial(squad, { kit: outfit.kit, kitMap: outfit.map, prints: null, cell: 0, skin: head.skin, boots: "#1b1c20" });
  });
  trash.push(...materials);
  const person = (cell: number) => {
    const p = Math.floor(cell / POSES), k = cell % POSES, face = faceOf(p, squad);
    const skeleton = new Skeleton(squad.skeleton.joints as number[][]);
    mixer.begin();
    mixer.add(poses[k], at(p, k), 1, p % 2 === 1);
    skeleton.solve(mixer.end());
    const f = figure(squad, squad.heads[face], skeleton, materials[p], looks[face], 1);
    f.root.position.set(((cell % COLS) + 0.5) * FRAME.w, -(Math.floor(cell / COLS) + 1) * FRAME.h - FRAME.y, 0);
    f.root.rotation.y = (((p * 7) % 5) - 2) * 0.16;
    f.root.scale.setScalar(0.94 + ((p * 3) % 7) * 0.014);
    trash.push(f.skeleton);
    return f.root;
  };

  // Row by row, so that nobody's legs end up in the picture of the person below.
  const old = { clear: gl.getClearColor(new THREE.Color()), alpha: gl.getClearAlpha(), tone: gl.toneMapping, shadow: gl.shadowMap.enabled };
  try {
    for (let i = 0; i < ROWS; i++) {
      const row = new THREE.Group();
      for (let c = 0; c < COLS; c++) row.add(person(i * COLS + c));
      scene.add(row);
      gl.toneMapping = THREE.NoToneMapping;
      gl.shadowMap.enabled = false;
      gl.setClearColor("#30343c", 0);
      gl.autoClear = false;
      rt.texture.generateMipmaps = i === ROWS - 1; // the smaller sizes are made once, at the end
      rt.scissorTest = i > 0;
      rt.scissor.set(0, (ROWS - 1 - i) * CH, COLS * CW, CH);
      gl.setRenderTarget(rt);
      if (i === 0) {
        gl.clear();
        rt.scissorTest = true;
        gl.setRenderTarget(rt);
      }
      gl.render(scene, cam);
      gl.setRenderTarget(null);
      gl.autoClear = true;
      gl.setClearColor(old.clear, old.alpha);
      gl.toneMapping = old.tone;
      gl.shadowMap.enabled = old.shadow;
      scene.remove(row);
      await pause();
    }
  } catch (e) {
    rt.dispose();
    throw e;
  } finally {
    looks.flat().forEach((m) => m.dispose());
    trash.forEach((t) => t.dispose());
  }
  rt.scissorTest = false;
  return rt;
}

/** Big flags in the lower rows behind the goals, in the colours of the supporters around them. */
export class Flags {
  readonly mesh: THREE.InstancedMesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private readonly uniforms: Record<string, THREE.IUniform>;
  private joy = { home: 0, away: 0 };

  /** `where`: the first row behind the goals (x), half the pitch's width, and how high its floor is. `many`: flags in each half of the ground. */
  constructor(blocks: Seat[][], home: string, away: string, where: { x: number; z: number; y: number }, many: number, seed = 11) {
    let a = seed;
    const r = () => {
      a = (a * 16807) % 2147483647;
      return a / 2147483647;
    };
    const ends = blocks.flat().filter((s) => Math.abs(s.x) > where.x - 1.5 && Math.abs(s.z) < where.z && s.y > where.y + 1.8 && s.y < where.y + 7.8);
    const some = [-1, 1].flatMap((end) => {
      const seats = ends.filter((s) => Math.sign(s.x) === end);
      return seats.length ? Array.from({ length: many }, () => seats[Math.floor(r() * seats.length)]) : [];
    });
    // The cloth hangs from the upper part of a pole; `uv.x` runs away from the pole.
    const g = new THREE.PlaneGeometry(1, 1, 12, 5).translate(0.5, -0.5, 0);
    this.uniforms = { ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog), uTime: { value: 0 }, uJoy: { value: new THREE.Vector2() }, uHome: { value: new THREE.Color(home) }, uAway: { value: new THREE.Color(away) } };
    const m = new THREE.ShaderMaterial({
      uniforms: this.uniforms,
      fog: true,
      side: THREE.DoubleSide,
      vertexShader: `
        attribute vec4 aFlag; // rhythm, design, size, team
        uniform float uTime;
        uniform vec2 uJoy;
        varying vec2 vUv;
        varying float vShade, vDesign, vTeam;
        #include <fog_pars_vertex>
        void main() {
          float joy = aFlag.w < .5 ? uJoy.x : uJoy.y, ph = aFlag.x * 6.28;
          vUv = uv;
          vDesign = aFlag.y;
          vTeam = aFlag.w;
          // Swung from side to side, faster when there is something to cheer about.
          float t = uTime * mix(1.5, 2.6, aFlag.x), swing = sin(t + ph) * (.35 + .5 * joy);
          float wave = sin(uv.x * 5.5 - uTime * 5. + ph) * .16 * uv.x + sin(uv.x * 9. + uv.y * 3. - uTime * 7.3 + ph) * .05 * uv.x;
          vec3 cloth = vec3(position.x * 1.75 * cos(swing) , position.y * 1.15 - uv.x * uv.x * .22, wave + position.x * 1.2 * sin(swing)) * aFlag.z;
          vShade = .62 + .9 * cos(uv.x * 5.5 - uTime * 5. + ph) * .32 * uv.x;
          vec3 at = instanceMatrix[3].xyz, to = normalize(vec3(-at.x, 0., -at.z)), right = vec3(to.z, 0., -to.x);
          at += right * (cloth.x + swing * .5) + to * cloth.z + vec3(0., cloth.y + 3.2 - abs(swing) * .3 + joy * .25, 0.);
          vec4 mvPosition = viewMatrix * vec4(at, 1.);
          gl_Position = projectionMatrix * mvPosition;
          #include <fog_vertex>
        }`,
      fragmentShader: `
        uniform vec3 uHome, uAway;
        varying vec2 vUv;
        varying float vShade, vDesign, vTeam;
        #include <fog_pars_fragment>
        void main() {
          vec3 team = vTeam < .5 ? uHome : uAway, white = vec3(.82);
          float w = vDesign < .3 ? step(.5, vUv.y) : vDesign < .55 ? step(.5, fract(vUv.y * 2.5)) : vDesign < .75 ? step(.5, fract(vUv.x * 1.5)) : vDesign < .9 ? step(min(abs(vUv.x - .4), abs(vUv.y - .5) * .7), .07) : 0.;
          vec3 c = mix(team, white, w) * vShade;
          c = mix(c, vec3(.16), step(vUv.x, .02)); // the pole
          gl_FragColor = vec4(c * .55, 1.);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
          #include <fog_fragment>
        }`,
    });
    this.mesh = new THREE.InstancedMesh(g, m, some.length);
    const at = new THREE.Matrix4(), look = new Float32Array(some.length * 4);
    some.forEach((s, i) => {
      this.mesh.setMatrixAt(i, at.makeTranslation(s.x, s.y, s.z));
      look.set([r(), r(), 0.75 + r() * 0.6, s.side < 0 ? 1 : 0], i * 4);
    });
    g.setAttribute("aFlag", new THREE.InstancedBufferAttribute(look, 4));
    this.mesh.frustumCulled = false;
  }

  update(dt: number, joy: { home: number; away: number }) {
    const u = this.uniforms, k = 1 - Math.exp(-dt * 2);
    u.uTime.value += dt;
    this.joy.home += (joy.home - this.joy.home) * k;
    this.joy.away += (joy.away - this.joy.away) * k;
    (u.uJoy.value as THREE.Vector2).set(this.joy.home, this.joy.away);
  }

  dispose() {
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
    this.mesh.dispose();
  }
}

export type Seat = { x: number; y: number; z: number; /** Negative: the away supporters' end. */ side: number; light: number };

/** Everyone in the stands. Seats are split into blocks so that only those in view are drawn. */
export class Crowd {
  readonly group = new THREE.Group();
  private readonly uniforms: Record<string, THREE.IUniform>;
  private readonly material: THREE.ShaderMaterial;
  private readonly quad: THREE.PlaneGeometry;
  private joy = { home: 0, away: 0 };

  constructor(blocks: Seat[][], photo: THREE.Texture, seed = 7) {
    let a = seed;
    const r = () => {
      a = (a * 16807) % 2147483647;
      return a / 2147483647;
    };
    this.uniforms = {
      uPhoto: { value: photo },
      uTime: { value: 0 },
      uJoy: { value: new THREE.Vector2() },
      uSoft: { value: 0 },
      uLight: { value: 1 },
      uFlash: { value: 0 },
      fogColor: { value: new THREE.Color() },
      fogNear: { value: 1 },
      fogFar: { value: 1000 },
    };
    this.material = new THREE.ShaderMaterial({
      uniforms: this.uniforms,
      side: THREE.DoubleSide,
      fog: true,
      vertexShader: `
        attribute vec3 aSeat;
        attribute vec4 aWho; // person (and a half: the photo the other way round), rhythm, light, team (0 home, 1 away, 2 neutral)
        uniform float uTime, uFlash;
        uniform vec2 uJoy;
        varying vec2 vCell, vPlace;
        varying float vLight, vFlash;
        #include <fog_pars_vertex>
        void main() {
          float joy = aWho.w < .5 ? uJoy.x : aWho.w < 1.5 ? uJoy.y : max(uJoy.x, uJoy.y) * .5;
          float ph = aWho.y;
          float turn = fract(ph * 7.13 + floor(uTime * .22 + ph * 5.) * .379);
          float pose = turn < .1 + joy * .4 ? 1. + step(.5, fract(uTime * 2.7 + ph * 9.)) : 0.;
          if (fract(ph * 3.7) < joy * .8) pose = 3.;
          float hop = pose > 2.5 ? abs(sin(uTime * 6.2 + ph * 6.28)) * .24 * joy : sin(uTime * 1.3 + ph * 40.) * .012;
          float cell = floor(aWho.x) * ${POSES}. + pose;
          vPlace = uv;
          vFlash = step(1. - uFlash, fract(sin(ph * 917.31 + floor(uTime * 14.) * .7391) * 4375.85));
          vCell = vec2(mod(cell, ${COLS}.) + clamp(fract(aWho.x) > .25 ? 1. - uv.x : uv.x, .02, .98), ${ROWS}. - 1. - floor(cell / ${COLS}.) + clamp(uv.y, .02, .98)) / vec2(${COLS}., ${ROWS}.);
          vec3 to = cameraPosition - aSeat;
          vec3 right = normalize(vec3(to.z, 0., -to.x));
          vec3 at = aSeat + right * (position.x * ${FRAME.w} + sin(uTime * .9 + ph * 31.) * .02) + vec3(0., (position.y + .5) * ${FRAME.h} + ${FRAME.y} - .12 + hop, 0.);
          vLight = aWho.z;
          vec4 mvPosition = viewMatrix * vec4(at, 1.);
          gl_Position = projectionMatrix * mvPosition;
          #include <fog_vertex>
        }`,
      fragmentShader: `
        uniform sampler2D uPhoto;
        uniform float uSoft, uLight;
        varying vec2 vCell, vPlace;
        varying float vLight, vFlash;
        #include <fog_pars_fragment>
        void main() {
          vec4 c = texture2D(uPhoto, vCell, uSoft);
          if (c.a < .5 - uSoft * .06) discard;
          vec3 k = c.rgb / max(c.a, .3);
          k = mix(vec3(dot(k, vec3(.3, .6, .1))), k, .82); // the stands are dimmer and greyer than the pitch
          // Light comes from above: between the rows it gets dark.
          k *= mix(.34, 1.06, smoothstep(.02, .5, vPlace.y));
          gl_FragColor = vec4(k * vLight * uLight, 1.);
          vec2 d = (vPlace - vec2(.5, .56)) * vec2(${FRAME.w}, ${FRAME.h});
          gl_FragColor.rgb += vFlash * vec3(5., 5.4, 6.) * exp(-dot(d, d) * 55.);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
          #include <fog_fragment>
        }`,
    });
    this.quad = new THREE.PlaneGeometry(1, 1);
    for (const seats of blocks) {
      if (!seats.length) continue;
      const g = new THREE.InstancedBufferGeometry();
      g.index = this.quad.index;
      g.setAttribute("position", this.quad.getAttribute("position"));
      g.setAttribute("uv", this.quad.getAttribute("uv"));
      const pos = new Float32Array(seats.length * 3), who = new Float32Array(seats.length * 4);
      const box = new THREE.Box3(), v = new THREE.Vector3();
      seats.forEach((s, i) => {
        pos.set([s.x, s.y, s.z], i * 3);
        box.expandByPoint(v.set(s.x, s.y + 1, s.z));
        // Home supporters everywhere, except in the away end; many come in everyday clothes.
        const q = r();
        const team = s.side < 0 ? (q < 0.7 ? 1 : 2) : q < 0.5 ? 0 : 2;
        const person = Math.floor(r() * (PEOPLE / 3)) * 3 + team + (r() < 0.5 ? 0.5 : 0);
        who.set([person, r(), s.light * (0.82 + r() * 0.3), team], i * 4);
      });
      g.setAttribute("aSeat", new THREE.InstancedBufferAttribute(pos, 3));
      g.setAttribute("aWho", new THREE.InstancedBufferAttribute(who, 4));
      g.instanceCount = seats.length;
      g.boundingSphere = box.getBoundingSphere(new THREE.Sphere());
      g.boundingSphere.radius += 1.5;
      this.group.add(new THREE.Mesh(g, this.material));
    }
  }

  /** `joy`: how excited each side's supporters are (0–1). `soft`: out of focus behind a close-up. */
  update(dt: number, joy: { home: number; away: number }, soft: number, light = 1) {
    const u = this.uniforms;
    u.uTime.value += dt;
    const k = (now: number, to: number) => now + (to - now) * (1 - Math.exp(-dt * (to > now ? 7 : 1.2)));
    this.joy = { home: k(this.joy.home, joy.home), away: k(this.joy.away, joy.away) };
    (u.uJoy.value as THREE.Vector2).set(this.joy.home, this.joy.away);
    u.uSoft.value += (soft - u.uSoft.value) * (1 - Math.exp(-dt * 6));
    u.uLight.value = light * 0.62;
    // A few cameras flash all the time, many when something happens.
    const most = Math.max(this.joy.home, this.joy.away);
    u.uFlash.value = 0.00005 + 0.0006 * most * most;
  }

  dispose() {
    for (const m of this.group.children) (m as THREE.Mesh).geometry.dispose();
    this.quad.dispose();
    this.material.dispose();
    this.group.clear();
  }
}
