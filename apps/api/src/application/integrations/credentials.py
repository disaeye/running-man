"""Decrypt the credentials stored on a ``user_integrations`` row.

Storage and decryption are application concerns; the HTTP mapping of a
malformed row (500 "credentials missing") stays in the presentation helper
that wraps :func:`decrypt_stored_credentials`.
"""

from __future__ import annotations

from typing import cast

from infrastructure.integrations.crypto import decrypt


class CredentialsUnavailableError(Exception):
    """The stored row carries no decryptable credentials; the athlete must reconnect."""


def decrypt_stored_credentials(row: dict[str, object]) -> dict[str, object]:
    encrypted_credentials = row.get("credentials")
    if not isinstance(encrypted_credentials, dict):
        raise CredentialsUnavailableError("credentials missing")
    typed_credentials = cast(dict[str, object], encrypted_credentials)
    ciphertext = typed_credentials.get("ciphertext")
    if not isinstance(ciphertext, str):
        raise CredentialsUnavailableError("credentials missing")
    return decrypt(ciphertext)
