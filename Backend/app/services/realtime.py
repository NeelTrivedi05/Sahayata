"""In-process WebSocket fan-out. The app runs as one server, so no broker is needed;
moving to several servers would swap this for Postgres LISTEN/NOTIFY."""

import asyncio
import json
from typing import Any

from fastapi import WebSocket


class Hub:
    def __init__(self) -> None:
        self._clients: set[WebSocket] = set()

    async def join(self, ws: WebSocket) -> None:
        await ws.accept()
        self._clients.add(ws)

    def leave(self, ws: WebSocket) -> None:
        self._clients.discard(ws)

    async def publish(self, event: str, data: dict[str, Any]) -> None:
        if not self._clients:
            return
        message = json.dumps({"event": event, "data": data}, default=str)
        clients = list(self._clients)
        results = await asyncio.gather(
            *(c.send_text(message) for c in clients), return_exceptions=True
        )
        for client, result in zip(clients, results, strict=True):
            if isinstance(result, Exception):
                self.leave(client)

    @property
    def size(self) -> int:
        return len(self._clients)


hub = Hub()
