import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import Markdown from "react-native-markdown-display";
import { RotateCcw, Send } from "lucide-react-native";
import { useTheme } from "../theme/ThemeProvider";
import { useCoach } from "../context/CoachContext";
import { useAppData } from "../context/AppDataContext";
import { useToast } from "./motion/ToastProvider";
import { BottomSheet } from "./motion/BottomSheet";
import { PressableScale } from "./motion/PressableScale";
import { apiJson } from "../services/api-client";
import { sendAgentChatMessage } from "../services/agent-chat";

export function CoachDrawer() {
  const { colors } = useTheme();
  const { refresh } = useAppData();
  const { showToast } = useToast();
  const {
    open,
    contextLabel,
    prompts,
    messages,
    sessionId,
    closeCoach,
    appendMessage,
    setSessionId,
    clearHistory,
  } = useCoach();

  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);
  const [draftBusyKey, setDraftBusyKey] = useState<string | null>(null);
  const scrollRef = useRef<ScrollView>(null);

  const markdownStyles = useMemo(
    () => ({
      body: { color: colors.textPrimary, fontSize: 14, lineHeight: 20 },
      paragraph: { marginTop: 0, marginBottom: 6 },
      strong: { color: colors.textPrimary, fontWeight: "700" as const },
      heading1: { color: colors.textPrimary, fontSize: 16, fontWeight: "700" as const, marginBottom: 6 },
      heading2: { color: colors.textPrimary, fontSize: 15, fontWeight: "700" as const, marginBottom: 4 },
      heading3: { color: colors.textPrimary, fontSize: 14, fontWeight: "700" as const, marginBottom: 4 },
      bullet_list: { marginBottom: 6 },
      ordered_list: { marginBottom: 6 },
      list_item: { marginBottom: 3 },
      code_inline: {
        backgroundColor: colors.surface,
        color: colors.accent,
        paddingHorizontal: 4,
        borderRadius: 4,
        fontSize: 13,
      },
      fence: {
        backgroundColor: colors.surface,
        borderColor: colors.border,
        borderWidth: 1,
        borderRadius: 8,
        padding: 8,
        color: colors.textSecondary,
        fontSize: 12,
      },
      blockquote: {
        backgroundColor: colors.surface,
        borderLeftColor: colors.accent,
        borderLeftWidth: 3,
        paddingLeft: 8,
        marginVertical: 4,
      },
    }),
    [colors],
  );

  useEffect(() => {
    if (open && (messages.length > 0 || sending)) {
      setTimeout(() => scrollRef.current?.scrollToEnd({ animated: true }), 90);
    }
  }, [open, messages.length, sending]);

  const sendMessage = async (text: string) => {
    const trimmed = text.trim();
    if (!trimmed || sending) return;
    appendMessage({
      id: `u_${Date.now()}`,
      role: "user",
      content: trimmed,
      createdAt: new Date().toISOString(),
    });
    setInput("");
    setSending(true);
    try {
      const res = await sendAgentChatMessage({
        message: contextLabel ? `[当前上下文: ${contextLabel}] ${trimmed}` : trimmed,
        sessionId,
      });
      if (res.sessionId) setSessionId(res.sessionId);
      appendMessage({
        id: `a_${Date.now()}`,
        role: "assistant",
        content: res.reply,
        createdAt: new Date().toISOString(),
        draftId: res.draftId,
      });
    } catch (err) {
      appendMessage({
        id: `e_${Date.now()}`,
        role: "assistant",
        content: err instanceof Error ? err.message : "教练服务暂不可用",
        createdAt: new Date().toISOString(),
      });
    } finally {
      setSending(false);
    }
  };

  const handleDraft = async (draftId: string, action: "confirm" | "reject") => {
    if (draftBusyKey) return;
    setDraftBusyKey(`${draftId}:${action}`);
    try {
      await apiJson(`/agent/drafts/${draftId}/${action}`, { method: "POST", body: "{}" });
      showToast(action === "confirm" ? "计划调整已生效" : "已保留原计划", "success");
      void refresh();
    } catch (err) {
      showToast(err instanceof Error ? err.message : "操作失败", "error");
    } finally {
      setDraftBusyKey(null);
    }
  };

  return (
    <BottomSheet
      visible={open}
      onClose={closeCoach}
      title="训练教练"
      subtitle={contextLabel ? `当前上下文：${contextLabel}` : "随时追问训练、配速与恢复"}
      maxHeightRatio={0.84}
      scrollable={false}
    >
      <View style={styles.container}>
        {messages.length > 0 ? (
          <View style={styles.toolbar}>
            <View style={[styles.ctxTag, { backgroundColor: colors.accentSoft }]}>
              <Text style={{ color: colors.accent, fontSize: 11, fontWeight: "600" }}>
                已保持本次对话上下文
              </Text>
            </View>
            <PressableScale scaleTo={0.94} hitSlop={8} onPress={clearHistory} style={styles.resetBtn}>
              <RotateCcw size={12} color={colors.textMuted} />
              <Text style={{ color: colors.textMuted, fontSize: 12 }}>新对话</Text>
            </PressableScale>
          </View>
        ) : null}

        <ScrollView
          ref={scrollRef}
          style={styles.list}
          contentContainerStyle={styles.listContent}
          keyboardShouldPersistTaps="handled"
        >
          {messages.length === 0 ? (
            <View style={styles.promptWrap}>
              <Text style={{ color: colors.textMuted, fontSize: 12, marginBottom: 4 }}>
                快捷提问（不离开当前页面）
              </Text>
              {prompts.map((p) => (
                <PressableScale
                  key={p}
                  onPress={() => void sendMessage(p)}
                  style={[styles.promptChip, { backgroundColor: colors.surfaceAlt, borderColor: colors.border }]}
                >
                  <Text style={{ color: colors.textPrimary, fontSize: 13 }}>{p}</Text>
                </PressableScale>
              ))}
            </View>
          ) : null}

          {messages.map((m) => (
            <View
              key={m.id}
              style={[
                styles.bubble,
                m.role === "user"
                  ? { alignSelf: "flex-end", backgroundColor: colors.accent }
                  : { alignSelf: "flex-start", backgroundColor: colors.surfaceAlt, borderColor: colors.border, borderWidth: 1 },
              ]}
            >
              {m.role === "user" ? (
                <Text style={{ color: colors.onAccent, fontSize: 14, lineHeight: 20 }}>
                  {m.content}
                </Text>
              ) : (
                <Markdown style={markdownStyles}>{m.content}</Markdown>
              )}
              {m.draftId ? (
                <View style={styles.draftRow}>
                  <PressableScale
                    disabled={Boolean(draftBusyKey)}
                    onPress={() => void handleDraft(m.draftId!, "reject")}
                    style={[styles.draftBtn, { borderColor: colors.border, borderWidth: 1 }]}
                  >
                    <Text style={{ color: colors.textPrimary, fontSize: 12, fontWeight: "600" }}>保持原计划</Text>
                  </PressableScale>
                  <PressableScale
                    disabled={Boolean(draftBusyKey)}
                    onPress={() => void handleDraft(m.draftId!, "confirm")}
                    style={[styles.draftBtn, { backgroundColor: colors.accent }]}
                  >
                    <Text style={{ color: colors.onAccent, fontSize: 12, fontWeight: "700" }}>确认调整</Text>
                  </PressableScale>
                </View>
              ) : null}
            </View>
          ))}

          {sending ? <ActivityIndicator color={colors.accent} style={{ marginVertical: 10 }} /> : null}
        </ScrollView>

        <View style={[styles.inputRow, { borderTopColor: colors.border }]}>
          <TextInput
            value={input}
            onChangeText={setInput}
            placeholder="问教练关于今天课表、配速或恢复..."
            placeholderTextColor={colors.textMuted}
            onSubmitEditing={() => void sendMessage(input)}
            style={[styles.input, { color: colors.textPrimary, backgroundColor: colors.surfaceAlt }]}
          />
          <PressableScale
            scaleTo={0.92}
            disabled={sending || !input.trim()}
            onPress={() => void sendMessage(input)}
            style={[styles.sendBtn, { backgroundColor: colors.accent, opacity: sending || !input.trim() ? 0.45 : 1 }]}
          >
            <Send size={16} color={colors.onAccent} />
          </PressableScale>
        </View>
      </View>
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  container: { maxHeight: 540, minHeight: 320 },
  toolbar: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: 8 },
  ctxTag: { flexDirection: "row", alignItems: "center", gap: 5, paddingHorizontal: 8, paddingVertical: 4, borderRadius: 999 },
  resetBtn: { flexDirection: "row", alignItems: "center", gap: 4, padding: 4 },
  list: { flexGrow: 0, maxHeight: 420 },
  listContent: { gap: 10, paddingBottom: 12 },
  promptWrap: { gap: 8, paddingTop: 4 },
  promptChip: { padding: 12, borderRadius: 12, borderWidth: 1 },
  bubble: { maxWidth: "88%", padding: 12, borderRadius: 14 },
  draftRow: { flexDirection: "row", gap: 8, marginTop: 10 },
  draftBtn: { flex: 1, paddingVertical: 8, borderRadius: 8, alignItems: "center" },
  inputRow: { flexDirection: "row", alignItems: "center", gap: 8, paddingTop: 10, borderTopWidth: StyleSheet.hairlineWidth },
  input: { flex: 1, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 10, fontSize: 14 },
  sendBtn: { width: 40, height: 40, borderRadius: 12, alignItems: "center", justifyContent: "center" },
});
