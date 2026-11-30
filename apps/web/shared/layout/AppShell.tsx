"use client";

import { usePathname } from "next/navigation";
import { ToastProvider } from "@shared/ui/Toast";
import { SidebarNav } from "@shared/layout/SidebarNav";
import { BottomTabBar } from "@shared/layout/BottomTabBar";
import { isImmersiveRoute } from "@shared/config/nav-config";

interface AppShellProps {
  readonly children: React.ReactNode;
}

/**
 * 双端原生工作台壳层：
 * - 桌面端（>= 1024px）：左侧固定 216px SidebarNav + 右侧自适应宽屏画布
 * - 移动端（< 1024px）：单层原生页头 + 单列流 + 底部 4 栏固定导航（沉浸详情页隐藏底栏）
 */
export function AppShell({ children }: AppShellProps) {
  const pathname = usePathname();
  const immersive = isImmersiveRoute(pathname);

  return (
    <ToastProvider>
      <a
        href="#main-content"
        className="focus-ring sr-only fixed left-4 top-4 z-50 rounded-lg bg-primary px-4 py-2 text-on-primary focus:not-sr-only"
      >
        跳到主要内容
      </a>
      <div
        data-shell="root"
        data-immersive={immersive ? "true" : undefined}
        className="flex min-h-dvh flex-col bg-surface-sunken text-text-primary lg:flex-row"
      >
        <SidebarNav />
        <div className="flex min-w-0 flex-1 flex-col">
          <main id="main-content" role="main" data-shell-region="main" className="shell-main">
            <div className="shell-main-inner">{children}</div>
            <div data-testid="content-end-sentinel" aria-hidden="true" className="h-px w-full" />
          </main>
        </div>
        <BottomTabBar />
      </div>
    </ToastProvider>
  );
}
