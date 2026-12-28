"use client";

import Link from "next/link";
import { Award, BarChart3, CalendarDays, ChevronRight, MessageCircle } from "lucide-react";
import { Card } from "@shared/ui/Card";

const CAPABILITIES = [
  {
    href: "/training",
    title: "训练 · 课表与力量",
    summary: "周历/月历排课、跑步记录与跑者专项力量训练",
    Icon: CalendarDays,
  },
  {
    href: "/analysis",
    title: "趋势 · 跑力与负荷",
    summary: "VDOT 跑力演进、五区配速标尺与 PMC 疲劳监控",
    Icon: BarChart3,
  },
  {
    href: "/passport",
    title: "护照 · 赛事与 PB",
    summary: "关联 66 场国内外赛事，沉淀 5K 至全马完赛印章",
    Icon: Award,
  },
  {
    href: "/agent",
    title: "教练 · 问答与微调",
    summary: "结合体能数据解答配速、恢复疑问并生成换课建议",
    Icon: MessageCircle,
  },
] as const;

export function HomeCapabilityMapCard() {
  return (
    <Card padding="lg" data-testid="home-capability-map" className="space-y-3">
      <div>
        <h2 className="text-headline font-semibold text-text-primary">功能导览</h2>
        <p className="mt-0.5 text-caption1 text-text-muted">
          每个页面只负责一件事，随时按需切换
        </p>
      </div>

      <div className="divide-y divide-border-subtle border-t border-border-subtle">
        {CAPABILITIES.map(({ href, title, summary, Icon }) => (
          <Link
            key={href}
            href={href}
            className="focus-ring tactile -mx-2 flex items-center gap-3 rounded-xl px-2 py-3 transition-colors hover:bg-surface-subtle"
          >
            <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-surface-overlay text-accent-strong">
              <Icon className="size-4" aria-hidden="true" />
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-subheadline font-medium text-text-primary">{title}</p>
              <p className="mt-0.5 truncate text-caption1 text-text-muted">{summary}</p>
            </div>
            <ChevronRight className="size-4 shrink-0 text-text-muted" aria-hidden="true" />
          </Link>
        ))}
      </div>
    </Card>
  );
}
