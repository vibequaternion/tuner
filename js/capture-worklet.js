// Runs on the audio thread: only collects samples and hands them over.
class CaptureProcessor extends AudioWorkletProcessor {
  constructor({ processorOptions }) {
    super();
    this.hop = processorOptions.hop;
    this.buffer = new Float32Array(this.hop);
    this.filled = 0;
    this.output = null;
    this.running = true;
    this.port.onmessage = ({ data }) => {
      if (data.port) this.output = data.port;
      if (data.stop) this.running = false;
    };
  }

  process([input]) {
    const channel = input[0];
    if (channel && this.output) {
      // `hop` is a multiple of the block length, so blocks always fit exactly.
      this.buffer.set(channel, this.filled);
      this.filled += channel.length;
      if (this.filled >= this.hop) {
        this.output.postMessage({ samples: this.buffer, time: currentTime }, [this.buffer.buffer]);
        this.buffer = new Float32Array(this.hop);
        this.filled = 0;
      }
    }
    return this.running;
  }
}

registerProcessor('capture', CaptureProcessor);
