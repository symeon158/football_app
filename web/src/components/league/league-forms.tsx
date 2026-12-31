"use client";

import { Check, Copy } from "lucide-react";
import { useState, useTransition, type ReactNode } from "react";

import { changeRules, createLeague, joinLeague, type LeagueResult } from "@/app/(game)/leagues/actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useHydrated } from "@/lib/use-hydrated";
import { cn } from "@/lib/utils";
import { DEFAULT_RULES, FIRST_TO, formatLabel, HALF_MINUTES, HOME_PITCHES, LEAGUE_FORMATS, notPlayable, PITCH_LABELS, type LeagueRules } from "@/lib/validation/league";

function Status({ r }: { r: LeagueResult | null }) {
  if (!r?.message) return null;
  return (
    <p role={r.ok ? "status" : "alert"} className={cn("rounded-md px-3 py-2 text-sm", r.ok ? "bg-primary/10 text-primary" : "bg-destructive/10 text-destructive")}>
      {r.message}
    </p>
  );
}

const optionClass =
  "flex cursor-pointer items-center justify-center rounded-xl border p-3 text-sm font-medium transition has-[:checked]:border-primary has-[:checked]:bg-primary/10 has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring has-[:disabled]:cursor-not-allowed has-[:disabled]:opacity-50";
const selectClass = "h-10 w-full rounded-lg border border-input bg-background px-2.5 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50";
const range = ({ min, max }: { min: number; max: number }) => Array.from({ length: max - min + 1 }, (_, i) => min + i);

/** Why this one rule can't be chosen yet (the same check the server makes), or undefined when it can. */
const whyNot = (change: Partial<LeagueRules>) => notPlayable({ ...DEFAULT_RULES, ...change })[0]?.message;

function Rule({ legend, note, children }: { legend: string; note?: string; children: ReactNode }) {
  return (
    <fieldset className="space-y-2">
      <legend className="text-sm font-semibold">{legend}</legend>
      {children}
      {note && <p className="text-xs text-muted-foreground">{note}</p>}
    </fieldset>
  );
}

function RulesFields({ rules, onChange }: { rules: LeagueRules; onChange: (rules: LeagueRules) => void }) {
  const set = (change: Partial<LeagueRules>) => onChange({ ...rules, ...change });
  const later = LEAGUE_FORMATS.filter((format) => whyNot({ format })).map(formatLabel);
  return (
    <div className="space-y-5">
      <Rule legend="Format" note={later.length ? `${later.join(" and ")} can't be played yet: every match is 11 against 11.` : undefined}>
        <div className="grid grid-cols-3 gap-2">
          {LEAGUE_FORMATS.map((format) => (
            <label key={format} className={optionClass}>
              <input type="radio" name="format" value={format} checked={rules.format === format} disabled={Boolean(whyNot({ format }))} onChange={() => set({ format })} className="sr-only" />
              {formatLabel(format)}
            </label>
          ))}
        </div>
      </Rule>
      <div className="grid gap-5 sm:grid-cols-2">
        <Rule legend="Length">
          <select aria-label="Minutes in each half" value={rules.halfMinutes} onChange={(e) => set({ halfMinutes: Number(e.target.value) })} className={selectClass}>
            {range(HALF_MINUTES).map((m) => <option key={m} value={m}>2 × {m} {m === 1 ? "minute" : "minutes"}</option>)}
          </select>
        </Rule>
        <Rule legend="First to" note="The match ends when a side has this many goals.">
          <select aria-label="First to this many goals" value={rules.firstTo} disabled={Boolean(whyNot({ firstTo: 1 }))} onChange={(e) => set({ firstTo: Number(e.target.value) })} className={selectClass}>
            {range(FIRST_TO).map((n) => <option key={n} value={n}>{n ? `${n} ${n === 1 ? "goal" : "goals"}` : "Off"}</option>)}
          </select>
        </Rule>
        {([["offside", "Offside", ""], ["goldenGoal", "Golden goal", "After a draw: extra time, and the next goal wins."]] as const).map(([rule, label, note]) => (
          <Rule key={rule} legend={label} note={note}>
            <label className={cn(optionClass, "justify-start gap-2")}>
              <input type="checkbox" checked={rules[rule]} disabled={Boolean(whyNot({ [rule]: true }))} onChange={(e) => set({ [rule]: e.target.checked })} className="size-4 accent-primary" />
              {rules[rule] ? "On" : "Off"}
            </label>
          </Rule>
        ))}
      </div>
      <Rule legend="Home pitch" note="Only shown in the league for now: the ball plays the same on both.">
        <div className="grid grid-cols-2 gap-2">
          {HOME_PITCHES.map((homePitch) => (
            <label key={homePitch} className={optionClass}>
              <input type="radio" name="homePitch" value={homePitch} checked={rules.homePitch === homePitch} onChange={() => set({ homePitch })} className="sr-only" />
              {PITCH_LABELS[homePitch]}
            </label>
          ))}
        </div>
      </Rule>
    </div>
  );
}

export function CreateLeagueForm() {
  const [name, setName] = useState("");
  const [rules, setRules] = useState(DEFAULT_RULES);
  const [r, setR] = useState<LeagueResult | null>(null);
  const [pending, start] = useTransition();
  const hydrated = useHydrated();
  return (
    <form onSubmit={(e) => { e.preventDefault(); start(async () => setR(await createLeague({ name, rules }))); }} className="space-y-5">
      <div className="space-y-2">
        <label htmlFor="league-name" className="text-sm font-semibold">Name</label>
        <Input id="league-name" value={name} onChange={(e) => setName(e.target.value)} required minLength={3} maxLength={30} placeholder="Friday friends" autoComplete="off" className="h-10" />
      </div>
      <RulesFields rules={rules} onChange={setRules} />
      <Status r={r} />
      <Button type="submit" size="lg" disabled={pending || !hydrated} className="w-full">{pending ? "Creating…" : "Create league"}</Button>
    </form>
  );
}

export function ChangeRulesForm({ leagueId, rules: saved }: { leagueId: string; rules: LeagueRules }) {
  const [rules, setRules] = useState(saved);
  const [r, setR] = useState<LeagueResult | null>(null);
  const [pending, start] = useTransition();
  const hydrated = useHydrated();
  return (
    <form onSubmit={(e) => { e.preventDefault(); start(async () => setR(await changeRules({ leagueId, rules }))); }} className="space-y-5">
      <RulesFields rules={rules} onChange={(next) => { setRules(next); setR(null); }} />
      <Status r={r} />
      <Button type="submit" disabled={pending || !hydrated}>{pending ? "Saving…" : "Save rules"}</Button>
    </form>
  );
}

export function JoinLeagueForm() {
  const [code, setCode] = useState("");
  const [r, setR] = useState<LeagueResult | null>(null);
  const [pending, start] = useTransition();
  const hydrated = useHydrated();
  return (
    <form onSubmit={(e) => { e.preventDefault(); start(async () => setR(await joinLeague(code))); }} className="space-y-3">
      <div className="flex gap-2">
        <label htmlFor="league-code" className="sr-only">Invitation code</label>
        <Input id="league-code" value={code} onChange={(e) => setCode(e.target.value)} required placeholder="Invitation code" autoComplete="off" className="h-10" />
        <Button type="submit" disabled={pending || !hydrated} className="h-10">{pending ? "Joining…" : "Join"}</Button>
      </div>
      <Status r={r} />
    </form>
  );
}

/** The league's id is its invitation: whoever has it can join. */
export function InvitationCode({ code }: { code: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="flex items-center gap-2">
      <code className="min-w-0 flex-1 select-all break-all rounded-lg bg-muted/40 px-3 py-2 text-xs">{code}</code>
      <Button variant="outline" className="h-10 gap-1.5" onClick={() => void navigator.clipboard?.writeText(code).then(() => setCopied(true), () => {})}>
        {copied ? <Check className="size-4" /> : <Copy className="size-4" />} {copied ? "Copied" : "Copy"}
      </Button>
    </div>
  );
}
