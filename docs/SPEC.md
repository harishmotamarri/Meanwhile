PROJECT: Meanwhile, "a waiting list that waits with you". Hackathon prototype for the ServiceNow track "Student Triage & Routing"; pitch 14-15 Dec 2026. A student who has been told their first counselling appointment is about three weeks away usually joins a silent list. Meanwhile keeps looking after them during the wait. Fictional data only.

FLOW
1 Student writes one free-text request ("Get support"). 2 Fixed-rule safety check runs first; a hit shows urgent help and alerts staff. 3 The message is split into needs: one wellbeing need plus up to three side needs (academic, finance, accommodation); anything else is "other" and only signposted. 4 Student approves, edits or withholds exactly what each team receives. 5 An adviser approves the student onto the counselling waitlist. 6 Weekly 20-second check-in: better / same / worse, "do I still need my appointment", optional note. 7 "Worse" creates an adviser task due in 1 working day and moves the student to Tier 1. 8 Counselling releases a slot (or a student says "okay now"/cancels); it is offered to the next eligible student with a time limit and a cascade. 9 Counsellor receives a student-approved brief 48 hours before the session. 10 Optional advisory AI layer gives staff explainable signals and recommendations; people decide.

STACK: Python 3.12, FastAPI, Pydantic v2, PyJWT, httpx, psycopg (pool), Supabase Postgres 15, Groq, ServiceNow Table API. Frontend: React 19, Vite, TypeScript, Tailwind, React Router, TanStack Query, Vitest + Testing Library. No Node backend.

REPO LAYOUT
apps/api/app/{main,config,schemas,auth,clock,audit,store,safety,splitter,groq_client,sn_adapter,scheduler}.py  repo/{base,memory,postgres}.py  routers/  insight/  data/
apps/api/{tests,scripts}   apps/web/{src,public}   db/migrations   servicenow/   docs/   .github/workflows
CLAUDE.md (rules)  docs/SPEC.md (this spec)  Makefile  README.md  .env.example

ROLES: student, adviser (Wellbeing Adviser), duty_lead, counselling, head, demo_admin. Departments (academic, finance, accommodation) are ServiceNow groups, not app users.

NON-NEGOTIABLE RULES
1 Safety is fixed rules, never AI; it runs before any LLM call or draft storage on intake text, edited approval text, check-in notes and brief edits. Matched text is never stored or logged.
2 Nothing goes to ServiceNow until the student approves each recipient. Approved text is immutable. "other" needs are signposted only.
3 People decide every change to priority, list membership and slot choice. The system never removes a student, never reorders by AI, never diagnoses.
4 All business time comes from VirtualClock.now(); never datetime.now()/utcnow()/time.time() in business code (a CI script enforces this). Store UTC, display Asia/Kolkata.
5 Audit log is append-only and SHA-256 hash-chained; it holds ids, categories, counts, scores and timings only, never free text, matched phrases, tokens or keys.
6 A missed check-in never creates a "worse" task or alert. Declining an offer never changes a student's place.
7 Department drafts are third person, at most 200 characters, no health terms.
8 Urgent help is one tap on every student screen and works with no network call.
9 Notifications show no mental-health wording on a lock screen.
10 Postgres, ServiceNow and Groq each have a fallback so the demo never stops.
11 Student-facing text is plain, kind and non-clinical. Status is never shown by colour alone. WCAG 2.1 AA, keyboard accessible, works at 360 px.

DATA MODEL (tables; ids are uuid; timestamps timestamptz UTC)
users(id, student_ref unique, display_name, email, role, is_minor)
requests(id, user_id, raw_text 20-2000 (null for minors), status[draft|pending_consent|partially_approved|approved|clarification_requested|withdrawn|urgent_triggered], safety_flagged, created_at) - one open request per student
request_shares(id, request_id, recipient_code[wellbeing|academic|finance|accommodation|other], draft_text, approved_text <=500, status[pending_approval|approved|withheld|sent|declined|escalated|signposted|clarification_requested|withdrawn], sn_sys_id, decline_reason, sla_due_at, escalated_at, clarification_note)
consents(id, share_id, notice_version, text_sha256, granted_at)
waitlist_entries(id, user_id unique, request_id, status[awaiting_approval|waiting|offered|booked|paused|withdrawn], joined_at, worse_flag, adviser_priority[standard|high], priority_reason_recorded, last_checkin_mood, next_checkin_due_at, reminder_sent_at, excluded_by_counselling, assigned_adviser_id, paused_at, adviser_concern[none|some|high], latest_risk_score, latest_risk_band, latest_priority_score) ; tier = 1 if worse_flag or adviser_priority='high' else 2
availability_blocks(user_id, day_of_week 1-5, block_code[morning 09-12|midday 12-15|afternoon 15-18], available)
slots(id, starts_at, counsellor_label, status[open|held|booked|released], day_of_week, block_code, booked_entry_id, unfilled, rescue_pending, sn_slot_id)
offers(id, slot_id, entry_id, status[pending|accepted|declined|expired], cascade_depth 1-3, tier, rank_score, offered_at, expires_at) - unique pending per slot and per entry; unique accepted per slot
checkins(id, entry_id, week, mood[better|same|worse], still_needed, note_text <=280, safety_flagged, submitted_at) - one per entry per cycle
briefs(id, entry_id, slot_id, draft_text, approved_text <=500, status[draft|approved|withheld|sent])
adviser_tasks(id, entry_id, category[waitlist_review|worse_checkin|critical_alert|dept_followup|minor_consent|noresponse], priority[critical_p1|high|normal|low], status[open|acknowledged|escalated|overdue|awaiting_clarification|resolved], owner_id, trigger_key unique, ack_by, contact_by, acknowledged_at, attempts, outcome, handled_by, internal_notes, approved_context, sla_due_at)
notifications(id, user_id, kind, title, body, read_at, created_at)   support_items(id, title, kind, url, tags[], active)
audit_log(seq, occurred_at, actor_ref, actor_type, action, entity_type, entity_id, metadata jsonb, prev_hash, row_hash)
virtual_clock_state, sn_sync_cursor, sn_outbox(id, kind, payload jsonb, dedupe_key unique, attempts, next_attempt_at, status), scheduler_state
risk_assessments, priority_recommendations, ai_feedback (advisory layer)

BUSINESS RULES (defaults, configurable)
Safety: regex groups self_harm_suicide, harm_to_others, abuse_assault, medical_emergency, hinglish (flag for native review). On a hit: urgent screen with helplines 112, Tele-MANAS 14416 / 1800-891-4416, KIRAN 1800-599-0019, campus care line; one deduplicated critical_p1 task, 15-minute SLA, trigger_key "critical_alert:{source}:{entity_id}"; zero LLM calls.
Waitlist join: after wellbeing approval the entry is awaiting_approval and a waitlist_review task (1 working day) is created; adviser approval makes it waiting, joined_at stays, next_checkin_due_at = +7 days, expected appointment shown as "about 3 weeks".
Check-in: every 7 days; reminder once 48 h after due; worse -> worse_flag, Tier 1, task ack_by +4 working hours, contact_by +1 working day, student sees "[Adviser] will contact you by [time]" and urgent options; still_needed=false (mood not worse) -> paused, booked slot released, one-tap rejoin within 28 days at original joined_at; worse wins over "no longer need"; two missed check-ins in a row -> one low-priority contact task; a miss never creates a worse task.
Tasks: unacknowledged by ack_by -> reassigned to duty_lead, status escalated; not closed by contact_by -> overdue and duty lead notified; close only after >=1 contact attempt (outcome contacted|no_answer|referred_to_crisis|other); priority flag only by adviser or duty_lead with a mandatory reason; critical alerts clear only with a recorded handler. Working hours Mon-Fri 09:00-18:00 IST, no holiday calendar.
Rescue: eligible = waiting, no open offer, never offered this slot, availability covers the slot day and block, not excluded by counselling. Order (tier, joined_at, id). TTL 60 s demo profile / 4 h standard, at most 1 h if slot starts within 24 h; slots starting sooner than MIN_LEAD_MINUTES are Unfilled. Decline or expiry cascades to the next student up to depth 3; none eligible -> slot open + unfilled. Accept -> entry booked, slot booked, rescued counter +1, brief created if session within 48 h. Release sources: counselling release, student cancellation, "no longer need it" - all one function.
Department side requests: SLA 3 working days; decline needs a reason; decline or no response escalates to a dept_followup task for the adviser.
Brief at T-48 h: facts only (days since referral, topics from tag vocabulary, check-in sequence, adviser contact day, side-request outcomes), template or Groq rewording <=80 words validated against the facts, never the original message, notes or scores; student approves/edits/withholds; unanswered at slot start -> withheld.
Support: approved list only, up to 3 per week matched by tags, no repeats until all shown; "worse" also shows all active drop-in items.
Privacy: minors -> no raw text stored, no LLM call, minor_consent task; versioned notice, per-recipient consent record, export of own data, erase request, retention purge after RETENTION_MONTHS (default 12), audit metadata kept.
Advisory AI layer (flag AI_INSIGHTS_ENABLED=false): analysers sentiment, emotion (anxiety, stress, fear, depression, loneliness, burnout, hopelessness, panic, anger, confusion), crisis, keywords, trend, behaviour; risk = weighted average (.25/.20/.30/.10/.10/.05) over available components; floors (crisis flag >= 81, any component >= 95 -> >= 61); bands 0-20 very_low, 21-40 low, 41-60 medium, 61-80 high, 81-100 critical; priority_score = .45 risk + .20 trend + .20 waiting + .10 history + .05 adviser concern; recommendations set_high (>=65 or critical) / review_high; adviser Accept/Modify/Reject with reason; scores never shown to students, counselling or briefs.

API (base /api; JSON; error body {"detail":"<code>","request_id":"..."})
Public: GET /health, GET /helplines, POST /auth/mock-login {student_ref}, GET /support-items, GET /privacy/notice
Student: GET /me; POST /requests {raw_text}; PUT /requests/{id}/approval {decisions:[{share_id,decision,edited_text?}]}; DELETE /requests/{id}; GET /waitlist/me; POST /waitlist/withdraw; POST /waitlist/rejoin; GET|PUT /availability; POST /checkins {mood,still_needed,note_text?}; GET /offers/active; POST /offers/{id}/accept|decline; GET /notifications; POST /notifications/{id}/read; GET /briefs/current; GET|PUT /briefs/{id}; POST /briefs/{id}/approve|withhold; GET /privacy/export; POST /privacy/erase; POST /shares/{id}/withdraw

`GET /waitlist/me` also returns the signed-in student's full request history, per-recipient sharing status, request/share update timestamps, and sanitized adviser follow-up status, in addition to the current queue position (when waiting) and aggregate waiting/open/held counts. The student application tracker displays these live server values without exposing other students or request text. A share marked sent has been forwarded to an office; it is not shown as resolved unless its follow-up is resolved. Existing student polling refreshes the tracker every 10 seconds while the page is visible.
Staff: GET /adviser/queue?category=; GET /adviser/requests/{id}; POST /adviser/requests/{id}/approve-waitlist|priority|request-clarification; POST /adviser/tasks/{id}/acknowledge|reassign|attempt|close|update; GET /adviser/metrics; GET /counselling/slots; POST /counselling/slots/release|confirm|exclude; GET /head/summary; GET /adviser/intelligence; POST /adviser/recommendations/{id}/decision; GET /adviser/feedback-report
Demo (DEMO_MODE and X-Demo-Key): GET /demo/state; POST /demo/clock/advance|tick|slot/release|config|reset; GET /demo/audit; GET /demo/audit/verify; POST /demo/adviser/{approve-waitlist,request-clarification,task-update,decline-share}; POST /demo/mock-sn/{action}
Every route except the public ones needs a bearer JWT (HS256, 60 min, claims sub, role, student_ref, iat, exp).

SERVICENOW: tables u_mw_request, u_mw_task, u_mw_slot, u_mw_event (outbox polled by u_seq), u_mw_brief, u_mw_ai_recommendation; roles x_mw.integration, x_mw.adviser, x_mw.dept_office; event types slot_released, declined_side_request, waitlist_approved, priority_updated, clarification_requested, critical_alert_updated, worse_checkin, dept_followup_resolved.

SEED (one function, memory and Postgres, under 10 s). Clock 2026-12-11 04:00 UTC (09:30 IST). Students: Aisha STU-AISHA (hero; joined day 0; midday+afternoon Mon-Fri; adviser Priya), Ben (joined day 2; booked Fri 18 Dec 14:00 IST), Meera (joined day 1; adviser High; mornings only), Sneha (joined day 3; midday+afternoon), Rohan, Dev, Isha (varied joins and availability), Kabir STU-KABIR (minor). Staff: ADV-PRIYA (adviser), ADV-LEAD (duty lead), COUNS-1, HEAD-1. 12 slots over the next 3 weeks (Mon-Fri 09:30-16:30), Ben's booked, others open or booked by fictional students. 8 approved support items with tags. When the AI flag is on, 1-4 seed assessments per waiting student (improving and declining mix). A test pins the order: releasing Ben's slot offers it to Aisha first once she has said "worse"; on decline to Sneha; Meera is filtered out by availability.

FRONTEND ROUTES: / (landing), /login, /get-support, /review (consent), /track (student application and live waitlist), /availability, /status (home), /check-in, /offer, /brief, /support, /privacy, /urgent, /adviser, /adviser/tasks/:id, /duty-lead, /counselling, /head, /demo. Student screens are mobile-first; staff screens are desktop-first. Student navigation links to `/track`; availability preferences remain accessible from the tracker.

STANDARD CHECKS (fix until green before finishing any prompt)
API: cd apps/api && pip install -e ".[dev]" && ruff check . && black --check . && python scripts/check_clock_usage.py && pytest -q
Web: cd apps/web && npm ci && npm run lint && npm run typecheck && npm test && npm run build

WORKING RULES: read CLAUDE.md and docs/SPEC.md first; write complete working code, no TODOs or stubs; add tests for everything; never weaken a test; follow the rules above over anything else; commit when done; reply with what changed, files, check results and anything left.
