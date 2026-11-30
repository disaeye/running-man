// The key ImportPanel reads and writes; kept here so sign-out can clear it too.
const IMPORT_HISTORY_KEY = "rm_upload_history";

export function clearImportHistory(): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(IMPORT_HISTORY_KEY);
  } catch {
    // ignore storage errors
  }
}
