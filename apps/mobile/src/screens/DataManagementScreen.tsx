import React, { useEffect, useState } from "react";
import { Alert, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { useAppData } from "../context/AppDataContext";
import { useTheme } from "../theme/ThemeProvider";
import { Card } from "../components/Card";
import { clearAllCache, getCacheStats } from "../storage/db";
import { apiJson, flushPendingMutations } from "../services/api-client";

export function DataManagementScreen() {
  const { colors } = useTheme();
  const { summary, pendingCount, lastUpdatedAt, refresh } = useAppData();
  const [cacheInfo, setCacheInfo] = useState<{ keys: number; lastUpdatedAt: number | null }>({
    keys: 0,
    lastUpdatedAt: null,
  });
  const [syncing, setSyncing] = useState(false);

  const loadStats = async () => {
    const stats = await getCacheStats().catch(() => ({ keys: 0, lastUpdatedAt: null }));
    setCacheInfo(stats);
  };

  useEffect(() => {
    void loadStats();
  }, [lastUpdatedAt]);

  const handleSyncIntervals = async () => {
    setSyncing(true);
    try {
      await apiJson("/integrations/intervals_icu/sync", { method: "POST", body: "{}" });
      await flushPendingMutations();
      await refresh();
      await loadStats();
      Alert.alert("同步已触发", "正在拉取 Intervals.icu 最新训练与恢复数据。");
    } catch (err) {
      Alert.alert("同步失败", err instanceof Error ? err.message : "请检查网络或登录状态");
    } finally {
      setSyncing(false);
    }
  };

  const handleFlushQueue = async () => {
    const res = await flushPendingMutations();
    await refresh();
    Alert.alert("离线队列处理完成", `已提交 ${res.flushed} 条，剩余 ${res.remaining} 条。`);
  };

  const handleClearCache = async () => {
    await clearAllCache();
    await loadStats();
    Alert.alert("本地缓存已清空", "下拉刷新首页即可重新拉取数据。");
  };

  const integ = summary?.integration;

  return (
    <ScrollView style={[styles.root, { backgroundColor: colors.bg }]} contentContainerStyle={styles.scroll}>
      <Card>
        <Text style={[styles.title, { color: colors.textPrimary }]}>Intervals.icu 数据源</Text>
        <Text style={{ color: colors.textSecondary, fontSize: 13, marginTop: 6 }}>
          连接状态：{integ?.connected ? "已连接" : "未连接"}
        </Text>
        <Text style={{ color: colors.textMuted, fontSize: 13, marginTop: 4 }}>
          最近同步：{integ?.last_sync_at ? integ.last_sync_at.slice(0, 19).replace("T", " ") : "--"}
        </Text>
        <Pressable
          disabled={syncing}
          onPress={() => void handleSyncIntervals()}
          style={[styles.btn, { backgroundColor: colors.accent, marginTop: 12 }]}
        >
          <Text style={{ color: colors.onAccent, fontWeight: "700" }}>
            {syncing ? "同步中..." : "立即同步 Intervals.icu"}
          </Text>
        </Pressable>
      </Card>

      <Card>
        <Text style={[styles.title, { color: colors.textPrimary }]}>本地 SQLite 存储与离线队列</Text>
        <Text style={{ color: colors.textSecondary, fontSize: 13, marginTop: 6 }}>
          本地已缓存快照：{cacheInfo.keys} 项
        </Text>
        <Text style={{ color: colors.textSecondary, fontSize: 13, marginTop: 4 }}>
          待补发离线提交：{pendingCount} 条（RPE / 计划调整）
        </Text>
        <View style={styles.btnRow}>
          <Pressable
            onPress={() => void handleFlushQueue()}
            style={[styles.btnOutline, { borderColor: colors.border }]}
          >
            <Text style={{ color: colors.textPrimary, fontWeight: "600", fontSize: 13 }}>重试离线队列</Text>
          </Pressable>
          <Pressable
            onPress={() => void handleClearCache()}
            style={[styles.btnOutline, { borderColor: colors.danger }]}
          >
            <Text style={{ color: colors.danger, fontWeight: "600", fontSize: 13 }}>清空本地缓存</Text>
          </Pressable>
        </View>
      </Card>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  scroll: { padding: 16, gap: 12 },
  title: { fontSize: 16, fontWeight: "700" },
  btn: { paddingVertical: 12, borderRadius: 10, alignItems: "center" },
  btnRow: { flexDirection: "row", gap: 10, marginTop: 12 },
  btnOutline: { flex: 1, paddingVertical: 10, borderRadius: 10, borderWidth: 1, alignItems: "center" },
});
