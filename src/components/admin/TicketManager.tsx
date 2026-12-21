"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import {
  INVITE_WAVE,
  TicketPlanSchema,
  computeWaves,
  isLeftVisible,
  type EventState,
  type EventStats,
  type TicketEvent,
  type TicketPlan,
  type Wave,
} from "@/contract/event";
import { saveTicketPlan } from "@/data/gate";
import TicketBox from "@/components/craciun/TicketBox";
import WaveList from "@/components/craciun/WaveList";
import { xmFontVars } from "@/components/craciun/fonts";
import "@/app/petrecere-de-craciun/craciun.css";

const lei = (b: number) => (b / 100).toLocaleString("ro-RO", { maximumFractionDigits: 2 });

const SHOW: { v: TicketPlan["showLeft"]; label: string }[] = [
  { v: "always", label: "Afișează" },
  { v: "below", label: "Doar spre final" },
  { v: "never", label: "Ascunde" },
];

type Row = { id: string; name: string; price: string; seats: string };
type Draft = {
  active: string;
  rows: Row[];
  autoAdvance: boolean;
  capacity: string;
  showLeft: TicketPlan["showLeft"];
  below: string;
};

const num = (s: string) => (s.trim() === "" ? Number.NaN : Number(s.replace(",", ".")));
const toBani = (s: string) => Math.round(num(s) * 100);
const intOrNull = (s: string) => (s.trim() === "" ? null : num(s));

function planKey(p: TicketPlan): string {
  return JSON.stringify([
    p.waves.map((w) => [w.id, w.priceBani, w.seats]),
    p.activeWaveId,
    p.autoAdvance,
    p.capacity,
    p.showLeft,
    p.leftBelow,
  ]);
}

/** Ce vede omul pe pagină, din setările din formular (același calcul ca serverul). */
function draftEvent(event: TicketEvent, plan: TicketPlan, stats: EventStats, adminSales: EventState["sales"]) {
  const names = Object.fromEntries(event.waves.map((w) => [w.id, w.name]));
  const counts = {
    // invitațiile nu iau din wave-uri, dar intră în capacitate (ca pe server)
    sold: { ...Object.fromEntries(stats.waves.map((w) => [w.waveId, w.sold])), [INVITE_WAVE]: stats.invites },
    held: Object.fromEntries(stats.waves.map((w) => [w.waveId, w.held])),
  };
  const c = computeWaves(
    plan.waves.map((w) => ({ ...w, name: names[w.id] ?? w.id })),
    plan,
    counts,
  );
  let sales: TicketEvent["sales"] = adminSales;
  if (sales === "open" && c.stock !== "open") sales = c.stock;
  let waves: Wave[] = c.waves;
  if (sales === "closed" || sales === "sold_out") waves = waves.map((w) => ({ ...w, status: "past", left: null }));
  const cur = waves.find((w) => w.status === "current") ?? null;
  const leftVisible = sales === "open" && isLeftVisible(plan, cur?.left ?? null);
  return { ...event, waves, sales, leftVisible } satisfies TicketEvent;
}

function summary(ev: TicketEvent): string {
  const cur = ev.waves.find((w) => w.status === "current");
  if (ev.sales === "paused") return "Pauză: wave-ul activ nu mai are bilete, vânzarea stă";
  if (ev.sales === "sold_out") return "Sold out";
  if (ev.sales === "closed") return "Vânzare închisă";
  if (!cur) return "Vânzarea nu e deschisă";
  const left = cur.left == null ? "" : ev.leftVisible ? ` · mai sunt ${cur.left}` : ` · mai sunt ${cur.left} (ascuns pe pagină)`;
  return `${cur.name} · ${lei(cur.priceBani)} lei${left}`;
}

/**
 * Gestionare bilete: wave-ul activ, prețul și biletele fiecărui wave, trecerea automată, capacitatea
 * și „mai sunt X”. Tot ce scrie pe pagină vine din biletele reale și din setările de aici;
 * serverul verifică din nou prețul și stocul la fiecare plată.
 */
export default function TicketManager({
  plan,
  event,
  stats,
  adminSales,
}: {
  plan: TicketPlan;
  event: TicketEvent;
  stats: EventStats;
  adminSales: EventState["sales"];
}) {
  const router = useRouter();
  const by = new Map(stats.waves.map((w) => [w.waveId, w]));
  const taken = (id: string) => (by.get(id)?.sold ?? 0) + (by.get(id)?.held ?? 0);

  const initial = (): Draft => ({
    // wave-ul la care e vânzarea acum (poate fi după cel salvat, dacă a trecut singur)
    active: event.waves.find((w) => w.status === "current")?.id ?? plan.activeWaveId ?? plan.waves[0].id,
    rows: plan.waves.map((w) => ({
      id: w.id,
      name: event.waves.find((x) => x.id === w.id)?.name ?? w.id,
      price: String(w.priceBani / 100),
      seats: w.seats == null ? "" : String(w.seats),
    })),
    autoAdvance: plan.autoAdvance,
    capacity: plan.capacity == null ? "" : String(plan.capacity),
    showLeft: plan.showLeft,
    below: String(plan.leftBelow),
  });
  const [d, setD] = useState<Draft>(initial);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const toPlan = (x: Draft) => ({
    waves: x.rows.map((r) => ({ id: r.id, priceBani: toBani(r.price), seats: intOrNull(r.seats) })),
    activeWaveId: x.active,
    autoAdvance: x.autoAdvance,
    capacity: intOrNull(x.capacity),
    showLeft: x.showLeft,
    leftBelow: x.showLeft === "below" || Number.isFinite(num(x.below)) ? num(x.below) : plan.leftBelow,
  });
  const parsed = TicketPlanSchema.safeParse(toPlan(d));
  const base = TicketPlanSchema.safeParse(toPlan(initial()));
  let error: string | null = null;
  if (!parsed.success) {
    const iss = parsed.error.issues[0];
    const i = iss?.path[0] === "waves" && typeof iss.path[1] === "number" ? iss.path[1] : -1;
    const text = iss?.message ?? "Verifică cifrele.";
    error = i >= 0 && !text.startsWith("Wave") ? `${d.rows[i]?.name}: ${text}` : text;
  }
  const dirty = !parsed.success || !base.success || planKey(parsed.data) !== planKey(base.data);
  const preview = parsed.success ? draftEvent(event, parsed.data, stats, adminSales) : null;
  const previewCur = preview?.waves.find((w) => w.status === "current");

  const totalSold = stats.waves.reduce((a, w) => a + w.sold, 0);
  const totalHeld = stats.waves.reduce((a, w) => a + w.held, 0);
  const capNum = intOrNull(d.capacity);
  const capOver = capNum != null && Number.isFinite(capNum) && capNum < totalSold + totalHeld + stats.invites;

  function patch(p: Partial<Draft>) {
    setD((x) => ({ ...x, ...p }));
    setMsg(null);
  }
  function setRow(i: number, p: Partial<Row>) {
    setD((x) => ({ ...x, rows: x.rows.map((r, j) => (j === i ? { ...r, ...p } : r)) }));
    setMsg(null);
  }
  /** „Rămase” e stocul real: bilete puse la vânzare = vândute + în plată + rămase. */
  function setLeft(i: number, v: string) {
    const r = d.rows[i];
    if (v.trim() === "") return setRow(i, { seats: "" });
    if (!/^\d{1,5}$/.test(v.trim())) return;
    setRow(i, { seats: String(taken(r.id) + Number(v.trim())) });
  }

  async function save() {
    if (!parsed.success) return;
    setSaving(true);
    setMsg(null);
    try {
      await saveTicketPlan(parsed.data);
      setMsg({ ok: true, text: `Modificările au fost salvate. Pe mueve.ro acum: ${preview ? summary(preview) : ""}.` });
      router.refresh();
    } catch (err) {
      setMsg({ ok: false, text: err instanceof Error ? err.message : "Nu am putut salva." });
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="dash-card tk-mgr" aria-labelledby="tk-mgr-title">
      <div className="dash-card-label" id="tk-mgr-title">
        Gestionare bilete
      </div>
      <p className="tk-give-note">
        Alegi wave-ul activ, prețul și câte bilete sunt de vânzare. Biletele cumpărate deja, facturile și codurile QR
        nu se schimbă. Vândute până acum: <strong>{totalSold}</strong>
        {totalHeld ? (
          <>
            {" "}
            · în plată acum: <strong>{totalHeld}</strong>
          </>
        ) : null}
        .
      </p>

      <fieldset className="tk-seg">
        <legend>Wave activ</legend>
        {d.rows.map((r) => (
          <label key={r.id} data-on={d.active === r.id ? "" : undefined}>
            <input
              type="radio"
              name="activeWave"
              value={r.id}
              checked={d.active === r.id}
              onChange={() => patch({ active: r.id })}
            />
            {r.name}
          </label>
        ))}
      </fieldset>

      <div className="tk-mgr-waves">
        {d.rows.map((r, i) => {
          const last = i === d.rows.length - 1;
          const st = by.get(r.id);
          const seatsN = intOrNull(r.seats);
          const left =
            seatsN == null ? "" : Number.isFinite(seatsN) ? String(Math.max(0, seatsN - taken(r.id))) : "";
          return (
            <div key={r.id} className="tk-mgr-wave" data-active={d.active === r.id ? "" : undefined}>
              <div className="tk-mgr-head">
                <span className="tk-mgr-name">{r.name}</span>
                {d.active === r.id ? <span className="tk-mgr-badge">Activ</span> : null}
                {previewCur?.id === r.id && d.active !== r.id ? (
                  <span className="tk-mgr-badge tk-mgr-badge-soft">Se vinde acum (trecere automată)</span>
                ) : null}
              </div>
              <label>
                <span>Preț (lei)</span>
                <input
                  inputMode="decimal"
                  value={r.price}
                  onChange={(e) => setRow(i, { price: e.target.value })}
                  aria-label={`Preț ${r.name}`}
                />
              </label>
              <label>
                <span>Puse la vânzare</span>
                <input
                  inputMode="numeric"
                  value={r.seats}
                  placeholder={last ? "fără limită" : ""}
                  onChange={(e) => setRow(i, { seats: e.target.value })}
                  aria-label={`Bilete puse la vânzare ${r.name}`}
                />
              </label>
              <div className="tk-mgr-sold">
                <span>Vândute</span>
                <strong>{st?.sold ?? 0}</strong>
                {st?.held ? <small>+{st.held} în plată</small> : null}
              </div>
              <label>
                <span>Rămase</span>
                <input
                  inputMode="numeric"
                  value={left}
                  placeholder={last ? "restul" : ""}
                  onChange={(e) => setLeft(i, e.target.value)}
                  aria-label={`Bilete rămase ${r.name}`}
                />
              </label>
            </div>
          );
        })}
      </div>
      <p className="tk-now-note">
        Schimbi „Rămase” și se potrivește singur „Puse la vânzare” (vândute + în plată + rămase). La ultimul wave, gol =
        restul biletelor, până la capacitate.
      </p>

      <label className="tk-switch">
        <input type="checkbox" checked={d.autoAdvance} onChange={(e) => patch({ autoAdvance: e.target.checked })} />
        <span>
          <strong>Trecere automată la wave-ul următor</strong>
          <small>
            {d.autoAdvance
              ? "Când se termină biletele din wave-ul activ, vânzarea merge singură la următorul."
              : "Când se termină biletele din wave-ul activ, vânzarea stă până suplimentezi biletele sau activezi alt wave."}
          </small>
        </span>
      </label>

      <label className="tk-plan-below">
        <span>Capacitatea evenimentului</span>
        <input
          inputMode="numeric"
          value={d.capacity}
          placeholder="fără limită"
          onChange={(e) => patch({ capacity: e.target.value })}
          aria-label="Capacitatea evenimentului"
        />
        <span>bilete în total</span>
      </label>
      {capOver ? (
        <p className="tk-give-err">
          S-au dat deja {totalSold + totalHeld + stats.invites} bilete (cu cele în plată și invitațiile); cu capacitatea
          asta vânzarea se oprește.
        </p>
      ) : null}

      <fieldset className="tk-seg">
        <legend>Numărul de bilete rămase pe site („mai sunt X”)</legend>
        {SHOW.map((s) => (
          <label key={s.v} data-on={d.showLeft === s.v ? "" : undefined}>
            <input
              type="radio"
              name="showLeft"
              value={s.v}
              checked={d.showLeft === s.v}
              onChange={() => patch({ showLeft: s.v })}
            />
            {s.label}
          </label>
        ))}
      </fieldset>
      {d.showLeft === "below" ? (
        <label className="tk-plan-below">
          <span>Apare când mai sunt cel mult</span>
          <input
            inputMode="numeric"
            value={d.below}
            onChange={(e) => patch({ below: e.target.value })}
            aria-label="Pragul pentru „mai sunt X”"
          />
          <span>bilete în wave</span>
        </label>
      ) : null}

      <div className="tk-mgr-preview">
        <div className="tk-now-label">{dirty ? "Previzualizare: așa arată după salvare" : "Previzualizare: așa arată acum"}</div>
        {preview ? (
          <div className={`xm ${xmFontVars} tk-mgr-xm`}>
            <div className="tk-mgr-xm-grid">
              <div>
                <WaveList ev={preview} />
              </div>
              <TicketBox
                key={`${previewCur?.id}-${previewCur?.left}-${preview.sales}`}
                event={preview}
                ended={false}
                preview
              />
            </div>
          </div>
        ) : (
          <p className="tk-give-err" role="alert">
            {error}
          </p>
        )}
      </div>

      <div className="tk-row tk-save">
        <button type="button" className="tk-btn" disabled={!dirty || saving || !!error} onClick={save}>
          {saving ? "Se salvează…" : "Salvează modificările"}
        </button>
        {dirty ? (
          <button type="button" className="tk-link" onClick={() => (setD(initial()), setMsg(null))}>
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
