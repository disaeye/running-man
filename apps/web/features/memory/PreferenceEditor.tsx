"use client";

import { useState } from "react";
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
import type { AgentTone, UserPreferencesRecord } from "@features/memory/types";

interface PreferenceEditorProps {
  readonly preferences: UserPreferencesRecord | null;
  readonly onSave: (patch: {
    readonly agent_tone: AgentTone;
    readonly extra_constraints: ReadonlyArray<string>;
    readonly expected_version?: number;
  }) => Promise<void>;
}

export function PreferenceEditor({ preferences, onSave }: PreferenceEditorProps) {
  const [tone, setTone] = useState<AgentTone>(preferences?.agent_tone ?? "analytical");
  const [constraints, setConstraints] = useState<string[]>([...(preferences?.extra_constraints ?? [])]);
  const [draftConstraint, setDraftConstraint] = useState("");
  const [saving, setSaving] = useState(false);

  const addConstraint = () => {
    const clean = draftConstraint.trim();
    if (!clean || constraints.includes(clean)) return;
    setConstraints((prev) => [...prev, clean]);
    setDraftConstraint("");
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      await onSave({
        agent_tone: tone,
        extra_constraints: constraints,
        ...(preferences && preferences.version > 0 ? { expected_version: preferences.version } : {}),
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <PageCard
      title="长期约束与沟通偏好（StandingProfile）"
      subtitle="仅由你本人编辑或显式确认生效，智能体不会未经确认静默覆盖"
      action={<Badge variant="info">用户主权</Badge>}
    >
      <div className="space-y-4">
        <div className="grid gap-2 sm:grid-cols-3 sm:items-center">
          <span className="text-subheadline font-medium text-text-primary">默认表达风格</span>
          <div className="sm:col-span-2">
            <Select value={tone} onValueChange={(v) => setTone(v as AgentTone)}>
              <SelectTrigger>
                <SelectValue placeholder="选择风格" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="analytical">理性数据型（结论 → 证据 → 未知项）</SelectItem>
                <SelectItem value="concise">极简要点型</SelectItem>
                <SelectItem value="encouraging">循序渐进鼓励型</SelectItem>
              </SelectContent>
            </Select>
          </div>
        </div>

        <div className="space-y-2">
          <p className="text-subheadline font-medium text-text-primary">长期明确约束</p>
          <div className="flex gap-2">
            <Input
              placeholder="例如：周二固定力量日不安排间歇跑、左膝外侧曾有不适"
              value={draftConstraint}
              onChange={(e) => setDraftConstraint(e.target.value)}
            />
            <Button type="button" variant="outline" onClick={addConstraint} disabled={!draftConstraint.trim()}>
              添加
            </Button>
          </div>
          {constraints.length > 0 ? (
            <ul className="space-y-1.5">
              {constraints.map((item) => (
                <li
                  key={item}
                  className="flex items-center justify-between gap-2 rounded-lg bg-surface-subtle px-3 py-2 text-caption1 text-text-primary"
                >
                  <span className="min-w-0 flex-1">{item}</span>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    onClick={() => setConstraints((prev) => prev.filter((x) => x !== item))}
                  >
                    移除
                  </Button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-caption1 text-text-muted">暂未配置额外约束</p>
          )}
        </div>

        <Button type="button" disabled={saving} onClick={() => void handleSave()}>
          {saving ? "保存中…" : "保存偏好设置"}
        </Button>
      </div>
    </PageCard>
  );
}
