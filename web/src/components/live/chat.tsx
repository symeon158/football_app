"use client";

import { MessageCircle, Mic, MicOff, PhoneOff, Send, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import { CHAT_MAX } from "@/lib/live/room";
import type { Voice, VoiceView } from "@/lib/live/voice";
import { cn } from "@/lib/utils";

/** `who`: said by, when there are more than two. */
export type Line = { id: number; mine: boolean; text: string; who?: string };
/** What the players have said to each other since the page was opened. Kept nowhere else. */
export type Talk = { lines: Line[]; say: (text: string) => boolean; /** The other player; several friends ("your friends") when `many`. */ other: string; many?: boolean; hidden: boolean; hide: (hidden: boolean) => void; voice: { view: VoiceView; line: Pick<Voice, "join" | "leave" | "setMuted"> | null } };

/** One tap, for thumbs that have a match to play. */
const PHRASES = ["Good luck!", "Nice goal!", "Well played!", "Sorry!", "One moment", "Play again?"];

const TROUBLE = {
  refused: "The browser may not use your microphone. Allow it in the browser's settings for this site.",
  missing: "No microphone found.",
  failed: "The microphone could not be used. Is another program using it?",
} as const;

/** What to say about the voice line right now. */
function voiceText({ state, muted, theyWant, theyMuted }: VoiceView, other: string, many = false) {
  switch (state) {
    case "asking": return "Your browser asks if this site may use the microphone.";
    case "waiting": return `Waiting for ${other} to switch voice on too.`;
    case "connecting": return "Connecting…";
    case "blocked": return "Your two networks don't allow a direct voice line. Try another Wi-Fi or mobile data, or write instead.";
    case "on": return muted ? "Your microphone is off." : theyMuted ? `${other}'s microphone is off.` : `You and ${other} can hear each other.`;
    default: return many ? (theyWant ? "A friend wants to talk to you." : "Talk while you play. Everybody who wants to has to switch it on.") : theyWant ? `${other} wants to talk to you.` : "Talk while you play. Both of you have to switch it on.";
  }
}

/** Voice: on, off, and the microphone. */
function VoiceRow({ talk }: { talk: Talk }) {
  const { view, line } = talk.voice, off = view.state === "off";
  return (
    <div role="group" aria-label="Voice" className="flex flex-wrap items-center gap-2 border-b border-current/15 pb-2">
      {off || view.state === "blocked" ? (
        <Button type="button" size="sm" className="gap-1.5" disabled={!line} onClick={() => { line?.leave(); void line?.join(); }}><Mic className="size-4" /> {off ? "Switch voice on" : "Try again"}</Button>
      ) : (
        <>
          <Button type="button" size="sm" variant={view.muted ? "default" : "secondary"} aria-pressed={view.muted} className="gap-1.5" onClick={() => line?.setMuted(!view.muted)}>
            {view.muted ? <MicOff className="size-4" /> : <Mic className="size-4" />} {view.muted ? "Unmute" : "Mute"}
          </Button>
          <Button type="button" size="sm" variant="destructive" className="gap-1.5" onClick={() => line?.leave()}><PhoneOff className="size-4" /> Switch voice off</Button>
        </>
      )}
      <p role="status" className="min-w-40 flex-1 text-xs opacity-80">{voiceText(view, talk.other, talk.many)}</p>
      {view.problem && <p role="alert" className="w-full text-xs text-destructive">{TROUBLE[view.problem]}</p>}
    </div>
  );
}

/** During the match: one tap switches voice on; after that it is the microphone's switch. */
export function VoiceButton({ talk }: { talk: Talk }) {
  const { view, line } = talk.voice, { state, muted, theyWant } = view, off = state === "off", call = off && theyWant;
  const label = off ? (theyWant ? `Switch voice on: ${talk.many ? "a friend" : talk.other} wants to talk` : "Switch voice on") : muted ? "Unmute" : "Mute";
  return (
    <button type="button" aria-label={label} title={label} data-voice={state} onClick={() => (off ? void line?.join() : line?.setMuted(!muted))}
      className={cn("rounded-full p-2 text-white", state === "on" && !muted ? "bg-emerald-600 hover:bg-emerald-500" : call ? "bg-gold text-slate-950 motion-safe:animate-pulse" : "bg-black/60 hover:bg-black/75", (state === "waiting" || state === "connecting" || state === "asking") && "opacity-70")}>
      {off || !muted ? <Mic className="size-4" /> : <MicOff className="size-4" />}
    </button>
  );
}

/** The lines, the quick phrases and the field to write in. */
function Conversation({ talk, onSaid, focus, className }: { talk: Talk; onSaid?: () => void; focus?: boolean; className?: string }) {
  const [text, setText] = useState(""), [failed, setFailed] = useState(false);
  const end = useRef<HTMLUListElement>(null), field = useRef<HTMLInputElement>(null);
  const lines = talk.hidden ? talk.lines.filter((l) => l.mine) : talk.lines;
  useEffect(() => {
    end.current?.scrollTo({ top: end.current.scrollHeight });
  }, [lines.length]);
  useEffect(() => {
    if (focus) field.current?.focus();
  }, [focus]);
  const say = (what: string) => {
    if (!what.trim()) return;
    const sent = talk.say(what);
    setFailed(!sent);
    if (!sent) return;
    setText("");
    onSaid?.();
  };
  return (
    <div className={cn("flex min-h-0 flex-col gap-2 text-sm", className)}>
      <ul ref={end} aria-label="Messages" aria-live="polite" className="min-h-0 flex-1 space-y-1 overflow-y-auto">
        {lines.length === 0 && <li className="text-xs opacity-70">{talk.hidden ? `You don't see what ${talk.other} ${talk.many ? "write" : "writes"}.` : `Say hello! Messages are only for ${talk.many ? "this team" : "the two of you"} and are not stored.`}</li>}
        {lines.map((l) => (
          <li key={l.id} className="break-words"><span className={cn("font-semibold", l.mine ? "text-primary" : "text-gold")}>{l.mine ? "You" : (l.who ?? talk.other)}:</span> {l.text}</li>
        ))}
      </ul>
      <div className="flex flex-wrap gap-1.5">
        {PHRASES.map((p) => <button key={p} type="button" onClick={() => say(p)} className="rounded-full border px-2.5 py-1 text-xs font-medium hover:border-primary">{p}</button>)}
      </div>
      <form onSubmit={(e) => { e.preventDefault(); say(text); }} className="flex gap-2">
        <input ref={field} type="text" aria-label="Message" value={text} maxLength={CHAT_MAX} autoComplete="off" enterKeyHint="send" placeholder={`Write to ${talk.other}`} onChange={(e) => setText(e.target.value)}
          className="h-9 min-w-0 flex-1 rounded-lg border border-input bg-background px-2.5 text-base text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring sm:text-sm" />
        <Button type="submit" size="icon" className="size-9" aria-label="Send message" disabled={!text.trim()}><Send className="size-4" /></Button>
      </form>
      {failed && <p role="alert" className="text-xs text-destructive">Not sent. Try again in a moment.</p>}
      <button type="button" onClick={() => talk.hide(!talk.hidden)} className="w-fit text-xs underline opacity-70 hover:opacity-100">{`${talk.hidden ? "Show" : "Hide"} ${talk.many ? "messages from the others" : `${talk.other}'s messages`}`}</button>
    </div>
  );
}

/** In the waiting room. */
export const ChatPanel = ({ talk }: { talk: Talk }) => (
  <section aria-label="Chat" className="space-y-3 border-t pt-4"><VoiceRow talk={talk} /><Conversation talk={talk} className="max-h-72" /></section>
);

const SHOWN = 6000;

/** During the match: a new line stands over the picture for a moment; the button (or Enter) opens the rest. */
export function ChatOverlay({ talk, note, open, onOpen, keys }: { talk: Talk; /** Stands above the new lines. */ note?: string | null; open: boolean; /** There is a real keyboard. (On a phone it would come up and cover the quick phrases.) */ keys: boolean; onOpen: (open: boolean) => void }) {
  const last = talk.lines.at(-1)?.id ?? 0;
  const [gone, setGone] = useState(last);
  useEffect(() => {
    if (last <= gone) return;
    const timer = setTimeout(() => setGone(last), SHOWN);
    return () => clearTimeout(timer);
  }, [last, gone]);
  const fresh = talk.lines.filter((l) => l.id > gone && (l.mine || !talk.hidden)).slice(-3);
  return (
    <>
      {!open && (note || fresh.length > 0) && (
        <div className="pointer-events-none absolute left-2 top-12 z-30 max-w-[70%] space-y-1 text-xs text-white sm:text-sm">
          {note && <p role="status" className="w-fit rounded-lg bg-slate-950/80 px-2.5 py-1">{note}</p>}
          {fresh.length > 0 && <ul aria-live="polite" aria-label="New messages" className="space-y-1">{fresh.map((l) => <li key={l.id} className="w-fit max-w-full break-words rounded-lg bg-slate-950/80 px-2.5 py-1"><span className={cn("font-semibold", l.mine ? "text-primary" : "text-gold")}>{l.mine ? "You" : (l.who ?? talk.other)}:</span> {l.text}</li>)}</ul>}
        </div>
      )}
      {open && (
        <section aria-label="Chat" onKeyDown={(e) => { if (e.key === "Escape") { e.stopPropagation(); onOpen(false); } }} className="absolute inset-x-2 top-14 z-30 flex max-h-[calc(100%-4rem)] flex-col rounded-xl border border-white/15 bg-slate-950/95 p-3 text-white sm:left-auto sm:w-80">
          <button type="button" onClick={() => onOpen(false)} aria-label="Close chat" className="absolute right-2 top-2 rounded-full p-1 hover:bg-white/15"><X className="size-4" /></button>
          <div className="mb-2 pr-7"><VoiceRow talk={talk} /></div>
          <Conversation talk={talk} focus={keys} onSaid={() => onOpen(false)} className="max-h-64 pr-1" />
        </section>
      )}
    </>
  );
}

export const ChatButton = ({ open, onOpen }: { open: boolean; onOpen: (open: boolean) => void }) => (
  <button type="button" onClick={() => onOpen(!open)} aria-label="Chat" aria-expanded={open} className="rounded-full bg-black/60 p-2 text-white hover:bg-black/75"><MessageCircle className="size-4" /></button>
);
