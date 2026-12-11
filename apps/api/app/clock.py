from __future__ import annotations

from datetime import datetime, timedelta, timezone
from zoneinfo import ZoneInfo

IST = ZoneInfo("Asia/Kolkata")
UTC = timezone.utc

# Mon=1 .. Fri=5; Morning 09-12, Midday 12-15, Afternoon 15-18 IST
BLOCK_WINDOWS: dict[str, tuple[int, int]] = {
    "morning": (9, 12),
    "midday": (12, 15),
    "afternoon": (15, 18),
}


class VirtualClock:
    """Single source of truth for server time across Meanwhile business logic."""

    def __init__(self, base_now: datetime | None = None, timer_profile: str = "demo") -> None:
        self._fixed_base = base_now.astimezone(UTC) if base_now else None
        self._offset_seconds: int = 0
        self.timer_profile: str = timer_profile if timer_profile in ("demo", "standard") else "demo"

    def now(self) -> datetime:
        base = self._fixed_base if self._fixed_base is not None else datetime.now(UTC)
        return base + timedelta(seconds=self._offset_seconds)

    def now_ist(self) -> datetime:
        return self.now().astimezone(IST)

    def advance(self, seconds: int) -> datetime:
        if seconds < 0:
            raise ValueError("Cannot rewind virtual clock")
        self._offset_seconds += seconds
        return self.now()

    def reset(self, base_now: datetime | None = None) -> datetime:
        self._fixed_base = base_now.astimezone(UTC) if base_now else None
        self._offset_seconds = 0
        return self.now()

    @property
    def offset_seconds(self) -> int:
        return self._offset_seconds

    def offer_ttl_seconds(self) -> int:
        return 60 if self.timer_profile == "demo" else 4 * 3600

    def checkin_interval_seconds(self) -> int:
        return 7 * 24 * 3600

    def reminder_after_seconds(self) -> int:
        return 48 * 3600

    def brief_lead_seconds(self) -> int:
        return 48 * 3600


def to_ist_day_and_block(dt_utc: datetime) -> tuple[int, str] | None:
    """Convert a UTC datetime to (day_of_week 1..5, block_code) in Asia/Kolkata."""
    ist_dt = dt_utc.astimezone(IST)
    weekday = ist_dt.isoweekday()
    if weekday < 1 or weekday > 5:
        return None
    hour = ist_dt.hour
    for block_code, (start_h, end_h) in BLOCK_WINDOWS.items():
        if start_h <= hour < end_h:
            return weekday, block_code
    return None


def add_working_days(dt_utc: datetime, working_days: int) -> datetime:
    """Advance dt_utc by N Mon-Fri working days in Asia/Kolkata."""
    current = dt_utc.astimezone(IST)
    remaining = working_days
    while remaining > 0:
        current = current + timedelta(days=1)
        if current.isoweekday() <= 5:
            remaining -= 1
    return current.astimezone(UTC)
