import { SupabaseRest } from './supabase';
import { MeanwhileStore, UserRec } from './store';
import { SnTaskRecord } from './snAdapter';

type Row = Record<string, unknown>;

const asDate = (value: unknown): Date | null => (value ? new Date(String(value)) : null);
const iso = (value: Date | null): string | null => value?.toISOString() ?? null;

function requiredDate(value: unknown): Date {
  const date = asDate(value);
  if (!date || Number.isNaN(date.getTime())) throw new Error('invalid_database_timestamp');
  return date;
}

function taskFromRow(row: Row): SnTaskRecord {
  return {
    task_id: String(row.id),
    trigger_key: String(row.trigger_key),
    kind: row.category as SnTaskRecord['kind'],
    category: row.category as SnTaskRecord['category'],
    priority: row.priority as SnTaskRecord['priority'],
    status: row.status as SnTaskRecord['status'],
    student_ref: String(row.student_ref),
    user_id: row.user_id ? String(row.user_id) : null,
    request_id: row.request_id ? String(row.request_id) : null,
    share_id: row.share_id ? String(row.share_id) : null,
    sn_record_number: row.sn_record_number ? String(row.sn_record_number) : null,
    title: String(row.title),
    approved_context: String(row.approved_context ?? ''),
    internal_notes: String(row.internal_notes ?? ''),
    assigned_adviser_ref: row.assigned_adviser_ref ? String(row.assigned_adviser_ref) : null,
    sla_due_at: row.sla_due_at ? String(row.sla_due_at) : null,
    acknowledged_at: row.acknowledged_at ? String(row.acknowledged_at) : null,
    resolved_at: row.resolved_at ? String(row.resolved_at) : null,
    created_at: String(row.created_at),
    updated_at: String(row.updated_at),
  };
}

export async function loadStudentState(
  database: SupabaseRest,
  store: MeanwhileStore,
  userId: string,
  includePrivateText = true,
): Promise<void> {
  const [
    users,
    requests,
    shares,
    waitlist,
    availability,
    slots,
    offers,
    checkins,
    briefs,
    notifications,
    tasks,
  ] = await Promise.all([
    database.select<Row>('users', { select: '*', id: `eq.${userId}`, limit: '1' }),
    database.select<Row>('requests', {
      select: includePrivateText ? '*' : 'id,user_id,safety_flagged,status,created_at,updated_at',
      user_id: `eq.${userId}`,
    }),
    database.select<Row>('request_shares', {
      select: includePrivateText
        ? '*'
        : 'id,request_id,user_id,recipient_code,category,approved_text,status,send_to_servicenow,sn_sys_id,sn_number,decline_reason,clarification_note,clarification_requested_at,sla_due_at,last_dept_update_at,escalated_at,approved_at,sent_at',
      user_id: `eq.${userId}`,
    }),
    database.select<Row>('waitlist_entries', { select: '*', user_id: `eq.${userId}`, limit: '1' }),
    includePrivateText
      ? database.select<Row>('availability_blocks', { select: '*', user_id: `eq.${userId}` })
      : Promise.resolve([] as Row[]),
    includePrivateText
      ? database.select<Row>('slots', { select: '*' })
      : Promise.resolve([] as Row[]),
    includePrivateText
      ? database.select<Row>('offers', { select: '*', user_id: `eq.${userId}` })
      : Promise.resolve([] as Row[]),
    includePrivateText
      ? database.select<Row>('checkins', {
          select: '*',
          user_id: `eq.${userId}`,
          order: 'created_at.asc',
        })
      : Promise.resolve([] as Row[]),
    includePrivateText
      ? database.select<Row>('briefs', {
          select: '*',
          user_id: `eq.${userId}`,
          order: 'created_at.asc',
        })
      : Promise.resolve([] as Row[]),
    includePrivateText
      ? database.select<Row>('notifications', { select: '*', user_id: `eq.${userId}` })
      : Promise.resolve([] as Row[]),
    database.select<Row>('adviser_tasks', { select: '*', user_id: `eq.${userId}` }),
  ]);
  const row = users[0];
  if (!row) throw new Error('user_not_found');
  const user: UserRec = {
    id: String(row.id),
    student_ref: String(row.student_ref),
    display_name: String(row.display_name),
    email: String(row.email),
    role: String(row.role),
    is_minor: Boolean(row.is_minor),
  };

  for (const [id, request] of store.requests)
    if (request.user_id === userId) store.requests.delete(id);
  for (const [id, share] of store.shares) if (share.user_id === userId) store.shares.delete(id);
  store.waitlist.delete(userId);
  store.availability.delete(userId);
  store.checkins = store.checkins.filter((item) => item.user_id !== userId);
  for (const [id, item] of store.briefs) if (item.user_id === userId) store.briefs.delete(id);
  store.notifications = store.notifications.filter((item) => item.user_id !== userId);
  store.sn.tasks = store.sn.tasks.filter((item) => item.user_id !== userId);
  store.users.set(user.id, user);
  store.usersByRef.set(user.student_ref, user);

  for (const item of shares) {
    store.shares.set(String(item.id), {
      id: String(item.id),
      request_id: String(item.request_id),
      user_id: userId,
      recipient_code: String(item.recipient_code),
      category: String(item.category),
      draft_text: includePrivateText ? String(item.draft_text) : '',
      approved_text: item.approved_text ? String(item.approved_text) : null,
      status: String(item.status),
      send_to_servicenow: Boolean(item.send_to_servicenow),
      sn_sys_id: item.sn_sys_id ? String(item.sn_sys_id) : null,
      sn_number: item.sn_number ? String(item.sn_number) : null,
      decline_reason: item.decline_reason ? String(item.decline_reason) : null,
      clarification_note: item.clarification_note ? String(item.clarification_note) : null,
      clarification_requested_at: asDate(item.clarification_requested_at),
      sla_due_at: asDate(item.sla_due_at),
      last_dept_update_at: asDate(item.last_dept_update_at),
      escalated_at: asDate(item.escalated_at),
      approved_at: asDate(item.approved_at),
      sent_at: asDate(item.sent_at),
    });
  }
  for (const item of requests) {
    const id = String(item.id);
    store.requests.set(id, {
      id,
      user_id: userId,
      raw_text: includePrivateText ? String(item.raw_text) : '',
      safety_flagged: Boolean(item.safety_flagged),
      status: String(item.status),
      share_ids: shares
        .filter((share) => String(share.request_id) === id)
        .map((share) => String(share.id)),
      created_at: requiredDate(item.created_at),
      updated_at: requiredDate(item.updated_at),
    });
  }
  if (waitlist[0]) {
    const item = waitlist[0];
    store.waitlist.set(userId, {
      id: String(item.id),
      user_id: userId,
      joined_at: requiredDate(item.joined_at),
      status: item.status as 'awaiting_approval' | 'waiting' | 'offered' | 'booked' | 'withdrawn',
      worse_flag: Boolean(item.worse_flag),
      worse_flagged_at: asDate(item.worse_flagged_at),
      adviser_priority: item.adviser_priority as 'standard' | 'high',
      adviser_approved_at: asDate(item.adviser_approved_at),
      adviser_approved_by: item.adviser_approved_by ? String(item.adviser_approved_by) : null,
      last_checkin_mood: item.last_checkin_mood as 'better' | 'same' | 'worse' | null,
      last_checkin_at: asDate(item.last_checkin_at),
      next_checkin_due_at: asDate(item.next_checkin_due_at),
      reminder_sent_at: asDate(item.reminder_sent_at),
      withdrawn_at: asDate(item.withdrawn_at),
      withdrawal_reason: item.withdrawal_reason ? String(item.withdrawal_reason) : null,
    });
  }
  const grid = new Map<string, boolean>();
  for (let day = 1; day <= 5; day += 1) {
    for (const block of ['morning', 'midday', 'afternoon']) grid.set(`${day}:${block}`, false);
  }
  for (const item of availability)
    grid.set(`${item.day_of_week}:${item.block_code}`, Boolean(item.available));
  store.availability.set(userId, grid);

  for (const item of slots) {
    store.slots.set(String(item.id), {
      id: String(item.id),
      counsellor_label: String(item.counsellor_label),
      starts_at: requiredDate(item.starts_at),
      ends_at: requiredDate(item.ends_at),
      day_of_week: Number(item.day_of_week),
      block_code: item.block_code as 'morning' | 'midday' | 'afternoon',
      status: item.status as 'open' | 'held' | 'booked' | 'released',
      held_by_user_id: item.held_by_user_id ? String(item.held_by_user_id) : null,
      booked_by_user_id: item.booked_by_user_id ? String(item.booked_by_user_id) : null,
      sn_slot_id: item.sn_slot_id ? String(item.sn_slot_id) : '',
    });
  }
  for (const item of offers) {
    const id = String(item.id);
    store.offers.set(id, {
      id,
      slot_id: String(item.slot_id),
      user_id: userId,
      waitlist_entry_id: String(item.waitlist_entry_id),
      cascade_depth: Number(item.cascade_depth),
      status: item.status as 'pending' | 'accepted' | 'declined' | 'expired',
      offered_at: requiredDate(item.offered_at),
      expires_at: requiredDate(item.expires_at),
      responded_at: asDate(item.responded_at),
    });
  }
  store.checkins.push(
    ...checkins.map((item) => ({
      id: String(item.id),
      user_id: userId,
      mood: item.mood as 'same' | 'better' | 'worse',
      note_text: includePrivateText && item.note_text ? String(item.note_text) : null,
      safety_flagged: Boolean(item.safety_flagged),
      created_at: requiredDate(item.created_at),
    })),
  );
  for (const item of briefs) {
    const id = String(item.id);
    store.briefs.set(id, {
      id,
      user_id: userId,
      slot_id: String(item.slot_id),
      draft_text: includePrivateText ? String(item.draft_text) : '',
      approved_text: item.approved_text ? String(item.approved_text) : null,
      status: item.status as 'draft' | 'approved' | 'withheld' | 'sent',
      approved_at: asDate(item.approved_at),
      sent_at: asDate(item.sent_at),
      created_at: requiredDate(item.created_at),
    });
  }
  store.notifications.push(
    ...notifications.map((item) => ({
      id: String(item.id),
      user_id: userId,
      kind: String(item.kind),
      title: String(item.title),
      body: String(item.body),
      read_at: asDate(item.read_at),
      created_at: requiredDate(item.created_at),
    })),
  );
  store.sn.tasks.push(...tasks.map(taskFromRow));
}

export async function persistStudentState(
  database: SupabaseRest,
  store: MeanwhileStore,
  userId: string,
  auditOffset: number,
  includePrivateText = true,
): Promise<void> {
  const requests = [...store.requests.values()].filter((item) => item.user_id === userId);
  const shares = [...store.shares.values()].filter((item) => item.user_id === userId);
  const waitlist = store.waitlist.get(userId);
  const offers = [...store.offers.values()].filter((item) => item.user_id === userId);
  const offerSlotIds = new Set(offers.map((item) => item.slot_id));
  const slots = [...store.slots.values()].filter(
    (item) =>
      item.held_by_user_id === userId ||
      item.booked_by_user_id === userId ||
      offerSlotIds.has(item.id),
  );
  const tasks = store.sn.tasks.filter((item) => item.user_id === userId);
  if (requests.length) {
    await database.upsert(
      'requests',
      requests.map(({ share_ids: _shareIds, ...item }) => {
        const row = {
          ...item,
          created_at: item.created_at.toISOString(),
          updated_at: item.updated_at.toISOString(),
        };
        if (!includePrivateText) delete (row as Partial<typeof row>).raw_text;
        return row;
      }),
      'id',
    );
  }
  if (shares.length) {
    await database.upsert(
      'request_shares',
      shares.map((item) => {
        const row = {
          ...item,
          clarification_requested_at: iso(item.clarification_requested_at),
          sla_due_at: iso(item.sla_due_at),
          last_dept_update_at: iso(item.last_dept_update_at),
          escalated_at: iso(item.escalated_at),
          approved_at: iso(item.approved_at),
          sent_at: iso(item.sent_at),
        };
        if (!includePrivateText) delete (row as Partial<typeof row>).draft_text;
        return row;
      }),
      'id',
    );
  }
  if (waitlist) {
    await database.upsert(
      'waitlist_entries',
      [
        {
          ...waitlist,
          tier: waitlist.worse_flag || waitlist.adviser_priority === 'high' ? 1 : 2,
          joined_at: waitlist.joined_at.toISOString(),
          worse_flagged_at: iso(waitlist.worse_flagged_at),
          adviser_approved_at: iso(waitlist.adviser_approved_at),
          last_checkin_at: iso(waitlist.last_checkin_at),
          next_checkin_due_at: iso(waitlist.next_checkin_due_at),
          reminder_sent_at: iso(waitlist.reminder_sent_at),
          withdrawn_at: iso(waitlist.withdrawn_at),
        },
      ],
      'user_id',
    );
  }
  if (includePrivateText) {
    const blocks = store.getAvailability(userId);
    await database.upsert(
      'availability_blocks',
      blocks.map((item) => ({ ...item, user_id: userId })),
      'user_id,day_of_week,block_code',
    );
  }
  if (slots.length)
    await database.upsert(
      'slots',
      slots.map((item) => ({
        ...item,
        sn_slot_id: item.sn_slot_id || null,
        starts_at: item.starts_at.toISOString(),
        ends_at: item.ends_at.toISOString(),
      })),
      'id',
    );
  if (offers.length)
    await database.upsert(
      'offers',
      offers.map((item) => ({
        ...item,
        offered_at: item.offered_at.toISOString(),
        expires_at: item.expires_at.toISOString(),
        responded_at: iso(item.responded_at),
      })),
      'id',
    );
  if (includePrivateText) {
    const checkins = store.checkins.filter((item) => item.user_id === userId);
    if (checkins.length)
      await database.upsert(
        'checkins',
        checkins.map((item) => ({
          ...item,
          created_at: item.created_at.toISOString(),
        })),
        'id',
      );
  }
  const briefs = [...store.briefs.values()].filter((item) => item.user_id === userId);
  if (includePrivateText && briefs.length)
    await database.upsert(
      'briefs',
      briefs.map((item) => ({
        ...item,
        approved_at: iso(item.approved_at),
        sent_at: iso(item.sent_at),
        created_at: item.created_at.toISOString(),
      })),
      'id',
    );
  const notifications = store.notifications.filter((item) => item.user_id === userId);
  if (notifications.length)
    await database.upsert(
      'notifications',
      notifications.map((item) => ({
        ...item,
        read_at: iso(item.read_at),
        created_at: item.created_at.toISOString(),
      })),
      'id',
    );
  if (tasks.length)
    await database.upsert(
      'adviser_tasks',
      tasks.map((item) => ({
        id: item.task_id,
        trigger_key: item.trigger_key,
        category: item.category,
        priority: item.priority,
        status: item.status,
        student_ref: item.student_ref,
        user_id: item.user_id,
        request_id: item.request_id,
        share_id: item.share_id,
        sn_record_number: item.sn_record_number,
        title: item.title,
        approved_context: item.approved_context,
        internal_notes: item.internal_notes,
        assigned_adviser_ref: item.assigned_adviser_ref,
        sla_due_at: item.sla_due_at,
        acknowledged_at: item.acknowledged_at,
        resolved_at: item.resolved_at,
        created_at: item.created_at,
        updated_at: item.updated_at,
      })),
      'trigger_key',
    );
  for (const entry of store.audit.entries().slice(auditOffset)) {
    await database.rpc('append_audit', {
      p_actor_ref: entry.actor_ref,
      p_action: entry.action,
      p_entity_type: entry.entity_type,
      p_entity_id: entry.entity_id,
      p_metadata: entry.metadata_json,
      p_occurred_at: entry.occurred_at,
    });
  }
}
