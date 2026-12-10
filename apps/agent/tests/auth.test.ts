import { createHash, createHmac, generateKeyPairSync, randomUUID, sign } from "node:crypto";
import { expect, test } from "vitest";
import { AgentAuthError, AgentAuthVerifier, parseEd25519PublicKey } from "../src/gateway/auth.js";

function issueTestJwt(opts: {
  privateKey: ReturnType<typeof generateKeyPairSync>["privateKey"];
  kid: string;
  iss: string;
  aud: string;
  act: string;
  sub: string;
  scope: string[];
  method: string;
  path: string;
  body: string;
  opId?: string;
  ttlSec?: number;
  nowSec?: number;
}): string {
  const now = opts.nowSec ?? Math.floor(Date.now() / 1000);
  const opId = opts.opId ?? randomUUID();
  const header = Buffer.from(JSON.stringify({ alg: "EdDSA", kid: opts.kid, typ: "JWT" })).toString("base64url");
  const claims = Buffer.from(
    JSON.stringify({
      type: "agent-service",
      iss: opts.iss,
      aud: opts.aud,
      act: { sub: opts.act },
      sub: opts.sub,
      scope: opts.scope,
      iat: now,
      exp: now + (opts.ttlSec ?? 60),
      request: {
        method: opts.method,
        path: opts.path,
        body_sha256: createHash("sha256").update(opts.body).digest("hex"),
        operation_id: opId,
      },
      jti: opId,
    }),
  ).toString("base64url");
  const sig = sign(null, Buffer.from(`${header}.${claims}`), opts.privateKey).toString("base64url");
  return `${header}.${claims}.${sig}`;
}

test("verifies chat and separate admin-write EdDSA keys with strict binding", () => {
  const apiKeys = generateKeyPairSync("ed25519");
  const adminKeys = generateKeyPairSync("ed25519");
  const apiRaw = apiKeys.publicKey.export({ format: "der", type: "spki" }).subarray(-32).toString("base64");
  const adminPem = adminKeys.publicKey.export({ format: "pem", type: "spki" }).toString();

  const verifier = new AgentAuthVerifier(
    new Map([
      ["api-1", { publicKey: parseEd25519PublicKey(apiRaw), policy: { issuer: "running-man-api", audience: "agent-api", actor: "api-server", scopes: new Set(["agent:chat", "agent:admin:read"]) } }],
      ["admin-1", { publicKey: parseEd25519PublicKey(adminPem), policy: { issuer: "running-man-api-admin", audience: "agent-api", actor: "api-admin", scopes: new Set(["agent:admin:write"]) } }],
    ]),
  );

  const sub = randomUUID();
  const body = JSON.stringify({ client_message_id: randomUUID(), message: "hi" });
  const chatToken = issueTestJwt({
    privateKey: apiKeys.privateKey,
    kid: "api-1",
    iss: "running-man-api",
    aud: "agent-api",
    act: "api-server",
    sub,
    scope: ["agent:chat"],
    method: "POST",
    path: "chat",
    body,
  });
  expect(verifier.verify({ token: chatToken, requiredScope: "agent:chat", method: "POST", upstreamTarget: "chat", rawBody: Buffer.from(body) }).subject).toBe(sub);

  expect(() =>
    verifier.verify({ token: chatToken, requiredScope: "agent:chat", method: "POST", upstreamTarget: "chat", rawBody: Buffer.from(`${body} `) }),
  ).toThrow(AgentAuthError);

  const escalated = issueTestJwt({
    privateKey: apiKeys.privateKey,
    kid: "api-1",
    iss: "running-man-api",
    aud: "agent-api",
    act: "api-server",
    sub,
    scope: ["agent:admin:write"],
    method: "PATCH",
    path: "admin/config",
    body: "{}",
  });
  expect(() =>
    verifier.verify({ token: escalated, requiredScope: "agent:admin:write", method: "PATCH", upstreamTarget: "admin/config", rawBody: Buffer.from("{}") }),
  ).toThrow(AgentAuthError);

  const adminToken = issueTestJwt({
    privateKey: adminKeys.privateKey,
    kid: "admin-1",
    iss: "running-man-api-admin",
    aud: "agent-api",
    act: "api-admin",
    sub,
    scope: ["agent:admin:write"],
    method: "PATCH",
    path: "admin/config",
    body: "{}",
    ttlSec: 90,
  });
  expect(verifier.verify({ token: adminToken, requiredScope: "agent:admin:write", method: "PATCH", upstreamTarget: "admin/config", rawBody: Buffer.from("{}") }).scope).toBe("agent:admin:write");

  const tooLongAdmin = issueTestJwt({
    privateKey: adminKeys.privateKey,
    kid: "admin-1",
    iss: "running-man-api-admin",
    aud: "agent-api",
    act: "api-admin",
    sub,
    scope: ["agent:admin:write"],
    method: "PATCH",
    path: "admin/config",
    body: "{}",
    ttlSec: 300,
  });
  expect(() =>
    verifier.verify({ token: tooLongAdmin, requiredScope: "agent:admin:write", method: "PATCH", upstreamTarget: "admin/config", rawBody: Buffer.from("{}") }),
  ).toThrow(AgentAuthError);
});

export function signTestHmac(body: Buffer, secret: string): string {
  return createHmac("sha256", secret).update(body).digest("hex");
}
