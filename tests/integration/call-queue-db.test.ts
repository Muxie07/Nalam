// The outbound call queue on real Postgres (PGlite, all migrations applied): per-tenant cap from
// settings, claims, retries with backoff, one open job and one active call per contact, slot
// expiry and heartbeat, and row-level security.
//
// PGlite serves one connection, so "concurrent" dispatchers here run their transactions one
// after another. That proves the cap and the no-double-claim rules across racing dispatchers;
// true lock contention (SKIP LOCKED skipping a row another session holds) needs a multi-
// connection Postgres and is listed as unverified in docs/SCALING.md.
import type { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { migratedDatabase } from '../fixtures/migrated-db';

const A = '11111111-1111-4111-8111-111111111111';
const B = '22222222-2222-4222-8222-222222222222';
const FROM = '+15005550006';

let db: PGlite;

interface Claim {
  job_id: string;
  call_id: string;
  user_id: string;
  contact_id: string;
  to_number: string;
  attempt: number;
}

const contactId = (user: string, n: number) =>
  `${user.slice(0, 8)}-0000-4000-8000-${String(n).padStart(12, '0')}`;

async function addContacts(user: string, count: number) {
  for (let n = 1; n <= count; n += 1)
    await db.exec(`insert into public.contacts (id, name, phone, consent_to_call, user_id)
      values ('${contactId(user, n)}', 'Contact ${n}', '+9190000${String(n).padStart(5, '0')}', true, '${user}')`);
}

async function enqueue(user: string, ids: string[]) {
  const { rows } = await db.query<{ contact_id: string; created: boolean; job_status: string }>(
    `select * from public.enqueue_call_jobs($1, $2::uuid[])`,
    [user, ids],
  );
  return rows;
}

async function claim(limit = 50, user: string | null = null): Promise<Claim[]> {
  const { rows } = await db.query<Claim>(
    `select * from public.claim_call_jobs($1, $2, 'Charon', $3)`,
    [limit, FROM, user],
  );
  return rows;
}

const one = async <T>(sql: string, params: unknown[] = []) =>
  (await db.query<T>(sql, params)).rows[0];
const job = (id: string) =>
  one<{ status: string; attempts: number; wait_min: number; call_id: string | null }>(
    `select status, attempts, call_id,
       round(extract(epoch from next_attempt_at - now()) / 60)::int as wait_min
     from public.call_jobs where id = $1`,
    [id],
  );
const endCall = (callId: string, status: string, extra = '') =>
  db.exec(
    `update public.calls set status = '${status}', ended_at = now() ${extra} where id = '${callId}'`,
  );
const makeReady = (jobId: string) =>
  db.exec(
    `update public.call_jobs set next_attempt_at = now() - interval '1 second' where id = '${jobId}'`,
  );

beforeAll(async () => {
  db = await migratedDatabase();
}, 120_000);

afterAll(async () => db?.close());

beforeEach(async () => {
  await db.exec(`delete from public.call_jobs; delete from public.outbound_call_slots;
    delete from public.calls; delete from public.contacts; delete from public.settings;
    delete from auth.users;
    insert into auth.users values ('${A}'), ('${B}');`);
});

describe('call queue: cap and claims', () => {
  it('queues everything, claims only the default 3, and keeps the rest queued', async () => {
    await addContacts(A, 5);
    const queued = await enqueue(
      A,
      [1, 2, 3, 4, 5].map((n) => contactId(A, n)),
    );
    expect(queued.every((row) => row.created && row.job_status === 'queued')).toBe(true);
    const claimed = await claim();
    expect(claimed).toHaveLength(3);
    expect(new Set(claimed.map((c) => c.contact_id)).size).toBe(3);
    expect(claimed.every((c) => c.attempt === 1 && c.to_number.startsWith('+91'))).toBe(true);
    const counts = await one<{ active: number; slots: number; waiting: number }>(
      `select (select count(*)::int from public.calls where status = 'active') as active,
              (select count(*)::int from public.outbound_call_slots) as slots,
              (select count(*)::int from public.call_jobs where status = 'queued') as waiting`,
    );
    expect(counts).toEqual({ active: 3, slots: 3, waiting: 2 });
    expect(await claim()).toEqual([]);
  });

  it('follows a changed cap at once and rejects caps outside 1..100', async () => {
    await addContacts(A, 8);
    await enqueue(
      A,
      [1, 2, 3, 4, 5, 6, 7, 8].map((n) => contactId(A, n)),
    );
    await db.exec(`insert into public.settings (user_id, max_concurrent_calls) values ('${A}', 1)`);
    expect(await claim()).toHaveLength(1);
    await db.exec(`update public.settings set max_concurrent_calls = 6 where user_id = '${A}'`);
    expect(await claim()).toHaveLength(5);
    await expect(
      db.exec(`update public.settings set max_concurrent_calls = 0 where user_id = '${A}'`),
    ).rejects.toThrow(/check constraint/);
    await expect(
      db.exec(`update public.settings set max_concurrent_calls = 101 where user_id = '${A}'`),
    ).rejects.toThrow(/check constraint/);
  });

  it('applies the same setting to reserve_outbound_call_slot', async () => {
    await db.exec(`insert into public.settings (user_id, max_concurrent_calls) values ('${A}', 2)`);
    const reserve = async () =>
      (
        await one<{ ok: boolean }>(
          `select public.reserve_outbound_call_slot($1, gen_random_uuid(), 600) as ok`,
          [A],
        )
      ).ok;
    expect([await reserve(), await reserve(), await reserve()]).toEqual([true, true, false]);
  });

  it('never lets racing dispatchers exceed the cap or claim a job twice', async () => {
    await addContacts(A, 10);
    await addContacts(B, 10);
    await db.exec(`insert into public.settings (user_id, max_concurrent_calls)
      values ('${A}', 4), ('${B}', 2)`);
    await enqueue(
      A,
      Array.from({ length: 10 }, (_, i) => contactId(A, i + 1)),
    );
    await enqueue(
      B,
      Array.from({ length: 10 }, (_, i) => contactId(B, i + 1)),
    );
    const rounds = await Promise.all([claim(3), claim(3), claim(3), claim(3), claim(50, B)]);
    const all = rounds.flat();
    expect(all.filter((c) => c.user_id === A)).toHaveLength(4);
    expect(all.filter((c) => c.user_id === B)).toHaveLength(2);
    expect(new Set(all.map((c) => c.job_id)).size).toBe(all.length);
    expect(new Set(all.map((c) => c.contact_id)).size).toBe(all.length);
  });

  it('limits a claim to one tenant when asked', async () => {
    await addContacts(A, 2);
    await addContacts(B, 2);
    await enqueue(A, [contactId(A, 1), contactId(A, 2)]);
    await enqueue(B, [contactId(B, 1), contactId(B, 2)]);
    const claimed = await claim(10, B);
    expect(claimed.map((c) => c.user_id)).toEqual([B, B]);
  });
});

describe('call queue: one call per contact and consent', () => {
  it('queues a contact once, and skips one that is already on a call', async () => {
    await addContacts(A, 2);
    expect((await enqueue(A, [contactId(A, 1)]))[0].created).toBe(true);
    const again = await enqueue(A, [contactId(A, 1)]);
    expect(again).toHaveLength(1);
    expect(again[0].created).toBe(false);
    // A call started outside the queue (e.g. an older path) blocks this contact's job.
    await db.exec(`insert into public.calls (contact_id, status, user_id)
      values ('${contactId(A, 2)}', 'active', '${A}')`);
    await enqueue(A, [contactId(A, 2)]);
    const claimed = await claim();
    expect(claimed.map((c) => c.contact_id)).toEqual([contactId(A, 1)]);
  });

  it('never queues contacts without consent, sample contacts or another tenant’s contacts', async () => {
    await addContacts(A, 1);
    await addContacts(B, 1);
    await db.exec(`insert into public.contacts (id, name, phone, consent_to_call, user_id)
      values ('${contactId(A, 9)}', 'No consent', '+919999999999', false, '${A}')`);
    const rows = await enqueue(A, [contactId(A, 1), contactId(A, 9), contactId(B, 1)]);
    expect(rows.map((row) => row.contact_id)).toEqual([contactId(A, 1)]);
  });

  it('cancels a queued job whose contact withdrew consent before it was dialled', async () => {
    await addContacts(A, 1);
    const [row] = await enqueue(A, [contactId(A, 1)]);
    await db.exec(
      `update public.contacts set consent_to_call = false where id = '${contactId(A, 1)}'`,
    );
    expect(await claim()).toEqual([]);
    const after = await one<{ status: string; last_error: string; id: string }>(
      `select status, last_error, id from public.call_jobs where contact_id = $1`,
      [row.contact_id],
    );
    expect(after.status).toBe('cancelled');
    expect(after.last_error).toBe('consent_withdrawn');
  });
});

describe('call queue: retries', () => {
  it('retries no-answer with 5 then 10 minute backoff and stops after 3 attempts', async () => {
    await addContacts(A, 1);
    await enqueue(A, [contactId(A, 1)]);
    let [c] = await claim();
    await endCall(c.call_id, 'no_answer');
    expect(await job(c.job_id)).toMatchObject({ status: 'queued', attempts: 1, wait_min: 5 });
    // Not before the backoff.
    expect(await claim()).toEqual([]);
    await makeReady(c.job_id);
    [c] = await claim();
    expect(c.attempt).toBe(2);
    await endCall(c.call_id, 'failed');
    expect(await job(c.job_id)).toMatchObject({ status: 'queued', attempts: 2, wait_min: 10 });
    await makeReady(c.job_id);
    [c] = await claim();
    expect(c.attempt).toBe(3);
    await endCall(c.call_id, 'no_answer');
    expect(await job(c.job_id)).toMatchObject({ status: 'failed', attempts: 3 });
    await db.exec(`update public.call_jobs set next_attempt_at = now() - interval '1 hour'`);
    expect(await claim()).toEqual([]);
    // The slot was freed each time.
    expect(
      (await one<{ n: number }>('select count(*)::int as n from public.outbound_call_slots')).n,
    ).toBe(0);
  });

  it.each([
    ['a completed call', 'completed', ''],
    ['a failed call after the caller declined', 'failed', ", consent_status = 'declined'"],
    ['a failed call after consent was given', 'failed', ", consent_status = 'given'"],
    ['a failed call with a danger sign', 'failed', ', urgent = true'],
    ['a call with an outcome', 'failed', ", outcome = 'abusive'"],
  ])('never calls again after %s', async (_label, status, extra) => {
    await addContacts(A, 1);
    await enqueue(A, [contactId(A, 1)]);
    const [c] = await claim();
    await endCall(c.call_id, status, extra);
    expect((await job(c.job_id)).status).toBe('done');
  });

  it('stops at once on a permanent provider error, retries a temporary one', async () => {
    await addContacts(A, 2);
    await enqueue(A, [contactId(A, 1), contactId(A, 2)]);
    const [first, second] = await claim();
    await db.query(`select public.record_call_job_error($1, 'twilio_21211', true)`, [first.job_id]);
    await endCall(first.call_id, 'failed');
    await db.query(`select public.record_call_job_error($1, 'twilio_http_503', false)`, [
      second.job_id,
    ]);
    await endCall(second.call_id, 'failed');
    expect((await job(first.job_id)).status).toBe('failed');
    expect(await job(second.job_id)).toMatchObject({ status: 'queued', attempts: 1 });
  });

  it('marks a placed call in_call, and settles it as done when it completes', async () => {
    await addContacts(A, 1);
    await enqueue(A, [contactId(A, 1)]);
    const [c] = await claim();
    await db.query('select public.mark_call_job_placed($1)', [c.job_id]);
    expect((await job(c.job_id)).status).toBe('in_call');
    await endCall(c.call_id, 'completed');
    expect((await job(c.job_id)).status).toBe('done');
  });

  it('recovers a job whose call row was deleted', async () => {
    await addContacts(A, 1);
    await enqueue(A, [contactId(A, 1)]);
    const [c] = await claim();
    await db.exec(`delete from public.calls where id = '${c.call_id}'`);
    expect((await job(c.job_id)).call_id).toBeNull();
    await claim();
    expect(await job(c.job_id)).toMatchObject({ status: 'queued', attempts: 1, wait_min: 5 });
  });
});

describe('slot expiry and heartbeat', () => {
  const heartbeat = async (callId: string, ttl = 150) =>
    (
      await one<{ ok: boolean }>('select public.heartbeat_outbound_call_slot($1, $2) as ok', [
        callId,
        ttl,
      ])
    ).ok;
  const slotSeconds = async (callId: string) =>
    (
      await one<{ s: number }>(
        `select round(extract(epoch from expires_at - now()))::int as s
         from public.outbound_call_slots where call_id = $1`,
        [callId],
      )
    )?.s;

  it('starts a queued slot at the call time limit plus 3 minutes', async () => {
    await addContacts(A, 1);
    await db.exec(
      `insert into public.settings (user_id, call_time_limit_seconds) values ('${A}', 240)`,
    );
    await enqueue(A, [contactId(A, 1)]);
    const [c] = await claim();
    expect(await slotSeconds(c.call_id)).toBe(420);
  });

  it('extends a live slot, but never an expired slot or an ended call', async () => {
    await addContacts(A, 2);
    await enqueue(A, [contactId(A, 1), contactId(A, 2)]);
    const [live, dead] = await claim();
    expect(await heartbeat(live.call_id, 150)).toBe(true);
    expect(await slotSeconds(live.call_id)).toBe(150);
    await db.exec(`update public.outbound_call_slots set expires_at = now() - interval '1 second'
      where call_id = '${dead.call_id}'`);
    expect(await heartbeat(dead.call_id)).toBe(false);
    await endCall(live.call_id, 'completed');
    expect(await heartbeat(live.call_id)).toBe(false);
    await expect(heartbeat(dead.call_id, 5)).rejects.toThrow(/invalid_slot_ttl/);
  });

  it('frees the slot of a dead relay, fails its call and requeues the job', async () => {
    await addContacts(A, 4);
    await enqueue(
      A,
      [1, 2, 3, 4].map((n) => contactId(A, n)),
    );
    const claimed = await claim();
    expect(claimed).toHaveLength(3);
    // The relay of the first call died: no heartbeat, the slot runs out.
    await db.exec(`update public.outbound_call_slots set expires_at = now() - interval '1 second'
      where call_id = '${claimed[0].call_id}'`);
    // Contacts queued together are claimed in no fixed order: the one still waiting goes next.
    const waiting = [1, 2, 3, 4]
      .map((n) => contactId(A, n))
      .filter((id) => !claimed.some((c) => c.contact_id === id));
    const next = await claim();
    expect(next.map((c) => c.contact_id)).toEqual(waiting);
    const call = await one<{ status: string }>('select status from public.calls where id = $1', [
      claimed[0].call_id,
    ]);
    expect(call.status).toBe('failed');
    expect(await job(claimed[0].job_id)).toMatchObject({ status: 'queued', wait_min: 5 });
  });
});

describe('call queue row-level security', () => {
  const asUser = async <T>(user: string, sql: string): Promise<T[]> => {
    await db.exec(
      `set role authenticated; select set_config('request.jwt.claim.sub', '${user}', false);`,
    );
    try {
      return (await db.query<T>(sql)).rows;
    } finally {
      await db.exec(`reset role; select set_config('request.jwt.claim.sub', '', false);`);
    }
  };

  it('shows each operator only their own jobs and lets them remove only idle ones', async () => {
    await addContacts(A, 2);
    await addContacts(B, 1);
    await enqueue(A, [contactId(A, 1), contactId(A, 2)]);
    await enqueue(B, [contactId(B, 1)]);
    await claim(1, A);
    const seen = await asUser<{ user_id: string }>(A, 'select user_id from public.call_jobs');
    expect(seen.map((row) => row.user_id)).toEqual([A, A]);
    await asUser(A, 'delete from public.call_jobs');
    const left = await db.query<{ user_id: string; status: string }>(
      'select user_id, status from public.call_jobs order by user_id',
    );
    // A's dialling job and B's job remain; A's queued job was removed.
    expect(left.rows).toEqual([
      { user_id: A, status: 'dialing' },
      { user_id: B, status: 'queued' },
    ]);
    await expect(
      asUser(
        A,
        `insert into public.call_jobs (user_id, contact_id) values ('${A}', '${contactId(A, 1)}')`,
      ),
    ).rejects.toThrow(/permission denied/);
    await expect(asUser(A, `select public.claim_call_jobs(1, '${FROM}')`)).rejects.toThrow(
      /permission denied/,
    );
  });
});
