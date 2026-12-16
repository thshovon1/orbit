import type { AudioOut } from "./types";

/**
 * Jitter-buffered PCM output built on plain Web Audio (no worklet, so it also runs inside
 * sandboxed frames). Decoded chunks are scheduled back-to-back; when the buffer drifts
 * too far ahead or underruns, playback re-anchors to "now + a few ms".
 *
 *   sources → input ─┬→ analyser → speaker(volume/mute) → destination
 *                    └→ MediaStreamDestination (for recording)
 */
export class AudioPlayer implements AudioOut {
  readonly ctx: AudioContext;
  readonly input: GainNode;
  readonly analyser: AnalyserNode;
  readonly stream: MediaStream;
  #speaker: GainNode;
  #next = 0;
  #volume = 1;
  #muted = false;
  #closed = false;
  #resume = () => void this.ctx.resume().catch(() => {});

  constructor(
    readonly codec: string,
    sampleRate = 48000,
  ) {
    this.ctx = new AudioContext({ latencyHint: "interactive", sampleRate });
    this.input = this.ctx.createGain();
    this.analyser = this.ctx.createAnalyser();
    this.analyser.fftSize = 256;
    this.analyser.smoothingTimeConstant = 0.7;
    this.#speaker = this.ctx.createGain();
    const dest = this.ctx.createMediaStreamDestination();
    this.input.connect(this.analyser).connect(this.#speaker).connect(this.ctx.destination);
    this.input.connect(dest);
    this.stream = dest.stream;
    // Browsers keep an AudioContext suspended until a user gesture.
    this.#resume();
    addEventListener("pointerdown", this.#resume, { capture: true });
    addEventListener("keydown", this.#resume, { capture: true });
  }

  get volume() {
    return this.#volume;
  }
  set volume(v: number) {
    this.#volume = Math.max(0, Math.min(1, v));
    this.#apply();
  }
  get muted() {
    return this.#muted;
  }
  set muted(m: boolean) {
    this.#muted = m;
    this.#apply();
  }
  #apply() {
    this.#speaker.gain.setTargetAtTime(this.#muted ? 0 : this.#volume, this.ctx.currentTime, 0.015);
  }

  latency() {
    return Math.max(0, this.#next - this.ctx.currentTime) + (this.ctx.outputLatency || this.ctx.baseLatency || 0);
  }

  /** Queue planar float samples (one array per channel). */
  feed(channels: Float32Array[], sampleRate: number) {
    if (this.#closed || !channels.length || !channels[0].length) return;
    const buf = this.ctx.createBuffer(channels.length, channels[0].length, sampleRate);
    channels.forEach((c, i) => buf.copyToChannel(c as Float32Array<ArrayBuffer>, i));
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    src.connect(this.input);
    const now = this.ctx.currentTime;
    // Re-anchor on underrun or when more than 250 ms has piled up (keeps latency bounded).
    if (this.#next < now + 0.01 || this.#next > now + 0.25) this.#next = now + 0.04;
    src.start(this.#next);
    this.#next += buf.duration;
  }

  /** Queue interleaved signed 16-bit little-endian PCM. */
  feedS16(bytes: Uint8Array, channels = 2, sampleRate = 48000) {
    const frames = Math.floor(bytes.byteLength / 2 / channels);
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const out = Array.from({ length: channels }, () => new Float32Array(frames));
    for (let f = 0; f < frames; f++) for (let c = 0; c < channels; c++) out[c][f] = view.getInt16((f * channels + c) * 2, true) / 32768;
    this.feed(out, sampleRate);
  }

  async close() {
    if (this.#closed) return;
    this.#closed = true;
    removeEventListener("pointerdown", this.#resume, { capture: true });
    removeEventListener("keydown", this.#resume, { capture: true });
    await this.ctx.close().catch(() => {});
  }
}

interface MediaPacket {
  type: "configuration" | "data";
  data: Uint8Array;
  pts?: bigint;
}

/**
 * Pump a scrcpy audio packet stream into a player.
 * Opus is decoded with WebCodecs; "raw" is 16-bit PCM and needs no decoder.
 */
export async function pumpAudio(stream: ReadableStream<MediaPacket>, codec: "opus" | "raw", player: AudioPlayer) {
  const reader = stream.getReader();
  let decoder: AudioDecoder | undefined;
  if (codec === "opus") {
    decoder = new AudioDecoder({
      output: (data) => {
        try {
          const channels = Array.from({ length: data.numberOfChannels }, (_, i) => {
            const arr = new Float32Array(data.numberOfFrames);
            data.copyTo(arr, { planeIndex: i, format: "f32-planar" });
            return arr;
          });
          player.feed(channels, data.sampleRate);
        } finally {
          data.close();
        }
      },
      error: () => {},
    });
  }
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      // A bad packet or a decoder error must not stop the read loop: an unread scrcpy
      // socket backs up and stalls the server's audio thread.
      try {
        if (codec === "raw") {
          if (value.type === "data") player.feedS16(value.data);
          continue;
        }
        if (value.type === "configuration") {
          decoder!.configure({ codec: "opus", sampleRate: 48000, numberOfChannels: 2, description: value.data });
        } else if (decoder!.state === "configured") {
          decoder!.decode(new EncodedAudioChunk({ type: "key", timestamp: Number(value.pts ?? 0n), data: value.data }));
        }
      } catch {
        /* drop this packet */
      }
    }
  } catch {
    /* stream closed */
  } finally {
    if (decoder && decoder.state !== "closed") decoder.close();
  }
}

export const audioDecoderSupported = () => typeof AudioDecoder !== "undefined";

/**
 * A quiet generative pad for the demo device, so the audio meters, volume and recording
 * path have something real to work with. Returns a stop function.
 */
export function demoSynth(player: AudioPlayer): () => void {
  const ctx = player.ctx;
  const out = ctx.createGain();
  out.gain.value = 0.18;
  const filter = ctx.createBiquadFilter();
  filter.type = "lowpass";
  filter.frequency.value = 1400;
  out.connect(filter).connect(player.input);
  // i – vi – IV – V in C, voiced as soft triads
  const chords = [
    [261.63, 329.63, 392.0],
    [220.0, 261.63, 329.63],
    [174.61, 220.0, 261.63],
    [196.0, 246.94, 293.66],
  ];
  let step = 0;
  let stopped = false;
  const play = () => {
    if (stopped) return;
    const t = ctx.currentTime + 0.05;
    const chord = chords[step++ % chords.length];
    for (const [i, f] of chord.entries()) {
      const o = ctx.createOscillator();
      o.type = i === 0 ? "triangle" : "sine";
      o.frequency.value = f;
      o.detune.value = (i - 1) * 4;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(0.32, t + 0.6);
      g.gain.linearRampToValueAtTime(0.0001, t + 2.3);
      o.connect(g).connect(out);
      o.start(t);
      o.stop(t + 2.4);
    }
    // a little arpeggio on top
    for (let k = 0; k < 4; k++) {
      const o = ctx.createOscillator();
      o.type = "sine";
      o.frequency.value = chord[k % 3] * 2;
      const g = ctx.createGain();
      const s = t + k * 0.5;
      g.gain.setValueAtTime(0, s);
      g.gain.linearRampToValueAtTime(0.12, s + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, s + 0.45);
      o.connect(g).connect(out);
      o.start(s);
      o.stop(s + 0.5);
    }
  };
  play();
  const timer = setInterval(play, 2000);
  return () => {
    stopped = true;
    clearInterval(timer);
    out.disconnect();
  };
}
