import type { CalendarEvent } from "../core/types";

export type AnalysisDimensionTab = "performance" | "load" | "body" | "strength";
export type TrainingSubTab = "schedule" | "log";
export type TrainingCalMode = "week" | "month";

export type RootStackParamList = {
  MainTabs: undefined;
  ActivityDetail: { activityId: string; title?: string };
  WorkoutDetail: { event: CalendarEvent };
  PlanDetail: undefined;
  PlanAdjustments: undefined;
  Goals: undefined;
  Passport: undefined;
  StrengthLog: undefined;
  Coach: { contextLabel?: string; initialPrompts?: readonly string[] } | undefined;
  DataManagement: undefined;
  Settings: undefined;
  Login: undefined;
};

export type MainTabParamList = {
  Today: undefined;
  Training: { subTab?: TrainingSubTab; calMode?: TrainingCalMode } | undefined;
  Analysis: { tab?: AnalysisDimensionTab } | undefined;
  Me: { focus?: "shoes" | "profile" } | undefined;
};
