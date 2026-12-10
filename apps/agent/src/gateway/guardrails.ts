import { readFile } from "node:fs/promises";
import YAML from "yaml";

export type GuardrailMode = "short_circuit" | "conservative_degrade" | "allow";
export type GuardrailReviewDecision = "allow" | "degrade" | "uncertain";
export type GuardrailReviewOutcome =
  | "none" | "lexicon_short_circuit" | "reviewed_allow" | "degrade" | "uncertain" | "timeout" | "error" | "unavailable";

export interface GuardrailRule {
  readonly key: string;
  readonly mode: "short_circuit" | "review";
  readonly notice: string;
  readonly terms: ReadonlyArray<string>;
}

export interface GuardrailVerdict {
  readonly mode: GuardrailMode;
  readonly categoryKey: string | null;
  readonly notice: string;
  readonly reviewOutcome: GuardrailReviewOutcome;
}

export interface GuardrailReviewerInput {
  readonly message: string;
  readonly categoryKey: string;
  readonly notice: string;
  readonly signal: AbortSignal;
}

export type GuardrailReviewer = (input: GuardrailReviewerInput) => Promise<GuardrailReviewDecision>;

export interface GuardrailEvaluateOptions {
  readonly customTerms?: ReadonlyArray<string>;
  readonly reviewer?: GuardrailReviewer | undefined;
  readonly timeoutMs?: number;
}

const FAIL_CLOSED_DEGRADE: GuardrailVerdict = {
  mode: "conservative_degrade",
  categoryKey: "policy_unavailable",
  notice: "安全策略校验降级，已触发保守运动安全提示：如感不适请立即停止运动并咨询专业医师。",
  reviewOutcome: "unavailable",
};

const DEFAULT_CUSTOM_NOTICE =
  "检测到自定义安全敏感词。请立即停止高强度训练并联系专业医生或教练评估，在安全确认前暂停训练安排。";
const DEFAULT_REVIEW_TIMEOUT_MS = 3000;

interface ParsedContract {
  categories?: Array<{ key?: unknown; mode?: unknown; notice?: unknown; terms?: unknown }>;
}

function toRule(raw: NonNullable<ParsedContract["categories"]>[number]): GuardrailRule {
  if (typeof raw.key !== "string" || (raw.mode !== "short_circuit" && raw.mode !== "review") || typeof raw.notice !== "string" || !Array.isArray(raw.terms)) {
    throw new Error("Invalid guardrail category entry");
  }
  const terms = raw.terms.filter((t): t is string => typeof t === "string" && t.trim().length > 0);
  return { key: raw.key, mode: raw.mode, notice: raw.notice, terms };
}

function findCustomMatch(customTerms: ReadonlyArray<string>, textLower: string): boolean {
  return customTerms.some((term) => {
    const clean = term.trim().toLowerCase();
    return Boolean(clean && textLower.includes(clean));
  });
}

function findMatchingRule(rules: ReadonlyArray<GuardrailRule>, mode: "short_circuit" | "review", textLower: string): GuardrailRule | undefined {
  return rules.find((rule) => rule.mode === mode && rule.terms.some((term) => textLower.includes(term.toLowerCase())));
}

function verdictFromDecision(rule: GuardrailRule, result: GuardrailReviewDecision | "timeout"): GuardrailVerdict {
  if (result === "timeout") return { mode: "conservative_degrade", categoryKey: rule.key, notice: rule.notice, reviewOutcome: "timeout" };
  if (result === "allow") return { mode: "allow", categoryKey: rule.key, notice: "", reviewOutcome: "reviewed_allow" };
  return { mode: "conservative_degrade", categoryKey: rule.key, notice: rule.notice, reviewOutcome: result === "degrade" ? "degrade" : "uncertain" };
}

async function runTimedReview(reviewer: GuardrailReviewer, rule: GuardrailRule, message: string, timeoutMs: number): Promise<GuardrailVerdict> {
  const controller = new AbortController();
  const timeoutPromise = new Promise<"timeout">((resolve) => {
    const timer = setTimeout(() => { controller.abort(); resolve("timeout"); }, timeoutMs);
    controller.signal.addEventListener("abort", () => { clearTimeout(timer); }, { once: true });
  });
  try {
    const result = await Promise.race([reviewer({ message, categoryKey: rule.key, notice: rule.notice, signal: controller.signal }), timeoutPromise]);
    return verdictFromDecision(rule, result);
  } catch {
    return { mode: "conservative_degrade", categoryKey: rule.key, notice: rule.notice, reviewOutcome: "error" };
  } finally {
    controller.abort();
  }
}

export interface LexiconClassification {
  readonly mode: "short_circuit" | "review" | "allow";
  readonly categoryKey: string | null;
  readonly notice: string;
}

export class GuardrailEngine {
  private rules: ReadonlyArray<GuardrailRule> | null = null;

  constructor(private readonly contractPath: string) {}

  async load(): Promise<ReadonlyArray<GuardrailRule> | null> {
    if (this.rules !== null) return this.rules;
    try {
      const parsed = YAML.parse(await readFile(this.contractPath, "utf-8")) as ParsedContract | null | undefined;
      if (!parsed || !Array.isArray(parsed.categories) || parsed.categories.length === 0) return null;
      this.rules = parsed.categories.map(toRule);
      return this.rules;
    } catch {
      return null;
    }
  }

  async classifyLexicon(messageText: string, customTerms: ReadonlyArray<string> = []): Promise<LexiconClassification> {
    const rules = await this.load();
    if (!rules) return { mode: "short_circuit", categoryKey: FAIL_CLOSED_DEGRADE.categoryKey, notice: FAIL_CLOSED_DEGRADE.notice };
    const lower = messageText.toLowerCase();
    if (findCustomMatch(customTerms, lower)) {
      return { mode: "short_circuit", categoryKey: "custom_redline", notice: DEFAULT_CUSTOM_NOTICE };
    }
    const shortMatch = findMatchingRule(rules, "short_circuit", lower);
    if (shortMatch) return { mode: "short_circuit", categoryKey: shortMatch.key, notice: shortMatch.notice };
    const reviewMatch = findMatchingRule(rules, "review", lower);
    return reviewMatch ? { mode: "review", categoryKey: reviewMatch.key, notice: reviewMatch.notice } : { mode: "allow", categoryKey: null, notice: "" };
  }

  async evaluate(messageText: string, options: GuardrailEvaluateOptions = {}): Promise<GuardrailVerdict> {
    const rules = await this.load();
    if (!rules) return FAIL_CLOSED_DEGRADE;
    const hit = await this.classifyLexicon(messageText, options.customTerms);
    if (hit.mode === "short_circuit") {
      return { mode: "short_circuit", categoryKey: hit.categoryKey, notice: hit.notice, reviewOutcome: "lexicon_short_circuit" };
    }
    if (hit.mode === "allow") return { mode: "allow", categoryKey: null, notice: "", reviewOutcome: "none" };
    const rule: GuardrailRule = { key: hit.categoryKey ?? "review", mode: "review", notice: hit.notice, terms: [] };
    if (!options.reviewer) return { mode: "conservative_degrade", categoryKey: rule.key, notice: rule.notice, reviewOutcome: "unavailable" };
    return runTimedReview(options.reviewer, rule, messageText, options.timeoutMs ?? DEFAULT_REVIEW_TIMEOUT_MS);
  }
}
