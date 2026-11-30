"use client";

import { useId, useState } from "react";

export interface ChartSummaryItem {
  readonly label: string;
  readonly start: string;
  readonly turning: string | null;
  readonly end: string;
  readonly points: number;
}

/**
 * 图表的文本替代层：为读屏提供摘要，为键盘用户提供「查看数据」表格展开。
 */
export function ChartDataSummary({ items }: { readonly items: readonly ChartSummaryItem[] }) {
  const [open, setOpen] = useState(false);
  const tableId = useId();
  if (items.length === 0) return null;

  return (
    <div className="text-caption1">
      <dl className="sr-only" aria-label="图表数据摘要">
        {items.map((item) => (
          <div key={item.label}>
            <dt>{item.label}</dt>
            <dd>
              起点 {item.start}，终点 {item.end}，共 {item.points} 个数据点
              {item.turning ? `，拐点 ${item.turning}` : ""}
            </dd>
          </div>
        ))}
      </dl>
      <button
        type="button"
        aria-expanded={open}
        aria-controls={tableId}
        onClick={() => setOpen((value) => !value)}
        data-testid="chart-data-summary-toggle"
        className="tactile focus-ring min-h-11 rounded-lg px-2 text-caption1 text-text-muted hover:bg-surface-overlay hover:text-text-primary"
      >
        {open ? "收起数据" : "查看数据"}
      </button>
      {open ? (
        <table id={tableId} data-testid="chart-data-table" className="mt-2 w-full text-left">
          <thead>
            <tr className="text-text-muted">
              <th scope="col" className="py-1 font-normal">序列</th>
              <th scope="col" className="py-1 font-normal">起点</th>
              <th scope="col" className="py-1 font-normal">拐点</th>
              <th scope="col" className="py-1 font-normal">终点</th>
              <th scope="col" className="py-1 font-normal">点数</th>
            </tr>
          </thead>
          <tbody>
            {items.map((item) => (
              <tr key={item.label} className="border-t border-border-subtle">
                <td className="py-1.5 pr-2 text-text-primary">{item.label}</td>
                <td className="num py-1.5 pr-2 text-text-secondary">{item.start}</td>
                <td className="num py-1.5 pr-2 text-text-secondary">{item.turning ?? "无"}</td>
                <td className="num py-1.5 pr-2 text-text-secondary">{item.end}</td>
                <td className="num py-1.5 text-text-secondary">{item.points}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : null}
    </div>
  );
}
