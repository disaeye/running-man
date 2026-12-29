import React, { useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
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
import { useRoute } from "@react-navigation/native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import type { RouteProp } from "@react-navigation/native";
import { Send } from "lucide-react-native";
import { useTheme } from "../theme/ThemeProvider";
import { Card } from "../components/Card";
import { apiJson } from "../services/api-client";
import type { AgentMessage } from "../core/types";
import type { RootStackParamList } from "../navigation/types";

export function CoachScreen() {
  const route = useRoute<RouteProp<RootStackParamList, "Coach">>();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const scrollRef = useRef<ScrollView>(null);
  const contextLabel = route.params?.contextLabel;
  const initialPrompts = route.params?.initialPrompts ?? [
    "为什么今天建议这样训练？",
    "总结本周训练并提出下周建议",
    "最近恢复状态有什么变化？",
  ];

  const [messages, setMessages] = useState<AgentMessage[]>([]);
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);

  useEffect(() => {
    if (messages.length > 0 || sending) {
      setTimeout(() => scrollRef.current?.scrollToEnd({ animated: true }), 80);
    }
  }, [messages.length, sending]);

  const sendMessage = async (text: string) => {
    const trimmed = text.trim();
    if (!trimmed || sending) return;
    const userMsg: AgentMessage = {
      id: `u_${Date.now()}`,
      role: "user",
      content: trimmed,
      createdAt: new Date().toISOString(),
    };
    setMessages((prev) => [...prev, userMsg]);
    setInput("");
    setSending(true);
    try {
      const payload = {
        message: contextLabel ? `[页面上下文: ${contextLabel}] ${trimmed}` : trimmed,
        session_id: sessionId ?? undefined,
        stream: false,
      };
      const res = await apiJson<{
        session_id?: string;
        reply?: string;
        content?: string;
        message?: string;
        draft_id?: string | null;
      }>("/agent/chat", {
        method: "POST",
        body: JSON.stringify(payload),
      });
      if (res.session_id) setSessionId(res.session_id);
      const replyText = res.reply || res.content || res.message || "教练已完成分析。";
      setMessages((prev) => [
        ...prev,
        {
          id: `a_${Date.now()}`,
          role: "assistant",
          content: replyText,
          createdAt: new Date().toISOString(),
          draftId: res.draft_id ?? null,
        },
      ]);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "AI 教练暂时不可用，其他训练功能不受影响。";
      setMessages((prev) => [
        ...prev,
        { id: `e_${Date.now()}`, role: "assistant", content: `⚠️ ${msg}`, createdAt: new Date().toISOString() },
      ]);
    } finally {
      setSending(false);
    }
  };

  const handleDraft = async (draftId: string, action: "confirm" | "reject") => {
    try {
      await apiJson(`/agent/drafts/${draftId}/${action}`, { method: "POST", body: "{}" });
      Alert.alert(action === "confirm" ? "计划已更新" : "已保留原计划");
    } catch (err) {
      Alert.alert("操作失败", err instanceof Error ? err.message : "请稍后重试");
    }
  };

  return (
    <KeyboardAvoidingView
      style={[styles.root, { backgroundColor: colors.bg }]}
      behavior={Platform.OS === "ios" ? "padding" : "height"}
      keyboardVerticalOffset={Platform.OS === "ios" ? 84 : 64}
    >
      <ScrollView
        ref={scrollRef}
        contentContainerStyle={styles.scroll}
        keyboardShouldPersistTaps="handled"
      >
        {contextLabel ? (
          <View style={[styles.ctxPill, { backgroundColor: colors.accentSoft }]}>
            <Text style={{ color: colors.accent, fontSize: 12, fontWeight: "600" }}>
              上下文：{contextLabel}
            </Text>
          </View>
        ) : null}

        {messages.length === 0 ? (
          <Card>
            <Text style={{ color: colors.textPrimary, fontSize: 16, fontWeight: "700" }}>
              AI 训练教练
            </Text>
            <Text style={{ color: colors.textSecondary, fontSize: 13, marginTop: 4 }}>
              直接点击下方快捷问题，或输入你想咨询的训练与恢复问题。
            </Text>
            <View style={styles.promptWrap}>
              {initialPrompts.map((p) => (
                <Pressable
                  key={p}
                  onPress={() => void sendMessage(p)}
                  style={[styles.promptChip, { backgroundColor: colors.surfaceAlt, borderColor: colors.border }]}
                >
                  <Text style={{ color: colors.textPrimary, fontSize: 13 }}>{p}</Text>
                </Pressable>
              ))}
            </View>
          </Card>
        ) : null}

        {messages.map((m) => (
          <View
            key={m.id}
            style={[
              styles.bubble,
              m.role === "user"
                ? { alignSelf: "flex-end", backgroundColor: colors.accent }
                : { alignSelf: "flex-start", backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border },
            ]}
          >
            <Text
              style={{
                color: m.role === "user" ? colors.onAccent : colors.textPrimary,
                fontSize: 14,
                lineHeight: 21,
              }}
            >
              {m.content}
            </Text>
            {m.draftId ? (
              <View style={styles.draftRow}>
                <Pressable
                  onPress={() => void handleDraft(m.draftId!, "reject")}
                  style={[styles.draftBtn, { borderColor: colors.border, borderWidth: 1 }]}
                >
                  <Text style={{ color: colors.textPrimary, fontSize: 12, fontWeight: "600" }}>保持原计划</Text>
                </Pressable>
                <Pressable
                  onPress={() => void handleDraft(m.draftId!, "confirm")}
                  style={[styles.draftBtn, { backgroundColor: colors.accent }]}
                >
                  <Text style={{ color: colors.onAccent, fontSize: 12, fontWeight: "700" }}>确认调整</Text>
                </Pressable>
              </View>
            ) : null}
          </View>
        ))}

        {sending ? <ActivityIndicator color={colors.accent} style={{ marginVertical: 12 }} /> : null}
      </ScrollView>

      <View
        style={[
          styles.inputBar,
          {
            backgroundColor: colors.surface,
            borderTopColor: colors.border,
            paddingBottom: Math.max(10, insets.bottom),
          },
        ]}
      >
        <TextInput
          value={input}
          onChangeText={setInput}
          placeholder="问教练任何关于训练、配速、恢复的问题..."
          placeholderTextColor={colors.textMuted}
          style={[styles.input, { color: colors.textPrimary, backgroundColor: colors.surfaceAlt }]}
          onSubmitEditing={() => void sendMessage(input)}
        />
        <Pressable
          disabled={sending || !input.trim()}
          onPress={() => void sendMessage(input)}
          style={[styles.sendBtn, { backgroundColor: colors.accent, opacity: sending || !input.trim() ? 0.45 : 1 }]}
        >
          <Send size={18} color={colors.onAccent} />
        </Pressable>
      </View>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  scroll: { padding: 16, gap: 10, paddingBottom: 24 },
  ctxPill: { alignSelf: "flex-start", paddingHorizontal: 10, paddingVertical: 5, borderRadius: 999 },
  promptWrap: { marginTop: 12, gap: 8 },
  promptChip: { padding: 11, borderRadius: 10, borderWidth: 1 },
  bubble: { maxWidth: "86%", padding: 12, borderRadius: 14 },
  draftRow: { flexDirection: "row", gap: 8, marginTop: 10 },
  draftBtn: { flex: 1, paddingVertical: 8, borderRadius: 8, alignItems: "center" },
  inputBar: { flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 10, paddingTop: 10, borderTopWidth: 1 },
  input: { flex: 1, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 10, fontSize: 14 },
  sendBtn: { width: 42, height: 42, borderRadius: 12, alignItems: "center", justifyContent: "center" },
});
