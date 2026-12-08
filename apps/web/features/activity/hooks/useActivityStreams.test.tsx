// @vitest-environment jsdom
import { renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { SWRConfig } from "swr";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useActivityStreams } from "./useActivityStreams";

function wrapper({ children }: { readonly children: ReactNode }) {
  return <SWRConfig value={{ provider: () => new Map() }}>{children}</SWRConfig>;
}

afterEach(() => vi.unstubAllGlobals());

function serveStream(value: unknown) {
  vi.stubGlobal("fetch", vi.fn(async () => Response.json([{
    sample_time: "2026-07-15T10:00:00+00:00",
    metric_type: "speed",
    value,
    lon: null,
    alt: null,
  }], { headers: { "X-API-Version": "1" } })));
}

describe("useActivityStreams", () => {
  it("normalizes nullable coordinates after validating the response", async () => {
    serveStream(3.2);
    const { result } = renderHook(() => useActivityStreams("valid"), { wrapper });
    await waitFor(() => expect(result.current.data).toHaveLength(1));
    expect(result.current.data[0]).toMatchObject({ value: 3.2, lat: null, lon: null });
    expect(result.current.error).toBeNull();
  });

  it("rejects an invalid stream row before it reaches the chart", async () => {
    serveStream("not a number");
    const { result } = renderHook(() => useActivityStreams("invalid"), { wrapper });
    await waitFor(() => expect(result.current.error).not.toBeNull());
    expect(result.current.data).toEqual([]);
  });

  it("keeps an empty stream array stable until the data changes", () => {
    const { result, rerender } = renderHook(() => useActivityStreams(undefined), { wrapper });
    const original = result.current.data;
    expect(original).toEqual([]);
    rerender();
    expect(result.current.data).toBe(original);
  });
});
