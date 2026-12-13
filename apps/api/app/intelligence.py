from __future__ import annotations

import json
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
_SENTIMENT_LABELS = {"positive", "mixed", "neutral", "negative"}
_RISK_PRIORITIES = {
    "low": "standard",
    "medium": "standard",
    "high": "high",
    "critical": "critical_p1",
}


class GroqUnavailableError(RuntimeError):
    """Raised when a configured live Groq request cannot produce a response."""


def groq_http_failure(operation: str, status_code: int) -> str:
    if status_code in (401, 403):
        return f"Groq rejected the API key (HTTP {status_code})."
    if status_code == 404:
        return "Groq model or endpoint was not found (HTTP 404). Check GROQ_MODEL."
    if status_code == 429:
        return "Groq rate limit or usage quota was reached (HTTP 429)."
    return f"Groq {operation} failed with HTTP {status_code}."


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

    behavior_trend = _behavior_trend(checkins)
    if phrase_matched:
        risk_level = "critical"
        risk_basis = ["crisis_phrase_match"]
    elif current_mood == "worse" or behavior_trend["label"] == "more_difficult":
        risk_level = "high"
        risk_basis = ["worse_checkin_or_trend"]
    elif sentiment_label == "negative" or emotions:
        risk_level = "medium"
        risk_basis = ["difficult_language_indicators"]
    else:
        risk_level = "low"
        risk_basis = ["no_explicit_risk_signals"]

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
        "behaviorTrend": behavior_trend,
        "supportStatus": support_status,
        "riskAssessment": {
            "level": risk_level,
            "priority": _RISK_PRIORITIES[risk_level],
            "basis": risk_basis,
            "method": "local_rules",
        },
        "analysisProvider": "local_demo",
        "analysisWarning": None,
        "explanation": (
            "Local rules estimate language indicators and risk for demonstration. "
            "This is not a diagnosis or complete safety assessment."
        ),
    }


def _validated_terms(values: Any, source_text: str) -> list[str]:
    if not isinstance(values, list):
        return []
    normalized_text = source_text.casefold()
    return [
        value.strip()[:48]
        for value in values[:8]
        if isinstance(value, str) and value.strip() and value.strip().casefold() in normalized_text
    ]


def _parse_groq_analysis(
    payload: Any, source_text: str, local_result: dict[str, Any]
) -> dict[str, Any]:
    if not isinstance(payload, dict):
        raise ValueError("invalid_groq_analysis")

    sentiment = payload.get("sentiment")
    if not isinstance(sentiment, dict) or sentiment.get("label") not in _SENTIMENT_LABELS:
        raise ValueError("invalid_groq_sentiment")

    emotions_payload = payload.get("emotions", [])
    keywords_payload = payload.get("keywords", [])
    if not isinstance(emotions_payload, list) or not isinstance(keywords_payload, list):
        raise ValueError("invalid_groq_analysis_lists")

    emotions = []
    for item in emotions_payload[:5]:
        if not isinstance(item, dict):
            continue
        label = item.get("label")
        if label not in EMOTION_TERMS:
            continue
        evidence = _validated_terms(item.get("evidence"), source_text)
        if evidence:
            emotions.append({"label": label, "evidence": evidence})

    keywords = []
    for item in keywords_payload[: len(KEYWORD_GROUPS)]:
        if not isinstance(item, dict):
            continue
        category = item.get("category")
        if category not in KEYWORD_GROUPS:
            continue
        terms = _validated_terms(item.get("terms"), source_text)
        if terms:
            keywords.append({"category": category, "terms": terms})

    parsed = dict(local_result)
    parsed["sentiment"] = {
        "label": sentiment["label"],
        "evidence": _validated_terms(sentiment.get("evidence"), source_text),
    }
    parsed["emotions"] = emotions
    parsed["keywords"] = keywords
    parsed["analysisProvider"] = "groq"
    parsed["analysisWarning"] = None
    parsed["explanation"] = (
        "Ai summarizes language indicators; crisis screening and risk prioritization use "
        "separate local rules. This is not a diagnosis or complete safety assessment."
    )
    return parsed


async def analyze_student_text_with_groq(
    text: str,
    checkins: list[Any],
    *,
    groq_mode: str,
    groq_api_key: str,
    groq_model: str,
    timeout_seconds: float,
) -> dict[str, Any]:
    local_result = analyze_student_text(text, checkins)
    if local_result["crisis"]["phraseMatched"]:
        local_result["analysisProvider"] = "local_safety"
        return local_result

    if groq_mode != "live":
        local_result["analysisWarning"] = (
            "Groq is not enabled; local demonstration analysis is shown."
        )
        return local_result
    if not groq_api_key:
        raise GroqUnavailableError("Groq analysis is enabled but no API key is configured.")

    import httpx

    system_prompt = (
        "Analyze a student support intake using non-clinical language indicators only. "
        "The input may contain an initial student message followed by clarification Q&A. "
        "Distinguish the initial message from follow-up answers, preserve the student's own words, "
        "treat skipped questions neutrally, and never invent context. "
        "Never diagnose, assign risk, infer crisis, or recommend actions. Local rules handle "
        "crisis screening, risk, and check-in trends. Use only evidence words found verbatim in "
        "the message. Return strict JSON with sentiment {label, evidence}, emotions "
        "[{label, evidence}], and keywords [{category, terms}]. Sentiment label must be positive, "
        "mixed, neutral, or negative. Emotion labels must be Stress or worry, Sadness or isolation, "
        "Anger or frustration, Fear, Hope or relief, or Fatigue. Keyword categories must be Study, "
        "Finance, Housing, Wellbeing, Sleep, or Relationships."
    )
    try:
        async with httpx.AsyncClient(timeout=timeout_seconds) as client:
            response = await client.post(
                "https://api.groq.com/openai/v1/chat/completions",
                headers={"Authorization": f"Bearer {groq_api_key}"},
                json={
                    "model": groq_model,
                    "temperature": 0.1,
                    "response_format": {"type": "json_object"},
                    "messages": [
                        {"role": "system", "content": system_prompt},
                        {"role": "user", "content": text},
                    ],
                },
            )
            response.raise_for_status()
            content = response.json()["choices"][0]["message"]["content"]
            return _parse_groq_analysis(json.loads(content), text, local_result)
    except httpx.HTTPStatusError as exc:
        raise GroqUnavailableError(groq_http_failure("analysis", exc.response.status_code)) from exc
    except httpx.TimeoutException as exc:
        raise GroqUnavailableError("Groq analysis timed out.") from exc
    except httpx.HTTPError as exc:
        raise GroqUnavailableError("Groq analysis could not connect.") from exc
    except (
        json.JSONDecodeError,
        KeyError,
        IndexError,
        TypeError,
        ValueError,
    ) as exc:
        raise GroqUnavailableError("Groq analysis could not be completed.") from exc
