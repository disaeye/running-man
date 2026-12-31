import * as BackgroundFetch from "expo-background-fetch";
import * as TaskManager from "expo-task-manager";
import { fetchWithCache, flushPendingMutations } from "./api-client";
import { syncHealthConnectSilently } from "./health-connect";

const SYNC_TASK_NAME = "running-man-background-sync";

TaskManager.defineTask(SYNC_TASK_NAME, async () => {
  try {
    await flushPendingMutations();
    await syncHealthConnectSilently(7).catch(() => null);
    await fetchWithCache("home_summary", "/home/summary", { forceNetwork: true });
    return BackgroundFetch.BackgroundFetchResult.NewData;
  } catch {
    return BackgroundFetch.BackgroundFetchResult.Failed;
  }
});

export async function registerBackgroundSync(): Promise<void> {
  try {
    const registered = await TaskManager.isTaskRegisteredAsync(SYNC_TASK_NAME);
    if (registered) return;
    await BackgroundFetch.registerTaskAsync(SYNC_TASK_NAME, {
      minimumInterval: 30 * 60,
      stopOnTerminate: false,
      startOnBoot: true,
    });
  } catch {
    // Background fetch may be unavailable in restricted emulators.
  }
}
