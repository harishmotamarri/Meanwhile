from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, Field


class MockLoginRequest(BaseModel):
    student_ref: str = Field(default="STU-AISHA", min_length=3, max_length=40)


class ChatbotMessage(BaseModel):
    role: Literal["user", "assistant"]
    content: str = Field(min_length=1, max_length=1200)


class ChatbotRequest(BaseModel):
    messages: list[ChatbotMessage] = Field(min_length=1, max_length=12)


class ClarificationAnswerItem(BaseModel):
    question_id: str = Field(min_length=1, max_length=32)
    question: str = Field(min_length=1, max_length=240)
    answer: str | None = Field(default=None, max_length=500)
    skipped: bool = False


class ClarificationStartInput(BaseModel):
    raw_text: str = Field(min_length=20, max_length=2000)


class ClarificationStepInput(BaseModel):
    answers: list[ClarificationAnswerItem] = Field(default_factory=list, max_length=5)
    finish_early: bool = False


class CreateRequestInput(BaseModel):
    raw_text: str = Field(min_length=20, max_length=2000)
    availability_blocks: list[AvailabilitySlotInput] | None = Field(default=None, max_length=15)
    scheduling_note: str | None = Field(default=None, max_length=200)
    clarification_session_id: str | None = Field(default=None, max_length=64)
    clarification_answers: list[ClarificationAnswerItem] | None = Field(default=None, max_length=5)
    client_submission_id: str | None = Field(default=None, max_length=64)


class ShareApprovalDecision(BaseModel):
    share_id: str
    decision: Literal["approve", "withhold"]
    edited_text: str | None = Field(default=None, max_length=500)


class ApprovalRequestInput(BaseModel):
    decisions: list[ShareApprovalDecision] = Field(min_length=1, max_length=6)


class AvailabilitySlotInput(BaseModel):
    day_of_week: int = Field(ge=1, le=5)
    block_code: Literal["morning", "midday", "afternoon"]
    available: bool


class AvailabilityUpdateInput(BaseModel):
    blocks: list[AvailabilitySlotInput] = Field(min_length=1, max_length=15)
    scheduling_note: str | None = Field(default=None, max_length=200)


class CheckinInput(BaseModel):
    mood: Literal["same", "better", "worse"]
    note_text: str | None = Field(default=None, max_length=280)


class BriefUpdateInput(BaseModel):
    draft_text: str = Field(min_length=5, max_length=500)


class WithdrawInput(BaseModel):
    reason: str | None = Field(default=None, max_length=280)


class ClockAdvanceInput(BaseModel):
    preset: Literal["+1h", "+1d", "+7d"] | None = None
    seconds: int | None = Field(default=None, ge=1, le=31536000)


class DemoConfigInput(BaseModel):
    sn_mode: Literal["mock", "live"] | None = None
    groq_mode: Literal["mock", "live"] | None = None
    timer_profile: Literal["demo", "standard"] | None = None


class AdviserDeclineShareInput(BaseModel):
    share_id: str
    decline_reason: str = Field(min_length=5, max_length=280)


class AdviserApproveWaitlistInput(BaseModel):
    request_id: str | None = None
    priority: Literal["standard", "high"] | None = None
    internal_notes: str | None = Field(default=None, max_length=1000)


class AdviserPriorityInput(BaseModel):
    priority: Literal["standard", "high"]
    internal_notes: str | None = Field(default=None, max_length=1000)


class AdviserClarificationInput(BaseModel):
    request_id: str | None = None
    clarification_note: str = Field(min_length=5, max_length=280)
    internal_notes: str | None = Field(default=None, max_length=1000)


class AdviserTaskUpdateInput(BaseModel):
    task_id: str | None = None
    status: Literal["open", "in_progress", "awaiting_clarification", "resolved"] | None = None
    priority: Literal["critical_p1", "high", "standard"] | None = None
    internal_notes: str | None = Field(default=None, max_length=1000)
    department_action: Literal["reassign", "resolved"] | None = None
    target_department: str | None = Field(default=None, max_length=80)


class AdviserSlotInput(BaseModel):
    counsellor_label: str = Field(min_length=2, max_length=120)
    starts_at: str
    ends_at: str
    day_of_week: int = Field(ge=1, le=5)
    block_code: Literal["morning", "midday", "afternoon"]


class AdviserSlotOfferInput(BaseModel):
    student_ref: str | None = Field(default=None, min_length=3, max_length=40)
    request_id: str | None = None


class AdviserAutoAssignInput(BaseModel):
    strategy: Literal["least_loaded", "round_robin"] = "least_loaded"


class AdviserTaskReassignInput(BaseModel):
    to_adviser_ref: str = Field(min_length=3, max_length=40)
    reason: str | None = Field(default=None, max_length=200)


class AdviserCalendarUpdateInput(BaseModel):
    is_available_for_assignment: bool | None = None
    max_concurrent_tasks: int | None = Field(default=None, ge=1, le=50)
    available_blocks: list[AvailabilitySlotInput] | None = Field(default=None, max_length=15)


class AdviserAiThresholdInput(BaseModel):
    threshold: int = Field(ge=1, le=100)


class StudentPathwayInput(BaseModel):
    pathway: Literal["ai_support", "human_adviser"]


class AiSupportStartInput(BaseModel):
    request_id: str = Field(min_length=1, max_length=64)


class AiSupportMessageInput(BaseModel):
    content: str = Field(min_length=1, max_length=1500)
    client_message_id: str | None = Field(default=None, max_length=64)


class AdviserSupportItemInput(BaseModel):
    category: Literal[
        "urgent", "wellbeing", "academic", "finance", "accommodation", "peer", "other"
    ]
    title: str = Field(min_length=2, max_length=160)
    description: str = Field(min_length=2, max_length=500)
    contact_label: str = Field(min_length=2, max_length=160)
    contact_value: str = Field(min_length=2, max_length=200)
    is_urgent: bool = False
    sort_order: int | None = None


class AdviserOfferResourceInput(BaseModel):
    support_item_id: str = Field(min_length=1)


class DemoSetPriorityInput(BaseModel):
    student_ref: str = Field(default="STU-AISHA", min_length=3, max_length=40)
    priority: Literal["standard", "high"] = "standard"
