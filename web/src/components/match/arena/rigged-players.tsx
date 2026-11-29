"use client";

import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo } from "react";
import * as THREE from "three";

import type { Agent, Director, KickKind } from "@/lib/match3d/director";

import { kitMaterial } from "./kit";
import type { Rig, Role } from "./rig";

const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

/** How each kind of kick is played: which animation, how fast, how long the follow-through lasts. */
const KICKS: Record<KickKind, { role: Role; fallback: Role[]; speed: number; after: number }> = {
  pass: { role: "pass", fallback: ["shot"], speed: 1.3, after: 0.35 },
  chip: { role: "chip", fallback: ["pass"], speed: 1.2, after: 0.45 },
  shot: { role: "shot", fallback: ["pass"], speed: 1.15, after: 0.55 },
  penalty: { role: "penalty", fallback: ["shot", "pass"], speed: 1.0, after: 0.6 },
  header: { role: "header", fallback: ["shot"], speed: 1.0, after: 0.6 },
  volley: { role: "volley", fallback: ["header", "shot"], speed: 1.1, after: 1.3 },
  keeper: { role: "keeperKick", fallback: ["chip", "pass"], speed: 1.2, after: 0.6 },
};

/**
 * Ground speed (m/s of a 1.8 m person) each looping animation was captured at, so feet don't
 * slide: the playback rate follows the player's actual speed.
 */
const GAIT: Partial<Record<Role, number>> = { run: 3.5, walk: 1.4, dribble: 2.8, jogBack: 2.3, strafe: 3.0, diagonal: 2.75 };

/** One rigged player: model, mixer and the animation it is currently playing. */
export class RiggedPlayer {
  root = new THREE.Group();
  private model: THREE.Object3D;
  private mixer: THREE.AnimationMixer;
  private actions = new Map<string, THREE.AnimationAction>();
  private current: THREE.AnimationAction | null = null;
  private currentRole: Role | null = null;
  private mirror = false;
  /** A one-shot animation keeps playing until this many seconds (scene time) have passed. */
  private lock = 0;
  private uses = 0;
  private last = { kick: 0, tackle: 0, fall: 0, catching: 0, dive: 0, skill: 0, receiving: false };
  /** Locomotion changes wait a moment (no flicker between run and side-step). */
  private want: { role: Role; mirror: boolean; t: number } | null = null;
  private readonly units: number;

  constructor(
    private agent: Agent,
    private index: number,
    private director: Director,
    private rig: Rig,
    colors: { kit: string; other: string },
    height: number,
    shadows: boolean,
    /** Materials shared by players in the same colours (far less graphics memory than 22 copies). */
    materials: Map<string, THREE.Material>,
  ) {
    this.units = height / 1.8;
    this.model = rig.clone(rig.scene);
    this.model.scale.setScalar(rig.scale * height);
    this.model.rotation.y = Math.PI / 2; // models face +z; our players face +x
    const kitColor = new THREE.Color(colors.kit), otherColor = new THREE.Color(colors.other);
    this.model.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh) return;
      mesh.frustumCulled = false; // skinned meshes move outside their bind-pose bounds
      mesh.castShadow = shadows;
      const recolor = (m: THREE.Material) => {
        if (rig.autoKit) {
          // Team kit painted over the character's clothes: shirt and socks in the kit colour.
          const kit = { shirt: colors.kit, shorts: colors.other, socks: colors.kit };
          const key = `${m.uuid}|kit|${kit.shirt}|${kit.shorts}`;
          let c = materials.get(key);
          if (!c) {
            c = kitMaterial(m, kit);
            materials.set(key, c);
          }
          return c;
        }
        // Only the kit material is painted; characters without one keep their own clothes and skin.
        if (!rig.kitMaterial) return m;
        const isKit = m.name.includes(rig.kitMaterial);
        if (!isKit && !rig.tintOthers) return m;
        const key = `${m.uuid}|${isKit ? colors.kit : colors.other}`;
        let c = materials.get(key);
        if (!c) {
          c = m.clone();
          const std = c as THREE.MeshStandardMaterial;
          if (std.color) std.color.copy(isKit ? kitColor : otherColor);
          materials.set(key, c);
        }
        return c;
      };
      mesh.material = Array.isArray(mesh.material) ? mesh.material.map(recolor) : recolor(mesh.material);
    });
    this.root.add(this.model);
    // Soft contact shadow, as for the built-in players.
    const blob = new THREE.Mesh(new THREE.CircleGeometry(0.5, 20), new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: shadows ? 0.2 : 0.3, depthWrite: false }));
    blob.rotation.x = -Math.PI / 2;
    blob.position.y = 0.02;
    this.root.add(blob);
    // Team ring under the feet (as in TV games): tells the sides apart whatever the character wears.
    const ring = new THREE.Mesh(
      teamRing,
      new THREE.MeshBasicMaterial({ color: kitColor, transparent: true, opacity: 0.85, depthWrite: false }),
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.03;
    this.root.add(ring);

    this.mixer = new THREE.AnimationMixer(this.model);
    this.loop("idle", false, 0);
  }

  private has(role: Role) {
    return Boolean(this.rig.clips[role]?.length);
  }

  /** Action for a role (variant chosen per player, or rotating for one-shots). */
  private action(role: Role, variant: number) {
    const list = this.rig.clips[role]!;
    const v = list[variant % list.length];
    const key = `${role}#${variant % list.length}`;
    let a = this.actions.get(key);
    if (!a) {
      a = this.mixer.clipAction(v.clip);
      this.actions.set(key, a);
    }
    return { a, contact: v.contact };
  }

  private fadeTo(next: THREE.AnimationAction, fade: number) {
    if (next === this.current) return;
    next.enabled = true;
    next.setEffectiveWeight(1).fadeIn(fade).play();
    if (this.current) this.current.fadeOut(fade);
    this.current = next;
  }

  /** A looping animation (running, idle…). */
  private loop(role: Role, mirror: boolean, fade = 0.25) {
    if (!this.has(role)) return;
    const { a } = this.action(role, this.agent.index);
    this.mirror = mirror;
    if (this.currentRole === role && this.current === a) return;
    a.setLoop(THREE.LoopRepeat, Infinity);
    a.clampWhenFinished = false;
    if (this.current !== a) a.reset();
    a.time = (this.agent.seed / (Math.PI * 2)) * a.getClip().duration; // out of step with team-mates
    this.currentRole = role;
    this.fadeTo(a, fade);
  }

  /**
   * A one-shot (kick, tackle, dive…): starts so that its contact moment lands `pre` seconds from
   * now, plays `speed`× and holds the stage for `hold` seconds.
   */
  private oneShot(roles: Role[], pre: number, speed: number, hold: number, mirror = false) {
    const role = roles.find((r) => this.has(r));
    if (!role) return false;
    const { a, contact } = this.action(role, this.agent.index + this.uses++);
    a.setLoop(THREE.LoopOnce, 1);
    a.clampWhenFinished = true;
    a.reset();
    a.timeScale = speed;
    a.time = Math.max(0, contact - pre * speed);
    if (this.current === a) this.current = null; // same clip again: restart it
    this.currentRole = role;
    this.mirror = mirror;
    this.fadeTo(a, 0.1);
    this.lock = hold;
    return true;
  }

  /** `dt` is scene time (already scaled for playback speed and slow motion; 0 when paused). */
  update(dt: number) {
    const a = this.agent, d = this.director, L = this.last;
    this.root.position.set(a.pos.x, 0, a.pos.z);
    this.root.rotation.y = a.facing;
    this.lock = Math.max(0, this.lock - dt);
    const speed = Math.hypot(a.vel.x, a.vel.z);

    // New actions from the director.
    if (a.kick > L.kick + 1e-4) {
      const k = KICKS[a.kickKind];
      this.oneShot([k.role, ...k.fallback], a.contactIn, k.speed, a.contactIn + k.after);
    } else if (a.skill > L.skill + 1e-4) {
      // Skill move past the defender (a spin), squeezed into the time it lasts.
      const clip = this.rig.clips.skill?.[0]?.clip ?? this.rig.clips.dribble?.[0]?.clip;
      this.oneShot(["skill", "dribble"], 0, (clip?.duration ?? 1) / a.skill, a.skill);
    } else if (a.tackle > L.tackle + 1e-4) {
      this.oneShot(["tackle"], 0.25, 1.3, 0.85);
    } else if (a.fall > L.fall + 1e-4) {
      this.oneShot(["fall"], 0, (this.rig.clips.fall?.[0]?.clip.duration ?? 1) / 0.85, 0.85);
    } else if (a.isKeeper && a.dive && !L.dive) {
      // dive > 0 = to the keeper's right; the clip goes `diveTo`, so mirror for the other side.
      this.oneShot(["dive"], a.contactIn, 1.25, a.contactIn + 0.6, (a.dive > 0 ? "right" : "left") !== this.rig.diveTo);
    } else if (a.catching > L.catching + 1e-4) {
      this.oneShot(["catch"], a.contactIn, 1.0, a.catching);
    } else if (d.receiver === this.index && d.arrivalIn < 0.35 && !L.receiving && speed < 2.5 && this.lock <= 0) {
      this.oneShot(["receive"], d.arrivalIn, 1.25, d.arrivalIn + 0.35);
      L.receiving = true;
    }
    if (d.receiver !== this.index) L.receiving = false;
    L.kick = a.kick; L.skill = a.skill; L.tackle = a.tackle; L.fall = a.fall; L.catching = a.catching; L.dive = a.dive;
    if (a.isKeeper && a.dive) this.lock = Math.max(this.lock, 0.15); // hold the dive while it lasts

    // Back on their feet after a fall.
    if (this.lock <= 0 && a.fall > 0.2 && this.currentRole === "fall") {
      this.oneShot(["getUp"], 0, (this.rig.clips.getUp?.[0]?.clip.duration ?? 1) / a.fall, a.fall);
    }

    if (this.lock <= 0) this.locomotion(dt, speed);

    // Feet keep pace with the ground speed.
    const gait = this.currentRole ? GAIT[this.currentRole] : undefined;
    if (gait && this.current) this.current.timeScale = Math.max(0.5, speed / (gait * this.units));
    this.model.scale.x = Math.abs(this.model.scale.x) * (this.mirror ? -1 : 1);
    this.mixer.update(dt);
  }

  /** Idle, walk, run, dribble — or back-pedal / side-step when moving while watching the ball. */
  private locomotion(dt: number, speed: number) {
    const a = this.agent;
    let role: Role = "idle", mirror = false;
    if ((a.celebrate || a.star) && this.has("celebrate")) role = "celebrate";
    else if (speed < 0.6) role = "idle";
    else if (this.director.ball.owner === this.index && speed > 1 && this.has("dribble")) role = "dribble";
    else {
      const rel = wrap(Math.atan2(-a.vel.z, a.vel.x) - a.facing); // > 0: moving to the player's left
      const r = Math.abs(rel);
      if (r > 2.2 && this.has("jogBack")) [role, mirror] = ["jogBack", rel > 0]; // clip goes back-right
      else if (r > 1.25 && this.has("strafe")) [role, mirror] = ["strafe", rel < 0]; // clip goes left
      else if (r > 0.5 && this.has("diagonal")) [role, mirror] = ["diagonal", rel < 0]; // clip goes forward-left
      else role = speed > 4.2 || !this.has("walk") ? "run" : "walk";
    }
    if (!this.has(role)) role = this.has("run") && speed > 0.6 ? "run" : "idle";
    if (role === this.currentRole && mirror === this.mirror) {
      this.want = null;
      return;
    }
    // Small hesitation before switching between movement styles; instant from a one-shot.
    const fromAction = !this.currentRole || !(this.currentRole in GAIT || this.currentRole === "idle" || this.currentRole === "celebrate");
    if (!fromAction) {
      if (!this.want || this.want.role !== role || this.want.mirror !== mirror) this.want = { role, mirror, t: 0 };
      this.want.t += dt;
      if (this.want.t < 0.15) return;
    }
    this.want = null;
    this.loop(role, mirror, fromAction ? 0.3 : 0.25);
  }

  dispose() {
    this.mixer.stopAllAction();
    this.mixer.uncacheRoot(this.model);
  }
}

const teamRing = new THREE.RingGeometry(0.42, 0.52, 32);

/** All 22 players drawn with the installed professional models (spread across the characters). */
export function RiggedPlayers({
  rigs,
  director,
  homeColor,
  awayColor,
  height,
  shadows,
  timeScale,
}: {
  rigs: Rig[];
  director: Director;
  homeColor: string;
  awayColor: string;
  height: number;
  shadows: boolean;
  /** Scene seconds per real second (0 when paused). */
  timeScale: () => number;
}) {
  const materials = useMemo(() => new Map<string, THREE.Material>(), []);
  const players = useMemo(
    () =>
      director.agents.map((a, i) => {
        const kit = a.isKeeper ? (a.side === "home" ? "#facc15" : "#22c55e") : a.side === "home" ? homeColor : awayColor;
        const other = a.side === "home" && !a.isKeeper ? "#f8fafc" : "#1f2937";
        const rig = rigs[(a.index + (a.side === "home" ? 0 : 1)) % rigs.length];
        return new RiggedPlayer(a, i, director, rig, { kit, other }, height, shadows, materials);
      }),
    [director, rigs, homeColor, awayColor, height, shadows, materials],
  );
  useEffect(() => () => players.forEach((p) => p.dispose()), [players]);
  useEffect(() => () => materials.forEach((m) => m.dispose()), [materials]);
  useFrame((_, delta) => {
    const dt = Math.min(0.25, delta) * timeScale() * director.timeScale;
    for (const p of players) p.update(dt);
  });
  return (
    <>
      {players.map((p, i) => (
        <primitive key={i} object={p.root} />
      ))}
    </>
  );
}
