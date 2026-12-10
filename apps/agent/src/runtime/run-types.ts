import type { AgentOptions, AgentTool } from "@earendil-works/pi-agent-core";
import type { Api, Message, Model } from "@earendil-works/pi-ai";
import type { HitlRequestPayload } from "../capabilities/hitl-drafts.js";
import type { LoadedSkill, SkillBudget } from "../capabilities/skill-loader.js";
import type { UiCardSpec } from "../store/types.js";
import type { RoutedChatModel } from "./model-router.js";
import type { ToolResultDetails } from "./tool-gateway.js";

export interface ToolStatusPayload {
  readonly call_id: string;
  readonly label: string;
  readonly status: "running" | "done" | "error";
  readonly duration_ms?: number;
}

export interface AgentRunCallbacks {
  readonly onTextDelta: (delta: string) => void;
  readonly onToolStatus: (status: ToolStatusPayload) => void;
  readonly onUiCard: (card: UiCardSpec) => void;
  readonly onHitlRequest?: (req: HitlRequestPayload) => void;
}

export type CitationGroundingOutcome =
  | { readonly ok: true; readonly sourcesCard?: UiCardSpec | null }
  | { readonly ok: false; readonly degradedText: string };

export interface AgentRunRequest {
  readonly sessionId: string;
  readonly route: RoutedChatModel;
  readonly systemPrompt: string;
  readonly historyMessages: Message[];
  readonly userText: string;
  readonly tools: AgentTool<Record<string, unknown>, ToolResultDetails>[];
  readonly localTools?: ReadonlyArray<AgentTool<Record<string, unknown>, ToolResultDetails>>;
  readonly hitlTool?: AgentTool<Record<string, unknown>, ToolResultDetails>;
  readonly skills?: ReadonlyArray<LoadedSkill>;
  readonly initialSkillName: string | null;
  readonly initialSkillVersion: number | null;
  readonly initialAllowedTools?: ReadonlyArray<string>;
  readonly resolveBudgetForSkill?: (skill: LoadedSkill) => SkillBudget;
  readonly budgetLimits: SkillBudget;
  readonly callbacks: AgentRunCallbacks;
  readonly resolveRouteForSkill?: (skillName: string | null) => Promise<RoutedChatModel | null>;
  readonly requireCitationGrounding?: boolean;
  readonly verifyCitationGrounding?: (draftAnswer: string) => Promise<CitationGroundingOutcome>;
  readonly fakeModel?: boolean;
  readonly streamFn?: AgentOptions["streamFn"];
  readonly modelOverride?: Model<Api>;
}

export interface AgentRunOutcome {
  readonly assistantText: string;
  readonly uiCards: ReadonlyArray<UiCardSpec>;
  readonly toolNames: ReadonlyArray<string>;
  readonly toolCallsCount: number;
  readonly inputTokens: number;
  readonly outputTokens: number;
  readonly cacheReadTokens: number;
  readonly costUsd: number;
  readonly activeSkillName: string | null;
  readonly activeSkillVersion: number | null;
  readonly budgetJson: Record<string, unknown>;
  readonly spentJson: Record<string, unknown>;
  readonly status: "completed" | "blocked" | "aborted" | "failed";
  readonly errorCode?: string;
  readonly errorMessage?: string;
}

export interface ActiveRunHandle {
  readonly abort: () => void;
  readonly steer?: ((message: string) => void) | undefined;
}

export class ActiveRunRegistry {
  private readonly active = new Map<string, ActiveRunHandle>();

  register(sessionId: string, handle: ActiveRunHandle | (() => void)): () => void {
    const normalized: ActiveRunHandle = typeof handle === "function" ? { abort: handle } : handle;
    this.active.set(sessionId, normalized);
    return () => {
      if (this.active.get(sessionId) === normalized) this.active.delete(sessionId);
    };
  }

  abort(sessionId: string): boolean {
    const handle = this.active.get(sessionId);
    if (!handle) return false;
    handle.abort();
    return true;
  }

  steer(sessionId: string, message: string): boolean {
    const handle = this.active.get(sessionId);
    if (!handle?.steer) return false;
    handle.steer(message);
    return true;
  }
}
