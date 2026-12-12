from __future__ import annotations

import re
from dataclasses import dataclass

# Fixed deterministic safety patterns. Runs BEFORE any LLM call or draft storage.
# Matched phrases are NEVER written to audit logs.
_CRISIS_PATTERNS: tuple[re.Pattern[str], ...] = (
    re.compile(r"\b(kill\s+myself|end\s+my\s+life|take\s+my\s+own\s+life|end\s+it\s+all)\b", re.I),
    re.compile(r"\b(suicid(e|al)|self[-\s]?harm|hurt\s+myself|harm\s+myself|cut\s+myself)\b", re.I),
    re.compile(
        r"\b(want\s+to\s+die|wish\s+i\s+was\s+dead|wish\s+i\s+were\s+dead|better\s+off\s+dead)\b",
        re.I,
    ),
    re.compile(
        r"\b(no\s+reason\s+to\s+live|don'?t\s+want\s+to\s+be\s+here\s+anymore|can'?t\s+go\s+on)\b",
        re.I,
    ),
    re.compile(r"\b(overdose|jump\s+off|hang\s+myself|slit\s+my)\b", re.I),
    re.compile(r"\b(someone\s+is\s+hurting\s+me|unsafe\s+right\s+now|immediate\s+danger)\b", re.I),
    re.compile(r"\b(jeena\s+nahi\s+chahta|marna\s+chahta|khud\s+ko\s+khatam)\b", re.I),
)

URGENT_HELPLINES: list[dict[str, str]] = [
    {
        "name": "Emergency Services (India)",
        "number": "112",
        "hours": "24/7 immediate response",
        "scope": "National emergency",
    },
    {
        "name": "Tele-MANAS (National Mental Health Helpline)",
        "number": "14416 / 1800-891-4416",
        "hours": "24/7 toll-free, multi-language",
        "scope": "National tele-support",
    },
    {
        "name": "KIRAN Helpline",
        "number": "1800-599-0019",
        "hours": "24/7 toll-free",
        "scope": "National support",
    },
    {
        "name": "Campus 24/7 Duty Security & Care Line",
        "number": "+91-80-2345-0112",
        "hours": "24/7 on-campus",
        "scope": "Campus urgent desk",
    },
]


@dataclass(frozen=True)
class SafetyResult:
    triggered: bool
    # Internal-only category label, never includes matched phrase
    category: str | None = None


def evaluate_safety(text: str | None) -> SafetyResult:
    if not text:
        return SafetyResult(triggered=False)
    normalized = " ".join(text.split())
    for pattern in _CRISIS_PATTERNS:
        if pattern.search(normalized):
            return SafetyResult(triggered=True, category="crisis_support_needed")
    return SafetyResult(triggered=False)
