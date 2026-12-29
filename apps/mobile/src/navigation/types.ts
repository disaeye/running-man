import type { CalendarEvent } from "../core/types";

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
  Training: undefined;
  Analysis: undefined;
  Me: undefined;
};
