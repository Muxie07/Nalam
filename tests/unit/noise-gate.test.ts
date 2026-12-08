import { describe, expect, it } from 'vitest';
import { frameRms, NoiseGate } from '../../supabase/functions/_shared/noise-gate';

/** One 20 ms frame of 16 kHz PCM: a tone at the given loudness (peak amplitude). */
function frame(amplitude: number, seed = 0): Uint8Array {
  const bytes = new Uint8Array(640);
  const view = new DataView(bytes.buffer);
  for (let i = 0; i < 320; i += 1)
    view.setInt16(i * 2, Math.round(amplitude * Math.sin((i + seed) / 3)), true);
  return bytes;
}
const passed = (out: Uint8Array) => frameRms(out) > 0;

/** Feeds frames and reports which of them came out (accounting for the delay line). */
function run(gate: NoiseGate, frames: Array<[Uint8Array, boolean]>): boolean[] {
  return frames.map(([audio, agentSpeaking]) => passed(gate.process(audio, agentSpeaking)));
}

describe('noise gate', () => {
  it('passes nothing until it has heard the background over the agent', () => {
    const gate = new NoiseGate();
    // A loud TV from the first moment, before the agent has spoken: all silence out.
    expect(
      run(
        gate,
        Array.from({ length: 50 }, () => [frame(6_000), false]),
      ),
    ).not.toContain(true);
  });

  it('blocks a TV that is as loud as it was during the agent, passes a closer, louder voice', () => {
    const gate = new NoiseGate();
    const tv = (n: number) =>
      Array.from({ length: n }, (_, i) => [frame(3_000, i), false] as [Uint8Array, boolean]);
    // The agent speaks for 1 s while the TV plays: the gate learns the TV level.
    run(
      gate,
      Array.from({ length: 50 }, (_, i) => [frame(3_000, i), true]),
    );
    // TV alone after the agent stops: blocked.
    expect(run(gate, tv(60)).filter(Boolean).length).toBe(0);
    // The caller speaks over it, much louder: passed (after the 100 ms delay line).
    const voice = run(
      gate,
      Array.from({ length: 40 }, () => [frame(12_000), false]),
    );
    expect(voice.slice(6).every(Boolean)).toBe(true);
    // The pause after the caller: held open briefly, then closed again.
    const after = run(gate, tv(60));
    expect(after.slice(0, 10).every(Boolean)).toBe(true);
    expect(after.slice(-10).some(Boolean)).toBe(false);
    expect(gate.framesPassed).toBeGreaterThan(30);
  });

  it('passes a normal voice on a quiet line', () => {
    const gate = new NoiseGate();
    run(
      gate,
      Array.from({ length: 30 }, () => [frame(40), true]),
    );
    const voice = run(
      gate,
      Array.from({ length: 30 }, () => [frame(2_000), false]),
    );
    expect(voice.slice(6).every(Boolean)).toBe(true);
  });

  it('needs a sustained, louder voice to interrupt the agent; a short burst does not', () => {
    const gate = new NoiseGate();
    run(
      gate,
      Array.from({ length: 50 }, (_, i) => [frame(1_000, i), true]),
    );
    // A 100 ms TV burst at 2.5x the background while the agent talks: not passed.
    const burst = run(gate, [
      ...Array.from({ length: 5 }, () => [frame(2_500), true] as [Uint8Array, boolean]),
      ...Array.from({ length: 20 }, () => [frame(1_000), true] as [Uint8Array, boolean]),
    ]);
    expect(burst.some(Boolean)).toBe(false);
    // The caller talking over the agent for 400 ms, much louder: passed.
    const voice = run(
      gate,
      Array.from({ length: 20 }, () => [frame(8_000), true]),
    );
    expect(voice.some(Boolean)).toBe(true);
  });

  it('does not learn a caller who talks over the agent as background', () => {
    const gate = new NoiseGate();
    run(
      gate,
      Array.from({ length: 50 }, () => [frame(500), true]),
    );
    const level = gate.backgroundLevel();
    run(
      gate,
      Array.from({ length: 100 }, () => [frame(10_000), true]),
    );
    expect(gate.backgroundLevel()).toBe(level);
  });
});
