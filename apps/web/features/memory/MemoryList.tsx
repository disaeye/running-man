"use client";

import { useState } from "react";
import Link from "next/link";
import { Badge } from "@shared/ui/Badge";
import { Button } from "@shared/ui/button";
import { Input } from "@shared/ui/input";
import type { MemoryCategory, UserMemoryRecord } from "@features/memory/types";

const CATEGORY_LABELS: Record<MemoryCategory, string> = {
  general: "通用记录",
  injury_history: "伤病史",
  training_preference: "训练偏好",
  recovery_pattern: "恢复规律",
  race_goal: "赛事目标",
};

interface MemoryListProps {
  readonly memories: ReadonlyArray<UserMemoryRecord>;
  readonly onConfirm: (id: string, version: number) => Promise<boolean>;
  readonly onUpdate: (id: string, content: string, version: number) => Promise<boolean>;
  readonly onDelete: (id: string) => Promise<void>;
}

export function MemoryList({ memories, onConfirm, onUpdate, onDelete }: MemoryListProps) {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draftText, setDraftText] = useState("");

  const startEdit = (item: UserMemoryRecord) => {
    setEditingId(item.id);
    setDraftText(item.content);
  };

  const commitEdit = async (item: UserMemoryRecord) => {
    const ok = await onUpdate(item.id, draftText.trim(), item.version);
    if (ok) setEditingId(null);
  };

  return (
    <div className="space-y-2.5">
      {memories.map((item) => {
        const isEditing = editingId === item.id;
        return (
          <div key={item.id} className="space-y-2 rounded-lg bg-surface-subtle p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5">
                <Badge variant={item.memory_type === "standing_profile" ? "info" : "neutral"}>
                  {item.memory_type === "standing_profile" ? "长期约束 StandingProfile" : "互动经验笔记 ExperienceNote"}
                </Badge>
                <Badge variant="neutral">{CATEGORY_LABELS[item.category]}</Badge>
                {item.status === "proposed" ? <Badge variant="warning">待用户确认</Badge> : null}
                <span className="text-caption1 text-text-muted">
                  来源：{item.author === "user" ? "用户维护" : "智能体提炼"}
                </span>
              </div>
              {item.source_session_id ? (
                <Link
                  href={`/agent?session=${item.source_session_id}`}
                  className="focus-ring inline-flex min-h-11 items-center rounded-lg px-2 text-caption1 font-medium text-accent-strong underline lg:min-h-10"
                >
                  查看来源会话
                </Link>
              ) : null}
            </div>

            {isEditing ? (
              <div className="flex flex-wrap items-center gap-2">
                <Input value={draftText} onChange={(e) => setDraftText(e.target.value)} className="flex-1" />
                <Button type="button" size="sm" disabled={!draftText.trim()} onClick={() => void commitEdit(item)}>
                  保存
                </Button>
                <Button type="button" size="sm" variant="outline" onClick={() => setEditingId(null)}>
                  取消
                </Button>
              </div>
            ) : (
              <p className="text-subheadline text-text-primary">{item.content}</p>
            )}

            <div className="flex flex-wrap items-center gap-2">
              {item.status === "proposed" ? (
                <Button type="button" size="sm" onClick={() => void onConfirm(item.id, item.version)}>
                  确认采纳
                </Button>
              ) : null}
              {!isEditing ? (
                <Button type="button" size="sm" variant="outline" onClick={() => startEdit(item)}>
                  编辑
                </Button>
              ) : null}
              <Button type="button" size="sm" variant="destructive" onClick={() => void onDelete(item.id)}>
                {item.status === "proposed" ? "忽略删除" : "删除"}
              </Button>
            </div>
          </div>
        );
      })}
    </div>
  );
}
