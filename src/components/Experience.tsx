"use client";

import { useEffect, useRef, useState } from "react";
import dynamic from "next/dynamic";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { useGSAP } from "@gsap/react";
import { COLORWAYS } from "@/lib/colorways";
import { SHOTS, frameShot, rig } from "@/lib/rig";
import { playAncChime, unlockSfx } from "@/lib/sfx";
import { PartLabels, PartsPanel } from "./PartsPanel";
import Header from "./Header";
import { SECTIONS, jumpTo, nav, type SectionId } from "@/lib/nav";
import { RoomNoise, type NoiseMode } from "@/lib/roomNoise";
import Wave from "./Wave";

gsap.registerPlugin(ScrollTrigger, useGSAP);

const Scene = dynamic(() => import("./Scene"), { ssr: false });

const SPECS: [string, string][] = [
  ["Driver", "40 mm dynamic, beryllium-coated diaphragm"],
  ["Frequency response", "4 Hz to 40 kHz"],
  ["Impedance", "32 Ω"],
  ["Noise cancelling", "Six microphones, three per cup, adaptive"],
  ["Battery", "38 hours with cancelling on, 52 hours off"],
  ["Cell", "820 mAh lithium-ion polymer, per cup"],
  ["Fast charge", "5 minutes for 4 hours"],
  ["Port", "USB-C, for charging and wired digital audio"],
  ["Wireless", "Bluetooth 5.4, two devices at once"],
  ["Codecs", "AAC, LDAC, LC3"],
  ["Weight", "286 g"],
  ["In the box", "Doma One, folding case, USB-C cable"],
];

export default function Experience() {
  const root = useRef<HTMLDivElement>(null);
  const [ready, setReady] = useState(false);
  const [finish, setFinish] = useState(0);
  const [quiet, setQuiet] = useState(false);
  const [listening, setListening] = useState(false);
  const [noiseMode, setNoiseMode] = useState<NoiseMode>("bass");
  const room = useRef<RoomNoise | null>(null);
  const [layoutKey, setLayoutKey] = useState(0);
  const colorway = COLORWAYS[finish];

  // Rebuild the scroll timeline when the layout really changes (not on mobile URL-bar resizes).
  useEffect(() => {
    let w = window.innerWidth;
    let id = 0;
    const onResize = () => {
      if (window.innerWidth === w) return;
      w = window.innerWidth;
      window.clearTimeout(id);
      id = window.setTimeout(() => setLayoutKey((k) => k + 1), 200);
    };
    window.addEventListener("resize", onResize);
    // web fonts change how tall the copy is, and so the stage boxes: re-frame once they land
    let alive = true;
    document.fonts?.ready.then(() => alive && setLayoutKey((k) => k + 1));
    // sounds may only start after a real interaction; any first tap or key unlocks them
    const unlock = () => unlockSfx();
    window.addEventListener("pointerdown", unlock, { once: true });
    window.addEventListener("keydown", unlock, { once: true });
    return () => {
      alive = false;
      window.removeEventListener("resize", onResize);
      window.removeEventListener("pointerdown", unlock);
      window.removeEventListener("keydown", unlock);
    };
  }, []);

  // Studio backdrop follows the chosen finish.
  useEffect(() => {
    gsap.to(document.documentElement, {
      "--bd": colorway.backdrop,
      "--bd-hi": colorway.backdropHi,
      "--accent": colorway.accent,
      duration: 0.9,
      ease: "power2.out",
    });
  }, [colorway]);

  useEffect(() => {
    gsap.to(rig, { glow: quiet ? 1.5 : 0.45, duration: 0.8, ease: "power2.out" });
    room.current?.setQuiet(quiet);
  }, [quiet]);

  // The room sound only plays while its chapter is on screen.
  useEffect(() => {
    const st = ScrollTrigger.create({
      trigger: "#sound",
      start: "top bottom",
      end: "bottom top",
      onLeave: () => setListening(false),
      onLeaveBack: () => setListening(false),
    });
    return () => {
      st.kill();
      room.current?.dispose();
      room.current = null;
    };
  }, []);

  useEffect(() => {
    if (listening) {
      room.current ??= new RoomNoise();
      room.current.setMode(noiseMode);
      room.current.setQuiet(quiet);
      room.current.start();
    } else {
      room.current?.stop();
    }
    // quiet and noiseMode are also applied by their own effects
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [listening]);

  useEffect(() => {
    room.current?.setMode(noiseMode);
  }, [noiseMode]);

  // Opened from a link like /#finishes: go there once the scene is up.
  useEffect(() => {
    if (!ready) return;
    const id = location.hash.slice(1) as SectionId;
    if (!SECTIONS.some((s) => s.id === id)) return;
    const t = window.setTimeout(() => jumpTo(id, { push: false }), 50);
    return () => window.clearTimeout(t);
  }, [ready]);

  // Opening sequence: runs once both the loader has counted to 100 (a CSS
  // animation, see .odo) and the WebGL scene is up with its shaders compiled
  // (see Warmup in Scene), whichever comes last.
  useGSAP(
    () => {
      if (!ready) return;
      const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      const d = (s: number) => (reduce ? 0 : s);
      const strip = document.querySelector<HTMLElement>(".odo--h .odo__strip");
      const counted = strip?.getAnimations()[0]?.finished ?? Promise.resolve();
      let tl: gsap.core.Timeline | null = null;
      let alive = true;
      const go = () => {
        if (!alive) return;
        tl = gsap.timeline();
        tl.to(".loader", { yPercent: -100, duration: d(0.6), ease: "expo.inOut" })
          .set(".loader", { display: "none" })
          .to(rig, { intro: 1, duration: d(1.6), ease: "expo.out" }, "-=0.4")
          .from(".giant span", { yPercent: 115, duration: d(0.9), ease: "expo.out", stagger: d(0.05) }, "<")
          .from(".hero .fade", { autoAlpha: 0, y: 16, duration: d(0.6), ease: "power2.out", stagger: d(0.08) }, "-=0.75")
          .from(".bar", { autoAlpha: 0, duration: d(0.6) }, "<");
      };
      counted.then(go, go);
      return () => {
        alive = false;
        tl?.kill();
      };
    },
    { scope: root, dependencies: [ready] },
  );

  // One scrubbed timeline drives every pose of the headphones. Each pose is
  // framed into its section's stage box, measured now from the live layout.
  useGSAP(
    () => {
      const shot = Object.fromEntries(
        Object.entries(SHOTS).map(([k, s]) => [k, frameShot(s)]),
      ) as Record<keyof typeof SHOTS, object>;
      gsap.set(rig, shot.hero);

      const top = (id: string) => document.getElementById(id)!.offsetTop;
      const vh = window.innerHeight;
      const tM = top("materials");
      const tA = top("apart");
      const tS = top("sound");
      const tF = top("finishes");
      const tP = top("specs");

      const tl = gsap.timeline({
        defaults: { ease: "power2.inOut" },
        scrollTrigger: { start: 0, end: tP, scrub: 1.1 },
      });
      const seg = (from: number, to: number, pose: object, ease?: string) =>
        tl.to(rig, { ...pose, duration: to - from, ...(ease ? { ease } : {}) }, from);

      // Every move ends a little before its chapter pins, and the copy only rises
      // after that, so text never appears under a product that is still travelling.
      const early = vh * 0.2;
      seg(0, tM - early, shot.materials);
      seg(tM + vh * 0.45, tA - early, shot.apartStart);
      // the teardown: apart (layers leave one by one), a pause to explore, back together
      seg(tA, tA + vh * 1.2, shot.apart, "power1.inOut");
      seg(tA + vh * 2.2, tA + vh * 2.9, shot.apartEnd, "power1.inOut");
      seg(tA + vh * 3.05, tS - early, shot.sound);
      seg(tS + vh * 0.45, tF - early, shot.finishes);
      seg(tF + vh * 0.45, tP - early, shot.specs);
      tl.set({}, {}, tP);

      nav.tl = tl;
      nav.stops = { top: 0, materials: tM, apart: tA, sound: tS, finishes: tF, specs: tP };

      // Copy for each chapter arrives once its chapter has (nearly) pinned.
      gsap.utils.toArray<HTMLElement>(".chapter").forEach((el) => {
        gsap.from(el.querySelectorAll(".rise"), {
          y: 28,
          autoAlpha: 0,
          duration: 0.8,
          ease: "power3.out",
          stagger: 0.08,
          scrollTrigger: { trigger: el, start: "top 12%", toggleActions: "play none none reverse" },
        });
      });

      // ...and fades out as it leaves. Each chapter's pin lets go when the chapter's
      // bottom reaches the bottom of the screen; the fade starts 20vh before that, so
      // it is gone before the product moves on, and finishes as the copy slides up.
      // Opacity sits on the wrappers, so it never fights the .rise tweens above.
      gsap.utils.toArray<HTMLElement>(".chapter:not(.chapter--last)").forEach((el) => {
        gsap.fromTo(
          el.querySelectorAll(".pin > :not(.stage-box)"),
          { autoAlpha: 1, y: 0 },
          {
            autoAlpha: 0,
            y: -40,
            ease: "none",
            immediateRender: false,
            scrollTrigger: { trigger: el, start: "bottom 120%", end: "bottom 70%", scrub: true },
          },
        );
      });

      // The hero's words fade as the page lifts off them; the giant wordmark sinks
      // slightly slower than the page.
      gsap.fromTo(
        ".hero__title, .hero__foot",
        { autoAlpha: 1 },
        {
          autoAlpha: 0,
          ease: "none",
          immediateRender: false,
          scrollTrigger: { trigger: ".hero", start: "top top", end: "60% top", scrub: true },
        },
      );
      gsap.to(".giant", { yPercent: 28, ease: "none", scrollTrigger: { trigger: ".hero", start: "top top", end: "bottom top", scrub: true } });

      return () => {
        if (nav.tl === tl) nav.tl = null;
      };
    },
    { scope: root, dependencies: [layoutKey], revertOnUpdate: true },
  );

  return (
    <div ref={root}>
      <div className="loader" aria-hidden="true">
        {/* an odometer run by CSS (see .odo): it starts with the first paint and keeps a steady
            pace while JavaScript is busy building the scene */}
        <span className="loader__count">
          <span className="odo odo--h">
            <span className="odo__strip">
              <span>0</span>
              <span>1</span>
            </span>
          </span>
          {["t", "o"].map((k) => (
            <span key={k} className={`odo odo--${k}`}>
              <span className="odo__strip">
                {[0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 0].map((n, i) => (
                  <span key={i}>{n}</span>
                ))}
              </span>
            </span>
          ))}
        </span>
      </div>

      <Header />
      {/* covers the page while a header link jumps between sections */}
      <div className="veil" aria-hidden="true" />

      <div className="stage" aria-hidden="true">
        <Scene
          colorway={colorway}
          onReady={() => setReady(true)}
          onCycleFinish={() => setFinish((f) => (f + 1) % COLORWAYS.length)}
          onToggleQuiet={() => {
            setQuiet((q) => {
              const next = !q;
              playAncChime(next);
              return next;
            });
          }}
        />
      </div>
      <PartLabels />

      <main id="top">
        <section className="hero">
          <div className="stage-box hero__stage" data-stage="hero" aria-hidden="true" />
          <h1 className="hero__title" aria-label="Doma One">
            <span className="giant" aria-hidden="true">
              {"DOMA".split("").map((c, i) => (
                <span key={i}>{c}</span>
              ))}
            </span>
            <span className="fade hero__model" aria-hidden="true">One</span>
          </h1>
          <div className="hero__foot">
            <p className="fade hero__lede">
              Wireless over-ear headphones, turned from a single block of aluminium.
            </p>
            <p className="fade hero__hint">Drag to turn them. Scroll to take them apart.</p>
          </div>
        </section>

        <section id="materials" className="chapter chapter--left">
          <div className="pin">
            <div className="stage-box stage-box--bleed" data-stage="materials" aria-hidden="true" />
            <div className="copy">
              <h2 className="rise">Aluminium that still shows the lathe.</h2>
              <p className="rise">
                Each cup is turned, bead-blasted and anodised. The fine rings on the cap are the
                tool&rsquo;s own path, left in on purpose.
              </p>
            </div>
          </div>
        </section>

        <section id="apart" className="chapter chapter--apart">
          <div className="pin">
            {/* one column for the words, sized by the screen; see .apart__side */}
            <div className="apart__side">
              <div className="copy apart__intro">
                <h2 className="rise">Seven layers between you and the room.</h2>
                <p className="rise">The right cup comes apart front to back, then goes back together.</p>
              </div>
              <PartsPanel />
            </div>
            <div className="stage-box apart__stage" data-stage="apart" aria-hidden="true" />
          </div>
        </section>

        <section id="sound" className="chapter chapter--right">
          <div className="pin">
            <div className="stage-box" data-stage="sound" aria-hidden="true" />
            <Wave quiet={quiet} mode={noiseMode} />
            <div className="copy">
              <h2 className="rise">Quiet is a switch.</h2>
              <p className="rise">
                Six microphones listen to the room and cancel wind and rumble before they reach you.
                Try it on the wave behind this text, or put on headphones and test both environments.
              </p>
              <label className="rise switch">
                <input type="checkbox" role="switch" checked={quiet} onChange={(e) => setQuiet(e.target.checked)} />
                <span className="switch__track" aria-hidden="true"><span className="switch__thumb" /></span>
                <span>Noise cancelling {quiet ? "on" : "off"}</span>
              </label>
              <div className="rise sound-controls">
                <div className="sound-modes" role="group" aria-label="Sound test mode">
                  <button
                    type="button"
                    className="sound-mode"
                    aria-pressed={noiseMode === "bass"}
                    onClick={() => setNoiseMode("bass")}
                  >
                    Deep bass
                  </button>
                  <button
                    type="button"
                    className="sound-mode"
                    aria-pressed={noiseMode === "room"}
                    onClick={() => setNoiseMode("room")}
                  >
                    Room rumble
                  </button>
                  <button
                    type="button"
                    className="sound-mode"
                    aria-pressed={noiseMode === "wind"}
                    onClick={() => setNoiseMode("wind")}
                  >
                    Wind gusts
                  </button>
                </div>
                <button
                  type="button"
                  className="listen"
                  aria-pressed={listening}
                  onClick={() => setListening((v) => !v)}
                >
                  <svg viewBox="0 0 24 24" aria-hidden="true">
                    <path d="M4 9v6h4l5 4V5L8 9H4z" />
                    {listening ? (
                      <path d="M16 8.5a5 5 0 0 1 0 7M18.5 6a8.5 8.5 0 0 1 0 12" fill="none" />
                    ) : (
                      <path d="M16.5 9.5l5 5m0-5l-5 5" fill="none" />
                    )}
                  </svg>
                  {listening
                    ? `Stop ${noiseMode === "bass" ? "bass test" : noiseMode === "wind" ? "wind sound" : "room sound"}`
                    : `Play ${noiseMode === "bass" ? "bass test" : noiseMode === "wind" ? "wind sound" : "room sound"}`}
                </button>
              </div>
            </div>
          </div>
        </section>

        <section id="finishes" className="chapter chapter--center">
          <div className="pin">
            <div className="stage-box" data-stage="finishes" aria-hidden="true" />
            <div className="copy">
              <h2 className="rise">Four finishes.</h2>
              <div className="rise swatches" role="group" aria-label="Finish">
                {COLORWAYS.map((c, i) => (
                  <button
                    key={c.id}
                    type="button"
                    className="swatch"
                    aria-pressed={i === finish}
                    onClick={() => setFinish(i)}
                  >
                    <span className="swatch__dot" style={{ background: `linear-gradient(135deg, ${c.shell} 50%, ${c.leather} 50%)` }} />
                    {c.name}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </section>

        <section id="specs" className="chapter chapter--left chapter--last">
          <div className="pin">
            <div className="stage-box" data-stage="specs" aria-hidden="true" />
            <div className="copy">
              <h2 className="rise">Specifications</h2>
              <dl className="rise specs">
                {SPECS.map(([k, v]) => (
                  <div key={k}>
                    <dt>{k}</dt>
                    <dd>{v}</dd>
                  </div>
                ))}
              </dl>
              <p className="rise note">
                Doma One is a concept. It isn&rsquo;t a real product and nothing here is for sale.
                The headphones are modelled entirely in code.
              </p>
            </div>
          </div>
        </section>
      </main>

      <footer className="foot">
        <span>&copy; 2026 Doma by windyoncloud</span>
      </footer>
    </div>
  );
}
