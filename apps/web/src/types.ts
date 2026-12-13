import type { BlockCode } from './lib/availability';

export interface StudentUser {
  id: string;
  student_ref: string;
  display_name: string;
  email: string;
  role?: string;
  is_minor: boolean;
  mock_auth?: boolean;
}

export interface IntelligenceResult {
  sentiment: {
    label: 'positive' | 'mixed' | 'neutral' | 'negative';
    evidence: string[];
  };
  emotions: Array<{ label: string; evidence: string[] }>;
  crisis: { phraseMatched: boolean; method: 'fixed_phrase_check' };
  keywords: Array<{ category: string; terms: string[] }>;
  behaviorTrend: {
    label: 'insufficient_history' | 'steady' | 'improving' | 'more_difficult' | 'mixed';
    checkinsAnalyzed: number;
  };
  supportStatus: {
    category: 'not_assessed' | 'checkin_recorded' | 'adviser_follow_up' | 'urgent_support';
    basis: 'no_explicit_signal' | 'student_checkin' | 'fixed_phrase_check';
  };
  riskAssessment: {
    level: 'low' | 'medium' | 'high' | 'critical';
    priority: AdviserTaskPriority;
    basis: string[];
    method: 'local_rules';
  };
  priorityScore?: number;
  analysisProvider: 'groq' | 'local_demo' | 'local_fallback' | 'local_safety';
  analysisWarning: string | null;
  explanation: string;
}

export interface FollowUpQuestion {
  id: string;
  question: string;
  type: 'single_choice' | 'short_text';
  options: string[];
  required: boolean;
}

export interface ClarificationAnswer {
  question_id: string;
  question: string;
  answer: string | null;
  skipped: boolean;
}

export interface PathwayRecommendation {
  recommended_pathway: 'ai_support' | 'human_adviser';
  ai_eligible: boolean;
  threshold_used: number;
  basis: string;
}

export interface AiSupportMessage {
  id: string;
  role: 'student' | 'assistant';
  content: string;
  created_at: string;
  used_fallback?: boolean;
}

export interface AiSupportConversation {
  conversation_id: string;
  request_id: string;
  selected_pathway: string;
  threshold_used: number;
  status: 'active' | 'completed' | 'escalated_human' | 'escalated_safety';
  human_escalated: boolean;
  messages: AiSupportMessage[];
  created_at: string;
  updated_at: string;
}

export interface AdviserAiSupportConfigResponse {
  threshold: number;
  min_threshold: number;
  max_threshold: number;
  updated_at: string | null;
  updated_by: string | null;
  history: Array<{
    previous_threshold: number;
    new_threshold: number;
    updated_by: string;
    updated_at: string;
  }>;
  overview: {
    students_using_ai: number;
    active_conversations: number;
    completed_conversations: number;
    human_escalations: number;
    sessions_requiring_followup: number;
  };
  sessions: Array<{
    conversation_id: string;
    request_id: string;
    student_ref: string;
    display_name: string;
    status: string;
    human_escalated: boolean;
    message_count: number;
    threshold_used: number;
    wellbeing_consented: boolean;
    updated_at: string;
  }>;
}

export interface ClarificationSessionResponse {
  safety_triggered: boolean;
  session_id?: string;
  initial_text?: string;
  needs_follow_up?: boolean;
  reason?: string;
  questions?: FollowUpQuestion[];
  answers?: ClarificationAnswer[];
  completion_status?: 'awaiting_clarification' | 'ready_for_intake' | 'completed' | 'safety_triggered';
  used_fallback?: boolean;
  max_questions?: number;
  request_id?: string;
  intelligence?: IntelligenceResult;
}

export interface RequestShare {
  id: string;
  request_id: string;
  recipient_code: 'wellbeing' | 'academic' | 'finance' | 'accommodation' | 'other';
  category: string;
  draft_text: string;
  approved_text: string | null;
  status: string;
  send_to_servicenow: boolean;
  sn_number: string | null;
  decline_reason: string | null;
  clarification_note: string | null;
  approved_at: string | null;
  escalated_at: string | null;
  sent_at?: string | null;
  last_dept_update_at?: string | null;
  department_followup_status?: string | null;
  department_followup_resolved_at?: string | null;
}

export interface WaitlistEntry {
  id: string;
  status: 'awaiting_approval' | 'waiting' | 'offered' | 'booked' | 'withdrawn';
  joined_at: string;
  worse_flag: boolean;
  adviser_priority: 'standard' | 'high';
  last_checkin_at: string | null;
  next_checkin_due_at: string | null;
}

export interface BookedSlot {
  id: string;
  counsellor_label: string;
  starts_at: string;
  ends_at: string;
}

export interface WaitlistMeResponse {
  entry: WaitlistEntry | null;
  booked_slot: BookedSlot | null;
  queue?: {
    position: number | null;
    waiting_count: number;
    open_slots_count: number;
    held_slots_count: number;
  };
  requests: Array<{
    id: string;
    status: string;
    safety_flagged: boolean;
    shares: RequestShare[];
    created_at: string;
    updated_at: string;
  }>;
}

export interface ActiveOffer {
  id: string;
  slot_id: string;
  counsellor_label: string;
  starts_at: string;
  ends_at: string;
  cascade_depth: number;
  offered_at: string;
  expires_at: string;
  seconds_remaining: number;
}

export interface NotificationItem {
  id: string;
  kind: string;
  title: string;
  body: string;
  read_at: string | null;
  created_at: string;
}

export interface SupportItem {
  id: string;
  category: string;
  title: string;
  description: string;
  contact_label: string;
  contact_value: string;
  is_urgent: boolean;
  is_placeholder: boolean;
}

export interface BriefItem {
  id: string;
  slot_id: string;
  counsellor_label: string;
  starts_at: string | null;
  draft_text: string;
  approved_text: string | null;
  status: 'draft' | 'approved' | 'withheld' | 'sent';
  approved_at: string | null;
  sent_at: string | null;
}

export interface AvailabilityResponse {
  timezone: string;
  blocks: Array<{ day_of_week: number; block_code: BlockCode; available: boolean }>;
  scheduling_note?: string | null;
}

export interface DemoStateResponse {
  now_utc: string;
  now_ist: string;
  offset_seconds: number;
  timer_profile: 'demo' | 'standard';
  sn_mode: 'mock' | 'live';
  groq_mode: 'mock' | 'live';
  counters: {
    waiting: number;
    offered: number;
    booked: number;
    slots_open: number;
    slots_held: number;
    sn_records: number;
    sn_tasks: number;
    audit_entries: number;
    audit_chain_valid: boolean;
  };
  pending_offers?: Array<{
    id: string;
    slot_id: string;
    student_ref: string;
    cascade_depth: number;
    expires_at: string;
  }>;
  sn_records?: Array<Record<string, unknown>>;
  sn_tasks?: Array<Record<string, unknown>>;
}

export interface AuditLogEntry {
  seq: number;
  occurred_at: string;
  actor_ref: string;
  action: string;
  entity_type: string;
  entity_id: string;
  metadata_json: Record<string, unknown>;
  prev_hash: string;
  row_hash: string;
}

export type AdviserTaskCategory =
  'waitlist_review' | 'worse_checkin' | 'critical_alert' | 'dept_followup';
export type AdviserTaskPriority = 'critical_p1' | 'high' | 'standard';
export type PriorityTier = 'critical' | 'urgent' | 'elevated' | 'standard';
export type RiskLevel = 'low' | 'medium' | 'high' | 'critical';
export type AdviserTaskStatus = 'open' | 'in_progress' | 'awaiting_clarification' | 'resolved';

export interface AdviserTask {
  task_id: string;
  trigger_key: string;
  kind: AdviserTaskCategory;
  category: AdviserTaskCategory;
  priority: AdviserTaskPriority;
  status: AdviserTaskStatus;
  student_ref: string;
  student_display_name?: string;
  student_is_minor?: boolean;
  user_id?: string | null;
  request_id?: string | null;
  share_id?: string | null;
  sn_record_number?: string | null;
  title: string;
  approved_context: string;
  internal_notes: string;
  assigned_adviser_ref: string | null;
  sla_due_at: string | null;
  acknowledged_at: string | null;
  resolved_at: string | null;
  created_at: string;
  updated_at: string;
  is_overdue: boolean;
  waitlist_status: string;
  last_checkin_mood: string | null;
  risk_level: RiskLevel | null;
  priority_tier?: PriorityTier;
  priority_signals?: string[];
  suggested_adviser_ref?: string | null;
  availability?: {
    timezone: string;
    blocks: Array<{ day_of_week: number; block_code: BlockCode; available: boolean }>;
    scheduling_note: string | null;
    matching_open_slots: Array<{
      id: string;
      counsellor_label: string;
      starts_at: string;
      ends_at: string;
      day_of_week: number;
      block_code: BlockCode;
      status: string;
    }>;
  } | null;
  assignment_history?: Array<{
    assigned_at: string;
    from_adviser_ref: string | null;
    to_adviser_ref: string;
    mode: string;
    actor_ref: string;
    reason: string | null;
  }>;
}

export interface AdviserQueueRequestItem {
  request_id: string;
  student_ref: string;
  display_name: string;
  is_minor: boolean;
  status: string;
  waitlist_status: string;
  priority: 'standard' | 'high';
  risk_level: RiskLevel;
  priority_tier?: PriorityTier;
  priority_signals?: string[];
  suggested_adviser_ref?: string | null;
  availability?: {
    timezone: string;
    blocks: Array<{ day_of_week: number; block_code: BlockCode; available: boolean }>;
    scheduling_note: string | null;
    matching_open_slots: Array<{
      id: string;
      counsellor_label: string;
      starts_at: string;
      ends_at: string;
      day_of_week: number;
      block_code: BlockCode;
      status: string;
    }>;
  } | null;
  last_checkin_mood: string | null;
  submitted_at: string;
  approved_summary: string;
  sn_number: string | null;
}

export interface AdviserQueueResponse {
  now_utc: string;
  counts: {
    all_open: number;
    critical_alerts: number;
    awaiting_waitlist: number;
    worse_checkins: number;
    dept_followups: number;
    overdue: number;
  };
  tasks: AdviserTask[];
  requests: AdviserQueueRequestItem[];
}

export interface AdviserWorkloadsResponse {
  advisers: Array<{
    adviser_ref: string;
    display_name: string;
    is_available_for_assignment: boolean;
    duty_team: boolean;
    max_concurrent_tasks: number;
    open_tasks: number;
    critical_open_tasks: number;
    high_open_tasks: number;
    resolved_tasks: number;
    at_capacity: boolean;
    available_blocks: Array<{ day_of_week: number; block_code: BlockCode; available: boolean }>;
  }>;
  unassigned_open_tasks: number;
}

export interface AdviserRefreshPrioritiesResponse extends AdviserQueueResponse {
  refreshed_at: string;
  evaluated_count: number;
}

export interface AdviserAvailabilityOverview {
  timezone: string;
  now_utc: string;
  students: Array<{
    student_ref: string;
    display_name: string;
    waitlist_status: string;
    priority_tier: PriorityTier;
    priority_signals: string[];
    request_id: string | null;
    scheduling_note: string | null;
    blocks: Array<{ day_of_week: number; block_code: BlockCode }>;
  }>;
  overlaps: Array<{
    day_of_week: number;
    block_code: BlockCode;
    count: number;
    student_refs: string[];
  }>;
  slots: Array<{
    id: string;
    counsellor_label: string;
    starts_at: string;
    ends_at: string;
    day_of_week: number;
    block_code: BlockCode;
    status: 'open' | 'held' | 'booked' | 'released';
    held_by_student_ref: string | null;
    booked_by_student_ref: string | null;
    matching_student_refs: string[];
  }>;
  offers: Array<{
    id: string;
    slot_id: string;
    counsellor_label: string;
    starts_at: string | null;
    student_ref: string;
    display_name: string;
    status: 'pending' | 'accepted' | 'declined' | 'expired';
    cascade_depth: number;
    offered_at: string;
    expires_at: string;
    responded_at: string | null;
  }>;
}

export interface AdviserRequestDetail {
  request_id: string;
  status: string;
  safety_flagged: boolean;
  submitted_at: string;
  risk_assessment: {
    level: RiskLevel;
    priority: AdviserTaskPriority;
    basis: string[];
  };
  priority_tier?: PriorityTier;
  priority_signals?: string[];
  suggested_adviser_ref?: string | null;
  availability?: {
    timezone: string;
    blocks: Array<{ day_of_week: number; block_code: BlockCode; available: boolean }>;
    scheduling_note: string | null;
    matching_open_slots: Array<{
      id: string;
      counsellor_label: string;
      starts_at: string;
      ends_at: string;
      day_of_week: number;
      block_code: BlockCode;
      status: string;
    }>;
  } | null;
  student: {
    student_ref: string;
    display_name: string;
    is_minor: boolean;
  };
  waitlist: {
    id: string;
    status: string;
    adviser_priority: 'standard' | 'high';
    worse_flag: boolean;
    last_checkin_mood: string | null;
    last_checkin_at: string | null;
    adviser_approved_at: string | null;
  } | null;
  consent_summary: {
    approved_recipients: string[];
    withheld_count: number;
  };
  smart_actions: {
    join_waitlist: {
      available: boolean;
      basis: 'approved_wellbeing_share' | null;
    };
    notify_adviser: {
      active: boolean;
      active_tasks: number;
      basis: 'open_adviser_tasks' | null;
    };
    offer_resources: {
      available: boolean;
      basis: 'support_directory';
    };
    prioritize_slot: {
      recommended: boolean;
      current_priority: 'standard' | 'high' | null;
      basis: 'worse_checkin' | 'risk_assessment' | null;
    };
  };
  approved_shares: Array<{
    id: string;
    recipient_code: string;
    category: string;
    approved_text: string | null;
    status: string;
    sn_number: string | null;
    decline_reason: string | null;
    clarification_note: string | null;
    approved_at: string | null;
    escalated_at: string | null;
  }>;
  clarification?: {
    initial_message: string;
    qa: ClarificationAnswer[];
    skipped_count: number;
    primary_need: string;
    side_needs: Array<{ recipient_code: string; category: string }>;
  } | null;
  tasks: AdviserTask[];
}
