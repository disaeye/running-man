"use client";

import { DateInput } from "@shared/ui/DateInput";
import { Input } from "@shared/ui/input";
import {
  DISTANCE_CATEGORY_LABELS,
  type DistanceCategory,
  type MarathonEdition,
  type MarathonEvent,
} from "@shared/types/marathons";
import { MarathonPicker, type MarathonSelection } from "@features/marathons/components/MarathonPicker";

export interface MarathonPlanDraft {
  event: MarathonEvent | null;
  edition: MarathonEdition | null;
  distance: DistanceCategory;
  raceDate: string;
  hours: string;
  mins: string;
  secs: string;
}

interface Props {
  draft: MarathonPlanDraft;
  onChange: (next: MarathonPlanDraft) => void;
}

const ALL_DISTANCES: readonly DistanceCategory[] = ["marathon", "half", "10k", "5k"];

export function marathonDraftTargetSeconds(draft: MarathonPlanDraft): number | null {
  if (!draft.hours && !draft.mins && !draft.secs) return null;
  const total = (Number(draft.hours) || 0) * 3600 + (Number(draft.mins) || 0) * 60 + (Number(draft.secs) || 0);
  return total > 0 ? total : null;
}

export function PlanMarathonQuickSetup({ draft, onChange }: Props) {
  const handleSelect = ({ event, edition, distance }: MarathonSelection) => {
    onChange({
      ...draft,
      event,
      edition,
      distance,
      raceDate: edition?.race_date ?? draft.raceDate,
    });
  };

  const supported = draft.event?.distances ?? ALL_DISTANCES;

  return (
    <div className="flex flex-col gap-3">
      <MarathonPicker
        selectedEventKey={draft.event?.event_key ?? null}
        onSelect={handleSelect}
        onClear={() => onChange({ ...draft, event: null, edition: null })}
        upcomingOnly
        compact
      />

      {draft.event ? (
        <>
          <div>
            <span className="text-subheadline font-medium text-text-secondary">参赛项目</span>
            <div className="mt-1.5 grid grid-cols-4 gap-2">
              {ALL_DISTANCES.map((cat) => {
                const offered = supported.includes(cat);
                return (
                  <button
                    key={cat}
                    type="button"
                    aria-pressed={draft.distance === cat}
                    onClick={() => onChange({ ...draft, distance: cat })}
                    className={`min-h-10 rounded-xl border text-caption1 font-medium transition-colors ${
                      draft.distance === cat
                        ? "border-accent bg-accent/15 text-accent-strong"
                        : offered
                          ? "border-border-default text-text-secondary hover:text-text-primary"
                          : "border-border-subtle text-text-muted opacity-60"
                    }`}
                  >
                    {DISTANCE_CATEGORY_LABELS[cat]}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label className="flex flex-col gap-1">
              <span className="text-subheadline font-medium text-text-secondary">比赛日期</span>
              <DateInput
                aria-label="比赛日期"
                value={draft.raceDate}
                onChange={(v) => onChange({ ...draft, raceDate: v })}
              />
            </label>
            <div>
              <span className="text-subheadline font-medium text-text-secondary">目标完赛用时（可选）</span>
              <div className="mt-1 grid grid-cols-3 gap-1.5">
                <Input
                  type="number"
                  min={0}
                  max={24}
                  placeholder="时"
                  value={draft.hours}
                  onChange={(e) => onChange({ ...draft, hours: e.target.value })}
                />
                <Input
                  type="number"
                  min={0}
                  max={59}
                  placeholder="分"
                  value={draft.mins}
                  onChange={(e) => onChange({ ...draft, mins: e.target.value })}
                />
                <Input
                  type="number"
                  min={0}
                  max={59}
                  placeholder="秒"
                  value={draft.secs}
                  onChange={(e) => onChange({ ...draft, secs: e.target.value })}
                />
              </div>
            </div>
          </div>
        </>
      ) : null}
    </div>
  );
}
