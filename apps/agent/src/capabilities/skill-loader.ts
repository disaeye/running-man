import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import YAML from "yaml";

export interface SkillBudget {
  readonly maxTurns: number;
  readonly maxToolCalls: number;
  readonly maxSeconds: number;
  readonly maxCostUsd: number;
}

export interface LoadedSkill {
  readonly name: string;
  readonly role: "base" | "skill";
  readonly version: number;
  readonly description: string;
  readonly triggers: ReadonlyArray<string>;
  readonly requiredEvidence: ReadonlyArray<string>;
  readonly allowedTools: ReadonlyArray<string>;
  readonly sourcingRequired: boolean;
  readonly exitPaths: ReadonlyArray<string>;
  readonly budget: SkillBudget;
  readonly body: string;
}

export interface AssembledPrompt {
  readonly systemPrompt: string;
  readonly skillsIndexText: string;
  readonly activeSkillName: string | null;
  readonly activeSkillVersion: number | null;
  readonly allowedTools: ReadonlyArray<string>;
  readonly sourcingRequired: boolean;
  readonly budget: SkillBudget;
}

const DEFAULT_BUDGET: SkillBudget = {
  maxTurns: 4,
  maxToolCalls: 6,
  maxSeconds: 45,
  maxCostUsd: 0.25,
};

function asStringList(raw: unknown): string[] {
  return Array.isArray(raw) ? raw.filter((x): x is string => typeof x === "string" && x.trim().length > 0) : [];
}

function readPosNum(rec: Record<string, unknown>, key: string, fallback: number): number {
  const v = rec[key];
  return typeof v === "number" && Number.isFinite(v) && v > 0 ? v : fallback;
}

function parseBudget(raw: unknown): SkillBudget {
  if (typeof raw !== "object" || raw === null) return DEFAULT_BUDGET;
  const rec = raw as Record<string, unknown>;
  return {
    maxTurns: Math.floor(readPosNum(rec, "maxTurns", DEFAULT_BUDGET.maxTurns)),
    maxToolCalls: Math.floor(readPosNum(rec, "maxToolCalls", DEFAULT_BUDGET.maxToolCalls)),
    maxSeconds: Math.floor(readPosNum(rec, "maxSeconds", DEFAULT_BUDGET.maxSeconds)),
    maxCostUsd: readPosNum(rec, "maxCostUsd", DEFAULT_BUDGET.maxCostUsd),
  };
}

function parseVersion(raw: unknown): number {
  if (typeof raw === "number" && Number.isInteger(raw) && raw > 0) return raw;
  if (typeof raw === "string") {
    const n = Number.parseInt(raw, 10);
    if (Number.isInteger(n) && n > 0) return n;
  }
  return 1;
}

function readDescription(p: Record<string, unknown>): string {
  if (typeof p["description"] === "string") return p["description"];
  if (typeof p["summary"] === "string") return p["summary"];
  return "";
}

function parseFrontmatter(raw: string): LoadedSkill {
  const normalized = raw.replaceAll("\r\n", "\n");
  if (!normalized.startsWith("---\n")) throw new Error("Skill markdown missing YAML frontmatter");
  const endIdx = normalized.indexOf("\n---\n", 4);
  if (endIdx < 0) throw new Error("Unterminated skill frontmatter");
  const p = YAML.parse(normalized.slice(4, endIdx)) as Record<string, unknown>;
  return {
    name: typeof p["name"] === "string" ? p["name"] : "",
    role: p["role"] === "base" ? "base" : "skill",
    version: parseVersion(p["version"]),
    description: readDescription(p),
    triggers: asStringList(p["triggers"]),
    requiredEvidence: asStringList(p["requiredEvidence"]),
    allowedTools: asStringList(p["allowedTools"] ?? p["tools"]),
    sourcingRequired: typeof p["sourcingRequired"] === "boolean" ? p["sourcingRequired"] : true,
    exitPaths: asStringList(p["exitPaths"]),
    budget: parseBudget(p["budget"]),
    body: normalized.slice(endIdx + 5).trim(),
  };
}

export async function loadSkillsFromDir(skillsDir: string): Promise<ReadonlyArray<LoadedSkill>> {
  const entries = (await readdir(skillsDir)).filter((f) => f.endsWith(".md")).sort();
  const loaded: LoadedSkill[] = [];
  for (const entry of entries) {
    const raw = await readFile(path.join(skillsDir, entry), "utf-8");
    loaded.push(parseFrontmatter(raw));
  }
  return loaded;
}

function pickBestSkill(candidates: ReadonlyArray<LoadedSkill>, queryLower: string): LoadedSkill | null {
  let best: LoadedSkill | null = null;
  let bestScore = 0;
  for (const skill of candidates) {
    const score = skill.triggers.reduce((acc, t) => acc + (queryLower.includes(t.toLowerCase()) ? 1 : 0), 0);
    if (score > bestScore) {
      best = skill;
      bestScore = score;
    }
  }
  return best;
}

export function formatSkillsIndex(skills: ReadonlyArray<LoadedSkill>): string {
  const specialized = skills.filter((s) => s.role === "skill");
  if (specialized.length === 0) return "";
  const rows = specialized.map((s) => `- ${s.name} (v${s.version}): ${s.description}`);
  return `[可用技能索引（必要时可调用 load_skill 加载）]\n${rows.join("\n")}`;
}

function resolveAllowedTools(base: LoadedSkill | undefined, best: LoadedSkill | null): string[] {
  if (!best) return [...new Set(base ? base.allowedTools : [])];
  if (!base) return [...new Set(best.allowedTools)];
  const baseSet = new Set(base.allowedTools);
  return [...new Set(best.allowedTools.filter((t) => baseSet.has(t)))];
}

function buildPromptResult(
  skills: ReadonlyArray<LoadedSkill>,
  base: LoadedSkill | undefined,
  best: LoadedSkill | null,
): AssembledPrompt {
  const chosen = best ?? base;
  const bodies = [base?.body, best?.body].filter((x): x is string => Boolean(x));
  return {
    systemPrompt: bodies.join("\n\n"),
    skillsIndexText: formatSkillsIndex(skills),
    activeSkillName: best ? best.name : null,
    activeSkillVersion: best ? best.version : null,
    allowedTools: resolveAllowedTools(base, best),
    sourcingRequired: chosen ? chosen.sourcingRequired : false,
    budget: chosen ? chosen.budget : DEFAULT_BUDGET,
  };
}

export function selectSkillAndPrompt(skills: ReadonlyArray<LoadedSkill>, userMessage: string): AssembledPrompt {
  const base = skills.find((item) => item.role === "base");
  const best = pickBestSkill(skills.filter((item) => item.role === "skill"), userMessage.toLowerCase());
  return buildPromptResult(skills, base, best);
}
