"use client";

import { Dialog } from "@base-ui/react/dialog";
import { Clock, LockKeyhole, MoonStar } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useRef, useState, useSyncExternalStore, useTransition, type ReactNode } from "react";
import { createPortal } from "react-dom";

import { signOut } from "@/app/(auth)/actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { toUserMessage } from "@/lib/errors";
import { choicesFor, EXTRA, inWords, minutesPlayed, type PlayTime } from "@/lib/game/play-time";
import { allowTime, chooseTime, extendTime, useClock, useStanding, type Done } from "@/lib/play-time";
import { cn } from "@/lib/utils";

const SETTINGS = "/settings#play-time";
const tone = (left: number) => (left <= 5 ? "text-red-400" : left <= 10 ? "text-gold" : undefined);

/** In the top bar: what is left of today. */
export function TimeChip() {
  const { left } = useStanding();
  if (left === null) return null;
  return (
    <Link href={SETTINGS} data-play-time aria-label={`Play time left today: ${inWords(left)}`} className={cn("flex shrink-0 items-center gap-1 rounded-full border px-2 py-1.5 text-xs font-semibold tabular-nums text-muted-foreground hover:text-foreground sm:px-3 sm:text-sm", tone(left))}>
      <Clock className="size-3.5 max-[374px]:hidden" aria-hidden /> {left}<span className="-ml-0.5">m</span>
    </Link>
  );
}

/** In a match, under the score. */
export function MatchTime() {
  const { left } = useStanding();
  if (left === null) return null;
  return (
    <p data-time-left={left} className={cn("pointer-events-none absolute left-2 top-10 flex items-center gap-1 rounded bg-slate-950/60 px-1.5 py-0.5 text-[10px] font-bold tabular-nums text-white/80 sm:left-3 sm:top-12 sm:text-xs", tone(left))}>
      <Clock className="size-3" aria-hidden /><span className="sr-only">Play time left today: </span>{left} min
    </p>
  );
}

/** (A phone held sideways has no room for it.) */
const ICON = "mx-auto mb-3 flex size-12 items-center justify-center rounded-full [@media(max-height:480px)]:hidden";

const subscribe = (cb: () => void) => {
  document.addEventListener("fullscreenchange", cb);
  return () => document.removeEventListener("fullscreenchange", cb);
};
/** Only what is inside of it can be seen while a match fills the screen. */
const useFullScreenBox = () => useSyncExternalStore(subscribe, () => document.fullscreenElement as HTMLElement | null, () => null);

/** Asks at the first visit of the day, says when the time is running out, and ends the day. In the layout, over every page of the game. */
export function PlayTimeWatch() {
  useClock(usePathname());
  const { time, cover, notice } = useStanding(), full = useFullScreenBox();
  return (
    <>
      {notice && createPortal(
        <p key={notice.id} role="status" className="pointer-events-none fixed inset-x-0 top-20 z-[70] mx-auto flex w-fit max-w-[90%] items-center gap-2 rounded-full border border-gold/60 bg-slate-950/95 px-4 py-2 text-sm font-bold text-gold shadow-xl motion-safe:animate-in motion-safe:fade-in motion-safe:slide-in-from-top-4">
          <Clock className="size-4 shrink-0" aria-hidden /> {notice.text}
        </p>,
        full ?? document.body,
      )}
      {/* (Nothing closes it but an answer.) */}
      <Dialog.Root open={cover !== null} disablePointerDismissal>
        <Dialog.Portal container={full ?? undefined}>
          <Dialog.Backdrop className="stadium-bg fixed inset-0 z-[70] bg-background" />
          <Cover>{time && (cover === "enough" ? <Enough time={time} /> : <Question time={time} />)}</Cover>
        </Dialog.Portal>
      </Dialog.Root>
    </>
  );
}

function Cover({ children }: { children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  return (
    <Dialog.Viewport className="fixed inset-0 z-[70] flex overflow-y-auto p-3">
      {/* (The focus goes to the box: nobody shall answer with a key they were just playing with.) */}
      <Dialog.Popup ref={box} initialFocus={box} className="m-auto w-full max-w-md rounded-3xl border border-white/10 bg-card p-5 text-center shadow-2xl outline-none sm:p-7">
        {children}
        <div className="mt-5 flex flex-wrap items-center justify-center gap-x-5 gap-y-1 border-t pt-4 text-xs text-muted-foreground [@media(max-height:480px)]:mt-3 [@media(max-height:480px)]:pt-2">
          <Link href={SETTINGS} className="inline-flex items-center gap-1.5 py-1 hover:text-foreground"><LockKeyhole className="size-3.5" aria-hidden /> For parents</Link>
          <form action={signOut}><button type="submit" className="py-1 hover:text-foreground">Sign out</button></form>
        </div>
      </Dialog.Popup>
    </Dialog.Viewport>
  );
}

function useDeed() {
  const [problem, setProblem] = useState<string | null>(null), [pending, start] = useTransition();
  const act = (deed: () => Promise<Done>) => start(async () => {
    const { error } = await deed();
    setProblem(error && toUserMessage({ message: error }));
  });
  return { problem: problem && <p role="alert" className="mt-3 rounded-md bg-destructive/10 px-3 py-2 text-sm text-destructive">{problem}</p>, pending, act };
}

function Question({ time }: { time: PlayTime }) {
  const { problem, pending, act } = useDeed(), choices = choicesFor(time.max);
  return (
    <>
      <span className={cn(ICON, "bg-primary/15 text-primary")}><Clock className="size-6" aria-hidden /></span>
      <Dialog.Title className="text-xl font-bold tracking-tight sm:text-2xl">How long will you play today?</Dialog.Title>
      <Dialog.Description className="mt-1 text-sm text-muted-foreground">
        {time.max !== null ? `Your parents allow up to ${inWords(time.max)} a day.` : "You can make it shorter at any time, and once a day 15 minutes longer."}
      </Dialog.Description>
      <div className="mt-5 grid grid-cols-2 gap-2.5 [@media(max-height:480px)]:mt-3">
        {choices.map((m) => (
          <Button key={m ?? "free"} variant="outline" disabled={pending} onClick={() => act(() => chooseTime(m))} className={cn("h-14 rounded-2xl text-base font-bold hover:border-primary", choices.length % 2 === 1 && m === choices.at(-1) && "col-span-2")}>
            {m === null ? "No limit" : inWords(m)}
          </Button>
        ))}
      </div>
      {problem}
    </>
  );
}

function Enough({ time }: { time: PlayTime }) {
  const { problem, pending, act } = useDeed(), [code, setCode] = useState("");
  const played = minutesPlayed(time);
  return (
    <>
      <span className={cn(ICON, "bg-gold/15 text-gold")}><MoonStar className="size-6" aria-hidden /></span>
      <Dialog.Title className="text-xl font-bold tracking-tight sm:text-2xl">That&apos;s enough for today!</Dialog.Title>
      <Dialog.Description className="mt-1 text-sm text-muted-foreground">
        {played > 0 && `You have played ${inWords(played)}. `}Your team waits for you: see you tomorrow.
      </Dialog.Description>
      {time.more && <Button variant="outline" disabled={pending} onClick={() => act(extendTime)} className="mt-5 h-12 w-full rounded-2xl font-bold">15 more minutes (once a day)</Button>}
      {time.code && (
        <form onSubmit={(e) => e.preventDefault()} className="mt-5 space-y-2 rounded-2xl bg-muted/40 p-3 text-left">
          <label className="block text-xs font-medium text-muted-foreground">
            A parent can allow more, with their code
            <CodeInput value={code} onChange={setCode} className="mt-1" />
          </label>
          <div className="grid grid-cols-3 gap-2">
            {EXTRA.map((m) => <Button key={m} type="button" variant="outline" disabled={pending || code.length < 4} onClick={() => act(() => allowTime(code, m))} className="h-10">+ {m === 60 ? "1 hour" : `${m} min`}</Button>)}
          </div>
        </form>
      )}
      {problem}
    </>
  );
}

/** A parent's code, or the rescue code: hidden, and not remembered by the browser. */
export function CodeInput({ value, onChange, className }: { value: string; onChange: (code: string) => void; className?: string }) {
  return <Input type="password" autoComplete="off" data-1p-ignore data-lpignore="true" value={value} onChange={(e) => onChange(e.target.value)} maxLength={12} className={cn("h-10 tracking-widest text-foreground", className)} />;
}
