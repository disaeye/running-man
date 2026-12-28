"use client";

import type { StrengthTemplateDTO } from "../types";
import { RunnerChainBadge } from "./RunnerChainBadge";

export function StrengthTemplateGrid({
  templates,
  onSelect,
}: {
  readonly templates: readonly StrengthTemplateDTO[];
  readonly onSelect: (tpl: StrengthTemplateDTO) => void;
}) {
  return (
    <div className="space-y-3" data-testid="strength-template-grid">
      <div className="text-caption1 font-medium text-text-muted">跑者专项模板</div>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        {templates.map((tpl) => (
            <button
              key={tpl.template_key}
              type="button"
              onClick={() => onSelect(tpl)}
              className="focus-ring tactile flex flex-col items-start gap-2.5 rounded-lg border border-border-subtle/80 bg-surface-card p-4 text-left shadow-[var(--shadow-card)] transition-[background-color,border-color,box-shadow] hover:border-primary/30 hover:bg-surface-raised hover:shadow-[var(--shadow-panel)] dark:border-border-subtle"
            >
              <div className="flex w-full items-center justify-between gap-2">
                <span className="min-w-0 font-semibold text-text-primary">{tpl.title}</span>
                <span className="num shrink-0 text-caption1 text-text-muted">{tpl.estimated_minutes} min</span>
              </div>
              <p className="line-clamp-1 text-caption1 text-text-secondary">{tpl.subtitle}</p>
              <div className="flex flex-wrap gap-1.5">
                {tpl.focus_chains.map((c) => (
                  <RunnerChainBadge key={c} chain={c} />
                ))}
              </div>
            </button>
        ))}
      </div>
    </div>
  );
}
