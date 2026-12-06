"use client";

import { Badge } from "@shared/ui/Badge";
import type { HrScheme } from "@features/settings/hooks/useZoneOverrides";

/**
 * Zone scheme picker.
 *
 * The five-zone structure is fixed; a scheme only changes how the boundaries
 * are computed. Two things the UI must be honest about:
 *
 * - A scheme whose inputs are missing is shown disabled with the missing field
 *   named, rather than selectable and then silently producing no zones.
 * - Each scheme displays what its percentages are taken *of*. "Z4 = 95%" is
 *   meaningless without that, and conflating two references is exactly the bug
 *   this picker exists to prevent.
 */

export interface ZoneSchemeOption {
  key: HrScheme;
  label: string;
  reference: string;
  citation: string | null;
  available: boolean;
  missing: string[];
}

interface Props {
  current: HrScheme;
  options: ZoneSchemeOption[];
  saving: boolean;
  citation: string | null;
  onSelect: (scheme: HrScheme) => Promise<boolean>;
}

const REFERENCE_LABEL: Record<string, string> = {
  hr_max: "最大心率",
  lthr: "乳酸阈心率",
  hr_reserve: "储备心率",
};

const REQUIREMENT_LABEL: Record<string, string> = {
  hr_max: "最大心率",
  lthr: "乳酸阈心率",
  resting_hr: "静息心率",
};

export function HrSchemePicker({ current, options, saving, citation, onSelect }: Props) {
  return (
    <div data-testid="hr-scheme-picker">
      <div className="grid grid-cols-1 gap-1.5 rounded-xl bg-surface-overlay p-1 sm:grid-cols-3">
        {options.map((option) => {
          const active = option.key === current;
          return (
            <button
              key={option.key}
              type="button"
              disabled={saving || !option.available}
              aria-pressed={active}
              data-testid={`hr-scheme-${option.key}`}
              onClick={() => void onSelect(option.key)}
              // 14px 轨道内不再放 12px 圆角的选项（同心规则：14 − 4 = 10px）。
              className={`focus-ring min-h-11 border px-3 py-2.5 text-left transition-colors ${
                active
                  ? "border-accent/40 bg-surface-raised shadow-[var(--shadow-card)]"
                  : option.available
                    ? "border-transparent bg-transparent hover:bg-surface-card/60"
                    : "cursor-not-allowed border-transparent bg-surface-sunken/50 opacity-60"
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className={`text-caption1 font-semibold ${active ? "text-accent-strong" : "text-text-primary"}`}>
                  {option.label}
                </span>
                {active && <Badge variant="info">当前</Badge>}
              </div>
              <span className="mt-1 block text-caption1 text-text-muted">
                基准：{REFERENCE_LABEL[option.reference] ?? option.reference}
              </span>
              {!option.available && (
                <span className="mt-1 block text-caption1 text-warning">
                  需要{option.missing.map((f) => REQUIREMENT_LABEL[f] ?? f).join("、")}
                </span>
              )}
            </button>
          );
        })}
      </div>
      {citation && (
        <details
          className="mt-2 text-caption1 text-text-muted"
          data-testid="hr-scheme-citation"
        >
          <summary className="inline-flex min-h-11 cursor-pointer items-center py-2 text-text-secondary">依据与出处</summary>
          <p className="mt-1.5 leading-relaxed">{citation}</p>
        </details>
      )}
    </div>
  );
}
