/**
 * Measures the real signal level of a MediaStream with an AnalyserNode.
 * Used to drive the orb from actual microphone and assistant audio.
 */
export class LevelMeter {
  private source: MediaStreamAudioSourceNode;
  private analyser: AnalyserNode;
  private timeData: Uint8Array<ArrayBuffer>;
  readonly frequencyData: Uint8Array<ArrayBuffer>;

  constructor(context: AudioContext, stream: MediaStream) {
    this.source = context.createMediaStreamSource(stream);
    this.analyser = context.createAnalyser();
    this.analyser.fftSize = 512;
    this.analyser.smoothingTimeConstant = 0.72;
    this.source.connect(this.analyser);
    this.timeData = new Uint8Array(this.analyser.fftSize);
    this.frequencyData = new Uint8Array(this.analyser.frequencyBinCount);
  }

  /** RMS level mapped to 0..1 with a gentle curve so speech fills the range. */
  level(): number {
    this.analyser.getByteTimeDomainData(this.timeData);
    let sum = 0;
    for (let i = 0; i < this.timeData.length; i++) {
      const v = (this.timeData[i] - 128) / 128;
      sum += v * v;
    }
    const rms = Math.sqrt(sum / this.timeData.length);
    return Math.min(1, Math.pow(rms * 4, 0.8));
  }

  /** Refreshes and returns the frequency spectrum (0..255 per bin). */
  spectrum(): Uint8Array {
    this.analyser.getByteFrequencyData(this.frequencyData);
    return this.frequencyData;
  }

  dispose() {
    this.source.disconnect();
    this.analyser.disconnect();
  }
}
