"use client";

import { LogOut, Maximize, Minimize, RotateCcw } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";

import { Banner, FaceGraphic, KickoffGraphic, MuteButton, ReplaySign, ScoreGraphic, useSound, Waiting, Wipe, type Headline, type Teams } from "@/components/match/arena/graphics";
import { prefersCalm, useShow } from "@/components/match/arena/use-show";
import { useFullScreen } from "@/components/match/full-screen";
import { SERIES_COLORS } from "@/components/players/series-colors";
import { Devices, type Device } from "@/components/play/devices";
import { Bottom, ButtonHints, drawGauges, hintFor, labelsFor, TouchPad } from "@/components/play/hud";
import { ACTIONS, Numbers, PANEL, Scorers } from "@/components/play/report";
import { look, same } from "@/components/play/scene";
import { Button, buttonVariants } from "@/components/ui/button";
import { fingerprint, type LiveState } from "@/lib/live/lockstep";
import type { Room, RoomState } from "@/lib/live/room";
import { TICK } from "@/lib/play/ball";
import { Game, PACE } from "@/lib/play/game";
import { cn } from "@/lib/utils";

/** What the test wants to know about the line, and which way my footballer runs (metres per second, + = to the right). */
export type Measured = LiveState & { turn: number; print: number; stalls: number; stalled: number; seconds: number; pictures: number; run: number };

/** One side of a live match on the screen. Both devices play the same match; this one shows it for its own user. */
export default function LiveArena({ room, match, onAgain }: { room: Room; match: Extract<RoomState, { at: "match" }>; onAgain: () => void }) {
  const { sync, fixture } = match;
  const [game] = useState(() => new Game({ home: fixture.home, away: fixture.away, seed: fixture.seed, level: fixture.level, half: fixture.minutes * 30 * PACE, two: true, viewer: room.side }));
  const [devices] = useState(() => new Devices(window.matchMedia("(pointer: coarse)").matches ? "touch" : "keys"));
  const [device, setDevice] = useState<Device>(devices.device);
  /** On phones and tablets nothing but the match is on the screen: no menus under the thumbs. */
  const [alone] = useState(device === "touch");
  const stage = useRef<HTMLElement>(null), full = useFullScreen(stage);
  const [scene, setScene] = useState(() => look(game, -1));
  const [news, setNews] = useState<Headline | null>(null);
  const [wipe, setWipe] = useState(0);
  const [measured, setMeasured] = useState<Measured | null>(null);
  const sound = useSound();
  const seen = useRef({ scene, left: 0, rest: 0, cuts: game.cuts, news: 0, shown: 0, stalls: 0, stalled: 0, waits: false, began: 0, pictures: 0 });
  const stamina = useRef<HTMLElement>(null), power = useRef<HTMLDivElement>(null), map = useRef<HTMLCanvasElement>(null);
  const teams: Teams = { homeTeam: fixture.home.name, awayTeam: fixture.away.name, homeColor: SERIES_COLORS[0], awayColor: SERIES_COLORS[1] };

  const { box, status, retry } = useShow(game, teams, (delta, view) => {
    const was = seen.current, now = performance.now();
    devices.poll();
    let passed = 0;
    if (view) {
      if (game.state === "line-up") {
        game.start();
        was.began = now;
      }
      was.pictures++;
      was.rest += Math.min(delta, 0.25) * PACE * sync.pace;
      let steps = 0, waits = false;
      while (was.rest >= TICK && game.state !== "over") {
        const both = sync.next(() => devices.read(), now);
        if (!both) {
          // Their input is not here yet: the match stands still, and does not have to make up for it afterwards.
          waits = true;
          was.rest = TICK;
          break;
        }
        was.rest -= TICK;
        game.step(both[0], both[1]);
        sync.compare(game);
        view.step(TICK * game.timeScale);
        steps++;
      }
      if (game.state === "over") {
        was.rest = 0;
        room.finish();
      }
      if (waits && !was.waits) was.stalls++;
      if (waits) was.stalled += delta * 1000;
      was.waits = waits;
      passed = steps * TICK;
      game.blend(Math.min(1, was.rest / TICK));
      room.send(now);
      for (const cue of game.takeCues()) sound.play(cue);
      view.update(delta, passed, { aside: 0, calm: prefersCalm() });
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
      setNews({ id, text, sub, goal: tone === "goal" });
    } else if (was.left > 0 && (was.left -= delta) <= 0) setNews(null);
    const next = look(game, view?.crew.face ?? -1);
    if (!same(next, was.scene)) setScene((was.scene = next));
    if (now - was.shown > 500) {
      was.shown = now;
      setMeasured({ ...sync.state(now), turn: sync.turn, print: fingerprint(game), stalls: was.stalls, stalled: was.stalled, seconds: was.began ? (now - was.began) / 1000 : 0, pictures: was.pictures, run: game.agents[next.me]?.vel.x ?? 0 });
    }
  });

  useEffect(() => {
    devices.serve(scene.state !== "over", { pause: () => {}, confirm: () => {} });
  });
  useEffect(() => devices.listen(setDevice), [devices]);

  const live = status.at === "live", over = scene.state === "over", labels = labelsFor(scene), hint = hintFor(scene), me = game.agents[scene.me];
  const face = scene.face >= 0 ? game.agents[scene.face] : null, mine = scene[room.side], theirs = room.side === "home" ? scene.away : scene.home;
  const slow = !over && measured !== null && measured.waiting > 600, other = room.side === "home" ? fixture.away.name : fixture.home.name;
  return (
    <section
      ref={stage} aria-label="Match" data-state={scene.state} data-side={room.side} data-way={match.way} data-measured={JSON.stringify(measured)} data-score={`${scene.home}-${scene.away}`}
      className={cn("@container overflow-hidden bg-slate-950", alone ? "fixed inset-0 z-50 flex flex-col" : "relative rounded-2xl border [&:fullscreen]:rounded-none [&:fullscreen]:border-0")}
    >
      <div
        className={cn(
          "relative w-full overflow-hidden bg-[radial-gradient(ellipse_at_50%_120%,#14532d_0%,#0b1a33_55%,#050912_100%)]",
          alone ? "min-h-0 flex-1" : "aspect-[4/5] max-h-[calc(100dvh-6.5rem)] sm:aspect-video in-[:fullscreen]:aspect-auto! in-[:fullscreen]:h-dvh! in-[:fullscreen]:max-h-none!",
        )}
      >
        <div ref={box} className="absolute inset-0" />
        <Waiting status={status} onRetry={retry} />
        {live && <ScoreGraphic teams={teams} score={scene} clock={`${scene.minute}'`} />}
        {live && scene.state === "line-up" && <FaceGraphic face={face} teams={teams} />}
        {live && scene.camera === "kickoff" && <KickoffGraphic teams={teams} />}
        <Wipe n={wipe} />
        {scene.camera === "replay" && <ReplaySign />}
        {live && scene.camera !== "kickoff" && !over && (
          <>
            {scene.steering && <Bottom stamina={stamina} power={power} map={map} who={me} touch={device === "touch"} />}
            {hint && <p className="pointer-events-none absolute inset-x-0 top-[14%] mx-auto w-fit max-w-[90%] rounded-md bg-slate-950/75 px-3 py-1 text-center text-xs font-bold text-white sm:text-sm">{hint}</p>}
            {device !== "touch" && scene.steering && <ButtonHints labels={labels} />}
          </>
        )}
        <Banner news={over ? null : news} />
        {(slow || measured?.apart) && (
          <div role="status" className="absolute inset-x-0 top-1/2 z-10 mx-auto w-fit max-w-[90%] -translate-y-1/2 space-y-3 rounded-xl bg-slate-950/90 px-5 py-3 text-center text-sm font-bold text-white">
            <p>{measured.apart ? "The two devices no longer show the same match, so it can't go on." : `Waiting for ${other}…`}</p>
            {(measured.apart || measured.waiting > 8000) && <Button size="sm" variant="outline" onClick={onAgain}>Back to the waiting room</Button>}
          </div>
        )}

        <div className="absolute right-2 top-2 z-10 flex gap-2">
          {full.can && (
            <button type="button" onClick={full.toggle} aria-label={full.full ? "Exit full screen" : "Full screen"} className="rounded-full bg-black/60 p-2 text-white hover:bg-black/75">
              {full.full ? <Minimize className="size-4" /> : <Maximize className="size-4" />}
            </button>
          )}
          <MuteButton muted={sound.muted} onToggle={sound.toggle} />
          {!over && <button type="button" onClick={() => window.confirm("Leave the match? It ends for both of you.") && onAgain()} aria-label="Leave the match" className="rounded-full bg-black/60 p-2 text-white hover:bg-black/75"><LogOut className="size-4" /></button>}
        </div>
      </div>
      {live && !over && device === "touch" && <TouchPad devices={devices} labels={labels} />}

      {over && (
        <div className="absolute inset-0 z-20 flex items-center justify-center bg-black/60 p-3">
          <div role="dialog" aria-labelledby="live-over" className={cn(PANEL, "max-h-full max-w-md space-y-3 bg-slate-950/95")}>
            <div className="text-center">
              <h2 id="live-over" className="text-xs font-semibold uppercase tracking-[0.2em] text-gold">Full time</h2>
              <p className="mt-1 flex items-center justify-center gap-3 text-sm font-bold sm:text-base">
                <span className="min-w-0 flex-1 truncate text-right">{fixture.home.name}</span>
                <span className="text-4xl font-black tabular-nums">{scene.home}–{scene.away}</span>
                <span className="min-w-0 flex-1 truncate text-left">{fixture.away.name}</span>
              </p>
              <p className="mt-1 text-lg font-black uppercase italic text-gold">{mine > theirs ? "You win!" : mine < theirs ? "You lose" : "A draw"}</p>
            </div>
            {game.goals.length > 0 && (
              <div className="grid grid-cols-2 gap-4 text-sm">
                <Scorers goals={game.goals.filter((x) => x.side === "home")} />
                <Scorers goals={game.goals.filter((x) => x.side === "away")} right />
              </div>
            )}
            <Numbers home={game.stats.home} away={game.stats.away} />
            <div className={ACTIONS}>
              <Button className="flex-1 gap-2" onClick={onAgain}><RotateCcw className="size-4" /> Play again</Button>
              <Link href="/matches" className={cn(buttonVariants({ variant: "outline" }), "flex-1")}>Match Centre</Link>
            </div>
          </div>
        </div>
      )}
      {!alone && (
        <p className={cn("px-3 py-2 text-xs tabular-nums text-white/70", !measured && "invisible")}>
          You play towards the {room.side === "home" ? "right" : "left"} · {match.way === "direct" ? "direct line" : "over the server"} · button delay {Math.round(measured?.delay ?? 0)} ms
        </p>
      )}
      <p className="sr-only" aria-live="polite">{`${fixture.home.name} ${scene.home}, ${fixture.away.name} ${scene.away}`}</p>
    </section>
  );
}
