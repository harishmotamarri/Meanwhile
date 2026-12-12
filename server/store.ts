import crypto from 'node:crypto';
import { AppendOnlyAuditChain } from './audit';
import { BlockCode, VirtualClock, addWorkingDays } from './clock';
import { URGENT_HELPLINES, UrgentHelpline, evaluateSafety } from './safety';
import { analyzeStudentText } from './intelligence';
import { SnAdapter, SnTaskPriority, SnTaskRecord, SnTaskStatus } from './snAdapter';
import { sanitizeDepartmentDraft, splitStudentRequest } from './splitter';

export interface UserRec {
  id: string;
  student_ref: string;
  display_name: string;
  email: string;
  role: string;
  is_minor: boolean;
}

export interface ShareRec {
  id: string;
  request_id: string;
  user_id: string;
  recipient_code: string;
  category: string;
  draft_text: string;
  approved_text: string | null;
  status: string;
  send_to_servicenow: boolean;
  sn_sys_id: string | null;
  sn_number: string | null;
  decline_reason: string | null;
  clarification_note: string | null;
  clarification_requested_at: Date | null;
  sla_due_at: Date | null;
  last_dept_update_at: Date | null;
  escalated_at: Date | null;
  approved_at: Date | null;
  sent_at: Date | null;
}

export interface RequestRec {
  id: string;
  user_id: string;
  raw_text: string;
  safety_flagged: boolean;
  status: string;
  share_ids: string[];
  created_at: Date;
  updated_at: Date;
}

export interface WaitlistEntryRec {
  id: string;
  user_id: string;
  joined_at: Date;
  status: 'awaiting_approval' | 'waiting' | 'offered' | 'booked' | 'withdrawn';
  worse_flag: boolean;
  worse_flagged_at: Date | null;
  adviser_priority: 'standard' | 'high';
  adviser_approved_at: Date | null;
  adviser_approved_by: string | null;
  last_checkin_mood: 'better' | 'same' | 'worse' | null;
  last_checkin_at: Date | null;
  next_checkin_due_at: Date | null;
  reminder_sent_at: Date | null;
  withdrawn_at: Date | null;
  withdrawal_reason: string | null;
}

export interface SlotRec {
  id: string;
  counsellor_label: string;
  starts_at: Date;
  ends_at: Date;
  day_of_week: number;
  block_code: BlockCode;
  status: 'open' | 'held' | 'booked' | 'released';
  held_by_user_id: string | null;
  booked_by_user_id: string | null;
  sn_slot_id: string;
}

export interface OfferRec {
  id: string;
  slot_id: string;
  user_id: string;
  waitlist_entry_id: string;
  cascade_depth: number;
  status: 'pending' | 'accepted' | 'declined' | 'expired';
  offered_at: Date;
  expires_at: Date;
  responded_at: Date | null;
}

export interface CheckinRec {
  id: string;
  user_id: string;
  mood: 'same' | 'better' | 'worse';
  note_text: string | null;
  safety_flagged: boolean;
  created_at: Date;
}

export interface BriefRec {
  id: string;
  user_id: string;
  slot_id: string;
  draft_text: string;
  approved_text: string | null;
  status: 'draft' | 'approved' | 'withheld' | 'sent';
  approved_at: Date | null;
  sent_at: Date | null;
  created_at: Date;
}

export interface NotificationRec {
  id: string;
  user_id: string;
  kind: string;
  title: string;
  body: string;
  read_at: Date | null;
  created_at: Date;
}

export interface SupportItemRec {
  id: string;
  category: string;
  title: string;
  description: string;
  contact_label: string;
  contact_value: string;
  is_urgent: boolean;
  is_placeholder: boolean;
  sort_order: number;
}

function tierOf(wl: WaitlistEntryRec): number {
  return wl.worse_flag || wl.adviser_priority === 'high' ? 1 : 2;
}

export class MeanwhileStore {
  public clock: VirtualClock;
  public sn: SnAdapter;
  public groqMode: string;
  public groqApiKey: string;
  public groqModel: string;
  public groqTimeoutMs: number;
  public audit = new AppendOnlyAuditChain();

  public users = new Map<string, UserRec>();
  public usersByRef = new Map<string, UserRec>();
  public requests = new Map<string, RequestRec>();
  public shares = new Map<string, ShareRec>();
  public waitlist = new Map<string, WaitlistEntryRec>();
  public availability = new Map<string, Map<string, boolean>>();
  public slots = new Map<string, SlotRec>();
  public offers = new Map<string, OfferRec>();
  public checkins: CheckinRec[] = [];
  public briefs = new Map<string, BriefRec>();
  public notifications: NotificationRec[] = [];
  public supportItems: SupportItemRec[] = [];

  constructor(opts: {
    clock: VirtualClock;
    snAdapter: SnAdapter;
    groqMode?: string;
    groqApiKey?: string;
    groqModel?: string;
    groqTimeoutMs?: number;
  }) {
    this.clock = opts.clock;
    this.sn = opts.snAdapter;
    this.groqMode = opts.groqMode ?? 'mock';
    this.groqApiKey = opts.groqApiKey ?? '';
    this.groqModel = opts.groqModel ?? 'llama-3.3-70b-versatile';
    this.groqTimeoutMs = opts.groqTimeoutMs ?? 8000;
    if (process.env.NODE_ENV === 'test') this.seed();
  }

  private availKey(dayOfWeek: number, blockCode: BlockCode): string {
    return `${dayOfWeek}:${blockCode}`;
  }

  seed(): void {
    const baseNow = new Date('2026-12-11T04:00:00Z');
    this.clock.reset(baseNow);
    this.sn.reset();
    this.audit.clearForDemoReset();

    this.users.clear();
    this.usersByRef.clear();
    this.requests.clear();
    this.shares.clear();
    this.waitlist.clear();
    this.availability.clear();
    this.slots.clear();
    this.offers.clear();
    this.checkins = [];
    this.briefs.clear();
    this.notifications = [];
    this.supportItems = [];

    const seededUsers: UserRec[] = [
      {
        id: '10000000-0000-0000-0000-000000000001',
        student_ref: 'STU-AISHA',
        display_name: 'Aisha Khan',
        email: 'aisha.khan@university.edu',
        role: 'student',
        is_minor: false,
      },
      {
        id: '10000000-0000-0000-0000-000000000002',
        student_ref: 'STU-ROHAN',
        display_name: 'Rohan Verma',
        email: 'rohan.verma@university.edu',
        role: 'student',
        is_minor: false,
      },
      {
        id: '10000000-0000-0000-0000-000000000003',
        student_ref: 'STU-MEERA',
        display_name: 'Meera Nair',
        email: 'meera.nair@university.edu',
        role: 'student',
        is_minor: false,
      },
      {
        id: '10000000-0000-0000-0000-000000000004',
        student_ref: 'STU-KABIR',
        display_name: 'Kabir Mehta',
        email: 'kabir.mehta@university.edu',
        role: 'student',
        is_minor: true,
      },
      {
        id: '10000000-0000-0000-0000-000000000005',
        student_ref: 'STU-PRIYA',
        display_name: 'Priya Iyer',
        email: 'priya.iyer@university.edu',
        role: 'student',
        is_minor: false,
      },
      {
        id: '10000000-0000-0000-0000-000000000006',
        student_ref: 'STU-DEV',
        display_name: 'Dev Kulkarni',
        email: 'dev.kulkarni@university.edu',
        role: 'student',
        is_minor: false,
      },
      {
        id: '10000000-0000-0000-0000-000000000007',
        student_ref: 'STU-ANANYA',
        display_name: 'Ananya Sen',
        email: 'ananya.sen@university.edu',
        role: 'student',
        is_minor: false,
      },
      {
        id: '10000000-0000-0000-0000-000000000008',
        student_ref: 'STU-ZOYA',
        display_name: 'Zoya Siddiqui',
        email: 'zoya.siddiqui@university.edu',
        role: 'student',
        is_minor: false,
      },
      {
        id: '10000000-0000-0000-0000-000000000099',
        student_ref: 'ADV-MEERA-S',
        display_name: 'Meera Sharma (Adviser)',
        email: 'adviser.wellbeing@university.edu',
        role: 'adviser',
        is_minor: false,
      },
    ];

    for (const u of seededUsers) {
      this.users.set(u.id, u);
      this.usersByRef.set(u.student_ref, u);
      const grid = new Map<string, boolean>();
      for (let d = 1; d <= 5; d += 1) {
        for (const b of ['morning', 'midday', 'afternoon'] as BlockCode[]) {
          grid.set(this.availKey(d, b), false);
        }
      }
      this.availability.set(u.id, grid);
    }

    for (const uid of [
      '10000000-0000-0000-0000-000000000001',
      '10000000-0000-0000-0000-000000000002',
      '10000000-0000-0000-0000-000000000003',
      '10000000-0000-0000-0000-000000000004',
      '10000000-0000-0000-0000-000000000005',
      '10000000-0000-0000-0000-000000000006',
      '10000000-0000-0000-0000-000000000007',
    ]) {
      const grid = this.availability.get(uid)!;
      grid.set(this.availKey(1, 'morning'), true);
      grid.set(this.availKey(2, 'midday'), true);
      grid.set(this.availKey(3, 'morning'), true);
    }

    const wlDefs: Array<[string, number, 'waiting' | 'booked', boolean, 'standard' | 'high']> = [
      ['10000000-0000-0000-0000-000000000002', -10, 'waiting', false, 'standard'],
      ['10000000-0000-0000-0000-000000000003', -9, 'waiting', false, 'high'],
      ['10000000-0000-0000-0000-000000000004', -8, 'waiting', false, 'standard'],
      ['10000000-0000-0000-0000-000000000005', -7, 'waiting', false, 'standard'],
      ['10000000-0000-0000-0000-000000000006', -6, 'waiting', false, 'standard'],
      ['10000000-0000-0000-0000-000000000007', -5, 'waiting', false, 'standard'],
      ['10000000-0000-0000-0000-000000000008', -4, 'booked', false, 'standard'],
    ];

    for (const [uid, dayOff, status, worseFlag, adviserPriority] of wlDefs) {
      const joined = new Date(baseNow.getTime() + dayOff * 86400 * 1000);
      this.waitlist.set(uid, {
        id: crypto.randomUUID(),
        user_id: uid,
        joined_at: joined,
        status,
        worse_flag: worseFlag,
        worse_flagged_at: null,
        adviser_priority: adviserPriority,
        adviser_approved_at: joined,
        adviser_approved_by: 'ADV-MEERA-S',
        last_checkin_mood: 'same',
        last_checkin_at: joined,
        next_checkin_due_at: new Date(joined.getTime() + 7 * 86400 * 1000),
        reminder_sent_at: null,
        withdrawn_at: null,
        withdrawal_reason: null,
      });
    }

    const slotSpecs: Array<
      [string, string, string, number, BlockCode, 'open' | 'booked', string | null, string]
    > = [
      [
        '30000000-0000-0000-0000-000000000001',
        'Counsellor A',
        '2026-12-14T04:00:00Z',
        1,
        'morning',
        'booked',
        '10000000-0000-0000-0000-000000000008',
        'SN-SLOT-001',
      ],
      [
        '30000000-0000-0000-0000-000000000002',
        'Counsellor B',
        '2026-12-14T07:30:00Z',
        1,
        'midday',
        'booked',
        '10000000-0000-0000-0000-000000000008',
        'SN-SLOT-002',
      ],
      [
        '30000000-0000-0000-0000-000000000003',
        'Counsellor A',
        '2026-12-15T04:30:00Z',
        2,
        'morning',
        'booked',
        '10000000-0000-0000-0000-000000000008',
        'SN-SLOT-003',
      ],
      [
        '30000000-0000-0000-0000-000000000004',
        'Counsellor C',
        '2026-12-15T10:00:00Z',
        2,
        'afternoon',
        'booked',
        '10000000-0000-0000-0000-000000000008',
        'SN-SLOT-004',
      ],
      [
        '30000000-0000-0000-0000-000000000005',
        'Counsellor B',
        '2026-12-16T04:00:00Z',
        3,
        'morning',
        'booked',
        '10000000-0000-0000-0000-000000000008',
        'SN-SLOT-005',
      ],
      [
        '30000000-0000-0000-0000-000000000006',
        'Counsellor A',
        '2026-12-16T07:00:00Z',
        3,
        'midday',
        'booked',
        '10000000-0000-0000-0000-000000000008',
        'SN-SLOT-006',
      ],
      [
        '30000000-0000-0000-0000-000000000007',
        'Counsellor C',
        '2026-12-17T04:30:00Z',
        4,
        'morning',
        'booked',
        '10000000-0000-0000-0000-000000000008',
        'SN-SLOT-007',
      ],
      [
        '30000000-0000-0000-0000-000000000008',
        'Counsellor B',
        '2026-12-17T10:30:00Z',
        4,
        'afternoon',
        'booked',
        '10000000-0000-0000-0000-000000000008',
        'SN-SLOT-008',
      ],
      [
        '30000000-0000-0000-0000-000000000009',
        'Counsellor A',
        '2026-12-18T04:00:00Z',
        5,
        'morning',
        'booked',
        '10000000-0000-0000-0000-000000000008',
        'SN-SLOT-009',
      ],
      [
        '30000000-0000-0000-0000-000000000010',
        'Counsellor C',
        '2026-12-18T07:30:00Z',
        5,
        'midday',
        'booked',
        '10000000-0000-0000-0000-000000000008',
        'SN-SLOT-010',
      ],
      [
        '30000000-0000-0000-0000-000000000011',
        'Counsellor B',
        '2026-12-21T04:30:00Z',
        1,
        'morning',
        'open',
        null,
        'SN-SLOT-011',
      ],
      [
        '30000000-0000-0000-0000-000000000012',
        'Counsellor A',
        '2026-12-22T07:00:00Z',
        2,
        'midday',
        'open',
        null,
        'SN-SLOT-012',
      ],
    ];

    for (const [id, label, startIso, dow, blk, status, bookedUid, snSlotId] of slotSpecs) {
      const starts = new Date(startIso);
      this.slots.set(id, {
        id,
        counsellor_label: label,
        starts_at: starts,
        ends_at: new Date(starts.getTime() + 50 * 60 * 1000),
        day_of_week: dow,
        block_code: blk,
        status,
        held_by_user_id: null,
        booked_by_user_id: bookedUid,
        sn_slot_id: snSlotId,
      });
    }

    const supportSpecs: Array<[string, string, string, string, string, string, boolean, number]> = [
      [
        '40000000-0000-0000-0000-000000000001',
        'wellbeing',
        'Campus Drop-in Listening Room',
        'Quiet 20-minute non-clinical listening sessions on weekdays without a referral.',
        'Student Union Block B, Room 102',
        '+91-80-2345-6101',
        false,
        1,
      ],
      [
        '40000000-0000-0000-0000-000000000002',
        'academic',
        'Academic Mitigating Circumstances Desk',
        'Request assignment extensions or exam adjustments with minimal paperwork.',
        'Academic Registry, Ground Floor',
        'academic.support@university.edu',
        false,
        2,
      ],
      [
        '40000000-0000-0000-0000-000000000003',
        'finance',
        'Student Hardship & Fee Deferral Office',
        'Confidential short-term bursaries and tuition instalment options.',
        'Student Finance Counter, Admin Wing',
        'finance.aid@university.edu',
        false,
        3,
      ],
      [
        '40000000-0000-0000-0000-000000000004',
        'accommodation',
        'Hostel & Housing Warden Desk',
        'Room changes, quiet-floor requests, and off-campus housing guidance.',
        'Residential Life Office, Block A',
        'housing.warden@university.edu',
        false,
        4,
      ],
      [
        '40000000-0000-0000-0000-000000000005',
        'peer',
        'Peer Listener Circle',
        'Trained senior student volunteers for evening study and settling-in chats.',
        'Tue & Thu 18:00–19:30 IST · Library Annex',
        'peer.circle@university.edu',
        false,
        5,
      ],
      [
        '40000000-0000-0000-0000-000000000006',
        'wellbeing',
        'Guided Breathing & Sleep Audio Library',
        'Offline-friendly 5-minute 4-7-8 grounding and wind-down exercises while you wait.',
        'Student Wellbeing Quiet Pod, Room B14',
        'wellness.library@university.edu',
        false,
        6,
      ],
      [
        '40000000-0000-0000-0000-000000000007',
        'other',
        'International & First-Gen Student Cell',
        'Help with documentation, local transit, and campus orientation.',
        'Student Hub Room 104',
        'student.hub@university.edu',
        false,
        7,
      ],
      [
        '40000000-0000-0000-0000-000000000008',
        'urgent',
        'Campus 24/7 Duty Security & Care Line',
        'Immediate on-campus safety escort and urgent after-hours care.',
        'Main Gate Desk (24/7)',
        '+91-80-2345-0112',
        true,
        8,
      ],
    ];
    for (const [
      id,
      category,
      title,
      description,
      contact_label,
      contact_value,
      is_urgent,
      sort_order,
    ] of supportSpecs) {
      this.supportItems.push({
        id,
        category,
        title,
        description,
        contact_label,
        contact_value,
        is_urgent,
        is_placeholder: false,
        sort_order,
      });
    }

    this.audit.append({
      occurredAt: this.clock.now(),
      actorRef: 'system:seed',
      action: 'demo.reset',
      entityType: 'system',
      entityId: 'seed-v1',
      metadata: { students: this.users.size, slots: this.slots.size },
    });
  }

  private addNotification(
    userId: string,
    kind: string,
    title: string,
    body: string,
  ): NotificationRec {
    const rec: NotificationRec = {
      id: crypto.randomUUID(),
      user_id: userId,
      kind,
      title,
      body,
      read_at: null,
      created_at: this.clock.now(),
    };
    this.notifications.push(rec);
    return rec;
  }

  private getStudentApprovedWellbeingContext(userId: string): string {
    const approvedWellbeing = Array.from(this.shares.values())
      .filter(
        (s) =>
          s.user_id === userId &&
          s.recipient_code === 'wellbeing' &&
          s.approved_text &&
          ['approved', 'sent'].includes(s.status),
      )
      .sort((a, b) => (b.approved_at?.getTime() ?? 0) - (a.approved_at?.getTime() ?? 0));
    if (approvedWellbeing.length > 0 && approvedWellbeing[0].approved_text) {
      return `Previously approved wellbeing context: ${approvedWellbeing[0].approved_text}`;
    }
    return 'No prior student-approved wellbeing text on file (raw unapproved draft withheld per privacy policy).';
  }

  private async triggerCriticalSafetyAlert(params: {
    userId: string;
    source: 'intake' | 'approval_edit' | 'checkin' | 'brief_edit';
    entityId: string;
    now: Date;
  }): Promise<SnTaskRecord> {
    const user = this.users.get(params.userId)!;
    const approvedContext = this.getStudentApprovedWellbeingContext(params.userId);
    const contextText = [
      `Urgent help screen displayed (${params.source}) at ${params.now.toISOString()}.`,
      'Immediate wellbeing outreach protocol active (112 / Tele-MANAS / KIRAN shown to student).',
      approvedContext,
    ].join(' ');
    const slaDue = new Date(params.now.getTime() + 15 * 60 * 1000);
    return this.sn.createTask({
      triggerKey: `critical_alert:${params.source}:${params.entityId}`,
      category: 'critical_alert',
      priority: 'critical_p1',
      studentRef: user.student_ref,
      userId: params.userId,
      requestId:
        params.source === 'intake' || params.source === 'approval_edit' ? params.entityId : null,
      title: `CRITICAL P1 Alert (${params.source}): ${user.student_ref}`,
      approvedContext: contextText,
      slaDueAt: slaDue,
      now: params.now,
    });
  }

  async createRequest(
    userId: string,
    rawText: string,
  ): Promise<
    | { safety_triggered: true; urgent_helplines: UrgentHelpline[]; request_id: string }
    | {
        safety_triggered: false;
        request_id: string;
        status: string;
        used_fallback: boolean;
        intelligence: ReturnType<typeof analyzeStudentText>;
        shares: Array<Record<string, unknown>>;
      }
  > {
    const now = this.clock.now();
    const safety = evaluateSafety(rawText);
    if (safety.triggered) {
      const reqId = crypto.randomUUID();
      this.requests.set(reqId, {
        id: reqId,
        user_id: userId,
        raw_text: rawText,
        safety_flagged: true,
        status: 'urgent_triggered',
        share_ids: [],
        created_at: now,
        updated_at: now,
      });
      await this.triggerCriticalSafetyAlert({
        userId,
        source: 'intake',
        entityId: reqId,
        now,
      });
      this.audit.append({
        occurredAt: now,
        actorRef: this.users.get(userId)!.student_ref,
        action: 'safety.triggered',
        entityType: 'request',
        entityId: reqId,
        metadata: { source: 'intake', p1_alert_created: true },
      });
      return { safety_triggered: true, urgent_helplines: URGENT_HELPLINES, request_id: reqId };
    }

    const intelligence = analyzeStudentText(
      rawText,
      this.checkins.filter((checkin) => checkin.user_id === userId),
    );
    const splitOut = await splitStudentRequest(rawText, {
      groqMode: this.groqMode,
      groqApiKey: this.groqApiKey,
      groqModel: this.groqModel,
      timeoutMs: this.groqTimeoutMs,
    });

    const reqId = crypto.randomUUID();
    const shareIds: string[] = [];
    const sharesPayload: Array<Record<string, unknown>> = [];
    for (const need of splitOut.needs) {
      const shareId = crypto.randomUUID();
      const status = need.recipient_code === 'other' ? 'signposted' : 'pending_approval';
      const share: ShareRec = {
        id: shareId,
        request_id: reqId,
        user_id: userId,
        recipient_code: need.recipient_code,
        category: need.category,
        draft_text: need.draft_text,
        approved_text: null,
        status,
        send_to_servicenow: need.send_to_servicenow,
        sn_sys_id: null,
        sn_number: null,
        decline_reason: null,
        clarification_note: null,
        clarification_requested_at: null,
        sla_due_at: null,
        last_dept_update_at: null,
        escalated_at: null,
        approved_at: null,
        sent_at: null,
      };
      this.shares.set(shareId, share);
      shareIds.push(shareId);
      sharesPayload.push(this.serializeShare(share));
    }

    this.requests.set(reqId, {
      id: reqId,
      user_id: userId,
      raw_text: rawText,
      safety_flagged: false,
      status: 'pending_consent',
      share_ids: shareIds,
      created_at: now,
      updated_at: now,
    });
    this.audit.append({
      occurredAt: now,
      actorRef: this.users.get(userId)!.student_ref,
      action: 'request.created',
      entityType: 'request',
      entityId: reqId,
      metadata: { share_count: shareIds.length, used_fallback: splitOut.used_fallback },
    });

    return {
      safety_triggered: false,
      request_id: reqId,
      status: 'pending_consent',
      used_fallback: splitOut.used_fallback,
      intelligence,
      shares: sharesPayload,
    };
  }

  async applyApproval(
    userId: string,
    requestId: string,
    decisions: Array<{
      share_id: string;
      decision: 'approve' | 'withhold';
      edited_text?: string | null;
    }>,
  ): Promise<Record<string, unknown>> {
    const now = this.clock.now();
    const req = this.requests.get(requestId);
    if (!req || req.user_id !== userId) {
      throw new Error('request_not_found');
    }

    for (const dec of decisions) {
      if (dec.decision === 'approve' && dec.edited_text) {
        const safety = evaluateSafety(dec.edited_text);
        if (safety.triggered) {
          req.safety_flagged = true;
          req.status = 'urgent_triggered';
          await this.triggerCriticalSafetyAlert({
            userId,
            source: 'approval_edit',
            entityId: requestId,
            now,
          });
          this.audit.append({
            occurredAt: now,
            actorRef: this.users.get(userId)!.student_ref,
            action: 'safety.triggered',
            entityType: 'request',
            entityId: requestId,
            metadata: { source: 'approval_edit', p1_alert_created: true },
          });
          return {
            safety_triggered: true,
            urgent_helplines: URGENT_HELPLINES,
            request_id: requestId,
          };
        }
      }
    }

    const toSend: ShareRec[] = [];
    for (const dec of decisions) {
      const share = this.shares.get(dec.share_id);
      if (!share || share.request_id !== requestId || share.user_id !== userId) {
        throw new Error('share_not_found');
      }
      const isClarificationResubmit = share.status === 'clarification_requested';
      if (share.approved_at !== null && !isClarificationResubmit) {
        throw new Error('approved_text_immutable');
      }

      if (dec.decision === 'withhold') {
        share.status = 'withheld';
        share.clarification_note = null;
        this.audit.append({
          occurredAt: now,
          actorRef: this.users.get(userId)!.student_ref,
          action: 'share.withheld',
          entityType: 'request_share',
          entityId: share.id,
          metadata: { recipient_code: share.recipient_code },
        });
      } else {
        let approvedText = (dec.edited_text || share.draft_text).trim();
        if (['academic', 'finance', 'accommodation'].includes(share.recipient_code)) {
          approvedText = sanitizeDepartmentDraft(share.recipient_code, approvedText);
        }
        share.approved_text = approvedText.slice(0, 500);
        share.approved_at = now;
        share.status = 'approved';
        share.clarification_note = null;
        if (['academic', 'finance', 'accommodation'].includes(share.recipient_code)) {
          share.sla_due_at = addWorkingDays(now, 3);
          share.last_dept_update_at = now;
        }
        if (share.send_to_servicenow && share.recipient_code !== 'other') {
          toSend.push(share);
        }
        if (share.recipient_code === 'wellbeing') {
          const existingWl = this.waitlist.get(userId);
          if (!existingWl || existingWl.status === 'withdrawn') {
            this.waitlist.set(userId, {
              id: existingWl?.id ?? crypto.randomUUID(),
              user_id: userId,
              joined_at: now,
              status: 'awaiting_approval',
              worse_flag: false,
              worse_flagged_at: null,
              adviser_priority: 'standard',
              adviser_approved_at: null,
              adviser_approved_by: null,
              last_checkin_mood: existingWl?.last_checkin_mood ?? null,
              last_checkin_at: null,
              next_checkin_due_at: null,
              reminder_sent_at: null,
              withdrawn_at: null,
              withdrawal_reason: null,
            });
            this.addNotification(
              userId,
              'waitlist_awaiting_approval',
              'Shared for adviser review',
              'A wellbeing adviser is reviewing your approved request before adding you to the counselling waiting list.',
            );
          } else if (isClarificationResubmit) {
            this.addNotification(
              userId,
              'clarification_submitted',
              'Updated note sent to adviser',
              'Thank you for updating your wording. An adviser will review it shortly.',
            );
          }
        }
        this.audit.append({
          occurredAt: now,
          actorRef: this.users.get(userId)!.student_ref,
          action: isClarificationResubmit ? 'share.clarification_resubmitted' : 'share.approved',
          entityType: 'request_share',
          entityId: share.id,
          metadata: { recipient_code: share.recipient_code },
        });
      }
    }

    const reqShares = req.share_ids.map((id) => this.shares.get(id)!).filter(Boolean);
    const approvedLabels = reqShares
      .filter((s) => ['approved', 'sent'].includes(s.status))
      .map((s) => s.recipient_code);
    const withheldCount = reqShares.filter((s) => s.status === 'withheld').length;
    const consentSummary = `Approved: ${approvedLabels.join(', ') || 'none'}; Kept private: ${withheldCount}`;
    const wl = this.waitlist.get(userId);
    const studentRef = this.users.get(userId)!.student_ref;

    for (const share of toSend) {
      if (share.sn_sys_id) {
        await this.sn.updateRequestRecord(share.sn_sys_id, {
          state:
            share.recipient_code === 'wellbeing' && wl?.status === 'awaiting_approval'
              ? 'awaiting_waitlist_approval'
              : 'new',
          waitlistStatus: wl?.status ?? 'not_joined',
          priority: wl?.adviser_priority ?? 'standard',
          clarificationNote: null,
          approvedSummary: share.approved_text ?? '',
        });
        share.status = 'sent';
        share.sent_at = now;
      } else {
        const snRes = await this.sn.createRequestRecord({
          studentRef,
          recipientCode: share.recipient_code,
          approvedText: share.approved_text ?? '',
          now,
          waitlistStatus: wl?.status ?? 'not_joined',
          priority: wl?.adviser_priority ?? 'standard',
          consentSummary,
          lastCheckinMood: wl?.last_checkin_mood ?? 'none',
        });
        share.sn_sys_id = snRes.sys_id;
        share.sn_number = snRes.number;
        share.status = 'sent';
        share.sent_at = now;
      }

      if (share.recipient_code === 'wellbeing') {
        const triggerKey = `waitlist_review:${req.id}`;
        const existingTask = this.sn.tasks.find((t) => t.trigger_key === triggerKey);
        if (existingTask) {
          this.sn.updateTask(existingTask.task_id, {
            status: 'open',
            approvedContext: share.approved_text ?? '',
            now,
          });
        } else {
          await this.sn.createTask({
            triggerKey,
            category: 'waitlist_review',
            priority: wl?.adviser_priority === 'high' ? 'high' : 'standard',
            studentRef,
            userId,
            requestId: req.id,
            shareId: share.id,
            snRecordNumber: share.sn_number,
            title: `Waitlist review requested: ${studentRef}`,
            approvedContext: share.approved_text ?? '',
            slaDueAt: addWorkingDays(now, 1),
            now,
          });
        }
      }
    }

    const serializedShares = req.share_ids.map((id) => this.serializeShare(this.shares.get(id)!));
    if (req.share_ids.some((id) => ['approved', 'sent'].includes(this.shares.get(id)!.status))) {
      req.status = 'approved';
    }
    req.updated_at = now;
    return {
      safety_triggered: false,
      request_id: req.id,
      status: req.status,
      shares: serializedShares,
    };
  }

  deleteRequest(userId: string, requestId: string): boolean {
    const now = this.clock.now();
    const req = this.requests.get(requestId);
    if (!req || req.user_id !== userId) return false;
    for (const sid of req.share_ids) {
      const s = this.shares.get(sid);
      if (s && s.approved_at !== null) {
        throw new Error('cannot_delete_approved_request');
      }
    }
    for (const sid of req.share_ids) this.shares.delete(sid);
    this.requests.delete(requestId);
    this.audit.append({
      occurredAt: now,
      actorRef: this.users.get(userId)!.student_ref,
      action: 'request.deleted',
      entityType: 'request',
      entityId: requestId,
      metadata: {},
    });
    return true;
  }

  getAvailability(
    userId: string,
  ): Array<{ day_of_week: number; block_code: BlockCode; available: boolean }> {
    const grid = this.availability.get(userId)!;
    const out: Array<{ day_of_week: number; block_code: BlockCode; available: boolean }> = [];
    for (let d = 1; d <= 5; d += 1) {
      for (const b of ['morning', 'midday', 'afternoon'] as BlockCode[]) {
        out.push({
          day_of_week: d,
          block_code: b,
          available: Boolean(grid.get(this.availKey(d, b))),
        });
      }
    }
    return out;
  }

  updateAvailability(
    userId: string,
    blocks: Array<{ day_of_week: number; block_code: BlockCode; available: boolean }>,
  ): Array<{ day_of_week: number; block_code: BlockCode; available: boolean }> {
    const now = this.clock.now();
    const grid = this.availability.get(userId)!;
    for (const b of blocks) {
      grid.set(this.availKey(b.day_of_week, b.block_code), Boolean(b.available));
    }
    const selectedCount = Array.from(grid.values()).filter(Boolean).length;
    this.audit.append({
      occurredAt: now,
      actorRef: this.users.get(userId)!.student_ref,
      action: 'availability.updated',
      entityType: 'user',
      entityId: userId,
      metadata: { selected_count: selectedCount },
    });
    return this.getAvailability(userId);
  }

  async submitCheckin(
    userId: string,
    mood: 'same' | 'better' | 'worse',
    noteText?: string | null,
  ): Promise<Record<string, unknown>> {
    const now = this.clock.now();
    const safety = evaluateSafety(noteText);
    if (safety.triggered) {
      const chkId = crypto.randomUUID();
      this.checkins.push({
        id: chkId,
        user_id: userId,
        mood,
        note_text: noteText ?? null,
        safety_flagged: true,
        created_at: now,
      });
      await this.triggerCriticalSafetyAlert({
        userId,
        source: 'checkin',
        entityId: chkId,
        now,
      });
      this.audit.append({
        occurredAt: now,
        actorRef: this.users.get(userId)!.student_ref,
        action: 'safety.triggered',
        entityType: 'checkin',
        entityId: chkId,
        metadata: { source: 'checkin', p1_alert_created: true },
      });
      return { safety_triggered: true, urgent_helplines: URGENT_HELPLINES };
    }

    let wl = this.waitlist.get(userId);
    if (!wl) {
      wl = {
        id: crypto.randomUUID(),
        user_id: userId,
        joined_at: now,
        status: 'waiting',
        worse_flag: false,
        worse_flagged_at: null,
        adviser_priority: 'standard',
        adviser_approved_at: null,
        adviser_approved_by: null,
        last_checkin_mood: mood,
        last_checkin_at: null,
        next_checkin_due_at: null,
        reminder_sent_at: null,
        withdrawn_at: null,
        withdrawal_reason: null,
      };
      this.waitlist.set(userId, wl);
    }
    wl.last_checkin_at = now;
    wl.last_checkin_mood = mood;
    wl.next_checkin_due_at = new Date(now.getTime() + this.clock.checkinIntervalSeconds() * 1000);
    wl.reminder_sent_at = null;
    if (mood === 'worse') {
      wl.worse_flag = true;
      wl.worse_flagged_at = now;
    }

    const chk: CheckinRec = {
      id: crypto.randomUUID(),
      user_id: userId,
      mood,
      note_text: noteText ?? null,
      safety_flagged: false,
      created_at: now,
    };
    const intelligence = analyzeStudentText(
      noteText ?? '',
      [...this.checkins.filter((checkin) => checkin.user_id === userId), chk],
      mood,
    );
    this.checkins.push(chk);
    this.audit.append({
      occurredAt: now,
      actorRef: this.users.get(userId)!.student_ref,
      action: 'checkin.submitted',
      entityType: 'checkin',
      entityId: chk.id,
      metadata: { mood, tier: tierOf(wl) },
    });

    let slaTask: Record<string, unknown> | null = null;
    if (mood === 'worse') {
      slaTask = await this.sn.createWorseCheckinSlaTask({
        studentRef: this.users.get(userId)!.student_ref,
        userId,
        checkinId: chk.id,
        now,
      });
      this.addNotification(
        userId,
        'worse_checkin_logged',
        'We heard you — priority review requested',
        'Your check-in has been noted so an adviser can review within 1 working day.',
      );
    }

    return {
      safety_triggered: false,
      checkin_id: chk.id,
      mood,
      tier: tierOf(wl),
      sla_task: slaTask,
      intelligence,
    };
  }

  releaseSlotAndOffer(slotId?: string | null, cascadeDepth = 1): Record<string, unknown> {
    const now = this.clock.now();
    let slot: SlotRec | undefined;
    if (slotId) {
      slot = this.slots.get(slotId);
    } else {
      const sorted = Array.from(this.slots.values()).sort(
        (a, b) => a.starts_at.getTime() - b.starts_at.getTime(),
      );
      slot = sorted.find((s) => ['booked', 'open', 'released'].includes(s.status));
    }
    if (!slot) return { created: false, reason: 'no_slot_found' };

    if (slot.booked_by_user_id) {
      const prevWl = this.waitlist.get(slot.booked_by_user_id);
      if (prevWl && prevWl.status === 'booked') prevWl.status = 'waiting';
    }
    slot.booked_by_user_id = null;
    slot.held_by_user_id = null;
    slot.status = 'released';

    this.audit.append({
      occurredAt: now,
      actorRef: 'system:servicenow',
      action: 'slot.released',
      entityType: 'slot',
      entityId: slot.id,
      metadata: { day_of_week: slot.day_of_week, block_code: slot.block_code },
    });

    return this.createOffer(slot, now, cascadeDepth);
  }

  private createOffer(slot: SlotRec, now: Date, cascadeDepth: number): Record<string, unknown> {
    if (cascadeDepth > 3) {
      slot.status = 'open';
      slot.held_by_user_id = null;
      return { created: false, reason: 'cascade_exhausted' };
    }

    const alreadyOffered = new Set(
      Array.from(this.offers.values())
        .filter((o) => o.slot_id === slot.id)
        .map((o) => o.user_id),
    );
    const pendingUsers = new Set(
      Array.from(this.offers.values())
        .filter((o) => o.status === 'pending')
        .map((o) => o.user_id),
    );

    const eligible = Array.from(this.waitlist.values()).filter((wl) => {
      if (wl.status !== 'waiting') return false;
      if (alreadyOffered.has(wl.user_id) || pendingUsers.has(wl.user_id)) return false;
      const grid = this.availability.get(wl.user_id);
      return Boolean(grid?.get(this.availKey(slot.day_of_week, slot.block_code)));
    });

    if (eligible.length === 0) {
      slot.status = 'open';
      slot.held_by_user_id = null;
      return { created: false, reason: 'no_matching_student' };
    }

    eligible.sort((a, b) => {
      const td = tierOf(a) - tierOf(b);
      if (td !== 0) return td;
      return a.joined_at.getTime() - b.joined_at.getTime();
    });

    const chosen = eligible[0];
    const offerId = crypto.randomUUID();
    const expiresAt = new Date(now.getTime() + this.clock.offerTtlSeconds() * 1000);
    const offer: OfferRec = {
      id: offerId,
      slot_id: slot.id,
      user_id: chosen.user_id,
      waitlist_entry_id: chosen.id,
      cascade_depth: cascadeDepth,
      status: 'pending',
      offered_at: now,
      expires_at: expiresAt,
      responded_at: null,
    };
    this.offers.set(offerId, offer);
    slot.status = 'held';
    slot.held_by_user_id = chosen.user_id;
    chosen.status = 'offered';

    this.addNotification(
      chosen.user_id,
      'slot_offer',
      'An earlier session slot opened up',
      'You have a temporary hold on an open slot matching your availability.',
    );
    this.audit.append({
      occurredAt: now,
      actorRef: 'system:scheduler',
      action: 'offer.created',
      entityType: 'offer',
      entityId: offer.id,
      metadata: { slot_id: slot.id, cascade_depth: cascadeDepth, tier: tierOf(chosen) },
    });

    return {
      created: true,
      offer_id: offer.id,
      slot_id: slot.id,
      user_id: chosen.user_id,
      student_ref: this.users.get(chosen.user_id)!.student_ref,
      cascade_depth: cascadeDepth,
      expires_at: offer.expires_at.toISOString(),
    };
  }

  acceptOffer(userId: string, offerId: string): Record<string, unknown> {
    const now = this.clock.now();
    const offer = this.offers.get(offerId);
    if (!offer || offer.user_id !== userId) {
      throw new Error('offer_not_found');
    }
    if (offer.status !== 'pending' || offer.expires_at <= now) {
      if (offer.status === 'pending' && offer.expires_at <= now) {
        offer.status = 'expired';
        offer.responded_at = now;
      }
      return { ok: false, error: 'offer_expired' };
    }
    for (const other of this.offers.values()) {
      if (other.slot_id === offer.slot_id && other.status === 'accepted') {
        return { ok: false, error: 'offer_expired' };
      }
    }

    offer.status = 'accepted';
    offer.responded_at = now;
    const slot = this.slots.get(offer.slot_id)!;
    slot.status = 'booked';
    slot.held_by_user_id = null;
    slot.booked_by_user_id = userId;
    this.waitlist.get(userId)!.status = 'booked';

    if (slot.starts_at.getTime() - this.clock.briefLeadSeconds() * 1000 <= now.getTime()) {
      this.ensureBriefForSlot(userId, slot, now);
    }

    this.addNotification(
      userId,
      'slot_booked',
      'Session confirmed',
      `Your session with ${slot.counsellor_label} is confirmed.`,
    );
    this.audit.append({
      occurredAt: now,
      actorRef: this.users.get(userId)!.student_ref,
      action: 'offer.accepted',
      entityType: 'offer',
      entityId: offer.id,
      metadata: { slot_id: slot.id },
    });

    return { ok: true, offer_id: offer.id, slot_id: slot.id };
  }

  declineOrExpireOffer(
    offerId: string,
    action: 'declined' | 'expired',
    actorUserId?: string,
  ): Record<string, unknown> {
    const now = this.clock.now();
    const offer = this.offers.get(offerId);
    if (!offer || (actorUserId && offer.user_id !== actorUserId)) {
      throw new Error('offer_not_found');
    }
    if (offer.status !== 'pending') {
      return { ok: false, error: 'offer_not_pending' };
    }
    offer.status = action;
    offer.responded_at = now;
    const wl = this.waitlist.get(offer.user_id);
    if (wl && wl.status === 'offered') wl.status = 'waiting';

    this.audit.append({
      occurredAt: now,
      actorRef: actorUserId ? this.users.get(offer.user_id)!.student_ref : 'system:scheduler',
      action: `offer.${action}`,
      entityType: 'offer',
      entityId: offer.id,
      metadata: { slot_id: offer.slot_id, cascade_depth: offer.cascade_depth },
    });

    const slot = this.slots.get(offer.slot_id)!;
    const cascade = this.createOffer(slot, now, offer.cascade_depth + 1);
    return { ok: true, action, cascade };
  }

  ensureBriefForSlot(userId: string, slot: SlotRec, now: Date): BriefRec {
    for (const b of this.briefs.values()) {
      if (b.user_id === userId && b.slot_id === slot.id) return b;
    }
    const recent = this.checkins.filter((c) => c.user_id === userId);
    const latestMood = recent.length ? recent[recent.length - 1].mood : 'steady';
    const user = this.users.get(userId)!;
    const draft =
      `Pre-session note for ${user.display_name}: recent check-in felt '${latestMood}'. Ready for an initial listening conversation.`.slice(
        0,
        500,
      );
    const brief: BriefRec = {
      id: crypto.randomUUID(),
      user_id: userId,
      slot_id: slot.id,
      draft_text: draft,
      approved_text: null,
      status: 'draft',
      approved_at: null,
      sent_at: null,
      created_at: now,
    };
    this.briefs.set(brief.id, brief);
    this.addNotification(
      userId,
      'brief_ready',
      'Review your pre-session brief',
      'You can edit, approve, or withhold this note before it is shared with your counsellor.',
    );
    this.audit.append({
      occurredAt: now,
      actorRef: 'system:scheduler',
      action: 'brief.drafted',
      entityType: 'brief',
      entityId: brief.id,
      metadata: { slot_id: slot.id },
    });
    return brief;
  }

  async updateBrief(
    userId: string,
    briefId: string,
    draftText: string,
  ): Promise<Record<string, unknown>> {
    const now = this.clock.now();
    const safety = evaluateSafety(draftText);
    if (safety.triggered) {
      await this.triggerCriticalSafetyAlert({
        userId,
        source: 'brief_edit',
        entityId: briefId,
        now,
      });
      this.audit.append({
        occurredAt: now,
        actorRef: this.users.get(userId)!.student_ref,
        action: 'safety.triggered',
        entityType: 'brief',
        entityId: briefId,
        metadata: { source: 'brief_edit', p1_alert_created: true },
      });
      return { safety_triggered: true, urgent_helplines: URGENT_HELPLINES };
    }
    const brief = this.briefs.get(briefId);
    if (!brief || brief.user_id !== userId) throw new Error('brief_not_found');
    if (brief.approved_at !== null) throw new Error('approved_text_immutable');
    brief.draft_text = draftText.trim().slice(0, 500);
    return { safety_triggered: false, brief: this.serializeBrief(brief) };
  }

  async approveBrief(userId: string, briefId: string): Promise<Record<string, unknown>> {
    const now = this.clock.now();
    const brief = this.briefs.get(briefId);
    if (!brief || brief.user_id !== userId) throw new Error('brief_not_found');
    if (brief.approved_at !== null) throw new Error('approved_text_immutable');
    const safety = evaluateSafety(brief.draft_text);
    if (safety.triggered) return { safety_triggered: true, urgent_helplines: URGENT_HELPLINES };

    brief.approved_text = brief.draft_text;
    brief.approved_at = now;
    brief.status = 'approved';
    this.audit.append({
      occurredAt: now,
      actorRef: this.users.get(userId)!.student_ref,
      action: 'brief.approved',
      entityType: 'brief',
      entityId: brief.id,
      metadata: { slot_id: brief.slot_id },
    });

    await this.sn.deliverApprovedBrief({
      studentRef: this.users.get(userId)!.student_ref,
      slotId: brief.slot_id,
      approvedText: brief.approved_text,
      now,
    });
    brief.status = 'sent';
    brief.sent_at = now;
    return { safety_triggered: false, brief: this.serializeBrief(brief) };
  }

  withholdBrief(userId: string, briefId: string): Record<string, unknown> {
    const now = this.clock.now();
    const brief = this.briefs.get(briefId);
    if (!brief || brief.user_id !== userId) throw new Error('brief_not_found');
    if (brief.approved_at !== null) throw new Error('approved_text_immutable');
    brief.status = 'withheld';
    this.audit.append({
      occurredAt: now,
      actorRef: this.users.get(userId)!.student_ref,
      action: 'brief.withheld',
      entityType: 'brief',
      entityId: brief.id,
      metadata: { slot_id: brief.slot_id },
    });
    return this.serializeBrief(brief);
  }

  withdrawWaitlist(userId: string, reason?: string | null): Record<string, unknown> {
    const now = this.clock.now();
    const wl = this.waitlist.get(userId);
    if (wl) {
      wl.status = 'withdrawn';
      wl.withdrawn_at = now;
      wl.withdrawal_reason = reason ?? null;
    }
    for (const o of this.offers.values()) {
      if (o.user_id === userId && o.status === 'pending') {
        o.status = 'declined';
        o.responded_at = now;
        this.createOffer(this.slots.get(o.slot_id)!, now, o.cascade_depth + 1);
      }
    }
    this.audit.append({
      occurredAt: now,
      actorRef: this.users.get(userId)!.student_ref,
      action: 'waitlist.withdrawn',
      entityType: 'user',
      entityId: userId,
      metadata: { has_reason: Boolean(reason) },
    });
    return { withdrawn: true, withdrawn_at: now.toISOString() };
  }

  async handleDeclinedShare(
    shareId: string,
    declineReason: string,
  ): Promise<Record<string, unknown>> {
    if (!declineReason.trim()) throw new Error('decline_reason_mandatory');
    const now = this.clock.now();
    const share = this.shares.get(shareId);
    if (!share) throw new Error('share_not_found');
    share.status = 'declined';
    share.decline_reason = declineReason.trim().slice(0, 280);
    share.sla_due_at = addWorkingDays(now, 3);
    share.last_dept_update_at = now;
    const studentRef = this.users.get(share.user_id)?.student_ref ?? '';
    await this.sn.createTask({
      triggerKey: `dept_followup:${share.id}`,
      category: 'dept_followup',
      priority: 'high',
      studentRef,
      userId: share.user_id,
      requestId: share.request_id,
      shareId: share.id,
      snRecordNumber: share.sn_number,
      title: `Declined ${share.recipient_code} request: ${studentRef}`,
      approvedContext: `Approved office wording: ${share.approved_text ?? share.draft_text}. Office decline reason: ${share.decline_reason}`,
      slaDueAt: share.sla_due_at,
      now,
    });
    this.addNotification(
      share.user_id,
      'side_request_declined',
      `Update on your ${share.recipient_code} request`,
      `Reason noted: ${share.decline_reason}`,
    );
    this.audit.append({
      occurredAt: now,
      actorRef: 'system:servicenow',
      action: 'share.declined',
      entityType: 'request_share',
      entityId: share.id,
      metadata: { recipient_code: share.recipient_code },
    });
    return this.serializeShare(share);
  }

  async runSchedulerTick(): Promise<Record<string, number>> {
    const now = this.clock.now();
    const summary = {
      expired_offers: 0,
      checkin_due_notifs: 0,
      reminders_sent: 0,
      briefs_generated: 0,
      shares_escalated: 0,
      sn_events_processed: 0,
    };

    const expired = Array.from(this.offers.values()).filter(
      (o) => o.status === 'pending' && o.expires_at <= now,
    );
    for (const o of expired) {
      const res = this.declineOrExpireOffer(o.id, 'expired');
      if (res.ok) summary.expired_offers += 1;
    }

    for (const wl of this.waitlist.values()) {
      if (!['waiting', 'offered'].includes(wl.status)) continue;
      if (wl.next_checkin_due_at && wl.next_checkin_due_at <= now) {
        if (
          !wl.last_checkin_at ||
          wl.last_checkin_at.getTime() < wl.next_checkin_due_at.getTime() - 86400 * 1000
        ) {
          const alreadyDue = this.notifications.some(
            (n) =>
              n.user_id === wl.user_id &&
              n.kind === 'checkin_due' &&
              n.created_at >= wl.next_checkin_due_at!,
          );
          if (!alreadyDue) {
            this.addNotification(
              wl.user_id,
              'checkin_due',
              'Weekly check-in is open',
              'Let us know how things feel this week in under 30 seconds.',
            );
            summary.checkin_due_notifs += 1;
          }
        }
        if (
          wl.reminder_sent_at === null &&
          wl.next_checkin_due_at.getTime() + this.clock.reminderAfterSeconds() * 1000 <=
            now.getTime()
        ) {
          wl.reminder_sent_at = now;
          this.addNotification(
            wl.user_id,
            'checkin_reminder',
            'Gentle reminder: weekly check-in',
            'Your place remains held. Share a quick check-in whenever you are ready.',
          );
          summary.reminders_sent += 1;
        }
      }
    }

    for (const slot of this.slots.values()) {
      if (slot.status === 'booked' && slot.booked_by_user_id) {
        const leadMs = this.clock.briefLeadSeconds() * 1000;
        if (
          slot.starts_at.getTime() - leadMs <= now.getTime() &&
          now.getTime() <= slot.starts_at.getTime()
        ) {
          const exists = Array.from(this.briefs.values()).some(
            (b) => b.slot_id === slot.id && b.user_id === slot.booked_by_user_id,
          );
          if (!exists) {
            this.ensureBriefForSlot(slot.booked_by_user_id, slot, now);
            summary.briefs_generated += 1;
          }
        }
      }
    }

    for (const share of this.shares.values()) {
      const isDeclinedDue =
        share.status === 'declined' && share.sla_due_at && share.sla_due_at <= now;
      const isUnansweredDeptDue =
        share.status === 'sent' &&
        ['academic', 'finance', 'accommodation'].includes(share.recipient_code) &&
        share.sla_due_at &&
        share.sla_due_at <= now;

      if (isDeclinedDue || isUnansweredDeptDue) {
        const wasDeclined = share.status === 'declined';
        share.status = 'escalated';
        share.escalated_at = now;
        const studentRef = this.users.get(share.user_id)?.student_ref ?? '';
        await this.sn.createTask({
          triggerKey: `dept_followup:${share.id}`,
          category: 'dept_followup',
          priority: wasDeclined ? 'high' : 'standard',
          studentRef,
          userId: share.user_id,
          requestId: share.request_id,
          shareId: share.id,
          snRecordNumber: share.sn_number,
          title: wasDeclined
            ? `Escalated declined ${share.recipient_code} request: ${studentRef}`
            : `Unanswered ${share.recipient_code} request (3d+): ${studentRef}`,
          approvedContext: wasDeclined
            ? `Approved office wording: ${share.approved_text ?? share.draft_text}. Office decline reason: ${share.decline_reason ?? 'none'}`
            : `Approved office wording: ${share.approved_text ?? share.draft_text}. No department response within 3 working days.`,
          slaDueAt: addWorkingDays(now, 1),
          now,
        });
        await this.sn.updateRequestRecord(share.sn_sys_id, { state: 'escalated' });
        this.addNotification(
          share.user_id,
          'side_request_escalated',
          `Side request escalated (${share.recipient_code})`,
          wasDeclined
            ? 'Your declined department request has been escalated for adviser follow-up.'
            : 'Your department request had no response after 3 working days and was escalated for adviser follow-up.',
        );
        this.audit.append({
          occurredAt: now,
          actorRef: 'system:scheduler',
          action: 'share.escalated',
          entityType: 'request_share',
          entityId: share.id,
          metadata: {
            recipient_code: share.recipient_code,
            reason: wasDeclined ? 'declined_sla' : 'unanswered_sla',
          },
        });
        summary.shares_escalated += 1;
      }
    }

    const events = await this.sn.pollEvents();
    for (const evt of events) {
      if (evt.event_type === 'slot_released') {
        this.releaseSlotAndOffer((evt.payload.slot_id as string) || null);
        summary.sn_events_processed += 1;
      } else if (evt.event_type === 'declined_side_request') {
        const sid = String(evt.payload.share_id || '');
        const reason = String(evt.payload.decline_reason || '');
        if (sid && reason) {
          await this.handleDeclinedShare(sid, reason);
          summary.sn_events_processed += 1;
        }
      } else if (evt.event_type === 'waitlist_approved') {
        const reqId = String(evt.payload.request_id || '');
        const uid = String(evt.payload.user_id || '');
        if (reqId) {
          await this.approveWaitlistByAdviser('servicenow:event', reqId, {
            priority: evt.payload.priority === 'high' ? 'high' : undefined,
          });
          summary.sn_events_processed += 1;
        } else if (uid && this.waitlist.has(uid)) {
          const wl = this.waitlist.get(uid)!;
          if (wl.status === 'awaiting_approval') {
            wl.status = 'waiting';
            wl.adviser_approved_at = now;
            wl.adviser_approved_by = 'servicenow:event';
            wl.next_checkin_due_at = new Date(
              now.getTime() + this.clock.checkinIntervalSeconds() * 1000,
            );
          }
          if (evt.payload.priority === 'high') wl.adviser_priority = 'high';
          summary.sn_events_processed += 1;
        }
      }
    }

    return summary;
  }

  getAdviserQueue(category?: string): Record<string, unknown> {
    const now = this.clock.now();
    const priorityRank: Record<SnTaskPriority, number> = {
      critical_p1: 0,
      high: 1,
      standard: 2,
    };
    const isOverdue = (t: SnTaskRecord): boolean =>
      t.status !== 'resolved' && Boolean(t.sla_due_at && new Date(t.sla_due_at) <= now);

    const allTasks = [...this.sn.tasks].sort((a, b) => {
      if (a.status === 'resolved' && b.status !== 'resolved') return 1;
      if (a.status !== 'resolved' && b.status === 'resolved') return -1;
      const prDiff = (priorityRank[a.priority] ?? 2) - (priorityRank[b.priority] ?? 2);
      if (prDiff !== 0) return prDiff;
      const aOver = isOverdue(a) ? 0 : 1;
      const bOver = isOverdue(b) ? 0 : 1;
      if (aOver !== bOver) return aOver - bOver;
      return new Date(a.created_at).getTime() - new Date(b.created_at).getTime();
    });

    const filtered = allTasks.filter((t) => {
      if (!category || category === 'all') return true;
      if (category === 'all_open') return t.status !== 'resolved';
      if (category === 'critical_alerts')
        return t.category === 'critical_alert' && t.status !== 'resolved';
      if (category === 'awaiting_waitlist')
        return t.category === 'waitlist_review' && t.status !== 'resolved';
      if (category === 'worse_checkins')
        return t.category === 'worse_checkin' && t.status !== 'resolved';
      if (category === 'dept_followups')
        return t.category === 'dept_followup' && t.status !== 'resolved';
      return t.category === category;
    });

    const enrichedTasks = filtered.map((t) => {
      const user = t.user_id ? this.users.get(t.user_id) : this.usersByRef.get(t.student_ref);
      const wl = user ? this.waitlist.get(user.id) : undefined;
      return {
        ...t,
        student_display_name: user?.display_name ?? t.student_ref,
        student_is_minor: user?.is_minor ?? false,
        is_overdue: isOverdue(t),
        waitlist_status: wl?.status ?? 'not_joined',
        last_checkin_mood: wl?.last_checkin_mood ?? null,
      };
    });

    const openTasks = allTasks.filter((t) => t.status !== 'resolved');
    const counts = {
      all_open: openTasks.length,
      critical_alerts: openTasks.filter((t) => t.category === 'critical_alert').length,
      awaiting_waitlist: openTasks.filter((t) => t.category === 'waitlist_review').length,
      worse_checkins: openTasks.filter((t) => t.category === 'worse_checkin').length,
      dept_followups: openTasks.filter((t) => t.category === 'dept_followup').length,
      overdue: openTasks.filter((t) => isOverdue(t)).length,
    };

    const reviewRequests = Array.from(this.requests.values())
      .filter((r) => !r.safety_flagged)
      .map((r) => {
        const user = this.users.get(r.user_id);
        const wl = this.waitlist.get(r.user_id);
        const shares = r.share_ids.map((id) => this.shares.get(id)).filter(Boolean) as ShareRec[];
        const approvedWellbeing = shares.find(
          (s) =>
            s.recipient_code === 'wellbeing' &&
            ['approved', 'sent', 'clarification_requested'].includes(s.status),
        );
        if (!approvedWellbeing) return null;
        return {
          request_id: r.id,
          student_ref: user?.student_ref ?? '',
          display_name: user?.display_name ?? '',
          is_minor: user?.is_minor ?? false,
          status: r.status,
          waitlist_status: wl?.status ?? 'not_joined',
          priority: wl?.adviser_priority ?? 'standard',
          last_checkin_mood: wl?.last_checkin_mood ?? null,
          submitted_at: r.created_at.toISOString(),
          approved_summary: approvedWellbeing.approved_text ?? '',
          sn_number: approvedWellbeing.sn_number,
        };
      })
      .filter(Boolean);

    return {
      now_utc: now.toISOString(),
      counts,
      tasks: enrichedTasks,
      requests: reviewRequests,
    };
  }

  getAdviserRequestDetail(requestId: string): Record<string, unknown> {
    const req = this.requests.get(requestId);
    if (!req) throw new Error('request_not_found');
    const user = this.users.get(req.user_id)!;
    const wl = this.waitlist.get(req.user_id);
    const allShares = req.share_ids.map((id) => this.shares.get(id)).filter(Boolean) as ShareRec[];

    // Strictly exclude withheld shares and never reveal unapproved raw text
    const visibleShares = allShares
      .filter(
        (s) => s.status !== 'withheld' && (s.approved_text !== null || s.status === 'signposted'),
      )
      .map((s) => ({
        id: s.id,
        recipient_code: s.recipient_code,
        category: s.category,
        approved_text: s.approved_text,
        status: s.status,
        sn_number: s.sn_number,
        decline_reason: s.decline_reason,
        clarification_note: s.clarification_note,
        approved_at: s.approved_at?.toISOString() ?? null,
        escalated_at: s.escalated_at?.toISOString() ?? null,
      }));

    const withheldCount = allShares.filter((s) => s.status === 'withheld').length;
    const linkedTasks = this.sn.tasks.filter(
      (t) => t.request_id === req.id || (t.user_id === user.id && t.status !== 'resolved'),
    );
    const activeTasks = linkedTasks.filter((task) => task.status !== 'resolved');
    const approvedWellbeing = allShares.some(
      (share) =>
        share.recipient_code === 'wellbeing' &&
        Boolean(share.approved_text) &&
        ['approved', 'sent', 'clarification_requested'].includes(share.status),
    );
    const canJoinWaitlist =
      !req.safety_flagged &&
      approvedWellbeing &&
      (!wl || wl.status === 'awaiting_approval' || wl.status === 'withdrawn');
    const prioritizeSlot = wl
      ? ['waiting', 'offered'].includes(wl.status) &&
        (wl.worse_flag || wl.last_checkin_mood === 'worse') &&
        wl.adviser_priority !== 'high'
      : false;

    return {
      request_id: req.id,
      status: req.status,
      safety_flagged: req.safety_flagged,
      submitted_at: req.created_at.toISOString(),
      student: {
        student_ref: user.student_ref,
        display_name: user.display_name,
        is_minor: user.is_minor,
      },
      waitlist: wl
        ? {
            id: wl.id,
            status: wl.status,
            adviser_priority: wl.adviser_priority,
            worse_flag: wl.worse_flag,
            last_checkin_mood: wl.last_checkin_mood,
            last_checkin_at: wl.last_checkin_at?.toISOString() ?? null,
            adviser_approved_at: wl.adviser_approved_at?.toISOString() ?? null,
          }
        : null,
      consent_summary: {
        approved_recipients: visibleShares
          .filter((s) => s.recipient_code !== 'other')
          .map((s) => s.recipient_code),
        withheld_count: withheldCount,
      },
      smart_actions: {
        join_waitlist: {
          available: canJoinWaitlist,
          basis: canJoinWaitlist ? 'approved_wellbeing_share' : null,
        },
        notify_adviser: {
          active: activeTasks.length > 0,
          active_tasks: activeTasks.length,
          basis: activeTasks.length > 0 ? 'open_adviser_tasks' : null,
        },
        offer_resources: { available: true, basis: 'support_directory' },
        prioritize_slot: {
          recommended: prioritizeSlot,
          current_priority: wl?.adviser_priority ?? null,
          basis: prioritizeSlot ? 'worse_checkin' : null,
        },
      },
      approved_shares: visibleShares,
      tasks: linkedTasks,
    };
  }

  offerResourceByAdviser(
    adviserRef: string,
    requestId: string,
    item: SupportItemRec,
  ): Record<string, unknown> {
    const req = this.requests.get(requestId);
    if (!req) throw new Error('request_not_found');

    const notification = this.addNotification(
      req.user_id,
      'support_resource_offered',
      'A support resource was shared with you',
      `${item.title}: ${item.description} Contact: ${item.contact_label} - ${item.contact_value}`,
    );
    this.audit.append({
      occurredAt: this.clock.now(),
      actorRef: `adviser:${adviserRef}`,
      action: 'adviser.resource_offered',
      entityType: 'support_item',
      entityId: item.id,
      metadata: { request_id: requestId, category: item.category },
    });
    return { offered: true, notification_id: notification.id };
  }

  async approveWaitlistByAdviser(
    adviserRef: string,
    requestId: string,
    opts?: { priority?: 'standard' | 'high'; internalNotes?: string },
  ): Promise<Record<string, unknown>> {
    const now = this.clock.now();
    const req = this.requests.get(requestId);
    if (!req) throw new Error('request_not_found');
    if (req.safety_flagged) throw new Error('urgent_request_requires_safety_protocol');

    const shares = req.share_ids.map((id) => this.shares.get(id)).filter(Boolean) as ShareRec[];
    const wbShare = shares.find((s) => s.recipient_code === 'wellbeing');
    if (!wbShare || !wbShare.approved_text || wbShare.status === 'withheld') {
      throw new Error('wellbeing_share_not_approved');
    }

    let wl = this.waitlist.get(req.user_id);
    if (!wl) {
      wl = {
        id: crypto.randomUUID(),
        user_id: req.user_id,
        joined_at: now,
        status: 'waiting',
        worse_flag: false,
        worse_flagged_at: null,
        adviser_priority: opts?.priority === 'high' ? 'high' : 'standard',
        adviser_approved_at: now,
        adviser_approved_by: adviserRef,
        last_checkin_mood: null,
        last_checkin_at: now,
        next_checkin_due_at: new Date(now.getTime() + this.clock.checkinIntervalSeconds() * 1000),
        reminder_sent_at: null,
        withdrawn_at: null,
        withdrawal_reason: null,
      };
      this.waitlist.set(req.user_id, wl);
    } else {
      if (wl.status === 'awaiting_approval' || wl.status === 'withdrawn') {
        wl.status = 'waiting';
      }
      wl.adviser_approved_at = now;
      wl.adviser_approved_by = adviserRef;
      if (opts?.priority) {
        wl.adviser_priority = opts.priority;
      }
      if (!wl.next_checkin_due_at) {
        wl.last_checkin_at = now;
        wl.next_checkin_due_at = new Date(
          now.getTime() + this.clock.checkinIntervalSeconds() * 1000,
        );
      }
    }

    const reviewTask = this.sn.tasks.find(
      (t) =>
        t.trigger_key === `waitlist_review:${req.id}` ||
        (t.request_id === req.id && t.category === 'waitlist_review'),
    );
    if (reviewTask) {
      this.sn.updateTask(reviewTask.task_id, {
        status: 'resolved',
        priority: wl.adviser_priority === 'high' ? 'high' : 'standard',
        internalNotes: opts?.internalNotes ?? reviewTask.internal_notes,
        assignedAdviserRef: adviserRef,
        now,
      });
    }

    await this.sn.updateRequestRecord(wbShare.sn_sys_id, {
      state: 'approved',
      waitlistStatus: wl.status,
      priority: wl.adviser_priority,
      internalAdviserNote: opts?.internalNotes,
    });

    this.addNotification(
      req.user_id,
      'waitlist_joined',
      'You are on the counselling waiting list',
      'A wellbeing adviser reviewed your request and added you to the counselling waiting list.',
    );

    this.audit.append({
      occurredAt: now,
      actorRef: `adviser:${adviserRef}`,
      action: 'adviser.waitlist_approved',
      entityType: 'waitlist_entry',
      entityId: wl.id,
      metadata: {
        request_id: req.id,
        priority: wl.adviser_priority,
        has_note: Boolean(opts?.internalNotes?.trim()),
      },
    });

    return {
      approved: true,
      request_id: req.id,
      waitlist_status: wl.status,
      adviser_priority: wl.adviser_priority,
      task: reviewTask ?? null,
    };
  }

  async setPriorityByAdviser(
    adviserRef: string,
    requestId: string,
    priority: 'standard' | 'high',
    internalNotes?: string,
  ): Promise<Record<string, unknown>> {
    const now = this.clock.now();
    const req = this.requests.get(requestId);
    if (!req) throw new Error('request_not_found');
    const wl = this.waitlist.get(req.user_id);
    if (!wl) throw new Error('waitlist_entry_not_found');
    wl.adviser_priority = priority;

    const wbShare = req.share_ids
      .map((id) => this.shares.get(id))
      .find((s) => s?.recipient_code === 'wellbeing');
    if (wbShare) {
      await this.sn.updateRequestRecord(wbShare.sn_sys_id, {
        priority,
        internalAdviserNote: internalNotes,
      });
    }

    for (const t of this.sn.tasks) {
      if (t.request_id === req.id && t.status !== 'resolved') {
        this.sn.updateTask(t.task_id, {
          priority,
          internalNotes: internalNotes ?? t.internal_notes,
          assignedAdviserRef: adviserRef,
          now,
        });
      }
    }

    this.audit.append({
      occurredAt: now,
      actorRef: `adviser:${adviserRef}`,
      action: 'adviser.priority_updated',
      entityType: 'waitlist_entry',
      entityId: wl.id,
      metadata: { request_id: req.id, priority },
    });

    return {
      request_id: req.id,
      adviser_priority: wl.adviser_priority,
      waitlist_status: wl.status,
    };
  }

  async requestClarificationByAdviser(
    adviserRef: string,
    requestId: string,
    clarificationNote: string,
    internalNotes?: string,
  ): Promise<Record<string, unknown>> {
    const trimmed = clarificationNote.trim();
    if (trimmed.length < 5 || trimmed.length > 280) {
      throw new Error('clarification_note_5_to_280');
    }
    const now = this.clock.now();
    const req = this.requests.get(requestId);
    if (!req) throw new Error('request_not_found');
    const shares = req.share_ids.map((id) => this.shares.get(id)).filter(Boolean) as ShareRec[];
    const wbShare = shares.find((s) => s.recipient_code === 'wellbeing' && s.status !== 'withheld');
    if (!wbShare) throw new Error('wellbeing_share_not_available');

    wbShare.status = 'clarification_requested';
    wbShare.clarification_note = trimmed;
    wbShare.clarification_requested_at = now;
    req.status = 'clarification_requested';
    req.updated_at = now;

    await this.sn.updateRequestRecord(wbShare.sn_sys_id, {
      state: 'clarification_requested',
      clarificationNote: trimmed,
      internalAdviserNote: internalNotes,
    });

    const reviewTask = this.sn.tasks.find(
      (t) =>
        t.trigger_key === `waitlist_review:${req.id}` ||
        (t.request_id === req.id && t.category === 'waitlist_review'),
    );
    if (reviewTask) {
      this.sn.updateTask(reviewTask.task_id, {
        status: 'awaiting_clarification',
        internalNotes: internalNotes ?? reviewTask.internal_notes,
        assignedAdviserRef: adviserRef,
        now,
      });
    }

    this.addNotification(
      req.user_id,
      'clarification_requested',
      'Adviser asked for a brief clarification',
      `Please review and update your wellbeing share wording: ${trimmed}`,
    );

    this.audit.append({
      occurredAt: now,
      actorRef: `adviser:${adviserRef}`,
      action: 'adviser.clarification_requested',
      entityType: 'request',
      entityId: req.id,
      metadata: { share_id: wbShare.id },
    });

    return {
      request_id: req.id,
      status: req.status,
      share: this.serializeShare(wbShare),
      task: reviewTask ?? null,
    };
  }

  async updateAdviserTask(
    adviserRef: string,
    taskId: string,
    patch: {
      status?: SnTaskStatus;
      priority?: SnTaskPriority;
      internalNotes?: string;
      departmentAction?: 'reassign' | 'resolved';
      targetDepartment?: string;
    },
  ): Promise<SnTaskRecord> {
    const now = this.clock.now();
    const existing = this.sn.tasks.find((t) => t.task_id === taskId);
    if (!existing) throw new Error('task_not_found');

    const nextNotes =
      patch.internalNotes !== undefined ? patch.internalNotes.trim() : existing.internal_notes;
    if (
      patch.status === 'resolved' &&
      (existing.category === 'critical_alert' || existing.category === 'worse_checkin') &&
      nextNotes.length < 5
    ) {
      throw new Error('follow_up_note_required_to_resolve');
    }

    const updated = this.sn.updateTask(taskId, {
      status: patch.status,
      priority: patch.priority,
      internalNotes: nextNotes,
      assignedAdviserRef: adviserRef,
      now,
    });
    if (!updated) throw new Error('task_not_found');

    if (existing.category === 'dept_followup' && existing.share_id) {
      const share = this.shares.get(existing.share_id);
      if (share) {
        share.last_dept_update_at = now;
        if (patch.departmentAction === 'reassign' && patch.targetDepartment) {
          this.addNotification(
            share.user_id,
            'side_request_followup',
            `Adviser update on your ${share.recipient_code} request`,
            `A wellbeing adviser coordinated follow-up with ${patch.targetDepartment}.`,
          );
        } else if (patch.status === 'resolved') {
          this.addNotification(
            share.user_id,
            'side_request_followup',
            `Adviser followed up on your ${share.recipient_code} request`,
            'An adviser completed follow-up on your practical office request.',
          );
        }
      }
    }

    const actionName =
      existing.category === 'critical_alert' && patch.status === 'in_progress'
        ? 'adviser.critical_alert_acknowledged'
        : patch.status === 'resolved'
          ? 'adviser.task_resolved'
          : 'adviser.task_updated';

    this.audit.append({
      occurredAt: now,
      actorRef: `adviser:${adviserRef}`,
      action: actionName,
      entityType: 'adviser_task',
      entityId: updated.task_id,
      metadata: {
        category: updated.category,
        status: updated.status,
        priority: updated.priority,
        has_note: Boolean(nextNotes),
      },
    });

    return updated;
  }

  async seedAdviserDemoSamples(): Promise<Record<string, unknown>> {
    const now = this.clock.now();
    const ananya = this.usersByRef.get('STU-ANANYA');
    const rohan = this.usersByRef.get('STU-ROHAN');
    const kabir = this.usersByRef.get('STU-KABIR');

    if (ananya && !this.sn.tasks.some((t) => t.category === 'waitlist_review')) {
      this.waitlist.delete(ananya.id);
      const req = await this.createRequest(
        ananya.id,
        'I have been struggling to sleep before midterms, need an exam extension from academic office, and want a quieter hostel room.',
      );
      if (!req.safety_triggered && Array.isArray(req.shares)) {
        const shares = req.shares as Array<{ id: string; recipient_code: string }>;
        await this.applyApproval(
          ananya.id,
          String(req.request_id),
          shares
            .filter((s) => s.recipient_code !== 'other')
            .map((s) => ({
              share_id: s.id,
              decision: s.recipient_code === 'accommodation' ? 'withhold' : 'approve',
            })),
        );
        const acad = shares.find((s) => s.recipient_code === 'academic');
        if (acad && !this.sn.tasks.some((t) => t.category === 'dept_followup')) {
          await this.handleDeclinedShare(
            acad.id,
            'Academic office requested course module code confirmation.',
          );
        }
      }
    }

    if (rohan && !this.sn.tasks.some((t) => t.category === 'worse_checkin')) {
      await this.submitCheckin(
        rohan.id,
        'worse',
        'Private student reflection kept confidential from adviser view.',
      );
    }

    if (kabir && !this.sn.tasks.some((t) => t.category === 'critical_alert')) {
      await this.triggerCriticalSafetyAlert({
        userId: kabir.id,
        source: 'intake',
        entityId: 'demo-sample-kabir',
        now,
      });
    }

    return this.getAdviserQueue('all_open');
  }

  serializeShare(s: ShareRec): Record<string, unknown> {
    return {
      id: s.id,
      request_id: s.request_id,
      recipient_code: s.recipient_code,
      category: s.category,
      draft_text: s.draft_text,
      approved_text: s.approved_text,
      status: s.status,
      send_to_servicenow: s.send_to_servicenow,
      sn_number: s.sn_number,
      decline_reason: s.decline_reason,
      clarification_note: s.clarification_note,
      approved_at: s.approved_at ? s.approved_at.toISOString() : null,
      escalated_at: s.escalated_at ? s.escalated_at.toISOString() : null,
    };
  }

  serializeBrief(b: BriefRec): Record<string, unknown> {
    const slot = this.slots.get(b.slot_id);
    return {
      id: b.id,
      slot_id: b.slot_id,
      counsellor_label: slot?.counsellor_label ?? '',
      starts_at: slot ? slot.starts_at.toISOString() : null,
      draft_text: b.draft_text,
      approved_text: b.approved_text,
      status: b.status,
      approved_at: b.approved_at ? b.approved_at.toISOString() : null,
      sent_at: b.sent_at ? b.sent_at.toISOString() : null,
    };
  }
}
