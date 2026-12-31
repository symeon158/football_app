"use client";

import { FileText, Loader2, Maximize, Minimize, Pause, Play, RotateCcw } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";

import type { CareerGain, Played, Settled } from "@/app/(game)/matches/actions";
import { Rating } from "@/components/career/rating";
import { Coins } from "@/components/game/coins";
import { Banner, FaceGraphic, KickoffGraphic, MuteButton, ReplaySign, ScoreGraphic, useSound, Waiting, Wipe, type Headline, type Teams } from "@/components/match/arena/graphics";
import { prefersCalm, useShow } from "@/components/match/arena/use-show";
import { useFullScreen } from "@/components/match/full-screen";
import { patiently } from "@/components/match/patiently";
import { SERIES_COLORS } from "@/components/players/series-colors";
import { Button, buttonVariants } from "@/components/ui/button";
import type { Ground } from "@/lib/match3d/ground";
import { FORMATS, type Format } from "@/lib/match3d/pitch";
import { TICK } from "@/lib/play/ball";
import { joined, type Star } from "@/lib/play/career";
import { A, IDLE, pack, Tape } from "@/lib/play/controls";
import { Game, PACE, type GameOptions } from "@/lib/play/game";
import { LAWS, type Laws } from "@/lib/play/laws";
import { gameOf, PLAY_VERSION, replay, type Fixture } from "@/lib/play/record";
import { sideFor } from "@/lib/play/small";
import { LENGTHS, type Level, type PlayTeam } from "@/lib/play/team";
import { cn } from "@/lib/utils";
import { formatLabel } from "@/lib/validation/league";

import { Devices, type Device } from "./devices";
import { Bottom, ButtonHints, drawGauges, Help, hintFor, labelsFor, TouchPad } from "./hud";
import { forget, keep, kept } from "./kept";
import { ACTIONS, Numbers, PANEL, Scorers } from "./report";
import { look, same } from "./scene";

export type PlayArenaProps = {
  home: PlayTeam;
  /** The same opponent, made for each level. */
  away: Record<Level, PlayTeam>;
  seed: number;
  /** Real minutes a match takes; the user can choose another length before kick-off. */
  minutes: number;
  /** Where it is played. */
  ground?: Ground;
  /** The match counts: its level and length are settled, and at full time the server checks what was played (`settle`) and pays. */
  counts?: { id: string; level: Level; laws?: Laws; format?: Format; /** Career: the place of the user's own player in `home`. */ pro?: number };
  /** Practice with the user's own player: he joins the team and stays the one they play. */
  star?: Star;
  settle?: (played: Played) => Promise<Settled>;
};

const LEVELS: { value: Level; label: string; hint: string }[] = [
  { value: "easy", label: "Easy", hint: "Learn the controls" },
  { value: "normal", label: "Normal", hint: "A fair match" },
  { value: "hard", label: "Hard", hint: "They punish mistakes" },
];
/** The players have walked off by then (seconds of the break): the match waits for the user. */
const BREAK = 16;
/** The panel before the match stands beside the teams, not under them (as the variant `beside` in globals.css says). */
const beside = () => window.innerWidth >= 768 || (window.innerWidth > window.innerHeight && window.innerHeight <= 500);

/** What the user chooses before a practice match. `chosen`: the format has just been changed. */
type Wish = { format: Format; level: Level; length: number; offside: boolean; chosen: boolean };

export default function PlayArena(props: PlayArenaProps) {
  const [wish, setWish] = useState<Wish>({ format: props.counts?.format ?? "11v11", level: "easy", length: props.minutes, offside: true, chosen: false });
  // Another number of players needs another pitch, and another ground around it: everything is built anew.
  return <Arena key={wish.format} {...props} wish={wish} onWish={(change) => setWish((w) => ({ ...w, chosen: false, ...change }))} />;
}

function Arena({ home, away, seed, minutes, ground, counts, star, settle, wish, onWish }: PlayArenaProps & { wish: Wish; onWish: (change: Partial<Wish>) => void }) {
  const router = useRouter();
  const { format, level, length, offside } = wish;
  const own = star ? joined(sideFor(home, format), star) : null, pro = counts ? counts.pro : own?.pro;
  const options = (): GameOptions => ({ format, level, home: own?.team ?? sideFor(home, format), pro, away: sideFor(away[level], format), seed, half: length * 30 * PACE, laws: { ...LAWS, offside } });
  // The match lives outside the picture: a rebuilt 3D view carries on where it was. One that counts
  // is written down (`tape`) and goes on where it was even after the page has been loaded again.
  const [{ game, tape, updated }] = useState(() => {
    if (!counts) return { game: new Game(options()), tape: null, updated: false };
    const fixture: Fixture = { play: 1, seed, level: counts.level, minutes, home, away: away[counts.level], ...(counts.laws && { laws: counts.laws }), ...(counts.format && { format: counts.format }), ...(pro !== undefined && { pro }) }, old = kept(counts.id);
    return old.tape ? { game: replay(fixture, old.tape), tape: old.tape, updated: false } : { game: gameOf(fixture), tape: new Tape(), updated: old.updated };
  });
  const [devices] = useState(() => new Devices(window.matchMedia("(pointer: coarse)").matches ? "touch" : "keys"));
  const [device, setDevice] = useState<Device>(devices.device);
  const [paused, setPaused] = useState(() => !["line-up", "half", "over"].includes(game.state));
  const [scene, setScene] = useState(() => look(game, -1));
  const [news, setNews] = useState<Headline | null>(null);
  const [wipe, setWipe] = useState(0);
  const sound = useSound();
  const stage = useRef<HTMLElement>(null);
  const seen = useRef({ scene, left: 0, goal: false, rest: 0, cuts: game.cuts, news: game.news.id, break: 0, goOn: false, unsaved: 0 });
  const stamina = useRef<HTMLElement>(null), power = useRef<HTMLDivElement>(null), map = useRef<HTMLCanvasElement>(null);

  const teams: Teams = { homeTeam: home.name, awayTeam: away.normal.name, homeColor: SERIES_COLORS[0], awayColor: SERIES_COLORS[1] };
  const before = scene.state === "line-up", over = scene.state === "over", half = scene.state === "half";
  const panel = before || paused || half || over;
  /** On phones and tablets nothing but the match is on the screen: no menus under the thumbs. */
  const [handheld] = useState(device === "touch");
  const alone = handheld || (!before && device === "touch");

  const { box, status, retry } = useShow(
    game,
    { ...teams, ground },
    (delta, view) => {
      const was = seen.current;
      devices.poll();
      const run = view !== null && !paused;
      let passed = 0;
      if (game.state !== "half") {
        was.break = 0;
        was.goOn = false;
      }
      if (run && game.state !== "line-up" && (was.break < BREAK || was.goOn)) {
        // Fixed steps, whatever the screen does; the picture shows the moment in between.
        passed = Math.min(delta, 0.25) * PACE;
        was.rest += passed;
        const steps = Math.floor(was.rest / TICK);
        was.rest -= steps * TICK;
        for (let i = 0; i < steps; i++) {
          // On with it after the break: as if a button had been pressed.
          const code = !was.goOn ? devices.read() : game.state === "half" && game.tick % 2 ? pack(0, 0, A) : IDLE;
          if (game.state !== "over") tape?.record(game.tick, code);
          game.step(code);
          view.step((passed / steps) * game.timeScale);
        }
        if (game.state === "half") was.break += passed;
        if (counts && tape && (was.unsaved += passed) > 2) {
          was.unsaved = 0;
          keep(counts.id, tape);
        }
        if (steps === 0) view.step(passed * game.timeScale);
        game.blend(was.rest / TICK);
        for (const cue of game.takeCues()) sound.play(cue);
      } else if (run) view.step(delta);
      if (view) {
        view.update(delta, passed, { aside: game.state === "line-up" && beside() ? 0.5 : 0, calm: prefersCalm() });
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
        was.goal = tone === "goal";
        setNews({ id, text, sub, goal: tone === "goal", card });
      } else if (was.left > 0) {
        was.left = was.goal && game.state === "restart" ? 0 : was.left - delta; // (the celebration was skipped)
        if (was.left <= 0) setNews(null);
      }
      const now = look(game, view?.crew.face ?? -1);
      if (!same(now, was.scene)) setScene((was.scene = now));
    },
    () => setPaused(true),
  );

  // A match that counts: what the server said at full time, and the way out of the page.
  const [settled, setSettled] = useState<Settled | null>(null);
  const [busy, setBusy] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [leaving, startLeaving] = useTransition();
  /** `closed`: the server has spoken, nothing is left to keep. `stale`: the top bar still shows the coins from before. */
  const end = useRef({ closed: false, stale: false });
  /** The page of a finished match is its report. */
  const report = () => {
    if (!settled?.ok) return;
    end.current.stale = false;
    startLeaving(() => router.refresh());
  };
  // Whichever way the user leaves after full time: on the next page the coins are fresh.
  useEffect(() => () => {
    if (end.current.stale) router.refresh();
    end.current.stale = false;
  }, [router]);

  const go = () => {
    if (game.state === "line-up") {
      if (!counts) game.again(options());
      game.start();
      stage.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
    } else if (game.state === "half") seen.current.goOn = true;
    setPaused(false);
  };
  const again = () => {
    if (counts) return report();
    game.again({ ...options(), seed: (seed + game.tick) >>> 0 });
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
  // Another tab, a phone call, or another page of the game (this one is kept in the background): the match waits.
  useEffect(() => {
    const wait = () => game.state !== "line-up" && game.state !== "over" && setPaused(true), hide = () => document.hidden && wait();
    document.addEventListener("visibilitychange", hide);
    return () => {
      document.removeEventListener("visibilitychange", hide);
      wait();
    };
  }, [game]);

  // Whatever happens to the page now, the match is not lost.
  useEffect(() => {
    if (!counts || !tape) return;
    const save = () => game.state !== "line-up" && !end.current.closed && keep(counts.id, tape);
    if (panel) save();
    window.addEventListener("pagehide", save);
    return () => {
      window.removeEventListener("pagehide", save);
      save();
    };
  }, [counts, tape, game, panel]);

  // Full time in a match that counts: the server plays it again from the tape, and pays.
  useEffect(() => {
    if (!over || !counts || !tape || !settle) return;
    let gone = false;
    const played = { matchId: counts.id, version: PLAY_VERSION, tape: tape.toString(), score: { ...game.score } };
    patiently(() => settle(played), () => gone || setBusy(true)).then((r) => {
      if (r.ok || ("again" in r && r.again)) {
        end.current.closed = true;
        forget(counts.id);
      }
      if (gone) return void (r.ok && router.refresh()); // the user is on another page already
      setBusy(false);
      setSettled(r);
      end.current.stale = r.ok;
    });
    return () => void (gone = true);
  }, [over, attempt, counts, settle, tape, game, router]);

  const full = useFullScreen(stage);
  const live = status.at === "live";
  const labels = labelsFor(scene), hint = hintFor(scene);
  const face = scene.face >= 0 ? game.agents[scene.face] : null;
  const me = game.agents[scene.me];
  const career = pro !== undefined, hero = pro === undefined ? null : (own?.team ?? home).cards[pro];
  const exit = career ? { href: "/career", label: "Career" } : { href: "/matches", label: "Match Centre" };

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
            : ["sm:aspect-video sm:max-h-[calc(100dvh-6.5rem)] in-[:fullscreen]:aspect-auto! in-[:fullscreen]:h-dvh! in-[:fullscreen]:max-h-none!", before ? "aspect-[4/3] max-h-[calc(100dvh-9.5rem)]" : "aspect-[4/5] max-h-[calc(100dvh-6.5rem)]"],
        )}
      >
        <div ref={box} className="absolute inset-0" />
        <Waiting status={status} onRetry={retry} className={cn(before && "beside:right-1/2")} />

        {live && !before && <ScoreGraphic teams={teams} score={scene} clock={`${scene.minute}'`} />}
        {live && before && <FaceGraphic face={face} teams={teams} />}
        {live && scene.camera === "kickoff" && <KickoffGraphic teams={teams} ground={ground} />}
        <Wipe n={wipe} />
        {scene.camera === "replay" && <ReplaySign />}

        {live && !panel && scene.camera !== "kickoff" && (
          <>
            {scene.steering && <Bottom stamina={stamina} power={power} map={map} who={me} booked={scene.booked} touch={device === "touch"} />}
            {hint && <p className="pointer-events-none absolute inset-x-0 top-[14%] mx-auto w-fit max-w-[90%] rounded-md bg-slate-950/75 px-3 py-1 text-center text-xs font-bold text-white sm:text-sm">{hint}</p>}
            {device !== "touch" && scene.steering && <ButtonHints labels={labels} device={device} />}
            {(scene.state === "goal" || scene.state === "replay" || scene.state === "card") && <p className="pointer-events-none absolute bottom-3 left-3 rounded bg-slate-950/60 px-2 py-0.5 text-xs font-bold text-white">A: skip</p>}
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
        <div className={cn("p-3 beside:absolute beside:inset-y-0 beside:right-0 beside:flex beside:w-1/2 beside:items-center beside:justify-center beside:bg-gradient-to-l beside:from-black/60 beside:to-transparent md:p-4 lg:p-6", alone && "flex max-h-[68%] min-h-0 shrink-0 beside:max-h-none")}>
          <div role="dialog" aria-labelledby="before-h" className={cn(PANEL, "flex flex-col gap-3 bg-slate-950/90 text-sm beside:max-h-full beside:max-w-lg")}>
            <div>
              <p className="text-xs font-semibold uppercase tracking-[0.2em] text-gold">{hero ? `You are ${hero.name}, number ${hero.number}` : "You play"}</p>
              <h2 id="before-h" className="text-xl font-bold">{home.name} vs {away.normal.name}</h2>
            </div>
            {counts ? (
              <p className="text-xs text-white/80">
                {LEVELS.find((l) => l.value === counts.level)?.label} · {format !== "11v11" && `${formatLabel(format)} · `}{minutes} minutes. {career ? "You are your own player for the whole match, and the others play with you. The better you play, the more your player learns. It counts for coins and XP, too." : "You move the players, and the goals you score are the result: it counts for coins, XP and your record."}
                {updated && <span className="mt-1 block font-semibold text-gold">The game was updated in the meantime, so this match starts again from the beginning.</span>}
              </p>
            ) : (
              <>
                <Choice name="format" legend="Players" value={format} focus={wish.chosen} onChange={(v) => onWish({ format: v as Format, offside: v === "11v11", chosen: true })} options={FORMATS.map((f) => ({ value: f, label: formatLabel(f) }))} />
                <Choice name="level" legend="Level" value={level} onChange={(v) => onWish({ level: v as Level })} options={LEVELS} />
                <Choice name="length" legend="Length" value={String(length)} onChange={(v) => onWish({ length: Number(v) })} options={[...new Set([...LENGTHS, minutes])].sort((a, b) => a - b).map((m) => ({ value: String(m), label: `${m} min` }))} />
                <Choice name="offside" legend="Offside" value={offside ? "on" : "off"} onChange={(v) => onWish({ offside: v === "on" })} options={[{ value: "on", label: "On" }, { value: "off", label: "Off" }]} />
              </>
            )}
            <Help device={device} pro={career} />
            <div className={ACTIONS}>
              <Button className="flex-1 gap-2" disabled={!live} onClick={go}><Play className="size-4" /> {live ? "Kick off" : "Getting ready…"}</Button>
              {alone && <Link href={exit.href} className={buttonVariants({ variant: "outline" })}>{exit.label}</Link>}
            </div>
          </div>
        </div>
      )}

      {!before && (paused || half || over) && (
        <div className="absolute inset-0 z-20 flex items-center justify-center bg-black/60 p-3">
          <div role="dialog" aria-labelledby="panel-h" className={cn(PANEL, "max-h-full max-w-md space-y-3 bg-slate-950/95 motion-safe:animate-in motion-safe:zoom-in-95")}>
            <div className="text-center">
              <h2 id="panel-h" className="text-xs font-semibold uppercase tracking-[0.2em] text-gold">{paused ? "Paused" : half ? (scene.half === 1 ? "Half-time" : "Extra time") : "Full time"}</h2>
              <p className="mt-1 flex items-center justify-center gap-3 text-sm font-bold sm:text-base">
                <span className="min-w-0 flex-1 truncate text-right">{home.name}</span>
                <span className="text-4xl font-black tabular-nums">{scene.home}–{scene.away}</span>
                <span className="min-w-0 flex-1 truncate text-left">{away.normal.name}</span>
              </p>
              {half && scene.half === 2 && <p className="mt-1 text-sm font-semibold text-gold">The next goal wins!</p>}
              {over && <p className="mt-1 text-lg font-black uppercase italic text-gold">{scene.home > scene.away ? "You win!" : scene.home < scene.away ? "You lose" : "A draw"}</p>}
            </div>
            {game.goals.length > 0 && (
              <div className="grid grid-cols-2 gap-4 text-sm">
                <Scorers goals={game.goals.filter((x) => x.side === "home")} />
                <Scorers goals={game.goals.filter((x) => x.side === "away")} right />
              </div>
            )}
            {over && counts && <Reward settled={settled} busy={busy} onRetry={() => { setSettled(null); setAttempt((n) => n + 1); }} />}
            {paused ? <Help device={device} pro={game.pro} /> : <Numbers home={game.stats.home} away={game.stats.away} />}
            {counts && !over && <p className="text-center text-xs text-white/60">If you leave, you can go on from the {exit.label} {career && "page "}on this device.</p>}
            <div className={ACTIONS}>
              {over && counts ? (
                <Button autoFocus className="flex-1 gap-2" disabled={!settled?.ok || leaving} onClick={report}><FileText className="size-4" /> Match report</Button>
              ) : over ? (
                <Button autoFocus className="flex-1 gap-2" onClick={again}><RotateCcw className="size-4" /> Play again</Button>
              ) : (
                <Button autoFocus className="flex-1 gap-2" onClick={go}><Play className="size-4" /> {half && !paused ? (scene.half === 1 ? "Second half" : "Extra time") : "Go on"}</Button>
              )}
              <Link href={exit.href} className={cn(buttonVariants({ variant: "outline" }), "flex-1")}>{over ? exit.label : "Leave the match"}</Link>
            </div>
          </div>
        </div>
      )}
      <p className="sr-only" aria-live="polite">{before ? "" : `${home.name} ${scene.home}, ${away.normal.name} ${scene.away}`}</p>
    </section>
  );
}

/** `focus`: the choice that is made has the focus again after everything was built anew. */
function Choice({ name, legend, value, focus, onChange, options }: { name: string; legend: string; value: string; focus?: boolean; onChange: (v: string) => void; options: { value: string; label: string; hint?: string }[] }) {
  return (
    <fieldset>
      <legend className="mb-1 text-xs font-semibold text-gold">{legend}</legend>
      <div className="flex gap-2">
        {options.map((o) => (
          <label key={o.value} className="flex flex-1 cursor-pointer flex-col rounded-lg border border-white/20 px-2.5 py-1.5 transition has-[:checked]:border-gold has-[:checked]:bg-gold/15 has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring">
            <input type="radio" name={name} value={o.value} checked={value === o.value} autoFocus={focus && value === o.value} onChange={() => onChange(o.value)} className="sr-only" />
            <span className="font-semibold">{o.label}</span>
            {o.hint && <span className="text-[11px] leading-tight text-white/70">{o.hint}</span>}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

/** What a match that counts has brought, or what is still in the way. */
function Reward({ settled, busy, onRetry }: { settled: Settled | null; busy: boolean; onRetry: () => void }) {
  const box = "flex flex-wrap items-center justify-center gap-x-4 gap-y-1 rounded-xl border px-3 py-2 text-center";
  if (!settled) {
    return (
      <p role="status" className={cn(box, "border-white/15 text-sm text-white/80")}>
        <Loader2 className="size-4 motion-safe:animate-spin" /> {busy ? "The server is busy. One moment…" : "The result is being checked…"}
      </p>
    );
  }
  if (!settled.ok) {
    const again = "again" in settled && settled.again;
    return (
      <div role="alert" className={cn(box, "border-gold/50 bg-gold/10 text-sm")}>
        <p>{settled.message}</p>
        <Button size="sm" variant="outline" onClick={() => (again ? window.location.reload() : onRetry())}>{again ? "Play it again" : "Try again"}</Button>
      </div>
    );
  }
  return (
    <>
      {settled.career && <Progress did={settled.career} />}
      <div role="status" className={cn(box, "border-gold/40 bg-gold/10 text-lg font-bold")}>
        {settled.rewarded ? (
          <>
            <Coins amount={settled.coins} className="text-gold" />
            <span className="text-primary">+{settled.xp} XP</span>
            {settled.level && <span className="rounded-full bg-gold px-3 py-0.5 text-sm font-black text-black">Level up! Now level {settled.level}</span>}
          </>
        ) : (
          <p className="text-sm font-normal text-white/80">Saved. No coins this time: today&apos;s paid matches are used up.</p>
        )}
      </div>
    </>
  );
}

/** What the match has brought the user's own player. */
function Progress({ did }: { did: CareerGain }) {
  const facts = [did.motm && "Man of the match", did.goals > 0 && `${did.goals} ${did.goals === 1 ? "goal" : "goals"}`, did.assists > 0 && `${did.assists} ${did.assists === 1 ? "assist" : "assists"}`].filter(Boolean);
  return (
    <div className="flex items-center gap-3 rounded-xl border border-white/15 bg-white/5 px-3 py-2 text-left">
      <Rating value={did.rating} className="h-11 w-14 text-2xl" />
      <span className="min-w-0 flex-1">
        <span className="block truncate font-bold">{did.name}</span>
        <span className="block text-xs text-white/70">{facts.length ? facts.join(" · ") : "Your mark for this match"}</span>
      </span>
      <span className="text-right text-xs">
        <span className="block text-base font-bold text-gold">+{did.xp} career XP</span>
        {did.points > 0 ? <span className="font-semibold text-primary">+{did.points} skill {did.points === 1 ? "point" : "points"}!</span> : did.left > 0 && <span className="text-white/70">{did.left} skill {did.left === 1 ? "point" : "points"} to spend</span>}
      </span>
    </div>
  );
}
