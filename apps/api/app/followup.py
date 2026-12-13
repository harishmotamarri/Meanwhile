from __future__ import annotations

import json
import re
from typing import Any, Literal

from pydantic import BaseModel, Field

from app.intelligence import GroqUnavailableError

MAX_FOLLOWUP_QUESTIONS = 5

FOLLOWUP_SYSTEM_PROMPT = """You are the conversational intake assistant for Meanwhile, a consent-first student support platform.

Your responsibility is to understand a student's stated support needs by asking a small number of relevant clarification questions.

You must be empathetic, neutral, respectful and non-judgmental.

Your responsibilities:

1. Understand the student's initial message.
2. Identify the primary support need and relevant missing information.
3. Generate concise, context-specific follow-up questions.
4. Avoid asking for information already supplied.
5. Ask only questions that improve understanding or appropriate support routing.
6. Never diagnose mental-health conditions.
7. Never calculate psychological risk scores.
8. Never infer a student's mental state from writing style alone.
9. Never pressure students to disclose personal or sensitive information.
10. Never ask for unnecessary identifying information.
11. Respect the student's decision to skip or stop answering.
12. Never promise outcomes or make unsupported claims.
13. Use the student's own stated information without inventing context.
14. If the initial message is already sufficiently clear, recommend proceeding without additional questions.

Safety requirements:

- Do not override the existing deterministic safety engine.
- Do not delay crisis handling while waiting for clarification.
- Never use follow-up answers to lower an existing safety priority.
- Do not make clinical or emergency decisions.
- If an answer contains a safety concern, immediately pass it through the existing deterministic safety handling workflow.
- Do not independently invent crisis classifications or helpline information.

Return structured output following the defined response schema:
{"needs_follow_up": boolean, "reason": string, "questions": [{"id": string, "question": string, "type": "single_choice"|"short_text", "options": string[], "required": false}], "completion_status": "awaiting_clarification"|"ready_for_intake"}.
Do not return conversational explanations outside that schema."""


class FollowUpQuestion(BaseModel):
    id: str = Field(min_length=1, max_length=32)
    question: str = Field(min_length=5, max_length=240)
    type: Literal["single_choice", "short_text"] = "single_choice"
    options: list[str] = Field(default_factory=list, max_length=8)
    required: bool = False


class FollowUpGenerationResponse(BaseModel):
    needs_follow_up: bool
    reason: str = Field(min_length=1, max_length=300)
    questions: list[FollowUpQuestion] = Field(
        default_factory=list, max_length=MAX_FOLLOWUP_QUESTIONS
    )
    completion_status: Literal["awaiting_clarification", "ready_for_intake"]


def _normalize_q(text: str) -> str:
    return re.sub(r"[^a-z0-9]+", " ", text.lower()).strip()


def build_followup_user_prompt(
    *,
    initial_message: str,
    qa_history: list[dict[str, Any]],
    primary_need: str | None = None,
    side_needs: list[str] | None = None,
    missing_info: list[str] | None = None,
) -> str:
    asked_count = len(qa_history)
    remaining = max(0, MAX_FOLLOWUP_QUESTIONS - asked_count)
    history_lines: list[str] = []
    for idx, item in enumerate(qa_history, start=1):
        q_text = str(item.get("question", "")).strip()
        if item.get("skipped"):
            ans_text = "(Skipped by student)"
        else:
            ans_text = str(item.get("answer") or "").strip() or "(No answer provided)"
        history_lines.append(f"Q{idx}: {q_text}\nStudent answer: {ans_text}")

    history_block = "\n".join(history_lines) if history_lines else "None yet."
    return (
        f"Initial student message:\n{initial_message.strip()}\n\n"
        f"Previously collected follow-up questions and answers:\n{history_block}\n\n"
        f"Existing identified primary support need: {primary_need or 'wellbeing (default)'}\n"
        f"Existing side needs: {', '.join(side_needs) if side_needs else 'None identified yet'}\n"
        f"Missing information needing clarification: {', '.join(missing_info) if missing_info else 'Assess from context'}\n"
        f"Questions already asked: {asked_count}\n"
        f"Remaining question limit: {remaining} (maximum total {MAX_FOLLOWUP_QUESTIONS})\n\n"
        "Generate only the next most useful non-duplicate question(s) within the remaining limit, "
        "or set needs_follow_up=false and completion_status='ready_for_intake' if sufficient information is available."
    )


def build_complete_intake_context(
    initial_message: str,
    qa_history: list[dict[str, Any]],
) -> str:
    """Combine initial message and ordered Q&A into complete context for final LLM processing."""
    clean_initial = initial_message.strip()
    if not qa_history:
        return clean_initial

    lines = [
        f"Initial student message:\n{clean_initial}",
        "",
        "Follow-up clarification conversation:",
    ]
    for idx, item in enumerate(qa_history, start=1):
        q_text = str(item.get("question", "")).strip()
        if item.get("skipped"):
            ans = "(Skipped by student — do not treat as negative)"
        else:
            raw_ans = str(item.get("answer") or "").strip()
            ans = raw_ans if raw_ans else "(No answer provided)"
        lines.append(f"Q{idx}: {q_text}")
        lines.append(f"Student answer: {ans}")
    return "\n".join(lines)


def _local_followup_fallback(
    *,
    initial_message: str,
    qa_history: list[dict[str, Any]],
    side_needs: list[str] | None = None,
) -> FollowUpGenerationResponse:
    asked_count = len(qa_history)
    if asked_count >= MAX_FOLLOWUP_QUESTIONS:
        return FollowUpGenerationResponse(
            needs_follow_up=False,
            reason="Maximum follow-up limit reached.",
            questions=[],
            completion_status="ready_for_intake",
        )

    lowered = initial_message.lower()
    asked_norms = {_normalize_q(str(item.get("question", ""))) for item in qa_history}

    # If the initial message is already detailed (>= 110 chars with concrete details & support intent)
    # and no questions have been asked yet, proceed directly without unnecessary questions.
    has_duration = any(
        w in lowered for w in ("days", "weeks", "months", "semester", "since", "yesterday", "today")
    )
    has_support_pref = any(
        w in lowered
        for w in (
            "adviser",
            "counsellor",
            "counselor",
            "extension",
            "bursary",
            "guidance",
            "talk",
            "session",
        )
    )
    if (
        asked_count == 0
        and len(initial_message.strip()) >= 110
        and has_duration
        and has_support_pref
    ):
        return FollowUpGenerationResponse(
            needs_follow_up=False,
            reason="The initial message already provides sufficient context to route support.",
            questions=[],
            completion_status="ready_for_intake",
        )

    candidates: list[FollowUpQuestion] = []
    if any(
        k in lowered
        for k in ("academic", "exam", "assignment", "study", "course", "subject", "grade")
    ):
        candidates.extend(
            [
                FollowUpQuestion(
                    id=f"q{asked_count + 1}",
                    question="What is the main academic difficulty you are currently experiencing?",
                    type="single_choice",
                    options=[
                        "Understanding subjects",
                        "Completing assignments",
                        "Exam preparation",
                        "Attendance",
                        "Managing academic workload",
                        "Something else",
                    ],
                    required=False,
                ),
                FollowUpQuestion(
                    id=f"q{asked_count + 2}",
                    question="How long have you been experiencing this difficulty?",
                    type="single_choice",
                    options=[
                        "A few days",
                        "A few weeks",
                        "A few months",
                        "Since the beginning of the semester",
                    ],
                    required=False,
                ),
                FollowUpQuestion(
                    id=f"q{asked_count + 3}",
                    question="What kind of support would help you most right now?",
                    type="single_choice",
                    options=[
                        "Academic guidance",
                        "Help planning my studies",
                        "Speaking with an adviser",
                        "Other support",
                    ],
                    required=False,
                ),
            ]
        )
    elif any(
        k in lowered for k in ("fee", "tuition", "rent", "finance", "money", "bursary", "loan")
    ):
        candidates.extend(
            [
                FollowUpQuestion(
                    id=f"q{asked_count + 1}",
                    question="Which financial area is causing the most concern right now?",
                    type="single_choice",
                    options=[
                        "Tuition or course fees",
                        "Rent or living costs",
                        "Delayed funding or bursary",
                        "Unexpected expense",
                        "Something else",
                    ],
                    required=False,
                ),
                FollowUpQuestion(
                    id=f"q{asked_count + 2}",
                    question="Is there an upcoming payment deadline or date we should be aware of?",
                    type="short_text",
                    options=[],
                    required=False,
                ),
            ]
        )
    elif any(
        k in lowered for k in ("hostel", "room", "roommate", "housing", "accommodation", "flat")
    ):
        candidates.extend(
            [
                FollowUpQuestion(
                    id=f"q{asked_count + 1}",
                    question="What type of accommodation support would be most helpful?",
                    type="single_choice",
                    options=[
                        "Room change or transfer",
                        "Roommate or noise concern",
                        "Maintenance or safety issue",
                        "Contract or tenancy question",
                        "Something else",
                    ],
                    required=False,
                ),
                FollowUpQuestion(
                    id=f"q{asked_count + 2}",
                    question="How long has this housing situation been affecting you?",
                    type="single_choice",
                    options=["A few days", "A few weeks", "A few months"],
                    required=False,
                ),
            ]
        )
    else:
        candidates.extend(
            [
                FollowUpQuestion(
                    id=f"q{asked_count + 1}",
                    question="How long has this situation been affecting you?",
                    type="single_choice",
                    options=[
                        "A few days",
                        "A few weeks",
                        "A few months",
                        "Since the beginning of the semester",
                    ],
                    required=False,
                ),
                FollowUpQuestion(
                    id=f"q{asked_count + 2}",
                    question="What kind of support would be most helpful to start with?",
                    type="single_choice",
                    options=[
                        "Speaking with a wellbeing adviser",
                        "Practical academic or deadline support",
                        "Financial or housing signposting",
                        "Not sure yet — just a listening session",
                    ],
                    required=False,
                ),
            ]
        )

    # Filter out already-asked questions or questions answered in initial message
    remaining_slots = MAX_FOLLOWUP_QUESTIONS - asked_count
    filtered: list[FollowUpQuestion] = []
    for q in candidates:
        if _normalize_q(q.question) in asked_norms:
            continue
        if "how long" in q.question.lower() and has_duration:
            continue
        if "kind of support" in q.question.lower() and has_support_pref:
            continue
        filtered.append(q)
        if len(filtered) >= min(remaining_slots, 3):
            break

    if not filtered:
        return FollowUpGenerationResponse(
            needs_follow_up=False,
            reason="Sufficient information has been collected.",
            questions=[],
            completion_status="ready_for_intake",
        )

    # Re-index question IDs cleanly
    reindexed = [
        q.model_copy(update={"id": f"q{asked_count + i + 1}"}) for i, q in enumerate(filtered)
    ]
    return FollowUpGenerationResponse(
        needs_follow_up=True,
        reason="A few brief questions will help route your support request accurately.",
        questions=reindexed,
        completion_status="awaiting_clarification",
    )


def validate_followup_payload(
    payload: Any,
    *,
    qa_history: list[dict[str, Any]],
) -> FollowUpGenerationResponse:
    parsed = FollowUpGenerationResponse.model_validate(payload)
    asked_count = len(qa_history)
    remaining = max(0, MAX_FOLLOWUP_QUESTIONS - asked_count)
    if remaining == 0 or not parsed.needs_follow_up or not parsed.questions:
        return FollowUpGenerationResponse(
            needs_follow_up=False,
            reason=parsed.reason,
            questions=[],
            completion_status="ready_for_intake",
        )

    seen_norms = {_normalize_q(str(item.get("question", ""))) for item in qa_history}
    deduped: list[FollowUpQuestion] = []
    for q in parsed.questions:
        norm = _normalize_q(q.question)
        if not norm or norm in seen_norms:
            continue
        seen_norms.add(norm)
        deduped.append(q.model_copy(update={"id": f"q{asked_count + len(deduped) + 1}"}))
        if len(deduped) >= remaining:
            break

    if not deduped:
        return FollowUpGenerationResponse(
            needs_follow_up=False,
            reason="No additional non-duplicate questions needed.",
            questions=[],
            completion_status="ready_for_intake",
        )

    return FollowUpGenerationResponse(
        needs_follow_up=True,
        reason=parsed.reason,
        questions=deduped,
        completion_status="awaiting_clarification",
    )


async def generate_followup_questions(
    *,
    initial_message: str,
    qa_history: list[dict[str, Any]],
    groq_mode: str,
    groq_api_key: str,
    groq_model: str = "openai/gpt-oss-120b",
    timeout_seconds: float = 8.0,
    primary_need: str | None = None,
    side_needs: list[str] | None = None,
    missing_info: list[str] | None = None,
) -> tuple[FollowUpGenerationResponse, bool]:
    """Generate validated follow-up questions with graceful fallback on timeout/error.

    Returns ``(response, used_fallback)``.
    """
    if len(qa_history) >= MAX_FOLLOWUP_QUESTIONS:
        return (
            FollowUpGenerationResponse(
                needs_follow_up=False,
                reason="Maximum follow-up limit reached.",
                questions=[],
                completion_status="ready_for_intake",
            ),
            False,
        )

    if groq_mode != "live" or not groq_api_key:
        return (
            _local_followup_fallback(
                initial_message=initial_message,
                qa_history=qa_history,
                side_needs=side_needs,
            ),
            True,
        )

    user_prompt = build_followup_user_prompt(
        initial_message=initial_message,
        qa_history=qa_history,
        primary_need=primary_need,
        side_needs=side_needs,
        missing_info=missing_info,
    )

    import httpx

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
                        {"role": "system", "content": FOLLOWUP_SYSTEM_PROMPT},
                        {"role": "user", "content": user_prompt},
                    ],
                },
            )
            resp.raise_for_status()
            content = resp.json()["choices"][0]["message"]["content"]
            raw_payload = json.loads(content)
            validated = validate_followup_payload(raw_payload, qa_history=qa_history)
            return validated, False
    except (
        httpx.HTTPStatusError,
        httpx.TimeoutException,
        httpx.HTTPError,
        json.JSONDecodeError,
        KeyError,
        IndexError,
        TypeError,
        ValueError,
        GroqUnavailableError,
    ):
        return (
            _local_followup_fallback(
                initial_message=initial_message,
                qa_history=qa_history,
                side_needs=side_needs,
            ),
            True,
        )
