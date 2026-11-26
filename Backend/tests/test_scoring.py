import io

from PIL import Image, ImageDraw

from app.domain.imaging import dhash, hamming, process_photo
from app.domain.priority import PriorityInputs, compute_priority
from app.domain.trust import (
    EvidenceFlag,
    EvidenceSignals,
    ReportSignals,
    SpamFlag,
    assess_evidence,
    assess_report,
)

# ------------------------------------------------------------------ priority


def _p(**kw: object) -> int:
    base: dict[str, object] = {
        "base_severity": 30,
        "report_count": 1,
        "age_hours": 0,
        "sla_hours": 72,
    }
    base.update(kw)
    return compute_priority(PriorityInputs(**base)).total  # type: ignore[arg-type]


def test_more_reports_raise_priority_but_saturate() -> None:
    assert _p(report_count=1) < _p(report_count=4) < _p(report_count=16)
    assert _p(report_count=16) == _p(report_count=500)


def test_hospital_nearby_beats_far() -> None:
    assert _p(nearest_site_m=20, nearest_site_kind="hospital") > _p(nearest_site_m=450)
    assert _p(nearest_site_m=600, nearest_site_kind="hospital") == _p()


def test_overdue_escalates() -> None:
    on_time = compute_priority(PriorityInputs(30, 1, age_hours=70, sla_hours=72))
    overdue = compute_priority(PriorityInputs(30, 1, age_hours=80, sla_hours=72))
    assert overdue.age > on_time.age
    assert overdue.overdue_hours == 8


def test_capped_at_100() -> None:
    assert (
        _p(
            base_severity=40,
            report_count=100,
            nearest_site_m=0,
            nearest_site_kind="hospital",
            age_hours=1000,
            reopen_count=5,
            escalated=True,
        )
        == 100
    )


# ------------------------------------------------------------------ imaging


def _photo(shift: int = 0, color: str = "gray") -> bytes:
    img = Image.new("RGB", (640, 480), color)
    d = ImageDraw.Draw(img)
    d.ellipse((150 + shift, 120, 450 + shift, 360), fill="black")
    buf = io.BytesIO()
    img.save(buf, "JPEG")
    return buf.getvalue()


def test_dhash_similar_vs_different() -> None:
    a = process_photo(_photo()).dhash
    a_recompressed = dhash(Image.open(io.BytesIO(process_photo(_photo()).jpeg)))
    b = process_photo(_photo(shift=120, color="white")).dhash
    assert hamming(a, a_recompressed) <= 4
    assert hamming(a, b) > 10


def test_process_photo_strips_exif_and_bounds_size() -> None:
    big = Image.new("RGB", (4000, 3000), "gray")
    buf = io.BytesIO()
    big.save(buf, "JPEG")
    out = process_photo(buf.getvalue())
    assert max(out.width, out.height) == 1600
    assert not Image.open(io.BytesIO(out.jpeg)).getexif()


def test_dhash_fits_signed_bigint() -> None:
    h = process_photo(_photo()).dhash
    assert -(2**63) <= h < 2**63


# ------------------------------------------------------------------ spam


def _signals(**kw: object) -> ReportSignals:
    base: dict[str, object] = {
        "reports_last_hour": 0,
        "reports_last_day": 0,
        "account_age_hours": 500,
        "exif_distance_m": None,
        "exif_age_days": None,
        "image_reused_elsewhere": False,
        "trust_score": 50,
    }
    base.update(kw)
    return ReportSignals(**base)  # type: ignore[arg-type]


def test_normal_report_not_held() -> None:
    assert not assess_report(_signals()).held


def test_reused_photo_and_wrong_place_is_held() -> None:
    a = assess_report(_signals(image_reused_elsewhere=True, exif_distance_m=5000))
    assert a.held
    assert set(a.flags) == {SpamFlag.IMAGE_REUSED, SpamFlag.EXIF_LOCATION_MISMATCH}


def test_burst_from_new_account_is_held() -> None:
    assert assess_report(_signals(reports_last_hour=6, account_age_hours=2)).held


# ------------------------------------------------------------------ evidence


def _evidence(**kw: object) -> EvidenceSignals:
    base: dict[str, object] = {
        "device_distance_m": 20,
        "before_after_hamming": 30,
        "reused_elsewhere": False,
        "exif_distance_m": None,
        "vision_verdict": "fixed",
    }
    base.update(kw)
    return EvidenceSignals(**base)  # type: ignore[arg-type]


def test_clean_evidence() -> None:
    a = assess_evidence(_evidence())
    assert a.clean and not a.blocking


def test_geofence_and_same_photo_block() -> None:
    a = assess_evidence(_evidence(device_distance_m=400, before_after_hamming=2))
    assert set(a.blocking) == {EvidenceFlag.OUTSIDE_GEOFENCE, EvidenceFlag.SAME_AS_BEFORE}


def test_vision_off_does_not_block_or_dirty() -> None:
    a = assess_evidence(_evidence(vision_verdict=None))
    assert a.clean and not a.blocking


def test_vision_not_fixed_needs_human() -> None:
    a = assess_evidence(_evidence(vision_verdict="not_fixed"))
    assert not a.clean and not a.blocking
