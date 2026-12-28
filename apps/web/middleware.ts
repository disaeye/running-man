import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";

const PUBLIC_PATHS = ["/login", "/register", "/share", "/robots.txt"];

const PROTECTED_PATHS = [
  "/activities",
  "/analysis",
  "/calendar",
  "/goals",
  "/me",
  "/profile",
  "/settings",
  "/strength",
  "/training",
];

const LOGIN_PATH = "/login";

function mapProfileSectionQuery(params: URLSearchParams): string | null {
  const raw = params.get("section") ?? params.get("drawer") ?? params.get("tab");
  if (!raw) return null;
  if (raw === "data" || raw === "dataset") return "data";
  if (raw === "gear") return "gear";
  if (raw === "account" || raw === "profile") return "account";
  return null;
}

export function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const accessToken = request.cookies.get("access_token")?.value;

  if (pathname === "/landing") {
    return NextResponse.redirect(new URL("/", request.url), 308);
  }

  if (pathname === "/") {
    if (accessToken) return NextResponse.next();
    return redirectToLogin(request);
  }

  // Exact `/activities` index consolidates into `/training?view=log` (`训练` 页内切换).
  if (pathname === "/activities") {
    if (!accessToken) return redirectToLogin(request);
    const dest = new URL("/training", request.url);
    dest.searchParams.set("view", "log");
    for (const [key, val] of request.nextUrl.searchParams.entries()) {
      if (key !== "view") dest.searchParams.set(key, val);
    }
    return NextResponse.redirect(dest, 308);
  }

  // Legacy `/calendar` redirects to unified `/training` (`训练`) or `/strength`.
  if (pathname === "/calendar") {
    if (!accessToken) return redirectToLogin(request);
    const viewParam = request.nextUrl.searchParams.get("view");
    if (viewParam === "list" || viewParam === "log") {
      return NextResponse.redirect(new URL("/training?view=log", request.url), 308);
    }
    if (viewParam === "strength") {
      return NextResponse.redirect(new URL("/strength", request.url), 308);
    }
    const dest = new URL("/training", request.url);
    if (viewParam === "month") dest.searchParams.set("view", "month");
    for (const key of ["date", "sport", "added"] as const) {
      const val = request.nextUrl.searchParams.get(key);
      if (val) dest.searchParams.set(key, val);
    }
    return NextResponse.redirect(dest, 308);
  }

  // 「我的 (/me)」承载跑者档案、目标/护照入口与跑鞋；「设置 (/settings)」承载生理参数、数据源、教练记忆与通用账号配置。
  if (pathname === "/me" || pathname.startsWith("/me/")) {
    if (!accessToken) return redirectToLogin(request);
    const sec =
      request.nextUrl.searchParams.get("section") ??
      request.nextUrl.searchParams.get("tab") ??
      request.nextUrl.searchParams.get("drawer");
    if (sec === "strength") {
      return NextResponse.redirect(new URL("/strength", request.url), 308);
    }
    if (sec && sec !== "gear") {
      const mapped = mapProfileSectionQuery(request.nextUrl.searchParams) ?? sec;
      const target = mapped === "training" ? "/settings" : `/settings?section=${mapped}`;
      return NextResponse.redirect(new URL(target, request.url), 308);
    }
    return NextResponse.next();
  }

  if (pathname === "/settings" || pathname.startsWith("/settings/")) {
    if (!accessToken) return redirectToLogin(request);
    const sec = request.nextUrl.searchParams.get("section") ?? request.nextUrl.searchParams.get("tab");
    if (sec === "strength") {
      return NextResponse.redirect(new URL("/strength", request.url), 308);
    }
    if (sec === "gear") {
      return NextResponse.redirect(new URL("/me#shoes", request.url), 308);
    }
    return NextResponse.next();
  }

  // Legacy `/profile` merges into `/me`.
  if (pathname === "/profile" || pathname.startsWith("/profile/")) {
    if (!accessToken) return redirectToLogin(request);
    const mapped = mapProfileSectionQuery(request.nextUrl.searchParams);
    const target =
      mapped && mapped !== "gear"
        ? mapped === "training"
          ? "/settings"
          : `/settings?section=${mapped}`
        : "/me";
    return NextResponse.redirect(new URL(target, request.url), 308);
  }

  if ((pathname === "/login" || pathname === "/register") && accessToken) {
    return NextResponse.redirect(new URL("/", request.url));
  }

  if (isPublicPath(pathname)) return NextResponse.next();

  if (isProtectedPath(pathname) && !accessToken) {
    return redirectToLogin(request);
  }

  return NextResponse.next();
}

function matchesPrefix(pathname: string, prefixes: readonly string[]): boolean {
  return prefixes.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`),
  );
}

function isPublicPath(pathname: string): boolean {
  return matchesPrefix(pathname, PUBLIC_PATHS);
}

function isProtectedPath(pathname: string): boolean {
  return matchesPrefix(pathname, PROTECTED_PATHS);
}

function redirectToLogin(request: NextRequest): NextResponse {
  const loginUrl = new URL(LOGIN_PATH, request.url);
  const target = `${request.nextUrl.pathname}${request.nextUrl.search}`;
  if (target && target !== "/") {
    loginUrl.searchParams.set("next", target);
  }
  return NextResponse.redirect(loginUrl);
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|api|auth|webhooks).*)"],
};
