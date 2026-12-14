"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import type { AdminTicket, EventState, EventStats, TicketEvent } from "@/contract/event";
import { saveSalesState } from "@/data/gate";

const TZ = "Europe/Bucharest";
const lei = (b: number) => (b / 100).toLocaleString("ro-RO", { maximumFractionDigits: 2 });
const dt = (iso: string) =>
  new Date(iso).toLocaleString("ro-RO", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", timeZone: TZ });

const SALES: { v: EventState["sales"]; label: string }[] = [
  { v: "open", label: "Se vând" },
  { v: "sold_out", label: "Sold out" },
  { v: "closed", label: "Vânzare închisă" },
];

/** Admin bilete: starea vânzării, cifre pe wave-uri (se schimbă singure după vânzări), lista biletelor. */
export default function TicketsBoard({
  event,
  state,
  stats,
  tickets,
  q,
}: {
  event: TicketEvent;
  state: EventState;
  stats: EventStats;
  tickets: AdminTicket[];
  q: string;
}) {
  const router = useRouter();
  const [sales, setSales] = useState(state.sales);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState<string | null>(null);
  const [copied, setCopied] = useState<string | null>(null);
  const dirty = sales !== state.sales;
  const current = event.waves.find((w) => w.status === "current");

  async function save() {
    setSaving(true);
    setSaved(null);
    try {
      await saveSalesState({ sales });
      setSaved("Salvat. Pagina s-a schimbat.");
      router.refresh();
    } catch (err) {
      setSaved(err instanceof Error ? err.message : "Nu am putut salva.");
    } finally {
      setSaving(false);
    }
  }

  async function copyLink(sessionId: string) {
    const url = `${window.location.origin}/${event.slug}/bilete?s=${encodeURIComponent(sessionId)}`;
    try {
      await navigator.clipboard.writeText(url);
      setCopied(sessionId);
    } catch {
      window.prompt("Link-ul cu biletele", url);
    }
  }
  const revenue = stats.waves.reduce((a, w) => a + w.revenueBani, 0);

  return (
    <div className="tk-admin">
      <section className="dash-card">
        <div className="dash-card-label">Vânzare</div>
        <div className="tk-row">
          <div className="tk-now">
            <div className="tk-now-label">Pe pagină acum</div>
            <div className="tk-now-value">
              {current
                ? `${current.name} · ${lei(current.priceBani)} lei${current.left != null ? ` · mai sunt ${current.left}` : ""}`
                : "Vânzarea nu e deschisă"}
            </div>
            <div className="tk-now-note">Wave-ul se schimbă singur: 50 la 40 lei, 70 la 50 lei, restul la 60 lei.</div>
          </div>
          <fieldset className="tk-seg">
            <legend>Stare</legend>
            {SALES.map((s) => (
              <label key={s.v} data-on={sales === s.v ? "" : undefined}>
                <input type="radio" name="sales" value={s.v} checked={sales === s.v} onChange={() => setSales(s.v)} />
                {s.label}
              </label>
            ))}
          </fieldset>
        </div>
        <div className="tk-row tk-save">
          <button type="button" className="tk-btn" disabled={!dirty || saving} onClick={save}>
            {saving ? "Se salvează…" : "Salvează"}
          </button>
          {saved ? <span role="status">{saved}</span> : null}
        </div>
      </section>

      <section className="tk-stats">
        {stats.waves.map((w) => {
          const meta = event.waves.find((x) => x.id === w.waveId);
          return (
            <div key={w.waveId} className="dash-card">
              <div className="dash-card-label">{meta?.name ?? w.waveId}</div>
              <div className="dash-card-value">
                {w.sold}
                {w.seats != null ? <small> / {w.seats}</small> : null}
              </div>
              <div className="dash-card-meta">{lei(w.revenueBani)} lei</div>
            </div>
          );
        })}
        <div className="dash-card">
          <div className="dash-card-label">Total</div>
          <div className="dash-card-value">{stats.sold}</div>
          <div className="dash-card-meta">{lei(revenue)} lei · {stats.used} intrați</div>
        </div>
      </section>

      <section className="dash-card">
        <div className="tk-row tk-listhead">
          <div className="dash-card-label">Bilete</div>
          <form className="tk-search" action="/admin/bilete" method="get">
            <label htmlFor="tk-q" className="sr-only">Caută</label>
            <input id="tk-q" name="q" defaultValue={q} placeholder="Nume, email sau cod" />
            <button type="submit" className="tk-btn">Caută</button>
          </form>
        </div>
        {tickets.length === 0 ? (
          <p className="tk-empty">{q ? `Niciun bilet pentru „${q}”.` : "Încă nu s-a vândut niciun bilet."}</p>
        ) : (
          <div className="dash-table-scroll">
            <table className="dash-table">
              <thead>
                <tr>
                  <th>Cod</th>
                  <th>Nume</th>
                  <th>Email</th>
                  <th>Bilet</th>
                  <th>Wave</th>
                  <th>Intrare</th>
                  <th>Comanda</th>
                </tr>
              </thead>
              <tbody>
                {tickets.map((t) => (
                  <tr key={t.token}>
                    <td className="tk-code">{t.code}</td>
                    <td>{t.buyerName}</td>
                    <td>{t.buyerEmail}</td>
                    <td>
                      {t.seq} din {t.of}
                    </td>
                    <td>
                      {event.waves.find((w) => w.id === t.waveId)?.name ?? t.waveId} · {lei(t.priceBani)} lei
                    </td>
                    <td>{t.usedAt ? <span className="tk-used">a intrat {dt(t.usedAt)}</span> : <span className="tk-free">nu încă</span>}</td>
                    <td>
                      {t.seq === 1 ? (
                        <button type="button" className="tk-link" onClick={() => copyLink(t.sessionId)}>
                          {copied === t.sessionId ? "Copiat" : "Copiază link-ul"}
                        </button>
                      ) : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
