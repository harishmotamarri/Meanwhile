# India DPDP Act 2023 & DPDP Rules 2025 Alignment

- **Explicit Granular Consent**: Every recipient (`wellbeing`, `academic`, `finance`, `accommodation`) requires individual opt-in approval before any summary is transmitted. Students may withhold any item or delete unapproved drafts.
- **Data Minimization & Purpose Limitation**: Non-wellbeing offices receive strictly third-person practical summaries (`<= 200` chars) stripped of all health, symptom, or counselling terminology.
- **No Clinical Profiling**: AI never diagnoses, scores risk, ranks students, or automatically removes anyone from the waiting list.
- **Immutable Consent Trail & Hash-Chained Audit**: Once approved, `approved_text` is immutable. The `audit_log` is append-only (`UPDATE`/`DELETE` revoked), SHA-256 hash-chained, and excludes raw message text, check-in notes, approved text, matched safety phrases, JWTs, and API keys.
- **Right to Withdraw**: Students can withdraw from the waiting list at any time via `/api/waitlist/withdraw`, releasing any pending slot offers cleanly.
- **Minor Flag Awareness**: Student accounts include `is_minor` (`STU-KABIR` seeded test account) so guardian/age-appropriate notices can be surfaced cleanly.
