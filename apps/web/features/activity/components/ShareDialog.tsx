"use client";

import { useMemo, useState } from "react";
import Image from "next/image";
import { Download, Link2, Share2 } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@shared/ui/dialog";
import { Button } from "@shared/ui/button";
import { SegmentedTabs } from "@shared/ui/SegmentedTabs";
import { apiFetch } from "@shared/lib/api";
import { useToast } from "@shared/ui/Toast";
import { useActivityDetail } from "@features/activity/hooks/useActivityDetail";
import { useActivityStreams } from "@features/activity/hooks/useActivityStreams";
import { groupStreams } from "@shared/types/activity";
import {
  renderActivityPoster,
  type PosterAspect,
  type PosterTheme,
} from "@features/activity/lib/poster-canvas";

interface Props {
  activityId: string;
  open: boolean;
  onClose: () => void;
}

export function ShareDialog({ activityId, open, onClose }: Props) {
  const { toast } = useToast();
  const [prevActivityId, setPrevActivityId] = useState(activityId);
  const [tab, setTab] = useState<"poster" | "link">("poster");
  const [aspect, setAspect] = useState<PosterAspect>("9:16");
  const [theme, setTheme] = useState<PosterTheme>("dark");
  const [privacyTrim, setPrivacyTrim] = useState(true);

  const [shareUrl, setShareUrl] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [confirmRevoke, setConfirmRevoke] = useState(false);

  if (prevActivityId !== activityId) {
    setPrevActivityId(activityId);
    setShareUrl(null);
    setConfirmRevoke(false);
  }

  const activityQuery = useActivityDetail(open ? activityId : undefined);
  const streamsQuery = useActivityStreams(open ? activityId : undefined);
  const activity = activityQuery.data;

  const posterUrl = useMemo(() => {
    if (!open || tab !== "poster" || !activity || typeof document === "undefined") return null;
    const paceSec =
      activity.avg_speed != null && activity.avg_speed > 0
        ? 1000 / activity.avg_speed
        : null;
    const url = renderActivityPoster({
      aspect,
      theme,
      privacyTrim,
      activity,
      streams: streamsQuery.data.length > 0 ? groupStreams(streamsQuery.data) : null,
      paceSec,
      elevationGain: activity.elevation_gain_m ?? null,
    });
    return url || null;
  }, [open, tab, aspect, theme, privacyTrim, activity, streamsQuery.data]);

  const handleDownloadPoster = () => {
    if (!posterUrl || !activity) return;
    const link = document.createElement("a");
    link.href = posterUrl;
    link.download = `running-man-${activity.start_time.slice(0, 10)}.png`;
    link.click();
    toast("战报海报已保存，可直接发送微信好友或朋友圈", "success");
  };

  const handleShare = async () => {
    setLoading(true);
    try {
      const result = await apiFetch<{ token: string; url: string }>(
        `/activities/${activityId}/share`,
        { method: "POST" },
      );
      setShareUrl(result.url);
      setConfirmRevoke(false);
      toast("分享链接已创建", "success");
    } catch {
      toast("创建分享链接失败", "error");
    } finally {
      setLoading(false);
    }
  };

  const handleRevoke = async () => {
    setLoading(true);
    try {
      await apiFetch(`/activities/${activityId}/share`, { method: "DELETE" });
      setShareUrl(null);
      setConfirmRevoke(false);
      toast("已取消分享", "success");
    } catch {
      toast("取消分享失败", "error");
    } finally {
      setLoading(false);
    }
  };

  const handleCopy = async () => {
    if (!shareUrl) return;
    try {
      await navigator.clipboard.writeText(shareUrl);
      toast("已复制分享链接", "success");
    } catch {
      toast("无法自动复制，请手动选择链接复制", "error");
    }
  };

  return (
    <Dialog open={open} onOpenChange={(nextOpen) => { if (!nextOpen) onClose(); }}>
      <DialogContent className="sm:max-w-md" mobileSheet>
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Share2 className="size-4 text-accent-strong" aria-hidden="true" />
            分享活动战报
          </DialogTitle>
        </DialogHeader>

        <SegmentedTabs
          fullWidth
          ariaLabel="分享方式"
          options={[
            { value: "poster", label: "战报海报" },
            { value: "link", label: "公开链接" },
          ]}
          value={tab}
          onChange={setTab}
        />

        {tab === "poster" ? (
          <div className="flex flex-col gap-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex gap-1.5">
                {(["9:16", "3:4"] as const).map((ratio) => (
                  <button
                    key={ratio}
                    type="button"
                    onClick={() => setAspect(ratio)}
                    className={`focus-ring min-h-10 rounded-lg border px-2.5 text-caption1 font-medium ${
                      aspect === ratio
                        ? "border-accent bg-accent/15 text-accent-strong"
                        : "border-border-default bg-surface-overlay text-text-secondary"
                    }`}
                  >
                    {ratio}
                  </button>
                ))}
              </div>
              <div className="flex gap-1.5">
                {([
                  { id: "dark", label: "夜跑黑" },
                  { id: "light", label: "纯白纸" },
                  { id: "transparent", label: "透明贴纸" },
                ] as const).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setTheme(opt.id)}
                    className={`focus-ring min-h-10 rounded-lg border px-2.5 text-caption1 font-medium ${
                      theme === opt.id
                        ? "border-accent bg-accent/15 text-accent-strong"
                        : "border-border-default bg-surface-overlay text-text-secondary"
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            <label className="flex min-h-11 cursor-pointer items-center gap-2.5 rounded-xl bg-surface-overlay px-3 py-2 text-caption1 text-text-secondary">
              <input
                type="checkbox"
                checked={privacyTrim}
                onChange={(e) => setPrivacyTrim(e.target.checked)}
                className="size-4"
              />
              <span>隐藏起终点隐私（首尾各裁去 12% 轨迹点）</span>
            </label>

            <div className="flex max-h-72 justify-center overflow-hidden rounded-xl border border-border-default bg-surface-subtle p-2">
              {posterUrl ? (
                <Image
                  unoptimized
                  src={posterUrl}
                  alt="训练战报海报预览"
                  width={270}
                  height={480}
                  className="max-h-68 w-auto rounded-lg object-contain"
                />
              ) : (
                <p className="py-12 text-caption1 text-text-muted">正在绘制战报…</p>
              )}
            </div>

            <Button type="button" onClick={handleDownloadPoster} disabled={!posterUrl} className="w-full">
              <Download className="size-4" aria-hidden="true" />
              保存战报图片
            </Button>
          </div>
        ) : (
          <div className="flex flex-col gap-3">
            <p className="rounded-xl bg-surface-overlay p-3 text-caption1 leading-relaxed text-text-secondary">
              公开范围：仅展示活动名称、日期、距离、时长、平均配速、平均心率与爬升；不包含 GPS 原始坐标及起止位置隐私。
            </p>
            {!shareUrl ? (
              <Button onClick={() => void handleShare()} disabled={loading}>
                <Link2 className="size-4" aria-hidden="true" />
                {loading ? "创建中…" : "创建分享链接"}
              </Button>
            ) : (
              <>
                <div className="flex items-center gap-2 rounded-md border border-border-subtle bg-surface-base px-3 py-2">
                  <input
                    readOnly
                    aria-label="分享链接"
                    value={shareUrl}
                    className="min-w-0 flex-1 bg-transparent text-caption1 text-text-primary outline-none"
                  />
                  <Button variant="ghost" className="min-h-11 shrink-0 text-caption1" onClick={handleCopy}>
                    复制
                  </Button>
                </div>
                {confirmRevoke ? (
                  <div className="flex items-center justify-between gap-2 rounded-lg border border-error/30 bg-error/5 px-3 py-2 text-caption1">
                    <span className="text-error">撤销后原链接将立即失效</span>
                    <div className="flex gap-1">
                      <Button variant="ghost" size="sm" onClick={() => setConfirmRevoke(false)} disabled={loading}>
                        保留
                      </Button>
                      <Button variant="destructive" size="sm" onClick={() => void handleRevoke()} disabled={loading}>
                        确认撤销
                      </Button>
                    </div>
                  </div>
                ) : (
                  <Button variant="ghost" className="text-error" onClick={() => setConfirmRevoke(true)}>
                    取消分享
                  </Button>
                )}
              </>
            )}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
