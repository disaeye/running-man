"use client";

import { Upload } from "lucide-react";
import { Button } from "@shared/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@shared/ui/dialog";
import { Input } from "@shared/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@shared/ui/select";
import { INJURY_OPTIONS, SPORT_OPTIONS, TOPIC_OPTIONS } from "@features/agent-console/formatters";
import { KnowledgeSourceParserPanel } from "@features/agent-console/KnowledgeSourceParserPanel";
import type { KnowledgeIngestDraft } from "@features/agent-console/types";
import { useKnowledgeImportForm } from "@features/agent-console/useKnowledgeImportForm";

interface KnowledgeImportDialogProps {
  readonly open: boolean;
  readonly busy: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly onImportSource: (draft: KnowledgeIngestDraft) => Promise<boolean>;
}

export function KnowledgeImportDialog({ open, busy, onOpenChange, onImportSource }: KnowledgeImportDialogProps) {
  const form = useKnowledgeImportForm(busy, onOpenChange, onImportSource);
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent mobileSheet className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>导入运动科学知识源</DialogTitle>
          <DialogDescription>
            粘贴 DOI、PubMed 或文章链接后解析并预填；正文可直接使用解析结果，无需手工重写。无法读取全文时，再粘贴摘要或正文作为补充。
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={(event) => void form.handleSubmit(event)} className="space-y-3.5">
          <KnowledgeSourceParserPanel
            sourceInput={form.sourceInput} parsing={form.parsing} busy={busy}
            parseError={form.parseError} parseNotes={form.parseNotes}
            onSourceChange={form.setSourceInput} onParse={() => void form.handleAutoParse()}
          />
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="flex flex-col gap-1.5 text-caption1 text-text-secondary">
              <span>唯一标识 Slug</span>
              <Input placeholder="如 itbs-rehab-2025" value={form.slug} onChange={(e) => form.setSlug(e.target.value)} required />
            </label>
            <label className="flex flex-col gap-1.5 text-caption1 text-text-secondary">
              <span>文献或资料标题</span>
              <Input placeholder="如 髂胫束综合征阶梯康复指南" value={form.title} onChange={(e) => form.setTitle(e.target.value)} required />
            </label>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="flex flex-col gap-1.5 text-caption1 text-text-secondary">
              <span>适用运动项目</span>
              <Select value={form.sportType} onValueChange={form.setSportType}>
                <SelectTrigger className="w-full"><SelectValue placeholder="运动项目" /></SelectTrigger>
                <SelectContent>{SPORT_OPTIONS.map((opt) => <SelectItem key={opt.value} value={opt.value}>{opt.label}</SelectItem>)}</SelectContent>
              </Select>
            </label>
            <label className="flex flex-col gap-1.5 text-caption1 text-text-secondary">
              <span>知识主题</span>
              <Select value={form.topic} onValueChange={form.setTopic}>
                <SelectTrigger className="w-full"><SelectValue placeholder="知识主题" /></SelectTrigger>
                <SelectContent>{TOPIC_OPTIONS.map((opt) => <SelectItem key={opt.value} value={opt.value}>{opt.label}</SelectItem>)}</SelectContent>
              </Select>
            </label>
            <label className="flex flex-col gap-1.5 text-caption1 text-text-secondary">
              <span>伤病部位标签</span>
              <Select value={form.injuryTag} onValueChange={form.setInjuryTag}>
                <SelectTrigger className="w-full"><SelectValue placeholder="伤病标签" /></SelectTrigger>
                <SelectContent>{INJURY_OPTIONS.map((opt) => <SelectItem key={opt.value} value={opt.value}>{opt.label}</SelectItem>)}</SelectContent>
              </Select>
            </label>
            <label className="flex flex-col gap-1.5 text-caption1 text-text-secondary">
              <span>证据等级</span>
              <Select value={form.evidenceLevel} onValueChange={form.setEvidenceLevel}>
                <SelectTrigger className="w-full"><SelectValue placeholder="证据等级" /></SelectTrigger>
                <SelectContent>{[1, 2, 3, 4].map((level) => <SelectItem key={level} value={String(level)}>L{level}</SelectItem>)}</SelectContent>
              </Select>
            </label>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="flex flex-col gap-1.5 text-caption1 text-text-secondary">
              <span>DOI（可选）</span>
              <Input placeholder="10.xxxx/..." value={form.doi} onChange={(e) => form.setDoi(e.target.value)} />
            </label>
            <label className="flex flex-col gap-1.5 text-caption1 text-text-secondary">
              <span>原文链接（可选）</span>
              <Input placeholder="https://..." value={form.url} onChange={(e) => form.setUrl(e.target.value)} />
            </label>
          </div>
          <label className="focus-within:ring-2 focus-within:ring-ring flex min-h-12 cursor-pointer items-center justify-between gap-3 rounded-xl border border-dashed border-border-default bg-surface-subtle px-3.5 py-2.5 text-caption1 text-text-secondary transition-colors hover:bg-surface-overlay">
            <span className="flex min-w-0 items-center gap-2">
              <Upload className="size-4 shrink-0 text-text-muted" aria-hidden="true" />
              <span className="truncate">{form.fileName ? `已读取：${form.fileName}` : "从本地导入 .md / .txt 文件（可选）"}</span>
            </span>
            <span className="shrink-0 font-medium text-accent-strong">选择文件</span>
            <input type="file" accept=".md,.txt,text/markdown,text/plain" className="sr-only" onChange={(e) => void form.handleFileUpload(e)} />
          </label>
          <details className="rounded-xl border border-border-default bg-surface-subtle p-3">
            <summary className="cursor-pointer text-caption1 font-medium text-text-secondary">
              正文预览与补充（{form.charCount} 字）{form.charCount < 20 ? " · 尚未提取到足够正文" : " · 可直接使用，无需手工填写"}
            </summary>
            <label className="mt-3 flex flex-col gap-1.5 text-caption1 text-text-secondary">
              <span>解析后的正文（可校对或补充；不需要重新输入）</span>
              <textarea
                className="focus-ring min-h-36 w-full rounded-lg border border-border-default bg-surface-card px-3 py-2 text-base text-text-primary placeholder:text-text-muted md:text-subheadline"
                placeholder="解析成功后正文会自动出现在这里。若来源无法读取，请粘贴至少 20 字的摘要或正文。"
                value={form.markdown}
                onChange={(e) => { form.setMarkdown(e.target.value); form.setContentAvailable(e.target.value.trim().length >= 20); }}
                aria-describedby="knowledge-content-status"
              />
              <span id="knowledge-content-status" className="text-caption1 text-text-muted">
                {form.charCount >= 20 ? "已提取内容可直接导入；请展开检查来源内容是否完整。" : "来源仅有元数据或无法访问时，需要补充摘要/正文后才能入库。"}
              </span>
            </label>
          </details>
          <DialogFooter>
            <Button type="button" variant="outline" disabled={busy} onClick={() => onOpenChange(false)}>取消</Button>
            <Button type="submit" disabled={!form.canSubmit || form.parsing}>
              {busy ? "切分入库中…" : form.parsing ? "等待解析完成…" : "确认并导入"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
