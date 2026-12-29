import React, { useEffect, useMemo, useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import Svg, { Circle, Polyline } from "react-native-svg";
import { Activity, Map, Sparkles } from "lucide-react-native";
import { useTheme } from "../theme/ThemeProvider";
import { TYPO } from "../theme/tokens";
import { Card } from "./Card";
import { formatPaceSeconds } from "../core/format";
import { SparkChart } from "./SparkChart";
import { SegmentedControl } from "./motion/SegmentedControl";
import { fetchWithCache } from "../services/api-client";
import { decodePolyline } from "../core/polyline";

interface StreamPoint {
  readonly sample_time: string;
  readonly metric_type: string;
  readonly value: number;
  readonly alt?: number | null;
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

function downsample(values: number[], maxPoints = 36): number[] {
  if (values.length <= maxPoints) return values;
  const step = (values.length - 1) / (maxPoints - 1);
  const out: number[] = [];
  for (let i = 0; i < maxPoints; i++) {
    out.push(values[Math.round(i * step)]!);
  }
  return out;
}

interface Props {
  readonly activityId: string;
  readonly summaryPolyline?: string | null;
  readonly onScrubChange?: (scrubbing: boolean) => void;
}

export function RouteAndProfileCard({ activityId, summaryPolyline, onScrubChange }: Props) {
  const { colors } = useTheme();
  const [channels, setChannels] = useState<Partial<Record<ChannelKey, number[]>>>({});
  const [activeChannel, setActiveChannel] = useState<ChannelKey>("hr");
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
        const hr: number[] = [];
        const pace: number[] = [];
        const alt: number[] = [];
        const cad: number[] = [];
        for (const p of rows) {
          const mt = (p.metric_type || "").toLowerCase();
          if (!Number.isFinite(p.value)) continue;
          if (mt === "heartrate" || mt === "hr") hr.push(Math.round(p.value));
          else if ((mt === "velocity_smooth" || mt === "speed") && p.value > 0.5) pace.push(Math.round(1000 / p.value));
          else if (mt === "altitude" || mt === "elevation") alt.push(Math.round(p.value));
          else if (mt === "cadence") cad.push(Math.round(p.value <= 130 ? p.value * 2 : p.value));
          if (typeof p.alt === "number" && Number.isFinite(p.alt) && mt !== "altitude" && mt !== "elevation") {
            alt.push(Math.round(p.alt));
          }
        }
        const next: Partial<Record<ChannelKey, number[]>> = {};
        if (hr.length >= 4) next.hr = downsample(hr, 36);
        if (pace.length >= 4) next.pace = downsample(pace, 36);
        if (alt.length >= 4) next.alt = downsample(alt, 36);
        if (cad.length >= 4) next.cadence = downsample(cad, 36);
        setChannels(next);
        const firstKey = (["hr", "pace", "alt", "cadence"] as const).find((k) => next[k]?.length);
        if (firstKey) setActiveChannel(firstKey);
      } catch {
        // Optional telemetry streams.
      }
    })();
  }, [activityId]);

  const routeSvg = useMemo(() => {
    if (!summaryPolyline) return null;
    const pts = decodePolyline(summaryPolyline);
    if (pts.length < 2) return null;
    const lats = pts.map((p) => p[0]);
    const lngs = pts.map((p) => p[1]);
    const minLat = Math.min(...lats);
    const maxLat = Math.max(...lats);
    const minLng = Math.min(...lngs);
    const maxLng = Math.max(...lngs);
    const spanLat = Math.max(maxLat - minLat, 1e-5);
    const spanLng = Math.max(maxLng - minLng, 1e-5);
    const w = 300;
    const h = 136;
    const pad = 14;
    const scale = Math.min((w - pad * 2) / spanLng, (h - pad * 2) / spanLat);
    const offsetX = (w - spanLng * scale) / 2;
    const offsetY = (h - spanLat * scale) / 2;
    const mapped = pts.map(([la, ln]) => [
      offsetX + (ln - minLng) * scale,
      h - (offsetY + (la - minLat) * scale),
    ]);
    return {
      width: w,
      height: h,
      pointsAttr: mapped.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(" "),
      start: mapped[0]!,
      end: mapped[mapped.length - 1]!,
    };
  }, [summaryPolyline]);

  const availableOptions = ([
    { value: "hr" as const, label: "心率" },
    { value: "pace" as const, label: "配速" },
    { value: "alt" as const, label: "海拔" },
    { value: "cadence" as const, label: "步频" },
  ] as const).filter((o) => (channels[o.value]?.length ?? 0) >= 4);

  const activeSeries = channels[activeChannel] ?? [];
  const channelMeta: Record<ChannelKey, { name: string; color: string; unit: string }> = {
    hr: { name: "心率", color: colors.danger, unit: " bpm" },
    pace: { name: "配速", color: colors.accent, unit: "/km" },
    alt: { name: "海拔", color: colors.success, unit: " m" },
    cadence: { name: "步频", color: colors.warning, unit: " spm" },
  };
  const meta = channelMeta[activeChannel];
  const cls = classification?.session_classification;

  if (!routeSvg && availableOptions.length === 0 && !cls?.display_name) return null;

  return (
    <>
      {cls?.display_name ? (
        <Card variant="tinted" tone="accent">
          <View style={styles.rowBetween}>
            <View style={styles.headerRow}>
              <Sparkles size={15} color={colors.accent} />
              <Text style={[TYPO.heading, { color: colors.textPrimary }]}>{cls.display_name}</Text>
            </View>
            {classification?.quality?.grade ? (
              <View style={[styles.badge, { backgroundColor: colors.accentSoft }]}>
                <Text style={[TYPO.sm, { color: colors.accent, fontWeight: "700" }]}>
                  执行 {classification.quality.grade}
                </Text>
              </View>
            ) : null}
          </View>
          {cls.display_line || classification?.quality?.summary ? (
            <Text style={[TYPO.body, { color: colors.textSecondary, marginTop: 6 }]}>
              {classification?.quality?.summary || cls.display_line}
            </Text>
          ) : null}
          {(cls.primary_stimulus || cls.pacing_pattern) ? (
            <Text style={[TYPO.sm, { color: colors.textMuted, marginTop: 6 }]}>
              {[cls.primary_stimulus ? `主刺激：${cls.primary_stimulus}` : null, cls.pacing_pattern ? `配速模式：${cls.pacing_pattern}` : null]
                .filter(Boolean)
                .join(" · ")}
            </Text>
          ) : null}
        </Card>
      ) : null}

      {routeSvg ? (
        <Card>
          <View style={styles.headerRow}>
            <Map size={16} color={colors.accent} />
            <Text style={[TYPO.heading, { color: colors.textPrimary }]}>GPS 轨迹路线</Text>
          </View>
          <View style={[styles.mapBox, { backgroundColor: colors.surfaceAlt, borderColor: colors.border }]}>
            <Svg width="100%" height={140} viewBox={`0 0 ${routeSvg.width} ${routeSvg.height}`}>
              <Polyline
                points={routeSvg.pointsAttr}
                fill="none"
                stroke={colors.accent}
                strokeWidth="3"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              <Circle cx={routeSvg.start[0]} cy={routeSvg.start[1]} r="4.5" fill={colors.success} />
              <Circle cx={routeSvg.end[0]} cy={routeSvg.end[1]} r="4.5" fill={colors.danger} />
            </Svg>
          </View>
          <Text style={[TYPO.sm, { color: colors.textMuted, marginTop: 6 }]}>
            绿点为起点，红点为终点（基于活动 GPS 轨迹解码）
          </Text>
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
  mapBox: { marginTop: 10, borderRadius: 10, borderWidth: StyleSheet.hairlineWidth, overflow: "hidden" },
});
