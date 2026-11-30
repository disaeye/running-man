"use client";

import { SegmentedTabs, type SegmentedOption } from "@shared/ui/SegmentedTabs";

/**
 * 兼容别名：全部旧 Segmented / SegmentedControl 调用统一收敛至中性 SegmentedTabs。
 */
export function Segmented<T extends string>({
  value,
  options,
  onChange,
  ariaLabel,
  className,
}: {
  readonly value: T;
  readonly options: readonly (T | SegmentedOption<T>)[];
  readonly onChange: (value: T) => void;
  readonly ariaLabel?: string;
  readonly className?: string;
}) {
  return (
    <SegmentedTabs
      value={value}
      options={options}
      onChange={onChange}
      ariaLabel={ariaLabel}
      fullWidth
      className={className}
    />
  );
}

export const SegmentedControl = Segmented;
