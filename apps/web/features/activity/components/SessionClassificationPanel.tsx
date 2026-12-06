"use client";

import { Card } from "@shared/ui/Card";
import { DisclosureCard } from "@shared/ui/DisclosureCard";
import { useSessionClassifications } from "@features/activity/hooks/useSessionClassifications";
import { qualityMetrics } from "@features/activity/lib/classification-metrics";
import { READER_TERMS } from "@shared/config/reader-terms";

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

/**
 * 把后端生成的 `display_line` 变成一句人话。
 *
 * The line is assembled from the classifier's own vocabulary and lists the same
 * distance three ways — "连续 3.04 km；配速 3'59"/km；工作里程 3.04 km；恢复里程
 * 0.00 km；整场 3.04 km". A reader needs the conclusion, not the model's
 * bookkeeping, so the internal terms and the redundant totals are dropped here
 * rather than in the API: the payload stays a faithful record of what was
 * classified, and the screen shows what it means.
 */
function normalizePaceCopy(line: string): string {
  const withPace = line.replace(/(\d+):(\d{2})\/km/g, (_, min, sec) => `${min}'${sec}"/km`);
  const cleaned = withPace
    // 模型自述：工作配速波动 / 恢复时长比 / 证据等级 / 置信度
    .replace(/[；;]\s*(?:工作配速波动|恢复\/工作时长|证据等级|置信度)[^；;]*/g, "")
    // 同一段里程的重复记账：工作里程 / 恢复里程 / 整场一致性校验
    .replace(/[；;]\s*(?:工作里程|恢复里程|热身|整场)[^；;]*/g, "")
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
      {/* 只留一句结论。display_name 与 display_line 说的是同一件事，并排出现就是重复。 */}
      <p className="text-caption1 leading-relaxed text-text-primary" data-testid="session-display-line">
        {normalizedLine}
      </p>
      <p className="mt-1 text-caption1 text-text-muted">
        {structureLabel} · {stimulusLabel}
      </p>
      <div className="mt-3" data-testid="session-classification-disclosure">
        <DisclosureCard
          title={READER_TERMS.classificationBasis}
          summary={`${READER_TERMS.evidenceGrade} ${summary.evidence_grade}`}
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
                <span key={text} className="rounded-full bg-surface-overlay px-1.5 py-0.5">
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
