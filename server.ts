import 'dotenv/config';
import crypto from 'node:crypto';
import path from 'node:path';
import express, { NextFunction, Request, Response } from 'express';
import { createServer as createViteServer } from 'vite';
import { BlockCode, VirtualClock } from './server/clock';
import { SnAdapter } from './server/snAdapter';
import { MeanwhileStore } from './server/store';

const JWT_SECRET = process.env.JWT_SECRET || crypto.randomBytes(32).toString('hex');
const JWT_EXPIRY_MINUTES = Number(process.env.JWT_EXPIRY_MINUTES || 60);
const MOCK_AUTH = (process.env.MOCK_AUTH ?? 'true').toLowerCase() === 'true';
const DEMO_MODE = (process.env.DEMO_MODE ?? 'true').toLowerCase() === 'true';
const DEMO_KEY = process.env.DEMO_KEY || '';
const TIMER_PROFILE = process.env.TIMER_PROFILE === 'standard' ? 'standard' : 'demo';
const SN_POLL_SECONDS = Math.max(2, Number(process.env.SN_POLL_SECONDS || 10));

const clock = new VirtualClock(undefined, TIMER_PROFILE);
const sn = new SnAdapter({
  mode: process.env.SN_MODE || 'mock',
  instanceUrl: process.env.SN_INSTANCE_URL || '',
  username: process.env.SN_USER || '',
  password: process.env.SN_PASS || '',
});
const store = new MeanwhileStore({
  clock,
  snAdapter: sn,
  groqMode: process.env.GROQ_MODE || 'mock',
  groqApiKey: process.env.GROQ_API_KEY || '',
  groqModel: process.env.GROQ_MODEL || 'llama-3.3-70b-versatile',
  groqTimeoutMs: Number(process.env.GROQ_TIMEOUT_SECONDS || 8) * 1000,
});

interface JwtClaims {
  sub: string;
  student_ref: string;
  display_name: string;
  role: string;
  is_minor: boolean;
  iat: number;
  exp: number;
}

function b64urlEncode(buf: Buffer | string): string {
  return Buffer.from(buf).toString('base64url');
}

function createJwt(claims: Omit<JwtClaims, 'iat' | 'exp'>, issuedAt: Date): string {
  const header = b64urlEncode(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const iat = Math.floor(issuedAt.getTime() / 1000);
  const exp = iat + JWT_EXPIRY_MINUTES * 60;
  const payload = b64urlEncode(JSON.stringify({ ...claims, iat, exp }));
  const sig = crypto
    .createHmac('sha256', JWT_SECRET)
    .update(`${header}.${payload}`)
    .digest('base64url');
  return `${header}.${payload}.${sig}`;
}

function verifyJwt(token: string, now: Date): JwtClaims {
  const parts = token.split('.');
  if (parts.length !== 3) throw new Error('invalid_token');
  const [h, p, s] = parts;
  const expected = crypto.createHmac('sha256', JWT_SECRET).update(`${h}.${p}`).digest();
  const actual = Buffer.from(s, 'base64url');
  if (expected.length !== actual.length || !crypto.timingSafeEqual(expected, actual)) {
    throw new Error('invalid_signature');
  }
  const claims = JSON.parse(Buffer.from(p, 'base64url').toString('utf8')) as JwtClaims;
  if (claims.exp <= Math.floor(now.getTime() / 1000)) {
    throw new Error('token_expired');
  }
  return claims;
}

// Lightweight in-memory sliding-window rate limiter
const rateBuckets = new Map<string, number[]>();
function rateLimit(maxPerMin: number) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const key = `${req.ip}:${req.path}`;
    const nowMs = store.clock.now().getTime();
    const recent = (rateBuckets.get(key) ?? []).filter((t) => nowMs - t < 60_000);
    if (recent.length >= maxPerMin) {
      res.status(429).json({ detail: 'rate_limit_exceeded' });
      return;
    }
    recent.push(nowMs);
    rateBuckets.set(key, recent);
    next();
  };
}

interface AuthedRequest extends Request {
  user?: JwtClaims;
}

function requireAuth(req: AuthedRequest, res: Response, next: NextFunction): void {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({ detail: 'missing_token' });
    return;
  }
  try {
    req.user = verifyJwt(authHeader.slice(7).trim(), store.clock.now());
    next();
  } catch (err) {
    res.status(401).json({ detail: (err as Error).message });
  }
}

function requireAdviserRole(req: AuthedRequest, res: Response, next: NextFunction): void {
  if (!req.user || req.user.role !== 'adviser') {
    res.status(403).json({ detail: 'adviser_role_required' });
    return;
  }
  next();
}

function requireDemoAccess(req: Request, res: Response, next: NextFunction): void {
  if (!DEMO_MODE) {
    res.status(404).json({ detail: 'demo_disabled' });
    return;
  }
  if (DEMO_KEY) {
    const provided = String(req.headers['x-demo-key'] || '');
    const expectedBuf = Buffer.from(DEMO_KEY, 'utf8');
    const providedBuf = Buffer.from(provided, 'utf8');
    if (
      expectedBuf.length !== providedBuf.length ||
      !crypto.timingSafeEqual(expectedBuf, providedBuf)
    ) {
      res.status(403).json({ detail: 'invalid_demo_key' });
      return;
    }
  }
  next();
}

export function createMeanwhileServer() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '64kb' }));

  app.get('/api/health', (_req, res) => {
    res.json({
      status: 'ok',
      now_utc: store.clock.now().toISOString(),
      now_ist: store.clock.nowIstParts().isoIst,
      sn_mode: store.sn.mode,
      groq_mode: store.groqMode,
      timer_profile: store.clock.timerProfile,
      mock_auth: MOCK_AUTH,
    });
  });

  app.post('/api/auth/mock-login', rateLimit(60), (req, res) => {
    if (!MOCK_AUTH) {
      res.status(403).json({ detail: 'mock_auth_disabled' });
      return;
    }
    const studentRef = String(req.body?.student_ref || 'STU-AISHA').trim();
    const user = store.usersByRef.get(studentRef);
    if (!user) {
      res.status(404).json({ detail: 'student_not_found' });
      return;
    }
    const now = store.clock.now();
    const token = createJwt(
      {
        sub: user.id,
        student_ref: user.student_ref,
        display_name: user.display_name,
        role: user.role,
        is_minor: user.is_minor,
      },
      now,
    );
    store.audit.append({
      occurredAt: now,
      actorRef: user.student_ref,
      action: 'auth.mock_login',
      entityType: 'user',
      entityId: user.id,
      metadata: { is_minor: user.is_minor },
    });
    res.json({
      access_token: token,
      token_type: 'bearer',
      mock_auth: true,
      user,
    });
  });

  app.get('/api/me', requireAuth, (req: AuthedRequest, res) => {
    const user = store.users.get(req.user!.sub);
    if (!user) {
      res.status(404).json({ detail: 'user_not_found' });
      return;
    }
    res.json({ ...user, mock_auth: MOCK_AUTH });
  });

  app.post('/api/requests', requireAuth, rateLimit(30), async (req: AuthedRequest, res) => {
    const rawText = String(req.body?.raw_text || '');
    if (rawText.trim().length < 20 || rawText.length > 2000) {
      res.status(422).json({ detail: 'raw_text_length_20_to_2000' });
      return;
    }
    const out = await store.createRequest(req.user!.sub, rawText);
    res.json(out);
  });

  app.put('/api/requests/:id/approval', requireAuth, async (req: AuthedRequest, res) => {
    const decisions = req.body?.decisions;
    if (!Array.isArray(decisions) || decisions.length === 0) {
      res.status(422).json({ detail: 'decisions_required' });
      return;
    }
    for (const d of decisions) {
      if (d?.edited_text && String(d.edited_text).length > 500) {
        res.status(422).json({ detail: 'edited_text_max_500' });
        return;
      }
    }
    try {
      const out = await store.applyApproval(req.user!.sub, String(req.params.id), decisions);
      res.json(out);
    } catch (err) {
      const msg = (err as Error).message;
      res.status(msg === 'approved_text_immutable' ? 409 : 404).json({ detail: msg });
    }
  });

  app.delete('/api/requests/:id', requireAuth, (req: AuthedRequest, res) => {
    try {
      const ok = store.deleteRequest(req.user!.sub, String(req.params.id));
      if (!ok) {
        res.status(404).json({ detail: 'request_not_found' });
        return;
      }
      res.json({ deleted: true });
    } catch (err) {
      res.status(409).json({ detail: (err as Error).message });
    }
  });

  app.get('/api/waitlist/me', requireAuth, (req: AuthedRequest, res) => {
    const uid = req.user!.sub;
    const wl = store.waitlist.get(uid);
    const reqs = Array.from(store.requests.values())
      .filter((r) => r.user_id === uid)
      .map((r) => ({
        id: r.id,
        status: r.status,
        safety_flagged: r.safety_flagged,
        shares: r.share_ids
          .map((id) => store.shares.get(id))
          .filter(Boolean)
          .map((s) => store.serializeShare(s!)),
        created_at: r.created_at.toISOString(),
      }));
    const bookedSlot = Array.from(store.slots.values()).find(
      (s) => s.booked_by_user_id === uid && s.status === 'booked',
    );
    res.json({
      entry: wl
        ? {
            id: wl.id,
            status: wl.status,
            joined_at: wl.joined_at.toISOString(),
            worse_flag: wl.worse_flag,
            adviser_priority: wl.adviser_priority,
            last_checkin_at: wl.last_checkin_at?.toISOString() ?? null,
            next_checkin_due_at: wl.next_checkin_due_at?.toISOString() ?? null,
          }
        : null,
      booked_slot: bookedSlot
        ? {
            id: bookedSlot.id,
            counsellor_label: bookedSlot.counsellor_label,
            starts_at: bookedSlot.starts_at.toISOString(),
            ends_at: bookedSlot.ends_at.toISOString(),
          }
        : null,
      requests: reqs,
    });
  });

  app.get('/api/availability', requireAuth, (req: AuthedRequest, res) => {
    res.json({ timezone: 'Asia/Kolkata', blocks: store.getAvailability(req.user!.sub) });
  });

  app.put('/api/availability', requireAuth, (req: AuthedRequest, res) => {
    const blocks = req.body?.blocks;
    if (!Array.isArray(blocks) || blocks.length === 0) {
      res.status(422).json({ detail: 'blocks_required' });
      return;
    }
    const normalized = blocks.map(
      (b: { day_of_week: number; block_code: BlockCode; available: boolean }) => ({
        day_of_week: Number(b.day_of_week),
        block_code: b.block_code,
        available: Boolean(b.available),
      }),
    );
    res.json({
      timezone: 'Asia/Kolkata',
      blocks: store.updateAvailability(req.user!.sub, normalized),
    });
  });

  app.post('/api/checkins', requireAuth, rateLimit(30), async (req: AuthedRequest, res) => {
    const mood = req.body?.mood;
    const noteText = req.body?.note_text ? String(req.body.note_text) : null;
    if (!['same', 'better', 'worse'].includes(mood)) {
      res.status(422).json({ detail: 'invalid_mood' });
      return;
    }
    if (noteText && noteText.length > 280) {
      res.status(422).json({ detail: 'note_text_max_280' });
      return;
    }
    const out = await store.submitCheckin(req.user!.sub, mood, noteText);
    res.json(out);
  });

  app.get('/api/offers/active', requireAuth, (req: AuthedRequest, res) => {
    const uid = req.user!.sub;
    const now = store.clock.now();
    const offer = Array.from(store.offers.values()).find(
      (o) => o.user_id === uid && o.status === 'pending' && o.expires_at > now,
    );
    if (!offer) {
      res.json({ offer: null });
      return;
    }
    const slot = store.slots.get(offer.slot_id)!;
    res.json({
      offer: {
        id: offer.id,
        slot_id: offer.slot_id,
        counsellor_label: slot.counsellor_label,
        starts_at: slot.starts_at.toISOString(),
        ends_at: slot.ends_at.toISOString(),
        cascade_depth: offer.cascade_depth,
        offered_at: offer.offered_at.toISOString(),
        expires_at: offer.expires_at.toISOString(),
        seconds_remaining: Math.max(
          0,
          Math.floor((offer.expires_at.getTime() - now.getTime()) / 1000),
        ),
      },
    });
  });

  app.post('/api/offers/:id/accept', requireAuth, (req: AuthedRequest, res) => {
    try {
      const out = store.acceptOffer(req.user!.sub, String(req.params.id));
      if (!out.ok) {
        res.status(409).json({ detail: out.error || 'offer_expired' });
        return;
      }
      res.json(out);
    } catch (err) {
      res.status(404).json({ detail: (err as Error).message });
    }
  });

  app.post('/api/offers/:id/decline', requireAuth, (req: AuthedRequest, res) => {
    try {
      const out = store.declineOrExpireOffer(String(req.params.id), 'declined', req.user!.sub);
      if (!out.ok) {
        res.status(409).json({ detail: out.error || 'offer_not_pending' });
        return;
      }
      res.json(out);
    } catch (err) {
      res.status(404).json({ detail: (err as Error).message });
    }
  });

  app.get('/api/notifications', requireAuth, (req: AuthedRequest, res) => {
    const uid = req.user!.sub;
    const items = store.notifications
      .filter((n) => n.user_id === uid)
      .sort((a, b) => b.created_at.getTime() - a.created_at.getTime())
      .map((n) => ({
        id: n.id,
        kind: n.kind,
        title: n.title,
        body: n.body,
        read_at: n.read_at ? n.read_at.toISOString() : null,
        created_at: n.created_at.toISOString(),
      }));
    res.json({ notifications: items });
  });

  app.post('/api/notifications/:id/read', requireAuth, (req: AuthedRequest, res) => {
    const notif = store.notifications.find(
      (n) => n.id === String(req.params.id) && n.user_id === req.user!.sub,
    );
    if (!notif) {
      res.status(404).json({ detail: 'notification_not_found' });
      return;
    }
    notif.read_at = store.clock.now();
    res.json({ read: true });
  });

  app.get('/api/support-items', (_req, res) => {
    const items = [...store.supportItems].sort((a, b) => a.sort_order - b.sort_order);
    res.json({ items });
  });

  app.get('/api/briefs/current', requireAuth, (req: AuthedRequest, res) => {
    const uid = req.user!.sub;
    const all = Array.from(store.briefs.values()).filter((b) => b.user_id === uid);
    const brief = all.length ? all[all.length - 1] : null;
    res.json({ brief: brief ? store.serializeBrief(brief) : null });
  });

  app.get('/api/briefs/:id', requireAuth, (req: AuthedRequest, res) => {
    const brief = store.briefs.get(String(req.params.id));
    if (!brief || brief.user_id !== req.user!.sub) {
      res.status(404).json({ detail: 'brief_not_found' });
      return;
    }
    res.json({ brief: store.serializeBrief(brief) });
  });

  app.put('/api/briefs/:id', requireAuth, async (req: AuthedRequest, res) => {
    const draftText = String(req.body?.draft_text || '');
    if (draftText.trim().length < 5 || draftText.length > 500) {
      res.status(422).json({ detail: 'draft_text_5_to_500' });
      return;
    }
    try {
      res.json(await store.updateBrief(req.user!.sub, String(req.params.id), draftText));
    } catch (err) {
      const msg = (err as Error).message;
      res.status(msg === 'approved_text_immutable' ? 409 : 404).json({ detail: msg });
    }
  });

  app.post('/api/briefs/:id/approve', requireAuth, async (req: AuthedRequest, res) => {
    try {
      res.json(await store.approveBrief(req.user!.sub, String(req.params.id)));
    } catch (err) {
      const msg = (err as Error).message;
      res.status(msg === 'approved_text_immutable' ? 409 : 404).json({ detail: msg });
    }
  });

  app.post('/api/briefs/:id/withhold', requireAuth, (req: AuthedRequest, res) => {
    try {
      res.json({ brief: store.withholdBrief(req.user!.sub, String(req.params.id)) });
    } catch (err) {
      const msg = (err as Error).message;
      res.status(msg === 'approved_text_immutable' ? 409 : 404).json({ detail: msg });
    }
  });

  app.post('/api/waitlist/withdraw', requireAuth, (req: AuthedRequest, res) => {
    const reason = req.body?.reason ? String(req.body.reason).slice(0, 280) : null;
    res.json(store.withdrawWaitlist(req.user!.sub, reason));
  });

  // --- Demo Console Endpoints (/api/demo/*) ---
  app.get('/api/demo/state', requireDemoAccess, (_req, res) => {
    const chain = store.audit.verifyChain();
    const wlValues = Array.from(store.waitlist.values());
    const slotValues = Array.from(store.slots.values());
    const pendingOffers = Array.from(store.offers.values()).filter((o) => o.status === 'pending');
    res.json({
      now_utc: store.clock.now().toISOString(),
      now_ist: store.clock.nowIstParts().isoIst,
      offset_seconds: store.clock.getOffsetSeconds(),
      timer_profile: store.clock.timerProfile,
      sn_mode: store.sn.mode,
      groq_mode: store.groqMode,
      counters: {
        waiting: wlValues.filter((w) => w.status === 'waiting').length,
        offered: wlValues.filter((w) => w.status === 'offered').length,
        booked: wlValues.filter((w) => w.status === 'booked').length,
        slots_open: slotValues.filter((s) => ['open', 'released'].includes(s.status)).length,
        slots_held: slotValues.filter((s) => s.status === 'held').length,
        sn_records: Object.keys(store.sn.records).length,
        sn_tasks: store.sn.tasks.length,
        audit_entries: chain.count,
        audit_chain_valid: chain.valid,
      },
      pending_offers: pendingOffers.map((o) => ({
        id: o.id,
        slot_id: o.slot_id,
        student_ref: store.users.get(o.user_id)?.student_ref ?? '',
        cascade_depth: o.cascade_depth,
        expires_at: o.expires_at.toISOString(),
      })),
      sn_records: Object.values(store.sn.records),
      sn_tasks: store.sn.tasks,
    });
  });

  app.post('/api/demo/clock/advance', requireDemoAccess, async (req, res) => {
    const presetMap: Record<string, number> = { '+1h': 3600, '+1d': 86400, '+7d': 7 * 86400 };
    const preset = req.body?.preset ? String(req.body.preset) : '';
    const secs = presetMap[preset] ?? Math.max(1, Number(req.body?.seconds || 3600));
    store.clock.advance(secs);
    const tick = await store.runSchedulerTick();
    res.json({
      now_utc: store.clock.now().toISOString(),
      now_ist: store.clock.nowIstParts().isoIst,
      tick,
    });
  });

  app.post('/api/demo/tick', requireDemoAccess, async (_req, res) => {
    const tick = await store.runSchedulerTick();
    res.json({ tick, now_utc: store.clock.now().toISOString() });
  });

  app.post('/api/demo/slot/release', requireDemoAccess, (req, res) => {
    res.json(store.releaseSlotAndOffer(req.body?.slot_id ? String(req.body.slot_id) : null));
  });

  app.post('/api/demo/adviser/set-priority', requireDemoAccess, (req, res) => {
    const studentRef = String(req.body?.student_ref || 'STU-AISHA');
    const priority = req.body?.priority === 'high' ? 'high' : 'standard';
    const user = store.usersByRef.get(studentRef);
    if (!user) {
      res.status(404).json({ detail: 'student_not_found' });
      return;
    }
    const wl = store.waitlist.get(user.id);
    if (!wl) {
      res.status(404).json({ detail: 'waitlist_entry_not_found' });
      return;
    }
    wl.adviser_priority = priority;
    store.audit.append({
      occurredAt: store.clock.now(),
      actorRef: 'adviser:demo',
      action: 'adviser.priority_updated',
      entityType: 'waitlist_entry',
      entityId: wl.id,
      metadata: { student_ref: studentRef, priority },
    });
    res.json({ student_ref: studentRef, adviser_priority: priority });
  });

  // --- Wellbeing Adviser Endpoints (/api/adviser/*, requires role === 'adviser') ---
  app.get('/api/adviser/queue', requireAuth, requireAdviserRole, (req: AuthedRequest, res) => {
    const category = req.query.category ? String(req.query.category) : undefined;
    res.json(store.getAdviserQueue(category));
  });

  app.get(
    '/api/adviser/requests/:id',
    requireAuth,
    requireAdviserRole,
    (req: AuthedRequest, res) => {
      try {
        res.json(store.getAdviserRequestDetail(String(req.params.id)));
      } catch (err) {
        res.status(404).json({ detail: (err as Error).message });
      }
    },
  );

  app.post(
    '/api/adviser/requests/:id/approve-waitlist',
    requireAuth,
    requireAdviserRole,
    async (req: AuthedRequest, res) => {
      try {
        const priority = req.body?.priority === 'high' ? 'high' : undefined;
        const internalNotes =
          typeof req.body?.internal_notes === 'string'
            ? req.body.internal_notes.slice(0, 1000)
            : undefined;
        const out = await store.approveWaitlistByAdviser(
          req.user!.student_ref,
          String(req.params.id),
          { priority, internalNotes },
        );
        res.json(out);
      } catch (err) {
        const msg = (err as Error).message;
        res.status(msg === 'request_not_found' ? 404 : 409).json({ detail: msg });
      }
    },
  );

  app.post(
    '/api/adviser/requests/:id/priority',
    requireAuth,
    requireAdviserRole,
    async (req: AuthedRequest, res) => {
      const priority = req.body?.priority === 'high' ? 'high' : 'standard';
      const internalNotes =
        typeof req.body?.internal_notes === 'string'
          ? req.body.internal_notes.slice(0, 1000)
          : undefined;
      try {
        res.json(
          await store.setPriorityByAdviser(
            req.user!.student_ref,
            String(req.params.id),
            priority,
            internalNotes,
          ),
        );
      } catch (err) {
        res.status(404).json({ detail: (err as Error).message });
      }
    },
  );

  app.post(
    '/api/adviser/requests/:id/request-clarification',
    requireAuth,
    requireAdviserRole,
    async (req: AuthedRequest, res) => {
      const clarificationNote = String(req.body?.clarification_note || '');
      const internalNotes =
        typeof req.body?.internal_notes === 'string'
          ? req.body.internal_notes.slice(0, 1000)
          : undefined;
      try {
        res.json(
          await store.requestClarificationByAdviser(
            req.user!.student_ref,
            String(req.params.id),
            clarificationNote,
            internalNotes,
          ),
        );
      } catch (err) {
        const msg = (err as Error).message;
        res.status(msg === 'clarification_note_5_to_280' ? 422 : 404).json({ detail: msg });
      }
    },
  );

  app.post(
    '/api/adviser/tasks/:id/update',
    requireAuth,
    requireAdviserRole,
    async (req: AuthedRequest, res) => {
      const statusVal = req.body?.status;
      const priorityVal = req.body?.priority;
      if (
        statusVal &&
        !['open', 'in_progress', 'awaiting_clarification', 'resolved'].includes(statusVal)
      ) {
        res.status(422).json({ detail: 'invalid_task_status' });
        return;
      }
      if (priorityVal && !['critical_p1', 'high', 'standard'].includes(priorityVal)) {
        res.status(422).json({ detail: 'invalid_task_priority' });
        return;
      }
      try {
        const updated = await store.updateAdviserTask(
          req.user!.student_ref,
          String(req.params.id),
          {
            status: statusVal,
            priority: priorityVal,
            internalNotes:
              typeof req.body?.internal_notes === 'string'
                ? req.body.internal_notes.slice(0, 1000)
                : undefined,
            departmentAction: req.body?.department_action,
            targetDepartment:
              typeof req.body?.target_department === 'string'
                ? req.body.target_department.slice(0, 80)
                : undefined,
          },
        );
        res.json({ task: updated });
      } catch (err) {
        const msg = (err as Error).message;
        res.status(msg === 'follow_up_note_required_to_resolve' ? 422 : 404).json({ detail: msg });
      }
    },
  );

  // --- Demo Console Adviser Simulator Endpoints ---
  app.get('/api/demo/adviser/queue', requireDemoAccess, (req, res) => {
    const category = req.query.category ? String(req.query.category) : undefined;
    res.json(store.getAdviserQueue(category));
  });

  app.get('/api/demo/adviser/requests/:id', requireDemoAccess, (req, res) => {
    try {
      res.json(store.getAdviserRequestDetail(String(req.params.id)));
    } catch (err) {
      res.status(404).json({ detail: (err as Error).message });
    }
  });

  app.post('/api/demo/adviser/approve-waitlist', requireDemoAccess, async (req, res) => {
    const requestId = String(req.body?.request_id || '');
    const priority = req.body?.priority === 'high' ? 'high' : undefined;
    const internalNotes =
      typeof req.body?.internal_notes === 'string'
        ? req.body.internal_notes.slice(0, 1000)
        : undefined;
    try {
      res.json(
        await store.approveWaitlistByAdviser('ADV-MEERA-S', requestId, { priority, internalNotes }),
      );
    } catch (err) {
      res.status(400).json({ detail: (err as Error).message });
    }
  });

  app.post('/api/demo/adviser/request-clarification', requireDemoAccess, async (req, res) => {
    const requestId = String(req.body?.request_id || '');
    const clarificationNote = String(req.body?.clarification_note || '');
    const internalNotes =
      typeof req.body?.internal_notes === 'string'
        ? req.body.internal_notes.slice(0, 1000)
        : undefined;
    try {
      res.json(
        await store.requestClarificationByAdviser(
          'ADV-MEERA-S',
          requestId,
          clarificationNote,
          internalNotes,
        ),
      );
    } catch (err) {
      res.status(422).json({ detail: (err as Error).message });
    }
  });

  app.post('/api/demo/adviser/task-update', requireDemoAccess, async (req, res) => {
    const taskId = String(req.body?.task_id || '');
    try {
      const updated = await store.updateAdviserTask('ADV-MEERA-S', taskId, {
        status: req.body?.status,
        priority: req.body?.priority,
        internalNotes:
          typeof req.body?.internal_notes === 'string'
            ? req.body.internal_notes.slice(0, 1000)
            : undefined,
        departmentAction: req.body?.department_action,
        targetDepartment:
          typeof req.body?.target_department === 'string'
            ? req.body.target_department.slice(0, 80)
            : undefined,
      });
      res.json({ task: updated });
    } catch (err) {
      const msg = (err as Error).message;
      res.status(msg === 'follow_up_note_required_to_resolve' ? 422 : 404).json({ detail: msg });
    }
  });

  app.post('/api/demo/adviser/seed-samples', requireDemoAccess, async (_req, res) => {
    res.json(await store.seedAdviserDemoSamples());
  });

  app.post('/api/demo/adviser/decline-share', requireDemoAccess, async (req, res) => {
    const shareId = String(req.body?.share_id || '');
    const reason = String(req.body?.decline_reason || '').trim();
    if (!reason) {
      res.status(400).json({ detail: 'decline_reason_mandatory' });
      return;
    }
    try {
      res.json({ share: await store.handleDeclinedShare(shareId, reason) });
    } catch (err) {
      res.status(404).json({ detail: (err as Error).message });
    }
  });

  app.post('/api/demo/config', requireDemoAccess, (req, res) => {
    if (req.body?.sn_mode === 'mock' || req.body?.sn_mode === 'live') {
      store.sn.mode = req.body.sn_mode;
    }
    if (req.body?.groq_mode === 'mock' || req.body?.groq_mode === 'live') {
      store.groqMode = req.body.groq_mode;
    }
    if (req.body?.timer_profile === 'demo' || req.body?.timer_profile === 'standard') {
      store.clock.timerProfile = req.body.timer_profile;
    }
    res.json({
      sn_mode: store.sn.mode,
      groq_mode: store.groqMode,
      timer_profile: store.clock.timerProfile,
    });
  });

  app.post('/api/demo/reset', requireDemoAccess, (_req, res) => {
    store.seed();
    res.json({ reset: true, now_utc: store.clock.now().toISOString() });
  });

  app.get('/api/demo/audit', requireDemoAccess, (_req, res) => {
    const check = store.audit.verifyChain();
    res.json({
      valid: check.valid,
      count: check.count,
      entries: store.audit.entries().slice(-50),
    });
  });

  app.get('/api/demo/audit/verify', requireDemoAccess, (_req, res) => {
    const check = store.audit.verifyChain();
    res.json({ valid: check.valid, verified_count: check.count });
  });

  return { app, store };
}

async function startServer() {
  const { app, store } = createMeanwhileServer();
  await store.seedAdviserDemoSamples();
  const port = 3000;

  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  setInterval(() => {
    store.runSchedulerTick().catch(() => {});
  }, SN_POLL_SECONDS * 1000);

  app.listen(port, '127.0.0.1', () => {
    console.log(`Meanwhile server running on http://127.0.0.1:${port}`);
  });
}

const isDirectRun =
  process.argv[1] &&
  (process.argv[1].endsWith('server.ts') || process.argv[1].endsWith('server.js'));

if (isDirectRun) {
  startServer();
}
