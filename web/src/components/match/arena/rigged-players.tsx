"use client";

import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo } from "react";
import * as THREE from "three";

import type { Agent, Director } from "@/lib/match3d/director";

import type { Rig, Role } from "./rig";

/** One rigged player: model, mixer and the animation it is currently playing. */
class RiggedPlayer {
  root = new THREE.Group();
  private model: THREE.Object3D;
  private mixer: THREE.AnimationMixer;
  private actions: Partial<Record<Role, THREE.AnimationAction>> = {};
  private current: Role | null = null;
  /** A one-shot animation (kick, tackle) keeps playing until this many seconds have passed. */
  private lock = 0;
  private lastKick = 0;
  private lastTackle = 0;

  constructor(
    private agent: Agent,
    private rig: Rig,
    colors: { kit: string; other: string },
    height: number,
    shadows: boolean,
  ) {
    this.model = rig.clone(rig.scene);
    const s = rig.scale * height;
    this.model.scale.setScalar(s);
    this.model.rotation.y = Math.PI / 2; // models face +z; our players face +x
    const kitColor = new THREE.Color(colors.kit), otherColor = new THREE.Color(colors.other);
    this.model.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh) return;
      mesh.frustumCulled = false; // skinned meshes move outside their bind-pose bounds
      mesh.castShadow = shadows;
      const recolor = (m: THREE.Material) => {
        const c = m.clone() as THREE.MeshStandardMaterial;
        const isKit = rig.kitMaterial ? m.name.includes(rig.kitMaterial) : true;
        if (c.color) c.color.copy(isKit ? kitColor : otherColor);
        return c;
      };
      mesh.material = Array.isArray(mesh.material) ? mesh.material.map(recolor) : recolor(mesh.material);
    });
    this.root.add(this.model);
    // Soft contact shadow, as for the built-in players.
    const blob = new THREE.Mesh(new THREE.CircleGeometry(0.9, 20), new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: shadows ? 0.2 : 0.3, depthWrite: false }));
    blob.rotation.x = -Math.PI / 2;
    blob.position.y = 0.02;
    this.root.add(blob);

    this.mixer = new THREE.AnimationMixer(this.model);
    for (const [role, clip] of Object.entries(rig.clips) as [Role, THREE.AnimationClip][]) {
      const a = this.mixer.clipAction(clip);
      if (role === "kick" || role === "tackle" || role === "dive") {
        a.setLoop(THREE.LoopOnce, 1);
        a.clampWhenFinished = true;
      }
      this.actions[role] = a;
    }
    this.mixer.setTime(agent.seed); // players out of step with each other
    this.play("idle", 0);
  }

  private play(role: Role, fade = 0.2) {
    const next = this.actions[role];
    if (!next || role === this.current) return;
    const prev = this.current ? this.actions[this.current] : undefined;
    next.reset().setEffectiveWeight(1).fadeIn(fade).play();
    if (prev) prev.fadeOut(fade);
    this.current = role;
  }

  /** One-shot: squeeze the clip into `seconds` of scene time. */
  private oneShot(role: Role, seconds: number) {
    const a = this.actions[role];
    if (!a) return false;
    a.timeScale = a.getClip().duration / seconds;
    this.current = null; // restart even if it was the last one-shot
    this.play(role, 0.08);
    this.lock = seconds;
    return true;
  }

  /** `dt` is scene time (already scaled for playback speed; 0 when paused). */
  update(dt: number) {
    const a = this.agent;
    this.root.position.set(a.pos.x, 0, a.pos.z);
    this.root.rotation.y = a.facing;
    this.lock = Math.max(0, this.lock - dt);

    const speed = Math.hypot(a.vel.x, a.vel.z);
    const newKick = a.kick > this.lastKick + 1e-4;
    const newTackle = a.tackle > this.lastTackle + 1e-4;
    this.lastKick = a.kick;
    this.lastTackle = a.tackle;

    if (a.isKeeper && a.dive && this.actions.dive) {
      // Mirror the dive animation for the other side (dive > 0 = to the keeper's right).
      const want = a.dive > 0 ? "right" : "left";
      this.model.scale.x = Math.abs(this.model.scale.x) * (want === this.rig.diveTo ? 1 : -1);
      if (this.current !== "dive") this.oneShot("dive", 0.9);
      this.lock = Math.max(this.lock, 0.1); // hold the dive while it lasts
    } else {
      this.model.scale.x = Math.abs(this.model.scale.x);
      if (newKick) this.oneShot("kick", 0.75);
      else if (newTackle) this.oneShot("tackle", 0.85);
      if (this.lock <= 0) {
        if ((a.celebrate || a.star) && this.actions.celebrate) this.play("celebrate");
        else if (speed > 4.5 || (speed > 0.6 && !this.actions.walk)) this.play("run");
        else if (speed > 0.6) this.play("walk");
        else this.play("idle", 0.35);
      }
    }
    // Feet keep pace with the ground speed.
    const act = this.current ? this.actions[this.current] : undefined;
    if (act && this.current === "run") act.timeScale = Math.max(0.6, speed / 6.5);
    if (act && this.current === "walk") act.timeScale = Math.max(0.6, speed / 1.6);
    this.mixer.update(dt);
  }

  dispose() {
    this.mixer.stopAllAction();
    this.model.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh) return;
      for (const m of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) m.dispose();
    });
  }
}

/** All 22 players drawn with the installed professional model. */
export function RiggedPlayers({
  rig,
  director,
  homeColor,
  awayColor,
  height,
  shadows,
  timeScale,
}: {
  rig: Rig;
  director: Director;
  homeColor: string;
  awayColor: string;
  height: number;
  shadows: boolean;
  /** Scene seconds per real second (0 when paused). */
  timeScale: () => number;
}) {
  const players = useMemo(
    () =>
      director.agents.map((a) => {
        const kit = a.isKeeper ? (a.side === "home" ? "#facc15" : "#22c55e") : a.side === "home" ? homeColor : awayColor;
        const other = a.side === "home" && !a.isKeeper ? "#f8fafc" : "#1f2937";
        return new RiggedPlayer(a, rig, { kit, other }, height, shadows);
      }),
    [director, rig, homeColor, awayColor, height, shadows],
  );
  useEffect(() => () => players.forEach((p) => p.dispose()), [players]);
  useFrame((_, delta) => {
    const dt = Math.min(0.05, delta) * timeScale();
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
