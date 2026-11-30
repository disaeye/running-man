import { test, expect, type APIResponse } from "@playwright/test";
import {
  canonicalAnalysisSearch,
  canonicalCalendarSearch,
  canonicalSettingsSearch,
} from "@shared/config/canonical-routes";

interface AliasCase {
  readonly source: string;
  readonly canonical: string;
  readonly note: string;
}

const ALIAS_REDIRECTS: readonly AliasCase[] = [
  { source: "/performance", canonical: "/analysis", note: "/performance maps to analysis default performance tab" },
  { source: "/health", canonical: "/analysis?tab=load", note: "/health maps to load adaptation" },
  { source: "/trends", canonical: "/analysis?tab=load", note: "/trends maps to load adaptation" },
  { source: "/data", canonical: "/me?section=data", note: "/data maps to me data section" },
  { source: "/export", canonical: "/me?section=data", note: "/export maps to me data section" },
  { source: "/plan", canonical: "/training", note: "/plan maps to unified training home" },
];

interface InPageAlias {
  readonly search: string;
  readonly settled: string;
}

const ANALYSIS_INPAGE_ALIASES: readonly InPageAlias[] = [
  { search: "?tab=ability", settled: "/analysis" },
  { search: "?tab=recovery", settled: "/analysis?tab=load" },
  { search: "?tab=load", settled: "/analysis?tab=load" },
  { search: "?tab=performance", settled: "/analysis" },
  { search: "?tab=strength", settled: "/analysis?tab=strength" },
  { search: "?tab=body", settled: "/analysis?tab=body" },
  { search: "?tab=intensity", settled: "/analysis?tab=load" },
  { search: "?tab=session", settled: "/analysis?tab=load" },
  { search: "?tab=overview", settled: "/analysis" },
  { search: "?tab=garbage", settled: "/analysis" },
  { search: "?tab=ABILITY", settled: "/analysis" },
];

const CALENDAR_INPAGE_ALIASES: readonly InPageAlias[] = [
  { search: "?view=week", settled: "/training" },
  { search: "?view=month", settled: "/training?view=month" },
  { search: "?view=log", settled: "/training?view=log" },
  { search: "?view=list", settled: "/training?view=log" },
  { search: "?view=bad", settled: "/training" },
  { search: "?view=MONTH", settled: "/training" },
];

const SETTINGS_INPAGE_ALIASES: readonly InPageAlias[] = [
  { search: "?section=profile", settled: "/me?section=account" },
  { search: "?section=training", settled: "/me" },
  { search: "?tab=profile", settled: "/me?section=account" },
  { search: "?tab=data", settled: "/me?section=data" },
  { search: "?drawer=gear", settled: "/me?section=gear" },
  { search: "?tab=garbage", settled: "/me" },
];

function settledUrl(
  pathname: string,
  rawSearch: string,
  helperReturn: string | null,
): string {
  if (helperReturn !== null) return helperReturn;
  return rawSearch.length > 0 ? `${pathname}${rawSearch}` : pathname;
}

test.describe("canonical routes", () => {
  test.describe("redirect aliases (next.config.js)", () => {
    for (const aliasCase of ALIAS_REDIRECTS) {
      test(`${aliasCase.source} settles on ${aliasCase.canonical}`, async ({ request }) => {
        const response = await request.get(aliasCase.source, {
          maxRedirects: 0,
          failOnStatusCode: false,
        });

        expect([301, 308]).toContain(response.status());
        expect(response.headers()["location"]).toBe(aliasCase.canonical);
      });
    }
  });

  test.describe("redirect aliases (middleware)", () => {
    const locationPath = (response: APIResponse) => {
      const location = response.headers()["location"] ?? "";
      const originEnd = location.startsWith("http") ? location.indexOf("/", location.indexOf("//") + 2) : 0;
      return location.slice(originEnd);
    };

    test("/calendar settles on /training", async ({ request }) => {
      const response = await request.get("/calendar", { maxRedirects: 0, failOnStatusCode: false });
      expect(response.status()).toBe(308);
      expect(locationPath(response)).toBe("/training");
    });

    test("/calendar?view=list settles on /training?view=log", async ({ request }) => {
      const response = await request.get("/calendar?view=list", { maxRedirects: 0, failOnStatusCode: false });
      expect(response.status()).toBe(308);
      expect(locationPath(response)).toBe("/training?view=log");
    });

    test("/activities settles on /training?view=log", async ({ request }) => {
      const response = await request.get("/activities", { maxRedirects: 0, failOnStatusCode: false });
      expect(response.status()).toBe(308);
      expect(locationPath(response)).toBe("/training?view=log");
    });

    test("/calendar?view=strength settles on /strength", async ({ request }) => {
      const response = await request.get("/calendar?view=strength", { maxRedirects: 0, failOnStatusCode: false });
      expect(response.status()).toBe(308);
      expect(locationPath(response)).toBe("/strength");
    });

    test("/settings?section=strength settles on /strength", async ({ request }) => {
      const response = await request.get("/settings?section=strength", { maxRedirects: 0, failOnStatusCode: false });
      expect(response.status()).toBe(308);
      expect(locationPath(response)).toBe("/strength");
    });

    test("/profile?drawer=data settles on /me?section=data", async ({ request }) => {
      const response = await request.get("/profile?drawer=data", { maxRedirects: 0, failOnStatusCode: false });
      expect(response.status()).toBe(308);
      expect(locationPath(response)).toBe("/me?section=data");
    });

    test("/settings settles on /me", async ({ request }) => {
      const response = await request.get("/settings", { maxRedirects: 0, failOnStatusCode: false });
      expect(response.status()).toBe(308);
      expect(locationPath(response)).toBe("/me");
    });
  });

  test.describe("in-page analysis alias settling", () => {
    for (const tuple of ANALYSIS_INPAGE_ALIASES) {
      test(`/analysis${tuple.search} settles the page to ${tuple.settled}`, () => {
        const params = new URLSearchParams(tuple.search.slice(1));
        expect(settledUrl("/analysis", tuple.search, canonicalAnalysisSearch(params))).toBe(tuple.settled);
      });
    }
  });

  test.describe("in-page training calendar alias settling", () => {
    for (const tuple of CALENDAR_INPAGE_ALIASES) {
      test(`/training${tuple.search} settles the page to ${tuple.settled}`, () => {
        const params = new URLSearchParams(tuple.search.slice(1));
        expect(settledUrl("/training", tuple.search, canonicalCalendarSearch(params, "/training"))).toBe(tuple.settled);
      });
    }
  });

  test.describe("in-page me section alias settling", () => {
    for (const tuple of SETTINGS_INPAGE_ALIASES) {
      test(`/me${tuple.search} settles the page to ${tuple.settled}`, () => {
        const params = new URLSearchParams(tuple.search.slice(1));
        expect(settledUrl("/me", tuple.search, canonicalSettingsSearch(params))).toBe(tuple.settled);
      });
    }
  });

  test.describe("deep links remain shareable", () => {
    test("analysis tab deep link keeps its query param", async ({ request }) => {
      const response = await request.get("/analysis?tab=strength", { maxRedirects: 0, failOnStatusCode: false });
      expect(response.status()).toBe(200);
    });

    test("training month view deep link keeps its query param", async ({ request }) => {
      const response = await request.get("/training?view=month", { maxRedirects: 0, failOnStatusCode: false });
      expect(response.status()).toBe(200);
    });

    test("me section deep link keeps its query param", async ({ request }) => {
      const response = await request.get("/me?section=data", { maxRedirects: 0, failOnStatusCode: false });
      expect(response.status()).toBe(200);
    });
  });

  test("matrix excludes legacy tab=ability and tab=recovery canonical entries", async () => {
    const { PRODUCT_ROUTE_MATRIX } = await import("./product-route-matrix");
    const canonicalPaths = PRODUCT_ROUTE_MATRIX.filter(
      (entry) => entry.aliasOf === undefined,
    ).map((entry) => entry.path);

    expect(canonicalPaths).not.toContain("/analysis?tab=ability");
    expect(canonicalPaths).not.toContain("/analysis?tab=recovery");
    expect(canonicalPaths).not.toContain("/profile");
  });
});
