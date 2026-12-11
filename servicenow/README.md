# ServiceNow PDI Integration (`u_mw_*` & `x_mw.*`)

Meanwhile integrates with a ServiceNow Personal Developer Instance (PDI) using least-privilege `x_mw.*` roles and scoped `u_mw_*` tables.

## Components
- `tables_and_acls.md`: Table schemas (`u_mw_request`, `u_mw_task`, `u_mw_slot`, `u_mw_event`, `u_mw_brief`), Adviser Workspace queue definitions, and ACL matrix (`x_mw.integration`, `x_mw.adviser`, `x_mw.dept_office`).
- `update_set_spec.json`: Declarative table, field, choice-list, form section, Workspace queue, UI Action, ACL, and role specification for PDI import.
- `scripts/u_mw_business_rules.js`: Business rules enforcing mandatory `u_decline_reason`, `x_mw.adviser` role checks, deduplicated Critical/P1 alerts via `u_trigger_key`, resolution notes, and sequential `u_mw_event` emission.
- `scripts/u_mw_ui_actions.js`: Server-side UI Actions for `x_mw.adviser` (`Approve onto Counselling Waitlist`, `Mark High Priority`, `Return for Clarification`, `Acknowledge Critical Alert`, `Save Note & Resolve Follow-up`).

## Polling & Backoff
- Meanwhile polls `GET /api/now/table/u_mw_event?sysparm_query=u_seq>{cursor}` every `SN_POLL_SECONDS` (default `10s`).
- Cursor commits are idempotent; failed polls use exponential backoff (`10s, 20s, 40s ... 300s`).
- `other` category needs are signposted locally in Meanwhile and never sent to ServiceNow.
- `x_mw.dept_office` never gains read/write visibility into `wellbeing` requests, `u_mw_task`, internal adviser notes, or `u_mw_brief`.
