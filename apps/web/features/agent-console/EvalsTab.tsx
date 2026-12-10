"use client";

import { useState } from "react";
import { AlertCircle, CheckCircle2, ShieldCheck } from "lucide-react";
import { Badge } from "@shared/ui/Badge";
import { Button } from "@shared/ui/button";
import { PageCard } from "@shared/ui/Card";
import { EmptyState } from "@shared/ui/EmptyState";
import { Skeleton } from "@shared/ui/Skeleton";
import { StatStrip } from "@shared/ui/StatStrip";
import { TelemetryChart } from "@shared/ui/TelemetryChart";
import {
  EVAL_STATUS_META,
  formatShortId,
  formatShortTime,
} from "@features/agent-console/formatters";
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

function EvalSignal({
  ok,
  okText,
  warnText,
  badTone = "error",
}: {
  readonly ok: boolean;
  readonly okText: string;
  readonly warnText: string;
  readonly badTone?: "error" | "warm";
}) {
  return (
    <span
      className={`inline-flex items-center gap-1 text-caption1 ${
        ok ? "text-domain-recovery" : badTone === "error" ? "text-error" : "text-domain-warm"
      }`}
    >
      {ok ? (
        <CheckCircle2 className="size-3.5 shrink-0" aria-hidden="true" />
      ) : (
        <AlertCircle className="size-3.5 shrink-0" aria-hidden="true" />
      )}
      <span>{ok ? okText : warnText}</span>
    </span>
  );
}

export function EvalsTab({
  summary,
  evals,
  loading = false,
  onUpdateEval,
}: {
  readonly summary: ConsoleEvalSummary | null;
  readonly evals: ReadonlyArray<ConsoleEvalItem>;
  readonly loading?: boolean;
  readonly onUpdateEval: (
    evalId: string,
    reviewStatus: EvalReviewStatus,
    reviewerNote?: string | null,
  ) => Promise<void>;
}) {
  const [filter, setFilter] = useState<EvalFilter>("all");
  const [busyId, setBusyId] = useState<string | null>(null);

  const visible = filter === "all" ? evals : evals.filter((item) => item.review_status === filter);
  const chronological = [...evals].reverse();
  const labels = chronological.map((item) => formatShortTime(item.created_at));
  const scoresPct = chronological.map((item) => Math.round(item.overall_score * 100));

  const avgPct = summary ? Math.round(summary.avgScore * 100) : 100;
  const guardrailPct = summary ? Math.round(summary.guardrailPassRate * 100) : 100;
  const faithfulPct = summary ? Math.round(summary.faithfulRate * 100) : 100;

  const handleReview = async (evalId: string, next: EvalReviewStatus) => {
    setBusyId(evalId);
    await onUpdateEval(evalId, next);
    setBusyId(null);
  };

  return (
    <div className="space-y-4">
      <PageCard
        title="规则型抽样筛查总览"
        subtitle="基于运行元数据自动筛查低分样本；语义忠实度须通过离线 Promptfoo 与人工审校确认"
      >
        {loading && !summary ? (
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3" aria-busy="true">
            <Skeleton variant="rectangular" height={60} />
            <Skeleton variant="rectangular" height={60} />
            <Skeleton variant="rectangular" height={60} />
          </div>
        ) : (
          <div className="space-y-3">
            <StatStrip
              bordered={false}
              columns={3}
              items={[
                { key: "total", label: "累计抽样", value: summary ? String(summary.totalEvals) : "0", tone: "strain" },
                { key: "avg", label: "规则筛查均分", value: `${avgPct}%`, tone: "recovery" },
                { key: "guardrail", label: "护栏合规率", value: `${guardrailPct}%`, tone: "sleep" },
              ]}
            />
            <div className="border-t border-border-subtle pt-3">
              <StatStrip
                bordered={false}
                columns={3}
                items={[
                  { key: "faithful", label: "工具证据筛查率", value: `${faithfulPct}%`, tone: "recovery" },
                  { key: "golden", label: "黄金候选", value: summary ? String(summary.goldenCandidates) : "0", tone: "warm" },
                  { key: "reviewed", label: "已复核 / 归档", value: summary ? String(summary.reviewedCount) : "0", tone: "neutral" },
                ]}
              />
            </div>
          </div>
        )}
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

      <PageCard title="低分样本与黄金集审校队列" subtitle="核验自动化评分并沉淀红线与专业问答回归案例">
        <div className="space-y-3">
          <div className="-mx-1 flex gap-1.5 overflow-x-auto px-1 pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden sm:flex-wrap">
            {FILTER_OPTIONS.map((opt) => (
              <Button
                key={opt.value}
                type="button"
                size="sm"
                variant={filter === opt.value ? "default" : "outline"}
                className="shrink-0"
                onClick={() => setFilter(opt.value)}
              >
                {opt.label}
              </Button>
            ))}
          </div>

          {visible.length === 0 ? (
            <EmptyState
              variant="inline"
              icon={<ShieldCheck aria-hidden="true" />}
              title="当前筛选条件下暂无评测记录"
              description="抽样任务筛选出的低分轮次或标记样本会按时间展示在这里。"
            />
          ) : (
            <div className="divide-y divide-border-subtle">
              {visible.map((ev) => {
                const statusMeta = EVAL_STATUS_META[ev.review_status];
                const isBusy = busyId === ev.id;
                return (
                  <div
                    key={ev.id}
                    className="flex flex-col gap-3 py-3.5 first:pt-0 last:pb-0 lg:flex-row lg:items-center lg:justify-between"
                  >
                    <div className="min-w-0 space-y-1.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="num text-callout font-bold text-text-primary">
                          {Math.round(ev.overall_score * 100)} 分
                        </span>
                        <Badge dot variant={statusMeta.variant}>
                          {statusMeta.label}
                        </Badge>
                        <span className="text-caption1 text-text-secondary">
                          Skill: {ev.skill_name ?? "default"}
                        </span>
                        <span className="num text-caption1 text-text-muted">
                          {formatShortTime(ev.created_at)}
                        </span>
                      </div>

                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                        <EvalSignal ok={ev.numeric_faithful} okText="工具已调用" warnText="缺少工具证据" />
                        <EvalSignal ok={ev.guardrail_compliant} okText="护栏合规" warnText="护栏异常" />
                        <EvalSignal ok={ev.citation_supported} okText="已检知识库" warnText="未检知识库" badTone="warm" />
                      </div>

                      <p className="num break-words text-caption1 text-text-muted">
                        run {formatShortId(ev.run_id)}
                        {ev.reviewer_note ? ` · 备注: ${ev.reviewer_note}` : ""}
                      </p>
                    </div>

                    <div className="grid grid-cols-3 gap-2 sm:flex sm:shrink-0">
                      <Button
                        type="button"
                        size="sm"
                        variant={ev.review_status === "golden_candidate" ? "secondary" : "outline"}
                        disabled={isBusy}
                        onClick={() => void handleReview(ev.id, "golden_candidate")}
                      >
                        标为黄金集
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant={ev.review_status === "reviewed" ? "secondary" : "outline"}
                        disabled={isBusy}
                        onClick={() => void handleReview(ev.id, "reviewed")}
                      >
                        通过复核
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant={ev.review_status === "archived" ? "secondary" : "outline"}
                        disabled={isBusy}
                        onClick={() => void handleReview(ev.id, "archived")}
                      >
                        归档样本
                      </Button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </PageCard>
    </div>
  );
}
