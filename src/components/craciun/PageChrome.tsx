"use client";
import { useEffect, useState } from "react";

type Sec = { id: string; label: string; tone: "red" | "light" };

/**
 * Punctele de navigare din dreapta + apariția secțiunilor la scroll.
 * Fără JS conținutul e vizibil; animația pornește doar după montare.
 */
export default function PageChrome({ sections }: { sections: Sec[] }) {
  const [active, setActive] = useState(sections[0]?.id);

  useEffect(() => {
    const root = document.querySelector<HTMLElement>(".xm");
    root?.setAttribute("data-ready", "");

    const reveal = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          if (e.isIntersecting) {
            e.target.classList.add("is-in");
            reveal.unobserve(e.target);
          }
        }
      },
      { threshold: 0.15 },
    );
    document.querySelectorAll(".xm [data-reveal]").forEach((el) => reveal.observe(el));

    const spy = new IntersectionObserver(
      (entries) => {
        for (const e of entries) if (e.isIntersecting) setActive(e.target.id);
      },
      { rootMargin: "-45% 0px -45% 0px" },
    );
    sections.forEach((s) => {
      const el = document.getElementById(s.id);
      if (el) spy.observe(el);
    });

    return () => {
      reveal.disconnect();
      spy.disconnect();
    };
  }, [sections]);

  const tone = sections.find((s) => s.id === active)?.tone ?? "red";

  return (
    <nav className="xm-dots" data-tone={tone} aria-label="Secțiuni">
      {sections.map((s) => (
        <a
          key={s.id}
          href={`#${s.id}`}
          aria-label={s.label}
          aria-current={s.id === active ? "true" : undefined}
        />
      ))}
    </nav>
  );
}
