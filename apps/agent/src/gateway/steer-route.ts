import type pg from "pg";
import { z } from "zod";
import type { ActiveRunRegistry } from "../runtime/run-types.js";
import type { SteeringBus } from "../runtime/steering-bus.js";
import { getSession } from "../store/sessions.js";
import { StoreValidationError } from "../store/types.js";
import type { HttpJsonResponse } from "./admin.js";

const SteerInputSchema = z.object({
  session_id: z.uuid(),
  action: z.enum(["abort", "steer"]).default("abort"),
  message: z.string().trim().min(1).max(1000).optional(),
});

function parseSteerPayload(rawBody: Buffer): z.infer<typeof SteerInputSchema> {
  let json: unknown;
  try {
    json = JSON.parse(rawBody.toString("utf-8"));
  } catch {
    throw new StoreValidationError("Malformed JSON request body");
  }
  const parsed = SteerInputSchema.safeParse(json);
  if (!parsed.success) throw new StoreValidationError(parsed.error.issues[0]?.message ?? "Invalid steer payload");
  return parsed.data;
}

export async function handleSteerRoute(
  deps: { readonly pool: pg.Pool; readonly activeRuns: ActiveRunRegistry; readonly steeringBus?: SteeringBus },
  rawBody: Buffer,
  athleteId: string,
): Promise<HttpJsonResponse> {
  const steer = parseSteerPayload(rawBody);
  await getSession(deps.pool, steer.session_id, athleteId);
  if (steer.action === "steer" && !steer.message) throw new StoreValidationError("steer action requires message");
  if (deps.steeringBus) {
    const out = await deps.steeringBus.publish({
      sessionId: steer.session_id,
      action: steer.action,
      ...(steer.message ? { message: steer.message } : {}),
    });
    return { statusCode: 200, body: { ok: true, ...out } };
  }
  const steered = steer.action === "steer" && steer.message ? deps.activeRuns.steer(steer.session_id, steer.message) : false;
  const aborted = steer.action === "abort" ? deps.activeRuns.abort(steer.session_id) : false;
  return { statusCode: 200, body: { ok: true, aborted, steered, broadcast: false } };
}
