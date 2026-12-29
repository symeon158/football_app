"use client";

import { Check, Copy, Loader2, Share2 } from "lucide-react";
import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import { useEffect, useEffectEvent, useState, useSyncExternalStore, useTransition } from "react";

import { closeLive } from "@/app/(game)/matches/live/actions";
import { Button } from "@/components/ui/button";
import type { LiveRoomData } from "@/lib/data/live";
import { roomDesk } from "@/lib/live/desk";
import type { Way } from "@/lib/live/link";
import { Room, type Ending, type RoomState } from "@/lib/live/room";
import { cn } from "@/lib/utils";

const LiveArena = dynamic(() => import("./live-arena"), { ssr: false });

const WHY: Record<Ending, (other: string) => string> = {
  left: (other) => `${other} has left the match.`,
  reloaded: (other) => `${other} has loaded the page again, so the match can't go on.`,
  version: () => "The game has just been updated. Reload this page, both of you.",
  server: () => "No connection to the server. Check your internet and try again.",
};
const dice = () => crypto.getRandomValues(new Uint32Array(1))[0];

/** The waiting room of a live match, and then the match. Whoever comes back from a match starts here again. */
export function LiveRoom({ data, only }: { data: LiveRoomData; only?: Way }) {
  const router = useRouter();
  const [attempt, setAttempt] = useState(0);
  const [now, setNow] = useState<{ room: Room; state: RoomState } | null>(null);
  const { id, side, fixture } = data, other = (side === "home" ? data.guest : data.host) ?? data.invited ?? "your friend";
  const arrange = useEffectEvent((room: Room) => fixture && room.arrange(fixture));

  useEffect(() => {
    // (The first match has the dice of the server.)
    const room: Room = new Room(side, { onState: (state) => setNow({ room, state }), onGuest: () => router.refresh(), dice: attempt ? dice : undefined, only });
    arrange(room);
    void room.enter(roomDesk(id));
    const bye = () => room.bye();
    window.addEventListener("pagehide", bye);
    return () => {
      window.removeEventListener("pagehide", bye);
      room.close();
      setNow(null);
    };
  }, [id, side, attempt, only, router]);
  const room = now?.room;
  useEffect(() => {
    if (room && fixture) room.arrange(fixture);
  }, [room, fixture]);

  const again = () => setAttempt((n) => n + 1);
  const state = now?.state;
  if (now && state?.at === "match") return <LiveArena room={now.room} match={state} onAgain={again} />;
  if (state?.at === "ended") {
    return (
      <div role="alert" className={cn(BOX, "space-y-4 text-center")}>
        <p className="font-semibold">{WHY[state.why](other)}</p>
        <Button onClick={() => (state.why === "version" ? window.location.reload() : again())}>{state.why === "version" ? "Reload the page" : "Back to the waiting room"}</Button>
      </div>
    );
  }
  const lobby = state?.at === "lobby" ? state : null, connecting = state?.at === "connecting";
  return (
    <div className={cn(BOX, "space-y-5")}>
      <ul className="grid gap-3 sm:grid-cols-2">
        <Player name={side === "home" ? data.host : (data.guest ?? "You")} team={fixture?.[side].name} you here ready={connecting || (lobby?.ready ?? false)} />
        <Player name={other} team={fixture?.[side === "home" ? "away" : "home"].name} here={connecting || (lobby?.here ?? false)} ready={connecting || (lobby?.theyReady ?? false)} />
      </ul>
      {side === "home" && !fixture ? (
        <Invite id={id} invited={data.invited} />
      ) : (
        <>
          <Button size="lg" className="w-full gap-2" variant={lobby?.ready ? "outline" : "default"} disabled={!lobby || !fixture} onClick={() => now?.room.setReady(!lobby?.ready)}>
            {connecting ? <><Loader2 className="size-4 motion-safe:animate-spin" /> Connecting…</> : lobby?.ready ? "Wait, I need a moment" : "I'm ready"}
          </Button>
          <p role="status" className="text-center text-sm text-muted-foreground">
            {connecting ? "Both are ready. The match is about to start." : !lobby?.here ? `Waiting for ${other} to open this page.` : lobby.ready ? `Waiting until ${other} is ready too.` : lobby.theyReady ? `${other} is ready!` : "The match starts when both of you are ready."}
          </p>
        </>
      )}
      <p className="border-t pt-4 text-xs text-muted-foreground">
        {data.minutes} minutes{data.league ? ` · ${data.league.name}` : ""} · You play towards the {side === "home" ? "right" : "left"}. Live matches are just for fun for now: no coins, no records and no league points.
        For a fast match your two devices connect directly, which lets each see the other&apos;s internet (IP) address, so play with people you know.
      </p>
    </div>
  );
}

const BOX = "mx-auto w-full max-w-2xl rounded-2xl border bg-card/70 p-5 backdrop-blur sm:p-6";

function Player({ name, team, you, here, ready }: { name: string; team?: string; you?: boolean; here: boolean; ready: boolean }) {
  return (
    <li className={cn("flex items-center gap-3 rounded-xl border p-3", ready && "border-primary bg-primary/10")}>
      <span aria-hidden className={cn("size-2.5 shrink-0 rounded-full", here ? "bg-primary" : "bg-muted-foreground/40")} />
      <span className="min-w-0 flex-1">
        <span className="block truncate font-semibold">{name}{you && <span className="ml-1.5 text-[10px] font-semibold uppercase text-primary">you</span>}</span>
        {team && <span className="block truncate text-xs text-muted-foreground">{team}</span>}
      </span>
      <span className={cn("text-xs font-semibold", ready ? "text-primary" : "text-muted-foreground")}>{ready ? "Ready" : here ? "Here" : "Not here yet"}</span>
    </li>
  );
}

const never = () => () => {};

/** The link, and the ways to send it. The phone's own share menu knows all the messengers. */
function Invite({ id, invited }: { id: string; invited: string | null }) {
  const link = useSyncExternalStore(never, () => `${window.location.origin}/matches/live/${id}`, () => "");
  const canShare = useSyncExternalStore(never, () => typeof navigator.share === "function", () => false);
  const [copied, setCopied] = useState(false);
  const [pending, start] = useTransition();
  return (
    <div className="space-y-3">
      <p className="text-sm">
        {invited ? <><span className="font-semibold">{invited}</span> sees your invitation in the league and in the Match Centre. You can also send them this link:</> : "Send this link to a friend. The first one to accept plays against you."}
      </p>
      <code className="block select-all break-all rounded-lg bg-muted/40 px-3 py-2 text-xs">{link}</code>
      <div className="flex flex-wrap gap-2">
        {canShare && <Button className="gap-1.5" onClick={() => void navigator.share({ title: "Football Legends", text: "Play a live match against me!", url: link }).catch(() => {})}><Share2 className="size-4" /> Send</Button>}
        <Button variant="outline" className="gap-1.5" onClick={() => void navigator.clipboard?.writeText(link).then(() => setCopied(true), () => {})}>
          {copied ? <Check className="size-4" /> : <Copy className="size-4" />} {copied ? "Copied" : "Copy link"}
        </Button>
        <Button variant="ghost" disabled={pending} onClick={() => start(async () => void (await closeLive(id)))}>Cancel invitation</Button>
      </div>
      <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="size-4 motion-safe:animate-spin" /> Keep this page open. It tells you when your friend is here (the invitation ends after two hours).</p>
    </div>
  );
}
