"use client";

import { ArrowDown, ArrowLeft, ArrowLeftRight, ArrowRight, ArrowUp, ChevronsRight, Footprints, Goal, MoveUpRight, Send, Shield, TrendingUp, UserPlus, type LucideIcon } from "lucide-react";
import { useEffect, useRef, type PointerEvent } from "react";

import { A, B, DOWN, LEFT, RIGHT, UP, Y } from "@/lib/play/controls";
import { cn } from "@/lib/utils";

import { flickOf, Slide, type Devices } from "./devices";
import type { Fingers, Stroke } from "./fingers";
import { kindsFor, type Kinds, type Labels, type Situation } from "./hud";

/** Touch: the stick under the left thumb, the buttons under the right one, and the picture itself for a finger. */

/** How far the thumb travels for full speed (pixels); beyond that the player sprints. */
const REACH = 46;
/** So far a thumb slides off a button for a swipe (pixels); on the button for sprints, where it may lie for long, it has to be quick as well (milliseconds). */
const OFF = 34, FLICK = { far: 30, time: 170 };
/** Shorter than this the button for sprints means a skill move or a tackle; and the stick, where it lies over the picture, the place under it (milliseconds). */
const TAP = 220;
/** A thumb that comes to rest near the stick's own place means nothing yet (pixels). */
const HOME = 80;

const ARROWS: [keyof Kinds, LucideIcon, number][] = [["up", ArrowUp, UP], ["down", ArrowDown, DOWN], ["left", ArrowLeft, LEFT], ["right", ArrowRight, RIGHT]];

const LOOK = "absolute flex flex-col items-center justify-center rounded-full font-black leading-none shadow-lg ring-2 transition-[opacity,scale] active:scale-95";
/** In an arc around the largest one, all of them within reach of a resting thumb. */
const BUTTONS = [
  { k: "Y", key: Y, name: "Through", look: "left-[21px] top-[25px] size-[58px] bg-yellow-400 text-yellow-950 ring-yellow-200" },
  { k: "A", key: A, name: "Shoot", look: "left-[88px] top-0 size-[64px] bg-emerald-500 text-emerald-950 ring-emerald-200" },
  { k: "B", key: B, name: "Pass", look: "left-0 top-[96px] size-[64px] bg-rose-500 text-rose-950 ring-rose-200" },
] as const;

const iconFor = (k: "A" | "B" | "Y", s: Situation): LucideIcon => {
  const defends = !s.attacking && !s.restart;
  return k === "A" ? (defends ? Footprints : s.close ? Goal : MoveUpRight) : k === "B" ? (defends ? ArrowLeftRight : Send) : defends ? UserPlus : TrendingUp;
};

/** The stick appears where the left thumb lands. Everything is below the picture, or over it when the phone is held sideways. */
export function TouchPad({ devices, fingers, labels, scene }: { devices: Devices; fingers: Fingers; labels: Labels; scene: Situation }) {
  const kinds = kindsFor(scene);
  const base = useRef<HTMLDivElement>(null), knob = useRef<HTMLDivElement>(null), run = useRef<HTMLButtonElement>(null), pad = useRef<HTMLDivElement>(null);
  const from = useRef<{ id: number; x: number; y: number; t: number; rest: boolean } | null>(null);
  /** The button that is lit whenever he sprints, whichever way that was asked for. */
  const light = () => run.current?.setAttribute("aria-pressed", String(devices.sprinting));

  const start = (e: PointerEvent<HTMLDivElement>) => {
    if (from.current) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const box = e.currentTarget.getBoundingClientRect(), b = base.current, home = b?.getBoundingClientRect();
    const rest = home !== undefined && Math.hypot(e.clientX - home.left - home.width / 2, e.clientY - home.top - home.height / 2) < HOME;
    from.current = { id: e.pointerId, x: e.clientX, y: e.clientY, t: e.timeStamp, rest };
    if (b) {
      b.style.left = `${e.clientX - box.left}px`;
      b.style.top = `${e.clientY - box.top}px`;
      b.style.opacity = "1";
    }
  };
  const move = (e: PointerEvent<HTMLDivElement>) => {
    const f = from.current;
    if (!f || f.id !== e.pointerId) return;
    const x = e.clientX - f.x, y = e.clientY - f.y, l = Math.hypot(x, y), k = Math.min(1, REACH / (l || 1)), sprint = l > REACH * 1.35;
    if (l > 10) f.rest = true;
    devices.stick(x / REACH, y / REACH, sprint);
    if (knob.current) knob.current.style.transform = `translate(${x * k}px, ${y * k}px)`;
    if (base.current) base.current.dataset.sprint = String(sprint);
    light();
  };
  const end = (e: PointerEvent<HTMLDivElement>) => {
    const f = from.current;
    if (f?.id !== e.pointerId) return;
    from.current = null;
    devices.stick(0, 0, false);
    if (base.current) base.current.style.opacity = "0.35";
    if (knob.current) knob.current.style.transform = "";
    light();
    // Hardly there and gone again: that was meant for the picture under it.
    if (e.type === "pointerup" && !f.rest && e.timeStamp - f.t < TAP) fingers.touched(e.clientX, e.clientY, e.timeStamp);
  };
  /** What a swipe would do is shown above the buttons as long as one of them is held. */
  const show = (k: string, flick = 0) => {
    if (pad.current) Object.assign(pad.current.dataset, { held: k, flick: String(flick) });
  };

  return (
    <div className="relative h-60 shrink-0 touch-none select-none border-t border-white/10 bg-slate-950 landscape:pointer-events-none landscape:absolute landscape:inset-0 landscape:h-auto landscape:border-0 landscape:bg-transparent" onContextMenu={(e) => e.preventDefault()}>
      <div className="absolute inset-y-0 left-0 w-1/2 touch-none landscape:pointer-events-auto landscape:top-14" onPointerDown={start} onPointerMove={move} onPointerUp={end} onPointerCancel={end} role="group" aria-label="Stick: drag to move, further to sprint">
        <div ref={base} className="group pointer-events-none absolute left-24 top-1/2 size-24 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white/50 bg-black/25 opacity-35 data-[sprint=true]:border-gold landscape:top-[68%]">
          <div ref={knob} className="absolute left-1/2 top-1/2 -ml-5 -mt-5 size-10 rounded-full bg-white/70 group-data-[sprint=true]:bg-gold" />
        </div>
      </div>
      <div ref={pad} data-held="" role="group" aria-label="Buttons" className="group/pad pointer-events-none absolute right-3 top-[calc(50%+14px)] h-[164px] w-[164px] -translate-y-1/2 landscape:bottom-3 landscape:right-4 landscape:top-auto landscape:translate-y-0 sm:landscape:right-6">
        {BUTTONS.map(({ k }) => {
          const list = ARROWS.filter(([way]) => kinds[k]?.[way]);
          return list.length > 0 && (
            <p key={k} data-of={k} className={cn("absolute -top-9 right-0 hidden w-max gap-x-2 rounded-md bg-slate-950/85 px-2 py-1 text-[11px] font-bold text-white", HELD[k])} aria-hidden>
              {list.map(([way, Arrow, flick]) => (
                <span key={way} className={cn("flex items-center gap-0.5", LIT[flick])}><Arrow className="size-3" strokeWidth={3} />{kinds[k]![way]}</span>
              ))}
            </p>
          );
        })}
        {BUTTONS.map(({ k, key, name, look }) => (
          <Kick key={k} icon={iconFor(k, scene)} label={labels[k]} name={name} look={look} onDown={() => { devices.touch(key, true); show(k); }} onUp={(flick) => { devices.touch(key, false, flick); show(flick ? k : "", flick); }} onGone={() => show("")} />
        ))}
        <Run ref={run} defends={!scene.attacking && !scene.restart} devices={devices} light={light} />
      </div>
    </div>
  );
}
/** (Whole class names: Tailwind looks for them in the text.) */
const HELD = { A: "group-data-[held=A]/pad:flex", B: "group-data-[held=B]/pad:flex", Y: "group-data-[held=Y]/pad:flex" } as const;
const LIT: Record<number, string> = {
  [UP]: "group-data-[flick='1']/pad:text-gold", [DOWN]: "group-data-[flick='2']/pad:text-gold", [LEFT]: "group-data-[flick='3']/pad:text-gold", [RIGHT]: "group-data-[flick='4']/pad:text-gold",
};

/** A button for the ball: held for power, and when the thumb slides off it that is another kind of the same kick, at once. */
function Kick({ icon: Icon, label, name, look, onDown, onUp, onGone }: { icon: LucideIcon; label: string; name: string; look: string; onDown: () => void; onUp: (flick: number) => void; onGone: () => void }) {
  const thumb = useRef<{ id: number; slide: Slide; done: boolean } | null>(null);
  const leave = (e: PointerEvent) => {
    const t = thumb.current;
    if (t?.id !== e.pointerId) return;
    thumb.current = null;
    if (!t.done) onUp(0);
    onGone();
  };
  return (
    <button
      type="button"
      aria-label={label || name}
      aria-disabled={!label}
      onPointerDown={(e) => {
        e.preventDefault();
        if (thumb.current) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        const slide = new Slide(OFF);
        slide.start(e.clientX, e.clientY, e.timeStamp);
        thumb.current = { id: e.pointerId, slide, done: false };
        onDown();
      }}
      onPointerMove={(e) => {
        const t = thumb.current;
        if (!t || t.done || t.id !== e.pointerId) return;
        const way = t.slide.move(e.clientX, e.clientY, e.timeStamp);
        if (!way) return;
        t.done = true;
        onUp(flickOf(way));
      }}
      onPointerUp={leave}
      onPointerCancel={leave}
      className={cn(LOOK, "pointer-events-auto", look, !label && "opacity-40")}
    >
      <Icon className="size-5" strokeWidth={2.75} />
      {label && <span className="mt-1 h-2.5 whitespace-nowrap text-[10px] leading-none">{label}</span>}
    </button>
  );
}

/** The largest button: held, he sprints (and goes for the man on the ball when he is near); tapped or swiped, a skill move, or a tackle. */
function Run({ ref, defends, devices, light }: { ref: React.Ref<HTMLButtonElement>; defends: boolean; devices: Devices; light: () => void }) {
  const thumb = useRef<{ id: number; slide: Slide; t: number; swiped: boolean } | null>(null);
  const leave = (e: PointerEvent) => {
    const t = thumb.current;
    if (t?.id !== e.pointerId) return;
    thumb.current = null;
    devices.run(false);
    if (e.type === "pointerup" && !t.swiped && e.timeStamp - t.t < TAP) devices.skill(null);
    light();
  };
  return (
    <button
      ref={ref} type="button" aria-label={defends ? "Sprint and tackle" : "Sprint and skill moves"} aria-pressed={false}
      onPointerDown={(e) => {
        e.preventDefault();
        if (thumb.current) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        const slide = new Slide(FLICK.far, FLICK.time);
        slide.start(e.clientX, e.clientY, e.timeStamp);
        thumb.current = { id: e.pointerId, slide, t: e.timeStamp, swiped: false };
        devices.run(true);
        light();
      }}
      onPointerMove={(e) => {
        const t = thumb.current;
        if (!t || t.id !== e.pointerId) return;
        const way = t.slide.move(e.clientX, e.clientY, e.timeStamp);
        if (!way) return;
        t.swiped = true;
        devices.skill(way);
      }}
      onPointerUp={leave}
      onPointerCancel={leave}
      className={cn(LOOK, "pointer-events-auto left-[80px] top-[80px] size-[84px] bg-slate-800 text-gold ring-4 ring-gold/70 aria-pressed:bg-gold aria-pressed:text-slate-950")}
    >
      {defends ? <Shield className="size-7" strokeWidth={2.75} /> : <ChevronsRight className="size-8" strokeWidth={3} />}
      <span className="mt-0.5 text-[10px] leading-none">{defends ? "Tackle" : "Skill"}</span>
    </button>
  );
}

/** The picture itself: taps and lines of a finger, and what has been understood. (A mouse is no finger.) */
export function FingerLayer({ fingers }: { fingers: Fingers }) {
  const area = useRef<HTMLDivElement>(null), line = useRef<SVGPolylineElement>(null), ring = useRef<HTMLDivElement>(null);
  useEffect(() => {
    fingers.serve({
      area: () => area.current?.getBoundingClientRect() ?? null,
      draw: (stroke: Stroke | null) => {
        const l = line.current;
        if (!l) return;
        if (stroke) l.setAttribute("points", stroke.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(" "));
        l.style.transition = stroke ? "none" : "opacity .35s";
        l.style.opacity = stroke ? "0.9" : "0";
      },
      mean: ({ x, y }) => {
        const r = ring.current;
        if (!r) return;
        r.style.left = `${x}px`;
        r.style.top = `${y}px`;
        r.animate([{ opacity: 1, transform: "translate(-50%, -50%) scale(.45)" }, { opacity: 0, transform: "translate(-50%, -50%) scale(1.25)" }], { duration: 420, easing: "ease-out" });
      },
    });
  }, [fingers]);
  const finger = (e: PointerEvent<HTMLDivElement>) => e.pointerType !== "mouse";
  return (
    <div
      ref={area} className="absolute inset-0 touch-none select-none" aria-hidden
      onPointerDown={(e) => {
        if (!finger(e)) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        fingers.down(e.pointerId, e.clientX, e.clientY, e.timeStamp);
      }}
      onPointerMove={(e) => finger(e) && fingers.move(e.pointerId, e.clientX, e.clientY, e.timeStamp)}
      onPointerUp={(e) => finger(e) && fingers.up(e.pointerId, e.clientX, e.clientY, e.timeStamp)}
      onPointerCancel={(e) => fingers.cancel(e.pointerId)}
      onContextMenu={(e) => e.preventDefault()}
    >
      <svg className="pointer-events-none absolute inset-0 size-full"><polyline ref={line} fill="none" stroke="#facc15" strokeWidth={4} strokeLinecap="round" strokeLinejoin="round" opacity={0} /></svg>
      <div ref={ring} className="pointer-events-none absolute size-14 rounded-full border-4 border-gold opacity-0" />
    </div>
  );
}
