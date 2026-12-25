/**
 * Keeps a live call's concurrency slot (outbound_call_slots) from expiring while the relay is
 * alive. The slot starts at the call time limit plus a few minutes; each beat moves its expiry
 * to now + ttl. If the relay dies, beats stop and the slot frees itself within `ttlSeconds`,
 * instead of holding one of the operator's call slots until the original expiry.
 */

/** A beat every 45 s with a 150 s lifetime: two missed beats are tolerated. */
export const SLOT_HEARTBEAT_INTERVAL_MS = 45_000;
export const SLOT_HEARTBEAT_TTL_SECONDS = 150;

export interface SlotHeartbeatOptions {
  /** Extends the slot; resolves false when there is no live slot to extend. */
  beat(ttlSeconds: number): Promise<boolean>;
  log(event: 'slot.heartbeat_lost' | 'slot.heartbeat_failed'): void;
  intervalMs?: number;
  ttlSeconds?: number;
}

/** Starts beating at once and returns a function that stops it (call it when the call ends). */
export function startSlotHeartbeat(options: SlotHeartbeatOptions): () => void {
  const ttl = options.ttlSeconds ?? SLOT_HEARTBEAT_TTL_SECONDS;
  let stopped = false;
  let timer: ReturnType<typeof setInterval> | undefined;
  const stop = () => {
    stopped = true;
    if (timer !== undefined) clearInterval(timer);
  };
  const beat = async () => {
    if (stopped) return;
    try {
      // No slot (a call placed without one, or already expired): nothing to keep alive.
      if (!(await options.beat(ttl)) && !stopped) {
        options.log('slot.heartbeat_lost');
        stop();
      }
    } catch {
      // A database hiccup: try again next time; the slot still has up to `ttl` seconds.
      options.log('slot.heartbeat_failed');
    }
  };
  timer = setInterval(() => void beat(), options.intervalMs ?? SLOT_HEARTBEAT_INTERVAL_MS);
  void beat();
  return stop;
}
