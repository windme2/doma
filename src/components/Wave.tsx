"use client";

import { useEffect, useRef } from "react";
import gsap from "gsap";
import type { NoiseMode } from "@/lib/roomNoise";
import { rig } from "@/lib/rig";

/** Room, wind-tunnel, or sub-bass waves. Ambient noise settles when cancelling is switched on; bass stays punchy. */
export default function Wave({ quiet, mode = "bass" }: { quiet: boolean; mode?: NoiseMode }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const amp = useRef({ v: 1 });
  const windMix = useRef({ v: mode === "wind" ? 1 : 0 });
  const bassMix = useRef({ v: mode === "bass" ? 1 : 0 });
  const smoothBass = useRef(0);

  useEffect(() => {
    gsap.to(amp.current, { v: quiet ? 0.04 : 1, duration: quiet ? 1.1 : 0.6, ease: quiet ? "expo.out" : "power2.out" });
  }, [quiet]);

  useEffect(() => {
    gsap.to(windMix.current, { v: mode === "wind" ? 1 : 0, duration: 0.7, ease: "power2.inOut" });
    gsap.to(bassMix.current, { v: mode === "bass" ? 1 : 0, duration: 0.7, ease: "power2.inOut" });
  }, [mode]);

  useEffect(() => {
    const c = ref.current!;
    const ctx = c.getContext("2d")!;
    let raf = 0;
    let visible = false;
    const io = new IntersectionObserver(([e]) => (visible = e.isIntersecting));
    io.observe(c);

    const size = () => {
      const d = Math.min(window.devicePixelRatio, 2);
      c.width = c.clientWidth * d;
      c.height = c.clientHeight * d;
    };
    size();
    window.addEventListener("resize", size);

    const draw = (ms: number) => {
      raf = requestAnimationFrame(draw);
      if (!visible) return;
      const t = ms / 1000;
      const { width: w, height: h } = c;
      ctx.clearRect(0, 0, w, h);
      const ink = getComputedStyle(c).color;
      const accent = getComputedStyle(document.documentElement).getPropertyValue("--accent").trim() || ink;
      const dpr = Math.min(window.devicePixelRatio, 2);
      const wm = windMix.current.v;
      const bm = bassMix.current.v;
      const a = amp.current.v;

      // Smoothly track live sub-bass energy (or gentle idle pulse if not playing yet)
      const targetBass = rig.bass > 0.01 ? rig.bass : bm * (0.22 + 0.18 * Math.max(0, Math.sin(t * 3.2 * Math.PI)));
      smoothBass.current += (targetBass - smoothBass.current) * 0.18;
      const bPulse = smoothBass.current;

      const lines = 4;
      for (let line = 0; line < lines; line++) {
        ctx.beginPath();
        const laneOffset = (line - (lines - 1) / 2) * h * 0.09 * wm * (0.25 + 0.75 * a);
        for (let x = 0; x <= w; x += 6) {
          const u = x / w;
          const envCenter = Math.sin(u * Math.PI); // standing-wave envelope peaking in the middle

          // Room acoustic chatter (higher spatial frequency)
          const roomWave =
            (Math.sin(u * 22 + t * (2.2 + line)) * 0.45 +
              Math.sin(u * 57 - t * 3.1 + line * 2) * 0.3 +
              Math.sin(u * 131 + t * 5.3) * 0.18 +
              Math.sin(u * 7 - t * 0.7 + line) * 0.35) *
            a;

          // Wind-tunnel streamlines
          const gustEnv = 0.55 + 0.45 * Math.sin(u * 4.5 - t * 2.8 + line * 0.7);
          const windWave =
            (Math.sin(u * 9 - t * (5.2 + line * 0.6) + line * 1.1) * 0.55 +
              Math.sin(u * 19 - t * 8.4 + Math.sin(u * 6 - t * 2.1) * 1.6) * 0.32 +
              Math.cos(u * 38 - t * 12.0 + line) * 0.15) *
            gustEnv *
            a;

          // Deep sub-bass fundamental standing wave (stays strong & clean even when ANC a -> 0.04!)
          const subWave =
            (Math.sin(u * Math.PI * 3 - t * 6.5 + line * 0.45) * 0.72 +
              Math.sin(u * Math.PI * 6 + t * 4.2 - line * 0.3) * 0.28) *
            envCenter *
            (0.18 + bPulse * 1.15);

          // In bass mode: background room noise rides on top of the sub wave when ANC is off, and vanishes when ANC is on
          const bassModeWave = subWave + roomWave * 0.45;
          const n = roomWave * (1 - wm - bm) + windWave * wm + bassModeWave * bm;
          const y = h / 2 + laneOffset + n * h * 0.28 * (1 - line * 0.18);
          if (x === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.strokeStyle = bm > 0.5 && line === 0 && a < 0.3 ? accent : ink;
        ctx.globalAlpha = 0.55 - line * 0.12;
        ctx.lineWidth = (line === 0 ? 2.2 + bm * bPulse * 1.2 : 1.2) * dpr;
        ctx.stroke();
      }

      // Wind-tunnel airflow particles/streaks when in wind mode
      if (wm > 0.02) {
        ctx.strokeStyle = ink;
        ctx.lineCap = "round";
        for (let p = 0; p < 14; p++) {
          const speed = (0.35 + (p % 5) * 0.11) * (0.25 + 0.75 * a);
          const prog = ((t * speed + p * 0.17) % 1.2) - 0.1;
          const px = prog * w;
          const pyBase = h * (0.24 + ((p * 37) % 100) / 190);
          const swirl = Math.sin(prog * 10 - t * 4 + p) * h * 0.08 * a;
          const py = h / 2 + (pyBase - h / 2) * (0.25 + 0.75 * a) + swirl;
          const len = (24 + (p % 4) * 14) * dpr * (0.35 + 0.65 * a);
          ctx.globalAlpha = wm * Math.sin(Math.max(0, Math.min(1, prog)) * Math.PI) * 0.35;
          ctx.lineWidth = 1.25 * dpr;
          ctx.beginPath();
          ctx.moveTo(px, py);
          ctx.lineTo(px + len, py + Math.cos(prog * 10 - t * 4 + p) * 4 * dpr * a);
          ctx.stroke();
        }
      }
    };
    raf = requestAnimationFrame(draw);
    return () => {
      cancelAnimationFrame(raf);
      io.disconnect();
      window.removeEventListener("resize", size);
    };
  }, []);

  return <canvas ref={ref} className="wave" aria-hidden="true" />;
}
