"""Priority score (0-100) for an issue, with a breakdown the UI can explain.

Inputs come from real data: category severity, number of distinct reports in the
cluster, PostGIS distance to the nearest school or hospital, and the issue's age
measured from its first report against the category SLA.
"""

import math
from dataclasses import asdict, dataclass

PROXIMITY_RADIUS_M = 500.0  # sites further than this add nothing


@dataclass(frozen=True)
class PriorityInputs:
    base_severity: int
    report_count: int
    age_hours: float
    sla_hours: int
    nearest_site_m: float | None = None
    nearest_site_kind: str | None = None  # "hospital" | "school" | other
    reopen_count: int = 0
    escalated: bool = False


@dataclass(frozen=True)
class PriorityBreakdown:
    severity: int
    crowd: int
    proximity: int
    age: int
    reopens: int
    escalation: int
    total: int
    overdue_hours: float

    def as_dict(self) -> dict[str, float]:
        return asdict(self)


def _crowd(report_count: int) -> int:
    # 1 report: 0, 2: 5, 4: 10, 8: 15, 16+: 20. Logarithmic so a brigade of
    # reports cannot outweigh an exposed wire next to a school.
    if report_count <= 1:
        return 0
    return min(20, round(5 * math.log2(report_count)))


def _proximity(distance_m: float | None, kind: str | None) -> int:
    if distance_m is None or distance_m >= PROXIMITY_RADIUS_M:
        return 0
    ceiling = {"hospital": 20, "school": 18}.get(kind or "", 12)
    return round(ceiling * (1 - max(distance_m, 0.0) / PROXIMITY_RADIUS_M))


def _age(age_hours: float, sla_hours: int) -> tuple[int, float]:
    sla = max(sla_hours, 1)
    age = max(age_hours, 0.0)
    if age <= sla:
        return round(10 * age / sla), 0.0
    overdue = age - sla
    return min(25, 10 + round(2 * overdue)), overdue


def compute_priority(i: PriorityInputs) -> PriorityBreakdown:
    severity = max(0, min(40, i.base_severity))
    crowd = _crowd(i.report_count)
    proximity = _proximity(i.nearest_site_m, i.nearest_site_kind)
    age, overdue = _age(i.age_hours, i.sla_hours)
    reopens = min(10, 5 * max(0, i.reopen_count))
    escalation = 5 if i.escalated else 0
    total = min(100, severity + crowd + proximity + age + reopens + escalation)
    return PriorityBreakdown(
        severity=severity,
        crowd=crowd,
        proximity=proximity,
        age=age,
        reopens=reopens,
        escalation=escalation,
        total=total,
        overdue_hours=round(overdue, 1),
    )
