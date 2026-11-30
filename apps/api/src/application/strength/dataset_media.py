"""Optional local/GitHub media synchronization and cache management for exercises-dataset."""

from __future__ import annotations

import asyncio
import os
import re
import shutil
from dataclasses import dataclass
from pathlib import Path

import httpx

DEFAULT_GITHUB_RAW_BASE = "https://raw.githubusercontent.com/hasaneyldrm/exercises-dataset/main"
_SAFE_SEGMENT_RE = re.compile(r"^[a-zA-Z0-9._-]+$")
_ALLOWED_KINDS = ("images", "videos")


@dataclass(frozen=True, slots=True)
class MediaCacheStats:
    files_count: int
    total_bytes: int


def resolve_media_root() -> Path:
    configured = os.environ.get("EXERCISE_MEDIA_DIR", "").strip()
    if configured:
        return Path(configured).expanduser().resolve()
    return (Path(__file__).resolve().parents[3] / ".data" / "exercise-media").resolve()


def normalize_relative_media_path(raw: str | None, expected_kind: str) -> str | None:
    if not raw or expected_kind not in _ALLOWED_KINDS:
        return None
    name = Path(raw.strip()).name
    if not name or not _SAFE_SEGMENT_RE.fullmatch(name):
        return None
    return f"{expected_kind}/{name}"


def resolve_safe_media_file(kind: str, filename: str) -> Path | None:
    if kind not in _ALLOWED_KINDS or not _SAFE_SEGMENT_RE.fullmatch(filename):
        return None
    subdir = (resolve_media_root() / kind).resolve()
    target = (subdir / filename).resolve()
    if not target.is_relative_to(subdir) or not target.is_file():
        return None
    return target


def relative_media_url(rel_path: str | None) -> str | None:
    if not rel_path or "/" not in rel_path:
        return None
    kind, filename = rel_path.split("/", 1)
    if kind not in _ALLOWED_KINDS or not _SAFE_SEGMENT_RE.fullmatch(filename):
        return None
    return f"/api/v1/strength/media/{kind}/{filename}"


def media_cache_stats() -> MediaCacheStats:
    root = resolve_media_root()
    files_count = 0
    total_bytes = 0
    for kind in _ALLOWED_KINDS:
        subdir = root / kind
        if not subdir.is_dir():
            continue
        for entry in subdir.iterdir():
            if entry.is_file():
                files_count += 1
                total_bytes += entry.stat().st_size
    return MediaCacheStats(files_count=files_count, total_bytes=total_bytes)


def clear_media_files() -> int:
    root = resolve_media_root()
    removed = 0
    for kind in _ALLOWED_KINDS:
        subdir = root / kind
        if not subdir.is_dir():
            continue
        for entry in subdir.iterdir():
            if entry.is_file():
                entry.unlink()
                removed += 1
    return removed


async def _copy_local_asset(local_root: Path, rel_path: str, dest: Path) -> bool:
    candidates = (local_root / rel_path, local_root / "data" / rel_path)
    src = next((p for p in candidates if p.is_file()), None)
    if src is None:
        return False
    dest.parent.mkdir(parents=True, exist_ok=True)
    await asyncio.to_thread(shutil.copy2, src, dest)
    return dest.is_file() and dest.stat().st_size > 0


async def _download_remote_asset(
    client: httpx.AsyncClient,
    sem: asyncio.Semaphore,
    base_url: str,
    rel_path: str,
    dest: Path,
) -> bool:
    if dest.is_file() and dest.stat().st_size > 0:
        return True
    url = f"{base_url.rstrip('/')}/{rel_path}"
    async with sem:
        try:
            resp = await client.get(url)
            if not resp.is_success or not resp.content:
                return False
            dest.parent.mkdir(parents=True, exist_ok=True)
            await asyncio.to_thread(dest.write_bytes, resp.content)
            return True
        except httpx.HTTPError:
            return False


async def sync_media_assets(
    rel_paths: list[str],
    *,
    source: str,
    local_root: Path | None,
    remote_base_url: str = DEFAULT_GITHUB_RAW_BASE,
) -> set[str]:
    """Copy or download distinct media paths and return those verified on disk."""
    unique_paths = sorted(set(rel_paths))
    if not unique_paths:
        return set()
    root = resolve_media_root()
    synced: set[str] = set()
    if source == "local" and local_root is not None:
        for rel_path in unique_paths:
            dest = root / rel_path
            if dest.is_file() and dest.stat().st_size > 0:
                synced.add(rel_path)
            elif await _copy_local_asset(local_root, rel_path, dest):
                synced.add(rel_path)
        return synced

    sem = asyncio.Semaphore(8)
    async with httpx.AsyncClient(timeout=20.0, follow_redirects=True) as client:
        tasks = [
            _download_remote_asset(client, sem, remote_base_url, rel_path, root / rel_path)
            for rel_path in unique_paths
        ]
        results = await asyncio.gather(*tasks)
    for rel_path, ok in zip(unique_paths, results, strict=True):
        if ok:
            synced.add(rel_path)
    return synced
