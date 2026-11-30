"use client";

import { useEffect, useRef, useState } from "react";
import { CalendarSearch } from "lucide-react";

/**
 * 「跳到日期」弹出面板，统一 8px 圆角与 >= 40px 触控尺寸。
 */
export function JumpToDate({
  onJump,
  defaultDate = "",
}: {
  readonly onJump: (day: string) => void;
  readonly defaultDate?: string;
}) {
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState(defaultDate);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onPointer = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    window.addEventListener("pointerdown", onPointer);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("pointerdown", onPointer);
      window.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const confirm = () => {
    if (!value) return;
    onJump(value);
    setOpen(false);
  };

  return (
    <div ref={rootRef} className="relative">
      <button
        type="button"
        aria-expanded={open}
        aria-label="跳到日期"
        data-testid="jump-to-date"
        onClick={() => {
          if (!open && !value && defaultDate) setValue(defaultDate);
          setOpen((prev) => !prev);
        }}
        className="tactile focus-ring inline-flex min-h-11 min-w-11 items-center justify-center gap-1 rounded-lg px-2.5 text-caption1 font-medium text-text-secondary hover:bg-surface-overlay hover:text-text-primary lg:min-h-10 lg:min-w-10"
      >
        <CalendarSearch className="size-4" aria-hidden="true" />
        <span className="hidden sm:inline">跳到</span>
      </button>
      {open ? (
        <div className="absolute right-0 top-12 z-20 flex items-center gap-2 rounded-2xl border border-border-default bg-surface-raised p-3 shadow-elevated">
          <input
            type="date"
            autoFocus
            value={value}
            onChange={(event) => setValue(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter") confirm();
            }}
            className="min-h-10 rounded-lg border border-border-default bg-surface-card px-2.5 text-subheadline text-text-primary"
            aria-label="选择日期"
          />
          <button
            type="button"
            onClick={confirm}
            disabled={!value}
            className="tactile focus-ring min-h-10 rounded-lg bg-primary px-3 text-caption1 font-medium text-on-primary disabled:opacity-50"
          >
            前往
          </button>
        </div>
      ) : null}
    </div>
  );
}
