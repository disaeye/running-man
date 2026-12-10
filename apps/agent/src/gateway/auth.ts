import { createHash, createPublicKey, verify, type KeyObject } from "node:crypto";

export type AgentScope = "agent:chat" | "agent:draft:confirm" | "agent:admin:read" | "agent:admin:write";

const CLOCK_SKEW_SEC = 30;
const MAX_TTL_SEC = 600;
const SHORT_TTL_SEC = 120;
const ED25519_SPKI_PREFIX = Buffer.from("302a300506032b6570032100", "hex");
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SHA256_RE = /^[0-9a-f]{64}$/;

export interface AgentTrustPolicy {
  readonly issuer: string;
  readonly audience: string;
  readonly actor: string;
  readonly scopes: ReadonlySet<AgentScope>;
}

export interface AgentTrustedKey {
  readonly publicKey: KeyObject;
  readonly policy: AgentTrustPolicy;
}

export interface VerifyRequestInput {
  readonly token: string;
  readonly requiredScope: AgentScope;
  readonly method: string;
  readonly upstreamTarget: string;
  readonly rawBody: Buffer;
  readonly nowSec?: number;
}

export interface VerifiedGrant {
  readonly subject: string;
  readonly scope: AgentScope;
  readonly operationId: string;
}

export class AgentAuthError extends Error {
  constructor(
    message: string,
    readonly statusCode: 401 | 403 = 401,
  ) {
    super(message);
  }
}

export function parseEd25519PublicKey(rawOrPem: string): KeyObject {
  const trimmed = rawOrPem.trim();
  if (trimmed.includes("BEGIN PUBLIC KEY")) {
    return createPublicKey({ key: trimmed, format: "pem", type: "spki" });
  }
  const bytes = Buffer.from(trimmed, "base64");
  if (bytes.length === 32) {
    return createPublicKey({
      key: Buffer.concat([ED25519_SPKI_PREFIX, bytes]),
      format: "der",
      type: "spki",
    });
  }
  if (bytes.length === 44) {
    return createPublicKey({ key: bytes, format: "der", type: "spki" });
  }
  throw new Error("Ed25519 public key must be PEM or 32/44-byte base64");
}

function decodeJsonSegment(segment: string): Record<string, unknown> {
  try {
    const parsed = JSON.parse(Buffer.from(segment, "base64url").toString("utf-8")) as unknown;
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
      throw new AgentAuthError("Malformed JWT JSON segment");
    }
    return parsed as Record<string, unknown>;
  } catch {
    throw new AgentAuthError("Malformed JWT JSON segment");
  }
}

function assertValidHeader(header: Record<string, unknown>): string {
  const keys = Object.keys(header).sort();
  if (keys.join(",") !== "alg,kid,typ") {
    throw new AgentAuthError("Unexpected JWT header fields");
  }
  if (header["alg"] !== "EdDSA" || header["typ"] !== "JWT" || typeof header["kid"] !== "string") {
    throw new AgentAuthError("Unsupported JWT header values");
  }
  return header["kid"];
}

function readIntClaim(val: unknown): number {
  if (typeof val !== "number" || !Number.isInteger(val)) {
    throw new AgentAuthError("Token iat/exp must be integer seconds");
  }
  return val;
}

function assertValidTiming(claims: Record<string, unknown>, requiredScope: AgentScope, nowSec: number): void {
  const iat = readIntClaim(claims["iat"]);
  const exp = readIntClaim(claims["exp"]);
  const shortTtl = requiredScope === "agent:admin:write" || requiredScope === "agent:draft:confirm";
  const maxTtl = shortTtl ? SHORT_TTL_SEC : MAX_TTL_SEC;
  if (exp <= iat || exp - iat > maxTtl) throw new AgentAuthError("Invalid token TTL");
  if (exp <= nowSec || iat > nowSec + CLOCK_SKEW_SEC) throw new AgentAuthError("Token expired or not yet valid");
}

function assertScopeAndSub(
  claims: Record<string, unknown>,
  policy: AgentTrustPolicy,
  requiredScope: AgentScope,
): string {
  const scope = claims["scope"];
  if (!Array.isArray(scope) || scope.length !== 1 || scope[0] !== requiredScope || !policy.scopes.has(requiredScope)) {
    throw new AgentAuthError("Token scope mismatch", 403);
  }
  const sub = claims["sub"];
  if (typeof sub !== "string" || !UUID_RE.test(sub)) {
    throw new AgentAuthError("Invalid token subject");
  }
  return sub;
}

function assertIdentityClaims(
  claims: Record<string, unknown>,
  policy: AgentTrustPolicy,
  requiredScope: AgentScope,
): string {
  const act = claims["act"] as Record<string, unknown> | undefined;
  if (claims["type"] !== "agent-service" || act?.["sub"] !== policy.actor) {
    throw new AgentAuthError("Token type or actor mismatch", 403);
  }
  if (claims["iss"] !== policy.issuer || claims["aud"] !== policy.audience) {
    throw new AgentAuthError("Token issuer or audience mismatch", 403);
  }
  return assertScopeAndSub(claims, policy, requiredScope);
}

function bindingFieldsMatch(
  req: Record<string, unknown>,
  input: VerifyRequestInput,
  jti: string,
): boolean {
  const bodySha = createHash("sha256").update(input.rawBody).digest("hex");
  const digest = req["body_sha256"];
  return (
    req["method"] === input.method.toUpperCase() &&
    req["path"] === input.upstreamTarget &&
    typeof digest === "string" &&
    SHA256_RE.test(digest) &&
    digest === bodySha &&
    req["operation_id"] === jti
  );
}

function assertRequestBinding(claims: Record<string, unknown>, input: VerifyRequestInput): string {
  const req = claims["request"] as Record<string, unknown> | undefined;
  const jti = claims["jti"];
  if (!req || typeof req !== "object" || typeof jti !== "string" || !UUID_RE.test(jti)) {
    throw new AgentAuthError("Missing request binding claims", 403);
  }
  if (!bindingFieldsMatch(req, input, jti)) {
    throw new AgentAuthError("Request binding mismatch", 403);
  }
  return jti;
}

export class AgentAuthVerifier {
  constructor(private readonly trustedKeys: ReadonlyMap<string, AgentTrustedKey>) {}

  verify(input: VerifyRequestInput): VerifiedGrant {
    const parts = input.token.split(".");
    if (parts.length !== 3 || !parts[0] || !parts[1] || !parts[2]) {
      throw new AgentAuthError("Malformed bearer service token");
    }
    const header = decodeJsonSegment(parts[0]);
    const kid = assertValidHeader(header);
    const trusted = this.trustedKeys.get(kid);
    if (!trusted) {
      throw new AgentAuthError("Untrusted key id");
    }
    const ok = verify(null, Buffer.from(`${parts[0]}.${parts[1]}`), trusted.publicKey, Buffer.from(parts[2], "base64url"));
    if (!ok) {
      throw new AgentAuthError("Invalid Ed25519 signature");
    }
    const claims = decodeJsonSegment(parts[1]);
    assertValidTiming(claims, input.requiredScope, input.nowSec ?? Math.floor(Date.now() / 1000));
    const subject = assertIdentityClaims(claims, trusted.policy, input.requiredScope);
    const operationId = assertRequestBinding(claims, input);
    return { subject, scope: input.requiredScope, operationId };
  }
}
