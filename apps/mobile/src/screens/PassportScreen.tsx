import React, { useCallback, useEffect, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { Award, MapPin, Plus, Stamp, Trash2, Trophy } from "lucide-react-native";
import { useTheme } from "../theme/ThemeProvider";
import { TYPO } from "../theme/tokens";
import { useToast } from "../components/motion/ToastProvider";
import { Card } from "../components/Card";
import { PressableScale } from "../components/motion/PressableScale";
import { LogRaceResultSheet } from "../components/LogRaceResultSheet";
import { apiJson, fetchWithCache } from "../services/api-client";
import { formatClockTime } from "../core/format";
import {
  DISTANCE_LABELS,
  formatCertLabel,
  type MarathonPassportResponse,
} from "../core/marathons";

export function PassportScreen() {
  const { colors } = useTheme();
  const { showToast } = useToast();
  const [passport, setPassport] = useState<MarathonPassportResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [pullRefreshing, setPullRefreshing] = useState(false);
  const [sheetOpen, setSheetOpen] = useState(false);

  const loadPassport = useCallback(async (forceNetwork = false) => {
    try {
      const res = await fetchWithCache<MarathonPassportResponse>("marathon_passport", "/passport", {
        forceNetwork,
        onUpdate: (fresh) => setPassport(fresh),
      });
      setPassport(res.data);
    } catch (err) {
      if (forceNetwork) showToast(err instanceof Error ? err.message : "加载赛事护照失败", "error");
    } finally {
      setLoading(false);
    }
  }, [showToast]);

  useEffect(() => {
    void loadPassport();
  }, [loadPassport]);

  const handleDelete = (id: string, title: string) => {
    Alert.alert("删除完赛记录", `确认从护照中移除「${title}」？`, [
      { text: "取消", style: "cancel" },
      {
        text: "删除",
        style: "destructive",
        onPress: () => {
          void (async () => {
            try {
              await apiJson(`/race-results/${id}`, { method: "DELETE" });
              showToast("已删除该条完赛记录", "success");
              await loadPassport(true);
            } catch (err) {
              showToast(err instanceof Error ? err.message : "删除失败", "error");
            }
          })();
        },
      },
    ]);
  };

  return (
    <View style={[styles.root, { backgroundColor: colors.bg }]}>
      <ScrollView
        contentContainerStyle={styles.scroll}
        refreshControl={<RefreshControl refreshing={pullRefreshing} onRefresh={() => { setPullRefreshing(true); void loadPassport(true).finally(() => setPullRefreshing(false)); }} tintColor={colors.accent} />}
      >
        <Card>
          <View style={styles.rowBetween}>
            <View style={styles.inlineRow}>
              <Stamp size={18} color={colors.accent} />
              <Text style={[TYPO.heading, { color: colors.textPrimary }]}>马拉松赛事护照</Text>
            </View>
            <PressableScale
              onPress={() => setSheetOpen(true)}
              style={[styles.addBtn, { backgroundColor: colors.accent }]}
            >
              <Plus size={14} color={colors.onAccent} />
              <Text style={[TYPO.sm, { color: colors.onAccent, fontWeight: "700" }]}>登记完赛</Text>
            </PressableScale>
          </View>

          {loading && !passport ? (
            <ActivityIndicator size="small" color={colors.accent} style={{ marginTop: 14 }} />
          ) : (
            <View style={[styles.kpiGrid, { borderTopColor: colors.border }]}>
              <View style={styles.kpiCell}>
                <Text style={[TYPO.heading, styles.tabular, { color: colors.textPrimary }]}>
                  {passport?.total_finishes ?? 0}
                </Text>
                <Text style={[TYPO.sm, { color: colors.textMuted }]}>总完赛场次</Text>
              </View>
              <View style={styles.kpiCell}>
                <Text style={[TYPO.heading, styles.tabular, { color: colors.warning }]}>
                  {passport?.a1_certified_count ?? 0}
                </Text>
                <Text style={[TYPO.sm, { color: colors.textMuted }]}>A1 认证</Text>
              </View>
              <View style={styles.kpiCell}>
                <Text style={[TYPO.heading, styles.tabular, { color: colors.success }]}>
                  {passport?.cities_count ?? 0}
                </Text>
                <Text style={[TYPO.sm, { color: colors.textMuted }]}>点亮城市</Text>
              </View>
              <View style={styles.kpiCell}>
                <Text style={[TYPO.heading, styles.tabular, { color: colors.accent }]}>
                  {passport?.countries_count ?? 0}
                </Text>
                <Text style={[TYPO.sm, { color: colors.textMuted }]}>国家 / 地区</Text>
              </View>
            </View>
          )}
        </Card>

        {(passport?.series_progress.length ?? 0) > 0 ? (
          <Card>
            <View style={styles.inlineRow}>
              <Award size={16} color={colors.warning} />
              <Text style={[TYPO.heading, { color: colors.textPrimary }]}>大满贯收集进度</Text>
            </View>
            <View style={{ gap: 10, marginTop: 10 }}>
              {passport!.series_progress.map((sp) => {
                const pct =
                  sp.total_count > 0 ? Math.min(100, Math.round((sp.completed_count / sp.total_count) * 100)) : 0;
                return (
                  <View key={sp.series_key}>
                    <View style={styles.rowBetween}>
                      <Text style={[TYPO.body, { color: colors.textPrimary, fontWeight: "600" }]}>{sp.title}</Text>
                      <Text style={[TYPO.sm, styles.tabular, { color: colors.accent, fontWeight: "700" }]}>
                        {sp.completed_count} / {sp.total_count}
                      </Text>
                    </View>
                    <View style={[styles.track, { backgroundColor: colors.surfaceAlt }]}>
                      <View style={[styles.fill, { backgroundColor: colors.accent, width: `${pct}%` }]} />
                    </View>
                  </View>
                );
              })}
            </View>
          </Card>
        ) : null}

        {(passport?.personal_bests.some((p) => p.time_s) ?? false) ? (
          <Card>
            <View style={styles.inlineRow}>
              <Trophy size={16} color={colors.warning} />
              <Text style={[TYPO.heading, { color: colors.textPrimary }]}>官方完赛 PB</Text>
            </View>
            <View style={styles.pbGrid}>
              {passport!.personal_bests
                .filter((p) => p.time_s)
                .map((pb) => (
                  <View key={pb.distance_category} style={[styles.pbTile, { backgroundColor: colors.surfaceAlt }]}>
                    <Text style={[TYPO.sm, { color: colors.textMuted }]}>
                      {DISTANCE_LABELS[pb.distance_category] ?? pb.distance_category}
                    </Text>
                    <Text style={[TYPO.heading, styles.tabular, { color: colors.textPrimary, marginTop: 2 }]}>
                      {formatClockTime(pb.time_s)}
                    </Text>
                    <Text style={[styles.pbMeta, { color: colors.textSecondary }]} numberOfLines={1}>
                      {pb.event_name || ""}
                    </Text>
                  </View>
                ))}
            </View>
          </Card>
        ) : null}

        {(passport?.lit_cities.length ?? 0) > 0 ? (
          <Card>
            <View style={styles.inlineRow}>
              <MapPin size={16} color={colors.success} />
              <Text style={[TYPO.heading, { color: colors.textPrimary }]}>已点亮城市</Text>
            </View>
            <View style={styles.chipWrap}>
              {passport!.lit_cities.map((c) => (
                <View
                  key={`${c.city_zh}-${c.country_code ?? ""}`}
                  style={[styles.cityChip, { backgroundColor: colors.surfaceAlt, borderColor: colors.border }]}
                >
                  <Text style={[TYPO.sm, { color: colors.textPrimary, fontWeight: "600" }]}>
                    {c.city_zh} ×{c.count}
                  </Text>
                </View>
              ))}
            </View>
          </Card>
        ) : null}

        <Card>
          <Text style={[TYPO.heading, { color: colors.textPrimary, marginBottom: 10 }]}>
            完赛印章墙（{passport?.stamps.length ?? 0}）
          </Text>
          {(passport?.stamps.length ?? 0) === 0 ? (
            <Text style={[TYPO.body, { color: colors.textMuted, lineHeight: 21 }]}>
              暂无完赛记录，点右上角登记
            </Text>
          ) : (
            <View style={{ gap: 10 }}>
              {passport!.stamps.map((s) => {
                const badges = [
                  ...(s.a1_certified ? ["CAA_A1"] : []),
                  ...s.series,
                  ...s.certifications.filter((c) => c !== "CAA_A1"),
                ].slice(0, 3);
                return (
                  <View
                    key={s.id}
                    style={[styles.stampCard, { backgroundColor: colors.surfaceAlt, borderColor: colors.border }]}
                  >
                    <View style={styles.rowBetween}>
                      <Text style={[TYPO.body, { color: colors.textPrimary, fontWeight: "700", flex: 1 }]}>
                        {s.event_name}
                      </Text>
                      <Pressable onPress={() => handleDelete(s.id, s.event_name)} style={{ padding: 4 }}>
                        <Trash2 size={14} color={colors.textMuted} />
                      </Pressable>
                    </View>
                    <View style={styles.rowBetween}>
                      <Text style={[TYPO.heading, styles.tabular, { color: colors.accent }]}>
                        {formatClockTime(s.time_s)}
                      </Text>
                      <Text style={[TYPO.sm, styles.tabular, { color: colors.textSecondary }]}>
                        {DISTANCE_LABELS[s.distance_category] ?? s.distance_category} · {s.race_date}
                      </Text>
                    </View>
                    <Text style={[TYPO.sm, { color: colors.textMuted }]}>
                      {[
                        s.city_zh ? `${s.city_zh}${s.country_zh ? ` · ${s.country_zh}` : ""}` : null,
                        s.bib_number ? `号码布 ${s.bib_number}` : null,
                        s.gun_time_s ? `枪声 ${formatClockTime(s.gun_time_s)}` : null,
                      ]
                        .filter(Boolean)
                        .join(" · ") || "已归档至赛事护照"}
                    </Text>
                    {badges.length > 0 ? (
                      <View style={styles.chipWrap}>
                        {badges.map((b) => (
                          <View
                            key={b}
                            style={[styles.badge, { backgroundColor: colors.surface, borderColor: colors.border }]}
                          >
                            <Text style={[styles.badgeText, { color: colors.textPrimary }]}>
                              {formatCertLabel(b)}
                            </Text>
                          </View>
                        ))}
                      </View>
                    ) : null}
                    {s.notes ? (
                      <Text style={[TYPO.sm, { color: colors.textSecondary, marginTop: 2 }]}>{s.notes}</Text>
                    ) : null}
                  </View>
                );
              })}
            </View>
          )}
        </Card>
      </ScrollView>

      <LogRaceResultSheet
        visible={sheetOpen}
        onClose={() => setSheetOpen(false)}
        onSaved={() => void loadPassport()}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  scroll: { padding: 16, gap: 14, paddingBottom: 32 },
  tabular: { fontVariant: ["tabular-nums"] },
  rowBetween: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: 8 },
  inlineRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  addBtn: { flexDirection: "row", alignItems: "center", gap: 4, paddingHorizontal: 11, paddingVertical: 7, borderRadius: 999 },
  kpiGrid: { flexDirection: "row", marginTop: 14, paddingTop: 14, borderTopWidth: StyleSheet.hairlineWidth },
  kpiCell: { flex: 1, alignItems: "center", gap: 2 },
  track: { height: 6, borderRadius: 3, marginTop: 6, overflow: "hidden" },
  fill: { height: "100%", borderRadius: 3 },
  pbGrid: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 10 },
  pbTile: { width: "48%", borderRadius: 10, padding: 10 },
  pbMeta: { fontSize: 11, marginTop: 2 },
  chipWrap: { flexDirection: "row", flexWrap: "wrap", gap: 6, marginTop: 8 },
  cityChip: { borderWidth: StyleSheet.hairlineWidth, borderRadius: 8, paddingHorizontal: 9, paddingVertical: 5 },
  stampCard: { borderWidth: StyleSheet.hairlineWidth, borderRadius: 10, padding: 12, gap: 6 },
  badge: { borderWidth: StyleSheet.hairlineWidth, borderRadius: 6, paddingHorizontal: 7, paddingVertical: 3 },
  badgeText: { fontSize: 11, fontWeight: "600" },
});
