import { describe, expect, it } from "vitest";
import { extractApkRelease, isNewerVersion, parseVersionTag } from "./updater";

describe("updater version comparison", () => {
  it("parses android release tags with build number", () => {
    expect(parseVersionTag("android-v1.2.3-b42")).toEqual({
      major: 1,
      minor: 2,
      patch: 3,
      build: 42,
    });
  });

  it("detects newer build numbers on the same semantic version", () => {
    const current = parseVersionTag("1.0.0", 5);
    const newerBuild = parseVersionTag("android-v1.0.0-b6");
    const sameBuild = parseVersionTag("android-v1.0.0-b5");
    expect(isNewerVersion(newerBuild, current)).toBe(true);
    expect(isNewerVersion(sameBuild, current)).toBe(false);
  });

  it("extracts APK asset from GitHub release payload", () => {
    const release = extractApkRelease({
      tag_name: "android-v1.0.1-b12",
      body: "优化首页卡片",
      published_at: "2026-12-28T10:00:00Z",
      assets: [
        { name: "checksums.txt", browser_download_url: "https://example.com/checksums.txt", size: 120 },
        {
          name: "running-man-v1.0.1-b12.apk",
          browser_download_url: "https://github.com/disaeye/running-man/releases/download/android-v1.0.1-b12/running-man-v1.0.1-b12.apk",
          size: 32_000_000,
        },
      ],
    });
    expect(release?.apkName).toBe("running-man-v1.0.1-b12.apk");
    expect(release?.buildNumber).toBe(12);
    expect(release?.version).toBe("1.0.1");
  });
});
