"use client";

import { Volume1, Volume2, VolumeX } from "lucide-react";
import { useEffect, useState } from "react";

import type { Ground } from "@/lib/match3d/ground";
import type { Agent, SoundCue } from "@/lib/match3d/director";
import { keepSoundMode, keptSoundMode, MatchSound, SOUND_MODES, type SoundMode } from "@/lib/match3d/sound";
import { cn } from "@/lib/utils";

import type { ShowStatus } from "./use-show";

/** The TV graphics over the 3D picture, shared by the matches that are shown and the ones played by hand. */

/** Three-letter team code for the score graphic ("Harbour Lions" → "HAR"). */
const code = (name: string) => (name.replace(/[^\p{L}]/gu, "").slice(0, 3) || name.slice(0, 3)).toUpperCase();

export type Teams = { homeTeam: string; awayTeam: string; homeColor: string; awayColor: string };

/** Before the first picture, or when there is none. */
export function Waiting({ status, onRetry, onFail, className }: { status: ShowStatus; onRetry: () => void; onFail?: { label: string; go: () => void }; className?: string }) {
  if (status.at === "live") return null;
  return (
    <div className={cn("absolute inset-0 flex flex-col items-center justify-end gap-2 p-4 pb-6 text-center text-sm font-semibold text-white/85", className)} role="status">
      {status.at === "offline" || status.at === "stopped" ? (
        <>
          <p>{status.at === "offline" ? "The players didn’t arrive — check your connection." : "The 3D view stopped on this device."}</p>
          <div className="flex gap-2">
            <button type="button" onClick={onRetry} className="rounded-lg bg-white px-3 py-1.5 text-slate-900 hover:bg-white/90">Try again</button>
            {onFail && <button type="button" onClick={onFail.go} className="rounded-lg bg-white/15 px-3 py-1.5 hover:bg-white/25">{onFail.label}</button>}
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
  );
}

/** Teams, score and clock in the corner. */
/** One red mark for every man a side is short. */
function Reds({ n = 0 }: { n?: number }) {
  return Array.from({ length: n }, (_, i) => <i key={i} className="h-3 w-1.5 rounded-[1px] bg-red-600" />);
}

export function ScoreGraphic({ teams, score, clock, className }: { teams: Teams; score: { home: number; away: number; homeReds?: number; awayReds?: number }; clock: string; className?: string }) {
  return (
    <div className={cn("pointer-events-none absolute left-2 top-2 flex items-stretch overflow-hidden rounded-md text-[11px] font-bold uppercase text-white shadow-lg sm:left-3 sm:top-3 sm:text-sm", className)} aria-hidden>
      <span className="flex items-center gap-1.5 bg-slate-950/85 px-2 py-1">
        <i className="h-3 w-1 rounded-sm" style={{ background: teams.homeColor }} />
        {code(teams.homeTeam)}
        <Reds n={score.homeReds} />
      </span>
      <span key={`${score.home}-${score.away}`} className="bg-white px-2 py-1 tabular-nums text-slate-900 motion-safe:animate-in motion-safe:fade-in">
        {score.home}–{score.away}
      </span>
      <span className="flex items-center gap-1.5 bg-slate-950/85 px-2 py-1">
        <Reds n={score.awayReds} />
        {code(teams.awayTeam)}
        <i className="h-3 w-1 rounded-sm" style={{ background: teams.awayColor }} />
      </span>
      <span className="bg-emerald-600/90 px-2 py-1 tabular-nums">{clock}</span>
    </div>
  );
}

/** The teams line up: who is in the picture. */
export function FaceGraphic({ face, teams }: { face: Agent | null; teams: Teams }) {
  if (!face) return null;
  const home = face.side === "home";
  return (
    <div key={`${face.side}${face.index}`} className="pointer-events-none absolute bottom-3 left-3 flex items-stretch overflow-hidden rounded-md text-white shadow-lg motion-safe:animate-in motion-safe:fade-in motion-safe:slide-in-from-left-4 sm:bottom-5 sm:left-5" aria-hidden>
      <span className="flex min-w-9 items-center justify-center px-2 text-lg font-black tabular-nums sm:text-2xl" style={{ background: home ? teams.homeColor : teams.awayColor }}>{face.number}</span>
      <span className="bg-slate-950/85 px-3 py-1.5">
        <b className="block text-sm font-extrabold uppercase leading-tight sm:text-lg">{face.name}</b>
        <span className="block text-[10px] font-medium text-white/70 sm:text-xs">{home ? teams.homeTeam : teams.awayTeam}</span>
      </span>
    </div>
  );
}

/** At kick-off: who plays, and where. */
export function KickoffGraphic({ teams, ground }: { teams: Teams; ground?: Ground }) {
  return (
    <div className="pointer-events-none absolute inset-x-0 bottom-[9%] flex flex-col items-center gap-1 px-3 motion-safe:animate-in motion-safe:fade-in motion-safe:slide-in-from-bottom-4 motion-safe:duration-500" aria-hidden>
      <div className="flex max-w-full items-stretch overflow-hidden rounded-lg text-xs font-extrabold uppercase text-white shadow-2xl sm:text-lg">
        <span className="flex min-w-0 items-center border-l-4 bg-slate-950/90 px-3 py-2 sm:px-5" style={{ borderColor: teams.homeColor }}><span className="truncate">{teams.homeTeam}</span></span>
        <span className="flex shrink-0 items-center bg-gold px-3 italic text-slate-950 sm:px-5">Kick-off</span>
        <span className="flex min-w-0 items-center border-r-4 bg-slate-950/90 px-3 py-2 sm:px-5" style={{ borderColor: teams.awayColor }}><span className="truncate">{teams.awayTeam}</span></span>
      </div>
      {ground?.name && <span className="max-w-full truncate rounded bg-slate-950/80 px-3 py-0.5 text-[11px] font-semibold text-white/90 sm:text-sm">{ground.name}{ground.area ? ` · ${ground.area}` : ""}</span>}
    </div>
  );
}

/** The broadcast cut away (restart, replay, key moment): a TV-style wipe covers the change of shot. `n`: how many so far. */
export function Wipe({ n }: { n: number }) {
  return (
    <>
      {n > 0 && (
        <div key={n} className="fl-wipe pointer-events-none absolute inset-0 flex items-center justify-center" aria-hidden>
          <span className="rounded-md bg-slate-950/80 px-4 py-1.5 text-sm font-black uppercase italic tracking-[0.3em] text-gold sm:text-lg">Football Legends</span>
        </div>
      )}
      <style>{`
        .fl-wipe { background: linear-gradient(100deg, #0b1a33 0%, #14532d 55%, #facc15 56%, #0b1a33 58%); animation: fl-wipe 0.55s ease-in forwards; }
        @keyframes fl-wipe { 0% { clip-path: inset(0 0 0 0); } 35% { clip-path: inset(0 0 0 0); } 100% { clip-path: inset(0 0 0 100%); } }
        @media (prefers-reduced-motion: reduce) { .fl-wipe { animation: fl-wipe-fade 0.4s ease-in forwards; } @keyframes fl-wipe-fade { from { opacity: 1; } to { opacity: 0; } } }
      `}</style>
    </>
  );
}

export function ReplaySign() {
  return (
    <div className="pointer-events-none absolute right-2 top-12 rounded-md bg-red-600/90 px-2.5 py-1 text-[11px] font-black uppercase italic tracking-widest text-white shadow-lg motion-safe:animate-pulse sm:text-sm">
      Replay
    </div>
  );
}

export type Headline = { id: number; text: string; sub: string | null; goal: boolean; card?: "yellow" | "red" };

/** A little card. */
export function CardSign({ card, className }: { card: "yellow" | "red"; className?: string }) {
  return <i className={cn("inline-block h-[1.1em] w-[0.75em] shrink-0 rounded-[0.12em]", card === "red" ? "bg-red-600" : "bg-yellow-400", className)} />;
}

/** What has just happened. A goal is announced at the bottom, from the first moment to the last: above it is the scorer's face. */
export function Banner({ news }: { news: Headline | null }) {
  if (!news) return null;
  return (
    <div className={cn("pointer-events-none absolute inset-x-0 flex flex-col items-center gap-2", news.goal || news.card ? "bottom-[6%]" : "top-[28%]")}>
      <span
        key={news.id}
        className={
          news.goal
            ? "rounded-2xl bg-gradient-to-b from-yellow-300 to-amber-500 px-8 py-2 text-5xl font-black uppercase italic tracking-wider text-slate-900 shadow-[0_0_40px_rgba(250,204,21,0.7)] motion-safe:animate-in motion-safe:zoom-in-50 sm:text-7xl"
            : "rounded-xl bg-black/65 px-6 py-1.5 text-2xl font-black uppercase italic tracking-widest text-white motion-safe:animate-in motion-safe:zoom-in-75 sm:text-4xl"
        }
      >
        {news.card && <CardSign card={news.card} className="mr-3 translate-y-[0.15em]" />}
        {news.text}
      </span>
      {news.sub && (
        <span key={`s${news.id}`} className="rounded-lg bg-slate-950/80 px-4 py-1 text-sm font-bold text-white motion-safe:animate-in motion-safe:slide-in-from-bottom-2 motion-safe:fade-in sm:text-lg">
          {news.sub}
        </span>
      )}
    </div>
  );
}

/**
 * Whistle, kicks and crowd. Browsers only allow audio after a user gesture: it starts on the first
 * click, tap or key. `talking`: friends can hear each other, so the match is quieter.
 */
export function useSound(talking = false) {
  // (Every match begins in the browser, after a click: there is no page from the server to agree with.)
  const [mode, setMode] = useState<SoundMode>(keptSoundMode);
  const [sound] = useState(() => new MatchSound(mode));
  useEffect(() => sound.setTalking(talking), [sound, talking]);
  useEffect(() => {
    // (Not only once: an iPhone wants the finger to come up again, and takes the sound away during a call.)
    const start = () => sound.start(), gestures = ["pointerdown", "click", "keydown"] as const;
    for (const g of gestures) window.addEventListener(g, start);
    return () => {
      for (const g of gestures) window.removeEventListener(g, start);
      sound.stop();
    };
  }, [sound]);
  const next = () => {
    const m = SOUND_MODES[(SOUND_MODES.indexOf(mode) + 1) % SOUND_MODES.length];
    sound.setMode(m);
    keepSoundMode(m);
    setMode(m);
  };
  return { play: (cue: SoundCue) => sound.play(cue), mode, next };
}

const SOUND = {
  all: { Icon: Volume2, label: "Sound: everything", next: "Without the crowd" },
  calm: { Icon: Volume1, label: "Sound: without the crowd", next: "Sound off" },
  off: { Icon: VolumeX, label: "Sound: off", next: "Sound on" },
} as const;

/** One tap after the other: everything, without the crowd, off. */
export function SoundButton({ sound: { mode, next }, className }: { sound: Pick<ReturnType<typeof useSound>, "mode" | "next">; className?: string }) {
  const { Icon, label, next: then } = SOUND[mode], [said, setSaid] = useState(0);
  useEffect(() => {
    if (!said) return;
    const t = setTimeout(() => setSaid(0), 1600);
    return () => clearTimeout(t);
  }, [said]);
  return (
    <span className={cn("relative", className)}>
      <button type="button" onClick={() => { next(); setSaid((n) => n + 1); }} className="block rounded-full bg-black/60 p-2 text-white hover:bg-black/75" aria-label={`${label}. Tap: ${then.toLowerCase()}`} title={`${label} (tap: ${then.toLowerCase()})`}>
        <Icon className="size-4" />
      </button>
      {said > 0 && <span role="status" className="pointer-events-none absolute right-0 top-full z-10 mt-1 whitespace-nowrap rounded-lg bg-black/75 px-2 py-1 text-xs font-semibold text-white">{label}</span>}
    </span>
  );
}
