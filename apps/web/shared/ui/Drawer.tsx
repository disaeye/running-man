"use client";

import type { ReactNode } from "react";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@shared/ui/sheet";
import { cn } from "@shared/lib/utils";

interface DrawerProps {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly title: ReactNode;
  readonly description?: ReactNode;
  readonly side?: "right" | "bottom";
  readonly children: ReactNode;
  readonly footer?: ReactNode;
  readonly className?: string;
}

/**
 * 统一抽屉原语：桌面右侧定宽滑出（440px），移动端底部安全区抽屉。
 */
export function Drawer({
  open,
  onOpenChange,
  title,
  description,
  side = "right",
  children,
  footer,
  className,
}: DrawerProps) {
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side={side}
        className={cn(
          side === "right" ? "w-full sm:max-w-[440px]" : "rounded-t-2xl",
          className,
        )}
      >
        <SheetHeader className="border-b border-border-subtle">
          <SheetTitle className="text-title3 text-text-primary">{title}</SheetTitle>
          {description ? (
            <SheetDescription className="text-caption1 text-text-muted">
              {description}
            </SheetDescription>
          ) : null}
        </SheetHeader>
        <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4">{children}</div>
        {footer ? (
          <div className="border-t border-border-subtle bg-surface-card px-4 py-3">{footer}</div>
        ) : null}
      </SheetContent>
    </Sheet>
  );
}
