import uuid
from typing import Annotated, Literal

from fastapi import APIRouter, File, Form, Query, UploadFile
from sqlalchemy import func, select

from app.api.deps import CurrentUser, Db, MaybeUser, Officer, Staff
from app.api.schemas import (
    ActionBody,
    EscalateBody,
    IssueDetail,
    IssueSummary,
    issue_detail,
    issue_summary,
    user_out,
)
from app.db.models import Issue, IssueEvent, Report, Ward
from app.domain.categories import Category
from app.domain.imaging import MAX_UPLOAD_BYTES, ImageError, ProcessedPhoto, process_photo
from app.domain.lifecycle import STAFF, Action, IssueStatus, Role
from app.services import issues as svc
from app.services import spatial, vision
from app.services.errors import NotFound, Unprocessable
from app.services.realtime import hub

router = APIRouter(prefix="/api", tags=["issues"])

Lat = Annotated[float, Form(ge=-90, le=90)]
Lon = Annotated[float, Form(ge=-180, le=180)]


async def _read_photo(photo: UploadFile) -> bytes:
    data = await photo.read(MAX_UPLOAD_BYTES + 1)
    if len(data) > MAX_UPLOAD_BYTES:
        raise Unprocessable("photo_too_large", "The photo is larger than 12 MB.")
    return data


def _process(data: bytes) -> ProcessedPhoto:
    try:
        return process_photo(data)
    except ImageError as exc:
        raise Unprocessable("bad_photo", str(exc)) from exc


async def _publish(issue: Issue) -> None:
    if not issue.under_review:
        await hub.publish(
            "issue.updated", issue_summary(issue).model_dump(mode="json", by_alias=True)
        )


async def _detail(db: Db, issue: Issue, viewer: MaybeUser) -> IssueDetail:
    events = (
        await db.scalars(
            select(IssueEvent).where(IssueEvent.issue_id == issue.id).order_by(IssueEvent.id)
        )
    ).all()
    return issue_detail(issue, list(events), viewer)


# ---------------------------------------------------------------- reading


@router.get("/issues")
async def list_issues(
    db: Db,
    viewer: MaybeUser,
    status: Annotated[list[IssueStatus] | None, Query()] = None,
    category: Annotated[list[Category] | None, Query()] = None,
    ward: str | None = None,
    bbox: Annotated[str | None, Query(description="west,south,east,north")] = None,
    near: Annotated[str | None, Query(description="lat,lon")] = None,
    radius: Annotated[float, Query(gt=0, le=20000)] = 2000,
    scope: Literal["all", "mine", "assigned", "review"] = "all",
    sort: Literal["priority", "recent", "nearest"] = "priority",
    limit: Annotated[int, Query(ge=1, le=300)] = 100,
    offset: Annotated[int, Query(ge=0)] = 0,
) -> dict[str, object]:
    staff = viewer is not None and viewer.role in STAFF
    q = select(Issue)
    if scope == "mine":
        if viewer is None:
            return {"items": [], "total": 0}
        q = q.where(Issue.id.in_(select(Report.issue_id).where(Report.reporter_id == viewer.id)))
    elif scope == "assigned":
        if viewer is None or viewer.role is not Role.ENGINEER:
            return {"items": [], "total": 0}
        q = q.where(Issue.assignee_id == viewer.id)
    elif scope == "review":
        if not staff:
            return {"items": [], "total": 0}
        q = q.where(Issue.under_review.is_(True))
    elif not staff:
        q = q.where(Issue.under_review.is_(False), Issue.status != IssueStatus.REJECTED)

    if status:
        q = q.where(Issue.status.in_(status))
    if category:
        q = q.where(Issue.category.in_(category))
    if ward:
        q = q.where(Issue.ward_id.in_(select(Ward.id).where(Ward.code == ward)))
    if bbox:
        try:
            w, s, e, n = (float(x) for x in bbox.split(","))
        except ValueError as exc:
            raise Unprocessable("bad_bbox", "bbox must be west,south,east,north") from exc
        q = q.where(spatial.bbox_filter(w, s, e, n))
    near_pt: tuple[float, float] | None = None
    if near:
        try:
            lat, lon = (float(x) for x in near.split(","))
        except ValueError as exc:
            raise Unprocessable("bad_near", "near must be lat,lon") from exc
        near_pt = (lat, lon)
        q = q.where(spatial.near_filter(lat, lon, radius))

    total = await db.scalar(select(func.count()).select_from(q.subquery()))
    if sort == "nearest" and near_pt:
        q = q.order_by(func.ST_Distance(Issue.location, spatial.point(*near_pt)))
    elif sort == "recent":
        q = q.order_by(Issue.created_at.desc())
    else:
        q = q.order_by(Issue.priority.desc(), Issue.created_at)
    rows = (await db.scalars(q.limit(limit).offset(offset))).unique().all()
    return {"items": [issue_summary(i) for i in rows], "total": total or 0}


@router.get("/issues/{number}")
async def get_issue(number: int, db: Db, viewer: MaybeUser) -> IssueDetail:
    issue = await svc.get_issue(db, number)
    staff = viewer is not None and viewer.role in STAFF
    mine = viewer is not None and any(r.reporter_id == viewer.id for r in issue.reports)
    if issue.under_review and not (staff or mine):
        raise NotFound("issue_not_found", "That issue does not exist.")
    return await _detail(db, issue, viewer)


# ---------------------------------------------------------------- citizens


@router.post("/reports/suggest")
async def suggest(_: CurrentUser, photo: Annotated[UploadFile, File()]) -> dict[str, object]:
    processed = _process(await _read_photo(photo))
    s = await vision.suggest_category(processed.jpeg)
    return {
        "available": s is not None,
        "category": s.category if s else None,
        "title": s.title if s else None,
        "model": s.model if s else None,
    }


@router.post("/reports", status_code=201)
async def create_report(
    db: Db,
    user: CurrentUser,
    photo: Annotated[UploadFile, File()],
    category: Annotated[Category, Form()],
    lat: Lat,
    lon: Lon,
    description: Annotated[str | None, Form(max_length=2000)] = None,
    address: Annotated[str | None, Form(max_length=240)] = None,
    title: Annotated[str | None, Form(max_length=140)] = None,
    attach_to: Annotated[int | None, Form(alias="attachTo")] = None,
    force_new: Annotated[bool, Form(alias="forceNew")] = False,
) -> dict[str, object]:
    processed = _process(await _read_photo(photo))
    result = await svc.submit_report(
        db,
        user,
        svc.ReportInput(category, lat, lon, description, address, title, attach_to, force_new),
        processed,
    )
    await _publish(result.issue)
    return {
        "outcome": result.outcome.value,
        "held": result.held,
        "issue": await _detail(db, result.issue, user),
        "user": user_out(user),
    }


# ---------------------------------------------------------------- lifecycle


@router.post("/issues/{number}/actions/{action}")
async def act(
    number: int, action: Action, body: ActionBody, db: Db, user: CurrentUser
) -> IssueDetail:
    issue = await svc.get_issue(db, number)
    issue = await svc.perform(
        db,
        issue,
        user,
        action,
        svc.ActionInput(note=body.note, assignee_id=body.assignee_id, reason=body.reason),
    )
    await _publish(issue)
    return await _detail(db, issue, user)


@router.post("/issues/{number}/resolve")
async def resolve(
    number: int,
    db: Db,
    user: Staff,
    photo: Annotated[UploadFile, File()],
    device_lat: Annotated[float, Form(alias="deviceLat", ge=-90, le=90)],
    device_lon: Annotated[float, Form(alias="deviceLon", ge=-180, le=180)],
    note: Annotated[str | None, Form(max_length=2000)] = None,
) -> IssueDetail:
    issue = await svc.get_issue(db, number)
    processed = _process(await _read_photo(photo))
    issue = await svc.resolve(
        db, issue, user, processed, svc.ResolveInput(device_lat, device_lon, note)
    )
    await _publish(issue)
    return await _detail(db, issue, user)


@router.post("/issues/{number}/escalate")
async def escalate(number: int, body: EscalateBody, db: Db, user: Officer) -> IssueDetail:
    issue = await svc.escalate(db, await svc.get_issue(db, number), user, body.note)
    await _publish(issue)
    return await _detail(db, issue, user)


# ---------------------------------------------------------------- moderation


@router.get("/review")
async def review_queue(db: Db, _: Officer) -> list[dict[str, object]]:
    held = (
        await db.scalars(select(Report).where(Report.held.is_(True)).order_by(Report.created_at))
    ).all()
    out: list[dict[str, object]] = []
    for r in held:
        issue = await db.get(Issue, r.issue_id)
        assert issue is not None
        out.append(
            {
                "reportId": str(r.id),
                "issue": issue_summary(issue),
                "reporterName": r.reporter.full_name,
                "reporterTrust": r.reporter.trust_score,
                "spamScore": r.spam_score,
                "flags": [svc.SPAM_FLAG_LABELS.get(f, f) for f in r.spam_flags],
                "createdAt": r.created_at,
            }
        )
    return out


@router.post("/review/{report_id}/approve")
async def approve(report_id: uuid.UUID, db: Db, user: Officer) -> IssueSummary:
    report = await db.get(Report, report_id)
    if report is None:
        raise NotFound("report_not_found", "That report does not exist.")
    issue = await svc.approve_review(db, report, user)
    await _publish(issue)
    return issue_summary(issue)


@router.get("/issues/{number}/similar")
async def similar(number: int, db: Db, _: Staff) -> list[IssueSummary]:
    """Other active issues within 150 m, for officers merging or rejecting duplicates."""
    issue = await svc.get_issue(db, number)
    rows = (
        await db.scalars(
            select(Issue)
            .where(
                Issue.id != issue.id,
                Issue.status != IssueStatus.REJECTED,
                spatial.near_filter(issue.lat, issue.lon, 150),
            )
            .order_by(func.ST_Distance(Issue.location, spatial.point(issue.lat, issue.lon)))
            .limit(10)
        )
    ).all()
    return [issue_summary(i) for i in rows]
