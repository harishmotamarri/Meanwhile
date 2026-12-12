import { describe, expect, it, vi } from 'vitest';
import { VirtualClock } from '../clock';
import { loadStudentState, persistStudentState } from '../persistence';
import { SnAdapter } from '../snAdapter';
import { MeanwhileStore } from '../store';
import { SupabaseRest } from '../supabase';

const userId = '90000000-0000-4000-8000-000000000001';

describe('Supabase workflow persistence', () => {
  it('hydrates private student workflow data and initializes empty availability from the database', async () => {
    const calls: string[] = [];
    const fetcher: typeof fetch = async (input) => {
      const url = new URL(String(input));
      calls.push(url.toString());
      const table = url.pathname.split('/').pop();
      const rows =
        table === 'users'
          ? [
              {
                id: userId,
                student_ref: 'STU-LIVE',
                display_name: 'Live Student',
                email: 'live@example.test',
                role: 'student',
                is_minor: false,
              },
            ]
          : table === 'requests'
            ? [
                {
                  id: 'request-live',
                  user_id: userId,
                  raw_text: 'private live request wording',
                  safety_flagged: false,
                  status: 'pending_consent',
                  created_at: '2026-01-01T00:00:00.000Z',
                  updated_at: '2026-01-01T00:00:00.000Z',
                },
              ]
            : table === 'request_shares'
              ? [
                  {
                    id: 'share-live',
                    request_id: 'request-live',
                    user_id: userId,
                    recipient_code: 'wellbeing',
                    category: 'wellbeing',
                    draft_text: 'private draft',
                    approved_text: null,
                    status: 'pending_approval',
                    send_to_servicenow: false,
                  },
                ]
              : [];
      return new Response(JSON.stringify(rows), { status: 200 });
    };
    const database = new SupabaseRest('https://project.supabase.co', 'server-only-key', fetcher);
    const store = new MeanwhileStore({
      clock: new VirtualClock(undefined, 'standard'),
      snAdapter: new SnAdapter({ mode: 'mock' }),
    });

    await loadStudentState(database, store, userId);

    expect(store.users.get(userId)?.student_ref).toBe('STU-LIVE');
    expect(store.requests.get('request-live')?.raw_text).toBe('private live request wording');
    expect(store.shares.get('share-live')?.draft_text).toBe('private draft');
    expect(store.getAvailability(userId)).toHaveLength(15);
    expect(
      calls.some((url) => url.includes('/requests?') && url.includes(`user_id=eq.${userId}`)),
    ).toBe(true);
  });

  it('omits private text from adviser hydration and persists changed student rows through upsert', async () => {
    const reads: string[] = [];
    const writes: Array<{ url: string; body: string | undefined; prefer: string | null }> = [];
    const fetcher: typeof fetch = async (input, init) => {
      const url = new URL(String(input));
      if (init?.method !== 'POST') reads.push(url.toString());
      if (init?.method === 'POST') {
        writes.push({
          url: url.toString(),
          body: typeof init.body === 'string' ? init.body : undefined,
          prefer: new Headers(init.headers).get('Prefer'),
        });
      }
      const table = url.pathname.split('/').pop();
      const rows =
        table === 'users'
          ? [
              {
                id: userId,
                student_ref: 'STU-LIVE',
                display_name: 'Live Student',
                email: 'live@example.test',
                role: 'student',
                is_minor: false,
              },
            ]
          : table === 'requests'
            ? [
                {
                  id: 'request-live',
                  user_id: userId,
                  safety_flagged: false,
                  status: 'approved',
                  created_at: '2026-01-01T00:00:00.000Z',
                  updated_at: '2026-01-01T00:00:00.000Z',
                },
              ]
            : table === 'request_shares'
              ? [
                  {
                    id: 'share-live',
                    request_id: 'request-live',
                    user_id: userId,
                    recipient_code: 'wellbeing',
                    category: 'wellbeing',
                    approved_text: 'approved wording',
                    status: 'approved',
                    send_to_servicenow: false,
                  },
                ]
              : [];
      return new Response(JSON.stringify(rows), { status: 200 });
    };
    const database = new SupabaseRest('https://project.supabase.co', 'server-only-key', fetcher);
    const store = new MeanwhileStore({
      clock: new VirtualClock(undefined, 'standard'),
      snAdapter: new SnAdapter({ mode: 'mock' }),
    });
    await loadStudentState(database, store, userId, false);

    expect(store.requests.get('request-live')?.raw_text).toBe('');
    expect(store.shares.get('share-live')?.draft_text).toBe('');
    expect(store.shares.get('share-live')?.approved_text).toBe('approved wording');
    const requestRead = reads.find((url) => url.includes('/requests?'));
    const shareRead = reads.find((url) => url.includes('/request_shares?'));
    expect(requestRead).toBeDefined();
    expect(requestRead).not.toContain('raw_text');
    expect(shareRead).toContain('approved_text');
    expect(shareRead).not.toContain('draft_text');
    store.notifications.push({
      id: 'notification-live',
      user_id: userId,
      kind: 'test',
      title: 'Title',
      body: 'Body',
      read_at: null,
      created_at: new Date('2026-01-02T00:00:00.000Z'),
    });
    await persistStudentState(database, store, userId, store.audit.entries().length, false);

    const requestWrite = writes.find((item) => item.url.includes('/requests?'));
    const shareWrite = writes.find((item) => item.url.includes('/request_shares?'));
    const notificationWrite = writes.find((item) => item.url.includes('/notifications?'));
    expect(requestWrite?.body).not.toContain('raw_text');
    expect(shareWrite?.body).not.toContain('draft_text');
    expect(notificationWrite?.body).toContain('notification-live');
    expect(notificationWrite?.prefer).toContain('resolution=merge-duplicates');
    expect(writes.every((item) => !item.url.includes('server-only-key'))).toBe(true);
  });
});
