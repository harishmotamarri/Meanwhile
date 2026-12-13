from __future__ import annotations

from dataclasses import dataclass, field
from datetime import datetime
from typing import Any


@dataclass
class AdviserCalendarProfile:
    """Independent adviser availability and capacity profile.

    This profile only governs task ownership and scheduling capacity.
    It never modifies, overrides, or reduces task priority or SLA deadlines.
    """

    adviser_ref: str
    display_name: str
    is_available_for_assignment: bool = True
    duty_team: bool = True
    max_concurrent_tasks: int = 12
    available_blocks: dict[tuple[int, str], bool] = field(default_factory=dict)


def compute_adviser_workloads(
    tasks: list[dict[str, Any]],
    calendars: dict[str, AdviserCalendarProfile],
) -> dict[str, dict[str, Any]]:
    """Compute read-only workload metrics per adviser without touching task priority."""
    workloads: dict[str, dict[str, Any]] = {}
    for ref, cal in calendars.items():
        assigned = [t for t in tasks if t.get("assigned_adviser_ref") == ref]
        open_assigned = [t for t in assigned if t.get("status") != "resolved"]
        critical_open = sum(
            1
            for t in open_assigned
            if t.get("priority") == "critical_p1" or t.get("category") == "critical_alert"
        )
        high_open = sum(1 for t in open_assigned if t.get("priority") == "high")
        resolved_count = sum(1 for t in assigned if t.get("status") == "resolved")
        open_count = len(open_assigned)
        workloads[ref] = {
            "adviser_ref": ref,
            "display_name": cal.display_name,
            "is_available_for_assignment": cal.is_available_for_assignment,
            "duty_team": cal.duty_team,
            "max_concurrent_tasks": cal.max_concurrent_tasks,
            "open_tasks": open_count,
            "critical_open_tasks": critical_open,
            "high_open_tasks": high_open,
            "resolved_tasks": resolved_count,
            "at_capacity": open_count >= cal.max_concurrent_tasks,
        }
    return workloads


def _availability_overlap_score(
    cal: AdviserCalendarProfile,
    student_availability: dict[tuple[int, str], bool] | None,
) -> int:
    if not student_availability:
        return 0
    return sum(
        1
        for cell, student_ok in student_availability.items()
        if student_ok and cal.available_blocks.get(cell, False)
    )


def select_adviser_for_task(
    *,
    tasks: list[dict[str, Any]],
    calendars: dict[str, AdviserCalendarProfile],
    strategy: str = "least_loaded",
    rr_index: int = 0,
    student_availability: dict[tuple[int, str], bool] | None = None,
    preferred_adviser_ref: str | None = None,
) -> tuple[str | None, int]:
    """Select an adviser for an already-prioritized task.

    Availability, existing adviser-student relationship, and workload influence
    ownership only and never alter task priority.
    """
    adviser_refs = sorted(calendars.keys())
    if not adviser_refs:
        return None, rr_index

    available_refs = [ref for ref in adviser_refs if calendars[ref].is_available_for_assignment]
    pool = available_refs or adviser_refs

    workloads = compute_adviser_workloads(tasks, calendars)
    under_cap = [ref for ref in pool if not workloads[ref]["at_capacity"]]
    candidates = under_cap or pool

    if strategy == "round_robin":
        ordered = candidates
        chosen = ordered[rr_index % len(ordered)]
        return chosen, (rr_index + 1) % len(adviser_refs)

    # Default: least_loaded, preferring existing relationship and availability overlap
    best_ref = min(
        candidates,
        key=lambda ref: (
            workloads[ref]["open_tasks"],
            0 if preferred_adviser_ref and ref == preferred_adviser_ref else 1,
            -_availability_overlap_score(calendars[ref], student_availability),
            (candidates.index(ref) - (rr_index % len(candidates))) % len(candidates),
        ),
    )
    return best_ref, (rr_index + 1) % len(adviser_refs)


def record_assignment_history(
    task: dict[str, Any],
    *,
    from_adviser_ref: str | None,
    to_adviser_ref: str,
    mode: str,
    actor_ref: str,
    now: datetime,
    reason: str | None = None,
) -> None:
    history = task.setdefault("assignment_history", [])
    if not isinstance(history, list):
        history = []
        task["assignment_history"] = history
    history.append(
        {
            "assigned_at": now.isoformat(),
            "from_adviser_ref": from_adviser_ref,
            "to_adviser_ref": to_adviser_ref,
            "mode": mode,
            "actor_ref": actor_ref,
            "reason": reason,
        }
    )


def auto_assign_prioritized_queue(
    prioritized_open_tasks: list[dict[str, Any]],
    *,
    all_tasks: list[dict[str, Any]],
    calendars: dict[str, AdviserCalendarProfile],
    strategy: str,
    rr_index: int,
    availability_by_user: dict[str, dict[tuple[int, str], bool]],
    now: datetime,
    actor_ref: str,
) -> tuple[list[dict[str, Any]], int]:
    """Assign ownership to unassigned open tasks in their existing priority order."""
    assignments: list[dict[str, Any]] = []
    next_rr = rr_index

    for prioritized_task in prioritized_open_tasks:
        task_id = prioritized_task.get("task_id")
        target_task = next((t for t in all_tasks if t.get("task_id") == task_id), None)
        if target_task is None or target_task.get("status") == "resolved":
            continue
        if target_task.get("assigned_adviser_ref"):
            continue

        uid = target_task.get("user_id")
        student_avail = availability_by_user.get(str(uid)) if uid else None
        student_ref = target_task.get("student_ref")
        prior_adviser = next(
            (
                str(t["assigned_adviser_ref"])
                for t in all_tasks
                if t.get("student_ref") == student_ref
                and t.get("assigned_adviser_ref")
                and t.get("task_id") != task_id
            ),
            None,
        )
        chosen_ref, next_rr = select_adviser_for_task(
            tasks=all_tasks,
            calendars=calendars,
            strategy=strategy,
            rr_index=next_rr,
            student_availability=student_avail,
            preferred_adviser_ref=prior_adviser,
        )
        if not chosen_ref:
            continue

        target_task["assigned_adviser_ref"] = chosen_ref
        target_task["updated_at"] = now.isoformat()
        record_assignment_history(
            target_task,
            from_adviser_ref=None,
            to_adviser_ref=chosen_ref,
            mode=strategy,
            actor_ref=actor_ref,
            now=now,
        )
        assignments.append(
            {
                "task_id": target_task["task_id"],
                "assigned_adviser_ref": chosen_ref,
                "priority": target_task.get("priority"),
                "strategy": strategy,
            }
        )

    return assignments, next_rr


def reassign_task_ownership(
    task: dict[str, Any],
    *,
    to_adviser_ref: str,
    actor_ref: str,
    now: datetime,
    reason: str | None = None,
) -> dict[str, Any]:
    """Reassign task ownership while strictly preserving priority, SLA, and history."""
    previous_ref = task.get("assigned_adviser_ref")
    task["assigned_adviser_ref"] = to_adviser_ref
    task["updated_at"] = now.isoformat()
    clean_reason = reason.strip()[:200] if reason and reason.strip() else None
    record_assignment_history(
        task,
        from_adviser_ref=previous_ref,
        to_adviser_ref=to_adviser_ref,
        mode="manual_reassignment",
        actor_ref=actor_ref,
        now=now,
        reason=clean_reason,
    )
    return {
        "task_id": task["task_id"],
        "from_adviser_ref": previous_ref,
        "to_adviser_ref": to_adviser_ref,
        "priority": task.get("priority"),
        "sla_due_at": task.get("sla_due_at"),
    }
