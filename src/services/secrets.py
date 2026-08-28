"""Symmetric encryption for stored database credentials.

A saved connection is only useful if the analyst does not have to retype
everything, but a password in a database column is a liability. Secrets are
encrypted with a key that lives in configuration (App Service settings in
production), never alongside the ciphertext.

When no key is configured the store refuses to keep a password at all, and the
UI asks for it on each use. Failing closed is the right default here.
"""

from __future__ import annotations

import base64
import hashlib
from functools import lru_cache

from src.config import get_settings


class SecretUnavailableError(RuntimeError):
    """Raised when a caller asks to store a secret without a configured key."""


@lru_cache
def _fernet():
    settings = get_settings()
    key_material = (settings.connection_secret_key or "").strip()
    if not key_material:
        return None
    try:
        from cryptography.fernet import Fernet
    except ImportError:
        return None
    # Accept any passphrase: derive the 32-byte urlsafe key Fernet expects.
    digest = hashlib.sha256(key_material.encode("utf-8")).digest()
    return Fernet(base64.urlsafe_b64encode(digest))


def secrets_available() -> bool:
    return _fernet() is not None


def encrypt_secret(value: str) -> str:
    cipher = _fernet()
    if cipher is None:
        raise SecretUnavailableError(
            "Set CONNECTION_SECRET_KEY before saving a connection password."
        )
    return cipher.encrypt(value.encode("utf-8")).decode("ascii")


def decrypt_secret(value: str | None) -> str | None:
    if not value:
        return None
    cipher = _fernet()
    if cipher is None:
        return None
    try:
        return cipher.decrypt(value.encode("ascii")).decode("utf-8")
    except Exception:
        # A rotated or mistyped key must not break the rest of the connection record.
        return None
