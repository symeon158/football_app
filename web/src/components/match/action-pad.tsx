"use client";

import { Loader2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import type { KeyMoment } from "@/lib/engine/types";
import { cn } from "@/lib/utils";

/**
 * Play the key moment yourself: the player runs with the ball on his own, and YOU make the call.
 *  - Chance:  A shoot · B pass · X take on the defender.
 *  - Penalty: the aim sweeps across the goal; A shoots where it is.
 * Keyboard (A / B / X, Space = A), game controller (A / B / X) or the big buttons on screen.
 * Nothing happens until a button is pressed.
 */

type Button = "A" | "B" | "X";
const STYLE: Record<Button, string> = {
  A: "bg-emerald-500 text-emerald-950 ring-emerald-300",
  B: "bg-rose-500 text-rose-950 ring-rose-300",
  X: "bg-sky-500 text-sky-950 ring-sky-300",
};
/** Standard gamepad layout: 0 = A (bottom), 1 = B (right), 2 = X (left). */
const PAD_INDEX: Record<Button, number> = { A: 0, B: 1, X: 2 };

/** Where the penalty aim is (−1 … 1, left post … right post) at time `t` seconds. */
export const aimAt = (t: number) => Math.sin(t * 2.6);
/** Which corner an aim position picks. */
export const corner = (aim: number) => (aim < -0.34 ? "left" : aim > 0.34 ? "right" : "centre");

export function ActionPad({ moment, busy, onChoose }: { moment: KeyMoment; busy: boolean; onChoose: (option: string) => void }) {
  const penalty = moment.kind === "penalty";
  const has = (id: string) => moment.options.some((o) => o.id === id);
  const actions: { button: Button; option: string; label: string }[] = penalty
    ? [{ button: "A", option: "aim", label: "Shoot" }]
    : [
        { button: "A", option: "shoot", label: "Shoot" },
        ...(has("pass") ? [{ button: "B" as Button, option: "pass", label: moment.mate ? `Pass to ${moment.mate.split(" ").at(-1)}` : "Pass" }] : []),
        { button: "X", option: "dribble", label: "Take him on" },
      ];

  // Penalty aim: sweeps left and right until A is pressed.
  const [aim, setAim] = useState(0);
  const aimRef = useRef(0);
  useEffect(() => {
    if (!penalty) return;
    const t0 = performance.now();
    let raf = 0;
    const tick = () => {
      aimRef.current = aimAt((performance.now() - t0) / 1000);
      setAim(aimRef.current);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [penalty]);

  const sent = useRef(false);
  const [pressed, setPressed] = useState<Button | null>(null);
  const press = (button: Button) => {
    const action = actions.find((a) => a.button === button);
    if (!action || sent.current || busy) return;
    sent.current = true;
    setPressed(button);
    onChoose(action.option === "aim" ? corner(aimRef.current) : action.option);
  };
  const pressRef = useRef(press);
  useEffect(() => {
    pressRef.current = press;
  });

  // Keyboard and game controller.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
      const k = e.key.toLowerCase();
      const button: Button | null = k === "a" || k === " " || k === "enter" ? "A" : k === "b" ? "B" : k === "x" ? "X" : null;
      if (!button) return;
      e.preventDefault();
      pressRef.current(button);
    };
    window.addEventListener("keydown", onKey);
    let raf = 0;
    const held = new Set<number>();
    const poll = () => {
      for (const pad of navigator.getGamepads?.() ?? []) {
        if (!pad) continue;
        for (const [button, i] of Object.entries(PAD_INDEX) as [Button, number][]) {
          const down = Boolean(pad.buttons[i]?.pressed);
          const key = pad.index * 10 + i;
          if (down && !held.has(key)) pressRef.current(button);
          if (down) held.add(key);
          else held.delete(key);
        }
      }
      raf = requestAnimationFrame(poll);
    };
    raf = requestAnimationFrame(poll);
    return () => {
      window.removeEventListener("keydown", onKey);
      cancelAnimationFrame(raf);
    };
  }, []);

  const who = moment.player ?? "Your player";
  return (
    <div className="pointer-events-none absolute inset-0 flex flex-col justify-between p-3 sm:p-4" data-moment={`${moment.index}`} role="group" aria-label={`Key moment ${moment.minute}': your move`}>
      <div className="mx-auto max-w-lg rounded-2xl bg-slate-950/80 px-4 py-2 text-center shadow-xl backdrop-blur motion-safe:animate-in motion-safe:slide-in-from-top-4">
        <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-gold">Key moment · {moment.minute}&apos;</p>
        <p className="text-base font-black uppercase italic text-white sm:text-xl">
          {penalty ? `Penalty! ${who} steps up` : `${moment.title.replace(/!$/, "")} — ${who} is through!`}
        </p>
        <p className="text-xs text-white/75 sm:text-sm">
          {penalty ? "Watch the aim and press A to shoot" : "Your call: press a button"}
        </p>
      </div>

      {penalty && (
        <div className="mx-auto w-full max-w-sm" aria-hidden>
          <div className="relative h-10 rounded-md border-2 border-white/90 border-b-0 bg-white/10">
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
            onClick={() => press(a.button)}
            aria-label={`${a.button}: ${a.label}`}
            className={cn(
              "flex flex-col items-center gap-1 transition-transform disabled:opacity-60",
              pressed === a.button ? "scale-110" : "hover:scale-105 active:scale-95",
            )}
          >
            <span className={cn("flex size-14 items-center justify-center rounded-full text-2xl font-black shadow-lg ring-4 sm:size-16 sm:text-3xl", STYLE[a.button], !pressed && "motion-safe:animate-pulse")}>
              {pressed === a.button && busy ? <Loader2 className="size-6 animate-spin" /> : a.button}
            </span>
            <span className="rounded-md bg-slate-950/80 px-2 py-0.5 text-xs font-bold text-white sm:text-sm">{a.label}</span>
          </button>
        ))}
      </div>
    </div>
  );
}
