from __future__ import annotations

import base64
import hashlib
import hmac
import json
from datetime import datetime, timedelta, timezone
from typing import Any


def _b64url_encode(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode("ascii")


def _b64url_decode(segment: str) -> bytes:
    padding = "=" * (-len(segment) % 4)
    return base64.urlsafe_b64decode(segment + padding)


def create_hs256_jwt(
    *,
    subject: str,
    student_ref: str,
    display_name: str,
    role: str,
    is_minor: bool,
    secret: str,
    issued_at: datetime,
    expiry_minutes: int = 60,
) -> str:
    header = {"alg": "HS256", "typ": "JWT"}
    exp_dt = issued_at.astimezone(timezone.utc) + timedelta(minutes=expiry_minutes)
    payload: dict[str, Any] = {
        "sub": subject,
        "student_ref": student_ref,
        "display_name": display_name,
        "role": role,
        "is_minor": is_minor,
        "iat": int(issued_at.timestamp()),
        "exp": int(exp_dt.timestamp()),
    }
    h_b64 = _b64url_encode(json.dumps(header, separators=(",", ":")).encode("utf-8"))
    p_b64 = _b64url_encode(json.dumps(payload, separators=(",", ":")).encode("utf-8"))
    signing_input = f"{h_b64}.{p_b64}".encode("ascii")
    sig = hmac.new(secret.encode("utf-8"), signing_input, hashlib.sha256).digest()
    return f"{h_b64}.{p_b64}.{_b64url_encode(sig)}"


REQUIRED_JWT_CLAIMS: tuple[str, ...] = ("sub", "role", "student_ref", "iat", "exp")


def verify_hs256_jwt(token: str, secret: str, now_utc: datetime) -> dict[str, Any]:
    parts = token.split(".")
    if len(parts) != 3:
        raise ValueError("Invalid token format")
    h_b64, p_b64, s_b64 = parts
    try:
        header = json.loads(_b64url_decode(h_b64).decode("utf-8"))
    except Exception as exc:
        raise ValueError("Invalid token header") from exc
    if header.get("alg") != "HS256":
        raise ValueError("Unsupported token algorithm")
    signing_input = f"{h_b64}.{p_b64}".encode("ascii")
    expected_sig = hmac.new(secret.encode("utf-8"), signing_input, hashlib.sha256).digest()
    actual_sig = _b64url_decode(s_b64)
    if not hmac.compare_digest(expected_sig, actual_sig):
        raise ValueError("Invalid token signature")
    payload = json.loads(_b64url_decode(p_b64).decode("utf-8"))
    for claim in REQUIRED_JWT_CLAIMS:
        if claim not in payload or payload[claim] is None or payload[claim] == "":
            raise ValueError(f"Missing required claim: {claim}")
    if int(payload.get("exp", 0)) <= int(now_utc.astimezone(timezone.utc).timestamp()):
        raise ValueError("Token expired")
    return payload
