"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { TicketPlanSchema, isLeftVisible, wavesForSold, type TicketPlan, type Wave } from "@/contract/event";
import { saveTicketPlan } from "@/data/gate";

const lei = (b: number) => (b / 100).toLocaleString("ro-RO", { maximumFractionDigits: 2 });

const SHOW: { v: TicketPlan["showLeft"]; label: string }[] = [
  { v: "always", label: "Mereu" },
  { v: "below", label: "Doar spre final" },
  { v: "never", label: "Niciodată" },
];

type Row = { id: string; name: string; price: string; seats: string };

const toBani = (s: string) => (s.trim() === "" ? Number.NaN : Math.round(Number(s.replace(",", ".")) * 100));
const toInt = (s: string) => (s.trim() === "" ? Number.NaN : Number(s));
/** Cheia de comparat (jsonb din baza de date schimbă ordinea câmpurilor). */
const planKey = (p: TicketPlan) =>
  `${p.waves.map((w) => `${w.id}:${w.priceBani}:${w.seats}`).join("|")}|${p.showLeft}|${p.leftBelow}`;

/**
 * Admin: prețul și locurile fiecărui wave, plus când arată pagina „mai sunt X”.
 * Ce scrie pe pagină rămâne adevărat: cifra vine din biletele vândute și din planul de aici.
 */
export default function WavePlanCard({
  plan,
  names,
  sold,
  salesOpen,
}: {
  plan: TicketPlan;
  names: Record<string, string>;
  sold: number;
  salesOpen: boolean;
}) {
  const router = useRouter();
  const start = (): Row[] =>
    plan.waves.map((w) => ({
      id: w.id,
      name: names[w.id] ?? w.id,
      price: String(w.priceBani / 100),
      seats: w.seats == null ? "" : String(w.seats),
    }));
  const [rows, setRows] = useState<Row[]>(start);
  const [showLeft, setShowLeft] = useState(plan.showLeft);
  const [below, setBelow] = useState(String(plan.leftBelow));
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  const draft = {
    waves: rows.map((r, i) => ({
      id: r.id,
      priceBani: toBani(r.price),
      seats: i === rows.length - 1 ? null : toInt(r.seats),
    })),
    showLeft,
    // pragul contează doar la „Doar spre final”; altfel păstrăm ce era salvat
    leftBelow: showLeft === "below" || Number.isFinite(toInt(below)) ? toInt(below) : plan.leftBelow,
  };
  const parsed = TicketPlanSchema.safeParse(draft);
  let error: string | null = null;
  if (!parsed.success) {
    const iss = parsed.error.issues[0];
    const i = iss?.path[0] === "waves" && typeof iss.path[1] === "number" ? iss.path[1] : -1;
    const text = iss?.message ?? "Verifică cifrele.";
    error = i >= 0 && !text.startsWith("Wave") ? `${rows[i]?.name}: ${text}` : text;
  }
  const dirty = !parsed.success || planKey(parsed.data) !== planKey(plan);

  let preview = "";
  if (parsed.success) {
    const waves: Wave[] = wavesForSold(
      parsed.data.waves.map((w, i) => ({ ...w, name: rows[i].name })),
      sold,
    );
    const cur = waves.find((w) => w.status === "current");
    if (cur) {
      const shown = isLeftVisible(parsed.data, cur.left);
      preview = `${cur.name} · ${lei(cur.priceBani)} lei${shown ? ` · mai sunt ${cur.left}` : ""}`;
      if (!shown && cur.left != null) preview += ` (fără „mai sunt”, în realitate mai sunt ${cur.left})`;
    }
  }

  function set(i: number, k: "price" | "seats", v: string) {
    setRows((rs) => rs.map((r, j) => (j === i ? { ...r, [k]: v } : r)));
    setMsg(null);
  }

  async function save() {
    if (!parsed.success) return;
    setSaving(true);
    setMsg(null);
    try {
      await saveTicketPlan(parsed.data);
      setMsg("Salvat. Pagina s-a schimbat.");
      router.refresh();
    } catch (err) {
      setMsg(err instanceof Error ? err.message : "Nu am putut salva.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="dash-card">
      <div className="dash-card-label">Prețuri și locuri</div>
      <p className="tk-give-note">
        Wave-ul trece singur la următorul când se termină locurile. Dacă vrei să crească prețul mai devreme, scade locurile
        wave-ului de acum. Biletele vândute deja rămân la prețul plătit. S-au vândut până acum: <strong>{sold}</strong>.
      </p>
      <div className="tk-plan">
        {rows.map((r, i) => {
          const last = i === rows.length - 1;
          return (
            <div key={r.id} className="tk-plan-row">
              <div className="tk-plan-name">{r.name}</div>
              <label>
                <span>Preț (lei)</span>
                <input
                  inputMode="decimal"
                  value={r.price}
                  onChange={(e) => set(i, "price", e.target.value)}
                  aria-label={`Preț ${r.name}`}
                />
              </label>
              <label>
                <span>Locuri</span>
                {last ? (
                  <input value="fără limită" disabled aria-label={`Locuri ${r.name}`} />
                ) : (
                  <input
                    inputMode="numeric"
                    value={r.seats}
                    onChange={(e) => set(i, "seats", e.target.value)}
                    aria-label={`Locuri ${r.name}`}
                  />
                )}
              </label>
            </div>
          );
        })}
      </div>

      <fieldset className="tk-seg">
        <legend>„Mai sunt X” pe pagină</legend>
        {SHOW.map((s) => (
          <label key={s.v} data-on={showLeft === s.v ? "" : undefined}>
            <input
              type="radio"
              name="showLeft"
              value={s.v}
              checked={showLeft === s.v}
              onChange={() => {
                setShowLeft(s.v);
                setMsg(null);
              }}
            />
            {s.label}
          </label>
        ))}
      </fieldset>
      {showLeft === "below" ? (
        <label className="tk-plan-below">
          <span>Arată când mai sunt cel mult</span>
          <input
            inputMode="numeric"
            value={below}
            onChange={(e) => {
              setBelow(e.target.value);
              setMsg(null);
            }}
            aria-label="Pragul pentru „mai sunt X”"
          />
          <span>bilete în wave</span>
        </label>
      ) : null}

      <div className="tk-now">
        <div className="tk-now-label">{dirty ? "După salvare, pe pagină" : "Pe pagină acum"}</div>
        <div className="tk-now-value">{error ? "Corectează cifrele de mai sus" : preview}</div>
        {!salesOpen ? <div className="tk-now-note">Vânzarea nu e deschisă acum; se vede așa când o deschizi.</div> : null}
      </div>
      {error ? (
        <p className="tk-give-err" role="alert">
          {error}
        </p>
      ) : null}
      <div className="tk-row tk-save">
        <button type="button" className="tk-btn" disabled={!dirty || saving || !!error} onClick={save}>
          {saving ? "Se salvează…" : "Salvează"}
        </button>
        {dirty ? (
          <button
            type="button"
            className="tk-link"
            onClick={() => {
              setRows(start());
              setShowLeft(plan.showLeft);
              setBelow(String(plan.leftBelow));
              setMsg(null);
            }}
          >
            Renunță
          </button>
        ) : null}
        {msg ? <span role="status">{msg}</span> : null}
      </div>
    </section>
  );
}
