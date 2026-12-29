import { checkGithubUpdate, type UpdateCheckResult } from "../core/updater";
import { getAppMeta } from "../storage/preferences";
import type { UpdateRelease } from "../core/types";

export async function checkForAppUpdate(): Promise<UpdateCheckResult> {
  const meta = getAppMeta();
  return checkGithubUpdate(meta.githubRepo, meta.version, meta.buildNumber);
}

export async function downloadAndInstallApk(
  _release: UpdateRelease,
  onProgress?: (ratio: number) => void,
): Promise<void> {
  if (onProgress) onProgress(1);
}
