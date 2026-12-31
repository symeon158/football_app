"use client";

import { Play } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useActionState, useEffect, useState, useSyncExternalStore, useTransition } from "react";

import { kickOffCareer, type CareerResult } from "@/app/(game)/career/actions";
import { Button } from "@/components/ui/button";
import { graphicsCard } from "@/lib/match3d/device";
import { FORMATS, type Format } from "@/lib/match3d/pitch";
import { LENGTHS, type Level } from "@/lib/play/team";
import { useHydrated } from "@/lib/use-hydrated";
import { cn } from "@/lib/utils";
import { formatLabel } from "@/lib/validation/league";

const LEVELS: { value: Level; label: string }[] = [{ value: "easy", label: "Easy" }, { value: "normal", label: "Normal" }, { value: "hard", label: "Hard" }];
const optionClass =
  "flex cursor-pointer flex-col items-center rounded-xl border px-2 py-2.5 text-center text-sm font-medium transition has-[:checked]:border-primary has-[:checked]:bg-primary/10 has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring";
const noSubscribe = () => () => {};
const hasWebGL = () => graphicsCard() !== null;
/** The key of the last kick-off: it belongs to that match now (see kickoff-form.tsx). */
let used = "";

function Choice<T extends string | number>({ name, legend, value, onChange, options }: { name: string; legend: string; value: T; onChange: (v: T) => void; options: { value: T; label: string }[] }) {
  return (
    <fieldset className="space-y-2">
      <legend className="text-sm font-semibold">{legend}</legend>
      <div className="grid grid-cols-3 gap-2">
        {options.map((o) => (
          <label key={o.value} className={optionClass}>
            <input type="radio" name={name} value={o.value} checked={value === o.value} onChange={() => onChange(o.value)} className="sr-only" />
            {o.label}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

/** The next career match. `paidLeft`: matches today that still bring coins and career XP. */
export function CareerKickoff({ idempotencyKey, team, paidLeft }: { idempotencyKey: string; team: string; paidLeft: number }) {
  const [state, action, pending] = useActionState<CareerResult, FormData>(kickOffCareer, { ok: false });
  const [format, setFormat] = useState<Format>("11v11"), [difficulty, setDifficulty] = useState<Level>("normal"), [minutes, setMinutes] = useState<number>(6);
  const hydrated = useHydrated(), webgl = useSyncExternalStore(noSubscribe, hasWebGL, () => true);
  const router = useRouter(), [renewing, renew] = useTransition();
  useEffect(() => {
    if (idempotencyKey === used) renew(() => router.refresh());
  }, [idempotencyKey, router]);

  return (
    <form action={action} onSubmit={() => void (used = idempotencyKey)} className="space-y-4">
      <input type="hidden" name="key" value={idempotencyKey} />
      <p className="text-sm text-muted-foreground">You play in {team}, and only your own player listens to you. Call for the ball, find space, make the difference.</p>
      <Choice name="format" legend="Players" value={format} onChange={setFormat} options={FORMATS.map((f) => ({ value: f, label: formatLabel(f) }))} />
      <Choice name="difficulty" legend="Opponent" value={difficulty} onChange={setDifficulty} options={LEVELS} />
      <Choice name="minutes" legend="Length" value={minutes} onChange={setMinutes} options={LENGTHS.map((m) => ({ value: m, label: `${m} minutes` }))} />
      {!webgl && <p role="alert" className="text-sm text-gold">This browser can&apos;t show 3D. Turn on graphics acceleration or try another device.</p>}
      {state.message && <p role="alert" className="rounded-md bg-destructive/10 px-3 py-2 text-sm text-destructive">{state.message}</p>}
      <Button type="submit" size="lg" disabled={pending || renewing || !hydrated || !webgl} className={cn("h-11 w-full gap-2 text-base")}><Play className="size-5" /> {pending ? "To the pitch…" : "Play the match"}</Button>
      <p className="text-center text-xs text-muted-foreground">
        {paidLeft > 0 ? "A harder opponent brings more career XP." : "Today's paid matches are used up: this one brings no coins and no career XP."}{" "}
        <Link href="/matches/play?star=1" className="font-medium text-primary hover:underline">Practise first</Link>
      </p>
    </form>
  );
}
