"use client";

import { useEffect, useRef, useState } from "react";

import type { KeyMoment } from "@/lib/engine/types";
import { cn } from "@/lib/utils";

/**
 * Play the key moment yourself. The play keeps going while you decide — a countdown runs — and
 * the button acts at once on the pitch (the result follows from the server).
 *  - Chance:  A shoot (tap = placed, hold = power) · B pass · X skill move. Too slow: the defender gets there.
 *  - Defend:  A slide tackle · B stand him up (also what happens if you wait).
 *  - Penalty: the aim sweeps across the goal; A shoots where it is.
 * Keyboard (A / B / X, Space or Enter = A), game controller (A / B / X) or the big buttons on screen.
 */

type Button = "A" | "B" | "X";
type Action = { button: Button; option: string; label: string };

const STYLE: Record<Button, string> = {
  A: "bg-emerald-500 text-emerald-950 ring-emerald-300",
  B: "bg-rose-500 text-rose-950 ring-rose-300",
  X: "bg-sky-500 text-sky-950 ring-sky-300",
};
/** Standard gamepad layout: 0 = A (bottom), 1 = B (right), 2 = X (left). */
const PAD_INDEX: Record<Button, number> = { A: 0, B: 1, X: 2 };

/** Seconds to decide before the moment goes by (chances and defending; penalties wait). */
export const DECIDE_SECONDS = 5;
/** Holding A at least this long (seconds) makes it a power shot. */
export const POWER_HOLD = 0.4;
/** Full power bar after this long (seconds). */
const POWER_FULL = 0.9;

/** Where the penalty aim is (−1 … 1, left post … right post) at time `t` seconds. */
export const aimAt = (t: number) => Math.sin(t * 2.6);
/** Which corner an aim position picks. */
export const corner = (aim: number) => (aim < -0.34 ? "left" : aim > 0.34 ? "right" : "centre");
/** A held for `seconds`: a placed shot or a power shot. */
export const shotFor = (seconds: number) => (seconds >= POWER_HOLD ? "power" : "shoot");

export function actionsFor(moment: KeyMoment): Action[] {
  const has = (id: string) => moment.options.some((o) => o.id === id);
  if (moment.kind === "penalty") return [{ button: "A", option: "aim", label: "Shoot" }];
  if (moment.kind === "defend") {
    return [
      { button: "A", option: "tackle", label: "Slide tackle" },
      { button: "B", option: "jockey", label: "Stand him up" },
    ];
  }
  return [
    { button: "A", option: "shoot", label: has("power") ? "Shoot · hold for power" : "Shoot" },
    ...(has("pass") ? [{ button: "B" as Button, option: "pass", label: moment.mate ? `Pass to ${moment.mate.split(" ").at(-1)}` : "Pass" }] : []),
    { button: "X", option: "dribble", label: "Skill move" },
  ];
}

/** What happens when the countdown runs out (null: wait — penalties). */
export function timeoutFor(moment: KeyMoment): string | null {
  if (moment.kind === "defend") return "jockey";
  if (moment.kind === "chance" && moment.options.some((o) => o.id === "late")) return "late";
  return null;
}

export function ActionPad({ moment, busy, onChoose }: { moment: KeyMoment; busy: boolean; onChoose: (option: string) => void }) {
  const penalty = moment.kind === "penalty";
  const defend = moment.kind === "defend";
  const actions = actionsFor(moment);
  const powerShot = moment.options.some((o) => o.id === "power");
  const timeout = timeoutFor(moment);

  // One clock for the aim, the countdown and the power bar.
  const t0 = useRef(0);
  const [now, setNow] = useState(0);
  const holdFrom = useRef<number | null>(null);
  const sent = useRef(false);
  const [pressed, setPressed] = useState<Button | null>(null);

  const decide = (button: Button, option: string) => {
    if (sent.current || busy) return;
    sent.current = true;
    setPressed(button);
    onChoose(option);
  };
  const aimNow = () => aimAt((performance.now() - t0.current) / 1000);

  /** A button went down: everything acts at once, except A on a chance, which can be held for power. */
  const down = (button: Button) => {
    const action = actions.find((a) => a.button === button);
    if (!action || sent.current || busy) return;
    if (button === "A" && moment.kind === "chance" && powerShot) {
      if (holdFrom.current === null) holdFrom.current = performance.now();
      return;
    }
    decide(button, action.option === "aim" ? corner(aimNow()) : action.option);
  };
  /** A released: the shot goes, placed or with power depending on how long it was held. */
  const up = (button: Button) => {
    if (button !== "A" || holdFrom.current === null) return;
    const held = (performance.now() - holdFrom.current) / 1000;
    holdFrom.current = null;
    decide("A", shotFor(held));
  };
  const handlers = useRef({ down, up });
  useEffect(() => {
    handlers.current = { down, up };
  });

  const onChooseRef = useRef(onChoose);
  useEffect(() => {
    onChooseRef.current = onChoose;
  });
  const [charge, setCharge] = useState(0);

  // Clock: the aim, the countdown (which decides for you when it runs out) and the power bar.
  useEffect(() => {
    t0.current = performance.now();
    let raf = 0;
    const tick = () => {
      const t = (performance.now() - t0.current) / 1000;
      setNow(t);
      setCharge(holdFrom.current !== null ? Math.min(1, (performance.now() - holdFrom.current) / 1000 / POWER_FULL) : 0);
      // Holding A to the full: shoot without waiting for the release.
      if (holdFrom.current !== null && (performance.now() - holdFrom.current) / 1000 >= POWER_FULL) handlers.current.up("A");
      if (timeout && t >= DECIDE_SECONDS && !sent.current && holdFrom.current === null) {
        sent.current = true;
        onChooseRef.current(timeout);
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [timeout]);
  // Keyboard and game controller.
  useEffect(() => {
    const key = (e: KeyboardEvent): Button | null => {
      if (e.key === " " || e.key === "Enter") return "A";
      // By the letter, or by its place on the keyboard when that is not a Latin letter (a Greek layout, for example).
      const k = /^[a-z]$/i.test(e.key) ? e.key.toUpperCase() : e.code.replace("Key", "");
      return k === "A" || k === "B" || k === "X" ? k : null;
    };
    const onDown = (e: KeyboardEvent) => {
      if (e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
      const b = key(e);
      if (!b) return;
      e.preventDefault();
      handlers.current.down(b);
    };
    const onUp = (e: KeyboardEvent) => {
      const b = key(e);
      if (b) handlers.current.up(b);
    };
    window.addEventListener("keydown", onDown);
    window.addEventListener("keyup", onUp);
    let raf = 0;
    const held = new Set<number>();
    const poll = () => {
      for (const pad of navigator.getGamepads?.() ?? []) {
        if (!pad) continue;
        for (const [button, i] of Object.entries(PAD_INDEX) as [Button, number][]) {
          const isDown = Boolean(pad.buttons[i]?.pressed);
          const id = pad.index * 10 + i;
          if (isDown && !held.has(id)) handlers.current.down(button);
          if (!isDown && held.has(id)) handlers.current.up(button);
          if (isDown) held.add(id);
          else held.delete(id);
        }
      }
      raf = requestAnimationFrame(poll);
    };
    raf = requestAnimationFrame(poll);
    return () => {
      window.removeEventListener("keydown", onDown);
      window.removeEventListener("keyup", onUp);
      cancelAnimationFrame(raf);
    };
  }, []);

  const aim = penalty ? aimAt(now) : 0;
  const left = Math.max(0, 1 - now / DECIDE_SECONDS);
  const who = moment.player ?? "Your player";
  const title = penalty
    ? `Penalty! ${who} steps up`
    : defend
      ? `Danger! ${who} is running at you`
      : `${moment.title.replace(/!$/, "")} — ${who} is through!`;
  const hint = penalty
    ? "Watch the aim and press A to shoot"
    : defend
      ? `${moment.defender ?? "Your defender"}: A slide in · B stand him up`
      : powerShot ? "Tap A to place it, hold A for power" : "Your call: press a button";

  return (
    <div className="pointer-events-none absolute inset-0 flex flex-col justify-between p-3 sm:p-4" data-moment={`${moment.index}`} role="group" aria-label={`Key moment ${moment.minute}': your move`}>
      <div className={cn("mx-auto w-full max-w-lg overflow-hidden rounded-2xl bg-slate-950/85 text-center shadow-xl motion-safe:animate-in motion-safe:slide-in-from-top-4", defend && "ring-2 ring-rose-500/70")}>
        <div className="px-4 py-2">
          <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-gold">Key moment · {moment.minute}&apos;</p>
          <p className="text-base font-black uppercase italic text-white sm:text-xl">{title}</p>
          <p className="text-xs text-white/75 sm:text-sm">{hint}</p>
        </div>
        {timeout && !pressed && (
          <div className="h-1.5 bg-white/10" aria-hidden>
            <div className={cn("h-full", left > 0.3 ? "bg-gold" : "bg-rose-500")} style={{ width: `${left * 100}%` }} />
          </div>
        )}
      </div>

      {penalty && (
        <div className="mx-auto w-full max-w-sm" aria-hidden>
          <div className="relative h-10 rounded-md border-2 border-b-0 border-white/90 bg-white/10">
            <div className="absolute inset-y-0 left-1/3 border-l border-dashed border-white/40" />
            <div className="absolute inset-y-0 left-2/3 border-l border-dashed border-white/40" />
            <div className="absolute top-1/2 size-5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-gold shadow-[0_0_14px_rgba(250,204,21,0.9)]" style={{ left: `${50 + aim * 46}%` }} />
          </div>
        </div>
      )}

      <div className="pointer-events-auto flex items-end justify-center gap-3 sm:gap-5">
        {actions.map((a) => (
          <button
            key={a.button}
            type="button"
            disabled={busy || pressed !== null}
            onPointerDown={(e) => {
              e.preventDefault();
              handlers.current.down(a.button);
            }}
            onPointerUp={() => handlers.current.up(a.button)}
            onPointerLeave={() => handlers.current.up(a.button)}
            onKeyDown={(e) => e.key === "Enter" && e.preventDefault()} // the window handler takes Enter
            aria-label={`${a.button}: ${a.label}`}
            className={cn("relative flex flex-col items-center gap-1 transition-transform disabled:opacity-60", pressed === a.button ? "scale-110" : "active:scale-95")}
          >
            <span className={cn("relative flex size-14 items-center justify-center overflow-hidden rounded-full text-2xl font-black shadow-lg ring-4 sm:size-16 sm:text-3xl", STYLE[a.button], !pressed && !charge && "motion-safe:animate-pulse")}>
              {a.button === "A" && charge > 0 && (
                <span className="absolute inset-x-0 bottom-0 bg-yellow-300/80" style={{ height: `${charge * 100}%` }} aria-hidden />
              )}
              <span className="relative">{a.button}</span>
            </span>
            <span className="rounded-md bg-slate-950/80 px-2 py-0.5 text-xs font-bold text-white sm:text-sm">
              {a.button === "A" && charge >= POWER_HOLD / POWER_FULL ? "POWER!" : a.label}
            </span>
          </button>
        ))}
      </div>
    </div>
  );
}
