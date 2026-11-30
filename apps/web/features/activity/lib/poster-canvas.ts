import { getChartColors } from "@shared/lib/chart-tokens";
import { formatDuration, formatPaceFromSeconds } from "@shared/lib/format";
import { NO_VALUE } from "@shared/lib/use-data-state";
import { normalizeGpsTrack } from "@features/activity/lib/gps-track";
import { projectGpsTrack } from "@features/activity/lib/gps-projection";
import type { ActivityDetail, StreamMap } from "@shared/types/activity";

export type PosterAspect = "9:16" | "3:4";
export type PosterTheme = "dark" | "light" | "transparent";

export interface PosterOptions {
  readonly aspect: PosterAspect;
  readonly theme: PosterTheme;
  readonly privacyTrim: boolean;
  readonly activity: ActivityDetail;
  readonly streams: StreamMap | null;
  readonly paceSec: number | null;
  readonly elevationGain: number | null;
}

function posterPalette(theme: PosterTheme) {
  const c = getChartColors();
  if (theme === "transparent") {
    return {
      bg: null,
      cardBg: "rgba(11, 11, 15, 0.42)",
      text: "rgb(245, 246, 250)",
      muted: "rgba(245, 246, 250, 0.78)",
      accent: c.accent || "rgb(14, 165, 233)",
      border: "rgba(255, 255, 255, 0.24)",
      trackShadow: "rgba(14, 165, 233, 0.45)",
    };
  }
  if (theme === "dark") {
    return {
      bg: ["rgb(11, 11, 15)", "rgb(20, 24, 38)"] as const,
      cardBg: "rgba(255, 255, 255, 0.06)",
      text: "rgb(245, 246, 250)",
      muted: "rgb(161, 168, 184)",
      accent: c.accent || "rgb(56, 189, 248)",
      border: "rgba(255, 255, 255, 0.14)",
      trackShadow: "rgba(56, 189, 248, 0.4)",
    };
  }
  return {
    bg: [c.surfaceBase || "rgb(245, 246, 250)", c.surfaceCard || "rgb(255, 255, 255)"] as const,
    cardBg: c.surfaceRaised || "rgb(255, 255, 255)",
    text: c.textPrimary || "rgb(15, 23, 42)",
    muted: c.textMuted || "rgb(100, 116, 139)",
    accent: c.accent || "rgb(2, 132, 199)",
    border: c.borderDefault || "rgb(226, 232, 240)",
    trackShadow: "rgba(2, 132, 199, 0.22)",
  };
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
}

/** 生成 9:16 或 3:4 微信跑步战报海报 PNG DataURL，全程从 CSS Token 读色。 */
export function renderActivityPoster(opts: PosterOptions): string {
  const width = 1080;
  const height = opts.aspect === "9:16" ? 1920 : 1440;
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) return "";

  const pal = posterPalette(opts.theme);
  ctx.clearRect(0, 0, width, height);

  if (pal.bg) {
    const grad = ctx.createLinearGradient(0, 0, width, height);
    grad.addColorStop(0, pal.bg[0]);
    grad.addColorStop(1, pal.bg[1]);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, width, height);
  }

  const pad = 76;
  ctx.fillStyle = pal.muted;
  ctx.font = "600 28px sans-serif";
  ctx.fillText("RUNNING MAN · 训练战报", pad, 108);

  ctx.fillStyle = pal.text;
  ctx.font = "700 54px sans-serif";
  const title = (opts.activity.name?.trim() || "跑步训练").slice(0, 18);
  ctx.fillText(title, pad, 184);

  ctx.fillStyle = pal.muted;
  ctx.font = "500 30px sans-serif";
  ctx.fillText(opts.activity.start_time.slice(0, 10), pad, 234);

  // GPS Track section
  const rawPoints = opts.streams ? normalizeGpsTrack(opts.streams).points : [];
  const trimCount = opts.privacyTrim && rawPoints.length >= 20 ? Math.floor(rawPoints.length * 0.12) : 0;
  const displayPoints = trimCount > 0 ? rawPoints.slice(trimCount, rawPoints.length - trimCount) : rawPoints;
  const trackTop = 290;
  const trackHeight = opts.aspect === "9:16" ? 760 : 480;

  if (displayPoints.length >= 2) {
    const projected = projectGpsTrack(displayPoints, {
      width: width - pad * 2,
      height: trackHeight,
      pad: 48,
    });
    if (projected.points.length >= 2) {
      ctx.save();
      ctx.translate(pad, trackTop);
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      ctx.shadowColor = pal.trackShadow;
      ctx.shadowBlur = 18;
      ctx.strokeStyle = pal.accent;
      ctx.lineWidth = 10;
      ctx.beginPath();
      projected.points.forEach((pt, idx) => {
        if (idx === 0) ctx.moveTo(pt.x, pt.y);
        else ctx.lineTo(pt.x, pt.y);
      });
      ctx.stroke();

      if (!opts.privacyTrim && projected.start && projected.finish) {
        ctx.shadowBlur = 0;
        ctx.fillStyle = pal.accent;
        ctx.beginPath();
        ctx.arc(projected.start.x, projected.start.y, 11, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = pal.text;
        ctx.beginPath();
        ctx.arc(projected.finish.x, projected.finish.y, 11, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }
  } else {
    ctx.strokeStyle = pal.border;
    ctx.lineWidth = 2;
    roundRect(ctx, pad, trackTop, width - pad * 2, trackHeight, 28);
    ctx.stroke();
    ctx.fillStyle = pal.muted;
    ctx.font = "500 32px sans-serif";
    ctx.fillText("室内 / 无 GPS 轨迹记录", pad + 48, trackTop + trackHeight / 2);
  }

  // Distance Headline + 4 KPI Grid
  const statsY = trackTop + trackHeight + 80;
  const distKm = opts.activity.distance_m != null ? (opts.activity.distance_m / 1000).toFixed(2) : NO_VALUE;
  ctx.fillStyle = pal.muted;
  ctx.font = "500 30px sans-serif";
  ctx.fillText("总距离", pad, statsY);

  ctx.fillStyle = pal.text;
  ctx.font = "700 132px monospace";
  ctx.fillText(distKm, pad, statsY + 128);
  const numWidth = ctx.measureText(distKm).width;
  ctx.fillStyle = pal.muted;
  ctx.font = "600 44px sans-serif";
  ctx.fillText("km", pad + numWidth + 18, statsY + 124);

  const cards = [
    { label: "平均配速", val: opts.paceSec != null ? formatPaceFromSeconds(opts.paceSec) : NO_VALUE },
    { label: "用时", val: opts.activity.duration_s != null ? formatDuration(opts.activity.duration_s) : NO_VALUE },
    { label: "平均心率", val: opts.activity.avg_hr != null ? `${Math.round(opts.activity.avg_hr)} bpm` : NO_VALUE },
    {
      label: opts.elevationGain != null ? "累计爬升" : "训练负荷",
      val:
        opts.elevationGain != null
          ? `${Math.round(opts.elevationGain)} m`
          : opts.activity.tss != null
            ? `${Math.round(opts.activity.tss)} TSS`
            : NO_VALUE,
    },
  ];

  const gridTop = statsY + 188;
  const colW = (width - pad * 2 - 28) / 2;
  const cardH = 176;
  cards.forEach((item, i) => {
    const col = i % 2;
    const row = Math.floor(i / 2);
    const cx = pad + col * (colW + 28);
    const cy = gridTop + row * (cardH + 24);
    ctx.fillStyle = pal.cardBg;
    roundRect(ctx, cx, cy, colW, cardH, 24);
    ctx.fill();
    ctx.strokeStyle = pal.border;
    ctx.lineWidth = 2;
    ctx.stroke();

    ctx.fillStyle = pal.muted;
    ctx.font = "500 28px sans-serif";
    ctx.fillText(item.label, cx + 32, cy + 56);

    ctx.fillStyle = pal.text;
    ctx.font = "700 48px monospace";
    ctx.fillText(item.val, cx + 32, cy + 124);
  });

  if (opts.privacyTrim) {
    ctx.fillStyle = pal.muted;
    ctx.font = "500 24px sans-serif";
    ctx.fillText("已开启起终点隐私隐藏", pad, height - 64);
  }

  return canvas.toDataURL("image/png");
}
