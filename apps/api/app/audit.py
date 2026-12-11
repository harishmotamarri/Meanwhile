from __future__ import annotations

import hashlib
import json
from dataclasses import dataclass
from datetime import datetime, timezone
from typing import Any

# Fields strictly banned from audit_log metadata to uphold DPDP minimization
FORBIDDEN_AUDIT_KEYS: frozenset[str] = frozenset(
    {
        "raw_text",
        "note_text",
        "draft_text",
        "approved_text",
        "brief_text",
        "matched_phrase",
        "phrase",
        "jwt",
        "token",
        "api_key",
        "password",
        "secret",
    }
)


def sanitize_audit_metadata(metadata: dict[str, Any] | None) -> dict[str, Any]:
    if not metadata:
        return {}
    clean: dict[str, Any] = {}
    for k, v in metadata.items():
        if k.lower() in FORBIDDEN_AUDIT_KEYS:
            continue
        if isinstance(v, dict):
            clean[k] = sanitize_audit_metadata(v)
        else:
            clean[k] = v
    return clean


@dataclass(frozen=True)
class AuditEntry:
    seq: int
    occurred_at: str
    actor_ref: str
    action: str
    entity_type: str
    entity_id: str
    metadata_json: dict[str, Any]
    prev_hash: str
    row_hash: str


def compute_row_hash(
    *,
    prev_hash: str,
    seq: int,
    occurred_at_iso: str,
    actor_ref: str,
    action: str,
    entity_type: str,
    entity_id: str,
    metadata_json: dict[str, Any],
) -> str:
    payload = "|".join(
        [
            prev_hash,
            str(seq),
            occurred_at_iso,
            actor_ref,
            action,
            entity_type,
            entity_id,
            json.dumps(metadata_json, sort_keys=True, separators=(",", ":")),
        ]
    )
    return hashlib.sha256(payload.encode("utf-8")).hexdigest()


class AppendOnlyAuditChain:
    """In-memory mirror of Postgres append-only SHA-256 hash-chained audit_log."""

    def __init__(self) -> None:
        self._entries: list[AuditEntry] = []

    def append(
        self,
        *,
        occurred_at: datetime,
        actor_ref: str,
        action: str,
        entity_type: str,
        entity_id: str,
        metadata: dict[str, Any] | None = None,
    ) -> AuditEntry:
        seq = len(self._entries) + 1
        prev_hash = self._entries[-1].row_hash if self._entries else "GENESIS"
        occurred_iso = occurred_at.astimezone(timezone.utc).strftime("%Y-%m-%dT%H:%M:%S.%fZ")
        safe_meta = sanitize_audit_metadata(metadata)
        row_hash = compute_row_hash(
            prev_hash=prev_hash,
            seq=seq,
            occurred_at_iso=occurred_iso,
            actor_ref=actor_ref,
            action=action,
            entity_type=entity_type,
            entity_id=entity_id,
            metadata_json=safe_meta,
        )
        entry = AuditEntry(
            seq=seq,
            occurred_at=occurred_iso,
            actor_ref=actor_ref,
            action=action,
            entity_type=entity_type,
            entity_id=entity_id,
            metadata_json=safe_meta,
            prev_hash=prev_hash,
            row_hash=row_hash,
        )
        self._entries.append(entry)
        return entry

    def entries(self) -> list[AuditEntry]:
        return list(self._entries)

    def clear_for_demo_reset(self) -> None:
        self._entries.clear()

    def verify_chain(self) -> tuple[bool, int]:
        expected_prev = "GENESIS"
        for idx, entry in enumerate(self._entries, start=1):
            if entry.seq != idx or entry.prev_hash != expected_prev:
                return False, idx
            expected_hash = compute_row_hash(
                prev_hash=entry.prev_hash,
                seq=entry.seq,
                occurred_at_iso=entry.occurred_at,
                actor_ref=entry.actor_ref,
                action=entry.action,
                entity_type=entry.entity_type,
                entity_id=entry.entity_id,
                metadata_json=entry.metadata_json,
            )
            if entry.row_hash != expected_hash:
                return False, idx
            expected_prev = entry.row_hash
        return True, len(self._entries)
