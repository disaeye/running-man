import type { HTMLAttributes, ReactNode } from "react";
import { cn } from "@shared/lib/utils";

type InsetBlockTone = "default" | "accent" | "warn";

interface InsetBlockProps extends HTMLAttributes<HTMLDivElement> {
  readonly children: ReactNode;
  readonly tone?: InsetBlockTone;
}

const TONE_STYLES: Record<InsetBlockTone, string> = {
  default: "bg-surface-subtle",
  // Accent is a generic emphasis slot, not permission to paint a static panel
  // with the interactive brand violet. Use the surface role instead.
  accent: "bg-surface-overlay",
  warn: "bg-tint-warm",
};

/**
 * 卡内同心 14px（rounded-xl）温暖色调容器，严禁在卡片内部再嵌套外边框。
 */
export function InsetBlock({
  tone = "default",
  className = "",
  children,
  ...props
}: InsetBlockProps) {
  return (
    <div
      className={cn("min-w-0 rounded-xl px-4 py-3.5", TONE_STYLES[tone], className)}
      {...props}
    >
      {children}
    </div>
  );
}
