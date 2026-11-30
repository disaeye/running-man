import type { Metadata, Viewport } from "next";
import { JetBrains_Mono, Space_Grotesk } from "next/font/google";
import "./globals.css";
import { Providers } from "./providers";

/*
 * 移动端与中国弱网优先策略：中文正文直接命中系统原生字体（PingFang SC / HarmonyOS Sans SC / MiSans / Microsoft YaHei），
 * 避免动辄 1MB+ 的全量 CJK WebFont 拉取阻塞；仅加载轻量的西文与等宽数字字体。
 */
const spaceGrotesk = Space_Grotesk({
  subsets: ["latin"],
  variable: "--font-space-grotesk",
  display: "optional",
});

const jetbrainsMono = JetBrains_Mono({
  subsets: ["latin"],
  variable: "--font-jetbrains-mono",
  display: "optional",
});

export const metadata: Metadata = {
  title: {
    default: "Running Man · 科学跑步与力量工作台",
    template: "%s · Running Man",
  },
  description: "面向严肃跑者的训练负荷、恢复就绪度、生理阈值与跑者专项力量工作台。",
  applicationName: "Running Man",
  appleWebApp: {
    capable: true,
    statusBarStyle: "default",
    title: "Running Man",
  },
  icons: {
    icon: "/icons/icon-192.png",
    apple: "/apple-touch-icon.png",
  },
  formatDetection: {
    telephone: false,
    date: false,
    email: false,
    address: false,
  },
  openGraph: {
    type: "website",
    locale: "zh_CN",
    siteName: "Running Man",
    title: "Running Man · 科学跑步与力量工作台",
    description: "今日训练处方、90天生理基线走廊与训练负荷可追溯分析。",
    images: [{ url: "/icons/icon-maskable-512.png", width: 512, height: 512, alt: "Running Man" }],
  },
};

/*
 * viewport-fit=cover 开启 iOS 刘海与底栏安全区 env(safe-area-inset-*)；
 * 默认启动浅色画布 #F5F6FA（夜间 #0B0B0F），镜像 --color-surface-sunken。
 */
export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#F5F6FA",
};

const THEME_BOOTSTRAP_SCRIPT = `(() => {
  try {
    var mode = window.localStorage.getItem("rm.theme");
    var isDark = mode === "dark"
      ? true
      : mode === "system"
        ? Boolean(window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches)
        : false;
    var root = document.documentElement;
    root.classList.toggle("dark", isDark);
    root.style.colorScheme = isDark ? "dark" : "light";
    var color = isDark ? "#0B0B0F" : "#F5F6FA";
    var metas = document.querySelectorAll('meta[name="theme-color"]');
    for (var i = 0; i < metas.length; i++) {
      if (i === 0) metas[i].setAttribute("content", color);
      else metas[i].remove();
    }
  } catch (_) {}
})();`;

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="zh-CN"
      suppressHydrationWarning
      className={`h-full antialiased ${spaceGrotesk.variable} ${jetbrainsMono.variable}`}
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_BOOTSTRAP_SCRIPT }} />
      </head>
      <body className="flex min-h-full flex-col font-sans">
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
