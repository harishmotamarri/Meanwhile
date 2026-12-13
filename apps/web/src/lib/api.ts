import type {
  ActiveOffer,
  AdviserAiSupportConfigResponse,
  AdviserAvailabilityOverview,
  AdviserQueueResponse,
  AdviserRefreshPrioritiesResponse,
  AdviserRequestDetail,
  AdviserTask,
  AdviserTaskPriority,
  AdviserTaskStatus,
  AdviserWorkloadsResponse,
  AiSupportConversation,
  AuditLogEntry,
  AvailabilityResponse,
  BriefItem,
  ClarificationAnswer,
  ClarificationSessionResponse,
  IntelligenceResult,
  DemoStateResponse,
  NotificationItem,
  PathwayRecommendation,
  RequestShare,
  StudentUser,
  SupportItem,
  WaitlistMeResponse,
} from '../types';
import type { BlockCode } from './availability';

export interface AuthProfile {
  id: string;
  student_ref: string;
  display_name: string;
  email: string;
  role: 'student' | 'adviser';
  is_minor: boolean;
}

export interface ManagedSlot {
  id: string;
  counsellor_label: string;
  starts_at: string;
  ends_at: string;
  day_of_week: number;
  block_code: BlockCode;
  status: 'open' | 'held' | 'booked' | 'released';
}

export type SupportItemInput = Pick<
  SupportItem,
  'category' | 'title' | 'description' | 'contact_label' | 'contact_value' | 'is_urgent'
> & { sort_order?: number };

export interface ChatbotMessage {
  role: 'user' | 'assistant';
  content: string;
}

const BASE_URL = (import.meta.env.VITE_API_BASE_URL as string | undefined) || '/api';

const AUTH_TOKEN_STORAGE_KEY = 'meanwhile.auth.token';
let memoryToken: string | null =
  typeof window === 'undefined' ? null : window.localStorage.getItem(AUTH_TOKEN_STORAGE_KEY);
let demoKeyMemory: string = (import.meta.env.VITE_DEMO_KEY as string | undefined) || '';

export function setAuthToken(token: string | null): void {
  memoryToken = token;
  if (typeof window === 'undefined') return;
  if (token) {
    window.localStorage.setItem(AUTH_TOKEN_STORAGE_KEY, token);
  } else {
    window.localStorage.removeItem(AUTH_TOKEN_STORAGE_KEY);
  }
}

export function getAuthToken(): string | null {
  return memoryToken;
}

export function setDemoKey(key: string): void {
  demoKeyMemory = key;
}

export function getDemoKey(): string {
  return demoKeyMemory;
}

export class ApiError extends Error {
  status: number;
  detail: string;
  constructor(status: number, detail: string) {
    super(detail);
    this.status = status;
    this.detail = detail;
  }
}

async function requestJson<T>(
  path: string,
  options: RequestInit & { isDemo?: boolean } = {},
): Promise<T> {
  const headers = new Headers(options.headers);
  if (!headers.has('Content-Type') && options.body) {
    headers.set('Content-Type', 'application/json');
  }
  if (memoryToken) {
    headers.set('Authorization', `Bearer ${memoryToken}`);
  }
  if (options.isDemo && demoKeyMemory) {
    headers.set('X-Demo-Key', demoKeyMemory);
  }

  const res = await fetch(`${BASE_URL}${path}`, {
    ...options,
    headers,
  });

  if (!res.ok) {
    let detail = `HTTP ${res.status}`;
    try {
      const errBody = (await res.json()) as { detail?: string };
      if (errBody.detail) detail = errBody.detail;
    } catch {
      // ignore non-JSON error
    }
    throw new ApiError(res.status, detail);
  }
  return (await res.json()) as T;
}

export const api = {
  getAuthProfiles: () => requestJson<{ profiles: AuthProfile[] }>('/auth/profiles'),

  mockLogin: async (studentRef: string): Promise<{ access_token: string; user: StudentUser }> => {
    const res = await requestJson<{ access_token: string; user: StudentUser }>('/auth/mock-login', {
      method: 'POST',
      body: JSON.stringify({ student_ref: studentRef }),
    });
    setAuthToken(res.access_token);
    return res;
  },

  getMe: () => requestJson<StudentUser>('/me'),

  getWaitlistMe: () => requestJson<WaitlistMeResponse>('/waitlist/me'),

  startClarification: (rawText: string) =>
    requestJson<ClarificationSessionResponse>('/intake/clarify/start', {
      method: 'POST',
      body: JSON.stringify({ raw_text: rawText }),
    }),

  stepClarification: (
    sessionId: string,
    answers: ClarificationAnswer[],
    finishEarly = false,
  ) =>
    requestJson<ClarificationSessionResponse>(
      `/intake/clarify/${encodeURIComponent(sessionId)}/step`,
      {
        method: 'POST',
        body: JSON.stringify({ answers, finish_early: finishEarly }),
      },
    ),

  getClarificationSession: (sessionId: string) =>
    requestJson<ClarificationSessionResponse>(
      `/intake/clarify/${encodeURIComponent(sessionId)}`,
    ),

  createRequest: (
    rawText: string,
    availabilityBlocks?: Array<{ day_of_week: number; block_code: BlockCode; available: boolean }>,
    schedulingNote?: string,
    clarificationSessionId?: string,
    clarificationAnswers?: ClarificationAnswer[],
    clientSubmissionId?: string,
  ) =>
    requestJson<{
      safety_triggered: boolean;
      request_id: string;
      status?: string;
      used_fallback?: boolean;
      intelligence?: IntelligenceResult;
      shares?: RequestShare[];
      pathway_recommendation?: PathwayRecommendation;
      available_slots?: ManagedSlot[];
    }>('/requests', {
      method: 'POST',
      body: JSON.stringify({
        raw_text: rawText,
        ...(availabilityBlocks ? { availability_blocks: availabilityBlocks } : {}),
        ...(schedulingNote?.trim() ? { scheduling_note: schedulingNote.trim() } : {}),
        ...(clarificationSessionId ? { clarification_session_id: clarificationSessionId } : {}),
        ...(clarificationAnswers ? { clarification_answers: clarificationAnswers } : {}),
        ...(clientSubmissionId ? { client_submission_id: clientSubmissionId } : {}),
      }),
    }),

  selectRequestPathway: (requestId: string, pathway: 'ai_support' | 'human_adviser') =>
    requestJson<{
      request_id: string;
      selected_pathway: 'ai_support' | 'human_adviser';
      recommended_pathway: 'ai_support' | 'human_adviser';
      threshold_used: number;
      available_slots: ManagedSlot[];
    }>(`/requests/${encodeURIComponent(requestId)}/pathway`, {
      method: 'POST',
      body: JSON.stringify({ pathway }),
    }),

  startAiSupportConversation: (requestId: string) =>
    requestJson<AiSupportConversation>('/ai-support/conversations', {
      method: 'POST',
      body: JSON.stringify({ request_id: requestId }),
    }),

  getAiSupportConversation: (conversationId: string) =>
    requestJson<AiSupportConversation>(
      `/ai-support/conversations/${encodeURIComponent(conversationId)}`,
    ),

  sendAiSupportMessage: (
    conversationId: string,
    content: string,
    clientMessageId?: string,
  ) =>
    requestJson<{
      safety_triggered: boolean;
      urgent_helplines?: Array<{ name: string; number: string; hours: string; scope: string }>;
      ai_unavailable?: boolean;
      ai_error?: string | null;
      conversation: AiSupportConversation;
    }>(`/ai-support/conversations/${encodeURIComponent(conversationId)}/messages`, {
      method: 'POST',
      body: JSON.stringify({
        content,
        ...(clientMessageId ? { client_message_id: clientMessageId } : {}),
      }),
    }),

  endAiSupportConversation: (conversationId: string) =>
    requestJson<AiSupportConversation>(
      `/ai-support/conversations/${encodeURIComponent(conversationId)}/end`,
      { method: 'POST' },
    ),

  escalateAiSupportToHuman: (conversationId: string) =>
    requestJson<{
      escalated: boolean;
      request_id: string;
      waitlist_status: string;
      available_slots: ManagedSlot[];
      conversation: AiSupportConversation;
    }>(`/ai-support/conversations/${encodeURIComponent(conversationId)}/escalate`, {
      method: 'POST',
    }),

  adviserAiSupportConfig: () =>
    requestJson<AdviserAiSupportConfigResponse>('/adviser/ai-support/config'),

  adviserUpdateAiThreshold: (threshold: number) =>
    requestJson<AdviserAiSupportConfigResponse>('/adviser/ai-support/threshold', {
      method: 'PUT',
      body: JSON.stringify({ threshold }),
    }),

  approveRequest: (
    requestId: string,
    decisions: Array<{ share_id: string; decision: 'approve' | 'withhold'; edited_text?: string }>,
  ) =>
    requestJson<{
      safety_triggered: boolean;
      request_id: string;
      status?: string;
      shares?: RequestShare[];
    }>(`/requests/${encodeURIComponent(requestId)}/approval`, {
      method: 'PUT',
      body: JSON.stringify({ decisions }),
    }),

  deleteRequest: (requestId: string) =>
    requestJson<{ deleted: boolean }>(`/requests/${encodeURIComponent(requestId)}`, {
      method: 'DELETE',
    }),

  getAvailability: () => requestJson<AvailabilityResponse>('/availability'),

  updateAvailability: (
    blocks: Array<{ day_of_week: number; block_code: BlockCode; available: boolean }>,
    schedulingNote?: string,
  ) =>
    requestJson<AvailabilityResponse>('/availability', {
      method: 'PUT',
      body: JSON.stringify({
        blocks,
        ...(schedulingNote !== undefined ? { scheduling_note: schedulingNote } : {}),
      }),
    }),

  submitCheckin: (mood: 'same' | 'better' | 'worse', noteText?: string) =>
    requestJson<{
      safety_triggered: boolean;
      checkin_id?: string;
      mood?: string;
      tier?: number;
      intelligence?: IntelligenceResult;
    }>('/checkins', {
      method: 'POST',
      body: JSON.stringify({ mood, note_text: noteText || null }),
    }),

  getActiveOffer: () => requestJson<{ offer: ActiveOffer | null }>('/offers/active'),

  acceptOffer: (offerId: string) =>
    requestJson<{ ok: boolean; offer_id: string; slot_id: string }>(
      `/offers/${encodeURIComponent(offerId)}/accept`,
      { method: 'POST' },
    ),

  declineOffer: (offerId: string) =>
    requestJson<{ ok: boolean }>(`/offers/${encodeURIComponent(offerId)}/decline`, {
      method: 'POST',
    }),

  getNotifications: () => requestJson<{ notifications: NotificationItem[] }>('/notifications'),

  markNotificationRead: (notifId: string) =>
    requestJson<{ read: boolean }>(`/notifications/${encodeURIComponent(notifId)}/read`, {
      method: 'POST',
    }),

  getSupportItems: () => requestJson<{ items: SupportItem[] }>('/support-items'),

  chatbotReply: (messages: ChatbotMessage[]) =>
    requestJson<{
      reply: string;
      safety_triggered: boolean;
      source?: 'groq' | 'local';
      helplines?: Array<{ name: string; number: string }>;
    }>('/chatbot', {
      method: 'POST',
      body: JSON.stringify({ messages }),
    }),

  adviserSlots: () => requestJson<{ slots: ManagedSlot[] }>('/adviser/slots'),

  adviserCreateSlot: (slot: Omit<ManagedSlot, 'id' | 'status'>) =>
    requestJson<{ slot: ManagedSlot }>('/adviser/slots', {
      method: 'POST',
      body: JSON.stringify(slot),
    }),

  adviserUpdateSlot: (id: string, slot: Omit<ManagedSlot, 'id' | 'status'>) =>
    requestJson<{ slot: ManagedSlot }>(`/adviser/slots/${encodeURIComponent(id)}`, {
      method: 'PUT',
      body: JSON.stringify(slot),
    }),

  adviserDeleteSlot: (id: string) =>
    requestJson<{ deleted: boolean }>(`/adviser/slots/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),

  adviserAvailabilityOverview: () =>
    requestJson<AdviserAvailabilityOverview>('/adviser/availability-overview'),

  adviserOfferSlot: (
    slotId: string,
    payload: { student_ref?: string; request_id?: string },
  ) =>
    requestJson<{
      created: boolean;
      offer_id: string;
      slot_id: string;
      student_ref: string;
      expires_at: string;
      matches_availability: boolean;
    }>(`/adviser/slots/${encodeURIComponent(slotId)}/offer`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  adviserCreateSupportItem: (item: SupportItemInput) =>
    requestJson<{ item: SupportItem }>('/adviser/support-items', {
      method: 'POST',
      body: JSON.stringify(item),
    }),

  adviserUpdateSupportItem: (id: string, item: SupportItemInput) =>
    requestJson<{ item: SupportItem }>(`/adviser/support-items/${encodeURIComponent(id)}`, {
      method: 'PUT',
      body: JSON.stringify(item),
    }),

  adviserDeleteSupportItem: (id: string) =>
    requestJson<{ deleted: boolean }>(`/adviser/support-items/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),

  getCurrentBrief: () => requestJson<{ brief: BriefItem | null }>('/briefs/current'),

  updateBrief: (briefId: string, draftText: string) =>
    requestJson<{ safety_triggered: boolean; brief?: BriefItem }>(
      `/briefs/${encodeURIComponent(briefId)}`,
      {
        method: 'PUT',
        body: JSON.stringify({ draft_text: draftText }),
      },
    ),

  approveBrief: (briefId: string) =>
    requestJson<{ safety_triggered: boolean; brief?: BriefItem }>(
      `/briefs/${encodeURIComponent(briefId)}/approve`,
      { method: 'POST' },
    ),

  withholdBrief: (briefId: string) =>
    requestJson<{ brief: BriefItem }>(`/briefs/${encodeURIComponent(briefId)}/withhold`, {
      method: 'POST',
    }),

  withdrawWaitlist: (reason?: string) =>
    requestJson<{ withdrawn: boolean }>('/waitlist/withdraw', {
      method: 'POST',
      body: JSON.stringify({ reason: reason || null }),
    }),

  // Authenticated Wellbeing Adviser endpoints (/api/adviser/*)
  adviserQueue: (category?: string, scope: 'all' | 'mine' = 'all') => {
    const params = new URLSearchParams();
    if (category) params.set('category', category);
    if (scope === 'mine') params.set('scope', 'mine');
    const qs = params.toString();
    return requestJson<AdviserQueueResponse>(`/adviser/queue${qs ? `?${qs}` : ''}`);
  },

  adviserWorkloads: () => requestJson<AdviserWorkloadsResponse>('/adviser/workloads'),

  adviserUpdateCalendar: (
    adviserRef: string,
    payload: {
      is_available_for_assignment?: boolean;
      max_concurrent_tasks?: number;
      available_blocks?: Array<{ day_of_week: number; block_code: BlockCode; available: boolean }>;
    },
  ) =>
    requestJson<AdviserWorkloadsResponse>(
      `/adviser/calendars/${encodeURIComponent(adviserRef)}`,
      {
        method: 'PUT',
        body: JSON.stringify(payload),
      },
    ),

  adviserAutoAssign: (strategy: 'least_loaded' | 'round_robin') =>
    requestJson<{
      strategy: string;
      assigned_count: number;
      assignments: Array<{ task_id: string; assigned_adviser_ref: string; priority: string }>;
    }>('/adviser/tasks/auto-assign', {
      method: 'POST',
      body: JSON.stringify({ strategy }),
    }),

  adviserReassignTask: (taskId: string, toAdviserRef: string, reason?: string) =>
    requestJson<{
      task_id: string;
      from_adviser_ref: string | null;
      to_adviser_ref: string;
      priority: string;
      sla_due_at: string | null;
      task: AdviserTask;
    }>(`/adviser/tasks/${encodeURIComponent(taskId)}/reassign`, {
      method: 'POST',
      body: JSON.stringify({ to_adviser_ref: toAdviserRef, ...(reason ? { reason } : {}) }),
    }),

  adviserRefreshPriorities: (category?: string) =>
    requestJson<AdviserRefreshPrioritiesResponse>(
      `/adviser/priorities/refresh${category ? `?category=${encodeURIComponent(category)}` : ''}`,
      {
        method: 'POST',
      },
    ),

  adviserRequestDetail: (requestId: string) =>
    requestJson<AdviserRequestDetail>(`/adviser/requests/${encodeURIComponent(requestId)}`),

  adviserApproveWaitlist: (
    requestId: string,
    opts?: { priority?: 'standard' | 'high'; internalNotes?: string },
  ) =>
    requestJson<{
      approved: boolean;
      request_id: string;
      waitlist_status: string;
      adviser_priority: string;
    }>(`/adviser/requests/${encodeURIComponent(requestId)}/approve-waitlist`, {
      method: 'POST',
      body: JSON.stringify({
        priority: opts?.priority,
        internal_notes: opts?.internalNotes,
      }),
    }),

  adviserSetPriority: (requestId: string, priority: 'standard' | 'high', internalNotes?: string) =>
    requestJson<{
      request_id: string;
      adviser_priority: string;
      waitlist_status: string;
    }>(`/adviser/requests/${encodeURIComponent(requestId)}/priority`, {
      method: 'POST',
      body: JSON.stringify({
        priority,
        internal_notes: internalNotes,
      }),
    }),

  adviserOfferResource: (requestId: string, supportItemId: string) =>
    requestJson<{ offered: boolean; notification_id: string }>(
      `/adviser/requests/${encodeURIComponent(requestId)}/offer-resource`,
      {
        method: 'POST',
        body: JSON.stringify({ support_item_id: supportItemId }),
      },
    ),

  adviserRequestClarification: (
    requestId: string,
    clarificationNote: string,
    internalNotes?: string,
  ) =>
    requestJson<{ request_id: string; status: string }>(
      `/adviser/requests/${encodeURIComponent(requestId)}/request-clarification`,
      {
        method: 'POST',
        body: JSON.stringify({
          clarification_note: clarificationNote,
          internal_notes: internalNotes,
        }),
      },
    ),

  adviserUpdateTask: (
    taskId: string,
    patch: {
      status?: AdviserTaskStatus;
      priority?: AdviserTaskPriority;
      internal_notes?: string;
      department_action?: 'reassign' | 'resolved';
      target_department?: string;
    },
  ) =>
    requestJson<{ task: AdviserTask }>(`/adviser/tasks/${encodeURIComponent(taskId)}/update`, {
      method: 'POST',
      body: JSON.stringify(patch),
    }),

  // Demo console endpoints
  demoState: () => requestJson<DemoStateResponse>('/demo/state', { isDemo: true }),

  demoAdvanceClock: (preset: '+1h' | '+1d' | '+7d') =>
    requestJson<{ now_utc: string; now_ist: string; tick: Record<string, number> }>(
      '/demo/clock/advance',
      {
        method: 'POST',
        isDemo: true,
        body: JSON.stringify({ preset }),
      },
    ),

  demoTick: () =>
    requestJson<{ tick: Record<string, number> }>('/demo/tick', {
      method: 'POST',
      isDemo: true,
    }),

  demoReleaseSlot: () =>
    requestJson<Record<string, unknown>>('/demo/slot/release', {
      method: 'POST',
      isDemo: true,
      body: JSON.stringify({}),
    }),

  demoSetPriority: (studentRef: string, priority: 'standard' | 'high') =>
    requestJson<{ student_ref: string; adviser_priority: string }>('/demo/adviser/set-priority', {
      method: 'POST',
      isDemo: true,
      body: JSON.stringify({ student_ref: studentRef, priority }),
    }),

  demoDeclineShare: (shareId: string, declineReason: string) =>
    requestJson<{ share: RequestShare }>('/demo/adviser/decline-share', {
      method: 'POST',
      isDemo: true,
      body: JSON.stringify({ share_id: shareId, decline_reason: declineReason }),
    }),

  demoAdviserQueue: (category?: string) =>
    requestJson<AdviserQueueResponse>(
      `/demo/adviser/queue${category ? `?category=${encodeURIComponent(category)}` : ''}`,
      { isDemo: true },
    ),

  demoAdviserRequestDetail: (requestId: string) =>
    requestJson<AdviserRequestDetail>(`/demo/adviser/requests/${encodeURIComponent(requestId)}`, {
      isDemo: true,
    }),

  demoAdviserApproveWaitlist: (
    requestId: string,
    opts?: { priority?: 'standard' | 'high'; internalNotes?: string },
  ) =>
    requestJson<{
      approved: boolean;
      request_id: string;
      waitlist_status: string;
      adviser_priority: string;
    }>('/demo/adviser/approve-waitlist', {
      method: 'POST',
      isDemo: true,
      body: JSON.stringify({
        request_id: requestId,
        priority: opts?.priority,
        internal_notes: opts?.internalNotes,
      }),
    }),

  demoAdviserRequestClarification: (
    requestId: string,
    clarificationNote: string,
    internalNotes?: string,
  ) =>
    requestJson<{ request_id: string; status: string }>('/demo/adviser/request-clarification', {
      method: 'POST',
      isDemo: true,
      body: JSON.stringify({
        request_id: requestId,
        clarification_note: clarificationNote,
        internal_notes: internalNotes,
      }),
    }),

  demoAdviserTaskUpdate: (
    taskId: string,
    patch: {
      status?: AdviserTaskStatus;
      priority?: AdviserTaskPriority;
      internal_notes?: string;
      department_action?: 'reassign' | 'resolved';
      target_department?: string;
    },
  ) =>
    requestJson<{ task: AdviserTask }>('/demo/adviser/task-update', {
      method: 'POST',
      isDemo: true,
      body: JSON.stringify({ task_id: taskId, ...patch }),
    }),

  demoAdviserSeedSamples: () =>
    requestJson<AdviserQueueResponse>('/demo/adviser/seed-samples', {
      method: 'POST',
      isDemo: true,
    }),

  demoConfig: (cfg: {
    sn_mode?: 'mock' | 'live';
    groq_mode?: 'mock' | 'live';
    timer_profile?: 'demo' | 'standard';
  }) =>
    requestJson<{ sn_mode: string; groq_mode: string; timer_profile: string }>('/demo/config', {
      method: 'POST',
      isDemo: true,
      body: JSON.stringify(cfg),
    }),

  demoReset: () =>
    requestJson<{ reset: boolean }>('/demo/reset', {
      method: 'POST',
      isDemo: true,
    }),

  demoAudit: () =>
    requestJson<{ valid: boolean; count: number; entries: AuditLogEntry[] }>('/demo/audit', {
      isDemo: true,
    }),

  demoVerifyAudit: () =>
    requestJson<{ valid: boolean; verified_count: number }>('/demo/audit/verify', {
      isDemo: true,
    }),
};
