# Meanwhile

> *"A waiting list that waits with you."* — Student Triage & Routing prototype for ServiceNow.

## Stack
- **Backend (`apps/api`)**: Python 3.12, FastAPI, Pydantic v2, PyJWT, httpx, psycopg (pool), Supabase Postgres 15, Groq, ServiceNow Table API.
- **Frontend (`apps/web`)**: React 19, Vite, TypeScript, Tailwind CSS, React Router, TanStack Query, Vitest + Testing Library.
- **Database (`db/migrations`)**: Postgres 15 / Supabase SQL migrations.
- **ServiceNow (`servicenow`)**: Scoped `u_mw_*` tables, `x_mw.*` roles, business rules, and UI actions.

## Quick Start

```bash
# 1. Install dependencies
make install

# 2. Start FastAPI backend (http://localhost:8000)
make dev-api

# 3. Start React frontend (http://localhost:5173, proxies /api -> :8000)
make dev-web
```

## Standard Checks

```bash
cd apps/api && pip install -e ".[dev]" && ruff check . && black --check . && python scripts/check_clock_usage.py && pytest -q
cd apps/web && npm ci && npm run lint && npm run typecheck && npm test && npm run build
```

See [CLAUDE.md](CLAUDE.md) and [docs/SPEC.md](docs/SPEC.md) for non-negotiable rules and architecture.
