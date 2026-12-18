import { useState, type ChangeEvent, type FormEvent } from "react";
import type { KnowledgeIngestDraft } from "@features/agent-console/types";
import { apiFetch } from "@shared/lib/api";

export interface ParsedKnowledgeDraft extends KnowledgeIngestDraft {
  readonly parse_notes: ReadonlyArray<string>;
  readonly content_available: boolean;
}

export async function parseKnowledgeSource(source: string, source_type: string): Promise<ParsedKnowledgeDraft> {
  return apiFetch<ParsedKnowledgeDraft>("/agent/admin/knowledge/parse", {
    method: "POST",
    body: JSON.stringify({ source, source_type }),
  });
}

export function useKnowledgeImportForm(
  busy: boolean,
  onOpenChange: (open: boolean) => void,
  onImportSource: (draft: KnowledgeIngestDraft) => Promise<boolean>,
) {
  const [slug, setSlug] = useState("");
  const [title, setTitle] = useState("");
  const [sportType, setSportType] = useState("running");
  const [topic, setTopic] = useState("general");
  const [injuryTag, setInjuryTag] = useState("none");
  const [evidenceLevel, setEvidenceLevel] = useState("2");
  const [doi, setDoi] = useState("");
  const [url, setUrl] = useState("");
  const [markdown, setMarkdown] = useState("");
  const [contentAvailable, setContentAvailable] = useState(false);
  const [fileName, setFileName] = useState("");
  const [sourceInput, setSourceInput] = useState("");
  const [parsing, setParsing] = useState(false);
  const [parseNotes, setParseNotes] = useState<ReadonlyArray<string>>([]);
  const [parseError, setParseError] = useState("");

  const applyParsed = (draft: ParsedKnowledgeDraft) => {
    setSlug(draft.slug);
    setTitle(draft.title);
    setMarkdown(draft.markdown);
    setContentAvailable(draft.content_available);
    setSportType(draft.sport_type);
    setTopic(draft.topic);
    setInjuryTag(draft.injury_tag);
    setEvidenceLevel(String(draft.evidence_level));
    setDoi(draft.doi ?? "");
    setUrl(draft.url ?? "");
    setParseNotes(draft.parse_notes);
    setParseError("");
  };

  const handleAutoParse = async () => {
    if (!sourceInput.trim() || parsing || busy) return;
    setParsing(true);
    setParseError("");
    try {
      applyParsed(await parseKnowledgeSource(sourceInput.trim(), "auto"));
    } catch (error) {
      setParseError(error instanceof Error ? error.message : "智能解析失败");
    } finally {
      setParsing(false);
    }
  };

  const handleFileUpload = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    setFileName(file.name);
    setSourceInput(text);
    try {
      applyParsed(await parseKnowledgeSource(text, "text"));
    } catch {
      setMarkdown(text);
      setContentAvailable(text.trim().length >= 20);
      const stem = file.name.replace(/\.[^.]+$/, "");
      if (!title.trim()) setTitle(stem);
      if (!slug.trim()) setSlug(stem.toLowerCase().replace(/[^a-z0-9_-]+/g, "-").replace(/^-|-$/g, "").slice(0, 60));
      setParseNotes(["文件内容已载入；自动解析失败，可手动填写其余字段。"]);
    }
  };

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    const ok = await onImportSource({
      slug: slug.trim(), title: title.trim(), markdown: markdown.trim(), sport_type: sportType,
      topic, injury_tag: injuryTag, evidence_level: Number.parseInt(evidenceLevel, 10) || 2,
      ...(doi.trim() ? { doi: doi.trim() } : {}),
      ...(url.trim() ? { url: url.trim() } : {}),
    });
    if (ok) onOpenChange(false);
  };

  return {
    slug, setSlug, title, setTitle, sportType, setSportType, topic, setTopic,
    injuryTag, setInjuryTag, evidenceLevel, setEvidenceLevel, doi, setDoi,
    url, setUrl, markdown, setMarkdown, contentAvailable, setContentAvailable,
    fileName, sourceInput, setSourceInput, parsing, parseNotes, parseError,
    handleAutoParse, handleFileUpload, handleSubmit,
    charCount: markdown.trim().length,
    canSubmit: Boolean(!busy && slug.trim() && title.trim() && markdown.trim().length >= 20 && contentAvailable),
  };
}
