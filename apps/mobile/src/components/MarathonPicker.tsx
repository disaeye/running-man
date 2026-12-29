import React, { useCallback, useEffect, useState } from "react";
import {
  ActivityIndicator,
  Linking,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { Award, Calendar, ExternalLink, MapPin, RefreshCw, Search } from "lucide-react-native";
import { useTheme } from "../theme/ThemeProvider";
import { TYPO } from "../theme/tokens";
import { useToast } from "./motion/ToastProvider";
import { apiJson } from "../services/api-client";
import {
  DISTANCE_FILTERS,
  DISTANCE_LABELS,
  TIER_FILTERS,
  formatCertLabel,
  formatCourseProfile,
  formatDateStatus,
  type DistanceFilterKey,
  type MarathonEditionItem,
  type MarathonEventItem,
  type TierFilterKey,
} from "../core/marathons";

export interface MarathonSelection {
  readonly event: MarathonEventItem;
  readonly edition: MarathonEditionItem | null;
}

interface Props {
  readonly selectedEventKey: string | null;
  readonly selectedEditionId: string | null;
  readonly onSelect: (selection: MarathonSelection) => void;
  readonly upcomingOnly?: boolean;
}

export function MarathonPicker({
  selectedEventKey,
  selectedEditionId,
  onSelect,
  upcomingOnly = false,
}: Props) {
  const { colors } = useTheme();
  const { showToast } = useToast();
  const [syncingAll, setSyncingAll] = useState(false);
  const [refreshingLive, setRefreshingLive] = useState(false);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<TierFilterKey>("all");
  const [distFilter, setDistFilter] = useState<DistanceFilterKey>("all");
  const [events, setEvents] = useState<MarathonEventItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadEvents = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams();
      if (query.trim()) params.set("q", query.trim());
      if (filter === "WMM" || filter === "CMM") params.set("series", filter);
      else if (filter !== "all") params.set("certification", filter);
      if (distFilter !== "all") params.set("distance", distFilter);
      if (upcomingOnly) params.set("upcoming_only", "true");
      const qs = params.toString();
      const rows = await apiJson<MarathonEventItem[]>(`/marathons${qs ? `?${qs}` : ""}`);
      setEvents(rows ?? []);
    } catch (err) {
      setError(err instanceof Error ? err.message : "加载赛事库失败");
    } finally {
      setLoading(false);
    }
  }, [query, filter, distFilter, upcomingOnly]);

  useEffect(() => {
    const timer = setTimeout(() => {
      void loadEvents();
    }, 220);
    return () => clearTimeout(timer);
  }, [loadEvents]);


  const handleSyncCatalog = async () => {
    setSyncingAll(true);
    try {
      const res = await apiJson<{ events_upserted: number; editions_upserted: number }>("/marathons/sync", {
        method: "POST",
      });
      showToast(`赛事库已同步：${res.events_upserted} 场赛事 / ${res.editions_upserted} 届档期`, "success");
      await loadEvents();
    } catch (err) {
      showToast(err instanceof Error ? err.message : "同步赛事库失败", "error");
    } finally {
      setSyncingAll(false);
    }
  };

  const handleRefreshLive = async (ev: MarathonEventItem) => {
    setRefreshingLive(true);
    try {
      const res = await apiJson<{ status: string; message: string }>(
        `/marathons/${encodeURIComponent(ev.event_key)}/refresh`,
        { method: "POST" },
      );
      showToast(res.message, res.status === "updated" ? "success" : "info");
      await loadEvents();
    } catch (err) {
      showToast(err instanceof Error ? err.message : "联网查询官网失败", "error");
    } finally {
      setRefreshingLive(false);
    }
  };

  const selectedEvent = events.find((e) => e.event_key === selectedEventKey) ?? null;

  const pickEvent = (ev: MarathonEventItem) => {
    const defaultEdition = ev.next_edition ?? ev.editions[0] ?? null;
    onSelect({ event: ev, edition: defaultEdition });
  };

  return (
    <View style={styles.wrap}>
      <View style={styles.searchRow}>
        <View style={[styles.searchBox, { flex: 1, backgroundColor: colors.surfaceAlt, borderColor: colors.border }]}>
          <Search size={15} color={colors.textMuted} />
          <TextInput
            value={query}
            onChangeText={setQuery}
            placeholder="搜索赛事名、城市或英文名（如 东京 / 上海）"
            placeholderTextColor={colors.textMuted}
            style={[styles.searchInput, { color: colors.textPrimary }]}
          />
        </View>
        <Pressable
          disabled={syncingAll}
          onPress={() => void handleSyncCatalog()}
          style={[styles.syncBtn, { backgroundColor: colors.surfaceAlt, borderColor: colors.border, opacity: syncingAll ? 0.6 : 1 }]}
          accessibilityLabel="同步赛事库"
        >
          <RefreshCw size={14} color={colors.accent} />
          <Text style={[TYPO.sm, { color: colors.accent, fontWeight: "700" }]}>
            {syncingAll ? "同步中" : "刷新库"}
          </Text>
        </Pressable>
      </View>

      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filterRow}>
        {DISTANCE_FILTERS.map((d) => {
          const active = distFilter === d.key;
          return (
            <Pressable
              key={d.key}
              onPress={() => setDistFilter(d.key)}
              style={[
                styles.filterChip,
                { backgroundColor: active ? colors.accent : colors.surfaceAlt, borderColor: active ? colors.accent : colors.border },
              ]}
            >
              <Text style={[TYPO.sm, { color: active ? colors.onAccent : colors.textSecondary, fontWeight: "600" }]}>
                {d.label}
              </Text>
            </Pressable>
          );
        })}
      </ScrollView>

      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filterRow}>
        {TIER_FILTERS.map((f) => {
          const active = filter === f.key;
          return (
            <Pressable
              key={f.key}
              onPress={() => setFilter(f.key)}
              style={[
                styles.filterChip,
                {
                  backgroundColor: active ? colors.accentSoft : colors.surfaceAlt,
                  borderColor: active ? colors.accent : colors.border,
                },
              ]}
            >
              <Text style={[TYPO.sm, { color: active ? colors.accent : colors.textSecondary, fontWeight: "600" }]}>
                {f.label}
              </Text>
            </Pressable>
          );
        })}
      </ScrollView>

      {loading ? (
        <View style={styles.centerRow}>
          <ActivityIndicator size="small" color={colors.accent} />
          <Text style={[TYPO.sm, { color: colors.textMuted }]}>正在检索赛事库...</Text>
        </View>
      ) : error ? (
        <Text style={[TYPO.sm, { color: colors.danger }]}>{error}</Text>
      ) : events.length === 0 ? (
        <Text style={[TYPO.sm, { color: colors.textMuted }]}>未找到匹配赛事，可更换关键词或切换自定义赛事。</Text>
      ) : (
        <View style={styles.list}>
          {events.slice(0, 24).map((ev) => {
            const active = ev.event_key === selectedEventKey;
            const badges = [...ev.series, ...ev.certifications].slice(0, 3);
            return (
              <Pressable
                key={ev.event_key}
                onPress={() => pickEvent(ev)}
                style={[
                  styles.eventCard,
                  {
                    backgroundColor: active ? colors.accentSoft : colors.surfaceAlt,
                    borderColor: active ? colors.accent : colors.border,
                  },
                ]}
              >
                <View style={styles.rowBetween}>
                  <Text style={[TYPO.body, { color: colors.textPrimary, fontWeight: "700", flex: 1 }]}>
                    {ev.name_zh}
                  </Text>
                  {ev.typical_month ? (
                    <Text style={[TYPO.sm, { color: colors.textMuted }]}>常年 {ev.typical_month} 月</Text>
                  ) : null}
                </View>

                <View style={styles.metaRow}>
                  <MapPin size={12} color={colors.textMuted} />
                  <Text style={[TYPO.sm, { color: colors.textSecondary }]}>
                    {ev.city_zh} · {ev.country_zh}
                  </Text>
                  {ev.distances.length > 0 ? (
                    <Text style={[TYPO.sm, { color: colors.textMuted }]}>
                      · {ev.distances.map((d) => DISTANCE_LABELS[d] ?? d).join("/")}
                    </Text>
                  ) : null}
                </View>

                {badges.length > 0 ? (
                  <View style={styles.badgeRow}>
                    {badges.map((code) => (
                      <View
                        key={code}
                        style={[styles.badge, { backgroundColor: colors.surface, borderColor: colors.border }]}
                      >
                        <Award size={11} color={colors.warning} />
                        <Text style={[styles.badgeText, { color: colors.textPrimary }]}>
                          {formatCertLabel(code)}
                        </Text>
                      </View>
                    ))}
                  </View>
                ) : null}
              </Pressable>
            );
          })}
        </View>
      )}

      {selectedEvent ? (
        <View style={[styles.editionBox, { backgroundColor: colors.surfaceAlt, borderColor: colors.accent }]}>
          <View style={styles.rowBetween}>
            <View style={styles.metaRow}>
              <Calendar size={14} color={colors.accent} />
              <Text style={[TYPO.body, { color: colors.textPrimary, fontWeight: "700" }]}>
                选择届数 / 年份（{selectedEvent.name_zh}）
              </Text>
            </View>
            <View style={styles.metaRow}>
              <Pressable
                disabled={refreshingLive}
                onPress={() => void handleRefreshLive(selectedEvent)}
                style={styles.linkBtn}
              >
                <RefreshCw size={12} color={colors.accent} />
                <Text style={[TYPO.sm, { color: colors.accent, fontWeight: "700" }]}>
                  {refreshingLive ? "查官网中..." : "查官网定档"}
                </Text>
              </Pressable>
              {selectedEvent.official_url ? (
                <Pressable
                  onPress={() => void Linking.openURL(selectedEvent.official_url!)}
                  style={styles.linkBtn}
                >
                  <Text style={[TYPO.sm, { color: colors.textSecondary, fontWeight: "600" }]}>官网</Text>
                  <ExternalLink size={12} color={colors.textSecondary} />
                </Pressable>
              ) : null}
            </View>
          </View>


          {(selectedEvent.elevation_m != null ||
            selectedEvent.elevation_gain_m != null ||
            selectedEvent.course_profile ||
            selectedEvent.cutoff_hours != null ||
            selectedEvent.course_summary) ? (
            <View style={[styles.courseBox, { backgroundColor: colors.surface, borderColor: colors.border }]}>
              <Text style={[TYPO.sm, styles.tabular, { color: colors.textPrimary, fontWeight: "600" }]}>
                {[
                  selectedEvent.course_profile ? formatCourseProfile(selectedEvent.course_profile) : null,
                  selectedEvent.elevation_m != null ? `海拔 ${selectedEvent.elevation_m}m` : null,
                  selectedEvent.elevation_gain_m != null ? `爬升 +${selectedEvent.elevation_gain_m}m` : null,
                  selectedEvent.cutoff_hours != null ? `关门 ${selectedEvent.cutoff_hours}h` : null,
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </Text>
              {selectedEvent.course_summary ? (
                <Text style={[styles.editionDate, { color: colors.textSecondary, lineHeight: 16 }]}>
                  路线：{selectedEvent.course_summary}
                </Text>
              ) : null}
            </View>
          ) : null}

          {selectedEvent.editions.length > 0 ? (
            <View style={styles.editionGrid}>
              {selectedEvent.editions.map((ed) => {
                const active = ed.edition_id === selectedEditionId;
                return (
                  <Pressable
                    key={ed.edition_id}
                    onPress={() => onSelect({ event: selectedEvent, edition: ed })}
                    style={[
                      styles.editionChip,
                      {
                        backgroundColor: active ? colors.accent : colors.surface,
                        borderColor: active ? colors.accent : colors.border,
                      },
                    ]}
                  >
                    <Text
                      style={[
                        TYPO.sm,
                        styles.tabular,
                        { color: active ? colors.onAccent : colors.textPrimary, fontWeight: "700" },
                      ]}
                    >
                      {ed.year} 届
                    </Text>
                    <Text
                      style={[
                        styles.editionDate,
                        styles.tabular,
                        { color: active ? colors.onAccent : colors.textSecondary },
                      ]}
                    >
                      {ed.race_date ?? (selectedEvent.typical_month ? `预计 ${selectedEvent.typical_month} 月` : "暂未定档")} · {formatDateStatus(ed.date_status)}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          ) : (
            <Text style={[TYPO.sm, { color: colors.textMuted, marginTop: 6 }]}>
              该赛事暂未录入具体年份届次，可在下方手动填写日期。
            </Text>
          )}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: 10 },
  tabular: { fontVariant: ["tabular-nums"] },
  searchRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  syncBtn: { flexDirection: "row", alignItems: "center", gap: 4, borderWidth: 1, borderRadius: 10, paddingHorizontal: 10, paddingVertical: 10 },
  searchBox: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  searchInput: { flex: 1, fontSize: 13, paddingVertical: 2 },
  filterRow: { gap: 8, paddingVertical: 2 },
  filterChip: { paddingHorizontal: 11, paddingVertical: 6, borderRadius: 999, borderWidth: 1 },
  centerRow: { flexDirection: "row", alignItems: "center", gap: 8, paddingVertical: 10 },
  list: { gap: 8 },
  eventCard: { borderWidth: 1, borderRadius: 10, padding: 10, gap: 6 },
  rowBetween: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: 8 },
  metaRow: { flexDirection: "row", alignItems: "center", gap: 5, flexWrap: "wrap" },
  badgeRow: { flexDirection: "row", flexWrap: "wrap", gap: 6, marginTop: 2 },
  badge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderRadius: 6,
    borderWidth: StyleSheet.hairlineWidth,
  },
  badgeText: { fontSize: 11, fontWeight: "600" },
  editionBox: { borderWidth: 1, borderRadius: 10, padding: 10, gap: 8 },
  editionGrid: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  editionChip: { borderWidth: 1, borderRadius: 8, paddingHorizontal: 10, paddingVertical: 7, minWidth: "46%" },
  editionDate: { fontSize: 11, marginTop: 2 },
  linkBtn: { flexDirection: "row", alignItems: "center", gap: 4 },
  courseBox: { borderWidth: StyleSheet.hairlineWidth, borderRadius: 8, padding: 8, gap: 4 },
});
