"use client";

import { Volume2, VolumeX } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import type { LiveEvent } from "@/lib/engine/live";
import type { Level } from "@/lib/match3d/device";
import { Director, type Focus, type Highlight, type Side, type Slot } from "@/lib/match3d/director";
import { Playback } from "@/lib/match3d/playback";
import { MatchSound } from "@/lib/match3d/sound";
import { cn } from "@/lib/utils";

import { Show } from "./show";
import { loadSquad } from "./squad";

export type ArenaProps = {
  events: LiveEvent[]; // everything the server has revealed so far, in order
  clock: number;
  possession: Side;
  homeSlots: Slot[];
  awaySlots: Slot[];
  homeNames: string[];
  awayNames: string[];
  homeColor: string;
  awayColor: string;
  /** Team names and the (already revealed) score for the TV score graphic. */
  homeTeam: string;
  awayTeam: string;
  score: { home: number; away: number };
  speed: number; // 1 = normal, 3 = fast
  paused: boolean;
  started: boolean;
  /** Events before this index were already seen (e.g. after a reload) and are not replayed. */
  skipBefore: number;
  onBusy: (busy: boolean) => void;
  /** How many events may be shown in the scoreboard/commentary (no spoilers before a scene's outcome). */
  onReveal: (count: number) => void;
  /** The 3D view does not work here and the viewer chose the classic view instead. */
  onFail?: () => void;
  /** A key moment waiting for the player's button (A shoot · B pass · X dribble): act it out live. */
  focus?: Focus | null;
};

type Banner = { id: number; text: string; sub: string | null; tone: "goal" | "save" | "miss" };
type Status = { at: "loading" | "live" | "lost" | "offline" | "stopped"; part: number };
/** What the TV graphics show (changes a few times a minute, not every frame). */
type Graphics = { shot: string; face: number };

/** Three-letter team code for the score graphic ("Harbour Lions" → "HAR"). */
const code = (name: string) => (name.replace(/[^\p{L}]/gu, "").slice(0, 3) || name.slice(0, 3)).toUpperCase();

const bannerFor = (h: Highlight | null): Omit<Banner, "id"> => {
  if (h?.kind === "goal") return { text: h.penalty ? "Penalty goal!" : "Goal!", sub: h.scorer, tone: "goal" };
  if (h?.kind === "save") return { text: "Saved!", sub: h.penalty ? "Penalty saved" : null, tone: "save" };
  return { text: h?.kind === "blocked" ? "Blocked!" : "So close!", sub: null, tone: "miss" };
};

/** From this window width on, the pre-match panel sits beside the teams (see `PreMatch`). */
const BESIDE = 768;

export default function Arena3D(props: ArenaProps) {
  const latest = useRef(props);
  useEffect(() => {
    latest.current = props;
  });
  // The line-ups are fixed for the match; a substitute takes over a position. Director and playback
  // live outside the 3D view, so a rebuilt view carries on (no goals acted out twice).
  const [director] = useState(() => new Director(props.homeSlots, props.awaySlots, props.homeNames, props.awayNames));
  const [playback] = useState(() => new Playback(director));
  const [sound] = useState(() => new MatchSound());
  const box = useRef<HTMLDivElement>(null);
  const show = useRef<Show | null>(null);

  const [status, setStatus] = useState<Status>({ at: "loading", part: 0 });
  /** Every rebuild (lost graphics, an error, "try again") counts up; after trouble the new view is lighter. */
  const [build, setBuild] = useState<{ n: number; atMost: Level }>({ n: 0, atMost: 3 });
  const troubles = useRef(0);
  const [muted, setMuted] = useState(false);
  const [banner, setBanner] = useState<Banner | null>(null);
  const [graphics, setGraphics] = useState<Graphics>({ shot: "broadcast", face: -1 });
  // The broadcast cut away (restart, replay, key moment): a TV-style wipe covers the change of shot.
  const [wipe, setWipe] = useState(0);

  // Browsers only allow audio after a user gesture: start on the first click/tap/key.
  useEffect(() => {
    const start = () => sound.start();
    window.addEventListener("pointerdown", start, { once: true });
    window.addEventListener("keydown", start, { once: true });
    return () => {
      window.removeEventListener("pointerdown", start);
      window.removeEventListener("keydown", start);
      sound.stop();
    };
  }, [sound]);

  // A substitution: the new player's name on the shirt, and another face.
  const lineUp = props.homeNames.join("|");
  useEffect(() => {
    lineUp.split("|").forEach((name, i) => {
      if (director.substitute(i, name, 12 + i)) show.current?.substituted(i);
    });
  }, [lineUp, director]);

  useEffect(() => {
    const host = box.current;
    if (!host) return;
    let wanted = true, raf = 0, last = performance.now(), bannerLeft = 0, cuts = director.cuts;
    let again: ReturnType<typeof setTimeout> | undefined;
    let shown: Graphics = { shot: "", face: -1 };
    const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    // A new canvas every time: one whose graphics were lost cannot be used again.
    const canvas = document.createElement("canvas");
    canvas.className = "absolute inset-0 block h-full w-full";
    canvas.setAttribute("role", "img");
    canvas.setAttribute("aria-label", "3D match view");
    host.prepend(canvas);

    /** Something went wrong: rebuild a lighter view; if it keeps happening, the viewer chooses (never a silent switch to 2D). */
    const trouble = (after: number) => {
      if (!wanted) return;
      wanted = false;
      cancelAnimationFrame(raf);
      canvas.remove(); // without its graphics it would turn white and hide the message
      if (++troubles.current >= 3) {
        troubles.current = 0;
        latest.current.onBusy(true); // the match waits for the answer
        setStatus({ at: "stopped", part: 0 });
        return;
      }
      setStatus({ at: "lost", part: 0 });
      again = setTimeout(() => setBuild((b) => ({ n: b.n + 1, atMost: Math.max(1, b.atMost - 1) as Level })), after);
    };
    canvas.addEventListener("webglcontextlost", (e) => {
      e.preventDefault();
      trouble(1200); // memory pressure or a sleeping computer: give it a moment
    });

    const frame = (now: number) => {
      raf = requestAnimationFrame(frame);
      // Up to half a second a picture: even at two pictures a second the match keeps its pace.
      const delta = Math.min(0.5, Math.max(0, now - last) / 1000), p = latest.current, view = show.current;
      last = now;
      try {
        playback.advance(delta, p, view !== null, {
          onStep: (dt) => view?.step(director.liningUp ? delta : dt),
          onSound: (cue) => sound.play(cue),
          onOutcome: (h) => {
            bannerLeft = h?.kind === "goal" ? 2.4 : 1.3;
            setBanner({ id: director.outcomes, ...bannerFor(h) });
          },
        });
        if (bannerLeft > 0 && (bannerLeft -= delta) <= 0) setBanner(null);
        if (director.cuts !== cuts) {
          cuts = director.cuts;
          setWipe((n) => n + 1);
        }
        if (view) {
          view.update(delta, playback.sceneDt, { aside: !p.started && window.innerWidth >= BESIDE ? 0.5 : 0, calm });
          view.draw(delta);
        }
        const face = view?.crew.face ?? -1;
        if (director.camera !== shown.shot || face !== shown.face) setGraphics((shown = { shot: director.camera, face }));
      } catch (e) {
        console.error("The 3D match view stopped; rebuilding it.", e);
        trouble(0);
      }
    };
    raf = requestAnimationFrame(frame);

    const size = new ResizeObserver(() => show.current?.resize(host.clientWidth, host.clientHeight));
    size.observe(host);

    loadSquad((part) => wanted && setStatus({ at: "loading", part: part * 0.8 }))
      .then(
        (squad) => {
          const { homeTeam, awayTeam, homeColor, awayColor } = latest.current;
          return Show.create(canvas, squad, director, { homeTeam, awayTeam, homeColor, awayColor, atMost: build.atMost }, () => wanted, (part) => wanted && setStatus({ at: "loading", part: 0.8 + part * 0.2 }));
        },
        (e) => {
          console.error("The player files could not be loaded.", e);
          if (wanted) setStatus({ at: "offline", part: 0 });
          return null;
        },
      )
      .then((s) => {
        if (!s) return;
        if (!wanted) return s.dispose();
        show.current = s;
        s.resize(host.clientWidth, host.clientHeight);
        setStatus({ at: "live", part: 1 });
      })
      .catch((e) => {
        console.error("The 3D match view could not start.", e);
        trouble(300);
      });

    return () => {
      wanted = false;
      cancelAnimationFrame(raf);
      clearTimeout(again);
      size.disconnect();
      show.current?.dispose();
      show.current = null;
      canvas.remove();
    };
  }, [build, director, playback, sound]);

  const retry = () => {
    setStatus({ at: "loading", part: 0 });
    setBuild((b) => ({ ...b, n: b.n + 1 }));
  };

  const face = graphics.face >= 0 ? director.agents[graphics.face] : null;
  const colour = (s: Side) => (s === "home" ? props.homeColor : props.awayColor);
  const live = status.at === "live";

  return (
    <div
      className={cn(
        "relative w-full overflow-hidden bg-[radial-gradient(ellipse_at_50%_120%,#14532d_0%,#0b1a33_55%,#050912_100%)]",
        // Upright phones get a tall picture (bigger players, room for the buttons); it always fits the window.
        "sm:aspect-video in-[:fullscreen]:aspect-auto in-[:fullscreen]:h-dvh in-[:fullscreen]:max-h-none",
        props.started ? "aspect-[4/5] max-h-[calc(100dvh-6.5rem)]" : "aspect-square max-h-[calc(100dvh-9.5rem)]",
      )}
    >
      <div ref={box} className="absolute inset-0" />

      {/* Before the first picture */}
      {!live && (
        <div className={cn("absolute inset-0 flex flex-col items-center justify-end gap-2 p-4 pb-6 text-center text-sm font-semibold text-white/85", !props.started && "md:right-1/2")} role="status">
          {status.at === "offline" || status.at === "stopped" ? (
            <>
              <p>{status.at === "offline" ? "The players didn’t arrive — check your connection." : "The 3D view stopped on this device."}</p>
              <div className="flex gap-2">
                <button type="button" onClick={retry} className="rounded-lg bg-white px-3 py-1.5 text-slate-900 hover:bg-white/90">Try again</button>
                <button type="button" onClick={() => props.onFail?.()} className="rounded-lg bg-white/15 px-3 py-1.5 hover:bg-white/25">Classic view</button>
              </div>
            </>
          ) : (
            <>
              <p>{status.at === "lost" ? "Reloading the 3D view…" : status.part < 0.8 ? "The teams are on their way…" : "The stadium is filling up…"}</p>
              <span className="h-1 w-40 overflow-hidden rounded-full bg-white/15" aria-hidden>
                <span className="block h-full rounded-full bg-gold transition-[width] duration-300" style={{ width: `${Math.round(status.part * 100)}%` }} />
              </span>
            </>
          )}
        </div>
      )}

      {/* TV score graphic */}
      {props.started && (
        <div className={cn("pointer-events-none absolute left-2 top-2 flex items-stretch overflow-hidden rounded-md text-[11px] font-bold uppercase text-white shadow-lg sm:left-3 sm:top-3 sm:text-sm", props.focus && "@max-4xl:hidden")} aria-hidden>
          <span className="flex items-center gap-1.5 bg-slate-950/85 px-2 py-1">
            <i className="h-3 w-1 rounded-sm" style={{ background: props.homeColor }} />
            {code(props.homeTeam)}
          </span>
          <span key={`${props.score.home}-${props.score.away}`} className="bg-white px-2 py-1 tabular-nums text-slate-900 motion-safe:animate-in motion-safe:fade-in">
            {props.score.home}–{props.score.away}
          </span>
          <span className="flex items-center gap-1.5 bg-slate-950/85 px-2 py-1">
            {code(props.awayTeam)}
            <i className="h-3 w-1 rounded-sm" style={{ background: props.awayColor }} />
          </span>
          <span className="bg-emerald-600/90 px-2 py-1 tabular-nums">{props.clock}&apos;</span>
        </div>
      )}

      {/* The teams line up: who is in the picture */}
      {live && !props.started && face && (
        <div key={graphics.face} className="pointer-events-none absolute bottom-3 left-3 flex items-stretch overflow-hidden rounded-md text-white shadow-lg motion-safe:animate-in motion-safe:fade-in motion-safe:slide-in-from-left-4 sm:bottom-5 sm:left-5" aria-hidden>
          <span className="flex min-w-9 items-center justify-center px-2 text-lg font-black tabular-nums sm:text-2xl" style={{ background: colour(face.side) }}>{face.number}</span>
          <span className="bg-slate-950/85 px-3 py-1.5">
            <b className="block text-sm font-extrabold uppercase leading-tight sm:text-lg">{face.name}</b>
            <span className="block text-[10px] font-medium text-white/70 sm:text-xs">{face.side === "home" ? props.homeTeam : props.awayTeam}</span>
          </span>
        </div>
      )}

      {/* Kick-off */}
      {live && props.started && graphics.shot === "kickoff" && (
        <div className="pointer-events-none absolute inset-x-0 bottom-[9%] flex justify-center px-3 motion-safe:animate-in motion-safe:fade-in motion-safe:slide-in-from-bottom-4 motion-safe:duration-500" aria-hidden>
          <div className="flex max-w-full items-stretch overflow-hidden rounded-lg text-xs font-extrabold uppercase text-white shadow-2xl sm:text-lg">
            <span className="flex min-w-0 items-center border-l-4 bg-slate-950/90 px-3 py-2 sm:px-5" style={{ borderColor: props.homeColor }}><span className="truncate">{props.homeTeam}</span></span>
            <span className="flex shrink-0 items-center bg-gold px-3 italic text-slate-950 sm:px-5">Kick-off</span>
            <span className="flex min-w-0 items-center border-r-4 bg-slate-950/90 px-3 py-2 sm:px-5" style={{ borderColor: props.awayColor }}><span className="truncate">{props.awayTeam}</span></span>
          </div>
        </div>
      )}

      {wipe > 0 && (
        <div key={wipe} className="fl-wipe pointer-events-none absolute inset-0 flex items-center justify-center" aria-hidden>
          <span className="rounded-md bg-slate-950/80 px-4 py-1.5 text-sm font-black uppercase italic tracking-[0.3em] text-gold sm:text-lg">Football Legends</span>
        </div>
      )}
      <style>{`
        .fl-wipe { background: linear-gradient(100deg, #0b1a33 0%, #14532d 55%, #facc15 56%, #0b1a33 58%); animation: fl-wipe 0.55s ease-in forwards; }
        @keyframes fl-wipe { 0% { clip-path: inset(0 0 0 0); } 35% { clip-path: inset(0 0 0 0); } 100% { clip-path: inset(0 0 0 100%); } }
        @media (prefers-reduced-motion: reduce) { .fl-wipe { animation: fl-wipe-fade 0.4s ease-in forwards; } @keyframes fl-wipe-fade { from { opacity: 1; } to { opacity: 0; } } }
      `}</style>
      {graphics.shot === "replay" && (
        <div className="pointer-events-none absolute right-24 top-2 rounded-md bg-red-600/90 px-2.5 py-1 text-[11px] font-black uppercase italic tracking-widest text-white shadow-lg motion-safe:animate-pulse sm:top-3 sm:text-sm">
          Replay
        </div>
      )}

      {/* A goal is announced at the bottom, from the first moment to the last: above it is the scorer's face. */}
      {banner && (
        <div className={cn("pointer-events-none absolute inset-x-0 flex flex-col items-center gap-2", banner.tone === "goal" ? "bottom-[6%]" : "top-[28%]")}>
          <span
            key={banner.id}
            className={
              banner.tone === "goal"
                ? "rounded-2xl bg-gradient-to-b from-yellow-300 to-amber-500 px-8 py-2 text-5xl font-black uppercase italic tracking-wider text-slate-900 shadow-[0_0_40px_rgba(250,204,21,0.7)] motion-safe:animate-in motion-safe:zoom-in-50 sm:text-7xl"
                : "rounded-xl bg-black/65 px-6 py-1.5 text-2xl font-black uppercase italic tracking-widest text-white motion-safe:animate-in motion-safe:zoom-in-75 sm:text-4xl"
            }
          >
            {banner.text}
          </span>
          {banner.sub && (
            <span key={`s${banner.id}`} className="rounded-lg bg-slate-950/80 px-4 py-1 text-sm font-bold text-white motion-safe:animate-in motion-safe:slide-in-from-bottom-2 motion-safe:fade-in sm:text-lg">
              {banner.sub}
            </span>
          )}
        </div>
      )}

      <button
        type="button"
        onClick={() => {
          sound.start();
          sound.setMuted(!muted);
          setMuted(!muted);
        }}
        className="absolute right-2 top-2 z-10 rounded-full bg-black/60 p-2 text-white hover:bg-black/75"
        aria-label={muted ? "Turn sound on" : "Mute sound"}
      >
        {muted ? <VolumeX className="size-4" /> : <Volume2 className="size-4" />}
      </button>
    </div>
  );
}
