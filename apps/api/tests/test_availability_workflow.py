from __future__ import annotations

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


def _headers(token: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {token}"}


def test_intake_availability_consent_gating_and_adviser_overview() -> None:
    client = _make_client()
    aisha_token = _login(client, "STU-AISHA")
    rohan_token = _login(client, "STU-ROHAN")
    adviser_token = _login(client, "ADV-MEERA-S")

    # Students cannot access adviser availability endpoints
    assert (
        client.get("/api/adviser/availability-overview", headers=_headers(aisha_token)).status_code
        == 403
    )

    # Aisha submits intake with Monday morning preference
    req_res = client.post(
        "/api/requests",
        headers=_headers(aisha_token),
        json={
            "raw_text": "I have been feeling anxious about upcoming exams and need support.",
            "availability_blocks": [
                {"day_of_week": 1, "block_code": "morning", "available": True},
                {"day_of_week": 3, "block_code": "afternoon", "available": True},
            ],
            "scheduling_note": "Prefer online session after 10 AM IST.",
        },
    )
    assert req_res.status_code == 200
    req_data = req_res.json()

    # Before consent approval, availability must NOT be exposed to the adviser
    pre_detail = client.get(
        f"/api/adviser/requests/{req_data['request_id']}",
        headers=_headers(adviser_token),
    )
    assert pre_detail.status_code == 200
    assert pre_detail.json()["availability"] is None

    # Aisha approves her wellbeing share
    decisions = [
        {"share_id": s["id"], "decision": "approve"}
        for s in req_data["shares"]
        if s["recipient_code"] != "other"
    ]
    assert (
        client.put(
            f"/api/requests/{req_data['request_id']}/approval",
            headers=_headers(aisha_token),
            json={"decisions": decisions},
        ).status_code
        == 200
    )

    # After consent, adviser sees Aisha's availability & scheduling note
    post_detail = client.get(
        f"/api/adviser/requests/{req_data['request_id']}",
        headers=_headers(adviser_token),
    )
    assert post_detail.status_code == 200
    avail = post_detail.json()["availability"]
    assert avail is not None
    assert avail["timezone"] == "Asia/Kolkata"
    assert avail["scheduling_note"] == "Prefer online session after 10 AM IST."
    assert any(b["day_of_week"] == 1 and b["block_code"] == "morning" for b in avail["blocks"])

    # Rohan also submits overlapping Monday morning availability
    rohan_req = client.post(
        "/api/requests",
        headers=_headers(rohan_token),
        json={
            "raw_text": "I need help balancing coursework and sleep this semester.",
            "availability_blocks": [
                {"day_of_week": 1, "block_code": "morning", "available": True},
            ],
        },
    ).json()
    rohan_decisions = [
        {"share_id": s["id"], "decision": "approve"}
        for s in rohan_req["shares"]
        if s["recipient_code"] != "other"
    ]
    client.put(
        f"/api/requests/{rohan_req['request_id']}/approval",
        headers=_headers(rohan_token),
        json={"decisions": rohan_decisions},
    )

    overview = client.get(
        "/api/adviser/availability-overview", headers=_headers(adviser_token)
    ).json()
    mon_morning = next(
        ov
        for ov in overview["overlaps"]
        if ov["day_of_week"] == 1 and ov["block_code"] == "morning"
    )
    assert mon_morning["count"] >= 2
    assert "STU-AISHA" in mon_morning["student_refs"]
    assert "STU-ROHAN" in mon_morning["student_refs"]


def test_adviser_slot_creation_conflict_offer_and_student_confirmation() -> None:
    client = _make_client()
    aisha_token = _login(client, "STU-AISHA")
    rohan_token = _login(client, "STU-ROHAN")
    adviser_token = _login(client, "ADV-MEERA-S")

    # Aisha & Rohan submit, consent, and get adviser waitlist approval
    for token, text in (
        (aisha_token, "I need wellbeing support for exam stress and would like an appointment."),
        (rohan_token, "I need wellbeing support for assignment anxiety and sleep issues."),
    ):
        r = client.post(
            "/api/requests",
            headers=_headers(token),
            json={
                "raw_text": text,
                "availability_blocks": [
                    {"day_of_week": 2, "block_code": "midday", "available": True}
                ],
            },
        ).json()
        decisions = [
            {"share_id": s["id"], "decision": "approve"}
            for s in r["shares"]
            if s["recipient_code"] != "other"
        ]
        client.put(
            f"/api/requests/{r['request_id']}/approval",
            headers=_headers(token),
            json={"decisions": decisions},
        )
        assert (
            client.post(
                f"/api/adviser/requests/{r['request_id']}/approve-waitlist",
                headers=_headers(adviser_token),
                json={"priority": "standard"},
            ).status_code
            == 200
        )

    # Adviser creates a Tuesday midday slot
    slot_res = client.post(
        "/api/adviser/slots",
        headers=_headers(adviser_token),
        json={
            "counsellor_label": "Counsellor Z",
            "starts_at": "2026-12-29T07:00:00Z",
            "ends_at": "2026-12-29T07:50:00Z",
            "day_of_week": 2,
            "block_code": "midday",
        },
    )
    assert slot_res.status_code == 201
    slot_id = slot_res.json()["slot"]["id"]

    # Overlapping slot for the same counsellor is rejected with 409 Conflict
    conflict_res = client.post(
        "/api/adviser/slots",
        headers=_headers(adviser_token),
        json={
            "counsellor_label": "Counsellor Z",
            "starts_at": "2026-12-29T07:20:00Z",
            "ends_at": "2026-12-29T08:10:00Z",
            "day_of_week": 2,
            "block_code": "midday",
        },
    )
    assert conflict_res.status_code == 409

    # Adviser offers the slot to Aisha (never auto-booked!)
    offer_res = client.post(
        f"/api/adviser/slots/{slot_id}/offer",
        headers=_headers(adviser_token),
        json={"student_ref": "STU-AISHA"},
    )
    assert offer_res.status_code == 200
    offer_id = offer_res.json()["offer_id"]

    # Concurrent offer attempt on the same held slot is rejected
    def try_offer_rohan() -> int:
        return client.post(
            f"/api/adviser/slots/{slot_id}/offer",
            headers=_headers(adviser_token),
            json={"student_ref": "STU-ROHAN"},
        ).status_code

    with ThreadPoolExecutor(max_workers=2) as pool:
        codes = list(pool.map(lambda _: try_offer_rohan(), range(2)))
    assert all(c == 409 for c in codes)

    # Aisha sees active offer and explicitly declines -> slot-rescue cascades to Rohan!
    active_aisha = client.get("/api/offers/active", headers=_headers(aisha_token)).json()
    assert active_aisha["offer"]["id"] == offer_id

    decline_res = client.post(
        f"/api/offers/{offer_id}/decline",
        headers=_headers(aisha_token),
    )
    assert decline_res.status_code == 200
    assert decline_res.json()["cascade"]["created"] is True
    cascaded_ref = decline_res.json()["cascade"]["student_ref"]
    assert cascaded_ref != "STU-AISHA"

    # Cascaded student receives the offer and explicitly accepts -> slot becomes booked
    cascaded_token = _login(client, cascaded_ref)
    active_cascaded = client.get("/api/offers/active", headers=_headers(cascaded_token)).json()
    cascaded_offer_id = active_cascaded["offer"]["id"]
    accept_res = client.post(
        f"/api/offers/{cascaded_offer_id}/accept",
        headers=_headers(cascaded_token),
    )
    assert accept_res.status_code == 200
    assert accept_res.json()["ok"] is True

    overview = client.get(
        "/api/adviser/availability-overview", headers=_headers(adviser_token)
    ).json()
    booked_slot = next(s for s in overview["slots"] if s["id"] == slot_id)
    assert booked_slot["status"] == "booked"
    assert booked_slot["booked_by_student_ref"] == cascaded_ref


def test_expired_adviser_offer_releases_slot_via_scheduler() -> None:
    client = _make_client()
    store = client.app.state.store
    aisha_token = _login(client, "STU-AISHA")
    adviser_token = _login(client, "ADV-MEERA-S")

    req = client.post(
        "/api/requests",
        headers=_headers(aisha_token),
        json={
            "raw_text": "I am feeling overwhelmed and would like a counselling slot.",
            "availability_blocks": [
                {"day_of_week": 4, "block_code": "afternoon", "available": True}
            ],
        },
    ).json()
    decisions = [
        {"share_id": s["id"], "decision": "approve"}
        for s in req["shares"]
        if s["recipient_code"] != "other"
    ]
    client.put(
        f"/api/requests/{req['request_id']}/approval",
        headers=_headers(aisha_token),
        json={"decisions": decisions},
    )
    client.post(
        f"/api/adviser/requests/{req['request_id']}/approve-waitlist",
        headers=_headers(adviser_token),
        json={"priority": "standard"},
    )

    slot_id = client.post(
        "/api/adviser/slots",
        headers=_headers(adviser_token),
        json={
            "counsellor_label": "Counsellor Q",
            "starts_at": "2026-12-31T10:00:00Z",
            "ends_at": "2026-12-31T10:50:00Z",
            "day_of_week": 4,
            "block_code": "afternoon",
        },
    ).json()["slot"]["id"]

    offer_res = client.post(
        f"/api/adviser/slots/{slot_id}/offer",
        headers=_headers(adviser_token),
        json={"student_ref": "STU-AISHA"},
    )
    assert offer_res.status_code == 200

    # Advance virtual clock past offer TTL and trigger scheduler tick
    store.clock.advance(store.clock.offer_ttl_seconds() + 10)
    tick_res = client.post(
        "/api/demo/tick",
        headers={"X-Demo-Key": "test-demo-key"},
    )
    assert tick_res.status_code == 200

    # Re-login adviser after advancing clock and verify slot was released back to open
    adviser_token = _login(client, "ADV-MEERA-S")
    overview = client.get(
        "/api/adviser/availability-overview", headers=_headers(adviser_token)
    ).json()
    slot_after = next(s for s in overview["slots"] if s["id"] == slot_id)
    assert slot_after["status"] == "open"
    assert any(o["status"] == "expired" and o["slot_id"] == slot_id for o in overview["offers"])
