# Meanwhile Architecture Overview

1. **Consent-First Pipeline**:
   - Student enters support text (`20..2000` chars).
   - Fixed-rule deterministic safety engine runs **before** any LLM call or draft storage. Crisis phrases immediately return bundled helpline contacts (`112`, Tele-MANAS `14416` / `1800-891-4416`, KIRAN `1800-599-0019`) with zero Groq calls.
   - Groq (`openai/gpt-oss-120b`, JSON mode, `temperature: 0.2`, `8s` timeout + `1` retry) splits the message into 1 `wellbeing` main need and up to 3 side needs (`academic`, `finance`, `accommodation`, `other`); live provider failures are surfaced rather than silently replaced by rule-based output.
   - Non-wellbeing department drafts (`academic`, `finance`, `accommodation`) are sanitized to third-person, `<= 200` chars, with zero health/mental-health terms.
   - Nothing leaves Meanwhile until the student explicitly approves or withholds each recipient individually. Approved text is immutable once saved.
   - A fast, local intelligence layer explains sentiment/emotion cues and topic keywords with matched terms. It reuses the fixed crisis phrase gate and compares only the student's latest three non-flagged check-in moods. It does not diagnose, calculate a risk score, or change priority based on text; support status reflects only an explicit check-in or the fixed phrase gate. Waitlist entry remains consent- and adviser-gated, while existing worse-check-in and crisis protocols request adviser follow-up and slot priority as designed. Results are student-visible and are not shared with advisers.

2. **Waiting With You (Check-ins, Availability & Slot Rescue)**:
   - Business timers rely exclusively on server `VirtualClock.now()` (stored UTC, displayed `Asia/Kolkata`).
   - Weekly check-ins (`7d` cadence, `48h` gentle reminder) let students report `Better`, `Same`, or `Worse` (`<= 280` chars note, safety-checked).
   - Reporting `Worse` sets `worse_flag = true` (Tier 1) and creates a `+1 working day` ServiceNow SLA task.
   - When a slot frees up, Slot Rescue selects the highest-priority eligible waiting student (`Tier 1 -> earliest joined_at -> matching Asia/Kolkata Mon-Fri block`) using atomic locking (`FOR UPDATE SKIP LOCKED` / partial unique indexes) and cascades up to depth 3 on decline/expiry.

3. **Pre-Session Brief & Audit Integrity**:
   - At `T-48h` before a booked session, a draft brief is generated for the student to edit, approve, or withhold.
   - All security-relevant events write to an append-only, SHA-256 hash-chained `audit_log` with zero PII/free-text/tokens logged.

## Database-backed resources and deployment status

- The integrated Express/Vite server uses the server-only Supabase secret key (or legacy service-role key) for profile lookup, support-directory reads, adviser schedule/resource CRUD, and operational student/adviser workflows. The browser never receives this credential. The configured database used by mock login must contain only isolated hackathon data; an optional separate database can be selected with `MOCK_AUTH_USE_SUPABASE_DEMO=true`.
- Student and adviser workflow requests hydrate their working state from Supabase and persist mutations back to the relational tables. Adviser-only reads omit private raw request and draft wording. Scheduler automation and the demo console/reset/fixtures remain development-only and operate on the in-memory demo store, not Supabase.
- Adviser request details expose explainable smart-action guidance from approved wellbeing shares, active adviser tasks, and explicit worse check-ins. Waitlist approval and priority changes remain adviser-controlled; offering a live support-directory item sends a student notification and appends an audit entry.
- Sample SQL inserts were removed from `004_seed.sql` and `005_adviser_workflow.sql`. `006_adviser_resource_management.sql` adds adviser resource policies; `007_runtime_persistence_fields.sql` adds runtime fields; `008_offer_notifications.sql` and `009_withdraw_waitlist.sql` add database-backed offer notifications and atomic waitlist withdrawal. Review and apply migrations manually in Supabase; the application does not run migrations or delete existing project records.
- Production API access remains fail-closed pending production Supabase Auth. The development/hackathon runtime uses mock auth; do not treat it as production authentication.
