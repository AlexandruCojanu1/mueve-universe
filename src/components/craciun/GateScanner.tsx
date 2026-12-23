"use client";
import { useEffect, useRef, useState } from "react";
import type { ScanResult } from "@/contract/event";
import { scanTicket } from "@/data/gate";

const TZ = "Europe/Bucharest";
const hm = (iso: string) => new Date(iso).toLocaleTimeString("ro-RO", { hour: "2-digit", minute: "2-digit", timeZone: TZ });

type Shown = ScanResult | { status: "error"; msg: string };

/** Scanerul de la intrare: camera + cod scris de mână. Un bilet intră o singură dată. */
export default function GateScanner({ sold, used }: { sold: number; used: number }) {
  const boxRef = useRef<HTMLDivElement>(null);
  // Camera citește continuu: fără pauză, același bilet ar apărea „Deja folosit” imediat după „Intră”.
  const paused = useRef(false);
  const [camErr, setCamErr] = useState<string | null>(null);
  const [camOn, setCamOn] = useState(false);
  const [busy, setBusy] = useState(false);
  const [shown, setShown] = useState<Shown | null>(null);
  const [inside, setInside] = useState(used);
  const [code, setCode] = useState("");

  async function check(raw: string) {
    if (!raw.trim()) return;
    paused.current = true;
    setBusy(true);
    try {
      const r = await scanTicket(raw);
      setShown(r);
      if (r.status === "ok") setInside((n) => n + 1);
      if ("vibrate" in navigator) navigator.vibrate(r.status === "ok" ? 80 : [60, 60, 60]);
    } catch (err) {
      setShown({ status: "error", msg: err instanceof Error ? err.message : "Nu merge internetul. Încearcă din nou." });
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    let cancelled = false;
    let scanner: { stop: () => Promise<void> } | null = null;
    (async () => {
      try {
        const { Html5Qrcode } = await import("html5-qrcode");
        const el = boxRef.current;
        if (!el || cancelled) return;
        el.innerHTML = "";
        const host = document.createElement("div");
        host.id = "xm-gate-cam";
        el.appendChild(host);
        const s = new Html5Qrcode(host.id, { verbose: false });
        scanner = s;
        await s.start({ facingMode: "environment" }, { fps: 10, qrbox: { width: 240, height: 240 } }, (d) => { if (!paused.current) void check(d); }, () => {});
        if (cancelled) return void s.stop().catch(() => {});
        setCamOn(true);
      } catch {
        setCamErr("Nu pot porni camera. Dă voie browserului la cameră sau scrie codul de pe bilet mai jos.");
      }
    })();
    return () => {
      cancelled = true;
      scanner?.stop().catch(() => {});
    };
  }, []);

  return (
    <div className="xm-gate">
      <div className="xm-gate-count">
        <strong>{inside}</strong> intrați din <strong>{sold}</strong> bilete
      </div>

      <div className="xm-gate-cam" aria-label="Camera pentru QR">
        {/* html5-qrcode scrie singur aici; React nu are copii în div-ul ăsta */}
        <div className="xm-gate-cam-host" ref={boxRef} />
        {!camOn ? <p className="xm-gate-cam-msg">{camErr ? "Camera e oprită" : "Pornesc camera…"}</p> : null}
      </div>
      {camErr ? <p className="xm-gate-camerr" role="alert">{camErr}</p> : null}

      <form
        className="xm-gate-manual"
        onSubmit={(e) => {
          e.preventDefault();
          if (!busy) void check(code);
        }}
      >
        <label htmlFor="xm-gate-code">Cod de pe bilet</label>
        <div>
          <input
            id="xm-gate-code"
            value={code}
            onChange={(e) => setCode(e.target.value)}
            placeholder="ex. K7P2-M4QX"
            autoComplete="off"
            autoCapitalize="characters"
            inputMode="text"
            maxLength={20}
          />
          <button type="submit" className="xm-btn" disabled={busy || code.trim().length < 8}>
            Verifică
          </button>
        </div>
      </form>

      <div className="xm-gate-res" aria-live="assertive">
        {busy ? <div className="xm-gate-card" data-s="busy">Verific…</div> : null}
        {!busy && shown ? <Result r={shown} onNext={() => { paused.current = false; setShown(null); }} /> : null}
      </div>
    </div>
  );
}

function Result({ r, onNext }: { r: Shown; onNext: () => void }) {
  if (r.status === "ok") {
    return (
      <div className="xm-gate-card" data-s="ok">
        <div className="xm-gate-big">Intră</div>
        <p>
          {r.ticket.buyerName} · biletul {r.ticket.seq} din {r.ticket.of} · {r.ticket.code}
        </p>
        <button type="button" className="xm-gate-next" onClick={onNext}>Următorul</button>
      </div>
    );
  }
  if (r.status === "used") {
    return (
      <div className="xm-gate-card" data-s="bad">
        <div className="xm-gate-big">Deja folosit</div>
        <p>
          A intrat la ora {r.ticket.usedAt ? hm(r.ticket.usedAt) : "?"} · {r.ticket.buyerName} · biletul {r.ticket.seq} din{" "}
          {r.ticket.of} · {r.ticket.code}
        </p>
        <button type="button" className="xm-gate-next" onClick={onNext}>Următorul</button>
      </div>
    );
  }
  if (r.status === "unknown") {
    return (
      <div className="xm-gate-card" data-s="bad">
        <div className="xm-gate-big">Bilet necunoscut</div>
        <p>Codul nu e un bilet la petrecere. Cere emailul de confirmare sau verifică numele în admin.</p>
        <button type="button" className="xm-gate-next" onClick={onNext}>Următorul</button>
      </div>
    );
  }
  return (
    <div className="xm-gate-card" data-s="warn">
      <div className="xm-gate-big">Eroare</div>
      <p>{r.msg}</p>
      <button type="button" className="xm-gate-next" onClick={onNext}>Încearcă din nou</button>
    </div>
  );
}
