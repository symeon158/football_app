"use client";

import { Gamepad2, Megaphone, Shield, Swords, Target, TriangleAlert } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useActionState, useEffect, useState, useSyncExternalStore, useTransition } from "react";

import { kickOff, type KickoffState } from "@/app/(game)/matches/actions";
import { Coins } from "@/components/game/coins";
import { Crest } from "@/components/game/crest";
import { RulesList } from "@/components/league/rules-list";
import { Button, buttonVariants } from "@/components/ui/button";
import { graphicsCard } from "@/lib/match3d/device";
import type { Format } from "@/lib/match3d/pitch";
import { LENGTHS } from "@/lib/play/team";
import { useHydrated } from "@/lib/use-hydrated";
import { cn } from "@/lib/utils";
import { formatLabel, type LeagueRules } from "@/lib/validation/league";

type SquadOption = {
  id: string;
  name: string;
  logoTemplate: string;
  primaryColor: string;
  secondaryColor: string;
  formation: string;
  tactic: string;
  isActive: boolean;
  ready: boolean;
  missing: number;
  overall: number | null;
  chemistry: number | null;
};

type Props = {
  squads: SquadOption[];
  idempotencyKey: string; // fresh per page render; a double submit reuses it
  rewards: { difficulty: string; result: string; coins: number; xp: number }[];
  goalBonus: number;
  goalBonusCap: number;
  matchdayIncome: number;
  rewardedLeft: number;
  rewardedPerDay: number;
  playsLeft: number;
  /** Challenge mode: play this manager's active squad instead of a generated opponent. */
  challenge?: { username: string; teamName: string; rewardedLeft: number; rewardedPerOpponent: number };
  /** League match: the league's rules decide how it is played, so there is no choice of mode and length. */
  league?: {
    id: string;
    name: string;
    rules: LeagueRules;
    /** The viewer's home match against this opponent that counts for the table, once it has been started. */
    first?: { matchId: string | null; finished: boolean };
  };
};

const MODES = [
  { value: "play", label: "Play it yourself", icon: Gamepad2, hint: "You move the players: run, pass, tackle, shoot. Your goals are the result." },
  { value: "manage", label: "Manage the team", icon: Megaphone, hint: "Your team plays. You choose tactics and decide the big moments." },
] as const;

const noSubscribe = () => () => {};
const hasWebGL = () => graphicsCard() !== null;

/** The key of the last kick-off: it belongs to that match now. */
let used = "";

const TACTICS = [
  { value: "balanced", label: "Balanced", icon: Target, hint: "Even focus" },
  { value: "attacking", label: "Attacking", icon: Swords, hint: "More chances both ways" },
  { value: "defensive", label: "Defensive", icon: Shield, hint: "Tighter, fewer chances" },
] as const;

const DIFFICULTIES = [
  { value: "easy", label: "Easy", hint: "Opponent ≈ 5 below you" },
  { value: "normal", label: "Normal", hint: "Evenly matched" },
  { value: "hard", label: "Hard", hint: "Opponent ≈ 5 above you" },
] as const;

const FORMATS: { value: Format; hint: string }[] = [
  { value: "11v11", hint: "Your whole team on the full pitch" },
  { value: "5v5", hint: "Your best five on a small pitch with boards" },
  { value: "3v3", hint: "Your best three, a tiny pitch, goals all the time" },
];

const optionClass =
  "flex cursor-pointer flex-col gap-1 rounded-xl border p-3 transition has-[:checked]:border-primary has-[:checked]:bg-primary/10 has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring";

/** Local time of the next UTC midnight, e.g. "02:00". Client-only (depends on the clock and time zone). */
function localResetTime(): string {
  const now = new Date();
  const reset = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1));
  return reset.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

function RewardAllowance({ left, perDay, hydrated }: { left: number; perDay: number; hydrated: boolean }) {
  const used = Math.min(perDay, perDay - left);
  const resets = `Resets at midnight UTC${hydrated ? ` (${localResetTime()} your time)` : ""}.`;

  if (left <= 0) {
    return (
      <div role="status" className="flex gap-3 rounded-xl border border-gold/50 bg-gold/10 p-3 text-sm">
        <TriangleAlert className="mt-0.5 size-5 shrink-0 text-gold" aria-hidden />
        <div>
          <p className="font-semibold">Daily reward limit reached ({perDay}/{perDay} paid matches)</p>
          <p className="text-muted-foreground">
            You can keep playing friendlies — they still count towards challenges, but give no coins or XP. {resets}
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-1.5">
      <div className="flex items-baseline justify-between text-xs">
        <span className="font-medium">Paid matches today</span>
        <span className={left <= 3 ? "font-semibold text-gold" : "text-muted-foreground"}>
          {left <= 3 ? `Only ${left} left` : `${left} of ${perDay} left`}
        </span>
      </div>
      <div className="h-1.5 overflow-hidden rounded-full bg-muted" aria-hidden>
        <div className={cn("h-full rounded-full", left <= 3 ? "bg-gold" : "bg-primary")} style={{ width: `${(used / perDay) * 100}%` }} />
      </div>
      <p className="text-[11px] text-muted-foreground">
        The first {perDay} matches each day give coins and XP; after that they are friendlies. {resets}
      </p>
    </div>
  );
}

export function KickoffForm({ squads, idempotencyKey, rewards, goalBonus, goalBonusCap, matchdayIncome, rewardedLeft: dailyLeft, rewardedPerDay, playsLeft, challenge, league }: Props) {
  const [state, action, pending] = useActionState<KickoffState, FormData>(kickOff, { ok: false });
  const hydrated = useHydrated();
  const initial = squads.find((s) => s.isActive) ?? squads[0];
  const [teamId, setTeamId] = useState(initial?.id ?? "");
  const [tactic, setTactic] = useState(initial?.tactic ?? "balanced");
  const [difficulty, setDifficulty] = useState("normal");
  // To move the players the browser has to show the stadium in 3D.
  const webgl = useSyncExternalStore(noSubscribe, hasWebGL, () => true);
  const [wish, setMode] = useState<(typeof MODES)[number]["value"]>("play");
  const mode = league ? "play" : webgl ? wish : "manage";
  const [minutes, setMinutes] = useState<number>(6);
  const [format, setFormat] = useState<Format>("11v11");
  // With the browser's back button this page is as it was at the last kick-off, and its key would lead to that match again.
  const router = useRouter();
  const [renewing, renew] = useTransition();
  useEffect(() => {
    if (idempotencyKey === used) renew(() => router.refresh());
  }, [idempotencyKey, router]);
  // In a challenge a match is paid only while both the daily and the per-opponent allowance last.
  const rewardedLeft = challenge ? Math.min(dailyLeft, challenge.rewardedLeft) : dailyLeft;
  const squad = squads.find((s) => s.id === teamId) ?? initial;
  const reward = (result: string) => rewards.find((r) => r.difficulty === difficulty && r.result === result);
  const canPlay = Boolean(squad?.ready) && playsLeft > 0 && (!league || webgl);

  return (
    <form action={action} onSubmit={() => void (used = idempotencyKey)} className="space-y-5">
      <input type="hidden" name="key" value={idempotencyKey} />

      {league && (
        <section aria-label="House rules" className="space-y-2 rounded-xl border bg-background/40 p-3">
          <input type="hidden" name="league" value={league.id} />
          <input type="hidden" name="mode" value="play" />
          <h2 className="text-sm font-semibold">House rules of {league.name}</h2>
          <RulesList rules={league.rules} />
          {!league.first ? (
            <p className="text-sm">This match <span className="font-semibold">counts for the table</span>: it is your home match against {challenge?.username}.</p>
          ) : league.first.finished ? (
            <p className="text-sm text-muted-foreground">Your home match against {challenge?.username} is played, so this one is just for fun and doesn&apos;t change the table.</p>
          ) : (
            <p className="text-sm text-gold">
              You haven&apos;t finished your home match against {challenge?.username}, and that is the one that counts for the table.{" "}
              <Link href={`/matches/${league.first.matchId}`} className="font-semibold underline">Finish it</Link>
            </p>
          )}
          {!webgl && <p role="alert" className="text-sm text-gold">League matches are played by hand, and this browser can&apos;t show 3D. Turn on graphics acceleration or try another device.</p>}
        </section>
      )}

      {/* Played by hand, or managed */}
      <fieldset className={cn("space-y-2", league && "hidden")} disabled={Boolean(league)}>
        <legend className="text-sm font-semibold">How do you want to play?</legend>
        <div className="grid gap-2 sm:grid-cols-2">
          {MODES.map(({ value, label, icon: Icon, hint }) => (
            <label key={value} className={cn(optionClass, value === "play" && !webgl && "cursor-not-allowed opacity-50")}>
              <input type="radio" name="mode" value={value} checked={mode === value} disabled={value === "play" && !webgl} onChange={() => setMode(value)} className="sr-only" />
              <span className="flex items-center gap-2 font-semibold"><Icon className="size-5 text-primary" />{label}</span>
              <span className="text-xs text-muted-foreground">{value === "play" && !webgl ? "This browser can't show 3D. Turn on graphics acceleration or try another device." : hint}</span>
            </label>
          ))}
        </div>
      </fieldset>

      {/* Squad */}
      <fieldset className="space-y-2">
        <legend className="text-sm font-semibold">Your team</legend>
        <div className="grid gap-2 sm:grid-cols-2">
          {squads.map((s) => (
            <label key={s.id} className={optionClass}>
              <input type="radio" name="teamId" value={s.id} checked={teamId === s.id} onChange={() => { setTeamId(s.id); setTactic(s.tactic); }} className="sr-only" />
              <span className="flex items-center gap-3">
                <Crest template={s.logoTemplate} primary={s.primaryColor} secondary={s.secondaryColor} name={s.name} className="size-10" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium">{s.name}{s.isActive && <span className="ml-1.5 text-[10px] font-semibold uppercase text-primary">active</span>}</span>
                  <span className="block text-xs text-muted-foreground">
                    {s.ready ? `${s.formation} · Rating ${s.overall} · Chemistry ${s.chemistry}` : `${s.missing} starting place(s) empty`}
                  </span>
                </span>
              </span>
            </label>
          ))}
        </div>
        {squad && !squad.ready && (
          <p className="text-sm text-gold">
            Fill every starting place before kick-off. <Link href={`/team?team=${squad.id}`} className="underline">Open the team builder</Link>
          </p>
        )}
      </fieldset>

      {/* Tactic */}
      <fieldset className="space-y-2">
        <legend className="text-sm font-semibold">Tactic</legend>
        <div className="grid grid-cols-3 gap-2">
          {TACTICS.map(({ value, label, icon: Icon, hint }) => (
            <label key={value} className={optionClass}>
              <input type="radio" name="tactic" value={value} checked={tactic === value} onChange={() => setTactic(value)} className="sr-only" />
              <span className="flex items-center gap-1.5 text-sm font-medium"><Icon className="size-4 text-primary" />{label}</span>
              <span className="text-[11px] text-muted-foreground">{hint}</span>
            </label>
          ))}
        </div>
      </fieldset>

      {challenge && (
        <>
          <input type="hidden" name="opponent" value={challenge.username} />
          <input type="hidden" name="difficulty" value="normal" />
        </>
      )}

      {/* Difficulty (generated opponents only) */}
      <fieldset className={cn("space-y-2", challenge && "hidden")} disabled={Boolean(challenge)}>
        <legend className="text-sm font-semibold">Opponent</legend>
        <div className="grid grid-cols-3 gap-2">
          {DIFFICULTIES.map(({ value, label, hint }) => (
            <label key={value} className={optionClass}>
              <input type="radio" name="difficulty" value={value} checked={difficulty === value} onChange={() => setDifficulty(value)} className="sr-only" />
              <span className="text-sm font-medium">{label}</span>
              <span className="text-[11px] text-muted-foreground">{hint}</span>
            </label>
          ))}
        </div>
      </fieldset>

      {/* How many play, and how long (played by hand only) */}
      {mode === "play" && !league && (
        <fieldset className="space-y-2">
          <legend className="text-sm font-semibold">Players</legend>
          <div className="grid grid-cols-3 gap-2">
            {FORMATS.map(({ value, hint }) => (
              <label key={value} className={optionClass}>
                <input type="radio" name="format" value={value} checked={format === value} onChange={() => setFormat(value)} className="sr-only" />
                <span className="text-sm font-medium">{formatLabel(value)}</span>
                <span className="text-[11px] text-muted-foreground">{hint}</span>
              </label>
            ))}
          </div>
        </fieldset>
      )}
      {mode === "play" && !league && (
        <fieldset className="space-y-2">
          <legend className="text-sm font-semibold">Length</legend>
          <div className="grid grid-cols-3 gap-2">
            {LENGTHS.map((m) => (
              <label key={m} className={cn(optionClass, "items-center")}>
                <input type="radio" name="minutes" value={m} checked={minutes === m} onChange={() => setMinutes(m)} className="sr-only" />
                <span className="text-sm font-medium">{m} minutes</span>
              </label>
            ))}
          </div>
        </fieldset>
      )}

      {/* Rewards preview */}
      <div className="rounded-xl border bg-background/40 p-3 text-sm">
        <p className="mb-2 text-xs font-medium uppercase tracking-wider text-muted-foreground">Rewards</p>
        {rewardedLeft > 0 ? (
          <>
            <dl className="grid grid-cols-3 gap-2 text-center">
              {(["win", "draw", "loss"] as const).map((r) => (
                <div key={r} className="rounded-lg bg-muted/40 py-2">
                  <dt className="text-[11px] capitalize text-muted-foreground">{r}</dt>
                  <dd className="font-semibold"><Coins amount={reward(r)?.coins ?? 0} className="text-gold" /></dd>
                  <dd className="text-[11px] text-muted-foreground">+{reward(r)?.xp ?? 0} XP</dd>
                </div>
              ))}
            </dl>
            <p className="mt-2 text-xs text-muted-foreground">
              Plus <Coins amount={goalBonus} className="text-xs" /> per goal (max {goalBonusCap}) and <Coins amount={matchdayIncome} className="text-xs" /> matchday income.
            </p>
          </>
        ) : (
          <p className="text-muted-foreground">
            {challenge && dailyLeft > 0
              ? `No coins or XP from further matches against ${challenge.username} today — they are friendlies.`
              : "No coins or XP from further matches today — they are friendlies."}
          </p>
        )}
      </div>

      <RewardAllowance left={dailyLeft} perDay={rewardedPerDay} hydrated={hydrated} />
      {challenge && dailyLeft > 0 && (
        <p className={cn("text-xs", challenge.rewardedLeft > 0 ? "text-muted-foreground" : "font-medium text-gold")}>
          Paid matches against {challenge.username} today: {challenge.rewardedLeft} of {challenge.rewardedPerOpponent} left
          (limit per opponent, so friends can&apos;t farm coins off each other).
        </p>
      )}

      {state.message && !state.ok && <p role="alert" className="rounded-lg bg-destructive/10 px-3 py-2 text-sm text-destructive">{state.message}</p>}

      <Button type="submit" size="lg" disabled={!canPlay || pending || renewing || !hydrated} className="h-12 w-full gap-2 text-base">
        <Swords className="size-5" />{" "}
        {pending
          ? "Kicking off…"
          : playsLeft <= 0
            ? "No matches left today"
            : `${challenge ? `Challenge ${challenge.teamName}` : "Kick off"}${rewardedLeft > 0 ? "" : " · friendly (no rewards)"}`}
      </Button>
      {!canPlay && squad?.ready === false && (
        <Link href={`/team?team=${squad.id}`} className={cn(buttonVariants({ variant: "outline" }), "w-full")}>Complete your line-up</Link>
      )}
    </form>
  );
}
