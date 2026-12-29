import React, { useEffect, useState } from "react";
import { Alert, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { useNavigation } from "@react-navigation/native";
import type { NativeStackNavigationProp } from "@react-navigation/native-stack";
import { Download, RefreshCw } from "lucide-react-native";
import { useTheme } from "../theme/ThemeProvider";
import { useAppData } from "../context/AppDataContext";
import { Card } from "../components/Card";
import {
  getApiBaseUrl,
  getAppMeta,
  getSavedEmail,
  setApiBaseUrl,
  type ThemeMode,
} from "../storage/preferences";
import { checkForAppUpdate, downloadAndInstallApk } from "../services/apk-updater";
import type { UpdateCheckResult } from "../core/updater";
import { formatFileSizeMb } from "../core/format";
import type { RootStackParamList } from "../navigation/types";

export function SettingsScreen() {
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const { colors, mode, updateMode } = useTheme();
  const { updateInfo, refresh, signOut } = useAppData();
  const meta = getAppMeta();

  const [apiUrl, setApiUrl] = useState(meta.defaultApiUrl);
  const [email, setEmail] = useState<string | null>(null);
  const [latestUpdate, setLatestUpdate] = useState<UpdateCheckResult | null>(updateInfo);
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [progress, setProgress] = useState(0);

  useEffect(() => {
    void getApiBaseUrl().then(setApiUrl);
    void getSavedEmail().then(setEmail);
  }, []);

  const handleSaveApi = async () => {
    if (!apiUrl.startsWith("http")) {
      Alert.alert("地址无效", "请输入以 http:// 或 https:// 开头的后端地址");
      return;
    }
    await setApiBaseUrl(apiUrl);
    Alert.alert("已保存", "新的后端地址已生效，正在重新同步。");
    void refresh();
  };

  const handleCheckUpdate = async () => {
    setCheckingUpdate(true);
    try {
      const res = await checkForAppUpdate();
      setLatestUpdate(res);
      if (!res.hasUpdate) {
        Alert.alert(
          "已是最新版本",
          `当前版本 v${res.currentVersion} (Build ${res.currentBuildNumber}) 已是 GitHub 最新包。`,
        );
      }
    } catch (err) {
      Alert.alert("检查更新失败", err instanceof Error ? err.message : "无法连接 GitHub Releases");
    } finally {
      setCheckingUpdate(false);
    }
  };

  const handleDownloadInstall = async () => {
    const release = latestUpdate?.release;
    if (!release) return;
    setDownloading(true);
    setProgress(0);
    try {
      await downloadAndInstallApk(release, (ratio) => setProgress(ratio));
    } catch (err) {
      Alert.alert("下载或安装失败", err instanceof Error ? err.message : "请确认已允许安装未知来源应用");
    } finally {
      setDownloading(false);
    }
  };

  const handleLogout = () => {
    Alert.alert("退出登录", "退出后将清除本机登录态与本地缓存，是否继续？", [
      { text: "取消", style: "cancel" },
      {
        text: "退出",
        style: "destructive",
        onPress: () => {
          void signOut();
        },
      },
    ]);
  };

  return (
    <ScrollView style={[styles.root, { backgroundColor: colors.bg }]} contentContainerStyle={styles.scroll}>
      <Card style={latestUpdate?.hasUpdate ? { borderColor: colors.accent } : undefined}>
        <Text style={[styles.title, { color: colors.textPrimary }]}>版本与自动更新</Text>
        <Text style={{ color: colors.textSecondary, fontSize: 13, marginTop: 6 }}>
          当前版本：v{meta.version} (Build {meta.buildNumber})
        </Text>
        <Text style={{ color: colors.textMuted, fontSize: 12, marginTop: 2 }}>
          更新源：GitHub Releases ({meta.githubRepo})
        </Text>

        {latestUpdate?.hasUpdate && latestUpdate.release ? (
          <View style={[styles.releaseBox, { backgroundColor: colors.surfaceAlt }]}>
            <Text style={{ color: colors.accent, fontWeight: "700", fontSize: 14 }}>
              新版本 v{latestUpdate.release.version} (Build {latestUpdate.release.buildNumber}) ·{" "}
              {formatFileSizeMb(latestUpdate.release.apkSizeBytes)}
            </Text>
            <View style={{ marginTop: 6, gap: 4 }}>
              {latestUpdate.release.releaseNotes.split("\n").filter(Boolean).map((line, idx) => (
                <Text key={idx} style={{ color: colors.textSecondary, fontSize: 13, lineHeight: 19 }}>
                  · {line}
                </Text>
              ))}
            </View>
          </View>
        ) : null}

        {downloading ? (
          <View style={{ marginTop: 12 }}>
            <View style={[styles.barTrack, { backgroundColor: colors.surfaceAlt }]}>
              <View style={[styles.barFill, { backgroundColor: colors.accent, width: `${Math.round(progress * 100)}%` }]} />
            </View>
            <Text style={{ color: colors.textMuted, fontSize: 12, marginTop: 6, textAlign: "center" }}>
              正在下载更新包 {Math.round(progress * 100)}% ...
            </Text>
          </View>
        ) : null}

        <View style={styles.btnRow}>
          <Pressable
            disabled={checkingUpdate || downloading}
            onPress={() => void handleCheckUpdate()}
            style={[styles.btnOutline, { borderColor: colors.border }]}
          >
            <RefreshCw size={14} color={colors.textPrimary} />
            <Text style={{ color: colors.textPrimary, fontWeight: "600", fontSize: 13 }}>
              {checkingUpdate ? "检查中..." : "检查更新"}
            </Text>
          </Pressable>

          {latestUpdate?.hasUpdate && latestUpdate.release ? (
            <Pressable
              disabled={downloading}
              onPress={() => void handleDownloadInstall()}
              style={[styles.btnSolid, { backgroundColor: colors.accent }]}
            >
              <Download size={14} color={colors.onAccent} />
              <Text style={{ color: colors.onAccent, fontWeight: "700", fontSize: 13 }}>
                {downloading ? "下载中..." : "下载并安装"}
              </Text>
            </Pressable>
          ) : null}
        </View>
      </Card>

      <Card>
        <Text style={[styles.title, { color: colors.textPrimary }]}>外观主题</Text>
        <View style={styles.btnRow}>
          {(
            [
              ["dark", "深色"],
              ["light", "浅色"],
              ["system", "跟随系统"],
            ] as readonly [ThemeMode, string][]
          ).map(([key, label]) => (
            <Pressable
              key={key}
              onPress={() => void updateMode(key)}
              style={[
                styles.themePill,
                {
                  backgroundColor: mode === key ? colors.accentSoft : colors.surfaceAlt,
                  borderColor: mode === key ? colors.accent : colors.border,
                },
              ]}
            >
              <Text style={{ color: mode === key ? colors.accent : colors.textSecondary, fontWeight: "600" }}>
                {label}
              </Text>
            </Pressable>
          ))}
        </View>
      </Card>

      <Card>
        <Text style={[styles.title, { color: colors.textPrimary }]}>后端服务地址</Text>
        <TextInput
          value={apiUrl}
          onChangeText={setApiUrl}
          autoCapitalize="none"
          autoCorrect={false}
          style={[styles.input, { color: colors.textPrimary, borderColor: colors.border, backgroundColor: colors.surfaceAlt }]}
        />
        <Pressable onPress={() => void handleSaveApi()} style={[styles.saveBtn, { backgroundColor: colors.accent }]}>
          <Text style={{ color: colors.onAccent, fontWeight: "700" }}>保存服务地址</Text>
        </Pressable>
      </Card>

      <Card>
        <Text style={[styles.title, { color: colors.textPrimary }]}>账号会话</Text>
        <Text style={{ color: colors.textMuted, fontSize: 13, marginTop: 4 }}>
          {email ? `当前账号：${email}` : "尚未登录"}
        </Text>
        <View style={styles.btnRow}>
          <Pressable
            onPress={() => navigation.navigate("Login")}
            style={[styles.btnOutline, { borderColor: colors.border }]}
          >
            <Text style={{ color: colors.textPrimary, fontWeight: "600", fontSize: 13 }}>切换账号</Text>
          </Pressable>
          <Pressable
            onPress={handleLogout}
            style={[styles.btnOutline, { borderColor: colors.danger }]}
          >
            <Text style={{ color: colors.danger, fontWeight: "600", fontSize: 13 }}>退出登录</Text>
          </Pressable>
        </View>
      </Card>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  scroll: { padding: 16, gap: 12, paddingBottom: 32 },
  title: { fontSize: 16, fontWeight: "700" },
  releaseBox: { marginTop: 10, padding: 10, borderRadius: 10 },
  barTrack: { height: 8, borderRadius: 4, overflow: "hidden" },
  barFill: { height: "100%", borderRadius: 4 },
  btnRow: { flexDirection: "row", gap: 10, marginTop: 12 },
  btnOutline: {
    flex: 1,
    flexDirection: "row",
    gap: 6,
    paddingVertical: 11,
    borderRadius: 10,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  btnSolid: {
    flex: 1,
    flexDirection: "row",
    gap: 6,
    paddingVertical: 11,
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
  },
  themePill: { flex: 1, paddingVertical: 10, borderRadius: 10, borderWidth: 1, alignItems: "center" },
  input: { borderWidth: 1, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 10, marginTop: 10, fontSize: 13 },
  saveBtn: { marginTop: 10, paddingVertical: 11, borderRadius: 10, alignItems: "center" },
});
