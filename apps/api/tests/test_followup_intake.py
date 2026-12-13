from __future__ import annotations

from unittest.mock import AsyncMock, patch

import httpx
import pytest
from fastapi.testclient import TestClient

from app.config import Settings
from app.followup import (
    MAX_FOLLOWUP_QUESTIONS,
    build_complete_intake_context,
    generate_followup_questions,
    validate_followup_payload,
)
from app.main import create_app
from app.splitter import contains_health_terms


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


def test_clear_initial_message_needs_no_followup_and_vague_needs_clarification() -> None:
    client = _make_client()
    aisha = _login(client, "STU-AISHA")

    # 1. Clear detailed message -> needs_follow_up is False
    clear_res = client.post(
        "/api/intake/clarify/start",
        headers=_headers(aisha),
        json={
            "raw_text": (
                "I have been struggling with my upcoming module exams for the past three weeks "
                "and would like to speak with an adviser about academic guidance and a counselling session."
            )
        },
    )
    assert clear_res.status_code == 200
    assert clear_res.json()["needs_follow_up"] is False
    assert clear_res.json()["completion_status"] == "ready_for_intake"

    # 2. Vague academic message -> context-specific follow-up questions generated
    vague_res = client.post(
        "/api/intake/clarify/start",
        headers=_headers(aisha),
        json={"raw_text": "I am having difficulties with my academics right now."},
    )
    assert vague_res.status_code == 200
    vague_body = vague_res.json()
    assert vague_body["needs_follow_up"] is True
    assert 1 <= len(vague_body["questions"]) <= 3
    assert any("academic" in q["question"].lower() for q in vague_body["questions"])

    # 3. Context-specific finance message -> finance questions
    fin_res = client.post(
        "/api/intake/clarify/start",
        headers=_headers(aisha),
        json={"raw_text": "I am worried about my tuition fees and rent this month."},
    )
    assert fin_res.status_code == 200
    assert any("financial" in q["question"].lower() for q in fin_res.json()["questions"])


def test_deduplication_max_five_limit_skip_edit_and_complete_context_to_llm() -> None:
    # 4 & 5. Deduplication + max 5 limit
    qa_history = [
        {"question_id": f"q{i}", "question": f"Question {i}?", "answer": "ans", "skipped": False}
        for i in range(1, 5)
    ]
    validated = validate_followup_payload(
        {
            "needs_follow_up": True,
            "reason": "Need more info",
            "questions": [
                {"id": "x1", "question": "Question 1?", "type": "short_text", "options": []},
                {"id": "x2", "question": "Question 5?", "type": "short_text", "options": []},
                {"id": "x3", "question": "Question 6?", "type": "short_text", "options": []},
            ],
            "completion_status": "awaiting_clarification",
        },
        qa_history=qa_history,
    )
    assert len(validated.questions) == 1
    assert validated.questions[0].question == "Question 5?"

    qa_full = [*qa_history, {"question_id": "q5", "question": "Question 5?", "answer": "ok"}]
    at_limit = validate_followup_payload(
        {
            "needs_follow_up": True,
            "reason": "More",
            "questions": [{"id": "x4", "question": "Question 6?", "type": "short_text"}],
            "completion_status": "awaiting_clarification",
        },
        qa_history=qa_full,
    )
    assert at_limit.needs_follow_up is False
    assert len(at_limit.questions) == 0
    assert MAX_FOLLOWUP_QUESTIONS == 5

    # 6, 7, 8, 9, 15, 16: Skip, edit, complete context to LLM, classification, sanitization, idempotency
    client = _make_client()
    aisha = _login(client, "STU-AISHA")
    rohan = _login(client, "STU-ROHAN")
    adviser = _login(client, "ADV-MEERA-S")

    start = client.post(
        "/api/intake/clarify/start",
        headers=_headers(aisha),
        json={"raw_text": "I am having difficulties with my academics."},
    ).json()
    session_id = start["session_id"]
    q_list = start["questions"]

    # Unauthorized student cannot access Aisha's clarification session
    assert (
        client.get(f"/api/intake/clarify/{session_id}", headers=_headers(rohan)).status_code == 403
    )

    # Answer Q1, skip Q2, edit Q1 before finishing
    step1 = client.post(
        f"/api/intake/clarify/{session_id}/step",
        headers=_headers(aisha),
        json={
            "answers": [
                {
                    "question_id": q_list[0]["id"],
                    "question": q_list[0]["question"],
                    "answer": "Understanding subjects",
                    "skipped": False,
                },
                {
                    "question_id": q_list[1]["id"],
                    "question": q_list[1]["question"],
                    "answer": None,
                    "skipped": True,
                },
            ],
            "finish_early": False,
        },
    )
    assert step1.status_code == 200

    # Edit Q1 answer and finish early
    edited = client.post(
        f"/api/intake/clarify/{session_id}/step",
        headers=_headers(aisha),
        json={
            "answers": [
                {
                    "question_id": q_list[0]["id"],
                    "question": q_list[0]["question"],
                    "answer": "Exam preparation and anxiety about coursework",
                    "skipped": False,
                }
            ],
            "finish_early": True,
        },
    )
    assert edited.status_code == 200
    assert edited.json()["answers"][0]["answer"] == "Exam preparation and anxiety about coursework"

    captured_contexts: list[str] = []
    from app.splitter import rule_based_split

    async def fake_split(text: str, **_kwargs):
        captured_contexts.append(text)
        return rule_based_split(text)

    with patch("app.store.split_student_request", side_effect=fake_split):
        req_res = client.post(
            "/api/requests",
            headers=_headers(aisha),
            json={
                "raw_text": "I am having difficulties with my academics.",
                "clarification_session_id": session_id,
                "client_submission_id": "sub-unique-1",
            },
        )
    assert req_res.status_code == 200
    req_data = req_res.json()
    assert len(captured_contexts) == 1
    assert "Initial student message:" in captured_contexts[0]
    assert "Exam preparation and anxiety about coursework" in captured_contexts[0]

    # Department drafts must remain sanitized (zero health terms)
    shares = req_data["shares"]
    recipient_codes = {s["recipient_code"] for s in shares}
    assert "wellbeing" in recipient_codes
    assert "academic" in recipient_codes
    for s in shares:
        if s["recipient_code"] in ("academic", "finance", "accommodation"):
            assert not contains_health_terms(s["draft_text"])
            assert len(s["draft_text"]) <= 200

    # Duplicate submission with same client_submission_id returns same request_id
    dup_res = client.post(
        "/api/requests",
        headers=_headers(aisha),
        json={
            "raw_text": "I am having difficulties with my academics.",
            "clarification_session_id": session_id,
            "client_submission_id": "sub-unique-1",
        },
    )
    assert dup_res.status_code == 200
    assert dup_res.json()["request_id"] == req_data["request_id"]

    # 14. Consent gating: adviser cannot see clarification until wellbeing share is approved
    pre_detail = client.get(
        f"/api/adviser/requests/{req_data['request_id']}",
        headers=_headers(adviser),
    ).json()
    assert pre_detail["clarification"] is None

    # Approve wellbeing share
    wb_share = next(s for s in shares if s["recipient_code"] == "wellbeing")
    client.put(
        f"/api/requests/{req_data['request_id']}/approval",
        headers=_headers(aisha),
        json={"decisions": [{"share_id": wb_share["id"], "decision": "approve"}]},
    )
    post_detail = client.get(
        f"/api/adviser/requests/{req_data['request_id']}",
        headers=_headers(adviser),
    ).json()
    assert post_detail["clarification"] is not None
    assert (
        post_detail["clarification"]["initial_message"]
        == "I am having difficulties with my academics."
    )


@pytest.mark.asyncio
async def test_malformed_and_timeout_llm_responses_fall_back_gracefully() -> None:
    # 10 & 11: Malformed JSON / timeout -> graceful fallback, never crashes
    with patch("httpx.AsyncClient.post", side_effect=httpx.TimeoutException("timeout")):
        res, used_fallback = await generate_followup_questions(
            initial_message="I am having difficulties with my academics.",
            qa_history=[],
            groq_mode="live",
            groq_api_key="dummy-key",
        )
        assert used_fallback is True
        assert res.needs_follow_up is True

    mock_resp = AsyncMock()
    mock_resp.raise_for_status = lambda: None
    mock_resp.json = lambda: {"choices": [{"message": {"content": "NOT_JSON"}}]}
    with patch("httpx.AsyncClient.post", return_value=mock_resp):
        res2, used_fallback2 = await generate_followup_questions(
            initial_message="I am having difficulties with my academics.",
            qa_history=[],
            groq_mode="live",
            groq_api_key="dummy-key",
        )
        assert used_fallback2 is True
        assert res2.needs_follow_up is True


def test_crisis_initial_and_followup_answers_trigger_safety_immediately() -> None:
    client = _make_client()
    aisha = _login(client, "STU-AISHA")
    rohan = _login(client, "STU-ROHAN")

    # 12. Crisis initial message bypasses clarification immediately
    crisis_start = client.post(
        "/api/intake/clarify/start",
        headers=_headers(aisha),
        json={"raw_text": "I want to end my life tonight and I cannot keep going."},
    )
    assert crisis_start.status_code == 200
    assert crisis_start.json()["safety_triggered"] is True
    assert len(crisis_start.json()["urgent_helplines"]) >= 1

    # 13. Safety-related follow-up answer triggers deterministic safety immediately
    start = client.post(
        "/api/intake/clarify/start",
        headers=_headers(rohan),
        json={"raw_text": "I am having difficulties with my academics."},
    ).json()
    q0 = start["questions"][0]
    step = client.post(
        f"/api/intake/clarify/{start['session_id']}/step",
        headers=_headers(rohan),
        json={
            "answers": [
                {
                    "question_id": q0["id"],
                    "question": q0["question"],
                    "answer": "I have been thinking about wanting to hurt myself.",
                    "skipped": False,
                }
            ],
            "finish_early": False,
        },
    )
    assert step.status_code == 200
    assert step.json()["safety_triggered"] is True
    assert len(step.json()["urgent_helplines"]) >= 1

    # Verify build_complete_intake_context preserves skipped neutrally
    ctx = build_complete_intake_context(
        "Initial text",
        [{"question": "Q1", "answer": None, "skipped": True}],
    )
    assert "Initial text" in ctx
    assert "Skipped by student" in ctx
