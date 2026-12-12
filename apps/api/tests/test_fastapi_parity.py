from __future__ import annotations

from fastapi.testclient import TestClient

from app.config import Settings
from app.main import create_app


def _make_client() -> TestClient:
    cfg = Settings(
        app_env="test",
        timezone="Asia/Kolkata",
        jwt_secret="test-secret-key-32-bytes-minimum!",
        jwt_expiry_minutes=60,
        mock_auth=True,
        demo_mode=True,
        demo_key="test-demo-key",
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

    prio_res = client.post(
        "/api/demo/adviser/set-priority",
        headers=demo_headers,
        json={"student_ref": "STU-AISHA", "priority": "high"},
    )
    assert prio_res.status_code == 200
    assert prio_res.json()["adviser_priority"] == "high"
