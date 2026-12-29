import React, { useEffect, useState } from "react";
import {
  Alert,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { useNavigation } from "@react-navigation/native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import type { NativeStackNavigationProp } from "@react-navigation/native-stack";
import { ChevronDown, ChevronUp, Compass } from "lucide-react-native";
import { useTheme } from "../theme/ThemeProvider";
import { useAppData } from "../context/AppDataContext";
import { Card } from "../components/Card";
import { getApiBaseUrl, getSavedEmail, setApiBaseUrl } from "../storage/preferences";
import { loginAccount } from "../services/api-client";
import type { RootStackParamList } from "../navigation/types";

export function LoginScreen() {
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const { refresh } = useAppData();

  const [apiUrl, setApiUrl] = useState("");
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    void getApiBaseUrl().then(setApiUrl);
    void getSavedEmail().then((saved) => {
      if (saved) setEmail(saved);
    });
  }, []);

  const handleLogin = async () => {
    if (!email.trim() || !password) {
      Alert.alert("请输入账号密码", "邮箱和密码不能为空");
      return;
    }
    setSubmitting(true);
    try {
      if (apiUrl.trim()) {
        await setApiBaseUrl(apiUrl.trim());
      }
      await loginAccount(email.trim(), password);
      await refresh();
      if (navigation.canGoBack()) {
        navigation.goBack();
      }
    } catch (err) {
      Alert.alert("登录失败", err instanceof Error ? err.message : "请检查邮箱、密码或网络连接");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <KeyboardAvoidingView
      style={[styles.root, { backgroundColor: colors.bg }]}
      behavior={Platform.OS === "ios" ? "padding" : "height"}
    >
      <ScrollView
        contentContainerStyle={[
          styles.scroll,
          { paddingTop: Math.max(insets.top + 36, 56), paddingBottom: Math.max(insets.bottom + 24, 32) },
        ]}
        keyboardShouldPersistTaps="handled"
      >
        <View style={styles.brand}>
          <View style={[styles.logoBox, { backgroundColor: colors.accentSoft, borderColor: colors.accent }]}>
            <Compass size={28} color={colors.accent} />
          </View>
          <Text style={[styles.brandTitle, { color: colors.textPrimary }]}>Running Man</Text>
          <Text style={[styles.brandSub, { color: colors.textMuted }]}>
            个人耐力训练助手 · 每日决策与周期管理
          </Text>
        </View>

        <Card>
          <Text style={[styles.label, { color: colors.textSecondary }]}>邮箱</Text>
          <TextInput
            value={email}
            onChangeText={setEmail}
            keyboardType="email-address"
            autoCapitalize="none"
            autoCorrect={false}
            placeholder="you@example.com"
            placeholderTextColor={colors.textMuted}
            style={[styles.input, { color: colors.textPrimary, borderColor: colors.border, backgroundColor: colors.surfaceAlt }]}
          />

          <Text style={[styles.label, { color: colors.textSecondary }]}>密码</Text>
          <TextInput
            value={password}
            onChangeText={setPassword}
            secureTextEntry
            placeholder="请输入密码"
            placeholderTextColor={colors.textMuted}
            onSubmitEditing={() => void handleLogin()}
            style={[styles.input, { color: colors.textPrimary, borderColor: colors.border, backgroundColor: colors.surfaceAlt }]}
          />

          <Pressable
            disabled={submitting}
            onPress={() => void handleLogin()}
            style={[styles.btn, { backgroundColor: colors.accent, opacity: submitting ? 0.6 : 1 }]}
          >
            <Text style={{ color: colors.onAccent, fontWeight: "700", fontSize: 15 }}>
              {submitting ? "登录并同步中..." : "登录并同步"}
            </Text>
          </Pressable>

          <Pressable
            onPress={() => setShowAdvanced((v) => !v)}
            style={styles.advancedToggle}
          >
            <Text style={{ color: colors.textMuted, fontSize: 12 }}>
              高级设置：自定义后端服务地址
            </Text>
            {showAdvanced ? (
              <ChevronUp size={14} color={colors.textMuted} />
            ) : (
              <ChevronDown size={14} color={colors.textMuted} />
            )}
          </Pressable>

          {showAdvanced ? (
            <View style={{ marginTop: 8 }}>
              <TextInput
                value={apiUrl}
                onChangeText={setApiUrl}
                autoCapitalize="none"
                autoCorrect={false}
                placeholder="https://..."
                placeholderTextColor={colors.textMuted}
                style={[styles.input, { color: colors.textPrimary, borderColor: colors.border, backgroundColor: colors.surfaceAlt, marginBottom: 0 }]}
              />
            </View>
          ) : null}
        </Card>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  scroll: { paddingHorizontal: 20, flexGrow: 1, justifyContent: "center" },
  brand: { alignItems: "center", marginBottom: 24 },
  logoBox: {
    width: 56,
    height: 56,
    borderRadius: 16,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 12,
  },
  brandTitle: { fontSize: 26, fontWeight: "800" },
  brandSub: { fontSize: 13, marginTop: 4 },
  label: { fontSize: 13, fontWeight: "600", marginBottom: 6 },
  input: {
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 11,
    marginBottom: 14,
    fontSize: 14,
  },
  btn: { marginTop: 4, paddingVertical: 13, borderRadius: 12, alignItems: "center" },
  advancedToggle: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 4,
    marginTop: 16,
    paddingVertical: 4,
  },
});
