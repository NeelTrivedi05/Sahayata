"""Initial schema: users, sessions, wards, sensitive sites, issues, reports, evidence, events.

Revision ID: 0001
Revises:
Create Date: 2026-11-26
"""

from collections.abc import Sequence

import sqlalchemy as sa
from geoalchemy2 import Geography
from sqlalchemy.dialects.postgresql import JSONB, UUID

from alembic import op

revision: str = "0001"
down_revision: str | None = None
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

ROLES = ("citizen", "engineer", "officer", "admin", "system")
STATUSES = ("open", "assigned", "in_progress", "resolved", "verified", "reopened", "rejected")
CATEGORIES = (
    "pothole",
    "road_damage",
    "streetlight",
    "garbage",
    "water_leak",
    "drainage",
    "electrical_hazard",
    "other",
)


def _point(lat: str = "lat", lon: str = "lon") -> sa.Column:  # type: ignore[type-arg]
    return sa.Column(
        "location" if lat == "lat" else "device_location",
        Geography("POINT", srid=4326, spatial_index=False),
        sa.Computed(f"(ST_SetSRID(ST_MakePoint({lon}, {lat}), 4326)::geography)", persisted=True),
    )


def _in(col: str, values: tuple[str, ...]) -> str:
    return f"{col} IN ({', '.join(repr(v) for v in values)})"


def _ts(name: str, nullable: bool = False, default: bool = True) -> sa.Column:  # type: ignore[type-arg]
    return sa.Column(
        name,
        sa.DateTime(timezone=True),
        nullable=nullable,
        server_default=sa.func.now() if default else None,
    )


def _latlon() -> list[sa.Column]:  # type: ignore[type-arg]
    return [
        sa.Column("lat", sa.Float, sa.CheckConstraint("lat BETWEEN -90 AND 90"), nullable=False),
        sa.Column("lon", sa.Float, sa.CheckConstraint("lon BETWEEN -180 AND 180"), nullable=False),
    ]


def upgrade() -> None:
    op.execute("CREATE EXTENSION IF NOT EXISTS postgis")

    op.create_table(
        "wards",
        sa.Column("id", sa.Integer, sa.Identity(), primary_key=True),
        sa.Column("code", sa.String(8), nullable=False, unique=True),
        sa.Column("name", sa.String(80), nullable=False),
        *_latlon(),
        _point(),
        sa.Column("boundary", Geography("MULTIPOLYGON", srid=4326, spatial_index=False)),
    )

    op.create_table(
        "sensitive_sites",
        sa.Column("id", sa.Integer, sa.Identity(), primary_key=True),
        sa.Column("name", sa.String(160), nullable=False),
        sa.Column("kind", sa.String(20), nullable=False),
        *_latlon(),
        _point(),
        sa.Column("source", sa.String(20), nullable=False, server_default="seed"),
    )

    op.create_table(
        "users",
        sa.Column("id", UUID(as_uuid=True), primary_key=True),
        sa.Column("email", sa.String(254), nullable=False, unique=True),
        sa.Column("full_name", sa.String(120), nullable=False),
        sa.Column("password_hash", sa.String(255)),
        sa.Column("google_sub", sa.String(64), unique=True),
        sa.Column("avatar_url", sa.String(500)),
        sa.Column("role", sa.String(24), sa.CheckConstraint(_in("role", ROLES)), nullable=False),
        sa.Column("ward_id", sa.Integer, sa.ForeignKey("wards.id")),
        sa.Column("trust_score", sa.Integer, nullable=False, server_default="50"),
        sa.Column("karma", sa.Integer, nullable=False, server_default="0"),
        sa.Column("is_active", sa.Boolean, nullable=False, server_default=sa.true()),
        _ts("created_at"),
        sa.CheckConstraint("email = lower(email)", name="ck_users_email_lower"),
    )

    op.create_table(
        "sessions",
        sa.Column("token_hash", sa.String(64), primary_key=True),
        sa.Column(
            "user_id",
            UUID(as_uuid=True),
            sa.ForeignKey("users.id", ondelete="CASCADE"),
            nullable=False,
        ),
        _ts("created_at"),
        _ts("expires_at", default=False),
    )
    op.create_index("ix_sessions_user", "sessions", ["user_id"])

    op.create_table(
        "issues",
        sa.Column("id", UUID(as_uuid=True), primary_key=True),
        sa.Column("number", sa.Integer, sa.Identity(start=1001), nullable=False, unique=True),
        sa.Column(
            "category",
            sa.String(24),
            sa.CheckConstraint(_in("category", CATEGORIES)),
            nullable=False,
        ),
        sa.Column(
            "status", sa.String(24), sa.CheckConstraint(_in("status", STATUSES)), nullable=False
        ),
        sa.Column("title", sa.String(140), nullable=False),
        sa.Column("address", sa.String(240)),
        *_latlon(),
        _point(),
        sa.Column("ward_id", sa.Integer, sa.ForeignKey("wards.id")),
        sa.Column("assignee_id", UUID(as_uuid=True), sa.ForeignKey("users.id")),
        sa.Column("report_count", sa.Integer, nullable=False, server_default="1"),
        sa.Column("reopen_count", sa.Integer, nullable=False, server_default="0"),
        sa.Column("escalated", sa.Boolean, nullable=False, server_default=sa.false()),
        sa.Column("under_review", sa.Boolean, nullable=False, server_default=sa.false()),
        sa.Column("priority", sa.Integer, nullable=False, server_default="0"),
        sa.Column("priority_breakdown", JSONB, nullable=False, server_default="{}"),
        sa.Column("nearest_site_id", sa.Integer, sa.ForeignKey("sensitive_sites.id")),
        sa.Column("nearest_site_m", sa.Float),
        sa.Column("sla_hours", sa.Integer, nullable=False),
        sa.Column("evidence_clean", sa.Boolean),
        _ts("created_at"),
        _ts("updated_at"),
        _ts("resolved_at", nullable=True, default=False),
        _ts("verified_at", nullable=True, default=False),
    )
    op.create_index("ix_issues_queue", "issues", ["status", sa.text("priority DESC")])
    op.create_index("ix_issues_ward_status", "issues", ["ward_id", "status"])
    op.create_index("ix_issues_assignee", "issues", ["assignee_id", "status"])

    op.create_table(
        "reports",
        sa.Column("id", UUID(as_uuid=True), primary_key=True),
        sa.Column(
            "issue_id",
            UUID(as_uuid=True),
            sa.ForeignKey("issues.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("reporter_id", UUID(as_uuid=True), sa.ForeignKey("users.id"), nullable=False),
        sa.Column("description", sa.Text),
        *_latlon(),
        _point(),
        sa.Column("photo_key", sa.String(80), nullable=False),
        sa.Column("photo_dhash", sa.BigInteger, nullable=False),
        sa.Column("exif_lat", sa.Float),
        sa.Column("exif_lon", sa.Float),
        _ts("exif_taken_at", nullable=True, default=False),
        sa.Column("spam_score", sa.Integer, nullable=False, server_default="0"),
        sa.Column("spam_flags", JSONB, nullable=False, server_default="[]"),
        sa.Column("held", sa.Boolean, nullable=False, server_default=sa.false()),
        _ts("created_at"),
        sa.UniqueConstraint("issue_id", "reporter_id", name="uq_report_once"),
    )
    op.create_index("ix_reports_reporter_time", "reports", ["reporter_id", "created_at"])
    op.create_index("ix_reports_issue", "reports", ["issue_id"])

    op.create_table(
        "resolution_evidence",
        sa.Column("id", UUID(as_uuid=True), primary_key=True),
        sa.Column(
            "issue_id",
            UUID(as_uuid=True),
            sa.ForeignKey("issues.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("engineer_id", UUID(as_uuid=True), sa.ForeignKey("users.id"), nullable=False),
        sa.Column("photo_key", sa.String(80), nullable=False),
        sa.Column("photo_dhash", sa.BigInteger, nullable=False),
        sa.Column("device_lat", sa.Float, nullable=False),
        sa.Column("device_lon", sa.Float, nullable=False),
        _point("device_lat", "device_lon"),
        sa.Column("device_distance_m", sa.Float, nullable=False),
        sa.Column("note", sa.Text),
        sa.Column("flags", JSONB, nullable=False, server_default="[]"),
        sa.Column("vision_verdict", sa.String(16)),
        sa.Column("vision_detail", sa.Text),
        _ts("created_at"),
    )
    op.create_index("ix_evidence_issue", "resolution_evidence", ["issue_id"])
    op.create_index("ix_evidence_dhash", "resolution_evidence", ["photo_dhash"])

    op.create_table(
        "issue_events",
        sa.Column("id", sa.BigInteger, sa.Identity(), primary_key=True),
        sa.Column(
            "issue_id",
            UUID(as_uuid=True),
            sa.ForeignKey("issues.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("actor_id", UUID(as_uuid=True), sa.ForeignKey("users.id")),
        sa.Column("actor_role", sa.String(16), nullable=False),
        sa.Column("action", sa.String(32), nullable=False),
        sa.Column("from_status", sa.String(24)),
        sa.Column("to_status", sa.String(24)),
        sa.Column("note", sa.Text),
        sa.Column("data", JSONB, nullable=False, server_default="{}"),
        _ts("created_at"),
    )
    op.create_index("ix_events_issue", "issue_events", ["issue_id", "id"])

    for table, column in [
        ("wards", "location"),
        ("wards", "boundary"),
        ("sensitive_sites", "location"),
        ("issues", "location"),
        ("reports", "location"),
    ]:
        op.execute(f"CREATE INDEX ix_{table}_{column}_gist ON {table} USING GIST ({column})")

    # The audit trail is append-only: block UPDATE and DELETE at the database level.
    op.execute(
        """
        CREATE FUNCTION issue_events_append_only() RETURNS trigger AS $$
        BEGIN RAISE EXCEPTION 'issue_events is append-only'; END; $$ LANGUAGE plpgsql;
        CREATE TRIGGER issue_events_no_update BEFORE UPDATE OR DELETE ON issue_events
        FOR EACH ROW WHEN (pg_trigger_depth() = 0) EXECUTE FUNCTION issue_events_append_only();
        """
    )


def downgrade() -> None:
    op.execute("DROP TRIGGER IF EXISTS issue_events_no_update ON issue_events")
    op.execute("DROP FUNCTION IF EXISTS issue_events_append_only()")
    for table in (
        "issue_events",
        "resolution_evidence",
        "reports",
        "issues",
        "sessions",
        "users",
        "sensitive_sites",
        "wards",
    ):
        op.drop_table(table)
