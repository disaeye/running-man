"use client";

import { useState, type FormEvent } from "react";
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
import { MemoryEmptyState } from "@features/memory/MemoryEmptyState";
import { MemoryList } from "@features/memory/MemoryList";
import { PreferenceEditor } from "@features/memory/PreferenceEditor";
import type { MemoryCategory, MemoryType } from "@features/memory/types";
import { useMemoryManagement } from "@features/memory/useMemoryManagement";

export function MemoryWorkspace() {
  const mem = useMemoryManagement();
  const [memoryType, setMemoryType] = useState<MemoryType>("standing_profile");
  const [category, setCategory] = useState<MemoryCategory>("training_preference");
  const [content, setContent] = useState("");

  const handleAdd = async (e: FormEvent) => {
    e.preventDefault();
    if (!content.trim()) return;
    const ok = await mem.addMemory({ memory_type: memoryType, category, content: content.trim() });
    if (ok) setContent("");
  };

  return (
    <div className="space-y-4">
      <PreferenceEditor
        key={`${mem.preferences?.version ?? 0}-${mem.preferences?.updated_at ?? ""}`}
        preferences={mem.preferences}
        onSave={mem.savePreferences}
      />

      <PageCard title="手动添加记忆条目" subtitle="明确区分经用户确认的长期约束（StandingProfile）与互动经验笔记（ExperienceNote）">
        <form onSubmit={(e) => void handleAdd(e)} className="space-y-3">
          <div className="grid gap-2 sm:grid-cols-2">
            <Select value={memoryType} onValueChange={(v) => setMemoryType(v as MemoryType)}>
              <SelectTrigger><SelectValue placeholder="记忆类型" /></SelectTrigger>
              <SelectContent>
                <SelectItem value="standing_profile">长期约束（StandingProfile）</SelectItem>
                <SelectItem value="experience_note">互动经验笔记（ExperienceNote）</SelectItem>
              </SelectContent>
            </Select>
            <Select value={category} onValueChange={(v) => setCategory(v as MemoryCategory)}>
              <SelectTrigger><SelectValue placeholder="分类" /></SelectTrigger>
              <SelectContent>
                <SelectItem value="training_preference">训练偏好</SelectItem>
                <SelectItem value="injury_history">伤病史</SelectItem>
                <SelectItem value="recovery_pattern">恢复规律</SelectItem>
                <SelectItem value="race_goal">赛事目标</SelectItem>
                <SelectItem value="general">通用记录</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="flex flex-wrap gap-2">
            <Input
              className="flex-1"
              placeholder="输入需要智能体跨会话记住的长期事实或训练经验…"
              value={content}
              onChange={(e) => setContent(e.target.value)}
              required
            />
            <Button type="submit" disabled={!content.trim()}>添加条目</Button>
          </div>
        </form>
      </PageCard>

      <PageCard title="已记录记忆与待确认提议" subtitle="提议型长期约束在确认前不会进入对话上下文">
        {mem.memories.length === 0 ? (
          <MemoryEmptyState />
        ) : (
          <MemoryList
            memories={mem.memories}
            onConfirm={mem.confirmProposed}
            onUpdate={(id, next, version) => mem.updateMemory(id, { content: next, expected_version: version })}
            onDelete={mem.removeMemory}
          />
        )}
      </PageCard>
    </div>
  );
}
