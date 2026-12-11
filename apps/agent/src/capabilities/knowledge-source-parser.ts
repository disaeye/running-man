import { createHash } from "node:crypto";
import { KNOWLEDGE_FACETS, type KnowledgeInjuryTag, type KnowledgeTopic } from "../generated/knowledge.js";

type SourceType = "auto" | "url" | "doi" | "pubmed" | "text";
type InputType = Exclude<SourceType, "auto">;
interface Article {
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

const DOI = /\b(10\.\d{4,9}\/[\w.()/:;-]+)\b/i;
const PMID = /(?:pubmed\.ncbi\.nlm\.nih\.gov\/|\bPMID\s*:?\s*)(\d{4,10})/i;
const MAX_BYTES = 1_500_000;

function cleanHtml(value: string): string {
  return value.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, " ").replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ").replace(/&nbsp;/gi, " ").replace(/&amp;/gi, "&").replace(/&lt;/gi, "<").replace(/&gt;/gi, ">")
    .replace(/[ \t\r\n]+/g, " ").trim();
}

function meta(html: string, name: string): string {
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const tag = html.match(new RegExp(`<meta\\b(?=[^>]*(?:name|property)=["']${escaped}["'])[^>]*>`, "i"))?.[0] ?? "";
  return tag.match(/content=["']([^"']*)["']/i)?.[1]?.trim() ?? "";
}

function assertPublicUrl(url: URL): void {
  const host = url.hostname.toLowerCase();
  const local = host === "localhost" || host === "::1" || host.endsWith(".local") || host.endsWith(".localhost")
    || ["127.", "10.", "192.168.", "169.254."].some((prefix) => host.startsWith(prefix));
  if ((url.protocol !== "http:" && url.protocol !== "https:") || local) throw new Error("仅允许读取公网 HTTP/HTTPS 来源");
}

async function getText(url: string, fetchFn: typeof fetch): Promise<string> {
  const parsed = new URL(url);
  assertPublicUrl(parsed);
  const response = await fetchFn(parsed.toString(), { redirect: "manual", signal: AbortSignal.timeout(12_000) });
  if (!response.ok) throw new Error(`来源读取失败（HTTP ${response.status}）`);
  if (Number(response.headers.get("content-length") ?? 0) > MAX_BYTES) throw new Error("来源超过 1.5 MB，请粘贴摘要或正文");
  const text = await response.text();
  if (text.length > MAX_BYTES) throw new Error("来源超过 1.5 MB，请粘贴摘要或正文");
  return text;
}

function sourceType(input: string, requested: SourceType): InputType {
  if (requested !== "auto") return requested;
  if (PMID.test(input)) return "pubmed";
  if (DOI.test(input) && !/^https?:/i.test(input)) return "doi";
  return /^https?:\/\//i.test(input) ? "url" : "text";
}

function slug(title: string, seed: string): string {
  const name = title.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60) || "knowledge-source";
  return `${name}-${createHash("sha256").update(seed).digest("hex").slice(0, 8)}`.slice(0, 80);
}

function facets(text: string): { sport: string; topic: KnowledgeTopic; injury: KnowledgeInjuryTag } {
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

function level(text: string): number {
  if (/systematic review|meta-analysis|randomi[sz]ed controlled trial|系统综述|荟萃分析|随机对照/i.test(text)) return 1;
  if (/guideline|consensus|position stand|指南|共识|立场声明/i.test(text)) return 2;
  return 3;
}

interface PubMedSummaryRecord { readonly title?: string; readonly authors?: Array<{ name?: string }>; readonly pubdate?: string; readonly elocationid?: string }
type ValidPubMedRecord = PubMedSummaryRecord & { readonly title: string };
interface PubMedSummary { readonly result?: Record<string, PubMedSummaryRecord> }

function readPubMedRecord(payload: unknown, pmid: string): ValidPubMedRecord {
  if (typeof payload !== "object" || payload === null || !("result" in payload)) throw new Error("PubMed 返回无效数据");
  const record = (payload as PubMedSummary).result?.[pmid];
  if (!record?.title) throw new Error("PubMed 未找到该 PMID");
  return record as ValidPubMedRecord;
}

async function fetchPubMedSummary(pmid: string, fetchFn: typeof fetch): Promise<{ title: string; authors: string; date: string; doi?: string }> {
  const endpoint = `https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esummary.fcgi?db=pubmed&id=${encodeURIComponent(pmid)}&retmode=json`;
  const response = await fetchFn(endpoint, { signal: AbortSignal.timeout(12_000) });
  if (!response.ok) throw new Error(`PubMed 查询失败（HTTP ${response.status}）`);
  const record = readPubMedRecord(await response.json(), pmid);
  const doi = record.elocationid?.match(DOI)?.[1];
  return { title: record.title, authors: record.authors?.map((author) => author.name).filter(Boolean).join(", ") ?? "", date: record.pubdate ?? "", ...(doi ? { doi } : {}) };
}

async function parsePubMed(pmid: string, fetchFn: typeof fetch): Promise<Article> {
  const [summary, html] = await Promise.all([
    fetchPubMedSummary(pmid, fetchFn),
    getText(`https://pubmed.ncbi.nlm.nih.gov/${pmid}/`, fetchFn).catch(() => ""),
  ]);
  const abstract = meta(html, "citation_abstract") || meta(html, "description");
  return {
    ...summary, url: `https://pubmed.ncbi.nlm.nih.gov/${pmid}/`, abstract, body: "",
    notes: abstract ? [] : ["已解析 PubMed 元数据；摘要未能自动获取，请检查或补充正文。"],
  };
}

function articleUrl(input: string, kind: InputType): URL {
  const doi = input.match(DOI)?.[1];
  const target = kind === "doi" ? `https://doi.org/${doi ?? input}` : input;
  try {
    const url = new URL(target);
    assertPublicUrl(url);
    return url;
  } catch (error) {
    if (error instanceof Error && error.message.includes("公网")) throw error;
    throw new Error(kind === "doi" ? "无法识别 DOI" : "请输入有效 URL");
  }
}

function pubMedIdFromUrl(url: URL): string | null {
  if (url.hostname !== "pubmed.ncbi.nlm.nih.gov") return null;
  return url.pathname.match(/\/(\d+)/)?.[1] ?? null;
}

function pageMetadata(html: string): Pick<Article, "title" | "authors" | "date" | "abstract"> {
  const values = (names: ReadonlyArray<string>) => names.map((name) => meta(html, name)).find(Boolean) ?? "";
  const title = values(["citation_title", "og:title", "dc.title"]) || cleanHtml(html.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i)?.[1] ?? "");
  return {
    title,
    authors: values(["citation_author", "author", "dc.creator"]),
    date: values(["citation_publication_date", "article:published_time", "dc.date"]),
    abstract: values(["citation_abstract", "description"]),
  };
}

function extractDivContent(html: string, selector: RegExp): string {
  const opening = selector.exec(html);
  if (!opening || opening.index < 0) return "";
  const start = html.indexOf(">", opening.index) + 1;
  if (start === 0) return "";
  const divTokens = /<\/?div\b[^>]*>/gi;
  divTokens.lastIndex = opening.index;
  let depth = 0;
  let token: RegExpExecArray | null;
  while ((token = divTokens.exec(html))) {
    depth += /^<\s*\/\s*div\b/i.test(token[0]) ? -1 : 1;
    if (depth === 0) return html.slice(start, token.index);
  }
  return html.slice(start);
}

function extractWechatBody(html: string): string {
  const content = extractDivContent(html, /<div\b[^>]*id=["']js_content["'][^>]*>/i)
    || extractDivContent(html, /<div\b[^>]*class=["'][^"']*rich_media_content[^"']*["'][^>]*>/i);
  if (!content) return "";
  return content
    .replace(/<(script|style|iframe)\b[^>]*>[\s\S]*?<\/\1>/gi, " ")
    .replace(/<img\b[^>]*alt=["']([^"']*)["'][^>]*>/gi, "\n$1\n")
    .replace(/<(?:p|section|h[1-6]|br|li|blockquote)\b[^>]*>/gi, "\n")
    .replace(/<\/(?:p|section|h[1-6]|li|blockquote|div)>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ").replace(/&amp;/gi, "&").replace(/&lt;/gi, "<").replace(/&gt;/gi, ">")
    .replace(/&#(\d+);/g, (_, n: string) => String.fromCodePoint(Number(n)))
    .split("\n").map((line) => line.replace(/[ \t]+/g, " ").trim()).filter(Boolean).join("\n\n").slice(0, 80_000);
}

function isWechatArticle(url: URL): boolean {
  return url.hostname === "mp.weixin.qq.com" && url.pathname.includes("/s");
}

function wechatMetadata(html: string, fallback: ReturnType<typeof pageMetadata>): Pick<Article, "title" | "authors" | "date" | "abstract" | "body"> {
  const title = meta(html, "twitter:title") || meta(html, "og:title") || fallback.title;
  const authors = meta(html, "author") || meta(html, "og:article:author") || meta(html, "twitter:creator");
  const date = meta(html, "article:published_time") || meta(html, "publish_time") || fallback.date;
  const body = extractWechatBody(html);
  return {
    title: cleanHtml(title), authors: cleanHtml(authors), date,
    abstract: "", body,
  };
}

function articleFromWebPage(html: string, url: URL, kind: InputType, doi: string | undefined): Article {
  const fallback = pageMetadata(html);
  const metadata = isWechatArticle(url)
    ? wechatMetadata(html, fallback)
    : { ...fallback, body: kind === "url" ? cleanHtml(html).slice(0, 80_000) : "" };
  const pageDoi = html.match(DOI)?.[1] ?? doi;
  const notes = isWechatArticle(url)
    ? [metadata.body ? "已提取微信公众号正文，请核对是否完整；图片中的文字可能未提取。" : "未能从页面提取正文，可能需要登录/已失效；可复制正文粘贴或上传文本。"]
    : [];
  return { ...metadata, url: url.toString(), ...(pageDoi ? { doi: pageDoi } : {}), notes };
}

interface CrossrefMessage {
  readonly title?: ReadonlyArray<string>;
  readonly author?: ReadonlyArray<{ readonly given?: string; readonly family?: string }>;
  readonly published?: { readonly "date-parts"?: ReadonlyArray<ReadonlyArray<number>> };
  readonly abstract?: string;
  readonly URL?: string;
  readonly DOI?: string;
  readonly type?: string;
}

function crossrefRecord(payload: unknown): CrossrefMessage {
  if (typeof payload !== "object" || payload === null || !("message" in payload)) throw new Error("Crossref 返回了无效数据");
  const message = (payload as { message?: CrossrefMessage }).message;
  if (!message?.title?.[0]) throw new Error("未能从 DOI 解析出文献标题");
  return message;
}

function crossrefAuthors(message: CrossrefMessage): string {
  return message.author?.map((author) => [author.given, author.family].filter(Boolean).join(" ")).join(", ") ?? "";
}

function parseCrossrefPayload(payload: unknown, doi: string): Article {
  const message = crossrefRecord(payload);
  const title = message.title?.[0] ?? "";
  const published = message.published?.["date-parts"]?.[0]?.join("-") ?? "";
  return {
    title, authors: crossrefAuthors(message), date: published,
    abstract: cleanHtml(message.abstract ?? ""), body: "",
    url: message.URL ?? `https://doi.org/${doi}`, doi: message.DOI ?? doi,
    notes: ["通过 Crossref DOI 元数据解析；仅导入摘要/元数据，未获取付费全文。"],
  };
}

async function parseDoi(doi: string, fetchFn: typeof fetch): Promise<Article> {
  const endpoint = `https://api.crossref.org/works/${encodeURIComponent(doi)}`;
  const response = await fetchFn(endpoint, { signal: AbortSignal.timeout(12_000), headers: { accept: "application/json" } });
  if (!response.ok) throw new Error(`DOI 元数据查询失败（HTTP ${response.status}）`);
  return parseCrossrefPayload(await response.json(), doi);
}

async function parseWeb(input: string, kind: InputType, fetchFn: typeof fetch): Promise<Article> {
  if (kind === "doi") {
    const doi = input.match(DOI)?.[1] ?? input.replace("https://doi.org/", "").replace("https://dx.doi.org/", "");
    if (!DOI.test(doi)) throw new Error("无法识别 DOI");
    return parseDoi(doi.replace(/[.,;]+$/, ""), fetchFn);
  }
  const url = articleUrl(input, kind);
  const pmid = kind === "url" ? pubMedIdFromUrl(url) : null;
  if (pmid) return parsePubMed(pmid, fetchFn);
  const html = await getText(url.toString(), fetchFn);
  return articleFromWebPage(html, url, kind, input.match(DOI)?.[1]);
}

function parseText(input: string): Article {
  const title = input.match(/^#\s+(.+)$/m)?.[1]?.trim() || input.split(/[\n。.!?]/, 1)[0]?.slice(0, 100).trim() || "未命名运动科学资料";
  const doi = input.match(DOI)?.[1];
  return { title, authors: "", date: "", abstract: "", body: input, ...(doi ? { doi, url: `https://doi.org/${doi}` } : {}), notes: [] };
}

function markdownFor(article: Article, title: string): string {
  return [`# ${title}`, article.authors ? `作者/机构：${article.authors}` : "", article.date ? `发布日期：${article.date}` : "", article.abstract ? `## 摘要\n${article.abstract}` : "", article.body ? `## 正文\n${article.body}` : ""]
    .filter(Boolean).join("\n\n").slice(0, 500_000);
}

function finalizeParsed(input: string, article: Article): ParsedKnowledgeSource {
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

export async function parseKnowledgeSource(source: string, requested: SourceType = "auto", fetchFn: typeof fetch = globalThis.fetch): Promise<ParsedKnowledgeSource> {
  const input = source.trim();
  const kind = sourceType(input, requested);
  const pmid = input.match(PMID)?.[1] ?? input.match(/\d{4,10}/)?.[0];
  let article: Article;
  if (kind === "text") article = parseText(input);
  else if (kind === "pubmed") {
    if (!pmid) throw new Error("请输入 PubMed URL 或 PMID");
    article = await parsePubMed(pmid, fetchFn);
  } else article = await parseWeb(input, kind, fetchFn);
  return finalizeParsed(input, article);
}
