"""Public metadata, dashboard statistics, and staff management."""

from datetime import UTC, datetime, timedelta

from fastapi import APIRouter
from sqlalchemy import ColumnElement, Float, and_, case, cast, func, select, text

from app.api.deps import Admin, Db, MaybeUser, Officer
from app.api.schemas import StaffBody, UserOut, user_out
from app.core.config import get_settings
from app.core.security import hash_password
from app.db.models import Issue, User, Ward
from app.domain.categories import CATEGORIES
from app.domain.lifecycle import ACTIVE, STAFF, TRANSITIONS, IssueStatus, Role
from app.services.errors import Conflict, Unprocessable

router = APIRouter(prefix="/api", tags=["insights"])


@router.get("/meta")
async def meta(db: Db) -> dict[str, object]:
    s = get_settings()
    wards = (await db.scalars(select(Ward).order_by(Ward.code))).all()
    return {
        "categories": [
            {
                "value": c.value,
                "label": i.label,
                "department": i.department,
                "slaHours": i.sla_hours,
            }
            for c, i in CATEGORIES.items()
        ],
        "statuses": [st.value for st in IssueStatus],
        "transitions": [
            {
                "action": t.action.value,
                "from": sorted(x.value for x in t.sources),
                "to": t.target.value,
                "roles": sorted(r.value for r in t.roles),
            }
            for t in TRANSITIONS
        ],
        "wards": [{"code": w.code, "name": w.name, "lat": w.lat, "lon": w.lon} for w in wards],
        "googleClientId": s.google_client_id or None,
        "visionEnabled": bool(s.ollama_model),
        "duplicateRadiusM": s.duplicate_radius_m,
        "autoVerifyHours": s.auto_verify_hours,
    }


def _overdue() -> ColumnElement[bool]:
    return and_(
        Issue.status.in_(ACTIVE),
        Issue.status != IssueStatus.RESOLVED,
        Issue.created_at + func.make_interval(0, 0, 0, 0, Issue.sla_hours) < func.now(),
    )


@router.get("/stats")
async def stats(db: Db, viewer: MaybeUser, ward: str | None = None) -> dict[str, object]:
    base = [Issue.under_review.is_(False), Issue.status != IssueStatus.REJECTED]
    if ward:
        base.append(Issue.ward_id.in_(select(Ward.id).where(Ward.code == ward)))

    by_status = dict(
        (
            await db.execute(select(Issue.status, func.count()).where(*base).group_by(Issue.status))
        ).all()
    )
    month_ago = datetime.now(UTC) - timedelta(days=30)
    hours = func.extract("epoch", Issue.resolved_at - Issue.created_at) / 3600
    perf = (
        await db.execute(
            select(
                func.percentile_cont(0.5).within_group(hours),
                func.count().filter(Issue.status == IssueStatus.VERIFIED),
                func.count().filter(
                    and_(Issue.status == IssueStatus.VERIFIED, Issue.reopen_count == 0)
                ),
            ).where(*base, Issue.resolved_at >= month_ago)
        )
    ).one()
    overdue = await db.scalar(select(func.count()).where(*base, _overdue()))
    by_category = dict(
        (
            await db.execute(
                select(Issue.category, func.count())
                .where(*base, Issue.status.in_(ACTIVE))
                .group_by(Issue.category)
            )
        ).all()
    )
    wards = (
        await db.execute(
            select(
                Ward.code,
                Ward.name,
                func.count(Issue.id).filter(Issue.status.in_(ACTIVE)),
                func.count(Issue.id).filter(_overdue()),
                cast(func.avg(case((Issue.status.in_(ACTIVE), Issue.priority))), Float),
            )
            .join(Issue, and_(Issue.ward_id == Ward.id, *base), isouter=True)
            .group_by(Ward.code, Ward.name)
            .order_by(Ward.code)
        )
    ).all()

    out: dict[str, object] = {
        "byStatus": {st.value: by_status.get(st, 0) for st in IssueStatus if st != "rejected"},
        "active": sum(by_status.get(st, 0) for st in ACTIVE),
        "overdue": overdue or 0,
        "medianResolutionHours30d": round(perf[0], 1) if perf[0] is not None else None,
        "verified30d": perf[1],
        "firstTimeFixRate30d": round(perf[2] / perf[1], 3) if perf[1] else None,
        "byCategory": {c.value: by_category.get(c, 0) for c in CATEGORIES},
        "wards": [
            {
                "code": w[0],
                "name": w[1],
                "active": w[2],
                "overdue": w[3],
                "avgPriority": round(w[4], 1) if w[4] is not None else None,
            }
            for w in wards
        ],
    }
    if viewer is not None and viewer.role in STAFF:
        load = (
            await db.execute(
                select(
                    User.id,
                    User.full_name,
                    func.count(Issue.id).filter(Issue.status.in_(ACTIVE)),
                    func.count(Issue.id).filter(Issue.resolved_at >= month_ago),
                )
                .join(Issue, Issue.assignee_id == User.id, isouter=True)
                .where(User.role == Role.ENGINEER, User.is_active.is_(True))
                .group_by(User.id, User.full_name)
                .order_by(text("3 DESC"))
            )
        ).all()
        out["engineers"] = [
            {"id": str(r[0]), "name": r[1], "active": r[2], "resolved30d": r[3]} for r in load
        ]
    return out


@router.get("/staff/engineers")
async def engineers(db: Db, _: Officer, ward: str | None = None) -> list[UserOut]:
    q = select(User).where(User.role == Role.ENGINEER, User.is_active.is_(True))
    if ward:
        q = q.where(User.ward_id.in_(select(Ward.id).where(Ward.code == ward)))
    return [user_out(u) for u in (await db.scalars(q.order_by(User.full_name))).all()]


@router.post("/admin/staff", status_code=201)
async def create_staff(body: StaffBody, db: Db, _: Admin) -> UserOut:
    if body.role not in {Role.ENGINEER, Role.OFFICER, Role.ADMIN}:
        raise Unprocessable("bad_role", "Staff role must be engineer, officer or admin.")
    email = body.email.lower()
    if await db.scalar(select(User.id).where(User.email == email)):
        raise Conflict("email_taken", "An account with this email already exists.")
    ward = None
    if body.ward_code:
        ward = await db.scalar(select(Ward).where(Ward.code == body.ward_code))
        if ward is None:
            raise Unprocessable("bad_ward", "Unknown ward code.")
    user = User(
        email=email,
        full_name=body.full_name,
        role=body.role,
        password_hash=hash_password(body.password),
        ward_id=ward.id if ward else None,
        created_at=datetime.now(UTC),
    )
    user.ward = ward
    db.add(user)
    await db.commit()
    return user_out(user)
