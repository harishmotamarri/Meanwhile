from __future__ import annotations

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


def _login(client: TestClient, ref: str) -> str:
    res = client.post("/api/auth/mock-login", json={"student_ref": ref})
    assert res.status_code == 200
    return res.json()["access_token"]


def _headers(token: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {token}"}


def _seed_diverse_priority_queue(client: TestClient) -> tuple[str, str, str]:
    aisha = _login(client, "STU-AISHA")
    rohan = _login(client, "STU-ROHAN")
    meera = _login(client, "STU-MEERA")
    adv = _login(client, "ADV-MEERA-S")

    # 1. Meera: standard priority
    r_meera = client.post(
        "/api/requests",
        headers=_headers(meera),
        json={
            "raw_text": "I would like to schedule a general wellbeing check-in when free.",
            "availability_blocks": [{"day_of_week": 1, "block_code": "morning", "available": True}],
        },
    ).json()
    client.put(
        f"/api/requests/{r_meera['request_id']}/approval",
        headers=_headers(meera),
        json={
            "decisions": [
                {"share_id": s["id"], "decision": "approve"}
                for s in r_meera["shares"]
                if s["recipient_code"] != "other"
            ]
        },
    )

    # 2. Aisha: high priority + worse check-in
    r_aisha = client.post(
        "/api/requests",
        headers=_headers(aisha),
        json={
            "raw_text": "I am overwhelmed with exams, housing, and finance stress.",
            "availability_blocks": [{"day_of_week": 2, "block_code": "midday", "available": True}],
        },
    ).json()
    client.put(
        f"/api/requests/{r_aisha['request_id']}/approval",
        headers=_headers(aisha),
        json={
            "decisions": [
                {"share_id": s["id"], "decision": "approve"}
                for s in r_aisha["shares"]
                if s["recipient_code"] != "other"
            ]
        },
    )
    client.post(
        "/api/checkins",
        headers=_headers(aisha),
        json={"mood": "worse", "note_text": "Feeling worse this week."},
    )

    # 3. Rohan: Critical P1 safety alert
    client.post(
        "/api/requests",
        headers=_headers(rohan),
        json={"raw_text": "I want to end my life tonight and cannot stay safe."},
    )
    return adv, _login(client, "ADV-ARJUN-K"), _login(client, "ADV-SNEHA-R")


def _queue_snapshot(tasks: list[dict]) -> list[tuple]:
    return [
        (t["task_id"], t["priority"], t["sla_due_at"], t["priority_tier"], t["priority_signals"])
        for t in tasks
    ]


def test_auto_assign_calendar_and_reassignment_never_alter_priority_order() -> None:
    client = _make_client()
    adv_meera, adv_arjun, adv_sneha = _seed_diverse_priority_queue(client)

    before = client.get("/api/adviser/queue", headers=_headers(adv_meera)).json()["tasks"]
    expected_snapshot = _queue_snapshot(before)
    assert before[0]["priority"] == "critical_p1"

    # Pause Arjun's calendar availability & update Sneha's blocks — priority order must not change
    assert (
        client.put(
            "/api/adviser/calendars/ADV-ARJUN-K",
            headers=_headers(adv_meera),
            json={"is_available_for_assignment": False},
        ).status_code
        == 200
    )
    assert (
        client.put(
            "/api/adviser/calendars/ADV-SNEHA-R",
            headers=_headers(adv_meera),
            json={
                "available_blocks": [{"day_of_week": 2, "block_code": "midday", "available": True}]
            },
        ).status_code
        == 200
    )

    after_calendar = client.get("/api/adviser/queue", headers=_headers(adv_meera)).json()["tasks"]
    assert _queue_snapshot(after_calendar) == expected_snapshot

    # Auto-assign via least_loaded -> only sets ownership, skips paused Arjun, preserves priority order
    assign_res = client.post(
        "/api/adviser/tasks/auto-assign",
        headers=_headers(adv_meera),
        json={"strategy": "least_loaded"},
    )
    assert assign_res.status_code == 200
    assert assign_res.json()["assigned_count"] == len(
        [t for t in before if t["status"] != "resolved"]
    )
    for item in assign_res.json()["assignments"]:
        assert item["assigned_adviser_ref"] in ("ADV-MEERA-S", "ADV-SNEHA-R")

    after_assign = client.get("/api/adviser/queue", headers=_headers(adv_meera)).json()["tasks"]
    assert _queue_snapshot(after_assign) == expected_snapshot

    # Manual reassignment preserves priority, SLA, and records history + audit log
    target_task = after_assign[1]
    reassign_res = client.post(
        f"/api/adviser/tasks/{target_task['task_id']}/reassign",
        headers=_headers(adv_meera),
        json={"to_adviser_ref": "ADV-ARJUN-K", "reason": "Specialist follow-up"},
    )
    assert reassign_res.status_code == 200
    reassigned_task = reassign_res.json()["task"]
    assert reassigned_task["assigned_adviser_ref"] == "ADV-ARJUN-K"
    assert reassigned_task["priority"] == target_task["priority"]
    assert reassigned_task["sla_due_at"] == target_task["sla_due_at"]
    assert len(reassigned_task["assignment_history"]) == 2
    assert reassigned_task["assignment_history"][-1]["mode"] == "manual_reassignment"

    after_reassign = client.get("/api/adviser/queue", headers=_headers(adv_meera)).json()["tasks"]
    assert _queue_snapshot(after_reassign) == expected_snapshot

    # Audit log contains reassignment record and remains valid
    audit_res = client.get("/api/demo/audit", headers={"X-Demo-Key": "test-demo-key"}).json()
    assert any(e["action"] == "adviser.task_reassigned" for e in audit_res["entries"])
    verify_res = client.get(
        "/api/demo/audit/verify", headers={"X-Demo-Key": "test-demo-key"}
    ).json()
    assert verify_res["valid"] is True


def test_round_robin_and_critical_p1_duty_team_visibility() -> None:
    client = _make_client()
    adv_meera, adv_arjun, adv_sneha = _seed_diverse_priority_queue(client)

    before = client.get("/api/adviser/queue", headers=_headers(adv_meera)).json()["tasks"]
    expected_snapshot = _queue_snapshot(before)

    rr_res = client.post(
        "/api/adviser/tasks/auto-assign",
        headers=_headers(adv_meera),
        json={"strategy": "round_robin"},
    )
    assert rr_res.status_code == 200
    assert rr_res.json()["assigned_count"] >= 3

    # Global queue remains independently accessible and identically ordered
    global_queue = client.get("/api/adviser/queue?scope=all", headers=_headers(adv_arjun)).json()[
        "tasks"
    ]
    assert _queue_snapshot(global_queue) == expected_snapshot

    # Critical P1 alert is visible in EVERY duty-team adviser's personal queue regardless of owner
    p1_task_id = global_queue[0]["task_id"]
    for token in (adv_meera, adv_arjun, adv_sneha):
        my_queue = client.get("/api/adviser/queue?scope=mine", headers=_headers(token)).json()[
            "tasks"
        ]
        assert any(t["task_id"] == p1_task_id for t in my_queue)
        assert my_queue[0]["priority"] == "critical_p1"

    # Workload metrics are read-only and do not alter priority order
    workloads = client.get("/api/adviser/workloads", headers=_headers(adv_meera)).json()
    assert len(workloads["advisers"]) == 3
    assert workloads["unassigned_open_tasks"] == 0
    after_workloads = client.get("/api/adviser/queue", headers=_headers(adv_meera)).json()["tasks"]
    assert _queue_snapshot(after_workloads) == expected_snapshot
