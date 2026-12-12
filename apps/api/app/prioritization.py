from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime, timedelta
from typing import Any

from app.intelligence import _behavior_trend, analyze_student_text

_RISK_BASE_POINTS = {
    "critical": 45,
    "high": 30,
    "medium": 16,
    "low": 6,
}

_RISK_ORDER = {"low": 0, "medium": 1, "high": 2, "critical": 3}


@dataclass(frozen=True)
class StudentPriorityEvaluation:
    """Internal-only priority evaluation for a student.

    The numerical ``score`` (1..100) is strictly internal and must never be
    serialized to API responses, audit metadata, or UI views.
    """

    user_id: str
    score: int
    tier: str  # critical | urgent | elevated | standard
    signals: tuple[str, ...]
    has_critical_p1: bool
    fingerprint: str
    evaluated_at: datetime


def _parse_iso_dt(value: Any) -> datetime | None:
    if not value:
        return None
    try:
        return datetime.fromisoformat(str(value).replace("Z", "+00:00"))
    except ValueError:
        return None


def compute_student_fingerprint(
    *,
    user: Any,
    requests: list[Any],
    shares: list[Any],
    waitlist: Any | None,
    checkins: list[Any],
    tasks: list[Any],
    now: datetime,
) -> str:
    """Build a deterministic fingerprint of all priority-relevant student state."""
    req_part = ",".join(
        sorted(
            f"{r.id}:{r.status}:{r.risk_level}:{r.safety_flagged}:{r.updated_at.isoformat()}"
            for r in requests
        )
    )
    share_part = ",".join(
        sorted(
            f"{s.id}:{s.recipient_code}:{s.status}:{s.escalated_at.isoformat() if s.escalated_at else ''}"
            for s in shares
        )
    )
    wl_part = (
        f"{waitlist.status}:{waitlist.adviser_priority}:{waitlist.worse_flag}:"
        f"{waitlist.last_checkin_mood}:{waitlist.last_checkin_at.isoformat() if waitlist.last_checkin_at else ''}"
        if waitlist
        else "none"
    )
    chk_part = ",".join(
        f"{c.id}:{c.mood}:{c.safety_flagged}:{c.created_at.isoformat()}"
        for c in sorted(checkins, key=lambda item: item.created_at)
    )
    task_part = ",".join(
        sorted(
            f"{t.get('task_id')}:{t.get('category')}:{t.get('priority')}:{t.get('status')}:"
            f"{t.get('sla_due_at')}:{t.get('updated_at')}"
            for t in tasks
        )
    )
    overdue_bucket = sum(
        1
        for t in tasks
        if t.get("status") != "resolved"
        and (due := _parse_iso_dt(t.get("sla_due_at"))) is not None
        and due <= now
    )
    return (
        f"{user.is_minor}|{req_part}|{share_part}|{wl_part}|{chk_part}|{task_part}|{overdue_bucket}"
    )


def evaluate_student_priority(
    *,
    user: Any,
    requests: list[Any],
    shares: list[Any],
    waitlist: Any | None,
    checkins: list[Any],
    tasks: list[Any],
    now: datetime,
) -> StudentPriorityEvaluation:
    """Compute an internal 1-100 priority score and non-numeric adviser indicators."""
    fingerprint = compute_student_fingerprint(
        user=user,
        requests=requests,
        shares=shares,
        waitlist=waitlist,
        checkins=checkins,
        tasks=tasks,
        now=now,
    )

    open_tasks = [t for t in tasks if t.get("status") != "resolved"]
    active_requests = [r for r in requests if r.status != "resolved"]
    sorted_checkins = sorted(checkins, key=lambda c: c.created_at)
    non_safety_checkins = [c for c in sorted_checkins if not c.safety_flagged]

    has_critical_task = any(
        t.get("priority") == "critical_p1" or t.get("category") == "critical_alert"
        for t in open_tasks
    )
    has_safety_flag = any(r.safety_flagged for r in active_requests) or any(
        c.safety_flagged for c in sorted_checkins[-2:]
    )
    has_critical_p1 = has_critical_task or has_safety_flag

    # 1. Initial support request & risk urgency
    highest_risk = "low"
    for r in active_requests or requests:
        if _RISK_ORDER.get(r.risk_level, 0) > _RISK_ORDER.get(highest_risk, 0):
            highest_risk = r.risk_level
    raw_score = float(_RISK_BASE_POINTS.get(highest_risk, 6))

    # 2. AI-detected wellbeing & support-related language indicators (non-clinical)
    latest_active_req = max(
        (r for r in active_requests if not r.safety_flagged),
        key=lambda r: r.updated_at,
        default=None,
    )
    if latest_active_req is not None:
        latest_mood = non_safety_checkins[-1].mood if non_safety_checkins else None
        intel = analyze_student_text(
            latest_active_req.raw_text,
            non_safety_checkins,
            current_mood=latest_mood,
        )
        if intel["sentiment"]["label"] == "negative":
            raw_score += 5
        elif intel["sentiment"]["label"] == "mixed":
            raw_score += 2
        elif intel["sentiment"]["label"] == "positive":
            raw_score -= 2
        raw_score += min(len(intel["emotions"]) * 2, 6)

    # 3. Conversation history & multi-category support breadth (Wellbeing, Academic, Finance, Accommodation)
    if len(requests) > 1:
        raw_score += min(len(requests) - 1, 3) * 3

    distinct_categories = {
        s.recipient_code
        for s in shares
        if s.recipient_code in ("wellbeing", "academic", "finance", "accommodation")
        and s.status != "withheld"
    }
    if len(distinct_categories) > 1:
        raw_score += min((len(distinct_categories) - 1) * 4, 12)

    # 4. Weekly check-in feedback & transitions over time
    trend = _behavior_trend(non_safety_checkins)
    trend_label = trend.get("label", "insufficient_history")
    latest_mood = (
        non_safety_checkins[-1].mood
        if non_safety_checkins
        else (waitlist.last_checkin_mood if waitlist else None)
    )
    if latest_mood == "worse":
        raw_score += 18
    elif latest_mood == "same":
        same_streak = 0
        for c in reversed(non_safety_checkins):
            if c.mood == "same":
                same_streak += 1
            else:
                break
        raw_score += 5 if same_streak >= 2 else 2
    elif latest_mood == "better":
        raw_score -= 8

    if trend_label == "more_difficult":
        raw_score += 10
    elif trend_label == "improving":
        raw_score -= 8
    elif trend_label == "mixed":
        raw_score += 3

    if len(non_safety_checkins) >= 2:
        prev_mood = non_safety_checkins[-2].mood
        curr_mood = non_safety_checkins[-1].mood
        if prev_mood in ("better", "same") and curr_mood == "worse":
            raw_score += 6
        elif prev_mood == "worse" and curr_mood == "better":
            raw_score -= 6

    if waitlist and waitlist.worse_flag and latest_mood != "better":
        raw_score += 8

    # 5. Pending adviser tasks & SLA deadlines
    raw_score += min(len(open_tasks), 4) * 4
    overdue_count = 0
    approaching_sla = False
    for task in open_tasks:
        cat = task.get("category")
        if cat == "critical_alert":
            raw_score += 35
        elif cat == "worse_checkin":
            raw_score += 12
        elif cat == "waitlist_review":
            raw_score += 6
        elif cat == "dept_followup":
            raw_score += 5

        if task.get("priority") == "high":
            raw_score += 8

        due_dt = _parse_iso_dt(task.get("sla_due_at"))
        if due_dt is not None:
            if due_dt <= now:
                overdue_count += 1
            elif due_dt - now <= timedelta(hours=4):
                approaching_sla = True

    if overdue_count > 0:
        raw_score += min(overdue_count * 12, 20)
    elif approaching_sla:
        raw_score += 6

    # 6. Existing adviser priority flags & protective status
    if waitlist and waitlist.adviser_priority == "high":
        raw_score += 12
    if user.is_minor:
        raw_score += 4

    if not open_tasks and waitlist and waitlist.status in ("booked", "withdrawn"):
        raw_score = min(raw_score, 25.0)

    score = max(1, min(100, int(round(raw_score))))
    if has_critical_p1:
        score = max(score, 95)

    if has_critical_p1:
        tier = "critical"
    elif score >= 70:
        tier = "urgent"
    elif score >= 45:
        tier = "elevated"
    else:
        tier = "standard"

    signals: list[str] = []
    if has_critical_p1:
        signals.append("Critical protocol")
    if overdue_count > 0:
        signals.append("SLA overdue")
    if latest_mood == "worse" or (waitlist and waitlist.worse_flag and latest_mood != "better"):
        signals.append("Worse check-in")
    if trend_label == "more_difficult":
        signals.append("Deteriorating trend")
    elif trend_label == "improving":
        signals.append("Improving trend")
    if waitlist and waitlist.adviser_priority == "high":
        signals.append("Adviser high priority")
    if len(distinct_categories) > 1:
        signals.append("Multi-office needs")
    if len(open_tasks) >= 2:
        signals.append("Open follow-ups")
    if waitlist and waitlist.status == "awaiting_approval":
        signals.append("Awaiting waitlist")

    return StudentPriorityEvaluation(
        user_id=user.id,
        score=score,
        tier=tier,
        signals=tuple(signals[:3]),
        has_critical_p1=has_critical_p1,
        fingerprint=fingerprint,
        evaluated_at=now,
    )
