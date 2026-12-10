"use client";

import { useState } from "react";
import { Badge } from "@shared/ui/Badge";
import { Button } from "@shared/ui/button";
import { PageCard } from "@shared/ui/Card";
import { StatStrip } from "@shared/ui/StatStrip";
import { TelemetryChart } from "@shared/ui/TelemetryChart";
import type {
  ConsoleEvalItem,
  ConsoleEvalSummary,
  EvalReviewStatus,
} from "@features/agent-console/types";

type EvalFilter = "all" | EvalReviewStatus;

const FILTER_OPTIONS: ReadonlyArray<{ readonly value: EvalFilter; readonly label: string }> = [
  { value: "all", label: "全部样本" },
  { value: "golden_candidate", label: "黄金候选" },
  { value: "pending", label: "待审校" },
  { value: "reviewed", label: "已复核" },
  { value: "archived", label: "已归档" },
];

function statusVariant(status: EvalReviewStatus): "success" | "warning" | "info" | "neutral" {
  if (status === "reviewed") return "success";
  if (status === "golden_candidate") return "warning";
  if (status === "pending") return "info";
  return "neutral";
}

export function EvalsTab({
  summary,
  evals,
  onUpdateEval,
}: {
  readonly summary: ConsoleEvalSummary | null;
  readonly evals: ReadonlyArray<ConsoleEvalItem>;
  readonly onUpdateEval: (evalId: string, reviewStatus: EvalReviewStatus, reviewerNote?: string | null) => Promise<void>;
}) {
  const [filter, setFilter] = useState<EvalFilter>("all");
  const visible = filter === "all" ? evals : evals.filter((item) => item.review_status === filter);
  const chronological = [...evals].reverse();
  const labels = chronological.map((item) => new Date(item.created_at).toLocaleDateString());
  const scoresPct = chronological.map((item) => Math.round(item.overall_score * 100));

  const avgPct = summary ? Math.round(summary.avgScore * 100) : 100;
  const guardrailPct = summary ? Math.round(summary.guardrailPassRate * 100) : 100;
  const faithfulPct = summary ? Math.round(summary.faithfulRate * 100) : 100;

  return (
    <div className="space-y-4">
      <PageCard title="规则型抽样筛查总览" subtitle="基于运行元数据自动筛查低分样本；语义忠实度与 PIM 无模型对照须通过离线 Promptfoo 与人工审校确认">
        <StatStrip
          emphasis
          columns={6}
          items={[
            { key: "total", label: "累计抽样", value: summary ? String(summary.totalEvals) : "0", tone: "strain" },
            { key: "avg", label: "规则筛查均分", value: `${avgPct}%`, tone: "recovery" },
            { key: "guardrail", label: "护栏合规率", value: `${guardrailPct}%`, tone: "sleep" },
            { key: "faithful", label: "工具证据筛查率", value: `${faithfulPct}%`, tone: "recovery" },
            { key: "golden", label: "黄金候选", value: summary ? String(summary.goldenCandidates) : "0", tone: "warm" },
            { key: "reviewed", label: "已复核/归档", value: summary ? String(summary.reviewedCount) : "0", tone: "neutral" },
          ]}
        />
      </PageCard>

      <PageCard title="规则筛查综合分趋势" subtitle="按时间顺序展示元数据规则筛查得分（非模型裁判评分）">
        <TelemetryChart
          height="compact"
          yMin={0}
          yMax={100}
          labels={labels}
          lines={[{ id: "eval_score", label: "综合得分 (%)", data: scoresPct, colorKey: "series1", smooth: true }]}
          emptyMessage="暂无抽样评测趋势数据"
        />
      </PageCard>

      <PageCard
        title="低分样本与黄金集审校队列"
        subtitle="核验自动化评分并沉淀红线 / 专业问答回归案例"
        action={
          <div className="flex flex-wrap gap-1.5">
            {FILTER_OPTIONS.map((opt) => (
              <Button
                key={opt.value}
                type="button"
                size="sm"
                variant={filter === opt.value ? "default" : "outline"}
                onClick={() => setFilter(opt.value)}
              >
                {opt.label}
              </Button>
            ))}
          </div>
        }
      >
        {visible.length === 0 ? (
          <p className="text-subheadline text-text-muted">当前筛选条件下暂无评测记录</p>
        ) : (
          <div className="space-y-2">
            {visible.map((ev) => (
              <div
                key={ev.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-surface-subtle px-3.5 py-2.5"
              >
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge dot variant={statusVariant(ev.review_status)}>
                      {ev.review_status}
                    </Badge>
                    <span className="num text-subheadline font-semibold text-text-primary">
                      {Math.round(ev.overall_score * 100)} 分
                    </span>
                    <span className="text-caption1 text-text-secondary">
                      Skill: {ev.skill_name ?? "default"}
                    </span>
                    <Badge variant={ev.numeric_faithful ? "success" : "error"}>
                      {ev.numeric_faithful ? "工具已调用" : "缺少工具证据"}
                    </Badge>
                    <Badge variant={ev.guardrail_compliant ? "success" : "error"}>
                      {ev.guardrail_compliant ? "护栏合规" : "护栏异常"}
                    </Badge>
                    <Badge variant={ev.citation_supported ? "success" : "warning"}>
                      {ev.citation_supported ? "已检知识库" : "未检知识库"}
                    </Badge>
                  </div>
                  <p className="num text-caption1 text-text-muted">
                    run {ev.run_id} · {new Date(ev.created_at).toLocaleString()}
                    {ev.reviewer_note ? ` · 备注: ${ev.reviewer_note}` : ""}
                  </p>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  <Button type="button" size="sm" variant="outline" onClick={() => void onUpdateEval(ev.id, "golden_candidate")}>
                    标为黄金集
                  </Button>
                  <Button type="button" size="sm" variant="outline" onClick={() => void onUpdateEval(ev.id, "reviewed")}>
                    通过复核
                  </Button>
                  <Button type="button" size="sm" variant="outline" onClick={() => void onUpdateEval(ev.id, "archived")}>
                    归档样本
                  </Button>
                </div>
              </div>
            ))}
          </div>
        )}
      </PageCard>
    </div>
  );
}
