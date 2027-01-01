import { AUDIO } from './config.js';

const RENDER_QUANTUM = 128;

/** `code` is one of: unsupported, insecure, denied, noMic, busy, lost. */
export class MicError extends Error {
  constructor(code, cause) {
    super(code, { cause });
    this.code = code;
  }
}

const CODES = {
  NotAllowedError: 'denied',
  SecurityError: 'denied',
  NotFoundError: 'noMic',
  OverconstrainedError: 'noMic',
  NotReadableError: 'busy',
  AbortError: 'busy',
};

/** Microphone -> AudioWorklet -> Worker. Samples never touch the UI thread. */
export class MicInput {
  /**
   * @param {(estimate: {freq: number|null, confidence: number, level: number, time: number}) => void} onEstimate
   * @param {(error: MicError) => void} onLost  the mic went away after a successful start
   */
  constructor(onEstimate, onLost) {
    this.onEstimate = onEstimate;
    this.onLost = onLost;
  }

  /** Must be called from a user gesture: iOS Safari starts audio only then. */
  async start() {
    if (!window.isSecureContext) throw new MicError('insecure');
    const Context = window.AudioContext;
    if (!Context || !window.AudioWorkletNode || !window.Worker || !navigator.mediaDevices?.getUserMedia) {
      throw new MicError('unsupported');
    }

    try {
      // Created and resumed before the first await, while the gesture still counts.
      // Not awaited: Safari may keep this pending until the mic is granted.
      this.context = new Context();
      this.resume();

      this.stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
      });
      this.stream.getAudioTracks()[0].addEventListener('ended', () => this.lose());

      await this.context.audioWorklet.addModule(new URL('./capture-worklet.js', import.meta.url));
      await this.startWorker();
      this.connect();
      this.resume();
    } catch (error) {
      this.stop();
      if (error instanceof MicError) throw error;
      throw new MicError(CODES[error?.name] ?? 'unsupported', error);
    }
  }

  startWorker() {
    return new Promise((resolve, reject) => {
      this.channel = new MessageChannel();
      this.worker = new Worker(new URL('./pitch-worker.js', import.meta.url), { type: 'module' });
      this.worker.onerror = (event) => reject(new MicError('unsupported', event));
      this.worker.onmessage = ({ data }) => (data.ready ? resolve() : this.onEstimate(data));
      this.worker.postMessage(
        { port: this.channel.port2, sampleRate: this.context.sampleRate },
        [this.channel.port2],
      );
    });
  }

  connect() {
    const { context } = this;
    const source = context.createMediaStreamSource(this.stream);
    const highpass = new BiquadFilterNode(context, { type: 'highpass', frequency: AUDIO.highpassHz });
    const blocks = Math.max(1, Math.round((AUDIO.hopSec * context.sampleRate) / RENDER_QUANTUM));
    this.capture = new AudioWorkletNode(context, 'capture', {
      channelCount: 1,
      channelCountMode: 'explicit',
      processorOptions: { hop: blocks * RENDER_QUANTUM },
    });
    this.capture.port.postMessage({ port: this.channel.port1 }, [this.channel.port1]);
    // Some browsers only run nodes that lead to the output. The worklet writes silence.
    source.connect(highpass).connect(this.capture).connect(context.destination);
    this.source = source; // Keeps old Firefox from garbage-collecting the stream.
  }

  /** Call when the page becomes visible: browsers suspend audio during calls and tab switches. */
  resume() {
    if (this.context && this.context.state !== 'running') this.context.resume().catch(() => {});
  }

  lose() {
    this.stop();
    this.onLost(new MicError('lost'));
  }

  stop() {
    this.capture?.port.postMessage({ stop: true });
    this.stream?.getTracks().forEach((track) => track.stop());
    this.worker?.terminate();
    this.context?.close().catch(() => {});
    this.stream = this.worker = this.context = this.capture = null;
  }
}
