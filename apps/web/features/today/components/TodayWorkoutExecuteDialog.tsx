"use client";

import { useRef, useState } from "react";
import Link from "next/link";
import { CalendarDays, CheckCircle2, Dumbbell } from "lucide-react";
import { useSWRConfig } from "swr";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@shared/ui/dialog";
import { Badge } from "@shared/ui/Badge";
import { Button } from "@shared/ui/button";
import { Input } from "@shared/ui/input";
import { useToast } from "@shared/ui/Toast";
import { invalidateDataCards } from "@features/data/lib/invalidate-after-sync";
import { strengthLogUrl } from "@shared/config/training-nav";
import { apiErrorMessage, apiFetch } from "@shared/lib/api";
import { useHaptics } from "@shared/lib/use-haptics";
import { cn } from "@shared/lib/utils";
import type { StructuredStepBar } from "../lib/workout-steps";

const STEP_TONE: Record<string, string> = {
  "bg-z1": "bg-fill-recovery/55",
  "bg-z2": "bg-fill-recovery",
  "bg-z3": "bg-chart-load",
  "bg-z4": "bg-fill-warm/85",
  "bg-z5": "bg-fill-warm",
};

interface TodayWorkoutExecuteDialogProps {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly today: string;
  readonly workoutTitle: string;
  readonly summaryText: string;
  readonly reasonText: string;
  readonly defaultDurationMin?: number | null;
  readonly defaultDistanceKm?: number | null;
  readonly eventId?: string | null;
  readonly steps: readonly StructuredStepBar[];
  readonly onLogged?: () => Promise<void>;
}

/**
 * 「今日」首页点击主 CTA「记录今日训练」弹出的原地一键打卡抽屉：
 * 预填今日推荐时长/距离与 RPE，可直接完成打卡并入库；也保留力量工作台与日历调整辅助入口。
 */
export function TodayWorkoutExecuteDialog({
  open,
  onOpenChange,
  today,
  workoutTitle,
  summaryText,
  reasonText,
  defaultDurationMin = 30,
  defaultDistanceKm = null,
  eventId = null,
  steps,
  onLogged,
}: TodayWorkoutExecuteDialogProps) {
  const { tap } = useHaptics();
  const { mutate } = useSWRConfig();
  const { toast } = useToast();
  const submitBtnRef = useRef<HTMLButtonElement>(null);

  const defaultDurationText =
    defaultDurationMin && defaultDurationMin > 0 ? String(Math.round(defaultDurationMin)) : "30";
  const defaultDistanceText =
    defaultDistanceKm && defaultDistanceKm > 0 ? defaultDistanceKm.toFixed(1) : "";
  const [durationDraft, setDurationDraft] = useState<string | null>(null);
  const [distanceDraft, setDistanceDraft] = useState<string | null>(null);
  const [rpe, setRpe] = useState<number>(6);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [wasOpen, setWasOpen] = useState(open);

  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) {
      setDurationDraft(null);
      setDistanceDraft(null);
      setError(null);
    }
  }

  const durationMin = durationDraft ?? defaultDurationText;
  const distanceKm = distanceDraft ?? defaultDistanceText;

  const handleQuickCheckin = async () => {
    const mins = Number(durationMin);
    if (!Number.isFinite(mins) || mins <= 0) {
      setError("请填写大于 0 的训练时长（分钟）");
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await apiFetch("/activities/manual", {
        method: "POST",
        body: JSON.stringify({
          start_time: new Date().toISOString(),
          sport: "run",
          distance_m: distanceKm && Number(distanceKm) > 0 ? Math.round(Number(distanceKm) * 1000) : null,
          duration_s: Math.round(mins * 60),
          rpe,
          name: workoutTitle,
          event_id: eventId ?? null,
        }),
      });
      await invalidateDataCards(mutate);
      if (onLogged) await onLogged();
      tap();
      toast("今日训练打卡成功", "success");
      onOpenChange(false);
    } catch (caught) {
      setError(apiErrorMessage(caught, "提交打卡失败，请稍后重试"));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        mobileSheet
        className="sm:max-w-md"
        onOpenAutoFocus={(e) => {
          e.preventDefault();
          submitBtnRef.current?.focus();
        }}
      >
        <DialogHeader>
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant="current" dot>今日快速打卡</Badge>
            <span className="num text-caption1 text-text-muted">{today}</span>
          </div>
          <DialogTitle className="mt-1 text-title2">{workoutTitle}</DialogTitle>
        </DialogHeader>

        <div className="space-y-3">
          <div className="rounded-xl bg-surface-subtle p-3.5">
            <div className="num text-subheadline font-semibold text-text-primary">{summaryText}</div>
            {reasonText ? (
              <p className="mt-1 text-footnote leading-relaxed text-text-secondary">{reasonText}</p>
            ) : null}
          </div>

          {steps.length > 0 ? (
            <div className="flex h-6 w-full items-end gap-0.5 rounded-lg bg-surface-overlay p-1" aria-hidden="true">
              {steps.map((step) => (
                <div
                  key={step.key}
                  title={step.label}
                  style={{ width: `${step.widthPct}%`, height: `${step.heightPct}%` }}
                  className={cn("rounded-full", STEP_TONE[step.zoneClass] ?? "bg-fill-recovery")}
                />
              ))}
            </div>
          ) : null}

          <div className="grid grid-cols-2 gap-2.5">
            <label className="flex flex-col gap-1 text-caption1 text-text-secondary">
              实际时长（分钟）
              <Input
                type="number"
                inputMode="numeric"
                min={1}
                max={600}
                value={durationMin}
                onChange={(e) => setDurationDraft(e.target.value)}
              />
            </label>
            <label className="flex flex-col gap-1 text-caption1 text-text-secondary">
              实际距离（km）
              <Input
                type="number"
                inputMode="decimal"
                step="0.1"
                min={0}
                placeholder="选填，如 5.0"
                value={distanceKm}
                onChange={(e) => setDistanceDraft(e.target.value)}
              />
            </label>
          </div>

          <div className="flex items-center justify-between gap-2 rounded-xl bg-surface-subtle px-3 py-2">
            <span className="text-caption1 text-text-secondary">体感 RPE</span>
            <div className="flex gap-1 rounded-lg bg-surface-overlay p-1">
              {[5, 6, 7, 8, 9].map((v) => (
                <button
                  key={v}
                  type="button"
                  onClick={() => setRpe(v)}
                  aria-pressed={rpe === v}
                  className={cn(
                    "focus-ring num min-h-11 min-w-10 rounded-lg text-caption1 font-medium transition-colors lg:min-h-9",
                    rpe === v
                      ? "bg-surface-raised font-semibold text-accent-strong shadow-[var(--shadow-card)]"
                      : "text-text-secondary hover:text-text-primary",
                  )}
                >
                  {v}
                </button>
              ))}
            </div>
          </div>

          {error ? <p role="alert" className="text-caption1 text-error">{error}</p> : null}

          <Button
            ref={submitBtnRef}
            type="button"
            size="lg"
            disabled={saving}
            onClick={() => void handleQuickCheckin()}
            className="w-full"
          >
            <CheckCircle2 className="size-4" aria-hidden="true" />
            <span>{saving ? "保存中…" : "确认打卡"}</span>
          </Button>

          <div className="grid grid-cols-2 gap-2 pt-1">
            <Button asChild size="default" variant="outline">
              <Link href={strengthLogUrl(today, null, "/")} onClick={() => onOpenChange(false)}>
                <Dumbbell className="size-4" aria-hidden="true" />
                <span>力量工作台</span>
              </Link>
            </Button>
            <Button asChild size="default" variant="outline">
              <Link href={`/training?date=${encodeURIComponent(today)}`} onClick={() => onOpenChange(false)}>
                <CalendarDays className="size-4" aria-hidden="true" />
                <span>调整本周课表</span>
              </Link>
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
