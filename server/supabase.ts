export interface SupabaseUserProfile {
  id: string;
  student_ref: string;
  display_name: string;
  email: string;
  role: 'student' | 'adviser' | 'demo_admin';
  is_minor: boolean;
}

export interface SupabaseSlot {
  id: string;
  counsellor_label: string;
  starts_at: string;
  ends_at: string;
  day_of_week: number;
  block_code: 'morning' | 'midday' | 'afternoon';
  status: 'open' | 'held' | 'booked' | 'released';
  held_by_user_id: string | null;
  booked_by_user_id: string | null;
  sn_slot_id: string | null;
}

export interface SupabaseSupportItem {
  id: string;
  category: 'urgent' | 'wellbeing' | 'academic' | 'finance' | 'accommodation' | 'peer' | 'other';
  title: string;
  description: string;
  contact_label: string;
  contact_value: string;
  is_urgent: boolean;
  is_placeholder: boolean;
  sort_order: number;
}

export class SupabaseRest {
  private readonly baseUrl: string;
  private readonly serverKey: string;
  private readonly legacyAuthorization: string | null;

  constructor(
    url = process.env.SUPABASE_URL || '',
    serverKey = process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY || '',
    private readonly fetcher: typeof fetch = fetch,
  ) {
    this.baseUrl = url.replace(/\/+$/, '');
    this.serverKey = serverKey;
    this.legacyAuthorization = serverKey.startsWith('eyJ') ? `Bearer ${serverKey}` : null;
  }

  get configured(): boolean {
    return Boolean(this.baseUrl && this.serverKey);
  }

  private async request<T>(
    tableOrRpc: string,
    options: { method?: string; query?: URLSearchParams; body?: unknown; prefer?: string } = {},
  ): Promise<T> {
    if (!this.configured) throw new Error('supabase_not_configured');
    const url = new URL(`${this.baseUrl}/rest/v1/${tableOrRpc}`);
    if (options.query) url.search = options.query.toString();
    let response: Response;
    try {
      response = await this.fetcher(url, {
        method: options.method || 'GET',
        headers: {
          apikey: this.serverKey,
          ...(this.legacyAuthorization ? { Authorization: this.legacyAuthorization } : {}),
          'Content-Type': 'application/json',
          ...(options.prefer ? { Prefer: options.prefer } : {}),
        },
        ...(options.body === undefined ? {} : { body: JSON.stringify(options.body) }),
      });
    } catch {
      throw new Error('supabase_unavailable');
    }
    if (!response.ok) throw new Error(`supabase_request_failed_${response.status}`);
    if (response.status === 204) return undefined as T;
    return (await response.json()) as T;
  }

  select<T>(table: string, query: Record<string, string>): Promise<T[]> {
    return this.request<T[]>(table, { query: new URLSearchParams(query) });
  }

  insert<T>(table: string, rows: unknown, select = '*'): Promise<T[]> {
    return this.request<T[]>(table, {
      method: 'POST',
      query: new URLSearchParams({ select }),
      body: rows,
      prefer: 'return=representation',
    });
  }

  upsert<T>(table: string, rows: unknown, conflictColumns: string, select = '*'): Promise<T[]> {
    return this.request<T[]>(table, {
      method: 'POST',
      query: new URLSearchParams({ select, on_conflict: conflictColumns }),
      body: rows,
      prefer: 'resolution=merge-duplicates,return=representation',
    });
  }

  update<T>(table: string, filters: Record<string, string>, patch: unknown): Promise<T[]> {
    return this.request<T[]>(table, {
      method: 'PATCH',
      query: new URLSearchParams({ ...filters, select: '*' }),
      body: patch,
      prefer: 'return=representation',
    });
  }

  delete<T>(table: string, filters: Record<string, string>, select = 'id'): Promise<T[]> {
    return this.request<T[]>(table, {
      method: 'DELETE',
      query: new URLSearchParams({ ...filters, select }),
      prefer: 'return=representation',
    });
  }

  rpc<T>(functionName: string, args: Record<string, unknown>): Promise<T> {
    return this.request<T>(`rpc/${functionName}`, { method: 'POST', body: args });
  }

  async profiles(): Promise<SupabaseUserProfile[]> {
    const query = new URLSearchParams({
      select: 'id,student_ref,display_name,email,role,is_minor',
      role: 'in.(student,adviser)',
      order: 'role.asc,display_name.asc',
    });
    return this.request<SupabaseUserProfile[]>('users', { query });
  }

  async profileByRef(studentRef: string): Promise<SupabaseUserProfile | null> {
    const query = new URLSearchParams({
      select: 'id,student_ref,display_name,email,role,is_minor',
      student_ref: `eq.${studentRef}`,
      limit: '1',
    });
    return (await this.request<SupabaseUserProfile[]>('users', { query }))[0] || null;
  }

  async supportItems(): Promise<SupabaseSupportItem[]> {
    const query = new URLSearchParams({ select: '*', order: 'sort_order.asc,title.asc' });
    return this.request<SupabaseSupportItem[]>('support_items', { query });
  }

  async saveSupportItem(
    item: Partial<SupabaseSupportItem> &
      Pick<
        SupabaseSupportItem,
        'category' | 'title' | 'description' | 'contact_label' | 'contact_value'
      >,
  ): Promise<SupabaseSupportItem> {
    const query = new URLSearchParams({ select: '*' });
    const result = await this.request<SupabaseSupportItem[]>('support_items', {
      method: item.id ? 'PATCH' : 'POST',
      query: item.id
        ? new URLSearchParams({ ...Object.fromEntries(query), id: `eq.${item.id}` })
        : query,
      body: item,
      prefer: 'return=representation',
    });
    if (!result[0]) throw new Error('supabase_empty_response');
    return result[0];
  }

  async deleteSupportItem(id: string): Promise<void> {
    await this.request('support_items', {
      method: 'DELETE',
      query: new URLSearchParams({ id: `eq.${id}` }),
      prefer: 'return=minimal',
    });
  }

  async slots(): Promise<SupabaseSlot[]> {
    const query = new URLSearchParams({
      select: '*',
      order: 'starts_at.asc',
    });
    return this.request<SupabaseSlot[]>('slots', { query });
  }

  async saveSlot(
    slot: Partial<SupabaseSlot> &
      Pick<
        SupabaseSlot,
        'counsellor_label' | 'starts_at' | 'ends_at' | 'day_of_week' | 'block_code'
      >,
  ): Promise<SupabaseSlot> {
    const query = new URLSearchParams({ select: '*' });
    const result = await this.request<SupabaseSlot[]>('slots', {
      method: slot.id ? 'PATCH' : 'POST',
      query: slot.id
        ? new URLSearchParams({
            ...Object.fromEntries(query),
            id: `eq.${slot.id}`,
            status: 'eq.open',
          })
        : query,
      body: slot.id ? slot : { ...slot, status: 'open' },
      prefer: 'return=representation',
    });
    if (!result[0]) throw new Error('slot_not_editable');
    return result[0];
  }

  async deleteSlot(id: string): Promise<void> {
    const query = new URLSearchParams({ id: `eq.${id}`, status: 'eq.open' });
    const result = await this.request<SupabaseSlot[]>('slots', {
      method: 'DELETE',
      query: new URLSearchParams({ ...Object.fromEntries(query), select: 'id' }),
      prefer: 'return=representation',
    });
    if (!result.length) throw new Error('slot_not_editable');
  }
}
