import type { Article, InputType, ParsedKnowledgeSource, SourceType } from "./knowledge-source-parser-types.js";
import { DOI, PMID, cleanHtml, finalizeParsed } from "./knowledge-source-parser-types.js";
import { articleFromWebPage, articleUrl, parsePubMed, pubMedIdFromUrl, parseText } from "./knowledge-source-web.js";

function sourceType(input: string, requested: SourceType): InputType {
  if (requested !== "auto") return requested;
  if (PMID.test(input)) return "pubmed";
  if (DOI.test(input) && !/^https?:/i.test(input)) return "doi";
  return /^https?:\/\//i.test(input) ? "url" : "text";
}

interface CrossrefMessage {
  readonly title?: ReadonlyArray<string>;
  readonly author?: ReadonlyArray<{ readonly given?: string; readonly family?: string }>;
  readonly published?: { readonly "date-parts"?: ReadonlyArray<ReadonlyArray<number>> };
  readonly abstract?: string;
  readonly URL?: string;
  readonly DOI?: string;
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
  return {
    title: message.title?.[0] ?? "", authors: crossrefAuthors(message),
    date: message.published?.["date-parts"]?.[0]?.join("-") ?? "",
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
  const htmlResponse = await fetchFn(url.toString(), { redirect: "manual", signal: AbortSignal.timeout(12_000) });
  if (!htmlResponse.ok) throw new Error(`来源读取失败（HTTP ${htmlResponse.status}）`);
  return articleFromWebPage(await htmlResponse.text(), url, kind, input.match(DOI)?.[1]);
}

function parsedArticle(input: string, kind: InputType, pmid: string | undefined, fetchFn: typeof fetch): Promise<Article> {
  if (kind === "text") return Promise.resolve(parseText(input));
  if (kind === "pubmed") {
    if (!pmid) return Promise.reject(new Error("请输入 PubMed URL 或 PMID"));
    return parsePubMed(pmid, fetchFn);
  }
  return parseWeb(input, kind, fetchFn);
}

export async function parseKnowledgeSource(source: string, requested: SourceType = "auto", fetchFn: typeof fetch = globalThis.fetch): Promise<ParsedKnowledgeSource> {
  const input = source.trim();
  const kind = sourceType(input, requested);
  const pmid = input.match(PMID)?.[1] ?? input.match(/\d{4,10}/)?.[0];
  return finalizeParsed(input, await parsedArticle(input, kind, pmid, fetchFn));
}
