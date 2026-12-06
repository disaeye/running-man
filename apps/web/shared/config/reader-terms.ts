/**
 * Internal term → reader's language.
 *
 * The product computes a lot of things that only make sense inside the model:
 * an evidence grade, a confidence score, a "work pace coefficient of variation".
 * Putting those on a screen asks the reader to learn the model. Each entry here
 * is the phrase a runner would use for the same idea, and `check_metric_semantics`
 * keeps the metric keys themselves out of the UI copy.
 *
 * A term is listed here once it has been seen on a screen. The list is the
 * single source: a component reads from it instead of writing its own wording,
 * so the same idea never appears as two different phrases.
 */
export const READER_TERMS = {
  /** rTSS is the running-scoped TSS; the reader only needs "训练负荷". */
  rTSS: "训练负荷",
  /** IF is the ratio to threshold; the reader needs the plain name. */
  intensityFactor: "强度系数",
  /** "已知峰值" reads like a debug label — it is just the highest day. */
  knownPeak: "本周最高",
  /** "移动均" is a moving average; on a chart subtitle it needs a plain word. */
  movingAverage: "均值",
  /** An evidence grade is an internal confidence tier, not a grade the reader earned. */
  evidenceGrade: "判断依据",
  confidence: "把握程度",
  /** "识别依据与校验指标" is a model artefact; the reader wants "为什么这么判断". */
  classificationBasis: "为什么这样判断",
  workPaceVariation: "配速稳定度",
  recoveryRatio: "恢复占比",
  workDistanceMatch: "计划里程达成",
  structureMatch: "结构吻合度",
  paceAttainment: "配速达成",
} as const;

export type ReaderTerm = keyof typeof READER_TERMS;
