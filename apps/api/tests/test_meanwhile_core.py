from __future__ import annotations

import asyncio
import unittest

from app.auth import create_hs256_jwt, verify_hs256_jwt
from app.clock import VirtualClock, add_working_days, to_ist_day_and_block
from app.scheduler import run_scheduler_tick
from app.sn_adapter import SnAdapter
from app.splitter import (
    contains_health_terms,
    rule_based_split,
    sanitize_department_draft,
    validate_llm_payload,
)
from app.store import MeanwhileStore


class MeanwhileBackendTests(unittest.TestCase):
    def setUp(self) -> None:
        self.clock = VirtualClock(timer_profile="demo")
        self.sn = SnAdapter(mode="mock")
        self.store = MeanwhileStore(clock=self.clock, sn_adapter=self.sn, groq_mode="mock")
        self.aisha = self.store.users_by_ref["STU-AISHA"]
        self.rohan = self.store.users_by_ref["STU-ROHAN"]
        self.meera = self.store.users_by_ref["STU-MEERA"]
        self.kabir = self.store.users_by_ref["STU-KABIR"]
        self.adviser = self.store.users_by_ref["ADV-MEERA-S"]

    def test_as01_safety_blocks_before_llm_and_draft_storage(self) -> None:
        res = asyncio.run(
            self.store.create_request(
                self.aisha.id,
                "I feel hopeless and I want to kill myself tonight.",
            )
        )
        self.assertTrue(res["safety_triggered"])
        numbers = {h["number"] for h in res["urgent_helplines"]}
        self.assertIn("112", numbers)
        self.assertIn("14416 / 1800-891-4416", numbers)
        self.assertIn("1800-599-0019", numbers)
        self.assertEqual(len(self.store.shares), 0)
        alerts = [t for t in self.sn.tasks if t["category"] == "critical_alert"]
        self.assertEqual(len(alerts), 1)
        self.assertEqual(alerts[0]["priority"], "critical_p1")
        self.assertNotIn("kill myself", alerts[0]["approved_context"])

    def test_as02_splitter_and_department_health_term_sanitization(self) -> None:
        split = rule_based_split(
            "I am overwhelmed with anxiety before my exam deadline and hostel room noise, plus tuition fee stress."
        )
        recipients = [n.recipient_code for n in split.needs]
        self.assertEqual(recipients[0], "wellbeing")
        self.assertIn("academic", recipients)
        self.assertIn("finance", recipients)
        self.assertIn("accommodation", recipients)
        for n in split.needs:
            if n.recipient_code in ("academic", "finance", "accommodation"):
                self.assertLessEqual(len(n.draft_text), 200)
                self.assertFalse(contains_health_terms(n.draft_text))

        # LLM payload trying to sneak mental-health term & first-person into academic is sanitized
        sanitized = sanitize_department_draft(
            "academic", "I have panic attacks and need an exam extension."
        )
        self.assertFalse(contains_health_terms(sanitized))
        self.assertLessEqual(len(sanitized), 200)

        # Invalid LLM JSON without wellbeing fails validation cleanly
        with self.assertRaises(ValueError):
            validate_llm_payload({"needs": [{"recipient_code": "academic", "draft_text": "test"}]})

    def test_as03_consent_immutability_and_other_excluded_from_servicenow(self) -> None:
        res = asyncio.run(
            self.store.create_request(
                self.aisha.id,
                "I need listening support, an exam extension, and campus library orientation.",
            )
        )
        self.assertFalse(res["safety_triggered"])
        self.assertEqual(res["intelligence"]["riskAssessment"]["priority"], "standard")
        self.assertFalse(any(n.user_id == self.adviser.id for n in self.store.notifications))
        shares = res["shares"]
        other_shares = [s for s in shares if s["recipient_code"] == "other"]
        self.assertEqual(len(other_shares), 1)
        self.assertFalse(other_shares[0]["send_to_servicenow"])

        decisions = [
            {
                "share_id": s["id"],
                "decision": "approve" if s["recipient_code"] != "academic" else "withhold",
                "edited_text": None,
            }
            for s in shares
            if s["recipient_code"] != "other"
        ]
        approved = asyncio.run(
            self.store.apply_approval(self.aisha.id, res["request_id"], decisions)
        )
        self.assertFalse(approved["safety_triggered"])
        adviser_notifications = [
            n for n in self.store.notifications if n.user_id == self.adviser.id
        ]
        self.assertEqual(len(adviser_notifications), 1)
        self.assertIn("Low risk", adviser_notifications[0].title)
        self.assertNotIn(
            "I need listening support",
            f"{adviser_notifications[0].title} {adviser_notifications[0].body}",
        )
        # Only wellbeing went to ServiceNow (academic withheld, other excluded)
        self.assertEqual(len(self.sn.records), 1)
        self.assertEqual(self.store.waitlist[self.aisha.id].status, "awaiting_approval")

        # Adviser detail hides withheld academic share
        detail = self.store.get_adviser_request_detail(res["request_id"])
        self.assertEqual(detail["consent_summary"]["withheld_count"], 1)
        self.assertFalse(any(s["recipient_code"] == "academic" for s in detail["approved_shares"]))
        self.assertTrue(detail["smart_actions"]["join_waitlist"]["available"])
        self.assertEqual(
            detail["smart_actions"]["join_waitlist"]["basis"],
            "approved_wellbeing_share",
        )
        self.assertEqual(
            detail["smart_actions"]["offer_resources"]["basis"],
            "support_directory",
        )

        # Immutable once approved (unless adviser explicitly requests clarification)
        wb_id = next(s["id"] for s in shares if s["recipient_code"] == "wellbeing")
        with self.assertRaises(ValueError):
            asyncio.run(
                self.store.apply_approval(
                    self.aisha.id,
                    res["request_id"],
                    [{"share_id": wb_id, "decision": "approve", "edited_text": "Tampered"}],
                )
            )

    def test_as04_ist_availability_and_working_day_math(self) -> None:
        # 2026-12-14T04:00:00Z = Mon 09:30 IST -> (1, 'morning')
        slot_start = self.store.slots["30000000-0000-0000-0000-000000000001"].starts_at
        self.assertEqual(to_ist_day_and_block(slot_start), (1, "morning"))
        # Friday + 1 working day skips weekend -> Monday
        friday = self.store.slots["30000000-0000-0000-0000-000000000009"].starts_at
        next_wd = add_working_days(friday, 1)
        self.assertEqual(next_wd.isoweekday(), 1)

    def test_as05_as06_waitlist_gate_worse_checkin_tier1_and_slot_rescue_cascade(self) -> None:
        # Aisha shares wellbeing request -> held in awaiting_approval until adviser approves
        req = asyncio.run(
            self.store.create_request(
                self.aisha.id, "Feeling exhausted ahead of exams and struggling to sleep."
            )
        )
        wb = next(s for s in req["shares"] if s["recipient_code"] == "wellbeing")
        asyncio.run(
            self.store.apply_approval(
                self.aisha.id, req["request_id"], [{"share_id": wb["id"], "decision": "approve"}]
            )
        )
        self.assertEqual(self.store.waitlist[self.aisha.id].status, "awaiting_approval")

        # Adviser approves Aisha onto waitlist
        wl_res = asyncio.run(
            self.store.approve_waitlist_by_adviser(
                "ADV-MEERA-S", req["request_id"], internal_notes="Approved onto waitlist."
            )
        )
        self.assertEqual(wl_res["waitlist_status"], "waiting")

        # Better & Same check-ins do not escalate priority or set worse_flag
        chk_same = asyncio.run(self.store.submit_checkin(self.aisha.id, "same", "Holding steady."))
        self.assertEqual(chk_same["tier"], 2)
        chk_better = asyncio.run(
            self.store.submit_checkin(self.aisha.id, "better", "Felt better today.")
        )
        self.assertEqual(chk_better["tier"], 2)
        self.assertFalse(self.store.waitlist[self.aisha.id].worse_flag)

        # Aisha submits Worse check-in -> Tier 1 + worse_checkin task (notes stay private)
        chk = asyncio.run(
            self.store.submit_checkin(self.aisha.id, "worse", "Private check-in details.")
        )
        self.assertFalse(chk["safety_triggered"])
        self.assertEqual(chk["tier"], 1)
        self.assertIsNotNone(chk["sla_task"])
        self.assertNotIn("Private check-in details", chk["sla_task"]["approved_context"])

        # Resolving worse_checkin task requires a follow-up note
        with self.assertRaises(ValueError):
            asyncio.run(
                self.store.update_adviser_task(
                    "ADV-MEERA-S", chk["sla_task"]["task_id"], status="resolved"
                )
            )
        resolved = asyncio.run(
            self.store.update_adviser_task(
                "ADV-MEERA-S",
                chk["sla_task"]["task_id"],
                status="resolved",
                internal_notes="Followed up with student via callback.",
            )
        )
        self.assertEqual(resolved["status"], "resolved")

        # Release Mon morning slot -> Meera (adviser_priority high, earlier joined_at) gets depth 1
        offer1 = self.store.release_slot_and_offer("30000000-0000-0000-0000-000000000001")
        self.assertTrue(offer1["created"])
        self.assertEqual(offer1["student_ref"], "STU-MEERA")
        self.assertEqual(offer1["cascade_depth"], 1)

        # Meera declines -> Aisha (Tier 1 via worse_flag) gets depth 2
        dec1 = self.store.decline_or_expire_offer(
            offer1["offer_id"], "declined", actor_user_id=self.meera.id
        )
        self.assertTrue(dec1["ok"])
        self.assertEqual(dec1["cascade"]["student_ref"], "STU-AISHA")
        self.assertEqual(dec1["cascade"]["cascade_depth"], 2)

        # Concurrent accept: first succeeds, second gets offer_expired
        acc1 = self.store.accept_offer(self.aisha.id, dec1["cascade"]["offer_id"])
        acc2 = self.store.accept_offer(self.aisha.id, dec1["cascade"]["offer_id"])
        self.assertTrue(acc1["ok"])
        self.assertFalse(acc2["ok"])
        self.assertEqual(acc2["error"], "offer_expired")

    def test_as07_as11_minor_flag_and_audit_chain_has_no_raw_text(self) -> None:
        self.assertTrue(self.kabir.is_minor)
        asyncio.run(
            self.store.create_request(
                self.kabir.id,
                "Secret sensitive raw text that must never appear in audit logs.",
            )
        )
        ok, count = self.store.audit.verify_chain()
        self.assertTrue(ok)
        self.assertGreater(count, 1)
        for entry in self.store.audit.entries():
            serialized = str(entry.metadata_json)
            self.assertNotIn("Secret sensitive", serialized)

    def test_as08_declined_and_unanswered_shares_escalate_in_3_working_days(self) -> None:
        req = asyncio.run(
            self.store.create_request(
                self.aisha.id,
                "Need help with assignment extension, tuition fee delay, and sleep.",
            )
        )
        acad = next(s for s in req["shares"] if s["recipient_code"] == "academic")
        fin = next(s for s in req["shares"] if s["recipient_code"] == "finance")
        wb = next(s for s in req["shares"] if s["recipient_code"] == "wellbeing")

        asyncio.run(
            self.store.apply_approval(
                self.aisha.id,
                req["request_id"],
                [
                    {"share_id": wb["id"], "decision": "approve"},
                    {"share_id": acad["id"], "decision": "approve"},
                    {"share_id": fin["id"], "decision": "approve"},
                ],
            )
        )

        with self.assertRaises(ValueError):
            asyncio.run(self.store.handle_declined_share(acad["id"], ""))
        declined = asyncio.run(self.store.handle_declined_share(acad["id"], "Missing module code"))
        self.assertEqual(declined["status"], "declined")

        # Advance past 3 working days without finance department response -> both escalate
        due = add_working_days(self.clock.now(), 3)
        self.clock.advance(int((due - self.clock.now()).total_seconds()) + 60)
        summary = asyncio.run(run_scheduler_tick(self.store))
        self.assertGreaterEqual(summary["shares_escalated"], 2)
        self.assertEqual(self.store.shares[acad["id"]].status, "escalated")
        self.assertEqual(self.store.shares[fin["id"]].status, "escalated")

    def test_as09_adviser_clarification_and_role_claims(self) -> None:
        self.assertEqual(self.adviser.role, "adviser")
        now = self.clock.now()
        adv_jwt = create_hs256_jwt(
            subject=self.adviser.id,
            student_ref=self.adviser.student_ref,
            display_name=self.adviser.display_name,
            role=self.adviser.role,
            is_minor=False,
            secret="test-secret",
            issued_at=now,
        )
        claims = verify_hs256_jwt(adv_jwt, "test-secret", now)
        self.assertEqual(claims["role"], "adviser")

        req = asyncio.run(
            self.store.create_request(
                self.aisha.id, "Overwhelmed before exams and trouble sleeping."
            )
        )
        wb = next(s for s in req["shares"] if s["recipient_code"] == "wellbeing")
        asyncio.run(
            self.store.apply_approval(
                self.aisha.id, req["request_id"], [{"share_id": wb["id"], "decision": "approve"}]
            )
        )

        clar = asyncio.run(
            self.store.request_clarification_by_adviser(
                "ADV-MEERA-S",
                req["request_id"],
                "Please confirm if mornings or afternoons work best.",
            )
        )
        self.assertEqual(clar["status"], "clarification_requested")

        resub = asyncio.run(
            self.store.apply_approval(
                self.aisha.id,
                req["request_id"],
                [
                    {
                        "share_id": wb["id"],
                        "decision": "approve",
                        "edited_text": "Mornings IST work best for me.",
                    }
                ],
            )
        )
        self.assertFalse(resub["safety_triggered"])
        wl_done = asyncio.run(
            self.store.approve_waitlist_by_adviser("ADV-MEERA-S", req["request_id"])
        )
        self.assertEqual(wl_done["waitlist_status"], "waiting")


if __name__ == "__main__":
    unittest.main()
