import React, { useEffect, useState } from "react";
import { Alert, Pressable, ScrollView, StyleSheet, Text, TextInput } from "react-native";
import { useNavigation } from "@react-navigation/native";
import type { NativeStackNavigationProp } from "@react-navigation/native-stack";
import { useTheme } from "../theme/ThemeProvider";
import { useAppData } from "../context/AppDataContext";
import { Card } from "../components/Card";
import { getApiBaseUrl, getSavedEmail, setApiBaseUrl } from "../storage/preferences";
import { loginAccount } from "../services/api-client";
import type { RootStackParamList } from "../navigation/types";

export function LoginScreen() {
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const { colors } = useTheme();
  const { refresh } = useAppData();

  const [apiUrl, setApiUrl] = useState("");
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
      } else {
        navigation.replace("MainTabs");
      }
    } catch (err) {
      Alert.alert("登录失败", err instanceof Error ? err.message : "请检查邮箱、密码或后端地址");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <ScrollView style={[styles.root, { backgroundColor: colors.bg }]} contentContainerStyle={styles.scroll}>
      <Card>
        <Text style={[styles.title, { color: colors.textPrimary }]}>登录 Running Man</Text>
        <Text style={{ color: colors.textMuted, fontSize: 13, marginTop: 4, marginBottom: 16 }}>
          登录后自动同步你的训练日历、体能负荷与 AI 教练，并在本地 SQLite 持久缓存。
        </Text>

        <Text style={[styles.label, { color: colors.textSecondary }]}>后端服务地址</Text>
        <TextInput
          value={apiUrl}
          onChangeText={setApiUrl}
          autoCapitalize="none"
          autoCorrect={false}
          style={[styles.input, { color: colors.textPrimary, borderColor: colors.border, backgroundColor: colors.surfaceAlt }]}
        />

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
          placeholder="••••••••"
          placeholderTextColor={colors.textMuted}
          style={[styles.input, { color: colors.textPrimary, borderColor: colors.border, backgroundColor: colors.surfaceAlt }]}
        />

        <Pressable
          disabled={submitting}
          onPress={() => void handleLogin()}
          style={[styles.btn, { backgroundColor: colors.accent, opacity: submitting ? 0.6 : 1 }]}
        >
          <Text style={{ color: colors.onAccent, fontWeight: "700", fontSize: 15 }}>
            {submitting ? "登录中..." : "登录并同步"}
          </Text>
        </Pressable>
      </Card>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  scroll: { padding: 16, paddingTop: 28 },
  title: { fontSize: 22, fontWeight: "700" },
  label: { fontSize: 13, fontWeight: "600", marginBottom: 6 },
  input: { borderWidth: 1, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 11, marginBottom: 12, fontSize: 14 },
  btn: { marginTop: 8, paddingVertical: 13, borderRadius: 12, alignItems: "center" },
});
