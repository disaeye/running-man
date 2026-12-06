import type { ReactNode } from "react";
import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { cn } from "@shared/lib/utils";

interface TextLinkProps {
  readonly href: string;
  readonly children: ReactNode;
  readonly arrow?: boolean;
  readonly className?: string;
  readonly testId?: string;
}

/**
 * 全站唯一行内/操作文字链接（使用仪器蓝语义强调色 + >= 40px 可点高度）。
 */
export function TextLink({ href, children, arrow = false, className = "", testId }: TextLinkProps) {
  return (
    <Link
      href={href}
      data-testid={testId}
      className={cn(
        "tactile focus-ring inline-flex min-h-11 min-w-11 items-center gap-1 rounded-lg px-1 text-subheadline font-medium text-accent-strong hover:underline hover:underline-offset-4 lg:min-h-10 lg:min-w-10",
        className,
      )}
    >
      <span>{children}</span>
      {arrow ? <ChevronRight className="size-4 shrink-0" aria-hidden="true" /> : null}
    </Link>
  );
}
