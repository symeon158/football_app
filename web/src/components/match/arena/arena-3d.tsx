"use client";

import { useEffect, useRef, useState } from "react";

import type { LiveEvent } from "@/lib/engine/live";
import type { Ground } from "@/lib/match3d/ground";
import { Director, type Focus, type Highlight, type Side, type Slot } from "@/lib/match3d/director";
import { Playback } from "@/lib/match3d/playback";
import { cn } from "@/lib/utils";

import { Banner, FaceGraphic, KickoffGraphic, MuteButton, ReplaySign, ScoreGraphic, useSound, Waiting, Wipe, type Headline } from "./graphics";
import { prefersCalm, useShow } from "./use-show";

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
  ground?: Ground;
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

/** What the TV graphics show (changes a few times a minute, not every frame). */
type Graphics = { shot: string; face: number };

const headlineFor = (h: Highlight | null, id: number): Headline => {
  if (h?.kind === "goal") return { id, text: h.penalty ? "Penalty goal!" : "Goal!", sub: h.scorer, goal: true };
  if (h?.kind === "save") return { id, text: "Saved!", sub: h.penalty ? "Penalty saved" : null, goal: false };
  return { id, text: h?.kind === "blocked" ? (h.how ?? "Blocked!") : "So close!", sub: null, goal: false };
};

/** From this window width on, the pre-match panel sits beside the teams (see `PreMatch`). */
const BESIDE = 768;

export default function Arena3D(props: ArenaProps) {
  // The line-ups are fixed for the match; a substitute takes over a position. Director and playback
  // live outside the 3D view, so a rebuilt view carries on (no goals acted out twice).
  const [director] = useState(() => new Director(props.homeSlots, props.awaySlots, props.homeNames, props.awayNames));
  const [playback] = useState(() => new Playback(director));
  const sound = useSound();
  const [banner, setBanner] = useState<Headline | null>(null);
  const [graphics, setGraphics] = useState<Graphics>({ shot: "broadcast", face: -1 });
  const [wipe, setWipe] = useState(0);
  /** What the last frame has seen. */
  const seen = useRef({ bannerLeft: 0, cuts: director.cuts, shot: "", face: -1 });

  const { homeTeam, awayTeam, homeColor, awayColor, ground } = props;
  const teams = { homeTeam, awayTeam, homeColor, awayColor };
  const { box, show, status, retry } = useShow(
    director,
    { ...teams, ground },
    (delta, view) => {
      const was = seen.current;
      playback.advance(delta, props, view !== null, {
        onStep: (dt) => view?.step(director.liningUp ? delta : dt),
        onSound: sound.play,
        onOutcome: (h) => {
          was.bannerLeft = h?.kind === "goal" ? 2.4 : 1.3;
          setBanner(headlineFor(h, director.outcomes));
        },
      });
      if (was.bannerLeft > 0 && (was.bannerLeft -= delta) <= 0) setBanner(null);
      if (director.cuts !== was.cuts) {
        was.cuts = director.cuts;
        setWipe((n) => n + 1);
      }
      if (view) {
        view.update(delta, playback.sceneDt, { aside: !props.started && window.innerWidth >= BESIDE ? 0.5 : 0, calm: prefersCalm() });
        view.draw(delta);
      }
      const face = view?.crew.face ?? -1;
      if (director.camera !== was.shot || face !== was.face) {
        was.shot = director.camera;
        was.face = face;
        setGraphics({ shot: director.camera, face });
      }
    },
    () => props.onBusy(true), // the match waits for the viewer's answer
  );

  // A substitution: the new player's name on the shirt, and another face.
  const lineUp = props.homeNames.join("|");
  useEffect(() => {
    lineUp.split("|").forEach((name, i) => {
      if (director.substitute(i, name, 12 + i)) show.current?.substituted(i);
    });
  }, [lineUp, director, show]);

  const live = status.at === "live";

  return (
    <div
      className={cn(
        "relative w-full overflow-hidden bg-[radial-gradient(ellipse_at_50%_120%,#14532d_0%,#0b1a33_55%,#050912_100%)]",
        // Upright phones get a tall picture (bigger players, room for the buttons); it always fits the window.
        "sm:aspect-video in-[:fullscreen]:aspect-auto! in-[:fullscreen]:h-dvh! in-[:fullscreen]:max-h-none!",
        props.started ? "aspect-[4/5] max-h-[calc(100dvh-6.5rem)]" : "aspect-square max-h-[calc(100dvh-9.5rem)]",
      )}
    >
      <div ref={box} className="absolute inset-0" />

      <Waiting status={status} onRetry={retry} onFail={{ label: "Classic view", go: () => props.onFail?.() }} className={cn(!props.started && "md:right-1/2")} />

      {props.started && <ScoreGraphic teams={teams} score={props.score} clock={`${props.clock}'`} className={cn(props.focus && "@max-4xl:hidden")} />}
      {live && !props.started && <FaceGraphic face={graphics.face >= 0 ? director.agents[graphics.face] : null} teams={teams} />}
      {live && props.started && graphics.shot === "kickoff" && <KickoffGraphic teams={teams} ground={ground} />}
      <Wipe n={wipe} />
      {graphics.shot === "replay" && <ReplaySign />}
      <Banner news={banner} />
      <MuteButton muted={sound.muted} onToggle={sound.toggle} className="absolute right-2 top-2 z-10" />
    </div>
  );
}
