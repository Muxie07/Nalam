class NalamPcmCaptureProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.samplesPerChunk = 320;
    this.chunk = new Int16Array(this.samplesPerChunk);
    this.offset = 0;
  }

  process(inputs, outputs) {
    const input = inputs[0]?.[0];
    const output = outputs[0]?.[0];
    if (output) output.fill(0);
    if (!input) return true;

    for (const sample of input) {
      const clipped = Math.max(-1, Math.min(1, sample));
      this.chunk[this.offset] = clipped < 0 ? clipped * 32768 : clipped * 32767;
      this.offset += 1;
      if (this.offset === this.samplesPerChunk) {
        const bytes = new Uint8Array(this.samplesPerChunk * 2);
        const view = new DataView(bytes.buffer);
        for (let index = 0; index < this.samplesPerChunk; index += 1) {
          view.setInt16(index * 2, this.chunk[index], true);
        }
        this.port.postMessage(bytes.buffer, [bytes.buffer]);
        this.chunk = new Int16Array(this.samplesPerChunk);
        this.offset = 0;
      }
    }
    return true;
  }
}

registerProcessor('nalam-pcm-capture', NalamPcmCaptureProcessor);
