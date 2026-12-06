"use client";

import { useState, type ReactNode } from "react";
import dynamic from "next/dynamic";
import { SlidersHorizontal } from "lucide-react";
import { Button } from "@shared/ui/button";
import { DialogSkeleton } from "@shared/ui/DialogSkeleton";
import { cn } from "@shared/lib/utils";

const FilterPanelSheet = dynamic(
  () => import("./FilterPanelSheet").then((m) => m.FilterPanelSheet),
  { ssr: false, loading: () => <DialogSkeleton /> },
);

interface FilterPanelProps {
  /** What the panel filters, e.g. "运动类型与数据". */
  readonly label: string;
  /** How many filters are active, shown on the trigger so a hidden filter is never invisible. */
  readonly activeCount?: number;
  readonly children?: ReactNode;
  readonly renderContent?: () => ReactNode;
  readonly className?: string;
  readonly testId?: string;
}

/**
 * Secondary controls behind one entry point.
 *
 * Renders only the trigger pill on initial paint and loads the Sheet primitive
 * and its filter body on first open so neither enters first-screen chunks.
 */
export function FilterPanel({
  label,
  activeCount = 0,
  children,
  renderContent,
  className = "",
  testId,
}: FilterPanelProps) {
  const [open, setOpen] = useState(false);
  const [mounted, setMounted] = useState(false);

  const handleOpen = () => {
    setMounted(true);
    setOpen(true);
  };

  return (
    <>
      <Button
        type="button"
        size="sm"
        variant="secondary"
        onClick={handleOpen}
        aria-haspopup="dialog"
        aria-expanded={open}
        className={cn("rounded-full", className)}
        data-testid={testId}
      >
        <SlidersHorizontal className="size-3.5" aria-hidden="true" />
        {label}
        {activeCount > 0 ? (
          <span className="num ml-0.5 rounded-full bg-primary px-1.5 text-caption2 text-on-primary">
            {activeCount}
          </span>
        ) : null}
      </Button>
      {mounted ? (
        <FilterPanelSheet open={open} onOpenChange={setOpen} label={label}>
          {renderContent ? renderContent() : children}
        </FilterPanelSheet>
      ) : null}
    </>
  );
}
