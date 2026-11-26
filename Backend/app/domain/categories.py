"""Civic issue categories and the defaults each one carries."""

from dataclasses import dataclass
from enum import StrEnum


class Category(StrEnum):
    POTHOLE = "pothole"
    ROAD_DAMAGE = "road_damage"
    STREETLIGHT = "streetlight"
    GARBAGE = "garbage"
    WATER_LEAK = "water_leak"
    DRAINAGE = "drainage"
    ELECTRICAL_HAZARD = "electrical_hazard"
    OTHER = "other"


@dataclass(frozen=True)
class CategoryInfo:
    label: str
    department: str
    base_severity: int  # 0-40, feeds the priority score
    sla_hours: int  # target time from first report to resolution


CATEGORIES: dict[Category, CategoryInfo] = {
    Category.POTHOLE: CategoryInfo("Pothole", "Roads", 30, 72),
    Category.ROAD_DAMAGE: CategoryInfo("Road damage", "Roads", 26, 120),
    Category.STREETLIGHT: CategoryInfo("Streetlight not working", "Street Lighting", 20, 48),
    Category.GARBAGE: CategoryInfo("Garbage overflow", "Solid Waste Management", 22, 24),
    Category.WATER_LEAK: CategoryInfo("Water leakage", "Water Supply", 28, 24),
    Category.DRAINAGE: CategoryInfo("Blocked drain", "Storm Water Drains", 26, 48),
    Category.ELECTRICAL_HAZARD: CategoryInfo(
        "Exposed wire / electrical hazard", "Electrical", 40, 6
    ),
    Category.OTHER: CategoryInfo("Other civic issue", "Ward Office", 15, 120),
}
