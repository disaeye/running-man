import React, { useCallback, useEffect, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { useTheme } from "../theme/ThemeProvider";
import { TYPO } from "../theme/tokens";
import { Card } from "./Card";
import { PressableScale } from "./motion/PressableScale";
import { useToast } from "./motion/ToastProvider";
import { apiJson } from "../services/api-client";
import {
  getHealthConnectStatus,
  openHealthConnectAppSettings,
  syncHealthConnectSilently,
  syncHealthConnectToBackend,
  type HealthConnectAvailability,
} from "../services/health-connect";

type SourceChoice = "auto" | "intervals_icu" | "health_connect";
type DataDomain = "activities" | "sleep" | "recovery" | "body";

interface SourcePrefs {
  readonly activities: SourceChoice;
  readonly sleep: SourceChoice;
  readonly recovery: SourceChoice;
  readonly body: SourceChoice;
}

interface ProviderStatus {
  readonly source: "intervals_icu" | "health_connect";
  readonly connected: boolean;
  readonly latest_day?: string | null;
  readonly total_days?: number;
  readonly timeline_days?: number;
}

interface PrefsResponse {
  readonly preferences: SourcePrefs;
  readonly providers: readonly ProviderStatus[];
}

const DOMAIN_ROWS: readonly {
  readonly key: DataDomain;
  readonly title: string;
  readonly hint: string;
  readonly options: readonly { readonly value: SourceChoice; readonly label: string }[];
}[] = [
  {
    key: "sleep",
    title: "睡眠与分期",
    hint: "自动优选会优先使用带时间轴的 Health Connect",
    options: [
      { value: "auto", label: "自动优选" },
      { value: "health_connect", label: "Health Connect" },
      { value: "intervals_icu", label: "Intervals.icu" },
    ],
  },
  {
    key: "recovery",
    title: "恢复生理指标",
    hint: "心率变异、静息心率、血氧与呼吸频率",
    options: [
      { value: "auto", label: "自动优选" },
      { value: "health_connect", label: "Health Connect" },
      { value: "intervals_icu", label: "Intervals.icu" },
    ],
  },
  {
    key: "body",
    title: "身体与日常",
    hint: "体重、步数、活动热量与爬楼层数",
    options: [
      { value: "auto", label: "自动优选" },
      { value: "health_connect", label: "Health Connect" },
      { value: "intervals_icu", label: "Intervals.icu" },
    ],
  },
  {
    key: "activities",
    title: "训练活动与负荷",
    hint: "GPS 轨迹、心率流、分段与体能模型",
    options: [{ value: "intervals_icu", label: "Intervals.icu" }],
  },
];

const DEFAULT_PREFS: SourcePrefs = {
  activities: "intervals_icu",
  sleep: "auto",
  recovery: "auto",
  body: "auto",
};

export function DataSourceRoutingCard({ onSynced }: { readonly onSynced: () => Promise<void> | void }) {
  const { colors } = useTheme();
  const { showToast } = useToast();

  const [hcStatus, setHcStatus] = useState<HealthConnectAvailability>("unsupported");
  const [prefs, setPrefs] = useState<SourcePrefs>(DEFAULT_PREFS);
  const [hcProvider, setHcProvider] = useState<ProviderStatus | null>(null);
  const [syncingHc, setSyncingHc] = useState(false);
  const [savingDomain, setSavingDomain] = useState<DataDomain | null>(null);

  const loadConfig = useCallback(async () => {
    const [status, res] = await Promise.all([
      getHealthConnectStatus(),
      apiJson<PrefsResponse>("/data-sources/preferences").catch(() => null),
    ]);
    setHcStatus(status);
    if (res?.preferences) setPrefs(res.preferences);
    const hc = res?.providers?.find((p) => p.source === "health_connect") ?? null;
    setHcProvider(hc);
  }, []);

  useEffect(() => {
    void loadConfig();
  }, [loadConfig]);

  const handleHcSync = async (days: number) => {
    if (syncingHc) return;
    setSyncingHc(true);
    try {
      const res = await syncHealthConnectToBackend(days);
      await Promise.all([loadConfig(), onSynced()]);
      if (res.synced_days === 0) {
        showToast("Health Connect 近 " + days + " 天暂无可读数据，请先确认 Health Sync 已写入", "info");
      } else {
        showToast(
          `已同步 ${res.synced_days} 天（睡眠 ${res.sleep_days} 晚 · 时间轴 ${res.sleep_timeline_days} 晚）`,
          "success",
        );
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Health Connect 同步失败", "error");
    } finally {
      setSyncingHc(false);
    }
  };

  const handleSelectSource = async (domain: DataDomain, choice: SourceChoice) => {
    if (prefs[domain] === choice || savingDomain) return;
    const next: SourcePrefs = { ...prefs, [domain]: choice };
    setPrefs(next);
    setSavingDomain(domain);
    try {
      const res = await apiJson<PrefsResponse>("/data-sources/preferences", {
        method: "PUT",
        body: JSON.stringify(next),
      });
      if (res?.preferences) setPrefs(res.preferences);
      if (choice === "health_connect" || choice === "auto") {
        await syncHealthConnectSilently(14).catch(() => null);
      }
      await Promise.all([loadConfig(), onSynced()]);
      showToast("主数据源策略已生效并刷新数据", "success");
    } catch (err) {
      setPrefs(prefs);
      showToast(err instanceof Error ? err.message : "保存数据源策略失败", "error");
    } finally {
      setSavingDomain(null);
    }
  };

  const statusText =
    hcStatus === "available"
      ? hcProvider?.connected
        ? "已接入"
        : "已就绪"
      : hcStatus === "update_required"
        ? "需更新系统组件"
        : "仅 Android 可用";

  const statusColor =
    hcStatus === "available" ? (hcProvider?.connected ? colors.success : colors.accent) : colors.textMuted;

  return (
    <View style={styles.stack}>
      <Card>
        <View style={styles.rowBetween}>
          <Text style={[TYPO.heading, { color: colors.textPrimary }]}>Health Connect（健康连接）</Text>
          <Text style={[TYPO.sm, { color: statusColor, fontWeight: "700" }]}>{statusText}</Text>
        </View>
        <Text style={[TYPO.sm, { color: colors.textSecondary, marginTop: 8, lineHeight: 18 }]}>
          直读手机系统 Health Connect 中的睡眠分期时间轴、心率变异、静息心率与体重，与 Intervals.icu 互补合并。
        </Text>
        {hcProvider && (hcProvider.total_days ?? 0) > 0 ? (
          <Text style={[TYPO.sm, styles.tabular, { color: colors.textMuted, marginTop: 6 }]}>
            已入库 {hcProvider.total_days} 天（含 {hcProvider.timeline_days ?? 0} 晚睡眠时间轴 · 最新 {hcProvider.latest_day ?? "--"}）
          </Text>
        ) : null}

        <View style={styles.btnRow}>
          <PressableScale
            disabled={syncingHc || hcStatus !== "available"}
            onPress={() => void handleHcSync(14)}
            style={[
              styles.primaryBtn,
              { backgroundColor: colors.accent, opacity: syncingHc || hcStatus !== "available" ? 0.5 : 1 },
            ]}
          >
            <Text style={[TYPO.sm, { color: colors.onAccent, fontWeight: "700" }]}>
              {syncingHc ? "同步中..." : "授权并同步（14天）"}
            </Text>
          </PressableScale>
          <PressableScale
            disabled={syncingHc || hcStatus !== "available"}
            onPress={() => void handleHcSync(90)}
            style={[
              styles.secondaryBtn,
              { borderColor: colors.border, opacity: syncingHc || hcStatus !== "available" ? 0.5 : 1 },
            ]}
          >
            <Text style={[TYPO.sm, { color: colors.textPrimary, fontWeight: "600" }]}>回溯 90 天</Text>
          </PressableScale>
        </View>

        {hcStatus === "available" ? (
          <PressableScale scaleTo={0.96} onPress={() => void openHealthConnectAppSettings()} style={styles.linkBtn}>
            <Text style={[TYPO.sm, { color: colors.accent }]}>打开系统 Health Connect 权限管理 ›</Text>
          </PressableScale>
        ) : null}
      </Card>

      <Card>
        <Text style={[TYPO.heading, { color: colors.textPrimary }]}>按数据类型配置主数据源</Text>
        <Text style={[TYPO.sm, { color: colors.textMuted, marginTop: 4, lineHeight: 18 }]}>
          主数据源优先写入；若主源某字段缺失，其余已连接数据源会自动补齐，不会相互覆盖。
        </Text>

        <View style={{ marginTop: 12, gap: 14 }}>
          {DOMAIN_ROWS.map((row) => {
            const active = prefs[row.key];
            return (
              <View key={row.key} style={styles.domainBlock}>
                <Text style={[TYPO.body, { color: colors.textPrimary, fontWeight: "600" }]}>{row.title}</Text>
                <Text style={[styles.hintText, { color: colors.textMuted }]}>{row.hint}</Text>
                <View style={styles.pillRow}>
                  {row.options.map((opt) => {
                    const selected = active === opt.value;
                    return (
                      <PressableScale scaleTo={0.96}
                        key={opt.value}
                        disabled={savingDomain === row.key}
                        onPress={() => void handleSelectSource(row.key, opt.value)}
                        style={[
                          styles.pill,
                          {
                            backgroundColor: selected ? colors.accentSoft : colors.surfaceAlt,
                            borderColor: selected ? colors.accent : colors.border,
                          },
                        ]}
                      >
                        <Text
                          numberOfLines={1}
                          maxFontSizeMultiplier={1.15}
                          style={[
                            styles.pillText,
                            { color: selected ? colors.accent : colors.textSecondary, fontWeight: selected ? "700" : "500" },
                          ]}
                        >
                          {opt.label}
                        </Text>
                      </PressableScale>
                    );
                  })}
                </View>
              </View>
            );
          })}
        </View>
      </Card>
    </View>
  );
}

const styles = StyleSheet.create({
  stack: { gap: 12 },
  rowBetween: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: 8 },
  tabular: { fontVariant: ["tabular-nums"] },
  btnRow: { flexDirection: "row", gap: 8, marginTop: 12 },
  primaryBtn: { flex: 1, paddingVertical: 11, borderRadius: 10, alignItems: "center" },
  secondaryBtn: { paddingHorizontal: 14, paddingVertical: 11, borderRadius: 10, borderWidth: 1, alignItems: "center" },
  linkBtn: { marginTop: 10, alignSelf: "flex-start", paddingVertical: 2 },
  domainBlock: { gap: 4 },
  hintText: { fontSize: 11, includeFontPadding: false },
  pillRow: { flexDirection: "row", flexWrap: "wrap", gap: 6, marginTop: 4 },
  pill: { paddingHorizontal: 10, paddingVertical: 6, borderRadius: 8, borderWidth: 1 },
  pillText: { fontSize: 12, includeFontPadding: false },
});
