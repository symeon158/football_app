import { formatLabel, PITCH_LABELS, type LeagueRules } from "@/lib/validation/league";

/** A league's house rules, to read. */
export function RulesList({ rules }: { rules: LeagueRules }) {
  const rows = [
    ["Format", formatLabel(rules.format)],
    ["Length", `2 × ${rules.halfMinutes} min`],
    ["Offside", rules.offside ? "On" : "Off"],
    ["Golden goal", rules.goldenGoal ? "On" : "Off"],
    ["First to", rules.firstTo ? `${rules.firstTo} goals` : "Off"],
    ["Home pitch", PITCH_LABELS[rules.homePitch]],
  ];
  return (
    <dl className="grid grid-cols-2 gap-2 text-center sm:grid-cols-3">
      {rows.map(([k, v]) => (
        <div key={k} className="rounded-lg bg-muted/40 px-2 py-2">
          <dt className="text-[11px] text-muted-foreground">{k}</dt>
          <dd className="text-sm font-semibold">{v}</dd>
        </div>
      ))}
    </dl>
  );
}
