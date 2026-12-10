import { KNOWLEDGE_CHUNKING } from "../generated/knowledge.js";
import type { ParsedChunk } from "../store/knowledge.js";

export type { ParsedChunk };

interface Heading {
  readonly level: number;
  readonly title: string;
  readonly line: number;
}

interface Section {
  readonly sectionPath: string;
  readonly content: string;
}

const HEADING_RE = /^(#{1,6})\s+(.+?)\s*$/;
const FENCE_RE = /^```/;

/** Heading levels that open a chunk, as declared by the contract. */
const SPLIT_LEVELS: ReadonlySet<number> = new Set(
  KNOWLEDGE_CHUNKING.splitHeadings.map((marker) => marker.length),
);

/**
 * Split a Markdown document along its heading tree (doc 09 §9.5).
 *
 * Splitting follows headings only, never a character budget: a long section stays one
 * chunk so a citation always resolves to a complete idea. Every chunk carries its full
 * heading path, so a child chunk is self-describing when quoted. Deterministic by
 * construction, which is what lets ingest diff by `content_sha256`.
 */
export function chunkMarkdown(markdown: string): ReadonlyArray<ParsedChunk> {
  const lines = markdown.replaceAll("\r\n", "\n").split("\n");
  const headings = collectHeadings(lines);
  const preamble = (headings[0] ? lines.slice(0, headings[0].line) : lines).join("\n").trim();
  const sections = headings.length === 0 ? [] : buildSections(lines, headings);
  return mergeThinSections(sections, preamble);
}

function parseHeading(text: string, line: number): Heading | null {
  const match = HEADING_RE.exec(text);
  const marker = match?.[1];
  const rawTitle = match?.[2];
  if (!marker || !rawTitle) return null;
  const level = marker.length;
  if (level > KNOWLEDGE_CHUNKING.maxHeadingDepth || !SPLIT_LEVELS.has(level)) return null;
  return { level, title: rawTitle.trim(), line };
}

/** Headings that open a chunk, ignoring fenced code blocks and over-deep headings. */
function collectHeadings(lines: ReadonlyArray<string>): ReadonlyArray<Heading> {
  const found: Heading[] = [];
  let fenced = false;
  for (const [line, text] of lines.entries()) {
    if (FENCE_RE.test(text.trimStart())) {
      fenced = !fenced;
      continue;
    }
    const heading = fenced ? null : parseHeading(text, line);
    if (heading) found.push(heading);
  }
  return found;
}

/** One section per heading, each prefixed with its title and full heading path. */
function buildSections(lines: ReadonlyArray<string>, headings: ReadonlyArray<Heading>): Section[] {
  const path: string[] = [];
  const sections: Section[] = [];
  const usedPaths = new Set<string>();
  for (const [index, heading] of headings.entries()) {
    const next = headings[index + 1];
    const body = lines.slice(heading.line + 1, next?.line ?? lines.length).join("\n").trim();
    path.length = Math.max(0, heading.level - 1);
    path[heading.level - 1] = heading.title;
    const rawPath = path.filter(Boolean).join(" > ");
    let candidate = rawPath;
    let suffix = 2;
    while (usedPaths.has(candidate)) {
      candidate = `${rawPath} (${suffix})`;
      suffix += 1;
    }
    usedPaths.add(candidate);
    sections.push({
      sectionPath: candidate,
      content: body ? `${heading.title}\n${body}` : heading.title,
    });
  }
  return sections;
}

/**
 * Fold a section too thin to cite into the one before it.
 *
 * A heading with almost no body is not a quotable idea on its own, so the corpus never
 * yields a chunk a citation could not stand on. The preamble stays a chunk of its own.
 */
function mergeThinSections(sections: ReadonlyArray<Section>, preamble: string): ParsedChunk[] {
  const chunks: ParsedChunk[] = preamble ? [{ sectionPath: "", content: preamble }] : [];
  for (const section of sections) {
    const previous = chunks[chunks.length - 1];
    const thin = section.content.trim().length < KNOWLEDGE_CHUNKING.minChunkChars;
    if (thin && previous && previous.sectionPath !== "") {
      chunks[chunks.length - 1] = {
        sectionPath: previous.sectionPath,
        content: `${previous.content}\n\n${section.content}`,
      };
      continue;
    }
    chunks.push({ sectionPath: section.sectionPath, content: section.content });
  }
  return chunks;
}
