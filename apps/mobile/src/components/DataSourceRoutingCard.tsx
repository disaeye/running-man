import React, { useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { useAppData } from "../context/AppDataContext";
import { useTheme } from "../theme/ThemeProvider";
import { TYPO } from "../theme/tokens";
import { Card } from "./Card";
import { PressableScale } from "./motion/PressableScale";
import { useToast } from "./motion/ToastProvider";
import { apiJson } from "../services/api-client";
import { syncHealthConnectSilently } from "../services/health-connect";
import { getSourceDisplayName } from "../core/sync-progress";

export type SourceChoice = "auto" | "intervals_icu" | "health_connect";
export type DataDomain = "activities" | "sleep" | "recovery" | "body";

export interface SourcePrefs {
  readonly activities: SourceChoice;
  readonly sleep: SourceChoice;
  readonly recovery: SourceChoice;
  readonly body: SourceChoice;
}

export interface ProviderStatus {
  readonly source: "intervals_icu" | "health_connect";
  readonly connected: boolean;
  readonly latest_day?: string | null;
  readonly total_days?: number;
  readonly timeline_days?: number;
}

export interface PrefsResponse {
  readonly preferences: SourcePrefs;
  readonly providers: readonly ProviderStatus[];
}

export const DEFAULT_SOURCE_PREFS: SourcePrefs = {
  activities: "intervals_icu",
  sleep: "auto",
  recovery: "auto",
  body: "auto",
};

const CONFIGURABLE_DOMAINS: readonly {
  readonly key: Exclude<DataDomain, "activities">;
  readonly title: string;
  readonly hint: string;
}[] = [
  { key: "sleep", title: "睡眠与分期", hint: "入睡时间、深浅睡与快速眼动" },
  { key: "recovery", title: "恢复生理指标", hint: "心率变异、静息心率与血氧" },
  { key: "body", title: "日常身体数据", hint: "体重、步数与日常活动消耗" },
];

const SOURCE_OPTIONS: readonly { readonly value: SourceChoice; readonly label: string }[] = [
  { value: "auto", label: "自动优选" },
  { value: "health_connect", label: "健康连接" },
  { value: "intervals_icu", label: "间隔平台" },
];

function resolveEffectiveSource(
  domain: Exclude<DataDomain, "activities">,
  choice: SourceChoice,
  hcProvider: ProviderStatus | null,
  icuConnected: boolean,
): string {
  if (choice === "health_connect") return getSourceDisplayName("health_connect");
  if (choice === "intervals_icu") return getSourceDisplayName("intervals_icu");
  const hcHasData = Boolean(
    hcProvider?.connected &&
      (domain === "sleep"
        ? (hcProvider.timeline_days ?? hcProvider.total_days ?? 0) > 0
        : (hcProvider.total_days ?? 0) > 0),
  );
  if (hcHasData) return getSourceDisplayName("health_connect");
  if (icuConnected) return getSourceDisplayName("intervals_icu");
  return "待接入数据";
}

export function DataSourceRoutingCard({
  prefs,
  hcProvider,
  icuConnected,
  onPrefsChanged,
}: {
  readonly prefs: SourcePrefs;
  readonly hcProvider: ProviderStatus | null;
  readonly icuConnected: boolean;
  readonly onPrefsChanged: (next: SourcePrefs) => Promise<void> | void;
}) {
  const { colors } = useTheme();
  const { showToast } = useToast();
  const { refresh } = useAppData();
  const [savingDomain, setSavingDomain] = useState<DataDomain | null>(null);

  const handleSelectSource = async (domain: Exclude<DataDomain, "activities">, choice: SourceChoice) => {
    if (prefs[domain] === choice || savingDomain) return;
    const next: SourcePrefs = { ...prefs, [domain]: choice };
    setSavingDomain(domain);
    try {
      const res = await apiJson<PrefsResponse>("/data-sources/preferences", {
        method: "PUT",
        body: JSON.stringify(next),
      });
      if (choice === "health_connect" || choice === "auto") {
        await syncHealthConnectSilently(14).catch(() => null);
      }
      await refresh({ silent: true, force: true });
      await onPrefsChanged(res?.preferences ?? next);
      showToast("数据来源偏好已更新", "success");
    } catch (err) {
      showToast(err instanceof Error ? err.message : "保存偏好失败", "error");
    } finally {
      setSavingDomain(null);
    }
  };

  return (
    <Card>
      <Text style={[TYPO.heading, { color: colors.textPrimary }]}>数据生效归属</Text>
      <Text style={[TYPO.caption, { color: colors.textMuted, marginTop: 4, lineHeight: 17 }]}>
        主来源优先采用；若某天字段缺失，会自动由另一已连接来源补齐。
      </Text>

      <View style={styles.list}>
        {CONFIGURABLE_DOMAINS.map((row) => {
          const active = prefs[row.key];
          const effective = resolveEffectiveSource(row.key, active, hcProvider, icuConnected);
          return (
            <View key={row.key} style={[styles.domainRow, { borderTopColor: colors.border }]}>
              <View style={styles.domainHead}>
                <Text style={[TYPO.body, { color: colors.textPrimary, fontWeight: "600" }]}>{row.title}</Text>
                <Text style={[TYPO.caption, { color: colors.accent, fontWeight: "600" }]}>
                  当前：{effective}
                </Text>
              </View>
              <Text style={[TYPO.caption, { color: colors.textMuted, marginTop: 2 }]}>{row.hint}</Text>
              <View style={[styles.segRow, { backgroundColor: colors.track }]}>
                {SOURCE_OPTIONS.map((opt) => {
                  const selected = active === opt.value;
                  return (
                    <PressableScale
                      key={opt.value}
                      scaleTo={0.97}
                      disabled={savingDomain === row.key}
                      onPress={() => void handleSelectSource(row.key, opt.value)}
                      style={[
                        styles.segBtn,
                        selected && { backgroundColor: colors.surface },
                      ]}
                    >
                      <Text
                        numberOfLines={1}
                        style={[
                          styles.segTxt,
                          {
                            color: selected ? colors.textPrimary : colors.textSecondary,
                            fontWeight: selected ? "700" : "500",
                          },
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

        <View style={[styles.fixedRow, { borderTopColor: colors.border }]}>
          <View style={{ flex: 1 }}>
            <Text style={[TYPO.body, { color: colors.textPrimary, fontWeight: "600" }]}>跑步与训练负荷</Text>
            <Text style={[TYPO.caption, { color: colors.textMuted, marginTop: 2 }]}>
              轨迹、分段配速、心率曲线与长期体能
            </Text>
          </View>
          <Text style={[TYPO.caption, { color: colors.textSecondary, fontWeight: "600" }]}>
            固定 · 间隔平台
          </Text>
        </View>
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({
  list: { marginTop: 12 },
  domainRow: {
    paddingTop: 12,
    paddingBottom: 12,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  domainHead: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  segRow: {
    flexDirection: "row",
    borderRadius: 10,
    padding: 3,
    marginTop: 9,
    gap: 3,
  },
  segBtn: {
    flex: 1,
    paddingVertical: 7,
    borderRadius: 8,
    alignItems: "center",
    justifyContent: "center",
  },
  segTxt: { fontSize: 12 },
  fixedRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
    paddingTop: 12,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
});
