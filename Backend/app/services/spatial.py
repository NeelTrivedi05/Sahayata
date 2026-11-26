"""PostGIS and bit-level queries. All distances are metres on the WGS84 spheroid."""

import uuid
from dataclasses import dataclass
from datetime import datetime
from typing import Any

from geoalchemy2 import Geography
from sqlalchemy import ColumnElement, and_, cast, func, select
from sqlalchemy.dialects.postgresql import BIT
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.models import Evidence, Issue, Report, SensitiveSite, Ward
from app.domain.categories import Category
from app.domain.imaging import hamming
from app.domain.lifecycle import ACTIVE

STRONG_MATCH_HAMMING = 12  # photos this close at the same spot are the same problem
WARD_FALLBACK_RADIUS_M = 6000


def point(lat: float, lon: float) -> ColumnElement[Any]:
    return cast(func.ST_SetSRID(func.ST_MakePoint(lon, lat), 4326), Geography(srid=4326))


def hash_distance(column: Any, value: int) -> ColumnElement[int]:
    """Hamming distance between a BIGINT dHash column and a value, computed in Postgres."""
    return func.bit_count(cast(column.op("#")(value), BIT(64)))


@dataclass(frozen=True)
class Candidate:
    issue: Issue
    distance_m: float
    best_hamming: int | None

    @property
    def strong(self) -> bool:
        return self.best_hamming is not None and self.best_hamming <= STRONG_MATCH_HAMMING

    @property
    def similarity(self) -> int | None:
        if self.best_hamming is None:
            return None
        return round((1 - self.best_hamming / 64) * 100)


async def duplicate_candidates(
    db: AsyncSession, category: Category, lat: float, lon: float, dhash: int, radius_m: float
) -> list[Candidate]:
    """Active issues of the same category within ``radius_m``, nearest first, each with the
    closest photo match among its reports. Uses the GIST index via ST_DWithin."""
    pt = point(lat, lon)
    dist = func.ST_Distance(Issue.location, pt)
    rows = (
        await db.execute(
            select(Issue, dist.label("d"))
            .where(
                Issue.category == category,
                Issue.status.in_(ACTIVE),
                func.ST_DWithin(Issue.location, pt, radius_m),
            )
            .order_by(dist)
            .limit(5)
        )
    ).all()
    out: list[Candidate] = []
    for issue, d in rows:
        hashes = [r.photo_dhash for r in issue.reports]
        best = min((hamming(dhash, h) for h in hashes), default=None)
        out.append(Candidate(issue, float(d), best))
    out.sort(key=lambda c: (not c.strong, c.distance_m))
    return out


async def nearest_site(
    db: AsyncSession, lat: float, lon: float, within_m: float = 500
) -> tuple[SensitiveSite, float] | None:
    pt = point(lat, lon)
    dist = func.ST_Distance(SensitiveSite.location, pt)
    row = (
        await db.execute(
            select(SensitiveSite, dist)
            .where(func.ST_DWithin(SensitiveSite.location, pt, within_m))
            .order_by(dist)
            .limit(1)
        )
    ).first()
    return (row[0], float(row[1])) if row else None


async def ward_for(db: AsyncSession, lat: float, lon: float) -> Ward | None:
    """The ward whose boundary covers the point; else the nearest ward centre."""
    pt = point(lat, lon)
    covering = (
        await db.execute(
            select(Ward).where(Ward.boundary.is_not(None), func.ST_Covers(Ward.boundary, pt))
        )
    ).scalar_one_or_none()
    if covering:
        return covering
    dist = func.ST_Distance(Ward.location, pt)
    return (
        await db.execute(
            select(Ward)
            .where(func.ST_DWithin(Ward.location, pt, WARD_FALLBACK_RADIUS_M))
            .order_by(dist)
            .limit(1)
        )
    ).scalar_one_or_none()


async def distance_to_issue(db: AsyncSession, issue_id: uuid.UUID, lat: float, lon: float) -> float:
    d = await db.scalar(
        select(func.ST_Distance(Issue.location, point(lat, lon))).where(Issue.id == issue_id)
    )
    return float(d or 0.0)


async def photo_reused_elsewhere(
    db: AsyncSession, reporter_id: uuid.UUID, dhash: int, lat: float, lon: float, since: datetime
) -> bool:
    """Has this user sent a near-identical photo for a place more than 200 m away?"""
    found = await db.scalar(
        select(Report.id)
        .where(
            Report.reporter_id == reporter_id,
            Report.created_at >= since,
            hash_distance(Report.photo_dhash, dhash) <= 6,
            ~func.ST_DWithin(Report.location, point(lat, lon), 200),
        )
        .limit(1)
    )
    return found is not None


async def evidence_reused(db: AsyncSession, issue_id: uuid.UUID, dhash: int) -> bool:
    """Was this after-photo (or a near copy) already used to close a different issue?"""
    found = await db.scalar(
        select(Evidence.id)
        .where(and_(Evidence.issue_id != issue_id, hash_distance(Evidence.photo_dhash, dhash) <= 6))
        .limit(1)
    )
    return found is not None


def bbox_filter(west: float, south: float, east: float, north: float) -> ColumnElement[bool]:
    envelope = cast(func.ST_MakeEnvelope(west, south, east, north, 4326), Geography(srid=4326))
    return func.ST_Intersects(Issue.location, envelope)


def near_filter(lat: float, lon: float, radius_m: float) -> ColumnElement[bool]:
    return func.ST_DWithin(Issue.location, point(lat, lon), radius_m)
