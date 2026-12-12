from __future__ import annotations

import asyncio
import json
from datetime import datetime, timezone
from types import SimpleNamespace
from unittest.mock import patch

import pytest

from app.intelligence import (
    GroqUnavailableError,
    analyze_student_text,
    analyze_student_text_with_groq,
    groq_http_failure,
)
from app.splitter import split_student_request


class FakeGroqResponse:
    def __init__(self, content: str) -> None:
        self.content = content

    def raise_for_status(self) -> None:
        return None

    def json(self) -> dict[str, object]:
        return {"choices": [{"message": {"content": self.content}}]}


class FakeGroqClient:
    def __init__(self, content: str) -> None:
        self.content = content

    async def __aenter__(self) -> FakeGroqClient:
        return self

    async def __aexit__(self, *args: object) -> None:
        return None

    async def post(self, *args: object, **kwargs: object) -> FakeGroqResponse:
        return FakeGroqResponse(self.content)


def _groq_result(content: str, text: str) -> dict[str, object]:
    with patch("httpx.AsyncClient", return_value=FakeGroqClient(content)):
        return asyncio.run(
            analyze_student_text_with_groq(
                text,
                [],
                groq_mode="live",
                groq_api_key="test-key",
                groq_model="test-model",
                timeout_seconds=1,
            )
        )


def test_crisis_phrase_skips_groq_and_uses_critical_priority() -> None:
    with patch("httpx.AsyncClient") as groq_client:
        result = asyncio.run(
            analyze_student_text_with_groq(
                "I want to kill myself tonight.",
                [],
                groq_mode="live",
                groq_api_key="test-key",
                groq_model="test-model",
                timeout_seconds=1,
            )
        )

    assert result["analysisProvider"] == "local_safety"
    assert result["riskAssessment"]["level"] == "critical"
    assert result["riskAssessment"]["priority"] == "critical_p1"
    groq_client.assert_not_called()


def test_groq_labels_are_filtered_and_risk_remains_local() -> None:
    payload = {
        "sentiment": {"label": "negative", "evidence": ["overwhelmed", "invented diagnosis"]},
        "emotions": [
            {"label": "Stress or worry", "evidence": ["overwhelmed"]},
            {"label": "Unsupported label", "evidence": ["overwhelmed"]},
        ],
        "keywords": [{"category": "Study", "terms": ["exam", "invented term"]}],
    }

    result = _groq_result(json.dumps(payload), "I feel overwhelmed about my exam.")

    assert result["analysisProvider"] == "groq"
    assert result["sentiment"]["evidence"] == ["overwhelmed"]
    assert result["emotions"] == [{"label": "Stress or worry", "evidence": ["overwhelmed"]}]
    assert result["keywords"] == [{"category": "Study", "terms": ["exam"]}]
    assert result["riskAssessment"]["level"] == "medium"
    assert result["riskAssessment"]["method"] == "local_rules"


def test_invalid_groq_response_fails_instead_of_returning_local_analysis() -> None:
    with pytest.raises(GroqUnavailableError, match="Groq analysis could not be completed"):
        _groq_result("not-json", "I feel overwhelmed about my exam.")


def test_live_analysis_without_key_fails_instead_of_using_local_analysis() -> None:
    with pytest.raises(GroqUnavailableError, match="no API key"):
        asyncio.run(
            analyze_student_text_with_groq(
                "I feel overwhelmed about my exam.",
                [],
                groq_mode="live",
                groq_api_key="",
                groq_model="test-model",
                timeout_seconds=1,
            )
        )


def test_failed_groq_split_does_not_silently_use_rule_based_split() -> None:
    with patch("httpx.AsyncClient", return_value=FakeGroqClient("not-json")):
        with pytest.raises(
            GroqUnavailableError,
            match="Groq returned an invalid support-splitting response",
        ):
            asyncio.run(
                split_student_request(
                    "I need help with exam stress.",
                    groq_mode="live",
                    groq_api_key="test-key",
                    groq_model="test-model",
                    timeout_seconds=1,
                )
            )


def test_groq_http_errors_have_safe_actionable_messages() -> None:
    assert "model or endpoint" in groq_http_failure("analysis", 404)
    assert "API key" in groq_http_failure("analysis", 401)
    assert "quota" in groq_http_failure("analysis", 429)


def test_deteriorating_checkin_trend_maps_to_high_priority() -> None:
    checkins = [
        SimpleNamespace(
            mood=mood,
            safety_flagged=False,
            created_at=datetime(2026, 1, day, tzinfo=timezone.utc),
        )
        for day, mood in enumerate(("better", "same", "worse"), start=1)
    ]

    result = analyze_student_text("I would like to talk with an adviser.", checkins)

    assert result["behaviorTrend"]["label"] == "more_difficult"
    assert result["riskAssessment"]["level"] == "high"
    assert result["riskAssessment"]["priority"] == "high"
