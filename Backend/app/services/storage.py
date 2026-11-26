"""Photo storage. Local disk for now; keys are opaque so object storage can replace it."""

import secrets
from pathlib import Path

import anyio

from app.core.config import get_settings


def _root() -> Path:
    root = get_settings().media_dir
    root.mkdir(parents=True, exist_ok=True)
    return root


async def save_photo(jpeg: bytes, prefix: str) -> str:
    key = f"{prefix}/{secrets.token_urlsafe(18)}.jpg"
    path = _root() / key
    await anyio.Path(path.parent).mkdir(parents=True, exist_ok=True)
    await anyio.Path(path).write_bytes(jpeg)
    return key


async def read_photo(key: str) -> bytes | None:
    path = anyio.Path(_root() / key)
    return await path.read_bytes() if await path.exists() else None


def photo_url(key: str) -> str:
    return f"{get_settings().public_base_url}/media/{key}"
