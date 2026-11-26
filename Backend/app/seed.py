"""Development seed: Mumbai's 24 wards, a few sensitive sites, demo accounts and demo
issues. Every demo issue is created through the real service functions, so seeding also
exercises intake, clustering, assignment, repair evidence and citizen confirmation.

    python -m app.seed            # wards, sites, accounts, demo issues (idempotent)

All people are fictional. Ward centres are approximate; import real ward boundaries
before launch. Demo account password: SEED_PASSWORD env var, else "sahayata-demo-2026".
"""

import asyncio
import os
import sys
from datetime import UTC, datetime
from pathlib import Path

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import BACKEND_DIR, get_settings
from app.core.db import SessionLocal, engine
from app.core.security import hash_password
from app.db.models import Issue, SensitiveSite, User, Ward
from app.domain.categories import Category
from app.domain.imaging import ProcessedPhoto, process_photo
from app.domain.lifecycle import Action, Role
from app.services import issues as svc

PHOTOS = BACKEND_DIR / "seed" / "photos"

# (code, name, approx. centre lat, lon)
WARDS = [
    ("A", "Colaba, Fort", 18.9220, 72.8320),
    ("B", "Sandhurst Road", 18.9560, 72.8360),
    ("C", "Marine Lines, Kalbadevi", 18.9480, 72.8270),
    ("D", "Grant Road, Malabar Hill", 18.9600, 72.8100),
    ("E", "Byculla", 18.9760, 72.8350),
    ("F/S", "Parel", 19.0000, 72.8420),
    ("F/N", "Matunga, Sion", 19.0270, 72.8560),
    ("G/S", "Worli, Lower Parel", 19.0100, 72.8200),
    ("G/N", "Dadar, Dharavi", 19.0300, 72.8430),
    ("H/E", "Bandra East, Santacruz East", 19.0650, 72.8520),
    ("H/W", "Bandra West, Khar West", 19.0600, 72.8310),
    ("K/E", "Andheri East", 19.1150, 72.8700),
    ("K/W", "Andheri West, Juhu", 19.1300, 72.8300),
    ("P/S", "Goregaon", 19.1650, 72.8480),
    ("P/N", "Malad", 19.1900, 72.8450),
    ("R/S", "Kandivali", 19.2050, 72.8500),
    ("R/C", "Borivali", 19.2300, 72.8560),
    ("R/N", "Dahisar", 19.2550, 72.8600),
    ("L", "Kurla", 19.0720, 72.8850),
    ("M/E", "Govandi, Mankhurd", 19.0550, 72.9250),
    ("M/W", "Chembur", 19.0500, 72.9000),
    ("N", "Ghatkopar", 19.0860, 72.9100),
    ("S", "Bhandup, Powai", 19.1450, 72.9350),
    ("T", "Mulund", 19.1720, 72.9560),
]

# Approximate positions for demo only; replace with `scripts/import_osm_sites.py`.
SITES = [
    ("Lilavati Hospital", "hospital", 19.0511, 72.8290),
    ("Holy Family Hospital", "hospital", 19.0556, 72.8306),
    ("St. Andrew's High School", "school", 19.0562, 72.8299),
    ("National College", "school", 19.0592, 72.8340),
    ("Bandra railway station", "transit", 19.0544, 72.8406),
]

STAFF = [
    ("admin@sahayata.dev", "Sahayata Admin", Role.ADMIN, None),
    ("officer.hw@sahayata.dev", "Meera Kulkarni", Role.OFFICER, "H/W"),
    ("engineer.hw@sahayata.dev", "Arjun Patil", Role.ENGINEER, "H/W"),
    ("engineer2.hw@sahayata.dev", "Sana Shaikh", Role.ENGINEER, "H/W"),
]
CITIZENS = [
    ("riya@sahayata.dev", "Riya Desai"),
    ("kabir@sahayata.dev", "Kabir Fernandes"),
    ("anaya@sahayata.dev", "Anaya Joshi"),
]


async def seed_places(db: AsyncSession) -> None:
    existing = set((await db.scalars(select(Ward.code))).all())
    db.add_all(Ward(code=c, name=n, lat=la, lon=lo) for c, n, la, lo in WARDS if c not in existing)
    if not await db.scalar(select(func.count()).select_from(SensitiveSite)):
        db.add_all(
            SensitiveSite(name=n, kind=k, lat=la, lon=lo, source="seed") for n, k, la, lo in SITES
        )
    await db.commit()


async def seed_people(db: AsyncSession, password: str) -> dict[str, User]:
    pw = hash_password(password)
    wards = {w.code: w for w in (await db.scalars(select(Ward))).all()}
    people: dict[str, User] = {}
    rows = [(e, n, r, w) for e, n, r, w in STAFF] + [
        (e, n, Role.CITIZEN, None) for e, n in CITIZENS
    ]
    for email, name, role, ward_code in rows:
        user = await db.scalar(select(User).where(User.email == email))
        if user is None:
            user = User(
                email=email,
                full_name=name,
                role=role,
                password_hash=pw,
                ward_id=wards[ward_code].id if ward_code else None,
                created_at=datetime(2026, 1, 1, tzinfo=UTC),
            )
            db.add(user)
        people[email] = user
    await db.commit()
    return people


def _photo(name: str) -> ProcessedPhoto:
    return process_photo((PHOTOS / name).read_bytes())


async def _report(
    db: AsyncSession,
    who: User,
    photo: str,
    cat: Category,
    lat: float,
    lon: float,
    title: str,
    address: str,
    desc: str,
) -> Issue:
    r = await svc.submit_report(
        db, who, svc.ReportInput(cat, lat, lon, desc, address, title, None, True), _photo(photo)
    )
    return r.issue


async def _resolve(db: AsyncSession, issue: Issue, eng: User, photo: str, note: str) -> Issue:
    issue = await svc.perform(db, issue, eng, Action.START, svc.ActionInput())
    return await svc.resolve(
        db, issue, eng, _photo(photo), svc.ResolveInput(issue.lat + 0.0001, issue.lon, note)
    )


async def seed_issues(db: AsyncSession, p: dict[str, User]) -> int:
    if await db.scalar(select(func.count()).select_from(Issue)):
        return 0
    riya, kabir, anaya = (p[e] for e, _ in CITIZENS)
    officer, eng, eng2 = (
        p["officer.hw@sahayata.dev"],
        p["engineer.hw@sahayata.dev"],
        p["engineer2.hw@sahayata.dev"],
    )

    def assign(e: User) -> svc.ActionInput:
        return svc.ActionInput(assignee_id=e.id)

    # 1. Pothole by a school, reported twice -> one issue with 2 reports, in progress.
    pothole = await _report(
        db,
        riya,
        "SEED-1-before.png",
        Category.POTHOLE,
        19.0558,
        72.8295,
        "Deep pothole in the left lane",
        "Hill Road, near St. Andrew's High School",
        "Two-wheelers are skidding here in the rain.",
    )
    second = await svc.submit_report(
        db,
        kabir,
        svc.ReportInput(
            Category.POTHOLE,
            19.05583,
            72.82955,
            "Still there this morning.",
            None,
            None,
            None,
            False,
        ),
        _photo("SEED-1-before.png"),
    )
    assert second.outcome is svc.Outcome.MERGED, second.outcome
    pothole = await svc.perform(db, pothole, officer, Action.ASSIGN, assign(eng))
    await svc.perform(db, pothole, eng, Action.START, svc.ActionInput())

    # 2. Garbage overflow, open.
    await _report(
        db,
        anaya,
        "SEED-4-before.png",
        Category.GARBAGE,
        19.0585,
        72.8315,
        "Garbage spilling across the footpath",
        "Linking Road corner, near National College",
        "Bins have not been cleared for three days.",
    )

    # 3. Hanging wire near a hospital, escalated by the officer.
    wire = await _report(
        db,
        kabir,
        "SEED-3-before.png",
        Category.ELECTRICAL_HAZARD,
        19.0514,
        72.8296,
        "Streetlight down with a hanging wire",
        "Lane beside Lilavati Hospital",
        "Wire is at head height next to the ambulance lane.",
    )
    await svc.escalate(db, wire, officer, "Hazard next to a hospital entrance.")

    # 4. Water leak, repaired, waiting for citizen confirmation.
    leak = await _report(
        db,
        riya,
        "SEED-2-before.png",
        Category.WATER_LEAK,
        19.0610,
        72.8350,
        "Burst pipe flooding the junction",
        "Turner Road junction",
        "Clean water running across the road since morning.",
    )
    leak = await svc.perform(db, leak, officer, Action.ASSIGN, assign(eng2))
    await _resolve(db, leak, eng2, "SEED-2-after.png", "Joint replaced and road patched.")

    # 5. Leak near the station: full loop, confirmed fixed by the citizen.
    station = await _report(
        db,
        anaya,
        "SEED-5-before.png",
        Category.WATER_LEAK,
        19.0544,
        72.8402,
        "Broken pipe outside the station",
        "Station Road, Bandra West",
        "Pedestrians are walking through water.",
    )
    station = await svc.perform(db, station, officer, Action.ASSIGN, assign(eng))
    station = await _resolve(db, station, eng, "SEED-5-after.png", "Pipe section replaced.")
    await svc.perform(db, station, anaya, Action.CONFIRM, svc.ActionInput(note="Looks good now."))
    return 5


async def main() -> None:
    settings = get_settings()
    if settings.is_production:
        sys.exit("Refusing to seed demo data in production.")
    password = os.environ.get("SEED_PASSWORD", "sahayata-demo-2026")
    async with SessionLocal() as db:
        await seed_places(db)
        people = await seed_people(db, password)
        created = await seed_issues(db, people)
    await engine.dispose()
    print(
        f"Seeded {len(WARDS)} wards, {len(SITES)} sites, {len(people)} accounts, "
        f"{created} demo issues. Media: {Path(settings.media_dir)}"
    )


if __name__ == "__main__":
    asyncio.run(main())
