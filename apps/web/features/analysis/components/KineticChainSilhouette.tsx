"use client";

export interface KineticChainNode {
  readonly key: string;
  readonly label: string;
  readonly hard_sets: number;
  readonly target_sets: number;
}

const TORSO = "M38 31Q31 32 25 38L20 57l-6 22-4 6q0 4 4 5l7-6 9-23 4-11 2 17-4 20q-3 13 1 31l3 22-1 23-5 11q-1 3 3 3h11l3-4 1-15 3-28 3-35 4 35 3 28 1 15 3 4h11q4 0 3-3l-5-11-1-23 3-22q4-18 1-31l-4-20 2-17 4 11 9 23 7 6q4-1 4-5l-4-6-6-22-5-19q-6-6-13-7l-8-3v-8H46v8Z";
const REGIONS = {
  core_anti_rot: "M40 48q14 4 28 0l-1 19 2 6q-15 7-30 0l2-6Z",
  quad_knee: "M37 86q10 1 14 8l-3 24q-4 10-10 5l-3-20q-2-10 2-17Zm34 0q-10 1-14 8l3 24q4 10 10 5l3-20q2-10-2-17Z",
  hip_glute: "M39 68q9 3 15 6 6-3 15-6l4 14q-5 11-13 10l-6-6-6 6q-8 1-13-10Z",
  posterior: "M37 94q8 2 14 1l-3 24q-4 8-10 4l-3-17Zm34 0q-8 2-14 1l3 24q4 8 10 4l3-17Z",
  calf_ankle: "M37 131q5-4 11 0l-2 16-2 18h-5l-1-14Zm34 0q-5-4-11 0l2 16 2 18h5l1-14Z",
} as const;

const VIEWS = [
  { x: 0, keys: ["core_anti_rot", "quad_knee"] },
  { x: 108, keys: ["hip_glute", "posterior", "calf_ankle"] },
] as const;

function coverage(chain: KineticChainNode) {
  if (chain.hard_sets === 0) return { state: "uncovered", color: "var(--color-domain-warm)", opacity: 0.2 };
  const reached = chain.target_sets > 0 && chain.hard_sets >= chain.target_sets;
  return reached
    ? { state: "reached", color: "var(--color-fill-recovery)", opacity: 0.88 }
    : { state: "recorded", color: "var(--color-primary)", opacity: 0.68 };
}

export function KineticChainSilhouette({ chains }: { readonly chains: readonly KineticChainNode[] }) {
  const byKey = new Map(chains.map((chain) => [chain.key, chain]));
  return (
    <div data-testid="kinetic-chain-figure" className="flex flex-wrap items-center justify-center gap-x-5 gap-y-3">
      <svg viewBox="0 0 216 180" role="img" aria-label="跑者五大动力链，人体正面与背面"
        className="block w-52 shrink-0">
        {VIEWS.map(({ x, keys }) => (
          <g key={x} transform={`translate(${x} 0)`}>
            <g fill="var(--color-surface-overlay)" stroke="var(--color-text-muted)" strokeWidth="1" strokeOpacity="0.55">
              <path d={TORSO} />
              <ellipse cx="54" cy="17" rx="10" ry="13" />
            </g>
            {keys.map((key) => {
              const chain = byKey.get(key);
              if (!chain) return null;
              const tone = coverage(chain);
              return <path key={key} data-chain-region={key} data-coverage={tone.state} d={REGIONS[key]}
                fill={tone.color} fillOpacity={tone.opacity} stroke={tone.color} strokeWidth="1.25"
                strokeLinejoin="round" strokeDasharray={tone.state === "uncovered" ? "2 2" : undefined} />;
            })}
          </g>
        ))}
      </svg>
      <ul className="grid w-44 max-w-full shrink-0 gap-1.5 text-caption1" aria-label="动力链有效组数">
        {chains.map((chain) => (
          <li key={chain.key} className="flex items-baseline justify-between gap-2">
            <span className="text-text-secondary">{chain.label}</span>
            <span className="num shrink-0 text-text-primary">
              {chain.hard_sets}{chain.target_sets > 0 ? ` / ${chain.target_sets}` : ""} 组
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}
