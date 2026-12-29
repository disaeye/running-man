import React, { createContext, useCallback, useContext, useState } from "react";
import type { AgentMessage } from "../core/types";

export interface CoachLaunchOptions {
  readonly contextLabel?: string;
  readonly initialPrompts?: readonly string[];
  readonly prefill?: string;
}

interface CoachContextValue {
  readonly open: boolean;
  readonly contextLabel: string | undefined;
  readonly prompts: readonly string[];
  readonly messages: readonly AgentMessage[];
  readonly sessionId: string | null;
  readonly openCoach: (opts?: CoachLaunchOptions) => void;
  readonly closeCoach: () => void;
  readonly appendMessage: (msg: AgentMessage) => void;
  readonly setSessionId: (id: string | null) => void;
  readonly clearHistory: () => void;
}

const DEFAULT_PROMPTS = [
  "为什么今天建议这样训练？",
  "如果今天体感偏累，怎么微调课表？",
  "总结最近一周的负荷与恢复趋势",
];

const CoachContext = createContext<CoachContextValue | null>(null);

export function CoachProvider({ children }: { readonly children: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  const [contextLabel, setContextLabel] = useState<string | undefined>(undefined);
  const [prompts, setPrompts] = useState<readonly string[]>(DEFAULT_PROMPTS);
  const [messages, setMessages] = useState<AgentMessage[]>([]);
  const [sessionId, setSessionId] = useState<string | null>(null);

  const openCoach = useCallback((opts?: CoachLaunchOptions) => {
    if (opts?.contextLabel !== undefined) setContextLabel(opts.contextLabel);
    if (opts?.initialPrompts?.length) setPrompts(opts.initialPrompts);
    setOpen(true);
  }, []);

  const closeCoach = useCallback(() => setOpen(false), []);

  const appendMessage = useCallback((msg: AgentMessage) => {
    setMessages((prev) => [...prev, msg]);
  }, []);

  const clearHistory = useCallback(() => {
    setMessages([]);
    setSessionId(null);
  }, []);

  return (
    <CoachContext.Provider
      value={{
        open,
        contextLabel,
        prompts,
        messages,
        sessionId,
        openCoach,
        closeCoach,
        appendMessage,
        setSessionId,
        clearHistory,
      }}
    >
      {children}
    </CoachContext.Provider>
  );
}

export function useCoach(): CoachContextValue {
  const ctx = useContext(CoachContext);
  if (!ctx) throw new Error("useCoach must be used inside CoachProvider");
  return ctx;
}
