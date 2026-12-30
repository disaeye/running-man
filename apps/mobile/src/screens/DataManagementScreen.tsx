import React, { useCallback, useEffect, useRef, useState } from "react";
import { RefreshControl, ScrollView, StyleSheet, Text, View } from "react-native";
import { useAppData } from "../context/AppDataContext";
import { useTheme } from "../theme/ThemeProvider";
import { TYPO } from "../theme/tokens";
import { useToast } from "../components/motion/ToastProvider";
import { Card } from "../components/Card";
import { PressableScale } from "../components/motion/PressableScale";
import { SyncJobPanel } from "../components/SyncJobPanel";
import { DataDiagnosticsCard } from "../components/DataDiagnosticsCard";
import { DataSourceRoutingCard } from "../components/DataSourceRoutingCard";
import { clearAllCache, getCacheStats } from "../storage/db";
import { apiJson, flushPendingMutations } from "../services/api-client";
import {
  formatSyncSummaryLine,
  getSyncStatusMeta,
  isSyncJobActive,
  type IntegrationDetail,
  type SourceCoverage,
  type SyncJob,
  type SyncRun,
} from "../core/sync-progress";

function formatShortTime(iso?: string | null): string {
  if (!iso) return "--";
  return iso.slice(0, 16).replace("T", " ");
}

export function DataManagementScreen() {
  const { colors } = useTheme();
  const { summary, pendingCount, lastUpdatedAt, refresh } = useAppData();
  const { showToast } = useToast();

  const [cacheInfo, setCacheInfo] = useState<{ keys: number; lastUpdatedAt: number | null }>({
    keys: 0,
    lastUpdatedAt: null,
  });
  const [integration, setIntegration] = useState<IntegrationDetail | null>(null);
  const [coverage, setCoverage] = useState<SourceCoverage | null>(null);
  const [activeJob, setActiveJob] = useState<SyncJob | null>(null);
  const [runs, setRuns] = useState<SyncRun[]>([]);
  const [pullRefreshing, setPullRefreshing] = useState(false);
  const [startingSync, setStartingSync] = useState(false);
  const [busyAction, setBusyAction] = useState(false);

  const pollTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const mountedRef = useRef(true);

  const stopPolling = useCallback(() => {
    if (pollTimerRef.current) {
      clearTimeout(pollTimerRef.current);
      pollTimerRef.current = null;
    }
  }, []);

  const loadStats = useCallback(async () => {
    const stats = await getCacheStats().catch(() => ({ keys: 0, lastUpdatedAt: null }));
    if (mountedRef.current) setCacheInfo(stats);
  }, []);

  const loadTelemetry = useCallback(async () => {
    try {
      const [integRes, covRes, curJobRes, runsRes] = await Promise.all([
        apiJson<IntegrationDetail>("/integrations/intervals_icu").catch(() => null),
        apiJson<SourceCoverage>("/integrations/intervals_icu/coverage").catch(() => null),
        apiJson<SyncJob | null>("/integrations/intervals_icu/jobs/current").catch(() => null),
        apiJson<SyncRun[]>("/integrations/sync-runs").catch(() => []),
      ]);
      if (!mountedRef.current) return;
      if (integRes) setIntegration(integRes);
      if (covRes) setCoverage(covRes);
      if (curJobRes) setActiveJob(curJobRes);
      setRuns(Array.isArray(runsRes) ? runsRes.slice(0, 6) : []);
    } catch {
      // silent fallback
    }
  }, []);

  const pollJob = useCallback(
    async (jobId: string) => {
      stopPolling();
      try {
        const job = await apiJson<SyncJob>(`/integrations/intervals_icu/jobs/${jobId}`);
        if (!mountedRef.current) return;
        setActiveJob(job);

        if (isSyncJobActive(job.status)) {
          pollTimerRef.current = setTimeout(() => {
            void pollJob(jobId);
          }, 1200);
          return;
        }

        await Promise.all([flushPendingMutations().catch(() => null), refresh(), loadTelemetry(), loadStats()]);
        const meta = getSyncStatusMeta(job.status);
        if (meta.tone === "success" || meta.tone === "warning") {
          showToast(`${meta.label}：${formatSyncSummaryLine(job)}`, "success");
        } else if (meta.tone === "danger") {
          showToast(job.error || "同步失败，请查看异常详情", "error");
        } else {
          showToast("同步任务已取消", "info");
        }
      } catch (err) {
        if (!mountedRef.current) return;
        showToast(err instanceof Error ? err.message : "同步进度拉取中断", "error");
      }
    },
    [stopPolling, refresh, loadTelemetry, loadStats, showToast],
  );

  useEffect(() => {
    mountedRef.current = true;
    void Promise.all([loadTelemetry(), loadStats()]);
    return () => {
      mountedRef.current = false;
      stopPolling();
    };
  }, [loadTelemetry, loadStats, stopPolling]);

  useEffect(() => {
    void loadStats();
  }, [lastUpdatedAt, loadStats]);

  useEffect(() => {
    if (activeJob && isSyncJobActive(activeJob.status) && !pollTimerRef.current) {
      pollTimerRef.current = setTimeout(() => {
        void pollJob(activeJob.id);
      }, 1200);
    }
  }, [activeJob, pollJob]);

  const handleStartSync = async () => {
    if (startingSync || (activeJob && isSyncJobActive(activeJob.status))) return;
    setStartingSync(true);
    try {
      const job = await apiJson<SyncJob>("/integrations/intervals_icu/sync", {
        method: "POST",
        body: "{}",
      });
      if (!mountedRef.current) return;
      setActiveJob(job);
      void pollJob(job.id);
    } catch (err) {
      showToast(err instanceof Error ? err.message : "启动同步失败，请检查网络或连接状态", "error");
    } finally {
      if (mountedRef.current) setStartingSync(false);
    }
  };

  const handleCancelJob = async (jobId: string) => {
    setBusyAction(true);
    try {
      const updated = await apiJson<SyncJob>(`/integrations/intervals_icu/jobs/${jobId}/cancel`, {
        method: "POST",
        body: "{}",
      });
      if (mountedRef.current) setActiveJob(updated);
    } catch (err) {
      showToast(err instanceof Error ? err.message : "取消失败", "error");
    } finally {
      if (mountedRef.current) setBusyAction(false);
    }
  };

  const handleRetryJob = async (jobId: string) => {
    setBusyAction(true);
    try {
      const res = await apiJson<{ kind?: string; retried?: number; failed?: number }>(
        `/integrations/intervals_icu/jobs/${jobId}/retry`,
        { method: "POST", body: "{}" },
      );
      await Promise.all([refresh(), loadTelemetry(), loadStats()]);
      const retried = res.retried ?? 0;
      const failed = res.failed ?? 0;
      showToast(
        failed > 0
          ? `已重试 ${retried} 项，仍有 ${failed} 项失败`
          : `重试完成：成功恢复 ${retried} 项`,
        failed > 0 ? "error" : "success",
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : "重试失败", "error");
    } finally {
      if (mountedRef.current) setBusyAction(false);
    }
  };

  const handleFlushQueue = async () => {
    const res = await flushPendingMutations();
    await refresh();
    showToast(`离线队列已提交 ${res.flushed} 条，剩余 ${res.remaining} 条`, "success");
  };

  const handleClearCache = async () => {
    await clearAllCache();
    await loadStats();
    showToast("本地缓存已清空，下拉刷新即可重新加载", "info");
  };

  const connected = integration?.connected ?? summary?.integration?.connected ?? false;
  const lastSyncAt = integration?.last_sync_at ?? summary?.integration?.last_sync_at;
  const isRunning = Boolean(activeJob && isSyncJobActive(activeJob.status));

  return (
    <ScrollView
      style={[styles.root, { backgroundColor: colors.bg }]}
      contentContainerStyle={styles.scroll}
      refreshControl={
        <RefreshControl
          refreshing={pullRefreshing}
          onRefresh={() => { setPullRefreshing(true); void Promise.all([loadTelemetry(), loadStats(), refresh({ silent: true, force: true })]).finally(() => { if (mountedRef.current) setPullRefreshing(false); }); }}
          tintColor={colors.accent}
        />
      }
    >
      <Card>
        <View style={styles.rowBetween}>
          <Text style={[TYPO.heading, { color: colors.textPrimary }]}>Intervals.icu 数据源</Text>
          <Text
            style={[
              TYPO.sm,
              { color: connected ? colors.success : colors.textMuted, fontWeight: "700" },
            ]}
          >
            {connected ? "已连接" : "未连接"}
          </Text>
        </View>

        <View style={styles.metaStack}>
          <Text style={[TYPO.sm, styles.tabular, { color: colors.textSecondary }]}>
            最近同步：{formatShortTime(lastSyncAt)}
          </Text>
          <Text style={[TYPO.sm, styles.tabular, { color: colors.textSecondary }]}>
            已入库活动：{coverage?.activity_count ?? 0} 条
            {coverage?.first_activity_date && coverage?.last_activity_date
              ? `（${coverage.first_activity_date} ~ ${coverage.last_activity_date}）`
              : ""}
          </Text>
          {integration?.last_sync_error && !activeJob ? (
            <Text style={[TYPO.sm, { color: colors.danger }]}>
              上次异常：{integration.last_sync_error}
            </Text>
          ) : null}
        </View>

        {activeJob ? (
          <SyncJobPanel
            job={activeJob}
            busyAction={busyAction}
            onCancel={(id) => void handleCancelJob(id)}
            onRetry={(id) => void handleRetryJob(id)}
          />
        ) : null}

        <PressableScale
          disabled={startingSync || isRunning}
          onPress={() => void handleStartSync()}
          style={[
            styles.btn,
            {
              backgroundColor: isRunning ? colors.surfaceAlt : colors.accent,
              borderColor: isRunning ? colors.border : colors.accent,
              borderWidth: 1,
              marginTop: 14,
            },
          ]}
        >
          <Text
            style={[
              TYPO.body,
              { color: isRunning ? colors.textSecondary : colors.onAccent, fontWeight: "700" },
            ]}
          >
            {startingSync ? "正在建立同步任务…" : isRunning ? "同步进行中（实时轮询进度）" : "立即同步 Intervals.icu"}
          </Text>
        </PressableScale>
      </Card>

      <DataSourceRoutingCard onSynced={async () => { await Promise.all([refresh({ silent: true, force: true }), loadTelemetry(), loadStats()]); }} />

      <DataDiagnosticsCard />

      {runs.length > 0 ? (
        <Card>
          <Text style={[TYPO.heading, { color: colors.textPrimary, marginBottom: 10 }]}>最近同步记录</Text>
          {runs.map((run, idx) => {
            const meta = getSyncStatusMeta(run.status);
            const toneColor =
              meta.tone === "success"
                ? colors.success
                : meta.tone === "danger"
                  ? colors.danger
                  : meta.tone === "warning"
                    ? colors.warning
                    : colors.textMuted;
            return (
              <View
                key={run.id}
                style={[
                  styles.runRow,
                  idx > 0 && { borderTopWidth: 1, borderTopColor: colors.border },
                ]}
              >
                <View style={styles.rowBetween}>
                  <Text style={[TYPO.sm, styles.tabular, { color: colors.textPrimary, fontWeight: "600" }]}>
                    {formatShortTime(run.started_at)}
                  </Text>
                  <Text style={[TYPO.sm, { color: toneColor, fontWeight: "700" }]}>{meta.label}</Text>
                </View>
                <Text style={[TYPO.sm, styles.tabular, { color: colors.textMuted, marginTop: 3 }]}>
                  活动 {run.activities_seen ?? 0} / 入库 {run.activities_upserted ?? 0} · 明细流{" "}
                  {run.streams_inserted ?? 0} · 恢复 {run.wellness_seen ?? 0} 天
                </Text>
                {run.error_summary ? (
                  <Text style={[TYPO.sm, { color: colors.danger, marginTop: 3 }]}>
                    {run.error_summary}
                  </Text>
                ) : null}
              </View>
            );
          })}
        </Card>
      ) : null}

      <Card>
        <Text style={[TYPO.heading, { color: colors.textPrimary }]}>本地缓存与离线队列</Text>
        <View style={styles.metaStack}>
          <Text style={[TYPO.sm, styles.tabular, { color: colors.textSecondary }]}>
            本地缓存快照：{cacheInfo.keys} 项 · 待补发离线提交：{pendingCount} 条
          </Text>
        </View>
        <View style={styles.btnRow}>
          <PressableScale
            onPress={() => void handleFlushQueue()}
            style={[styles.btnOutline, { borderColor: colors.border }]}
          >
            <Text style={[TYPO.sm, { color: colors.textPrimary, fontWeight: "600" }]}>重试离线队列</Text>
          </PressableScale>
          <PressableScale
            onPress={() => void handleClearCache()}
            style={[styles.btnOutline, { borderColor: colors.danger }]}
          >
            <Text style={[TYPO.sm, { color: colors.danger, fontWeight: "600" }]}>清空本地缓存</Text>
          </PressableScale>
        </View>
      </Card>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  scroll: { padding: 16, gap: 14, paddingBottom: 32 },
  rowBetween: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 },
  metaStack: { gap: 4, marginTop: 8 },
  tabular: { fontVariant: ["tabular-nums"] },
  btn: { paddingVertical: 13, borderRadius: 12, alignItems: "center" },
  btnRow: { flexDirection: "row", gap: 10, marginTop: 12 },
  btnOutline: { flex: 1, paddingVertical: 11, borderRadius: 10, borderWidth: 1, alignItems: "center" },
  runRow: { paddingVertical: 10 },
});
