"use client";

import type { InputHTMLAttributes } from "react";
import { Calendar } from "lucide-react";
import { cn } from "@/shared/lib/utils";

interface DateInputProps
  extends Omit<InputHTMLAttributes<HTMLInputElement>, "type" | "value" | "onChange"> {
  value: string;
  onChange: (nextValue: string) => void;
  placeholder?: string;
}

function formatChineseDate(isoDate: string): string | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate.trim());
  if (!match) return null;
  const currentYear = String(new Date().getFullYear());
  const year = match[1] ?? "";
  const monthDay = `${Number(match[2])}月${Number(match[3])}日`;
  return year === currentYear ? monthDay : `${year.slice(2)}/${monthDay}`;
}

/** Accessible native date picker displaying localized Chinese date text over an invisible input. */
export function DateInput({
  value,
  onChange,
  placeholder = "选择日期",
  className,
  ...rest
}: DateInputProps) {
  const display = formatChineseDate(value);

  return (
    <div
      className={cn(
        "relative flex min-h-11 items-center justify-between gap-2 rounded-lg border border-border-default bg-surface-card px-3 py-2 text-base transition-colors focus-within:border-accent focus-within:ring-2 focus-within:ring-accent/25 hover:border-accent md:text-subheadline",
        className,
      )}
    >
      <span
        aria-hidden="true"
        className={cn("num truncate", display ? "text-text-primary" : "text-text-muted")}
      >
        {display ?? placeholder}
      </span>
      <Calendar className="size-4 shrink-0 text-text-muted" aria-hidden="true" />
      <input
        {...rest}
        type="date"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
      />
    </div>
  );
}
