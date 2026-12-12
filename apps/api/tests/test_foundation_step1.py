from __future__ import annotations

import base64
import json
from datetime import UTC, datetime

import pytest
from fastapi.testclient import TestClient

from app.auth import create_hs256_jwt, verify_hs256_jwt
from app.clock import IST, add_working_days, add_working_hours
from app.config import Settings, validate_runtime_settings
from app.main import create_app


def _base_settings(**overrides: object) -> Settings:
    defaults: dict[str, object] = {
        "app_env": "test",
        "timezone": "Asia/Kolkata",
        "jwt_secret": "test-secret-key-32-bytes-minimum!",
        "jwt_expiry_minutes": 60,
        "mock_auth": True,
        "demo_mode": True,
        "demo_key": "test-demo-key",
        "timer_profile": "demo",
        "groq_mode": "mock",
        "groq_api_key": "",
        "groq_model": "openai/gpt-oss-120b",
        "groq_timeout_seconds": 8.0,
        "sn_mode": "mock",
        "sn_instance_url": "",
        "sn_user": "",
        "sn_pass": "",
        "sn_poll_seconds": 10,
        "allowed_origins": ["http://localhost:5173"],
        "repository": "memory",
        "database_url": "",
    }
    defaults.update(overrides)
    return Settings(**defaults)  # type: ignore[arg-type]


def test_production_startup_guards() -> None:
    valid_prod = _base_settings(app_env="production", mock_auth=False, demo_mode=False)
    validate_runtime_settings(valid_prod)

    with pytest.raises(ValueError, match="MOCK_AUTH"):
        validate_runtime_settings(
            _base_settings(app_env="production", mock_auth=True, demo_mode=False)
        )

    with pytest.raises(ValueError, match="DEMO_MODE"):
        validate_runtime_settings(
            _base_settings(app_env="production", mock_auth=False, demo_mode=True)
        )

    with pytest.raises(ValueError, match="JWT_SECRET"):
        validate_runtime_settings(
            _base_settings(
                app_env="production",
                mock_auth=False,
                demo_mode=False,
                jwt_secret="too-short",  # noqa: S106
            )
        )

    with pytest.raises(ValueError, match="DATABASE_URL"):
        validate_runtime_settings(
            _base_settings(
                app_env="production",
                mock_auth=False,
                demo_mode=False,
                repository="postgres",
                database_url="",
            )
        )


def test_jwt_rejects_wrong_alg_and_missing_claims() -> None:
    now = datetime(2026, 12, 11, 4, 0, tzinfo=UTC)
    signing_key = "test-secret-key-32-bytes-minimum!"  # noqa: S105

    header = base64.urlsafe_b64encode(json.dumps({"alg": "none", "typ": "JWT"}).encode()).rstrip(
        b"="
    )
    payload_bytes = json.dumps(
        {
            "sub": "u1",
            "role": "student",
            "student_ref": "STU-1",
            "iat": 1,
            "exp": 9999999999,
        }
    ).encode()
    payload = base64.urlsafe_b64encode(payload_bytes).rstrip(b"=")
    with pytest.raises(ValueError, match="algorithm"):
        verify_hs256_jwt(f"{header.decode()}.{payload.decode()}.sig", signing_key, now)

    token = create_hs256_jwt(
        subject="u1",
        student_ref="",
        display_name="Test",
        role="student",
        is_minor=False,
        secret=signing_key,
        issued_at=now,
    )
    with pytest.raises(ValueError, match="Missing required claim"):
        verify_hs256_jwt(token, signing_key, now)


def test_working_days_and_hours_ist_boundaries() -> None:
    # Friday 17:00 IST + 1 working day = Monday 17:00 IST
    fri_17_ist = datetime(2026, 12, 11, 17, 0, tzinfo=IST).astimezone(UTC)
    mon_17 = add_working_days(fri_17_ist, 1).astimezone(IST)
    assert (mon_17.isoweekday(), mon_17.hour, mon_17.minute) == (1, 17, 0)

    # Saturday 11:00 IST + 4 working hours = Monday 13:00 IST
    sat_11_ist = datetime(2026, 12, 12, 11, 0, tzinfo=IST).astimezone(UTC)
    mon_13 = add_working_hours(sat_11_ist, 4).astimezone(IST)
    assert (mon_13.isoweekday(), mon_13.hour, mon_13.minute) == (1, 13, 0)

    # Tuesday 16:00 IST + 4 working hours = Wednesday 11:00 IST
    tue_16_ist = datetime(2026, 12, 15, 16, 0, tzinfo=IST).astimezone(UTC)
    wed_11 = add_working_hours(tue_16_ist, 4).astimezone(IST)
    assert (wed_11.isoweekday(), wed_11.hour, wed_11.minute) == (3, 11, 0)


def test_demo_routes_omitted_when_demo_mode_false() -> None:
    client = TestClient(create_app(_base_settings(demo_mode=False)))
    assert client.get("/api/health").status_code == 200
    assert client.get("/api/demo/state").status_code == 404
    assert client.post("/api/demo/reset").status_code == 404
