from __future__ import annotations

import os
import secrets
from dataclasses import dataclass
from pathlib import Path

from dotenv import load_dotenv

_ROOT_ENV = Path(__file__).resolve().parents[3] / ".env"
if _ROOT_ENV.exists():
    load_dotenv(_ROOT_ENV)
else:
    load_dotenv()


@dataclass(frozen=True)
class Settings:
    app_env: str
    timezone: str
    jwt_secret: str
    jwt_expiry_minutes: int
    mock_auth: bool
    demo_mode: bool
    demo_key: str
    timer_profile: str
    groq_mode: str
    groq_api_key: str
    groq_model: str
    groq_timeout_seconds: float
    sn_mode: str
    sn_instance_url: str
    sn_user: str
    sn_pass: str
    sn_poll_seconds: int
    allowed_origins: list[str]
    repository: str = "memory"
    database_url: str = ""
    ai_insights_enabled: bool = False
    retention_months: int = 12
    min_lead_minutes: int = 60
    notice_version: str = "2026-12-v1"


def validate_runtime_settings(cfg: Settings) -> None:
    """Enforce production startup guards so insecure demo settings fail closed."""
    if cfg.app_env.lower() not in ("prod", "production"):
        return
    if cfg.mock_auth:
        raise ValueError("Production startup refused: MOCK_AUTH must be false")
    if cfg.demo_mode:
        raise ValueError("Production startup refused: DEMO_MODE must be false")
    if len(cfg.jwt_secret.strip()) < 32:
        raise ValueError("Production startup refused: JWT_SECRET must be at least 32 characters")
    if cfg.repository == "postgres" and not cfg.database_url.strip():
        raise ValueError(
            "Production startup refused: DATABASE_URL required for postgres repository"
        )


def load_settings() -> Settings:
    raw_origins = os.getenv("ALLOWED_ORIGINS", "http://localhost:3000,http://localhost:5173")
    groq_api_key = os.getenv("GROQ_API_KEY", "").strip()
    configured_groq_mode = os.getenv("GROQ_MODE", "").strip().lower()
    groq_mode = configured_groq_mode or ("live" if groq_api_key else "mock")
    repository = os.getenv("REPOSITORY", "memory").strip().lower() or "memory"
    if repository not in ("memory", "postgres"):
        repository = "memory"
    return Settings(
        app_env=os.getenv("APP_ENV", "development"),
        timezone=os.getenv("TIMEZONE", "Asia/Kolkata"),
        jwt_secret=os.getenv("JWT_SECRET") or secrets.token_hex(32),
        jwt_expiry_minutes=int(os.getenv("JWT_EXPIRY_MINUTES", "60")),
        mock_auth=os.getenv("MOCK_AUTH", "true").lower() == "true",
        demo_mode=os.getenv("DEMO_MODE", "true").lower() == "true",
        demo_key=os.getenv("DEMO_KEY", ""),
        timer_profile=os.getenv("TIMER_PROFILE", "demo"),
        groq_mode=groq_mode,
        groq_api_key=groq_api_key,
        groq_model=os.getenv("GROQ_MODEL", "openai/gpt-oss-120b"),
        groq_timeout_seconds=float(os.getenv("GROQ_TIMEOUT_SECONDS", "8")),
        sn_mode=os.getenv("SN_MODE", "mock"),
        sn_instance_url=os.getenv("SN_INSTANCE_URL", ""),
        sn_user=os.getenv("SN_USER", ""),
        sn_pass=os.getenv("SN_PASS", ""),
        sn_poll_seconds=int(os.getenv("SN_POLL_SECONDS", "10")),
        allowed_origins=[o.strip() for o in raw_origins.split(",") if o.strip()],
        repository=repository,
        database_url=os.getenv("DATABASE_URL", "").strip(),
        ai_insights_enabled=os.getenv("AI_INSIGHTS_ENABLED", "false").lower() == "true",
        retention_months=int(os.getenv("RETENTION_MONTHS", "12")),
        min_lead_minutes=int(os.getenv("MIN_LEAD_MINUTES", "60")),
        notice_version=os.getenv("NOTICE_VERSION", "2026-12-v1"),
    )
