import type { ScopedMutator } from "swr";
import { logout } from "@shared/lib/auth";
import { clearCachedTimezone } from "@shared/lib/training-day";
import { clearStrengthDraft } from "@features/strength/lib/strength-draft-storage";
import { clearImportHistory } from "@features/data/lib/import-history";

/**
 * End the session and forget everything this account left on the device.
 *
 * The draft, the import history and the cached zone belong to one account; a
 * different one signing in on the same browser must not start from them, and
 * the SWR cache must not show the previous athlete's numbers while the first
 * request of the next session is in flight.
 */
export async function signOut(mutate: ScopedMutator): Promise<void> {
  await logout();
  clearStrengthDraft();
  clearImportHistory();
  clearCachedTimezone();
  await mutate(() => true, undefined, { revalidate: false });
}
