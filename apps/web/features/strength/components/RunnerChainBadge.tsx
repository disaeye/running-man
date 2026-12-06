import { Badge } from "@shared/ui/Badge";
import { RUNNER_CHAIN_LABEL } from "../types";

// Cropped anatomical contours with filled target areas, legible at badge scale.
const BODY_REGIONS: Readonly<Record<string, { outline: string; muscle: string }>> = {
  core_anti_rot: {
    outline: "M5 3c2 1 4 2 7 2s5-1 7-2l-2 7c-.8 3-.1 6 1 9l-6 2-6-2c1.1-3 1.8-6 1-9Z",
    muscle: "M9 9h2v4H9Zm4 0h2v4h-2Zm-4 6h2v3H9Zm4 0h2v3h-2Z",
  },
  hip_glute: {
    outline: "M7 3c1 2 2 3 5 3s4-1 5-3l3 8c1 4-1 6-2 10m-12 0c-1-4-3-6-2-10l3-8m3 18 2-5 2 5",
    muscle: "M6 10c2-2 4-2 5 1v4c-3 2-6 0-5-5Zm12 0c-2-2-4-2-5 1v4c3 2 6 0 5-5Z",
  },
  quad_knee: {
    outline: "M7 3c-1 3-2 6 0 10l2 4v4m7-18c3 4 3 7 1 10l-2 4v4m-6-4c2 1 4 1 6 0",
    muscle: "M10 5c4-1 6 2 5 5l-2 5c-1 2-3 1-3-1L8 9c0-2 1-3 2-4Z",
  },
  posterior: {
    outline: "M5 4c0 3 1 5 4 6l3 1 3 6 1 4M5 4c5 1 9 0 12-1 2 5 0 8 1 12l2 5m-11-9c0 4 2 7 3 10",
    muscle: "M12 8c3-1 4 0 4 3l1 6-2 1-2-5c-1-2-2-4-1-5Z",
  },
  calf_ankle: {
    outline: "M8 3c-2 3-2 5 0 8l3 5v3l-2 2h10c2 0 2-2 0-2l-5-3 1-5c2-3 2-6 0-8",
    muscle: "M10 5c2-2 5 0 4 3l-2 5-2-3c-1-2-1-4 0-5Z",
  },
};

export function RunnerChainBadge({ chain }: { readonly chain: string }) {
  const art = Object.hasOwn(BODY_REGIONS, chain) ? BODY_REGIONS[chain] : undefined;
  if (!art) return null;
  const label = RUNNER_CHAIN_LABEL[chain] ?? chain;
  return (
    <Badge variant="neutral" data-runner-chain={chain} className="size-7 justify-center px-0 py-0" title={label}>
      <svg viewBox="0 0 24 24" className="size-5 shrink-0" aria-hidden="true" data-anatomy-glyph={chain}>
        <path d={art.outline} fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
        <path d={art.muscle} fill="currentColor" data-target-muscle={chain} />
      </svg>
      <span className="sr-only">{label}</span>
    </Badge>
  );
}
