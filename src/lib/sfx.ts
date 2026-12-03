/**
 * Small UI sounds, synthesised (no files). Browsers only allow audio after
 * the visitor has interacted with the page, so nothing plays until
 * `unlockSfx` has run from a pointer or key event; before that, calls are
 * silently ignored rather than queued.
 */
let ctx: AudioContext | null = null;
let noise: AudioBuffer | null = null;
let mutedUntil = 0;

/** Silence clicks for a moment, e.g. while a section jump snaps the cup shut in one frame. */
export function hush(ms: number) {
  mutedUntil = performance.now() + ms;
}

export function unlockSfx() {
  try {
    ctx ??= new AudioContext();
    if (ctx.state === "suspended") void ctx.resume();
    if (!noise) {
      const len = Math.floor(ctx.sampleRate * 0.05);
      noise = ctx.createBuffer(1, len, ctx.sampleRate);
      const d = noise.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    }
  } catch {
    ctx = null;
  }
}

/**
 * A part seating into the housing: a short bright tick on top of a soft
 * low knock. `strength` 0..1 scales it; pitch drifts a little per call.
 */
export function playClick(strength = 1) {
  if (!ctx || ctx.state !== "running" || !noise || performance.now() < mutedUntil) return;
  const now = ctx.currentTime;
  const out = new GainNode(ctx, { gain: 0.5 * strength });
  out.connect(ctx.destination);

  const tick = new AudioBufferSourceNode(ctx, { buffer: noise });
  const band = new BiquadFilterNode(ctx, { type: "bandpass", frequency: 2600 + Math.random() * 900, Q: 4 });
  const tickGain = new GainNode(ctx, { gain: 0 });
  tickGain.gain.setValueAtTime(0, now);
  tickGain.gain.linearRampToValueAtTime(0.55, now + 0.002);
  tickGain.gain.exponentialRampToValueAtTime(0.001, now + 0.035);
  tick.connect(band).connect(tickGain).connect(out);
  tick.start(now);
  tick.stop(now + 0.05);

  const knock = new OscillatorNode(ctx, { type: "sine", frequency: 170 });
  knock.frequency.exponentialRampToValueAtTime(70, now + 0.06);
  const knockGain = new GainNode(ctx, { gain: 0 });
  knockGain.gain.setValueAtTime(0, now);
  knockGain.gain.linearRampToValueAtTime(0.35, now + 0.003);
  knockGain.gain.exponentialRampToValueAtTime(0.001, now + 0.08);
  knock.connect(knockGain).connect(out);
  knock.start(now);
  knock.stop(now + 0.1);
}

/**
 * Soft two-tone acoustic chime when toggling Active Noise Cancelling from the touch cap.
 */
export function playAncChime(on: boolean) {
  unlockSfx();
  if (!ctx || ctx.state !== "running") return;
  const now = ctx.currentTime;
  const notes = on ? [440, 660] : [587, 392];
  notes.forEach((freq, i) => {
    const t0 = now + i * 0.085;
    const osc = new OscillatorNode(ctx!, { type: "sine", frequency: freq });
    const g = new GainNode(ctx!, { gain: 0 });
    g.gain.setValueAtTime(0, t0);
    g.gain.linearRampToValueAtTime(0.14, t0 + 0.015);
    g.gain.exponentialRampToValueAtTime(0.0008, t0 + 0.26);
    osc.connect(g).connect(ctx!.destination);
    osc.start(t0);
    osc.stop(t0 + 0.28);
  });
}
