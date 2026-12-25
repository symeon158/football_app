"use client";

import { Maximize, Minimize, Pause, Play, RotateCcw } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState, type ReactNode } from "react";

import { Banner, FaceGraphic, KickoffGraphic, MuteButton, ReplaySign, ScoreGraphic, useSound, Waiting, Wipe, type Headline, type Teams } from "@/components/match/arena/graphics";
import { prefersCalm, useShow } from "@/components/match/arena/use-show";
import { useFullScreen } from "@/components/match/full-screen";
import { SERIES_COLORS } from "@/components/players/series-colors";
import { Button, buttonVariants } from "@/components/ui/button";
import { TICK } from "@/lib/play/ball";
import { Game, PACE, type Goal, type Stats } from "@/lib/play/game";
import type { Level, PlayTeam } from "@/lib/play/team";
import { cn } from "@/lib/utils";

import { Devices, type Device } from "./devices";
import { Bottom, ButtonHints, drawGauges, Help, hintFor, labelsFor, TouchPad, type Situation } from "./hud";

export type PlayArenaProps = {
  home: PlayTeam;
  /** The same opponent, made for each level. */
  away: Record<Level, PlayTeam>;
  seed: number;
  /** Real minutes a match takes; the user can choose another length before kick-off. */
  minutes: number;
};

const LEVELS: { value: Level; label: string; hint: string }[] = [
  { value: "easy", label: "Easy", hint: "Learn the controls" },
  { value: "normal", label: "Normal", hint: "A fair match" },
  { value: "hard", label: "Hard", hint: "They punish mistakes" },
];
const LENGTHS = [3, 6, 10];
/** From this window width on, the panel before the match sits beside the teams. */
const BESIDE = 768;

/** What the page shows besides the picture. It changes a few times a minute, not with every picture. */
type Scene = {
  state: Game["state"];
  minute: number;
  home: number;
  away: number;
  camera: string;
  face: number;
  me: number;
  steering: boolean;
} & Situation;

const look = (g: Game, face: number): Scene => {
  const r = g.restart, me = g.bodies[g.me], held = g.ball.held && g.ball.owner === g.me;
  return {
    state: g.state, minute: g.minute, home: g.score.home, away: g.score.away, camera: g.camera, face, me: g.me,
    steering: g.pointer !== null,
    attacking: g.attacking, held: held && !r,
    close: Math.sqrt((52.5 - me.a.pos.x) ** 2 + me.a.pos.z ** 2) < 32,
    restart: r && (r.side === "home" || r.kind === "penalty") ? r.kind : null,
    against: r?.side === "away",
  };
};
const same = (a: Scene, b: Scene) => (Object.keys(a) as (keyof Scene)[]).every((k) => a[k] === b[k]);

export default function PlayArena({ home, away, seed, minutes }: PlayArenaProps) {
  const [level, setLevel] = useState<Level>("easy");
  const [length, setLength] = useState(minutes);
  const options = (l: Level, m: number) => ({ level: l, away: away[l], half: m * 30 * PACE });
  // The match lives outside the picture: a rebuilt 3D view carries on where it was.
  const [game] = useState(() => new Game({ home, seed, ...options("easy", minutes) }));
  const [devices] = useState(() => new Devices(window.matchMedia("(pointer: coarse)").matches ? "touch" : "keys"));
  const [device, setDevice] = useState<Device>(devices.device);
  const [paused, setPaused] = useState(false);
  const [scene, setScene] = useState(() => look(game, -1));
  const [news, setNews] = useState<Headline | null>(null);
  const [wipe, setWipe] = useState(0);
  const sound = useSound();
  const stage = useRef<HTMLElement>(null);
  const seen = useRef({ scene, left: 0, goal: false, rest: 0, cuts: game.cuts, news: game.news.id });
  const stamina = useRef<HTMLElement>(null), power = useRef<HTMLDivElement>(null), map = useRef<HTMLCanvasElement>(null);

  const teams: Teams = { homeTeam: home.name, awayTeam: away.normal.name, homeColor: SERIES_COLORS[0], awayColor: SERIES_COLORS[1] };
  const before = scene.state === "line-up", over = scene.state === "over", half = scene.state === "half";
  const panel = before || paused || half || over;
  /** On phones and tablets nothing but the match is on the screen while it is played: no menus under the thumbs. */
  const [handheld] = useState(device === "touch");
  const alone = !before && (handheld || device === "touch");

  const { box, status, retry } = useShow(
    game,
    teams,
    (delta, view) => {
      const was = seen.current;
      devices.poll();
      const run = view !== null && !paused;
      let passed = 0;
      if (run && game.state !== "line-up") {
        // Fixed steps, whatever the screen does; the picture shows the moment in between.
        passed = Math.min(delta, 0.25) * PACE;
        was.rest += passed;
        const steps = Math.floor(was.rest / TICK);
        was.rest -= steps * TICK;
        for (let i = 0; i < steps; i++) {
          game.step(devices.read());
          view.step((passed / steps) * game.timeScale);
        }
        if (steps === 0) view.step(passed * game.timeScale);
        game.blend(was.rest / TICK);
        for (const cue of game.takeCues()) sound.play(cue);
      } else if (run) view.step(delta);
      if (view) {
        view.update(delta, passed, { aside: game.state === "line-up" && window.innerWidth >= BESIDE ? 0.5 : 0, calm: prefersCalm() });
        view.draw(delta);
      }
      drawGauges(game, { stamina, power, map }, { home: teams.homeColor, away: teams.awayColor });

      if (game.cuts !== was.cuts) {
        was.cuts = game.cuts;
        setWipe((n) => n + 1);
      }
      if (game.news.id !== was.news) {
        const { id, text, sub, tone } = game.news;
        was.news = id;
        was.left = tone === "goal" ? 2.6 : 1.4;
        was.goal = tone === "goal";
        setNews({ id, text, sub, goal: tone === "goal" });
      } else if (was.left > 0) {
        was.left = was.goal && game.state === "restart" ? 0 : was.left - delta; // (the celebration was skipped)
        if (was.left <= 0) setNews(null);
      }
      const now = look(game, view?.crew.face ?? -1);
      if (!same(now, was.scene)) setScene((was.scene = now));
    },
    () => setPaused(true),
  );

  const go = () => {
    if (game.state === "line-up") {
      game.again({ seed, ...options(level, length) });
      game.start();
      stage.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
    } else if (game.state === "half") game.secondHalf();
    setPaused(false);
  };
  const again = () => {
    game.again({ seed: (seed + game.tick) >>> 0, ...options(level, length) });
    setPaused(false);
  };

  // Keys, controllers and thumbs steer while the ball is in play; an open panel gives them back to the page.
  useEffect(() => {
    devices.serve(!panel, {
      pause: () => (paused ? go() : panel || setPaused(true)),
      confirm: () => (over ? again() : go()),
    });
  });
  useEffect(() => devices.listen(setDevice), [devices]);
  // Another tab, or a phone call: the match waits.
  useEffect(() => {
    const hide = () => document.hidden && game.state !== "line-up" && game.state !== "over" && setPaused(true);
    document.addEventListener("visibilitychange", hide);
    return () => document.removeEventListener("visibilitychange", hide);
  }, [game]);

  const full = useFullScreen(stage);
  const live = status.at === "live";
  const labels = labelsFor(scene), hint = hintFor(scene);
  const face = scene.face >= 0 ? game.agents[scene.face] : null;
  const me = game.agents[scene.me];

  return (
    <section
      ref={stage}
      aria-label="Match"
      data-state={paused ? "paused" : scene.state}
      data-minute={scene.minute}
      className={cn("@container overflow-hidden bg-slate-950", alone ? "fixed inset-0 z-50 flex flex-col" : "relative scroll-mt-20 rounded-2xl border [&:fullscreen]:rounded-none [&:fullscreen]:border-0")}
    >
      <div
        className={cn(
          "relative w-full overflow-hidden bg-[radial-gradient(ellipse_at_50%_120%,#14532d_0%,#0b1a33_55%,#050912_100%)]",
          alone
            ? "min-h-0 flex-1"
            : ["sm:aspect-video sm:max-h-[calc(100dvh-6.5rem)] in-[:fullscreen]:aspect-auto! in-[:fullscreen]:h-dvh! in-[:fullscreen]:max-h-none!", before ? "aspect-square max-h-[calc(100dvh-9.5rem)]" : "aspect-[4/5] max-h-[calc(100dvh-6.5rem)]"],
        )}
      >
        <div ref={box} className="absolute inset-0" />
        <Waiting status={status} onRetry={retry} className={cn(before && "md:right-1/2")} />

        {live && !before && <ScoreGraphic teams={teams} score={scene} clock={`${scene.minute}'`} />}
        {live && before && <FaceGraphic face={face} teams={teams} />}
        {live && scene.camera === "kickoff" && <KickoffGraphic teams={teams} />}
        <Wipe n={wipe} />
        {scene.camera === "replay" && <ReplaySign />}

        {live && !panel && scene.camera !== "kickoff" && (
          <>
            {scene.steering && <Bottom stamina={stamina} power={power} map={map} who={me} touch={device === "touch"} />}
            {hint && <p className="pointer-events-none absolute inset-x-0 top-[14%] mx-auto w-fit max-w-[90%] rounded-md bg-slate-950/75 px-3 py-1 text-center text-xs font-bold text-white sm:text-sm">{hint}</p>}
            {device !== "touch" && scene.steering && <ButtonHints labels={labels} />}
            {(scene.state === "goal" || scene.state === "replay") && <p className="pointer-events-none absolute bottom-3 left-3 rounded bg-slate-950/60 px-2 py-0.5 text-xs font-bold text-white">A: skip</p>}
          </>
        )}
        <Banner news={panel ? null : news} />

        <div className="absolute right-2 top-2 z-10 flex gap-2">
          {!panel && (
            <button type="button" onClick={() => setPaused(true)} aria-label="Pause" className="rounded-full bg-black/60 p-2 text-white hover:bg-black/75"><Pause className="size-4" /></button>
          )}
          {full.can && (
            <button type="button" onClick={full.toggle} aria-label={full.full ? "Exit full screen" : "Full screen"} className="rounded-full bg-black/60 p-2 text-white hover:bg-black/75">
              {full.full ? <Minimize className="size-4" /> : <Maximize className="size-4" />}
            </button>
          )}
          <MuteButton muted={sound.muted} onToggle={sound.toggle} />
        </div>
      </div>

      {live && !before && device === "touch" && <TouchPad devices={devices} labels={labels} />}

      {before && (
        <div className="p-3 md:absolute md:inset-y-0 md:right-0 md:flex md:w-1/2 md:items-center md:justify-center md:bg-gradient-to-l md:from-black/60 md:to-transparent md:p-4 lg:p-6">
          <div role="dialog" aria-labelledby="before-h" className="flex w-full flex-col gap-3 rounded-2xl border border-white/15 bg-slate-950/90 p-4 text-sm text-white shadow-2xl md:max-h-full md:max-w-lg md:overflow-y-auto lg:p-5">
            <div>
              <p className="text-xs font-semibold uppercase tracking-[0.2em] text-gold">You play</p>
              <h2 id="before-h" className="text-xl font-bold">{home.name} vs {away.normal.name}</h2>
            </div>
            <Choice name="level" legend="Level" value={level} onChange={(v) => setLevel(v as Level)} options={LEVELS} />
            <Choice name="length" legend="Length" value={String(length)} onChange={(v) => setLength(Number(v))} options={[...new Set([...LENGTHS, minutes])].sort((a, b) => a - b).map((m) => ({ value: String(m), label: `${m} min` }))} />
            <Help device={device} />
            <Button className="w-full shrink-0 gap-2" disabled={!live} onClick={go}><Play className="size-4" /> {live ? "Kick off" : "Getting ready…"}</Button>
          </div>
        </div>
      )}

      {!before && (paused || half || over) && (
        <div className="absolute inset-0 z-20 flex overflow-y-auto bg-black/60 p-3">
          <div role="dialog" aria-labelledby="panel-h" className="m-auto w-full max-w-md space-y-3 rounded-2xl border border-white/15 bg-slate-950/95 p-4 text-white shadow-2xl motion-safe:animate-in motion-safe:zoom-in-95 sm:p-5">
            <div className="text-center">
              <h2 id="panel-h" className="text-xs font-semibold uppercase tracking-[0.2em] text-gold">{paused ? "Paused" : half ? "Half-time" : "Full time"}</h2>
              <p className="mt-1 flex items-center justify-center gap-3 text-sm font-bold sm:text-base">
                <span className="min-w-0 flex-1 truncate text-right">{home.name}</span>
                <span className="text-4xl font-black tabular-nums">{scene.home}–{scene.away}</span>
                <span className="min-w-0 flex-1 truncate text-left">{away.normal.name}</span>
              </p>
              {over && <p className="mt-1 text-lg font-black uppercase italic text-gold">{scene.home > scene.away ? "You win!" : scene.home < scene.away ? "You lose" : "A draw"}</p>}
            </div>
            {game.goals.length > 0 && (
              <div className="grid grid-cols-2 gap-4 text-sm">
                <Scorers goals={game.goals.filter((x) => x.side === "home")} />
                <Scorers goals={game.goals.filter((x) => x.side === "away")} right />
              </div>
            )}
            {paused ? <Help device={device} /> : <Numbers home={game.stats.home} away={game.stats.away} />}
            <div className="flex flex-wrap gap-2">
              {over ? (
                <Button autoFocus className="flex-1 gap-2" onClick={again}><RotateCcw className="size-4" /> Play again</Button>
              ) : (
                <Button autoFocus className="flex-1 gap-2" onClick={go}><Play className="size-4" /> {half && !paused ? "Second half" : "Go on"}</Button>
              )}
              <Link href="/matches" className={cn(buttonVariants({ variant: "outline" }), "flex-1")}>{over ? "Match Centre" : "Leave the match"}</Link>
            </div>
          </div>
        </div>
      )}
      <p className="sr-only" aria-live="polite">{before ? "" : `${home.name} ${scene.home}, ${away.normal.name} ${scene.away}`}</p>
    </section>
  );
}

function Choice({ name, legend, value, onChange, options }: { name: string; legend: string; value: string; onChange: (v: string) => void; options: { value: string; label: string; hint?: string }[] }) {
  return (
    <fieldset>
      <legend className="mb-1 text-xs font-semibold text-gold">{legend}</legend>
      <div className="flex gap-2">
        {options.map((o) => (
          <label key={o.value} className="flex flex-1 cursor-pointer flex-col rounded-lg border border-white/20 px-2.5 py-1.5 transition has-[:checked]:border-gold has-[:checked]:bg-gold/15 has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring">
            <input type="radio" name={name} value={o.value} checked={value === o.value} onChange={() => onChange(o.value)} className="sr-only" />
            <span className="font-semibold">{o.label}</span>
            {o.hint && <span className="text-[11px] leading-tight text-white/70">{o.hint}</span>}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

/** Who scored for one side, and when. */
function Scorers({ goals, right }: { goals: Goal[]; right?: boolean }) {
  const names = new Map<string, string[]>();
  for (const g of goals) {
    const who = g.own ? `${g.name} (own goal)` : g.name;
    names.set(who, [...(names.get(who) ?? []), `${g.minute}'${g.penalty ? " pen." : ""}`]);
  }
  return (
    <ul className={cn("min-w-0 space-y-0.5", right && "text-right")}>
      {[...names].map(([who, when]) => (
        <li key={who}>{who} <span className="tabular-nums text-white/60">{when.join(", ")}</span></li>
      ))}
    </ul>
  );
}

/** The match in numbers. */
function Numbers({ home, away }: { home: Stats; away: Stats }): ReactNode {
  const total = home.ball + away.ball || 1, share = Math.round((home.ball / total) * 100);
  const rate = (s: Stats) => (s.passes ? `${s.found}/${s.passes}` : "0");
  const rows: [string, string | number, string | number][] = [
    ["Ball possession", `${share}%`, `${100 - share}%`],
    ["Shots (on target)", `${home.shots} (${home.onTarget})`, `${away.shots} (${away.onTarget})`],
    ["Passes that arrived", rate(home), rate(away)],
    ["Balls won", home.tackles, away.tackles],
    ["Saves", home.saves, away.saves],
    ["Corners", home.corners, away.corners],
    ["Fouls", home.fouls, away.fouls],
  ];
  return (
    <table className="w-full text-sm">
      <tbody>
        {rows.map(([name, a, b]) => (
          <tr key={name} className="border-t border-white/10">
            <td className="w-24 py-0.5 text-right font-semibold tabular-nums">{a}</td>
            <th scope="row" className="py-0.5 text-center text-xs font-normal text-white/70">{name}</th>
            <td className="w-24 py-0.5 font-semibold tabular-nums">{b}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
