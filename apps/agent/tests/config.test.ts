import { generateKeyPairSync, randomBytes } from "node:crypto";
import { expect, test } from "vitest";
import { loadAgentConfig } from "../src/entries/config.js";

function validBaseEnv(): NodeJS.ProcessEnv {
  const kp = generateKeyPairSync("ed25519");
  const pubRaw = kp.publicKey.export({ format: "der", type: "spki" }).subarray(-32).toString("base64");
  return {
    DATABASE_URL: "postgresql://agent_app:pw@postgres:5432/running_man_agent",
    MCP_URL: "http://mcp:31007/mcp",
    AGENT_SECRETS_KEY: randomBytes(32).toString("base64"),
    AGENT_EVENTS_SECRET: randomBytes(32).toString("hex"),
    AGENT_SIGNING_KID: "api-1",
    AGENT_SIGNING_PUBLIC_KEY: pubRaw,
  };
}

test("loadAgentConfig parses valid Zod-validated environment configuration", () => {
  const cfg = loadAgentConfig(validBaseEnv());
  expect(cfg.host).toBe("127.0.0.1");
  expect(cfg.port).toBe(31005);
  expect(cfg.mcpUrl).toBe("http://mcp:31007/mcp");
  expect(cfg.fakeModel).toBe(false);
  expect(cfg.inlineWorker).toBe(true);
  expect(cfg.horizonIntervalMs).toBe(3_600_000);
  expect(cfg.evalIntervalMs).toBe(3_600_000);
  expect(cfg.trustedKeys.has("api-1")).toBe(true);
  const workerOff = loadAgentConfig({ ...validBaseEnv(), AGENT_INLINE_WORKER: "0", AGENT_HORIZON_INTERVAL_MS: "120000", AGENT_EVAL_INTERVAL_MS: "180000" });
  expect(workerOff.inlineWorker).toBe(false);
  expect(workerOff.horizonIntervalMs).toBe(120_000);
  expect(workerOff.evalIntervalMs).toBe(180_000);
});

test("loadAgentConfig fails fast on missing DATABASE_URL, invalid MCP_URL, missing secrets, and unpaired signing keys", () => {
  const noDb = validBaseEnv();
  delete noDb["DATABASE_URL"];
  expect(() => loadAgentConfig(noDb)).toThrow(/DATABASE_URL/i);

  expect(() => loadAgentConfig({ ...validBaseEnv(), MCP_URL: "not-a-url" })).toThrow(/MCP_URL/i);

  const noSecrets = validBaseEnv();
  delete noSecrets["AGENT_SECRETS_KEY"];
  expect(() => loadAgentConfig(noSecrets)).toThrow(/AGENT_SECRETS_KEY/);
  expect(() => loadAgentConfig({ ...noSecrets, AGENT_EVENTS_SECRET: "", FAKE_MODEL: "1" }).fakeModel).not.toThrow();
  expect(loadAgentConfig({ ...noSecrets, AGENT_EVENTS_SECRET: "", FAKE_MODEL: "1" }).fakeModel).toBe(true);

  const halfKey = validBaseEnv();
  delete halfKey["AGENT_SIGNING_PUBLIC_KEY"];
  expect(() => loadAgentConfig(halfKey)).toThrow(/AGENT_SIGNING requires both KID and PUBLIC_KEY/);

  const unconfigured = {
    ...validBaseEnv(),
    AGENT_SIGNING_KID: "",
    AGENT_SIGNING_PUBLIC_KEY: "",
    AGENT_ADMIN_SIGNING_KID: "",
    AGENT_ADMIN_SIGNING_PUBLIC_KEY: "",
  };
  expect(loadAgentConfig(unconfigured).trustedKeys.size).toBe(0);
});
