"use client";

import { useMemo, useState, useSyncExternalStore, type ReactNode } from "react";
import { ArrowDown, ArrowUp, ArrowUpDown } from "lucide-react";
import { cn } from "@shared/lib/utils";
import { staggerStyle, useStaggerList } from "@shared/lib/use-stagger-list";

const DESKTOP_TABLE_MEDIA = "(min-width: 768px)";

function subscribeDesktopTable(callback: () => void): () => void {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return () => {};
  }
  const mql = window.matchMedia(DESKTOP_TABLE_MEDIA);
  mql.addEventListener("change", callback);
  return () => mql.removeEventListener("change", callback);
}

function getDesktopTableSnapshot(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return true;
  }
  return window.matchMedia(DESKTOP_TABLE_MEDIA).matches;
}

function getServerDesktopTableSnapshot(): boolean {
  return true;
}

export interface DataColumn<T> {
  readonly key: string;
  readonly header: string;
  readonly align?: "left" | "right";
  readonly sortValue?: (row: T) => number | string | null;
  readonly render: (row: T) => ReactNode;
  readonly widthClass?: string;
}

interface DataTableProps<T> {
  readonly rows: readonly T[];
  readonly rowKey: (row: T) => string;
  readonly columns: readonly DataColumn<T>[];
  readonly renderMobileRow?: (row: T) => ReactNode;
  readonly onRowClick?: (row: T) => void;
  readonly empty?: ReactNode;
  readonly initialSortKey?: string;
  readonly initialSortDir?: "asc" | "desc";
  readonly className?: string;
  /**
   * Let rows enter one after another when the set changes (a filter, a period
   * switch, a sync landing). The first render never staggers, so the first
   * screen stays immediately readable.
   */
  readonly stagger?: boolean;
}

/**
 * 桌面高密度可排序数据表 + 移动端单层分割列表双态原语。
 */
export function DataTable<T>({
  rows,
  rowKey,
  columns,
  renderMobileRow,
  onRowClick,
  empty,
  initialSortKey,
  initialSortDir = "desc",
  className,
  stagger: staggerOnChange = false,
}: DataTableProps<T>) {
  const [sortKey, setSortKey] = useState<string | null>(initialSortKey ?? null);
  const staggerChanging = useStaggerList(rows.length);
  // A row whose object identity changed since the last render was just
  // re-fetched. Highlighting it for a moment tells the reader "this row moved"
  // instead of leaving them to notice a number swapping silently.
  // Held in state, not a ref: React 19 types `useRef` as read-only, and the
  // comparison has to be part of this render to decide the class name.
  const [previousRows, setPreviousRows] = useState(() => new Map<string, unknown>());
  const updatedKeys = new Set<string>();
  for (const row of rows) {
    const key = rowKey(row);
    const before = previousRows.get(key);
    if (before !== undefined && before !== row) updatedKeys.add(key);
  }
  if (previousRows.size !== rows.length || rows.some((row) => previousRows.get(rowKey(row)) !== row)) {
    setPreviousRows(new Map(rows.map((row) => [rowKey(row), row] as const)));
  }
  const stagger = staggerOnChange && staggerChanging;
  const [sortDir, setSortDir] = useState<"asc" | "desc">(initialSortDir);
  const isDesktopTable = useSyncExternalStore(
    subscribeDesktopTable,
    getDesktopTableSnapshot,
    getServerDesktopTableSnapshot,
  );
  const showMobile = Boolean(renderMobileRow) && !isDesktopTable;

  const sortedRows = useMemo(() => {
    if (!sortKey) return rows;
    const col = columns.find((c) => c.key === sortKey);
    if (!col?.sortValue) return rows;
    const getVal = col.sortValue;
    return [...rows].sort((a, b) => {
      const av = getVal(a);
      const bv = getVal(b);
      if (av == null && bv == null) return 0;
      if (av == null) return 1;
      if (bv == null) return -1;
      const cmp =
        typeof av === "number" && typeof bv === "number"
          ? av - bv
          : String(av).localeCompare(String(bv), "zh-CN");
      return sortDir === "asc" ? cmp : -cmp;
    });
  }, [rows, columns, sortKey, sortDir]);

  if (rows.length === 0 && empty) {
    return <>{empty}</>;
  }

  const toggleSort = (key: string) => {
    if (sortKey === key) {
      setSortDir((prev) => (prev === "desc" ? "asc" : "desc"));
    } else {
      setSortKey(key);
      setSortDir("desc");
    }
  };

  return (
    <div className={cn("overflow-hidden rounded-2xl border border-border-subtle bg-surface-card", className)}>
      {showMobile && renderMobileRow ? (
        <div className="divide-y divide-border-subtle">
          {sortedRows.map((row, index) => (
            <div
              key={rowKey(row)}
              className={cn(stagger && "stagger-item", updatedKeys.has(rowKey(row)) && "data-updated")}
              style={stagger ? staggerStyle(index) : undefined}
            >
              {renderMobileRow(row)}
            </div>
          ))}
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left">
            <thead>
              <tr className="border-b border-border-subtle bg-surface-subtle">
                {columns.map((col) => {
                  const isSorted = sortKey === col.key;
                  const alignRight = col.align === "right";
                  return (
                    <th
                      key={col.key}
                      scope="col"
                      className={cn(
                        "px-3.5 py-2 text-caption1 font-semibold text-text-muted whitespace-nowrap",
                        alignRight && "text-right",
                        col.widthClass,
                      )}
                    >
                      {col.sortValue ? (
                        <button
                          type="button"
                          onClick={() => toggleSort(col.key)}
                          className={cn(
                            "focus-ring inline-flex min-h-11 items-center gap-1 rounded-lg px-1 hover:text-text-primary lg:min-h-10",
                            alignRight && "ml-auto flex-row-reverse",
                          )}
                        >
                          <span>{col.header}</span>
                          {isSorted ? (
                            sortDir === "desc" ? (
                              <ArrowDown className="size-3.5 text-accent-strong" aria-hidden="true" />
                            ) : (
                              <ArrowUp className="size-3.5 text-accent-strong" aria-hidden="true" />
                            )
                          ) : (
                            <ArrowUpDown className="size-3.5 opacity-45" aria-hidden="true" />
                          )}
                        </button>
                      ) : (
                        <span className="inline-flex min-h-11 items-center lg:min-h-10">{col.header}</span>
                      )}
                    </th>
                  );
                })}
              </tr>
            </thead>
            <tbody className="divide-y divide-border-subtle">
              {sortedRows.map((row, index) => (
                <tr
                  key={rowKey(row)}
                  onClick={onRowClick ? () => onRowClick(row) : undefined}
                  className={cn(
                    "row-press text-subheadline transition-colors hover:bg-surface-overlay/55",
                    onRowClick && "cursor-pointer",
                    stagger && "stagger-item",
                    updatedKeys.has(rowKey(row)) && "data-updated",
                  )}
                  style={stagger ? staggerStyle(index) : undefined}
                >
                  {columns.map((col) => (
                    <td
                      key={col.key}
                      className={cn(
                        "px-3.5 py-2.5 align-middle text-text-primary",
                        col.align === "right" && "num text-right",
                      )}
                    >
                      {col.render(row)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
