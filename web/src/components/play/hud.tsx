"use client";

import { ChevronsRight } from "lucide-react";
import { useRef, type PointerEvent, type Ref, type RefObject } from "react";

import { CardSign } from "@/components/match/arena/graphics";
import type { Side } from "@/lib/match3d/director";
import { A, B, X } from "@/lib/play/controls";
import type { Game, RestartKind } from "@/lib/play/game";
import { cn } from "@/lib/utils";

import type { Device, Devices } from "./devices";

/** What lies over the picture while a match is played by hand: what the buttons do right now, the touch controls, stamina and power, and a small map. */

export type Situation = {
  /** The user's side has the ball. */
  attacking: boolean;
  /** The goalkeeper of the user has it in his hands. */
  held: boolean;
  /** Near enough to shoot. */
  close: boolean;
  /** A restart the user takes, or a penalty against them. */
  restart: RestartKind | null;
  against: boolean;
  /** Career: the user plays one man for the whole match. Then `against` is every restart somebody else takes. */
  pro: boolean;
  /** … the ball is at his feet or on its way to him; and why nobody gives it to him. */
  mine: boolean;
  lost: "offside" | "covered" | null;
};

type Labels = { A: string; B: string; X: string };

export function labelsFor(s: Situation): Labels {
  if (s.restart) {
    if (s.against) return { A: "", B: "", X: "" };
    switch (s.restart) {
      case "penalty": return { A: "Shoot", B: "", X: "" };
      case "corner": return { A: "Cross", B: "Short pass", X: "" };
      case "throw": return { A: "", B: "Throw", X: "" };
      case "free": return { A: s.close ? "Shoot" : "Long ball", B: "Pass", X: "" };
      case "goalkick": return { A: "Long kick", B: "Pass", X: "" };
      default: return { A: "", B: "Pass", X: "" };
    }
  }
  if (s.held) return { A: "Long kick", B: "Pass", X: "" };
  if (s.pro && s.attacking && !s.mine) return { A: "Through ball", B: "Pass to me", X: "" };
  if (s.attacking) return { A: s.close ? "Shoot" : "Long ball", B: "Pass", X: "Skill" };
  return { A: "Slide", B: "Tackle", X: s.pro ? "Press!" : "Switch" };
}

/** One line on what to do, when that is not obvious. */
export function hintFor(s: Situation): string | null {
  if (s.pro && s.against) return null;
  if (s.lost === "offside") return "Offside! Come back behind the last defender";
  if (s.lost === "covered") return "No way through to you. Find some space";
  if (s.restart === "penalty") return s.against ? "Hold left or right to dive that way" : "Point left or right, then hold A for power";
  if (!s.restart || s.against) return null;
  if (s.restart === "corner") return "A: cross into the box · B: short pass";
  if (s.restart === "throw") return "Point at a team-mate and press B";
  if (s.restart === "kickoff") return "Press B to pass and start";
  if (s.restart === "free") return s.close ? "Hold A to shoot · B to pass" : "Point at a team-mate · B to pass";
  return "B: pass · A: long kick";
}

const LOOK = {
  A: "bg-emerald-500 text-emerald-950 ring-emerald-300",
  B: "bg-rose-500 text-rose-950 ring-rose-300",
  X: "bg-sky-500 text-sky-950 ring-sky-300",
} as const;
const KEY = { A, B, X } as const;

/** Keyboard or game controller: a reminder of what each button does now. */
export function ButtonHints({ labels, device }: { labels: Labels; device: Device }) {
  return (
    <div className="pointer-events-none absolute bottom-3 right-3 flex flex-wrap justify-end gap-x-3 gap-y-1" aria-hidden>
      <span className="flex items-center gap-1.5 text-xs font-bold text-white drop-shadow">
        <b className="flex h-6 items-center rounded-full bg-gold px-2 text-[11px] font-black text-slate-950">{device === "pad" ? "RT" : "Shift"}</b>
        <span className="rounded bg-slate-950/60 px-1.5 py-0.5">Sprint</span>
      </span>
      {(["X", "B", "A"] as const).map((k) => (
        <span key={k} className={cn("flex items-center gap-1.5 text-xs font-bold text-white drop-shadow transition-opacity", !labels[k] && "opacity-0")}>
          <b className={cn("flex size-6 items-center justify-center rounded-full text-sm font-black", LOOK[k])}>{k}</b>
          <span className="rounded bg-slate-950/60 px-1.5 py-0.5">{labels[k] || "–"}</span>
        </span>
      ))}
    </div>
  );
}

/** How far the thumb travels for full speed (pixels); beyond that the player sprints. */
const REACH = 46;

/** Touch: the stick appears where the left thumb lands, the buttons are under the right one. Below the picture, or over it when the phone is held sideways. */
export function TouchPad({ devices, labels }: { devices: Devices; labels: Labels }) {
  const base = useRef<HTMLDivElement>(null), knob = useRef<HTMLDivElement>(null);
  const from = useRef<{ id: number; x: number; y: number } | null>(null);
  const run = useRef<HTMLButtonElement>(null);
  /** The button is lit whenever he sprints, whichever way that was asked for. */
  const light = () => run.current?.setAttribute("aria-pressed", String(devices.sprinting));

  const start = (e: PointerEvent<HTMLDivElement>) => {
    if (from.current) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    from.current = { id: e.pointerId, x: e.clientX, y: e.clientY };
    const box = e.currentTarget.getBoundingClientRect(), b = base.current;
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
    devices.stick(x / REACH, y / REACH, sprint);
    if (knob.current) knob.current.style.transform = `translate(${x * k}px, ${y * k}px)`;
    if (base.current) base.current.dataset.sprint = String(sprint);
    light();
  };
  const end = (e: PointerEvent<HTMLDivElement>) => {
    if (from.current?.id !== e.pointerId) return;
    from.current = null;
    devices.stick(0, 0, false);
    if (base.current) base.current.style.opacity = "0.35";
    if (knob.current) knob.current.style.transform = "";
    light();
  };
  const sprint = (down: boolean, at: number) => {
    devices.touchSprint(down, at);
    light();
  };

  return (
    <div className="relative h-60 shrink-0 touch-none select-none border-t border-white/10 bg-slate-950 landscape:pointer-events-none landscape:absolute landscape:inset-0 landscape:h-auto landscape:border-0 landscape:bg-transparent" onContextMenu={(e) => e.preventDefault()}>
      <div className="absolute inset-y-0 left-0 w-1/2 touch-none landscape:pointer-events-auto landscape:top-14" onPointerDown={start} onPointerMove={move} onPointerUp={end} onPointerCancel={end} role="group" aria-label="Stick: drag to move, further to sprint">
        <div ref={base} className="group pointer-events-none absolute left-24 top-1/2 size-24 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white/50 bg-black/25 opacity-35 data-[sprint=true]:border-gold landscape:top-[68%]">
          <div ref={knob} className="absolute left-1/2 top-1/2 -ml-5 -mt-5 size-10 rounded-full bg-white/70 group-data-[sprint=true]:bg-gold" />
        </div>
      </div>
      <div className="absolute right-4 top-1/2 grid -translate-y-1/2 grid-cols-2 gap-x-3 gap-y-1 landscape:pointer-events-auto landscape:bottom-4 landscape:right-5 landscape:top-auto landscape:translate-y-0">
        {(["X", "", "B", "A"] as const).map((k, i) =>
          k === "" ? (
            <button
              key={i} ref={run} type="button" aria-label="Sprint: hold, or tap to keep sprinting" aria-pressed={false}
              onPointerDown={(e) => {
                e.preventDefault();
                e.currentTarget.setPointerCapture(e.pointerId);
                sprint(true, e.timeStamp);
              }}
              onPointerUp={(e) => sprint(false, e.timeStamp)}
              onPointerCancel={(e) => sprint(false, e.timeStamp + 1e6)}
              className="group/run flex flex-col items-center gap-0.5 active:scale-95"
            >
              <span className="flex size-[4.25rem] items-center justify-center rounded-full bg-slate-800 text-gold shadow-lg ring-4 ring-gold/60 group-aria-pressed/run:bg-gold group-aria-pressed/run:text-slate-950 landscape:size-14"><ChevronsRight className="size-8" strokeWidth={3} /></span>
              <span className="h-4 rounded bg-slate-950/70 px-1.5 text-[11px] font-bold leading-4 text-white">Sprint</span>
            </button>
          ) : (
            <button
              key={k}
              type="button"
              aria-label={`${k}: ${labels[k] || "nothing"}`}
              onPointerDown={(e) => {
                e.preventDefault();
                e.currentTarget.setPointerCapture(e.pointerId);
                devices.touch(KEY[k], true);
              }}
              onPointerUp={() => devices.touch(KEY[k], false)}
              onPointerCancel={() => devices.touch(KEY[k], false)}
              className={cn("flex flex-col items-center gap-0.5 transition-opacity active:scale-95", !labels[k] && "opacity-40")}
            >
              <span className={cn("flex size-[4.25rem] items-center justify-center rounded-full text-2xl font-black shadow-lg ring-4 landscape:size-14", LOOK[k])}>{k}</span>
              <span className="h-4 rounded bg-slate-950/70 px-1.5 text-[11px] font-bold leading-4 text-white">{labels[k]}</span>
            </button>
          ),
        )}
      </div>
    </div>
  );
}

/* ------------------------------------------- what changes with every picture */

export type Gauges = { stamina: RefObject<HTMLElement | null>; power: RefObject<HTMLDivElement | null>; map: RefObject<HTMLCanvasElement | null> };

const MAP = { w: 220, h: 144 };

/** Who is under control, how fresh he is, how much power is in the kick, and where everybody is. */
export function Bottom({ stamina, power, map, who, booked, touch }: { [K in keyof Gauges]: Ref<NonNullable<Gauges[K]["current"]>> } & { who: { number: number; name: string } | null; /** He has a yellow card. */ booked: boolean; touch: boolean }) {
  return (
    <div className="pointer-events-none absolute inset-x-0 bottom-2 flex flex-col items-center gap-1 sm:bottom-3" aria-hidden>
      <div ref={power} className="h-2.5 w-36 overflow-hidden rounded-full border border-white/60 bg-slate-950/70 opacity-0 data-[on=true]:opacity-100 sm:w-44">
        <span className="block h-full origin-left bg-gradient-to-r from-emerald-400 via-yellow-300 to-rose-500" />
      </div>
      {who && (
        <div className="flex items-center gap-2 rounded-md bg-slate-950/75 px-2 py-0.5 text-[11px] font-bold text-white sm:text-xs">
          <span className="text-gold">{who.number}</span>
          <span className="max-w-28 truncate">{who.name}</span>
          {booked && <CardSign card="yellow" />}
          <span className="h-1.5 w-10 overflow-hidden rounded-full bg-white/20 sm:w-14">
            <i ref={stamina} className="block h-full rounded-full bg-emerald-400" />
          </span>
        </div>
      )}
      <canvas ref={map} width={MAP.w} height={MAP.h} className={cn("rounded border border-white/25 bg-emerald-950/55", touch ? "h-[48px] w-[73px] sm:h-[60px] sm:w-[92px]" : "h-[72px] w-[110px]")} />
    </div>
  );
}

export function drawGauges(g: Game, gauges: Gauges, colours: Record<Side, string>) {
  const me = g.bodies[g.me], bar = gauges.stamina.current, power = gauges.power.current, c = gauges.map.current?.getContext("2d");
  if (bar) {
    bar.style.width = `${Math.round(me.energy * 100)}%`;
    bar.style.background = me.energy > 0.55 ? "#34d399" : me.energy > 0.3 ? "#facc15" : "#fb7185";
  }
  if (power) {
    const now = g.charging;
    power.dataset.on = String(now !== null);
    (power.firstElementChild as HTMLElement).style.width = `${Math.round((now?.part ?? 0) * 100)}%`;
  }
  if (!c) return;
  // (A small pitch fills the map as well as it can.)
  const { L, W } = g, k = Math.min(MAP.w / (2 * L + 7), MAP.h / (2 * W + 6)), x = (v: number) => MAP.w / 2 + v * k, y = (v: number) => MAP.h / 2 + v * k;
  c.clearRect(0, 0, MAP.w, MAP.h);
  c.strokeStyle = "rgba(255,255,255,.35)";
  c.lineWidth = 2;
  c.strokeRect(x(-L), y(-W), 2 * L * k, 2 * W * k);
  c.beginPath();
  c.moveTo(x(0), y(-W));
  c.lineTo(x(0), y(W));
  c.stroke();
  const dot = (px: number, pz: number, r: number, colour: string) => {
    c.fillStyle = colour;
    c.beginPath();
    c.arc(x(px), y(pz), r, 0, 7);
    c.fill();
  };
  for (const f of g.pointer?.friends ?? []) dot(g.bodies[f.player].a.pos.x, g.bodies[f.player].a.pos.z, 8, "#7dd3fc");
  for (const b of g.bodies) if (!b.out) dot(b.a.pos.x, b.a.pos.z, 5, colours[b.side]);
  dot(me.a.pos.x, me.a.pos.z, 8, "#facc15");
  dot(me.a.pos.x, me.a.pos.z, 5, colours[me.side]);
  dot(g.ball.pos.x, g.ball.pos.z, 4, "#ffffff");
}

/* ------------------------------------------------------------------ help */

const HELP: Record<Device, [string, string][]> = {
  keys: [["Arrow keys", "move"], ["Shift", "sprint"], ["A", "shoot · hold for power"], ["B or S", "pass · hold for a long ball"], ["X or D", "skill move"], ["P", "pause"]],
  pad: [["Left stick", "move"], ["RT", "sprint"], ["A", "shoot · hold for power"], ["B", "pass · hold for a long ball"], ["X", "skill move"], ["Start", "pause"]],
  touch: [["Left thumb", "move"], ["Sprint", "hold, or tap to keep sprinting"], ["A", "shoot · hold for power"], ["B", "pass · hold for a long ball"], ["X", "skill move"]],
};
const DEFENCE: [string, string][] = [["A", "slide tackle"], ["B", "hold: stay close and win the ball"], ["X", "switch player"]];
/** Career: he plays with the others, and they play by themselves. */
const MATES: [string, string][] = [["B", "“Pass to me!”"], ["A", "“Through ball!” into the space ahead of you"], ["Let go", "your player finds a good place alone"]];
const PRO_DEFENCE: [string, string][] = [["A", "slide tackle"], ["B", "hold: go to the ball and win it"], ["X", "“Press!” the others go in hard"]];

const SKILLS: [string, string][] = [["Straight on", "spin"], ["To the side", "sharp cut"], ["Back", "drag the ball back and turn"], ["Sprint, straight on", "knock it past and chase"], ["No direction", "step-over"]];

const RULES: [string, string][] = [["Offside", "a red ring marks a team-mate who stands too far forward"], ["Cards", "a slide that misses the ball can cost a yellow or a red card"]];

export function Help({ device, pro }: { device: Device; pro?: boolean }) {
  const list = (title: string, rows: [string, string][]) => (
    <div>
      <p className="text-xs font-semibold text-gold">{title}</p>
      <dl className="mt-1 space-y-1">
        {rows.map(([k, v]) => (
          <div key={k} className="flex items-baseline gap-2">
            <dt className="shrink-0 rounded bg-white/15 px-1.5 text-xs font-bold text-white">{k}</dt>
            <dd className="text-xs text-white/80">{v}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
  return (
    <div className="grid gap-x-5 gap-y-3 sm:grid-cols-2">
      {list("With the ball", HELP[device])}
      {pro && list("A team-mate has the ball", MATES)}
      {list("Without the ball", pro ? PRO_DEFENCE : DEFENCE)}
      <div className="sm:col-span-2">{list("The referee", RULES)}</div>
      <div className="sm:col-span-2">{list(`Skill moves: ${device === "keys" ? "X or D" : "X"} and a direction`, SKILLS)}</div>
    </div>
  );
}
