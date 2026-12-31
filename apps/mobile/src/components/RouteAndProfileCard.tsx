import type { ActivityWeather, RunProfileSummary } from "../core/types";
import React, { useEffect, useMemo, useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { Activity, Map } from "lucide-react-native";
import { useTheme } from "../theme/ThemeProvider";
import { TYPO } from "../theme/tokens";
import { Card } from "./Card";
import { formatPaceSeconds } from "../core/format";
import { SparkChart } from "./SparkChart";
import { SegmentedControl } from "./motion/SegmentedControl";
import { fetchWithCache } from "../services/api-client";
import { decodePolyline } from "../core/polyline";
import { RouteMapView } from "./RouteMapView";

interface StreamPoint {
  readonly sample_time: string;
  readonly metric_type: string;
  readonly value: number;
  readonly alt?: number | null;
  readonly lat?: number | null;
  readonly lon?: number | null;
}

interface ClassificationResponse {
  readonly session_classification?: {
    readonly display_name?: string | null;
    readonly display_line?: string | null;
    readonly primary_stimulus?: string | null;
    readonly pacing_pattern?: string | null;
    readonly confidence?: string | null;
  } | null;
  readonly quality?: {
    readonly grade?: string | null;
    readonly summary?: string | null;
  } | null;
}

type ChannelKey = "hr" | "pace" | "alt" | "cadence";
type MapColorMode = "route" | "pace" | "hr";

function downsample<T>(values: readonly T[], maxPoints = 36): T[] {
  if (values.length <= maxPoints) return [...values];
  const step = (values.length - 1) / (maxPoints - 1);
  const out: T[] = [];
  for (let i = 0; i < maxPoints; i++) {
    out.push(values[Math.round(i * step)]!);
  }
  return out;
}

function isValidCoord(lat: unknown, lon: unknown): lat is number {
  return (
    typeof lat === "number" &&
    typeof lon === "number" &&
    Number.isFinite(lat) &&
    Number.isFinite(lon) &&
    Math.abs(lat) <= 90 &&
    Math.abs(lon) <= 180 &&
    (Math.abs(lat) > 0.0001 || Math.abs(lon) > 0.0001)
  );
}

function extractStreamRoute(rows: readonly StreamPoint[]): [number, number][] {
  const directPts: [number, number][] = [];
  const latByTime = new globalThis.Map<string, number>();
  const lonByTime = new globalThis.Map<string, number>();

  for (const p of rows) {
    if (isValidCoord(p.lat, p.lon)) {
      const prev = directPts[directPts.length - 1];
      if (!prev || Math.abs(prev[0] - p.lat) > 1e-6 || Math.abs(prev[1] - (p.lon as number)) > 1e-6) {
        directPts.push([p.lat, p.lon as number]);
      }
    }
    const mt = (p.metric_type || "").toLowerCase();
    if (mt === "latitude" || mt === "lat") {
      if (typeof p.value === "number" && Number.isFinite(p.value)) latByTime.set(p.sample_time, p.value);
    } else if (mt === "longitude" || mt === "lon" || mt === "lng") {
      if (typeof p.value === "number" && Number.isFinite(p.value)) lonByTime.set(p.sample_time, p.value);
    }
  }

  if (directPts.length >= 2) return downsample(directPts, 160);

  const pairedPts: [number, number][] = [];
  for (const [ts, lat] of latByTime.entries()) {
    const lon = lonByTime.get(ts);
    if (isValidCoord(lat, lon)) {
      pairedPts.push([lat, lon as number]);
    }
  }
  return pairedPts.length >= 2 ? downsample(pairedPts, 160) : [];
}

function buildSegmentColors(
  values: readonly number[],
  segCount: number,
  palette: readonly [string, string, string, string, string],
  invert: boolean,
): string[] {
  if (values.length < 2 || segCount <= 0) return [];
  const minVal = Math.min(...values);
  const maxVal = Math.max(...values);
  const span = Math.max(1e-3, maxVal - minVal);
  const out: string[] = [];
  for (let i = 0; i < segCount; i++) {
    const idx = Math.min(values.length - 1, Math.round((i / Math.max(1, segCount - 1)) * (values.length - 1)));
    const rawRatio = (values[idx]! - minVal) / span;
    const intensity = invert ? 1 - rawRatio : rawRatio;
    const bucket = Math.min(4, Math.max(0, Math.floor(intensity * 5)));
    out.push(palette[bucket]!);
  }
  return out;
}

const STIMULUS_ZH: Record<string, string> = {
  aerobic_base: "有氧基础",
  aerobic_endurance: "有氧耐力",
  lactate_threshold: "乳酸阈值",
  vo2max: "最大摄氧",
  speed_economy: "速度与跑姿经济性",
  neuromuscular: "神经肌肉爆发",
  pacing_skill: "配速控制",
  race_specific: "比赛专项",
  recovery: "主动恢复",
};

const PACING_ZH: Record<string, string> = {
  steady: "匀速稳态",
  progressive: "渐加速",
  negative_split: "后程加速",
  variable: "变速起伏",
  intermittent: "间歇分段",
  mixed: "混合节奏",
};

interface Props {
  readonly activityId: string;
  readonly summaryPolyline?: string | null;
  readonly weather?: ActivityWeather | null;
  readonly runProfile?: RunProfileSummary | null;
  readonly onScrubChange?: (scrubbing: boolean) => void;
}

export function RouteAndProfileCard({ activityId, summaryPolyline, weather, runProfile, onScrubChange }: Props) {
  const { colors } = useTheme();
  const [channels, setChannels] = useState<Partial<Record<ChannelKey, number[]>>>({});
  const [streamRoutePts, setStreamRoutePts] = useState<[number, number][]>([]);
  const [activeChannel, setActiveChannel] = useState<ChannelKey>("hr");
  const [mapMode, setMapMode] = useState<MapColorMode>("route");
  const [classification, setClassification] = useState<ClassificationResponse | null>(null);

  useEffect(() => {
    void (async () => {
      try {
        const [streamRes, clsRes] = await Promise.all([
          fetchWithCache<StreamPoint[]>(`act_streams_${activityId}`, `/activities/${activityId}/streams`).catch(() => null),
          fetchWithCache<ClassificationResponse>(
            `act_cls_${activityId}`,
            `/activities/${activityId}/classification`,
          ).catch(() => null),
        ]);
        if (clsRes?.data) setClassification(clsRes.data);
        const rows = streamRes?.data ?? [];
        const extractedRoute = extractStreamRoute(rows);
        if (extractedRoute.length >= 2) setStreamRoutePts(extractedRoute);

        const hr: number[] = [];
        const pace: number[] = [];
        const alt: number[] = [];
        const cad: number[] = [];
        for (const p of rows) {
          const mt = (p.metric_type || "").toLowerCase();
          if (!Number.isFinite(p.value)) continue;
          if (mt === "heart_rate" || mt === "heartrate" || mt === "hr") hr.push(Math.round(p.value));
          else if ((mt === "velocity_smooth" || mt === "speed") && p.value > 0.5) pace.push(Math.round(1000 / p.value));
          else if (mt === "altitude" || mt === "elevation") alt.push(Math.round(p.value));
          else if (mt === "cadence") cad.push(Math.round(p.value <= 130 ? p.value * 2 : p.value));
          if (typeof p.alt === "number" && Number.isFinite(p.alt) && mt !== "altitude" && mt !== "elevation") {
            alt.push(Math.round(p.alt));
          }
        }
        const next: Partial<Record<ChannelKey, number[]>> = {};
        if (hr.length >= 4) next.hr = downsample(hr, 48);
        if (pace.length >= 4) next.pace = downsample(pace, 48);
        if (alt.length >= 4) next.alt = downsample(alt, 48);
        if (cad.length >= 4) next.cadence = downsample(cad, 48);
        setChannels(next);
        const firstKey = (["hr", "pace", "alt", "cadence"] as const).find((k) => next[k]?.length);
        if (firstKey) setActiveChannel(firstKey);
      } catch {
        // Optional telemetry streams.
      }
    })();
  }, [activityId]);

  const routePts = useMemo(() => {
    if (summaryPolyline) {
      const pts = decodePolyline(summaryPolyline);
      if (pts.length >= 2) return pts.length > 160 ? downsample(pts, 160) : pts;
    }
    return streamRoutePts.length >= 2 ? streamRoutePts : null;
  }, [summaryPolyline, streamRoutePts]);

  const mapModeOptions = useMemo(() => {
    const opts: Array<{ value: MapColorMode; label: string }> = [{ value: "route", label: "纯路线" }];
    if ((channels.pace?.length ?? 0) >= 4) opts.push({ value: "pace", label: "配速着色" });
    if ((channels.hr?.length ?? 0) >= 4) opts.push({ value: "hr", label: "心率着色" });
    return opts;
  }, [channels.pace, channels.hr]);

  const segmentColors = useMemo(() => {
    if (!routePts || routePts.length < 2 || mapMode === "route") return null;
    const palette: readonly [string, string, string, string, string] = [
      colors.zone1,
      colors.zone2,
      colors.zone3,
      colors.zone4,
      colors.zone5,
    ];
    if (mapMode === "pace" && (channels.pace?.length ?? 0) >= 4) {
      return buildSegmentColors(channels.pace!, routePts.length - 1, palette, true);
    }
    if (mapMode === "hr" && (channels.hr?.length ?? 0) >= 4) {
      return buildSegmentColors(channels.hr!, routePts.length - 1, palette, false);
    }
    return null;
  }, [routePts, mapMode, channels.pace, channels.hr, colors]);

  const availableOptions = ([
    { value: "hr" as const, label: "心率" },
    { value: "pace" as const, label: "配速" },
    { value: "alt" as const, label: "海拔" },
    { value: "cadence" as const, label: "步频" },
  ] as const).filter((o) => (channels[o.value]?.length ?? 0) >= 4);

  const activeSeries = channels[activeChannel] ?? [];
  const channelMeta: Record<ChannelKey, { name: string; color: string; unit: string }> = {
    hr: { name: "心率", color: colors.danger, unit: " 次/分" },
    pace: { name: "配速", color: colors.accent, unit: " /公里" },
    alt: { name: "海拔", color: colors.success, unit: " 米" },
    cadence: { name: "步频", color: colors.warning, unit: " 步/分" },
  };
  const meta = channelMeta[activeChannel];
  const cls = classification?.session_classification;

  if (!routePts && availableOptions.length === 0 && !cls?.display_name) return null;

  return (
    <>
      {(cls?.display_name || runProfile?.display_title) ? (
        <Card variant="tinted" tone="accent">
          <View style={styles.rowBetween}>
            <View style={styles.headerRow}>
              <Activity size={15} color={colors.accent} />
              <Text style={[TYPO.heading, { color: colors.textPrimary }]}>
                {runProfile?.display_title || cls?.display_name}
              </Text>
            </View>
            {classification?.quality?.grade ? (
              <View style={[styles.badge, { backgroundColor: colors.accentSoft }]}>
                <Text style={[TYPO.sm, { color: colors.accent, fontWeight: "700" }]}>
                  执行 {classification.quality.grade}
                </Text>
              </View>
            ) : null}
          </View>
          {(classification?.quality?.summary || runProfile?.summary_note) ? (
            <Text style={[TYPO.body, { color: colors.textSecondary, marginTop: 6 }]}>
              {classification?.quality?.summary || runProfile?.summary_note}
            </Text>
          ) : null}
          {(cls?.primary_stimulus || cls?.pacing_pattern) ? (
            <Text style={[TYPO.sm, { color: colors.textMuted, marginTop: 6 }]}>
              {[
                cls?.primary_stimulus && STIMULUS_ZH[cls.primary_stimulus] ? `训练目的：${STIMULUS_ZH[cls.primary_stimulus]}` : null,
                cls?.pacing_pattern && PACING_ZH[cls.pacing_pattern] ? `配速节奏：${PACING_ZH[cls.pacing_pattern]}` : null,
              ]
                .filter(Boolean)
                .join(" · ")}
            </Text>
          ) : null}
        </Card>
      ) : null}

      {routePts ? (
        <Card>
          <View style={styles.rowBetween}>
            <View style={styles.headerRow}>
              <Map size={16} color={colors.accent} />
              <Text style={[TYPO.heading, { color: colors.textPrimary }]}>运动轨迹</Text>
            </View>
            {weather?.avg_temp != null ? (
              <Text style={[TYPO.caption, { color: colors.textMuted, fontWeight: "600" }]}>
                {Math.round(weather.avg_temp)}°C{weather.wind_speed != null ? ` · 风速 ${weather.wind_speed.toFixed(1)}米/秒` : ""}
              </Text>
            ) : null}
          </View>
          {mapModeOptions.length > 1 ? (
            <View style={{ marginTop: 8 }}>
              <SegmentedControl
                compact
                value={mapMode}
                onChange={setMapMode}
                options={mapModeOptions}
              />
            </View>
          ) : null}
          <RouteMapView latLngPts={routePts} segmentColors={segmentColors} height={220} />
          <View style={styles.mapLegendRow}>
            <Text style={[TYPO.caption, { color: colors.textMuted }]}>
              绿点起点 · 红点终点 · 支持缩放拖动
            </Text>
            {mapMode !== "route" ? (
              <View style={styles.zoneScaleRow}>
                <Text style={[TYPO.caption, { color: colors.textMuted }]}>
                  {mapMode === "pace" ? "慢" : "低"}
                </Text>
                {[colors.zone1, colors.zone2, colors.zone3, colors.zone4, colors.zone5].map((c, idx) => (
                  <View key={idx} style={[styles.zoneSwatch, { backgroundColor: c }]} />
                ))}
                <Text style={[TYPO.caption, { color: colors.textMuted }]}>
                  {mapMode === "pace" ? "快" : "高"}
                </Text>
              </View>
            ) : null}
          </View>
        </Card>
      ) : null}

      {availableOptions.length > 0 && activeSeries.length >= 4 ? (
        <Card>
          <View style={styles.rowBetween}>
            <View style={styles.headerRow}>
              <Activity size={16} color={meta.color} />
              <Text style={[TYPO.heading, { color: colors.textPrimary }]}>多通道遥测曲线</Text>
            </View>
            <Text style={[TYPO.sm, styles.tabular, { color: colors.textMuted }]}>
              {activeChannel === "pace"
                ? `${formatPaceSeconds(Math.min(...activeSeries))}–${formatPaceSeconds(Math.max(...activeSeries))}`
                : `${Math.min(...activeSeries)}–${Math.max(...activeSeries)}${meta.unit}`}
            </Text>
          </View>
          {availableOptions.length > 1 ? (
            <View style={{ marginVertical: 8 }}>
              <SegmentedControl
                compact
                value={activeChannel}
                onChange={setActiveChannel}
                options={availableOptions}
              />
            </View>
          ) : null}
          <SparkChart
            onScrubChange={onScrubChange}
            invertY={activeChannel === "pace"}
            formatValue={activeChannel === "pace" ? (v) => formatPaceSeconds(v) : undefined}
            labels={activeSeries.map((_, i) => `${Math.round((i / Math.max(1, activeSeries.length - 1)) * 100)}%`)}
            series={[{ name: meta.name, color: meta.color, values: activeSeries }]}
            unit={meta.unit}
          />
        </Card>
      ) : null}
    </>
  );
}

const styles = StyleSheet.create({
  tabular: { fontVariant: ["tabular-nums"] },
  headerRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  rowBetween: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: 4 },
  badge: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: 999 },
  mapLegendRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 6, marginTop: 8 },
  zoneScaleRow: { flexDirection: "row", alignItems: "center", gap: 3 },
  zoneSwatch: { width: 10, height: 5, borderRadius: 2 },
});
