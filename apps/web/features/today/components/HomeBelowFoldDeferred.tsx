"use client";

import { useEffect, useRef, useState } from "react";
import dynamic from "next/dynamic";
import type { HomeBelowFoldProps } from "./HomeBelowFold";

const HomeBelowFold = dynamic(
  () => import("./HomeBelowFold").then((module) => module.HomeBelowFold),
  { ssr: false, loading: () => null },
);

export type { HomeBelowFoldProps } from "./HomeBelowFold";

/**
 * Keep the lower home grid out of the first-screen network window.
 *
 * A timer fallback is not an option: `check_bundle_budget.mjs` measures
 * `networkidle` plus 2.5s, so any timer inside that window still downloads the
 * chunk and the saving is fictional. The grid mounts when it approaches the
 * viewport, and the shell reserves the height so nothing below it shifts.
 *
 * Scrolling alone is not enough for keyboard users: while the grid is
 * unmounted its links are absent from the DOM, so Tab skips them and focus
 * lands after the shell. A Tab keypress therefore mounts it too — a keyboard
 * reader gets the content before focus can pass it.
 */
export function HomeBelowFoldDeferred(props: HomeBelowFoldProps) {
  const [ready, setReady] = useState(false);
  const sentinelRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const sentinel = sentinelRef.current;
    if (!sentinel) return;

    // `observe()` always fires once with `isIntersecting: false`; ignoring the
    // entry mounted the grid immediately and saved nothing.
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) setReady(true);
      },
      { rootMargin: "400px 0px" },
    );
    observer.observe(sentinel);

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Tab") setReady(true);
    };
    document.addEventListener("keydown", onKeyDown);

    return () => {
      observer.disconnect();
      document.removeEventListener("keydown", onKeyDown);
    };
  }, []);

  return (
    <div ref={sentinelRef} className="min-h-[400px]" data-testid="home-below-fold-shell">
      {ready ? <HomeBelowFold {...props} /> : null}
    </div>
  );
}
