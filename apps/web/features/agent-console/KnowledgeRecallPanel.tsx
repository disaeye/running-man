"use client";

import { useState, type FormEvent } from "react";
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
import type { ConsoleRecallDebugResult } from "@features/agent-console/types";
import type { RecallDebugInput } from "@features/agent-console/useKnowledgeConsole";

interface KnowledgeRecallPanelProps {
  readonly recallResult: ConsoleRecallDebugResult | null;
  readonly busy: boolean;
  readonly onDebugRecall: (input: RecallDebugInput) => Promise<void>;
}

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
      subtitle="验证向量余弦相似度（0.7）＋ pg_trgm 关键词（0.3）融合排序与元数据过滤"
    >
      <form onSubmit={handleSubmit} className="space-y-3">
        <Input
          placeholder="输入检索测试词，如：髂胫束 外侧膝痛、Zone 2 线粒体、比赛碳水补给"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          required
        />
        <div className="grid gap-2 sm:grid-cols-3">
          <Select value={sportType} onValueChange={setSportType}>
            <SelectTrigger><SelectValue placeholder="运动过滤" /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">不限项目</SelectItem>
              <SelectItem value="running">running</SelectItem>
              <SelectItem value="cycling">cycling</SelectItem>
              <SelectItem value="strength">strength</SelectItem>
              <SelectItem value="general">general</SelectItem>
            </SelectContent>
          </Select>
          <Select value={injuryTag} onValueChange={setInjuryTag}>
            <SelectTrigger><SelectValue placeholder="伤病过滤" /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">不限伤病</SelectItem>
              <SelectItem value="it_band">it_band</SelectItem>
              <SelectItem value="knee">knee</SelectItem>
              <SelectItem value="achilles">achilles</SelectItem>
              <SelectItem value="shin">shin</SelectItem>
              <SelectItem value="none">none</SelectItem>
            </SelectContent>
          </Select>
          <Select value={maxLevel} onValueChange={setMaxLevel}>
            <SelectTrigger><SelectValue placeholder="最高证据等级" /></SelectTrigger>
            <SelectContent>
              <SelectItem value="1">仅 L1 同行评审</SelectItem>
              <SelectItem value="2">L1–L2 指南以上</SelectItem>
              <SelectItem value="3">L1–L3 全部</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <Button type="submit" disabled={busy || !query.trim()}>
          测试召回
        </Button>
      </form>

      {recallResult ? (
        <div className="mt-4 space-y-3 border-t border-border-subtle pt-4">
          <div className="flex flex-wrap items-center justify-between gap-2 text-caption1 text-text-secondary">
            <span>检索词：{recallResult.rewrittenQuery}</span>
            <Badge variant={recallResult.mode === "hybrid" ? "success" : "info"}>
              {recallResult.mode === "hybrid" ? "混合检索（向量 + 关键词）" : "纯关键词召回（pg_trgm）"}
            </Badge>
          </div>
          {recallResult.hits.length === 0 ? (
            <p className="text-subheadline text-text-muted">未命中满足阈值（min_score=0.05）的活跃片段</p>
          ) : (
            <div className="space-y-2">
              {recallResult.hits.map((hit) => (
                <div key={hit.chunkId} className="space-y-1.5 rounded-xl bg-surface-subtle p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-subheadline font-semibold text-text-primary">
                      {hit.sourceTitle} · {hit.sectionPath || "前言"}
                    </p>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Badge variant="info">L{hit.evidenceLevel}</Badge>
                      <span className="num text-caption1 font-medium text-text-secondary">
                        综合 {hit.fusedScore.toFixed(3)}（向量 {hit.vectorScore.toFixed(3)} / 词频 {hit.keywordScore.toFixed(3)}）
                      </span>
                    </div>
                  </div>
                  <p className="line-clamp-4 text-caption1 leading-relaxed text-text-secondary">{hit.content}</p>
                  <p className="num truncate text-caption1 text-text-muted">
                    kb:{hit.chunkId} · {hit.sportType}/{hit.topic}/{hit.injuryTag}
                    {hit.doi ? ` · DOI: ${hit.doi}` : ""}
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
