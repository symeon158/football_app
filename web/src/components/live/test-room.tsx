"use client";

import dynamic from "next/dynamic";
import { useEffect, useState } from "react";

import { testDesk } from "@/lib/live/desk";
import type { Way } from "@/lib/live/link";
import { Room, type RoomState } from "@/lib/live/room";
import type { PlayTeam } from "@/lib/play/team";

const LiveArena = dynamic(() => import("./live-arena"), { ssr: false });

/** Two devices with the same room name play one match. Only to try out the connection: nothing is stored, nothing is paid. */
export function TestRoom({ name, host, team, seed, minutes, only }: { name: string; host: boolean; team: PlayTeam; seed: number; minutes: number; only?: Way }) {
  const [state, setState] = useState<{ room: Room; now: RoomState } | null>(null);
  // The match stays as it was arranged, whatever the page is told afterwards.
  const [terms] = useState({ team, seed, minutes });
  useEffect(() => {
    const room: Room = new Room(host ? "home" : "away", terms.team, terms, (now) => setState({ room, now }), only);
    void room.enter(testDesk(name));
    return () => {
      room.close();
      setState(null);
    };
  }, [name, host, terms, only]);

  const now = state?.now;
  if (state && now?.at === "ready") return <LiveArena room={state.room} ready={now} />;
  return (
    <p role="status" className="rounded-2xl border bg-card/70 p-6 text-center">
      {now?.at === "failed" ? now.why : now?.at === "connecting" ? "Found the other player. Connecting…" : "Waiting for the other player…"}
    </p>
  );
}
