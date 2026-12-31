"use client";

import { Box, Maximize, Minimize } from "lucide-react";
import dynamic from "next/dynamic";
import { useMemo, useRef, useState, useSyncExternalStore } from "react";

import { StadiumIllustration } from "@/components/game/stadium-illustration";
import { useFullScreen } from "@/components/match/full-screen";
import { Button } from "@/components/ui/button";
import { DESIGN_INFO, groundTier, stadiumLevel } from "@/lib/game/stadium";
import { graphicsCard, levelFor } from "@/lib/match3d/device";
import type { Ground } from "@/lib/match3d/ground";
import { FORMATS, type Format } from "@/lib/match3d/pitch";
import { cn } from "@/lib/utils";
import { formatLabel } from "@/lib/validation/league";

import type { View } from "./tour";

const Ground3D = dynamic(() => import("./ground-3d"), { ssr: false });

const VIEW_LABELS: Record<View, string> = { around: "Around", stand: "Stand", pitch: "Pitch", air: "From above" };
const noSubscribe = () => () => {};
/** "none": no 3D here. "ask": a phone, a weak computer or a paid connection: only when asked for. */
function ability(): "none" | "ask" | "now" {
  const card = graphicsCard();
  if (card === null) return "none";
  const saving = (navigator as { connection?: { saveData?: boolean } }).connection?.saveData;
  return saving || window.matchMedia("(pointer: coarse)").matches || levelFor(card, navigator.hardwareConcurrency ?? 8) < 2 ? "ask" : "now";
}

const PILL = "rounded-full px-3 py-1.5 text-xs font-semibold transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary";

/** The home ground: in 3D where the device can, with the drawing in its place until then. */
export function GroundView({ ground, club, supporters, preview }: { ground: Ground; club: string; supporters: string; /** A style that is only being tried out. */ preview: boolean }) {
  const can = useSyncExternalStore(noSubscribe, ability, () => "none" as const);
  const [asked, setAsked] = useState<boolean | null>(null);
  const [format, setFormat] = useState<Format>("11v11"), [view, setView] = useState<View>("around");
  const on = can !== "none" && (asked ?? can === "now");
  const box = useRef<HTMLElement>(null), full = useFullScreen(box);
  // The same ground again (another render of the page) is no reason to build it anew.
  const id = JSON.stringify(ground), same = useMemo(() => JSON.parse(id) as Ground, [id]);
  const tier = groundTier(stadiumLevel(ground.levels));

  return (
    <section ref={box} aria-label="Your ground" className="relative overflow-hidden rounded-3xl border bg-gradient-to-b from-slate-950 via-slate-900 to-emerald-950/60 shadow-2xl fullscreen:rounded-none">
      <div className={cn("relative", on && "aspect-[4/5] sm:aspect-video in-[:fullscreen]:aspect-auto! in-[:fullscreen]:h-dvh")}>
        <div key={id} className={cn("motion-safe:animate-in motion-safe:fade-in motion-safe:zoom-in-95 motion-safe:duration-700", on && "absolute inset-0 flex items-center opacity-40")}>
          <StadiumIllustration levels={ground.levels} design={ground.design} title={`${ground.name}: ${tier}, ${DESIGN_INFO[ground.design].label} style, ${supporters} supporters`} />
        </div>
        {on && <Ground3D key={id + format} ground={same} club={club} format={format} view={view} onFail={() => setAsked(false)} />}
      </div>
      <div className="pointer-events-none absolute left-3 top-3 flex flex-wrap gap-1.5 text-xs font-semibold text-white sm:left-5 sm:top-5">
        <span className="rounded-full bg-black/50 px-3 py-1 backdrop-blur">{tier} · {DESIGN_INFO[ground.design].label}</span>
        {preview && <span role="status" className="rounded-full bg-gold px-3 py-1 text-slate-950">Preview: not saved yet</span>}
      </div>
      {can !== "none" && !on && (
        <Button onClick={() => setAsked(true)} className="absolute bottom-3 right-3 gap-1.5 sm:bottom-5 sm:right-5"><Box className="size-4" /> See it in 3D</Button>
      )}
      {on && (
        <>
          <div className="absolute inset-x-3 bottom-3 flex flex-wrap items-center justify-between gap-2 sm:inset-x-5 sm:bottom-5">
            <div role="group" aria-label="Camera" className="flex flex-wrap gap-1 rounded-3xl bg-black/50 p-1 text-white backdrop-blur">
              {(Object.keys(VIEW_LABELS) as View[]).map((v) => (
                <button key={v} type="button" aria-pressed={view === v} onClick={() => setView(v)} className={cn(PILL, view === v ? "bg-white text-slate-950" : "hover:bg-white/15")}>{VIEW_LABELS[v]}</button>
              ))}
            </div>
            <div role="group" aria-label="Players" className="flex gap-1 rounded-3xl bg-black/50 p-1 text-white backdrop-blur">
              {FORMATS.map((f) => (
                <button key={f} type="button" aria-pressed={format === f} onClick={() => setFormat(f)} className={cn(PILL, format === f ? "bg-white text-slate-950" : "hover:bg-white/15")}>{formatLabel(f)}</button>
              ))}
            </div>
          </div>
          {full.can && (
            <button type="button" onClick={full.toggle} aria-label={full.full ? "Leave full screen" : "Full screen"} className="absolute right-3 top-3 rounded-full bg-black/50 p-2 text-white backdrop-blur hover:bg-black/70 sm:right-5 sm:top-5">
              {full.full ? <Minimize className="size-4" /> : <Maximize className="size-4" />}
            </button>
          )}
        </>
      )}
    </section>
  );
}
