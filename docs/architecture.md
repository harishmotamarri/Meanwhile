# Meanwhile Architecture Overview

1. **Consent-First Pipeline**:
   - Student enters support text (`20..2000` chars).
   - Fixed-rule deterministic safety engine runs **before** any LLM call or draft storage. Crisis phrases immediately return bundled helpline contacts (`112`, Tele-MANAS `14416` / `1800-891-4416`, KIRAN `1800-599-0019`) with zero Groq calls.
   - Groq (`llama-3.3-70b-versatile`, JSON mode, `temperature: 0.2`, `8s` timeout + `1` retry) or deterministic rule fallback splits the message into 1 `wellbeing` main need and up to 3 side needs (`academic`, `finance`, `accommodation`, `other`).
   - Non-wellbeing department drafts (`academic`, `finance`, `accommodation`) are sanitized to third-person, `<= 200` chars, with zero health/mental-health terms.
   - Nothing leaves Meanwhile until the student explicitly approves or withholds each recipient individually. Approved text is immutable once saved.

2. **Waiting With You (Check-ins, Availability & Slot Rescue)**:
   - Business timers rely exclusively on server `VirtualClock.now()` (stored UTC, displayed `Asia/Kolkata`).
   - Weekly check-ins (`7d` cadence, `48h` gentle reminder) let students report `Better`, `Same`, or `Worse` (`<= 280` chars note, safety-checked).
   - Reporting `Worse` sets `worse_flag = true` (Tier 1) and creates a `+1 working day` ServiceNow SLA task.
   - When a slot frees up, Slot Rescue selects the highest-priority eligible waiting student (`Tier 1 -> earliest joined_at -> matching Asia/Kolkata Mon-Fri block`) using atomic locking (`FOR UPDATE SKIP LOCKED` / partial unique indexes) and cascades up to depth 3 on decline/expiry.

3. **Pre-Session Brief & Audit Integrity**:
   - At `T-48h` before a booked session, a draft brief is generated for the student to edit, approve, or withhold.
   - All security-relevant events write to an append-only, SHA-256 hash-chained `audit_log` with zero PII/free-text/tokens logged.
