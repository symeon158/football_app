"use client";

import { Check, Copy, Loader2, Share2, UserPlus, X } from "lucide-react";
import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import { useEffect, useEffectEvent, useRef, useState, useSyncExternalStore, useTransition } from "react";

import { leaveCrew, loadCrew, startCrew } from "@/app/(game)/career/friends/actions";
import { ChatPanel, type Line, type Talk } from "@/components/live/chat";
import { InviteFriends } from "@/components/friends/invite-friends";
import { Button } from "@/components/ui/button";
import type { CrewData, CrewMember } from "@/lib/data/crew";
import { Crew, type CrewEnding, type CrewState } from "@/lib/live/crew";
import { crewDesk } from "@/lib/live/desk";
import type { Way } from "@/lib/live/link";
import type { VoiceView } from "@/lib/live/voice";
import { Voices } from "@/lib/live/voices";
import { mostFriends } from "@/lib/play/career";
import { mayBegin } from "@/lib/play-time";
import { cn } from "@/lib/utils";
import { formatLabel } from "@/lib/validation/league";

const CrewArena = dynamic(() => import("./crew-arena"), { ssr: false });

const WHY: Record<CrewEnding, (host: string) => string> = {
  left: (host) => `${host} has left. The match ran on their device, so it can't go on, and it doesn't count.`,
  gone: (host) => `No connection to ${host} any more, so the match can't go on. It doesn't count.`,
  version: () => "The game has just been updated. Reload this page, all of you.",
  server: () => "No connection to the server. Check your internet and try again.",
  elsewhere: () => "You have opened this room in another tab or on another device. It goes on there.",
  out: (host) => `${host} has given your place in the team to somebody else.`,
};
const LIST = new Intl.ListFormat("en");
const SILENT: VoiceView = { state: "off", muted: false, theyWant: false, theyMuted: false, problem: null };
/** So many lines of the chat are kept on the screen. */
const LINES = 50;

/** Where friends meet to play in one team, and then the match. Whoever comes back from a match starts here again. */
export function CrewRoom({ data, only }: { data: CrewData; only?: Way }) {
  const router = useRouter(), { id, me, host, members, running } = data, leads = me === host;
  /** `aside`: my user has left a match that still goes on. */
  const [visit, setVisit] = useState({ n: 0, aside: false });
  const [now, setNow] = useState<{ crew: Crew; state: CrewState } | null>(null);
  const [problem, setProblem] = useState<string | null>(null), [pending, start] = useTransition();
  const nameOf = (who: string) => members.find((m) => m.userId === who)?.username ?? "A friend", boss = nameOf(host);

  const [lines, setLines] = useState<Line[]>([]), [hidden, setHidden] = useState(false), count = useRef(0);
  const add = (mine: boolean, text: string, who?: string) => setLines((l) => [...l.slice(1 - LINES), { id: ++count.current, mine, text, who }]);
  const heard = useEffectEvent((who: string, text: string) => add(false, text, nameOf(who)));

  // Voice belongs to the page, not to one match: it goes on after "Play again".
  const inRoom = useRef<Crew | null>(null), voices = useRef<Voices | null>(null);
  const [voice, setVoice] = useState<{ view: VoiceView; line: Voices | null }>({ view: SILENT, line: null });
  useEffect(() => {
    const v: Voices = new Voices({ me, onChange: (view) => setVoice({ view, line: v }), send: (to, m) => inRoom.current?.voice(to, m) });
    voices.current = v;
    setVoice({ view: v.view, line: v });
    const bye = () => v.leave();
    window.addEventListener("pagehide", bye);
    return () => {
      window.removeEventListener("pagehide", bye);
      v.leave(); // (before the room below is closed, so that the others hear it)
      voices.current = null;
    };
  }, [id, me]);

  const lastMatch = useEffectEvent(() => running);
  const met = useEffectEvent((who: string[]) => {
    voices.current?.people(who);
    if (who.some((w) => !members.some((m) => m.userId === w))) router.refresh();
  });
  useEffect(() => {
    const crew: Crew = new Crew({
      me, host, only, aside: visit.aside,
      onState: (state) => setNow({ crew, state }),
      onFriends: met, onChat: heard, onVoice: (from, m) => voices.current?.hear(from, m), onProblem: setProblem,
      // (Only a page that has just been opened can have been in the middle of a match.)
      running: visit.n === 0 ? lastMatch() : null,
      kickoff: async (who) => {
        const r = await startCrew(id, who);
        return r.ok ? r.match : r.message;
      },
      load: async (match) => {
        const r = await loadCrew(match);
        return r.ok ? r.match : r.message;
      },
    });
    inRoom.current = crew;
    void crew.enter(crewDesk(id));
    const bye = () => crew.hide();
    window.addEventListener("pagehide", bye);
    return () => {
      window.removeEventListener("pagehide", bye);
      crew.close();
      setNow(null);
    };
  }, [id, me, host, visit, only]);

  const state = now?.state, back = (aside = false) => {
    mayBegin(); // (the room is no match any more: if the time for today is up, this is where it ends)
    setVisit((v) => ({ n: v.n + 1, aside }));
  };
  const talk: Talk = {
    lines, hidden, hide: setHidden, voice, many: true, other: "your friends",
    say: (text) => {
      const sent = now?.crew.chat(text) ?? false;
      if (sent) add(true, text.trim());
      return sent;
    },
  };
  if (now && state?.at === "match") {
    return <CrewArena key={state.match.id} crew={now.crew} state={state} names={state.match.players.map(nameOf)} talk={talk} onLeave={(over) => back(!over && !leads)} />;
  }
  if (state?.at === "ended") {
    const { why } = state;
    return (
      <div role="alert" className={cn(BOX, "space-y-4 text-center")}>
        <p className="font-semibold">{WHY[why](boss)}</p>
        {why === "out" ? <Button onClick={() => router.push("/career")}>Career</Button> : <Button onClick={() => (why === "version" ? window.location.reload() : back())}>{why === "version" ? "Reload the page" : why === "elsewhere" ? "Go on here instead" : "Back to the room"}</Button>}
      </div>
    );
  }

  const lobby = state?.at === "lobby" ? state : null, friends = lobby?.friends ?? [], seen = (who: string) => friends.find((f) => f.who === who);
  const ready = friends.filter((f) => f.ready && members.some((m) => m.userId === f.who)), late = friends.filter((f) => !f.ready), size = mostFriends(data.format), free = size - members.length;
  const playing = !leads && Boolean(seen(host)?.playing);
  const kick = (m: CrewMember) => start(async () => {
    const r = await leaveCrew(id, m.username);
    if (r.ok) now?.crew.sendAway(m.userId);
    else setProblem(r.message ?? null);
  });
  const says = !lobby ? "One moment…"
    : lobby.busy ? "To the pitch…"
      : playing && !visit.aside ? `${boss} is in a match right now. You can join the next one.`
        : playing ? "The match is still on, and the computer plays for you."
          : leads ? (friends.length === 0 ? "Keep this page open. It tells you when your friends are here." : late.length > 0 ? `Waiting until ${LIST.format(late.map((f) => nameOf(f.who)))} ${late.length > 1 ? "are" : "is"} ready.` : "Everybody is ready!")
            : !seen(host) ? `Waiting for ${boss} to open this page.` : lobby.ready ? `${boss} kicks off as soon as everybody is ready.` : "Tell your friends when you are ready.";
  return (
    <div className={cn(BOX, "space-y-5")}>
      <ul aria-label="The team" className="grid gap-3 sm:grid-cols-2">
        {members.map((m) => {
          const f = seen(m.userId), mine = m.userId === me;
          return <Player key={m.userId} member={m} you={mine} host={m.userId === host} status={mine ? (lobby?.ready ? "Ready" : "Here") : !f ? "Not here" : f.old ? "Has to reload the page" : f.playing ? "On the pitch" : f.ready ? "Ready" : "Here"} onKick={leads && !mine && !pending ? () => kick(m) : undefined} />;
        })}
        {Array.from({ length: Math.max(0, free) }, (_, i) => (
          <li key={i} className="flex items-center gap-3 rounded-xl border border-dashed p-3 text-sm text-muted-foreground"><UserPlus className="size-5 shrink-0" /> Free place</li>
        ))}
      </ul>

      {free > 0 && <Invite id={id} code={data.code} members={members} />}

      <div className="space-y-3">
        {leads ? (
          <Button size="lg" className="h-11 w-full gap-2 text-base" disabled={!lobby || lobby.busy || ready.length === 0 || late.length > 0} onClick={() => { setProblem(null); void now?.crew.start(); }}>
            {lobby?.busy ? <><Loader2 className="size-4 motion-safe:animate-spin" /> To the pitch…</> : ready.length > 0 && late.length === 0 ? `Kick off with ${ready.length === 1 ? nameOf(ready[0].who) : `${ready.length} friends`}` : "Kick off"}
          </Button>
        ) : playing && visit.aside ? (
          <Button size="lg" className="h-11 w-full" disabled={lobby?.busy} onClick={() => now?.crew.comeIn()}>Go back into the match</Button>
        ) : (
          <Button size="lg" className="h-11 w-full gap-2" variant={lobby?.ready ? "outline" : "default"} disabled={!lobby || lobby.busy} onClick={() => { setProblem(null); now?.crew.setReady(!lobby?.ready); }}>
            {lobby?.busy ? <><Loader2 className="size-4 motion-safe:animate-spin" /> To the pitch…</> : lobby?.ready ? "Wait, I need a moment" : "I'm ready"}
          </Button>
        )}
        {problem && <p role="alert" className="rounded-md bg-destructive/10 px-3 py-2 text-sm text-destructive">{problem}</p>}
        <p role="status" className="text-center text-sm text-muted-foreground">{says}</p>
      </div>

      {members.length > 1 && <ChatPanel talk={talk} />}

      <div className="space-y-3 border-t pt-4 text-xs text-muted-foreground">
        <p>
          {formatLabel(data.format)} · {data.minutes} minutes · {data.difficulty} opponent. You all play in {leads ? "your" : `${boss}'s`} team, each as their own player; the computer plays the others. If somebody leaves, the computer takes over until they are back. {leads ? "The match runs on your device: keep this page open, and be the one with the best connection." : `Only without ${boss} there is no match.`} At full time our server checks the result, and each of you gets coins, XP and career XP.
        </p>
        <p>For a fast match, and to talk, your devices connect directly, which lets each see the others&apos; internet (IP) address, so play with people you know.</p>
        <Button size="sm" variant="ghost" disabled={pending} onClick={() => start(async () => void (await leaveCrew(id)))}>{leads ? "Close the room" : "Leave the team"}</Button>
      </div>
    </div>
  );
}

const BOX = "mx-auto w-full max-w-2xl rounded-2xl border bg-card/70 p-5 backdrop-blur sm:p-6";

function Player({ member: { username, star }, you, host, status, onKick }: { member: CrewMember; you: boolean; host: boolean; status: string; onKick?: () => void }) {
  const here = status !== "Not here", ready = status === "Ready" || status === "On the pitch";
  return (
    <li className={cn("flex items-center gap-3 rounded-xl border p-3", ready && "border-primary bg-primary/10")}>
      <span className={cn("flex size-10 shrink-0 flex-col items-center justify-center rounded-lg text-slate-950", here ? "bg-gold" : "bg-muted-foreground/40")}>
        <span className="text-sm font-black leading-none tabular-nums">{star?.overall ?? "–"}</span>
        <span className="text-[10px] font-bold leading-tight">{star?.position}</span>
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate font-semibold">{star ? <><span className="text-muted-foreground">{star.number}</span> {star.name}</> : "No player"}</span>
        <span className="block truncate text-xs text-muted-foreground">{username}{host && " · host"}{you && <span className="ml-1.5 text-[10px] font-semibold uppercase text-primary">you</span>}</span>
      </span>
      <span className={cn("text-right text-xs font-semibold", ready ? "text-primary" : "text-muted-foreground")}>{status}</span>
      {onKick && <button type="button" onClick={onKick} aria-label={`Send ${username} away`} className="rounded-full p-1 text-muted-foreground hover:bg-muted hover:text-foreground"><X className="size-4" /></button>}
    </li>
  );
}

const never = () => () => {};

/** The link, and the ways to send it. The phone's own share menu knows all the messengers. */
function Invite({ id, code, members }: { id: string; code: string; members: CrewMember[] }) {
  const link = useSyncExternalStore(never, () => `${window.location.origin}/career/friends/${id}`, () => "");
  const canShare = useSyncExternalStore(never, () => typeof navigator.share === "function", () => false);
  const [copied, setCopied] = useState(false);
  return (
    <div className="space-y-3">
      <InviteFriends to={{ crew: id }} already={members.map((m) => m.userId)} />
      <p className="text-sm">Or tell your friends this code. They type it under Career, Play with friends. They need an account and a career player of their own.</p>
      <p aria-label="Code of this room" className="select-all rounded-lg border border-gold/40 bg-gold/10 py-2 text-center font-mono text-3xl font-black tracking-[0.25em] text-gold">{code}</p>
      <p className="text-sm">Or send them the link:</p>
      <code className="block select-all break-all rounded-lg bg-muted/40 px-3 py-2 text-xs">{link}</code>
      <div className="flex flex-wrap gap-2">
        {canShare && <Button className="gap-1.5" onClick={() => void navigator.share({ title: "Football Legends", text: `Play with me in one team! Code: ${code}`, url: link }).catch(() => {})}><Share2 className="size-4" /> Send</Button>}
        <Button variant="outline" className="gap-1.5" onClick={() => void navigator.clipboard?.writeText(link).then(() => setCopied(true), () => {})}>
          {copied ? <Check className="size-4" /> : <Copy className="size-4" />} {copied ? "Copied" : "Copy link"}
        </Button>
      </div>
    </div>
  );
}
