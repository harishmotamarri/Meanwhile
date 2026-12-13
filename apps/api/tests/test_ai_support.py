from __future__ import annotations

from unittest.mock import patch

import httpx
from fastapi.testclient import TestClient

from app.ai_support import evaluate_pathway_recommendation
from app.config import Settings
from app.main import create_app


def _make_client() -> TestClient:
    cfg = Settings(
        app_env="test",
        timezone="Asia/Kolkata",
        jwt_secret="test-secret-key-with-at-least-32-bytes",
        jwt_expiry_minutes=60,
        mock_auth=True,
        demo_mode=True,
        demo_key="test-demo-key",
        timer_profile="demo",
        groq_mode="mock",
        groq_api_key="",
        groq_model="openai/gpt-oss-120b",
        groq_timeout_seconds=8.0,
        sn_mode="mock",
        sn_instance_url="",
        sn_user="",
        sn_pass="",
        sn_poll_seconds=10,
        allowed_origins=["http://localhost:5173"],
    )
    return TestClient(create_app(cfg))


def _login(client: TestClient, ref: str) -> str:
    res = client.post("/api/auth/mock-login", json={"student_ref": ref})
    assert res.status_code == 200
    return res.json()["access_token"]


def _headers(token: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {token}"}


def test_adviser_threshold_configuration_and_authorization() -> None:
    client = _make_client()
    aisha = _login(client, "STU-AISHA")
    adviser = _login(client, "ADV-MEERA-S")

    # 2. Unauthorized users cannot view or change threshold
    assert client.get("/api/adviser/ai-support/config", headers=_headers(aisha)).status_code == 403
    assert (
        client.put(
            "/api/adviser/ai-support/threshold",
            headers=_headers(aisha),
            json={"threshold": 60},
        ).status_code
        == 403
    )

    # 1. Adviser can configure threshold within 1..100 and invalid values are rejected
    bad = client.put(
        "/api/adviser/ai-support/threshold",
        headers=_headers(adviser),
        json={"threshold": 150},
    )
    assert bad.status_code == 422

    ok = client.put(
        "/api/adviser/ai-support/threshold",
        headers=_headers(adviser),
        json={"threshold": 70},
    )
    assert ok.status_code == 200
    body = ok.json()
    assert body["threshold"] == 70
    assert body["updated_by"] == "ADV-MEERA-S"
    assert len(body["history"]) == 1
    assert body["history"][0]["new_threshold"] == 70


def test_pathway_recommendations_threshold_boundaries_and_safe_defaults() -> None:
    # 3, 4, 5: Unit checks on boundary & invalid scores
    below = evaluate_pathway_recommendation(49, 50)
    assert below["recommended_pathway"] == "ai_support"
    assert below["ai_eligible"] is True

    equal = evaluate_pathway_recommendation(50, 50)
    assert equal["recommended_pathway"] == "human_adviser"
    assert equal["ai_eligible"] is True

    above = evaluate_pathway_recommendation(80, 50)
    assert above["recommended_pathway"] == "human_adviser"

    missing = evaluate_pathway_recommendation(None, 50)
    assert missing["recommended_pathway"] == "human_adviser"
    assert missing["ai_eligible"] is False

    invalid = evaluate_pathway_recommendation(0, 50)
    assert invalid["recommended_pathway"] == "human_adviser"
    assert invalid["ai_eligible"] is False


def test_student_pathway_choice_ai_chat_escalation_and_priority_preservation() -> None:
    client = _make_client()
    store = client.app.state.store
    aisha = _login(client, "STU-AISHA")
    rohan = _login(client, "STU-ROHAN")
    adviser = _login(client, "ADV-MEERA-S")

    # Raise threshold to 80 so a standard request gets ai_support recommended
    client.put(
        "/api/adviser/ai-support/threshold",
        headers=_headers(adviser),
        json={"threshold": 80},
    )

    # Aisha submits request -> recommended ai_support, NOT auto-enrolled in AI chat
    req_res = client.post(
        "/api/requests",
        headers=_headers(aisha),
        json={"raw_text": "I would like guidance planning my study schedule this semester."},
    )
    assert req_res.status_code == 200
    req_data = req_res.json()
    assert req_data["pathway_recommendation"]["recommended_pathway"] == "ai_support"
    assert len(store.ai_support_conversations) == 0  # 7. Never auto-enrolled

    # 6. Student can choose human support even when AI is recommended
    rohan_req = client.post(
        "/api/requests",
        headers=_headers(rohan),
        json={"raw_text": "I would like guidance planning my study schedule this semester."},
    ).json()
    human_choice = client.post(
        f"/api/requests/{rohan_req['request_id']}/pathway",
        headers=_headers(rohan),
        json={"pathway": "human_adviser"},
    )
    assert human_choice.status_code == 200
    assert human_choice.json()["selected_pathway"] == "human_adviser"
    assert len(store.ai_support_conversations) == 0

    # Snapshot global queue order before AI chat & escalation
    queue_before = client.get("/api/adviser/queue", headers=_headers(adviser)).json()["tasks"]
    order_before = [(t["task_id"], t["priority"], t["sla_due_at"]) for t in queue_before]

    # Aisha explicitly starts AI chat
    conv_res = client.post(
        "/api/ai-support/conversations",
        headers=_headers(aisha),
        json={"request_id": req_data["request_id"]},
    )
    assert conv_res.status_code == 200
    conv_id = conv_res.json()["conversation_id"]
    assert conv_res.json()["status"] == "active"

    # 9. Ownership check: Rohan cannot access or message Aisha's AI conversation
    assert (
        client.get(f"/api/ai-support/conversations/{conv_id}", headers=_headers(rohan)).status_code
        == 403
    )
    assert (
        client.post(
            f"/api/ai-support/conversations/{conv_id}/messages",
            headers=_headers(rohan),
            json={"content": "Hello"},
        ).status_code
        == 403
    )

    # 11. Privacy: adviser cannot inspect AI conversation until wellbeing share is approved
    assert (
        client.get(
            f"/api/adviser/ai-support/conversations/{conv_id}", headers=_headers(adviser)
        ).status_code
        == 403
    )

    # Send message in AI chat
    msg_res = client.post(
        f"/api/ai-support/conversations/{conv_id}/messages",
        headers=_headers(aisha),
        json={"content": "Can you help me break down my exam revision?", "client_message_id": "m1"},
    )
    assert msg_res.status_code == 200
    assert len(msg_res.json()["conversation"]["messages"]) >= 3

    # Duplicate message with same client_message_id is idempotent
    dup_msg = client.post(
        f"/api/ai-support/conversations/{conv_id}/messages",
        headers=_headers(aisha),
        json={"content": "Can you help me break down my exam revision?", "client_message_id": "m1"},
    )
    assert len(dup_msg.json()["conversation"]["messages"]) == len(
        msg_res.json()["conversation"]["messages"]
    )

    # 8 & 15. Escalate to human support -> connects to waitlist/slots without duplicate request
    req_count_before = len(store.requests)
    esc_res = client.post(
        f"/api/ai-support/conversations/{conv_id}/escalate",
        headers=_headers(aisha),
    )
    assert esc_res.status_code == 200
    assert esc_res.json()["escalated"] is True
    assert esc_res.json()["conversation"]["status"] == "escalated_human"
    assert len(store.requests) == req_count_before  # No duplicate request created

    # 12 & 13. Global priority queue ordering & SLA remain unchanged
    queue_after = client.get("/api/adviser/queue", headers=_headers(adviser)).json()["tasks"]
    order_after = [(t["task_id"], t["priority"], t["sla_due_at"]) for t in queue_after]
    assert order_after == order_before


def test_ai_crisis_detection_and_service_failure_fallback() -> None:
    client = _make_client()
    store = client.app.state.store
    aisha = _login(client, "STU-AISHA")
    rohan = _login(client, "STU-ROHAN")

    req = client.post(
        "/api/requests",
        headers=_headers(aisha),
        json={"raw_text": "I need help managing my coursework workload."},
    ).json()
    conv = client.post(
        "/api/ai-support/conversations",
        headers=_headers(aisha),
        json={"request_id": req["request_id"]},
    ).json()

    # 10. Crisis message inside AI chat triggers deterministic safety & helplines immediately
    crisis_msg = client.post(
        f"/api/ai-support/conversations/{conv['conversation_id']}/messages",
        headers=_headers(aisha),
        json={"content": "I want to end my life tonight."},
    )
    assert crisis_msg.status_code == 200
    assert crisis_msg.json()["safety_triggered"] is True
    assert len(crisis_msg.json()["urgent_helplines"]) >= 1
    assert crisis_msg.json()["conversation"]["status"] == "escalated_safety"

    # 14. AI service failure does not block human support
    req2 = client.post(
        "/api/requests",
        headers=_headers(rohan),
        json={"raw_text": "I need help managing my coursework workload."},
    ).json()
    conv2 = client.post(
        "/api/ai-support/conversations",
        headers=_headers(rohan),
        json={"request_id": req2["request_id"]},
    ).json()

    store.groq_mode = "live"
    store.groq_api_key = "dummy-key"
    with patch("httpx.AsyncClient.post", side_effect=httpx.TimeoutException("timeout")):
        fail_msg = client.post(
            f"/api/ai-support/conversations/{conv2['conversation_id']}/messages",
            headers=_headers(rohan),
            json={"content": "What should I do first?"},
        )
    assert fail_msg.status_code == 200
    assert fail_msg.json()["ai_unavailable"] is True
    # Escalation to human support still succeeds
    esc = client.post(
        f"/api/ai-support/conversations/{conv2['conversation_id']}/escalate",
        headers=_headers(rohan),
    )
    assert esc.status_code == 200
    assert esc.json()["escalated"] is True
