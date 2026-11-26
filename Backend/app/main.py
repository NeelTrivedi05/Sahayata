"""Sahayata API: one FastAPI server for REST, live updates, photos and background jobs.

In production it also serves the built React app (Frontend/dist), so the whole product
runs as a single process behind one domain.
"""

import asyncio
import contextlib
import logging
from collections.abc import AsyncIterator, Awaitable, Callable
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI, Request, Response, WebSocket, WebSocketDisconnect
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
from sqlalchemy import text
from starlette.exceptions import HTTPException as StarletteHTTPException

from app.api.routes import auth, insights, issues
from app.core.config import BACKEND_DIR, get_settings
from app.core.db import SessionLocal, engine
from app.services.errors import ServiceError
from app.services.issues import run_periodic
from app.services.realtime import hub

log = logging.getLogger("sahayata")
FRONTEND_DIST = BACKEND_DIR.parent / "Frontend" / "dist"


async def _jobs_loop() -> None:
    interval = get_settings().jobs_interval_s
    while True:
        try:
            async with SessionLocal() as db:
                result = await run_periodic(db)
            if result["auto_verified"]:
                log.info("jobs: %s", result)
        except Exception:  # keep the loop alive; the next tick retries
            log.exception("periodic job failed")
        await asyncio.sleep(interval)


@asynccontextmanager
async def lifespan(_: FastAPI) -> AsyncIterator[None]:
    get_settings().media_dir.mkdir(parents=True, exist_ok=True)
    task = asyncio.create_task(_jobs_loop())
    yield
    task.cancel()
    with contextlib.suppress(asyncio.CancelledError):
        await task
    await engine.dispose()


app = FastAPI(title="Sahayata API", version="2.0.0", lifespan=lifespan)
settings = get_settings()

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origin_list,
    allow_credentials=True,
    allow_methods=["GET", "POST", "DELETE"],
    allow_headers=["Content-Type"],
)


@app.middleware("http")
async def security_headers(
    request: Request, call_next: Callable[[Request], Awaitable[Response]]
) -> Response:
    response = await call_next(request)
    response.headers.setdefault("X-Content-Type-Options", "nosniff")
    response.headers.setdefault("Referrer-Policy", "strict-origin-when-cross-origin")
    response.headers.setdefault("X-Frame-Options", "DENY")
    response.headers.setdefault("Permissions-Policy", "camera=(self), geolocation=(self)")
    if settings.is_production:
        response.headers.setdefault("Strict-Transport-Security", "max-age=31536000")
    return response


def _error(status: int, code: str, message: str, **extra: object) -> JSONResponse:
    return JSONResponse({"error": {"code": code, "message": message, **extra}}, status_code=status)


@app.exception_handler(ServiceError)
async def service_error(_: Request, exc: ServiceError) -> JSONResponse:
    return _error(exc.status, exc.code, exc.message, **exc.extra)


@app.exception_handler(StarletteHTTPException)
async def http_error(_: Request, exc: StarletteHTTPException) -> JSONResponse:
    if isinstance(exc.detail, dict):
        return _error(exc.status_code, str(exc.detail.get("code")), str(exc.detail.get("message")))
    return _error(exc.status_code, "http_error", str(exc.detail))


@app.exception_handler(RequestValidationError)
async def validation_error(_: Request, exc: RequestValidationError) -> JSONResponse:
    fields = [
        {"field": ".".join(str(p) for p in e["loc"][1:]), "message": e["msg"]} for e in exc.errors()
    ]
    return _error(422, "invalid_input", "Some fields need attention.", fields=fields)


app.include_router(auth.router)
app.include_router(issues.router)
app.include_router(insights.router)


@app.get("/api/health")
async def health() -> dict[str, object]:
    async with SessionLocal() as db:
        postgis = await db.scalar(text("SELECT postgis_lib_version()"))
    return {"status": "ok", "postgis": postgis, "liveClients": hub.size}


@app.websocket("/ws")
async def live(ws: WebSocket) -> None:
    """Pushes `issue.updated` events with public issue summaries. Clients send "ping"."""
    await hub.join(ws)
    try:
        while True:
            if await ws.receive_text() == "ping":
                await ws.send_text("pong")
    except WebSocketDisconnect:
        pass
    finally:
        hub.leave(ws)


app.mount("/media", StaticFiles(directory=settings.media_dir, check_dir=False), name="media")

if FRONTEND_DIST.is_dir():
    app.mount("/assets", StaticFiles(directory=FRONTEND_DIST / "assets"), name="assets")

    @app.get("/{path:path}", include_in_schema=False)
    async def spa(path: str) -> FileResponse:
        if path.startswith(("api/", "media/")):
            raise StarletteHTTPException(404, "Not found")
        candidate = (FRONTEND_DIST / path).resolve()
        if path and candidate.is_file() and FRONTEND_DIST.resolve() in candidate.parents:
            return FileResponse(candidate)
        return FileResponse(Path(FRONTEND_DIST / "index.html"))
