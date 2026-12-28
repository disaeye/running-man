"use client";

import type { ReactNode } from "react";

/**
 * 路由入场的纯 CSS 透明度淡入（无位移、不阻塞指针事件）。
 *
 * 相比 capture 阶段劫持点击并调用 document.startViewTransition，
 * 纯 CSS 淡入不会冻结视口或吞掉连续点击。
 */
export function RouteArrival({ children }: { readonly children: ReactNode }) {
  return <div className="route-arrival">{children}</div>;
}
