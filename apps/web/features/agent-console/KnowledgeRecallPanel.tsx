"use client";

import { useState, type FormEvent } from "react";
import { Search } from "lucide-react";
import { Badge } from "@shared/ui/Badge";
import { Button } from "@shared/ui/button";
import { PageCard } from "@shared/ui/Card";
import { EmptyState } from "@shared/ui/EmptyState";
import { Input } from "@shared/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@shared/ui/select";
import {
  formatShortId,
  INJURY_OPTIONS,
  SPORT_OPTIONS,
} from "@features/agent-console/formatters";
import type { ConsoleRecallDebugResult } from "@features/agent-console/types";
import type { RecallDebugInput } from "@features/agent-console/useKnowledgeConsole";

interface KnowledgeRecallPanelProps {
  readonly recallResult: ConsoleRecallDebugResult | null;
  readonly busy: boolean;
  readonly onDebugRecall: (input: RecallDebugInput) => Promise<void>;
}

const SPORT_LABEL_MAP = new Map<string, string>(SPORT_OPTIONS.map((o) => [o.value, o.label]));
const INJURY_LABEL_MAP = new Map<string, string>(INJURY_OPTIONS.map((o) => [o.value, o.label]));

export function KnowledgeRecallPanel({
  recallResult,
  busy,
  onDebugRecall,
}: KnowledgeRecallPanelProps) {
  const [query, setQuery] = useState("");
  const [sportType, setSportType] = useState("all");
  const [injuryTag, setInjuryTag] = useState("all");
  const [maxLevel, setMaxLevel] = useState("3");

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!query.trim()) return;
    void onDebugRecall({
      query: query.trim(),
      ...(sportType !== "all" ? { sport_type: sportType } : {}),
      ...(injuryTag !== "all" ? { injury_tag: injuryTag } : {}),
      max_evidence_level: Number.parseInt(maxLevel, 10) || 3,
      top_k: 4,
    });
  };

  return (
    <PageCard
      title="实时召回调试台"
      subtitle="验证向量余弦相似度 (0.7) 与关键词 (0.3) 融合排序"
    >
      <form onSubmit={handleSubmit} className="space-y-3">
        <label className="flex flex-col gap-1.5 text-caption1 text-text-secondary">
          <span>检索问题或关键词</span>
          <Input
            placeholder="如：髂胫束外侧痛、Zone 2 阈值"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            required
          />
        </label>

        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3 xl:grid-cols-2">
          <label className="flex flex-col gap-1 text-caption1 text-text-secondary">
            <span>运动项目</span>
            <Select value={sportType} onValueChange={setSportType}>
              <SelectTrigger className="w-full">
                <SelectValue placeholder="运动过滤" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">全部项目</SelectItem>
                {SPORT_OPTIONS.map((opt) => (
                  <SelectItem key={opt.value} value={opt.value}>
                    {opt.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </label>

          <label className="flex flex-col gap-1 text-caption1 text-text-secondary">
            <span>伤病标签</span>
            <Select value={injuryTag} onValueChange={setInjuryTag}>
              <SelectTrigger className="w-full">
                <SelectValue placeholder="伤病过滤" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">全部伤病</SelectItem>
                {INJURY_OPTIONS.filter((o) => o.value !== "none").map((opt) => (
                  <SelectItem key={opt.value} value={opt.value}>
                    {opt.label}
                  </SelectItem>
                ))}
                <SelectItem value="none">无特定伤病</SelectItem>
              </SelectContent>
            </Select>
          </label>

          <label className="flex flex-col gap-1 text-caption1 text-text-secondary sm:col-span-1 xl:col-span-2">
            <span>证据等级</span>
            <Select value={maxLevel} onValueChange={setMaxLevel}>
              <SelectTrigger className="w-full">
                <SelectValue placeholder="最高证据等级" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="1">仅 L1 同行评审</SelectItem>
                <SelectItem value="2">L1–L2 指南以上</SelectItem>
                <SelectItem value="3">L1–L3 全部</SelectItem>
              </SelectContent>
            </Select>
          </label>
        </div>

        <Button type="submit" disabled={busy || !query.trim()} className="w-full sm:w-auto">
          <Search className="size-4" aria-hidden="true" />
          <span>测试召回</span>
        </Button>
      </form>

      {recallResult ? (
        <div className="mt-4 space-y-3 border-t border-border-subtle pt-4">
          <div className="flex flex-wrap items-center justify-between gap-2 text-caption1 text-text-secondary">
            <span className="min-w-0 truncate">检索词：{recallResult.rewrittenQuery}</span>
            <Badge variant={recallResult.mode === "hybrid" ? "success" : "info"}>
              {recallResult.mode === "hybrid" ? "混合检索" : "纯关键词"}
            </Badge>
          </div>

          {recallResult.hits.length === 0 ? (
            <EmptyState
              variant="inline"
              title="未命中满足阈值的片段"
              description="可尝试放宽项目或伤病筛选条件，或降低最低得分阈值。"
            />
          ) : (
            <div className="divide-y divide-border-subtle">
              {recallResult.hits.map((hit) => (
                <div key={hit.chunkId} className="space-y-1.5 py-3 first:pt-0 last:pb-0">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <p className="min-w-0 flex-1 text-subheadline font-semibold text-text-primary">
                      {hit.sourceTitle} · {hit.sectionPath || "前言"}
                    </p>
                    <Badge variant="info">L{hit.evidenceLevel}</Badge>
                  </div>
                  <p className="num text-caption1 font-medium text-text-secondary">
                    综合 {hit.fusedScore.toFixed(3)} · 向量 {hit.vectorScore.toFixed(3)} / 词频 {hit.keywordScore.toFixed(3)}
                  </p>
                  <p className="line-clamp-4 text-caption1 leading-relaxed text-text-secondary">
                    {hit.content}
                  </p>
                  <p className="num truncate text-caption1 text-text-muted">
                    kb:{formatShortId(hit.chunkId)} · {SPORT_LABEL_MAP.get(hit.sportType) ?? hit.sportType} / {INJURY_LABEL_MAP.get(hit.injuryTag) ?? hit.injuryTag}
                    {hit.doi ? ` · DOI ${hit.doi}` : ""}
                  </p>
                </div>
              ))}
            </div>
          )}
        </div>
      ) : null}
    </PageCard>
  );
}
