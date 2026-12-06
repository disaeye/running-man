"use client";

import { ActivitySummaryRow } from "@features/activity/components/ActivitySummaryRow";
import { Card } from "@shared/ui/Card";
import {
  useSessionClassifications,
  type SessionClassificationItem,
} from "@features/activity/hooks/useSessionClassifications";
import { activityDetailUrl } from "@shared/config/training-nav";
import type { ActivitySummary } from "@shared/types/activity";

export interface SessionCardProps {
  readonly activity: ActivitySummary;
  readonly classification?: SessionClassificationItem | null;
  readonly returnTo: string;
  readonly onClick?: () => void;
  /** Render the GPS route as a faint background texture (needs summary_polyline). */
  readonly showRoute?: boolean;
}

export function SessionCard({
  activity,
  classification,
  returnTo,
  onClick,
  showRoute: _showRoute = false,
}: SessionCardProps) {
  const { byActivityId } = useSessionClassifications(undefined, undefined, classification === undefined);
  const stored = classification !== undefined ? classification : byActivityId.get(activity.activity_id);

  return (
    <Card padding="none" data-testid="session-card">
      <ActivitySummaryRow
        activity={activity}
        classification={stored}
        href={activityDetailUrl(activity.activity_id, returnTo)}
        onClick={onClick}
      />
    </Card>
  );
}
