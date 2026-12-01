"use client";

import { Card } from "@shared/ui/Card";
import { Badge } from "@shared/ui/Badge";
import { DisclosureCard } from "@shared/ui/DisclosureCard";
import { useSessionClassifications } from "@features/activity/hooks/useSessionClassifications";
import { qualityMetrics } from "@features/activity/lib/classification-metrics";

const STRUCTURE_LABELS: Record<string, string> = {
  steady: "稳态",
  steady_state: "稳态",
  continuous: "连续",
  intervals: "间歇",
  fartlek: "法特莱克",
  progressive: "渐进加速",
  race: "比赛",
  unknown: "未识别结构",
};

const STIMULUS_LABELS: Record<string, string> = {
  recovery: "主动恢复",
  aerobic_base: "有氧基础",
  aerobic_endurance: "有氧耐力",
  tempo: "节奏耐力",
  threshold: "乳酸阈值",
  vo2max: "最大摄氧量",
  anaerobic: "无氧能力",
  neuromuscular: "神经肌肉冲刺",
  mixed: "混合刺激",
};

interface SessionClassificationPanelProps {
  activityId: string;
}

function normalizePaceCopy(line: string): string {
  const withPace = line.replace(/(\d+):(\d{2})\/km/g, (_, min, sec) => `${min}'${sec}"/km`);
  const cleaned = withPace
    .replace(/[；;]\s*(?:工作配速波动|恢复\/工作时长|证据等级|置信度)[^；;]*/g, "")
    .replace(/[；;]\s*$/u, "")
    .trim();
  return cleaned || withPace;
}

export function SessionClassificationPanel({
  activityId,
  originalName = null,
}: SessionClassificationPanelProps & { originalName?: string | null }) {
  const { byActivityId, loading, error } = useSessionClassifications();
  const item = byActivityId.get(activityId);
  if (loading) {
    return <Card padding="sm"><p className="text-caption1 text-text-muted">正在读取课程分类…</p></Card>;
  }
  if (error) {
    return <Card padding="sm"><p className="text-caption1 text-error">分类结果加载失败：{error}</p></Card>;
  }
  if (!item) {
    return <Card padding="sm"><p className="text-caption1 text-text-muted">这条活动暂无课程分类结果。</p></Card>;
  }
  const summary = item.session_classification;
  const structureLabel = STRUCTURE_LABELS[summary.structure] ?? summary.structure;
  const stimulusLabel = STIMULUS_LABELS[summary.primary_stimulus] ?? summary.primary_stimulus;
  const normalizedLine = normalizePaceCopy(summary.display_line);

  return (
    <Card padding="sm" data-testid="session-classification-panel">
      <div className="flex flex-wrap items-center gap-2">
        <Badge variant="neutral">{summary.display_name}</Badge>
        <span className="text-caption1 text-text-muted">
          {structureLabel} · {stimulusLabel}
        </span>
      </div>
      <p className="mt-1.5 text-caption1 leading-relaxed text-text-primary" data-testid="session-display-line">
        {normalizedLine}
      </p>
      <div className="mt-3" data-testid="session-classification-disclosure">
        <DisclosureCard
          title="识别依据与校验指标"
          summary={`证据等级 ${summary.evidence_grade}`}
        >
          <div className="space-y-2">
            {originalName ? (
              <p className="text-caption1 text-text-muted">来源活动名称：{originalName}</p>
            ) : null}
            <div
              className="num flex flex-wrap gap-1.5 text-caption1 tabular-nums text-text-secondary"
              data-testid="session-quality-metrics"
            >
              {qualityMetrics(item).map((text) => (
                <span key={text} className="rounded-md bg-surface-overlay px-1.5 py-0.5">
                  {text}
                </span>
              ))}
            </div>
          </div>
        </DisclosureCard>
      </div>
    </Card>
  );
}
