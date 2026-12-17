"""Settings for handing domain events to the agent service.

Both optional and empty by default: until the agent service exists the
dispatcher stays idle and pending events simply wait in the outbox. Nothing
about the API's behaviour changes until an operator points it at an agent.
"""

from pydantic_settings import BaseSettings, SettingsConfigDict


class EventDispatchSettings(BaseSettings):
    # The agent's inbound endpoint, e.g. http://127.0.0.1:31005/internal/events.
    agent_internal_url: str = ""
    # Shared secret for the HMAC-SHA256 X-Signature header.
    agent_events_secret: str = ""
    # 0 makes the dispatcher event-driven (cloud/free-tier mode): it still
    # drains at startup and on explicit wake-ups, but never polls the database
    # while idle, so sleeping services and Neon computes can scale to zero.
    event_dispatch_poll_interval_seconds: float = 5.0

    model_config = SettingsConfigDict(env_file=".env", extra="ignore")


settings = EventDispatchSettings()
