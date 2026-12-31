"use client";

import { Check } from "lucide-react";
import { useRouter } from "next/navigation";
import { useCallback, useState, useTransition, type ReactNode } from "react";

import { changePlayer, createPlayer, retirePlayer, type CareerResult } from "@/app/(game)/career/actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { overallOf, positionOf, POSITIONS, STYLES, type Abilities, type Style } from "@/lib/game/career";
import { statLabels } from "@/lib/game/player";
import { BOOTS, BUILDS, HEADS, HEIGHT, type Look } from "@/lib/match3d/look";
import { useHydrated } from "@/lib/use-hydrated";
import { cn } from "@/lib/utils";
import { NAME, type PlayerInput } from "@/lib/validation/career";

import type { Aim } from "./model";
import { PlayerStage } from "./player-stage";

const FIRST: PlayerInput = { name: "", number: 10, position: "ST", foot: "right", look: { head: 0, height: 180, build: 2, boots: 0 } };
const optionClass =
  "flex cursor-pointer flex-col rounded-xl border p-3 transition has-[:checked]:border-primary has-[:checked]:bg-primary/10 has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring";

function Part({ legend, note, onLook, children }: { legend: string; note?: string; /** Somebody is busy with this part. */ onLook?: () => void; children: ReactNode }) {
  return (
    <fieldset className="space-y-2" onFocus={onLook} onPointerDown={onLook}>
      <legend className="text-sm font-semibold">{legend}</legend>
      {children}
      {note && <p className="text-xs text-muted-foreground">{note}</p>}
    </fieldset>
  );
}

/** Makes a new player (`styles`: what each style starts with), or changes the one there is (`player`). */
export function PlayerMaker({ club, styles, player }: { club: string } & ({ styles: Record<Style, Abilities>; player?: undefined } | { player: PlayerInput; styles?: undefined })) {
  const router = useRouter(), hydrated = useHydrated();
  const [p, setP] = useState<PlayerInput>(player ?? FIRST);
  const [style, setStyle] = useState<Style>("finisher");
  const [aim, setAim] = useState<Aim>("all");
  const [faces, setFaces] = useState<string[] | null>(null);
  const [r, setR] = useState<CareerResult | null>(null);
  const [pending, start] = useTransition();
  const set = (change: Partial<PlayerInput>) => {
    setP((was) => ({ ...was, ...change }));
    setR(null);
  };
  const look = (change: Partial<Look>) => set({ look: { ...p.look, ...change } });
  const whole = useCallback(() => setAim("all"), []);

  const save = () => start(async () => {
    const done = await (player ? changePlayer(p) : createPlayer({ ...p, style }));
    setR(done);
    if (done.ok && player) router.push("/career");
  });

  return (
    <form onSubmit={(e) => { e.preventDefault(); save(); }} className="grid gap-4 sm:gap-6 lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
      <div className="z-10 max-lg:sticky max-lg:top-16 lg:relative">
        <PlayerStage club={club} wear={{ name: p.name.trim(), number: p.number || 0, look: p.look }} aim={aim} onFaces={setFaces} className="h-64 max-lg:shadow-2xl sm:h-80 lg:sticky lg:top-20 lg:h-[min(40rem,calc(100dvh-7rem))]" />
      </div>

      <div className="space-y-6 rounded-2xl border bg-card/70 p-4 backdrop-blur sm:p-6">
        <div className="grid grid-cols-[minmax(0,1fr)_6rem] gap-3" onFocus={() => setAim("back")}>
          <label className="block text-sm font-semibold">
            Shirt name
            <Input value={p.name} onChange={(e) => set({ name: e.target.value })} required minLength={NAME.min} maxLength={NAME.max} placeholder="Your name" autoComplete="off" className="mt-2 h-10 font-normal" />
          </label>
          <label className="block text-sm font-semibold">
            Number
            <Input type="number" inputMode="numeric" value={p.number || ""} onChange={(e) => set({ number: Math.trunc(Number(e.target.value)) })} required min={1} max={99} className="mt-2 h-10 font-normal" />
          </label>
          <p className="col-span-2 text-xs text-muted-foreground">Other managers can see this name. A nickname is a good idea.</p>
        </div>

        <Part legend={`Position: ${positionOf(p.position).name}`} onLook={whole}>
          <div className="relative mx-auto aspect-square w-full max-w-md sm:aspect-[6/5] overflow-hidden rounded-xl border border-white/20 bg-[repeating-linear-gradient(0deg,#14532d_0_12.5%,#166534_12.5%_25%)]">
            <span aria-hidden className="absolute inset-x-0 top-1/2 border-t border-white/25" />
            <span aria-hidden className="absolute left-1/2 top-1/2 size-16 -translate-x-1/2 -translate-y-1/2 rounded-full border border-white/25" />
            <span aria-hidden className="absolute left-1/2 top-0 h-[16%] w-2/5 -translate-x-1/2 border-x border-b border-white/25" />
            {POSITIONS.map(({ id, name, spot }) => (
              <label key={id} title={name} style={{ left: `${spot.x}%`, top: `${102 - spot.y}%` }} className="absolute flex size-11 -translate-x-1/2 -translate-y-1/2 cursor-pointer items-center justify-center rounded-full border-2 border-white/40 bg-slate-950/70 text-xs font-bold text-white transition has-[:checked]:scale-110 has-[:checked]:border-gold has-[:checked]:bg-gold has-[:checked]:text-slate-950 has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-white">
                <input type="radio" name="position" value={id} aria-label={name} checked={p.position === id} onChange={() => set({ position: id })} className="sr-only" />
                {id}
              </label>
            ))}
          </div>
        </Part>

        {styles && (
          <Part legend="Style of play" note="It decides what your player is good at in the beginning. With every match you play you can train whatever you like." onLook={whole}>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
              {STYLES.map((s) => (
                <label key={s.id} className={optionClass}>
                  <input type="radio" name="style" value={s.id} checked={style === s.id} onChange={() => setStyle(s.id)} className="sr-only" />
                  <span className="text-sm font-medium">{s.name}</span>
                  <span className="text-[11px] text-muted-foreground">{s.hint}</span>
                </label>
              ))}
              <div className="flex flex-col items-center justify-center rounded-xl bg-gold/10 p-2 text-center" aria-live="polite">
                <span className="text-2xl font-black tabular-nums text-gold">{overallOf(p.position, styles[style])}</span>
                <span className="text-[11px] text-muted-foreground">as {positionOf(p.position).name.toLowerCase()}</span>
              </div>
            </div>
            <dl className="grid grid-cols-3 gap-x-4 gap-y-2 pt-1 sm:grid-cols-6">
              {statLabels(p.position).map(({ key, name }) => (
                <div key={key}>
                  <dt className="truncate text-[11px] text-muted-foreground">{name}</dt>
                  <dd className="text-sm font-bold tabular-nums">{styles[style][key]}</dd>
                  <div className="mt-0.5 h-1 overflow-hidden rounded-full bg-muted" aria-hidden><div className="h-full rounded-full bg-primary transition-[width]" style={{ width: `${styles[style][key]}%` }} /></div>
                </div>
              ))}
            </dl>
          </Part>
        )}

        <Part legend="Better foot" onLook={whole}>
          <div className="grid grid-cols-2 gap-2">
            {(["left", "right"] as const).map((foot) => (
              <label key={foot} className={cn(optionClass, "items-center capitalize")}>
                <input type="radio" name="foot" value={foot} checked={p.foot === foot} onChange={() => set({ foot })} className="sr-only" />
                <span className="text-sm font-medium">{foot}</span>
              </label>
            ))}
          </div>
        </Part>

        <Part legend="Face" onLook={() => setAim("face")}>
          <div className="grid grid-cols-6 gap-2 sm:grid-cols-8">
            {Array.from({ length: HEADS }, (_, head) => (
              <label key={head} className="relative flex aspect-square cursor-pointer items-center justify-center overflow-hidden rounded-xl border-2 bg-slate-800 text-sm font-bold text-white/70 transition has-[:checked]:border-gold has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring">
                <input type="radio" name="head" value={head} aria-label={`Face ${head + 1}`} checked={p.look.head === head} onChange={() => look({ head })} className="sr-only" />
                {/* eslint-disable-next-line @next/next/no-img-element -- drawn in this browser a moment ago */}
                {faces?.[head] ? <img src={faces[head]} alt="" className="size-full object-cover" /> : head + 1}
              </label>
            ))}
          </div>
        </Part>

        <Part legend={`Height: ${p.look.height} cm`} onLook={whole}>
          <input type="range" aria-label="Height in centimetres" min={HEIGHT.least} max={HEIGHT.most} value={p.look.height} onChange={(e) => look({ height: Number(e.target.value) })} className="w-full accent-primary" />
        </Part>

        <Part legend="Build" onLook={whole}>
          <div className="grid grid-cols-5 gap-1.5">
            {BUILDS.map((name, build) => (
              <label key={name} className={cn(optionClass, "items-center px-1 py-2")}>
                <input type="radio" name="build" value={build} checked={p.look.build === build} onChange={() => look({ build })} className="sr-only" />
                <span className="text-xs font-medium">{name}</span>
              </label>
            ))}
          </div>
        </Part>

        <Part legend={`Boots: ${BOOTS[p.look.boots].name}`} onLook={() => setAim("boots")}>
          <div className="flex flex-wrap gap-2.5">
            {BOOTS.map(({ name, colour }, boots) => (
              <label key={name} title={name} style={{ background: colour }} className="flex size-10 cursor-pointer items-center justify-center rounded-full border-2 border-white/30 ring-offset-2 ring-offset-card has-[:checked]:ring-2 has-[:checked]:ring-gold has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring">
                <input type="radio" name="boots" value={boots} aria-label={name} checked={p.look.boots === boots} onChange={() => look({ boots })} className="sr-only" />
                {p.look.boots === boots && <Check className={cn("size-5", boots === 1 ? "text-white" : "text-slate-950")} strokeWidth={3} aria-hidden />}
              </label>
            ))}
          </div>
        </Part>

        {r?.message && <p role={r.ok ? "status" : "alert"} className={cn("rounded-md px-3 py-2 text-sm", r.ok ? "bg-primary/10 text-primary" : "bg-destructive/10 text-destructive")}>{r.message}</p>}
        <Button type="submit" size="lg" disabled={pending || !hydrated} className="h-11 w-full text-base">
          {pending ? "One moment…" : player ? "Save" : "Start the career"}
        </Button>
      </div>
    </form>
  );
}

/** Goodbye to a player, after asking twice. */
export function Retire({ name }: { name: string }) {
  const router = useRouter();
  const [sure, setSure] = useState(false), [message, setMessage] = useState<string | null>(null), [pending, start] = useTransition();
  if (!sure) return <Button type="button" variant="ghost" size="sm" className="text-muted-foreground" onClick={() => setSure(true)}>Retire {name} and start again</Button>;
  return (
    <div role="alert" className="flex flex-wrap items-center gap-3 rounded-xl border border-destructive/40 bg-destructive/10 p-3 text-sm">
      <p className="min-w-0 flex-1 basis-64">{message ?? <>The career of <b>{name}</b> ends: abilities, goals and career XP are gone for good. Your coins, cards and match reports stay.</>}</p>
      <Button type="button" variant="destructive" disabled={pending} onClick={() => start(async () => {
        const r = await retirePlayer();
        if (r.ok) router.push("/career");
        else setMessage(r.message ?? "Please try again.");
      })}>{pending ? "One moment…" : "Yes, retire"}</Button>
      <Button type="button" variant="outline" onClick={() => setSure(false)}>Keep playing</Button>
    </div>
  );
}
