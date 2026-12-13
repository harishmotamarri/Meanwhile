from __future__ import annotations

import threading
import uuid
from dataclasses import dataclass, field
from datetime import UTC, datetime, timedelta
from typing import Any

from app.ai_support import (
    CLARIFICATION_QUESTION_MESSAGE,
    DEFAULT_AI_SUPPORT_THRESHOLD,
    POLITE_REFUSAL_MESSAGE,
    evaluate_pathway_recommendation,
    generate_ai_support_reply,
    validate_topic_relevance,
)
from app.assignment import (
    AdviserCalendarProfile,
    auto_assign_prioritized_queue,
    compute_adviser_workloads,
    reassign_task_ownership,
    select_adviser_for_task,
)
from app.audit import AppendOnlyAuditChain
from app.clock import VirtualClock, add_working_days
from app.followup import (
    MAX_FOLLOWUP_QUESTIONS,
    build_complete_intake_context,
    generate_followup_questions,
)
from app.intelligence import analyze_student_text, analyze_student_text_with_groq
from app.prioritization import (
    StudentPriorityEvaluation,
    compute_student_fingerprint,
    evaluate_student_priority,
)
from app.safety import URGENT_HELPLINES, evaluate_safety
from app.sn_adapter import SnAdapter
from app.splitter import (
    SplitOutput,
    rule_based_split,
    sanitize_department_draft,
    split_student_request,
)


@dataclass
class UserRec:
    id: str
    student_ref: str
    display_name: str
    email: str
    role: str
    is_minor: bool


@dataclass
class ShareRec:
    id: str
    request_id: str
    user_id: str
    recipient_code: str
    category: str
    draft_text: str
    approved_text: str | None = None
    status: str = "pending_approval"
    send_to_servicenow: bool = True
    sn_sys_id: str | None = None
    sn_number: str | None = None
    decline_reason: str | None = None
    clarification_note: str | None = None
    clarification_requested_at: datetime | None = None
    sla_due_at: datetime | None = None
    last_dept_update_at: datetime | None = None
    escalated_at: datetime | None = None
    approved_at: datetime | None = None
    sent_at: datetime | None = None


@dataclass
class RequestRec:
    id: str
    user_id: str
    raw_text: str
    safety_flagged: bool
    status: str
    share_ids: list[str]
    created_at: datetime
    updated_at: datetime
    risk_level: str = "low"
    risk_priority: str = "standard"
    risk_basis: list[str] = field(default_factory=list)
    availability_shared: bool = False
    scheduling_note: str | None = None
    clarification_data: dict[str, Any] | None = None
    selected_pathway: str | None = None
    recommended_pathway: str | None = None
    pathway_threshold_used: int | None = None


@dataclass
class AiSupportConversationRec:
    id: str
    request_id: str
    user_id: str
    selected_pathway: str
    threshold_used: int
    status: str  # active | completed | escalated_human | escalated_safety
    human_escalated: bool
    messages: list[dict[str, Any]]
    created_at: datetime
    updated_at: datetime


@dataclass
class ClarificationSessionRec:
    id: str
    user_id: str
    initial_text: str
    questions: list[dict[str, Any]]
    answers: list[dict[str, Any]]
    completion_status: (
        str  # awaiting_clarification | ready_for_intake | completed | safety_triggered
    )
    reason: str
    used_fallback: bool
    final_request_id: str | None = None
    created_at: datetime | None = None
    updated_at: datetime | None = None


@dataclass
class WaitlistEntryRec:
    id: str
    user_id: str
    joined_at: datetime
    status: str  # awaiting_approval | waiting | offered | booked | withdrawn
    worse_flag: bool = False
    worse_flagged_at: datetime | None = None
    adviser_priority: str = "standard"  # standard | high
    adviser_approved_at: datetime | None = None
    adviser_approved_by: str | None = None
    last_checkin_mood: str | None = None
    last_checkin_at: datetime | None = None
    next_checkin_due_at: datetime | None = None
    reminder_sent_at: datetime | None = None
    withdrawn_at: datetime | None = None
    withdrawal_reason: str | None = None

    @property
    def tier(self) -> int:
        return 1 if (self.worse_flag or self.adviser_priority == "high") else 2


@dataclass
class SlotRec:
    id: str
    counsellor_label: str
    starts_at: datetime
    ends_at: datetime
    day_of_week: int
    block_code: str
    status: str  # open | held | booked | released
    held_by_user_id: str | None = None
    booked_by_user_id: str | None = None
    sn_slot_id: str = ""


@dataclass
class OfferRec:
    id: str
    slot_id: str
    user_id: str
    waitlist_entry_id: str
    cascade_depth: int
    status: str  # pending | accepted | declined | expired
    offered_at: datetime
    expires_at: datetime
    responded_at: datetime | None = None


@dataclass
class CheckinRec:
    id: str
    user_id: str
    mood: str
    note_text: str | None
    safety_flagged: bool
    created_at: datetime


@dataclass
class BriefRec:
    id: str
    user_id: str
    slot_id: str
    draft_text: str
    approved_text: str | None = None
    status: str = "draft"  # draft | approved | withheld | sent
    approved_at: datetime | None = None
    sent_at: datetime | None = None
    created_at: datetime | None = None


@dataclass
class NotificationRec:
    id: str
    user_id: str
    kind: str
    title: str
    body: str
    read_at: datetime | None
    created_at: datetime


@dataclass
class SupportItemRec:
    id: str
    category: str
    title: str
    description: str
    contact_label: str
    contact_value: str
    is_urgent: bool
    is_placeholder: bool
    sort_order: int


class MeanwhileStore:
    """Thread-safe state store enforcing Supabase RPC & immutability contracts."""

    def __init__(
        self,
        *,
        clock: VirtualClock,
        sn_adapter: SnAdapter,
        groq_mode: str = "mock",
        groq_api_key: str = "",
        groq_model: str = "openai/gpt-oss-120b",
        groq_timeout_seconds: float = 8.0,
    ) -> None:
        self._lock = threading.RLock()
        self.clock = clock
        self.sn = sn_adapter
        self.groq_mode = groq_mode
        self.groq_api_key = groq_api_key
        self.groq_model = groq_model
        self.groq_timeout_seconds = groq_timeout_seconds
        self.audit = AppendOnlyAuditChain()

        self.users: dict[str, UserRec] = {}
        self.users_by_ref: dict[str, UserRec] = {}
        self.requests: dict[str, RequestRec] = {}
        self.clarification_sessions: dict[str, ClarificationSessionRec] = {}
        self._submission_request_map: dict[tuple[str, str], dict[str, Any]] = {}
        self.shares: dict[str, ShareRec] = {}
        self.waitlist: dict[str, WaitlistEntryRec] = {}
        self.availability: dict[str, dict[tuple[int, str], bool]] = {}
        self.scheduling_notes: dict[str, str] = {}
        self.slots: dict[str, SlotRec] = {}
        self.offers: dict[str, OfferRec] = {}
        self.checkins: list[CheckinRec] = []
        self.briefs: dict[str, BriefRec] = {}
        self.notifications: list[NotificationRec] = []
        self.support_items: list[SupportItemRec] = []
        self._priority_cache: dict[str, StudentPriorityEvaluation] = {}
        self.adviser_calendars: dict[str, AdviserCalendarProfile] = {}
        self._assignment_rr_index: int = 0
        self.ai_support_threshold: int = DEFAULT_AI_SUPPORT_THRESHOLD
        self.ai_support_threshold_updated_at: datetime | None = None
        self.ai_support_threshold_updated_by: str | None = None
        self.ai_support_threshold_history: list[dict[str, Any]] = []
        self.ai_support_conversations: dict[str, AiSupportConversationRec] = {}
        self._ai_message_dedup: dict[tuple[str, str], dict[str, Any]] = {}

        self.seed()

    def seed(self) -> None:
        with self._lock:
            base_now = datetime(2026, 12, 11, 4, 0, 0, tzinfo=UTC)
            self.clock.reset(base_now)
            self.sn.reset()
            self.audit.clear_for_demo_reset()

            self.users.clear()
            self.users_by_ref.clear()
            self.requests.clear()
            self.clarification_sessions.clear()
            self._submission_request_map.clear()
            self.shares.clear()
            self.waitlist.clear()
            self.availability.clear()
            self.scheduling_notes.clear()
            self.slots.clear()
            self.offers.clear()
            self.checkins.clear()
            self.briefs.clear()
            self.notifications.clear()
            self.support_items.clear()
            self._priority_cache.clear()
            self.adviser_calendars.clear()
            self._assignment_rr_index = 0
            self.ai_support_threshold = DEFAULT_AI_SUPPORT_THRESHOLD
            self.ai_support_threshold_updated_at = base_now
            self.ai_support_threshold_updated_by = "system:seed"
            self.ai_support_threshold_history = []
            self.ai_support_conversations.clear()
            self._ai_message_dedup.clear()

            seeded_users = [
                UserRec(
                    "10000000-0000-0000-0000-000000000001",
                    "STU-AISHA",
                    "Aisha Khan",
                    "aisha.khan@university.edu",
                    "student",
                    False,
                ),
                UserRec(
                    "10000000-0000-0000-0000-000000000002",
                    "STU-ROHAN",
                    "Rohan Verma",
                    "rohan.verma@university.edu",
                    "student",
                    False,
                ),
                UserRec(
                    "10000000-0000-0000-0000-000000000003",
                    "STU-MEERA",
                    "Meera Nair",
                    "meera.nair@university.edu",
                    "student",
                    False,
                ),
                UserRec(
                    "10000000-0000-0000-0000-000000000004",
                    "STU-KABIR",
                    "Kabir Mehta",
                    "kabir.mehta@university.edu",
                    "student",
                    True,
                ),
                UserRec(
                    "10000000-0000-0000-0000-000000000005",
                    "STU-PRIYA",
                    "Priya Iyer",
                    "priya.iyer@university.edu",
                    "student",
                    False,
                ),
                UserRec(
                    "10000000-0000-0000-0000-000000000006",
                    "STU-DEV",
                    "Dev Kulkarni",
                    "dev.kulkarni@university.edu",
                    "student",
                    False,
                ),
                UserRec(
                    "10000000-0000-0000-0000-000000000007",
                    "STU-ANANYA",
                    "Ananya Sen",
                    "ananya.sen@university.edu",
                    "student",
                    False,
                ),
                UserRec(
                    "10000000-0000-0000-0000-000000000008",
                    "STU-ZOYA",
                    "Zoya Siddiqui",
                    "zoya.siddiqui@university.edu",
                    "student",
                    False,
                ),
                UserRec(
                    "10000000-0000-0000-0000-000000000009",
                    "STU-ADITHYASAI",
                    "Adithyasai",
                    "adithyasai@university.edu",
                    "student",
                    False,
                ),
                UserRec(
                    "10000000-0000-0000-0000-000000000099",
                    "ADV-MEERA-S",
                    "Meera Sharma (Adviser)",
                    "adviser.wellbeing@university.edu",
                    "adviser",
                    False,
                ),
                UserRec(
                    "10000000-0000-0000-0000-000000000098",
                    "ADV-ARJUN-K",
                    "Arjun Kapoor (Adviser)",
                    "arjun.kapoor@university.edu",
                    "adviser",
                    False,
                ),
                UserRec(
                    "10000000-0000-0000-0000-000000000097",
                    "ADV-SNEHA-R",
                    "Sneha Rao (Adviser)",
                    "sneha.rao@university.edu",
                    "adviser",
                    False,
                ),
            ]
            for u in seeded_users:
                self.users[u.id] = u
                self.users_by_ref[u.student_ref] = u
                self.availability[u.id] = {
                    (d, b): False for d in range(1, 6) for b in ("morning", "midday", "afternoon")
                }
                if u.role == "adviser":
                    self.adviser_calendars[u.student_ref] = AdviserCalendarProfile(
                        adviser_ref=u.student_ref,
                        display_name=u.display_name,
                        is_available_for_assignment=True,
                        duty_team=True,
                        max_concurrent_tasks=12,
                        available_blocks={
                            (d, b): True
                            for d in range(1, 6)
                            for b in ("morning", "midday", "afternoon")
                        },
                    )

            # Default availability for waiting students
            for uid in (
                "10000000-0000-0000-0000-000000000001",
                "10000000-0000-0000-0000-000000000002",
                "10000000-0000-0000-0000-000000000003",
                "10000000-0000-0000-0000-000000000004",
                "10000000-0000-0000-0000-000000000005",
                "10000000-0000-0000-0000-000000000006",
                "10000000-0000-0000-0000-000000000007",
            ):
                self.availability[uid][(1, "morning")] = True
                self.availability[uid][(2, "midday")] = True
                self.availability[uid][(3, "morning")] = True

            # Seed waitlist entries (Aisha joins awaiting_approval when she approves her wellbeing share)
            wl_defs = [
                ("10000000-0000-0000-0000-000000000002", -10, "waiting", False, "standard"),
                ("10000000-0000-0000-0000-000000000003", -9, "waiting", False, "high"),
                ("10000000-0000-0000-0000-000000000004", -8, "waiting", False, "standard"),
                ("10000000-0000-0000-0000-000000000005", -7, "waiting", False, "standard"),
                ("10000000-0000-0000-0000-000000000008", -4, "booked", False, "standard"),
            ]
            for uid, day_off, st, wf, ap in wl_defs:
                joined = base_now + timedelta(days=day_off)
                self.waitlist[uid] = WaitlistEntryRec(
                    id=str(uuid.uuid4()),
                    user_id=uid,
                    joined_at=joined,
                    status=st,
                    worse_flag=wf,
                    adviser_priority=ap,
                    adviser_approved_at=joined,
                    adviser_approved_by="ADV-MEERA-S",
                    last_checkin_mood="same",
                    last_checkin_at=joined,
                    next_checkin_due_at=joined + timedelta(days=7),
                )

            slot_specs = [
                (
                    "30000000-0000-0000-0000-000000000001",
                    "Counsellor A",
                    "2026-12-14T04:00:00Z",
                    1,
                    "morning",
                    "booked",
                    "10000000-0000-0000-0000-000000000008",
                    "SN-SLOT-001",
                ),
                (
                    "30000000-0000-0000-0000-000000000002",
                    "Counsellor B",
                    "2026-12-14T07:30:00Z",
                    1,
                    "midday",
                    "booked",
                    "10000000-0000-0000-0000-000000000008",
                    "SN-SLOT-002",
                ),
                (
                    "30000000-0000-0000-0000-000000000003",
                    "Counsellor A",
                    "2026-12-15T04:30:00Z",
                    2,
                    "morning",
                    "booked",
                    "10000000-0000-0000-0000-000000000008",
                    "SN-SLOT-003",
                ),
                (
                    "30000000-0000-0000-0000-000000000004",
                    "Counsellor C",
                    "2026-12-15T10:00:00Z",
                    2,
                    "afternoon",
                    "booked",
                    "10000000-0000-0000-0000-000000000008",
                    "SN-SLOT-004",
                ),
                (
                    "30000000-0000-0000-0000-000000000005",
                    "Counsellor B",
                    "2026-12-16T04:00:00Z",
                    3,
                    "morning",
                    "booked",
                    "10000000-0000-0000-0000-000000000008",
                    "SN-SLOT-005",
                ),
                (
                    "30000000-0000-0000-0000-000000000006",
                    "Counsellor A",
                    "2026-12-16T07:00:00Z",
                    3,
                    "midday",
                    "booked",
                    "10000000-0000-0000-0000-000000000008",
                    "SN-SLOT-006",
                ),
                (
                    "30000000-0000-0000-0000-000000000007",
                    "Counsellor C",
                    "2026-12-17T04:30:00Z",
                    4,
                    "morning",
                    "booked",
                    "10000000-0000-0000-0000-000000000008",
                    "SN-SLOT-007",
                ),
                (
                    "30000000-0000-0000-0000-000000000008",
                    "Counsellor B",
                    "2026-12-17T10:30:00Z",
                    4,
                    "afternoon",
                    "booked",
                    "10000000-0000-0000-0000-000000000008",
                    "SN-SLOT-008",
                ),
                (
                    "30000000-0000-0000-0000-000000000009",
                    "Counsellor A",
                    "2026-12-18T04:00:00Z",
                    5,
                    "morning",
                    "booked",
                    "10000000-0000-0000-0000-000000000008",
                    "SN-SLOT-009",
                ),
                (
                    "30000000-0000-0000-0000-000000000010",
                    "Counsellor C",
                    "2026-12-18T07:30:00Z",
                    5,
                    "midday",
                    "booked",
                    "10000000-0000-0000-0000-000000000008",
                    "SN-SLOT-010",
                ),
                (
                    "30000000-0000-0000-0000-000000000011",
                    "Counsellor B",
                    "2026-12-21T04:30:00Z",
                    1,
                    "morning",
                    "open",
                    None,
                    "SN-SLOT-011",
                ),
                (
                    "30000000-0000-0000-0000-000000000012",
                    "Counsellor A",
                    "2026-12-22T07:00:00Z",
                    2,
                    "midday",
                    "open",
                    None,
                    "SN-SLOT-012",
                ),
            ]
            for sid, label, start_iso, dow, blk, st, booked_uid, sn_id in slot_specs:
                starts = datetime.fromisoformat(start_iso.replace("Z", "+00:00"))
                self.slots[sid] = SlotRec(
                    id=sid,
                    counsellor_label=label,
                    starts_at=starts,
                    ends_at=starts + timedelta(minutes=50),
                    day_of_week=dow,
                    block_code=blk,
                    status=st,
                    booked_by_user_id=booked_uid,
                    sn_slot_id=sn_id,
                )

            support_specs = [
                (
                    "40000000-0000-0000-0000-000000000001",
                    "wellbeing",
                    "Campus Drop-in Listening Room",
                    "Quiet 20-minute non-clinical listening sessions on weekdays without a referral.",
                    "Student Union Block B, Room 102",
                    "+91-80-2345-6101",
                    False,
                    1,
                ),
                (
                    "40000000-0000-0000-0000-000000000002",
                    "academic",
                    "Academic Mitigating Circumstances Desk",
                    "Request assignment extensions or exam adjustments with minimal paperwork.",
                    "Academic Registry, Ground Floor",
                    "academic.support@university.edu",
                    False,
                    2,
                ),
                (
                    "40000000-0000-0000-0000-000000000003",
                    "finance",
                    "Student Hardship & Fee Deferral Office",
                    "Confidential short-term bursaries and tuition instalment options.",
                    "Student Finance Counter, Admin Wing",
                    "finance.aid@university.edu",
                    False,
                    3,
                ),
                (
                    "40000000-0000-0000-0000-000000000004",
                    "accommodation",
                    "Hostel & Housing Warden Desk",
                    "Room changes, quiet-floor requests, and off-campus housing guidance.",
                    "Residential Life Office, Block A",
                    "housing.warden@university.edu",
                    False,
                    4,
                ),
                (
                    "40000000-0000-0000-0000-000000000005",
                    "peer",
                    "Peer Listener Circle",
                    "Trained senior student volunteers for evening study and settling-in chats.",
                    "Tue & Thu 18:00–19:30 IST · Library Annex",
                    "peer.circle@university.edu",
                    False,
                    5,
                ),
                (
                    "40000000-0000-0000-0000-000000000006",
                    "wellbeing",
                    "Guided Breathing & Sleep Audio Library",
                    "Offline-friendly 5-minute 4-7-8 grounding and wind-down exercises while you wait.",
                    "Student Wellbeing Quiet Pod, Room B14",
                    "wellness.library@university.edu",
                    False,
                    6,
                ),
                (
                    "40000000-0000-0000-0000-000000000007",
                    "other",
                    "International & First-Gen Student Cell",
                    "Help with documentation, local transit, and campus orientation.",
                    "Student Hub Room 104",
                    "student.hub@university.edu",
                    False,
                    7,
                ),
                (
                    "40000000-0000-0000-0000-000000000008",
                    "urgent",
                    "Campus 24/7 Duty Security & Care Line",
                    "Immediate on-campus safety escort and urgent after-hours care.",
                    "Main Gate Desk (24/7)",
                    "+91-80-2345-0112",
                    True,
                    8,
                ),
            ]
            for sid, cat, title, desc, clbl, cval, urg, order in support_specs:
                self.support_items.append(
                    SupportItemRec(
                        id=sid,
                        category=cat,
                        title=title,
                        description=desc,
                        contact_label=clbl,
                        contact_value=cval,
                        is_urgent=urg,
                        is_placeholder=False,
                        sort_order=order,
                    )
                )

            self.audit.append(
                occurred_at=self.clock.now(),
                actor_ref="system:seed",
                action="demo.reset",
                entity_type="system",
                entity_id="seed-v1",
                metadata={"students": len(self.users), "slots": len(self.slots)},
            )
            self.recalculate_all_priorities(force=True)

    def _add_notification(self, user_id: str, kind: str, title: str, body: str) -> NotificationRec:
        rec = NotificationRec(
            id=str(uuid.uuid4()),
            user_id=user_id,
            kind=kind,
            title=title,
            body=body,
            read_at=None,
            created_at=self.clock.now(),
        )
        self.notifications.append(rec)
        return rec

    def _student_approved_wellbeing_context(self, user_id: str) -> str:
        approved_wb = [
            s
            for s in self.shares.values()
            if s.user_id == user_id
            and s.recipient_code == "wellbeing"
            and s.approved_text
            and s.status in ("approved", "sent")
        ]
        approved_wb.sort(
            key=lambda s: s.approved_at or datetime.min.replace(tzinfo=UTC), reverse=True
        )
        if approved_wb and approved_wb[0].approved_text:
            return f"Previously approved wellbeing context: {approved_wb[0].approved_text}"
        return "No prior student-approved wellbeing text on file (raw unapproved draft withheld per privacy policy)."

    async def _trigger_critical_safety_alert(
        self, *, user_id: str, source: str, entity_id: str, now: datetime
    ) -> dict[str, Any]:
        user = self.users[user_id]
        approved_ctx = self._student_approved_wellbeing_context(user_id)
        ctx = (
            f"Urgent help screen displayed ({source}) at {now.isoformat()}. "
            "Immediate wellbeing outreach protocol active (112 / Tele-MANAS / KIRAN shown to student). "
            f"{approved_ctx}"
        )
        return await self.sn.create_task(
            trigger_key=f"critical_alert:{source}:{entity_id}",
            category="critical_alert",
            priority="critical_p1",
            student_ref=user.student_ref,
            user_id=user_id,
            request_id=entity_id if source in ("intake", "approval_edit") else None,
            title=f"CRITICAL P1 Alert ({source}): {user.student_ref}",
            approved_context=ctx,
            sla_due_at=now + timedelta(minutes=15),
            now=now,
        )

    async def start_clarification(
        self,
        user_id: str,
        raw_text: str,
    ) -> dict[str, Any]:
        now = self.clock.now()
        safety = evaluate_safety(raw_text)
        if safety.triggered:
            # Deterministic safety workflow runs immediately without waiting for clarification
            return await self.create_request(user_id, raw_text)

        gen_res, used_fallback = await generate_followup_questions(
            initial_message=raw_text,
            qa_history=[],
            groq_mode=self.groq_mode,
            groq_api_key=self.groq_api_key,
            groq_model=self.groq_model,
            timeout_seconds=self.groq_timeout_seconds,
        )
        questions_payload = [q.model_dump() for q in gen_res.questions[:MAX_FOLLOWUP_QUESTIONS]]
        with self._lock:
            session_id = str(uuid.uuid4())
            session = ClarificationSessionRec(
                id=session_id,
                user_id=user_id,
                initial_text=raw_text.strip(),
                questions=questions_payload,
                answers=[],
                completion_status=gen_res.completion_status,
                reason=gen_res.reason,
                used_fallback=used_fallback,
                created_at=now,
                updated_at=now,
            )
            self.clarification_sessions[session_id] = session
            self.audit.append(
                occurred_at=now,
                actor_ref=self.users[user_id].student_ref,
                action="intake.clarification_started",
                entity_type="clarification_session",
                entity_id=session_id,
                metadata={
                    "needs_follow_up": gen_res.needs_follow_up,
                    "question_count": len(questions_payload),
                    "used_fallback": used_fallback,
                },
            )
            return {
                "safety_triggered": False,
                "session_id": session_id,
                "initial_text": session.initial_text,
                "needs_follow_up": gen_res.needs_follow_up,
                "reason": gen_res.reason,
                "questions": questions_payload,
                "answers": [],
                "completion_status": gen_res.completion_status,
                "used_fallback": used_fallback,
                "max_questions": MAX_FOLLOWUP_QUESTIONS,
            }

    async def step_clarification(
        self,
        user_id: str,
        session_id: str,
        *,
        answers: list[dict[str, Any]],
        finish_early: bool = False,
    ) -> dict[str, Any]:
        now = self.clock.now()
        with self._lock:
            session = self.clarification_sessions.get(session_id)
            if not session:
                raise KeyError("clarification_session_not_found")
            if session.user_id != user_id:
                raise PermissionError("clarification_forbidden")

            # Deterministic safety check on any new/edited student answer BEFORE LLM processing
            for item in answers:
                ans_text = str(item.get("answer") or "").strip()
                if ans_text and not item.get("skipped") and evaluate_safety(ans_text).triggered:
                    session.completion_status = "safety_triggered"
                    session.updated_at = now
                    combined_for_safety = f"{session.initial_text}\n{ans_text}"
                    return await self.create_request(user_id, combined_for_safety)

            by_qid: dict[str, dict[str, Any]] = {
                str(a["question_id"]): dict(a) for a in session.answers
            }
            for item in answers:
                qid = str(item["question_id"])
                skipped = bool(item.get("skipped", False))
                ans_text = None if skipped else (str(item.get("answer") or "").strip() or None)
                if not skipped and ans_text is None:
                    skipped = True
                by_qid[qid] = {
                    "question_id": qid,
                    "question": str(item.get("question", "")).strip(),
                    "answer": ans_text,
                    "skipped": skipped,
                }
            # Preserve question order
            ordered_ids = [str(q["id"]) for q in session.questions]
            ordered_answers: list[dict[str, Any]] = [
                by_qid[qid] for qid in ordered_ids if qid in by_qid
            ]
            for qid, val in by_qid.items():
                if qid not in ordered_ids:
                    ordered_answers.append(val)
            session.answers = ordered_answers[:MAX_FOLLOWUP_QUESTIONS]
            session.updated_at = now
            initial_text = session.initial_text
            qa_snapshot = list(session.answers)
            existing_q_count = len(session.questions)

        if finish_early or len(qa_snapshot) >= MAX_FOLLOWUP_QUESTIONS:
            with self._lock:
                session.completion_status = "ready_for_intake"
                session.reason = (
                    "Student chose to proceed to review."
                    if finish_early
                    else "Maximum follow-up limit reached."
                )
                return self.get_clarification_session(user_id, session_id)

        # Check if all currently generated questions have been answered/skipped
        answered_ids = {str(a["question_id"]) for a in qa_snapshot}
        pending_questions = [q for q in session.questions if str(q["id"]) not in answered_ids]
        if pending_questions:
            with self._lock:
                session.completion_status = "awaiting_clarification"
                return self.get_clarification_session(user_id, session_id)

        # Ask LLM if any further clarification is needed (within max 5 total)
        if existing_q_count >= MAX_FOLLOWUP_QUESTIONS:
            with self._lock:
                session.completion_status = "ready_for_intake"
                return self.get_clarification_session(user_id, session_id)

        gen_res, used_fallback = await generate_followup_questions(
            initial_message=initial_text,
            qa_history=qa_snapshot,
            groq_mode=self.groq_mode,
            groq_api_key=self.groq_api_key,
            groq_model=self.groq_model,
            timeout_seconds=self.groq_timeout_seconds,
        )
        with self._lock:
            existing_norms = {str(q["question"]).strip().lower() for q in session.questions}
            new_questions = [
                q.model_dump()
                for q in gen_res.questions
                if q.question.strip().lower() not in existing_norms
            ]
            remaining = max(0, MAX_FOLLOWUP_QUESTIONS - len(session.questions))
            to_add = new_questions[:remaining]
            if to_add:
                session.questions.extend(to_add)
                session.completion_status = "awaiting_clarification"
            else:
                session.completion_status = "ready_for_intake"
            session.reason = gen_res.reason
            session.used_fallback = session.used_fallback or used_fallback
            session.updated_at = now
            return self.get_clarification_session(user_id, session_id)

    def get_clarification_session(self, user_id: str, session_id: str) -> dict[str, Any]:
        with self._lock:
            session = self.clarification_sessions.get(session_id)
            if not session:
                raise KeyError("clarification_session_not_found")
            if session.user_id != user_id:
                raise PermissionError("clarification_forbidden")
            return {
                "safety_triggered": False,
                "session_id": session.id,
                "initial_text": session.initial_text,
                "needs_follow_up": session.completion_status == "awaiting_clarification",
                "reason": session.reason,
                "questions": session.questions,
                "answers": session.answers,
                "completion_status": session.completion_status,
                "used_fallback": session.used_fallback,
                "final_request_id": session.final_request_id,
                "max_questions": MAX_FOLLOWUP_QUESTIONS,
            }

    async def create_request(
        self,
        user_id: str,
        raw_text: str,
        *,
        availability_blocks: list[dict[str, Any]] | None = None,
        scheduling_note: str | None = None,
        clarification_session_id: str | None = None,
        clarification_answers: list[dict[str, Any]] | None = None,
        client_submission_id: str | None = None,
    ) -> dict[str, Any]:
        now = self.clock.now()
        with self._lock:
            if (
                client_submission_id
                and (user_id, client_submission_id) in self._submission_request_map
            ):
                return self._submission_request_map[(user_id, client_submission_id)]
            qa_history: list[dict[str, Any]] = []
            session: ClarificationSessionRec | None = None
            if clarification_session_id:
                session = self.clarification_sessions.get(clarification_session_id)
                if session and session.user_id != user_id:
                    raise PermissionError("clarification_forbidden")
                if (
                    session
                    and session.final_request_id
                    and session.final_request_id in self.requests
                ):
                    existing_req = self.requests[session.final_request_id]
                    return {
                        "safety_triggered": existing_req.safety_flagged,
                        "request_id": existing_req.id,
                        "status": existing_req.status,
                        "shares": [
                            self._serialize_share(self.shares[sid])
                            for sid in existing_req.share_ids
                            if sid in self.shares
                        ],
                    }
                if session:
                    qa_history = list(session.answers)
            if clarification_answers is not None:
                qa_history = [
                    {
                        "question_id": str(a["question_id"]),
                        "question": str(a.get("question", "")).strip(),
                        "answer": (
                            None
                            if a.get("skipped")
                            else (str(a.get("answer") or "").strip() or None)
                        ),
                        "skipped": bool(a.get("skipped", False))
                        or not bool(str(a.get("answer") or "").strip()),
                    }
                    for a in clarification_answers[:MAX_FOLLOWUP_QUESTIONS]
                ]

        complete_context = build_complete_intake_context(raw_text, qa_history)
        safety = evaluate_safety(raw_text)
        if not safety.triggered:
            for item in qa_history:
                ans = str(item.get("answer") or "").strip()
                if ans and not item.get("skipped") and evaluate_safety(ans).triggered:
                    safety = evaluate_safety(ans)
                    break

        with self._lock:
            user_checkins = [c for c in self.checkins if c.user_id == user_id]
        if safety.triggered:
            intelligence = analyze_student_text(complete_context, user_checkins)
        else:
            intelligence = await analyze_student_text_with_groq(
                complete_context,
                user_checkins,
                groq_mode=self.groq_mode,
                groq_api_key=self.groq_api_key,
                groq_model=self.groq_model,
                timeout_seconds=self.groq_timeout_seconds,
            )
        risk = intelligence["riskAssessment"]
        if safety.triggered:
            req_id = str(uuid.uuid4())
            with self._lock:
                self.requests[req_id] = RequestRec(
                    id=req_id,
                    user_id=user_id,
                    raw_text=raw_text,
                    safety_flagged=True,
                    status="urgent_triggered",
                    share_ids=[],
                    created_at=now,
                    updated_at=now,
                    risk_level=risk["level"],
                    risk_priority=risk["priority"],
                    risk_basis=risk["basis"],
                )
            await self._trigger_critical_safety_alert(
                user_id=user_id, source="intake", entity_id=req_id, now=now
            )
            with self._lock:
                eval_rec = self._recalculate_student_priority(user_id, now=now)
                if eval_rec is not None:
                    intelligence["priorityScore"] = eval_rec.score
                self.audit.append(
                    occurred_at=now,
                    actor_ref=self.users[user_id].student_ref,
                    action="safety.triggered",
                    entity_type="request",
                    entity_id=req_id,
                    metadata={"source": "intake", "p1_alert_created": True},
                )
            return {
                "safety_triggered": True,
                "urgent_helplines": URGENT_HELPLINES,
                "request_id": req_id,
                "intelligence": intelligence,
            }

        try:
            split_out: SplitOutput = await split_student_request(
                complete_context,
                groq_mode=self.groq_mode,
                groq_api_key=self.groq_api_key,
                groq_model=self.groq_model,
                timeout_seconds=self.groq_timeout_seconds,
            )
        except Exception:
            split_out = rule_based_split(complete_context)

        with self._lock:
            req_id = str(uuid.uuid4())
            clean_note = (scheduling_note or "").strip()[:200] or None
            has_selected_availability = False
            if availability_blocks is not None:
                grid = self.availability[user_id]
                for item in availability_blocks:
                    avail = bool(item["available"])
                    grid[(int(item["day_of_week"]), str(item["block_code"]))] = avail
                    if avail:
                        has_selected_availability = True
                self.audit.append(
                    occurred_at=now,
                    actor_ref=self.users[user_id].student_ref,
                    action="availability.updated",
                    entity_type="user",
                    entity_id=user_id,
                    metadata={
                        "selected_count": sum(1 for v in grid.values() if v),
                        "source": "intake",
                    },
                )
            else:
                has_selected_availability = any(self.availability.get(user_id, {}).values())

            if clean_note is not None:
                self.scheduling_notes[user_id] = clean_note

            share_ids: list[str] = []
            shares_payload: list[dict[str, Any]] = []
            for need in split_out.needs:
                share_id = str(uuid.uuid4())
                status = "signposted" if need.recipient_code == "other" else "pending_approval"
                share = ShareRec(
                    id=share_id,
                    request_id=req_id,
                    user_id=user_id,
                    recipient_code=need.recipient_code,
                    category=need.category,
                    draft_text=need.draft_text,
                    status=status,
                    send_to_servicenow=need.send_to_servicenow,
                )
                self.shares[share_id] = share
                share_ids.append(share_id)
                shares_payload.append(self._serialize_share(share))

            clarification_summary = (
                {
                    "initial_message": raw_text.strip(),
                    "qa": qa_history,
                    "skipped_count": sum(1 for item in qa_history if item.get("skipped")),
                    "primary_need": next(
                        (n.category for n in split_out.needs if n.recipient_code == "wellbeing"),
                        "Wellbeing support",
                    ),
                    "side_needs": [
                        {"recipient_code": n.recipient_code, "category": n.category}
                        for n in split_out.needs
                        if n.recipient_code != "wellbeing"
                    ],
                }
                if qa_history
                else None
            )
            self.requests[req_id] = RequestRec(
                id=req_id,
                user_id=user_id,
                raw_text=raw_text,
                safety_flagged=False,
                status="pending_consent",
                share_ids=share_ids,
                created_at=now,
                updated_at=now,
                risk_level=risk["level"],
                risk_priority=risk["priority"],
                risk_basis=risk["basis"],
                availability_shared=has_selected_availability or bool(clean_note),
                scheduling_note=clean_note or self.scheduling_notes.get(user_id),
                clarification_data=clarification_summary,
            )
            if session is not None:
                session.completion_status = "completed"
                session.final_request_id = req_id
                session.updated_at = now
            eval_rec = self._recalculate_student_priority(user_id, now=now)
            if eval_rec is not None:
                intelligence["priorityScore"] = eval_rec.score
            pathway_rec = evaluate_pathway_recommendation(
                eval_rec.score if eval_rec else None,
                self.ai_support_threshold,
            )
            self.requests[req_id].recommended_pathway = pathway_rec["recommended_pathway"]
            self.requests[req_id].pathway_threshold_used = pathway_rec["threshold_used"]
            self.audit.append(
                occurred_at=now,
                actor_ref=self.users[user_id].student_ref,
                action="request.created",
                entity_type="request",
                entity_id=req_id,
                metadata={"share_count": len(share_ids), "used_fallback": split_out.used_fallback},
            )
            result_payload = {
                "safety_triggered": False,
                "request_id": req_id,
                "status": "pending_consent",
                "used_fallback": split_out.used_fallback,
                "intelligence": intelligence,
                "shares": shares_payload,
                "pathway_recommendation": pathway_rec,
                "available_slots": self.get_available_slots_for_student(user_id),
            }
            if client_submission_id:
                self._submission_request_map[(user_id, client_submission_id)] = result_payload
            return result_payload

    async def apply_approval(
        self, user_id: str, request_id: str, decisions: list[dict[str, Any]]
    ) -> dict[str, Any]:
        now = self.clock.now()
        safety_hit = False
        with self._lock:
            req = self.requests.get(request_id)
            if not req or req.user_id != user_id:
                raise KeyError("request_not_found")

            # Re-run safety check on any edited text BEFORE saving or sending
            for dec in decisions:
                edited = dec.get("edited_text")
                if dec["decision"] == "approve" and edited:
                    safety = evaluate_safety(edited)
                    if safety.triggered:
                        req.safety_flagged = True
                        req.status = "urgent_triggered"
                        safety_hit = True
                        break

        if safety_hit:
            await self._trigger_critical_safety_alert(
                user_id=user_id, source="approval_edit", entity_id=request_id, now=now
            )
            with self._lock:
                self._recalculate_student_priority(user_id, now=now)
                self.audit.append(
                    occurred_at=now,
                    actor_ref=self.users[user_id].student_ref,
                    action="safety.triggered",
                    entity_type="request",
                    entity_id=request_id,
                    metadata={"source": "approval_edit", "p1_alert_created": True},
                )
            return {
                "safety_triggered": True,
                "urgent_helplines": URGENT_HELPLINES,
                "request_id": request_id,
            }

        with self._lock:
            req = self.requests[request_id]
            to_send: list[ShareRec] = []
            wellbeing_share_approved = False
            for dec in decisions:
                share = self.shares.get(dec["share_id"])
                if not share or share.request_id != request_id or share.user_id != user_id:
                    raise KeyError("share_not_found")
                is_clar_resubmit = share.status == "clarification_requested"
                if share.approved_at is not None and not is_clar_resubmit:
                    raise ValueError("approved_text_immutable")

                if dec["decision"] == "withhold":
                    share.status = "withheld"
                    share.clarification_note = None
                    self.audit.append(
                        occurred_at=now,
                        actor_ref=self.users[user_id].student_ref,
                        action="share.withheld",
                        entity_type="request_share",
                        entity_id=share.id,
                        metadata={"recipient_code": share.recipient_code},
                    )
                else:
                    text_to_approve = (dec.get("edited_text") or share.draft_text).strip()
                    if share.recipient_code in ("academic", "finance", "accommodation"):
                        text_to_approve = sanitize_department_draft(
                            share.recipient_code, text_to_approve
                        )
                        share.sla_due_at = add_working_days(now, 3)
                        share.last_dept_update_at = now
                    share.approved_text = text_to_approve[:500]
                    share.approved_at = now
                    share.status = "approved"
                    share.clarification_note = None
                    if share.recipient_code == "wellbeing":
                        wellbeing_share_approved = True
                    if share.send_to_servicenow and share.recipient_code != "other":
                        to_send.append(share)
                    if share.recipient_code == "wellbeing":
                        existing_wl = self.waitlist.get(user_id)
                        if not existing_wl or existing_wl.status == "withdrawn":
                            self.waitlist[user_id] = WaitlistEntryRec(
                                id=existing_wl.id if existing_wl else str(uuid.uuid4()),
                                user_id=user_id,
                                joined_at=now,
                                status="awaiting_approval",
                                adviser_priority=(
                                    "high" if req.risk_priority == "high" else "standard"
                                ),
                                last_checkin_mood=(
                                    existing_wl.last_checkin_mood if existing_wl else None
                                ),
                            )
                            self._add_notification(
                                user_id,
                                "waitlist_awaiting_approval",
                                "Shared for adviser review",
                                "A wellbeing adviser is reviewing your approved request before adding you to the counselling waiting list.",
                            )
                        elif is_clar_resubmit:
                            self._add_notification(
                                user_id,
                                "clarification_submitted",
                                "Updated note sent to adviser",
                                "Thank you for updating your wording. An adviser will review it shortly.",
                            )
                        elif req.risk_priority == "high" and existing_wl.status in (
                            "awaiting_approval",
                            "waiting",
                            "offered",
                        ):
                            existing_wl.adviser_priority = "high"
                    self.audit.append(
                        occurred_at=now,
                        actor_ref=self.users[user_id].student_ref,
                        action=(
                            "share.clarification_resubmitted"
                            if is_clar_resubmit
                            else "share.approved"
                        ),
                        entity_type="request_share",
                        entity_id=share.id,
                        metadata={"recipient_code": share.recipient_code},
                    )

            req_shares = [self.shares[sid] for sid in req.share_ids if sid in self.shares]
            approved_labels = [
                s.recipient_code for s in req_shares if s.status in ("approved", "sent")
            ]
            withheld_count = sum(1 for s in req_shares if s.status == "withheld")
            consent_summary = (
                f"Approved: {', '.join(approved_labels) or 'none'}; Kept private: {withheld_count}"
            )
            wl = self.waitlist.get(user_id)
            student_ref = self.users[user_id].student_ref
            if wellbeing_share_approved:
                adviser = self.users_by_ref.get("ADV-MEERA-S")
                if adviser:
                    self._add_notification(
                        adviser.id,
                        "student_request_review",
                        f"New student support request · {req.risk_level.title()} risk",
                        (
                            f"{student_ref} approved a wellbeing summary"
                            + (
                                " and shared appointment availability."
                                if req.availability_shared
                                else "."
                            )
                            + " Review the new item in the adviser work queue."
                        ),
                    )

        # Send approved shares outside lock to ServiceNow
        for share in to_send:
            if share.sn_sys_id:
                await self.sn.update_request_record(
                    share.sn_sys_id,
                    state=(
                        "awaiting_waitlist_approval"
                        if share.recipient_code == "wellbeing"
                        and wl
                        and wl.status == "awaiting_approval"
                        else "new"
                    ),
                    waitlist_status=wl.status if wl else "not_joined",
                    priority=wl.adviser_priority if wl else "standard",
                    clear_clarification_note=True,
                    approved_summary=share.approved_text or "",
                )
                with self._lock:
                    share.status = "sent"
                    share.sent_at = now
            else:
                sn_res = await self.sn.create_request_record(
                    student_ref=student_ref,
                    recipient_code=share.recipient_code,
                    approved_text=share.approved_text or "",
                    now=now,
                    waitlist_status=wl.status if wl else "not_joined",
                    priority=wl.adviser_priority if wl else "standard",
                    consent_summary=consent_summary,
                    last_checkin_mood=(
                        wl.last_checkin_mood if wl and wl.last_checkin_mood else "none"
                    ),
                )
                with self._lock:
                    share.sn_sys_id = sn_res["sys_id"]
                    share.sn_number = sn_res["number"]
                    share.status = "sent"
                    share.sent_at = now

            if share.recipient_code == "wellbeing":
                trigger_key = f"waitlist_review:{req.id}"
                existing_task = next(
                    (t for t in self.sn.tasks if t.get("trigger_key") == trigger_key), None
                )
                if existing_task:
                    self.sn.update_task(
                        existing_task["task_id"],
                        now=now,
                        status="open",
                        approved_context=share.approved_text or "",
                    )
                else:
                    adviser_task_priority = req.risk_priority
                    await self.sn.create_task(
                        trigger_key=trigger_key,
                        category="waitlist_review",
                        priority=adviser_task_priority,
                        student_ref=student_ref,
                        user_id=user_id,
                        request_id=req.id,
                        share_id=share.id,
                        sn_record_number=share.sn_number,
                        title=f"Waitlist review requested: {student_ref}",
                        approved_context=share.approved_text or "",
                        sla_due_at=add_working_days(now, 1),
                        now=now,
                    )

        with self._lock:
            shares = [self._serialize_share(self.shares[sid]) for sid in req.share_ids]
            if any(self.shares[sid].status in ("approved", "sent") for sid in req.share_ids):
                req.status = "approved"
            req.updated_at = now
            self._recalculate_student_priority(user_id, now=now)
            return {
                "safety_triggered": False,
                "request_id": req.id,
                "status": req.status,
                "shares": shares,
            }

    def delete_request(self, user_id: str, request_id: str) -> bool:
        now = self.clock.now()
        with self._lock:
            req = self.requests.get(request_id)
            if not req or req.user_id != user_id:
                return False
            for sid in req.share_ids:
                share = self.shares.get(sid)
                if share and share.approved_at is not None:
                    raise ValueError("cannot_delete_approved_request")
            for sid in req.share_ids:
                self.shares.pop(sid, None)
            del self.requests[request_id]
            self.audit.append(
                occurred_at=now,
                actor_ref=self.users[user_id].student_ref,
                action="request.deleted",
                entity_type="request",
                entity_id=request_id,
                metadata={},
            )
            return True

    def get_availability(self, user_id: str) -> list[dict[str, Any]]:
        with self._lock:
            grid = self.availability[user_id]
            return [
                {"day_of_week": d, "block_code": b, "available": grid[(d, b)]}
                for d in range(1, 6)
                for b in ("morning", "midday", "afternoon")
            ]

    def update_availability(
        self,
        user_id: str,
        blocks: list[dict[str, Any]],
        *,
        scheduling_note: str | None = None,
    ) -> list[dict[str, Any]]:
        now = self.clock.now()
        with self._lock:
            grid = self.availability[user_id]
            for item in blocks:
                grid[(int(item["day_of_week"]), str(item["block_code"]))] = bool(item["available"])
            if scheduling_note is not None:
                clean_note = scheduling_note.strip()[:200]
                if clean_note:
                    self.scheduling_notes[user_id] = clean_note
                else:
                    self.scheduling_notes.pop(user_id, None)
            self.audit.append(
                occurred_at=now,
                actor_ref=self.users[user_id].student_ref,
                action="availability.updated",
                entity_type="user",
                entity_id=user_id,
                metadata={"selected_count": sum(1 for v in grid.values() if v)},
            )
            return self.get_availability(user_id)

    async def submit_checkin(
        self, user_id: str, mood: str, note_text: str | None
    ) -> dict[str, Any]:
        now = self.clock.now()
        safety = evaluate_safety(note_text)
        if safety.triggered:
            chk_id = str(uuid.uuid4())
            with self._lock:
                self.checkins.append(
                    CheckinRec(
                        id=chk_id,
                        user_id=user_id,
                        mood=mood,
                        note_text=note_text,
                        safety_flagged=True,
                        created_at=now,
                    )
                )
            await self._trigger_critical_safety_alert(
                user_id=user_id, source="checkin", entity_id=chk_id, now=now
            )
            with self._lock:
                self._recalculate_student_priority(user_id, now=now)
                self.audit.append(
                    occurred_at=now,
                    actor_ref=self.users[user_id].student_ref,
                    action="safety.triggered",
                    entity_type="checkin",
                    entity_id=chk_id,
                    metadata={"source": "checkin", "p1_alert_created": True},
                )
            return {"safety_triggered": True, "urgent_helplines": URGENT_HELPLINES}

        with self._lock:
            wl = self.waitlist.get(user_id)
            if not wl:
                wl = WaitlistEntryRec(
                    id=str(uuid.uuid4()),
                    user_id=user_id,
                    joined_at=now,
                    status="waiting",
                )
                self.waitlist[user_id] = wl
            wl.last_checkin_at = now
            wl.last_checkin_mood = mood
            wl.next_checkin_due_at = now + timedelta(seconds=self.clock.checkin_interval_seconds())
            wl.reminder_sent_at = None
            if mood == "worse":
                wl.worse_flag = True
                wl.worse_flagged_at = now

            chk = CheckinRec(
                id=str(uuid.uuid4()),
                user_id=user_id,
                mood=mood,
                note_text=note_text,
                safety_flagged=False,
                created_at=now,
            )
            self.checkins.append(chk)
            self.audit.append(
                occurred_at=now,
                actor_ref=self.users[user_id].student_ref,
                action="checkin.submitted",
                entity_type="checkin",
                entity_id=chk.id,
                metadata={"mood": mood, "tier": wl.tier},
            )

        sla_task = None
        if mood == "worse":
            sla_task = await self.sn.create_worse_checkin_sla_task(
                student_ref=self.users[user_id].student_ref,
                user_id=user_id,
                checkin_id=chk.id,
                now=now,
            )
            with self._lock:
                self._add_notification(
                    user_id,
                    "worse_checkin_logged",
                    "We heard you — priority review requested",
                    "Your check-in has been noted so an adviser can review within 1 working day.",
                )

        user_checkins = [c for c in self.checkins if c.user_id == user_id]
        eval_rec = self._recalculate_student_priority(user_id, now=now)
        checkin_intelligence = analyze_student_text(
            note_text or "", user_checkins, current_mood=mood
        )
        if eval_rec is not None:
            checkin_intelligence["priorityScore"] = eval_rec.score
        return {
            "safety_triggered": False,
            "checkin_id": chk.id,
            "mood": mood,
            "tier": self.waitlist[user_id].tier,
            "sla_task": sla_task,
            "intelligence": checkin_intelligence,
        }

    def release_slot_and_offer(
        self, slot_id: str | None = None, cascade_depth: int = 1
    ) -> dict[str, Any]:
        now = self.clock.now()
        with self._lock:
            slot: SlotRec | None = None
            if slot_id:
                slot = self.slots.get(slot_id)
            else:
                # Pick first booked slot that matches a waiting Tier-1 or longest-waiting student
                for s in sorted(self.slots.values(), key=lambda x: x.starts_at):
                    if s.status in ("booked", "open", "released"):
                        slot = s
                        break
            if not slot:
                return {"created": False, "reason": "no_slot_found"}

            if slot.booked_by_user_id and slot.booked_by_user_id in self.waitlist:
                prev_wl = self.waitlist[slot.booked_by_user_id]
                if prev_wl.status == "booked":
                    prev_wl.status = "waiting"
            slot.booked_by_user_id = None
            slot.held_by_user_id = None
            slot.status = "released"

            self.audit.append(
                occurred_at=now,
                actor_ref="system:servicenow",
                action="slot.released",
                entity_type="slot",
                entity_id=slot.id,
                metadata={"day_of_week": slot.day_of_week, "block_code": slot.block_code},
            )
            return self._create_offer_locked(slot, now, cascade_depth)

    def _create_offer_locked(
        self, slot: SlotRec, now: datetime, cascade_depth: int
    ) -> dict[str, Any]:
        if cascade_depth > 3:
            slot.status = "open"
            slot.held_by_user_id = None
            return {"created": False, "reason": "cascade_exhausted"}

        already_offered_uids = {o.user_id for o in self.offers.values() if o.slot_id == slot.id}
        pending_offer_uids = {o.user_id for o in self.offers.values() if o.status == "pending"}

        eligible: list[WaitlistEntryRec] = []
        for wl in self.waitlist.values():
            if wl.status != "waiting":
                continue
            if wl.user_id in already_offered_uids or wl.user_id in pending_offer_uids:
                continue
            if not self.availability.get(wl.user_id, {}).get(
                (slot.day_of_week, slot.block_code), False
            ):
                continue
            eligible.append(wl)

        if not eligible:
            slot.status = "open"
            slot.held_by_user_id = None
            return {"created": False, "reason": "no_matching_student"}

        eligible.sort(key=lambda w: (w.tier, w.joined_at))
        chosen = eligible[0]

        offer_id = str(uuid.uuid4())
        ttl = self.clock.offer_ttl_seconds()
        offer = OfferRec(
            id=offer_id,
            slot_id=slot.id,
            user_id=chosen.user_id,
            waitlist_entry_id=chosen.id,
            cascade_depth=cascade_depth,
            status="pending",
            offered_at=now,
            expires_at=now + timedelta(seconds=ttl),
        )
        self.offers[offer_id] = offer
        slot.status = "held"
        slot.held_by_user_id = chosen.user_id
        chosen.status = "offered"

        self._add_notification(
            chosen.user_id,
            "slot_offer",
            "An earlier session slot opened up",
            "You have a temporary hold on an open slot matching your availability.",
        )
        self.audit.append(
            occurred_at=now,
            actor_ref="system:scheduler",
            action="offer.created",
            entity_type="offer",
            entity_id=offer.id,
            metadata={"slot_id": slot.id, "cascade_depth": cascade_depth, "tier": chosen.tier},
        )
        return {
            "created": True,
            "offer_id": offer.id,
            "slot_id": slot.id,
            "user_id": chosen.user_id,
            "student_ref": self.users[chosen.user_id].student_ref,
            "cascade_depth": cascade_depth,
            "expires_at": offer.expires_at.isoformat(),
        }

    def accept_offer(self, user_id: str, offer_id: str) -> dict[str, Any]:
        now = self.clock.now()
        with self._lock:
            offer = self.offers.get(offer_id)
            if not offer or offer.user_id != user_id:
                raise KeyError("offer_not_found")
            if offer.status != "pending" or offer.expires_at <= now:
                if offer.status == "pending" and offer.expires_at <= now:
                    offer.status = "expired"
                    offer.responded_at = now
                return {"ok": False, "error": "offer_expired"}

            # Unique partial constraint check: ensure no other accepted offer exists for slot
            for other in self.offers.values():
                if other.slot_id == offer.slot_id and other.status == "accepted":
                    return {"ok": False, "error": "offer_expired"}

            offer.status = "accepted"
            offer.responded_at = now
            slot = self.slots[offer.slot_id]
            slot.status = "booked"
            slot.held_by_user_id = None
            slot.booked_by_user_id = user_id

            wl = self.waitlist[user_id]
            wl.status = "booked"

            # Create T-48h brief immediately if within 48h, else scheduler creates at T-48h
            if slot.starts_at - timedelta(seconds=self.clock.brief_lead_seconds()) <= now:
                self._ensure_brief_for_slot_locked(user_id, slot, now)

            self._add_notification(
                user_id,
                "slot_booked",
                "Session confirmed",
                f"Your session with {slot.counsellor_label} is confirmed.",
            )
            student_ref = self.users[user_id].student_ref
            for u in self.users.values():
                if u.role == "adviser":
                    self._add_notification(
                        u.id,
                        "slot_offer_accepted",
                        f"Appointment confirmed · {student_ref}",
                        f"{student_ref} accepted the offered slot with {slot.counsellor_label}.",
                    )
            self.audit.append(
                occurred_at=now,
                actor_ref=self.users[user_id].student_ref,
                action="offer.accepted",
                entity_type="offer",
                entity_id=offer.id,
                metadata={"slot_id": slot.id},
            )
            return {"ok": True, "offer_id": offer.id, "slot_id": slot.id}

    def decline_or_expire_offer(
        self, offer_id: str, action: str, actor_user_id: str | None = None
    ) -> dict[str, Any]:
        now = self.clock.now()
        with self._lock:
            offer = self.offers.get(offer_id)
            if not offer:
                raise KeyError("offer_not_found")
            if actor_user_id is not None and offer.user_id != actor_user_id:
                raise KeyError("offer_not_found")
            if offer.status != "pending":
                return {"ok": False, "error": "offer_not_pending"}

            offer.status = action
            offer.responded_at = now
            wl = self.waitlist.get(offer.user_id)
            if wl and wl.status == "offered":
                wl.status = "waiting"

            self.audit.append(
                occurred_at=now,
                actor_ref=(
                    self.users[offer.user_id].student_ref if actor_user_id else "system:scheduler"
                ),
                action=f"offer.{action}",
                entity_type="offer",
                entity_id=offer.id,
                metadata={"slot_id": offer.slot_id, "cascade_depth": offer.cascade_depth},
            )
            slot = self.slots[offer.slot_id]
            if action == "declined":
                student_ref = self.users[offer.user_id].student_ref
                for u in self.users.values():
                    if u.role == "adviser":
                        self._add_notification(
                            u.id,
                            "slot_offer_declined",
                            f"Appointment slot declined · {student_ref}",
                            f"{student_ref} declined the offered slot; slot rescue continues.",
                        )
            cascade = self._create_offer_locked(slot, now, offer.cascade_depth + 1)
            return {"ok": True, "action": action, "cascade": cascade}

    def _ensure_brief_for_slot_locked(self, user_id: str, slot: SlotRec, now: datetime) -> BriefRec:
        for b in self.briefs.values():
            if b.user_id == user_id and b.slot_id == slot.id:
                return b
        recent_moods = [c.mood for c in self.checkins if c.user_id == user_id]
        latest_mood = recent_moods[-1] if recent_moods else "steady"
        draft = (
            f"Pre-session note for {self.users[user_id].display_name}: "
            f"recent check-in felt '{latest_mood}'. Ready for an initial listening conversation."
        )[:500]
        brief = BriefRec(
            id=str(uuid.uuid4()),
            user_id=user_id,
            slot_id=slot.id,
            draft_text=draft,
            created_at=now,
        )
        self.briefs[brief.id] = brief
        self._add_notification(
            user_id,
            "brief_ready",
            "Review your pre-session brief",
            "You can edit, approve, or withhold this note before it is shared with your counsellor.",
        )
        self.audit.append(
            occurred_at=now,
            actor_ref="system:scheduler",
            action="brief.drafted",
            entity_type="brief",
            entity_id=brief.id,
            metadata={"slot_id": slot.id},
        )
        return brief

    async def update_brief(self, user_id: str, brief_id: str, draft_text: str) -> dict[str, Any]:
        now = self.clock.now()
        safety = evaluate_safety(draft_text)
        if safety.triggered:
            await self._trigger_critical_safety_alert(
                user_id=user_id, source="brief_edit", entity_id=brief_id, now=now
            )
            with self._lock:
                self.audit.append(
                    occurred_at=now,
                    actor_ref=self.users[user_id].student_ref,
                    action="safety.triggered",
                    entity_type="brief",
                    entity_id=brief_id,
                    metadata={"source": "brief_edit", "p1_alert_created": True},
                )
            return {"safety_triggered": True, "urgent_helplines": URGENT_HELPLINES}

        with self._lock:
            brief = self.briefs.get(brief_id)
            if not brief or brief.user_id != user_id:
                raise KeyError("brief_not_found")
            if brief.approved_at is not None:
                raise ValueError("approved_text_immutable")
            brief.draft_text = draft_text.strip()[:500]
            return {"safety_triggered": False, "brief": self._serialize_brief(brief)}

    async def approve_brief(self, user_id: str, brief_id: str) -> dict[str, Any]:
        now = self.clock.now()
        with self._lock:
            brief = self.briefs.get(brief_id)
            if not brief or brief.user_id != user_id:
                raise KeyError("brief_not_found")
            if brief.approved_at is not None:
                raise ValueError("approved_text_immutable")
            safety = evaluate_safety(brief.draft_text)
            if safety.triggered:
                return {"safety_triggered": True, "urgent_helplines": URGENT_HELPLINES}
            brief.approved_text = brief.draft_text
            brief.approved_at = now
            brief.status = "approved"
            self.audit.append(
                occurred_at=now,
                actor_ref=self.users[user_id].student_ref,
                action="brief.approved",
                entity_type="brief",
                entity_id=brief.id,
                metadata={"slot_id": brief.slot_id},
            )
            slot_id = brief.slot_id
            approved_text = brief.approved_text

        await self.sn.deliver_approved_brief(
            student_ref=self.users[user_id].student_ref,
            slot_id=slot_id,
            approved_text=approved_text,
            now=now,
        )
        with self._lock:
            brief.status = "sent"
            brief.sent_at = now
            return {"safety_triggered": False, "brief": self._serialize_brief(brief)}

    def withhold_brief(self, user_id: str, brief_id: str) -> dict[str, Any]:
        now = self.clock.now()
        with self._lock:
            brief = self.briefs.get(brief_id)
            if not brief or brief.user_id != user_id:
                raise KeyError("brief_not_found")
            if brief.approved_at is not None:
                raise ValueError("approved_text_immutable")
            brief.status = "withheld"
            self.audit.append(
                occurred_at=now,
                actor_ref=self.users[user_id].student_ref,
                action="brief.withheld",
                entity_type="brief",
                entity_id=brief.id,
                metadata={"slot_id": brief.slot_id},
            )
            return self._serialize_brief(brief)

    def withdraw_waitlist(self, user_id: str, reason: str | None) -> dict[str, Any]:
        now = self.clock.now()
        with self._lock:
            wl = self.waitlist.get(user_id)
            if wl:
                wl.status = "withdrawn"
                wl.withdrawn_at = now
                wl.withdrawal_reason = reason
            for o in self.offers.values():
                if o.user_id == user_id and o.status == "pending":
                    o.status = "declined"
                    o.responded_at = now
                    slot = self.slots[o.slot_id]
                    self._create_offer_locked(slot, now, o.cascade_depth + 1)
            self.audit.append(
                occurred_at=now,
                actor_ref=self.users[user_id].student_ref,
                action="waitlist.withdrawn",
                entity_type="user",
                entity_id=user_id,
                metadata={"has_reason": bool(reason)},
            )
            self._recalculate_student_priority(user_id, now=now)
            return {"withdrawn": True, "withdrawn_at": now.isoformat()}

    async def handle_declined_share(self, share_id: str, decline_reason: str) -> dict[str, Any]:
        if not decline_reason.strip():
            raise ValueError("decline_reason_mandatory")
        now = self.clock.now()
        with self._lock:
            share = self.shares.get(share_id)
            if not share:
                raise KeyError("share_not_found")
            share.status = "declined"
            share.decline_reason = decline_reason.strip()[:280]
            share.sla_due_at = add_working_days(now, 3)
            share.last_dept_update_at = now
            student_ref = self.users[share.user_id].student_ref
            self._add_notification(
                share.user_id,
                "side_request_declined",
                f"Update on your {share.recipient_code} request",
                f"Reason noted: {share.decline_reason}",
            )
            self.audit.append(
                occurred_at=now,
                actor_ref="system:servicenow",
                action="share.declined",
                entity_type="request_share",
                entity_id=share.id,
                metadata={"recipient_code": share.recipient_code},
            )
            approved_text = share.approved_text or share.draft_text
            recipient_code = share.recipient_code
            sn_number = share.sn_number
            req_id = share.request_id
            uid = share.user_id
            sla_due = share.sla_due_at
            serialized = self._serialize_share(share)

        await self.sn.create_task(
            trigger_key=f"dept_followup:{share_id}",
            category="dept_followup",
            priority="high",
            student_ref=student_ref,
            user_id=uid,
            request_id=req_id,
            share_id=share_id,
            sn_record_number=sn_number,
            title=f"Declined {recipient_code} request: {student_ref}",
            approved_context=f"Approved office wording: {approved_text}. Office decline reason: {serialized['decline_reason']}",
            sla_due_at=sla_due,
            now=now,
        )
        self._recalculate_student_priority(uid, now=now)
        return serialized

    def _eligible_student_ids(self) -> list[str]:
        active_ids: set[str] = set()
        for r in self.requests.values():
            active_ids.add(r.user_id)
        for uid in self.waitlist:
            active_ids.add(uid)
        for c in self.checkins:
            active_ids.add(c.user_id)
        for t in self.sn.tasks:
            uid = t.get("user_id")
            if uid:
                active_ids.add(str(uid))
            elif t.get("student_ref") in self.users_by_ref:
                active_ids.add(self.users_by_ref[str(t["student_ref"])].id)
        return [
            uid for uid in active_ids if uid in self.users and self.users[uid].role == "student"
        ]

    def _recalculate_student_priority(
        self,
        user_id: str,
        *,
        now: datetime | None = None,
        force: bool = False,
    ) -> StudentPriorityEvaluation | None:
        current_now = now or self.clock.now()
        with self._lock:
            user = self.users.get(user_id)
            if not user or user.role != "student":
                return None
            reqs = [r for r in self.requests.values() if r.user_id == user_id]
            shares = [s for s in self.shares.values() if s.user_id == user_id]
            wl = self.waitlist.get(user_id)
            checkins = [c for c in self.checkins if c.user_id == user_id]
            tasks = [
                t
                for t in self.sn.tasks
                if t.get("user_id") == user_id or t.get("student_ref") == user.student_ref
            ]
            if not force:
                cached = self._priority_cache.get(user_id)
                fp = compute_student_fingerprint(
                    user=user,
                    requests=reqs,
                    shares=shares,
                    waitlist=wl,
                    checkins=checkins,
                    tasks=tasks,
                    now=current_now,
                )
                if cached is not None and cached.fingerprint == fp:
                    return cached

            evaluation = evaluate_student_priority(
                user=user,
                requests=reqs,
                shares=shares,
                waitlist=wl,
                checkins=checkins,
                tasks=tasks,
                now=current_now,
            )
            self._priority_cache[user_id] = evaluation
            return evaluation

    def recalculate_all_priorities(self, *, force: bool = False) -> int:
        now = self.clock.now()
        with self._lock:
            student_ids = self._eligible_student_ids()
            updated_count = 0
            for uid in student_ids:
                prev = self._priority_cache.get(uid)
                nxt = self._recalculate_student_priority(uid, now=now, force=force)
                if nxt is not None and (
                    force or prev is None or prev.fingerprint != nxt.fingerprint
                ):
                    updated_count += 1
            return updated_count

    def refresh_adviser_priorities(
        self, adviser_ref: str, category: str | None = None
    ) -> dict[str, Any]:
        now = self.clock.now()
        with self._lock:
            evaluated_count = self.recalculate_all_priorities(force=True)
            self.audit.append(
                occurred_at=now,
                actor_ref=f"adviser:{adviser_ref}",
                action="adviser.priorities_refreshed",
                entity_type="adviser_queue",
                entity_id="priorities",
                metadata={"evaluated_count": evaluated_count},
            )
            queue = self.get_adviser_queue(category)
            return {
                **queue,
                "refreshed_at": now.isoformat(),
                "evaluated_count": evaluated_count,
            }

    def get_adviser_queue(
        self,
        category: str | None = None,
        *,
        adviser_ref: str | None = None,
        scope: str = "all",
    ) -> dict[str, Any]:
        now = self.clock.now()
        priority_rank = {"critical_p1": 0, "high": 1, "standard": 2}

        def is_overdue(task: dict[str, Any]) -> bool:
            if task.get("status") == "resolved" or not task.get("sla_due_at"):
                return False
            due_dt = datetime.fromisoformat(str(task["sla_due_at"]).replace("Z", "+00:00"))
            return due_dt <= now

        def task_user_id(task: dict[str, Any]) -> str | None:
            if task.get("user_id"):
                return str(task["user_id"])
            ref = task.get("student_ref")
            if ref and ref in self.users_by_ref:
                return self.users_by_ref[str(ref)].id
            return None

        with self._lock:
            self.recalculate_all_priorities(force=False)

            def task_sort_key(t: dict[str, Any]) -> tuple[int, int, int, int, int, str]:
                is_resolved = 1 if t.get("status") == "resolved" else 0
                is_critical_open = (
                    0
                    if is_resolved == 0
                    and (
                        t.get("priority") == "critical_p1" or t.get("category") == "critical_alert"
                    )
                    else 1
                )
                overdue_rank = 0 if is_overdue(t) else 1
                uid = task_user_id(t)
                eval_rec = self._priority_cache.get(uid) if uid else None
                neg_score = -(eval_rec.score if eval_rec else 0)
                return (
                    is_resolved,
                    is_critical_open,
                    priority_rank.get(str(t.get("priority", "standard")), 2),
                    overdue_rank,
                    neg_score,
                    str(t.get("created_at", "")),
                )

            all_tasks = sorted(self.sn.tasks, key=task_sort_key)

            def matches(task: dict[str, Any]) -> bool:
                if not category or category == "all":
                    return True
                if category == "all_open":
                    return task.get("status") != "resolved"
                if category == "critical_alerts":
                    return (
                        task.get("category") == "critical_alert"
                        and task.get("status") != "resolved"
                    )
                if category == "awaiting_waitlist":
                    return (
                        task.get("category") == "waitlist_review"
                        and task.get("status") != "resolved"
                    )
                if category == "worse_checkins":
                    return (
                        task.get("category") == "worse_checkin" and task.get("status") != "resolved"
                    )
                if category == "dept_followups":
                    return (
                        task.get("category") == "dept_followup" and task.get("status") != "resolved"
                    )
                return task.get("category") == category

            def matches_scope(task: dict[str, Any]) -> bool:
                if scope != "mine" or not adviser_ref:
                    return True
                if task.get("assigned_adviser_ref") == adviser_ref:
                    return True
                cal = self.adviser_calendars.get(adviser_ref)
                is_duty = cal.duty_team if cal else False
                if (
                    is_duty
                    and task.get("status") != "resolved"
                    and (
                        task.get("priority") == "critical_p1"
                        or task.get("category") == "critical_alert"
                    )
                ):
                    return True
                return False

            enriched_tasks: list[dict[str, Any]] = []
            for t in all_tasks:
                if not matches(t) or not matches_scope(t):
                    continue
                user = (
                    self.users.get(t["user_id"])
                    if t.get("user_id")
                    else self.users_by_ref.get(t["student_ref"])
                )
                wl = self.waitlist.get(user.id) if user else None
                eval_rec = self._priority_cache.get(user.id) if user else None
                suggested_ref: str | None = None
                if t.get("status") != "resolved" and not t.get("assigned_adviser_ref"):
                    prior_rel = (
                        wl.adviser_approved_by
                        if wl and wl.adviser_approved_by
                        else next(
                            (
                                str(other["assigned_adviser_ref"])
                                for other in self.sn.tasks
                                if other.get("student_ref") == t.get("student_ref")
                                and other.get("assigned_adviser_ref")
                            ),
                            None,
                        )
                    )
                    suggested_ref, _ = select_adviser_for_task(
                        tasks=self.sn.tasks,
                        calendars=self.adviser_calendars,
                        strategy="least_loaded",
                        rr_index=self._assignment_rr_index,
                        student_availability=self.availability.get(user.id) if user else None,
                        preferred_adviser_ref=prior_rel,
                    )
                enriched_tasks.append(
                    {
                        **t,
                        "is_overdue": is_overdue(t),
                        "waitlist_status": wl.status if wl else "not_joined",
                        "last_checkin_mood": wl.last_checkin_mood if wl else None,
                        "risk_level": (
                            self.requests[t["request_id"]].risk_level
                            if t.get("request_id") in self.requests
                            else ("critical" if t.get("category") == "critical_alert" else None)
                        ),
                        "priority_tier": eval_rec.tier if eval_rec else "standard",
                        "priority_signals": list(eval_rec.signals) if eval_rec else [],
                        "suggested_adviser_ref": suggested_ref,
                    }
                )

            open_tasks = [t for t in all_tasks if t.get("status") != "resolved"]
            counts = {
                "all_open": len(open_tasks),
                "critical_alerts": sum(
                    1 for t in open_tasks if t.get("category") == "critical_alert"
                ),
                "awaiting_waitlist": sum(
                    1 for t in open_tasks if t.get("category") == "waitlist_review"
                ),
                "worse_checkins": sum(
                    1 for t in open_tasks if t.get("category") == "worse_checkin"
                ),
                "dept_followups": sum(
                    1 for t in open_tasks if t.get("category") == "dept_followup"
                ),
                "overdue": sum(1 for t in open_tasks if is_overdue(t)),
            }

            review_requests: list[dict[str, Any]] = []
            for r in self.requests.values():
                if r.safety_flagged:
                    continue
                user = self.users.get(r.user_id)
                wl = self.waitlist.get(r.user_id)
                eval_rec = self._priority_cache.get(r.user_id)
                shares = [self.shares[sid] for sid in r.share_ids if sid in self.shares]
                wb = next(
                    (
                        s
                        for s in shares
                        if s.recipient_code == "wellbeing"
                        and s.status in ("approved", "sent", "clarification_requested")
                    ),
                    None,
                )
                if not wb:
                    continue
                review_requests.append(
                    {
                        "request_id": r.id,
                        "student_ref": user.student_ref if user else "",
                        "display_name": user.display_name if user else "",
                        "is_minor": user.is_minor if user else False,
                        "status": r.status,
                        "waitlist_status": wl.status if wl else "not_joined",
                        "priority": wl.adviser_priority if wl else "standard",
                        "risk_level": r.risk_level,
                        "priority_tier": eval_rec.tier if eval_rec else "standard",
                        "priority_signals": list(eval_rec.signals) if eval_rec else [],
                        "last_checkin_mood": wl.last_checkin_mood if wl else None,
                        "submitted_at": r.created_at.isoformat(),
                        "approved_summary": wb.approved_text or "",
                        "sn_number": wb.sn_number,
                    }
                )

            review_requests.sort(
                key=lambda request: (
                    1 if request["status"] == "resolved" else 0,
                    0 if request["risk_level"] == "critical" else 1,
                    priority_rank.get(str(request["priority"]), 2),
                    -(
                        self._priority_cache[self.users_by_ref[request["student_ref"]].id].score
                        if request["student_ref"] in self.users_by_ref
                        and self.users_by_ref[request["student_ref"]].id in self._priority_cache
                        else 0
                    ),
                    str(request["submitted_at"]),
                )
            )

            return {
                "now_utc": now.isoformat(),
                "counts": counts,
                "tasks": enriched_tasks,
                "requests": review_requests,
            }

    def get_adviser_request_detail(self, request_id: str) -> dict[str, Any]:
        with self._lock:
            req = self.requests.get(request_id)
            if not req:
                raise KeyError("request_not_found")
            user = self.users[req.user_id]
            wl = self.waitlist.get(req.user_id)
            eval_rec = self._recalculate_student_priority(req.user_id)
            all_shares = [self.shares[sid] for sid in req.share_ids if sid in self.shares]
            visible_shares = [
                {
                    "id": s.id,
                    "recipient_code": s.recipient_code,
                    "category": s.category,
                    "approved_text": s.approved_text,
                    "status": s.status,
                    "sn_number": s.sn_number,
                    "decline_reason": s.decline_reason,
                    "clarification_note": s.clarification_note,
                    "approved_at": s.approved_at.isoformat() if s.approved_at else None,
                    "escalated_at": s.escalated_at.isoformat() if s.escalated_at else None,
                }
                for s in all_shares
                if s.status != "withheld"
                and (s.approved_text is not None or s.status == "signposted")
            ]
            withheld_count = sum(1 for s in all_shares if s.status == "withheld")
            linked_tasks = [
                t
                for t in self.sn.tasks
                if t.get("request_id") == req.id
                or (t.get("user_id") == user.id and t.get("status") != "resolved")
            ]
            approved_wellbeing_share = next(
                (
                    s
                    for s in all_shares
                    if s.recipient_code == "wellbeing"
                    and s.approved_text
                    and s.status != "withheld"
                ),
                None,
            )
            active_linked_tasks = [t for t in linked_tasks if t.get("status") != "resolved"]
            join_waitlist_available = (
                req.status != "resolved"
                and bool(approved_wellbeing_share)
                and (wl is None or wl.status in ("awaiting_approval", "withdrawn"))
            )
            prioritize_recommended = bool(
                (wl and wl.worse_flag) or req.risk_level in ("high", "critical")
            )
            has_consented_share = any(
                s.status in ("approved", "sent", "clarification_requested")
                and s.recipient_code != "other"
                for s in all_shares
            )
            user_grid = self.availability.get(user.id, {})
            selected_blocks = [
                {"day_of_week": d, "block_code": b, "available": True}
                for d in range(1, 6)
                for b in ("morning", "midday", "afternoon")
                if user_grid.get((d, b), False)
            ]
            matching_open_slots = [
                self._serialize_slot(s)
                for s in sorted(self.slots.values(), key=lambda x: x.starts_at)
                if s.status in ("open", "released")
                and user_grid.get((s.day_of_week, s.block_code), False)
            ]
            availability_payload = (
                {
                    "timezone": "Asia/Kolkata",
                    "blocks": selected_blocks,
                    "scheduling_note": req.scheduling_note or self.scheduling_notes.get(user.id),
                    "matching_open_slots": matching_open_slots,
                }
                if has_consented_share
                else None
            )
            return {
                "request_id": req.id,
                "status": req.status,
                "safety_flagged": req.safety_flagged,
                "submitted_at": req.created_at.isoformat(),
                "risk_assessment": {
                    "level": req.risk_level,
                    "priority": req.risk_priority,
                    "basis": req.risk_basis,
                },
                "priority_tier": eval_rec.tier if eval_rec else "standard",
                "priority_signals": list(eval_rec.signals) if eval_rec else [],
                "availability": availability_payload,
                "student": {
                    "student_ref": user.student_ref,
                    "display_name": user.display_name,
                    "is_minor": user.is_minor,
                },
                "waitlist": (
                    {
                        "id": wl.id,
                        "status": wl.status,
                        "adviser_priority": wl.adviser_priority,
                        "worse_flag": wl.worse_flag,
                        "last_checkin_mood": wl.last_checkin_mood,
                        "last_checkin_at": (
                            wl.last_checkin_at.isoformat() if wl.last_checkin_at else None
                        ),
                        "adviser_approved_at": (
                            wl.adviser_approved_at.isoformat() if wl.adviser_approved_at else None
                        ),
                    }
                    if wl
                    else None
                ),
                "consent_summary": {
                    "approved_recipients": [
                        s["recipient_code"]
                        for s in visible_shares
                        if s["recipient_code"] != "other"
                    ],
                    "withheld_count": withheld_count,
                },
                "smart_actions": {
                    "join_waitlist": {
                        "available": join_waitlist_available,
                        "basis": "approved_wellbeing_share" if approved_wellbeing_share else None,
                    },
                    "notify_adviser": {
                        "active": bool(active_linked_tasks),
                        "active_tasks": len(active_linked_tasks),
                        "basis": "open_adviser_tasks" if active_linked_tasks else None,
                    },
                    "offer_resources": {
                        "available": any(not item.is_placeholder for item in self.support_items),
                        "basis": "support_directory",
                    },
                    "prioritize_slot": {
                        "recommended": prioritize_recommended,
                        "current_priority": wl.adviser_priority if wl else None,
                        "basis": (
                            "risk_assessment"
                            if req.risk_level in ("high", "critical")
                            else "worse_checkin" if prioritize_recommended else None
                        ),
                    },
                },
                "approved_shares": visible_shares,
                "tasks": linked_tasks,
                "clarification": (
                    req.clarification_data
                    if approved_wellbeing_share and not req.safety_flagged
                    else None
                ),
            }

    async def approve_waitlist_by_adviser(
        self,
        adviser_ref: str,
        request_id: str,
        *,
        priority: str | None = None,
        internal_notes: str | None = None,
    ) -> dict[str, Any]:
        now = self.clock.now()
        with self._lock:
            req = self.requests.get(request_id)
            if not req:
                raise KeyError("request_not_found")
            if req.safety_flagged:
                raise ValueError("urgent_request_requires_safety_protocol")
            shares = [self.shares[sid] for sid in req.share_ids if sid in self.shares]
            wb_share = next((s for s in shares if s.recipient_code == "wellbeing"), None)
            if not wb_share or not wb_share.approved_text or wb_share.status == "withheld":
                raise ValueError("wellbeing_share_not_approved")

            wl = self.waitlist.get(req.user_id)
            if not wl:
                wl = WaitlistEntryRec(
                    id=str(uuid.uuid4()),
                    user_id=req.user_id,
                    joined_at=now,
                    status="waiting",
                    adviser_priority="high" if priority == "high" else "standard",
                    adviser_approved_at=now,
                    adviser_approved_by=adviser_ref,
                    last_checkin_at=now,
                    next_checkin_due_at=now
                    + timedelta(seconds=self.clock.checkin_interval_seconds()),
                )
                self.waitlist[req.user_id] = wl
            else:
                if wl.status in ("awaiting_approval", "withdrawn"):
                    wl.status = "waiting"
                wl.adviser_approved_at = now
                wl.adviser_approved_by = adviser_ref
                if priority in ("standard", "high"):
                    wl.adviser_priority = priority
                if wl.next_checkin_due_at is None:
                    wl.last_checkin_at = now
                    wl.next_checkin_due_at = now + timedelta(
                        seconds=self.clock.checkin_interval_seconds()
                    )

            review_task = next(
                (
                    t
                    for t in self.sn.tasks
                    if t.get("trigger_key") == f"waitlist_review:{req.id}"
                    or (t.get("request_id") == req.id and t.get("category") == "waitlist_review")
                ),
                None,
            )
            if review_task:
                self.sn.update_task(
                    review_task["task_id"],
                    now=now,
                    status="resolved",
                    priority="high" if wl.adviser_priority == "high" else "standard",
                    internal_notes=(
                        internal_notes
                        if internal_notes is not None
                        else review_task.get("internal_notes", "")
                    ),
                    assigned_adviser_ref=adviser_ref,
                )

            self._add_notification(
                req.user_id,
                "waitlist_joined",
                "You are on the counselling waiting list",
                "A wellbeing adviser reviewed your request and added you to the counselling waiting list.",
            )
            self.audit.append(
                occurred_at=now,
                actor_ref=f"adviser:{adviser_ref}",
                action="adviser.waitlist_approved",
                entity_type="waitlist_entry",
                entity_id=wl.id,
                metadata={
                    "request_id": req.id,
                    "priority": wl.adviser_priority,
                    "has_note": bool(internal_notes and internal_notes.strip()),
                },
            )
            wb_sys_id = wb_share.sn_sys_id
            wl_status = wl.status
            wl_priority = wl.adviser_priority
            self._recalculate_student_priority(req.user_id, now=now)

        await self.sn.update_request_record(
            wb_sys_id,
            state="approved",
            waitlist_status=wl_status,
            priority=wl_priority,
            internal_adviser_note=internal_notes,
        )
        return {
            "approved": True,
            "request_id": req.id,
            "waitlist_status": wl_status,
            "adviser_priority": wl_priority,
            "task": review_task,
        }

    async def set_priority_by_adviser(
        self,
        adviser_ref: str,
        request_id: str,
        priority: str,
        internal_notes: str | None = None,
    ) -> dict[str, Any]:
        now = self.clock.now()
        with self._lock:
            req = self.requests.get(request_id)
            if not req:
                raise KeyError("request_not_found")
            wl = self.waitlist.get(req.user_id)
            if not wl:
                raise KeyError("waitlist_entry_not_found")
            wl.adviser_priority = "high" if priority == "high" else "standard"
            wb_share = next(
                (
                    self.shares[sid]
                    for sid in req.share_ids
                    if sid in self.shares and self.shares[sid].recipient_code == "wellbeing"
                ),
                None,
            )
            for t in self.sn.tasks:
                if t.get("request_id") == req.id and t.get("status") != "resolved":
                    self.sn.update_task(
                        t["task_id"],
                        now=now,
                        priority=wl.adviser_priority,
                        internal_notes=(
                            internal_notes
                            if internal_notes is not None
                            else t.get("internal_notes", "")
                        ),
                        assigned_adviser_ref=adviser_ref,
                    )
            self.audit.append(
                occurred_at=now,
                actor_ref=f"adviser:{adviser_ref}",
                action="adviser.priority_updated",
                entity_type="waitlist_entry",
                entity_id=wl.id,
                metadata={"request_id": req.id, "priority": wl.adviser_priority},
            )
            wb_sys_id = wb_share.sn_sys_id if wb_share else None
            wl_status = wl.status
            wl_prio = wl.adviser_priority
            self._recalculate_student_priority(req.user_id, now=now)

        await self.sn.update_request_record(
            wb_sys_id, priority=wl_prio, internal_adviser_note=internal_notes
        )
        return {
            "request_id": request_id,
            "adviser_priority": wl_prio,
            "waitlist_status": wl_status,
        }

    async def request_clarification_by_adviser(
        self,
        adviser_ref: str,
        request_id: str,
        clarification_note: str,
        internal_notes: str | None = None,
    ) -> dict[str, Any]:
        trimmed = clarification_note.strip()
        if len(trimmed) < 5 or len(trimmed) > 280:
            raise ValueError("clarification_note_5_to_280")
        now = self.clock.now()
        with self._lock:
            req = self.requests.get(request_id)
            if not req:
                raise KeyError("request_not_found")
            shares = [self.shares[sid] for sid in req.share_ids if sid in self.shares]
            wb_share = next(
                (s for s in shares if s.recipient_code == "wellbeing" and s.status != "withheld"),
                None,
            )
            if not wb_share:
                raise ValueError("wellbeing_share_not_available")

            wb_share.status = "clarification_requested"
            wb_share.clarification_note = trimmed
            wb_share.clarification_requested_at = now
            req.status = "clarification_requested"
            req.updated_at = now

            review_task = next(
                (
                    t
                    for t in self.sn.tasks
                    if t.get("trigger_key") == f"waitlist_review:{req.id}"
                    or (t.get("request_id") == req.id and t.get("category") == "waitlist_review")
                ),
                None,
            )
            if review_task:
                self.sn.update_task(
                    review_task["task_id"],
                    now=now,
                    status="awaiting_clarification",
                    internal_notes=(
                        internal_notes
                        if internal_notes is not None
                        else review_task.get("internal_notes", "")
                    ),
                    assigned_adviser_ref=adviser_ref,
                )

            self._add_notification(
                req.user_id,
                "clarification_requested",
                "Adviser asked for a brief clarification",
                f"Please review and update your wellbeing share wording: {trimmed}",
            )
            self.audit.append(
                occurred_at=now,
                actor_ref=f"adviser:{adviser_ref}",
                action="adviser.clarification_requested",
                entity_type="request",
                entity_id=req.id,
                metadata={"share_id": wb_share.id},
            )
            wb_sys_id = wb_share.sn_sys_id
            serialized_share = self._serialize_share(wb_share)
            self._recalculate_student_priority(req.user_id, now=now)

        await self.sn.update_request_record(
            wb_sys_id,
            state="clarification_requested",
            clarification_note=trimmed,
            internal_adviser_note=internal_notes,
        )
        return {
            "request_id": request_id,
            "status": "clarification_requested",
            "share": serialized_share,
            "task": review_task,
        }

    async def update_adviser_task(
        self,
        adviser_ref: str,
        task_id: str,
        *,
        status: str | None = None,
        priority: str | None = None,
        internal_notes: str | None = None,
        department_action: str | None = None,
        target_department: str | None = None,
    ) -> dict[str, Any]:
        now = self.clock.now()
        with self._lock:
            existing = next((t for t in self.sn.tasks if t["task_id"] == task_id), None)
            if not existing:
                raise KeyError("task_not_found")
            next_notes = (
                internal_notes.strip()
                if internal_notes is not None
                else str(existing.get("internal_notes", ""))
            )
            if (
                status == "resolved"
                and existing.get("category") in ("critical_alert", "worse_checkin")
                and len(next_notes) < 5
            ):
                raise ValueError("follow_up_note_required_to_resolve")

            updated = self.sn.update_task(
                task_id,
                now=now,
                status=status,
                priority=priority,
                internal_notes=next_notes,
                assigned_adviser_ref=adviser_ref,
            )
            if not updated:
                raise KeyError("task_not_found")

            if existing.get("category") == "dept_followup" and existing.get("share_id"):
                share = self.shares.get(str(existing["share_id"]))
                if share:
                    share.last_dept_update_at = now
                    if department_action == "reassign" and target_department:
                        self._add_notification(
                            share.user_id,
                            "side_request_followup",
                            f"Adviser update on your {share.recipient_code} request",
                            f"A wellbeing adviser coordinated follow-up with {target_department}.",
                        )
                    elif status == "resolved":
                        self._add_notification(
                            share.user_id,
                            "side_request_followup",
                            f"Adviser followed up on your {share.recipient_code} request",
                            "An adviser completed follow-up on your practical office request.",
                        )

            if existing.get("category") == "critical_alert" and status == "in_progress":
                action_name = "adviser.critical_alert_acknowledged"
            elif status == "resolved":
                action_name = "adviser.task_resolved"
            else:
                action_name = "adviser.task_updated"

            self.audit.append(
                occurred_at=now,
                actor_ref=f"adviser:{adviser_ref}",
                action=action_name,
                entity_type="adviser_task",
                entity_id=updated["task_id"],
                metadata={
                    "category": updated["category"],
                    "status": updated["status"],
                    "priority": updated["priority"],
                    "has_note": bool(next_notes),
                },
            )
            task_user_id = updated.get("user_id")
            if not task_user_id and updated.get("student_ref"):
                mapped_user = self.users_by_ref.get(str(updated["student_ref"]))
                task_user_id = mapped_user.id if mapped_user else None
            if task_user_id:
                self._recalculate_student_priority(str(task_user_id), now=now)
            return updated

    def get_adviser_workloads_and_calendars(self) -> dict[str, Any]:
        """Return read-only adviser workload metrics and calendar availability."""
        with self._lock:
            workloads = compute_adviser_workloads(self.sn.tasks, self.adviser_calendars)
            advisers: list[dict[str, Any]] = []
            for ref in sorted(self.adviser_calendars.keys()):
                cal = self.adviser_calendars[ref]
                advisers.append(
                    {
                        **workloads[ref],
                        "available_blocks": [
                            {
                                "day_of_week": d,
                                "block_code": b,
                                "available": cal.available_blocks.get((d, b), False),
                            }
                            for d in range(1, 6)
                            for b in ("morning", "midday", "afternoon")
                        ],
                    }
                )
            unassigned_open = sum(
                1
                for t in self.sn.tasks
                if t.get("status") != "resolved" and not t.get("assigned_adviser_ref")
            )
            return {
                "advisers": advisers,
                "unassigned_open_tasks": unassigned_open,
            }

    def update_adviser_calendar(
        self,
        adviser_ref: str,
        *,
        is_available_for_assignment: bool | None = None,
        max_concurrent_tasks: int | None = None,
        available_blocks: list[dict[str, Any]] | None = None,
        actor_ref: str,
    ) -> dict[str, Any]:
        """Update adviser availability/capacity without altering any task priority."""
        now = self.clock.now()
        with self._lock:
            cal = self.adviser_calendars.get(adviser_ref)
            if not cal:
                raise KeyError("adviser_not_found")
            if is_available_for_assignment is not None:
                cal.is_available_for_assignment = bool(is_available_for_assignment)
            if max_concurrent_tasks is not None:
                cal.max_concurrent_tasks = int(max_concurrent_tasks)
            if available_blocks is not None:
                for item in available_blocks:
                    cal.available_blocks[(int(item["day_of_week"]), str(item["block_code"]))] = (
                        bool(item["available"])
                    )
            self.audit.append(
                occurred_at=now,
                actor_ref=f"adviser:{actor_ref}",
                action="adviser.calendar_updated",
                entity_type="adviser_calendar",
                entity_id=adviser_ref,
                metadata={
                    "is_available": cal.is_available_for_assignment,
                    "max_concurrent_tasks": cal.max_concurrent_tasks,
                },
            )
            return self.get_adviser_workloads_and_calendars()

    def auto_assign_open_tasks(
        self,
        *,
        strategy: str = "least_loaded",
        actor_ref: str,
    ) -> dict[str, Any]:
        """Assign ownership to unassigned open tasks after global priority is determined."""
        now = self.clock.now()
        with self._lock:
            prioritized_open = self.get_adviser_queue("all_open")["tasks"]
            assignments, next_rr = auto_assign_prioritized_queue(
                prioritized_open,
                all_tasks=self.sn.tasks,
                calendars=self.adviser_calendars,
                strategy=strategy,
                rr_index=self._assignment_rr_index,
                availability_by_user=self.availability,
                now=now,
                actor_ref=actor_ref,
            )
            self._assignment_rr_index = next_rr
            for item in assignments:
                self.audit.append(
                    occurred_at=now,
                    actor_ref=f"adviser:{actor_ref}",
                    action="adviser.task_auto_assigned",
                    entity_type="adviser_task",
                    entity_id=item["task_id"],
                    metadata={
                        "assigned_adviser_ref": item["assigned_adviser_ref"],
                        "strategy": strategy,
                        "priority": item["priority"],
                    },
                )
            return {
                "strategy": strategy,
                "assigned_count": len(assignments),
                "assignments": assignments,
            }

    def reassign_adviser_task(
        self,
        task_id: str,
        *,
        to_adviser_ref: str,
        actor_ref: str,
        reason: str | None = None,
    ) -> dict[str, Any]:
        """Manually reassign task ownership while preserving priority, SLA, and history."""
        now = self.clock.now()
        with self._lock:
            if to_adviser_ref not in self.adviser_calendars:
                raise KeyError("adviser_not_found")
            task = next((t for t in self.sn.tasks if t.get("task_id") == task_id), None)
            if not task:
                raise KeyError("task_not_found")

            result = reassign_task_ownership(
                task,
                to_adviser_ref=to_adviser_ref,
                actor_ref=actor_ref,
                now=now,
                reason=reason,
            )
            target_user = self.users_by_ref.get(to_adviser_ref)
            if target_user:
                self._add_notification(
                    target_user.id,
                    "task_reassigned",
                    f"Task assigned · {task.get('student_ref', '')}",
                    f"Task {task_id} was assigned to you by {actor_ref}.",
                )
            self.audit.append(
                occurred_at=now,
                actor_ref=f"adviser:{actor_ref}",
                action="adviser.task_reassigned",
                entity_type="adviser_task",
                entity_id=task_id,
                metadata={
                    "from_adviser_ref": result["from_adviser_ref"],
                    "to_adviser_ref": to_adviser_ref,
                    "priority": result["priority"],
                    "has_reason": bool(reason and reason.strip()),
                },
            )
            return {
                **result,
                "task": task,
            }

    def get_available_slots_for_student(self, user_id: str) -> list[dict[str, Any]]:
        with self._lock:
            grid = self.availability.get(user_id, {})
            open_slots = [
                s
                for s in sorted(self.slots.values(), key=lambda x: x.starts_at)
                if s.status in ("open", "released")
            ]
            matching = [s for s in open_slots if grid.get((s.day_of_week, s.block_code), False)]
            ordered = matching if matching else open_slots
            return [self._serialize_slot(s) for s in ordered[:8]]

    def get_ai_support_config_and_overview(self) -> dict[str, Any]:
        with self._lock:
            convs = list(self.ai_support_conversations.values())
            active = [c for c in convs if c.status == "active"]
            completed = [c for c in convs if c.status == "completed"]
            escalated = [c for c in convs if c.human_escalated]
            sessions_summary: list[dict[str, Any]] = []
            for c in sorted(convs, key=lambda x: x.updated_at, reverse=True)[:20]:
                user = self.users.get(c.user_id)
                req = self.requests.get(c.request_id)
                shares = (
                    [self.shares[sid] for sid in req.share_ids if sid in self.shares] if req else []
                )
                wb_approved = any(
                    s.recipient_code == "wellbeing"
                    and s.status in ("approved", "sent", "clarification_requested")
                    for s in shares
                )
                sessions_summary.append(
                    {
                        "conversation_id": c.id,
                        "request_id": c.request_id,
                        "student_ref": user.student_ref if user else "",
                        "display_name": user.display_name if user else "",
                        "status": c.status,
                        "human_escalated": c.human_escalated,
                        "message_count": len(c.messages),
                        "threshold_used": c.threshold_used,
                        "wellbeing_consented": wb_approved,
                        "updated_at": c.updated_at.isoformat(),
                    }
                )
            return {
                "threshold": self.ai_support_threshold,
                "min_threshold": 1,
                "max_threshold": 100,
                "updated_at": (
                    self.ai_support_threshold_updated_at.isoformat()
                    if self.ai_support_threshold_updated_at
                    else None
                ),
                "updated_by": self.ai_support_threshold_updated_by,
                "history": list(reversed(self.ai_support_threshold_history[-10:])),
                "overview": {
                    "students_using_ai": len({c.user_id for c in active}),
                    "active_conversations": len(active),
                    "completed_conversations": len(completed),
                    "human_escalations": len(escalated),
                    "sessions_requiring_followup": sum(
                        1 for c in escalated if c.status in ("escalated_human", "escalated_safety")
                    ),
                },
                "sessions": sessions_summary,
            }

    def update_ai_support_threshold(self, threshold: int, *, actor_ref: str) -> dict[str, Any]:
        if (
            not isinstance(threshold, int)
            or isinstance(threshold, bool)
            or threshold < 1
            or threshold > 100
        ):
            raise ValueError("invalid_threshold_range")
        now = self.clock.now()
        with self._lock:
            previous = self.ai_support_threshold
            self.ai_support_threshold = threshold
            self.ai_support_threshold_updated_at = now
            self.ai_support_threshold_updated_by = actor_ref
            self.ai_support_threshold_history.append(
                {
                    "previous_threshold": previous,
                    "new_threshold": threshold,
                    "updated_by": actor_ref,
                    "updated_at": now.isoformat(),
                }
            )
            self.audit.append(
                occurred_at=now,
                actor_ref=f"adviser:{actor_ref}",
                action="adviser.ai_threshold_updated",
                entity_type="ai_support_settings",
                entity_id="threshold",
                metadata={"previous_threshold": previous, "new_threshold": threshold},
            )
            return self.get_ai_support_config_and_overview()

    def select_request_pathway(self, user_id: str, request_id: str, pathway: str) -> dict[str, Any]:
        if pathway not in ("ai_support", "human_adviser"):
            raise ValueError("invalid_pathway")
        now = self.clock.now()
        with self._lock:
            req = self.requests.get(request_id)
            if not req:
                raise KeyError("request_not_found")
            if req.user_id != user_id:
                raise PermissionError("request_forbidden")
            req.selected_pathway = pathway
            if req.pathway_threshold_used is None:
                req.pathway_threshold_used = self.ai_support_threshold
            req.updated_at = now
            self.audit.append(
                occurred_at=now,
                actor_ref=self.users[user_id].student_ref,
                action="request.pathway_selected",
                entity_type="request",
                entity_id=request_id,
                metadata={
                    "selected_pathway": pathway,
                    "recommended_pathway": req.recommended_pathway,
                    "threshold_used": req.pathway_threshold_used,
                },
            )
            return {
                "request_id": req.id,
                "selected_pathway": req.selected_pathway,
                "recommended_pathway": req.recommended_pathway,
                "threshold_used": req.pathway_threshold_used,
                "available_slots": self.get_available_slots_for_student(user_id),
            }

    def _serialize_ai_conversation(self, conv: AiSupportConversationRec) -> dict[str, Any]:
        return {
            "conversation_id": conv.id,
            "request_id": conv.request_id,
            "selected_pathway": conv.selected_pathway,
            "threshold_used": conv.threshold_used,
            "status": conv.status,
            "human_escalated": conv.human_escalated,
            "messages": list(conv.messages),
            "created_at": conv.created_at.isoformat(),
            "updated_at": conv.updated_at.isoformat(),
        }

    async def start_ai_support_conversation(self, user_id: str, request_id: str) -> dict[str, Any]:
        now = self.clock.now()
        with self._lock:
            req = self.requests.get(request_id)
            if not req:
                raise KeyError("request_not_found")
            if req.user_id != user_id:
                raise PermissionError("request_forbidden")
            if req.safety_flagged:
                raise ValueError("safety_flagged_human_required")

            existing = next(
                (
                    c
                    for c in self.ai_support_conversations.values()
                    if c.request_id == request_id and c.user_id == user_id
                ),
                None,
            )
            if existing:
                return self._serialize_ai_conversation(existing)

            req.selected_pathway = "ai_support"
            threshold_used = req.pathway_threshold_used or self.ai_support_threshold
            req.pathway_threshold_used = threshold_used

            clar = req.clarification_data or {}
            qa_history = clar.get("qa", [])
            primary_need = clar.get("primary_need") or "Wellbeing support"
            side_needs = [
                n.get("recipient_code", "")
                for n in clar.get("side_needs", [])
                if n.get("recipient_code")
            ]
            conv_id = str(uuid.uuid4())
            initial_message = req.raw_text

        try:
            greeting, used_fallback = await generate_ai_support_reply(
                initial_message=initial_message,
                qa_history=qa_history,
                primary_need=primary_need,
                side_needs=side_needs,
                selected_pathway="ai_support",
                chat_history=[],
                groq_mode=self.groq_mode,
                groq_api_key=self.groq_api_key,
                groq_model=self.groq_model,
                timeout_seconds=self.groq_timeout_seconds,
            )
        except Exception:
            greeting = (
                "Thank you for sharing your request. I am here to help you break this down into "
                "manageable steps. Remember, I provide general guidance only and you can request a "
                "human adviser at any time."
            )
            used_fallback = True

        with self._lock:
            conv = AiSupportConversationRec(
                id=conv_id,
                request_id=request_id,
                user_id=user_id,
                selected_pathway="ai_support",
                threshold_used=threshold_used,
                status="active",
                human_escalated=False,
                messages=[
                    {
                        "id": str(uuid.uuid4()),
                        "role": "assistant",
                        "content": greeting,
                        "created_at": now.isoformat(),
                        "used_fallback": used_fallback,
                    }
                ],
                created_at=now,
                updated_at=now,
            )
            self.ai_support_conversations[conv_id] = conv
            self.audit.append(
                occurred_at=now,
                actor_ref=self.users[user_id].student_ref,
                action="ai_support.conversation_started",
                entity_type="ai_support_conversation",
                entity_id=conv_id,
                metadata={"request_id": request_id, "threshold_used": threshold_used},
            )
            return self._serialize_ai_conversation(conv)

    def get_ai_support_conversation(self, user_id: str, conversation_id: str) -> dict[str, Any]:
        with self._lock:
            conv = self.ai_support_conversations.get(conversation_id)
            if not conv:
                raise KeyError("conversation_not_found")
            if conv.user_id != user_id:
                raise PermissionError("conversation_forbidden")
            return self._serialize_ai_conversation(conv)

    def get_ai_support_conversation_for_adviser(self, conversation_id: str) -> dict[str, Any]:
        with self._lock:
            conv = self.ai_support_conversations.get(conversation_id)
            if not conv:
                raise KeyError("conversation_not_found")
            req = self.requests.get(conv.request_id)
            shares = (
                [self.shares[sid] for sid in req.share_ids if sid in self.shares] if req else []
            )
            wb_approved = any(
                s.recipient_code == "wellbeing"
                and s.status in ("approved", "sent", "clarification_requested")
                for s in shares
            )
            if not wb_approved:
                raise PermissionError("wellbeing_consent_required")
            return self._serialize_ai_conversation(conv)

    async def send_ai_support_message(
        self,
        user_id: str,
        conversation_id: str,
        content: str,
        client_message_id: str | None = None,
    ) -> dict[str, Any]:
        trimmed = content.strip()
        if not trimmed:
            raise ValueError("empty_message")
        now = self.clock.now()
        with self._lock:
            if client_message_id and (conversation_id, client_message_id) in self._ai_message_dedup:
                return self._ai_message_dedup[(conversation_id, client_message_id)]

            conv = self.ai_support_conversations.get(conversation_id)
            if not conv:
                raise KeyError("conversation_not_found")
            if conv.user_id != user_id:
                raise PermissionError("conversation_forbidden")
            if conv.status != "active":
                raise ValueError("conversation_not_active")

            # Deterministic safety check BEFORE any LLM call
            if evaluate_safety(trimmed).triggered:
                conv.status = "escalated_safety"
                conv.human_escalated = True
                conv.updated_at = now
                req = self.requests.get(conv.request_id)
                if req:
                    req.safety_flagged = True
                    req.status = "urgent_triggered"
                    req.updated_at = now
                await self._trigger_critical_safety_alert(
                    user_id=user_id,
                    source="ai_support_chat",
                    entity_id=conv.request_id,
                    now=now,
                )
                self.audit.append(
                    occurred_at=now,
                    actor_ref=self.users[user_id].student_ref,
                    action="safety.triggered",
                    entity_type="ai_support_conversation",
                    entity_id=conversation_id,
                    metadata={"source": "ai_support_chat", "p1_alert_created": True},
                )
                return {
                    "safety_triggered": True,
                    "urgent_helplines": URGENT_HELPLINES,
                    "conversation": self._serialize_ai_conversation(conv),
                }

            student_msg = {
                "id": str(uuid.uuid4()),
                "role": "student",
                "content": trimmed,
                "created_at": now.isoformat(),
            }
            conv.messages.append(student_msg)
            conv.updated_at = now

            req = self.requests.get(conv.request_id)
            clar = (req.clarification_data or {}) if req else {}
            qa_history = clar.get("qa", [])
            primary_need = clar.get("primary_need") or "Wellbeing support"
            side_needs = [
                n.get("recipient_code", "")
                for n in clar.get("side_needs", [])
                if n.get("recipient_code")
            ]
            initial_message = req.raw_text if req else ""
            history_snapshot = list(conv.messages)

        ai_error: str | None = None
        topic_outcome = await validate_topic_relevance(
            message=trimmed,
            initial_message=initial_message,
            qa_history=qa_history,
            primary_need=primary_need,
            side_needs=side_needs,
            chat_history=history_snapshot[:-1],
            groq_mode=self.groq_mode,
            groq_api_key=self.groq_api_key,
            groq_model=self.groq_model,
            timeout_seconds=self.groq_timeout_seconds,
        )
        if topic_outcome == "blocked":
            reply_text = POLITE_REFUSAL_MESSAGE
            used_fallback = False
        elif topic_outcome == "clarification_required":
            reply_text = CLARIFICATION_QUESTION_MESSAGE
            used_fallback = False
        else:
            try:
                reply_text, used_fallback = await generate_ai_support_reply(
                    initial_message=initial_message,
                    qa_history=qa_history,
                    primary_need=primary_need,
                    side_needs=side_needs,
                    selected_pathway=conv.selected_pathway,
                    chat_history=history_snapshot,
                    groq_mode=self.groq_mode,
                    groq_api_key=self.groq_api_key,
                    groq_model=self.groq_model,
                    timeout_seconds=self.groq_timeout_seconds,
                )
            except Exception as exc:
                ai_error = str(exc)
                reply_text = (
                    "I could not reach the AI service right now, so your human support options remain "
                    "immediately available. Click 'Request Human Support' to view adviser slots or join "
                    "the waiting list."
                )
                used_fallback = True

        with self._lock:
            assistant_msg = {
                "id": str(uuid.uuid4()),
                "role": "assistant",
                "content": reply_text,
                "created_at": now.isoformat(),
                "used_fallback": used_fallback,
            }
            conv.messages.append(assistant_msg)
            conv.updated_at = now
            self.audit.append(
                occurred_at=now,
                actor_ref=self.users[user_id].student_ref,
                action="ai_support.message_sent",
                entity_type="ai_support_conversation",
                entity_id=conversation_id,
                metadata={"message_count": len(conv.messages), "used_fallback": used_fallback},
            )
            payload = {
                "safety_triggered": False,
                "ai_unavailable": ai_error is not None,
                "ai_error": ai_error,
                "conversation": self._serialize_ai_conversation(conv),
            }
            if client_message_id:
                self._ai_message_dedup[(conversation_id, client_message_id)] = payload
            return payload

    def end_ai_support_conversation(self, user_id: str, conversation_id: str) -> dict[str, Any]:
        now = self.clock.now()
        with self._lock:
            conv = self.ai_support_conversations.get(conversation_id)
            if not conv:
                raise KeyError("conversation_not_found")
            if conv.user_id != user_id:
                raise PermissionError("conversation_forbidden")
            if conv.status == "active":
                conv.status = "completed"
                conv.updated_at = now
            self.audit.append(
                occurred_at=now,
                actor_ref=self.users[user_id].student_ref,
                action="ai_support.conversation_ended",
                entity_type="ai_support_conversation",
                entity_id=conversation_id,
                metadata={"status": conv.status},
            )
            return self._serialize_ai_conversation(conv)

    def escalate_ai_support_to_human(self, user_id: str, conversation_id: str) -> dict[str, Any]:
        now = self.clock.now()
        with self._lock:
            conv = self.ai_support_conversations.get(conversation_id)
            if not conv:
                raise KeyError("conversation_not_found")
            if conv.user_id != user_id:
                raise PermissionError("conversation_forbidden")

            conv.status = "escalated_human"
            conv.human_escalated = True
            conv.updated_at = now

            req = self.requests.get(conv.request_id)
            if req:
                req.selected_pathway = "human_adviser"
                req.updated_at = now

            wl = self.waitlist.get(user_id)
            if not wl:
                wl = WaitlistEntryRec(
                    id=str(uuid.uuid4()),
                    user_id=user_id,
                    joined_at=now,
                    status="awaiting_approval",
                    adviser_priority=(
                        "high" if req and req.risk_priority == "high" else "standard"
                    ),
                )
                self.waitlist[user_id] = wl

            student_ref = self.users[user_id].student_ref
            for u in self.users.values():
                if u.role == "adviser":
                    self._add_notification(
                        u.id,
                        "ai_human_escalation",
                        f"Human support requested · {student_ref}",
                        f"{student_ref} switched from AI guidance to human adviser support.",
                    )

            self.audit.append(
                occurred_at=now,
                actor_ref=student_ref,
                action="ai_support.escalated_to_human",
                entity_type="ai_support_conversation",
                entity_id=conversation_id,
                metadata={"request_id": conv.request_id, "waitlist_status": wl.status},
            )
            return {
                "escalated": True,
                "request_id": conv.request_id,
                "waitlist_status": wl.status,
                "available_slots": self.get_available_slots_for_student(user_id),
                "conversation": self._serialize_ai_conversation(conv),
            }

    def list_slots(self) -> list[dict[str, Any]]:
        with self._lock:
            return [
                self._serialize_slot(s)
                for s in sorted(self.slots.values(), key=lambda x: x.starts_at)
            ]

    def create_slot(
        self,
        *,
        counsellor_label: str,
        starts_at: str,
        ends_at: str,
        day_of_week: int,
        block_code: str,
        actor_ref: str,
    ) -> dict[str, Any]:
        try:
            start_dt = datetime.fromisoformat(starts_at.replace("Z", "+00:00"))
            end_dt = datetime.fromisoformat(ends_at.replace("Z", "+00:00"))
        except ValueError as exc:
            raise ValueError("invalid_slot") from exc
        if end_dt <= start_dt:
            raise ValueError("invalid_slot")
        now = self.clock.now()
        with self._lock:
            normalized_label = counsellor_label.strip().casefold()
            for existing in self.slots.values():
                if (
                    existing.counsellor_label.strip().casefold() == normalized_label
                    and existing.starts_at < end_dt
                    and start_dt < existing.ends_at
                ):
                    raise ValueError("slot_conflict")
            slot = SlotRec(
                id=str(uuid.uuid4()),
                counsellor_label=counsellor_label.strip(),
                starts_at=start_dt,
                ends_at=end_dt,
                day_of_week=day_of_week,
                block_code=block_code,
                status="open",
                sn_slot_id=f"SN-SLOT-{uuid.uuid4().hex[:8].upper()}",
            )
            self.slots[slot.id] = slot
            self.audit.append(
                occurred_at=now,
                actor_ref=f"adviser:{actor_ref}",
                action="adviser.slot_created",
                entity_type="slot",
                entity_id=slot.id,
                metadata={"day_of_week": day_of_week, "block_code": block_code},
            )
            return self._serialize_slot(slot)

    def update_slot(
        self,
        slot_id: str,
        *,
        counsellor_label: str,
        starts_at: str,
        ends_at: str,
        day_of_week: int,
        block_code: str,
        actor_ref: str,
    ) -> dict[str, Any]:
        try:
            start_dt = datetime.fromisoformat(starts_at.replace("Z", "+00:00"))
            end_dt = datetime.fromisoformat(ends_at.replace("Z", "+00:00"))
        except ValueError as exc:
            raise ValueError("invalid_slot") from exc
        if end_dt <= start_dt:
            raise ValueError("invalid_slot")
        now = self.clock.now()
        with self._lock:
            slot = self.slots.get(slot_id)
            if not slot:
                raise KeyError("slot_not_found")
            if slot.status in ("held", "booked"):
                raise ValueError("slot_not_editable")
            normalized_label = counsellor_label.strip().casefold()
            for existing in self.slots.values():
                if (
                    existing.id != slot_id
                    and existing.counsellor_label.strip().casefold() == normalized_label
                    and existing.starts_at < end_dt
                    and start_dt < existing.ends_at
                ):
                    raise ValueError("slot_conflict")
            slot.counsellor_label = counsellor_label.strip()
            slot.starts_at = start_dt
            slot.ends_at = end_dt
            slot.day_of_week = day_of_week
            slot.block_code = block_code
            self.audit.append(
                occurred_at=now,
                actor_ref=f"adviser:{actor_ref}",
                action="adviser.slot_updated",
                entity_type="slot",
                entity_id=slot.id,
                metadata={"day_of_week": day_of_week, "block_code": block_code},
            )
            return self._serialize_slot(slot)

    def delete_slot(self, slot_id: str, *, actor_ref: str) -> None:
        now = self.clock.now()
        with self._lock:
            slot = self.slots.get(slot_id)
            if not slot:
                raise KeyError("slot_not_found")
            if slot.status in ("held", "booked"):
                raise ValueError("slot_not_editable")
            del self.slots[slot_id]
            self.audit.append(
                occurred_at=now,
                actor_ref=f"adviser:{actor_ref}",
                action="adviser.slot_deleted",
                entity_type="slot",
                entity_id=slot_id,
                metadata={},
            )

    def get_adviser_availability_overview(self) -> dict[str, Any]:
        now = self.clock.now()
        with self._lock:
            self.recalculate_all_priorities(force=False)
            eligible_students: list[dict[str, Any]] = []
            overlap_map: dict[tuple[int, str], list[str]] = {
                (d, b): [] for d in range(1, 6) for b in ("morning", "midday", "afternoon")
            }

            for u in self.users.values():
                if u.role != "student":
                    continue
                reqs = [
                    r
                    for r in self.requests.values()
                    if r.user_id == u.id and not r.safety_flagged and r.status != "resolved"
                ]
                consented = any(
                    self.shares[sid].status in ("approved", "sent", "clarification_requested")
                    and self.shares[sid].recipient_code != "other"
                    for r in reqs
                    for sid in r.share_ids
                    if sid in self.shares
                )
                wl = self.waitlist.get(u.id)
                if not consented and not (
                    wl and wl.status in ("awaiting_approval", "waiting", "offered", "booked")
                ):
                    continue

                grid = self.availability.get(u.id, {})
                selected = [
                    {"day_of_week": d, "block_code": b}
                    for d in range(1, 6)
                    for b in ("morning", "midday", "afternoon")
                    if grid.get((d, b), False)
                ]
                if wl is None or wl.status in ("awaiting_approval", "waiting"):
                    for cell in selected:
                        overlap_map[(cell["day_of_week"], cell["block_code"])].append(u.student_ref)

                latest_req = max(reqs, key=lambda r: r.updated_at, default=None)
                eval_rec = self._priority_cache.get(u.id)
                eligible_students.append(
                    {
                        "student_ref": u.student_ref,
                        "display_name": u.display_name,
                        "waitlist_status": wl.status if wl else "not_joined",
                        "priority_tier": eval_rec.tier if eval_rec else "standard",
                        "priority_signals": list(eval_rec.signals) if eval_rec else [],
                        "request_id": latest_req.id if latest_req else None,
                        "scheduling_note": (
                            (latest_req.scheduling_note if latest_req else None)
                            or self.scheduling_notes.get(u.id)
                        ),
                        "blocks": selected,
                    }
                )

            overlaps = [
                {
                    "day_of_week": d,
                    "block_code": b,
                    "count": len(refs),
                    "student_refs": refs,
                }
                for d in range(1, 6)
                for b in ("morning", "midday", "afternoon")
                if (refs := overlap_map[(d, b)])
            ]

            slots_payload: list[dict[str, Any]] = []
            for s in sorted(self.slots.values(), key=lambda x: x.starts_at):
                held_ref = (
                    self.users[s.held_by_user_id].student_ref
                    if s.held_by_user_id and s.held_by_user_id in self.users
                    else None
                )
                booked_ref = (
                    self.users[s.booked_by_user_id].student_ref
                    if s.booked_by_user_id and s.booked_by_user_id in self.users
                    else None
                )
                matching_refs = overlap_map.get((s.day_of_week, s.block_code), [])
                slots_payload.append(
                    {
                        **self._serialize_slot(s),
                        "held_by_student_ref": held_ref,
                        "booked_by_student_ref": booked_ref,
                        "matching_student_refs": matching_refs,
                    }
                )

            offers_payload: list[dict[str, Any]] = []
            for o in sorted(self.offers.values(), key=lambda x: x.offered_at, reverse=True)[:25]:
                slot = self.slots.get(o.slot_id)
                student = self.users.get(o.user_id)
                offers_payload.append(
                    {
                        "id": o.id,
                        "slot_id": o.slot_id,
                        "counsellor_label": slot.counsellor_label if slot else "",
                        "starts_at": slot.starts_at.isoformat() if slot else None,
                        "student_ref": student.student_ref if student else "",
                        "display_name": student.display_name if student else "",
                        "status": o.status,
                        "cascade_depth": o.cascade_depth,
                        "offered_at": o.offered_at.isoformat(),
                        "expires_at": o.expires_at.isoformat(),
                        "responded_at": o.responded_at.isoformat() if o.responded_at else None,
                    }
                )

            return {
                "timezone": "Asia/Kolkata",
                "now_utc": now.isoformat(),
                "students": eligible_students,
                "overlaps": overlaps,
                "slots": slots_payload,
                "offers": offers_payload,
            }

    def offer_slot_to_student(
        self,
        *,
        adviser_ref: str,
        slot_id: str,
        student_ref: str | None = None,
        request_id: str | None = None,
    ) -> dict[str, Any]:
        now = self.clock.now()
        with self._lock:
            slot = self.slots.get(slot_id)
            if not slot:
                raise KeyError("slot_not_found")
            if slot.status not in ("open", "released"):
                raise ValueError("slot_not_available")

            target_user: UserRec | None = None
            if student_ref:
                target_user = self.users_by_ref.get(student_ref)
            elif request_id:
                req = self.requests.get(request_id)
                if req:
                    target_user = self.users.get(req.user_id)
            if not target_user or target_user.role != "student":
                raise KeyError("student_not_found")

            wl = self.waitlist.get(target_user.id)
            if not wl or wl.status == "awaiting_approval":
                raise ValueError("waitlist_approval_required")
            if wl.status != "waiting":
                raise ValueError("student_not_waiting")

            if any(
                o.user_id == target_user.id and o.status == "pending" for o in self.offers.values()
            ):
                raise ValueError("student_already_has_pending_offer")

            offer_id = str(uuid.uuid4())
            ttl = self.clock.offer_ttl_seconds()
            offer = OfferRec(
                id=offer_id,
                slot_id=slot.id,
                user_id=target_user.id,
                waitlist_entry_id=wl.id,
                cascade_depth=1,
                status="pending",
                offered_at=now,
                expires_at=now + timedelta(seconds=ttl),
            )
            self.offers[offer_id] = offer
            slot.status = "held"
            slot.held_by_user_id = target_user.id
            wl.status = "offered"

            matches_availability = self.availability.get(target_user.id, {}).get(
                (slot.day_of_week, slot.block_code), False
            )
            self._add_notification(
                target_user.id,
                "slot_offer",
                "An appointment slot is ready for your confirmation",
                "An adviser selected a session slot for you. Please accept or decline before it expires.",
            )
            self.audit.append(
                occurred_at=now,
                actor_ref=f"adviser:{adviser_ref}",
                action="adviser.slot_offered",
                entity_type="offer",
                entity_id=offer.id,
                metadata={
                    "slot_id": slot.id,
                    "student_ref": target_user.student_ref,
                    "matches_availability": matches_availability,
                },
            )
            self._recalculate_student_priority(target_user.id, now=now)
            return {
                "created": True,
                "offer_id": offer.id,
                "slot_id": slot.id,
                "student_ref": target_user.student_ref,
                "expires_at": offer.expires_at.isoformat(),
                "matches_availability": matches_availability,
            }

    def create_support_item(
        self,
        *,
        category: str,
        title: str,
        description: str,
        contact_label: str,
        contact_value: str,
        is_urgent: bool,
        sort_order: int | None,
        actor_ref: str,
    ) -> dict[str, Any]:
        now = self.clock.now()
        with self._lock:
            next_order = (
                sort_order
                if sort_order is not None
                else (max((i.sort_order for i in self.support_items), default=0) + 1)
            )
            item = SupportItemRec(
                id=str(uuid.uuid4()),
                category=category,
                title=title.strip(),
                description=description.strip(),
                contact_label=contact_label.strip(),
                contact_value=contact_value.strip(),
                is_urgent=is_urgent,
                is_placeholder=False,
                sort_order=next_order,
            )
            self.support_items.append(item)
            self.audit.append(
                occurred_at=now,
                actor_ref=f"adviser:{actor_ref}",
                action="adviser.support_item_created",
                entity_type="support_item",
                entity_id=item.id,
                metadata={"category": category},
            )
            return self._serialize_support_item(item)

    def update_support_item(
        self,
        item_id: str,
        *,
        category: str,
        title: str,
        description: str,
        contact_label: str,
        contact_value: str,
        is_urgent: bool,
        sort_order: int | None,
        actor_ref: str,
    ) -> dict[str, Any]:
        now = self.clock.now()
        with self._lock:
            item = next((i for i in self.support_items if i.id == item_id), None)
            if not item:
                raise KeyError("support_item_not_found")
            item.category = category
            item.title = title.strip()
            item.description = description.strip()
            item.contact_label = contact_label.strip()
            item.contact_value = contact_value.strip()
            item.is_urgent = is_urgent
            if sort_order is not None:
                item.sort_order = sort_order
            self.audit.append(
                occurred_at=now,
                actor_ref=f"adviser:{actor_ref}",
                action="adviser.support_item_updated",
                entity_type="support_item",
                entity_id=item.id,
                metadata={"category": category},
            )
            return self._serialize_support_item(item)

    def delete_support_item(self, item_id: str, *, actor_ref: str) -> None:
        now = self.clock.now()
        with self._lock:
            idx = next((i for i, item in enumerate(self.support_items) if item.id == item_id), None)
            if idx is None:
                raise KeyError("support_item_not_found")
            self.support_items.pop(idx)
            self.audit.append(
                occurred_at=now,
                actor_ref=f"adviser:{actor_ref}",
                action="adviser.support_item_deleted",
                entity_type="support_item",
                entity_id=item_id,
                metadata={},
            )

    def offer_resource_by_adviser(
        self, adviser_ref: str, request_id: str, support_item_id: str
    ) -> dict[str, Any]:
        now = self.clock.now()
        with self._lock:
            req = self.requests.get(request_id)
            if not req:
                raise KeyError("request_not_found")
            item = next(
                (i for i in self.support_items if i.id == support_item_id and not i.is_placeholder),
                None,
            )
            if not item:
                raise KeyError("support_item_not_found")
            notif = self._add_notification(
                req.user_id,
                "resource_offered",
                f"Suggested support: {item.title}",
                f"{item.description} Contact: {item.contact_label} ({item.contact_value}).",
            )
            self.audit.append(
                occurred_at=now,
                actor_ref=f"adviser:{adviser_ref}",
                action="adviser.resource_offered",
                entity_type="request",
                entity_id=request_id,
                metadata={"support_item_id": item.id, "category": item.category},
            )
            return {"offered": True, "notification_id": notif.id}

    async def seed_adviser_demo_samples(self) -> dict[str, Any]:
        async def ensure_approved_request(student_ref: str, raw_text: str) -> str:
            user = self.users_by_ref[student_ref]
            existing = next(
                (
                    request
                    for request in self.requests.values()
                    if request.user_id == user.id
                    and any(
                        self.shares[share_id].recipient_code == "wellbeing"
                        and self.shares[share_id].status in ("approved", "sent")
                        for share_id in request.share_ids
                        if share_id in self.shares
                    )
                ),
                None,
            )
            if existing:
                return existing.id

            created = await self.create_request(user.id, raw_text)
            if created.get("safety_triggered"):
                raise RuntimeError(f"Unable to seed sample request for {student_ref}")
            wellbeing_share = next(
                (share for share in created["shares"] if share["recipient_code"] == "wellbeing"),
                None,
            )
            if not wellbeing_share:
                raise RuntimeError(f"Sample request for {student_ref} has no wellbeing share")
            decisions = [
                {
                    "share_id": share["id"],
                    "decision": "approve" if share["recipient_code"] == "wellbeing" else "withhold",
                }
                for share in created["shares"]
            ]
            await self.apply_approval(user.id, created["request_id"], decisions)
            return created["request_id"]

        async def ensure_joined_waitlist(student_ref: str, request_id: str) -> None:
            user = self.users_by_ref[student_ref]
            wl = self.waitlist.get(user.id)
            review_task = next(
                (
                    task
                    for task in self.sn.tasks
                    if task.get("request_id") == request_id
                    and task.get("category") == "waitlist_review"
                    and task.get("status") != "resolved"
                ),
                None,
            )
            if (
                wl
                and wl.status in ("waiting", "offered", "booked", "withdrawn")
                and not review_task
            ):
                return
            await self.approve_waitlist_by_adviser(
                "ADV-MEERA-S",
                request_id,
                priority="high" if student_ref == "STU-PRIYA" else "standard",
            )

        sample_request = (
            "I have been feeling overwhelmed and would like to speak with a wellbeing adviser."
        )
        aisha_request_id = await ensure_approved_request("STU-AISHA", sample_request)
        aisha = self.users_by_ref["STU-AISHA"]
        if self.waitlist[aisha.id].adviser_priority != "high":
            await self.set_priority_by_adviser("ADV-MEERA-S", aisha_request_id, "high")

        await ensure_approved_request("STU-ANANYA", sample_request)

        rohan_request_id = await ensure_approved_request("STU-ROHAN", sample_request)
        await ensure_joined_waitlist("STU-ROHAN", rohan_request_id)
        rohan = self.users_by_ref["STU-ROHAN"]
        has_worse_checkin = any(
            checkin.user_id == rohan.id and checkin.mood == "worse" for checkin in self.checkins
        )
        if not has_worse_checkin:
            await self.submit_checkin(
                rohan.id, "worse", "Workload and sleep have felt harder this week."
            )

        meera_request_id = await ensure_approved_request("STU-MEERA", sample_request)
        await ensure_joined_waitlist("STU-MEERA", meera_request_id)
        meera = self.users_by_ref["STU-MEERA"]
        if self.waitlist[meera.id].status != "withdrawn":
            self.withdraw_waitlist(meera.id, None)

        kabir_request_id = await ensure_approved_request("STU-KABIR", sample_request)
        await ensure_joined_waitlist("STU-KABIR", kabir_request_id)
        kabir = self.users_by_ref["STU-KABIR"]
        kabir_request = self.requests[kabir_request_id]
        if kabir_request.status != "resolved":
            kabir_request.status = "resolved"
            kabir_request.updated_at = self.clock.now()
            if self.waitlist[kabir.id].status != "withdrawn":
                self.withdraw_waitlist(kabir.id, "Support request resolved")
            self.audit.append(
                occurred_at=self.clock.now(),
                actor_ref="system:seed",
                action="demo.sample_request_resolved",
                entity_type="request",
                entity_id=kabir_request.id,
                metadata={"student_ref": kabir.student_ref},
            )
            for share_id in kabir_request.share_ids:
                share = self.shares.get(share_id)
                if share and share.sn_sys_id:
                    await self.sn.update_request_record(share.sn_sys_id, state="resolved")
            resolved_task = await self.sn.create_task(
                trigger_key=f"demo:request_resolved:{kabir_request.id}",
                category="dept_followup",
                priority="standard",
                student_ref=kabir.student_ref,
                user_id=kabir.id,
                request_id=kabir_request.id,
                title=f"Support request resolved: {kabir.student_ref}",
                approved_context="Demo sample: the student's support request has been resolved.",
                now=self.clock.now(),
            )
            if resolved_task["status"] != "resolved":
                self.sn.update_task(
                    resolved_task["task_id"], now=self.clock.now(), status="resolved"
                )

        priya_request_id = await ensure_approved_request("STU-PRIYA", sample_request)
        await ensure_joined_waitlist("STU-PRIYA", priya_request_id)
        priya = self.users_by_ref["STU-PRIYA"]
        if self.waitlist[priya.id].adviser_priority != "high":
            await self.set_priority_by_adviser("ADV-MEERA-S", priya_request_id, "high")

        self.recalculate_all_priorities(force=True)
        return self.get_adviser_queue()

    def _serialize_slot(self, s: SlotRec) -> dict[str, Any]:
        return {
            "id": s.id,
            "counsellor_label": s.counsellor_label,
            "starts_at": s.starts_at.isoformat(),
            "ends_at": s.ends_at.isoformat(),
            "day_of_week": s.day_of_week,
            "block_code": s.block_code,
            "status": s.status,
        }

    def _serialize_support_item(self, i: SupportItemRec) -> dict[str, Any]:
        return {
            "id": i.id,
            "category": i.category,
            "title": i.title,
            "description": i.description,
            "contact_label": i.contact_label,
            "contact_value": i.contact_value,
            "is_urgent": i.is_urgent,
            "is_placeholder": i.is_placeholder,
        }

    def _serialize_share(self, s: ShareRec) -> dict[str, Any]:
        return {
            "id": s.id,
            "request_id": s.request_id,
            "recipient_code": s.recipient_code,
            "category": s.category,
            "draft_text": s.draft_text,
            "approved_text": s.approved_text,
            "status": s.status,
            "send_to_servicenow": s.send_to_servicenow,
            "sn_number": s.sn_number,
            "decline_reason": s.decline_reason,
            "clarification_note": s.clarification_note,
            "approved_at": s.approved_at.isoformat() if s.approved_at else None,
            "escalated_at": s.escalated_at.isoformat() if s.escalated_at else None,
        }

    def _serialize_brief(self, b: BriefRec) -> dict[str, Any]:
        slot = self.slots.get(b.slot_id)
        return {
            "id": b.id,
            "slot_id": b.slot_id,
            "counsellor_label": slot.counsellor_label if slot else "",
            "starts_at": slot.starts_at.isoformat() if slot else None,
            "draft_text": b.draft_text,
            "approved_text": b.approved_text,
            "status": b.status,
            "approved_at": b.approved_at.isoformat() if b.approved_at else None,
            "sent_at": b.sent_at.isoformat() if b.sent_at else None,
        }
