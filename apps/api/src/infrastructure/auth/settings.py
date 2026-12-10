from pydantic import Field
from pydantic_settings import BaseSettings, SettingsConfigDict


class AuthSettings(BaseSettings):
    database_url: str = ""
    # User sessions; also reads legacy integration ciphertext during rotation.
    jwt_secret: str = Field(min_length=32)
    integration_secrets_key: str | None = Field(default=None, min_length=32, repr=False)

    model_config = SettingsConfigDict(env_file=".env", extra="ignore")


# mypy cannot see that pydantic-settings fills a required field from the
# environment, so it reads this call as missing an argument.
settings = AuthSettings()  # type: ignore[call-arg]
