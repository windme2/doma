"use client";

import { useEffect, useRef, useState } from "react";
import { SECTIONS, jumpTo, nav, type SectionId } from "@/lib/nav";

const pad = (n: number) => String(n).padStart(2, "0");

/** Section links go through jumpTo (fade, not a long scroll). */
export function NavLink({ id, ...rest }: { id: SectionId } & Omit<React.ComponentProps<"a">, "href" | "onClick">) {
  return (
    <a
      {...rest}
      href={id === "top" ? "#" : `#${id}`}
      onClick={(e) => {
        if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
        e.preventDefault();
        jumpTo(id);
      }}
    />
  );
}

/**
 * Hides while you read down the page and comes back as soon as you scroll
 * up. The hairline across the very top always shows how far through you are.
 */
export default function Header() {
  const bar = useRef<HTMLElement>(null);
  const fill = useRef<HTMLSpanElement>(null);
  const [active, setActive] = useState(0);

  useEffect(() => {
    let lastY = window.scrollY;
    let raf = 0;
    const update = () => {
      raf = 0;
      const y = window.scrollY;
      const vh = window.innerHeight;
      const max = document.documentElement.scrollHeight - vh;
      if (fill.current) fill.current.style.transform = `scaleX(${max > 0 ? Math.min(1, y / max).toFixed(4) : 0})`;

      const el = bar.current;
      if (el) {
        const dy = y - lastY;
        // off the hero, content can scroll under the bar (the spec list on phones): give it a backing
        el.toggleAttribute("data-scrolled", y >= 80);
        if (y < 80) el.removeAttribute("data-hidden");
        else if (!nav.busy && dy > 6) el.setAttribute("data-hidden", "");
        else if (dy < -6) el.removeAttribute("data-hidden");
      }
      if (Math.abs(y - lastY) > 6 || y < 80) lastY = y;

      // the section whose top has passed the middle of the screen
      let i = 0;
      SECTIONS.forEach((s, k) => {
        const node = document.getElementById(s.id);
        if (node && node.offsetTop <= y + vh * 0.5) i = k;
      });
      setActive(i);
    };
    const onScroll = () => {
      if (!raf) raf = requestAnimationFrame(update);
    };
    const onPop = () => {
      const id = (location.hash.slice(1) || "top") as SectionId;
      if (SECTIONS.some((s) => s.id === id)) jumpTo(id, { push: false });
    };
    update();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll);
    window.addEventListener("popstate", onPop);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
      window.removeEventListener("popstate", onPop);
    };
  }, []);

  return (
    <>
      <span className="progress" aria-hidden="true">
        <span ref={fill} />
      </span>
      <header className="bar" ref={bar}>
        <NavLink id="top" className="bar__mark">
          Doma
        </NavLink>
        <nav className="bar__nav" aria-label="Sections">
          {SECTIONS.slice(1).map((s, k) => (
            <NavLink key={s.id} id={s.id} aria-current={active === k + 1 ? "location" : undefined}>
              {s.label}
            </NavLink>
          ))}
        </nav>
        <span className="bar__count" aria-hidden="true">
          {pad(active + 1)} / {pad(SECTIONS.length)}
        </span>
      </header>
    </>
  );
}
