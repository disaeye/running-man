"use client";

import { Suspense } from "react";
import { StrengthLoggerWorkspace } from "@features/strength/components/StrengthLoggerWorkspace";

/**
 * 跑者力量工作台：单页手风琴式组数录入，支持 4 套跑者模板及 1,324+ 动作库检索。
 */
export default function StrengthPage() {
  return (
    <Suspense fallback={null}>
      <StrengthLoggerWorkspace />
    </Suspense>
  );
}
