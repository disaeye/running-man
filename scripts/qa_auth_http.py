"""The one authenticated GET the QA auth bootstrap makes.

Split from ``bootstrap_web_qa_auth.py`` so both stay under the 250-LOC gate.
A non-200 answer carries the API's ``detail`` so CI shows *why* a minted token
was rejected (an unexpected secret, an athlete missing from the API's
database) instead of a bare error class name.
"""

from __future__ import annotations

import http.client
import json
from dataclasses import dataclass
from typing import Final
from urllib.parse import urlparse

HTTP_TIMEOUT_SECONDS: Final = 10.0
HTTP_OK: Final = 200
DETAIL_MAX_CHARS: Final = 160


class BootstrapError(Exception):
    pass


@dataclass(frozen=True, slots=True)
class HttpCheck:
    status: int
    detail: str


class HttpValidationError(BootstrapError):
    def __init__(self, status: int, detail: str) -> None:
        super().__init__(f"HTTP {status}: {detail}".strip())
        self.status = status
        self.detail = detail


def http_get_status(url: str, access_token: str) -> HttpCheck:
    parsed = urlparse(url)
    path = parsed.path or "/"
    if parsed.query:
        path = f"{path}?{parsed.query}"
    connection = http.client.HTTPConnection(
        parsed.hostname or "localhost",
        parsed.port or 80,
        timeout=HTTP_TIMEOUT_SECONDS,
    )
    try:
        connection.request("GET", path, headers={"Cookie": f"access_token={access_token}"})
        response = connection.getresponse()
        return HttpCheck(response.status, response_detail(response.read()))
    finally:
        connection.close()


def response_detail(body: bytes) -> str:
    """The API's ``detail`` string (or a short body snippet); never the request."""
    try:
        detail = json.loads(body).get("detail")
    except (ValueError, AttributeError):
        detail = None
    text = detail if isinstance(detail, str) else body.decode("utf-8", "replace")
    return " ".join(text.split())[:DETAIL_MAX_CHARS]
