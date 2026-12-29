import { describe, expect, it } from "vitest";
import { extractApkRelease, formatReleaseNotes, isNewerVersion, parseVersionTag } from "./updater";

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

  it("strips noisy CI boilerplate and keeps concise changelog lines", () => {
    const noisy = [
      "Running Man Android 自动构建包（Commit `abc1234`，模式：`fast-repack`，架构：`arm64-v8a`）。",
      "- 支持直接在 GitHub Releases 页面下载安装",
      "- 已安装用户可在 App 内「我的 → 系统设置 → 检查更新」一键下载安装",
    ].join("\n");
    expect(formatReleaseNotes(noisy)).toEqual(["包含最新功能优化与稳定性修复"]);

    const clean = "- feat(mobile): 新增训练月历与目标里程碑\n- fix(mobile): 优化图表坐标轴与配速曲线";
    expect(formatReleaseNotes(clean)).toEqual([
      "新增训练月历与目标里程碑",
      "优化图表坐标轴与配速曲线",
    ]);
  });
});
