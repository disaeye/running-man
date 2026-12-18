import { createHash } from "node:crypto";
import { KNOWLEDGE_FACETS, type KnowledgeInjuryTag, type KnowledgeTopic } from "../generated/knowledge.js";

export type SourceType = "auto" | "url" | "doi" | "pubmed" | "text";
export type InputType = Exclude<SourceType, "auto">;
export interface Article {
  title: string;
  authors: string;
  date: string;
  abstract: string;
  body: string;
  url?: string;
  doi?: string;
  notes: string[];
}
export interface ParsedKnowledgeSource {
  readonly slug: string;
  readonly title: string;
  readonly markdown: string;
  readonly url?: string;
  readonly doi?: string;
  readonly evidence_level: number;
  readonly sport_type: string;
  readonly topic: string;
  readonly injury_tag: string;
  readonly parse_notes: ReadonlyArray<string>;
  readonly content_available: boolean;
}

export const DOI = /\b(10\.\d{4,9}\/[\w.()/:;-]+)\b/i;
export const PMID = /(?:pubmed\.ncbi\.nlm\.nih\.gov\/|\bPMID\s*:?\s*)(\d{4,10})/i;
export const MAX_BYTES = 1_500_000;

export function cleanHtml(value: string): string {
  return value.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, " ").replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ").replace(/&nbsp;/gi, " ").replace(/&amp;/gi, "&").replace(/&lt;/gi, "<").replace(/&gt;/gi, ">")
    .replace(/[ \t\r\n]+/g, " ").trim();
}

export function meta(html: string, name: string): string {
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const tag = html.match(new RegExp(`<meta\\b(?=[^>]*(?:name|property)=["']${escaped}["'])[^>]*>`, "i"))?.[0] ?? "";
  return tag.match(/content=["']([^"']*)["']/i)?.[1]?.trim() ?? "";
}

export function assertPublicUrl(url: URL): void {
  const host = url.hostname.toLowerCase();
  const local = host === "localhost" || host === "::1" || host.endsWith(".local") || host.endsWith(".localhost")
    || ["127.", "10.", "192.168.", "169.254."].some((prefix) => host.startsWith(prefix));
  if ((url.protocol !== "http:" && url.protocol !== "https:") || local) throw new Error("仅允许读取公网 HTTP/HTTPS 来源");
}

export async function getText(url: string, fetchFn: typeof fetch): Promise<string> {
  const parsed = new URL(url);
  assertPublicUrl(parsed);
  const response = await fetchFn(parsed.toString(), { redirect: "manual", signal: AbortSignal.timeout(12_000) });
  if (!response.ok) throw new Error(`来源读取失败（HTTP ${response.status}）`);
  if (Number(response.headers.get("content-length") ?? 0) > MAX_BYTES) throw new Error("来源超过 1.5 MB，请粘贴摘要或正文");
  const text = await response.text();
  if (text.length > MAX_BYTES) throw new Error("来源超过 1.5 MB，请粘贴摘要或正文");
  return text;
}

export function sourceType(input: string, requested: SourceType): InputType {
  if (requested !== "auto") return requested;
  if (PMID.test(input)) return "pubmed";
  if (DOI.test(input) && !/^https?:/i.test(input)) return "doi";
  return /^https?:\/\//i.test(input) ? "url" : "text";
}

export function slug(title: string, seed: string): string {
  const name = title.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60) || "knowledge-source";
  return `${name}-${createHash("sha256").update(seed).digest("hex").slice(0, 8)}`.slice(0, 80);
}

export function facets(text: string): { sport: string; topic: KnowledgeTopic; injury: KnowledgeInjuryTag } {
  const lower = text.toLowerCase();
  const topics: ReadonlyArray<readonly [RegExp, KnowledgeTopic]> = [
    [/rehab|康复/, "rehabilitation"], [/injur|pain|伤|痛/, "injury_prevention"], [/nutrition|carbohydrat|补给|营养/, "nutrition"],
    [/race|marathon|pacing|配速|马拉松/, "pacing_race"], [/vo2|threshold|阈值|乳酸|摄氧/, "endurance_physiology"],
    [/sleep|recovery|恢复|睡眠/, "recovery_sleep"], [/training plan|训练计划|训练结构/, "training_structure"],
  ];
  const injuries: ReadonlyArray<readonly [RegExp, KnowledgeInjuryTag]> = [
    [/achilles|跟腱/, "achilles"], [/hamstring|腘绳肌/, "hamstring"], [/iliotibial|髂胫束/, "it_band"],
    [/shin|tibial|胫骨/, "shin"], [/knee|膝/, "knee"], [/hip|髋/, "hip"], [/ankle|踝/, "ankle"], [/back pain|腰背/, "back"],
  ];
  return {
    sport: /cycling|骑行|自行车/.test(lower) ? "cycling" : "running",
    topic: topics.find(([pattern]) => pattern.test(lower))?.[1] ?? "general",
    injury: injuries.find(([pattern]) => pattern.test(lower))?.[1] ?? "none",
  };
}

export function level(text: string): number {
  if (/systematic review|meta-analysis|randomi[sz]ed controlled trial|系统综述|荟萃分析|随机对照/i.test(text)) return 1;
  if (/guideline|consensus|position stand|指南|共识|立场声明/i.test(text)) return 2;
  return 3;
}

export function markdownFor(article: Article, title: string): string {
  return [`# ${title}`, article.authors ? `作者/机构：${article.authors}` : "", article.date ? `发布日期：${article.date}` : "", article.abstract ? `## 摘要\n${article.abstract}` : "", article.body ? `## 正文\n${article.body}` : ""]
    .filter(Boolean).join("\n\n").slice(0, 500_000);
}

export function finalizeParsed(input: string, article: Article): ParsedKnowledgeSource {
  const title = article.title || input;
  const markdown = markdownFor(article, title);
  const classified = facets(`${title} ${article.abstract} ${markdown}`);
  return {
    slug: slug(title, article.doi ?? article.url ?? input), title, markdown,
    ...(article.url ? { url: article.url } : {}), ...(article.doi ? { doi: article.doi } : {}),
    evidence_level: level(`${title} ${article.abstract} ${markdown}`),
    sport_type: KNOWLEDGE_FACETS.sport_type.includes(classified.sport as typeof KNOWLEDGE_FACETS.sport_type[number]) ? classified.sport : "running",
    topic: classified.topic, injury_tag: classified.injury,
    content_available: article.body.trim().length >= 20 || article.abstract.trim().length >= 20,
    parse_notes: [...article.notes, "主题、伤病标签和证据等级为自动建议，导入前请人工核对。"],
  };
}
