"use client";

import { useState } from "react";
import Link from "next/link";
import { apiFetch } from "@shared/lib/api";
import { Badge } from "@shared/ui/Badge";
import { Button } from "@shared/ui/button";
import { InsetBlock } from "@shared/ui/InsetBlock";
import { LinearGauge, type LinearGaugeBand } from "@shared/ui/LinearGauge";
import { ReadinessArcGauge } from "@shared/ui/ReadinessArcGauge";
import { TelemetryChart } from "@shared/ui/TelemetryChart";
import { HitlDraftCard } from "@features/agent/HitlDraftCard";
import type { AgentUiCard } from "@features/agent/types";

const ACWR_BANDS: readonly LinearGaugeBand[] = [
  { key: "under", fromPct: 0, toPct: 40, toneClass: "bg-fill-warm/65" },
  { key: "sweet", fromPct: 40, toPct: 65, toneClass: "bg-fill-recovery/90" },
  { key: "caution", fromPct: 65, toPct: 75, toneClass: "bg-chart-load/85" },
  { key: "danger", fromPct: 75, toPct: 100, toneClass: "bg-z5/85" },
];

function MetricGrid({ metrics }: { readonly metrics: NonNullable<AgentUiCard["metrics"]> }) {
  return (
    <dl className="grid grid-cols-2 gap-2 pt-1 sm:grid-cols-4">
      {metrics.map((metric) => (
        <div key={metric.label} className="rounded-lg bg-surface-card px-2.5 py-2">
          <dt className="truncate text-caption1 text-text-muted">{metric.label}</dt>
          <dd className="num truncate text-subheadline font-semibold text-text-primary">
            {metric.value}
          </dd>
        </div>
      ))}
    </dl>
  );
}

function PreferenceConfirmBox({
  proposal,
}: {
  readonly proposal: NonNullable<AgentUiCard["preferenceProposal"]>;
}) {
  const [state, setState] = useState<"pending" | "confirmed" | "dismissed">("pending");
  const confirm = async () => {
    if (proposal.memory_id) {
      await apiFetch(`/agent/memories/${proposal.memory_id}`, {
        method: "PATCH",
        body: JSON.stringify({ status: "active" }),
      });
    } else if (proposal.constraint) {
      await apiFetch("/agent/memories", {
        method: "POST",
        body: JSON.stringify({ memory_type: "standing_profile", category: "training_preference", content: proposal.constraint }),
      });
    }
    setState("confirmed");
  };
  const dismiss = async () => {
    if (proposal.memory_id) {
      await apiFetch(`/agent/memories/${proposal.memory_id}`, { method: "DELETE" });
    }
    setState("dismissed");
  };
  return (
    <div className="space-y-2 rounded-lg bg-surface-card p-3 text-caption1 text-text-secondary">
      <p className="text-text-primary">{proposal.summary}</p>
      {state === "pending" ? (
        <div className="flex flex-wrap gap-2">
          <Button type="button" size="sm" onClick={() => void confirm()}>确认写入偏好</Button>
          <Button type="button" size="sm" variant="outline" onClick={() => void dismiss()}>忽略</Button>
        </div>
      ) : (
        <Badge variant={state === "confirmed" ? "success" : "neutral"}>
          {state === "confirmed" ? "已确认写入长期偏好" : "已忽略该提议"}
        </Badge>
      )}
    </div>
  );
}

export function UiCardRenderer({ card }: { readonly card: AgentUiCard }) {
  const kind = card.kind ?? card.card_type ?? "generic";

  return (
    <InsetBlock tone="accent" className="mt-2 space-y-3">
      <div className="flex items-center justify-between gap-2">
        <p className="text-subheadline font-semibold text-text-primary">{card.title}</p>
        {card.link ? (
          <Link
            href={card.link.href}
            className="focus-ring inline-flex min-h-11 items-center rounded-lg px-2 text-caption1 font-medium text-accent-strong hover:bg-surface-card lg:min-h-10"
          >
            {card.link.label}
          </Link>
        ) : null}
      </div>

      {card.summary ? (
        <p className="text-caption1 leading-relaxed text-text-secondary">{card.summary}</p>
      ) : null}

      {kind === "readiness" && card.gauge ? (
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
          <ReadinessArcGauge score={card.gauge.score} level={card.gauge.level} size={88} />
          <div className="min-w-0 flex-1 space-y-1.5">
            {card.gauge.valuePct != null ? (
              <LinearGauge
                valuePct={card.gauge.valuePct}
                bands={ACWR_BANDS}
                leftLabel={card.gauge.leftLabel ?? "0.0"}
                centerLabel={card.gauge.centerLabel ?? "0.80–1.30 安全带"}
                rightLabel={card.gauge.rightLabel ?? "2.0+"}
                ariaLabel="急慢性负荷比 ACWR 安全走廊"
              />
            ) : (
              <p className="text-caption1 text-text-muted">ACWR 负荷比积累中（需至少 7 天训练记录）</p>
            )}
          </div>
        </div>
      ) : null}

      {kind === "load_summary" && card.gauge ? (
        <LinearGauge
          valuePct={card.gauge.valuePct ?? null}
          bands={ACWR_BANDS}
          leftLabel={card.gauge.leftLabel ?? ""}
          centerLabel={card.gauge.centerLabel ?? ""}
          rightLabel={card.gauge.rightLabel ?? ""}
          ariaLabel={card.title}
        />
      ) : null}

      {kind === "workout_review" && card.chart && card.chart.labels.length >= 2 ? (
        <TelemetryChart
          height="compact"
          labels={card.chart.labels}
          bars={{
            id: card.card_id,
            label: card.chart.unit ? `距离 (${card.chart.unit})` : card.title,
            data: card.chart.values,
            colorKey: "chartPace",
          }}
        />
      ) : null}

      {kind === "sources" && card.sources && card.sources.length > 0 ? (
        <ul className="space-y-1.5 text-caption1 text-text-secondary">
          {card.sources.map((src) => {
            const safeUrl = src.url && /^https?:\/\//i.test(src.url) ? src.url : null;
            return (
              <li
                key={src.chunk_id ?? `${src.title}-${src.source}`}
                className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-surface-card px-2.5 py-2"
              >
                <div className="min-w-0 flex-1 space-y-0.5">
                  <div className="flex flex-wrap items-center gap-1.5">
                    {src.evidence_level ? <Badge variant="info">L{src.evidence_level}</Badge> : null}
                    <span className="truncate font-medium text-text-primary">{src.title}</span>
                  </div>
                  <p className="truncate text-caption1 text-text-muted">
                    {src.section_path ? `${src.section_path} · ${src.source}` : src.source}
                    {src.doi ? ` · DOI: ${src.doi}` : ""}
                  </p>
                </div>
                {safeUrl ? (
                  <a
                    href={safeUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="focus-ring inline-flex min-h-11 items-center rounded-lg px-2 text-caption1 font-medium text-accent-strong underline lg:min-h-10"
                  >
                    查看原文
                  </a>
                ) : null}
              </li>
            );
          })}
        </ul>
      ) : null}

      {kind === "preferences_confirm" && card.preferenceProposal ? (
        <PreferenceConfirmBox proposal={card.preferenceProposal} />
      ) : null}

      {kind === "hitl_draft" && card.hitlDraft ? (
        <HitlDraftCard draft={card.hitlDraft} />
      ) : null}

      {card.metrics && card.metrics.length > 0 ? <MetricGrid metrics={card.metrics} /> : null}
    </InsetBlock>
  );
}
