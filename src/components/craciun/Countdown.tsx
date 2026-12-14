"use client";
import { useEffect, useState } from "react";

const pad = (n: number) => String(n).padStart(2, "0");

/** „Până pe gheață mai sunt”: zile/ore/min/sec până la început; apoi mesaj. */
export default function Countdown({ startsAt, endsAt }: { startsAt: string; endsAt: string }) {
  const start = Date.parse(startsAt);
  const end = Date.parse(endsAt);
  const [now, setNow] = useState<number | null>(null);

  useEffect(() => {
    const tick = () => setNow(Date.now());
    const first = setTimeout(tick, 0);
    const id = setInterval(tick, 1000);
    return () => {
      clearTimeout(first);
      clearInterval(id);
    };
  }, []);

  if (now !== null && now >= end) {
    return <p className="xm-count-msg">Ne-am văzut pe gheață. Mulțumim că ai fost cu noi!</p>;
  }
  if (now !== null && now >= start) {
    return <p className="xm-count-msg">Suntem pe gheață chiar acum. Hai și tu!</p>;
  }

  const left = now === null ? null : Math.max(0, start - now);
  const parts: [string, number | null][] = [
    ["Zile", left === null ? null : Math.floor(left / 86_400_000)],
    ["Ore", left === null ? null : Math.floor(left / 3_600_000) % 24],
    ["Min", left === null ? null : Math.floor(left / 60_000) % 60],
    ["Sec", left === null ? null : Math.floor(left / 1000) % 60],
  ];

  return (
    <div className="xm-count">
      <div className="xm-count-label">Până pe gheață mai sunt</div>
      <div className="xm-count-row" role="timer" aria-live="off">
        {parts.map(([label, v]) => (
          <div key={label} className="xm-count-cell">
            <strong>{v === null ? "--" : pad(v)}</strong>
            <span>{label}</span>
          </div>
        ))}
      </div>
    </div>
  );
}
