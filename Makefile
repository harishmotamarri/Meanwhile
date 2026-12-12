.PHONY: install dev-api dev-web test lint build hero

install:
	cd apps/api && pip install -e ".[dev]"
	cd apps/web && npm install

dev-api:
	cd apps/api && uvicorn app.main:app --reload --port 8000

dev-web:
	cd apps/web && npm run dev

test:
	cd apps/api && python scripts/check_clock_usage.py && pytest -q
	cd apps/web && npm test

lint:
	cd apps/api && ruff check . && black --check .
	cd apps/web && npm run lint && npm run typecheck

build:
	cd apps/web && npm run build

hero:
	cd apps/api && python scripts/hero.py
