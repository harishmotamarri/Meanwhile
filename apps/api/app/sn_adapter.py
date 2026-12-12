from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime
from typing import Any

from app.clock import add_working_days


@dataclass
class SnEvent:
    cursor: int
    event_type: str  # worse_checkin | declined_side_request | slot_released | waitlist_approved | priority_updated | clarification_requested
    payload: dict[str, Any]
    occurred_at: datetime


class SnAdapter:
    """ServiceNow PDI adapter supporting mock and live Table API with cursor polling & backoff."""

    def __init__(
        self,
        *,
        mode: str = "mock",
        instance_url: str = "",
        username: str = "",
        password: str = "",
    ) -> None:
        self.mode = mode if mode in ("mock", "live") else "mock"
        self.instance_url = instance_url.rstrip("/")
        self.username = username
        self.password = password
        self.cursor: int = 0
        self.error_count: int = 0
        self.backoff_seconds: int = 0
        self.last_status: str = "ok"
        self.records: dict[str, dict[str, Any]] = {}
        self.tasks: list[dict[str, Any]] = []
        self.outbound_briefs: list[dict[str, Any]] = []
        self._event_queue: list[SnEvent] = []
        self._seq: int = 0

    def _next_sys_id(self, prefix: str) -> str:
        self._seq += 1
        return f"{prefix}-{self._seq:04d}"

    async def create_request_record(
        self,
        *,
        student_ref: str,
        recipient_code: str,
        approved_text: str,
        now: datetime,
        waitlist_status: str = "not_joined",
        priority: str = "standard",
        consent_summary: str = "",
        last_checkin_mood: str = "none",
    ) -> dict[str, str]:
        if recipient_code == "other":
            raise ValueError("other_category_never_sent_to_servicenow")

        sn_state = (
            "awaiting_waitlist_approval"
            if recipient_code == "wellbeing" and waitlist_status == "awaiting_approval"
            else "new"
        )

        if self.mode == "live" and self.instance_url and self.username and self.password:
            import httpx

            async with httpx.AsyncClient(timeout=8.0) as client:
                resp = await client.post(
                    f"{self.instance_url}/api/now/table/u_mw_request",
                    auth=(self.username, self.password),
                    json={
                        "u_student_ref": student_ref,
                        "u_recipient": recipient_code,
                        "u_approved_summary": approved_text,
                        "u_state": sn_state,
                        "u_waitlist_status": waitlist_status,
                        "u_priority": priority,
                        "u_consent_summary": consent_summary,
                        "u_last_checkin_mood": last_checkin_mood,
                    },
                )
                resp.raise_for_status()
                res = resp.json().get("result", {})
                return {"sys_id": res.get("sys_id", ""), "number": res.get("number", "")}

        sys_id = self._next_sys_id("sn-req")
        number = f"MWREQ{self._seq:05d}"
        self.records[sys_id] = {
            "sys_id": sys_id,
            "number": number,
            "student_ref": student_ref,
            "recipient_code": recipient_code,
            "approved_text": approved_text,
            "state": sn_state,
            "waitlist_status": waitlist_status,
            "priority": priority,
            "consent_summary": consent_summary,
            "last_checkin_mood": last_checkin_mood,
            "internal_adviser_note": "",
            "clarification_note": None,
            "created_at": now.isoformat(),
        }
        return {"sys_id": sys_id, "number": number}

    async def update_request_record(
        self,
        sys_id: str | None,
        *,
        state: str | None = None,
        waitlist_status: str | None = None,
        priority: str | None = None,
        clarification_note: str | None = None,
        clear_clarification_note: bool = False,
        internal_adviser_note: str | None = None,
        approved_summary: str | None = None,
    ) -> None:
        if not sys_id:
            return
        if self.mode == "live" and self.instance_url and self.username and self.password:
            import httpx

            body: dict[str, Any] = {}
            if state is not None:
                body["u_state"] = state
            if waitlist_status is not None:
                body["u_waitlist_status"] = waitlist_status
            if priority is not None:
                body["u_priority"] = priority
            if clear_clarification_note:
                body["u_clarification_note"] = ""
            elif clarification_note is not None:
                body["u_clarification_note"] = clarification_note
            if internal_adviser_note is not None:
                body["u_internal_adviser_note"] = internal_adviser_note
            if approved_summary is not None:
                body["u_approved_summary"] = approved_summary
            async with httpx.AsyncClient(timeout=8.0) as client:
                await client.patch(
                    f"{self.instance_url}/api/now/table/u_mw_request/{sys_id}",
                    auth=(self.username, self.password),
                    json=body,
                )
            return

        rec = self.records.get(sys_id)
        if not rec:
            return
        if state is not None:
            rec["state"] = state
        if waitlist_status is not None:
            rec["waitlist_status"] = waitlist_status
        if priority is not None:
            rec["priority"] = priority
        if clear_clarification_note:
            rec["clarification_note"] = None
        elif clarification_note is not None:
            rec["clarification_note"] = clarification_note
        if internal_adviser_note is not None:
            rec["internal_adviser_note"] = internal_adviser_note
        if approved_summary is not None:
            rec["approved_text"] = approved_summary

    async def create_task(
        self,
        *,
        trigger_key: str,
        category: str,
        priority: str,
        student_ref: str,
        now: datetime,
        user_id: str | None = None,
        request_id: str | None = None,
        share_id: str | None = None,
        sn_record_number: str | None = None,
        title: str = "",
        approved_context: str = "",
        sla_due_at: datetime | None = None,
        status: str = "open",
    ) -> dict[str, Any]:
        for existing in self.tasks:
            if existing.get("trigger_key") == trigger_key:
                return existing

        prefix = "sn-sla" if category == "worse_checkin" else "sn-task"
        task = {
            "task_id": self._next_sys_id(prefix),
            "trigger_key": trigger_key,
            "kind": category,
            "category": category,
            "priority": priority,
            "status": status,
            "student_ref": student_ref,
            "user_id": user_id,
            "request_id": request_id,
            "share_id": share_id,
            "sn_record_number": sn_record_number,
            "title": title[:160],
            "approved_context": approved_context[:600],
            "internal_notes": "",
            "assigned_adviser_ref": None,
            "sla_due_at": sla_due_at.isoformat() if sla_due_at else None,
            "acknowledged_at": None,
            "resolved_at": None,
            "created_at": now.isoformat(),
            "updated_at": now.isoformat(),
        }
        if self.mode == "live" and self.instance_url and self.username and self.password:
            import httpx

            async with httpx.AsyncClient(timeout=8.0) as client:
                await client.post(
                    f"{self.instance_url}/api/now/table/u_mw_task",
                    auth=(self.username, self.password),
                    json={
                        "u_task_id": task["task_id"],
                        "u_trigger_key": task["trigger_key"],
                        "u_category": task["category"],
                        "u_priority": task["priority"],
                        "u_status": task["status"],
                        "u_student_ref": task["student_ref"],
                        "u_share_id": task["share_id"] or "",
                        "u_title": task["title"],
                        "u_approved_context": task["approved_context"],
                        "u_sla_due_at": task["sla_due_at"] or "",
                    },
                )
        self.tasks.append(task)
        return task

    def update_task(
        self,
        task_id: str,
        *,
        now: datetime,
        status: str | None = None,
        priority: str | None = None,
        internal_notes: str | None = None,
        assigned_adviser_ref: str | None = None,
        approved_context: str | None = None,
    ) -> dict[str, Any] | None:
        task = next((t for t in self.tasks if t["task_id"] == task_id), None)
        if not task:
            return None
        if status is not None:
            task["status"] = status
            if status == "in_progress" and not task.get("acknowledged_at"):
                task["acknowledged_at"] = now.isoformat()
            if status == "resolved":
                task["resolved_at"] = now.isoformat()
        if priority is not None:
            task["priority"] = priority
        if internal_notes is not None:
            task["internal_notes"] = internal_notes[:1000]
        if assigned_adviser_ref is not None:
            task["assigned_adviser_ref"] = assigned_adviser_ref
        if approved_context is not None:
            task["approved_context"] = approved_context[:600]
        task["updated_at"] = now.isoformat()
        return task

    async def create_worse_checkin_sla_task(
        self,
        *,
        student_ref: str,
        now: datetime,
        user_id: str | None = None,
        checkin_id: str | None = None,
    ) -> dict[str, Any]:
        due_at = add_working_days(now, 1)
        return await self.create_task(
            trigger_key=f"worse_checkin:{checkin_id or now.isoformat()}",
            category="worse_checkin",
            priority="high",
            student_ref=student_ref,
            user_id=user_id,
            title=f"Worse check-in follow-up (1-day SLA): {student_ref}",
            approved_context="Student reported feeling worse in weekly check-in. Priority follow-up requested within 1 working day.",
            sla_due_at=due_at,
            now=now,
        )

    async def deliver_approved_brief(
        self, *, student_ref: str, slot_id: str, approved_text: str, now: datetime
    ) -> dict[str, Any]:
        brief_rec = {
            "brief_id": self._next_sys_id("sn-brief"),
            "student_ref": student_ref,
            "slot_id": slot_id,
            "approved_text": approved_text,
            "delivered_at": now.isoformat(),
        }
        self.outbound_briefs.append(brief_rec)
        return brief_rec

    def enqueue_mock_event(
        self, event_type: str, payload: dict[str, Any], now: datetime
    ) -> SnEvent:
        if (
            event_type == "declined_side_request"
            and not str(payload.get("decline_reason", "")).strip()
        ):
            raise ValueError("decline_reason_mandatory")
        evt = SnEvent(
            cursor=len(self._event_queue) + 1,
            event_type=event_type,
            payload=payload,
            occurred_at=now,
        )
        self._event_queue.append(evt)
        return evt

    async def poll_events(self) -> list[SnEvent]:
        if self.mode == "live" and self.instance_url and self.username and self.password:
            import httpx

            try:
                async with httpx.AsyncClient(timeout=8.0) as client:
                    resp = await client.get(
                        f"{self.instance_url}/api/now/table/u_mw_event",
                        auth=(self.username, self.password),
                        params={"sysparm_query": f"u_seq>{self.cursor}", "sysparm_limit": "50"},
                    )
                    resp.raise_for_status()
                self.error_count = 0
                self.backoff_seconds = 0
                self.last_status = "ok"
            except Exception:
                self.error_count += 1
                self.backoff_seconds = min(300, 10 * (2 ** (self.error_count - 1)))
                self.last_status = "backoff"
                return []

        unseen = [e for e in self._event_queue if e.cursor > self.cursor]
        if unseen:
            self.cursor = unseen[-1].cursor
        self.last_status = "ok"
        return unseen

    def reset(self) -> None:
        self.cursor = 0
        self.error_count = 0
        self.backoff_seconds = 0
        self.last_status = "ok"
        self.records.clear()
        self.tasks.clear()
        self.outbound_briefs.clear()
        self._event_queue.clear()
        self._seq = 0
