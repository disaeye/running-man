from __future__ import annotations

from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict

from domain.export_resources import AccountExportResourceName
from domain.json_document import JsonDocument


class AccountDeleteResponse(BaseModel):
    model_config = ConfigDict(frozen=True)

    deleted: Literal[True] = True


class AccountExportResourceManifest(BaseModel):
    model_config = ConfigDict(frozen=True)

    name: AccountExportResourceName
    count: int


class AccountExportManifestResponse(BaseModel):
    model_config = ConfigDict(frozen=True)

    format: Literal["json"] = "json"
    generated_at: datetime
    download_url: str
    resources: list[AccountExportResourceManifest]




class AccountExportResource(BaseModel):
    model_config = ConfigDict(frozen=True)

    name: AccountExportResourceName
    records: list[JsonDocument]


class AccountExportDocument(BaseModel):
    model_config = ConfigDict(frozen=True)

    format: Literal["running-man-account-export/v1"] = "running-man-account-export/v1"
    exported_at: datetime
    athlete: JsonDocument
    resources: list[AccountExportResource]
