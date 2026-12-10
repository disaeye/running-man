"use client";

import { useState, type ChangeEvent, type FormEvent } from "react";
import { Upload } from "lucide-react";
import { Button } from "@shared/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@shared/ui/dialog";
import { Input } from "@shared/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@shared/ui/select";
import {
  INJURY_OPTIONS,
  SPORT_OPTIONS,
  TOPIC_OPTIONS,
} from "@features/agent-console/formatters";
import type { KnowledgeIngestDraft } from "@features/agent-console/types";

interface KnowledgeImportDialogProps {
  readonly open: boolean;
  readonly busy: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly onImportSource: (draft: KnowledgeIngestDraft) => Promise<boolean>;
}

export function KnowledgeImportDialog({
  open,
  busy,
  onOpenChange,
  onImportSource,
}: KnowledgeImportDialogProps) {
  const [slug, setSlug] = useState("");
  const [title, setTitle] = useState("");
  const [sportType, setSportType] = useState("running");
  const [topic, setTopic] = useState("general");
  const [injuryTag, setInjuryTag] = useState("none");
  const [evidenceLevel, setEvidenceLevel] = useState("2");
  const [doi, setDoi] = useState("");
  const [url, setUrl] = useState("");
  const [markdown, setMarkdown] = useState("");
  const [fileName, setFileName] = useState("");

  const handleFileUpload = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    setFileName(file.name);
    setMarkdown(text);
    const stem = file.name.replace(/\.[^.]+$/, "");
    if (!title.trim()) setTitle(stem);
    if (!slug.trim()) {
      setSlug(stem.toLowerCase().replace(/[^a-z0-9_-]+/g, "-").replace(/^-|-$/g, "").slice(0, 60));
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const ok = await onImportSource({
      slug: slug.trim(),
      title: title.trim(),
      markdown: markdown.trim(),
      sport_type: sportType,
      topic,
      injury_tag: injuryTag,
      evidence_level: Number.parseInt(evidenceLevel, 10) || 2,
      ...(doi.trim() ? { doi: doi.trim() } : {}),
      ...(url.trim() ? { url: url.trim() } : {}),
    });
    if (ok) onOpenChange(false);
  };

  const charCount = markdown.trim().length;
  const canSubmit = Boolean(!busy && slug.trim() && title.trim() && charCount >= 20);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent mobileSheet className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>导入运动科学知识源</DialogTitle>
          <DialogDescription>
            系统按标题树自动切块并写入独立向量索引；不自动爬取外部站点。
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={(e) => void handleSubmit(e)} className="space-y-3.5">
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="flex flex-col gap-1.5 text-caption1 text-text-secondary">
              <span>唯一标识 Slug</span>
              <Input
                placeholder="如 itbs-rehab-2025"
                value={slug}
                onChange={(e) => setSlug(e.target.value)}
                required
              />
            </label>
            <label className="flex flex-col gap-1.5 text-caption1 text-text-secondary">
              <span>文献或资料标题</span>
              <Input
                placeholder="如 髂胫束综合征阶梯康复指南"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                required
              />
            </label>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <label className="flex flex-col gap-1.5 text-caption1 text-text-secondary">
              <span>适用运动项目</span>
              <Select value={sportType} onValueChange={setSportType}>
                <SelectTrigger className="w-full">
                  <SelectValue placeholder="运动项目" />
                </SelectTrigger>
                <SelectContent>
                  {SPORT_OPTIONS.map((opt) => (
                    <SelectItem key={opt.value} value={opt.value}>
                      {opt.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </label>

            <label className="flex flex-col gap-1.5 text-caption1 text-text-secondary">
              <span>知识主题</span>
              <Select value={topic} onValueChange={setTopic}>
                <SelectTrigger className="w-full">
                  <SelectValue placeholder="知识主题" />
                </SelectTrigger>
                <SelectContent>
                  {TOPIC_OPTIONS.map((opt) => (
                    <SelectItem key={opt.value} value={opt.value}>
                      {opt.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </label>

            <label className="flex flex-col gap-1.5 text-caption1 text-text-secondary">
              <span>伤病部位标签</span>
              <Select value={injuryTag} onValueChange={setInjuryTag}>
                <SelectTrigger className="w-full">
                  <SelectValue placeholder="伤病标签" />
                </SelectTrigger>
                <SelectContent>
                  {INJURY_OPTIONS.map((opt) => (
                    <SelectItem key={opt.value} value={opt.value}>
                      {opt.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </label>

            <label className="flex flex-col gap-1.5 text-caption1 text-text-secondary">
              <span>循证证据等级</span>
              <Select value={evidenceLevel} onValueChange={setEvidenceLevel}>
                <SelectTrigger className="w-full">
                  <SelectValue placeholder="证据等级" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="1">L1 · 同行评审研究</SelectItem>
                  <SelectItem value="2">L2 · 指南与专著</SelectItem>
                  <SelectItem value="3">L3 · 科普转述</SelectItem>
                </SelectContent>
              </Select>
            </label>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <label className="flex flex-col gap-1.5 text-caption1 text-text-secondary">
              <span>DOI（可选）</span>
              <Input placeholder="10.xxxx/..." value={doi} onChange={(e) => setDoi(e.target.value)} />
            </label>
            <label className="flex flex-col gap-1.5 text-caption1 text-text-secondary">
              <span>原文链接（可选）</span>
              <Input placeholder="https://..." value={url} onChange={(e) => setUrl(e.target.value)} />
            </label>
          </div>

          <label className="focus-within:ring-2 focus-within:ring-ring flex min-h-12 cursor-pointer items-center justify-between gap-3 rounded-xl border border-dashed border-border-default bg-surface-subtle px-3.5 py-2.5 text-caption1 text-text-secondary transition-colors hover:bg-surface-overlay">
            <span className="flex min-w-0 items-center gap-2">
              <Upload className="size-4 shrink-0 text-text-muted" aria-hidden="true" />
              <span className="truncate">
                {fileName ? `已读取：${fileName}` : "从本地导入 .md / .txt 文件（可选）"}
              </span>
            </span>
            <span className="shrink-0 font-medium text-accent-strong">选择文件</span>
            <input
              type="file"
              accept=".md,.txt,text/markdown,text/plain"
              className="sr-only"
              onChange={(e) => void handleFileUpload(e)}
            />
          </label>

          <label className="flex flex-col gap-1.5 text-caption1 text-text-secondary">
            <div className="flex items-center justify-between gap-2">
              <span>Markdown 正文</span>
              <span className="num text-text-muted">
                当前 {charCount} 字{charCount < 20 ? " · 至少 20 字" : ""}
              </span>
            </div>
            <textarea
              className="focus-ring min-h-36 w-full rounded-lg border border-border-default bg-surface-card px-3 py-2 text-base text-text-primary placeholder:text-text-muted md:text-subheadline"
              placeholder="粘贴包含 # / ## / ### 标题树的 Markdown 正文（至少 20 字）…"
              value={markdown}
              onChange={(e) => setMarkdown(e.target.value)}
              required
            />
          </label>

          <DialogFooter>
            <Button type="button" variant="outline" disabled={busy} onClick={() => onOpenChange(false)}>
              取消
            </Button>
            <Button type="submit" disabled={!canSubmit}>
              {busy ? "切分入库中…" : "导入并切分入库"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
