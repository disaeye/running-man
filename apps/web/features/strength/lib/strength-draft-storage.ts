import type { DraftStrengthExercise } from "../types";

export const STRENGTH_DRAFT_STORAGE_KEY = "rm.strength.draft.v1";

export interface StoredStrengthDraft {
  readonly day: string;
  readonly title: string;
  readonly rpe: number;
  readonly drafts: DraftStrengthExercise[];
  readonly savedAt: number;
}

export function loadStrengthDraft(): StoredStrengthDraft | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(STRENGTH_DRAFT_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StoredStrengthDraft>;
    if (!Array.isArray(parsed.drafts) || parsed.drafts.length === 0) return null;
    return {
      day: typeof parsed.day === "string" ? parsed.day : "",
      title: typeof parsed.title === "string" ? parsed.title : "跑者力量训练",
      rpe: typeof parsed.rpe === "number" ? parsed.rpe : 7,
      drafts: parsed.drafts,
      savedAt: typeof parsed.savedAt === "number" ? parsed.savedAt : Date.now(),
    };
  } catch {
    return null;
  }
}

export function saveStrengthDraft(payload: Omit<StoredStrengthDraft, "savedAt">): void {
  if (typeof window === "undefined") return;
  try {
    if (payload.drafts.length === 0) {
      window.localStorage.removeItem(STRENGTH_DRAFT_STORAGE_KEY);
      return;
    }
    window.localStorage.setItem(
      STRENGTH_DRAFT_STORAGE_KEY,
      JSON.stringify({ ...payload, savedAt: Date.now() }),
    );
  } catch {
    // ignore storage quota errors
  }
}

export function clearStrengthDraft(): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(STRENGTH_DRAFT_STORAGE_KEY);
  } catch {
    // ignore storage errors
  }
}
