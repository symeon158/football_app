"use client";

import { LogOut, Maximize, Minimize, Pause, Play, RotateCcw } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";

import { Banner, FaceGraphic, KickoffGraphic, ReplaySign, ScoreGraphic, SoundButton, useSound, Waiting, Wipe, type Headline, type Teams } from "@/components/match/arena/graphics";
import { prefersCalm, useShow } from "@/components/match/arena/use-show";
import { useFullScreen } from "@/components/match/full-screen";
import { SERIES_COLORS } from "@/components/players/series-colors";
import { Devices, type Device } from "@/components/play/devices";
import { Fingers } from "@/components/play/fingers";
import { Bottom, ButtonHints, drawGauges, hintFor, labelsFor } from "@/components/play/hud";
import { ACTIONS, Numbers, PANEL, Scorers } from "@/components/play/report";
import { look, same } from "@/components/play/scene";
import { FingerLayer, TouchPad } from "@/components/play/touch";
import { MatchTime } from "@/components/shell/play-time";
import { Button, buttonVariants } from "@/components/ui/button";
import { fingerprint, type LiveState } from "@/lib/live/lockstep";
import type { Room, RoomState } from "@/lib/live/room";
import { TICK } from "@/lib/play/ball";
import { PACE } from "@/lib/play/game";
import { gameOf, PLAY_VERSION } from "@/lib/play/record";
import { useMatch } from "@/lib/play-time";
import { cn } from "@/lib/utils";

import { ChatButton, ChatOverlay, VoiceButton, type Talk } from "./chat";
import { LiveResult, useOutcome } from "./live-result";

/** What the test wants to know about the line, and which way my footballer runs (metres per second, + = to the right). */
export type Measured = LiveState & { turn: number; print: number; stalls: number; stalled: number; seconds: number; pictures: number; run: number };

/** Everybody may stop the match so often, and for so long each time (seconds): the other one is waiting. */
const PAUSES = 3, PAUSE = 60;

/** One side of a live match on the screen. Both devices play the same match; this one shows it for its own user. */
export default function LiveArena({ room, match, talk, onAgain }: { talk: Talk; room: Room; match: Extract<RoomState, { at: "match" }>; onAgain: () => void }) {
  const { sync, fixture, id } = match;
  // (A page that comes back into a match plays what has been until then forward.)
  const [game] = useState(() => {
    const g = gameOf({ ...fixture, two: true }, false, room.side);
    if (sync.turn > 0) g.start();
    for (let i = 0; i < sync.turn; i++) g.step(...sync.past(i));
    g.takeCues();
    return g;
  });
  const [paused, setPaused] = useState(false), [pauses, setPauses] = useState(PAUSES), [chat, setChat] = useState(false);
  const [devices] = useState(() => new Devices(window.matchMedia("(pointer: coarse)").matches ? "touch" : "keys"));
  const [device, setDevice] = useState<Device>(devices.device);
  const [fingers] = useState(() => new Fingers(game, devices));
  /** On phones and tablets nothing but the match is on the screen: no menus under the thumbs. */
  const [alone] = useState(device === "touch");
  const stage = useRef<HTMLElement>(null), full = useFullScreen(stage);
  const [scene, setScene] = useState(() => look(game, -1));
  const [news, setNews] = useState<Headline | null>(null);
  const [wipe, setWipe] = useState(0);
  const [measured, setMeasured] = useState<Measured | null>(null);
  const sound = useSound(talk.voice.view.state === "on");
  const seen = useRef({ scene, left: 0, rest: 0, cuts: game.cuts, news: game.news.id, shown: 0, stalls: 0, stalled: 0, waits: false, began: 0, pictures: 0 });
  const stamina = useRef<HTMLElement>(null), power = useRef<HTMLDivElement>(null), map = useRef<HTMLCanvasElement>(null);
  const teams: Teams = { homeTeam: fixture.home.name, awayTeam: fixture.away.name, homeColor: SERIES_COLORS[0], awayColor: SERIES_COLORS[1] };

  const { box, status, retry } = useShow(game, { ...teams, ground: fixture.ground }, (delta, view) => {
    const was = seen.current, now = performance.now();
    devices.poll();
    fingers.look(view);
    let passed = 0;
    if (view) {
      if (game.state === "line-up") {
        game.start();
      }
      was.began ||= now;
      was.pictures++;
      was.rest += Math.min(delta, 0.25) * PACE * sync.pace;
      let steps = 0, waits = false;
      if (paused) was.rest = 0;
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
      const { id, text, sub, tone, card } = game.news;
      was.news = id;
      was.left = tone === "goal" || card ? 2.6 : 1.4;
      setNews({ id, text, sub, goal: tone === "goal", card });
    } else if (was.left > 0 && (was.left -= delta) <= 0) setNews(null);
    const next = look(game, view?.crew.face ?? -1);
    if (!same(next, was.scene)) setScene((was.scene = next));
    if (now - was.shown > 500) {
      was.shown = now;
      setMeasured({ ...sync.state(now), turn: sync.turn, print: fingerprint(game), stalls: was.stalls, stalled: was.stalled, seconds: was.began ? (now - was.began) / 1000 : 0, pictures: was.pictures, run: game.agents[next.me]?.vel.x ?? 0 });
    }
  });

  const pause = () => {
    if (paused || pauses === 0 || scene.state === "over") return;
    setPauses(pauses - 1);
    setPaused(true);
  };
  const goOn = () => setPaused(false);

  useEffect(() => {
    devices.serve(scene.state !== "over" && !paused, { pause: () => (paused ? goOn() : pause()), confirm: () => paused && goOn() });
  });
  // Another tab or app, a phone call: the picture stops anyway, so the other one should know why.
  useEffect(() => {
    if (scene.state === "over") return;
    const tell = () => {
      if (document.hidden) setPaused(true);
      room.setMood(document.hidden ? "away" : paused ? "paused" : "playing");
    };
    tell();
    document.addEventListener("visibilitychange", tell);
    return () => document.removeEventListener("visibilitychange", tell);
  }, [room, paused, scene.state]);
  // Nobody has to wait for ever.
  useEffect(() => {
    if (!paused) return;
    const timer = setTimeout(() => setPaused(false), PAUSE * 1000);
    return () => clearTimeout(timer);
  }, [paused]);
  // Enter opens the chat, as in other games.
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key !== "Enter" || e.repeat || (e.target instanceof HTMLElement && e.target.closest("button, a, input"))) return;
      e.preventDefault();
      setChat(true);
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, []);
  useEffect(() => devices.listen(setDevice), [devices]);

  const over = scene.state === "over";
  useMatch(!over);
  const outcome = useOutcome(over && id ? () => ({ match: id, version: PLAY_VERSION, tape: sync.tape(), print: sync.print, score: { ...game.score } }) : null);
  const live = status.at === "live", labels = labelsFor(scene), hint = hintFor(scene, device), me = game.agents[scene.me];
  const face = scene.face >= 0 ? game.agents[scene.face] : null, mine = scene[room.side], theirs = room.side === "home" ? scene.away : scene.home;
  const waiting = over || paused ? 0 : (measured?.waiting ?? 0), { other } = talk;
  const why = measured?.apart ? "The two devices no longer show the same match, so it can't go on."
    : over || paused ? null
      : match.them === "paused" ? `${other} has paused the match.`
        : match.them === "away" ? `${other} is away for a moment.`
          : waiting > 4000 ? `No connection to ${other}. Trying again…` : waiting > 600 ? `Waiting for ${other}…` : null;
  return (
    <section
      ref={stage} aria-label="Match" data-state={paused ? "paused" : scene.state} data-side={room.side} data-way={match.way} data-measured={JSON.stringify(measured)} data-score={`${scene.home}-${scene.away}`}
      className={cn("@container overflow-hidden bg-slate-950", alone ? "fixed inset-0 z-50 flex flex-col" : "relative rounded-2xl border [&:fullscreen]:rounded-none [&:fullscreen]:border-0")}
    >
      <div
        className={cn(
          "relative w-full overflow-hidden bg-[radial-gradient(ellipse_at_50%_120%,#14532d_0%,#0b1a33_55%,#050912_100%)]",
          alone ? "min-h-0 flex-1" : "aspect-[4/5] max-h-[calc(100dvh-6.5rem)] sm:aspect-video in-[:fullscreen]:aspect-auto! in-[:fullscreen]:h-dvh! in-[:fullscreen]:max-h-none!",
        )}
      >
        <div ref={box} className="absolute inset-0" />
        {live && !over && !paused && <FingerLayer fingers={fingers} />}
        <Waiting status={status} onRetry={retry} />
        {live && <ScoreGraphic teams={teams} score={scene} clock={`${scene.minute}'`} />}
        {live && <MatchTime />}
        {live && scene.state === "line-up" && <FaceGraphic face={face} teams={teams} />}
        {live && scene.camera === "kickoff" && <KickoffGraphic teams={teams} ground={fixture.ground} />}
        <Wipe n={wipe} />
        {scene.camera === "replay" && <ReplaySign />}
        {live && scene.camera !== "kickoff" && !over && (
          <>
            {scene.steering && <Bottom stamina={stamina} power={power} map={map} who={me} booked={scene.booked} touch={device === "touch"} />}
            {hint && <p className="pointer-events-none absolute inset-x-0 top-[14%] mx-auto w-fit max-w-[90%] rounded-md bg-slate-950/75 px-3 py-1 text-center text-xs font-bold text-white sm:text-sm">{hint}</p>}
            {device !== "touch" && scene.steering && <ButtonHints labels={labels} scene={scene} device={device} />}
          </>
        )}
        <Banner news={over ? null : news} />
        {why && (
          <div role="status" className="absolute inset-x-0 top-1/2 z-10 mx-auto w-fit max-w-[90%] -translate-y-1/2 space-y-3 rounded-xl bg-slate-950/90 px-5 py-3 text-center text-sm font-bold text-white">
            <p>{why}</p>
            {(measured?.apart || waiting > 10_000) && <Button size="sm" variant="outline" onClick={onAgain}>Leave the match</Button>}
          </div>
        )}
        {paused && !over && (
          <div role="dialog" aria-label="Paused" className="absolute inset-0 z-20 flex items-center justify-center bg-black/60 p-3">
            <div className="max-w-xs space-y-3 rounded-2xl border border-white/15 bg-slate-950/95 p-4 text-center text-sm text-white">
              <p className="text-xs font-semibold uppercase tracking-[0.2em] text-gold">Paused</p>
              <p>{other} is waiting. The match goes on by itself after a minute at the latest.</p>
              <Button autoFocus className="w-full gap-2" onClick={goOn}><Play className="size-4" /> Go on</Button>
            </div>
          </div>
        )}
        <ChatOverlay talk={talk} open={chat} onOpen={setChat} keys={device !== "touch"} />

        {/* (Above the panels: a pause and full time are when people talk.) */}
        <div className="absolute right-2 top-2 z-30 flex max-w-[calc(100%-11.5rem)] flex-wrap justify-end gap-1 sm:max-w-none sm:gap-2">
          <VoiceButton talk={talk} />
          <ChatButton open={chat} onOpen={setChat} />
          {!over && !paused && pauses > 0 && <button type="button" onClick={pause} aria-label={`Pause (${pauses} left)`} className="rounded-full bg-black/60 p-2 text-white hover:bg-black/75"><Pause className="size-4" /></button>}
          {full.can && (
            <button type="button" onClick={full.toggle} aria-label={full.full ? "Exit full screen" : "Full screen"} className="rounded-full bg-black/60 p-2 text-white hover:bg-black/75">
              {full.full ? <Minimize className="size-4" /> : <Maximize className="size-4" />}
            </button>
          )}
          <SoundButton sound={sound} />
          {!over && <button type="button" onClick={() => window.confirm("Leave the match? It ends for both of you.") && onAgain()} aria-label="Leave the match" className="rounded-full bg-black/60 p-2 text-white hover:bg-black/75"><LogOut className="size-4" /></button>}
        </div>
      </div>
      {live && !over && device === "touch" && <TouchPad devices={devices} fingers={fingers} labels={labels} scene={scene} />}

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
            {id && <LiveResult outcome={outcome} other={other} />}
            <Numbers home={game.stats.home} away={game.stats.away} />
            <div className={ACTIONS}>
              <Button className="flex-1 gap-2" onClick={onAgain}><RotateCcw className="size-4" /> Play again</Button>
              <Link href={outcome?.state === "settled" ? `/matches/${outcome.id}` : "/matches"} className={cn(buttonVariants({ variant: "outline" }), "flex-1")}>{outcome?.state === "settled" ? "Match report" : "Match Centre"}</Link>
            </div>
          </div>
        </div>
      )}
      {!alone && (
        <p className={cn("px-3 py-2 text-xs tabular-nums text-white/70", !measured && "invisible")}>
          You play towards the {room.side === "home" ? "right" : "left"} · {match.way === "direct" ? "direct line" : "over the server"} · button delay {Math.round(measured?.delay ?? 0)} ms · P: pause · Enter: chat
        </p>
      )}
      <p className="sr-only" aria-live="polite">{`${fixture.home.name} ${scene.home}, ${fixture.away.name} ${scene.away}`}</p>
    </section>
  );
}
