import type { UpdateRelease } from "./types";

interface GithubReleaseAsset {
  readonly name?: string;
  readonly browser_download_url?: string;
  readonly size?: number;
}

interface GithubReleasePayload {
  readonly tag_name?: string;
  readonly body?: string;
  readonly published_at?: string;
  readonly assets?: readonly GithubReleaseAsset[];
}

export interface ParsedVersion {
  readonly major: number;
  readonly minor: number;
  readonly patch: number;
  readonly build: number;
}

/**
 * Parses release tags like "android-v1.0.2-b14", "v1.2.0", or "1.0.0+5".
 */
export function parseVersionTag(tag: string, fallbackBuild = 0): ParsedVersion {
  const versionMatch = /(\d+)\.(\d+)\.(\d+)/.exec(tag);
  const buildMatch = /(?:-b|\+)(\d+)/i.exec(tag);
  return {
    major: versionMatch ? Number.parseInt(versionMatch[1]!, 10) : 0,
    minor: versionMatch ? Number.parseInt(versionMatch[2]!, 10) : 0,
    patch: versionMatch ? Number.parseInt(versionMatch[3]!, 10) : 0,
    build: buildMatch ? Number.parseInt(buildMatch[1]!, 10) : fallbackBuild,
  };
}

export function isNewerVersion(
  remote: ParsedVersion,
  current: ParsedVersion,
): boolean {
  if (remote.major !== current.major) return remote.major > current.major;
  if (remote.minor !== current.minor) return remote.minor > current.minor;
  if (remote.patch !== current.patch) return remote.patch > current.patch;
  return remote.build > current.build;
}

const BOILERPLATE_PATTERNS = [
  /自动构建包/i,
  /github\s*releases/i,
  /我的\s*[→>-]+\s*系统设置/i,
  /fast-repack|full-gradle|arm64-v8a/i,
  /^commit\s+[0-9a-f]{7,}/i,
];

export function formatReleaseNotes(rawBody?: string | null): readonly string[] {
  if (!rawBody?.trim()) return ["包含最新功能优化与稳定性修复"];
  const items: string[] = [];
  for (const rawLine of rawBody.split(/\r?\n/)) {
    let line = rawLine
      .trim()
      .replace(/^#{1,6}\s*/, "")
      .replace(/^[-*•]\s*/, "")
      .replace(/[`*_]/g, "")
      .trim();
    if (!line) continue;
    if (BOILERPLATE_PATTERNS.some((re) => re.test(line))) continue;
    line = line.replace(/^(feat|fix|refactor|perf)(\([^)]*\))?:\s*/i, "").trim();
    if (!line) continue;
    if (!items.includes(line)) items.push(line);
    if (items.length >= 5) break;
  }
  return items.length > 0 ? items : ["包含最新功能优化与稳定性修复"];
}

export function extractApkRelease(payload: GithubReleasePayload): UpdateRelease | null {
  const tagName = payload.tag_name?.trim();
  if (!tagName) return null;
  const assets = payload.assets ?? [];
  const apk =
    assets.find((a) => a.name?.toLowerCase().endsWith(".apk") && a.browser_download_url) ?? null;
  if (!apk || !apk.browser_download_url || !apk.name) return null;

  const parsed = parseVersionTag(tagName);
  return {
    tagName,
    version: `${parsed.major}.${parsed.minor}.${parsed.patch}`,
    buildNumber: parsed.build,
    releaseNotes: formatReleaseNotes(payload.body).join("\n"),
    publishedAt: payload.published_at ?? "",
    apkUrl: apk.browser_download_url,
    apkName: apk.name,
    apkSizeBytes: apk.size ?? 0,
  };
}

export interface UpdateCheckResult {
  readonly hasUpdate: boolean;
  readonly currentVersion: string;
  readonly currentBuildNumber: number;
  readonly release: UpdateRelease | null;
}

export async function checkGithubUpdate(
  githubRepo: string,
  currentVersion: string,
  currentBuildNumber: number,
  fetcher: typeof fetch = fetch,
): Promise<UpdateCheckResult> {
  const url = `https://api.github.com/repos/${githubRepo}/releases/latest`;
  const response = await fetcher(url, {
    headers: {
      Accept: "application/vnd.github+json",
      "User-Agent": "RunningMan-Android-Updater",
    },
  });
  if (response.status === 404) {
    return {
      hasUpdate: false,
      currentVersion,
      currentBuildNumber,
      release: null,
    };
  }
  if (!response.ok) {
    throw new Error(`检查更新失败（GitHub HTTP ${response.status}）`);
  }
  const payload = (await response.json()) as GithubReleasePayload;
  const release = extractApkRelease(payload);
  if (!release) {
    return {
      hasUpdate: false,
      currentVersion,
      currentBuildNumber,
      release: null,
    };
  }
  const currentParsed = parseVersionTag(currentVersion, currentBuildNumber);
  const remoteParsed = parseVersionTag(release.tagName, release.buildNumber);
  return {
    hasUpdate: isNewerVersion(remoteParsed, currentParsed),
    currentVersion,
    currentBuildNumber,
    release,
  };
}
