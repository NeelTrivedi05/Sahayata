"""Optional local vision model via Ollama (e.g. `qwen2.5vl:7b`, `gemma3:12b`).

The model only ever *suggests*: a category for a new report, or whether a repair photo
looks fixed. When it is not configured or not reachable the functions return None and
the app says so honestly. No confidence number is ever invented.
"""

import base64
import json
import logging
from dataclasses import dataclass

import httpx

from app.core.config import get_settings
from app.domain.categories import CATEGORIES, Category

log = logging.getLogger(__name__)


@dataclass(frozen=True)
class CategorySuggestion:
    category: Category
    title: str
    model: str


@dataclass(frozen=True)
class RepairVerdict:
    verdict: str  # fixed | not_fixed | unclear
    reason: str
    model: str


async def _ask(
    prompt: str, images: list[bytes], schema: dict[str, object]
) -> dict[str, object] | None:
    s = get_settings()
    if not s.ollama_model:
        return None
    payload = {
        "model": s.ollama_model,
        "stream": False,
        "format": schema,  # Ollama structured outputs: reply must match this JSON schema
        "options": {"temperature": 0},
        "messages": [
            {
                "role": "user",
                "content": prompt,
                "images": [base64.b64encode(i).decode() for i in images],
            }
        ],
    }
    try:
        async with httpx.AsyncClient(timeout=s.ollama_timeout_s) as client:
            r = await client.post(f"{s.ollama_url}/api/chat", json=payload)
            r.raise_for_status()
            content = r.json()["message"]["content"]
            parsed = json.loads(content)
    except (httpx.HTTPError, KeyError, ValueError) as exc:
        log.warning("vision model unavailable: %s", type(exc).__name__)
        return None
    return parsed if isinstance(parsed, dict) else None


_CATEGORY_SCHEMA: dict[str, object] = {
    "type": "object",
    "properties": {
        "category": {"type": "string", "enum": [c.value for c in Category]},
        "title": {"type": "string", "maxLength": 80},
        "is_civic_issue": {"type": "boolean"},
    },
    "required": ["category", "title", "is_civic_issue"],
}


async def suggest_category(photo: bytes) -> CategorySuggestion | None:
    options = "\n".join(f"- {c.value}: {info.label}" for c, info in CATEGORIES.items())
    prompt = (
        "You are classifying a citizen's photo of a public civic problem in an Indian city.\n"
        f"Pick the single best category:\n{options}\n"
        "Write a short factual title (max 8 words) describing what is visible, e.g. "
        "'Large pothole in left lane'. If the photo does not show a public civic problem "
        "(selfie, screenshot, indoor scene), set is_civic_issue to false and category to other."
    )
    out = await _ask(prompt, [photo], _CATEGORY_SCHEMA)
    if out is None:
        return None
    try:
        category = Category(str(out["category"]))
    except (KeyError, ValueError):
        return None
    if out.get("is_civic_issue") is False:
        category = Category.OTHER
    return CategorySuggestion(category, str(out.get("title", ""))[:80], get_settings().ollama_model)


_REPAIR_SCHEMA: dict[str, object] = {
    "type": "object",
    "properties": {
        "verdict": {"type": "string", "enum": ["fixed", "not_fixed", "unclear"]},
        "reason": {"type": "string", "maxLength": 200},
    },
    "required": ["verdict", "reason"],
}


async def judge_repair(before: bytes, after: bytes, category: Category) -> RepairVerdict | None:
    prompt = (
        f"Image 1 is a citizen's photo of a reported problem: {CATEGORIES[category].label}.\n"
        "Image 2 is the repair crew's photo after the work. Do they show the same place, and "
        "does image 2 show the problem fixed? Answer 'fixed', 'not_fixed', or 'unclear' if "
        "the photos are not comparable, with a one-sentence reason."
    )
    out = await _ask(prompt, [before, after], _REPAIR_SCHEMA)
    if out is None or out.get("verdict") not in {"fixed", "not_fixed", "unclear"}:
        return None
    return RepairVerdict(
        str(out["verdict"]), str(out.get("reason", ""))[:200], get_settings().ollama_model
    )
