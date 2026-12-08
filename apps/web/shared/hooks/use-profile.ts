"use client";

import useSWR from "swr";
import type { UserProfile } from "@shared/lib/auth";

interface UseProfileResult {
  profile: UserProfile | null;
  loading: boolean;
  error: string | null;
  reload: () => void;
}

/**
 * The signed-in athlete's profile (`/athletes/me`).
 *
 * Lives in `shared/` because it is the current-user primitive, not a settings
 * concern: the training-day clock and other shared code need it, and `shared/`
 * must never import from `features/`.
 */
export function useProfile(): UseProfileResult {
  const { data, error, isLoading, mutate } = useSWR<UserProfile>([
    "/athletes/me",
    {},
  ]);
  const reload = () => void mutate();

  return { profile: data ?? null, loading: isLoading, error: error?.message ?? null, reload };
}
