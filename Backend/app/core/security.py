"""Password hashing, opaque session tokens and Google ID-token verification."""

import hashlib
import secrets
from dataclasses import dataclass

from argon2 import PasswordHasher
from argon2.exceptions import InvalidHashError, VerificationError, VerifyMismatchError
from google.auth.transport import requests as google_requests
from google.oauth2 import id_token

_hasher = PasswordHasher()  # Argon2id with library defaults (OWASP-aligned)
# Verifying a password for a non-existent account still costs one hash, so response time
# does not reveal which emails are registered.
_DUMMY_HASH = _hasher.hash(secrets.token_urlsafe(16))


def hash_password(password: str) -> str:
    return _hasher.hash(password)


def verify_password(password: str, password_hash: str | None) -> bool:
    try:
        return _hasher.verify(password_hash or _DUMMY_HASH, password) and password_hash is not None
    except (VerifyMismatchError, VerificationError, InvalidHashError):
        return False


def new_session_token() -> tuple[str, str]:
    """Returns (token for the cookie, sha256 hash to store). The raw token is never stored."""
    token = secrets.token_urlsafe(32)
    return token, hash_token(token)


def hash_token(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


@dataclass(frozen=True)
class GoogleIdentity:
    sub: str
    email: str
    name: str
    picture: str | None


class GoogleTokenError(ValueError):
    pass


def verify_google_credential(credential: str, client_id: str) -> GoogleIdentity:
    """Blocking (fetches Google's public keys); call from a worker thread."""
    try:
        info = id_token.verify_oauth2_token(  # type: ignore[no-untyped-call]
            credential, google_requests.Request(), client_id
        )
    except ValueError as exc:
        raise GoogleTokenError("Google sign-in could not be verified.") from exc
    if not info.get("email_verified"):
        raise GoogleTokenError("Your Google email address is not verified.")
    return GoogleIdentity(
        sub=str(info["sub"]),
        email=str(info["email"]).lower(),
        name=str(info.get("name") or info["email"].split("@")[0]),
        picture=info.get("picture"),
    )
