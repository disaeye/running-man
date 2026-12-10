import { randomUUID } from "node:crypto";
import type pg from "pg";
import { z } from "zod";
import { notifySteering } from "../store/pg.js";
import type { ActiveRunRegistry } from "./run-types.js";

const SteeringPayloadSchema = z.object({
  nodeId: z.string().min(1),
  sessionId: z.uuid(),
  action: z.enum(["abort", "steer"]),
  message: z.string().max(1000).optional(),
});

export interface SteeringPublishOutcome {
  readonly aborted: boolean;
  readonly steered: boolean;
  readonly broadcast: boolean;
}

export class SteeringBus {
  readonly nodeId: string;

  constructor(
    private readonly pool: pg.Pool,
    private readonly activeRuns: ActiveRunRegistry,
    nodeId: string = randomUUID(),
  ) {
    this.nodeId = nodeId;
  }

  private applyLocal(sessionId: string, action: "abort" | "steer", message?: string): boolean {
    if (action === "steer" && message) {
      return this.activeRuns.steer(sessionId, message);
    }
    return this.activeRuns.abort(sessionId);
  }

  async publish(input: {
    readonly sessionId: string;
    readonly action: "abort" | "steer";
    readonly message?: string | undefined;
  }): Promise<SteeringPublishOutcome> {
    const localHit = this.applyLocal(input.sessionId, input.action, input.message);
    const wire = JSON.stringify({
      nodeId: this.nodeId,
      sessionId: input.sessionId,
      action: input.action,
      ...(input.message ? { message: input.message } : {}),
    });
    await notifySteering(this.pool, wire);
    return {
      aborted: input.action === "abort" ? localHit : false,
      steered: input.action === "steer" ? localHit : false,
      broadcast: true,
    };
  }

  handleRemotePayload(raw: string): boolean {
    let json: unknown;
    try {
      json = JSON.parse(raw);
    } catch {
      return false;
    }
    const parsed = SteeringPayloadSchema.safeParse(json);
    if (!parsed.success || parsed.data.nodeId === this.nodeId) return false;
    return this.applyLocal(parsed.data.sessionId, parsed.data.action, parsed.data.message);
  }
}
