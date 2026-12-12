import 'dotenv/config';
import crypto from 'node:crypto';
import path from 'node:path';
import express, { NextFunction, Request, Response } from 'express';
import { createServer as createViteServer } from 'vite';
import { BlockCode, VirtualClock } from './server/clock';
import { SnAdapter } from './server/snAdapter';
import { MeanwhileStore } from './server/store';
import { SupabaseRest } from './server/supabase';
import { loadStudentState, persistStudentState } from './server/persistence';

const JWT_SECRET = process.env.JWT_SECRET || crypto.randomBytes(32).toString('hex');
const JWT_EXPIRY_MINUTES = Number(process.env.JWT_EXPIRY_MINUTES || 60);
const IS_PRODUCTION = process.env.NODE_ENV === 'production';
const IS_TEST = process.env.NODE_ENV === 'test';
const MOCK_AUTH = !IS_PRODUCTION && (process.env.MOCK_AUTH ?? 'true').toLowerCase() === 'true';
const DEMO_MODE = !IS_PRODUCTION && (process.env.DEMO_MODE ?? 'true').toLowerCase() === 'true';
const MOCK_AUTH_USE_SUPABASE_DEMO =
  DEMO_MODE && (process.env.MOCK_AUTH_USE_SUPABASE_DEMO ?? 'false').toLowerCase() === 'true';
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
const operationalDatabase = new SupabaseRest();
const demoDatabase = new SupabaseRest(
  process.env.SUPABASE_DEMO_URL || '',
  process.env.SUPABASE_DEMO_SECRET_KEY || process.env.SUPABASE_DEMO_SERVICE_ROLE_KEY || '',
);
const database = MOCK_AUTH_USE_SUPABASE_DEMO ? demoDatabase : operationalDatabase;

async function withStudentState<T>(
  userId: string,
  persist: boolean,
  operation: () => T | Promise<T>,
): Promise<T> {
  if (IS_TEST) return operation();
  if (!database.configured) throw new Error('supabase_not_configured');
  await loadStudentState(database, store, userId);
  const auditOffset = store.audit.entries().length;
  const result = await operation();
  if (persist) await persistStudentState(database, store, userId, auditOffset);
  return result;
}

async function withAdviserState<T>(
  userId: string | null,
  persist: boolean,
  operation: () => T | Promise<T>,
): Promise<T> {
  if (IS_TEST) return operation();
  if (!database.configured) throw new Error('supabase_not_configured');
  const studentIds = userId
    ? [userId]
    : (await database.profiles())
        .filter((profile) => profile.role === 'student')
        .map((profile) => profile.id);
  const auditOffset = store.audit.entries().length;
  for (const id of studentIds) await loadStudentState(database, store, id, false);
  const result = await operation();
  if (persist && userId) await persistStudentState(database, store, userId, auditOffset, false);
  return result;
}

async function getRequestOwner(requestId: string): Promise<string> {
  const rows = await database.select<{ user_id: string }>('requests', {
    select: 'user_id',
    id: `eq.${requestId}`,
    limit: '1',
  });
  if (!rows[0]) throw new Error('request_not_found');
  return rows[0].user_id;
}

async function getTaskOwner(taskId: string): Promise<string> {
  const rows = await database.select<{ user_id: string | null }>('adviser_tasks', {
    select: 'user_id',
    id: `eq.${taskId}`,
    limit: '1',
  });
  if (!rows[0]?.user_id) throw new Error('task_not_found');
  return rows[0].user_id;
}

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

function validateSlot(body: unknown) {
  const value = (body ?? {}) as Record<string, unknown>;
  const startsAt = new Date(String(value.starts_at || ''));
  const endsAt = new Date(String(value.ends_at || ''));
  const blockCode = value.block_code;
  const dayOfWeek = Number(value.day_of_week);
  if (
    typeof value.counsellor_label !== 'string' ||
    !value.counsellor_label.trim() ||
    value.counsellor_label.length > 120 ||
    Number.isNaN(startsAt.getTime()) ||
    Number.isNaN(endsAt.getTime()) ||
    startsAt >= endsAt ||
    !Number.isInteger(dayOfWeek) ||
    dayOfWeek < 1 ||
    dayOfWeek > 5 ||
    !['morning', 'midday', 'afternoon'].includes(String(blockCode))
  ) {
    throw new Error('invalid_slot');
  }
  return {
    counsellor_label: value.counsellor_label.trim(),
    starts_at: startsAt.toISOString(),
    ends_at: endsAt.toISOString(),
    day_of_week: dayOfWeek,
    block_code: blockCode as 'morning' | 'midday' | 'afternoon',
  };
}

function validateSupportItem(body: unknown) {
  const value = (body ?? {}) as Record<string, unknown>;
  const categories = [
    'urgent',
    'wellbeing',
    'academic',
    'finance',
    'accommodation',
    'peer',
    'other',
  ];
  const textFields = ['title', 'description', 'contact_label', 'contact_value'] as const;
  if (
    !categories.includes(String(value.category)) ||
    textFields.some(
      (field) =>
        typeof value[field] !== 'string' ||
        !String(value[field]).trim() ||
        String(value[field]).length > (field === 'description' ? 1000 : 240),
    )
  ) {
    throw new Error('invalid_support_item');
  }
  return {
    category: value.category as
      'urgent' | 'wellbeing' | 'academic' | 'finance' | 'accommodation' | 'peer' | 'other',
    title: String(value.title).trim(),
    description: String(value.description).trim(),
    contact_label: String(value.contact_label).trim(),
    contact_value: String(value.contact_value).trim(),
    is_urgent: Boolean(value.is_urgent),
    is_placeholder: false,
    sort_order: Number.isInteger(Number(value.sort_order)) ? Number(value.sort_order) : 0,
  };
}

export function createMeanwhileServer() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '64kb' }));
  app.use('/api', (req, res, next) => {
    if (
      !IS_PRODUCTION ||
      req.path === '/health' ||
      req.path === '/auth/profiles' ||
      req.path === '/auth/mock-login' ||
      req.path === '/support-items' ||
      req.path.startsWith('/adviser/slots') ||
      req.path.startsWith('/adviser/support-items') ||
      req.path.startsWith('/demo/')
    ) {
      next();
      return;
    }
    res.status(503).json({ detail: 'operational_database_persistence_unavailable' });
  });

  app.get('/api/health', (_req, res) => {
    res.json({
      status: 'ok',
      now_utc: store.clock.now().toISOString(),
      now_ist: store.clock.nowIstParts().isoIst,
      sn_mode: store.sn.mode,
      groq_mode: store.groqMode,
      timer_profile: store.clock.timerProfile,
      mock_auth: MOCK_AUTH,
      database_configured: database.configured,
    });
  });

  app.get('/api/auth/profiles', async (_req, res) => {
    if (!MOCK_AUTH) {
      res.status(403).json({ detail: 'mock_auth_disabled' });
      return;
    }
    const profileDatabase = MOCK_AUTH_USE_SUPABASE_DEMO ? demoDatabase : database;
    if (!IS_TEST && profileDatabase.configured) {
      try {
        res.json({ profiles: await profileDatabase.profiles() });
      } catch {
        res.status(503).json({ detail: 'profiles_unavailable' });
      }
      return;
    }
    if (!IS_TEST) {
      res.status(503).json({ detail: 'supabase_not_configured' });
      return;
    }
    res.json({
      profiles: Array.from(store.users.values())
        .filter((user) => user.role === 'student' || user.role === 'adviser')
        .map(({ id, student_ref, display_name, email, role, is_minor }) => ({
          id,
          student_ref,
          display_name,
          email,
          role,
          is_minor,
        })),
    });
  });

  app.post('/api/auth/mock-login', rateLimit(60), async (req, res) => {
    if (!MOCK_AUTH) {
      res.status(403).json({ detail: 'mock_auth_disabled' });
      return;
    }
    const studentRef = String(req.body?.student_ref || '').trim();
    try {
      const profileDatabase = MOCK_AUTH_USE_SUPABASE_DEMO ? demoDatabase : database;
      const user = IS_TEST
        ? (store.usersByRef.get(studentRef) ?? null)
        : profileDatabase.configured
          ? await profileDatabase.profileByRef(studentRef)
          : null;
      if (!user) {
        res.status(404).json({ detail: 'student_not_found' });
        return;
      }
      if (user.role !== 'student' && user.role !== 'adviser') {
        res.status(403).json({ detail: 'mock_auth_role_not_allowed' });
        return;
      }
      store.users.set(user.id, user);
      store.usersByRef.set(user.student_ref, user);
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
      if (!IS_TEST && profileDatabase.configured) {
        await profileDatabase.rpc('append_audit', {
          p_actor_ref: user.student_ref,
          p_action: 'auth.mock_login',
          p_entity_type: 'user',
          p_entity_id: user.id,
          p_metadata: { is_minor: user.is_minor },
          p_occurred_at: now.toISOString(),
        });
      }
      res.json({
        access_token: token,
        token_type: 'bearer',
        mock_auth: true,
        user,
      });
    } catch {
      if (!res.headersSent) res.status(503).json({ detail: 'profiles_unavailable' });
    }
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
    try {
      const out = await withStudentState(req.user!.sub, true, () =>
        store.createRequest(req.user!.sub, rawText),
      );
      res.json(out);
    } catch (error) {
      res.status(503).json({ detail: (error as Error).message });
    }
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
      const out = await withStudentState(req.user!.sub, true, () =>
        store.applyApproval(req.user!.sub, String(req.params.id), decisions),
      );
      res.json(out);
    } catch (err) {
      const msg = (err as Error).message;
      const status = msg.startsWith('supabase_')
        ? 503
        : msg === 'approved_text_immutable'
          ? 409
          : 404;
      res.status(status).json({ detail: msg });
    }
  });

  app.delete('/api/requests/:id', requireAuth, async (req: AuthedRequest, res) => {
    try {
      const requestId = String(req.params.id);
      const ok = await withStudentState(req.user!.sub, true, () =>
        store.deleteRequest(req.user!.sub, requestId),
      );
      if (!ok) {
        res.status(404).json({ detail: 'request_not_found' });
        return;
      }
      if (!IS_TEST)
        await database.delete('requests', {
          id: `eq.${requestId}`,
          user_id: `eq.${req.user!.sub}`,
        });
      res.json({ deleted: true });
    } catch (err) {
      const msg = (err as Error).message;
      res.status(msg.startsWith('supabase_') ? 503 : 409).json({ detail: msg });
    }
  });

  app.get('/api/waitlist/me', requireAuth, async (req: AuthedRequest, res) => {
    const uid = req.user!.sub;
    try {
      const data = await withStudentState(uid, false, () => {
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
        return {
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
        };
      });
      res.json(data);
    } catch (error) {
      res.status(503).json({ detail: (error as Error).message });
    }
  });

  app.get('/api/availability', requireAuth, async (req: AuthedRequest, res) => {
    try {
      const blocks = await withStudentState(req.user!.sub, false, () =>
        store.getAvailability(req.user!.sub),
      );
      res.json({ timezone: 'Asia/Kolkata', blocks });
    } catch (error) {
      res.status(503).json({ detail: (error as Error).message });
    }
  });

  app.put('/api/availability', requireAuth, async (req: AuthedRequest, res) => {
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
    try {
      const blocks = await withStudentState(req.user!.sub, true, () =>
        store.updateAvailability(req.user!.sub, normalized),
      );
      res.json({ timezone: 'Asia/Kolkata', blocks });
    } catch (error) {
      res.status(503).json({ detail: (error as Error).message });
    }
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
    try {
      const out = await withStudentState(req.user!.sub, true, () =>
        store.submitCheckin(req.user!.sub, mood, noteText),
      );
      res.json(out);
    } catch (error) {
      res.status(503).json({ detail: (error as Error).message });
    }
  });

  app.get('/api/offers/active', requireAuth, async (req: AuthedRequest, res) => {
    const uid = req.user!.sub;
    const now = store.clock.now();
    try {
      const offer = await withStudentState(uid, false, () =>
        Array.from(store.offers.values()).find(
          (item) => item.user_id === uid && item.status === 'pending' && item.expires_at > now,
        ),
      );
      if (!offer) {
        res.json({ offer: null });
        return;
      }
      const slot = store.slots.get(offer.slot_id);
      if (!slot) throw new Error('offer_slot_not_found');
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
    } catch (error) {
      res.status(503).json({ detail: (error as Error).message });
    }
  });

  app.post('/api/offers/:id/accept', requireAuth, async (req: AuthedRequest, res) => {
    try {
      if (!IS_TEST) {
        const now = store.clock.now();
        const result = await database.rpc<{
          ok: boolean;
          error?: string;
          offer_id?: string;
          slot_id?: string;
        }>('accept_offer', {
          p_offer_id: String(req.params.id),
          p_user_id: req.user!.sub,
          p_now: now.toISOString(),
        });
        if (!result.ok) {
          res.status(409).json({ detail: result.error || 'offer_expired' });
          return;
        }
        const slots = await database.select<{
          id: string;
          counsellor_label: string;
          starts_at: string;
        }>('slots', {
          select: 'id,counsellor_label,starts_at',
          id: `eq.${result.slot_id}`,
          limit: '1',
        });
        const slot = slots[0];
        if (!slot) throw new Error('offer_slot_not_found');
        if (
          new Date(slot.starts_at).getTime() - store.clock.briefLeadSeconds() * 1000 <=
          now.getTime()
        ) {
          const existing = await database.select<{ id: string }>('briefs', {
            select: 'id',
            user_id: `eq.${req.user!.sub}`,
            slot_id: `eq.${slot.id}`,
            limit: '1',
          });
          if (!existing.length) {
            const checkins = await database.select<{ mood: string }>('checkins', {
              select: 'mood',
              user_id: `eq.${req.user!.sub}`,
              order: 'created_at.desc',
              limit: '1',
            });
            const mood = checkins[0]?.mood ?? 'steady';
            const insertedBrief = await database.insert<{ id: string }>('briefs', [
              {
                user_id: req.user!.sub,
                slot_id: slot.id,
                draft_text:
                  `Pre-session note for ${req.user!.display_name}: recent check-in felt '${mood}'. Ready for an initial listening conversation.`.slice(
                    0,
                    500,
                  ),
                status: 'draft',
                created_at: now.toISOString(),
              },
            ]);
            if (!insertedBrief[0]) throw new Error('supabase_empty_response');
            await database.insert('notifications', [
              {
                user_id: req.user!.sub,
                kind: 'brief_ready',
                title: 'Review your pre-session brief',
                body: 'You can edit, approve, or withhold this note before it is shared with your counsellor.',
                created_at: now.toISOString(),
              },
            ]);
            await database.rpc('append_audit', {
              p_actor_ref: 'system:scheduler',
              p_action: 'brief.drafted',
              p_entity_type: 'brief',
              p_entity_id: insertedBrief[0].id,
              p_metadata: { slot_id: slot.id },
              p_occurred_at: now.toISOString(),
            });
          }
        }
        res.json(result);
        return;
      }
      const out = await withStudentState(req.user!.sub, true, () =>
        store.acceptOffer(req.user!.sub, String(req.params.id)),
      );
      if (!out.ok) {
        res.status(409).json({ detail: out.error || 'offer_expired' });
        return;
      }
      res.json(out);
    } catch (err) {
      const msg = (err as Error).message;
      res.status(msg.startsWith('supabase_') ? 503 : 404).json({ detail: msg });
    }
  });

  app.post('/api/offers/:id/decline', requireAuth, async (req: AuthedRequest, res) => {
    try {
      if (!IS_TEST) {
        const offerId = String(req.params.id);
        const offers = await database.select<{ user_id: string }>('offers', {
          select: 'user_id',
          id: `eq.${offerId}`,
          limit: '1',
        });
        if (!offers[0] || offers[0].user_id !== req.user!.sub) {
          res.status(404).json({ detail: 'offer_not_found' });
          return;
        }
        const result = await database.rpc<{ ok: boolean; error?: string }>(
          'decline_or_expire_offer',
          {
            p_offer_id: offerId,
            p_action: 'declined',
            p_now: store.clock.now().toISOString(),
            p_ttl_seconds: store.clock.offerTtlSeconds(),
          },
        );
        if (!result.ok) {
          res.status(409).json({ detail: result.error || 'offer_not_pending' });
          return;
        }
        res.json(result);
        return;
      }
      const out = await withStudentState(req.user!.sub, true, () =>
        store.declineOrExpireOffer(String(req.params.id), 'declined', req.user!.sub),
      );
      if (!out.ok) {
        res.status(409).json({ detail: out.error || 'offer_not_pending' });
        return;
      }
      res.json(out);
    } catch (err) {
      const msg = (err as Error).message;
      res.status(msg.startsWith('supabase_') ? 503 : 404).json({ detail: msg });
    }
  });

  app.get('/api/notifications', requireAuth, async (req: AuthedRequest, res) => {
    const uid = req.user!.sub;
    try {
      const items = await withStudentState(uid, false, () =>
        store.notifications
          .filter((n) => n.user_id === uid)
          .sort((a, b) => b.created_at.getTime() - a.created_at.getTime())
          .map((n) => ({
            id: n.id,
            kind: n.kind,
            title: n.title,
            body: n.body,
            read_at: n.read_at ? n.read_at.toISOString() : null,
            created_at: n.created_at.toISOString(),
          })),
      );
      res.json({ notifications: items });
    } catch (error) {
      res.status(503).json({ detail: (error as Error).message });
    }
  });

  app.post('/api/notifications/:id/read', requireAuth, async (req: AuthedRequest, res) => {
    try {
      const found = await withStudentState(req.user!.sub, true, () => {
        const notif = store.notifications.find(
          (item) => item.id === String(req.params.id) && item.user_id === req.user!.sub,
        );
        if (!notif) return false;
        notif.read_at = store.clock.now();
        return true;
      });
      if (!found) {
        res.status(404).json({ detail: 'notification_not_found' });
        return;
      }
      res.json({ read: true });
    } catch (error) {
      res.status(503).json({ detail: (error as Error).message });
    }
  });

  app.get('/api/support-items', async (_req, res) => {
    if (database.configured) {
      try {
        res.json({ items: await database.supportItems() });
      } catch {
        res.status(503).json({ detail: 'support_directory_unavailable' });
      }
      return;
    }
    if (IS_PRODUCTION) {
      res.status(503).json({ detail: 'supabase_not_configured' });
      return;
    }
    res.json({ items: [...store.supportItems].sort((a, b) => a.sort_order - b.sort_order) });
  });

  app.get('/api/adviser/slots', requireAuth, requireAdviserRole, async (_req, res) => {
    try {
      if (!database.configured) throw new Error('supabase_not_configured');
      res.json({ slots: await database.slots() });
    } catch (error) {
      const code = (error as Error).message;
      res.status(503).json({
        detail: code.startsWith('supabase_request_failed_') ? 'schedule_unavailable' : code,
      });
    }
  });

  app.post('/api/adviser/slots', requireAuth, requireAdviserRole, async (req, res) => {
    try {
      if (!database.configured) throw new Error('supabase_not_configured');
      const slot = validateSlot(req.body);
      res.status(201).json({ slot: await database.saveSlot(slot) });
    } catch (error) {
      const code = (error as Error).message;
      res.status(code === 'invalid_slot' ? 422 : 503).json({ detail: code });
    }
  });

  app.put('/api/adviser/slots/:id', requireAuth, requireAdviserRole, async (req, res) => {
    try {
      if (!database.configured) throw new Error('supabase_not_configured');
      const slot = validateSlot(req.body);
      res.json({ slot: await database.saveSlot({ ...slot, id: String(req.params.id) }) });
    } catch (error) {
      const code = (error as Error).message;
      res
        .status(code === 'invalid_slot' ? 422 : code === 'slot_not_editable' ? 409 : 503)
        .json({ detail: code });
    }
  });

  app.delete('/api/adviser/slots/:id', requireAuth, requireAdviserRole, async (req, res) => {
    try {
      if (!database.configured) throw new Error('supabase_not_configured');
      await database.deleteSlot(String(req.params.id));
      res.json({ deleted: true });
    } catch (error) {
      const code = (error as Error).message;
      res.status(code === 'slot_not_editable' ? 409 : 503).json({ detail: code });
    }
  });

  app.post('/api/adviser/support-items', requireAuth, requireAdviserRole, async (req, res) => {
    try {
      if (!database.configured) throw new Error('supabase_not_configured');
      const item = validateSupportItem(req.body);
      res.status(201).json({ item: await database.saveSupportItem(item) });
    } catch (error) {
      const code = (error as Error).message;
      res.status(code === 'invalid_support_item' ? 422 : 503).json({ detail: code });
    }
  });

  app.put('/api/adviser/support-items/:id', requireAuth, requireAdviserRole, async (req, res) => {
    try {
      if (!database.configured) throw new Error('supabase_not_configured');
      const item = validateSupportItem(req.body);
      res.json({ item: await database.saveSupportItem({ ...item, id: String(req.params.id) }) });
    } catch (error) {
      const code = (error as Error).message;
      res.status(code === 'invalid_support_item' ? 422 : 503).json({ detail: code });
    }
  });

  app.delete(
    '/api/adviser/support-items/:id',
    requireAuth,
    requireAdviserRole,
    async (req, res) => {
      try {
        if (!database.configured) throw new Error('supabase_not_configured');
        await database.deleteSupportItem(String(req.params.id));
        res.json({ deleted: true });
      } catch (error) {
        res.status(503).json({ detail: (error as Error).message });
      }
    },
  );

  app.get('/api/briefs/current', requireAuth, async (req: AuthedRequest, res) => {
    const uid = req.user!.sub;
    try {
      const brief = await withStudentState(uid, false, () => {
        const all = Array.from(store.briefs.values()).filter((item) => item.user_id === uid);
        const latest = all.length ? all[all.length - 1] : null;
        return latest ? store.serializeBrief(latest) : null;
      });
      res.json({ brief });
    } catch (error) {
      res.status(503).json({ detail: (error as Error).message });
    }
  });

  app.get('/api/briefs/:id', requireAuth, async (req: AuthedRequest, res) => {
    try {
      const brief = await withStudentState(req.user!.sub, false, () => {
        const item = store.briefs.get(String(req.params.id));
        return item?.user_id === req.user!.sub ? store.serializeBrief(item) : null;
      });
      if (!brief) {
        res.status(404).json({ detail: 'brief_not_found' });
        return;
      }
      res.json({ brief });
    } catch (error) {
      res.status(503).json({ detail: (error as Error).message });
    }
  });

  app.put('/api/briefs/:id', requireAuth, async (req: AuthedRequest, res) => {
    const draftText = String(req.body?.draft_text || '');
    if (draftText.trim().length < 5 || draftText.length > 500) {
      res.status(422).json({ detail: 'draft_text_5_to_500' });
      return;
    }
    try {
      res.json(
        await withStudentState(req.user!.sub, true, () =>
          store.updateBrief(req.user!.sub, String(req.params.id), draftText),
        ),
      );
    } catch (err) {
      const msg = (err as Error).message;
      const status = msg.startsWith('supabase_')
        ? 503
        : msg === 'approved_text_immutable'
          ? 409
          : 404;
      res.status(status).json({ detail: msg });
    }
  });

  app.post('/api/briefs/:id/approve', requireAuth, async (req: AuthedRequest, res) => {
    try {
      res.json(
        await withStudentState(req.user!.sub, true, () =>
          store.approveBrief(req.user!.sub, String(req.params.id)),
        ),
      );
    } catch (err) {
      const msg = (err as Error).message;
      const status = msg.startsWith('supabase_')
        ? 503
        : msg === 'approved_text_immutable'
          ? 409
          : 404;
      res.status(status).json({ detail: msg });
    }
  });

  app.post('/api/briefs/:id/withhold', requireAuth, async (req: AuthedRequest, res) => {
    try {
      const brief = await withStudentState(req.user!.sub, true, () =>
        store.withholdBrief(req.user!.sub, String(req.params.id)),
      );
      res.json({ brief });
    } catch (err) {
      const msg = (err as Error).message;
      const status = msg.startsWith('supabase_')
        ? 503
        : msg === 'approved_text_immutable'
          ? 409
          : 404;
      res.status(status).json({ detail: msg });
    }
  });

  app.post('/api/waitlist/withdraw', requireAuth, async (req: AuthedRequest, res) => {
    const reason = req.body?.reason ? String(req.body.reason).slice(0, 280) : null;
    try {
      if (!IS_TEST) {
        const out = await database.rpc<Record<string, unknown>>('withdraw_waitlist', {
          p_user_id: req.user!.sub,
          p_reason: reason,
          p_now: store.clock.now().toISOString(),
          p_ttl_seconds: store.clock.offerTtlSeconds(),
        });
        res.json(out);
        return;
      }
      const out = await withStudentState(req.user!.sub, true, () =>
        store.withdrawWaitlist(req.user!.sub, reason),
      );
      res.json(out);
    } catch (error) {
      res.status(503).json({ detail: (error as Error).message });
    }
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
  app.get(
    '/api/adviser/queue',
    requireAuth,
    requireAdviserRole,
    async (req: AuthedRequest, res) => {
      const category = req.query.category ? String(req.query.category) : undefined;
      try {
        res.json(await withAdviserState(null, false, () => store.getAdviserQueue(category)));
      } catch (error) {
        res.status(503).json({ detail: (error as Error).message });
      }
    },
  );

  app.get(
    '/api/adviser/requests/:id',
    requireAuth,
    requireAdviserRole,
    async (req: AuthedRequest, res) => {
      try {
        const requestId = String(req.params.id);
        const userId = IS_TEST ? null : await getRequestOwner(requestId);
        res.json(
          await withAdviserState(userId, false, () => store.getAdviserRequestDetail(requestId)),
        );
      } catch (err) {
        const msg = (err as Error).message;
        res.status(msg.startsWith('supabase_') ? 503 : 404).json({ detail: msg });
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
        const requestId = String(req.params.id);
        const userId = IS_TEST ? null : await getRequestOwner(requestId);
        const out = await withAdviserState(userId, true, () =>
          store.approveWaitlistByAdviser(req.user!.student_ref, requestId, {
            priority,
            internalNotes,
          }),
        );
        res.json(out);
      } catch (err) {
        const msg = (err as Error).message;
        const status = msg.startsWith('supabase_') ? 503 : msg === 'request_not_found' ? 404 : 409;
        res.status(status).json({ detail: msg });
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
        const requestId = String(req.params.id);
        const userId = IS_TEST ? null : await getRequestOwner(requestId);
        res.json(
          await withAdviserState(userId, true, () =>
            store.setPriorityByAdviser(req.user!.student_ref, requestId, priority, internalNotes),
          ),
        );
      } catch (err) {
        const msg = (err as Error).message;
        res.status(msg.startsWith('supabase_') ? 503 : 404).json({ detail: msg });
      }
    },
  );

  app.post(
    '/api/adviser/requests/:id/offer-resource',
    requireAuth,
    requireAdviserRole,
    async (req: AuthedRequest, res) => {
      const supportItemId = String(req.body?.support_item_id || '');
      if (!supportItemId) {
        res.status(422).json({ detail: 'support_item_id_required' });
        return;
      }
      try {
        const requestId = String(req.params.id);
        const items = IS_TEST ? store.supportItems : await database.supportItems();
        const item = items.find(
          (supportItem) => supportItem.id === supportItemId && !supportItem.is_placeholder,
        );
        if (!item) {
          res.status(404).json({ detail: 'support_item_not_found' });
          return;
        }
        const userId = IS_TEST ? null : await getRequestOwner(requestId);
        const result = await withAdviserState(userId, true, () =>
          store.offerResourceByAdviser(req.user!.student_ref, requestId, item),
        );
        res.json(result);
      } catch (err) {
        const msg = (err as Error).message;
        const status = msg.startsWith('supabase_') ? 503 : msg === 'request_not_found' ? 404 : 409;
        res.status(status).json({ detail: msg });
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
        const requestId = String(req.params.id);
        const userId = IS_TEST ? null : await getRequestOwner(requestId);
        res.json(
          await withAdviserState(userId, true, () =>
            store.requestClarificationByAdviser(
              req.user!.student_ref,
              requestId,
              clarificationNote,
              internalNotes,
            ),
          ),
        );
      } catch (err) {
        const msg = (err as Error).message;
        const status = msg.startsWith('supabase_')
          ? 503
          : msg === 'clarification_note_5_to_280'
            ? 422
            : 404;
        res.status(status).json({ detail: msg });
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
        const taskId = String(req.params.id);
        const userId = IS_TEST ? null : await getTaskOwner(taskId);
        const updated = await withAdviserState(userId, true, () =>
          store.updateAdviserTask(req.user!.student_ref, taskId, {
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
          }),
        );
        res.json({ task: updated });
      } catch (err) {
        const msg = (err as Error).message;
        const status = msg.startsWith('supabase_')
          ? 503
          : msg === 'follow_up_note_required_to_resolve'
            ? 422
            : 404;
        res.status(status).json({ detail: msg });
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

  if (!IS_PRODUCTION) {
    setInterval(() => {
      store.runSchedulerTick().catch((error: unknown) => {
        console.error('In-memory demo scheduler failed:', error);
      });
    }, SN_POLL_SECONDS * 1000);
  }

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
