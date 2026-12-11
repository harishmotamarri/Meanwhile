import { addWorkingDays } from './clock';

export interface SnEvent {
  cursor: number;
  event_type:
    | 'worse_checkin'
    | 'declined_side_request'
    | 'slot_released'
    | 'waitlist_approved'
    | 'priority_updated'
    | 'clarification_requested';
  payload: Record<string, unknown>;
  occurred_at: string;
}

export type SnTaskCategory =
  'waitlist_review' | 'worse_checkin' | 'critical_alert' | 'dept_followup';
export type SnTaskPriority = 'critical_p1' | 'high' | 'standard';
export type SnTaskStatus = 'open' | 'in_progress' | 'awaiting_clarification' | 'resolved';

export interface SnTaskRecord extends Record<string, unknown> {
  task_id: string;
  trigger_key: string;
  kind: SnTaskCategory;
  category: SnTaskCategory;
  priority: SnTaskPriority;
  status: SnTaskStatus;
  student_ref: string;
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
}

export class SnAdapter {
  public mode: 'mock' | 'live';
  public instanceUrl: string;
  public username: string;
  public password: string;
  public cursor = 0;
  public errorCount = 0;
  public backoffSeconds = 0;
  public lastStatus = 'ok';
  public records: Record<string, Record<string, unknown>> = {};
  public tasks: SnTaskRecord[] = [];
  public outboundBriefs: Array<Record<string, unknown>> = [];
  private eventQueue: SnEvent[] = [];
  private seq = 0;

  constructor(opts: { mode?: string; instanceUrl?: string; username?: string; password?: string }) {
    this.mode = opts.mode === 'live' ? 'live' : 'mock';
    this.instanceUrl = (opts.instanceUrl ?? '').replace(/\/+$/, '');
    this.username = opts.username ?? '';
    this.password = opts.password ?? '';
  }

  private nextId(prefix: string): string {
    this.seq += 1;
    return `${prefix}-${String(this.seq).padStart(4, '0')}`;
  }

  async createRequestRecord(params: {
    studentRef: string;
    recipientCode: string;
    approvedText: string;
    now: Date;
    waitlistStatus?: string;
    priority?: string;
    consentSummary?: string;
    lastCheckinMood?: string;
  }): Promise<{ sys_id: string; number: string }> {
    if (params.recipientCode === 'other') {
      throw new Error('other_category_never_sent_to_servicenow');
    }
    const snState =
      params.recipientCode === 'wellbeing' && params.waitlistStatus === 'awaiting_approval'
        ? 'awaiting_waitlist_approval'
        : 'new';

    if (this.mode === 'live' && this.instanceUrl && this.username && this.password) {
      const auth = Buffer.from(`${this.username}:${this.password}`).toString('base64');
      const resp = await fetch(`${this.instanceUrl}/api/now/table/u_mw_request`, {
        method: 'POST',
        headers: {
          Authorization: `Basic ${auth}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          u_student_ref: params.studentRef,
          u_recipient: params.recipientCode,
          u_approved_summary: params.approvedText,
          u_state: snState,
          u_waitlist_status: params.waitlistStatus ?? 'not_joined',
          u_priority: params.priority ?? 'standard',
          u_consent_summary: params.consentSummary ?? '',
          u_last_checkin_mood: params.lastCheckinMood ?? 'none',
        }),
      });
      if (!resp.ok) throw new Error(`ServiceNow HTTP ${resp.status}`);
      const json = (await resp.json()) as { result?: { sys_id?: string; number?: string } };
      return { sys_id: json.result?.sys_id ?? '', number: json.result?.number ?? '' };
    }

    const sys_id = this.nextId('sn-req');
    const number = `MWREQ${String(this.seq).padStart(5, '0')}`;
    this.records[sys_id] = {
      sys_id,
      number,
      student_ref: params.studentRef,
      recipient_code: params.recipientCode,
      approved_text: params.approvedText,
      state: snState,
      waitlist_status: params.waitlistStatus ?? 'not_joined',
      priority: params.priority ?? 'standard',
      consent_summary: params.consentSummary ?? '',
      last_checkin_mood: params.lastCheckinMood ?? 'none',
      internal_adviser_note: '',
      clarification_note: null,
      created_at: params.now.toISOString(),
    };
    return { sys_id, number };
  }

  async updateRequestRecord(
    sysId: string | null | undefined,
    patch: {
      state?: string;
      waitlistStatus?: string;
      priority?: string;
      clarificationNote?: string | null;
      internalAdviserNote?: string;
      approvedSummary?: string;
    },
  ): Promise<void> {
    if (!sysId) return;
    if (this.mode === 'live' && this.instanceUrl && this.username && this.password) {
      const auth = Buffer.from(`${this.username}:${this.password}`).toString('base64');
      const body: Record<string, unknown> = {};
      if (patch.state !== undefined) body.u_state = patch.state;
      if (patch.waitlistStatus !== undefined) body.u_waitlist_status = patch.waitlistStatus;
      if (patch.priority !== undefined) body.u_priority = patch.priority;
      if (patch.clarificationNote !== undefined)
        body.u_clarification_note = patch.clarificationNote;
      if (patch.internalAdviserNote !== undefined) {
        body.u_internal_adviser_note = patch.internalAdviserNote;
      }
      if (patch.approvedSummary !== undefined) body.u_approved_summary = patch.approvedSummary;
      await fetch(`${this.instanceUrl}/api/now/table/u_mw_request/${encodeURIComponent(sysId)}`, {
        method: 'PATCH',
        headers: {
          Authorization: `Basic ${auth}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(body),
      });
      return;
    }

    const rec = this.records[sysId];
    if (!rec) return;
    if (patch.state !== undefined) rec.state = patch.state;
    if (patch.waitlistStatus !== undefined) rec.waitlist_status = patch.waitlistStatus;
    if (patch.priority !== undefined) rec.priority = patch.priority;
    if (patch.clarificationNote !== undefined) rec.clarification_note = patch.clarificationNote;
    if (patch.internalAdviserNote !== undefined)
      rec.internal_adviser_note = patch.internalAdviserNote;
    if (patch.approvedSummary !== undefined) rec.approved_text = patch.approvedSummary;
  }

  async createTask(params: {
    triggerKey: string;
    category: SnTaskCategory;
    priority: SnTaskPriority;
    studentRef: string;
    userId?: string | null;
    requestId?: string | null;
    shareId?: string | null;
    snRecordNumber?: string | null;
    title: string;
    approvedContext: string;
    slaDueAt?: Date | null;
    now: Date;
    status?: SnTaskStatus;
  }): Promise<SnTaskRecord> {
    const existing = this.tasks.find((t) => t.trigger_key === params.triggerKey);
    if (existing) {
      return existing;
    }

    const taskId = this.nextId(params.category === 'worse_checkin' ? 'sn-sla' : 'sn-task');
    const task: SnTaskRecord = {
      task_id: taskId,
      trigger_key: params.triggerKey,
      kind: params.category,
      category: params.category,
      priority: params.priority,
      status: params.status ?? 'open',
      student_ref: params.studentRef,
      user_id: params.userId ?? null,
      request_id: params.requestId ?? null,
      share_id: params.shareId ?? null,
      sn_record_number: params.snRecordNumber ?? null,
      title: params.title.slice(0, 160),
      approved_context: params.approvedContext.slice(0, 600),
      internal_notes: '',
      assigned_adviser_ref: null,
      sla_due_at: params.slaDueAt ? params.slaDueAt.toISOString() : null,
      acknowledged_at: null,
      resolved_at: null,
      created_at: params.now.toISOString(),
      updated_at: params.now.toISOString(),
    };

    if (this.mode === 'live' && this.instanceUrl && this.username && this.password) {
      const auth = Buffer.from(`${this.username}:${this.password}`).toString('base64');
      await fetch(`${this.instanceUrl}/api/now/table/u_mw_task`, {
        method: 'POST',
        headers: {
          Authorization: `Basic ${auth}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          u_task_id: task.task_id,
          u_trigger_key: task.trigger_key,
          u_category: task.category,
          u_priority: task.priority,
          u_status: task.status,
          u_student_ref: task.student_ref,
          u_share_id: task.share_id ?? '',
          u_title: task.title,
          u_approved_context: task.approved_context,
          u_sla_due_at: task.sla_due_at ?? '',
        }),
      });
    }

    this.tasks.push(task);
    return task;
  }

  updateTask(
    taskId: string,
    patch: {
      status?: SnTaskStatus;
      priority?: SnTaskPriority;
      internalNotes?: string;
      assignedAdviserRef?: string | null;
      approvedContext?: string;
      now: Date;
    },
  ): SnTaskRecord | null {
    const task = this.tasks.find((t) => t.task_id === taskId);
    if (!task) return null;
    if (patch.status !== undefined) {
      task.status = patch.status;
      if (patch.status === 'in_progress' && !task.acknowledged_at) {
        task.acknowledged_at = patch.now.toISOString();
      }
      if (patch.status === 'resolved') {
        task.resolved_at = patch.now.toISOString();
      }
    }
    if (patch.priority !== undefined) task.priority = patch.priority;
    if (patch.internalNotes !== undefined) task.internal_notes = patch.internalNotes.slice(0, 1000);
    if (patch.assignedAdviserRef !== undefined)
      task.assigned_adviser_ref = patch.assignedAdviserRef;
    if (patch.approvedContext !== undefined)
      task.approved_context = patch.approvedContext.slice(0, 600);
    task.updated_at = patch.now.toISOString();
    return task;
  }

  async createWorseCheckinSlaTask(params: {
    studentRef: string;
    userId?: string;
    checkinId?: string;
    now: Date;
  }): Promise<Record<string, unknown>> {
    const dueAt = addWorkingDays(params.now, 1);
    return this.createTask({
      triggerKey: `worse_checkin:${params.checkinId ?? params.now.toISOString()}`,
      category: 'worse_checkin',
      priority: 'high',
      studentRef: params.studentRef,
      userId: params.userId ?? null,
      title: `Worse check-in follow-up (1-day SLA): ${params.studentRef}`,
      approvedContext:
        'Student reported feeling worse in weekly check-in. Priority follow-up requested within 1 working day.',
      slaDueAt: dueAt,
      now: params.now,
    });
  }

  async deliverApprovedBrief(params: {
    studentRef: string;
    slotId: string;
    approvedText: string;
    now: Date;
  }): Promise<Record<string, unknown>> {
    const rec = {
      brief_id: this.nextId('sn-brief'),
      student_ref: params.studentRef,
      slot_id: params.slotId,
      approved_text: params.approvedText,
      delivered_at: params.now.toISOString(),
    };
    this.outboundBriefs.push(rec);
    return rec;
  }

  enqueueMockEvent(
    eventType: SnEvent['event_type'],
    payload: Record<string, unknown>,
    now: Date,
  ): SnEvent {
    if (eventType === 'declined_side_request' && !String(payload.decline_reason ?? '').trim()) {
      throw new Error('decline_reason_mandatory');
    }
    const evt: SnEvent = {
      cursor: this.eventQueue.length + 1,
      event_type: eventType,
      payload,
      occurred_at: now.toISOString(),
    };
    this.eventQueue.push(evt);
    return evt;
  }

  async pollEvents(): Promise<SnEvent[]> {
    if (this.mode === 'live' && this.instanceUrl && this.username && this.password) {
      try {
        const auth = Buffer.from(`${this.username}:${this.password}`).toString('base64');
        const resp = await fetch(
          `${this.instanceUrl}/api/now/table/u_mw_event?sysparm_query=u_seq>${this.cursor}&sysparm_limit=50`,
          { headers: { Authorization: `Basic ${auth}` } },
        );
        if (!resp.ok) throw new Error(`ServiceNow poll ${resp.status}`);
        this.errorCount = 0;
        this.backoffSeconds = 0;
        this.lastStatus = 'ok';
      } catch {
        this.errorCount += 1;
        this.backoffSeconds = Math.min(300, 10 * 2 ** (this.errorCount - 1));
        this.lastStatus = 'backoff';
        return [];
      }
    }

    const unseen = this.eventQueue.filter((e) => e.cursor > this.cursor);
    if (unseen.length > 0) {
      this.cursor = unseen[unseen.length - 1].cursor;
    }
    this.lastStatus = 'ok';
    return unseen;
  }

  reset(): void {
    this.cursor = 0;
    this.errorCount = 0;
    this.backoffSeconds = 0;
    this.lastStatus = 'ok';
    this.records = {};
    this.tasks = [];
    this.outboundBriefs = [];
    this.eventQueue = [];
    this.seq = 0;
  }
}
