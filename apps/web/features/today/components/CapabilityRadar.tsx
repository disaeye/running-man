"use client";

import type { CapabilityPillarItem } from "../lib/capability-pillars";

const SHORT_LABEL: Record<CapabilityPillarItem["key"], string> = {
  aerobic: "跑力",
  endurance: "耐力",
  polarization: "极化",
  strength: "力量",
  adherence: "执行",
};

const CX = 130;
const CY = 114;
const RADIUS = 72;
const RINGS = [0.25, 0.5, 0.75, 1] as const;

function polarPoint(index: number, total: number, ratio: number): { x: number; y: number } {
  const angle = -Math.PI / 2 + (index * 2 * Math.PI) / total;
  return {
    x: CX + Math.cos(angle) * RADIUS * ratio,
    y: CY + Math.sin(angle) * RADIUS * ratio,
  };
}

function polygonPoints(values: readonly number[]): string {
  return values
    .map((ratio, idx) => {
      const p = polarPoint(idx, values.length, ratio);
      return `${p.x.toFixed(1)},${p.y.toFixed(1)}`;
    })
    .join(" ");
}

/**
 * 五维能力雷达图（SVG 矢量几何）：
 * 全部顶点由真实能力百分比（pct）驱动；薄雾紫多边形面积表达当前形态，
 * 晴海蓝虚线外环表达目标基准，唯一短板顶点以暖杏琥珀圆点标出。
 */
export function CapabilityRadar({ pillars }: { readonly pillars: readonly CapabilityPillarItem[] }) {
  const count = pillars.length;
  if (count < 3) return null;

  const ratios = pillars.map(({ pct }) => pct != null && Number.isFinite(pct) ? Math.max(0, Math.min(1, pct / 100)) : null);
  const complete = ratios.every((ratio) => ratio != null);
  const points = ratios.map((ratio, idx) => ratio == null ? null : polarPoint(idx, count, ratio));
  const description = pillars.map((pillar, idx) => `${SHORT_LABEL[pillar.key]} ${ratios[idx] == null ? "暂无数据" : `${pillar.pct}%`}`).join("，");

  return (
    <svg
      viewBox="0 0 260 226"
      role="img"
      aria-label={`五维跑步能力雷达图：${description}`}
      className="mx-auto block h-auto w-full max-w-[244px] select-none"
    >
      {RINGS.map((ring) => (
        <polygon
          key={ring}
          points={polygonPoints(Array.from({ length: count }, () => ring))}
          fill="none"
          stroke={ring === 1 ? "var(--color-fill-recovery)" : "var(--color-border-subtle)"}
          strokeWidth={ring === 1 ? 1.25 : 1}
          strokeDasharray={ring === 1 ? "3 3" : undefined}
          strokeOpacity={ring === 1 ? 0.55 : 0.9}
        />
      ))}

      {pillars.map((pillar, idx) => {
        const outer = polarPoint(idx, count, 1);
        return (
          <line
            key={pillar.key}
            x1={CX}
            y1={CY}
            x2={outer.x.toFixed(1)}
            y2={outer.y.toFixed(1)}
            stroke="var(--color-border-subtle)"
            strokeWidth={1}
          />
        );
      })}

      {complete ? (
        <polygon
          points={polygonPoints(ratios)}
          fill="var(--color-primary)"
          fillOpacity={0.18}
          stroke="var(--color-primary)"
          strokeWidth={2}
          strokeLinejoin="round"
        />
      ) : points.map((point, idx) => {
        const next = points[(idx + 1) % count];
        return point && next ? (
          <line key={pillars[idx]?.key} x1={point.x} y1={point.y} x2={next.x} y2={next.y} stroke="var(--color-primary)" strokeWidth={2} />
        ) : null;
      })}

      {pillars.map((pillar, idx) => {
        const pt = points[idx];
        const labelPt = polarPoint(idx, count, 1.26);
        const isWarn = pillar.isBottleneck || pillar.status === "warn";
        const dotColor = isWarn ? "var(--color-fill-warm)" : "var(--color-fill-recovery)";

        const anchor =
          Math.abs(labelPt.x - CX) < 10 ? "middle" : labelPt.x > CX ? "start" : "end";

        return (
          <g key={pillar.key}>
            {pillar.isBottleneck && pt ? (
              <circle
                cx={pt.x.toFixed(1)}
                cy={pt.y.toFixed(1)}
                r={7}
                fill="var(--color-fill-warm)"
                fillOpacity={0.24}
              />
            ) : null}
            {pt ? <circle cx={pt.x} cy={pt.y} r={pillar.isBottleneck ? 4.2 : 3.4} fill={dotColor} stroke="var(--color-surface-card)" strokeWidth={1.5} /> : null}
            <text
              x={labelPt.x.toFixed(1)}
              y={(labelPt.y + 4).toFixed(1)}
              textAnchor={anchor}
              fill={pillar.isBottleneck ? "var(--color-domain-warm)" : "var(--color-text-secondary)"}
              fontSize="12"
              fontWeight={pillar.isBottleneck ? "600" : "500"}
            >
              {SHORT_LABEL[pillar.key]}
            </text>
          </g>
        );
      })}
    </svg>
  );
}
