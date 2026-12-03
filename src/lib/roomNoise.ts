import { rig } from "./rig";

export type NoiseMode = "bass" | "room" | "wind";

/**
 * Synthesised audio environments for the sound & ANC demo:
 * - "bass": deep 40 mm driver sub-bass groove + kick + warm chord pad layered over
 *           ambient room noise. Turning ANC on cancels the background noise while
 *           tightening and boosting the pure sub-bass response.
 * - "room": engine/HVAC rumble, distant voice murmur and air hiss.
 * - "wind": gusting wind tunnel & aerodynamic turbulence across the microphones.
 */
export class RoomNoise {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private lowShelf: BiquadFilterNode | null = null;
  private midDip: BiquadFilterNode | null = null;
  private roomBus: GainNode | null = null;
  private windBus: GainNode | null = null;
  private musicBus: GainNode | null = null;
  private bassBoost: BiquadFilterNode | null = null;
  private sources: AudioScheduledSourceNode[] = [];
  private beatTimer = 0;
  private step = 0;
  private quiet = false;
  private mode: NoiseMode = "bass";

  get playing() {
    return !!this.ctx && this.ctx.state === "running";
  }

  /** Must be called from a user gesture (browser autoplay rules). */
  async start() {
    if (!this.ctx) this.build();
    const ctx = this.ctx!;
    await ctx.resume();
    const now = ctx.currentTime;
    this.master!.gain.cancelScheduledValues(now);
    this.master!.gain.setValueAtTime(this.master!.gain.value, now);
    this.master!.gain.linearRampToValueAtTime(this.level(), now + 0.6);
    this.startGroove();
  }

  async stop() {
    this.stopGroove();
    rig.bass = 0;
    const ctx = this.ctx;
    if (!ctx || ctx.state !== "running") return;
    const now = ctx.currentTime;
    this.master!.gain.cancelScheduledValues(now);
    this.master!.gain.setValueAtTime(this.master!.gain.value, now);
    this.master!.gain.linearRampToValueAtTime(0, now + 0.35);
    await new Promise((r) => setTimeout(r, 400));
    if (this.ctx === ctx) await ctx.suspend();
  }

  setMode(mode: NoiseMode) {
    this.mode = mode;
    if (mode !== "bass") rig.bass = 0;
    const ctx = this.ctx;
    if (!ctx || !this.roomBus || !this.windBus || !this.musicBus) return;
    const now = ctx.currentTime;
    const ramp = (p: AudioParam, v: number) => {
      p.cancelScheduledValues(now);
      p.setValueAtTime(p.value, now);
      p.linearRampToValueAtTime(v, now + 0.4);
    };
    // In "bass" mode, keep room rumble in the background so toggling ANC cancels the noise and leaves pure bass
    ramp(this.roomBus.gain, mode === "room" ? 1 : mode === "bass" ? 0.85 : 0);
    ramp(this.windBus.gain, mode === "wind" ? 1 : 0);
    ramp(this.musicBus.gain, mode === "bass" ? 1 : 0);
  }

  setQuiet(quiet: boolean) {
    this.quiet = quiet;
    const ctx = this.ctx;
    if (!ctx) return;
    const now = ctx.currentTime;
    const ramp = (p: AudioParam, v: number, t: number) => {
      p.cancelScheduledValues(now);
      p.setValueAtTime(p.value, now);
      p.linearRampToValueAtTime(v, now + t);
    };
    ramp(this.lowShelf!.gain, quiet ? -34 : 0, quiet ? 0.5 : 0.3);
    ramp(this.midDip!.gain, quiet ? -18 : 0, quiet ? 0.6 : 0.3);
    if (this.bassBoost) ramp(this.bassBoost.gain, quiet ? 4.5 : 0, 0.45);
    if (ctx.state === "running") ramp(this.master!.gain, this.level(), 0.45);
  }

  dispose() {
    this.stopGroove();
    rig.bass = 0;
    this.sources.forEach((s) => s.stop());
    this.sources = [];
    this.ctx?.close();
    this.ctx = null;
  }

  private level() {
    if (this.mode === "bass") return 0.38;
    return this.quiet ? 0.16 : 0.34;
  }

  /** Step sequencer (96 BPM, 16th-note grid) for the 40 mm driver sub-bass demo. */
  private startGroove() {
    this.stopGroove();
    const stepMs = (60 / 96 / 4) * 1000; // ~156.25 ms per 16th note
    const tick = () => {
      if (!this.ctx || this.ctx.state !== "running") return;
      if (this.mode === "bass" && this.musicBus) {
        this.triggerStep(this.step);
      } else {
        rig.bass = 0;
      }
      this.step = (this.step + 1) % 16;
      this.beatTimer = window.setTimeout(tick, stepMs);
    };
    tick();
  }

  private stopGroove() {
    if (this.beatTimer) {
      window.clearTimeout(this.beatTimer);
      this.beatTimer = 0;
    }
  }

  private triggerStep(s: number) {
    const ctx = this.ctx!;
    const out = this.musicBus!;
    const now = ctx.currentTime;

    // 1. Sub-bass + punchy kick pattern on steps 0, 3, 6, 8, 10, 14
    const bassNotes: Record<number, { freq: number; len: number; kick: boolean }> = {
      0: { freq: 46.25, len: 0.42, kick: true }, // F#1 deep sub
      3: { freq: 46.25, len: 0.25, kick: false },
      6: { freq: 55.0, len: 0.32, kick: true }, // A1
      8: { freq: 41.2, len: 0.45, kick: true }, // E1 lowest sub
      11: { freq: 49.0, len: 0.28, kick: false }, // G1
      14: { freq: 55.0, len: 0.28, kick: true }, // A1
    };

    const note = bassNotes[s];
    if (note) {
      // Pure sine sub-bass + warm 2nd harmonic triangle
      const sub = new OscillatorNode(ctx, { type: "sine", frequency: note.freq });
      const harm = new OscillatorNode(ctx, { type: "triangle", frequency: note.freq * 2 });
      const harmFilter = new BiquadFilterNode(ctx, { type: "lowpass", frequency: 190, Q: 1.2 });
      const subGain = new GainNode(ctx, { gain: 0 });
      const harmGain = new GainNode(ctx, { gain: 0 });

      subGain.gain.setValueAtTime(0, now);
      subGain.gain.linearRampToValueAtTime(0.85, now + 0.012);
      subGain.gain.exponentialRampToValueAtTime(0.002, now + note.len);

      harmGain.gain.setValueAtTime(0, now);
      harmGain.gain.linearRampToValueAtTime(0.24, now + 0.015);
      harmGain.gain.exponentialRampToValueAtTime(0.001, now + note.len * 0.85);

      sub.connect(subGain).connect(out);
      harm.connect(harmFilter).connect(harmGain).connect(out);
      sub.start(now);
      harm.start(now);
      sub.stop(now + note.len + 0.02);
      harm.stop(now + note.len + 0.02);

      // Punchy kick transient
      if (note.kick) {
        const kick = new OscillatorNode(ctx, { type: "sine", frequency: 145 });
        kick.frequency.exponentialRampToValueAtTime(44, now + 0.075);
        const kickGain = new GainNode(ctx, { gain: 0 });
        kickGain.gain.setValueAtTime(0, now);
        kickGain.gain.linearRampToValueAtTime(0.9, now + 0.003);
        kickGain.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
        kick.connect(kickGain).connect(out);
        kick.start(now);
        kick.stop(now + 0.18);
      }

      // Drive visual bass pulse on rig.bass
      rig.bass = note.kick ? 1 : 0.65;
      window.setTimeout(() => {
        rig.bass *= 0.45;
      }, 90);
    } else {
      rig.bass *= 0.5;
    }

    // 2. Warm electric-piano minor-9th chord swell on step 0 and step 8
    if (s === 0 || s === 8) {
      const chord = s === 0 ? [185.0, 220.0, 277.18, 329.63] : [164.81, 196.0, 246.94, 293.66];
      const padFilter = new BiquadFilterNode(ctx, { type: "lowpass", frequency: 680, Q: 0.8 });
      const padGain = new GainNode(ctx, { gain: 0 });
      padGain.gain.setValueAtTime(0, now);
      padGain.gain.linearRampToValueAtTime(0.065, now + 0.08);
      padGain.gain.exponentialRampToValueAtTime(0.001, now + 1.15);
      padFilter.connect(padGain).connect(out);
      chord.forEach((f) => {
        const o = new OscillatorNode(ctx, { type: "sine", frequency: f });
        o.connect(padFilter);
        o.start(now);
        o.stop(now + 1.2);
      });
    }

    // 3. Crisp beryllium-tweeter micro hi-hat on even 16th steps
    if (s % 2 === 0) {
      const len = Math.floor(ctx.sampleRate * 0.04);
      const buf = ctx.createBuffer(1, len, ctx.sampleRate);
      const d = buf.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.exp(-i / (len * 0.28));
      const hat = new AudioBufferSourceNode(ctx, { buffer: buf });
      const hp = new BiquadFilterNode(ctx, { type: "highpass", frequency: 6800 });
      const hg = new GainNode(ctx, { gain: s % 4 === 2 ? 0.11 : 0.05 });
      hat.connect(hp).connect(hg).connect(out);
      hat.start(now);
    }
  }

  private build() {
    const ctx = new AudioContext();
    this.ctx = ctx;
    const seconds = 4;
    const len = ctx.sampleRate * seconds;

    const white = () => {
      const b = ctx.createBuffer(1, len, ctx.sampleRate);
      const d = b.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
      return b;
    };
    const brown = () => {
      const b = ctx.createBuffer(1, len, ctx.sampleRate);
      const d = b.getChannelData(0);
      let last = 0;
      for (let i = 0; i < len; i++) {
        last = (last + 0.02 * (Math.random() * 2 - 1)) / 1.02;
        d[i] = last * 3.5;
      }
      return b;
    };
    const loop = (buffer: AudioBuffer) => {
      const s = ctx.createBufferSource();
      s.buffer = buffer;
      s.loop = true;
      this.sources.push(s);
      return s;
    };

    // ANC chain, shared by ambient noise layers (room & wind)
    this.lowShelf = new BiquadFilterNode(ctx, { type: "lowshelf", frequency: 750, gain: 0 });
    this.midDip = new BiquadFilterNode(ctx, { type: "peaking", frequency: 1100, Q: 0.65, gain: 0 });
    this.master = new GainNode(ctx, { gain: 0 });
    this.roomBus = new GainNode(ctx, { gain: this.mode === "room" ? 1 : this.mode === "bass" ? 0.85 : 0 });
    this.windBus = new GainNode(ctx, { gain: this.mode === "wind" ? 1 : 0 });
    this.roomBus.connect(this.lowShelf);
    this.windBus.connect(this.lowShelf);
    this.lowShelf.connect(this.midDip).connect(this.master).connect(ctx.destination);

    // Music / Bass test bus: bypasses ANC noise cut and gets an adaptive sub-bass boost when ANC is ON
    this.musicBus = new GainNode(ctx, { gain: this.mode === "bass" ? 1 : 0 });
    this.bassBoost = new BiquadFilterNode(ctx, { type: "lowshelf", frequency: 95, gain: 0 });
    this.musicBus.connect(this.bassBoost).connect(this.master);

    const wBuf = white();
    const bBuf = brown();

    // --- ROOM BUS ---
    const rumble = loop(bBuf);
    rumble
      .connect(new BiquadFilterNode(ctx, { type: "lowpass", frequency: 220 }))
      .connect(new GainNode(ctx, { gain: 1.1 }))
      .connect(this.roomBus);

    const murmur = loop(wBuf);
    const murmurGain = new GainNode(ctx, { gain: 0.06 });
    const lfo = new OscillatorNode(ctx, { frequency: 0.7 });
    const lfoDepth = new GainNode(ctx, { gain: 0.04 });
    lfo.connect(lfoDepth).connect(murmurGain.gain);
    this.sources.push(lfo);
    murmur
      .connect(new BiquadFilterNode(ctx, { type: "bandpass", frequency: 650, Q: 1.4 }))
      .connect(murmurGain)
      .connect(this.roomBus);

    const hiss = loop(wBuf);
    hiss
      .connect(new BiquadFilterNode(ctx, { type: "highpass", frequency: 4500 }))
      .connect(new GainNode(ctx, { gain: 0.012 }))
      .connect(this.roomBus);

    // --- WIND TUNNEL BUS ---
    const buffet = loop(bBuf);
    const buffetGain = new GainNode(ctx, { gain: 0.95 });
    const buffetLfo = new OscillatorNode(ctx, { frequency: 0.28 });
    buffetLfo.connect(new GainNode(ctx, { gain: 0.35 })).connect(buffetGain.gain);
    this.sources.push(buffetLfo);
    buffet
      .connect(new BiquadFilterNode(ctx, { type: "lowpass", frequency: 165 }))
      .connect(buffetGain)
      .connect(this.windBus);

    const gust1 = loop(wBuf);
    const gustFilter1 = new BiquadFilterNode(ctx, { type: "bandpass", frequency: 420, Q: 2.8 });
    const gustGain1 = new GainNode(ctx, { gain: 0.22 });
    const gustLfo1 = new OscillatorNode(ctx, { frequency: 0.22 });
    gustLfo1.connect(new GainNode(ctx, { gain: 240 })).connect(gustFilter1.frequency);
    gustLfo1.connect(new GainNode(ctx, { gain: 0.12 })).connect(gustGain1.gain);
    this.sources.push(gustLfo1);
    gust1.connect(gustFilter1).connect(gustGain1).connect(this.windBus);

    const gust2 = loop(wBuf);
    const gustFilter2 = new BiquadFilterNode(ctx, { type: "bandpass", frequency: 880, Q: 3.6 });
    const gustGain2 = new GainNode(ctx, { gain: 0.09 });
    const gustLfo2 = new OscillatorNode(ctx, { frequency: 0.47 });
    gustLfo2.connect(new GainNode(ctx, { gain: 360 })).connect(gustFilter2.frequency);
    gustLfo2.connect(new GainNode(ctx, { gain: 0.05 })).connect(gustGain2.gain);
    this.sources.push(gustLfo2);
    gust2.connect(gustFilter2).connect(gustGain2).connect(this.windBus);

    this.sources.forEach((s) => s.start());
    this.setQuiet(this.quiet);
  }
}
