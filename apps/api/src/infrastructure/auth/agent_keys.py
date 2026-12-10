"""ADR-0010 key material settings for the agent trust boundary.

Reads optional Ed25519 signing/verification seeds from configuration without
depending on application-layer token assembly. Empty by default so existing
behaviour is unchanged when signing keys are omitted.
"""

from __future__ import annotations

import base64

from pydantic_settings import BaseSettings, SettingsConfigDict

ED25519_SEED_BYTES = 32


class AgentKeySettings(BaseSettings):
    """Environment-backed Ed25519 key identifiers and base64-encoded seeds."""

    # The API's own Ed25519 signing seed (private). Empty = issue nothing.
    agent_signing_kid: str = ""
    agent_signing_seed: str = ""
    # Separate Ed25519 key for high-risk admin writes (ADR-0010).
    agent_admin_signing_kid: str = ""
    agent_admin_signing_seed: str = ""
    # The agent service's public verification seed, as ``kid`` -> base64 seed.
    agent_worker_kid: str = ""
    agent_worker_public_seed: str = ""

    model_config = SettingsConfigDict(env_file=".env", extra="ignore")


def decode_seed(raw: str, name: str, expected_bytes: int = ED25519_SEED_BYTES) -> bytes:
    """Decode and validate a base64 Ed25519 seed string from configuration."""
    try:
        seed = base64.b64decode(raw, validate=True)
    except (ValueError, TypeError) as error:
        raise ValueError(f"{name} must be base64") from error
    if len(seed) != expected_bytes:
        raise ValueError(f"{name} must decode to {expected_bytes} bytes")
    return seed
