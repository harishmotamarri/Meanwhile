from __future__ import annotations

from datetime import timedelta
from typing import Any

from app.clock import add_working_days
from app.store import MeanwhileStore


async def run_scheduler_tick(store: MeanwhileStore) -> dict[str, Any]:
    """Advance scheduled lifecycle events using store.clock.now()."""
    now = store.clock.now()
    summary: dict[str, int] = {
        "expired_offers": 0,
        "checkin_due_notifs": 0,
        "reminders_sent": 0,
        "briefs_generated": 0,
        "shares_escalated": 0,
        "sn_events_processed": 0,
    }

    # 1. Expire pending offers whose expires_at <= now
    with store._lock:
        expired_ids = [
            o.id for o in store.offers.values() if o.status == "pending" and o.expires_at <= now
        ]
    for oid in expired_ids:
        res = store.decline_or_expire_offer(oid, "expired")
        if res.get("ok"):
            summary["expired_offers"] += 1

    # 2. Check-in due & 48h reminders + T-48h brief generation + 3-working-day escalation
    to_escalate: list[tuple[Any, bool, str]] = []
    with store._lock:
        for wl in store.waitlist.values():
            if wl.status not in ("waiting", "offered"):
                continue
            if wl.next_checkin_due_at and wl.next_checkin_due_at <= now:
                # Only send one due notification per cycle window
                if (
                    not wl.last_checkin_at
                    or wl.last_checkin_at < wl.next_checkin_due_at - timedelta(days=1)
                ):
                    already_due = any(
                        n.user_id == wl.user_id
                        and n.kind == "checkin_due"
                        and n.created_at >= wl.next_checkin_due_at
                        for n in store.notifications
                    )
                    if not already_due:
                        store._add_notification(
                            wl.user_id,
                            "checkin_due",
                            "Weekly check-in is open",
                            "Let us know how things feel this week in under 30 seconds.",
                        )
                        summary["checkin_due_notifs"] += 1

                if (
                    wl.reminder_sent_at is None
                    and wl.next_checkin_due_at
                    + timedelta(seconds=store.clock.reminder_after_seconds())
                    <= now
                ):
                    wl.reminder_sent_at = now
                    store._add_notification(
                        wl.user_id,
                        "checkin_reminder",
                        "Gentle reminder: weekly check-in",
                        "Your place remains held. Share a quick check-in whenever you are ready.",
                    )
                    summary["reminders_sent"] += 1

        # T-48h briefs for booked slots
        for slot in store.slots.values():
            if slot.status == "booked" and slot.booked_by_user_id:
                lead = timedelta(seconds=store.clock.brief_lead_seconds())
                if slot.starts_at - lead <= now <= slot.starts_at:
                    existed = any(
                        b.slot_id == slot.id and b.user_id == slot.booked_by_user_id
                        for b in store.briefs.values()
                    )
                    if not existed:
                        store._ensure_brief_for_slot_locked(slot.booked_by_user_id, slot, now)
                        summary["briefs_generated"] += 1

        # Escalate declined or unanswered (3+ working days) practical side requests
        for share in store.shares.values():
            is_declined_due = (
                share.status == "declined" and share.sla_due_at and share.sla_due_at <= now
            )
            is_unanswered_due = (
                share.status == "sent"
                and share.recipient_code in ("academic", "finance", "accommodation")
                and share.sla_due_at
                and share.sla_due_at <= now
            )
            if is_declined_due or is_unanswered_due:
                was_declined = share.status == "declined"
                share.status = "escalated"
                share.escalated_at = now
                student_ref = store.users[share.user_id].student_ref
                store._add_notification(
                    share.user_id,
                    "side_request_escalated",
                    f"Side request escalated ({share.recipient_code})",
                    (
                        "Your declined department request has been escalated for adviser follow-up."
                        if was_declined
                        else "Your department request had no response after 3 working days and was escalated for adviser follow-up."
                    ),
                )
                store.audit.append(
                    occurred_at=now,
                    actor_ref="system:scheduler",
                    action="share.escalated",
                    entity_type="request_share",
                    entity_id=share.id,
                    metadata={
                        "recipient_code": share.recipient_code,
                        "reason": "declined_sla" if was_declined else "unanswered_sla",
                    },
                )
                to_escalate.append((share, was_declined, student_ref))
                summary["shares_escalated"] += 1

    for share, was_declined, student_ref in to_escalate:
        await store.sn.create_task(
            trigger_key=f"dept_followup:{share.id}",
            category="dept_followup",
            priority="high" if was_declined else "standard",
            student_ref=student_ref,
            user_id=share.user_id,
            request_id=share.request_id,
            share_id=share.id,
            sn_record_number=share.sn_number,
            title=(
                f"Escalated declined {share.recipient_code} request: {student_ref}"
                if was_declined
                else f"Unanswered {share.recipient_code} request (3d+): {student_ref}"
            ),
            approved_context=(
                f"Approved office wording: {share.approved_text or share.draft_text}. Office decline reason: {share.decline_reason or 'none'}"
                if was_declined
                else f"Approved office wording: {share.approved_text or share.draft_text}. No department response within 3 working days."
            ),
            sla_due_at=add_working_days(now, 1),
            now=now,
        )
        await store.sn.update_request_record(share.sn_sys_id, state="escalated")

    # 3. Poll ServiceNow events
    events = await store.sn.poll_events()
    for evt in events:
        if evt.event_type == "slot_released":
            store.release_slot_and_offer(evt.payload.get("slot_id"))
            summary["sn_events_processed"] += 1
        elif evt.event_type == "declined_side_request":
            share_id = evt.payload.get("share_id")
            reason = evt.payload.get("decline_reason", "")
            if share_id and reason:
                await store.handle_declined_share(share_id, reason)
                summary["sn_events_processed"] += 1
        elif evt.event_type == "waitlist_approved":
            req_id = evt.payload.get("request_id")
            uid = evt.payload.get("user_id")
            if req_id:
                await store.approve_waitlist_by_adviser(
                    "servicenow:event",
                    str(req_id),
                    priority="high" if evt.payload.get("priority") == "high" else None,
                )
                summary["sn_events_processed"] += 1
            elif uid and uid in store.waitlist:
                with store._lock:
                    wl = store.waitlist[uid]
                    if wl.status == "awaiting_approval":
                        wl.status = "waiting"
                        wl.adviser_approved_at = now
                        wl.adviser_approved_by = "servicenow:event"
                        wl.next_checkin_due_at = now + timedelta(
                            seconds=store.clock.checkin_interval_seconds()
                        )
                    if evt.payload.get("priority") == "high":
                        wl.adviser_priority = "high"
                    summary["sn_events_processed"] += 1

    return summary
