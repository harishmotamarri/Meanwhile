from __future__ import annotations

import re
from typing import Any

from app.safety import evaluate_safety

SENTIMENT_TERMS: dict[str, tuple[str, ...]] = {
    "positive": (
        "better",
        "calm",
        "confident",
        "encouraged",
        "excited",
        "grateful",
        "hope",
        "hopeful",
        "improve",
        "manageable",
        "relieved",
        "safe",
        "steady",
        "supported",
    ),
    "negative": (
        "afraid",
        "angry",
        "anxious",
        "anxiety",
        "exhausted",
        "frustrated",
        "hard",
        "hopeless",
        "lonely",
        "overwhelmed",
        "panic",
        "sad",
        "scared",
        "stressed",
        "stressful",
        "struggling",
        "worse",
        "worried",
    ),
}

EMOTION_TERMS: dict[str, tuple[str, ...]] = {
    "Stress or worry": ("anxious", "anxiety", "overwhelmed", "stressed", "stressful", "worried"),
    "Sadness or isolation": ("hopeless", "lonely", "sad"),
    "Anger or frustration": ("angry", "frustrated"),
    "Fear": ("afraid", "scared"),
    "Hope or relief": ("encouraged", "grateful", "hope", "hopeful", "relieved"),
    "Fatigue": ("exhausted",),
}

KEYWORD_GROUPS: dict[str, tuple[str, ...]] = {
    "Study": ("assignment", "class", "course", "deadline", "exam", "grade", "lecture", "study"),
    "Finance": ("afford", "bursary", "fee", "financial", "loan", "money", "scholarship", "tuition"),
    "Housing": ("accommodation", "dorm", "hostel", "housing", "noise", "room", "roommate"),
    "Wellbeing": ("counselling", "counseling", "help", "support", "therapy", "wellbeing"),
    "Sleep": ("insomnia", "sleep", "tired"),
    "Relationships": ("friend", "family", "relationship", "roommate"),
}

NEGATIONS = {
    "no",
    "not",
    "never",
    "don't",
    "dont",
    "can't",
    "cannot",
    "isnt",
    "isn't",
    "without",
}

_CLAUSE_SPLIT_RE = re.compile(r"[.!?,;:\n]+")
_TOKEN_RE = re.compile(r"[a-z']+")
_MOOD_SCORE = {"worse": -1, "same": 0, "better": 1}


def _matched_terms(text: str, terms: tuple[str, ...], ignore_negation: bool = True) -> list[str]:
    clauses = _CLAUSE_SPLIT_RE.split(text.lower())
    matched: list[str] = []
    for term in terms:
        term_tokens = term.lower().split()
        found = False
        for clause in clauses:
            tokens = _TOKEN_RE.findall(clause)
            for i in range(0, len(tokens) - len(term_tokens) + 1):
                if tokens[i : i + len(term_tokens)] != term_tokens:
                    continue
                context_start = max(0, i - 3)
                negated = ignore_negation and any(t in NEGATIONS for t in tokens[context_start:i])
                if not negated:
                    found = True
                    break
            if found:
                break
        if found:
            matched.append(term)
    return matched


def _behavior_trend(checkins: list[Any]) -> dict[str, Any]:
    recent = sorted(
        (c for c in checkins if not c.safety_flagged),
        key=lambda c: c.created_at,
    )[-3:]
    if len(recent) < 3:
        return {"label": "insufficient_history", "checkinsAnalyzed": len(recent)}
    first, middle, last = (_MOOD_SCORE.get(c.mood, 0) for c in recent)
    if first == middle == last:
        label = "steady"
    elif first <= middle <= last and first < last:
        label = "improving"
    elif first >= middle >= last and first > last:
        label = "more_difficult"
    else:
        label = "mixed"
    return {"label": label, "checkinsAnalyzed": len(recent)}


def analyze_student_text(
    text: str,
    checkins: list[Any],
    current_mood: str | None = None,
) -> dict[str, Any]:
    """Return deterministic, non-diagnostic keyword/sentiment/trend summary."""
    positive = _matched_terms(text, SENTIMENT_TERMS["positive"])
    negative = _matched_terms(text, SENTIMENT_TERMS["negative"])
    if positive and negative:
        sentiment_label = "mixed"
    elif positive:
        sentiment_label = "positive"
    elif negative:
        sentiment_label = "negative"
    else:
        sentiment_label = "neutral"

    emotions = [
        {"label": label, "evidence": evidence}
        for label, terms in EMOTION_TERMS.items()
        if (evidence := _matched_terms(text, terms))
    ]
    keywords = [
        {"category": category, "terms": matched}
        for category, terms in KEYWORD_GROUPS.items()
        if (matched := _matched_terms(text, terms, ignore_negation=False))
    ]

    phrase_matched = evaluate_safety(text).triggered
    if phrase_matched:
        support_status = {"category": "urgent_support", "basis": "fixed_phrase_check"}
    elif current_mood == "worse":
        support_status = {"category": "adviser_follow_up", "basis": "student_checkin"}
    elif current_mood:
        support_status = {"category": "checkin_recorded", "basis": "student_checkin"}
    else:
        support_status = {"category": "not_assessed", "basis": "no_explicit_signal"}

    return {
        "sentiment": {
            "label": sentiment_label,
            "evidence": [*positive, *negative],
        },
        "emotions": emotions,
        "crisis": {
            "phraseMatched": phrase_matched,
            "method": "fixed_phrase_check",
        },
        "keywords": keywords,
        "behaviorTrend": _behavior_trend(checkins),
        "supportStatus": support_status,
        "explanation": (
            "Fast, local keyword heuristics with matched terms shown as evidence. "
            "This is not a diagnosis or complete safety assessment."
        ),
    }
