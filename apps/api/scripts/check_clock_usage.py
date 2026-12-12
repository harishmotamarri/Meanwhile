"""CI check ensuring business logic reads time exclusively from VirtualClock (clock.now())."""

from __future__ import annotations

import pathlib
import re
import sys

FORBIDDEN = re.compile(r"\b(datetime\.now|datetime\.utcnow|time\.time|date\.today)\b")
ALLOW_FILES = {"clock.py", "check_clock_usage.py"}


def main() -> int:
    app_dir = pathlib.Path(__file__).resolve().parent.parent / "app"
    violations: list[str] = []
    for path in sorted(app_dir.rglob("*.py")):
        if path.name in ALLOW_FILES:
            continue
        text = path.read_text(encoding="utf-8")
        for lineno, line in enumerate(text.splitlines(), start=1):
            if FORBIDDEN.search(line):
                violations.append(f"{path.name}:{lineno}: {line.strip()}")
    if violations:
        print("Forbidden direct system clock usage detected:", file=sys.stderr)
        for v in violations:
            print(f"  {v}", file=sys.stderr)
        return 1
    print("Clock usage check passed: all business logic uses clock.now().")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
