"use client";

import { useId, useState, useTransition, type ReactNode } from "react";

import { CodeInput } from "@/components/shell/play-time";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { toUserMessage } from "@/lib/errors";
import { EXTRA, inWords, MAXIMA, minutesPlayed, type PlayTime } from "@/lib/game/play-time";
import { allowTime, chooseTime, extendTime, removeCode, saveCode, useStanding, type Done } from "@/lib/play-time";
import { cn } from "@/lib/utils";

const selectClass = "h-10 w-full rounded-lg border border-input bg-background px-2.5 text-sm text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring";
const LABEL = "text-xs font-medium text-muted-foreground";

type Act = (deed: () => Promise<Done>, said: string) => void;

/** In the settings: today's time, and the parent's code over it. */
export function PlayTimePanel() {
  const { time, left } = useStanding();
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null), [rescue, setRescue] = useState<string | null>(null), [pending, start] = useTransition();
  const act: Act = (deed, said) => start(async () => {
    const r = await deed();
    setNote(r.error ? { ok: false, text: toUserMessage({ message: r.error }) } : { ok: true, text: said });
    if (r.rescue) setRescue(r.rescue);
  });
  if (!time) return <p className="text-sm text-muted-foreground">One moment…</p>;
  return (
    <div className="space-y-5 text-sm">
      <Today time={time} left={left} pending={pending} act={act} />
      <div className="space-y-3 border-t pt-4">
        <h3 className="font-semibold">For parents</h3>
        {rescue ? <Rescue code={rescue} onDone={() => setRescue(null)} /> : time.code ? <WithCode key="with" time={time} pending={pending} act={act} /> : <WithoutCode key="without" pending={pending} act={act} />}
      </div>
      {note && <p role={note.ok ? "status" : "alert"} className={cn("rounded-md px-3 py-2", note.ok ? "bg-primary/10 text-primary" : "bg-destructive/10 text-destructive")}>{note.text}</p>}
    </div>
  );
}

/** In the place of the form, where the eyes are: it is never shown again. */
function Rescue({ code, onDone }: { code: string; onDone: () => void }) {
  return (
    <div className="space-y-2 rounded-xl border border-gold/50 bg-gold/10 p-3">
      <p>Write down this <span className="font-semibold">rescue code</span> and keep it away from your child. It works instead of the four digits if you forget them, and it is shown only now.</p>
      <p data-rescue className="text-center font-mono text-2xl font-bold tracking-widest text-gold">{code.slice(0, 4)}-{code.slice(4)}</p>
      <Button variant="outline" onClick={onDone}>I have written it down</Button>
    </div>
  );
}

function Today({ time, left, pending, act }: { time: PlayTime; left: number | null; pending: boolean; act: Act }) {
  const played = minutesPlayed(time);
  if (!time.chosen) return <p className="text-muted-foreground">The game asks once a day how long you will play, and reminds you when the time is running out. You haven&apos;t been asked today: that happens as soon as you leave this page.</p>;
  /** "So much, and then no more." */
  const only = (m: number) => act(() => chooseTime(played + m), "Saved.");
  return (
    <div className="space-y-3">
      <p>
        {time.minutes === null ? <><span className="font-semibold">No limit today.</span> You have played {inWords(played)}.</> : left ? <><span className="font-semibold">{inWords(left)} left today</span> of {inWords(time.minutes)}.</> : <span className="font-semibold">Your time for today is up.</span>}{" "}
        <span className="text-muted-foreground">Only the time with the game in sight counts, on all your devices together. The new day begins at 4 in the morning.</span>
      </p>
      {left !== 0 && (
        <div className="flex flex-wrap gap-2">
          {(time.minutes === null ? [30, 60] : [15, 30]).filter((m) => left === null || m < left).map((m) => <Button key={m} variant="outline" disabled={pending} onClick={() => only(m)}>Only {inWords(m)} more</Button>)}
          <Button variant="outline" disabled={pending} onClick={() => window.confirm("Close the game for today?") && act(() => chooseTime(Math.min(time.minutes ?? Infinity, played)), "Enough for today.")}>Enough for today</Button>
        </div>
      )}
      {time.more && <Button variant="outline" disabled={pending} onClick={() => act(extendTime, "15 more minutes.")}>15 more minutes (once a day)</Button>}
    </div>
  );
}

function Maximum({ value, onChange }: { value: number; onChange: (m: number) => void }) {
  return <select value={value} onChange={(e) => onChange(Number(e.target.value))} className={cn(selectClass, "mt-1")}>{MAXIMA.map((m) => <option key={m} value={m}>{inWords(m)}</option>)}</select>;
}

/** The new code is readable: whoever sets it must be sure of it, and it is four digits only. */
function NewCode({ value, onChange }: { value: string; onChange: (code: string) => void }) {
  return <Input inputMode="numeric" autoComplete="off" value={value} onChange={(e) => onChange(e.target.value.replace(/\D/g, "").slice(0, 4))} placeholder="4 digits" className="mt-1 h-10 tracking-widest text-foreground" />;
}

function WithoutCode({ pending, act }: { pending: boolean; act: Act }) {
  const [code, setCode] = useState(""), [max, setMax] = useState(60);
  return (
    <form onSubmit={(e) => { e.preventDefault(); act(() => saveCode(max, { code }), "The code is set."); }} className="space-y-3">
      <p className="text-muted-foreground">Set the longest time for a day and a code of four digits. Your child then chooses a time up to that, and more needs your code. A match that has begun may always be played to its end.</p>
      <div className="grid grid-cols-2 gap-3">
        <label className={LABEL}>Longest time for a day<Maximum value={max} onChange={setMax} /></label>
        <label className={LABEL}>Your code<NewCode value={code} onChange={setCode} /></label>
      </div>
      <Button type="submit" disabled={pending || code.length !== 4}>Set the code</Button>
      <p className="text-xs text-muted-foreground">A child can still open a second account, so this goes best together with the parental controls of the phone or computer.</p>
    </form>
  );
}

function WithCode({ time, pending, act }: { time: PlayTime; pending: boolean; act: Act }) {
  const [code, setCode] = useState(""), [extra, setExtra] = useState(30), [max, setMax] = useState(time.max ?? 60), [fresh, setFresh] = useState("");
  const off = pending || code.length < 4;
  return (
    <form onSubmit={(e) => e.preventDefault()} className="space-y-3">
      <p className="text-muted-foreground">Up to <span className="font-semibold text-foreground">{inWords(time.max ?? 0)}</span> a day without your code.</p>
      <label className={cn(LABEL, "block max-w-60")}>Your code, or the rescue code<CodeInput value={code} onChange={setCode} className="mt-1" /></label>
      <Row label="More time, only today" button="Allow" off={off || !time.chosen} onClick={() => act(() => allowTime(code, extra), `${inWords(extra)} more today.`)}>
        <select value={extra} onChange={(e) => setExtra(Number(e.target.value))} className={cn(selectClass, "mt-1")}>{EXTRA.map((m) => <option key={m} value={m}>{inWords(m)}</option>)}</select>
      </Row>
      <Row label="Longest time for a day" button="Change" off={off || max === time.max} onClick={() => act(() => saveCode(max, { old: code }), `Up to ${inWords(max)} a day.`)}><Maximum value={max} onChange={setMax} /></Row>
      <Row label="New code" button="Change" off={off || fresh.length !== 4} onClick={() => act(async () => {
        const r = await saveCode(time.max ?? 60, { code: fresh, old: code });
        if (!r.error) { setCode(""); setFresh(""); }
        return r;
      }, "The new code is set.")}><NewCode value={fresh} onChange={setFresh} /></Row>
      <Button type="button" variant="outline" disabled={off} onClick={() => act(() => removeCode(code), "There is no code any more.")}>Remove the code</Button>
    </form>
  );
}

function Row({ label, button, off, onClick, children }: { label: string; button: string; off: boolean; onClick: () => void; children: ReactNode }) {
  const id = useId();
  return (
    <div className="flex items-end gap-2">
      <label id={id} className={cn(LABEL, "w-60 min-w-0")}>{label}{children}</label>
      <Button type="button" variant="outline" disabled={off} aria-describedby={id} onClick={onClick} className="h-10 w-20">{button}</Button>
    </div>
  );
}
