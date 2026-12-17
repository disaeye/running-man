import type { IncomingHttpHeaders } from "node:http";
import type pg from "pg";
import { handleInternalTick } from "../jobs/cloud-control.js";
import type { ScheduleIntervals } from "../jobs/scheduler.js";
import type { PgJobQueue } from "../store/queue.js";
import { handleInternalEvent } from "./internal-events.js";

interface InternalRouteDeps {
  readonly pool: pg.Pool;
  readonly jobQueue?: PgJobQueue | undefined;
  readonly eventsSecret: string;
  readonly schedules?: ScheduleIntervals | undefined;
}

export interface InternalRouteInput {
  readonly method: string;
  readonly pathname: string;
  readonly rawBody: Buffer;
  readonly headers: IncomingHttpHeaders;
}

function headerString(headers: IncomingHttpHeaders, key: string): string {
  const raw = headers[key.toLowerCase()];
  return Array.isArray(raw) ? (raw[0] ?? "") : (raw ?? "");
}

export async function dispatchInternalRoute(
  deps: InternalRouteDeps,
  req: InternalRouteInput,
): Promise<{ readonly statusCode: number; readonly body: Record<string, unknown> } | null> {
  if (req.method !== "POST") return null;
  if (req.pathname === "/internal/tick") {
    return handleInternalTick({
      pool: deps.pool,
      queue: deps.jobQueue,
      eventsSecret: deps.eventsSecret,
      providedSecret: headerString(req.headers, "x-agent-events-secret"),
      schedules: deps.schedules,
    });
  }
  if (req.pathname === "/internal/events") {
    return handleInternalEvent(
      deps.pool,
      { eventsSecret: deps.eventsSecret },
      req.rawBody,
      { eventId: headerString(req.headers, "x-event-id"), signature: headerString(req.headers, "x-signature") },
      deps.jobQueue ? { jobQueue: deps.jobQueue } : undefined,
    );
  }
  return null;
}
