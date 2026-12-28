"use client";

import { useState } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@shared/ui/dialog";
import { Button } from "@shared/ui/button";
import { Input } from "@shared/ui/input";
import { DateInput } from "@shared/ui/DateInput";
import { apiErrorMessage } from "@shared/lib/api";
import { useToast } from "@shared/ui/Toast";
import {
  DISTANCE_CATEGORY_LABELS,
  type DistanceCategory,
} from "@shared/types/marathons";
import { createPassportStamp } from "../hooks/useMarathons";
import { MarathonPicker, type MarathonSelection } from "./MarathonPicker";

interface Props {
  open: boolean;
  onClose: () => void;
  onSaved: () => Promise<void> | void;
}

const CATEGORIES: readonly DistanceCategory[] = ["marathon", "half", "10k", "5k"];

export function StampFormDialog({ open, onClose, onSaved }: Props) {
  const { toast } = useToast();
  const [eventName, setEventName] = useState("");
  const [eventKey, setEventKey] = useState<string | null>(null);
  const [editionId, setEditionId] = useState<string | null>(null);
  const [distance, setDistance] = useState<DistanceCategory>("marathon");
  const [raceDate, setRaceDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [a1Certified, setA1Certified] = useState(false);
  const [hours, setHours] = useState("");
  const [mins, setMins] = useState("");
  const [secs, setSecs] = useState("");
  const [bibNumber, setBibNumber] = useState("");
  const [notes, setNotes] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSelectMarathon = ({ event, edition, distance: dist }: MarathonSelection) => {
    setEventKey(event.event_key);
    setEditionId(edition?.edition_id ?? null);
    setEventName(edition ? `${edition.year} ${event.name_zh}` : event.name_zh);
    setDistance(dist);
    if (edition?.race_date) setRaceDate(edition.race_date);
    setA1Certified(event.certifications.includes("CAA_A1"));
    setError(null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const totalSeconds = (Number(hours) || 0) * 3600 + (Number(mins) || 0) * 60 + (Number(secs) || 0);
    if (!eventName.trim()) {
      setError("请输入或选择赛事名称");
      return;
    }
    if (totalSeconds <= 0) {
      setError("请填写有效的净成绩用时");
      return;
    }
    if (!raceDate) {
      setError("请选择比赛日期");
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      await createPassportStamp({
        event_name: eventName.trim(),
        distance_category: distance,
        time_s: totalSeconds,
        race_date: raceDate,
        a1_certified: a1Certified,
        marathon_event_key: eventKey,
        marathon_edition_id: editionId,
        bib_number: bibNumber.trim() || null,
        notes: notes.trim() || null,
      });
      toast("已盖章录入马拉松护照", "success");
      await onSaved();
      onClose();
    } catch (caught) {
      setError(apiErrorMessage(caught));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(next) => { if (!next && !submitting) onClose(); }}>
      <DialogContent className="sm:max-w-xl" mobileSheet>
        <DialogHeader>
          <DialogTitle>护照盖章 · 录入完赛记录</DialogTitle>
        </DialogHeader>
        <form onSubmit={handleSubmit} className="flex flex-col gap-4">
          <MarathonPicker
            selectedEventKey={eventKey}
            onSelect={handleSelectMarathon}
            onClear={() => {
              setEventKey(null);
              setEditionId(null);
            }}
            compact
          />

          <label className="flex flex-col gap-1">
            <span className="text-subheadline font-medium text-text-secondary">赛事名称</span>
            <Input
              value={eventName}
              onChange={(e) => setEventName(e.target.value)}
              placeholder="例如：2026 上海马拉松"
            />
          </label>

          <div>
            <span className="text-subheadline font-medium text-text-secondary">比赛项目</span>
            <div className="mt-2 grid grid-cols-4 gap-2">
              {CATEGORIES.map((cat) => (
                <button
                  key={cat}
                  type="button"
                  aria-pressed={distance === cat}
                  onClick={() => setDistance(cat)}
                  className={`min-h-11 rounded-xl border text-caption1 font-medium ${
                    distance === cat
                      ? "border-accent bg-accent/15 text-accent-strong"
                      : "border-border-default text-text-secondary"
                  }`}
                >
                  {DISTANCE_CATEGORY_LABELS[cat]}
                </button>
              ))}
            </div>
          </div>

          <div>
            <span className="text-subheadline font-medium text-text-secondary">净成绩用时</span>
            <div className="mt-2 grid grid-cols-3 gap-2">
              <Input type="number" min={0} max={24} placeholder="小时" value={hours} onChange={(e) => setHours(e.target.value)} />
              <Input type="number" min={0} max={59} placeholder="分钟" value={mins} onChange={(e) => setMins(e.target.value)} />
              <Input type="number" min={0} max={59} placeholder="秒" value={secs} onChange={(e) => setSecs(e.target.value)} />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <label className="flex flex-col gap-1">
              <span className="text-subheadline font-medium text-text-secondary">比赛日期</span>
              <DateInput aria-label="比赛日期" value={raceDate} onChange={(v) => setRaceDate(v)} />
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-subheadline font-medium text-text-secondary">号码布（可选）</span>
              <Input value={bibNumber} onChange={(e) => setBibNumber(e.target.value)} placeholder="例如 A1024" />
            </label>
          </div>

          <label className="flex items-center gap-2.5 rounded-xl border border-border-default px-3 py-2.5">
            <input
              type="checkbox"
              checked={a1Certified}
              onChange={(e) => setA1Certified(e.target.checked)}
              className="size-4"
            />
            <span className="text-caption1 text-text-secondary">中国田协 A1 类认证赛事</span>
          </label>

          <label className="flex flex-col gap-1">
            <span className="text-subheadline font-medium text-text-secondary">完赛备注（可选）</span>
            <Input value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="天气、体感或配速策略…" />
          </label>

          {error ? <p role="alert" className="text-caption1 text-error">{error}</p> : null}

          <div className="flex items-center justify-end gap-2 pt-2">
            <Button type="button" variant="ghost" onClick={onClose} disabled={submitting}>取消</Button>
            <Button type="submit" disabled={submitting}>
              {submitting ? "保存中…" : "确认盖章"}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
