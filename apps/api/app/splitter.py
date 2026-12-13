from __future__ import annotations

import json
import re
from dataclasses import dataclass
from typing import Literal

from app.intelligence import GroqUnavailableError, groq_http_failure

RecipientCode = Literal["wellbeing", "academic", "finance", "accommodation", "other"]

# Non-wellbeing drafts (academic, finance, accommodation) must contain ZERO health/mental-health terms.
BANNED_HEALTH_TERMS: tuple[str, ...] = (
    "depress",
    "anxiety",
    "anxious",
    "panic",
    "therapy",
    "therapist",
    "counselling",
    "counseling",
    "counsellor",
    "counselor",
    "mental",
    "suicid",
    "self-harm",
    "self harm",
    "ptsd",
    "bipolar",
    "psychiatr",
    "psycholog",
    "medication",
    "insomnia",
    "trauma",
    "diagnos",
    "symptom",
    "disorder",
    "clinic",
    "health",
    "distress",
    "crisis",
    "burnout",
    "overwhelm",
)

FALLBACK_DEPT_TEMPLATES: dict[str, str] = {
    "academic": "Student requests a confidential academic adjustment review regarding upcoming coursework deadlines.",
    "finance": "Student requests information on short-term fee deferral or student bursary options.",
    "accommodation": "Student requests a confidential hostel or housing review regarding their current room arrangement.",
}

_FIRST_PERSON_RE = re.compile(r"\b(I|I'm|I've|I'd|my|me|mine)\b", re.I)


@dataclass(frozen=True)
class SplitNeed:
    recipient_code: RecipientCode
    category: str
    draft_text: str
    send_to_servicenow: bool


@dataclass(frozen=True)
class SplitOutput:
    needs: list[SplitNeed]
    used_fallback: bool


def contains_health_terms(text: str) -> bool:
    lowered = text.lower()
    return any(term in lowered for term in BANNED_HEALTH_TERMS)


def sanitize_department_draft(recipient_code: str, candidate: str) -> str:
    """Enforce third-person, <=200 chars, zero health/mental-health terms for non-wellbeing depts."""
    cleaned = " ".join(candidate.split()).strip()
    if (
        not cleaned
        or len(cleaned) > 200
        or _FIRST_PERSON_RE.search(cleaned)
        or contains_health_terms(cleaned)
    ):
        return FALLBACK_DEPT_TEMPLATES.get(
            recipient_code,
            "Student requests confidential practical support from this campus office.",
        )
    return cleaned


def rule_based_split(raw_text: str) -> SplitOutput:
    lowered = raw_text.lower()
    needs: list[SplitNeed] = [
        SplitNeed(
            recipient_code="wellbeing",
            category="Wellbeing listening & counselling support",
            draft_text=f"Student shared a personal wellbeing concern and requested a listening session: {' '.join(raw_text.split())[:340]}",
            send_to_servicenow=True,
        )
    ]

    side_candidates: list[SplitNeed] = []
    if any(
        k in lowered
        for k in (
            "exam",
            "assignment",
            "deadline",
            "extension",
            "course",
            "attendance",
            "grade",
            "lecture",
        )
    ):
        side_candidates.append(
            SplitNeed(
                recipient_code="academic",
                category="Academic deadline & adjustment desk",
                draft_text=FALLBACK_DEPT_TEMPLATES["academic"],
                send_to_servicenow=True,
            )
        )
    if any(
        k in lowered
        for k in (
            "fee",
            "tuition",
            "rent",
            "money",
            "bursary",
            "scholarship",
            "financial",
            "loan",
            "afford",
        )
    ):
        side_candidates.append(
            SplitNeed(
                recipient_code="finance",
                category="Student finance & bursary office",
                draft_text=FALLBACK_DEPT_TEMPLATES["finance"],
                send_to_servicenow=True,
            )
        )
    if any(
        k in lowered
        for k in ("hostel", "room", "roommate", "dorm", "housing", "accommodation", "noise", "flat")
    ):
        side_candidates.append(
            SplitNeed(
                recipient_code="accommodation",
                category="Hostel & accommodation desk",
                draft_text=FALLBACK_DEPT_TEMPLATES["accommodation"],
                send_to_servicenow=True,
            )
        )
    if any(
        k in lowered
        for k in ("visa", "passport", "library", "club", "transport", "bus", "mentor", "peer")
    ):
        side_candidates.append(
            SplitNeed(
                recipient_code="other",
                category="Campus signposting resources",
                draft_text="Signposted to campus student hub and peer support resources (kept private, not routed to ServiceNow).",
                send_to_servicenow=False,
            )
        )

    needs.extend(side_candidates[:3])
    return SplitOutput(needs=needs, used_fallback=True)


def validate_llm_payload(payload: dict) -> SplitOutput:
    raw_needs = payload.get("needs")
    if not isinstance(raw_needs, list) or not raw_needs:
        raise ValueError("Missing needs list")

    wellbeing_need: SplitNeed | None = None
    side_needs: list[SplitNeed] = []
    seen_recipients: set[str] = set()

    for item in raw_needs:
        if not isinstance(item, dict):
            continue
        code = str(item.get("recipient_code", "")).lower().strip()
        if code not in ("wellbeing", "academic", "finance", "accommodation", "other"):
            continue
        if code in seen_recipients:
            continue
        seen_recipients.add(code)
        category = str(item.get("category") or code.title())[:80]
        draft = str(item.get("draft_text") or "").strip()

        if code == "wellbeing":
            wellbeing_need = SplitNeed(
                recipient_code="wellbeing",
                category=category,
                draft_text=(draft or "Student requested a wellbeing listening session.")[:500],
                send_to_servicenow=True,
            )
        elif code == "other":
            side_needs.append(
                SplitNeed(
                    recipient_code="other",
                    category=category,
                    draft_text=(
                        draft or "Signposted to campus resources (not sent to ServiceNow)."
                    )[:200],
                    send_to_servicenow=False,
                )
            )
        else:
            side_needs.append(
                SplitNeed(
                    recipient_code=code,  # type: ignore[arg-type]
                    category=category,
                    draft_text=sanitize_department_draft(code, draft),
                    send_to_servicenow=True,
                )
            )

    if wellbeing_need is None:
        raise ValueError("Wellbeing main need required")

    return SplitOutput(needs=[wellbeing_need, *side_needs[:3]], used_fallback=False)


async def split_student_request(
    raw_text: str,
    *,
    groq_mode: str,
    groq_api_key: str,
    groq_model: str = "openai/gpt-oss-120b",
    timeout_seconds: float = 8.0,
) -> SplitOutput:
    if groq_mode != "live":
        return rule_based_split(raw_text)
    if not groq_api_key:
        raise GroqUnavailableError("Groq splitting is enabled but no API key is configured.")

    system_prompt = (
        "You split a student support intake into 1 wellbeing main need and up to 3 side needs "
        "(academic, finance, accommodation, other). The input may include an initial student message "
        "followed by follow-up clarification questions and answers. Distinguish the initial message "
        "from clarification answers, preserve the original meaning of the student's words, use all "
        "supplied answers together, and distinguish explicitly stated facts from missing information "
        "(treat skipped or unanswered questions neutrally, never as negative). Never invent details, "
        "never diagnose, never assign risk or scores, never rank, and never change priority or SLA. "
        "For academic/finance/accommodation, draft_text MUST be third-person, <=200 chars, and contain "
        "ZERO health or mental-health terms. Return strict JSON: "
        '{"needs":[{"recipient_code":"wellbeing|academic|finance|accommodation|other","category":"...","draft_text":"..."}]}'
    )

    import httpx

    for attempt in range(2):
        try:
            async with httpx.AsyncClient(timeout=timeout_seconds) as client:
                resp = await client.post(
                    "https://api.groq.com/openai/v1/chat/completions",
                    headers={
                        "Authorization": f"Bearer {groq_api_key}",
                        "Content-Type": "application/json",
                    },
                    json={
                        "model": groq_model,
                        "temperature": 0.2,
                        "response_format": {"type": "json_object"},
                        "messages": [
                            {"role": "system", "content": system_prompt},
                            {"role": "user", "content": raw_text},
                        ],
                    },
                )
                resp.raise_for_status()
                content = resp.json()["choices"][0]["message"]["content"]
                parsed = json.loads(content)
                return validate_llm_payload(parsed)
        except httpx.HTTPStatusError as exc:
            raise GroqUnavailableError(
                groq_http_failure("support splitting", exc.response.status_code)
            ) from exc
        except httpx.TimeoutException as exc:
            if attempt == 1:
                raise GroqUnavailableError("Groq support splitting timed out.") from exc
        except httpx.HTTPError as exc:
            if attempt == 1:
                raise GroqUnavailableError("Groq support splitting could not connect.") from exc
        except (json.JSONDecodeError, KeyError, IndexError, TypeError, ValueError) as exc:
            if attempt == 1:
                raise GroqUnavailableError(
                    "Groq returned an invalid support-splitting response."
                ) from exc
    raise GroqUnavailableError("Groq support splitting could not be completed.")
