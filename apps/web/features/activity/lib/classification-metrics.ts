import type { SessionClassificationResponseOutput } from "@shared/api/generated/model";
import { READER_TERMS } from "@shared/config/reader-terms";

export type SessionClassificationItem = SessionClassificationResponseOutput;

function metric(label: string, value: number | null | undefined): string {
  if (value == null) return `${label} 未记录`;
  return `${label} ${Number.isInteger(value) ? value : value.toFixed(2)}`;
}

export function qualityMetrics(item: SessionClassificationItem): string[] {
  const q = item.quality;
  const s = item.session_classification;
  return [
    `${READER_TERMS.evidenceGrade} ${s.evidence_grade}`,
    `${READER_TERMS.confidence} ${s.confidence.toFixed(2)}`,
    metric(READER_TERMS.workDistanceMatch, q.work_distance_match),
    metric(READER_TERMS.structureMatch, q.structure_match),
    metric(READER_TERMS.paceAttainment, q.pace_attainment),
    metric(READER_TERMS.workPaceVariation, q.work_pace_cv),
    metric(READER_TERMS.recoveryRatio, q.recovery_ratio),
  ];
}
