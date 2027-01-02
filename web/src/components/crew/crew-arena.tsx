"use client";

import { LogOut, Maximize, Minimize, Pause, Play, RotateCcw } from "lucide-react";
import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";

import { ChatButton, ChatOverlay, VoiceButton, type Talk } from "@/components/live/chat";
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
import type { Crew, CrewState } from "@/lib/live/crew";
import { Follow, Lead } from "@/lib/live/crew-sync";
import { TICK } from "@/lib/play/ball";
import { GONE } from "@/lib/play/controls";
import { PACE } from "@/lib/play/game";
import { gameOf, PLAY_VERSION, reportOf } from "@/lib/play/record";
import { useMatch } from "@/lib/play-time";
import { cn } from "@/lib/utils";

import { CrewReward, Marks, useCrewOutcome } from "./crew-result";

/** What the tests want to know, and what the line under the picture says. `away`: seats the computer plays right now. */
type Measured = { turn: number; print: number; delay: number; waiting: number; apart: boolean; ready: number; away: number[]; missing: number[]; run: number };

/** The host may stop the match so often, and for so long each time (seconds): all the others are waiting. */
const PAUSES = 3, PAUSE = 60;
/** So many steps behind the host a device no longer shows what it has missed, it only plays it forward; so long at a time (milliseconds). */
const FAR = 240, CATCH_UP = 25;
const LIST = new Intl.ListFormat("en");

/** Friends in one team, on the screen of one of them. All devices play the same match; this one shows it for its own user. */
export default function CrewArena({ crew, state, names, talk, onLeave }: { crew: Crew; state: Extract<CrewState, { at: "match" }>; /** Of the users, by seat. */ names: string[]; talk: Talk; /** `over`: after full time. */ onLeave: (over: boolean) => void }) {
  const { sync, seat, match: { id, fixture } } = state, host = sync instanceof Lead;
  // (A page that comes back into a match plays what has been until then forward.)
  const [game] = useState(() => {
    const g = gameOf(fixture, false, "home", seat);
    if (sync.turn > 0) g.start();
    for (let i = 0; i < sync.turn; i++) g.step(sync.past(i));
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
  const seen = useRef({ scene, left: 0, rest: 0, own: 0, cuts: game.cuts, news: game.news.id, shown: 0 });
  const stamina = useRef<HTMLElement>(null), power = useRef<HTMLDivElement>(null), map = useRef<HTMLCanvasElement>(null);
  const teams: Teams = { homeTeam: fixture.home.name, awayTeam: fixture.away.name, homeColor: SERIES_COLORS[0], awayColor: SERIES_COLORS[1] };

  const { box, status, retry } = useShow(game, { ...teams, ground: fixture.ground }, (delta, view) => {
    const was = seen.current, now = performance.now();
    devices.poll();
    fingers.look(view);
    if (view) {
      if (game.state === "line-up") game.start();
      const time = Math.min(delta, 0.25) * PACE;
      if (sync instanceof Follow) {
        // What I press counts from now on, wherever the match on this screen is. Somebody who takes a break lets the computer play.
        for (was.own += time; was.own >= TICK; was.own -= TICK) sync.press(paused ? GONE : devices.read());
        if (sync.ready > FAR) {
          for (const until = performance.now() + CATCH_UP; sync.ready > 20 && game.state !== "over" && performance.now() < until; ) {
            game.step(sync.next(now)!);
            sync.compare(game);
          }
          game.takeCues();
          was.rest = 0;
        }
      }
      was.rest += time * (sync instanceof Follow ? sync.pace : 1);
      if (host && paused) was.rest = 0;
      let steps = 0;
      while (was.rest >= TICK && game.state !== "over") {
        const all = sync instanceof Lead ? sync.next(() => devices.read(), now) : sync.next(now);
        if (!all) {
          // Nothing to play yet: the match stands still, and does not have to make up for it afterwards.
          was.rest = host ? 0 : TICK;
          break;
        }
        was.rest -= TICK;
        game.step(all);
        sync.compare(game);
        view.step(TICK * game.timeScale);
        steps++;
      }
      if (game.state === "over") {
        was.rest = 0;
        crew.finish();
      }
      game.blend(Math.min(1, was.rest / TICK));
      crew.send(now);
      for (const cue of game.takeCues()) sound.play(cue);
      view.update(delta, steps * TICK, { aside: 0, calm: prefersCalm() });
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
      const s = sync instanceof Follow ? sync.state(now) : { delay: 0, waiting: 0, apart: false };
      setMeasured({
        ...s, turn: sync.turn, print: sync.print, ready: sync instanceof Follow ? sync.ready : 0, away: game.crew.flatMap((h, i) => (sync.turn > 0 && h.gone && i !== seat ? [i] : [])),
        missing: sync instanceof Lead ? sync.missing(now) : [], run: game.agents[next.me]?.vel.x ?? 0,
      });
    }
  });

  const over = scene.state === "over";
  useMatch(!over);
  const pause = () => {
    if (paused || over || (host && pauses === 0)) return;
    if (host) setPauses(pauses - 1);
    setPaused(true);
  };
  const goOn = () => setPaused(false);

  useEffect(() => {
    devices.serve(!over && !paused, { pause: () => (paused ? goOn() : pause()), confirm: () => paused && goOn() });
  });
  // Another tab or app, a phone call: the picture stops anyway. Without the host's nobody can play; for a guest the computer does.
  useEffect(() => {
    if (over) return;
    const tell = () => {
      if (!host) return void (document.hidden && crew.away());
      if (document.hidden) setPaused(true);
      crew.setMood(document.hidden ? "away" : paused ? "paused" : "playing");
    };
    tell();
    document.addEventListener("visibilitychange", tell);
    return () => document.removeEventListener("visibilitychange", tell);
  }, [crew, host, paused, over]);
  // Nobody has to wait for ever.
  useEffect(() => {
    if (!paused || !host) return;
    const timer = setTimeout(() => setPaused(false), PAUSE * 1000);
    return () => clearTimeout(timer);
  }, [paused, host]);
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

  const outcome = useCrewOutcome(over ? () => ({ match: id, version: PLAY_VERSION, tapes: sync.tapes(), print: sync.print, score: { ...game.score } }) : null, host);
  const report = useMemo(() => (over ? reportOf(game, fixture) : null), [over, game, fixture]);
  const live = status.at === "live", labels = labelsFor(scene), benched = game.crew[seat].benched, me = game.agents[scene.me];
  const hint = benched ? "Sent off, and there is nobody left for you to play. Cheer for your friends!" : hintFor(scene, device);
  const face = scene.face >= 0 ? game.agents[scene.face] : null, boss = names[0];
  const list = (seats: number[]) => LIST.format(seats.map((s) => names[s])), waiting = measured?.waiting ?? 0;
  const why = !live || over || !measured ? null
    : measured.apart ? "This device no longer shows the same match as the others. Load the page again to come back into it."
      : host ? (measured.missing.length > 0 && !paused ? `Waiting for ${list(measured.missing)} to get ready…` : null)
        : measured.ready > FAR ? "Catching up with the match…"
          : state.mood === "paused" ? `${boss} has paused the match.`
            : state.mood === "away" ? `${boss} is away for a moment, and the match runs on their device.`
              : waiting <= 600 ? null : sync.turn === 0 ? "Waiting for everybody to get ready…" : waiting > 4000 ? `No connection to ${boss}. Trying again…` : `Waiting for ${boss}…`;
  const away = measured && !over && measured.turn > 0 ? measured.away : [];
  return (
    <section
      ref={stage} aria-label="Match" data-state={paused ? "paused" : scene.state} data-seat={seat} data-ways={state.ways.join()} data-measured={JSON.stringify(measured)} data-score={`${scene.home}-${scene.away}`}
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
        {why && !paused && (
          <div role="status" className="absolute inset-x-0 top-1/2 z-10 mx-auto w-fit max-w-[90%] -translate-y-1/2 space-y-3 rounded-xl bg-slate-950/90 px-5 py-3 text-center text-sm font-bold text-white">
            <p>{why}</p>
            {(measured?.apart || waiting > 10_000) && <Button size="sm" variant="outline" onClick={() => onLeave(false)}>Leave the match</Button>}
          </div>
        )}
        {paused && !over && (
          <div role="dialog" aria-label={host ? "Paused" : "Taking a break"} className={cn("absolute inset-0 z-20 flex items-center justify-center p-3", host && "bg-black/60")}>
            <div className="max-w-xs space-y-3 rounded-2xl border border-white/15 bg-slate-950/95 p-4 text-center text-sm text-white">
              <p className="text-xs font-semibold uppercase tracking-[0.2em] text-gold">{host ? "Paused" : "You take a break"}</p>
              <p>{host ? "Your friends are waiting. The match goes on by itself after a minute at the latest." : "The match goes on, and the computer plays for you until you are back."}</p>
              <Button autoFocus className="w-full gap-2" onClick={goOn}><Play className="size-4" /> {host ? "Go on" : "I'm back"}</Button>
            </div>
          </div>
        )}
        <ChatOverlay talk={talk} note={live && away.length > 0 && !why ? `${list(away)} ${away.length > 1 ? "are" : "is"} away: the computer plays for them.` : null} open={chat} onOpen={setChat} keys={device !== "touch"} />

        {/* (Above the panels: a pause and full time are when people talk.) */}
        <div className="absolute right-2 top-2 z-30 flex max-w-[calc(100%-11.5rem)] flex-wrap justify-end gap-1 sm:max-w-none sm:gap-2">
          <VoiceButton talk={talk} />
          <ChatButton open={chat} onOpen={setChat} />
          {!over && !paused && (!host || pauses > 0) && <button type="button" onClick={pause} aria-label={host ? `Pause (${pauses} left)` : "Take a break"} className={BUTTON}><Pause className="size-4" /></button>}
          {full.can && <button type="button" onClick={full.toggle} aria-label={full.full ? "Exit full screen" : "Full screen"} className={BUTTON}>{full.full ? <Minimize className="size-4" /> : <Maximize className="size-4" />}</button>}
          <SoundButton sound={sound} />
          {!over && <button type="button" onClick={() => window.confirm(host ? "Leave the match? It runs on your device, so it ends for everybody and doesn't count." : "Leave the match? The computer plays for you, and you can come back until it is over.") && onLeave(false)} aria-label="Leave the match" className={BUTTON}><LogOut className="size-4" /></button>}
        </div>
      </div>
      {live && !over && device === "touch" && <TouchPad devices={devices} fingers={fingers} labels={labels} scene={scene} />}

      {over && report && (
        <div className="absolute inset-0 z-20 flex items-center justify-center bg-black/60 p-3">
          <div role="dialog" aria-labelledby="crew-over" className={cn(PANEL, "max-h-full max-w-lg space-y-3 bg-slate-950/95")}>
            <div className="text-center">
              <h2 id="crew-over" className="text-xs font-semibold uppercase tracking-[0.2em] text-gold">Full time</h2>
              <p className="mt-1 flex items-center justify-center gap-3 text-sm font-bold sm:text-base">
                <span className="min-w-0 flex-1 truncate text-right">{fixture.home.name}</span>
                <span className="text-4xl font-black tabular-nums">{scene.home}–{scene.away}</span>
                <span className="min-w-0 flex-1 truncate text-left">{fixture.away.name}</span>
              </p>
              <p className="mt-1 text-lg font-black uppercase italic text-gold">{scene.home > scene.away ? "You win together!" : scene.home < scene.away ? "You lose" : "A draw"}</p>
            </div>
            <Marks report={report} places={fixture.crew!} me={seat} />
            <CrewReward outcome={outcome} />
            {game.goals.length > 0 && (
              <div className="grid grid-cols-2 gap-4 text-sm">
                <Scorers goals={game.goals.filter((x) => x.side === "home")} />
                <Scorers goals={game.goals.filter((x) => x.side === "away")} right />
              </div>
            )}
            <Numbers home={game.stats.home} away={game.stats.away} />
            <div className={ACTIONS}>
              <Button className="flex-1 gap-2" onClick={() => onLeave(true)}><RotateCcw className="size-4" /> Play again</Button>
              <Link href={outcome?.state === "settled" ? `/matches/${outcome.id}` : "/career"} className={cn(buttonVariants({ variant: "outline" }), "flex-1")}>{outcome?.state === "settled" ? "Match report" : "Career"}</Link>
            </div>
          </div>
        </div>
      )}
      {!alone && (
        <p className={cn("px-3 py-2 text-xs tabular-nums text-white/70", !measured && "invisible")}>
          You play towards the right · {host ? "the match runs on your device" : `${state.ways[0] === "relay" ? "over the server" : "direct line"} · button delay ${Math.round(measured?.delay ?? 0)} ms`} · P: {host ? "pause" : "take a break"} · Enter: chat
        </p>
      )}
      <p className="sr-only" aria-live="polite">{`${fixture.home.name} ${scene.home}, ${fixture.away.name} ${scene.away}`}</p>
    </section>
  );
}

const BUTTON = "rounded-full bg-black/60 p-2 text-white hover:bg-black/75";
