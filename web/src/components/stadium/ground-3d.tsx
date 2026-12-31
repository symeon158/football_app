"use client";

import { useEffect, useMemo, useRef, useState } from "react";

import { Waiting } from "@/components/match/arena/graphics";
import { prefersCalm, useShow } from "@/components/match/arena/use-show";
import { SERIES_COLORS } from "@/components/players/series-colors";
import { planFor, type Ground } from "@/lib/match3d/ground";
import { PITCHES, type Format } from "@/lib/match3d/pitch";
import { TICK } from "@/lib/play/ball";
import { kickabout } from "@/lib/play/kickabout";

import { Tour, type View } from "./tour";

/** The home ground in 3D with a match going on: drag to look round. Another ground or format needs a new one (`key`). */
export default function Ground3D({ ground, club, format, view, onFail }: { ground: Ground; club: string; format: Format; view: View; onFail: () => void }) {
  const [{ game, step }] = useState(() => kickabout(club, "Visitors", format));
  const tour = useMemo(() => new Tour(planFor(PITCHES[format], ground)), [format, ground]);
  useEffect(() => tour.show(view), [tour, view]);
  const visible = useRef(true), rest = useRef(0), drag = useRef<{ id: number; x: number; y: number } | null>(null);

  const { box, status, retry } = useShow(
    game,
    { homeTeam: club, awayTeam: "Visitors", homeColor: SERIES_COLORS[0], awayColor: SERIES_COLORS[1], ground },
    (delta, show) => {
      if (!show || !visible.current) return;
      show.crew.guide ??= tour.guide;
      tour.calm = prefersCalm();
      rest.current += Math.min(delta, 0.1);
      let passed = 0;
      for (; rest.current >= TICK; rest.current -= TICK) {
        step();
        show.step(TICK * game.timeScale);
        passed += TICK;
      }
      game.blend(rest.current / TICK);
      game.takeCues();
      show.update(delta, passed, { aside: 0 });
      show.draw(delta);
    },
  );
  // Nothing is drawn while nobody can see it.
  useEffect(() => {
    const host = box.current;
    if (!host) return;
    const seen = new IntersectionObserver((all) => void (visible.current = all[all.length - 1].isIntersecting), { rootMargin: "80px" });
    seen.observe(host);
    return () => seen.disconnect();
  }, [box]);

  return (
    <div
      className="absolute inset-0 cursor-grab touch-pan-y select-none active:cursor-grabbing"
      onPointerDown={(e) => {
        if (e.button) return;
        drag.current = { id: e.pointerId, x: e.clientX, y: e.clientY };
        e.currentTarget.setPointerCapture(e.pointerId);
      }}
      onPointerMove={(e) => {
        const d = drag.current;
        if (d?.id !== e.pointerId) return;
        tour.turn((e.clientX - d.x) / e.currentTarget.clientWidth, (e.clientY - d.y) / e.currentTarget.clientHeight);
        d.x = e.clientX;
        d.y = e.clientY;
      }}
      onPointerUp={() => (drag.current = null)}
      onPointerCancel={() => (drag.current = null)}
    >
      <div ref={box} data-ground={status.at} className="absolute inset-0" />
      <Waiting status={status} onRetry={retry} onFail={{ label: "Show the drawing", go: onFail }} className="pb-24 sm:pb-20" />
    </div>
  );
}
