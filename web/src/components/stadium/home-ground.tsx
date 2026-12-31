"use client";

import { useState } from "react";

import type { StadiumDesign } from "@/lib/game/stadium";
import type { Ground } from "@/lib/match3d/ground";

import { GroundView } from "./ground-view";
import { StadiumIdentity } from "./stadium-controls";

/** Name, area and style of the ground above the ground itself: a style that is picked is tried out there at once. */
export function HomeGround({ ground, club, supporters }: { ground: Ground; club: string; supporters: string }) {
  const [trying, setTrying] = useState<StadiumDesign | null>(null);
  return (
    <>
      <header className="space-y-1">
        <p className="text-xs font-medium uppercase tracking-[0.2em] text-primary">Home ground</p>
        <StadiumIdentity name={ground.name} area={ground.area} design={ground.design} levels={ground.levels} onTry={setTrying} />
      </header>
      <GroundView ground={{ ...ground, design: trying ?? ground.design }} club={club} supporters={supporters} preview={trying !== null && trying !== ground.design} />
    </>
  );
}
