"use client";

import { MessageCircle, Send, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import { CHAT_MAX } from "@/lib/live/room";
import { cn } from "@/lib/utils";

export type Line = { id: number; mine: boolean; text: string };
/** What the two players have said to each other since the page was opened. Kept nowhere else. */
export type Talk = { lines: Line[]; say: (text: string) => boolean; other: string; hidden: boolean; hide: (hidden: boolean) => void };

/** One tap, for thumbs that have a match to play. */
const PHRASES = ["Good luck!", "Nice goal!", "Well played!", "Sorry!", "One moment", "Play again?"];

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
        {lines.length === 0 && <li className="text-xs opacity-70">{talk.hidden ? `You don't see what ${talk.other} writes.` : "Say hello! Messages are only for the two of you and are not stored."}</li>}
        {lines.map((l) => (
          <li key={l.id} className="break-words"><span className={cn("font-semibold", l.mine ? "text-primary" : "text-gold")}>{l.mine ? "You" : talk.other}:</span> {l.text}</li>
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
      <button type="button" onClick={() => talk.hide(!talk.hidden)} className="w-fit text-xs underline opacity-70 hover:opacity-100">{talk.hidden ? `Show ${talk.other}'s messages` : `Hide ${talk.other}'s messages`}</button>
    </div>
  );
}

/** In the waiting room. */
export const ChatPanel = ({ talk }: { talk: Talk }) => (
  <section aria-label="Chat" className="border-t pt-4"><Conversation talk={talk} className="max-h-72" /></section>
);

const SHOWN = 6000;

/** During the match: a new line stands over the picture for a moment; the button (or Enter) opens the rest. */
export function ChatOverlay({ talk, open, onOpen, keys }: { talk: Talk; open: boolean; /** There is a real keyboard. (On a phone it would come up and cover the quick phrases.) */ keys: boolean; onOpen: (open: boolean) => void }) {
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
      {!open && fresh.length > 0 && (
        <ul aria-live="polite" aria-label="New messages" className="pointer-events-none absolute left-2 top-12 z-30 max-w-[70%] space-y-1 text-xs text-white sm:text-sm">
          {fresh.map((l) => <li key={l.id} className="w-fit max-w-full break-words rounded-lg bg-slate-950/80 px-2.5 py-1"><span className={cn("font-semibold", l.mine ? "text-primary" : "text-gold")}>{l.mine ? "You" : talk.other}:</span> {l.text}</li>)}
        </ul>
      )}
      {open && (
        <section aria-label="Chat" onKeyDown={(e) => { if (e.key === "Escape") { e.stopPropagation(); onOpen(false); } }} className="absolute inset-x-2 top-14 z-30 flex max-h-[calc(100%-4rem)] flex-col rounded-xl border border-white/15 bg-slate-950/95 p-3 text-white sm:left-auto sm:w-80">
          <button type="button" onClick={() => onOpen(false)} aria-label="Close chat" className="absolute right-2 top-2 rounded-full p-1 hover:bg-white/15"><X className="size-4" /></button>
          <Conversation talk={talk} focus={keys} onSaid={() => onOpen(false)} className="max-h-64 pr-1 [&>ul]:pr-6" />
        </section>
      )}
    </>
  );
}

export const ChatButton = ({ open, onOpen }: { open: boolean; onOpen: (open: boolean) => void }) => (
  <button type="button" onClick={() => onOpen(!open)} aria-label="Chat" aria-expanded={open} className="rounded-full bg-black/60 p-2 text-white hover:bg-black/75"><MessageCircle className="size-4" /></button>
);
