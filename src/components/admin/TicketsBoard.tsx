"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import {
  INVITE_WAVE,
  type AdminTicket,
  type EventState,
  type EventStats,
  type GiveawayState,
  type GiveawayWinner,
  type PromoCodesView,
  type TicketEvent,
  type TicketPlan,
} from "@/contract/event";
import { drawGiveaway, resendTicketEmail, saveSalesState } from "@/data/gate";
import TicketManager from "@/components/admin/TicketManager";
import { InvitesCard, PromoCodesCard } from "@/components/admin/TicketExtras";

const TZ = "Europe/Bucharest";
const lei = (b: number) => (b / 100).toLocaleString("ro-RO", { maximumFractionDigits: 2 });
const dt = (iso: string) =>
  new Date(iso).toLocaleString("ro-RO", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", timeZone: TZ });

const SALES: { v: EventState["sales"]; label: string }[] = [
  { v: "open", label: "Se vând" },
  { v: "sold_out", label: "Sold out" },
  { v: "closed", label: "Vânzare închisă" },
];

const DEMO_WINNERS = ["Alexandru Luca", "Razvan Ologu"];

/** Admin bilete: starea vânzării, cifre pe wave-uri (se schimbă singure după vânzări), lista biletelor. */
export default function TicketsBoard({
  event,
  state,
  stats,
  tickets,
  q,
  giveaway,
  plan,
  codes,
}: {
  event: TicketEvent;
  state: EventState;
  stats: EventStats;
  tickets: AdminTicket[];
  q: string;
  giveaway: GiveawayState;
  plan: TicketPlan;
  codes: PromoCodesView;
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

  const [drawing, setDrawing] = useState(false);
  const [winner, setWinner] = useState<GiveawayWinner | "empty" | null>(null);
  const [drawErr, setDrawErr] = useState<string | null>(null);

  // /admin/bilete?demo=1: prezentare, nume fixe, nu atinge biletele reale si nu scrie nimic in baza
  const [demoN, setDemoN] = useState(0);
  const isDemo = () => new URLSearchParams(window.location.search).has("demo");

  async function draw() {
    setDrawing(true);
    setDrawErr(null);
    try {
      if (isDemo()) {
        const buyerName = DEMO_WINNERS[demoN];
        setWinner(
          buyerName
            ? { code: `DEMO-000${demoN + 1}`, buyerName, seq: 1, of: 1, wonAt: new Date().toISOString() }
            : "empty",
        );
        setDemoN(demoN + 1);
        return;
      }
      const r = await drawGiveaway();
      setWinner(r.status === "ok" ? r.winner : "empty");
      router.refresh();
    } catch (err) {
      setDrawErr(err instanceof Error ? err.message : "Nu am putut extrage.");
    } finally {
      setDrawing(false);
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
  const [mailing, setMailing] = useState<Record<string, string>>({});

  async function mailTickets(sessionId: string) {
    setMailing((m) => ({ ...m, [sessionId]: "Se trimite…" }));
    try {
      await resendTicketEmail(sessionId);
      setMailing((m) => ({ ...m, [sessionId]: "Trimis" }));
    } catch (err) {
      setMailing((m) => ({ ...m, [sessionId]: err instanceof Error ? err.message : "Mailul nu a plecat." }));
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
                ? `${current.name} · ${lei(current.priceBani)} lei${
                    current.left == null
                      ? ""
                      : event.leftVisible
                        ? ` · mai sunt ${current.left}`
                        : ` (mai sunt ${current.left}, ascuns pe pagină)`
                  }`
                : event.sales === "paused"
                  ? "Pauză: wave-ul activ nu mai are bilete"
                  : "Vânzarea nu e deschisă"}
            </div>
            <div className="tk-now-note">
              Wave-ul activ, prețurile și biletele de vânzare le schimbi mai jos, la Gestionare bilete.
            </div>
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

      <TicketManager plan={plan} event={event} stats={stats} adminSales={state.sales} />

      <PromoCodesCard initial={codes} />

      <InvitesCard slug={event.slug} />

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
              <div className="dash-card-meta">
                {lei(w.revenueBani)} lei{w.held ? ` · ${w.held} în plată` : ""}
              </div>
            </div>
          );
        })}
        <div className="dash-card">
          <div className="dash-card-label">Total</div>
          <div className="dash-card-value">{stats.sold}</div>
          <div className="dash-card-meta">
            {lei(revenue)} lei · {stats.used} intrați
            {stats.invites ? ` · +${stats.invites} ${stats.invites === 1 ? "invitație" : "invitații"}` : ""}
          </div>
        </div>
      </section>

      <section className="dash-card tk-give">
        <div className="dash-card-label">Giveaway</div>
        <p className="tk-give-note">
          Extrage la întâmplare un bilet scanat la poartă, deci doar oameni care sunt pe patinoar. Fiecare apăsare dă încă un
          câștigător, fără repetări. În extragere acum: <strong>{giveaway.eligible}</strong>{" "}
          {giveaway.eligible === 1 ? "bilet" : "bilete"}.
        </p>
        <button type="button" className="tk-btn tk-give-btn" onClick={draw} disabled={drawing}>
          {drawing ? "Se extrage…" : giveaway.winners.length ? "Extrage încă un câștigător" : "Extrage câștigătorul"}
        </button>
        {drawErr ? <p className="tk-give-err" role="alert">{drawErr}</p> : null}
        {winner === "empty" ? (
          <p className="tk-give-err" role="status">
            Nu mai e niciun bilet în extragere. Intră în ea doar biletele scanate la poartă care n-au câștigat deja.
          </p>
        ) : winner ? (
          <div className="tk-give-win" role="status">
            {winner.code.startsWith("DEMO-") ? <div className="tk-give-hint">DEMO, nu e extragere reală</div> : null}
            <div className="tk-give-code">{winner.code}</div>
            <div className="tk-give-who">
              {winner.buyerName} · biletul {winner.seq} din {winner.of}
            </div>
            <div className="tk-give-hint">Câștigă cine arată biletul cu codul ăsta.</div>
          </div>
        ) : null}
        {giveaway.winners.length ? (
          <ol className="tk-give-list">
            {giveaway.winners.map((w) => (
              <li key={w.code}>
                <span className="tk-code">{w.code}</span> {w.buyerName} · biletul {w.seq} din {w.of} · {dt(w.wonAt)}
              </li>
            ))}
          </ol>
        ) : null}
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
          <p className="tk-empty">{q ? `Niciun bilet pentru „${q}”.` : "Încă nu e niciun bilet."}</p>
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
                    <td>{t.buyerEmail || "—"}</td>
                    <td>
                      {t.seq} din {t.of}
                    </td>
                    <td>
                      {t.waveId === INVITE_WAVE
                        ? "Invitație"
                        : `${event.waves.find((w) => w.id === t.waveId)?.name ?? t.waveId} · ${lei(t.priceBani)} lei${
                            t.promoCode ? ` · ${t.promoCode}` : ""
                          }`}
                    </td>
                    <td>{t.usedAt ? <span className="tk-used">a intrat {dt(t.usedAt)}</span> : <span className="tk-free">nu încă</span>}</td>
                    <td>
                      {t.seq === 1 ? (
                        <>
                          <button type="button" className="tk-link" onClick={() => copyLink(t.sessionId)}>
                            {copied === t.sessionId ? "Copiat" : "Copiază link-ul"}
                          </button>
                          {t.waveId === INVITE_WAVE ? null : (
                            <>
                              {" "}
                              ·{" "}
                              <button
                            type="button"
                            className="tk-link"
                            disabled={mailing[t.sessionId] === "Se trimite…"}
                            onClick={() => mailTickets(t.sessionId)}
                          >
                            {mailing[t.sessionId] ?? "Trimite pe mail"}
                              </button>
                            </>
                          )}
                        </>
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
