# ServiceNow Tables, Workspace Queues & ACLs Specification

## Tables
1. `u_mw_request` (Student Approved Share Record)
   - `u_student_ref` (String, 40)
   - `u_recipient` (Choice: `wellbeing`, `academic`, `finance`, `accommodation`) — `other` excluded
   - `u_approved_summary` (String, 500) — immutable once received unless clarification re-submitted by student
   - `u_state` (Choice: `new`, `awaiting_waitlist_approval`, `in_progress`, `approved`, `clarification_requested`, `declined`, `escalated`, `closed`)
   - `u_waitlist_status` (Choice: `not_joined`, `awaiting_approval`, `waiting`, `offered`, `booked`, `withdrawn`)
   - `u_priority` (Choice: `critical_p1`, `high`, `standard`)
   - `u_last_checkin_mood` (Choice: `better`, `same`, `worse`, `none`)
   - `u_consent_summary` (String, 300) — summary of approved vs kept-private categories (withheld text excluded)
   - `u_clarification_note` (String, 280) — adviser prompt returned to student
   - `u_internal_adviser_note` (String, 1000) — visible ONLY to `x_mw.adviser`, hidden from student & department offices
   - `u_decline_reason` (String, 280) — mandatory when `u_state == 'declined'`
   - `u_sla_due_at` (Date/Time)

2. `u_mw_task` (Adviser Work Queue & Follow-up Task)
   - `u_task_id` (String, 40, unique)
   - `u_trigger_key` (String, 120, unique) — idempotency guard ensuring single P1 alert per trigger event
   - `u_category` (Choice: `waitlist_review`, `worse_checkin`, `critical_alert`, `dept_followup`)
   - `u_priority` (Choice: `critical_p1`, `high`, `standard`)
   - `u_status` (Choice: `open`, `in_progress`, `awaiting_clarification`, `resolved`)
   - `u_student_ref` (String, 40)
   - `u_request` (Reference -> `u_mw_request`, optional)
   - `u_share_id` (String, 64, optional)
   - `u_title` (String, 160)
   - `u_approved_context` (String, 600) — strictly approved text or minimal urgent-help trigger metadata (never raw unapproved notes)
   - `u_internal_notes` (String, 1000) — adviser-only follow-up notes
   - `u_assigned_adviser` (String, 80)
   - `u_sla_due_at` (Date/Time)
   - `u_acknowledged_at` (Date/Time)
   - `u_resolved_at` (Date/Time)

3. `u_mw_slot` (Counsellor Appointment Slot)
   - `u_sn_slot_id` (String, 40, unique)
   - `u_counsellor_label` (String, 80)
   - `u_starts_at` (Date/Time UTC)
   - `u_state` (Choice: `open`, `held`, `booked`, `released`)

4. `u_mw_event` (Cursor-Ordered Outbox Events)
   - `u_seq` (Integer, auto-increment)
   - `u_event_type` (Choice: `worse_checkin`, `declined_side_request`, `slot_released`, `waitlist_approved`, `priority_updated`, `clarification_requested`, `critical_alert_updated`, `dept_followup_resolved`)
   - `u_payload_json` (String, 2000)

5. `u_mw_brief` (Approved Pre-Session Brief)
   - `u_student_ref` (String, 40)
   - `u_slot_id` (String, 40)
   - `u_approved_text` (String, 500)

## Adviser Workspace Work Queue Views
Sorted strictly by: (1) `u_priority == 'critical_p1'` first, (2) overdue SLA (`u_sla_due_at <= now`), (3) `u_priority == 'high'`, (4) oldest `sys_created_on`.
- **Critical / Urgent Alerts (P1)**: `u_category=critical_alert^u_status!=resolved`
- **Awaiting Waitlist Approval**: `u_category=waitlist_review^u_status IN (open,in_progress,awaiting_clarification)`
- **Worse Weekly Check-ins (1-Day SLA)**: `u_category=worse_checkin^u_status!=resolved`
- **Declined & Stalled Dept Requests (3-Day SLA)**: `u_category=dept_followup^u_status!=resolved`
- **All Open Adviser Tasks**: `u_status!=resolved`

## Roles & ACLs
- `x_mw.integration`: Read/Write on `u_mw_request`, `u_mw_task`, `u_mw_event`, `u_mw_brief`; Read on `u_mw_slot`. No access to HR/ITSM core tables.
- `x_mw.adviser`: Read/Write on `u_mw_request` (wellbeing & escalations), full Read/Write on `u_mw_task`, Read on `u_mw_slot`, Read on `u_mw_brief`, Read/Write on `u_mw_event`. Never displays withheld shares or unapproved student check-in notes.
- `x_mw.dept_office`: Read/Write ONLY on `u_mw_request` where `u_recipient IN ('academic','finance','accommodation')` matching their office; **zero read/write visibility** into `wellbeing` requests, `u_mw_task`, `u_internal_adviser_note`, or `u_mw_brief`.
