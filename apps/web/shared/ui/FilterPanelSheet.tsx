"use client";

import type { ReactNode } from "react";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@shared/ui/sheet";

interface FilterPanelSheetProps {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly label: string;
  readonly children: ReactNode;
}

export function FilterPanelSheet({ open, onOpenChange, label, children }: FilterPanelSheetProps) {
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="bottom">
        <SheetHeader>
          <SheetTitle>{label}</SheetTitle>
          <SheetDescription className="sr-only">调整筛选条件后列表会立即更新</SheetDescription>
        </SheetHeader>
        <div className="space-y-3 px-4 pb-4">{children}</div>
      </SheetContent>
    </Sheet>
  );
}
