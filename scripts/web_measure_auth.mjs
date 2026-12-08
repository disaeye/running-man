/**
 * Skip policy and QA-auth freshness for the browser measurement gates.
 *
 * These gates measure the *running* app, so they can fail to measure for
 * reasons that have nothing to do with the code: no Chromium, no QA storage
 * state, an expired 15-minute token. Every one of those used to print
 * `skipped: …` and exit 0, so the measurement gate runner recorded a pass for
 * a measurement that never happened — the exact class of blind spot this
 * refactor exists to remove. A gate that cannot measure now fails; `--allow-skip` (or
 * `MEASURE_ALLOW_SKIP=1`) is the explicit opt-out for environments without a
 * browser.
 *
 * The token itself is refreshed here rather than left to the operator: the QA
 * bootstrap mints a read-only token against the same database, so an expired
 * one is a fixable precondition, not a reason to report nothing.
 */
import { execFile } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);
const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const PYTHON = path.join(REPO_ROOT, "apps", "api", ".venv", "bin", "python");
const BOOTSTRAP = path.join(REPO_ROOT, "scripts", "bootstrap_web_qa_auth.py");

export const ALLOW_SKIP_FLAG = "--allow-skip";

/** Whether the caller explicitly tolerates a gate that could not measure. */
export function skipAllowed(argv = process.argv) {
  return argv.includes(ALLOW_SKIP_FLAG) || process.env.MEASURE_ALLOW_SKIP === "1";
}

/**
 * End the process for a gate that could not measure.
 *
 * Exit 1 by default so a silent pass is impossible; exit 0 only when the caller
 * asked for it.
 */
export function failOnSkip(reason, argv = process.argv) {
  if (skipAllowed(argv)) {
    console.log(`skipped (allowed by ${ALLOW_SKIP_FLAG}): ${reason}`);
    process.exit(0);
  }
  console.error(
    `NOT MEASURED: ${reason}\n` +
      "A measurement gate that cannot measure must fail; a silent pass hides regressions.\n" +
      `fix: start the app, run \`npm run qa:auth-bootstrap\` in apps/web, or pass ${ALLOW_SKIP_FLAG} to tolerate the skip.`,
  );
  process.exit(1);
}

function messageOf(error) {
  return error instanceof Error ? error.message : String(error);
}

async function tokenCheck({ base, state }) {
  let token;
  try {
    token = JSON.parse(readFileSync(state, "utf8")).cookies?.find((c) => c.name === "access_token")?.value;
  } catch (error) {
    return { error: `${state} is unreadable: ${messageOf(error)}` };
  }
  if (!token) return { error: `no access_token cookie in ${state}` };
  try {
    const response = await fetch(`${base}/api/v1/athletes/me`, {
      headers: { cookie: `access_token=${token}` },
      signal: AbortSignal.timeout(8000),
    });
    return response.ok ? { ok: true } : { expired: true, status: response.status };
  } catch (error) {
    return { error: `${base} answered no API check: ${messageOf(error)}` };
  }
}

/** Mint a fresh read-only QA token into `state`. Returns a problem string or null. */
export async function refreshQaAuth({ base, state }) {
  // The bootstrap resolves a relative `--storage-state` inside `apps/api`
  // (it chdirs there to read the API settings), so a repo-relative path would
  // silently write the fresh token somewhere the gate never reads.
  const target = path.resolve(REPO_ROOT, state);
  try {
    await execFileAsync(
      PYTHON,
      [BOOTSTRAP, "--storage-state", target, "--api-url", `${base}/api/v1/athletes/me`],
      { cwd: REPO_ROOT, timeout: 90_000 },
    );
    return null;
  } catch (error) {
    return `QA auth bootstrap failed: ${messageOf(error)}`;
  }
}

/**
 * Confirm the QA token works, refreshing it once when it has expired.
 *
 * Returns null when the state is usable, else the reason it is not.
 */
export async function ensureQaAuth({ base, state }) {
  const first = await tokenCheck({ base, state });
  if (first.ok) return null;
  if (first.error) return first.error;
  const refreshed = await refreshQaAuth({ base, state });
  if (refreshed) return refreshed;
  const second = await tokenCheck({ base, state });
  if (second.ok) return null;
  if (second.error) return second.error;
  return `QA token is still rejected after bootstrap (HTTP ${second.status})`;
}
