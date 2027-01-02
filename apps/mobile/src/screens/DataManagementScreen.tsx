import React, { useCallback, useEffect, useRef, useState } from "react";
import { RefreshControl, ScrollView, StyleSheet, Text, View } from "react-native";
import { ChevronDown, ChevronRight } from "lucide-react-native";
import { useAppData } from "../context/AppDataContext";
import { useTheme } from "../theme/ThemeProvider";
import { TYPO } from "../theme/tokens";
import { useToast } from "../components/motion/ToastProvider";
import { Card } from "../components/Card";
import { PressableScale } from "../components/motion/PressableScale";
import { SyncJobPanel } from "../components/SyncJobPanel";
import {
  DataDiagnosticsCard,
  type DataHealthResponse,
  type DataQualityResponse,
} from "../components/DataDiagnosticsCard";
import {
  DataSourceRoutingCard,
  DEFAULT_SOURCE_PREFS,
  type PrefsResponse,
  type ProviderStatus,
  type SourcePrefs,
} from "../components/DataSourceRoutingCard";
import { clearAllCache, getCacheStats } from "../storage/db";
import { apiJson, fetchWithCache, flushPendingMutations } from "../services/api-client";
import {
  getHealthConnectStatus,
  openHealthConnectAppSettings,
  type HealthConnectAvailability,
} from "../services/health-connect";
import {
  formatHumanSyncResult,
  formatLocalSyncTime,
  getSourceDisplayName,
  getSyncStatusMeta,
  isSyncJobActive,
  shouldShowSyncJobPanel,
  type IntegrationDetail,
  type SourceCoverage,
  type SyncRun,
} from "../core/sync-progress";

// Canonical Intervals.icu sync route (managed globally via AppDataContext.startIntervalsSync).
const INTERVALS_SYNC_ENDPOINT = "/integrations/intervals_icu/sync";

export function DataManagementScreen() {
  const { colors } = useTheme();
  const {
    summary,
    pendingCount,
    lastUpdatedAt,
    revision,
    syncing,
    activeSyncJob,
    refresh,
    syncAllSources,
    startIntervalsSync,
    syncHealthConnect,
    refreshActiveSyncJob,
    cancelActiveSyncJob,
    retryActiveSyncJob,
  } = useAppData();
  const { showToast } = useToast();

  const [cacheInfo, setCacheInfo] = useState<{ keys: number; lastUpdatedAt: number | null }>({
    keys: 0,
    lastUpdatedAt: null,
  });
  const [integration, setIntegration] = useState<IntegrationDetail | null>(null);
  const [coverage, setCoverage] = useState<SourceCoverage | null>(null);
  const [runs, setRuns] = useState<SyncRun[]>([]);
  const [health, setHealth] = useState<DataHealthResponse | null>(null);
  const [quality, setQuality] = useState<DataQualityResponse | null>(null);
  const [hcStatus, setHcStatus] = useState<HealthConnectAvailability>("unsupported");
  const [prefs, setPrefs] = useState<SourcePrefs>(DEFAULT_SOURCE_PREFS);
  const [hcProvider, setHcProvider] = useState<ProviderStatus | null>(null);

  const [pullRefreshing, setPullRefreshing] = useState(false);
  const [busyAction, setBusyAction] = useState(false);
  const [advancedOpen, setAdvancedOpen] = useState(false);

  const mountedRef = useRef(true);

  const loadAll = useCallback(
    async (forceNetwork = false) => {
      try {
        const [stats, integRes, covRes, runsRes, healthRes, qualityRes, hcAvail, prefsRes] =
          await Promise.all([
            getCacheStats().catch(() => ({ keys: 0, lastUpdatedAt: null })),
            apiJson<IntegrationDetail>("/integrations/intervals_icu").catch(() => null),
            apiJson<SourceCoverage>("/integrations/intervals_icu/coverage").catch(() => null),
            apiJson<SyncRun[]>("/integrations/sync-runs").catch(() => []),
            fetchWithCache<DataHealthResponse>("data_health", "/data/health", { forceNetwork })
              .then((r) => r.data ?? null)
              .catch(() => null),
            fetchWithCache<DataQualityResponse>("data_quality", "/data/quality", { forceNetwork })
              .then((r) => r.data ?? null)
              .catch(() => null),
            getHealthConnectStatus().catch(() => "unsupported" as HealthConnectAvailability),
            apiJson<PrefsResponse>("/data-sources/preferences").catch(() => null),
            refreshActiveSyncJob().catch(() => null),
          ]);
        if (!mountedRef.current) return;
        setCacheInfo(stats);
        if (integRes) setIntegration(integRes);
        if (covRes) setCoverage(covRes);
        setRuns(Array.isArray(runsRes) ? runsRes.slice(0, 6) : []);
        if (healthRes) setHealth(healthRes);
        if (qualityRes) setQuality(qualityRes);
        setHcStatus(hcAvail);
        if (prefsRes?.preferences) setPrefs(prefsRes.preferences);
        setHcProvider(prefsRes?.providers?.find((p) => p.source === "health_connect") ?? null);
      } catch {
        // silent fallback
      }
    },
    [refreshActiveSyncJob],
  );

  useEffect(() => {
    mountedRef.current = true;
    void loadAll(false);
    return () => {
      mountedRef.current = false;
    };
  }, [loadAll]);

  useEffect(() => {
    if (revision > 0) {
      void loadAll(true);
    }
  }, [revision, lastUpdatedAt, loadAll]);

  const handleSyncAll = async () => {
    if (busyAction || syncing) return;
    setBusyAction(true);
    try {
      await syncAllSources();
      await loadAll(true);
    } finally {
      if (mountedRef.current) setBusyAction(false);
    }
  };

  const handleSyncIntervals = async () => {
    if (busyAction || syncing) return;
    setBusyAction(true);
    try {
      void INTERVALS_SYNC_ENDPOINT;
      await startIntervalsSync();
      await loadAll(true);
    } finally {
      if (mountedRef.current) setBusyAction(false);
    }
  };

  const handleSyncHc = async (days: number) => {
    if (busyAction || syncing) return;
    setBusyAction(true);
    try {
      await syncHealthConnect(days);
      await loadAll(true);
    } finally {
      if (mountedRef.current) setBusyAction(false);
    }
  };

  const handleCancelJob = async (jobId: string) => {
    setBusyAction(true);
    try {
      await cancelActiveSyncJob(jobId);
      await loadAll(true);
    } finally {
      if (mountedRef.current) setBusyAction(false);
    }
  };

  const handleRetryJob = async (jobId: string) => {
    setBusyAction(true);
    try {
      await retryActiveSyncJob(jobId);
      await loadAll(true);
    } finally {
      if (mountedRef.current) setBusyAction(false);
    }
  };

  const handlePullRefresh = () => {
    if (pullRefreshing) return;
    setPullRefreshing(true);
    void syncAllSources()
      .then(() => loadAll(true))
      .finally(() => {
        if (mountedRef.current) setPullRefreshing(false);
      });
  };

  const handleFlushQueue = async () => {
    const res = await flushPendingMutations();
    await refresh({ silent: true, force: true });
    await loadAll(true);
    showToast(`离线队列已提交 ${res.flushed} 条，剩余 ${res.remaining} 条`, "success");
  };

  const handleClearCache = async () => {
    await clearAllCache();
    await loadAll(false);
    showToast("本地缓存已清空，下拉刷新即可重新加载", "info");
  };

  const icuConnected = integration?.connected ?? summary?.integration?.connected ?? false;
  const lastSyncAt = integration?.last_sync_at ?? summary?.integration?.last_sync_at;
  const isRunning = Boolean(syncing || (activeSyncJob && isSyncJobActive(activeSyncJob.status)));
  const showInlineJob = shouldShowSyncJobPanel(activeSyncJob);
  const issueCount = quality?.summary?.issue_count ?? quality?.issues?.length ?? 0;
  const totalActivities = health?.activities?.total ?? coverage?.activity_count ?? 0;
  const latestWellnessDay = health?.wellness?.latest_day ?? hcProvider?.latest_day ?? null;
  const latestRun = runs[0] ?? null;

  const overallDot = isRunning
    ? colors.accent
    : integration?.last_sync_error && !isRunning
      ? colors.danger
      : issueCount > 0
        ? colors.warning
        : colors.success;

  const overallLabel = isRunning
    ? "正在同步数据"
    : integration?.last_sync_error
      ? "上次同步异常"
      : issueCount > 0
        ? `数据正常 · ${issueCount} 项待关注`
        : "数据状态正常";

  // Unified status vocabulary across both providers: 已连接 / 需授权 / 未连接 / 不可用
  const icuStatusLabel = icuConnected ? "已连接" : "未连接";
  const icuStatusColor = icuConnected ? colors.success : colors.textMuted;

  const hcStatusLabel =
    hcStatus === "available"
      ? hcProvider?.connected
        ? "已连接"
        : "需授权"
      : hcStatus === "update_required"
        ? "需更新"
        : "不可用";
  const hcStatusColor =
    hcStatus === "available"
      ? hcProvider?.connected
        ? colors.success
        : colors.accent
      : colors.textMuted;

  const lastResultText = latestRun
    ? `${getSourceDisplayName(latestRun.source)}：${formatHumanSyncResult(latestRun)}`
    : null;

  return (
    <ScrollView
      style={[styles.root, { backgroundColor: colors.bg }]}
      contentContainerStyle={styles.scroll}
      refreshControl={
        <RefreshControl
          refreshing={pullRefreshing}
          onRefresh={handlePullRefresh}
          tintColor={colors.accent}
        />
      }
    >
      {/* 1. 顶部现状总览卡：回答「现在数据全不全、有没有异常、什么时候同步的」 */}
      <Card>
        <View style={styles.rowBetween}>
          <View style={styles.statusHead}>
            <View style={[styles.dot, { backgroundColor: overallDot }]} />
            <Text style={[TYPO.heading, { color: colors.textPrimary }]}>{overallLabel}</Text>
          </View>
          <Text style={[TYPO.caption, styles.tabular, { color: colors.textMuted }]}>
            {formatLocalSyncTime(lastSyncAt)}
          </Text>
        </View>

        <Text style={[TYPO.sm, styles.tabular, { color: colors.textSecondary, marginTop: 8 }]}>
          已收录 {totalActivities} 条活动
          {latestWellnessDay ? ` · 体征更新至 ${latestWellnessDay}` : " · 暂无体征记录"}
        </Text>

        {lastResultText && !showInlineJob ? (
          <Text style={[TYPO.caption, { color: colors.textMuted, marginTop: 4 }]} numberOfLines={1}>
            最近结果：{lastResultText}
          </Text>
        ) : null}

        {showInlineJob && activeSyncJob ? (
          <SyncJobPanel
            job={activeSyncJob}
            busyAction={busyAction}
            onCancel={(id) => void handleCancelJob(id)}
            onRetry={(id) => void handleRetryJob(id)}
          />
        ) : null}

        <PressableScale
          disabled={busyAction || isRunning}
          onPress={() => void handleSyncAll()}
          style={[
            styles.primaryBtn,
            {
              backgroundColor: isRunning ? colors.surfaceAlt : colors.accent,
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
            {isRunning ? "同步进行中…" : "立即同步全部数据"}
          </Text>
        </PressableScale>
      </Card>

      {/* 2. 已接入数据源（同构分组列表，完全一致的状态词与交互结构） */}
      <Card>
        <Text style={[TYPO.heading, { color: colors.textPrimary }]}>已接入数据源</Text>

        {/* Source 1: 间隔平台 */}
        <View style={[styles.sourceRow, { borderTopColor: colors.border }]}>
          <View style={styles.rowBetween}>
            <View style={styles.sourceTitleWrap}>
              <Text style={[TYPO.body, { color: colors.textPrimary, fontWeight: "600" }]}>间隔平台</Text>
              <Text style={[TYPO.caption, { color: icuStatusColor, fontWeight: "700" }]}>
                {icuStatusLabel}
              </Text>
            </View>
            <PressableScale
              disabled={busyAction || isRunning}
              onPress={() => void handleSyncIntervals()}
              pressEffect="fade"
              style={[styles.smallBtn, { backgroundColor: colors.surfaceAlt }]}
            >
              <Text style={[TYPO.caption, { color: colors.textPrimary, fontWeight: "600" }]}>同步</Text>
            </PressableScale>
          </View>
          <Text style={[TYPO.caption, styles.tabular, { color: colors.textSecondary, marginTop: 4 }]}>
            跑步活动、分段心率与训练负荷
            {coverage?.last_activity_date ? ` · 最新 ${coverage.last_activity_date}` : ""}
          </Text>
        </View>

        {/* Source 2: 健康连接 */}
        <View style={[styles.sourceRow, { borderTopColor: colors.border }]}>
          <View style={styles.rowBetween}>
            <View style={styles.sourceTitleWrap}>
              <Text style={[TYPO.body, { color: colors.textPrimary, fontWeight: "600" }]}>健康连接</Text>
              <Text style={[TYPO.caption, { color: hcStatusColor, fontWeight: "700" }]}>
                {hcStatusLabel}
              </Text>
            </View>
            <PressableScale
              disabled={busyAction || isRunning || hcStatus !== "available"}
              onPress={() => void handleSyncHc(14)}
              pressEffect="fade"
              style={[
                styles.smallBtn,
                {
                  backgroundColor: colors.surfaceAlt,
                  opacity: hcStatus === "available" ? 1 : 0.45,
                },
              ]}
            >
              <Text style={[TYPO.caption, { color: colors.textPrimary, fontWeight: "600" }]}>
                {hcProvider?.connected ? "同步" : "授权"}
              </Text>
            </PressableScale>
          </View>
          <Text style={[TYPO.caption, styles.tabular, { color: colors.textSecondary, marginTop: 4 }]}>
            睡眠分期、心率变异与静息心率
            {hcProvider?.latest_day ? ` · 最新 ${hcProvider.latest_day}` : ""}
          </Text>

          {hcStatus === "available" ? (
            <View style={styles.subLinks}>
              <PressableScale
                disabled={busyAction || isRunning}
                onPress={() => void handleSyncHc(90)}
                pressEffect="fade"
              >
                <Text style={[TYPO.caption, { color: colors.accent, fontWeight: "600" }]}>
                  补同步近 90 天
                </Text>
              </PressableScale>
              <Text style={[TYPO.caption, { color: colors.textMuted }]}>·</Text>
              <PressableScale onPress={() => void openHealthConnectAppSettings()} pressEffect="fade">
                <Text style={[TYPO.caption, { color: colors.textSecondary, fontWeight: "600" }]}>
                  系统权限管理 ›
                </Text>
              </PressableScale>
            </View>
          ) : null}
        </View>
      </Card>

      {/* 3. 数据生效归属：说清「每类数据当前到底在用谁」 */}
      <DataSourceRoutingCard
        prefs={prefs}
        hcProvider={hcProvider}
        icuConnected={icuConnected}
        onPrefsChanged={async (next) => {
          setPrefs(next);
          await loadAll(true);
        }}
      />

      {/* 4. 高级诊断与缓存（默认折叠，排错时展开） */}
      <Card>
        <PressableScale
          onPress={() => setAdvancedOpen((v) => !v)}
          pressEffect="fade"
          style={styles.rowBetween}
        >
          <View>
            <Text style={[TYPO.heading, { color: colors.textPrimary }]}>高级诊断与缓存</Text>
            <Text style={[TYPO.caption, { color: colors.textMuted, marginTop: 2 }]}>
              完整度明细、同步记录与本地缓存维护
            </Text>
          </View>
          <View style={styles.collapseRight}>
            {issueCount > 0 || pendingCount > 0 ? (
              <Text style={[TYPO.caption, { color: colors.warning, fontWeight: "700" }]}>
                {issueCount + pendingCount} 项
              </Text>
            ) : null}
            {advancedOpen ? (
              <ChevronDown size={18} color={colors.textMuted} />
            ) : (
              <ChevronRight size={18} color={colors.textMuted} />
            )}
          </View>
        </PressableScale>

        {advancedOpen ? (
          <View style={[styles.advancedBody, { borderTopColor: colors.border }]}>
            <DataDiagnosticsCard health={health} quality={quality} />

            {/* 同步历史记录（明确标出来源 + 本地时间 + 人话结果） */}
            <View style={[styles.subSection, { borderTopColor: colors.border }]}>
              <Text style={[TYPO.sm, { color: colors.textPrimary, fontWeight: "700", marginBottom: 6 }]}>
                近期同步记录
              </Text>
              {hcProvider?.connected && hcProvider.latest_day ? (
                <View style={styles.runRow}>
                  <View style={styles.rowBetween}>
                    <Text style={[TYPO.caption, { color: colors.textPrimary, fontWeight: "600" }]}>
                      健康连接
                    </Text>
                    <Text style={[TYPO.caption, styles.tabular, { color: colors.success, fontWeight: "600" }]}>
                      已入库 {hcProvider.total_days ?? 0} 天
                    </Text>
                  </View>
                  <Text style={[TYPO.caption, styles.tabular, { color: colors.textMuted, marginTop: 2 }]}>
                    最新体征日期 {hcProvider.latest_day}
                    {(hcProvider.timeline_days ?? 0) > 0 ? ` · 含 ${hcProvider.timeline_days} 晚睡眠分期` : ""}
                  </Text>
                </View>
              ) : null}
              {runs.map((run) => {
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
                  <View key={run.id} style={[styles.runRow, { borderTopColor: colors.border }]}>
                    <View style={styles.rowBetween}>
                      <Text style={[TYPO.caption, styles.tabular, { color: colors.textPrimary, fontWeight: "600" }]}>
                        {getSourceDisplayName(run.source)} · {formatLocalSyncTime(run.started_at)}
                      </Text>
                      <Text style={[TYPO.caption, { color: toneColor, fontWeight: "700" }]}>
                        {meta.label}
                      </Text>
                    </View>
                    <Text style={[TYPO.caption, { color: colors.textMuted, marginTop: 2 }]}>
                      {formatHumanSyncResult(run)}
                    </Text>
                  </View>
                );
              })}
              {runs.length === 0 && !hcProvider?.connected ? (
                <Text style={[TYPO.caption, { color: colors.textMuted }]}>暂无同步记录</Text>
              ) : null}
            </View>

            {/* 离线队列与缓存 */}
            <View style={[styles.subSection, { borderTopColor: colors.border }]}>
              <Text style={[TYPO.sm, { color: colors.textPrimary, fontWeight: "700" }]}>本地缓存维护</Text>
              <Text style={[TYPO.caption, styles.tabular, { color: colors.textMuted, marginTop: 3 }]}>
                已缓存 {cacheInfo.keys} 项 · 待提交离线操作 {pendingCount} 条
              </Text>
              <View style={styles.btnRow}>
                <PressableScale
                  onPress={() => void handleFlushQueue()}
                  style={[styles.btnOutline, { borderColor: colors.border }]}
                >
                  <Text style={[TYPO.caption, { color: colors.textPrimary, fontWeight: "600" }]}>
                    补发离线操作
                  </Text>
                </PressableScale>
                <PressableScale
                  onPress={() => void handleClearCache()}
                  style={[styles.btnOutline, { borderColor: colors.danger }]}
                >
                  <Text style={[TYPO.caption, { color: colors.danger, fontWeight: "600" }]}>
                    清空本地缓存
                  </Text>
                </PressableScale>
              </View>
            </View>
          </View>
        ) : null}
      </Card>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  scroll: { padding: 16, gap: 12, paddingBottom: 36 },
  rowBetween: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 },
  statusHead: { flexDirection: "row", alignItems: "center", gap: 8 },
  dot: { width: 8, height: 8, borderRadius: 4 },
  tabular: { fontVariant: ["tabular-nums"] },
  primaryBtn: { paddingVertical: 12, borderRadius: 12, alignItems: "center" },
  sourceRow: {
    marginTop: 12,
    paddingTop: 12,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  sourceTitleWrap: { flexDirection: "row", alignItems: "center", gap: 8 },
  smallBtn: { paddingHorizontal: 12, paddingVertical: 6, borderRadius: 8 },
  subLinks: { flexDirection: "row", alignItems: "center", gap: 8, marginTop: 8 },
  collapseRight: { flexDirection: "row", alignItems: "center", gap: 6 },
  advancedBody: {
    marginTop: 12,
    paddingTop: 12,
    borderTopWidth: StyleSheet.hairlineWidth,
    gap: 14,
  },
  subSection: {
    paddingTop: 12,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  runRow: {
    paddingVertical: 8,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  btnRow: { flexDirection: "row", gap: 10, marginTop: 10 },
  btnOutline: { flex: 1, paddingVertical: 10, borderRadius: 10, borderWidth: 1, alignItems: "center" },
});
