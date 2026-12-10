"use client";

import { useState, type ChangeEvent, type FormEvent } from "react";
import { Badge } from "@shared/ui/Badge";
import { Button } from "@shared/ui/button";
import { PageCard } from "@shared/ui/Card";
import { Input } from "@shared/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@shared/ui/select";
import type {
  ConsoleEmbeddingProfile,
  ConsoleKnowledgeChunk,
  ConsoleKnowledgeSource,
  KnowledgeIngestDraft,
} from "@features/agent-console/types";

const SPORT_OPTIONS = [
  { value: "running", label: "跑步 running" },
  { value: "cycling", label: "骑行 cycling" },
  { value: "swimming", label: "游泳 swimming" },
  { value: "strength", label: "力量 strength" },
  { value: "general", label: "通用 general" },
] as const;

const TOPIC_OPTIONS = [
  { value: "general", label: "综合 general" },
  { value: "endurance_physiology", label: "耐力生理" },
  { value: "training_structure", label: "训练结构" },
  { value: "recovery_sleep", label: "恢复与睡眠" },
  { value: "nutrition", label: "运动营养与补给" },
  { value: "injury_prevention", label: "伤病预防" },
  { value: "rehabilitation", label: "伤后康复" },
  { value: "pacing_race", label: "配速与比赛" },
] as const;

const INJURY_OPTIONS = [
  { value: "none", label: "无特定伤病 none" },
  { value: "knee", label: "膝关节 knee" },
  { value: "it_band", label: "髂胫束 it_band" },
  { value: "achilles", label: "跟腱 achilles" },
  { value: "shin", label: "胫骨 shin" },
  { value: "hamstring", label: "腘绳肌 hamstring" },
  { value: "hip", label: "髋部 hip" },
  { value: "ankle", label: "踝关节 ankle" },
  { value: "back", label: "腰背 back" },
  { value: "shoulder", label: "肩部 shoulder" },
] as const;

interface KnowledgeTabProps {
  readonly sources: ReadonlyArray<ConsoleKnowledgeSource>;
  readonly activeProfile: ConsoleEmbeddingProfile | null;
  readonly chunksBySource: Record<string, ReadonlyArray<ConsoleKnowledgeChunk>>;
  readonly busy: boolean;
  readonly onImportSource: (draft: KnowledgeIngestDraft) => Promise<boolean>;
  readonly onLoadChunks: (sourceId: string) => Promise<void>;
  readonly onWithdrawSource: (sourceId: string) => Promise<void>;
  readonly onReindex: () => Promise<void>;
}

export function KnowledgeTab({
  sources,
  activeProfile,
  chunksBySource,
  busy,
  onImportSource,
  onLoadChunks,
  onWithdrawSource,
  onReindex,
}: KnowledgeTabProps) {
  const [slug, setSlug] = useState("");
  const [title, setTitle] = useState("");
  const [sportType, setSportType] = useState("running");
  const [topic, setTopic] = useState("general");
  const [injuryTag, setInjuryTag] = useState("none");
  const [evidenceLevel, setEvidenceLevel] = useState("2");
  const [doi, setDoi] = useState("");
  const [url, setUrl] = useState("");
  const [markdown, setMarkdown] = useState("");
  const [expandedId, setExpandedId] = useState<string | null>(null);

  const handleFileUpload = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    const text = await file.text();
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
    if (ok) {
      setSlug("");
      setTitle("");
      setDoi("");
      setUrl("");
      setMarkdown("");
    }
  };

  const toggleChunks = (sourceId: string) => {
    if (expandedId === sourceId) {
      setExpandedId(null);
      return;
    }
    setExpandedId(sourceId);
    if (!chunksBySource[sourceId]) void onLoadChunks(sourceId);
  };

  return (
    <div className="space-y-4">
      <PageCard
        title="手动导入与向量索引"
        subtitle="Phase 2A 不自动爬取；按 H2/H3 标题树切块并写入独立向量配置表"
        action={
          <Button type="button" variant="outline" size="sm" disabled={busy} onClick={() => void onReindex()}>
            重建向量索引
          </Button>
        }
      >
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-xl bg-surface-subtle px-3 py-2.5 text-caption1 text-text-secondary">
          <span>
            当前向量配置：
            {activeProfile
              ? `${activeProfile.model_id}（${activeProfile.dimensions} 维 · ${activeProfile.vector_count} 块）`
              : "未激活向量配置（仅使用 pg_trgm 关键词召回）"}
          </span>
          <Badge variant={activeProfile ? "success" : "warning"}>{activeProfile ? "混合就绪" : "纯关键词"}</Badge>
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} className="space-y-3">
          <div className="grid gap-2 sm:grid-cols-2">
            <Input placeholder="slug（小写字母/数字/连字符）" value={slug} onChange={(e) => setSlug(e.target.value)} required />
            <Input placeholder="文献或资料标题" value={title} onChange={(e) => setTitle(e.target.value)} required />
          </div>
          <div className="grid gap-2 sm:grid-cols-2">
            <Select value={sportType} onValueChange={setSportType}>
              <SelectTrigger><SelectValue placeholder="运动项目" /></SelectTrigger>
              <SelectContent>{SPORT_OPTIONS.map((o) => <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>)}</SelectContent>
            </Select>
            <Select value={topic} onValueChange={setTopic}>
              <SelectTrigger><SelectValue placeholder="知识主题" /></SelectTrigger>
              <SelectContent>{TOPIC_OPTIONS.map((o) => <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>)}</SelectContent>
            </Select>
            <Select value={injuryTag} onValueChange={setInjuryTag}>
              <SelectTrigger><SelectValue placeholder="伤病标签" /></SelectTrigger>
              <SelectContent>{INJURY_OPTIONS.map((o) => <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>)}</SelectContent>
            </Select>
            <Select value={evidenceLevel} onValueChange={setEvidenceLevel}>
              <SelectTrigger><SelectValue placeholder="证据等级" /></SelectTrigger>
              <SelectContent>
                <SelectItem value="1">L1 · 同行评审研究</SelectItem>
                <SelectItem value="2">L2 · 指南与专著</SelectItem>
                <SelectItem value="3">L3 · 科普转述</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="grid gap-2 sm:grid-cols-2">
            <Input placeholder="DOI（可选）" value={doi} onChange={(e) => setDoi(e.target.value)} />
            <Input placeholder="原文 URL（可选）" value={url} onChange={(e) => setUrl(e.target.value)} />
          </div>
          <label className="flex min-h-11 cursor-pointer items-center justify-between rounded-xl border border-dashed border-border-subtle px-3 py-2 text-caption1 text-text-secondary hover:bg-surface-subtle lg:min-h-10">
            <span>选择 .md / .txt 文件填充正文（或直接在下方粘贴）</span>
            <input type="file" accept=".md,.txt,text/markdown,text/plain" className="text-caption1" onChange={(e) => void handleFileUpload(e)} />
          </label>
          <textarea
            className="focus-ring min-h-36 w-full rounded-lg border border-border-default bg-surface-card px-3 py-2 text-subheadline text-text-primary placeholder:text-text-muted"
            placeholder="粘贴包含 # / ## / ### 标题树的 Markdown 正文（至少 20 字）…"
            value={markdown}
            onChange={(e) => setMarkdown(e.target.value)}
            required
          />
          <Button type="submit" disabled={busy || !slug.trim() || !title.trim() || markdown.trim().length < 20}>
            导入并切分入库
          </Button>
        </form>
      </PageCard>

      <PageCard title="已导入知识源" subtitle={`共 ${sources.length} 篇资料；撤回后立即从检索与引用核验屏蔽`}>
        {sources.length === 0 ? (
          <p className="text-subheadline text-text-muted">尚未导入任何公共运动科学资料</p>
        ) : (
          <div className="space-y-2.5">
            {sources.map((src) => {
              const chunks = chunksBySource[src.source_id];
              const isExpanded = expandedId === src.source_id;
              return (
                <div key={src.source_id} className="space-y-2 rounded-xl bg-surface-subtle p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="min-w-0 flex-1 space-y-0.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="truncate text-subheadline font-semibold text-text-primary">{src.title}</p>
                        <Badge variant={src.status === "active" ? "success" : "warning"}>{src.status}</Badge>
                        <Badge variant="info">L{src.evidence_level}</Badge>
                      </div>
                      <p className="num truncate text-caption1 text-text-muted">
                        {src.slug}{src.doi ? ` · DOI ${src.doi}` : ""}
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <Button type="button" size="sm" variant="outline" onClick={() => toggleChunks(src.source_id)}>
                        {isExpanded ? "收起分块" : "预览分块"}
                      </Button>
                      {src.status === "active" ? (
                        <Button type="button" size="sm" variant="destructive" disabled={busy} onClick={() => void onWithdrawSource(src.source_id)}>
                          撤回来源
                        </Button>
                      ) : null}
                    </div>
                  </div>
                  {isExpanded && chunks ? (
                    <div className="space-y-1.5 border-t border-border-subtle pt-2">
                      {chunks.map((c) => (
                        <div key={c.chunk_id} className="rounded-lg bg-surface-card p-2 text-caption1 text-text-secondary">
                          <p className="font-semibold text-text-primary">{c.section_path || "前言"}</p>
                          <p className="line-clamp-3 mt-0.5">{c.content}</p>
                        </div>
                      ))}
                    </div>
                  ) : null}
                </div>
              );
            })}
          </div>
        )}
      </PageCard>
    </div>
  );
}
