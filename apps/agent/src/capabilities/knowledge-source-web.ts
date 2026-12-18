import type { Article, InputType } from "./knowledge-source-parser-types.js";
import { assertPublicUrl } from "./knowledge-source-parser-types.js";
import { cleanHtml, getText, meta, DOI } from "./knowledge-source-parser-types.js";

interface PubMedSummaryRecord {
  readonly title?: string;
  readonly authors?: Array<{ readonly name?: string }>;
  readonly pubdate?: string;
  readonly elocationid?: string;
}

type PubMedSummary = { readonly result?: Readonly<Record<string, PubMedSummaryRecord>> };

function pubmedRecord(payload: unknown, pmid: string): PubMedSummaryRecord {
  if (typeof payload !== "object" || payload === null || !("result" in payload)) {
    throw new Error("PubMed 返回无效数据");
  }
  const record = (payload as PubMedSummary).result?.[pmid];
  if (!record?.title) throw new Error("PubMed 未找到该 PMID");
  return record;
}

function pubmedMetadata(record: PubMedSummaryRecord): { title: string; authors: string; date: string; doi?: string } {
  const doi = record.elocationid?.match(DOI)?.[1];
  return {
    title: record.title ?? "",
    authors: record.authors?.map((author) => author.name).filter(Boolean).join(", ") ?? "",
    date: record.pubdate ?? "",
    ...(doi ? { doi } : {}),
  };
}

export async function fetchPubMedSummary(pmid: string, fetchFn: typeof fetch): Promise<{ title: string; authors: string; date: string; doi?: string }> {
  const endpoint = `https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esummary.fcgi?db=pubmed&id=${encodeURIComponent(pmid)}&retmode=json`;
  const response = await fetchFn(endpoint, { signal: AbortSignal.timeout(12_000) });
  if (!response.ok) throw new Error(`PubMed 查询失败（HTTP ${response.status}）`);
  return pubmedMetadata(pubmedRecord(await response.json(), pmid));
}

export async function parsePubMed(pmid: string, fetchFn: typeof fetch): Promise<Article> {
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

export function articleUrl(input: string, kind: InputType): URL {
  const doi = input.match(DOI)?.[1];
  const target = kind === "doi" ? `https://doi.org/${doi ?? input}` : input;
  try {
    const url = new URL(target);
    assertPublicUrl(url);
    if (url.protocol !== "http:" && url.protocol !== "https:") throw new Error("仅允许读取公网 HTTP/HTTPS 来源");
    return url;
  } catch (error) {
    if (error instanceof Error && error.message.includes("公网")) throw error;
    throw new Error(kind === "doi" ? "无法识别 DOI" : "请输入有效 URL");
  }
}

export function pubMedIdFromUrl(url: URL): string | null {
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
  return { title: cleanHtml(title), authors: cleanHtml(authors), date, abstract: "", body };
}

export function articleFromWebPage(html: string, url: URL, kind: InputType, doi: string | undefined): Article {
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

export function parseText(input: string): Article {
  const title = input.match(/^#\s+(.+)$/m)?.[1]?.trim() || input.split(/[\n。.!?]/, 1)[0]?.slice(0, 100).trim() || "未命名运动科学资料";
  const doi = input.match(DOI)?.[1];
  return { title, authors: "", date: "", abstract: "", body: input, ...(doi ? { doi, url: `https://doi.org/${doi}` } : {}), notes: [] };
}
