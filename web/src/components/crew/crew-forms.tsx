"use client";

import { Users } from "lucide-react";
import { useState, useSyncExternalStore, useTransition } from "react";

import { findCrew, joinCrew, openCrew, type CrewResult } from "@/app/(game)/career/friends/actions";
import { Button } from "@/components/ui/button";
import { graphicsCard } from "@/lib/match3d/device";
import { FORMATS, type Format } from "@/lib/match3d/pitch";
import { mostFriends } from "@/lib/play/career";
import { LENGTHS, type Level } from "@/lib/play/team";
import { useHydrated } from "@/lib/use-hydrated";
import { formatLabel } from "@/lib/validation/league";

const LEVELS: { value: Level; label: string }[] = [{ value: "easy", label: "Easy" }, { value: "normal", label: "Normal" }, { value: "hard", label: "Hard" }];
const optionClass =
  "flex cursor-pointer flex-col items-center rounded-xl border px-2 py-2.5 text-center text-sm font-medium transition has-[:checked]:border-primary has-[:checked]:bg-primary/10 has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring";
const noSubscribe = () => () => {};
const hasWebGL = () => graphicsCard() !== null;

const Problem = ({ r }: { r: CrewResult | null }) => (r && !r.ok ? <p role="alert" className="rounded-md bg-destructive/10 px-3 py-2 text-sm text-destructive">{r.message}</p> : null);

function Choice<T extends string | number>({ name, legend, value, onChange, options }: { name: string; legend: string; value: T; onChange: (v: T) => void; options: { value: T; label: string; hint?: string }[] }) {
  return (
    <fieldset className="space-y-2">
      <legend className="text-sm font-semibold">{legend}</legend>
      <div className="grid grid-cols-3 gap-2">
        {options.map((o) => (
          <label key={o.value} className={optionClass}>
            <input type="radio" name={name} value={o.value} checked={value === o.value} onChange={() => onChange(o.value)} className="sr-only" />
            {o.label}
            {o.hint && <span className="text-[11px] font-normal text-muted-foreground">{o.hint}</span>}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

/** A new room for a match with friends. */
export function OpenCrewForm() {
  const [format, setFormat] = useState<Format>("5v5"), [difficulty, setDifficulty] = useState<Level>("normal"), [minutes, setMinutes] = useState<number>(6);
  const [r, setR] = useState<CrewResult | null>(null), [pending, start] = useTransition();
  const hydrated = useHydrated(), webgl = useSyncExternalStore(noSubscribe, hasWebGL, () => true);
  return (
    <form onSubmit={(e) => { e.preventDefault(); start(async () => setR(await openCrew({ format, difficulty, minutes }))); }} className="space-y-4">
      <Choice name="format" legend="Players" value={format} onChange={setFormat} options={FORMATS.map((f) => ({ value: f, label: formatLabel(f), hint: mostFriends(f) === 2 ? "for 2 of you" : `for 2 to ${mostFriends(f)} of you` }))} />
      <Choice name="difficulty" legend="Opponent" value={difficulty} onChange={setDifficulty} options={LEVELS} />
      <Choice name="minutes" legend="Length" value={minutes} onChange={setMinutes} options={LENGTHS.map((m) => ({ value: m, label: `${m} minutes` }))} />
      {!webgl && <p role="alert" className="text-sm text-gold">This browser can&apos;t show 3D. Turn on graphics acceleration or try another device.</p>}
      <Problem r={r} />
      <Button type="submit" size="lg" disabled={pending || !hydrated || !webgl} className="h-11 w-full gap-2 text-base"><Users className="size-5" /> {pending ? "One moment…" : "Invite friends"}</Button>
    </form>
  );
}

/** For a friend who was told the code of a room. */
export function CodeForm() {
  const [code, setCode] = useState(""), [r, setR] = useState<CrewResult | null>(null), [pending, start] = useTransition(), hydrated = useHydrated();
  return (
    <form onSubmit={(e) => { e.preventDefault(); start(async () => setR(await findCrew(code))); }} className="space-y-3">
      <div className="flex gap-2">
        <input type="text" aria-label="Code" value={code} onChange={(e) => setCode(e.target.value)} placeholder="ABC DEF" maxLength={300} autoComplete="off" autoCapitalize="characters" autoCorrect="off" spellCheck={false} enterKeyHint="go"
          className="h-11 min-w-0 flex-1 rounded-lg border border-input bg-background px-3 text-center font-mono text-lg uppercase tracking-[0.2em] outline-none placeholder:text-muted-foreground/50 focus-visible:ring-2 focus-visible:ring-ring" />
        <Button type="submit" size="lg" className="h-11 px-6" disabled={pending || !hydrated || !code.trim()}>{pending ? "One moment…" : "Go"}</Button>
      </div>
      <Problem r={r} />
    </form>
  );
}

export function JoinCrew({ crew }: { crew: string }) {
  const [r, setR] = useState<CrewResult | null>(null), [pending, start] = useTransition(), hydrated = useHydrated();
  return (
    <div className="space-y-3">
      <Problem r={r} />
      <Button size="lg" className="w-full" disabled={pending || !hydrated} onClick={() => start(async () => setR(await joinCrew(crew)))}>{pending ? "One moment…" : "Join the team"}</Button>
    </div>
  );
}
