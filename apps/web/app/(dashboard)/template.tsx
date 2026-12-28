import { RouteArrival } from "@shared/layout/RouteArrival";

/**
 * 路由入场只作用于内容列。导航外壳由 DashboardShell 持有，不随 template 重挂载。
 */
export default function DashboardTemplate({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return <RouteArrival>{children}</RouteArrival>;
}
