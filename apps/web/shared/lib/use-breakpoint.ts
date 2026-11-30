"use client";

import { useSyncExternalStore } from "react";

const DESKTOP_MEDIA = "(min-width: 1024px)";

function createMediaStore(query: string) {
  function subscribe(callback: () => void): () => void {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
      return () => {};
    }
    const mql = window.matchMedia(query);
    mql.addEventListener("change", callback);
    return () => mql.removeEventListener("change", callback);
  }

  function getSnapshot(): boolean {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
      return true;
    }
    return window.matchMedia(query).matches;
  }

  return { subscribe, getSnapshot };
}

const desktopStore = createMediaStore(DESKTOP_MEDIA);
const getServerSnapshot = (): boolean => true;

/** 是否处于桌面工作台断点（>= 1024px），SSR 与 jsdom 默认 true。 */
export function useIsDesktop(): boolean {
  return useSyncExternalStore(desktopStore.subscribe, desktopStore.getSnapshot, getServerSnapshot);
}
