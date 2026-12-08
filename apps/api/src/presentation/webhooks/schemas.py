from typing import Literal

from pydantic import BaseModel


class WebhookAckResponse(BaseModel):
    status: Literal["ok"] = "ok"
