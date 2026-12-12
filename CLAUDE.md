# CLAUDE.md — Meanwhile Project Rules

## REPO LAYOUT
```
apps/api/app/{main,config,schemas,auth,clock,audit,store,safety,splitter,groq_client,sn_adapter,scheduler}.py  repo/{base,memory,postgres}.py  routers/  insight/  data/
apps/api/{tests,scripts}   apps/web/{src,public}   db/migrations   servicenow/   docs/   .github/workflows
CLAUDE.md (rules)  docs/SPEC.md (this spec)  Makefile  README.md  .env.example
```

## NON-NEGOTIABLE RULES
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

## STANDARD CHECKS (fix until green before finishing any prompt)
API: cd apps/api && pip install -e ".[dev]" && ruff check . && black --check . && python scripts/check_clock_usage.py && pytest -q
Web: cd apps/web && npm ci && npm run lint && npm run typecheck && npm test && npm run build

## WORKING RULES: read CLAUDE.md and docs/SPEC.md first; write complete working code, no TODOs or stubs; add tests for everything; never weaken a test; follow the rules above over anything else; commit when done; reply with what changed, files, check results and anything left.
