"use client";

import { InsetBlock } from "@shared/ui/InsetBlock";

export function MemoryEmptyState() {
  return (
    <InsetBlock tone="default">
      <p className="text-subheadline font-medium text-text-primary">尚无长期记忆或互动笔记</p>
      <p className="mt-1 text-caption1 text-text-secondary">
        运动智能体只会保存经确认或核验的长期事实与经验；你可以手动添加，或在后续对话后审核智能体提议的偏好变更。
      </p>
    </InsetBlock>
  );
}
