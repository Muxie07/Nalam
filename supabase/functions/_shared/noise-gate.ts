/**
 * Adaptive noise gate for caller audio (16-bit PCM, little-endian, fixed-size frames).
 *
 * A phone held to the caller's mouth carries their voice much louder than a TV, traffic or other
 * people in the room. The gate learns how loud that background is while the agent is speaking
 * (the caller is then almost always silent, so the line carries only the background) and passes
 * audio only while it is clearly louder than the loudest usual background (90th percentile). Between the caller's words the voice model hears silence, so it neither answers the TV
 * nor gets cut off by it. A short delay line keeps the start of each word (no clipped syllables),
 * and a hold time keeps short pauses inside a sentence.
 */

export interface NoiseGateOptions {
  /** Audio must be this many times louder than the background level to pass. */
  ratio: number;
  /** Absolute floor: quieter audio never counts as speech. */
  minRms: number;
  /** Keep passing audio this long after the last loud frame. */
  holdFrames: number;
  /** Frames of delay, so the start of a word is not cut off. */
  lookaheadFrames: number;
  /** How many recent background frames (heard while the agent spoke) estimate its level. */
  windowFrames: number;
  /** Background frames needed before anything passes (heard over the agent's first words). */
  learnFrames: number;
  /** Loud frames in a row needed to open (ignores clicks). */
  openFrames: number;
  /**
   * While the agent speaks, an interruption must be this much louder again and last this many
   * frames: a caller talking over the agent is loud and sustained, a TV burst is short.
   */
  bargeInRatio: number;
  bargeInFrames: number;
}

/** 20 ms frames: hold 600 ms, look ahead 100 ms, learn from the last 8 s of background. */
export const PHONE_NOISE_GATE: NoiseGateOptions = {
  ratio: 2.0,
  minRms: 350,
  holdFrames: 30,
  lookaheadFrames: 5,
  windowFrames: 400,
  learnFrames: 10,
  openFrames: 2,
  bargeInRatio: 1.5,
  bargeInFrames: 8,
};

export function frameRms(frame: Uint8Array): number {
  const samples = Math.floor(frame.length / 2);
  if (!samples) return 0;
  const view = new DataView(frame.buffer, frame.byteOffset, samples * 2);
  let sum = 0;
  for (let i = 0; i < samples; i += 1) sum += view.getInt16(i * 2, true) ** 2;
  return Math.sqrt(sum / samples);
}

export class NoiseGate {
  private readonly delay: Uint8Array[] = [];
  private readonly background: number[] = [];
  private loudRun = 0;
  private cachedThreshold = 0;
  private sinceThreshold = Infinity;
  private holdLeft = 0;
  /** Frames seen and frames passed, for the end-of-call log. */
  framesIn = 0;
  framesPassed = 0;

  constructor(private readonly options: NoiseGateOptions = PHONE_NOISE_GATE) {}

  /** Level of the background: 90th percentile of recent background frames. */
  backgroundLevel(): number {
    if (this.background.length < 10) return 0;
    const sorted = [...this.background].sort((a, b) => a - b);
    return sorted[Math.floor(sorted.length * 0.9)];
  }

  /** Recomputed every 10 frames (200 ms): sorting the window each frame cost too much CPU. */
  private threshold(): number {
    if (this.sinceThreshold >= 10) {
      this.cachedThreshold = Math.max(
        this.options.minRms,
        this.backgroundLevel() * this.options.ratio,
      );
      this.sinceThreshold = 0;
    }
    this.sinceThreshold += 1;
    return this.cachedThreshold;
  }

  /**
   * Takes one frame and returns the frame to forward: real audio while open, else silence.
   * `agentSpeaking`: the agent's voice is playing to the caller right now.
   */
  process(frame: Uint8Array, agentSpeaking: boolean): Uint8Array {
    this.framesIn += 1;
    const rms = frameRms(frame);
    const threshold = this.threshold();
    const loud = rms > threshold;
    // Talking over the agent needs a louder, longer sound than answering it.
    const counts = agentSpeaking ? rms > threshold * this.options.bargeInRatio : loud;
    this.loudRun = counts ? this.loudRun + 1 : 0;
    const needed = agentSpeaking ? this.options.bargeInFrames : this.options.openFrames;
    if (this.loudRun >= needed) this.holdLeft = this.options.holdFrames;
    else if (this.holdLeft > 0) this.holdLeft -= 1;
    const open = this.holdLeft > 0;
    // Until the background is known everything heard over the agent is learned; after that, a
    // caller talking over the agent is loud and is never learned as background.
    const learned = this.background.length >= this.options.learnFrames;
    if (agentSpeaking && (!learned || !loud)) {
      this.background.push(rms);
      if (this.background.length > this.options.windowFrames) this.background.shift();
    }
    this.delay.push(frame);
    // Until the delay line is full, nothing has been heard yet: send silence of the same size.
    const out = this.delay.length > this.options.lookaheadFrames ? this.delay.shift()! : undefined;
    if (!out) return new Uint8Array(frame.length);
    // Until the background is known, nothing passes: a TV heard from the first moment would
    // otherwise sound like someone already talking, and the agent would wait instead of
    // saying "Hello?" (seen in a noisy simulation, 2026-12-02).
    if (open && learned) {
      this.framesPassed += 1;
      return out;
    }
    return new Uint8Array(out.length);
  }
}
