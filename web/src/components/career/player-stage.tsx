"use client";

import { RotateCcw, Shirt } from "lucide-react";
import dynamic from "next/dynamic";
import { useState, useSyncExternalStore } from "react";

import { graphicsCard } from "@/lib/match3d/device";
import { cn } from "@/lib/utils";

import type { Aim, Wear } from "./model";

/** Three.js is loaded only where a player is shown, and only in the browser. */
const Player3D = dynamic(() => import("./player-3d"), { ssr: false });
const noSubscribe = () => () => {};
const hasWebGL = () => graphicsCard() !== null;

/** The player on his stage. Without 3D: his shirt. */
export function PlayerStage({ club, wear, aim = "all", onFaces, className }: { club: string; wear: Wear; /** What the page wants to show; the user can always look at the back. */ aim?: Aim; onFaces?: (faces: string[]) => void; className?: string }) {
  const can = useSyncExternalStore(noSubscribe, hasWebGL, () => true);
  const [stopped, setStopped] = useState(false), [back, setBack] = useState(false);
  const on = can && !stopped;
  return (
    <div className={cn("relative overflow-hidden rounded-3xl border bg-[radial-gradient(ellipse_at_50%_110%,#1f7a46_0%,#0d2b3e_45%,#070d18_100%)]", className)}>
      {on ? (
        <Player3D club={club} wear={wear} aim={aim === "all" && back ? "back" : aim} onFaces={onFaces} onFail={() => setStopped(true)} />
      ) : (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-1 text-white">
          <Shirt className="size-28 text-primary/70" strokeWidth={1} aria-hidden />
          <span className="text-4xl font-black tabular-nums">{wear.number}</span>
          <span className="max-w-full truncate px-4 text-sm font-bold uppercase tracking-widest">{wear.name || "Your player"}</span>
        </div>
      )}
      {on && aim === "all" && (
        <button type="button" aria-pressed={back} onClick={() => setBack(!back)} className="absolute bottom-3 right-3 inline-flex items-center gap-1.5 rounded-full bg-black/50 px-3 py-1.5 text-xs font-semibold text-white backdrop-blur hover:bg-black/70 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary">
          <RotateCcw className="size-3.5" /> {back ? "Front" : "Name and number"}
        </button>
      )}
    </div>
  );
}
