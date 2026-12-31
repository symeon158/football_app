import { cn } from "@/lib/utils";

/** A mark for a match (4 to 10). */
export function Rating({ value, className }: { value: number; className?: string }) {
  return <span className={cn("flex h-7 w-10 shrink-0 items-center justify-center rounded-md text-sm font-black tabular-nums text-black", value >= 7.5 ? "bg-primary" : value >= 6 ? "bg-gold" : "bg-orange-400", className)}>{value.toFixed(1)}</span>;
}
