import { Platform } from "react-native";
import * as FileSystem from "expo-file-system";
import * as IntentLauncher from "expo-intent-launcher";
import { checkGithubUpdate, type UpdateCheckResult } from "../core/updater";
import { getAppMeta } from "../storage/preferences";
import type { UpdateRelease } from "../core/types";

export async function checkForAppUpdate(): Promise<UpdateCheckResult> {
  const meta = getAppMeta();
  return checkGithubUpdate(meta.githubRepo, meta.version, meta.buildNumber);
}

export async function downloadAndInstallApk(
  release: UpdateRelease,
  onProgress?: (ratio: number) => void,
): Promise<void> {
  if (Platform.OS !== "android") {
    throw new Error("自动下载安装 APK 仅支持 Android 设备");
  }
  const cacheDir = FileSystem.cacheDirectory;
  if (!cacheDir) {
    throw new Error("无法访问应用缓存目录");
  }
  const safeName = release.apkName.replace(/[^a-zA-Z0-9._-]/g, "_");
  const targetUri = `${cacheDir}${safeName}`;

  const downloadResumable = FileSystem.createDownloadResumable(
    release.apkUrl,
    targetUri,
    {},
    (progress) => {
      if (progress.totalBytesExpectedToWrite > 0 && onProgress) {
        onProgress(
          Math.min(1, progress.totalBytesWritten / progress.totalBytesExpectedToWrite),
        );
      }
    },
  );

  const result = await downloadResumable.downloadAsync();
  if (!result?.uri) {
    throw new Error("更新包下载失败，请检查网络连接后重试");
  }

  const contentUri = await FileSystem.getContentUriAsync(result.uri);
  await IntentLauncher.startActivityAsync("android.intent.action.VIEW", {
    data: contentUri,
    // FLAG_GRANT_READ_URI_PERMISSION (1) | FLAG_ACTIVITY_NEW_TASK (0x10000000)
    flags: 0x10000001,
    type: "application/vnd.android.package-archive",
  });
}
