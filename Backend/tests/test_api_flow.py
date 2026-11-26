"""End-to-end: intake, clustering, spam holds, the full lifecycle, evidence checks,
permissions, privacy and the audit trail, through the real HTTP API and PostGIS."""

import io
import random
from collections.abc import AsyncIterator

import pytest
from PIL import Image

from tests.conftest import TEST_DB

pytestmark = [
    pytest.mark.db,
    pytest.mark.skipif(not TEST_DB, reason="set TEST_DATABASE_URL to run integration tests"),
]

SCHOOL = (19.0562, 72.8299)
NEAR_SCHOOL = (19.0560, 72.8297)  # ~30 m away


def photo(seed: int) -> bytes:
    """Distinct random block pattern per seed, so dHashes differ strongly."""
    rnd = random.Random(seed)
    img = Image.new("L", (9, 8))
    img.putdata([rnd.randrange(256) for _ in range(72)])
    img = img.resize((720, 640), Image.Resampling.NEAREST).convert("RGB")
    buf = io.BytesIO()
    img.save(buf, "JPEG", quality=92)
    return buf.getvalue()


@pytest.fixture
async def client() -> AsyncIterator[object]:
    import httpx
    from alembic.config import Config
    from sqlalchemy import create_engine, text

    from alembic import command
    from app.core.config import get_settings
    from app.core.db import SessionLocal, engine
    from app.core.security import hash_password
    from app.db.models import SensitiveSite, User, Ward
    from app.domain.lifecycle import Role
    from app.main import app

    sync = create_engine(get_settings().sync_database_url)
    with sync.begin() as conn:
        conn.execute(text("DROP SCHEMA public CASCADE; CREATE SCHEMA public"))
    sync.dispose()
    command.upgrade(Config("alembic.ini"), "head")

    async with SessionLocal() as db:
        ward = Ward(code="H/W", name="Bandra West", lat=19.06, lon=72.831)
        db.add(ward)
        db.add(SensitiveSite(name="Test School", kind="school", lat=SCHOOL[0], lon=SCHOOL[1]))
        await db.flush()
        pw = hash_password("staff-password-1")
        db.add_all(
            [
                User(
                    email="officer@t.dev",
                    full_name="Officer One",
                    role=Role.OFFICER,
                    password_hash=pw,
                    ward_id=ward.id,
                ),
                User(
                    email="eng@t.dev",
                    full_name="Engineer One",
                    role=Role.ENGINEER,
                    password_hash=pw,
                    ward_id=ward.id,
                ),
            ]
        )
        await db.commit()

    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url="http://test") as c:
        yield c
    await engine.dispose()


async def _as(client: object, email: str, password: str = "staff-password-1") -> object:
    import httpx

    c: httpx.AsyncClient = client  # type: ignore[assignment]
    other = httpx.AsyncClient(transport=c._transport, base_url="http://test")  # noqa: SLF001
    r = await other.post("/api/auth/login", json={"email": email, "password": password})
    assert r.status_code == 200, r.text
    return other


async def _citizen(client: object, name: str) -> object:
    import httpx

    c: httpx.AsyncClient = client  # type: ignore[assignment]
    other = httpx.AsyncClient(transport=c._transport, base_url="http://test")  # noqa: SLF001
    r = await other.post(
        "/api/auth/register",
        json={"fullName": name, "email": f"{name.lower()}@t.dev", "password": "citizen-pass-1"},
    )
    assert r.status_code == 201, r.text
    return other


async def _report(c: object, seed: int, at: tuple[float, float], **extra: str) -> object:
    data = {"category": "pothole", "lat": str(at[0]), "lon": str(at[1]), **extra}
    return await c.post(  # type: ignore[attr-defined]
        "/api/reports", data=data, files={"photo": ("p.jpg", photo(seed), "image/jpeg")}
    )


async def _resolve(c: object, number: int, seed: int, at: tuple[float, float]) -> object:
    return await c.post(  # type: ignore[attr-defined]
        f"/api/issues/{number}/resolve",
        data={"deviceLat": str(at[0]), "deviceLon": str(at[1]), "note": "Patched"},
        files={"photo": ("a.jpg", photo(seed), "image/jpeg")},
    )


async def test_full_lifecycle(client: object) -> None:
    anon = client
    asha, ben, chen = (await _citizen(client, n) for n in ("Asha", "Ben", "Chen"))
    officer = await _as(client, "officer@t.dev")
    eng = await _as(client, "eng@t.dev")

    # Intake: new issue near a school is prioritised for proximity.
    r = await _report(asha, 1, NEAR_SCHOOL, title="Pothole by school gate")
    assert r.status_code == 201, r.text
    body = r.json()
    assert body["outcome"] == "created"
    issue = body["issue"]
    n = issue["number"]
    assert issue["ward"]["code"] == "H/W"
    assert issue["nearestSite"]["kind"] == "school"
    assert issue["priorityBreakdown"]["proximity"] > 0

    # Same photo, 3 m away, from another citizen: clustered automatically.
    r = await _report(ben, 1, (NEAR_SCHOOL[0] + 0.00003, NEAR_SCHOOL[1]))
    assert r.json()["outcome"] == "merged"
    assert r.json()["issue"]["reportCount"] == 2

    # Different photo at the same spot: citizen is asked to decide.
    r = await _report(chen, 99, NEAR_SCHOOL)
    assert r.status_code == 409
    assert r.json()["error"]["candidates"][0]["number"] == n

    # Public view hides reporter identities.
    pub = (await anon.get(f"/api/issues/{n}")).json()  # type: ignore[attr-defined]
    assert all(rep["reporterName"] is None for rep in pub["reports"])
    staff_view = (await officer.get(f"/api/issues/{n}")).json()  # type: ignore[attr-defined]
    assert {rep["reporterName"] for rep in staff_view["reports"]} == {"Asha", "Ben"}

    # Permissions: engineers cannot assign, citizens cannot start.
    eng_list = (await officer.get("/api/staff/engineers")).json()  # type: ignore[attr-defined]
    eng_id = eng_list[0]["id"]
    r = await eng.post(f"/api/issues/{n}/actions/assign", json={"assigneeId": eng_id})  # type: ignore[attr-defined]
    assert r.status_code == 403
    r = await officer.post(f"/api/issues/{n}/actions/assign", json={"assigneeId": eng_id})  # type: ignore[attr-defined]
    assert r.status_code == 200 and r.json()["status"] == "assigned"
    r = await asha.post(f"/api/issues/{n}/actions/start", json={})  # type: ignore[attr-defined]
    assert r.status_code == 403
    r = await eng.post(f"/api/issues/{n}/actions/start", json={})  # type: ignore[attr-defined]
    assert r.json()["status"] == "in_progress"

    # Evidence checks: off-site and reused-before photos are refused.
    r = await _resolve(eng, n, 2, (19.07, 72.85))
    assert r.status_code == 422 and "outside_geofence" in r.json()["error"]["flags"]
    r = await _resolve(eng, n, 1, NEAR_SCHOOL)
    assert r.status_code == 422 and "same_as_before" in r.json()["error"]["flags"]
    r = await _resolve(eng, n, 2, NEAR_SCHOOL)
    assert r.status_code == 200 and r.json()["status"] == "resolved", r.text

    # Only reporters verify; a dispute needs a reason and reopens.
    r = await chen.post(f"/api/issues/{n}/actions/confirm", json={})  # type: ignore[attr-defined]
    assert r.status_code == 403
    r = await asha.post(f"/api/issues/{n}/actions/dispute", json={})  # type: ignore[attr-defined]
    assert r.status_code == 422
    r = await asha.post(f"/api/issues/{n}/actions/dispute", json={"note": "Still a crater"})  # type: ignore[attr-defined]
    assert r.json()["status"] == "reopened" and r.json()["reopenCount"] == 1

    # Second repair, then confirmed.
    await eng.post(f"/api/issues/{n}/actions/start", json={})  # type: ignore[attr-defined]
    r = await _resolve(eng, n, 3, NEAR_SCHOOL)
    assert r.status_code == 200, r.text
    r = await ben.post(f"/api/issues/{n}/actions/confirm", json={})  # type: ignore[attr-defined]
    final = r.json()
    assert final["status"] == "verified"
    actions = [e["action"] for e in final["events"]]
    assert actions == [
        "reported",
        "report_added",
        "assign",
        "start",
        "resolve_refused",
        "resolve_refused",
        "resolve",
        "dispute",
        "start",
        "resolve",
        "confirm",
    ]

    # Reusing an after-photo to close a different issue is refused.
    other = (await _report(chen, 50, (19.0600, 72.8330))).json()["issue"]["number"]  # type: ignore[index]
    await officer.post(f"/api/issues/{other}/actions/assign", json={"assigneeId": eng_id})  # type: ignore[attr-defined]
    await eng.post(f"/api/issues/{other}/actions/start", json={})  # type: ignore[attr-defined]
    r = await _resolve(eng, other, 3, (19.0600, 72.8330))
    assert r.status_code == 422 and "reused_elsewhere" in r.json()["error"]["flags"]

    stats = (await anon.get("/api/stats")).json()  # type: ignore[attr-defined]
    assert stats["byStatus"]["verified"] == 1


async def test_spam_burst_is_held_and_hidden(client: object) -> None:
    spammer = await _citizen(client, "Spam")
    statuses = []
    for i in range(7):
        r = await _report(spammer, 200 + i, (19.0 + i * 0.01, 72.85), forceNew="true")
        statuses.append(r.json()["held"])
    assert statuses[:3] == [False, False, False]
    assert statuses[-1] is True

    public = (await client.get("/api/issues", params={"limit": 300})).json()  # type: ignore[attr-defined]
    officer = await _as(client, "officer@t.dev")
    review = (await officer.get("/api/review")).json()  # type: ignore[attr-defined]
    assert review and review[0]["flags"]
    held_numbers = {item["issue"]["number"] for item in review}
    assert not held_numbers & {i["number"] for i in public["items"]}


async def test_audit_log_is_append_only(client: object) -> None:
    from sqlalchemy import text
    from sqlalchemy.exc import DBAPIError

    from app.core.db import SessionLocal

    asha = await _citizen(client, "Audit")
    await _report(asha, 7, (19.05, 72.83))
    async with SessionLocal() as db:
        with pytest.raises(DBAPIError):
            await db.execute(text("UPDATE issue_events SET note = 'tampered'"))
