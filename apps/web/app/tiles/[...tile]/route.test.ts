// pyright: reportMissingImports=false
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET } from "./route";

describe("B3 tile proxy theme routing", () => {
  const originalKey = process.env.MAP_TILE_KEY;

  beforeEach(() => {
    process.env.MAP_TILE_KEY = "test-map-key";
  });

  afterEach(() => {
    vi.restoreAllMocks();
    if (originalKey === undefined) delete process.env.MAP_TILE_KEY;
    else process.env.MAP_TILE_KEY = originalKey;
  });

  it("fetches light_all when ?theme=light or when theme is omitted", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(
      async () => new Response(new Uint8Array([137, 80, 78, 71]), { status: 200 }),
    );

    const lightRes = await GET(new Request("https://example.test/tiles/12/3631/1673.png?theme=light"), {
      params: Promise.resolve({ tile: ["12", "3631", "1673.png"] }),
    });
    expect(lightRes.status).toBe(200);
    expect(fetchSpy.mock.calls[0]?.[0]).toContain("/light_all/12/3631/1673.png");

    const defaultRes = await GET(new Request("https://example.test/tiles/12/3631/1673.png"), {
      params: Promise.resolve({ tile: ["12", "3631", "1673.png"] }),
    });
    expect(defaultRes.status).toBe(200);
    expect(fetchSpy.mock.calls[1]?.[0]).toContain("/light_all/12/3631/1673.png");
  });

  it("fetches dark_all when ?theme=dark", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(
      async () => new Response(new Uint8Array([137, 80, 78, 71]), { status: 200 }),
    );

    const darkRes = await GET(new Request("https://example.test/tiles/12/3631/1673.png?theme=dark"), {
      params: Promise.resolve({ tile: ["12", "3631", "1673.png"] }),
    });
    expect(darkRes.status).toBe(200);
    expect(fetchSpy.mock.calls[0]?.[0]).toContain("/dark_all/12/3631/1673.png");
  });

  it("rejects out-of-range tile coordinates with 400", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    const badRes = await GET(new Request("https://example.test/tiles/2/9/0.png?theme=light"), {
      params: Promise.resolve({ tile: ["2", "9", "0.png"] }),
    });
    expect(badRes.status).toBe(400);
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});
