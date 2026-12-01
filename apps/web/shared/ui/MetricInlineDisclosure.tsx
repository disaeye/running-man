"use client";

import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Info, X } from "lucide-react";
import { TERMS, type TermExplanation, type TermKey } from "@shared/config/terms";

interface MetricInlineDisclosureProps {
  readonly label?: string;
  readonly termKey?: TermKey;
  readonly children?: ReactNode;
  readonly explanation?: TermExplanation;
  readonly align?: "left" | "right";
  readonly className?: string;
}

export function MetricInlineDisclosure({
  label,
  termKey,
  children,
  explanation,
  align = "left",
  className = "",
}: MetricInlineDisclosureProps) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLSpanElement>(null);
  const sheetRef = useRef<HTMLDivElement>(null);
  const panelId = useId();

  const term = termKey ? TERMS[termKey] : undefined;
  const resolvedLabel = label ?? term?.label ?? "";
  const resolvedExplanation = explanation ?? term?.explanation;
  const ariaLabel = `${resolvedLabel} 解释`;

  useEffect(() => {
    if (!open) return;
    function handleClickOutside(event: MouseEvent) {
      const target = event.target as Node;
      if (ref.current?.contains(target) || sheetRef.current?.contains(target)) {
        return;
      }
      setOpen(false);
    }
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setOpen(false);
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [open]);

  const content = resolvedExplanation ? <StructuredExplanation exp={resolvedExplanation} /> : children;

  const mobileSheet =
    open && typeof document !== "undefined"
      ? createPortal(
          <div className="sm:hidden">
            <div
              aria-hidden="true"
              onClick={() => setOpen(false)}
              className="fixed inset-0 z-50 bg-black/45 transition-opacity duration-200"
            />
            <div
              ref={sheetRef}
              id={panelId}
              role="dialog"
              aria-modal="true"
              aria-label={ariaLabel}
              className="fixed inset-x-0 bottom-0 z-50 rounded-t-3xl border-t border-border-default bg-surface-raised px-5 pb-[calc(env(safe-area-inset-bottom)+1.25rem)] pt-3 shadow-elevated"
            >
              <span className="mx-auto mb-3 block h-1 w-10 rounded-full bg-border-default" aria-hidden="true" />
              <div className="mb-2.5 flex items-center justify-between gap-2">
                <span className="text-subheadline font-semibold text-text-primary">
                  {resolvedLabel}
                </span>
                <button
                  type="button"
                  aria-label="关闭说明"
                  onClick={() => setOpen(false)}
                  className="focus-ring tactile inline-flex min-h-11 min-w-11 items-center justify-center rounded-lg text-text-secondary hover:bg-surface-overlay hover:text-text-primary"
                >
                  <X className="size-4" aria-hidden="true" />
                </button>
              </div>
              {content}
            </div>
          </div>,
          document.body,
        )
      : null;

  return (
    <span ref={ref} className={`relative inline-flex items-center ${className}`.trim()}>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-controls={panelId}
        aria-label={ariaLabel}
        className="focus-ring -mx-1.5 -my-2 inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-lg text-text-muted transition-colors hover:text-text-primary lg:min-h-10 lg:min-w-10"
      >
        <Info className="size-3.5" aria-hidden="true" />
      </button>
      {mobileSheet}
      {open && (
        <span
          role="region"
          data-popover-reset=""
          aria-label={ariaLabel}
          className={`absolute top-full z-50 mt-1 hidden w-64 max-w-[260px] rounded-lg border border-border-default bg-surface-raised p-3 text-left font-sans font-normal normal-case tracking-normal text-text-primary shadow-elevated sm:block ${
            align === "right" ? "right-0" : "left-0"
          }`}
        >
          {content}
        </span>
      )}
    </span>
  );
}

function StructuredExplanation({ exp }: { readonly exp: TermExplanation }) {
  return (
    <span className="block space-y-2.5">
      <span className="block text-subheadline leading-relaxed text-text-primary">
        {exp.summary}
      </span>

      {exp.reference && (
        <span className="block rounded-lg bg-surface-overlay px-3 py-2">
          <span className="mb-0.5 block text-caption1 font-semibold leading-snug text-text-muted">
            参考区间
          </span>
          <span className="block tabular-nums text-caption1 leading-snug text-text-secondary">
            {exp.reference}
          </span>
        </span>
      )}

      {exp.note && (
        <span className="block text-caption1 leading-snug text-text-muted">
          {exp.note}
        </span>
      )}
    </span>
  );
}
