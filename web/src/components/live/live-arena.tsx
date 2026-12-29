"use client";

import { useEffect, useRef, useState } from "react";

import { Banner, FaceGraphic, KickoffGraphic, ReplaySign, ScoreGraphic, useSound, Waiting, Wipe, type Headline, type Teams } from "@/components/match/arena/graphics";
import { prefersCalm, useShow } from "@/components/match/arena/use-show";
import { SERIES_COLORS } from "@/components/players/series-colors";
import { Devices, type Device } from "@/components/play/devices";
import { Bottom, ButtonHints, drawGauges, hintFor, labelsFor, TouchPad } from "@/components/play/hud";
import { look, same } from "@/components/play/scene";
import { fingerprint, type LiveState } from "@/lib/live/lockstep";
import type { Room, RoomState } from "@/lib/live/room";
import { TICK } from "@/lib/play/ball";
import { Game, PACE } from "@/lib/play/game";
import { cn } from "@/lib/utils";

/** What the test wants to know about the line, and which way my footballer runs (metres per second, + = to the right). */
export type Measured = LiveState & { turn: number; print: number; stalls: number; stalled: number; seconds: number; pictures: number; run: number };

/** One side of a live match on the screen. Both devices play the same match; this one shows it for its own user. */
export default function LiveArena({ room, ready }: { room: Room; ready: Extract<RoomState, { at: "ready" }> }) {
  const { sync, fixture } = ready;
  const [game] = useState(() => new Game({ home: fixture.home, away: fixture.away, seed: fixture.seed, level: fixture.level, half: fixture.minutes * 30 * PACE, two: true, viewer: room.side }));
  const [devices] = useState(() => new Devices(window.matchMedia("(pointer: coarse)").matches ? "touch" : "keys"));
  const [device, setDevice] = useState<Device>(devices.device);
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
      if (game.state === "over") was.rest = 0;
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

  const live = status.at === "live", labels = labelsFor(scene), hint = hintFor(scene), me = game.agents[scene.me];
  const face = scene.face >= 0 ? game.agents[scene.face] : null, waits = measured !== null && measured.waiting > 400;
  return (
    <section aria-label="Match" data-state={scene.state} data-side={room.side} data-way={ready.way} data-measured={JSON.stringify(measured)} data-score={`${scene.home}-${scene.away}`} className="@container overflow-hidden rounded-2xl border bg-slate-950">
      <div className="relative aspect-[4/5] max-h-[calc(100dvh-10rem)] w-full overflow-hidden bg-[radial-gradient(ellipse_at_50%_120%,#14532d_0%,#0b1a33_55%,#050912_100%)] sm:aspect-video">
        <div ref={box} className="absolute inset-0" />
        <Waiting status={status} onRetry={retry} />
        {live && <ScoreGraphic teams={teams} score={scene} clock={`${scene.minute}'`} />}
        {live && scene.state === "line-up" && <FaceGraphic face={face} teams={teams} />}
        {live && scene.camera === "kickoff" && <KickoffGraphic teams={teams} />}
        <Wipe n={wipe} />
        {scene.camera === "replay" && <ReplaySign />}
        {live && scene.camera !== "kickoff" && scene.state !== "over" && (
          <>
            {scene.steering && <Bottom stamina={stamina} power={power} map={map} who={me} touch={device === "touch"} />}
            {hint && <p className="pointer-events-none absolute inset-x-0 top-[14%] mx-auto w-fit max-w-[90%] rounded-md bg-slate-950/75 px-3 py-1 text-center text-xs font-bold text-white sm:text-sm">{hint}</p>}
            {device !== "touch" && scene.steering && <ButtonHints labels={labels} />}
          </>
        )}
        <Banner news={news} />
        {(waits || measured?.apart || scene.state === "over") && (
          <p role="status" className="absolute inset-x-0 top-1/2 mx-auto w-fit max-w-[90%] -translate-y-1/2 rounded-xl bg-slate-950/90 px-5 py-3 text-center font-bold text-white">
            {measured?.apart ? "The two matches are no longer the same." : scene.state === "over" ? `Full time ${scene.home}–${scene.away}` : "Waiting for the other player…"}
          </p>
        )}
      </div>
      {live && device === "touch" && <TouchPad devices={devices} labels={labels} />}
      <p className={cn("px-3 py-2 text-xs tabular-nums text-white/70", !measured && "invisible")}>
        You play {room.side === "home" ? fixture.home.name : fixture.away.name}, towards the {room.side === "home" ? "right" : "left"} · {ready.way === "direct" ? "direct line" : "over the server"} · button delay {Math.round(measured?.delay ?? 0)} ms · there and back {Math.round(measured?.trip ?? 0)} ms · waited {((measured?.stalled ?? 0) / 1000).toFixed(1)} s
      </p>
    </section>
  );
}
