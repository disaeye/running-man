import type { MetadataRoute } from "next";

/**
 * PWA manifest：颜色镜像默认浅色画布（#F5F6FA）与薄雾紫 4.0 设计系统。
 */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Running Man · 跑步与力量工作台",
    short_name: "跑步训练",
    description: "面向跑者的训练负荷、恢复就绪度与专项力量工作台。",
    start_url: "/",
    display: "standalone",
    background_color: "#F5F6FA",
    theme_color: "#F5F6FA",
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
      {
        src: "/icons/icon-maskable-512.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "maskable",
      },
    ],
  };
}
