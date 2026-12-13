from __future__ import annotations

from fastapi.testclient import TestClient

from app.config import Settings
from app.main import create_app


def _make_client(*, groq_mode: str = "mock", groq_api_key: str = "") -> TestClient:
    cfg = Settings(
        app_env="test",
        timezone="Asia/Kolkata",
        jwt_secret="test-secret-key-32-bytes-minimum!",
        jwt_expiry_minutes=60,
        mock_auth=True,
        demo_mode=True,
        demo_key="test-demo-key",
        timer_profile="demo",
        groq_mode=groq_mode,
        groq_api_key=groq_api_key,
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


def _login_headers(client: TestClient, student_ref: str) -> dict[str, str]:
    res = client.post("/api/auth/mock-login", json={"student_ref": student_ref})
    assert res.status_code == 200
    token = res.json()["access_token"]
    return {"Authorization": f"Bearer {token}"}


def test_auth_profiles_and_intelligence() -> None:
    client = _make_client()
    profiles_res = client.get("/api/auth/profiles")
    assert profiles_res.status_code == 200
    profiles = profiles_res.json()["profiles"]
    assert any(p["student_ref"] == "STU-AISHA" for p in profiles)
    assert any(p["student_ref"] == "STU-ADITHYASAI" for p in profiles)
    assert any(p["role"] == "adviser" for p in profiles)

    headers = _login_headers(client, "STU-AISHA")
    req_res = client.post(
        "/api/requests",
        headers=headers,
        json={
            "raw_text": "I feel overwhelmed with sleep and have an upcoming coursework deadline."
        },
    )
    assert req_res.status_code == 200
    body = req_res.json()
    assert body["intelligence"]["sentiment"]["label"] == "negative"
    assert "overwhelmed" in body["intelligence"]["sentiment"]["evidence"]

    chk_res = client.post(
        "/api/checkins",
        headers=headers,
        json={"mood": "worse", "note_text": "Still feeling stressed about exams."},
    )
    assert chk_res.status_code == 200
    assert chk_res.json()["intelligence"]["supportStatus"]["category"] == "adviser_follow_up"


def test_student_queue_summary_uses_current_waitlist_and_slot_state() -> None:
    client = _make_client()
    store = client.app.state.store
    waiting_entries = sorted(
        (entry for entry in store.waitlist.values() if entry.status == "waiting"),
        key=lambda entry: (entry.tier, entry.joined_at),
    )
    assert waiting_entries
    student_entry = waiting_entries[-1]
    headers = _login_headers(client, store.users[student_entry.user_id].student_ref)

    response = client.get("/api/waitlist/me", headers=headers)
    assert response.status_code == 200
    queue = response.json()["queue"]
    assert queue == {
        "position": len(waiting_entries),
        "waiting_count": len(waiting_entries),
        "open_slots_count": sum(slot.status == "open" for slot in store.slots.values()),
        "held_slots_count": sum(slot.status == "held" for slot in store.slots.values()),
    }

    open_slot = next(slot for slot in store.slots.values() if slot.status == "open")
    open_slot.status = "held"
    updated = client.get("/api/waitlist/me", headers=headers).json()["queue"]
    assert updated["open_slots_count"] == queue["open_slots_count"] - 1
    assert updated["held_slots_count"] == queue["held_slots_count"] + 1


def test_student_application_history_is_scoped_and_tracks_office_followup() -> None:
    client = _make_client()
    store = client.app.state.store
    aisha_headers = _login_headers(client, "STU-AISHA")
    rohan_headers = _login_headers(client, "STU-ROHAN")

    aisha_request = client.post(
        "/api/requests",
        headers=aisha_headers,
        json={"raw_text": "I need help planning my coursework deadlines this term."},
    )
    rohan_request = client.post(
        "/api/requests",
        headers=rohan_headers,
        json={"raw_text": "I need help understanding my study schedule this term."},
    )
    assert aisha_request.status_code == rohan_request.status_code == 200
    aisha_request_id = aisha_request.json()["request_id"]
    rohan_request_id = rohan_request.json()["request_id"]
    tracked_request = store.requests[aisha_request_id]
    assert tracked_request.share_ids
    share = store.shares[tracked_request.share_ids[0]]
    now = store.clock.now()
    share.status = "sent"
    share.sent_at = now
    share.last_dept_update_at = now
    followup = {
        "category": "dept_followup",
        "share_id": share.id,
        "status": "in_progress",
        "resolved_at": None,
    }
    store.sn.tasks.append(followup)

    response = client.get("/api/waitlist/me", headers=aisha_headers)
    assert response.status_code == 200
    body = response.json()
    request_ids = {request["id"] for request in body["requests"]}
    assert aisha_request_id in request_ids
    assert rohan_request_id not in request_ids
    serialized_request = next(
        request for request in body["requests"] if request["id"] == aisha_request_id
    )
    serialized_share = next(item for item in serialized_request["shares"] if item["id"] == share.id)
    assert serialized_request["updated_at"] == tracked_request.updated_at.isoformat()
    assert serialized_share["sent_at"] == now.isoformat()
    assert serialized_share["last_dept_update_at"] == now.isoformat()
    assert serialized_share["department_followup_status"] == "in_progress"
    assert serialized_share["department_followup_resolved_at"] is None

    followup["status"] = "resolved"
    followup["resolved_at"] = now.isoformat()
    updated = client.get("/api/waitlist/me", headers=aisha_headers).json()
    updated_request = next(
        request for request in updated["requests"] if request["id"] == aisha_request_id
    )
    updated_share = next(item for item in updated_request["shares"] if item["id"] == share.id)
    assert updated_share["department_followup_status"] == "resolved"
    assert updated_share["department_followup_resolved_at"] == now.isoformat()


def test_live_groq_failure_is_reported_instead_of_returning_mock_analysis() -> None:
    client = _make_client(groq_mode="live")
    headers = _login_headers(client, "STU-AISHA")

    response = client.post(
        "/api/requests",
        headers=headers,
        json={"raw_text": "I need support with my coursework this semester."},
    )

    assert response.status_code == 502
    assert response.json()["detail"] == ("Groq analysis is enabled but no API key is configured.")
    assert not client.app.state.store.requests


def test_adviser_slots_support_items_and_offer_resource() -> None:
    client = _make_client()
    adv_headers = _login_headers(client, "ADV-MEERA-S")
    stu_headers = _login_headers(client, "STU-AISHA")

    # Slots CRUD
    create_slot = client.post(
        "/api/adviser/slots",
        headers=adv_headers,
        json={
            "counsellor_label": "Dr. Kavita Nair",
            "starts_at": "2026-12-14T04:00:00+00:00",
            "ends_at": "2026-12-14T04:50:00+00:00",
            "day_of_week": 1,
            "block_code": "morning",
        },
    )
    assert create_slot.status_code == 201
    slot_id = create_slot.json()["slot"]["id"]

    list_slots = client.get("/api/adviser/slots", headers=adv_headers)
    assert list_slots.status_code == 200
    assert any(s["id"] == slot_id for s in list_slots.json()["slots"])

    upd_slot = client.put(
        f"/api/adviser/slots/{slot_id}",
        headers=adv_headers,
        json={
            "counsellor_label": "Dr. Kavita Nair (Updated)",
            "starts_at": "2026-12-14T04:00:00+00:00",
            "ends_at": "2026-12-14T04:50:00+00:00",
            "day_of_week": 1,
            "block_code": "morning",
        },
    )
    assert upd_slot.status_code == 200
    assert upd_slot.json()["slot"]["counsellor_label"] == "Dr. Kavita Nair (Updated)"

    del_slot = client.delete(f"/api/adviser/slots/{slot_id}", headers=adv_headers)
    assert del_slot.status_code == 200
    assert del_slot.json()["deleted"] is True

    # Support items CRUD + offer-resource
    create_item = client.post(
        "/api/adviser/support-items",
        headers=adv_headers,
        json={
            "category": "academic",
            "title": "Study Skills Drop-In",
            "description": "Weekly study planning workshop.",
            "contact_label": "Library Room 201",
            "contact_value": "study.skills@university.edu",
            "is_urgent": False,
        },
    )
    assert create_item.status_code == 201
    item_id = create_item.json()["item"]["id"]

    req_res = client.post(
        "/api/requests",
        headers=stu_headers,
        json={"raw_text": "I need help managing my coursework deadlines this term."},
    )
    request_id = req_res.json()["request_id"]

    offer_res = client.post(
        f"/api/adviser/requests/{request_id}/offer-resource",
        headers=adv_headers,
        json={"support_item_id": item_id},
    )
    assert offer_res.status_code == 200
    assert offer_res.json()["offered"] is True

    del_item = client.delete(f"/api/adviser/support-items/{item_id}", headers=adv_headers)
    assert del_item.status_code == 200


def test_demo_adviser_seed_and_priority() -> None:
    client = _make_client()
    demo_headers = {"X-Demo-Key": "test-demo-key"}

    seed_res = client.post("/api/demo/adviser/seed-samples", headers=demo_headers)
    assert seed_res.status_code == 200
    assert "tasks" in seed_res.json()

    store = client.app.state.store
    aisha = store.users_by_ref["STU-AISHA"]
    rohan = store.users_by_ref["STU-ROHAN"]
    meera = store.users_by_ref["STU-MEERA"]
    kabir = store.users_by_ref["STU-KABIR"]
    dev = store.users_by_ref["STU-DEV"]
    ananya = store.users_by_ref["STU-ANANYA"]
    priya = store.users_by_ref["STU-PRIYA"]
    assert store.waitlist[aisha.id].status == "awaiting_approval"
    assert store.waitlist[rohan.id].status == "waiting"
    assert store.waitlist[meera.id].status == "withdrawn"
    assert store.waitlist[kabir.id].status == "withdrawn"
    assert store.waitlist[ananya.id].status == "awaiting_approval"
    assert store.waitlist[priya.id].adviser_priority == "high"
    assert dev.id not in store.waitlist
    assert not any(request.user_id == dev.id for request in store.requests.values())
    kabir_request = next(
        request for request in store.requests.values() if request.user_id == kabir.id
    )
    assert kabir_request.status == "resolved"
    kabir_detail = store.get_adviser_request_detail(kabir_request.id)
    assert kabir_detail["smart_actions"]["join_waitlist"]["available"] is False

    active_tasks = [task for task in seed_res.json()["tasks"] if task["status"] != "resolved"]
    priority_rank = {"critical_p1": 0, "high": 1, "standard": 2}
    priorities = [priority_rank[task["priority"]] for task in active_tasks]
    assert priorities == sorted(priorities)
    assert seed_res.json()["requests"][0]["priority"] == "high"

    task_count = len(store.sn.tasks)
    repeat_seed_res = client.post("/api/demo/adviser/seed-samples", headers=demo_headers)
    assert repeat_seed_res.status_code == 200
    assert len(store.sn.tasks) == task_count
    assert store.waitlist[meera.id].status == "withdrawn"
    assert store.waitlist[kabir.id].status == "withdrawn"

    prio_res = client.post(
        "/api/demo/adviser/set-priority",
        headers=demo_headers,
        json={"student_ref": "STU-AISHA", "priority": "high"},
    )
    assert prio_res.status_code == 200
    assert prio_res.json()["adviser_priority"] == "high"


def test_mock_demo_app_seeds_distinct_student_journeys_on_startup() -> None:
    with _make_client() as client:
        store = client.app.state.store
        assert store.waitlist[store.users_by_ref["STU-AISHA"].id].status == "awaiting_approval"
        assert store.waitlist[store.users_by_ref["STU-ROHAN"].id].status == "waiting"
        assert store.waitlist[store.users_by_ref["STU-MEERA"].id].status == "withdrawn"
        assert store.waitlist[store.users_by_ref["STU-KABIR"].id].status == "withdrawn"
        assert store.users_by_ref["STU-DEV"].id not in store.waitlist
        assert not any(
            request.user_id == store.users_by_ref["STU-DEV"].id
            for request in store.requests.values()
        )
        kabir_request = next(
            request
            for request in store.requests.values()
            if request.user_id == store.users_by_ref["STU-KABIR"].id
        )
        assert kabir_request.status == "resolved"
