<div align="center">

<img src="assets/logo.png" alt="Meanwhile logo" width="88" />

# Meanwhile

**A waiting list that waits with you.** A consent-first student triage, routing, check-in and slot-rescue platform built for the ServiceNow "Student Triage & Routing" track.

[![License](https://img.shields.io/badge/license-not%20specified-lightgrey)](#license)
[![Version](https://img.shields.io/badge/version-1.0.0-blue)](apps/api/pyproject.toml)
[![CI](https://img.shields.io/badge/CI-GitHub%20Actions-2088FF?logo=githubactions&logoColor=white)](.github/workflows/ci.yml)
[![Python](https://img.shields.io/badge/python-3.12-3776AB?logo=python&logoColor=white)](apps/api/pyproject.toml)
[![Node](https://img.shields.io/badge/node-22-339933?logo=nodedotjs&logoColor=white)](.github/workflows/ci.yml)
[![FastAPI](https://img.shields.io/badge/FastAPI-backend-009688?logo=fastapi&logoColor=white)](apps/api)
[![React](https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=black)](apps/web)
[![Status](https://img.shields.io/badge/status-hackathon%20prototype-orange)](#known-limitations)

</div>

> [!IMPORTANT]
> Meanwhile is a **hackathon prototype**. It uses fictional data, mock authentication and an in-memory data store. Do not use it with real student data. See [Known Limitations](#known-limitations).

---

## Table of Contents

- [Project Overview](#project-overview)
- [Key Features](#key-features)
- [Architecture](#architecture)
- [Technology Stack](#technology-stack)
- [Folder Structure](#folder-structure)
- [Installation](#installation)
- [Environment Variables](#environment-variables)
- [Running the Project](#running-the-project)
- [API Documentation](#api-documentation)
- [Database Design](#database-design)
- [Authentication & Authorization](#authentication--authorization)
- [Workflow](#workflow)
- [Security Features](#security-features)
- [Error Handling](#error-handling)
- [Performance Optimizations](#performance-optimizations)
- [Testing](#testing)
- [Deployment](#deployment)
- [CI/CD](#cicd)
- [Logging & Monitoring](#logging--monitoring)
- [Screenshots](#screenshots)
- [Known Limitations](#known-limitations)
- [Future Improvements](#future-improvements)
- [Contributing](#contributing)
- [License](#license)
- [Acknowledgements](#acknowledgements)
- [Maintainer](#maintainer)

---

## Project Overview

### The problem

A student who is told that their first counselling appointment is about three weeks away usually joins a silent list. Nobody checks on them, practical problems (deadlines, fees, housing) go unaddressed, and an appointment that frees up is often wasted because nobody knows who could take it at short notice.

### What Meanwhile does

Meanwhile keeps looking after the student during the wait:

1. The student writes **one free-text request**.
2. A **fixed-rule safety check** runs first. A match shows urgent help immediately and alerts staff.
3. The message is **split into needs**: one wellbeing need plus up to three side needs (academic, finance, accommodation, or "other").
4. The student **approves, edits or withholds** exactly what each team receives.
5. A **Wellbeing Adviser** approves the student onto the counselling waiting list.
6. A **weekly check-in** (better / same / worse) keeps the adviser informed. "Worse" creates a one-working-day follow-up task and moves the student to Tier 1.
7. When a counselling slot is released, it is **offered to the next eligible student** with a time limit and a cascade.
8. A **student-approved pre-session brief** is prepared 48 hours before the session.

### Who it is for

- **Students** waiting for counselling who want a calm, plain-language way to ask for help.
- **Wellbeing Advisers** who need a prioritised work queue that shows only student-approved context.
- **Hackathon judges and developers** evaluating a consent-first design on top of ServiceNow.

### Main objectives

| Objective | How it is addressed |
| --- | --- |
| Safety first | Deterministic phrase rules, never AI, run before any LLM call or draft storage |
| Student control | Per-recipient approval, immutable approved text, withdraw at any time |
| Human decisions | People decide priority and list membership; the system never removes a student |
| Auditability | Append-only, SHA-256 hash-chained audit log with no free text |
| Resilience | ServiceNow and Groq each have a mock mode so a demo never stops |

The non-negotiable design rules live in [CLAUDE.md](CLAUDE.md); the product specification is in [docs/SPEC.md](docs/SPEC.md).

---

## Key Features

| Feature | Description |
| --- | --- |
| **Safety gate** | Seven fixed regular-expression patterns (suicide and self-harm phrases, being hurt or unsafe right now, and Hinglish phrases) run on intake text, edited approval text, check-in notes and brief edits. A match returns bundled Indian helplines (112, Tele-MANAS, KIRAN, campus line), creates one deduplicated `critical_p1` task with a 15-minute SLA, and makes **no LLM call**. Matched phrases are never stored in the audit log. |
| **Need splitting** | A student message becomes one `wellbeing` need plus up to three side needs. With `GROQ_MODE=live` the split uses Groq in JSON mode; otherwise a keyword-based rule splitter is used. |
| **Department-safe drafts** | Academic, finance and accommodation drafts are forced to third person, at most 200 characters, with zero health terms. Anything that fails falls back to a fixed template. |
| **Per-recipient consent** | Every share is approved, edited or withheld individually. Approved text is immutable (`409 approved_text_immutable`). "Other" needs are signposted locally and never sent to ServiceNow. |
| **Adviser waitlist gate** | Approving the wellbeing share creates a `waitlist_review` task. A student only becomes `waiting` after an adviser approves them. |
| **Weekly check-ins** | `better`, `same` or `worse` with an optional 280-character note. The next check-in is due after 7 days; a gentle reminder follows 48 hours after the due time. |
| **Worse check-in escalation** | `worse` sets `worse_flag`, moves the student to Tier 1, creates a high-priority adviser task due in 1 working day and notifies the student. |
| **Availability grid** | Students mark Monday–Friday availability in three blocks (morning 09–12, midday 12–15, afternoon 15–18), all in Asia/Kolkata. |
| **Slot rescue** | A released slot is offered to the eligible waiting student ordered by `(tier, joined_at)`. Offers expire after 60 s (`demo` profile) or 4 h (`standard`), and cascade to the next student up to depth 3. |
| **Pre-session brief** | A draft is generated from 48 hours before a booked slot (immediately if the student accepts inside that window). The student edits (5–500 characters), approves or withholds it. |
| **Urgent help everywhere** | `/urgent` renders helplines that are bundled in the frontend, so it works with no network call. |
| **Local language insights** | A non-diagnostic summary of sentiment, emotion cues, topic keywords, check-in trend, support status and a rule-based risk level. With live Groq, only the sentiment, emotion and keyword labels come from the model; crisis and risk stay local. |
| **Adviser workspace** | Prioritised queue (critical, awaiting waitlist, worse check-ins, department follow-ups), request details, priority changes, clarification requests, task updates, slot management and support-directory management. |
| **ServiceNow bridge** | A mock-first adapter plus a live Table API client for scoped `u_mw_*` tables, with an importable specification, business rules and UI actions in [`servicenow/`](servicenow). |
| **Tamper-evident audit** | Append-only SHA-256 hash chain with a verification endpoint. Forbidden keys (raw text, notes, tokens, secrets) are stripped before hashing. |
| **Accessible UI** | Skip link, keyboard-reachable navigation, `prefers-reduced-motion` support and plain, non-clinical wording. |
| **Conversational intake follow-ups** | Context-aware follow-up questions (up to 5, single-choice or short-text, skippable and editable) in Need Support (`followup.py`, `IntakePage.tsx`). Complete initial message + Q&A context is passed to the final LLM split and insights. |
| **Dynamic student prioritization** | Internal `1–100` priority scoring (`prioritization.py`) factoring request risk, language cues, check-in trends, open tasks and SLA deadlines, exposed to advisers as non-numeric `priority_tier` and `priority_signals` with automatic and manual refresh while preserving Critical P1 precedence. |
| **Intake availability & adviser slot offers** | Optional `Asia/Kolkata` availability and scheduling notes captured during intake, shared with advisers only after consent, with overlapping-availability matching, conflict checks (`409 slot_conflict`) and adviser-initiated slot offers requiring explicit student confirmation. |
| **4-tab Adviser Workspace** | Organized into **Overview**, **Work Queue**, **Calendar & Availability** (daily/weekly/monthly views) and **Resources & Settings**, preserving task selection and unsaved notes across tabs. |
| **Automatic adviser assignment** | Independent ownership module (`assignment.py`) supporting least-loaded, round-robin, relationship-aware suggestions, adviser calendar capacity, manual reassignment with history, and duty-team Critical P1 visibility without altering priority order. |
| **AI Support Assistant & threshold routing** | Adviser-configurable `1–100` threshold (`ai_support.py`, `AiSupportChat.tsx`) recommending AI chat below threshold and Human Adviser at or above threshold, with explicit pathway choice in the approval popup, persistent **Request Human Support** escalation, and strict domain/topic-relevance validation (`allowed`, `clarification_required`, `blocked`, `safety_escalation`). |

---

## Architecture

Meanwhile is a single-page React app served by Vite and a FastAPI backend. All runtime state currently lives **in process memory**; PostgreSQL migrations are provided for a future persistent store but are not connected to the API (see [Database Design](#database-design)).

```mermaid
graph TD
    subgraph Client["Browser"]
        FE["React 19 SPA<br/>(student + adviser UI)"]
        LS[("localStorage<br/>JWT only")]
    end

    subgraph Server["FastAPI service (apps/api)"]
        API["REST API /api/*<br/>JWT + role guards"]
        SAFE["Safety rules<br/>(regex, no AI)"]
        STORE["MeanwhileStore<br/>(in-memory, RLock)"]
        SCHED["Scheduler loop<br/>(every SN_POLL_SECONDS)"]
        CLOCK["VirtualClock"]
        AUDIT["Hash-chained audit log"]
        SNA["ServiceNow adapter<br/>(mock | live)"]
    end

    subgraph External["External services"]
        GROQ["Groq chat completions API"]
        SN["ServiceNow PDI<br/>u_mw_* tables"]
    end

    subgraph Planned["Provided but not connected"]
        PG[("PostgreSQL / Supabase<br/>db/migrations")]
    end

    FE -->|"HTTP /api (Vite proxy or Vercel rewrite)"| API
    FE --- LS
    API --> SAFE
    API --> STORE
    STORE --> CLOCK
    STORE --> AUDIT
    STORE --> SNA
    SCHED --> STORE
    STORE -.->|"live mode only"| GROQ
    SNA -.->|"live mode only"| SN
    STORE -. "not wired" .-> PG
```

| Layer | Responsibility | Location |
| --- | --- | --- |
| Frontend | Student journey, adviser workspace, urgent help | `apps/web/src` |
| Backend | REST API, auth, business rules, scheduler | `apps/api/app` |
| Services | Safety rules, splitter, intelligence, ServiceNow adapter, virtual clock, audit chain | `apps/api/app/*.py` |
| Database | Relational schema, triggers, RPCs and RLS for Postgres 15 (not connected) | `db/migrations` |
| Storage | In-process Python dictionaries and lists | `apps/api/app/store.py` |
| External APIs | Groq (`api.groq.com`) and ServiceNow Table API | `intelligence.py`, `splitter.py`, `sn_adapter.py` |

---

## Technology Stack

### Frontend

| Technology | Version (as declared) | Purpose |
| --- | --- | --- |
| React | `^19.0.1` | UI library |
| TypeScript | `^5.8.3` (`apps/web`) | Static typing |
| Vite | `^8.3.0` | Dev server and bundler |
| Tailwind CSS | `^4.3.3` via `@tailwindcss/vite` | Styling |
| lucide-react | `^0.546.0` | Icons |
| Custom `history` routing | n/a | Client routing in `App.tsx` (`pushState`/`popstate`) |

### Backend

| Technology | Version (as declared) | Purpose |
| --- | --- | --- |
| Python | `>=3.11` (CI uses 3.12) | Runtime |
| FastAPI | `>=0.115.0` | HTTP framework |
| Uvicorn | `>=0.32.0` (`standard`) | ASGI server |
| Pydantic / pydantic-settings | `>=2.9.0` / `>=2.6.0` | Request validation |
| httpx | `>=0.27.2` | Groq and ServiceNow HTTP calls |
| python-dotenv | `>=1.0.1` | `.env` loading |

### Database

| Technology | Purpose |
| --- | --- |
| In-memory store (`MeanwhileStore`) | Runtime persistence today |
| PostgreSQL 15 / Supabase SQL (`db/migrations`) | Schema, triggers, RPCs and RLS provided for future use |

### AI / ML

| Technology | Purpose |
| --- | --- |
| Groq chat completions API | Need splitting (temperature 0.2) and sentiment/emotion/keyword labelling (temperature 0.1) in `live` mode |
| Default model | `openai/gpt-oss-120b` (`GROQ_MODEL`) |
| Local rule engine | Crisis screening, risk level and check-in trend (always local) |

### Cloud and platform

| Technology | Purpose |
| --- | --- |
| Vercel Services | Combined deployment of the Vite frontend and FastAPI backend ([`vercel.json`](vercel.json)) |
| ServiceNow PDI | Scoped app `x_mw` with `u_mw_*` tables and `x_mw.*` roles |

### Authentication

| Technology | Purpose |
| --- | --- |
| Mock login (`/api/auth/mock-login`) | Development and demo sign-in |
| HS256 JWT (custom HMAC implementation in `auth.py`) | Bearer tokens, 60-minute default expiry |

### DevOps

| Technology | Purpose |
| --- | --- |
| GitHub Actions | CI for API and web checks |
| pre-commit | Ruff and Black on `apps/api` |
| Make | Convenience targets |

### Testing and code quality

| Technology | Purpose |
| --- | --- |
| pytest, pytest-asyncio, FastAPI `TestClient` | Backend tests |
| Vitest | Frontend unit tests |
| Ruff, Black | Python lint and format |
| ESLint, Prettier, `tsc --noEmit` | TypeScript lint, format and type checks |
| pip-audit | Dependency audit in CI |

### Other tools

| Tool | Purpose |
| --- | --- |
| `scripts/check_clock_usage.py` | CI guard: business code must not call `datetime.now()`, `utcnow()`, `time.time()` or `date.today()` |
| `scripts/dev-all.mjs` | Starts FastAPI (through `uv`) and Vite together |

---

## Folder Structure

```text
Meanwhile/
├── .github/workflows/ci.yml      # CI: API and web checks
├── .env.example                  # Environment variable template
├── .pre-commit-config.yaml       # Ruff + Black hooks for apps/api
├── .prettierrc                   # Prettier settings
├── .vercelignore                 # Keeps .env files out of deployments
├── CLAUDE.md                     # Non-negotiable project rules
├── Makefile                      # install / dev / test / lint / build targets
├── vercel.json                   # Vercel Services configuration
├── package.json                  # Root Vite app (re-exports apps/web) and scripts
├── vite.config.ts                # Root Vite config (/api proxy to :8000)
├── tsconfig.json
├── eslint.config.js
├── index.html                    # Root HTML entry
├── metadata.json                 # App metadata (name, description)
├── assets/                       # Logo files
├── src/                          # Thin root entry: main.tsx, App.tsx re-export, index.css
├── scripts/
│   └── dev-all.mjs               # Runs FastAPI (via uv) and Vite together
├── apps/
│   ├── api/                      # FastAPI backend
│   │   ├── app/
│   │   │   ├── main.py           # App factory, routes, CORS, scheduler lifespan, SPA fallback
│   │   │   ├── config.py         # Environment-driven Settings
│   │   │   ├── auth.py           # HS256 JWT create/verify
│   │   │   ├── clock.py          # VirtualClock, IST blocks, working-day math
│   │   │   ├── safety.py         # Fixed crisis patterns and helplines
│   │   │   ├── splitter.py       # Need splitting, department-draft sanitising
│   │   │   ├── intelligence.py   # Local analysis + optional Groq labelling
│   │   │   ├── followup.py       # Conversational intake follow-up generation & context builder
│   │   │   ├── prioritization.py # Internal 1-100 dynamic priority scoring & tier signals
│   │   │   ├── assignment.py     # Independent least-loaded / round-robin ownership & workload
│   │   │   ├── ai_support.py     # Domain-restricted AI Support Assistant & topic validator
│   │   │   ├── store.py          # In-memory domain store and business rules
│   │   │   ├── scheduler.py      # Offer expiry, reminders, briefs, SLA escalation
│   │   │   ├── sn_adapter.py     # ServiceNow adapter (mock / live)
│   │   │   ├── audit.py          # Hash-chained audit log
│   │   │   └── schemas.py        # Pydantic request models
│   │   ├── scripts/check_clock_usage.py
│   │   ├── tests/                # pytest suite
│   │   └── pyproject.toml
│   └── web/                      # React frontend
│       ├── src/
│       │   ├── App.tsx           # State, routing, polling, modals
│       │   ├── pages/            # Home, Intake, Consent, Availability, Check-in, Brief,
│       │   │                     # Support, Urgent help, Withdraw, Auth, Adviser workspace
│       │   ├── components/       # TopBar, SlotOfferModal, CheckinPromptModal, intelligence UI,
│       │   │                     # AiSupportChat, AdviserResourceAdmin, adviser/* tabs, ui/kinetic-grid
│       │   ├── lib/              # api client, availability, countdown, limits, time
│       │   ├── hooks/usePolling.ts
│       │   ├── data/urgentHelp.ts  # Bundled helplines (no network)
│       │   ├── strings/en.ts     # All user-facing copy
│       │   ├── types.ts
│       │   └── __tests__/        # Vitest unit tests
│       ├── package.json
│       └── vite.config.ts
├── db/migrations/                # 001–011 Postgres/Supabase SQL (not connected to the API)
├── servicenow/                   # Update-set spec, tables/ACLs, business rules, UI actions
└── docs/                         # SPEC, architecture, DPDP notes, demo script, Vercel guide
```

| Folder | Purpose |
| --- | --- |
| `apps/api` | Python backend: the only server in the project |
| `apps/web` | Frontend source, tests and its own `package.json` and lockfile |
| `src/` (root) | Thin entry that renders `apps/web/src/App`, used by the root Vite config and Vercel |
| `db/migrations` | Ordered SQL files for a Postgres 15 / Supabase database |
| `servicenow` | Declarative ServiceNow configuration and server-side scripts |
| `docs` | Specification and operational documentation |

---

## Installation

### Prerequisites

| Tool | Version | Needed for |
| --- | --- | --- |
| Python | 3.11+ (3.12 recommended; used by CI) | Backend |
| Node.js | 22 (used by CI) | Frontend |
| npm | bundled with Node | Frontend |
| [uv](https://docs.astral.sh/uv/) | any recent | Only for `npm run dev:all` |
| GNU Make | optional | `make` shortcuts |

### 1. Clone

The repository URL is not recorded in the project files; substitute your own.

```bash
git clone https://github.com/<your-org>/Meanwhile.git
cd Meanwhile
```

### 2. Configure environment variables

```bash
cp .env.example .env
```

The backend reads `.env` from the repository root. See [Environment Variables](#environment-variables) for which entries are actually used. The defaults in `.env.example` run the whole app in mock mode with no external services.

### 3. Install dependencies

```bash
# Backend (a virtual environment is recommended)
cd apps/api
python -m venv .venv
source .venv/bin/activate        # Windows: .venv\Scripts\activate
pip install -e ".[dev]"
cd ../..

# Frontend
cd apps/web
npm ci
cd ../..
```

Or, using Make (installs into your active Python environment and uses `npm install`):

```bash
make install
```

### 4. Database setup and migrations

**Not required to run the app.** The API does not connect to a database; `DATABASE_URL` and `REPOSITORY` appear in `.env.example` but are not read by any code. The SQL in `db/migrations` is provided for a future persistent store. If you want to apply it to a Supabase or Postgres 15 database, review and run the files manually, in order:

```text
001_schema.sql                      002_triggers_rpcs.sql
003_rls.sql                         004_seed.sql (intentionally empty of data)
005_adviser_workflow.sql            006_adviser_resource_management.sql
007_runtime_persistence_fields.sql  008_offer_notifications.sql
009_withdraw_waitlist.sql           010_intake_clarification.sql
011_ai_support_assistant.sql
```

The application does not run migrations. The row-level-security policies in `003`, `005` and `006` call `auth.uid()`, so they expect Supabase Auth.

### 5. Run

```bash
make dev-api     # terminal 1: http://localhost:8000
make dev-web     # terminal 2: http://localhost:5173
```

Open <http://localhost:5173>. Choose a student profile (for example `STU-AISHA`) or the Wellbeing Adviser profile (`ADV-MEERA-S`) on the sign-in page.

### Docker

Not found in the current project. There is no `Dockerfile` or `docker-compose.yml`.

### Production setup

The only documented production path is the Vercel demo deployment. See [Deployment](#deployment).

---

## Environment Variables

The backend loads `.env` from the **repository root** (`apps/api/app/config.py`). Only the variables below are read by the code. Values from `.env.example` are placeholders; never commit real secrets.

### Backend (FastAPI)

| Variable | Description | Default in code | Required |
| --- | --- | --- | --- |
| `APP_ENV` | Environment name. `prod` or `production` disables startup demo seeding. | `development` | No |
| `ALLOWED_ORIGINS` | Comma-separated CORS allow-list. | `http://localhost:3000,http://localhost:5173` | No |
| `JWT_SECRET` | HMAC secret for signing JWTs. If unset, a random secret is generated per process, so tokens do not survive restarts or work across instances. | random per process | **Yes** (any deployment with more than one process) |
| `JWT_EXPIRY_MINUTES` | Access-token lifetime. | `60` | No |
| `MOCK_AUTH` | Enables `/api/auth/profiles` and `/api/auth/mock-login`. Demo use only. | `true` | No |
| `DEMO_MODE` | Enables `/api/demo/*` endpoints. When `false` they return `404`. | `true` | No |
| `DEMO_KEY` | Value required in the `X-Demo-Key` header for `/api/demo/*`. **If empty, the demo endpoints need no key.** | empty | **Yes** whenever `DEMO_MODE=true` is reachable by others |
| `TIMER_PROFILE` | `demo` (60 s offer TTL) or `standard` (4 h offer TTL). | `demo` | No |
| `TIMEZONE` | Read into settings, but business logic uses a fixed `Asia/Kolkata`. | `Asia/Kolkata` | No |
| `GROQ_MODE` | `live` or `mock`. If unset, becomes `live` when `GROQ_API_KEY` is set, otherwise `mock`. | derived | No |
| `GROQ_API_KEY` | Groq API key. | empty | Only when `GROQ_MODE=live` |
| `GROQ_MODEL` | Groq model identifier. | `openai/gpt-oss-120b` | No |
| `GROQ_TIMEOUT_SECONDS` | Per-request timeout for Groq calls. | `8` | No |
| `SN_MODE` | `mock` or `live`. Anything else is treated as `mock`. | `mock` | No |
| `SN_INSTANCE_URL` | ServiceNow instance base URL. | empty | Only when `SN_MODE=live` |
| `SN_USER` | ServiceNow integration user (`x_mw.integration`). | empty | Only when `SN_MODE=live` |
| `SN_PASS` | ServiceNow integration password. | empty | Only when `SN_MODE=live` |
| `SN_POLL_SECONDS` | Interval of the background scheduler loop. | `10` | No |

### Frontend (Vite)

| Variable | Description | Default in code | Required |
| --- | --- | --- | --- |
| `VITE_API_BASE_URL` | Base path for API calls. | `/api` | No |
| `VITE_DEMO_KEY` | Sent as `X-Demo-Key` on `/api/demo/*` calls. It is bundled into the client, so never use a real secret here. | empty | No |
| `DISABLE_HMR` | Root `vite.config.ts` only: set to `true` to disable HMR and file watching. | unset | No |

### Present in `.env.example` but not read by any code

`PORT`, `REPOSITORY`, `DATABASE_URL`, `RETENTION_MONTHS`, `MIN_LEAD_MINUTES`, `NOTICE_VERSION`, `AI_INSIGHTS_ENABLED`, `RISK_WEIGHTS`, `PRIORITY_WEIGHTS`, `PRIORITY_SUGGEST_THRESHOLD`, `SMART_RESCUE_MODE`, `MODEL_VERSION`, `VITE_API_MODE`, `VITE_MOCK_AUTH`, `VITE_DEMO_MODE`.

These correspond to features described in [docs/SPEC.md](docs/SPEC.md) that are not implemented yet. Setting them has no effect. Use `--port` to change the Uvicorn port.

---

## Running the Project

All commands are copy-paste ready from the repository root unless a `cd` is shown.

### Development

```bash
# Option A: two terminals
make dev-api        # uvicorn app.main:app --reload --port 8000
make dev-web        # Vite on http://localhost:5173, proxies /api to :8000

# Option B: one terminal (needs the root npm install and uv)
npm install
npm run dev:all
```

Without Make:

```bash
cd apps/api && uvicorn app.main:app --reload --port 8000
cd apps/web && npm run dev
```

Interactive API docs are available at <http://localhost:8000/docs> (FastAPI's built-in OpenAPI UI).

### Production-style, single process

If `apps/web/dist` exists, FastAPI serves the built SPA (`/assets` plus an `index.html` fallback for non-`/api` paths).

```bash
cd apps/web && npm ci && npm run build && cd ../..
cd apps/api && uvicorn app.main:app --host 0.0.0.0 --port 8000
```

### Containers

Not found in the current project.

### Run the tests

```bash
make test                                   # API clock check + pytest, then web Vitest

cd apps/api && pytest -q                    # backend only
cd apps/web && npm test                     # frontend only
```

### Build

```bash
make build                                  # cd apps/web && npm run build
npm run build                               # root Vite build (what Vercel uses)
```

### Lint and format

```bash
# Backend
cd apps/api && ruff check . && black --check .
cd apps/api && python scripts/check_clock_usage.py

# Frontend
cd apps/web && npm run lint && npm run typecheck
cd apps/web && npm run format:check
```

`make lint` runs the backend and frontend lint steps together. To auto-fix formatting: `black .` and `ruff check --fix .` in `apps/api`, and `npx prettier --write "src/**/*.{ts,tsx,css}"` in `apps/web`. Install the pre-commit hooks with `pre-commit install`.

### Full check suite (what CI runs)

```bash
cd apps/api && pip install -e ".[dev]" && ruff check . && black --check . \
  && python scripts/check_clock_usage.py && pip-audit && pytest -q
cd apps/web && npm ci && npm run lint && npm run typecheck && npm test && npm run build
```

> [!NOTE]
> `make hero` references `apps/api/scripts/hero.py`, which does not exist. The root-level `npm run lint` currently fails inside ESLint (`scopeManager.addGlobals is not a function`); use the `apps/web` lint instead.

---

## API Documentation

- Base path: `/api`. Content type: JSON.
- Interactive docs: `/docs` (Swagger UI) and `/openapi.json`.
- Authenticated routes need `Authorization: Bearer <access_token>`.
- Student routes accept any valid token. Adviser routes require `role == "adviser"`. Demo routes require `DEMO_MODE=true` and, when `DEMO_KEY` is set, an `X-Demo-Key` header.

### Public

| Method | Endpoint | Description |
| --- | --- | --- |
| `GET` | `/api/health` | Status, virtual clock (UTC and IST), `sn_mode`, `groq_mode`, `timer_profile` |
| `GET` | `/api/auth/profiles` | Selectable mock profiles (students and adviser). `403 mock_auth_disabled` when `MOCK_AUTH=false` |
| `POST` | `/api/auth/mock-login` | Body `{"student_ref": "STU-AISHA"}`; returns a JWT and the user |
| `GET` | `/api/support-items` | Support directory, ordered by `sort_order` |

### Student (bearer token)

| Method | Endpoint | Description |
| --- | --- | --- |
| `GET` | `/api/me` | Current user |
| `POST` | `/api/requests` | Submit free text (20–2000 chars). Returns shares and insights, or the urgent-help payload |
| `PUT` | `/api/requests/{request_id}/approval` | Approve or withhold each share (1–6 decisions; optional `edited_text` ≤ 500) |
| `DELETE` | `/api/requests/{request_id}` | Discard a request that has no approved share |
| `GET` | `/api/waitlist/me` | Waitlist entry, booked slot and the student's requests with shares |
| `POST` | `/api/waitlist/withdraw` | Withdraw from the list; pending offers are declined and cascaded |
| `GET` / `PUT` | `/api/availability` | Read or update the Monday–Friday availability grid |
| `POST` | `/api/checkins` | `{"mood": "better\|same\|worse", "note_text": "≤280 chars"}` |
| `GET` | `/api/offers/active` | The pending, unexpired slot offer, or `{"offer": null}` |
| `POST` | `/api/offers/{offer_id}/accept` | Accept an offer (`409 offer_expired` if no longer valid) |
| `POST` | `/api/offers/{offer_id}/decline` | Decline an offer; triggers the cascade |
| `GET` | `/api/notifications` | Notifications, newest first |
| `POST` | `/api/notifications/{id}/read` | Mark a notification as read |
| `GET` | `/api/briefs/current` | The student's latest brief |
| `GET` / `PUT` | `/api/briefs/{brief_id}` | Read, or edit the draft (`{"draft_text": "5–500 chars"}`) |
| `POST` | `/api/briefs/{brief_id}/approve` | Approve and deliver the brief |
| `POST` | `/api/briefs/{brief_id}/withhold` | Withhold the brief |
| `POST` | `/api/intake/clarify/start` | Start conversational intake follow-up questions (runs safety rules first) |
| `POST` | `/api/intake/clarify/{session_id}/step` | Submit, skip or edit follow-up answers and advance clarification |
| `GET` | `/api/intake/clarify/{session_id}` | Resume an existing clarification session |
| `POST` | `/api/requests/{request_id}/pathway` | Record explicit student pathway choice (`ai_support` or `human_adviser`) |
| `GET` | `/api/requests/{request_id}/available-slots` | List open slots matching the student's availability |
| `POST` | `/api/ai-support/conversations` | Start or resume an AI Support Assistant conversation |
| `GET` | `/api/ai-support/conversations/{conversation_id}` | Read own AI Support conversation |
| `POST` | `/api/ai-support/conversations/{conversation_id}/messages` | Send a message (safety check + topic-relevance gate + Groq reply) |
| `POST` | `/api/ai-support/conversations/{conversation_id}/end` | End an active AI Support conversation |
| `POST` | `/api/ai-support/conversations/{conversation_id}/escalate` | Escalate from AI Support to the human adviser/waitlist workflow |

### Wellbeing Adviser (`role = adviser`)

| Method | Endpoint | Description |
| --- | --- | --- |
| `GET` | `/api/adviser/queue?category=` | Prioritised tasks, counts and requests awaiting review. Categories: `all`, `all_open`, `critical_alerts`, `awaiting_waitlist`, `worse_checkins`, `dept_followups`, or a raw task category |
| `GET` | `/api/adviser/requests/{request_id}` | Approved-context request detail (raw text and withheld shares are omitted; only a withheld count is shown) |
| `POST` | `/api/adviser/requests/{request_id}/approve-waitlist` | Admit the student to the waiting list; optional `priority` and `internal_notes` |
| `POST` | `/api/adviser/requests/{request_id}/priority` | Set `standard` or `high` |
| `POST` | `/api/adviser/requests/{request_id}/request-clarification` | Return a note (5–280 chars) to the student |
| `POST` | `/api/adviser/requests/{request_id}/offer-resource` | Offer a support-directory item to the student |
| `POST` | `/api/adviser/tasks/{task_id}/update` | Change status, priority and notes. Resolving `critical_alert` or `worse_checkin` tasks needs a note of at least 5 characters |
| `GET` / `POST` | `/api/adviser/slots` | List or create counselling slots |
| `PUT` / `DELETE` | `/api/adviser/slots/{slot_id}` | Edit or delete a slot (`409 slot_not_editable` if held or booked) |
| `POST` | `/api/adviser/support-items` | Create a support item |
| `PUT` / `DELETE` | `/api/adviser/support-items/{item_id}` | Edit or delete a support item |
| `POST` | `/api/adviser/priorities/refresh` | Recalculate internal priority scores across all eligible students and reorder the queue |
| `GET` | `/api/adviser/availability-overview` | Eligible student preferences, overlapping blocks, slot statuses and offer confirmations |
| `POST` | `/api/adviser/slots/{slot_id}/offer` | Hold an open/released slot and offer it to a waiting student for confirmation |
| `GET` | `/api/adviser/workloads` | Read-only duty-team workload metrics and adviser calendar availability |
| `PUT` | `/api/adviser/calendars/{adviser_ref}` | Update adviser assignment availability, working blocks and concurrent capacity |
| `POST` | `/api/adviser/tasks/auto-assign` | Assign unassigned open tasks (`least_loaded` or `round_robin`) without altering priority |
| `POST` | `/api/adviser/tasks/{task_id}/reassign` | Manually reassign task ownership while preserving priority, SLA and assignment history |
| `GET` | `/api/adviser/ai-support/config` | Current AI threshold, update history and AI conversation overview |
| `PUT` | `/api/adviser/ai-support/threshold` | Update the `1–100` AI support eligibility threshold |
| `GET` | `/api/adviser/ai-support/conversations/{conversation_id}` | Inspect a student AI conversation (requires approved wellbeing consent) |

### Demo console (`DEMO_MODE=true`; `X-Demo-Key` when `DEMO_KEY` is set)

| Method | Endpoint | Description |
| --- | --- | --- |
| `GET` | `/api/demo/state` | Clock, modes and counters (waiting, offered, booked, audit chain validity) |
| `POST` | `/api/demo/clock/advance` | `{"preset": "+1h\|+1d\|+7d"}` or `{"seconds": 1..31536000}`; runs a scheduler tick |
| `POST` | `/api/demo/tick` | Run one scheduler tick |
| `POST` | `/api/demo/slot/release` | Release a slot (`{"slot_id": "..."}` optional) and start the offer cascade |
| `POST` | `/api/demo/config` | Switch `sn_mode`, `groq_mode` or `timer_profile` at runtime |
| `POST` | `/api/demo/reset` | Re-seed all demo data and reset the clock and audit chain |
| `GET` | `/api/demo/audit` | Last 50 audit entries and chain validity |
| `GET` | `/api/demo/audit/verify` | Verify the full hash chain |
| `GET` | `/api/demo/adviser/queue`, `/api/demo/adviser/requests/{id}` | Adviser reads without a staff token |
| `POST` | `/api/demo/adviser/approve-waitlist`, `request-clarification`, `task-update`, `set-priority`, `decline-share`, `seed-samples` | Adviser actions as the seeded adviser `ADV-MEERA-S` |

### Examples

**`GET /api/health`**

```json
{
  "status": "ok",
  "now_utc": "2026-12-11T04:00:00+00:00",
  "now_ist": "2026-12-11T09:30:00+05:30",
  "sn_mode": "mock",
  "groq_mode": "mock",
  "timer_profile": "demo"
}
```

**`POST /api/auth/mock-login`**

```bash
curl -s -X POST http://localhost:8000/api/auth/mock-login \
  -H "Content-Type: application/json" \
  -d '{"student_ref": "STU-AISHA"}'
```

```json
{
  "access_token": "<jwt>",
  "token_type": "bearer",
  "mock_auth": true,
  "user": {
    "id": "10000000-0000-0000-0000-000000000001",
    "student_ref": "STU-AISHA",
    "display_name": "Aisha Khan",
    "email": "aisha.khan@university.edu",
    "role": "student",
    "is_minor": false
  }
}
```

**`POST /api/requests`**: normal response (abridged)

```json
{
  "safety_triggered": false,
  "request_id": "7ee438c9-9016-4239-8d8a-578121be8926",
  "status": "pending_consent",
  "used_fallback": true,
  "intelligence": {
    "sentiment": { "label": "negative", "evidence": ["overwhelmed"] },
    "keywords": [{ "category": "Study", "terms": ["assignment", "deadline"] }],
    "behaviorTrend": { "label": "insufficient_history", "checkinsAnalyzed": 0 },
    "riskAssessment": { "level": "medium", "priority": "standard", "method": "local_rules" },
    "analysisProvider": "local_demo"
  },
  "shares": [
    {
      "id": "24c2312c-fb4b-4666-9dad-d7ada053199f",
      "recipient_code": "wellbeing",
      "status": "pending_approval",
      "approved_text": null,
      "send_to_servicenow": true
    }
  ]
}
```

**`POST /api/requests`**: safety rule matched

```json
{
  "safety_triggered": true,
  "request_id": "<uuid>",
  "urgent_helplines": [
    { "name": "Emergency Services (India)", "number": "112", "hours": "24/7 immediate response", "scope": "National emergency" },
    { "name": "Tele-MANAS (National Mental Health Helpline)", "number": "14416 / 1800-891-4416", "hours": "24/7 toll-free, multi-language", "scope": "National tele-support" }
  ]
}
```

(The real response also lists KIRAN and the campus care line, and includes an `intelligence` block.)

**`PUT /api/requests/{id}/approval`**

```json
{
  "decisions": [
    { "share_id": "<wellbeing-share-id>", "decision": "approve" },
    { "share_id": "<academic-share-id>", "decision": "approve", "edited_text": "Student requests an extension review for upcoming coursework." },
    { "share_id": "<housing-share-id>", "decision": "withhold" }
  ]
}
```

**`POST /api/checkins`**

```json
{ "mood": "worse", "note_text": "Workload and sleep have felt harder this week." }
```

```json
{ "safety_triggered": false, "checkin_id": "<uuid>", "mood": "worse", "tier": 1, "sla_task": { "category": "worse_checkin", "priority": "high" }, "intelligence": { "...": "..." } }
```

**`GET /api/offers/active`**

```json
{
  "offer": {
    "id": "<uuid>",
    "slot_id": "30000000-0000-0000-0000-000000000001",
    "counsellor_label": "Counsellor A",
    "starts_at": "2026-12-14T04:00:00+00:00",
    "ends_at": "2026-12-14T04:50:00+00:00",
    "cascade_depth": 1,
    "offered_at": "2026-12-11T04:00:00+00:00",
    "expires_at": "2026-12-11T04:01:00+00:00",
    "seconds_remaining": 60
  }
}
```

### Status codes

| Code | Meaning in this API |
| --- | --- |
| `200` / `201` | Success (`201` for created slots and support items) |
| `401` | `missing_token`, `Invalid token format`, `Invalid token signature` or `Token expired` |
| `403` | `adviser_role_required`, `invalid_demo_key`, `mock_auth_disabled` |
| `404` | Unknown entity, or `demo_disabled` |
| `409` | State conflicts such as `approved_text_immutable`, `offer_expired`, `offer_not_pending`, `slot_not_editable`, `cannot_delete_approved_request` |
| `422` | Pydantic validation errors (FastAPI's default list-shaped `detail`) and some business validations |
| `502` | Live Groq analysis failed (message explains the cause) |

---

## Database Design

### Current runtime storage

`MeanwhileStore` (`apps/api/app/store.py`) keeps every entity in Python dictionaries and lists guarded by a re-entrant lock, and seeds itself on construction. The audit log and ServiceNow mock records are also in memory. **A restart resets all data.** No ORM and no database driver is used at runtime (`psycopg` is declared in `pyproject.toml` but never imported).

### Provided PostgreSQL schema (not connected)

`db/migrations` targets Postgres 15 / Supabase. There is no ORM; the files are plain SQL.

| Migration | Contents |
| --- | --- |
| `001_schema.sql` | Core tables, check constraints, partial unique indexes on offers, rescue-order index |
| `002_triggers_rpcs.sql` | `approved_text` immutability triggers, append-only audit triggers, SHA-256 hash-chain trigger, `append_audit`, `allocate_initial_slot`, `create_offer`, `accept_offer`, `decline_or_expire_offer` (row locking with `FOR UPDATE SKIP LOCKED`) |
| `003_rls.sql` | Row-level security for student-owned rows; `UPDATE`/`DELETE` on `audit_log` revoked |
| `004_seed.sql` | Intentionally empty (comments only) |
| `005_adviser_workflow.sql` | `adviser_tasks`, clarification fields, `awaiting_approval` status, adviser RLS policies |
| `006_adviser_resource_management.sql` | RLS for adviser management of `slots` and `support_items` |
| `007_runtime_persistence_fields.sql` | `request_shares.send_to_servicenow`, `adviser_tasks.sn_record_number` |
| `008_offer_notifications.sql` | Triggers that notify on new and accepted offers |
| `009_withdraw_waitlist.sql` | `withdraw_waitlist` RPC (atomic withdrawal and offer cascade) |
| `010_intake_clarification.sql` | Adds `clarification_json` to `requests` for storing intake Q&A |
| `011_ai_support_assistant.sql` | `ai_support_settings`, pathway columns on `requests`, `ai_support_conversations`, `ai_support_messages` |

Note: the SQL `waitlist_entries.tier` column defaults to `2` and nothing in the migrations updates it. The `create_offer` RPC computes the tier from `worse_flag` and `adviser_priority` instead.

### Entity-relationship diagram

Derived from `001`, `005` and `007`.

```mermaid
erDiagram
    users ||--o{ requests : submits
    requests ||--o{ request_shares : "split into"
    users ||--o{ request_shares : owns
    users ||--o| waitlist_entries : "has one"
    users ||--o{ availability_blocks : sets
    users ||--o{ checkins : submits
    users ||--o{ briefs : receives
    users ||--o{ notifications : receives
    users ||--o{ offers : receives
    slots ||--o{ offers : "offered as"
    waitlist_entries ||--o{ offers : "targets"
    slots ||--o{ briefs : "prepared for"
    requests ||--o{ adviser_tasks : "may raise"
    request_shares ||--o{ adviser_tasks : "may raise"
    users ||--o{ adviser_tasks : "may concern"

    users {
        uuid id PK
        text student_ref UK
        text display_name
        text email UK
        text role "student, adviser, demo_admin"
        boolean is_minor
    }
    requests {
        uuid id PK
        uuid user_id FK
        text raw_text "20 to 2000 chars"
        boolean safety_flagged
        jsonb needs_json
        text status
    }
    request_shares {
        uuid id PK
        uuid request_id FK
        uuid user_id FK
        text recipient_code "wellbeing, academic, finance, accommodation, other"
        text draft_text
        text approved_text "immutable once approved_at is set"
        text status
        text sn_sys_id
        boolean send_to_servicenow
        timestamptz sla_due_at
    }
    waitlist_entries {
        uuid id PK
        uuid user_id FK "unique"
        text status "awaiting_approval, waiting, offered, booked, withdrawn"
        boolean worse_flag
        text adviser_priority "standard, high"
        text last_checkin_mood
        timestamptz joined_at
        timestamptz next_checkin_due_at
    }
    availability_blocks {
        uuid id PK
        uuid user_id FK
        smallint day_of_week "1 to 5"
        text block_code "morning, midday, afternoon"
        boolean available
    }
    slots {
        uuid id PK
        text counsellor_label
        timestamptz starts_at
        timestamptz ends_at
        text status "open, held, booked, released"
        uuid held_by_user_id FK
        uuid booked_by_user_id FK
    }
    offers {
        uuid id PK
        uuid slot_id FK
        uuid user_id FK
        uuid waitlist_entry_id FK
        smallint cascade_depth "1 to 3"
        text status "pending, accepted, declined, expired"
        timestamptz expires_at
    }
    checkins {
        uuid id PK
        uuid user_id FK
        text mood "better, same, worse"
        text note_text "max 280 chars"
        boolean safety_flagged
    }
    briefs {
        uuid id PK
        uuid user_id FK
        uuid slot_id FK
        text draft_text
        text approved_text
        text status "draft, approved, withheld, sent"
    }
    notifications {
        uuid id PK
        uuid user_id FK
        text kind
        text title
        timestamptz read_at
    }
    adviser_tasks {
        uuid id PK
        text trigger_key UK
        text category "waitlist_review, worse_checkin, critical_alert, dept_followup"
        text priority "critical_p1, high, standard"
        text status "open, in_progress, awaiting_clarification, resolved"
        uuid user_id FK
        uuid request_id FK
        uuid share_id FK
        timestamptz sla_due_at
    }
    support_items {
        uuid id PK
        text category
        text title
        text contact_value
        boolean is_urgent
    }
    audit_log {
        bigint seq UK
        text actor_ref
        text action
        jsonb metadata_json
        text prev_hash
        text row_hash
    }
```

Standalone tables not shown above: `sn_sync_cursor` and `virtual_clock_state`. Partial unique indexes enforce at most one pending offer per slot, one accepted offer per slot, and one pending offer per user.

---

## Authentication & Authorization

### Model

| Aspect | Implementation |
| --- | --- |
| Identity | **Mock sign-in only.** Choose a seeded profile; there is no password, OAuth or SSO. |
| Token | HS256 JWT built with Python's `hmac`/`hashlib` (`app/auth.py`); signature checked with `hmac.compare_digest`. |
| Claims | `sub` (user id), `student_ref`, `display_name`, `role`, `is_minor`, `iat`, `exp` |
| Lifetime | `JWT_EXPIRY_MINUTES` (default 60). Expiry is evaluated against the **virtual clock** (see [Known Limitations](#known-limitations)). |
| Transport | `Authorization: Bearer <token>` header. No cookies and no sessions. |
| Client storage | `localStorage` key `meanwhile.auth.token`; restored on page load via `GET /api/me`. |
| Roles in use | `student`, `adviser`. Departments are ServiceNow groups, not app users. |
| Authorization | `require_adviser_role` guards every `/api/adviser/*` route; student routes scope data by the token's `sub`. Demo routes use `X-Demo-Key`. |

### Seeded profiles

| `student_ref` | Role | Notes |
| --- | --- | --- |
| `STU-AISHA` | student | Hero journey from the demo script |
| `STU-ROHAN`, `STU-MEERA`, `STU-PRIYA`, `STU-DEV`, `STU-ANANYA`, `STU-ZOYA`, `STU-ADITHYASAI` | student | Varied waitlist states and availability |
| `STU-KABIR` | student | Seeded with `is_minor = true` |
| `ADV-MEERA-S` | adviser | Wellbeing Adviser |
| `ADV-ARJUN-K`, `ADV-SNEHA-R` | adviser | Additional duty-team advisers for workload balancing and reassignment |

### Login flow

```mermaid
sequenceDiagram
    actor U as User
    participant W as React app
    participant A as FastAPI
    U->>W: Open app
    W->>A: GET /api/auth/profiles
    A-->>W: profiles (if MOCK_AUTH=true)
    U->>W: Pick a profile
    W->>A: POST /api/auth/mock-login
    A-->>W: access_token + user
    W->>W: Save token in localStorage
    W->>A: Authenticated calls with Bearer token
    A-->>W: 401 on missing, invalid or expired token
    W->>W: Clear token and return to sign-in
```

Roles that appear in [docs/SPEC.md](docs/SPEC.md) such as `duty_lead`, `counselling` and `head` are Not found in the current project.

---

## Workflow

### Student request lifecycle

```mermaid
flowchart TD
    A([Student writes request]) --> B{Safety rules match?}
    B -- Yes --> U[Urgent help screen<br/>helplines + critical_p1 task<br/>no LLM call]
    B -- No --> C[Local insights + Groq labels if live]
    C --> D[Split into needs<br/>Groq live or rule-based]
    D --> E[Sanitise department drafts<br/>third person, max 200 chars, no health terms]
    E --> F{Student reviews each recipient}
    F -- Withhold --> G[Nothing is sent]
    F -- Edit --> H{Safety rules match edited text?}
    H -- Yes --> U
    H -- No --> I
    F -- Approve --> I[Approved text locked]
    I --> J[Send to ServiceNow<br/>unless recipient is other]
    J --> K[Waitlist entry: awaiting_approval<br/>adviser waitlist_review task, due in 1 working day]
    K --> L{Adviser decision}
    L -- Request clarification --> F
    L -- Approve --> M[Status: waiting]
```

### Waiting, check-in and slot rescue

```mermaid
flowchart TD
    M[Waiting] --> N[Weekly check-in due after 7 days<br/>reminder after 48 h]
    N --> O{Mood}
    O -- worse --> P[worse_flag, Tier 1<br/>adviser task due in 1 working day]
    O -- same or better --> M
    P --> M
    M --> Q[Slot released]
    Q --> R{Eligible student?<br/>waiting, availability matches,<br/>not offered this slot}
    R -- No --> S[Slot stays open]
    R -- Yes --> T[Offer to lowest tier, then earliest joined_at]
    T --> V{Response}
    V -- Accept --> W[Booked]
    V -- Decline or expire --> X{Cascade depth less than 3?}
    X -- Yes --> R
    X -- No --> S
    W --> Y[Brief drafted from 48 h before session]
    Y --> Z[Student edits, approves or withholds]
```

### Request path through the system

User → React page → `lib/api.ts` (`fetch` with Bearer token) → FastAPI route and guards → `MeanwhileStore` business rule (safety, consent, tier, cascade) → audit append and, where relevant, ServiceNow adapter → JSON response → React state update. The student UI also polls every 10 seconds (paused while the tab is hidden) to pick up offers, notifications and status changes.

---

## Security Features

| Area | What the code does |
| --- | --- |
| **Input validation** | Pydantic models enforce lengths and enums on every body (for example intake 20–2000, check-in note ≤ 280, brief 5–500). The frontend mirrors these limits in `lib/limits.ts`. |
| **Authentication** | Signed, expiring HS256 bearer tokens; constant-time signature and demo-key comparison. |
| **Authorization** | Adviser-only routes behind a role guard; demo routes behind `DEMO_MODE` and `X-Demo-Key`; student reads and writes are scoped to the token's `sub`. |
| **Data minimisation** | Department drafts are stripped of health terms; adviser request detail omits raw text and withheld shares; `other` needs never reach ServiceNow. |
| **Safety rules** | Deterministic regular expressions run before any model call; Groq is never contacted for a matched message. |
| **Model output validation** | Groq responses are parsed as strict JSON; labels must come from fixed allow-lists and evidence terms must appear verbatim in the student's text. |
| **Audit hygiene** | `sanitize_audit_metadata` drops keys such as `raw_text`, `note_text`, `approved_text`, `matched_phrase`, `token`, `api_key`, `password` and `secret` before hashing. |
| **Immutability** | Approved share and brief text cannot change (`409`); SQL triggers repeat this for a future database. |
| **CORS** | Origin allow-list from `ALLOWED_ORIGINS`; methods `GET, POST, PUT, DELETE`; headers `Authorization`, `Content-Type`, `X-Demo-Key`; credentials allowed. |
| **Static file safety** | The SPA fallback resolves paths and serves only files inside `apps/web/dist`. |
| **Secrets management** | Read from environment variables; `.gitignore` excludes `.env*` (except `.env.example`) and `.vercelignore` keeps them out of deployments. |
| **Dependency auditing** | `pip-audit` runs in CI. |
| **Encryption** | Not found in the current project. The app does not manage TLS or encrypt stored data; terminate TLS at the host (Vercel does this). |
| **Rate limiting** | Not found in the current project. |
| **CSRF** | No CSRF middleware found. Authentication uses an `Authorization` header rather than cookies. |

---

## Error Handling

- **Error body:** FastAPI's default `{"detail": "<code>"}` for application errors (for example `{"detail": "approved_text_immutable"}`). Validation failures return `422` with FastAPI's list-shaped `detail`. The `request_id` field described in the specification is Not found in the current project.
- **Mapping:** `KeyError` raised by the store becomes `404`; `ValueError` becomes `409` or `422` depending on the route.
- **Groq failures:** `GroqUnavailableError` carries a safe, actionable message (bad key, wrong model, rate limit, timeout, connection error, invalid response) and surfaces as `502` when the insight analysis fails. If analysis succeeds but splitting fails, the API falls back to the rule-based splitter and sets `used_fallback: true`.
- **Retries:** Groq splitting tries twice on timeouts, connection errors and malformed responses; HTTP error statuses are not retried. The ServiceNow poll uses exponential backoff (10 s doubling to a 300 s cap) after failures.
- **Scheduler resilience:** each scheduler tick is wrapped in a try/except, so one failure is logged as a warning and the loop continues.
- **Demo startup:** if seeding sample journeys fails with live Groq, startup retries once with `groq_mode` temporarily set to `mock`.
- **Frontend:** `ApiError` carries `status` and `detail`; the app clears expired sessions on `401`/`404`, shows a retry panel when session restore fails, and shows a friendly message when an offer has expired (`409`).

---

## Performance Optimizations

| Technique | Where |
| --- | --- |
| Code splitting | `BriefPage` and `AdviserWorkspacePage` are lazy-loaded with `React.lazy`/`Suspense` |
| Visibility-aware polling | `usePolling` pauses the 10 s refresh while the tab is hidden |
| Parallel fetching | Student state loads five endpoints with `Promise.all` |
| Atomic updates | A single re-entrant lock serialises store mutations (backend) |
| Slot-rescue indexes (SQL) | `idx_waitlist_rescue_order`, partial unique indexes on offers, `idx_adviser_tasks_queue`, `idx_notifications_user_created` |
| Row locking (SQL) | `FOR UPDATE SKIP LOCKED` in offer RPCs |
| Reduced motion | The animated background respects `prefers-reduced-motion` |

Caching, response compression, server-side pagination and background job queues are Not found in the current project. Periodic work runs in a single in-process `asyncio` loop.

---

## Testing

### Backend (pytest)

| File | Covers |
| --- | --- |
| `tests/test_meanwhile_core.py` | Safety before LLM and storage, splitter and sanitiser, consent immutability, IST availability and working-day math, waitlist gate, worse check-in to Tier 1, slot-rescue cascade, audit chain without raw text, department SLA escalation, clarification and role claims |
| `tests/test_fastapi_parity.py` | End-to-end HTTP tests with `TestClient`: auth profiles, adviser slots and support items, demo seeding and priority, startup journeys, live-Groq failure reporting |
| `tests/test_intelligence.py` | Crisis phrases skip Groq, label filtering, invalid-response handling, safe error messages, deteriorating-trend priority |
| `tests/test_config.py` | Groq mode defaults |
| `tests/test_prioritization.py` | Dynamic `1–100` priority scoring, check-in transitions, task resolution, Critical P1 protection, manual/auto refresh, non-exposure of scores |
| `tests/test_availability_workflow.py` | Intake availability capture, consent gating, overlaps, slot conflicts, adviser slot offers, student accept/decline/expiry cascade |
| `tests/test_assignment_preserves_priority.py` | Least-loaded & round-robin assignment, calendar updates, manual reassignment, duty-team P1 visibility and global queue invariance |
| `tests/test_followup_intake.py` | Follow-up question generation, deduplication, 5-question cap, skip/edit, full-context LLM input, safety triggers and idempotency |
| `tests/test_ai_support.py` | AI threshold config & auth, boundary routing, pathway choice, chat ownership/privacy, human escalation and Groq failure fallback |
| `tests/test_ai_topic_restriction.py` | Domain-restricted AI chat validation (`allowed`, `blocked`, `clarification_required`, `safety_escalation`) |

`pytest` is configured with `asyncio_mode = "auto"`. Last verified run: **65 passed**.

### Frontend (Vitest)

Unit and component tests in `apps/web/src/__tests__` cover availability grid helpers, countdown, character limits, IST formatting, polling activation, application tracker and wellbeing chatbot. Last verified run: **7 files, 11 passed**.

### Commands

```bash
cd apps/api && pytest -q
cd apps/web && npm test
```

Code-coverage reporting and a dedicated integration-test suite against a real database or ServiceNow instance are Not found in the current project.

---

## Deployment

### Vercel (documented path)

[`vercel.json`](vercel.json) defines two Vercel Services: the root Vite app (`frontend`) and `apps/api` as FastAPI (`backend`, entrypoint `app.main:app`). `/api/*` is rewritten to the backend; everything else goes to the frontend. Full notes: [docs/deployment-vercel.md](docs/deployment-vercel.md).

```bash
npm run deploy          # preview deployment
npm run deploy:prod     # production deployment
```

Both scripts run `npx vercel@latest project update --framework services` first.

Set these in the Vercel project (documented values):

| Variable | Value |
| --- | --- |
| `APP_ENV` | `production` |
| `DEMO_MODE` | `true` |
| `MOCK_AUTH` | `true` |
| `SN_MODE` | `mock` |
| `GROQ_MODE` | `live` |
| `GROQ_API_KEY` | secret |
| `GROQ_MODEL` | `openai/gpt-oss-120b` |
| `JWT_SECRET` | stable random secret |

Also set `DEMO_KEY` if the demo endpoints are exposed.

### Production checklist

> [!WARNING]
> The deployment is for the hackathon demo only. Do not put real student data into it.

- [ ] A stable `JWT_SECRET` and a non-empty `DEMO_KEY` are configured (or `DEMO_MODE=false`).
- [ ] `ALLOWED_ORIGINS` lists only your real origins.
- [ ] `MOCK_AUTH=false` once real authentication exists. Not found in the current project: production authentication.
- [ ] A persistent store replaces the in-memory `MeanwhileStore` (the API keeps all state in process memory, which may reset or differ between Vercel instances).
- [ ] A durable scheduler replaces the in-process loop.
- [ ] Secrets are stored in the platform's secret manager, never in the repository.
- [ ] `pip-audit` and the full check suite are green.

Docker, Kubernetes and other cloud targets: Not found in the current project.

---

## CI/CD

Workflow: [`.github/workflows/ci.yml`](.github/workflows/ci.yml), named **Meanwhile CI**, runs on pushes to `main` and on every pull request.

| Job | Working directory | Steps |
| --- | --- | --- |
| `api-checks` | `apps/api` | Python 3.12, `pip install -e ".[dev]"`, `ruff check .`, `black --check .`, `check_clock_usage.py`, `pip-audit`, `pytest -q` |
| `web-checks` | `apps/web` | Node 22, `npm ci`, `npm run lint`, `npm run typecheck`, `npm test`, `npm run build` |

`npm run format:check` is not part of CI and currently reports style differences in nine files. Continuous deployment is handled manually through the Vercel scripts above.

---

## Logging & Monitoring

| Capability | Status |
| --- | --- |
| Application logging | Standard `logging` loggers `meanwhile.startup` and `meanwhile.scheduler` emit warnings (seed fallback, tick failures). No structured logging configuration. |
| Business audit trail | Append-only, hash-chained audit log; inspect it at `/api/demo/audit` and verify it at `/api/demo/audit/verify`. |
| Health check | `GET /api/health` |
| Operational counters | `GET /api/demo/state` (waiting, offered, booked, open and held slots, ServiceNow mock record and task counts, audit entries and validity) |
| Metrics, tracing, alerting | Not found in the current project. |

---

## Screenshots

No screenshots are included in the repository. Add images under `docs/screenshots/` and reference them here.

| Screen | Placeholder |
| --- | --- |
| Sign-in | `docs/screenshots/sign-in.png` (not yet added) |
| Share what you need | `docs/screenshots/intake.png` (not yet added) |
| Consent review | `docs/screenshots/consent.png` (not yet added) |
| Student home and waiting-list status | `docs/screenshots/home.png` (not yet added) |
| Slot offer countdown | `docs/screenshots/slot-offer.png` (not yet added) |
| Adviser workspace | `docs/screenshots/adviser-workspace.png` (not yet added) |
| Urgent help | `docs/screenshots/urgent-help.png` (not yet added) |

---

## Known Limitations

**Persistence and scale**

- All runtime state is in memory and resets on restart or when a serverless instance recycles. No database is connected, despite `DATABASE_URL` in `.env.example`, `psycopg` in the dependencies and the SQL migrations.
- One process only. The store lock and the scheduler loop are per process.

**Time**

- The virtual clock starts at **2026-12-11 04:00 UTC (09:30 IST)** and does **not** follow wall-clock time. It moves only through `POST /api/demo/clock/advance`. Until then, offers do not expire server-side and JWTs do not expire. With `DEMO_MODE=false` there is no way to advance it.

**Authentication and access**

- Mock login only: anyone who can reach the API can sign in as any seeded profile, including the adviser, while `MOCK_AUTH=true`.
- Demo endpoints are open when `DEMO_MODE=true` and `DEMO_KEY` is empty.
- The token lives in `localStorage`, and `VITE_DEMO_KEY` would be exposed in the client bundle.
- No rate limiting.

**Privacy rules versus implementation**

- `CLAUDE.md` rule 1 says matched text is never stored. In memory, a safety-flagged request keeps its `raw_text`, and a flagged check-in keeps its note. Neither is returned by the API or written to the audit log.
- Raw text is also kept for minors (`is_minor`); the specification calls for none. Minor-specific consent tasks are Not found in the current project.
- Adviser queue and request-detail responses include a rule-based `risk_level`, whereas `docs/architecture.md` says insights are not shared with advisers.

**ServiceNow integration**

- Default mode is `mock`. In `live` mode the adapter creates and updates `u_mw_request` and `u_mw_task` records, but task updates made in Meanwhile are not pushed back, and `poll_events` does not parse the `u_mw_event` response, so inbound events are only processed from the mock queue (`enqueue_mock_event` is not exposed through any route).
- Approved briefs are stored in an in-memory list; no ServiceNow brief table call is made.

**Documented but not implemented** (from `docs/SPEC.md`)

- Privacy endpoints (`/privacy/notice`, `/privacy/export`, `/privacy/erase`), `/helplines`, rejoin after withdrawal, `still_needed` check-in field, missed check-in handling, ServiceNow-side `consents` records, the `duty_lead`, `counselling` and `head` roles and pages, minimum slot lead time and the "1 hour when under 24 hours" offer cap, the advisory AI layer with weighted scores, retention purge, and Groq-reworded briefs. Briefs use a fixed template instead.
- `docs/architecture.md` refers to an integrated Express server and Supabase-backed workflows. No such server exists in this repository.
- `CLAUDE.md` and `docs/SPEC.md` list `groq_client.py`, `repo/`, `routers/`, `insight/` and `data/`; none exist. Routes are defined in `main.py`.

**Frontend and tooling**

- `react-router-dom` and `@tanstack/react-query` are declared in `apps/web/package.json` but not imported; routing is hand-rolled in `App.tsx`.
- English only; no internationalisation.
- Root `npm run lint` fails (ESLint 10 with `@babel/eslint-parser`).
- The Vite config contains hosting-specific comments from the environment the project was scaffolded in (AI Studio HMR settings).

---

## Future Improvements

- [ ] Connect the API to Postgres/Supabase (repository layer behind `MeanwhileStore`) and run `db/migrations` in CI.
- [ ] Replace mock login with production authentication (for example Supabase Auth) and remove demo endpoints from production builds.
- [ ] Run the virtual clock off wall-clock time by default, keeping manual advance for demos.
- [ ] Finish the live ServiceNow loop: parse `u_mw_event`, push task updates, deliver briefs to `u_mw_brief`.
- [ ] Stop retaining raw text for safety-flagged requests, check-in notes and minors.
- [ ] Implement the privacy endpoints (export, erase, notice) and retention purge.
- [ ] Add `still_needed`, pause and rejoin, and missed check-in handling.
- [ ] Add duty-lead, counselling and head views and roles.
- [ ] Add rate limiting, structured logging, metrics and health probes.
- [ ] Add Docker and Compose files.
- [ ] Add component and end-to-end tests, coverage reporting and a Prettier check in CI.
- [ ] Reconcile `.env.example`, `docs/SPEC.md` and `docs/architecture.md` with the code.
- [ ] Add screenshots and publish a `LICENSE`.

---

## Contributing

Contributions are welcome once a license is added. Until then, open an issue before starting large changes.

1. **Read the rules.** [CLAUDE.md](CLAUDE.md) holds the non-negotiable rules (safety before AI, consent, virtual clock, audit hygiene, plain non-clinical language, accessibility). Pull requests that break them will not be merged.
2. **Branch naming.** Suggested pattern: `feature/<short-topic>`, `fix/<short-topic>`, `docs/<short-topic>`. (The project does not define one.)
3. **Commit style.** Short imperative subject lines, for example `Fix slot cascade depth check`. Conventional Commits are welcome but not enforced.
4. **Code style.**
   - Python: Ruff and Black, line length 100, target Python 3.12; never call `datetime.now()`, `utcnow()`, `time.time()` or `date.today()` in business code (use the `VirtualClock`).
   - TypeScript: Prettier (`semi`, single quotes, trailing commas, print width 100), strict TypeScript, all user-facing copy in `strings/en.ts`.
5. **Tests.** Add tests for every change and never weaken an existing one.
6. **Run the checks** from [Full check suite](#full-check-suite-what-ci-runs) before opening a pull request.
7. **Pull requests.** Describe what changed and why, list the checks you ran, and link related issues. Use `pre-commit install` to run Ruff and Black automatically.

---

## License

**No license file was found in the current project.** Until the maintainers add one, all rights are reserved by default. Add a `LICENSE` file and update the badge at the top of this README.

---

## Acknowledgements

- **Hackathon:** ServiceNow track "Student Triage & Routing" (pitch dates 14–15 December 2026, per `docs/SPEC.md`).
- **Libraries:** [FastAPI](https://fastapi.tiangolo.com/), [Pydantic](https://docs.pydantic.dev/), [Uvicorn](https://www.uvicorn.org/), [httpx](https://www.python-httpx.org/), [React](https://react.dev/), [Vite](https://vite.dev/), [Tailwind CSS](https://tailwindcss.com/), [lucide-react](https://lucide.dev/), [Vitest](https://vitest.dev/), [Ruff](https://docs.astral.sh/ruff/), [Black](https://black.readthedocs.io/).
- **Services:** [Groq](https://groq.com/), [ServiceNow](https://www.servicenow.com/), [Vercel](https://vercel.com/), [Supabase](https://supabase.com/) (schema target).
- **Helplines referenced in the product:** Emergency 112, Tele-MANAS 14416 / 1800-891-4416 and KIRAN 1800-599-0019 (India). The campus care line is fictional.
- **Fonts:** DM Sans, Fraunces and JetBrains Mono via Google Fonts.
- **Compliance notes:** [docs/dpdp_compliance.md](docs/dpdp_compliance.md) aligns the design with India's DPDP Act 2023 (design notes, not legal advice).
- **Contributors:** Not found in the current project (no Git history was included in the archive).

---

## Maintainer

Not found in the current project. The archive contains no Git metadata, `AUTHORS` file or author fields in `package.json` or `pyproject.toml`.
