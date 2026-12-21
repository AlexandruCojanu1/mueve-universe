"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { InviteSchema, PromoCodesSchema, type PromoCodesView } from "@/contract/event";
import { createInvite, savePromoCodes } from "@/data/gate";

type Row = { code: string; percent: string; afterSold: string; active: boolean };

const toRows = (v: PromoCodesView): Row[] =>
  v.codes.map((c) => ({ code: c.code, percent: String(c.percent), afterSold: String(c.afterSold), active: c.active }));
const int = (s: string) => (s.trim() === "" ? Number.NaN : Number(s.trim()));
const fromRows = (rows: Row[]) =>
  rows.map((r) => ({
    code: r.code,
    percent: int(r.percent),
    afterSold: r.afterSold.trim() === "" ? 0 : int(r.afterSold),
    active: r.active,
  }));

/** Admin: codurile de reducere la bilete. Omul le scrie pe pagina de plată Stripe. */
export function PromoCodesCard({ initial }: { initial: PromoCodesView }) {
  const router = useRouter();
  const [view, setView] = useState(initial);
  const [rows, setRows] = useState<Row[]>(() => toRows(initial));
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const parsed = PromoCodesSchema.safeParse(fromRows(rows));
  const error = parsed.success ? null : (parsed.error.issues[0]?.message ?? "Date greșite.");
  const dirty = JSON.stringify(rows) !== JSON.stringify(toRows(view));
  const set = (i: number, p: Partial<Row>) => setRows((rs) => rs.map((r, j) => (j === i ? { ...r, ...p } : r)));

  function status(r: Row): string {
    const s = view.codes.find((c) => c.code === r.code.trim().toUpperCase());
    if (!s) return "Nou, nesalvat";
    if (s.live) return "Merge acum";
    if (!s.active) return "Oprit";
    const left = s.afterSold - view.sold;
    return left > 0 ? `Pornește după încă ${left} ${left === 1 ? "bilet plătit" : "bilete plătite"}` : "Pornit, nu merge încă";
  }

  async function save() {
    if (!parsed.success) return;
    setSaving(true);
    setMsg(null);
    try {
      const v = await savePromoCodes(parsed.data);
      setView(v);
      setRows(toRows(v));
      const live = v.codes.filter((c) => c.live).map((c) => c.code);
      setMsg({
        ok: true,
        text: live.length
          ? `Salvat. Pe pagina de plată merge acum: ${live.join(", ")}.`
          : "Salvat. Momentan nu merge niciun cod pe pagina de plată.",
      });
      router.refresh();
    } catch (err) {
      setMsg({ ok: false, text: err instanceof Error ? err.message : "Nu am putut salva." });
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="dash-card tk-mgr">
      <div className="dash-card-label">Coduri de reducere</div>
      <p className="tk-give-note">
        Omul scrie codul pe pagina de plată Stripe, la „Adaugă un cod promoțional”, și vede prețul redus înainte să
        plătească. Codurile merg doar la bilete. Un cod pornit merge după ce se vând atâtea bilete plătite cât scrie la
        prag (invitațiile nu se numără; 0 = imediat). Bilete plătite până acum: <strong>{view.sold}</strong>.
      </p>
      <div className="tk-mgr-waves">
        {rows.map((r, i) => {
          const st = status(r);
          return (
            <div key={i} className="tk-mgr-wave tk-promo" data-active={st === "Merge acum" ? "" : undefined}>
              <label>
                <span>Cod</span>
                <input
                  value={r.code}
                  autoCapitalize="characters"
                  spellCheck={false}
                  onChange={(e) => set(i, { code: e.target.value.toUpperCase() })}
                  aria-label={`Codul ${i + 1}`}
                />
              </label>
              <label>
                <span>Reducere (%)</span>
                <input
                  inputMode="numeric"
                  value={r.percent}
                  onChange={(e) => set(i, { percent: e.target.value })}
                  aria-label={`Reducere ${r.code || `codul ${i + 1}`}`}
                />
              </label>
              <label>
                <span>Prag (bilete plătite)</span>
                <input
                  inputMode="numeric"
                  value={r.afterSold}
                  placeholder="0 = imediat"
                  onChange={(e) => set(i, { afterSold: e.target.value })}
                  aria-label={`Pornește după câte bilete plătite, ${r.code || `codul ${i + 1}`}`}
                />
              </label>
              <label className="tk-switch tk-promo-switch">
                <input type="checkbox" checked={r.active} onChange={(e) => set(i, { active: e.target.checked })} />
                <span>
                  <strong>{r.active ? "Pornit" : "Oprit"}</strong>
                </span>
              </label>
              <div className="tk-mgr-head">
                <span className={st === "Merge acum" ? "tk-mgr-badge" : "tk-mgr-badge tk-mgr-badge-soft"}>{st}</span>
                <button
                  type="button"
                  className="tk-link"
                  onClick={() => setRows((rs) => rs.filter((_, j) => j !== i))}
                  aria-label={`Scoate ${r.code || `codul ${i + 1}`}`}
                >
                  Scoate
                </button>
              </div>
            </div>
          );
        })}
      </div>
      {rows.length < 20 ? (
        <button
          type="button"
          className="tk-link tk-promo-add"
          onClick={() => setRows((rs) => [...rs, { code: "", percent: "20", afterSold: "0", active: false }])}
        >
          + Adaugă un cod
        </button>
      ) : null}
      {dirty && error ? (
        <p className="tk-give-err" role="alert">
          {error}
        </p>
      ) : null}
      <div className="tk-row tk-save">
        <button type="button" className="tk-btn" disabled={!dirty || saving || !!error} onClick={save}>
          {saving ? "Se salvează…" : "Salvează codurile"}
        </button>
        {dirty ? (
          <button type="button" className="tk-link" onClick={() => (setRows(toRows(view)), setMsg(null))}>
            Renunță
          </button>
        ) : null}
        {msg ? (
          <span role="status" className={msg.ok ? "tk-ok" : "tk-give-err"}>
            {msg.text}
          </span>
        ) : null}
      </div>
    </section>
  );
}

/** Admin: invitații. Bilete gratuite, fără mail; admin-ul trimite singur link-ul. */
export function InvitesCard({ slug }: { slug: string }) {
  const router = useRouter();
  const [name, setName] = useState("");
  const [qty, setQty] = useState("1");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [done, setDone] = useState<{ link: string; name: string; n: number } | null>(null);
  const [copied, setCopied] = useState(false);

  async function make(e: React.FormEvent) {
    e.preventDefault();
    const parsed = InviteSchema.safeParse({ name, quantity: int(qty) });
    if (!parsed.success) {
      setErr(parsed.error.issues[0]?.message ?? "Date greșite.");
      return;
    }
    setBusy(true);
    setErr(null);
    setDone(null);
    setCopied(false);
    try {
      const sessionId = await createInvite(parsed.data);
      setDone({
        link: `${window.location.origin}/${slug}/bilete?s=${encodeURIComponent(sessionId)}`,
        name: parsed.data.name,
        n: parsed.data.quantity,
      });
      setName("");
      setQty("1");
      router.refresh();
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : "Nu am putut face invitațiile.");
    } finally {
      setBusy(false);
    }
  }

  async function copy(link: string) {
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
    } catch {
      window.prompt("Link-ul cu invitațiile", link);
    }
  }

  return (
    <section className="dash-card tk-mgr">
      <div className="dash-card-label">Invitații</div>
      <p className="tk-give-note">
        Bilete gratuite: fără plată, fără mail și fără factură. Nu iau din biletele puse la vânzare. Intră în capacitatea
        evenimentului și la giveaway, ca orice bilet scanat. Primești un link cu QR-urile, pe care îl trimiți tu.
      </p>
      <form className="tk-row tk-invite" onSubmit={make} noValidate>
        <label className="tk-plan-below tk-invite-name">
          <span>Numele invitatului</span>
          <input value={name} maxLength={60} onChange={(e) => setName(e.target.value)} autoComplete="off" />
        </label>
        <label className="tk-plan-below">
          <span>Câte bilete</span>
          <input inputMode="numeric" value={qty} onChange={(e) => setQty(e.target.value)} />
        </label>
        <button type="submit" className="tk-btn" disabled={busy}>
          {busy ? "Se fac…" : "Fă invitațiile"}
        </button>
      </form>
      {err ? (
        <p className="tk-give-err" role="alert">
          {err}
        </p>
      ) : null}
      {done ? (
        <div className="tk-invite-done" role="status">
          <span className="tk-ok">
            Gata: {done.n === 1 ? "o invitație" : `${done.n} invitații`} pentru {done.name}.
          </span>{" "}
          <button type="button" className="tk-link" onClick={() => copy(done.link)}>
            {copied ? "Copiat" : "Copiază link-ul"}
          </button>{" "}
          ·{" "}
          <a className="tk-link" href={done.link} target="_blank" rel="noreferrer">
            Deschide
          </a>
          <div className="tk-invite-url">{done.link}</div>
        </div>
      ) : null}
    </section>
  );
}
