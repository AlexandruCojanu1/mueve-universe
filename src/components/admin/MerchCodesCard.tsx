"use client";
import { useState } from "react";
import { MerchCodesSchema, type MerchCode, type MerchCodesView } from "@/contract/merch-codes";
import { saveMerchCodes } from "@/data/gate";
import { MERCH_ITEM_IDS, MERCH_ITEMS } from "@/lib/merch";

type Row = Omit<MerchCode, "value"> & { value: string };

const toRows = (v: MerchCodesView): Row[] =>
  v.map(({ code, kind, value, item, active }) => ({ code, kind, value: String(value), item, active }));
const fromRows = (rows: Row[]) =>
  rows.map((r) => ({ ...r, value: r.value.trim() === "" ? Number.NaN : Number(r.value.trim()) }));

/** Admin: codurile de reducere la merch. Omul le scrie pe pagina de plată Stripe. */
export default function MerchCodesCard({ initial }: { initial: MerchCodesView }) {
  const [view, setView] = useState(initial);
  const [rows, setRows] = useState<Row[]>(() => toRows(initial));
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const parsed = MerchCodesSchema.safeParse(fromRows(rows));
  const error = parsed.success ? null : (parsed.error.issues[0]?.message ?? "Date greșite.");
  const dirty = JSON.stringify(rows) !== JSON.stringify(toRows(view));
  const set = (i: number, p: Partial<Row>) => setRows((rs) => rs.map((r, j) => (j === i ? { ...r, ...p } : r)));

  async function save() {
    if (!parsed.success) return;
    setSaving(true);
    setMsg(null);
    try {
      const v = await saveMerchCodes(parsed.data);
      setView(v);
      setRows(toRows(v));
      const live = v.filter((c) => c.live).map((c) => c.code);
      setMsg({
        ok: true,
        text: live.length ? `Salvat. Merg acum: ${live.join(", ")}.` : "Salvat. Momentan nu merge niciun cod.",
      });
    } catch (err) {
      setMsg({ ok: false, text: err instanceof Error ? err.message : "Nu am putut salva." });
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="dash-card tk-mgr" style={{ marginBottom: "1.5rem" }}>
      <div className="dash-card-label">Coduri de reducere la merch</div>
      <p className="tk-give-note">
        Clientul scrie codul pe pagina de plată și vede prețul redus înainte să plătească. Reducerea în lei se scade o
        singură dată din comandă, nu la fiecare bucată.
      </p>
      <div className="tk-mgr-waves">
        {rows.map((r, i) => {
          const name = r.code || `codul ${i + 1}`;
          const saved = view.find((c) => c.code === r.code.trim());
          const st = !saved ? "Nou, nesalvat" : saved.live ? "Merge acum" : "Oprit";
          return (
            <div key={i} className="tk-mgr-wave tk-mcode" data-active={saved?.live ? "" : undefined}>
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
                <span>Reducere</span>
                <input
                  inputMode="numeric"
                  value={r.value}
                  onChange={(e) => set(i, { value: e.target.value })}
                  aria-label={`Reducere ${name}`}
                />
              </label>
              <label>
                <span>Tip</span>
                <select
                  value={r.kind}
                  onChange={(e) => set(i, { kind: e.target.value as Row["kind"] })}
                  aria-label={`Tipul reducerii ${name}`}
                >
                  <option value="percent">%</option>
                  <option value="amount">lei</option>
                </select>
              </label>
              <label>
                <span>Produs</span>
                <select
                  value={r.item}
                  onChange={(e) => set(i, { item: e.target.value as Row["item"] })}
                  aria-label={`Produsul pentru ${name}`}
                >
                  <option value="all">Toate produsele</option>
                  {MERCH_ITEM_IDS.map((id) => (
                    <option key={id} value={id}>
                      {MERCH_ITEMS[id].productName} ({MERCH_ITEMS[id].amountBani / 100} lei)
                    </option>
                  ))}
                </select>
              </label>
              <label className="tk-switch tk-promo-switch">
                <input type="checkbox" checked={r.active} onChange={(e) => set(i, { active: e.target.checked })} />
                <span>
                  <strong>{r.active ? "Pornit" : "Oprit"}</strong>
                </span>
              </label>
              <div className="tk-mgr-head">
                <span className={saved?.live ? "tk-mgr-badge" : "tk-mgr-badge tk-mgr-badge-soft"}>{st}</span>
                <button
                  type="button"
                  className="tk-link"
                  onClick={() => setRows((rs) => rs.filter((_, j) => j !== i))}
                  aria-label={`Scoate ${name}`}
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
          onClick={() => setRows((rs) => [...rs, { code: "", kind: "percent", value: "20", item: "all", active: true }])}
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
