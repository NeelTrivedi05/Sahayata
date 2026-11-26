"""SQLAlchemy models. Locations are stored as lat/lon plus a generated PostGIS geography
column, so Python code works with plain floats and SQL uses indexed spatial queries."""

import uuid
from datetime import datetime
from enum import StrEnum
from typing import Any

from geoalchemy2 import Geography
from sqlalchemy import (
    BigInteger,
    Computed,
    DateTime,
    Enum,
    Float,
    ForeignKey,
    Identity,
    Integer,
    String,
    Text,
    UniqueConstraint,
    func,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column, relationship

from app.domain.categories import Category
from app.domain.lifecycle import IssueStatus, Role

POINT_SQL = "(ST_SetSRID(ST_MakePoint({lon}, {lat}), 4326)::geography)"


def _point(lat: str = "lat", lon: str = "lon") -> Computed:
    return Computed(POINT_SQL.format(lat=lat, lon=lon), persisted=True)


def _geo() -> Geography:
    return Geography("POINT", srid=4326, spatial_index=False)


def _enum(e: type[StrEnum], name: str) -> Enum:
    return Enum(
        e,
        name=name,
        native_enum=False,
        length=24,
        values_callable=lambda members: [m.value for m in members],
    )


class Base(DeclarativeBase):
    type_annotation_map = {datetime: DateTime(timezone=True), dict[str, Any]: JSONB}
    # Fetch server-generated values (identity numbers, timestamps) with RETURNING right
    # after INSERT/UPDATE, so async code never triggers an implicit lazy load later.
    __mapper_args__ = {"eager_defaults": True}


class Ward(Base):
    __tablename__ = "wards"

    id: Mapped[int] = mapped_column(Integer, Identity(), primary_key=True)
    code: Mapped[str] = mapped_column(String(8), unique=True)
    name: Mapped[str] = mapped_column(String(80))
    lat: Mapped[float] = mapped_column(Float)
    lon: Mapped[float] = mapped_column(Float)
    location: Mapped[Any] = mapped_column(_geo(), _point())
    boundary: Mapped[Any | None] = mapped_column(
        Geography("MULTIPOLYGON", srid=4326, spatial_index=False), nullable=True
    )


class SensitiveSite(Base):
    """Schools, hospitals and similar places that raise priority of nearby issues."""

    __tablename__ = "sensitive_sites"

    id: Mapped[int] = mapped_column(Integer, Identity(), primary_key=True)
    name: Mapped[str] = mapped_column(String(160))
    kind: Mapped[str] = mapped_column(String(20))  # school | hospital | clinic | transit
    lat: Mapped[float] = mapped_column(Float)
    lon: Mapped[float] = mapped_column(Float)
    location: Mapped[Any] = mapped_column(_geo(), _point())
    source: Mapped[str] = mapped_column(String(20), default="seed")


class User(Base):
    __tablename__ = "users"

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    email: Mapped[str] = mapped_column(String(254), unique=True)
    full_name: Mapped[str] = mapped_column(String(120))
    password_hash: Mapped[str | None] = mapped_column(String(255))
    google_sub: Mapped[str | None] = mapped_column(String(64), unique=True)
    avatar_url: Mapped[str | None] = mapped_column(String(500))
    role: Mapped[Role] = mapped_column(_enum(Role, "user_role"), default=Role.CITIZEN)
    ward_id: Mapped[int | None] = mapped_column(ForeignKey("wards.id"))
    trust_score: Mapped[int] = mapped_column(default=50)
    karma: Mapped[int] = mapped_column(default=0)
    is_active: Mapped[bool] = mapped_column(default=True)
    created_at: Mapped[datetime] = mapped_column(server_default=func.now())

    ward: Mapped[Ward | None] = relationship(lazy="joined")


class AuthSession(Base):
    __tablename__ = "sessions"

    token_hash: Mapped[str] = mapped_column(String(64), primary_key=True)
    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    created_at: Mapped[datetime] = mapped_column(server_default=func.now())
    expires_at: Mapped[datetime]

    user: Mapped[User] = relationship(lazy="joined")


class Issue(Base):
    """A real-world problem at one place. Duplicate citizen reports attach to one issue."""

    __tablename__ = "issues"

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    number: Mapped[int] = mapped_column(Integer, Identity(start=1001), unique=True)
    category: Mapped[Category] = mapped_column(_enum(Category, "issue_category"))
    status: Mapped[IssueStatus] = mapped_column(
        _enum(IssueStatus, "issue_status"), default=IssueStatus.OPEN
    )
    title: Mapped[str] = mapped_column(String(140))
    address: Mapped[str | None] = mapped_column(String(240))
    lat: Mapped[float] = mapped_column(Float)
    lon: Mapped[float] = mapped_column(Float)
    location: Mapped[Any] = mapped_column(_geo(), _point())
    ward_id: Mapped[int | None] = mapped_column(ForeignKey("wards.id"))
    assignee_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id"))
    report_count: Mapped[int] = mapped_column(default=1)
    reopen_count: Mapped[int] = mapped_column(default=0)
    escalated: Mapped[bool] = mapped_column(default=False)
    # True while the only reports on it are held as suspected spam: hidden from the public
    # map and the work queue until an officer approves or rejects it.
    under_review: Mapped[bool] = mapped_column(default=False)
    priority: Mapped[int] = mapped_column(default=0)
    priority_breakdown: Mapped[dict[str, Any]] = mapped_column(default=dict)
    nearest_site_id: Mapped[int | None] = mapped_column(ForeignKey("sensitive_sites.id"))
    nearest_site_m: Mapped[float | None] = mapped_column(Float)
    sla_hours: Mapped[int]
    evidence_clean: Mapped[bool | None]
    created_at: Mapped[datetime] = mapped_column(server_default=func.now())
    updated_at: Mapped[datetime] = mapped_column(server_default=func.now(), onupdate=func.now())
    resolved_at: Mapped[datetime | None]
    verified_at: Mapped[datetime | None]

    ward: Mapped[Ward | None] = relationship(lazy="joined")
    assignee: Mapped[User | None] = relationship(lazy="joined")
    nearest_site: Mapped[SensitiveSite | None] = relationship(lazy="joined")
    reports: Mapped[list["Report"]] = relationship(
        back_populates="issue", order_by="Report.created_at", lazy="selectin"
    )
    evidence: Mapped[list["Evidence"]] = relationship(
        order_by="Evidence.created_at", lazy="selectin"
    )

    @property
    def public_id(self) -> str:
        return f"SH-{self.number}"


class Report(Base):
    """One citizen's submission: their photo, location and note."""

    __tablename__ = "reports"
    __table_args__ = (UniqueConstraint("issue_id", "reporter_id", name="uq_report_once"),)

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    issue_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("issues.id", ondelete="CASCADE"))
    reporter_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id"))
    description: Mapped[str | None] = mapped_column(Text)
    lat: Mapped[float] = mapped_column(Float)
    lon: Mapped[float] = mapped_column(Float)
    location: Mapped[Any] = mapped_column(_geo(), _point())
    photo_key: Mapped[str] = mapped_column(String(80))
    photo_dhash: Mapped[int] = mapped_column(BigInteger)
    exif_lat: Mapped[float | None] = mapped_column(Float)
    exif_lon: Mapped[float | None] = mapped_column(Float)
    exif_taken_at: Mapped[datetime | None]
    spam_score: Mapped[int] = mapped_column(default=0)
    spam_flags: Mapped[list[str]] = mapped_column(JSONB, default=list)
    held: Mapped[bool] = mapped_column(default=False)
    created_at: Mapped[datetime] = mapped_column(server_default=func.now())

    issue: Mapped[Issue] = relationship(back_populates="reports")
    reporter: Mapped[User] = relationship(lazy="joined")


class Evidence(Base):
    """An engineer's after-repair photo and the checks run on it."""

    __tablename__ = "resolution_evidence"

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    issue_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("issues.id", ondelete="CASCADE"))
    engineer_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id"))
    photo_key: Mapped[str] = mapped_column(String(80))
    photo_dhash: Mapped[int] = mapped_column(BigInteger)
    device_lat: Mapped[float] = mapped_column(Float)
    device_lon: Mapped[float] = mapped_column(Float)
    device_location: Mapped[Any] = mapped_column(_geo(), _point("device_lat", "device_lon"))
    device_distance_m: Mapped[float] = mapped_column(Float)
    note: Mapped[str | None] = mapped_column(Text)
    flags: Mapped[list[str]] = mapped_column(JSONB, default=list)
    vision_verdict: Mapped[str | None] = mapped_column(String(16))
    vision_detail: Mapped[str | None] = mapped_column(Text)
    created_at: Mapped[datetime] = mapped_column(server_default=func.now())


class IssueEvent(Base):
    """Append-only audit trail: one row per state change or notable action."""

    __tablename__ = "issue_events"

    id: Mapped[int] = mapped_column(BigInteger, Identity(), primary_key=True)
    issue_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("issues.id", ondelete="CASCADE"))
    actor_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id"))
    actor_role: Mapped[str] = mapped_column(String(16))
    action: Mapped[str] = mapped_column(String(32))
    from_status: Mapped[str | None] = mapped_column(String(24))
    to_status: Mapped[str | None] = mapped_column(String(24))
    note: Mapped[str | None] = mapped_column(Text)
    data: Mapped[dict[str, Any]] = mapped_column(default=dict)
    created_at: Mapped[datetime] = mapped_column(server_default=func.now())

    actor: Mapped[User | None] = relationship(lazy="joined")
