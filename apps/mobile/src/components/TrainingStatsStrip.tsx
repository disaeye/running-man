import React, { useEffect, useMemo, useState } from "react";
import { StyleSheet, View } from "react-native";
import { Card } from "./Card";
import { StatStrip, StatusPill } from "./UiPrimitives";
import { SegmentedControl } from "./motion/SegmentedControl";
import { fetchWithCache } from "../services/api-client";
import { useAppData } from "../context/AppDataContext";
import { getSportTag } from "../core/sport";

interface SportStatsBucket {
  readonly sport: string;
  readonly activity_count: number;
  readonly total_distance_m: number;
  readonly total_duration_s: number;
  readonly total_tss: number;
}

interface ActivityStatsResponse {
  readonly activity_count: number;
  readonly total_distance_m: number;
  readonly total_duration_s: number;
  readonly total_tss: number;
  readonly by_sport: readonly SportStatsBucket[];
}

type WindowKey = "month" | "90d" | "year";

export function TrainingStatsStrip({ todayIso }: { readonly todayIso: string }) {
  const [win, setWin] = useState<WindowKey>("month");
  const { revision } = useAppData();
  const [stats, setStats] = useState<ActivityStatsResponse | null>(null);

  const range = useMemo(() => {
    const base = new Date(`${todayIso}T00:00:00`);
    let from: string;
    if (win === "month") {
      from = `${todayIso.slice(0, 7)}-01`;
    } else if (win === "year") {
      from = `${todayIso.slice(0, 4)}-01-01`;
    } else {
      const d = new Date(base);
      d.setDate(d.getDate() - 90);
      from = d.toISOString().slice(0, 10);
    }
    return { from, to: todayIso };
  }, [win, todayIso]);

  useEffect(() => {
    void fetchWithCache<ActivityStatsResponse>(
      `act_stats_${win}_${range.from}`,
      `/activities/stats?from=${range.from}&to=${range.to}`,
    )
      .then((r) => setStats(r.data ?? null))
      .catch(() => null);
  }, [win, range.from, range.to, revision]);

  if (!stats) return null;

  return (
    <Card>
      <View style={styles.segWrap}>
        <SegmentedControl
          compact
          value={win}
          onChange={setWin}
          options={[
            { value: "month", label: "本月" },
            { value: "90d", label: "近 90 天" },
            { value: "year", label: "今年" },
          ]}
        />
      </View>

      <StatStrip
        items={[
          {
            label: "累计距离",
            value:
              stats.total_distance_m >= 1_000_000
                ? `${Math.round(stats.total_distance_m / 1000)}`
                : (stats.total_distance_m / 1000).toFixed(1),
            sub: "km",
          },
          stats.total_duration_s >= 3600
            ? {
                label: "总时长",
                value:
                  stats.total_duration_s >= 360_000
                    ? `${Math.round(stats.total_duration_s / 3600)}`
                    : (stats.total_duration_s / 3600).toFixed(1),
                sub: "小时",
              }
            : { label: "总时长", value: `${Math.round(stats.total_duration_s / 60)}`, sub: "分钟" },
          { label: "次数", value: `${stats.activity_count}`, sub: "次" },
          { label: "总负荷", value: stats.total_tss > 0 ? `${Math.round(stats.total_tss)}` : "--", sub: "TSS" },
        ]}
      />

      {stats.by_sport.length > 0 ? (
        <View style={styles.sportRow}>
          {stats.by_sport.slice(0, 4).map((b) => (
            <StatusPill
              key={b.sport}
              label={`${getSportTag(b.sport)} ${b.activity_count}次`}
              tone={b.sport.toLowerCase().includes("run") ? "accent" : "info"}
            />
          ))}
        </View>
      ) : null}
    </Card>
  );
}

const styles = StyleSheet.create({
  segWrap: { marginBottom: 10 },
  sportRow: { flexDirection: "row", flexWrap: "wrap", gap: 6, marginTop: 10 },
});
