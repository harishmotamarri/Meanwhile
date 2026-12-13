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
    groq_chatbot_key: str = ""


def load_settings() -> Settings:
    raw_origins = os.getenv("ALLOWED_ORIGINS", "http://localhost:3000,http://localhost:5173")
    groq_api_key = os.getenv("GROQ_API_KEY", "").strip()
    configured_groq_mode = os.getenv("GROQ_MODE", "").strip().lower()
    groq_mode = configured_groq_mode or ("live" if groq_api_key else "mock")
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
        groq_chatbot_key=os.getenv("GROQ_CHATBOT", "").strip(),
    )
