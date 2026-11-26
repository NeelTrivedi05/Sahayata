"""
PostgreSQL + PostGIS Repository for Sahayata FastAPI Backend.
Activated automatically when DATABASE_URL is set and asyncpg is installed.
"""

import os
import json
from pathlib import Path
from typing import Any, Dict, List, Optional

try:
    import asyncpg
except ImportError:
    asyncpg = None  # type: ignore

_pool = None
SCHEMA_PATH = Path(__file__).resolve().parent / "schema.sql"


def is_postgres_enabled() -> bool:
    return bool(os.getenv("DATABASE_URL")) and asyncpg is not None


async def get_pool():
    global _pool
    if _pool is None and is_postgres_enabled():
        _pool = await asyncpg.create_pool(
            dsn=os.getenv("DATABASE_URL"),
            min_size=2,
            max_size=20,
            command_timeout=10,
        )
    return _pool


async def close_pool():
    global _pool
    if _pool is not None:
        await _pool.close()
        _pool = None


def _row_to_report(row) -> Optional[Dict[str, Any]]:
    if row is None:
        return None
    resolution = row["resolution"]
    if isinstance(resolution, str):
        resolution = json.loads(resolution)
    verifications = row["verifications"]
    if isinstance(verifications, str):
        verifications = json.loads(verifications)

    obj: Dict[str, Any] = {
        "id": row["id"],
        "source": row["source"],
        "title": row["title"],
        "category": row["category"],
        "categoryLabel": row["category_label"],
        "coords": [float(row["lat"]), float(row["lng"])],
        "address": row["address"],
        "status": row["status"],
        "statusStep": row["status_step"],
        "slaHours": row["sla_hours"],
        "elapsedHours": row["elapsed_hours"],
        "duplicateCount": row["duplicate_count"],
        "impactRadiusMeters": row["impact_radius_meters"],
        "criticalZone": row["critical_zone"],
        "trafficDensity": row["traffic_density"],
        "baseSeverity": row["base_severity"],
        "clarificationAnswer": row["clarification_answer"],
        "reportedBy": row["reported_by"],
        "reportedAt": row["reported_at"],
        "beforeImage": row["before_image"],
        "afterImage": row["after_image"],
        "phash": row["phash"],
        "mlaEscalated": row["mla_escalated"],
        "resolution": resolution or {},
        "verifications": verifications or {"verifiedCount": 0, "reopenedCount": 0},
    }
    if row["mla_escalated_at"] is not None:
        obj["mlaEscalatedAt"] = row["mla_escalated_at"].isoformat()
    if "distance_meters" in row and row["distance_meters"] is not None:
        obj["distanceMeters"] = int(row["distance_meters"])
    return obj


async def init_postgres_schema_and_seed(seed_reports: List[Dict[str, Any]]):
    db = await get_pool()
    if db is None:
        return False

    schema_sql = SCHEMA_PATH.read_text(encoding="utf-8")
    async with db.acquire() as conn:
        await conn.execute(schema_sql)
        count = await conn.fetchval("SELECT COUNT(*) FROM reports")
        if count == 0:
            for r in seed_reports:
                await insert_report_pg(r)
    return True


async def list_reports_pg() -> List[Dict[str, Any]]:
    db = await get_pool()
    async with db.acquire() as conn:
        rows = await conn.fetch("SELECT * FROM reports ORDER BY created_at DESC")
        return [_row_to_report(r) for r in rows]


async def find_duplicate_report_pg(
    lat: float, lng: float, category: str, max_radius_meters: int = 50
) -> Optional[Dict[str, Any]]:
    """PostGIS GIST-indexed spatial duplicate check within max_radius_meters."""
    db = await get_pool()
    async with db.acquire() as conn:
        row = await conn.fetchrow(
            """
            SELECT *,
                   ROUND(ST_Distance(location, ST_SetSRID(ST_MakePoint($2, $1), 4326)::geography))::int AS distance_meters
            FROM reports
            WHERE status <> 'verified'
              AND category = $3
              AND ST_DWithin(location, ST_SetSRID(ST_MakePoint($2, $1), 4326)::geography, $4)
            ORDER BY distance_meters ASC
            LIMIT 1
            """,
            lat,
            lng,
            category,
            max_radius_meters,
        )
        return _row_to_report(row)


async def insert_report_pg(r: Dict[str, Any]) -> Dict[str, Any]:
    db = await get_pool()
    lat, lng = float(r["coords"][0]), float(r["coords"][1])
    async with db.acquire() as conn:
        row = await conn.fetchrow(
            """
            INSERT INTO reports (
                id, source, title, category, category_label, lat, lng, location, address,
                status, status_step, sla_hours, elapsed_hours, duplicate_count, impact_radius_meters,
                critical_zone, traffic_density, base_severity, clarification_answer,
                reported_by, reported_at, before_image, after_image, phash, resolution, verifications
            ) VALUES (
                $1, $2, $3, $4, $5, $6, $7, ST_SetSRID(ST_MakePoint($7, $6), 4326)::geography, $8,
                $9, $10, $11, $12, $13, $14,
                $15, $16, $17, $18,
                $19, $20, $21, $22, $23, $24::jsonb, $25::jsonb
            ) RETURNING *
            """,
            r["id"],
            r.get("source", "SAHAYATA_LIVE"),
            r["title"],
            r["category"],
            r.get("categoryLabel", r["category"]),
            lat,
            lng,
            r.get("address", "Ward 142"),
            r.get("status", "reported"),
            r.get("statusStep", 1),
            r.get("slaHours", 24),
            r.get("elapsedHours", 1),
            r.get("duplicateCount", 1),
            r.get("impactRadiusMeters", 100),
            r.get("criticalZone", "Ward Corridor"),
            r.get("trafficDensity", "Medium"),
            r.get("baseSeverity", 25),
            r.get("clarificationAnswer", "None"),
            r.get("reportedBy", "You (Citizen)"),
            r.get("reportedAt", "Just now"),
            r.get("beforeImage"),
            r.get("afterImage"),
            r.get("phash"),
            json.dumps(r.get("resolution", {})),
            json.dumps(r.get("verifications", {"verifiedCount": 0, "reopenedCount": 0})),
        )
        return _row_to_report(row)  # type: ignore


async def get_report_by_id_pg(report_id: str) -> Optional[Dict[str, Any]]:
    db = await get_pool()
    async with db.acquire() as conn:
        row = await conn.fetchrow("SELECT * FROM reports WHERE id = $1", report_id)
        return _row_to_report(row)


async def endorse_report_pg(report_id: str) -> Optional[Dict[str, Any]]:
    db = await get_pool()
    async with db.acquire() as conn:
        row = await conn.fetchrow(
            """
            UPDATE reports
            SET duplicate_count = duplicate_count + 1, updated_at = NOW()
            WHERE id = $1
            RETURNING *
            """,
            report_id,
        )
        return _row_to_report(row)


async def notify_ward_pg(report_id: str) -> Optional[Dict[str, Any]]:
    db = await get_pool()
    async with db.acquire() as conn:
        row = await conn.fetchrow(
            """
            UPDATE reports
            SET mla_escalated = TRUE, mla_escalated_at = NOW(), updated_at = NOW()
            WHERE id = $1
            RETURNING *
            """,
            report_id,
        )
        return _row_to_report(row)


async def update_report_progress_pg(
    report_id: str,
    status: str,
    status_step: int,
    after_image: Optional[str],
    resolution: Dict[str, Any],
) -> Optional[Dict[str, Any]]:
    db = await get_pool()
    async with db.acquire() as conn:
        row = await conn.fetchrow(
            """
            UPDATE reports
            SET status = $2,
                status_step = $3,
                after_image = COALESCE($4, after_image),
                resolution = $5::jsonb,
                updated_at = NOW()
            WHERE id = $1
            RETURNING *
            """,
            report_id,
            status,
            status_step,
            after_image,
            json.dumps(resolution),
        )
        return _row_to_report(row)


async def verify_report_pg(
    report_id: str,
    status: str,
    status_step: int,
    resolution: Dict[str, Any],
    verifications: Dict[str, Any],
) -> Optional[Dict[str, Any]]:
    db = await get_pool()
    async with db.acquire() as conn:
        row = await conn.fetchrow(
            """
            UPDATE reports
            SET status = $2,
                status_step = $3,
                resolution = $4::jsonb,
                verifications = $5::jsonb,
                updated_at = NOW()
            WHERE id = $1
            RETURNING *
            """,
            report_id,
            status,
            status_step,
            json.dumps(resolution),
            json.dumps(verifications),
        )
        return _row_to_report(row)
