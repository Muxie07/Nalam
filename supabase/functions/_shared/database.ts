export type JsonRecord = Record<string, unknown>;

export interface DatabaseConfig {
  url: string;
  serviceKey: string;
}

export class SupabaseRest {
  private readonly baseUrl: string;
  private readonly serviceKey: string;

  constructor(
    config: DatabaseConfig,
    private readonly request: typeof fetch = fetch,
  ) {
    this.baseUrl = config.url.replace(/\/$/, '');
    this.serviceKey = config.serviceKey;
    if (!this.baseUrl || !this.serviceKey)
      throw new Error('Supabase REST configuration is incomplete.');
  }

  async select<T extends JsonRecord>(table: string, query: Record<string, string>): Promise<T[]> {
    return await this.call<T[]>(`/rest/v1/${table}?${new URLSearchParams(query)}`, {
      method: 'GET',
    });
  }

  async selectOne<T extends JsonRecord>(
    table: string,
    query: Record<string, string>,
  ): Promise<T | null> {
    const rows = await this.select<T>(table, { ...query, limit: '2' });
    if (rows.length > 1) throw new Error(`Expected at most one ${table} row.`);
    return rows[0] ?? null;
  }

  async insert<T extends JsonRecord>(table: string, body: JsonRecord): Promise<T> {
    const rows = await this.call<T[]>(`/rest/v1/${table}`, {
      method: 'POST',
      headers: { Prefer: 'return=representation' },
      body: JSON.stringify(body),
    });
    if (!rows[0]) throw new Error(`Insert into ${table} returned no row.`);
    return rows[0];
  }

  async upsert(table: string, conflictColumn: string, body: JsonRecord): Promise<void> {
    const response = await this.request(
      `${this.baseUrl}/rest/v1/${table}?on_conflict=${encodeURIComponent(conflictColumn)}`,
      {
        method: 'POST',
        headers: {
          apikey: this.serviceKey,
          Authorization: `Bearer ${this.serviceKey}`,
          'Content-Type': 'application/json',
          Prefer: 'resolution=merge-duplicates,return=minimal',
        },
        body: JSON.stringify(body),
      },
    );
    if (!response.ok) throw new Error(`Supabase upsert failed with status ${response.status}.`);
  }

  async rpc<T>(functionName: string, arguments_: JsonRecord): Promise<T> {
    return await this.call<T>(`/rest/v1/rpc/${functionName}`, {
      method: 'POST',
      body: JSON.stringify(arguments_),
    });
  }

  async update(table: string, query: Record<string, string>, body: JsonRecord): Promise<void> {
    await this.call(`/rest/v1/${table}?${new URLSearchParams(query)}`, {
      method: 'PATCH',
      headers: { Prefer: 'return=minimal' },
      body: JSON.stringify(body),
    });
  }

  async remove(table: string, query: Record<string, string>): Promise<void> {
    await this.call(`/rest/v1/${table}?${new URLSearchParams(query)}`, {
      method: 'DELETE',
      headers: { Prefer: 'return=minimal' },
    });
  }

  private async call<T = void>(path: string, init: RequestInit): Promise<T> {
    const response = await this.request(`${this.baseUrl}${path}`, {
      ...init,
      headers: {
        apikey: this.serviceKey,
        Authorization: `Bearer ${this.serviceKey}`,
        'Content-Type': 'application/json',
        ...init.headers,
      },
    });
    if (!response.ok)
      throw new Error(`Supabase REST request failed with status ${response.status}.`);
    if (response.status === 204 || init.method === 'PATCH' || init.method === 'DELETE')
      return undefined as T;
    return (await response.json()) as T;
  }
}
