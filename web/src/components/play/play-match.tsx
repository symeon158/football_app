"use client";

import { MonitorOff } from "lucide-react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useSyncExternalStore } from "react";

import { settlePlayed } from "@/app/(game)/matches/actions";
import { EmptyState } from "@/components/dashboard/panel";
import { buttonVariants } from "@/components/ui/button";
import { graphicsCard } from "@/lib/match3d/device";

import type { PlayArenaProps } from "./play-arena";

const Loading = () => <div className="aspect-[4/3] max-h-[calc(100dvh-9.5rem)] w-full animate-pulse rounded-2xl bg-emerald-950 sm:aspect-video sm:max-h-[calc(100dvh-6.5rem)]" />;
/** The stadium is loaded only on the pages that show it, and only in the browser. */
const PlayArena = dynamic(() => import("./play-arena"), { ssr: false, loading: Loading });
const noSubscribe = () => () => {};
const hasWebGL = () => graphicsCard() !== null;

export function PlayMatch(props: Omit<PlayArenaProps, "settle">) {
  const possible = useSyncExternalStore(noSubscribe, hasWebGL, () => true);
  if (possible) return <PlayArena {...props} settle={settlePlayed} />;
  return (
    <EmptyState
      icon={<MonitorOff className="size-5" />}
      title="This browser can't show 3D"
      body="To move the players yourself, turn on graphics acceleration in your browser or try another device. You can still play the other matches here."
      action={<Link href="/matches" className={buttonVariants()}>Match Centre</Link>}
    />
  );
}
