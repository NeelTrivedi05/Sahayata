from datetime import UTC, datetime, timedelta

import anyio
from fastapi import APIRouter, Request, Response
from sqlalchemy import delete, select

from app.api.deps import CurrentUser, Db, MaybeUser
from app.api.schemas import GoogleBody, LoginBody, RegisterBody, UserOut, user_out
from app.core.config import get_settings
from app.core.ratelimit import login_limiter, signup_limiter
from app.core.security import (
    GoogleTokenError,
    hash_password,
    hash_token,
    new_session_token,
    verify_google_credential,
    verify_password,
)
from app.db.models import AuthSession, User
from app.domain.lifecycle import Role
from app.services.errors import Conflict, Forbidden, ServiceError

router = APIRouter(prefix="/api/auth", tags=["auth"])


class TooManyAttempts(ServiceError):
    status = 429


def _client_ip(request: Request) -> str:
    return request.client.host if request.client else "unknown"


async def _start_session(db: Db, response: Response, user: User) -> None:
    s = get_settings()
    token, token_hash = new_session_token()
    expires = datetime.now(UTC) + timedelta(days=s.session_days)
    db.add(AuthSession(token_hash=token_hash, user_id=user.id, expires_at=expires))
    # Opportunistic cleanup of this user's expired sessions.
    await db.execute(
        delete(AuthSession).where(
            AuthSession.user_id == user.id, AuthSession.expires_at < datetime.now(UTC)
        )
    )
    await db.commit()
    response.set_cookie(
        s.session_cookie,
        token,
        max_age=s.session_days * 86400,
        httponly=True,
        secure=s.is_production,
        samesite="lax",
        path="/",
    )


@router.get("/me")
async def me(user: MaybeUser) -> dict[str, UserOut | None]:
    return {"user": user_out(user) if user else None}


@router.post("/register", status_code=201)
async def register(body: RegisterBody, request: Request, response: Response, db: Db) -> UserOut:
    if not signup_limiter.hit(_client_ip(request)):
        raise TooManyAttempts(
            "too_many_attempts", "Too many sign-ups from this network. Try later."
        )
    email = body.email.lower()
    if await db.scalar(select(User.id).where(User.email == email)):
        raise Conflict("email_taken", "An account with this email already exists. Sign in instead.")
    user = User(
        email=email,
        full_name=body.full_name,
        password_hash=hash_password(body.password),
        role=Role.CITIZEN,
        created_at=datetime.now(UTC),
    )
    db.add(user)
    await db.flush()
    await _start_session(db, response, user)
    return user_out(user)


@router.post("/login")
async def login(body: LoginBody, request: Request, response: Response, db: Db) -> UserOut:
    email = body.email.lower()
    key = f"{_client_ip(request)}:{email}"
    if not login_limiter.hit(key):
        raise TooManyAttempts("too_many_attempts", "Too many attempts. Wait 15 minutes.")
    user = await db.scalar(select(User).where(User.email == email))
    ok = await anyio.to_thread.run_sync(
        verify_password, body.password, user.password_hash if user else None
    )
    if not user or not ok:
        raise Forbidden("bad_credentials", "That email and password do not match.")
    if not user.is_active:
        raise Forbidden("account_disabled", "This account has been disabled.")
    login_limiter.reset(key)
    await _start_session(db, response, user)
    return user_out(user)


@router.post("/google")
async def google(body: GoogleBody, response: Response, db: Db) -> UserOut:
    client_id = get_settings().google_client_id
    if not client_id:
        raise ServiceError("google_disabled", "Google sign-in is not configured.")
    try:
        ident = await anyio.to_thread.run_sync(verify_google_credential, body.credential, client_id)
    except GoogleTokenError as exc:
        raise Forbidden("google_invalid", str(exc)) from exc

    user = await db.scalar(select(User).where(User.google_sub == ident.sub))
    if user is None:
        user = await db.scalar(select(User).where(User.email == ident.email))
        if user is not None:
            user.google_sub = ident.sub  # Google verified this email: link the accounts
        else:
            user = User(
                email=ident.email,
                full_name=ident.name[:120],
                google_sub=ident.sub,
                role=Role.CITIZEN,
                created_at=datetime.now(UTC),
            )
            db.add(user)
    if not user.is_active:
        raise Forbidden("account_disabled", "This account has been disabled.")
    user.avatar_url = ident.picture
    await db.flush()
    await _start_session(db, response, user)
    return user_out(user)


@router.post("/logout", status_code=204)
async def logout(request: Request, response: Response, db: Db, _: CurrentUser) -> None:
    s = get_settings()
    token = request.cookies.get(s.session_cookie)
    if token:
        await db.execute(delete(AuthSession).where(AuthSession.token_hash == hash_token(token)))
        await db.commit()
    response.delete_cookie(s.session_cookie, path="/")
