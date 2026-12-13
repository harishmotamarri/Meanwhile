from __future__ import annotations

import httpx
from fastapi.testclient import TestClient

from app.config import Settings
from app.main import create_app


def _make_client(*, groq_chatbot_key: str = "") -> TestClient:
    cfg = Settings(
        app_env="test",
        timezone="Asia/Kolkata",
        jwt_secret="test-secret-key-with-at-least-32-bytes",
        jwt_expiry_minutes=60,
        mock_auth=True,
        demo_mode=False,
        demo_key="",
        timer_profile="demo",
        groq_mode="mock",
        groq_api_key="",
        groq_model="llama-3.3-70b-versatile",
        groq_timeout_seconds=8.0,
        sn_mode="mock",
        sn_instance_url="",
        sn_user="",
        sn_pass="",
        sn_poll_seconds=10,
        allowed_origins=["http://localhost:5173"],
        groq_chatbot_key=groq_chatbot_key,
    )
    return TestClient(create_app(cfg))


def _login_headers(client: TestClient, student_ref: str) -> dict[str, str]:
    response = client.post("/api/auth/mock-login", json={"student_ref": student_ref})
    assert response.status_code == 200
    return {"Authorization": f"Bearer {response.json()['access_token']}"}


def test_safety_response_does_not_call_groq_or_return_matched_text(monkeypatch) -> None:
    client = _make_client(groq_chatbot_key="chatbot-test-key")

    def fail_if_called(*args, **kwargs):
        raise AssertionError("Groq must not be called for a safety match")

    monkeypatch.setattr("app.main.httpx.AsyncClient", fail_if_called)
    response = client.post(
        "/api/chatbot",
        headers=_login_headers(client, "STU-AISHA"),
        json={"messages": [{"role": "user", "content": "I want to kill myself"}]},
    )

    assert response.status_code == 200
    body = response.json()
    assert body["safety_triggered"] is True
    assert "112" in body["reply"]
    assert "14416" in body["reply"]
    assert "kill myself" not in body["reply"]
    assert len(body["helplines"]) >= 3


def test_chatbot_uses_server_key_for_verified_non_minor_student(monkeypatch) -> None:
    client = _make_client(groq_chatbot_key="chatbot-test-key")
    captured: dict[str, object] = {}

    class FakeResponse:
        def raise_for_status(self) -> None:
            return None

        def json(self) -> dict[str, object]:
            return {"choices": [{"message": {"content": "That sounds like a lot to carry."}}]}

    class FakeAsyncClient:
        def __init__(self, **kwargs) -> None:
            captured["timeout"] = kwargs["timeout"]

        async def __aenter__(self):
            return self

        async def __aexit__(self, exc_type, exc, traceback) -> None:
            return None

        async def post(self, url, *, headers, json):
            captured["url"] = url
            captured["headers"] = headers
            captured["json"] = json
            return FakeResponse()

    monkeypatch.setattr("app.main.httpx.AsyncClient", FakeAsyncClient)
    response = client.post(
        "/api/chatbot",
        headers=_login_headers(client, "STU-AISHA"),
        json={"messages": [{"role": "user", "content": "I'm overwhelmed by exams."}]},
    )

    assert response.status_code == 200
    assert response.json() == {
        "reply": "That sounds like a lot to carry.",
        "safety_triggered": False,
        "source": "groq",
    }
    assert captured["headers"] == {"Authorization": "Bearer chatbot-test-key"}
    assert captured["url"] == "https://api.groq.com/openai/v1/chat/completions"
    assert "system" in [message["role"] for message in captured["json"]["messages"]]
    system_prompt = captured["json"]["messages"][0]["content"]
    assert "university students" in system_prompt


def test_chatbot_coaches_signed_in_adviser_on_how_to_assist(monkeypatch) -> None:
    client = _make_client(groq_chatbot_key="chatbot-test-key")
    captured: dict[str, object] = {}

    class FakeResponse:
        def raise_for_status(self) -> None:
            return None

        def json(self) -> dict[str, object]:
            return {
                "choices": [
                    {
                        "message": {
                            "content": "Review the approved share, then you decide waitlist approval."
                        }
                    }
                ]
            }

    class FakeAsyncClient:
        def __init__(self, **kwargs) -> None:
            captured["timeout"] = kwargs["timeout"]

        async def __aenter__(self):
            return self

        async def __aexit__(self, exc_type, exc, traceback) -> None:
            return None

        async def post(self, url, *, headers, json):
            captured["url"] = url
            captured["headers"] = headers
            captured["json"] = json
            return FakeResponse()

    monkeypatch.setattr("app.main.httpx.AsyncClient", FakeAsyncClient)
    response = client.post(
        "/api/chatbot",
        headers=_login_headers(client, "ADV-PRIYA"),
        json={
            "messages": [
                {
                    "role": "user",
                    "content": "I have doubts on how to assist a student after a worse check-in.",
                }
            ]
        },
    )

    assert response.status_code == 200
    assert response.json()["source"] == "groq"
    assert "waitlist approval" in response.json()["reply"]
    system_prompt = captured["json"]["messages"][0]["content"]
    assert "wellbeing advisers" in system_prompt
    assert "People decide every change" in system_prompt
    assert captured["headers"] == {"Authorization": "Bearer chatbot-test-key"}


def test_anonymous_and_minor_chat_uses_local_support_without_groq(monkeypatch) -> None:
    client = _make_client(groq_chatbot_key="chatbot-test-key")

    def fail_if_called(*args, **kwargs):
        raise AssertionError("Groq must not be called without a verified adult student")

    monkeypatch.setattr("app.main.httpx.AsyncClient", fail_if_called)
    payload = {"messages": [{"role": "user", "content": "I feel lonely today."}]}

    anonymous_response = client.post("/api/chatbot", json=payload)
    minor_response = client.post(
        "/api/chatbot",
        headers=_login_headers(client, "STU-KABIR"),
        json=payload,
    )

    assert anonymous_response.status_code == 200
    assert minor_response.status_code == 200
    assert anonymous_response.json()["source"] == "local"
    assert minor_response.json()["source"] == "local"
    assert "here with you" in minor_response.json()["reply"]


def test_groq_connection_failure_returns_an_explicit_local_reply(monkeypatch) -> None:
    client = _make_client(groq_chatbot_key="chatbot-test-key")

    class FailedAsyncClient:
        def __init__(self, **kwargs) -> None:
            return None

        async def __aenter__(self):
            return self

        async def __aexit__(self, exc_type, exc, traceback) -> None:
            return None

        async def post(self, url, *, headers, json):
            raise httpx.ConnectError("connection unavailable")

    monkeypatch.setattr("app.main.httpx.AsyncClient", FailedAsyncClient)
    response = client.post(
        "/api/chatbot",
        headers=_login_headers(client, "STU-AISHA"),
        json={"messages": [{"role": "user", "content": "I'm worried about tomorrow."}]},
    )

    assert response.status_code == 200
    assert response.json()["source"] == "local"
    assert "can't connect" in response.json()["reply"]
