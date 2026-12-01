"use client";

import { Sparkles } from "lucide-react";
import { Badge } from "@shared/ui/Badge";
import { RUNNER_CHAIN_LABEL, type StrengthTemplateDTO } from "../types";

export function StrengthTemplateGrid({
  templates,
  onSelect,
}: {
  readonly templates: readonly StrengthTemplateDTO[];
  readonly onSelect: (tpl: StrengthTemplateDTO) => void;
}) {
  return (
    <div className="space-y-3" data-testid="strength-template-grid">
      <div className="flex items-center gap-2 text-caption1 font-medium text-text-muted">
        <Sparkles className="size-3.5 text-accent-strong" aria-hidden="true" />
        <span>快速套用跑者专项模板</span>
      </div>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        {templates.map((tpl) => (
          <button
            key={tpl.template_key}
            type="button"
            onClick={() => onSelect(tpl)}
            className="focus-ring tactile flex flex-col items-start gap-2 rounded-2xl border border-border-subtle bg-surface-card p-4 text-left shadow-[var(--shadow-card)] transition-colors hover:border-primary/40 hover:bg-surface-overlay"
          >
            <div className="flex w-full items-center justify-between gap-2">
              <span className="font-semibold text-text-primary">{tpl.title}</span>
              <span className="num text-caption1 text-text-muted">{tpl.estimated_minutes} min</span>
            </div>
            <p className="text-caption1 text-text-secondary">{tpl.subtitle}</p>
            <div className="flex flex-wrap gap-1.5">
              {tpl.focus_chains.map((c) => (
                <Badge key={c} variant="accent">
                  {RUNNER_CHAIN_LABEL[c] ?? c}
                </Badge>
              ))}
            </div>
          </button>
        ))}
      </div>
    </div>
  );
}
