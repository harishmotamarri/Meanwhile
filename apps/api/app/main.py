from __future__ import annotations

import asyncio
import hmac
import logging
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Any

import httpx
from fastapi import Depends, FastAPI, Header, HTTPException, Request, status
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles

from app.auth import create_hs256_jwt, verify_hs256_jwt
from app.clock import VirtualClock
from app.config import Settings, load_settings
from app.intelligence import GroqUnavailableError
from app.safety import URGENT_HELPLINES, evaluate_safety
from app.scheduler import run_scheduler_tick
from app.schemas import (
    AdviserAiThresholdInput,
    AdviserApproveWaitlistInput,
    AdviserAutoAssignInput,
    AdviserCalendarUpdateInput,
    AdviserClarificationInput,
    AdviserDeclineShareInput,
    AdviserOfferResourceInput,
    AdviserPriorityInput,
    AdviserSlotInput,
    AdviserSlotOfferInput,
    AdviserSupportItemInput,
    AdviserTaskReassignInput,
    AdviserTaskUpdateInput,
    AiSupportMessageInput,
    AiSupportStartInput,
    ApprovalRequestInput,
    AvailabilityUpdateInput,
    BriefUpdateInput,
    ChatbotRequest,
    CheckinInput,
    ClarificationStartInput,
    ClarificationStepInput,
    ClockAdvanceInput,
    CreateRequestInput,
    DemoConfigInput,
    DemoSetPriorityInput,
    MockLoginRequest,
    StudentPathwayInput,
    WithdrawInput,
)
from app.sn_adapter import SnAdapter
from app.store import MeanwhileStore


def create_app(settings: Settings | None = None) -> FastAPI:
    cfg = settings or load_settings()
    clock = VirtualClock(timer_profile=cfg.timer_profile)
    sn = SnAdapter(
        mode=cfg.sn_mode,
        instance_url=cfg.sn_instance_url,
        username=cfg.sn_user,
        password=cfg.sn_pass,
    )
    store = MeanwhileStore(
        clock=clock,
        sn_adapter=sn,
        groq_mode=cfg.groq_mode,
        groq_api_key=cfg.groq_api_key,
        groq_model=cfg.groq_model,
        groq_timeout_seconds=cfg.groq_timeout_seconds,
    )

    @asynccontextmanager
    async def lifespan(_app: FastAPI):
        is_demo_mock = (
            cfg.app_env.lower() not in ("prod", "production")
            and cfg.demo_mode
            and cfg.sn_mode == "mock"
        )
        if is_demo_mock:
            try:
                await store.seed_adviser_demo_samples()
            except Exception as exc:
                logging.getLogger("meanwhile.startup").warning(
                    "demo_seed_fallback_to_mock_groq: %s", exc
                )
                prev_groq_mode = store.groq_mode
                store.groq_mode = "mock"
                try:
                    await store.seed_adviser_demo_samples()
                finally:
                    store.groq_mode = prev_groq_mode

        stop_event = asyncio.Event()

        async def _loop() -> None:
            while not stop_event.is_set():
                try:
                    await run_scheduler_tick(store)
                except Exception as exc:
                    logging.getLogger("meanwhile.scheduler").warning("tick_failed: %s", exc)
                try:
                    await asyncio.wait_for(stop_event.wait(), timeout=cfg.sn_poll_seconds)
                except TimeoutError:
                    pass

        task = asyncio.create_task(_loop())
        try:
            yield
        finally:
            stop_event.set()
            task.cancel()

    app = FastAPI(title="Meanwhile API", version="1.0.0", lifespan=lifespan)
    app.state.store = store
    app.state.settings = cfg

    app.add_middleware(
        CORSMiddleware,
        allow_origins=cfg.allowed_origins,
        allow_credentials=True,
        allow_methods=["GET", "POST", "PUT", "DELETE"],
        allow_headers=["Authorization", "Content-Type", "X-Demo-Key"],
    )

    def get_current_user(authorization: str | None = Header(default=None)) -> dict[str, Any]:
        if not authorization or not authorization.startswith("Bearer "):
            raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="missing_token")
        token = authorization.removeprefix("Bearer ").strip()
        try:
            return verify_hs256_jwt(token, cfg.jwt_secret, store.clock.now())
        except ValueError as exc:
            raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail=str(exc)) from exc

    def get_optional_current_user(
        authorization: str | None = Header(default=None),
    ) -> dict[str, Any] | None:
        if not authorization:
            return None
        if not authorization.startswith("Bearer "):
            raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="missing_token")
        try:
            return verify_hs256_jwt(
                authorization.removeprefix("Bearer ").strip(),
                cfg.jwt_secret,
                store.clock.now(),
            )
        except ValueError as exc:
            raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail=str(exc)) from exc

    def require_adviser_role(claims: dict[str, Any] = Depends(get_current_user)) -> dict[str, Any]:
        if claims.get("role") != "adviser":
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="adviser_role_required",
            )
        return claims

    def require_demo_access(x_demo_key: str | None = Header(default=None)) -> None:
        if not cfg.demo_mode:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="demo_disabled")
        if cfg.demo_key:
            if not x_demo_key or not hmac.compare_digest(x_demo_key, cfg.demo_key):
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN, detail="invalid_demo_key"
                )

    @app.get("/api/health")
    async def health() -> dict[str, Any]:
        return {
            "status": "ok",
            "now_utc": store.clock.now().isoformat(),
            "now_ist": store.clock.now_ist().isoformat(),
            "sn_mode": store.sn.mode,
            "groq_mode": store.groq_mode,
            "timer_profile": store.clock.timer_profile,
        }

    @app.post("/api/chatbot")
    async def chatbot_reply(
        body: ChatbotRequest,
        claims: dict[str, Any] | None = Depends(get_optional_current_user),
    ) -> dict[str, Any]:
        if body.messages[-1].role != "user":
            raise HTTPException(status_code=422, detail="last_message_must_be_user")

        user_messages = [message.content for message in body.messages if message.role == "user"]
        role = claims.get("role") if claims else None
        is_staff_chat = role in {"adviser", "duty_lead"}
        is_student_chat = role == "student" and not bool(claims and claims.get("is_minor"))

        if any(evaluate_safety(message).triggered for message in user_messages):
            if is_staff_chat:
                safety_reply = (
                    "If a student is in immediate danger, they should call 112 now. "
                    "They can also call Tele-MANAS at 14416 or 1800-891-4416. Use Urgent Help, "
                    "acknowledge any critical task, and do not diagnose. I'm not an emergency service."
                )
            else:
                safety_reply = (
                    "I'm glad you reached out. If you are in immediate danger, call 112 now. "
                    "You can also call Tele-MANAS at 14416 or 1800-891-4416. If you can, "
                    "contact someone you trust and stay with them. I'm not an emergency service."
                )
            return {
                "reply": safety_reply,
                "safety_triggered": True,
                "helplines": URGENT_HELPLINES,
            }

        if not cfg.groq_chatbot_key or not (is_student_chat or is_staff_chat):
            if is_staff_chat:
                local_reply = (
                    "I can still walk through how to assist a student. Review the work queue, "
                    "approve waitlist requests yourself, and use Urgent Help if someone is in "
                    "immediate danger. You decide every change."
                )
            else:
                local_reply = (
                    "I'm here with you. What feels most important right now? If you would "
                    "rather speak with a person, you can visit Support or Urgent Help."
                )
            return {
                "reply": local_reply,
                "safety_triggered": False,
                "source": "local",
            }

        if is_staff_chat:
            system_content = (
                "You are a calm coach for university wellbeing advisers who have doubts about "
                "how to assist students waiting for counselling. Talk in the same kind, plain "
                "way a colleague would. Explain practical next steps in Meanwhile: waitlist "
                "review, weekly check-ins, offering approved resources, slot matching, and "
                "follow-up tasks. People decide every change to priority, list membership and "
                "slot choice. Never diagnose, never tell the adviser to remove a student, never "
                "reorder by AI, and never invent student details. A missed check-in is not a "
                "worse check-in. Keep replies brief. For immediate danger, direct them to 112, "
                "Tele-MANAS 14416, and the app's Urgent Help page."
            )
            groq_fail_reply = (
                "I can't connect to the chat service right now. You can still use the work queue "
                "and Urgent Help. Ask again in a moment if you have doubts about how to assist "
                "a student."
            )
        else:
            system_content = (
                "You are a kind, calm support companion for university students who may be "
                "having a hard time. Listen without judgement, acknowledge feelings, and "
                "offer one small, practical next step or a gentle open question. Keep replies "
                "brief and plain. You are not a therapist or emergency service: do not "
                "diagnose, prescribe, promise confidentiality, or replace human support. "
                "Encourage reaching out to a trusted person or campus support when helpful. "
                "For immediate danger, clearly direct the student to call 112 in India or "
                "use the app's Urgent Help page."
            )
            groq_fail_reply = (
                "I can't connect to the chat service right now, but I'm still here with you. "
                "What feels most important right now? If you need a person, the Support and "
                "Urgent Help pages are available."
            )

        messages = [
            {"role": "system", "content": system_content},
            *[message.model_dump() for message in body.messages],
        ]
        try:
            async with httpx.AsyncClient(timeout=cfg.groq_timeout_seconds) as client:
                response = await client.post(
                    "https://api.groq.com/openai/v1/chat/completions",
                    headers={"Authorization": f"Bearer {cfg.groq_chatbot_key}"},
                    json={
                        "model": cfg.groq_model,
                        "messages": messages,
                        "temperature": 0.4,
                        "max_tokens": 300,
                    },
                )
                response.raise_for_status()
                content = response.json()["choices"][0]["message"]["content"]
                if not isinstance(content, str) or not content.strip():
                    raise ValueError("empty_chatbot_response")
        except (httpx.HTTPError, KeyError, IndexError, TypeError, ValueError):
            return {
                "reply": groq_fail_reply,
                "safety_triggered": False,
                "source": "local",
            }

        return {
            "reply": content.strip(),
            "safety_triggered": False,
            "source": "groq",
        }

    @app.get("/api/auth/profiles")
    async def auth_profiles() -> dict[str, Any]:
        if not cfg.mock_auth:
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="mock_auth_disabled")
        return {
            "profiles": [
                {
                    "id": u.id,
                    "student_ref": u.student_ref,
                    "display_name": u.display_name,
                    "email": u.email,
                    "role": u.role,
                    "is_minor": u.is_minor,
                }
                for u in store.users.values()
                if u.role in ("student", "adviser")
            ]
        }

    @app.post("/api/auth/mock-login")
    async def mock_login(body: MockLoginRequest) -> dict[str, Any]:
        if not cfg.mock_auth:
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="mock_auth_disabled")
        user = store.users_by_ref.get(body.student_ref)
        if not user:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="student_not_found")
        now = store.clock.now()
        token = create_hs256_jwt(
            subject=user.id,
            student_ref=user.student_ref,
            display_name=user.display_name,
            role=user.role,
            is_minor=user.is_minor,
            secret=cfg.jwt_secret,
            issued_at=now,
            expiry_minutes=cfg.jwt_expiry_minutes,
        )
        store.audit.append(
            occurred_at=now,
            actor_ref=user.student_ref,
            action="auth.mock_login",
            entity_type="user",
            entity_id=user.id,
            metadata={"is_minor": user.is_minor},
        )
        return {
            "access_token": token,
            "token_type": "bearer",
            "mock_auth": True,
            "user": {
                "id": user.id,
                "student_ref": user.student_ref,
                "display_name": user.display_name,
                "email": user.email,
                "role": user.role,
                "is_minor": user.is_minor,
            },
        }

    @app.get("/api/me")
    async def get_me(claims: dict[str, Any] = Depends(get_current_user)) -> dict[str, Any]:
        user = store.users.get(claims["sub"])
        if not user:
            raise HTTPException(status_code=404, detail="user_not_found")
        return {
            "id": user.id,
            "student_ref": user.student_ref,
            "display_name": user.display_name,
            "email": user.email,
            "role": user.role,
            "is_minor": user.is_minor,
            "mock_auth": cfg.mock_auth,
        }

    @app.post("/api/intake/clarify/start")
    async def intake_clarify_start(
        body: ClarificationStartInput,
        claims: dict[str, Any] = Depends(get_current_user),
    ) -> dict[str, Any]:
        return await store.start_clarification(claims["sub"], body.raw_text)

    @app.post("/api/intake/clarify/{session_id}/step")
    async def intake_clarify_step(
        session_id: str,
        body: ClarificationStepInput,
        claims: dict[str, Any] = Depends(get_current_user),
    ) -> dict[str, Any]:
        try:
            return await store.step_clarification(
                claims["sub"],
                session_id,
                answers=[a.model_dump() for a in body.answers],
                finish_early=body.finish_early,
            )
        except KeyError as exc:
            raise HTTPException(status_code=404, detail=str(exc)) from exc
        except PermissionError as exc:
            raise HTTPException(status_code=403, detail=str(exc)) from exc

    @app.get("/api/intake/clarify/{session_id}")
    async def intake_clarify_get(
        session_id: str,
        claims: dict[str, Any] = Depends(get_current_user),
    ) -> dict[str, Any]:
        try:
            return store.get_clarification_session(claims["sub"], session_id)
        except KeyError as exc:
            raise HTTPException(status_code=404, detail=str(exc)) from exc
        except PermissionError as exc:
            raise HTTPException(status_code=403, detail=str(exc)) from exc

    @app.post("/api/requests")
    async def create_request(
        body: CreateRequestInput, claims: dict[str, Any] = Depends(get_current_user)
    ) -> dict[str, Any]:
        try:
            return await store.create_request(
                claims["sub"],
                body.raw_text,
                availability_blocks=(
                    [b.model_dump() for b in body.availability_blocks]
                    if body.availability_blocks is not None
                    else None
                ),
                scheduling_note=body.scheduling_note,
                clarification_session_id=body.clarification_session_id,
                clarification_answers=(
                    [a.model_dump() for a in body.clarification_answers]
                    if body.clarification_answers is not None
                    else None
                ),
                client_submission_id=body.client_submission_id,
            )
        except PermissionError as exc:
            raise HTTPException(status_code=403, detail=str(exc)) from exc
        except GroqUnavailableError as exc:
            raise HTTPException(
                status_code=502,
                detail=str(exc),
            ) from exc

    @app.put("/api/requests/{request_id}/approval")
    async def approve_request(
        request_id: str,
        body: ApprovalRequestInput,
        claims: dict[str, Any] = Depends(get_current_user),
    ) -> dict[str, Any]:
        try:
            return await store.apply_approval(
                claims["sub"],
                request_id,
                [d.model_dump() for d in body.decisions],
            )
        except KeyError as exc:
            raise HTTPException(status_code=404, detail=str(exc)) from exc
        except ValueError as exc:
            raise HTTPException(status_code=409, detail=str(exc)) from exc

    @app.post("/api/requests/{request_id}/pathway")
    async def select_request_pathway(
        request_id: str,
        body: StudentPathwayInput,
        claims: dict[str, Any] = Depends(get_current_user),
    ) -> dict[str, Any]:
        try:
            return store.select_request_pathway(claims["sub"], request_id, body.pathway)
        except KeyError as exc:
            raise HTTPException(status_code=404, detail=str(exc)) from exc
        except PermissionError as exc:
            raise HTTPException(status_code=403, detail=str(exc)) from exc
        except ValueError as exc:
            raise HTTPException(status_code=422, detail=str(exc)) from exc

    @app.get("/api/requests/{request_id}/available-slots")
    async def request_available_slots(
        request_id: str,
        claims: dict[str, Any] = Depends(get_current_user),
    ) -> dict[str, Any]:
        req = store.requests.get(request_id)
        if not req:
            raise HTTPException(status_code=404, detail="request_not_found")
        if req.user_id != claims["sub"]:
            raise HTTPException(status_code=403, detail="request_forbidden")
        return {"slots": store.get_available_slots_for_student(claims["sub"])}

    @app.post("/api/ai-support/conversations")
    async def start_ai_support_conversation(
        body: AiSupportStartInput,
        claims: dict[str, Any] = Depends(get_current_user),
    ) -> dict[str, Any]:
        try:
            return await store.start_ai_support_conversation(claims["sub"], body.request_id)
        except KeyError as exc:
            raise HTTPException(status_code=404, detail=str(exc)) from exc
        except PermissionError as exc:
            raise HTTPException(status_code=403, detail=str(exc)) from exc
        except ValueError as exc:
            raise HTTPException(status_code=422, detail=str(exc)) from exc

    @app.get("/api/ai-support/conversations/{conversation_id}")
    async def get_ai_support_conversation(
        conversation_id: str,
        claims: dict[str, Any] = Depends(get_current_user),
    ) -> dict[str, Any]:
        try:
            return store.get_ai_support_conversation(claims["sub"], conversation_id)
        except KeyError as exc:
            raise HTTPException(status_code=404, detail=str(exc)) from exc
        except PermissionError as exc:
            raise HTTPException(status_code=403, detail=str(exc)) from exc

    @app.post("/api/ai-support/conversations/{conversation_id}/messages")
    async def send_ai_support_message(
        conversation_id: str,
        body: AiSupportMessageInput,
        claims: dict[str, Any] = Depends(get_current_user),
    ) -> dict[str, Any]:
        try:
            return await store.send_ai_support_message(
                claims["sub"],
                conversation_id,
                body.content,
                client_message_id=body.client_message_id,
            )
        except KeyError as exc:
            raise HTTPException(status_code=404, detail=str(exc)) from exc
        except PermissionError as exc:
            raise HTTPException(status_code=403, detail=str(exc)) from exc
        except ValueError as exc:
            raise HTTPException(status_code=422, detail=str(exc)) from exc

    @app.post("/api/ai-support/conversations/{conversation_id}/end")
    async def end_ai_support_conversation(
        conversation_id: str,
        claims: dict[str, Any] = Depends(get_current_user),
    ) -> dict[str, Any]:
        try:
            return store.end_ai_support_conversation(claims["sub"], conversation_id)
        except KeyError as exc:
            raise HTTPException(status_code=404, detail=str(exc)) from exc
        except PermissionError as exc:
            raise HTTPException(status_code=403, detail=str(exc)) from exc

    @app.post("/api/ai-support/conversations/{conversation_id}/escalate")
    async def escalate_ai_support_conversation(
        conversation_id: str,
        claims: dict[str, Any] = Depends(get_current_user),
    ) -> dict[str, Any]:
        try:
            return store.escalate_ai_support_to_human(claims["sub"], conversation_id)
        except KeyError as exc:
            raise HTTPException(status_code=404, detail=str(exc)) from exc
        except PermissionError as exc:
            raise HTTPException(status_code=403, detail=str(exc)) from exc

    @app.delete("/api/requests/{request_id}")
    async def delete_request(
        request_id: str, claims: dict[str, Any] = Depends(get_current_user)
    ) -> dict[str, Any]:
        try:
            ok = store.delete_request(claims["sub"], request_id)
        except ValueError as exc:
            raise HTTPException(status_code=409, detail=str(exc)) from exc
        if not ok:
            raise HTTPException(status_code=404, detail="request_not_found")
        return {"deleted": True}

    @app.get("/api/waitlist/me")
    async def waitlist_me(claims: dict[str, Any] = Depends(get_current_user)) -> dict[str, Any]:
        uid = claims["sub"]
        wl = store.waitlist.get(uid)
        waiting_entries = sorted(
            (entry for entry in store.waitlist.values() if entry.status == "waiting"),
            key=lambda entry: (entry.tier, entry.joined_at),
        )
        queue_position = next(
            (index + 1 for index, entry in enumerate(waiting_entries) if entry.user_id == uid),
            None,
        )
        reqs = []
        for request in store.requests.values():
            if request.user_id != uid:
                continue
            shares = []
            for share_id in request.share_ids:
                share = store.shares.get(share_id)
                if not share:
                    continue
                share_payload = store._serialize_share(share)
                follow_up_task = next(
                    (
                        task
                        for task in reversed(store.sn.tasks)
                        if task.get("category") == "dept_followup"
                        and task.get("share_id") == share.id
                    ),
                    None,
                )
                share_payload.update(
                    {
                        "sent_at": share.sent_at.isoformat() if share.sent_at else None,
                        "last_dept_update_at": (
                            share.last_dept_update_at.isoformat()
                            if share.last_dept_update_at
                            else None
                        ),
                        "department_followup_status": (
                            follow_up_task.get("status") if follow_up_task else None
                        ),
                        "department_followup_resolved_at": (
                            follow_up_task.get("resolved_at") if follow_up_task else None
                        ),
                    }
                )
                shares.append(share_payload)
            reqs.append(
                {
                    "id": request.id,
                    "status": request.status,
                    "safety_flagged": request.safety_flagged,
                    "shares": shares,
                    "created_at": request.created_at.isoformat(),
                    "updated_at": request.updated_at.isoformat(),
                }
            )
        booked_slot = next(
            (
                s
                for s in store.slots.values()
                if s.booked_by_user_id == uid and s.status == "booked"
            ),
            None,
        )
        return {
            "entry": (
                {
                    "id": wl.id,
                    "status": wl.status,
                    "joined_at": wl.joined_at.isoformat(),
                    "worse_flag": wl.worse_flag,
                    "adviser_priority": wl.adviser_priority,
                    "last_checkin_at": (
                        wl.last_checkin_at.isoformat() if wl.last_checkin_at else None
                    ),
                    "next_checkin_due_at": (
                        wl.next_checkin_due_at.isoformat() if wl.next_checkin_due_at else None
                    ),
                }
                if wl
                else None
            ),
            "booked_slot": (
                {
                    "id": booked_slot.id,
                    "counsellor_label": booked_slot.counsellor_label,
                    "starts_at": booked_slot.starts_at.isoformat(),
                    "ends_at": booked_slot.ends_at.isoformat(),
                }
                if booked_slot
                else None
            ),
            "queue": {
                "position": queue_position,
                "waiting_count": len(waiting_entries),
                "open_slots_count": sum(slot.status == "open" for slot in store.slots.values()),
                "held_slots_count": sum(slot.status == "held" for slot in store.slots.values()),
            },
            "requests": reqs,
        }

    @app.get("/api/availability")
    async def get_availability(
        claims: dict[str, Any] = Depends(get_current_user),
    ) -> dict[str, Any]:
        return {
            "timezone": "Asia/Kolkata",
            "blocks": store.get_availability(claims["sub"]),
            "scheduling_note": store.scheduling_notes.get(claims["sub"]),
        }

    @app.put("/api/availability")
    async def put_availability(
        body: AvailabilityUpdateInput, claims: dict[str, Any] = Depends(get_current_user)
    ) -> dict[str, Any]:
        blocks = store.update_availability(
            claims["sub"],
            [b.model_dump() for b in body.blocks],
            scheduling_note=body.scheduling_note,
        )
        return {
            "timezone": "Asia/Kolkata",
            "blocks": blocks,
            "scheduling_note": store.scheduling_notes.get(claims["sub"]),
        }

    @app.post("/api/checkins")
    async def create_checkin(
        body: CheckinInput, claims: dict[str, Any] = Depends(get_current_user)
    ) -> dict[str, Any]:
        return await store.submit_checkin(claims["sub"], body.mood, body.note_text)

    @app.get("/api/offers/active")
    async def get_active_offer(
        claims: dict[str, Any] = Depends(get_current_user),
    ) -> dict[str, Any]:
        uid = claims["sub"]
        now = store.clock.now()
        offer = next(
            (
                o
                for o in store.offers.values()
                if o.user_id == uid and o.status == "pending" and o.expires_at > now
            ),
            None,
        )
        if not offer:
            return {"offer": None}
        slot = store.slots[offer.slot_id]
        return {
            "offer": {
                "id": offer.id,
                "slot_id": offer.slot_id,
                "counsellor_label": slot.counsellor_label,
                "starts_at": slot.starts_at.isoformat(),
                "ends_at": slot.ends_at.isoformat(),
                "cascade_depth": offer.cascade_depth,
                "offered_at": offer.offered_at.isoformat(),
                "expires_at": offer.expires_at.isoformat(),
                "seconds_remaining": max(0, int((offer.expires_at - now).total_seconds())),
            }
        }

    @app.post("/api/offers/{offer_id}/accept")
    async def accept_offer(
        offer_id: str, claims: dict[str, Any] = Depends(get_current_user)
    ) -> dict[str, Any]:
        try:
            res = store.accept_offer(claims["sub"], offer_id)
        except KeyError as exc:
            raise HTTPException(status_code=404, detail=str(exc)) from exc
        if not res.get("ok"):
            raise HTTPException(status_code=409, detail=res.get("error", "offer_expired"))
        return res

    @app.post("/api/offers/{offer_id}/decline")
    async def decline_offer(
        offer_id: str, claims: dict[str, Any] = Depends(get_current_user)
    ) -> dict[str, Any]:
        try:
            res = store.decline_or_expire_offer(offer_id, "declined", actor_user_id=claims["sub"])
        except KeyError as exc:
            raise HTTPException(status_code=404, detail=str(exc)) from exc
        if not res.get("ok"):
            raise HTTPException(status_code=409, detail=res.get("error", "offer_not_pending"))
        return res

    @app.get("/api/notifications")
    async def list_notifications(
        claims: dict[str, Any] = Depends(get_current_user),
    ) -> dict[str, Any]:
        uid = claims["sub"]
        items = [
            {
                "id": n.id,
                "kind": n.kind,
                "title": n.title,
                "body": n.body,
                "read_at": n.read_at.isoformat() if n.read_at else None,
                "created_at": n.created_at.isoformat(),
            }
            for n in sorted(store.notifications, key=lambda x: x.created_at, reverse=True)
            if n.user_id == uid
        ]
        return {"notifications": items}

    @app.post("/api/notifications/{notif_id}/read")
    async def mark_notification_read(
        notif_id: str, claims: dict[str, Any] = Depends(get_current_user)
    ) -> dict[str, Any]:
        now = store.clock.now()
        with store._lock:
            for n in store.notifications:
                if n.id == notif_id and n.user_id == claims["sub"]:
                    n.read_at = now
                    return {"read": True}
        raise HTTPException(status_code=404, detail="notification_not_found")

    @app.get("/api/support-items")
    async def get_support_items() -> dict[str, Any]:
        return {
            "items": [
                {
                    "id": i.id,
                    "category": i.category,
                    "title": i.title,
                    "description": i.description,
                    "contact_label": i.contact_label,
                    "contact_value": i.contact_value,
                    "is_urgent": i.is_urgent,
                    "is_placeholder": i.is_placeholder,
                }
                for i in sorted(store.support_items, key=lambda x: x.sort_order)
            ]
        }

    @app.get("/api/briefs/current")
    async def get_current_brief(
        claims: dict[str, Any] = Depends(get_current_user),
    ) -> dict[str, Any]:
        uid = claims["sub"]
        brief = next((b for b in reversed(list(store.briefs.values())) if b.user_id == uid), None)
        return {"brief": store._serialize_brief(brief) if brief else None}

    @app.get("/api/briefs/{brief_id}")
    async def get_brief(
        brief_id: str, claims: dict[str, Any] = Depends(get_current_user)
    ) -> dict[str, Any]:
        b = store.briefs.get(brief_id)
        if not b or b.user_id != claims["sub"]:
            raise HTTPException(status_code=404, detail="brief_not_found")
        return {"brief": store._serialize_brief(b)}

    @app.put("/api/briefs/{brief_id}")
    async def update_brief(
        brief_id: str,
        body: BriefUpdateInput,
        claims: dict[str, Any] = Depends(get_current_user),
    ) -> dict[str, Any]:
        try:
            return await store.update_brief(claims["sub"], brief_id, body.draft_text)
        except KeyError as exc:
            raise HTTPException(status_code=404, detail=str(exc)) from exc
        except ValueError as exc:
            raise HTTPException(status_code=409, detail=str(exc)) from exc

    @app.post("/api/briefs/{brief_id}/approve")
    async def approve_brief(
        brief_id: str, claims: dict[str, Any] = Depends(get_current_user)
    ) -> dict[str, Any]:
        try:
            return await store.approve_brief(claims["sub"], brief_id)
        except KeyError as exc:
            raise HTTPException(status_code=404, detail=str(exc)) from exc
        except ValueError as exc:
            raise HTTPException(status_code=409, detail=str(exc)) from exc

    @app.post("/api/briefs/{brief_id}/withhold")
    async def withhold_brief(
        brief_id: str, claims: dict[str, Any] = Depends(get_current_user)
    ) -> dict[str, Any]:
        try:
            return {"brief": store.withhold_brief(claims["sub"], brief_id)}
        except KeyError as exc:
            raise HTTPException(status_code=404, detail=str(exc)) from exc
        except ValueError as exc:
            raise HTTPException(status_code=409, detail=str(exc)) from exc

    @app.post("/api/waitlist/withdraw")
    async def withdraw(
        body: WithdrawInput, claims: dict[str, Any] = Depends(get_current_user)
    ) -> dict[str, Any]:
        return store.withdraw_waitlist(claims["sub"], body.reason)

    # --- Demo Console endpoints (/api/demo/*) ---
    @app.get("/api/demo/state", dependencies=[Depends(require_demo_access)])
    async def demo_state() -> dict[str, Any]:
        chain_ok, count = store.audit.verify_chain()
        return {
            "now_utc": store.clock.now().isoformat(),
            "now_ist": store.clock.now_ist().isoformat(),
            "offset_seconds": store.clock.offset_seconds,
            "timer_profile": store.clock.timer_profile,
            "sn_mode": store.sn.mode,
            "groq_mode": store.groq_mode,
            "counters": {
                "waiting": sum(1 for w in store.waitlist.values() if w.status == "waiting"),
                "offered": sum(1 for w in store.waitlist.values() if w.status == "offered"),
                "booked": sum(1 for w in store.waitlist.values() if w.status == "booked"),
                "slots_open": sum(
                    1 for s in store.slots.values() if s.status in ("open", "released")
                ),
                "slots_held": sum(1 for s in store.slots.values() if s.status == "held"),
                "sn_records": len(store.sn.records),
                "sn_tasks": len(store.sn.tasks),
                "audit_entries": count,
                "audit_chain_valid": chain_ok,
            },
        }

    @app.post("/api/demo/clock/advance", dependencies=[Depends(require_demo_access)])
    async def demo_clock_advance(body: ClockAdvanceInput) -> dict[str, Any]:
        preset_map = {"+1h": 3600, "+1d": 86400, "+7d": 7 * 86400}
        secs = preset_map[body.preset] if body.preset else (body.seconds or 3600)
        store.clock.advance(secs)
        tick = await run_scheduler_tick(store)
        return {
            "now_utc": store.clock.now().isoformat(),
            "now_ist": store.clock.now_ist().isoformat(),
            "tick": tick,
        }

    @app.post("/api/demo/tick", dependencies=[Depends(require_demo_access)])
    async def demo_tick() -> dict[str, Any]:
        return {"tick": await run_scheduler_tick(store), "now_utc": store.clock.now().isoformat()}

    @app.post("/api/demo/slot/release", dependencies=[Depends(require_demo_access)])
    async def demo_slot_release(request: Request) -> dict[str, Any]:
        payload = await request.json() if (await request.body()) else {}
        return store.release_slot_and_offer(payload.get("slot_id"))

    # --- Wellbeing Adviser endpoints (/api/adviser/*, requires role === 'adviser') ---
    @app.get("/api/adviser/queue")
    async def adviser_queue(
        category: str | None = None,
        scope: str = "all",
        claims: dict[str, Any] = Depends(require_adviser_role),
    ) -> dict[str, Any]:
        return store.get_adviser_queue(
            category,
            adviser_ref=claims["student_ref"],
            scope="mine" if scope == "mine" else "all",
        )

    @app.get("/api/adviser/ai-support/config")
    async def adviser_ai_support_config(
        _claims: dict[str, Any] = Depends(require_adviser_role),
    ) -> dict[str, Any]:
        return store.get_ai_support_config_and_overview()

    @app.put("/api/adviser/ai-support/threshold")
    async def adviser_update_ai_threshold(
        body: AdviserAiThresholdInput,
        claims: dict[str, Any] = Depends(require_adviser_role),
    ) -> dict[str, Any]:
        try:
            return store.update_ai_support_threshold(
                body.threshold, actor_ref=claims["student_ref"]
            )
        except ValueError as exc:
            raise HTTPException(status_code=422, detail=str(exc)) from exc

    @app.get("/api/adviser/ai-support/conversations/{conversation_id}")
    async def adviser_get_ai_conversation(
        conversation_id: str,
        _claims: dict[str, Any] = Depends(require_adviser_role),
    ) -> dict[str, Any]:
        try:
            return store.get_ai_support_conversation_for_adviser(conversation_id)
        except KeyError as exc:
            raise HTTPException(status_code=404, detail=str(exc)) from exc
        except PermissionError as exc:
            raise HTTPException(status_code=403, detail=str(exc)) from exc

    @app.get("/api/adviser/workloads")
    async def adviser_workloads(
        _claims: dict[str, Any] = Depends(require_adviser_role),
    ) -> dict[str, Any]:
        return store.get_adviser_workloads_and_calendars()

    @app.put("/api/adviser/calendars/{adviser_ref}")
    async def adviser_update_calendar(
        adviser_ref: str,
        body: AdviserCalendarUpdateInput,
        claims: dict[str, Any] = Depends(require_adviser_role),
    ) -> dict[str, Any]:
        try:
            return store.update_adviser_calendar(
                adviser_ref,
                is_available_for_assignment=body.is_available_for_assignment,
                max_concurrent_tasks=body.max_concurrent_tasks,
                available_blocks=(
                    [b.model_dump() for b in body.available_blocks]
                    if body.available_blocks is not None
                    else None
                ),
                actor_ref=claims["student_ref"],
            )
        except KeyError as exc:
            raise HTTPException(status_code=404, detail=str(exc)) from exc

    @app.post("/api/adviser/tasks/auto-assign")
    async def adviser_auto_assign(
        body: AdviserAutoAssignInput,
        claims: dict[str, Any] = Depends(require_adviser_role),
    ) -> dict[str, Any]:
        return store.auto_assign_open_tasks(
            strategy=body.strategy,
            actor_ref=claims["student_ref"],
        )

    @app.post("/api/adviser/tasks/{task_id}/reassign")
    async def adviser_reassign_task(
        task_id: str,
        body: AdviserTaskReassignInput,
        claims: dict[str, Any] = Depends(require_adviser_role),
    ) -> dict[str, Any]:
        try:
            return store.reassign_adviser_task(
                task_id,
                to_adviser_ref=body.to_adviser_ref,
                actor_ref=claims["student_ref"],
                reason=body.reason,
            )
        except KeyError as exc:
            raise HTTPException(status_code=404, detail=str(exc)) from exc

    @app.post("/api/adviser/priorities/refresh")
    async def adviser_refresh_priorities(
        category: str | None = None,
        claims: dict[str, Any] = Depends(require_adviser_role),
    ) -> dict[str, Any]:
        return store.refresh_adviser_priorities(claims["student_ref"], category)

    @app.get("/api/adviser/requests/{request_id}")
    async def adviser_request_detail(
        request_id: str,
        _claims: dict[str, Any] = Depends(require_adviser_role),
    ) -> dict[str, Any]:
        try:
            return store.get_adviser_request_detail(request_id)
        except KeyError as exc:
            raise HTTPException(status_code=404, detail=str(exc)) from exc

    @app.post("/api/adviser/requests/{request_id}/approve-waitlist")
    async def adviser_approve_waitlist(
        request_id: str,
        body: AdviserApproveWaitlistInput,
        claims: dict[str, Any] = Depends(require_adviser_role),
    ) -> dict[str, Any]:
        try:
            return await store.approve_waitlist_by_adviser(
                claims["student_ref"],
                request_id,
                priority=body.priority,
                internal_notes=body.internal_notes,
            )
        except KeyError as exc:
            raise HTTPException(status_code=404, detail=str(exc)) from exc
        except ValueError as exc:
            raise HTTPException(status_code=409, detail=str(exc)) from exc

    @app.post("/api/adviser/requests/{request_id}/priority")
    async def adviser_set_priority(
        request_id: str,
        body: AdviserPriorityInput,
        claims: dict[str, Any] = Depends(require_adviser_role),
    ) -> dict[str, Any]:
        try:
            return await store.set_priority_by_adviser(
                claims["student_ref"],
                request_id,
                body.priority,
                body.internal_notes,
            )
        except KeyError as exc:
            raise HTTPException(status_code=404, detail=str(exc)) from exc

    @app.get("/api/adviser/slots")
    async def adviser_list_slots(
        _claims: dict[str, Any] = Depends(require_adviser_role),
    ) -> dict[str, Any]:
        return {"slots": store.list_slots()}

    @app.post("/api/adviser/slots", status_code=status.HTTP_201_CREATED)
    async def adviser_create_slot(
        body: AdviserSlotInput,
        claims: dict[str, Any] = Depends(require_adviser_role),
    ) -> dict[str, Any]:
        try:
            slot = store.create_slot(
                counsellor_label=body.counsellor_label,
                starts_at=body.starts_at,
                ends_at=body.ends_at,
                day_of_week=body.day_of_week,
                block_code=body.block_code,
                actor_ref=claims["student_ref"],
            )
            return {"slot": slot}
        except ValueError as exc:
            code = str(exc)
            raise HTTPException(
                status_code=409 if code == "slot_conflict" else 422, detail=code
            ) from exc

    @app.put("/api/adviser/slots/{slot_id}")
    async def adviser_update_slot(
        slot_id: str,
        body: AdviserSlotInput,
        claims: dict[str, Any] = Depends(require_adviser_role),
    ) -> dict[str, Any]:
        try:
            slot = store.update_slot(
                slot_id,
                counsellor_label=body.counsellor_label,
                starts_at=body.starts_at,
                ends_at=body.ends_at,
                day_of_week=body.day_of_week,
                block_code=body.block_code,
                actor_ref=claims["student_ref"],
            )
            return {"slot": slot}
        except KeyError as exc:
            raise HTTPException(status_code=404, detail=str(exc)) from exc
        except ValueError as exc:
            code = str(exc)
            raise HTTPException(
                status_code=409 if code in ("slot_not_editable", "slot_conflict") else 422,
                detail=code,
            ) from exc

    @app.delete("/api/adviser/slots/{slot_id}")
    async def adviser_delete_slot(
        slot_id: str,
        claims: dict[str, Any] = Depends(require_adviser_role),
    ) -> dict[str, Any]:
        try:
            store.delete_slot(slot_id, actor_ref=claims["student_ref"])
            return {"deleted": True}
        except KeyError as exc:
            raise HTTPException(status_code=404, detail=str(exc)) from exc
        except ValueError as exc:
            raise HTTPException(status_code=409, detail=str(exc)) from exc

    @app.get("/api/adviser/availability-overview")
    async def adviser_availability_overview(
        _claims: dict[str, Any] = Depends(require_adviser_role),
    ) -> dict[str, Any]:
        return store.get_adviser_availability_overview()

    @app.post("/api/adviser/slots/{slot_id}/offer")
    async def adviser_offer_slot(
        slot_id: str,
        body: AdviserSlotOfferInput,
        claims: dict[str, Any] = Depends(require_adviser_role),
    ) -> dict[str, Any]:
        try:
            return store.offer_slot_to_student(
                adviser_ref=claims["student_ref"],
                slot_id=slot_id,
                student_ref=body.student_ref,
                request_id=body.request_id,
            )
        except KeyError as exc:
            raise HTTPException(status_code=404, detail=str(exc)) from exc
        except ValueError as exc:
            code = str(exc)
            status_code = (
                409 if code in ("slot_not_available", "student_already_has_pending_offer") else 422
            )
            raise HTTPException(status_code=status_code, detail=code) from exc

    @app.post("/api/adviser/support-items", status_code=status.HTTP_201_CREATED)
    async def adviser_create_support_item(
        body: AdviserSupportItemInput,
        claims: dict[str, Any] = Depends(require_adviser_role),
    ) -> dict[str, Any]:
        item = store.create_support_item(
            category=body.category,
            title=body.title,
            description=body.description,
            contact_label=body.contact_label,
            contact_value=body.contact_value,
            is_urgent=body.is_urgent,
            sort_order=body.sort_order,
            actor_ref=claims["student_ref"],
        )
        return {"item": item}

    @app.put("/api/adviser/support-items/{item_id}")
    async def adviser_update_support_item(
        item_id: str,
        body: AdviserSupportItemInput,
        claims: dict[str, Any] = Depends(require_adviser_role),
    ) -> dict[str, Any]:
        try:
            item = store.update_support_item(
                item_id,
                category=body.category,
                title=body.title,
                description=body.description,
                contact_label=body.contact_label,
                contact_value=body.contact_value,
                is_urgent=body.is_urgent,
                sort_order=body.sort_order,
                actor_ref=claims["student_ref"],
            )
            return {"item": item}
        except KeyError as exc:
            raise HTTPException(status_code=404, detail=str(exc)) from exc

    @app.delete("/api/adviser/support-items/{item_id}")
    async def adviser_delete_support_item(
        item_id: str,
        claims: dict[str, Any] = Depends(require_adviser_role),
    ) -> dict[str, Any]:
        try:
            store.delete_support_item(item_id, actor_ref=claims["student_ref"])
            return {"deleted": True}
        except KeyError as exc:
            raise HTTPException(status_code=404, detail=str(exc)) from exc

    @app.post("/api/adviser/requests/{request_id}/offer-resource")
    async def adviser_offer_resource(
        request_id: str,
        body: AdviserOfferResourceInput,
        claims: dict[str, Any] = Depends(require_adviser_role),
    ) -> dict[str, Any]:
        try:
            return store.offer_resource_by_adviser(
                claims["student_ref"], request_id, body.support_item_id
            )
        except KeyError as exc:
            raise HTTPException(status_code=404, detail=str(exc)) from exc

    @app.post("/api/adviser/requests/{request_id}/request-clarification")
    async def adviser_request_clarification(
        request_id: str,
        body: AdviserClarificationInput,
        claims: dict[str, Any] = Depends(require_adviser_role),
    ) -> dict[str, Any]:
        try:
            return await store.request_clarification_by_adviser(
                claims["student_ref"],
                request_id,
                body.clarification_note,
                body.internal_notes,
            )
        except KeyError as exc:
            raise HTTPException(status_code=404, detail=str(exc)) from exc
        except ValueError as exc:
            code = str(exc)
            raise HTTPException(
                status_code=409 if code == "slot_conflict" else 422, detail=code
            ) from exc

    @app.post("/api/adviser/tasks/{task_id}/update")
    async def adviser_update_task(
        task_id: str,
        body: AdviserTaskUpdateInput,
        claims: dict[str, Any] = Depends(require_adviser_role),
    ) -> dict[str, Any]:
        try:
            updated = await store.update_adviser_task(
                claims["student_ref"],
                task_id,
                status=body.status,
                priority=body.priority,
                internal_notes=body.internal_notes,
                department_action=body.department_action,
                target_department=body.target_department,
            )
            return {"task": updated}
        except KeyError as exc:
            raise HTTPException(status_code=404, detail=str(exc)) from exc
        except ValueError as exc:
            code = str(exc)
            raise HTTPException(
                status_code=409 if code == "slot_conflict" else 422, detail=code
            ) from exc

    # --- Demo Console Adviser simulator endpoints ---
    @app.get("/api/demo/adviser/queue", dependencies=[Depends(require_demo_access)])
    async def demo_adviser_queue(category: str | None = None) -> dict[str, Any]:
        return store.get_adviser_queue(category)

    @app.post("/api/demo/adviser/priorities/refresh", dependencies=[Depends(require_demo_access)])
    async def demo_adviser_refresh_priorities(category: str | None = None) -> dict[str, Any]:
        return store.refresh_adviser_priorities("ADV-DEMO", category)

    @app.get("/api/demo/adviser/requests/{request_id}", dependencies=[Depends(require_demo_access)])
    async def demo_adviser_request_detail(request_id: str) -> dict[str, Any]:
        try:
            return store.get_adviser_request_detail(request_id)
        except KeyError as exc:
            raise HTTPException(status_code=404, detail=str(exc)) from exc

    @app.post("/api/demo/adviser/approve-waitlist", dependencies=[Depends(require_demo_access)])
    async def demo_adviser_approve_waitlist(body: AdviserApproveWaitlistInput) -> dict[str, Any]:
        try:
            return await store.approve_waitlist_by_adviser(
                "ADV-MEERA-S",
                body.request_id or "",
                priority=body.priority,
                internal_notes=body.internal_notes,
            )
        except (KeyError, ValueError) as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc

    @app.post(
        "/api/demo/adviser/request-clarification", dependencies=[Depends(require_demo_access)]
    )
    async def demo_adviser_request_clarification(body: AdviserClarificationInput) -> dict[str, Any]:
        try:
            return await store.request_clarification_by_adviser(
                "ADV-MEERA-S",
                body.request_id or "",
                body.clarification_note,
                body.internal_notes,
            )
        except (KeyError, ValueError) as exc:
            raise HTTPException(status_code=422, detail=str(exc)) from exc

    @app.post("/api/demo/adviser/task-update", dependencies=[Depends(require_demo_access)])
    async def demo_adviser_task_update(body: AdviserTaskUpdateInput) -> dict[str, Any]:
        try:
            updated = await store.update_adviser_task(
                "ADV-MEERA-S",
                body.task_id or "",
                status=body.status,
                priority=body.priority,
                internal_notes=body.internal_notes,
                department_action=body.department_action,
                target_department=body.target_department,
            )
            return {"task": updated}
        except KeyError as exc:
            raise HTTPException(status_code=404, detail=str(exc)) from exc
        except ValueError as exc:
            code = str(exc)
            raise HTTPException(
                status_code=409 if code == "slot_conflict" else 422, detail=code
            ) from exc

    @app.post("/api/demo/adviser/set-priority", dependencies=[Depends(require_demo_access)])
    async def demo_adviser_set_priority(body: DemoSetPriorityInput) -> dict[str, Any]:
        user = store.users_by_ref.get(body.student_ref)
        if not user:
            raise HTTPException(status_code=404, detail="student_not_found")
        wl = store.waitlist.get(user.id)
        if not wl:
            raise HTTPException(status_code=404, detail="waitlist_entry_not_found")
        wl.adviser_priority = body.priority
        store.audit.append(
            occurred_at=store.clock.now(),
            actor_ref="adviser:demo",
            action="adviser.priority_updated",
            entity_type="waitlist_entry",
            entity_id=wl.id,
            metadata={"student_ref": body.student_ref, "priority": body.priority},
        )
        return {"student_ref": body.student_ref, "adviser_priority": body.priority}

    @app.post("/api/demo/adviser/seed-samples", dependencies=[Depends(require_demo_access)])
    async def demo_adviser_seed_samples() -> dict[str, Any]:
        return await store.seed_adviser_demo_samples()

    @app.post("/api/demo/adviser/decline-share", dependencies=[Depends(require_demo_access)])
    async def demo_decline_share(body: AdviserDeclineShareInput) -> dict[str, Any]:
        try:
            return {"share": await store.handle_declined_share(body.share_id, body.decline_reason)}
        except KeyError as exc:
            raise HTTPException(status_code=404, detail=str(exc)) from exc
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc

    @app.post("/api/demo/config", dependencies=[Depends(require_demo_access)])
    async def demo_config(body: DemoConfigInput) -> dict[str, Any]:
        if body.sn_mode:
            store.sn.mode = body.sn_mode
        if body.groq_mode:
            store.groq_mode = body.groq_mode
        if body.timer_profile:
            store.clock.timer_profile = body.timer_profile
        return {
            "sn_mode": store.sn.mode,
            "groq_mode": store.groq_mode,
            "timer_profile": store.clock.timer_profile,
        }

    @app.post("/api/demo/reset", dependencies=[Depends(require_demo_access)])
    async def demo_reset() -> dict[str, Any]:
        store.seed()
        if cfg.app_env.lower() not in ("prod", "production") and cfg.sn_mode == "mock":
            await store.seed_adviser_demo_samples()
        return {"reset": True, "now_utc": store.clock.now().isoformat()}

    @app.get("/api/demo/audit", dependencies=[Depends(require_demo_access)])
    async def demo_audit() -> dict[str, Any]:
        ok, count = store.audit.verify_chain()
        return {
            "valid": ok,
            "count": count,
            "entries": [
                {
                    "seq": e.seq,
                    "occurred_at": e.occurred_at,
                    "actor_ref": e.actor_ref,
                    "action": e.action,
                    "entity_type": e.entity_type,
                    "entity_id": e.entity_id,
                    "metadata": e.metadata_json,
                    "prev_hash": e.prev_hash,
                    "row_hash": e.row_hash,
                }
                for e in store.audit.entries()[-50:]
            ],
        }

    @app.get("/api/demo/audit/verify", dependencies=[Depends(require_demo_access)])
    async def demo_audit_verify() -> dict[str, Any]:
        ok, count = store.audit.verify_chain()
        return {"valid": ok, "verified_count": count}

    # Production SPA serving: mount apps/web/dist only if it exists
    web_dist = Path(__file__).resolve().parents[3] / "apps" / "web" / "dist"
    if web_dist.is_dir():
        assets_dir = web_dist / "assets"
        if assets_dir.is_dir():
            app.mount("/assets", StaticFiles(directory=assets_dir), name="web-assets")

        @app.get("/{full_path:path}", include_in_schema=False)
        async def spa_fallback(full_path: str) -> FileResponse:
            if full_path.startswith("api/"):
                raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="not_found")
            candidate = (web_dist / full_path).resolve()
            if full_path and candidate.is_file() and candidate.is_relative_to(web_dist.resolve()):
                return FileResponse(candidate)
            return FileResponse(web_dist / "index.html")

    return app


app = create_app()
