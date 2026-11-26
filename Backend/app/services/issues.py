"""Issue workflows: report intake with clustering and spam checks, lifecycle
transitions, repair evidence, and the periodic jobs that age and auto-verify issues."""

import uuid
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from enum import StrEnum

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import get_settings
from app.db.models import Evidence, Issue, IssueEvent, Report, User
from app.domain.categories import CATEGORIES, Category
from app.domain.geo import haversine_m
from app.domain.imaging import ProcessedPhoto, hamming
from app.domain.lifecycle import (
    ACTIVE,
    Action,
    Actor,
    IssueStatus,
    Role,
    TransitionError,
    allowed_actions,
    apply,
)
from app.domain.priority import PriorityInputs, compute_priority
from app.domain.trust import (
    EvidenceSignals,
    ReportSignals,
    SpamFlag,
    assess_evidence,
    assess_report,
)
from app.services import spatial, storage, vision
from app.services.errors import Conflict, Forbidden, NotFound, ServiceError, Unprocessable

KARMA_NEW_ISSUE = 10
KARMA_SECOND_REPORT = 3
KARMA_CONFIRMATION = 5
TRUST_PENALTY_SPAM = 20
TRUST_REWARD_VERIFIED = 2


def now() -> datetime:
    return datetime.now(UTC)


# --------------------------------------------------------------------- helpers


def refresh_priority(issue: Issue, at: datetime | None = None) -> None:
    at = at or now()
    created = issue.created_at or at
    p = compute_priority(
        PriorityInputs(
            base_severity=CATEGORIES[issue.category].base_severity,
            report_count=issue.report_count,
            age_hours=(at - created).total_seconds() / 3600,
            sla_hours=issue.sla_hours,
            nearest_site_m=issue.nearest_site_m,
            nearest_site_kind=issue.nearest_site.kind if issue.nearest_site else None,
            reopen_count=issue.reopen_count,
            escalated=issue.escalated,
        )
    )
    issue.priority = p.total
    issue.priority_breakdown = p.as_dict()


def log_event(
    db: AsyncSession,
    issue: Issue,
    actor: User | None,
    action: str,
    *,
    from_status: IssueStatus | None = None,
    to_status: IssueStatus | None = None,
    note: str | None = None,
    data: dict[str, object] | None = None,
) -> None:
    db.add(
        IssueEvent(
            issue_id=issue.id,
            actor_id=actor.id if actor else None,
            actor_role=(actor.role if actor else Role.SYSTEM).value,
            action=action,
            from_status=from_status.value if from_status else None,
            to_status=to_status.value if to_status else None,
            note=note,
            data=data or {},
        )
    )


def actor_for(issue: Issue, user: User | None) -> Actor:
    if user is None:
        return Actor(Role.SYSTEM)
    return Actor(
        role=user.role,
        is_assignee=issue.assignee_id is not None and issue.assignee_id == user.id,
        is_reporter=any(r.reporter_id == user.id and not r.held for r in issue.reports),
    )


def actions_for(issue: Issue, user: User | None) -> list[Action]:
    return allowed_actions(issue.status, actor_for(issue, user)) if user else []


async def get_issue(db: AsyncSession, number: int) -> Issue:
    issue = await db.scalar(select(Issue).where(Issue.number == number))
    if issue is None:
        raise NotFound("issue_not_found", "That issue does not exist.")
    return issue


# --------------------------------------------------------------------- intake


class Outcome(StrEnum):
    CREATED = "created"  # new issue
    MERGED = "merged"  # attached to an existing issue
    ALREADY_REPORTED = "already_reported"  # this user had already reported that issue


@dataclass(frozen=True)
class ReportInput:
    category: Category
    lat: float
    lon: float
    description: str | None
    address: str | None
    title: str | None
    attach_to: int | None  # issue number the citizen confirmed as the same problem
    force_new: bool  # citizen says nearby candidates are a different problem


@dataclass(frozen=True)
class IntakeResult:
    issue: Issue
    report: Report | None
    outcome: Outcome
    held: bool
    spam_flags: list[str]


async def _report_signals(
    db: AsyncSession, user: User, photo: ProcessedPhoto, lat: float, lon: float
) -> ReportSignals:
    t = now()
    counts = (
        await db.execute(
            select(
                func.count().filter(Report.created_at >= t - timedelta(hours=1)),
                func.count(),
            ).where(Report.reporter_id == user.id, Report.created_at >= t - timedelta(days=1))
        )
    ).one()
    exif = photo.exif
    exif_distance = (
        haversine_m(lat, lon, exif.lat, exif.lon)
        if exif.lat is not None and exif.lon is not None
        else None
    )
    exif_age = (t - exif.taken_at).total_seconds() / 86400 if exif.taken_at else None
    created = user.created_at or t
    return ReportSignals(
        reports_last_hour=int(counts[0]),
        reports_last_day=int(counts[1]),
        account_age_hours=(t - created).total_seconds() / 3600,
        exif_distance_m=exif_distance,
        exif_age_days=exif_age,
        image_reused_elsewhere=await spatial.photo_reused_elsewhere(
            db, user.id, photo.dhash, lat, lon, t - timedelta(days=60)
        ),
        trust_score=user.trust_score,
    )


async def submit_report(
    db: AsyncSession, user: User, data: ReportInput, photo: ProcessedPhoto
) -> IntakeResult:
    if user.role is not Role.CITIZEN:
        raise Forbidden("citizens_only", "Only citizen accounts can file reports.")
    settings = get_settings()

    target: Issue | None = None
    if data.attach_to is not None:
        target = await get_issue(db, data.attach_to)
        if target.status not in ACTIVE:
            raise Conflict("issue_closed", "That issue is already closed. Report it as new.")
        if (
            await spatial.distance_to_issue(db, target.id, data.lat, data.lon)
            > 4 * settings.duplicate_radius_m
        ):
            raise Unprocessable("too_far", "You are too far from that issue to confirm it.")
    elif not data.force_new:
        candidates = await spatial.duplicate_candidates(
            db, data.category, data.lat, data.lon, photo.dhash, settings.duplicate_radius_m
        )
        if candidates and candidates[0].strong:
            target = candidates[0].issue
        elif candidates:
            # Same category close by but the photos differ: let the citizen decide.
            raise Conflict(
                "possible_duplicate",
                "Someone may have already reported this. Is it the same problem?",
                candidates=[
                    {
                        "number": c.issue.number,
                        "distance_m": round(c.distance_m),
                        "similarity": c.similarity,
                    }
                    for c in candidates
                ],
            )

    if target is not None and any(r.reporter_id == user.id for r in target.reports):
        return IntakeResult(target, None, Outcome.ALREADY_REPORTED, False, [])

    spam = assess_report(await _report_signals(db, user, photo, data.lat, data.lon))
    photo_key = await storage.save_photo(photo.jpeg, "reports")

    outcome = Outcome.MERGED
    if target is None:
        outcome = Outcome.CREATED
        info = CATEGORIES[data.category]
        site = await spatial.nearest_site(db, data.lat, data.lon)
        ward = await spatial.ward_for(db, data.lat, data.lon)
        target = Issue(
            category=data.category,
            status=IssueStatus.OPEN,
            title=(data.title or info.label).strip()[:140],
            address=(data.address or "").strip()[:240] or None,
            lat=data.lat,
            lon=data.lon,
            ward_id=ward.id if ward else None,
            nearest_site_id=site[0].id if site else None,
            nearest_site_m=round(site[1], 1) if site else None,
            sla_hours=info.sla_hours,
            report_count=0,
            under_review=spam.held,
            created_at=now(),
        )
        # Set relationships explicitly: async sessions cannot lazy-load them later.
        target.nearest_site = site[0] if site else None
        target.ward = ward
        target.assignee = None
        target.reports = []
        target.evidence = []
        db.add(target)
        await db.flush()
        log_event(
            db, target, user, "reported", to_status=IssueStatus.OPEN, data={"held": spam.held}
        )

    report = Report(
        issue_id=target.id,
        reporter_id=user.id,
        description=(data.description or "").strip()[:2000] or None,
        lat=data.lat,
        lon=data.lon,
        photo_key=photo_key,
        photo_dhash=photo.dhash,
        exif_lat=photo.exif.lat,
        exif_lon=photo.exif.lon,
        exif_taken_at=photo.exif.taken_at,
        spam_score=spam.score,
        spam_flags=[f.value for f in spam.flags],
        held=spam.held,
    )
    report.reporter = user
    db.add(report)
    target.reports.append(report)

    if not spam.held:
        target.report_count += 1
        user.karma += KARMA_NEW_ISSUE if outcome is Outcome.CREATED else KARMA_SECOND_REPORT
    if outcome is Outcome.MERGED:
        log_event(
            db,
            target,
            user,
            "report_added",
            data={"held": spam.held, "reports": target.report_count},
        )
    refresh_priority(target)
    await db.commit()
    return IntakeResult(target, report, outcome, spam.held, report.spam_flags)


# --------------------------------------------------------------------- transitions


class RejectReason(StrEnum):
    SPAM = "spam"
    DUPLICATE = "duplicate"
    OUT_OF_JURISDICTION = "out_of_jurisdiction"
    NOT_ACTIONABLE = "not_actionable"


@dataclass(frozen=True)
class ActionInput:
    note: str | None = None
    assignee_id: uuid.UUID | None = None
    reason: RejectReason | None = None


async def perform(
    db: AsyncSession, issue: Issue, user: User | None, action: Action, data: ActionInput
) -> Issue:
    if action is Action.RESOLVE:
        raise ServiceError("use_resolve", "Resolving needs a repair photo; use the resolve form.")
    before = issue.status
    try:
        after = apply(before, action, actor_for(issue, user))
    except TransitionError as exc:
        raise (Forbidden if exc.code != "invalid_transition" else Conflict)(
            exc.code, exc.message
        ) from exc

    note = (data.note or "").strip()[:2000] or None
    event_data: dict[str, object] = {}
    t = now()

    if action is Action.ASSIGN:
        if data.assignee_id is None:
            raise Unprocessable("assignee_required", "Choose an engineer to assign.")
        engineer = await db.get(User, data.assignee_id)
        if engineer is None or engineer.role is not Role.ENGINEER or not engineer.is_active:
            raise Unprocessable("bad_assignee", "That person is not an active engineer.")
        issue.assignee_id = engineer.id
        issue.assignee = engineer
        issue.under_review = False
        event_data["assignee"] = engineer.full_name
    elif action in {Action.CONFIRM, Action.APPROVE_FIX, Action.AUTO_VERIFY}:
        issue.verified_at = t
        for r in issue.reports:
            if not r.held:
                r.reporter.trust_score = min(100, r.reporter.trust_score + TRUST_REWARD_VERIFIED)
        if action is Action.CONFIRM and user is not None:
            user.karma += KARMA_CONFIRMATION
    elif action in {Action.DISPUTE, Action.REJECT_FIX}:
        if not note or len(note) < 5:
            raise Unprocessable("note_required", "Say briefly what is still wrong.")
        issue.reopen_count += 1
        issue.resolved_at = None
        issue.evidence_clean = None
    elif action is Action.REJECT:
        if data.reason is None:
            raise Unprocessable("reason_required", "Choose why this issue is being rejected.")
        event_data["reason"] = data.reason.value
        issue.under_review = False
        if data.reason is RejectReason.SPAM:
            for r in issue.reports:
                r.reporter.trust_score = max(0, r.reporter.trust_score - TRUST_PENALTY_SPAM)
    elif action is Action.RESTORE:
        issue.under_review = False

    issue.status = after
    log_event(
        db,
        issue,
        user,
        action.value,
        from_status=before,
        to_status=after,
        note=note,
        data=event_data,
    )
    refresh_priority(issue, t)
    await db.commit()
    return issue


async def escalate(db: AsyncSession, issue: Issue, user: User, note: str | None) -> Issue:
    if user.role not in {Role.OFFICER, Role.ADMIN}:
        raise Forbidden("forbidden", "Only ward officers can escalate.")
    if issue.status not in ACTIVE:
        raise Conflict("issue_closed", "Closed issues cannot be escalated.")
    if issue.escalated:
        return issue
    issue.escalated = True
    log_event(db, issue, user, "escalated", note=(note or "").strip()[:2000] or None)
    refresh_priority(issue)
    await db.commit()
    return issue


async def approve_review(db: AsyncSession, report: Report, officer: User) -> Issue:
    """Officer clears a held report: it starts counting toward its issue."""
    if officer.role not in {Role.OFFICER, Role.ADMIN}:
        raise Forbidden("forbidden", "Only ward officers can review reports.")
    issue = await db.get(Issue, report.issue_id)
    assert issue is not None
    if report.held:
        report.held = False
        issue.report_count += 1
        issue.under_review = False
        report.reporter.karma += KARMA_SECOND_REPORT
        log_event(db, issue, officer, "report_approved", data={"report": str(report.id)})
        refresh_priority(issue)
        await db.commit()
    return issue


# --------------------------------------------------------------------- evidence


@dataclass(frozen=True)
class ResolveInput:
    device_lat: float
    device_lon: float
    note: str | None


async def resolve(
    db: AsyncSession, issue: Issue, engineer: User, photo: ProcessedPhoto, data: ResolveInput
) -> Issue:
    before = issue.status
    try:
        after = apply(before, Action.RESOLVE, actor_for(issue, engineer))
    except TransitionError as exc:
        raise (Forbidden if exc.code != "invalid_transition" else Conflict)(
            exc.code, exc.message
        ) from exc

    device_distance = await spatial.distance_to_issue(
        db, issue.id, data.device_lat, data.device_lon
    )
    report_hashes = [r.photo_dhash for r in issue.reports]
    before_after = min((hamming(photo.dhash, h) for h in report_hashes), default=None)
    exif = photo.exif
    exif_distance = (
        haversine_m(issue.lat, issue.lon, exif.lat, exif.lon)
        if exif.lat is not None and exif.lon is not None
        else None
    )

    verdict = None
    first = next((r for r in issue.reports if not r.held), None)
    original = await storage.read_photo(first.photo_key) if first else None
    if original is not None:
        verdict = await vision.judge_repair(original, photo.jpeg, issue.category)

    assessment = assess_evidence(
        EvidenceSignals(
            device_distance_m=device_distance,
            before_after_hamming=before_after,
            reused_elsewhere=await spatial.evidence_reused(db, issue.id, photo.dhash),
            exif_distance_m=exif_distance,
            vision_verdict=verdict.verdict if verdict else None,
        )
    )
    flags = [f.value for f in assessment.flags]

    if assessment.blocking:
        # Keep a record of the refused attempt: repeated refusals are a fraud signal.
        log_event(
            db,
            issue,
            engineer,
            "resolve_refused",
            data={"flags": flags, "device_distance_m": round(device_distance)},
        )
        await db.commit()
        raise Unprocessable(
            "evidence_refused",
            _refusal_message(assessment.blocking[0].value, device_distance),
            flags=flags,
        )

    key = await storage.save_photo(photo.jpeg, "evidence")
    evidence = Evidence(
        issue_id=issue.id,
        engineer_id=engineer.id,
        photo_key=key,
        photo_dhash=photo.dhash,
        device_lat=data.device_lat,
        device_lon=data.device_lon,
        device_distance_m=round(device_distance, 1),
        note=(data.note or "").strip()[:2000] or None,
        flags=flags,
        vision_verdict=verdict.verdict if verdict else None,
        vision_detail=f"{verdict.reason} ({verdict.model})" if verdict else None,
    )
    db.add(evidence)
    issue.evidence.append(evidence)
    issue.status = after
    issue.resolved_at = now()
    issue.evidence_clean = assessment.clean
    log_event(
        db,
        issue,
        engineer,
        Action.RESOLVE.value,
        from_status=before,
        to_status=after,
        note=evidence.note,
        data={"flags": flags},
    )
    refresh_priority(issue)
    await db.commit()
    return issue


def _refusal_message(flag: str, distance: float) -> str:
    return {
        "outside_geofence": f"You are about {round(distance)} m from the issue. Take the "
        "repair photo on site (within 100 m).",
        "same_as_before": "This photo matches the citizen's original photo. Upload a photo "
        "taken after the repair.",
        "reused_elsewhere": "This photo was already used to close another issue.",
    }.get(flag, "The repair photo did not pass checks.")


# --------------------------------------------------------------------- jobs


async def run_periodic(db: AsyncSession) -> dict[str, int]:
    """Age every active issue's priority and auto-verify clean, undisputed repairs."""
    settings = get_settings()
    t = now()
    verified = 0
    cutoff = t - timedelta(hours=settings.auto_verify_hours)
    due = (
        await db.scalars(
            select(Issue).where(
                Issue.status == IssueStatus.RESOLVED,
                Issue.evidence_clean.is_(True),
                Issue.resolved_at <= cutoff,
            )
        )
    ).all()
    for issue in due:
        await perform(
            db,
            issue,
            None,
            Action.AUTO_VERIFY,
            ActionInput(note=f"No dispute within {settings.auto_verify_hours} hours."),
        )
        verified += 1

    active = (await db.scalars(select(Issue).where(Issue.status.in_(ACTIVE)))).all()
    for issue in active:
        refresh_priority(issue, t)
    await db.commit()
    return {"auto_verified": verified, "reprioritised": len(active)}


SPAM_FLAG_LABELS: dict[str, str] = {
    SpamFlag.RATE_HOURLY.value: "Many reports in the last hour",
    SpamFlag.RATE_DAILY.value: "Many reports today",
    SpamFlag.NEW_ACCOUNT_BURST.value: "New account sending many reports",
    SpamFlag.EXIF_LOCATION_MISMATCH.value: "Photo was taken somewhere else",
    SpamFlag.STALE_PHOTO.value: "Photo is more than a week old",
    SpamFlag.IMAGE_REUSED.value: "Same photo used for another place",
    SpamFlag.LOW_TRUST.value: "Reporter has a history of rejected reports",
}
