import { Activity, Bike, Dumbbell, Flame, Footprints, Waves } from "lucide-react";
import { getSportConfig } from "@shared/config/sport-config";
import { cn } from "@shared/lib/utils";

export function SportGlyph({ sport, hard = false, className }: {
  readonly sport: string;
  readonly hard?: boolean;
  readonly className?: string;
}) {
  const cfg = getSportConfig(sport);
  const Icon = cfg.isStrength ? Dumbbell : cfg.isRide ? Bike : cfg.isWater ? Waves
    : hard ? Flame : cfg.isRun || cfg.family === "walking" || cfg.family === "hiking" ? Footprints : Activity;
  return <Icon data-sport-glyph className={cn("size-3.5 shrink-0", className)} aria-hidden="true" />;
}
