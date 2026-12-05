// Resample microphone input to 16 kHz and send PCM16 in 80 ms chunks.
class RealtimeCapture extends AudioWorkletProcessor {
  constructor() {
    super();
    this.chunk = new Uint8Array(2560);
    this.view = new DataView(this.chunk.buffer);
    this.offset = 0;
    this.inputPerSample = sampleRate / 16000;
    this.remaining = this.inputPerSample;
    this.sum = 0;
  }

  process(inputs) {
    const samples = inputs[0]?.[0];
    if (!samples) return true;
    for (const sample of samples) {
      let available = 1;
      while (available >= this.remaining) {
        this.sum += sample * this.remaining;
        available -= this.remaining;
        const clipped = Math.max(-1, Math.min(1, this.sum / this.inputPerSample));
        this.view.setInt16(this.offset, clipped * (clipped < 0 ? 32768 : 32767), true);
        this.offset += 2;
        if (this.offset === this.chunk.length) {
          this.port.postMessage(this.chunk);
          this.offset = 0;
        }
        this.sum = 0;
        this.remaining = this.inputPerSample;
      }
      this.sum += sample * available;
      this.remaining -= available;
    }
    return true;
  }
}

registerProcessor('realtime-capture', RealtimeCapture);
