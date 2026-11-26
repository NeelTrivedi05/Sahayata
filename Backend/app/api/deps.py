from collections.abc import Callable, Coroutine
from datetime import UTC, datetime
from typing import Annotated, Any

from fastapi import Depends, HTTPException, Request
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import get_settings
from app.core.db import get_session
from app.core.security import hash_token
from app.db.models import AuthSession, User
from app.domain.lifecycle import Role

Db = Annotated[AsyncSession, Depends(get_session)]


async def optional_user(request: Request, db: Db) -> User | None:
    token = request.cookies.get(get_settings().session_cookie)
    if not token:
        return None
    session = await db.scalar(
        select(AuthSession).where(AuthSession.token_hash == hash_token(token))
    )
    if session is None or session.expires_at <= datetime.now(UTC):
        return None
    return session.user if session.user.is_active else None


async def required_user(user: Annotated[User | None, Depends(optional_user)]) -> User:
    if user is None:
        raise HTTPException(401, detail={"code": "not_signed_in", "message": "Please sign in."})
    return user


MaybeUser = Annotated[User | None, Depends(optional_user)]
CurrentUser = Annotated[User, Depends(required_user)]


def require_roles(*roles: Role) -> Callable[..., Coroutine[Any, Any, User]]:
    async def check(user: CurrentUser) -> User:
        if user.role not in roles:
            raise HTTPException(
                403, detail={"code": "forbidden", "message": "Your account cannot do this."}
            )
        return user

    return check


Officer = Annotated[User, Depends(require_roles(Role.OFFICER, Role.ADMIN))]
Admin = Annotated[User, Depends(require_roles(Role.ADMIN))]
Staff = Annotated[User, Depends(require_roles(Role.ENGINEER, Role.OFFICER, Role.ADMIN))]
