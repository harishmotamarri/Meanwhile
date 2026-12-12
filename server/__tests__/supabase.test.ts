import { afterEach, describe, expect, it, vi } from 'vitest';
import { SupabaseRest } from '../supabase';

afterEach(() => vi.unstubAllEnvs());

describe('Supabase REST persistence', () => {
  it('fails closed when the server-side service configuration is absent', async () => {
    const fetcher = vi.fn();
    const database = new SupabaseRest('', '', fetcher as typeof fetch);
    await expect(database.supportItems()).rejects.toThrow('supabase_not_configured');
    expect(fetcher).not.toHaveBeenCalled();
  });

  it('reads an empty live directory without substituting demo records', async () => {
    const calls: Array<{ input: RequestInfo | URL; init?: RequestInit }> = [];
    const fetcher: typeof fetch = async (input, init) => {
      calls.push({ input, init });
      return new Response('[]', { status: 200 });
    };
    const database = new SupabaseRest(
      'https://project.supabase.co',
      'sb_secret_server-only',
      fetcher,
    );
    await expect(database.supportItems()).resolves.toEqual([]);
    expect(String(calls[0].input)).toContain('/support_items?');
    expect(new Headers(calls[0].init?.headers).get('apikey')).toBe('sb_secret_server-only');
    expect(new Headers(calls[0].init?.headers).has('Authorization')).toBe(false);
  });

  it('uses the current server-side secret-key environment variable', async () => {
    vi.stubEnv('SUPABASE_URL', 'https://project.supabase.co');
    vi.stubEnv('SUPABASE_SECRET_KEY', 'sb_secret_server-only');
    vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', '');
    const fetcher: typeof fetch = async (_input, init) => {
      expect(new Headers(init?.headers).get('apikey')).toBe('sb_secret_server-only');
      expect(new Headers(init?.headers).has('Authorization')).toBe(false);
      return new Response('[]', { status: 200 });
    };
    const database = new SupabaseRest(undefined, undefined, fetcher);

    expect(database.configured).toBe(true);
    await expect(database.profiles()).resolves.toEqual([]);
  });

  it('limits schedule edits to open slots and sends service credentials only as server headers', async () => {
    const calls: Array<{ input: RequestInfo | URL; init?: RequestInit }> = [];
    const fetcher: typeof fetch = async (input, init) => {
      calls.push({ input, init });
      return new Response(
        JSON.stringify([
          {
            id: 'slot-id',
            counsellor_label: 'Adviser',
            starts_at: '2026-12-14T04:00:00Z',
            ends_at: '2026-12-14T04:50:00Z',
            day_of_week: 1,
            block_code: 'morning',
            status: 'open',
            held_by_user_id: null,
            booked_by_user_id: null,
            sn_slot_id: null,
          },
        ]),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    };
    const database = new SupabaseRest(
      'https://project.supabase.co',
      'eyJ.legacy-service-role-test',
      fetcher,
    );

    await database.saveSlot({
      id: 'slot-id',
      counsellor_label: 'Adviser',
      starts_at: '2026-12-14T04:00:00Z',
      ends_at: '2026-12-14T04:50:00Z',
      day_of_week: 1,
      block_code: 'morning',
    });

    expect(String(calls[0].input)).toContain('id=eq.slot-id');
    expect(String(calls[0].input)).toContain('status=eq.open');
    expect(String(calls[0].input)).not.toContain('legacy-service-role-test');
    expect(new Headers(calls[0].init?.headers).get('Authorization')).toBe(
      'Bearer eyJ.legacy-service-role-test',
    );
  });

  it('calls database workflow RPCs with their typed arguments', async () => {
    let requestUrl = '';
    let requestBody = '';
    const fetcher: typeof fetch = async (input, init) => {
      requestUrl = String(input);
      requestBody = String(init?.body);
      return new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    };
    const database = new SupabaseRest('https://project.supabase.co', 'server-only-key', fetcher);

    await expect(
      database.rpc('withdraw_waitlist', {
        p_user_id: 'user-id',
        p_reason: 'schedule changed',
        p_now: '2026-01-01T00:00:00.000Z',
        p_ttl_seconds: 60,
      }),
    ).resolves.toEqual({ ok: true });

    expect(requestUrl).toContain('/rpc/withdraw_waitlist');
    expect(JSON.parse(requestBody)).toEqual({
      p_user_id: 'user-id',
      p_reason: 'schedule changed',
      p_now: '2026-01-01T00:00:00.000Z',
      p_ttl_seconds: 60,
    });
  });
});
