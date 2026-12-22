"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { BarChart3, CheckCircle2, Dumbbell, Plus } from "lucide-react";
import { useSWRConfig } from "swr";
import { apiErrorMessage, apiFetch } from "@shared/lib/api";
import { useHaptics } from "@shared/lib/use-haptics";
import { activityDetailUrl, trainingReturnUrl } from "@shared/config/training-nav";
import { athleteToday, useAthleteTimezoneState } from "@shared/lib/training-day";
import { invalidateDataCards } from "@features/data/lib/invalidate-after-sync";
import { Page } from "@shared/ui/PageHeader";
import { PageGrid, GridSpan } from "@shared/ui/PageGrid";
import { Card } from "@shared/ui/Card";
import { Button } from "@shared/ui/button";
import { DialogSkeleton } from "@shared/ui/DialogSkeleton";
import { ExerciseCatalogPanel } from "./ExerciseCatalogPanel";

const ExerciseDetailDialog = dynamic(
  () => import("./ExerciseDetailDialog").then((m) => m.ExerciseDetailDialog),
  { ssr: false, loading: () => <DialogSkeleton /> },
);
const ExercisePickerSheet = dynamic(
  () => import("./ExercisePickerSheet").then((m) => m.ExercisePickerSheet),
  { ssr: false, loading: () => <DialogSkeleton /> },
);
import { StrengthDraftCard } from "./StrengthDraftCard";
import { StrengthTemplateGrid } from "./StrengthTemplateGrid";
import { StrengthTopControls } from "./StrengthTopControls";
import { StrengthSaveDock } from "./StrengthSaveDock";
import {
  clearStrengthDraft,
  loadStrengthDraft,
  saveStrengthDraft,
  type StoredStrengthDraft,
} from "../lib/strength-draft-storage";
import {
  buildSaveSessionPayload,
  catalogToDraftExercise,
  defaultStrengthSet,
  nextStrengthUid,
  sessionDetailToDrafts,
  templateToDrafts,
} from "../lib/strength-session-mapper";
import type {
  CatalogExerciseItem,
  DraftStrengthExercise,
  StrengthSessionDetailDTO,
  StrengthTemplateDTO,
} from "../types";

export function StrengthLoggerWorkspace() {
  const { tap } = useHaptics();
  const router = useRouter();
  const searchParams = useSearchParams();
  const activityIdParam = searchParams.get("activityId");
  const dateParam = searchParams.get("date");
  const returnTo = trainingReturnUrl(searchParams.get("returnTo"));
  const { timezone, resolved } = useAthleteTimezoneState();
  const { mutate } = useSWRConfig();
  const catalogSearchRef = useRef<HTMLInputElement>(null);

  const [selectedDay, setDay] = useState<string | null>(null);
  // The default depends on the browser clock and athlete timezone, not the SSR clock.
  const day = selectedDay ?? (dateParam || (resolved && !activityIdParam ? athleteToday(timezone) : ""));
  const [title, setTitle] = useState("跑者力量训练");
  const [rpe, setRpe] = useState<number>(7);
  const [drafts, setDrafts] = useState<DraftStrengthExercise[]>([]);
  const [pendingRestore, setPendingRestore] = useState<StoredStrengthDraft | null>(null);
  const [templates, setTemplates] = useState<readonly StrengthTemplateDTO[]>([]);
  const [watchMeta, setWatchMeta] = useState<{ durationS: number | null; avgHr: number | null } | null>(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [pickerMounted, setPickerMounted] = useState(false);
  const [inspectId, setInspectId] = useState<number | null>(null);
  const [detailMounted, setDetailMounted] = useState(false);

  if (pickerOpen && !pickerMounted) setPickerMounted(true);
  if (inspectId != null && !detailMounted) setDetailMounted(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [savedId, setSavedId] = useState<string | null>(null);

  useEffect(() => {
    apiFetch<{ templates: StrengthTemplateDTO[] }>("/strength/templates")
      .then((res) => setTemplates(res.templates))
      .catch(() => setTemplates([]));
  }, []);

  useEffect(() => {
    if (!activityIdParam) {
      let active = true;
      void Promise.resolve().then(() => {
        if (!active) return;
        const saved = loadStrengthDraft();
        if (saved) setPendingRestore(saved);
      });
      return () => {
        active = false;
      };
    }
    apiFetch<StrengthSessionDetailDTO>(`/strength/workouts/${encodeURIComponent(activityIdParam)}/session`)
      .then((detail) => {
        setDay(detail.start_time.slice(0, 10));
        setTitle(detail.name || "力量训练");
        if (detail.rpe != null) setRpe(detail.rpe);
        if (detail.source !== "manual") setWatchMeta({ durationS: detail.duration_s, avgHr: detail.avg_hr });
        setDrafts(sessionDetailToDrafts(detail));
      })
      .catch((caught) => setError(apiErrorMessage(caught, "读取力量课详情失败")));
  }, [activityIdParam]);

  useEffect(() => {
    if (!day || activityIdParam || savedId || drafts.length === 0) return;
    saveStrengthDraft({ day, title, rpe, drafts });
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [activityIdParam, savedId, day, title, rpe, drafts]);

  const totals = useMemo(() => {
    let sets = 0;
    let vol = 0;
    for (const ex of drafts) {
      for (const s of ex.sets) {
        if (!s.completed) continue;
        sets += 1;
        vol += (Number(s.weight_kg) || 0) * (Number(s.reps) || 0) * (s.is_per_side ? 2 : 1);
      }
    }
    return { sets, vol: Math.round(vol) };
  }, [drafts]);

  const applyTemplate = (tpl: StrengthTemplateDTO) => {
    setPendingRestore(null);
    setTitle(tpl.title);
    setDrafts(templateToDrafts(tpl));
    setSavedId(null);
  };

  const addExercise = (
    item: Pick<CatalogExerciseItem, "id" | "name_cn" | "name_en" | "equipment" | "runner_chain" | "metric_mode" | "is_unilateral">,
  ) => {
    setPendingRestore(null);
    setDrafts((prev) => [...prev, catalogToDraftExercise(item)]);
    setSavedId(null);
  };

  const handleSave = async () => {
    if (!day || drafts.length === 0) return;
    setSaving(true);
    setError(null);
    const body = buildSaveSessionPayload(day, title, watchMeta?.durationS ?? Math.max(900, totals.sets * 150), rpe, drafts);
    try {
      const endpoint = activityIdParam ? `/strength/workouts/${encodeURIComponent(activityIdParam)}/session` : "/strength/sessions";
      const res = await apiFetch<{ activity_id: string }>(endpoint, { method: activityIdParam ? "PUT" : "POST", body: JSON.stringify(body) });
      setSavedId(res.activity_id);
      clearStrengthDraft();
      setPendingRestore(null);
      await invalidateDataCards(mutate);
      tap();
    } catch (caught) {
      setError(apiErrorMessage(caught, "保存力量训练失败"));
    } finally {
      setSaving(false);
    }
  };

  const saveDisabled = !day || saving || drafts.length === 0;

  return (
    <Page
      title="力量训练工作台"
      back
      onBack={() => {
        if (returnTo) {
          router.push(returnTo);
          return;
        }
        if (activityIdParam && typeof window !== "undefined" && window.history.length > 1) {
          router.back();
          return;
        }
        router.push("/training");
      }}
      right={
        <div className="flex items-center gap-2">
          <Button asChild type="button" variant="outline" size="sm" className="rounded-full">
            <Link href="/analysis?tab=strength">
              <BarChart3 className="size-3.5 text-domain-sleep" aria-hidden="true" />
              <span>力量平衡</span>
            </Link>
          </Button>
          <Button type="button" disabled={saveDisabled} onClick={() => void handleSave()} data-testid="strength-save-button" className="hidden rounded-full lg:inline-flex">
            {saving ? "保存中…" : "保存训练"}
          </Button>
        </div>
      }
    >
      <div className="space-y-4 pb-24 lg:pb-0" data-testid="strength-page">
        <StrengthTopControls
          title={title}
          day={day}
          rpe={rpe}
          isEditingWatch={Boolean(activityIdParam)}
          totals={totals}
          exerciseCount={drafts.length}
          watchMeta={watchMeta}
          pendingRestore={pendingRestore}
          onTitleChange={setTitle}
          onDayChange={setDay}
          onRpeChange={setRpe}
          onRestoreDraft={(saved) => { setDay(saved.day || day); setTitle(saved.title); setRpe(saved.rpe); setDrafts(saved.drafts); setPendingRestore(null); }}
          onDiscardDraft={() => { clearStrengthDraft(); setPendingRestore(null); }}
        />

        {error ? <p role="alert" className="rounded-lg border border-error/40 bg-error/10 p-3 text-caption1 text-error">{error}</p> : null}
        {savedId ? (
          <div role="status" className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-primary/30 bg-primary/10 px-4 py-3 text-subheadline text-accent-strong">
            <span className="flex items-center gap-2 font-medium"><CheckCircle2 className="size-4" aria-hidden="true" />力量训练已保存</span>
            <Link href={activityDetailUrl(savedId, returnTo ?? "/training")} className="font-medium underline underline-offset-4">查看活动详情 →</Link>
          </div>
        ) : null}

        <PageGrid>
          <GridSpan span={7}>
            <div className="space-y-3">
              {drafts.length === 0 ? (
                <StrengthTemplateGrid templates={templates} onSelect={applyTemplate} />
              ) : (
                <div className="space-y-3">
                  {drafts.map((item) => (
                    <StrengthDraftCard
                      key={item.localId}
                      item={item}
                      onInspect={(id) => setInspectId(id)}
                      onRemoveExercise={() => setDrafts((prev) => prev.filter((d) => d.localId !== item.localId))}
                      onAddSet={() => setDrafts((prev) => prev.map((d) => d.localId === item.localId ? { ...d, sets: [...d.sets, { ...(d.sets[d.sets.length - 1] ?? defaultStrengthSet(d.metric_mode, d.is_unilateral)), localId: nextStrengthUid("set") }] } : d))}
                      onRemoveSet={(sid) => setDrafts((prev) => prev.map((d) => d.localId === item.localId ? { ...d, sets: d.sets.filter((s) => s.localId !== sid) } : d))}
                      onUpdateSet={(sid, patch) => setDrafts((prev) => prev.map((d) => d.localId === item.localId ? { ...d, sets: d.sets.map((s) => s.localId === sid ? { ...s, ...patch } : s) } : d))}
                    />
                  ))}
                </div>
              )}
              <Button type="button" variant="secondary" className="w-full" onClick={() => setPickerOpen(true)} data-testid="add-exercise-button">
                <Plus className="size-4" aria-hidden="true" /><Dumbbell className="size-4" aria-hidden="true" />从动作库添加动作
              </Button>
            </div>
          </GridSpan>
          <GridSpan span={5} className="hidden lg:flex">
            <Card className="w-full gap-3">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-subheadline font-semibold text-text-primary">动作检索库</h2>
              </div>
              <ExerciseCatalogPanel enabled searchTestId="desktop-exercise-search" itemTestIdPrefix="desktop-exercise" searchInputRef={catalogSearchRef} onSelectExercise={addExercise} onInspectExercise={(id) => setInspectId(id)} viewportHeight={440} />
            </Card>
          </GridSpan>
        </PageGrid>
        {pickerMounted ? (
          <ExercisePickerSheet open={pickerOpen} onOpenChange={setPickerOpen} onSelectExercise={addExercise} onInspectExercise={(id) => setInspectId(id)} />
        ) : null}
        {detailMounted ? (
          <ExerciseDetailDialog exerciseId={inspectId} onClose={() => setInspectId(null)} onAddExercise={(detail) => addExercise(detail)} />
        ) : null}
      </div>
      <StrengthSaveDock exerciseCount={drafts.length} setsCount={totals.sets} volumeKg={totals.vol} disabled={saveDisabled} saving={saving} onSave={() => void handleSave()} />
    </Page>
  );
}
