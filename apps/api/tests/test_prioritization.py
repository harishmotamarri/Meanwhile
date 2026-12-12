from __future__ import annotations

import json
from concurrent.futures import ThreadPoolExecutor

from fastapi.testclient import TestClient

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


def _login(client: TestClient, student_ref: str) -> str:
    res = client.post("/api/auth/mock-login", json={"student_ref": student_ref})
    assert res.status_code == 200
    return res.json()["access_token"]


def _auth_headers(token: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {token}"}


def _create_and_approve_request(
    client: TestClient,
    token: str,
    text: str,
    *,
    approve_all: bool = True,
) -> dict:
    created = client.post(
        "/api/requests",
        headers=_auth_headers(token),
        json={"raw_text": text},
    )
    assert created.status_code == 200
    payload = created.json()
    if payload.get("safety_triggered"):
        return payload

    decisions = [
        {
            "share_id": s["id"],
            "decision": (
                "approve" if approve_all or s["recipient_code"] == "wellbeing" else "withhold"
            ),
        }
        for s in payload["shares"]
        if s["recipient_code"] != "other"
    ]
    approved = client.put(
        f"/api/requests/{payload['request_id']}/approval",
        headers=_auth_headers(token),
        json={"decisions": decisions},
    )
    assert approved.status_code == 200
    return approved.json()


def test_dynamic_priority_scoring_and_no_score_exposure() -> None:
    client = _make_client()
    store = client.app.state.store
    aisha_token = _login(client, "STU-AISHA")
    rohan_token = _login(client, "STU-ROHAN")
    adviser_token = _login(client, "ADV-MEERA-S")

    # Aisha: multi-category + worse-leaning language
    _create_and_approve_request(
        client,
        aisha_token,
        "I am overwhelmed with anxiety, failing my module exam, and worried about rent and tuition fees.",
    )
    # Rohan: calmer single-issue academic/wellbeing request
    _create_and_approve_request(
        client,
        rohan_token,
        "I would like to talk about study stress and scheduling an appointment when available.",
    )

    queue_res = client.get("/api/adviser/queue", headers=_auth_headers(adviser_token))
    assert queue_res.status_code == 200
    queue_body = queue_res.json()

    # Internal scores exist in [1, 100] on the backend
    aisha_id = store.users_by_ref["STU-AISHA"].id
    rohan_id = store.users_by_ref["STU-ROHAN"].id
    assert 1 <= store._priority_cache[aisha_id].score <= 100
    assert 1 <= store._priority_cache[rohan_id].score <= 100
    assert store._priority_cache[aisha_id].score > store._priority_cache[rohan_id].score

    # Queue orders Aisha ahead of Rohan across categories (not grouped by category)
    open_refs = [t["student_ref"] for t in queue_body["tasks"] if t["status"] != "resolved"]
    assert open_refs.index("STU-AISHA") < open_refs.index("STU-ROHAN")

    # Numerical scores are NEVER exposed in API responses or audit metadata
    serialized = json.dumps(queue_body)
    assert '"score"' not in serialized
    assert "priority_score" not in serialized
    for task in queue_body["tasks"]:
        assert "priority_tier" in task
        assert "priority_signals" in task

    audit_res = client.get("/api/demo/audit", headers={"X-Demo-Key": "test-demo-key"})
    assert audit_res.status_code == 200
    assert '"score"' not in json.dumps(audit_res.json())


def test_checkin_transitions_and_task_resolution_recalculate_priorities() -> None:
    client = _make_client()
    store = client.app.state.store
    aisha_token = _login(client, "STU-AISHA")
    rohan_token = _login(client, "STU-ROHAN")
    adviser_token = _login(client, "ADV-MEERA-S")

    # Same category, similar baseline requests
    _create_and_approve_request(
        client,
        aisha_token,
        "I am having a hard time managing coursework stress this week and need support.",
    )
    _create_and_approve_request(
        client,
        rohan_token,
        "I am having a hard time managing coursework stress this week and need support.",
    )

    rohan_id = store.users_by_ref["STU-ROHAN"].id
    aisha_id = store.users_by_ref["STU-AISHA"].id

    # Rohan submits a "worse" check-in -> score increases and Rohan moves above Aisha
    worse_res = client.post(
        "/api/checkins",
        headers=_auth_headers(rohan_token),
        json={"mood": "worse", "note_text": "Things feel much harder today."},
    )
    assert worse_res.status_code == 200
    score_when_worse = store._priority_cache[rohan_id].score
    assert score_when_worse > store._priority_cache[aisha_id].score

    q1 = client.get("/api/adviser/queue", headers=_auth_headers(adviser_token)).json()
    open_refs_1 = [t["student_ref"] for t in q1["tasks"] if t["status"] != "resolved"]
    assert open_refs_1[0] == "STU-ROHAN"

    # Adviser resolves Rohan's worse_checkin task -> automatic recalculation lowers score
    rohan_worse_task = next(
        t
        for t in q1["tasks"]
        if t["student_ref"] == "STU-ROHAN" and t["category"] == "worse_checkin"
    )
    resolve_res = client.post(
        f"/api/adviser/tasks/{rohan_worse_task['task_id']}/update",
        headers=_auth_headers(adviser_token),
        json={
            "status": "resolved",
            "internal_notes": "Spoke with Rohan and arranged follow-up support.",
        },
    )
    assert resolve_res.status_code == 200
    score_after_task_resolved = store._priority_cache[rohan_id].score
    assert score_after_task_resolved < score_when_worse

    # Rohan later submits "better" check-ins -> improving trend further lowers priority score
    client.post(
        "/api/checkins",
        headers=_auth_headers(rohan_token),
        json={"mood": "better", "note_text": "Feeling steadier after our chat."},
    )
    assert store._priority_cache[rohan_id].score < score_after_task_resolved


def test_critical_p1_protection_cannot_be_overridden() -> None:
    client = _make_client()
    store = client.app.state.store
    aisha_token = _login(client, "STU-AISHA")
    rohan_token = _login(client, "STU-ROHAN")
    adviser_token = _login(client, "ADV-MEERA-S")

    # Aisha has high priority + worse check-in + overdue SLA
    aisha_req = _create_and_approve_request(
        client,
        aisha_token,
        "I am very stressed about exams, finances, and housing deadlines.",
    )
    client.post(
        "/api/checkins",
        headers=_auth_headers(aisha_token),
        json={"mood": "worse", "note_text": "Struggling a lot this week."},
    )
    client.post(
        f"/api/adviser/requests/{aisha_req['request_id']}/priority",
        headers=_auth_headers(adviser_token),
        json={"priority": "high"},
    )

    # Rohan triggers Critical P1 safety protocol
    p1_res = client.post(
        "/api/requests",
        headers=_auth_headers(rohan_token),
        json={"raw_text": "I want to end my life tonight and cannot keep going."},
    )
    assert p1_res.status_code == 200
    assert p1_res.json()["safety_triggered"] is True

    rohan_id = store.users_by_ref["STU-ROHAN"].id
    assert store._priority_cache[rohan_id].score >= 95
    assert store._priority_cache[rohan_id].tier == "critical"

    queue_body = client.get("/api/adviser/queue", headers=_auth_headers(adviser_token)).json()
    top_task = queue_body["tasks"][0]
    assert top_task["student_ref"] == "STU-ROHAN"
    assert top_task["priority"] == "critical_p1"


def test_manual_refresh_authorization_and_concurrent_adviser_sessions() -> None:
    client = _make_client()
    store = client.app.state.store
    aisha_token = _login(client, "STU-AISHA")
    adviser_token = _login(client, "ADV-MEERA-S")

    _create_and_approve_request(
        client,
        aisha_token,
        "I need wellbeing and academic extension support for this semester.",
    )

    # Students are unauthorized to trigger adviser priority refresh or inspect adviser queue
    student_refresh = client.post(
        "/api/adviser/priorities/refresh",
        headers=_auth_headers(aisha_token),
    )
    assert student_refresh.status_code == 403

    # Advance clock past SLA without calling mutating endpoints; manual refresh re-evaluates
    store.clock.advance(2 * 86400)
    adviser_token = _login(client, "ADV-MEERA-S")
    refresh_res = client.post(
        "/api/adviser/priorities/refresh",
        headers=_auth_headers(adviser_token),
    )
    assert refresh_res.status_code == 200
    body = refresh_res.json()
    assert body["evaluated_count"] >= 1
    assert "refreshed_at" in body
    assert '"score"' not in json.dumps(body)

    # Concurrent adviser reads/refreshes stay consistent
    def fetch_queue() -> list[str]:
        res = client.get("/api/adviser/queue", headers=_auth_headers(adviser_token))
        assert res.status_code == 200
        return [t["task_id"] for t in res.json()["tasks"]]

    with ThreadPoolExecutor(max_workers=4) as pool:
        results = list(pool.map(lambda _: fetch_queue(), range(6)))
    assert all(r == results[0] for r in results)
