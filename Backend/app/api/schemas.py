"""Response and request shapes. JSON uses camelCase for the React client.

Presenters decide what each viewer may see: the public never sees reporter identities,
held reports, spam flags or engineer GPS; staff see everything needed to act.
"""

import uuid
from datetime import datetime, timedelta
from typing import Annotated, Any

from pydantic import BaseModel, ConfigDict, EmailStr, Field, StringConstraints
from pydantic.alias_generators import to_camel

from app.db.models import Evidence, Issue, IssueEvent, Report, User
from app.domain.categories import CATEGORIES, Category
from app.domain.lifecycle import STAFF, Role
from app.services.issues import SPAM_FLAG_LABELS, RejectReason, actions_for, now
from app.services.storage import photo_url


class Schema(BaseModel):
    model_config = ConfigDict(alias_generator=to_camel, populate_by_name=True)


# ------------------------------------------------------------------ requests

Name = Annotated[str, StringConstraints(strip_whitespace=True, min_length=2, max_length=120)]
Password = Annotated[str, StringConstraints(min_length=8, max_length=128)]
Note = Annotated[str, StringConstraints(strip_whitespace=True, max_length=2000)]


class RegisterBody(Schema):
    full_name: Name
    email: EmailStr
    password: Password


class LoginBody(Schema):
    email: EmailStr
    password: Annotated[str, StringConstraints(min_length=1, max_length=128)]


class GoogleBody(Schema):
    credential: Annotated[str, StringConstraints(min_length=20, max_length=4096)]


class ActionBody(Schema):
    note: Note | None = None
    assignee_id: uuid.UUID | None = None
    reason: RejectReason | None = None


class EscalateBody(Schema):
    note: Note | None = None


class StaffBody(Schema):
    full_name: Name
    email: EmailStr
    password: Password
    role: Role = Field(description="engineer | officer | admin")
    ward_code: str | None = None


# ------------------------------------------------------------------ responses


class UserOut(Schema):
    id: uuid.UUID
    full_name: str
    email: str
    role: Role
    avatar_url: str | None
    karma: int
    ward_code: str | None
    has_password: bool


class WardOut(Schema):
    code: str
    name: str


class SiteOut(Schema):
    name: str
    kind: str
    distance_m: float


class PersonOut(Schema):
    id: uuid.UUID
    name: str


class IssueSummary(Schema):
    number: int
    public_id: str
    category: Category
    category_label: str
    department: str
    status: str
    title: str
    address: str | None
    lat: float
    lon: float
    ward: WardOut | None
    report_count: int
    reopen_count: int
    priority: int
    priority_breakdown: dict[str, Any]
    escalated: bool
    under_review: bool
    overdue: bool
    sla_due_at: datetime
    cover_photo_url: str | None
    nearest_site: SiteOut | None
    assignee: PersonOut | None
    created_at: datetime
    updated_at: datetime
    resolved_at: datetime | None
    verified_at: datetime | None


class ReportOut(Schema):
    id: uuid.UUID
    photo_url: str
    description: str | None
    created_at: datetime
    is_mine: bool
    # staff only
    reporter_name: str | None = None
    held: bool | None = None
    spam_score: int | None = None
    spam_flags: list[str] | None = None


class EvidenceOut(Schema):
    photo_url: str
    note: str | None
    flags: list[str]
    vision_verdict: str | None
    vision_detail: str | None
    device_distance_m: float | None  # staff only
    created_at: datetime


class EventOut(Schema):
    action: str
    from_status: str | None
    to_status: str | None
    actor: str
    note: str | None
    data: dict[str, Any]
    created_at: datetime


class IssueDetail(IssueSummary):
    reports: list[ReportOut]
    evidence: list[EvidenceOut]
    events: list[EventOut]
    allowed_actions: list[str]
    is_reporter: bool


# ------------------------------------------------------------------ presenters


def user_out(u: User) -> UserOut:
    return UserOut(
        id=u.id,
        full_name=u.full_name,
        email=u.email,
        role=u.role,
        avatar_url=u.avatar_url,
        karma=u.karma,
        ward_code=u.ward.code if u.ward else None,
        has_password=u.password_hash is not None,
    )


def _is_staff(viewer: User | None) -> bool:
    return viewer is not None and viewer.role in STAFF


def _cover(issue: Issue) -> str | None:
    first = next((r for r in issue.reports if not r.held), None) or (
        issue.reports[0] if issue.reports else None
    )
    return photo_url(first.photo_key) if first else None


def issue_summary(issue: Issue) -> IssueSummary:
    info = CATEGORIES[issue.category]
    due = issue.created_at + timedelta(hours=issue.sla_hours)
    closed = issue.status in {"verified", "rejected"}
    return IssueSummary(
        number=issue.number,
        public_id=issue.public_id,
        category=issue.category,
        category_label=info.label,
        department=info.department,
        status=issue.status.value,
        title=issue.title,
        address=issue.address,
        lat=issue.lat,
        lon=issue.lon,
        ward=WardOut(code=issue.ward.code, name=issue.ward.name) if issue.ward else None,
        report_count=issue.report_count,
        reopen_count=issue.reopen_count,
        priority=issue.priority,
        priority_breakdown=issue.priority_breakdown,
        escalated=issue.escalated,
        under_review=issue.under_review,
        overdue=not closed and issue.resolved_at is None and now() > due,
        sla_due_at=due,
        cover_photo_url=_cover(issue),
        nearest_site=SiteOut(
            name=issue.nearest_site.name,
            kind=issue.nearest_site.kind,
            distance_m=issue.nearest_site_m or 0,
        )
        if issue.nearest_site
        else None,
        assignee=PersonOut(id=issue.assignee.id, name=issue.assignee.full_name)
        if issue.assignee
        else None,
        created_at=issue.created_at,
        updated_at=issue.updated_at,
        resolved_at=issue.resolved_at,
        verified_at=issue.verified_at,
    )


def _report_out(r: Report, viewer: User | None) -> ReportOut:
    staff = _is_staff(viewer)
    return ReportOut(
        id=r.id,
        photo_url=photo_url(r.photo_key),
        description=r.description,
        created_at=r.created_at,
        is_mine=viewer is not None and r.reporter_id == viewer.id,
        reporter_name=r.reporter.full_name if staff else None,
        held=r.held if staff else None,
        spam_score=r.spam_score if staff else None,
        spam_flags=[SPAM_FLAG_LABELS.get(f, f) for f in r.spam_flags] if staff else None,
    )


def _evidence_out(e: Evidence, viewer: User | None) -> EvidenceOut:
    return EvidenceOut(
        photo_url=photo_url(e.photo_key),
        note=e.note,
        flags=e.flags,
        vision_verdict=e.vision_verdict,
        vision_detail=e.vision_detail,
        device_distance_m=e.device_distance_m if _is_staff(viewer) else None,
        created_at=e.created_at,
    )


def _event_out(ev: IssueEvent, viewer: User | None) -> EventOut:
    if ev.actor is None:
        actor = "Sahayata"
    elif ev.actor.role is Role.CITIZEN:
        actor = "You" if viewer is not None and ev.actor_id == viewer.id else "A citizen"
    else:
        actor = ev.actor.full_name
    data = ev.data if _is_staff(viewer) else {k: v for k, v in ev.data.items() if k != "flags"}
    return EventOut(
        action=ev.action,
        from_status=ev.from_status,
        to_status=ev.to_status,
        actor=actor,
        note=ev.note,
        data=data,
        created_at=ev.created_at,
    )


def issue_detail(issue: Issue, events: list[IssueEvent], viewer: User | None) -> IssueDetail:
    staff = _is_staff(viewer)
    visible = [
        r for r in issue.reports if staff or not r.held or (viewer and r.reporter_id == viewer.id)
    ]
    return IssueDetail(
        **issue_summary(issue).model_dump(),
        reports=[_report_out(r, viewer) for r in visible],
        evidence=[_evidence_out(e, viewer) for e in issue.evidence],
        events=[_event_out(e, viewer) for e in events],
        allowed_actions=[a.value for a in actions_for(issue, viewer)],
        is_reporter=viewer is not None and any(r.reporter_id == viewer.id for r in issue.reports),
    )
