"use client";

import type { Ref, RefObject } from "react";

import { CardSign } from "@/components/match/arena/graphics";
import type { Side } from "@/lib/match3d/director";
import type { Game, RestartKind } from "@/lib/play/game";
import { cn } from "@/lib/utils";

import type { Device } from "./devices";

/** What lies over the picture while a match is played by hand: what the buttons do right now, stamina and power, and a small map. (The touch controls: `touch.tsx`.) */

export type Situation = {
  /** The user's side has the ball. */
  attacking: boolean;
  /** The goalkeeper of the user has it in his hands. */
  held: boolean;
  /** Near enough to shoot. */
  close: boolean;
  /** A cross is on its way to the user's man. */
  cross: boolean;
  /** A restart the user takes, or a penalty against them. */
  restart: RestartKind | null;
  against: boolean;
  /** Career: the user plays one man for the whole match. Then `against` is every restart somebody else takes. */
  pro: boolean;
  /** … the ball is at his feet or on its way to him; and why nobody gives it to him. */
  mine: boolean;
  lost: "offside" | "covered" | null;
};

export type Labels = { A: string; B: string; X: string; Y: string };
/** What becomes of a kick when the thumb slides off its button that way (on a keyboard: with Q, E or both held). */
export type Kinds = { up?: string; down?: string; left?: string; right?: string };
type Kicks = "A" | "B" | "Y";

const NONE: Labels = { A: "", B: "", X: "", Y: "" };

export function labelsFor(s: Situation): Labels {
  if (s.restart) {
    if (s.against) return NONE;
    switch (s.restart) {
      case "penalty": return { ...NONE, A: "Shoot" };
      case "corner": return { ...NONE, A: "Cross", B: "Short pass" };
      case "throw": return { ...NONE, B: "Throw" };
      case "free": return { ...NONE, A: s.close ? "Shoot" : "Long ball", B: "Pass", Y: "Through" };
      case "goalkick": return { ...NONE, A: "Long kick", B: "Pass" };
      default: return { ...NONE, B: "Pass" };
    }
  }
  if (s.held) return { ...NONE, A: "Long kick", B: "Pass" };
  if (s.pro && s.attacking && !s.mine) return { ...NONE, B: "To me!", Y: "Ahead!" };
  if (s.attacking) return { A: s.cross ? "Header" : s.close ? "Shoot" : "Long ball", B: "Pass", X: "Skill", Y: "Through" };
  return s.pro ? { A: "Slide", B: "Press!", X: "Tackle", Y: "" } : { A: "Slide", B: "Switch", X: "Tackle", Y: "2nd man" };
}

const SHOT: Kinds = { up: "Chip", down: "Finesse", right: "Power" };
const PASS: Kinds = { up: "Lob", down: "Give & go", left: "Driven lob", right: "Driven" };

export function kindsFor(s: Situation): Partial<Record<Kicks, Kinds>> {
  if (s.restart) {
    if (s.against) return {};
    switch (s.restart) {
      case "penalty": return { A: SHOT };
      case "free": return { A: s.close ? SHOT : undefined, B: PASS, Y: { up: "Lofted" } };
      case "goalkick": return { B: { up: "Lob", right: "Driven" } };
      case "corner": return { B: { up: "Cross", down: "Give & go" } };
      case "kickoff": return { B: { down: "Give & go", right: "Driven" } };
      default: return {};
    }
  }
  if (s.held) return { B: { up: "Long kick" } };
  if (s.attacking) return s.pro && !s.mine ? {} : { A: s.cross ? undefined : { ...(s.close && SHOT), left: "Fake" }, B: PASS, Y: { up: "Lofted", down: "Send a run" } };
  return s.pro ? {} : { Y: { down: "Keeper out" } };
}

/** What is written on the buttons. (On a keyboard the letters A, B, X and Y work as well, but these four lie next to each other.) */
const CAPS: Record<"keys" | "pad", Labels & { sprint: string; kinds: string[] }> = {
  keys: { A: "A", B: "S", X: "D", Y: "W", sprint: "Shift", kinds: ["Q", "E"] },
  pad: { A: "A", B: "B", X: "X", Y: "Y", sprint: "RT", kinds: ["LB", "RB"] },
};

/** One line on what to do, when that is not obvious. */
export function hintFor(s: Situation, device: Device): string | null {
  if (s.pro && s.against) return null;
  if (s.lost === "offside") return "Offside! Come back behind the last defender";
  if (s.lost === "covered") return "No way through to you. Find some space";
  if (!s.restart || (s.against && s.restart !== "penalty")) return null;
  if (device === "touch")
    switch (s.restart) {
      case "penalty": return s.against ? "Swipe to the side where he is to dive" : "Swipe to the corner of the goal where you want it";
      case "corner": return "Cross it in, then press Header while the ball is in the air";
      case "throw": return "Tap a team-mate to throw it to him";
      case "kickoff": return "Tap a team-mate to start";
      case "free": return s.close ? "Swipe at the goal to shoot, or tap a team-mate" : "Tap a team-mate to pass to him";
      default: return "Tap a team-mate, or swipe for a long kick";
    }
  const { A, B } = CAPS[device];
  switch (s.restart) {
    case "penalty": return s.against ? "Hold left or right to dive that way" : `Point left or right, then hold ${A} for power`;
    case "corner": return `${A}: cross into the box, then ${A} again for the header · ${B}: short pass`;
    case "throw": return `Point at a team-mate and press ${B}`;
    case "kickoff": return `Press ${B} to pass and start`;
    case "free": return s.close ? `Hold ${A} to shoot · ${B} to pass` : `Point at a team-mate · ${B} to pass`;
    default: return `${B}: pass · ${A}: long kick`;
  }
}

const LOOK = { A: "bg-emerald-500 text-emerald-950", B: "bg-rose-500 text-rose-950", X: "bg-sky-500 text-sky-950", Y: "bg-yellow-400 text-yellow-950" } as const;

/** Keyboard or game controller: a reminder of what each button does now. (In two rows: the map in the middle needs its place.) */
export function ButtonHints({ labels, scene, device }: { labels: Labels; scene: Situation; device: "keys" | "pad" }) {
  const caps = CAPS[device], others = (scene.attacking || scene.restart !== null) && Object.keys(kindsFor(scene)).length > 0;
  const hint = (keys: string[], look: string, text: string, shown = true) => (
    <span key={keys.join()} className={cn("flex items-center gap-1 text-xs font-bold text-white drop-shadow transition-opacity", !shown && "opacity-0")}>
      {keys.map((k) => <b key={k} className={cn("flex h-6 min-w-6 items-center justify-center rounded-full font-black", k.length > 1 ? "px-2 text-[11px]" : "text-sm", look)}>{k}</b>)}
      <span className="ml-0.5 rounded bg-slate-950/60 px-1.5 py-0.5">{text}</span>
    </span>
  );
  return (
    <div className="pointer-events-none absolute bottom-3 right-3 flex flex-col items-end gap-1" aria-hidden>
      <div className="flex gap-3">{hint(caps.kinds, "bg-white text-slate-950", "Other kicks", others)}{hint([caps.sprint], "bg-gold text-slate-950", "Sprint")}{hint([caps.X], LOOK.X, labels.X || "–", Boolean(labels.X))}</div>
      <div className="flex gap-3">{(["Y", "B", "A"] as const).map((k) => hint([caps[k]], LOOK[k], labels[k] || "–", Boolean(labels[k])))}</div>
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

type Rows = [string, string][];

const WITH: Record<Device, Rows> = {
  keys: [["Arrow keys", "move"], ["Shift", "sprint"], ["A or Space", "shoot · hold for power"], ["A, cross in the air", "header · the arrows choose the corner"], ["S or B", "pass · hold for a longer one"], ["W", "through ball, into the space ahead"], ["D or X", "skill move"], ["P", "pause"]],
  pad: [["Left stick", "move"], ["RT", "sprint"], ["A", "shoot · hold for power"], ["A, cross in the air", "header · the stick chooses the corner"], ["B", "pass · hold for a longer one"], ["Y", "through ball, into the space ahead"], ["X", "skill move"], ["Start", "pause"]],
  touch: [["Left thumb", "move · further out: sprint"], ["Shoot, Pass, Through", "hold for power"], ["Header", "while a cross is in the air · the stick chooses the corner"], ["Swipe off a button", "another kind of kick: hold it to see which"], ["Big button", "hold: sprint · tap or swipe: skill move"]],
};
const WITHOUT: Record<Device, Rows> = {
  keys: [["D or X", "tackle · hold: stay close and win the ball"], ["Shift", "near him: the same, at a sprint"], ["A or Space", "slide tackle"], ["S or B", "switch player"], ["W", "a second man helps · with E: the goalkeeper comes out"]],
  pad: [["X", "tackle · hold: stay close and win the ball"], ["RT", "near him: the same, at a sprint"], ["A", "slide tackle"], ["B", "switch player"], ["Y", "a second man helps · with RB: the goalkeeper comes out"]],
  touch: [["Big button", "hold: go after the ball · tap: tackle · swipe: hard tackle"], ["Slide", "slide tackle"], ["Switch", "another player"], ["2nd man", "a team-mate helps · swipe down: the goalkeeper comes out"]],
};
/** Career: he plays with the others, and they play by themselves. */
const MATES = (d: Device): Rows => (d === "touch" ? [["To me!", "a pass to your feet"], ["Ahead!", "a through ball into the space in front of you"]] : [[d === "pad" ? "B" : "S or B", "“To me!”"], [d === "pad" ? "Y" : "W", "“Ahead!” into the space in front of you"]]);
const PRO_WITHOUT = (d: Device): Rows => [...WITHOUT[d].slice(0, d === "touch" ? 2 : 3), [d === "touch" ? "Press!" : d === "pad" ? "B" : "S or B", "the others go in hard"]];

/** The same buttons, other kicks. (On a touch screen they are written above the button while it is held.) */
const KICKS: Record<"keys" | "pad", Rows> = {
  keys: [["Q + A", "chip"], ["E + A", "finesse shot, round the goalkeeper"], ["Q + E + A", "power shot"], ["A, then S", "fake shot"], ["Q + S", "lob or cross"], ["E + S", "give and go"], ["Q + E + S", "hard, low pass"], ["Q + W", "high through ball"], ["E + W", "send a team-mate forward"]],
  pad: [["LB + A", "chip"], ["RB + A", "finesse shot, round the goalkeeper"], ["LB + RB + A", "power shot"], ["A, then B", "fake shot"], ["LB + B", "lob or cross"], ["RB + B", "give and go"], ["LB + RB + B", "hard, low pass"], ["LB + Y", "high through ball"], ["RB + Y", "send a team-mate forward"]],
};
const FINGER: Rows = [["Tap a team-mate", "pass · in front of him: through ball · twice: lob"], ["Swipe at the goal", "shot · curved: finesse · back and forth: power"], ["Tap the goal", "chip"], ["Tap the man on the ball", "go after him"], ["Tap your own man", "without the ball: play him · the goalkeeper: he comes out"], ["Swipe", "without the ball: slide tackle · far out: long ball"], ["Tap the grass twice", "without the ball: a second man helps"]];

const STICK: Rows = [["Straight on", "spin"], ["To the side", "sharp cut"], ["Back", "drag the ball back and turn"], ["Sprint, straight on", "knock it past and chase"], ["No direction", "step-over"]];
const SKILLS: Record<Device, [string, Rows]> = {
  keys: ["Skill moves: D or X and a direction", STICK],
  pad: ["Skill moves: X and a direction", STICK],
  touch: ["Skill moves: the big button", [["Tap", "spin · standing still: step-over"], ["Swipe forward", "knock it past and chase"], ["Swipe to the side", "sharp cut"], ["Swipe back", "drag the ball back and turn"]]],
};

const RULES: Rows = [["Offside", "a red ring marks a team-mate who stands too far forward"], ["Cards", "a slide or a hard tackle that misses the ball can cost a yellow or a red card"]];

export function Help({ device, pro }: { device: Device; pro?: boolean }) {
  const list = (title: string, rows: Rows, wide = false) => (
    <div className={cn(wide && "sm:col-span-2")}>
      <p className="text-xs font-semibold text-gold">{title}</p>
      <dl className={cn("mt-1", wide && "gap-x-5 sm:columns-2")}>
        {rows.map(([k, v]) => (
          <div key={k} className="flex break-inside-avoid items-baseline gap-2 pb-1">
            <dt className="shrink-0 rounded bg-white/15 px-1.5 text-xs font-bold text-white">{k}</dt>
            <dd className="text-xs text-white/80">{v}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
  return (
    <div className="grid gap-x-5 gap-y-3 sm:grid-cols-2">
      {list("With the ball", WITH[device])}
      {pro && list("A team-mate has the ball", MATES(device))}
      {list("Without the ball", pro ? PRO_WITHOUT(device) : WITHOUT[device])}
      {device === "touch" ? list("With a finger on the picture", FINGER, true) : list("Other kicks: hold them together", KICKS[device], true)}
      {list(...SKILLS[device], true)}
      {list("The referee", RULES, true)}
    </div>
  );
}
