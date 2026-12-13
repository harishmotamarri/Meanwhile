from __future__ import annotations

import os
from unittest.mock import patch

from app.config import load_settings


def test_groq_defaults_to_live_when_api_key_is_configured() -> None:
    with patch.dict(
        os.environ,
        {"GROQ_API_KEY": "test-key", "GROQ_CHATBOT": "chatbot-test-key"},
        clear=True,
    ):
        settings = load_settings()

    assert settings.groq_mode == "live"
    assert settings.groq_api_key == "test-key"
    assert settings.groq_chatbot_key == "chatbot-test-key"
    assert settings.groq_model == "openai/gpt-oss-120b"


def test_explicit_groq_mode_overrides_key_based_default() -> None:
    with patch.dict(
        os.environ,
        {"GROQ_API_KEY": "test-key", "GROQ_MODE": "mock"},
        clear=True,
    ):
        settings = load_settings()

    assert settings.groq_mode == "mock"


def test_groq_defaults_to_mock_when_no_api_key_is_configured() -> None:
    with patch.dict(os.environ, {}, clear=True):
        settings = load_settings()

    assert settings.groq_mode == "mock"
    assert settings.groq_api_key == ""
