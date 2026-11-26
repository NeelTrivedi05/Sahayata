"""Spam scoring for citizen reports and integrity checks for repair evidence.

Both are pure functions over signals the service layer gathers with SQL, so every
threshold is unit-tested and each decision carries machine-readable flag codes.
"""

from dataclasses import dataclass, field
from enum import StrEnum

# ---------------------------------------------------------------- citizen reports


class SpamFlag(StrEnum):
    RATE_HOURLY = "rate_hourly"
    RATE_DAILY = "rate_daily"
    NEW_ACCOUNT_BURST = "new_account_burst"
    EXIF_LOCATION_MISMATCH = "exif_location_mismatch"
    STALE_PHOTO = "stale_photo"
    IMAGE_REUSED = "image_reused"
    LOW_TRUST = "low_trust"


SPAM_WEIGHTS: dict[SpamFlag, int] = {
    SpamFlag.RATE_HOURLY: 35,
    SpamFlag.RATE_DAILY: 25,
    SpamFlag.NEW_ACCOUNT_BURST: 25,
    SpamFlag.EXIF_LOCATION_MISMATCH: 35,
    SpamFlag.STALE_PHOTO: 20,
    SpamFlag.IMAGE_REUSED: 50,
    SpamFlag.LOW_TRUST: 25,
}
HOLD_THRESHOLD = 60  # at or above: report is held for officer review, not counted

HOURLY_LIMIT = 5
DAILY_LIMIT = 20
EXIF_MISMATCH_M = 1000.0
STALE_PHOTO_DAYS = 7.0
LOW_TRUST = 20


@dataclass(frozen=True)
class ReportSignals:
    reports_last_hour: int  # by this user, before this one
    reports_last_day: int
    account_age_hours: float
    exif_distance_m: float | None  # photo GPS vs claimed location
    exif_age_days: float | None
    image_reused_elsewhere: bool  # same user, near-identical photo, different place
    trust_score: int  # 0-100, starts at 50


@dataclass(frozen=True)
class SpamAssessment:
    score: int
    flags: list[SpamFlag] = field(default_factory=list)

    @property
    def held(self) -> bool:
        return self.score >= HOLD_THRESHOLD


def assess_report(s: ReportSignals) -> SpamAssessment:
    flags: list[SpamFlag] = []
    if s.reports_last_hour >= HOURLY_LIMIT:
        flags.append(SpamFlag.RATE_HOURLY)
    if s.reports_last_day >= DAILY_LIMIT:
        flags.append(SpamFlag.RATE_DAILY)
    if s.account_age_hours < 24 and s.reports_last_hour >= 3:
        flags.append(SpamFlag.NEW_ACCOUNT_BURST)
    if s.exif_distance_m is not None and s.exif_distance_m > EXIF_MISMATCH_M:
        flags.append(SpamFlag.EXIF_LOCATION_MISMATCH)
    if s.exif_age_days is not None and s.exif_age_days > STALE_PHOTO_DAYS:
        flags.append(SpamFlag.STALE_PHOTO)
    if s.image_reused_elsewhere:
        flags.append(SpamFlag.IMAGE_REUSED)
    if s.trust_score < LOW_TRUST:
        flags.append(SpamFlag.LOW_TRUST)
    return SpamAssessment(min(100, sum(SPAM_WEIGHTS[f] for f in flags)), flags)


# ---------------------------------------------------------------- repair evidence


class EvidenceFlag(StrEnum):
    OUTSIDE_GEOFENCE = "outside_geofence"  # blocking
    SAME_AS_BEFORE = "same_as_before"  # blocking: after-photo is the before-photo
    REUSED_ELSEWHERE = "reused_elsewhere"  # blocking: photo already closed another issue
    EXIF_LOCATION_MISMATCH = "exif_location_mismatch"
    VISION_NOT_FIXED = "vision_not_fixed"
    VISION_UNAVAILABLE = "vision_unavailable"


BLOCKING: frozenset[EvidenceFlag] = frozenset(
    {EvidenceFlag.OUTSIDE_GEOFENCE, EvidenceFlag.SAME_AS_BEFORE, EvidenceFlag.REUSED_ELSEWHERE}
)
GEOFENCE_M = 100.0
SAME_IMAGE_MAX_HAMMING = 6


@dataclass(frozen=True)
class EvidenceSignals:
    device_distance_m: float  # engineer's live GPS vs issue location
    before_after_hamming: int | None  # closest before-photo vs after-photo
    reused_elsewhere: bool
    exif_distance_m: float | None
    vision_verdict: str | None  # "fixed" | "not_fixed" | "unclear" | None (model off)


@dataclass(frozen=True)
class EvidenceAssessment:
    flags: list[EvidenceFlag]

    @property
    def blocking(self) -> list[EvidenceFlag]:
        return [f for f in self.flags if f in BLOCKING]

    @property
    def clean(self) -> bool:
        """Clean evidence may auto-verify if no citizen disputes within the window."""
        return not any(f is not EvidenceFlag.VISION_UNAVAILABLE for f in self.flags)


def assess_evidence(s: EvidenceSignals) -> EvidenceAssessment:
    flags: list[EvidenceFlag] = []
    if s.device_distance_m > GEOFENCE_M:
        flags.append(EvidenceFlag.OUTSIDE_GEOFENCE)
    if s.before_after_hamming is not None and s.before_after_hamming <= SAME_IMAGE_MAX_HAMMING:
        flags.append(EvidenceFlag.SAME_AS_BEFORE)
    if s.reused_elsewhere:
        flags.append(EvidenceFlag.REUSED_ELSEWHERE)
    if s.exif_distance_m is not None and s.exif_distance_m > GEOFENCE_M * 3:
        flags.append(EvidenceFlag.EXIF_LOCATION_MISMATCH)
    if s.vision_verdict == "not_fixed":
        flags.append(EvidenceFlag.VISION_NOT_FIXED)
    elif s.vision_verdict is None:
        flags.append(EvidenceFlag.VISION_UNAVAILABLE)
    return EvidenceAssessment(flags)
