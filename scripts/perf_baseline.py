"""Measure sequential GETs against an explicitly supplied isolated loopback app."""

import argparse
import json
import os
import subprocess
from collections.abc import Sequence
from datetime import date, timedelta
from urllib.parse import quote, urlencode, urlsplit

from perf_stats import timing_summary

PROTECTED_PORTS = frozenset({5432, 5433, 31000, 31001})
HTTP_OK = 200
MAX_SAMPLES = 1000
MAX_TIMEOUT_S = 30


def isolated_port(url: str) -> int:
    parsed = urlsplit(url)
    if (
        parsed.scheme != "http"
        or parsed.hostname != "127.0.0.1"
        or parsed.username is not None
        or parsed.password is not None
        or parsed.path not in ("", "/")
        or parsed.query
        or parsed.fragment
        or not parsed.port
        or parsed.port in PROTECTED_PORTS
    ):
        raise ValueError(
            "Use http://127.0.0.1:<isolated port>; production and DB ports are forbidden"
        )
    return parsed.port


def routes(day: date, activity_id: str | None) -> tuple[dict[str, str], dict[str, str]]:
    day_query = urlencode({"date": day.isoformat()})
    window = urlencode({"from": (day - timedelta(days=29)).isoformat(), "to": day.isoformat()})
    api = {
        "home-summary": f"/api/v1/home/summary?{day_query}",
        "data-quality": "/api/v1/data/quality",
        "pmc": f"/api/v1/pmc?{window}",
        "activities": f"/api/v1/activities?{window}",
        "athlete": "/api/v1/athletes/me",
        "recompute-status": "/api/v1/data/recompute-status",
    }
    pages = {"today": "/", "training": "/training", "analysis": "/analysis", "me": "/me"}
    if activity_id:
        item = f"/activities/{quote(activity_id, safe='')}"
        api.update({"activity": f"/api/v1{item}", "activity-streams": f"/api/v1{item}/streams"})
        pages["activity"] = item
    return api, pages


def sample(port: int, path: str, cookie: str, timeout: float) -> dict[str, int | float | str]:
    # -q disables curlrc, --noproxy avoids environment proxies, and there is no
    # --location. The cookie is passed on stdin, not in logs or process argv.
    try:
        proc = subprocess.run(
            [
                "curl", "-q", "--noproxy", "*", "--proto", "=http", "--silent",
                "--max-time", str(timeout), "--output", os.devnull, "--header", "@-",
                "--write-out", "%{http_code} %{time_starttransfer} %{time_total} %{size_download}",
                "--url", f"http://127.0.0.1:{port}{path}",
            ],
            input=f"Cookie: {cookie}\n", text=True, capture_output=True,
            timeout=timeout + 2, check=False,
        )
    except (OSError, subprocess.TimeoutExpired) as exc:
        return {"error": type(exc).__name__}
    try:
        status, ttfb, total, size = proc.stdout.split()
        reading: dict[str, int | float | str] = {
            "status": int(status), "ttfb_ms": float(ttfb) * 1000,
            "total_ms": float(total) * 1000, "bytes": int(size),
        }
    except ValueError:
        return {"error": "invalid_curl_output", "curl_exit": proc.returncode}
    if proc.returncode:
        reading.update(error="curl_failed", curl_exit=proc.returncode)
    return reading


def summarize(samples: Sequence[dict[str, int | float | str]]) -> dict[str, object]:
    good = [
        s for s in samples if s.get("status") == HTTP_OK and "total_ms" in s and "error" not in s
    ]
    return {
        "attempted": len(samples),
        "failed": len(samples) - len(good),
        "ttfb": timing_summary([float(s["ttfb_ms"]) for s in good]),
        "total": timing_summary([float(s["total_ms"]) for s in good]),
        "samples": samples,
    }


def main(argv: Sequence[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--api-url")
    parser.add_argument("--web-url")
    parser.add_argument("--activity-id")
    parser.add_argument("--date", type=date.fromisoformat, default=date.today())
    parser.add_argument("--samples", type=int, default=8)
    parser.add_argument("--timeout", type=float, default=5.0, help="per-request deadline (s)")
    parser.add_argument("--confirm-isolated", action="store_true")
    args = parser.parse_args(argv)
    if not args.confirm_isolated or not (args.api_url or args.web_url):
        parser.error("supply an isolated --api-url or --web-url and --confirm-isolated")
    if not 1 <= args.samples <= MAX_SAMPLES or not 0 < args.timeout <= MAX_TIMEOUT_S:
        parser.error(f"--samples must be 1–{MAX_SAMPLES}; --timeout must be >0 and <=30")
    cookie = os.environ.get("RUNNING_MAN_BENCH_COOKIE", "")
    if not cookie.startswith("access_token=") or not cookie.removeprefix("access_token="):
        parser.error("set RUNNING_MAN_BENCH_COOKIE to an isolated account's access_token cookie")
    if any(character in cookie for character in "\r\n"):
        parser.error("invalid benchmark cookie")
    api, pages = routes(args.date, args.activity_id)
    results = {}
    try:
        pairs = ((args.api_url, api), (args.web_url, pages))
        targets = [(isolated_port(url), paths) for url, paths in pairs if url]
    except ValueError as exc:
        parser.error(str(exc))
    for port, paths in targets:
        for name, path in paths.items():
            results[name] = summarize(
                [sample(port, path, cookie, args.timeout) for _ in range(args.samples)]
            )
    report = {"connection": "new per request; no redirects", "date": str(args.date)}
    print(json.dumps({**report, "targets": results}, indent=2))
    return int(any(result["failed"] for result in results.values()))


if __name__ == "__main__":
    raise SystemExit(main())
