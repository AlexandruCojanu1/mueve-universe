"use client";
import Link from "next/link";
import { useState } from "react";
import { Minus, Plus } from "lucide-react";
import { currentWave, type TicketEvent } from "@/contract/event";
import { startTicketCheckout } from "@/data/checkout";

const lei = (bani: number) => (bani / 100).toLocaleString("ro-RO", { maximumFractionDigits: 2 });

type Buy = { s: "idle" } | { s: "pending" } | { s: "error"; msg: string };

/**
 * Cardul-bilet: cantitate, total, „Cumpără bilet” (duce la plata Stripe).
 * preview = în admin, ca să vezi cum arată după salvare; butonul nu deschide plata.
 */
export default function TicketBox({
  event,
  ended,
  preview = false,
}: {
  event: TicketEvent;
  ended: boolean;
  preview?: boolean;
}) {
  const wave = currentWave(event);
  const [qty, setQty] = useState(1);
  const [buy, setBuy] = useState<Buy>({ s: "idle" });
  const open = event.sales === "open" && wave !== null;
  // nu vindem la prețul ăsta mai multe bilete decât mai sunt în wave
  const max = Math.max(1, Math.min(event.maxPerOrder, wave?.left ?? event.maxPerOrder));

  async function onBuy() {
    if (preview || !open || !wave || buy.s === "pending") return;
    setBuy({ s: "pending" });
    const res = await startTicketCheckout({
      eventSlug: event.slug,
      waveId: wave.id,
      priceBani: wave.priceBani,
      quantity: Math.min(qty, max),
    });
    if (!res.ok) return setBuy({ s: "error", msg: res.error });
    window.location.assign(res.url);
  }

  const closedTitle =
    event.sales === "closed" ? "Vânzarea s-a încheiat" : event.sales === "paused" ? "Bilete în curând" : "Sold out";
  const closedText =
    event.sales === "paused"
      ? "Biletele din wave-ul ăsta s-au terminat. Următoarele apar aici în curând."
      : event.sales !== "closed"
        ? "Toate biletele s-au vândut. Mulțumim!"
        : ended
          ? "Petrecerea a avut loc. Ne vedem la următorul eveniment."
          : "Vânzarea online s-a încheiat. Pentru întrebări, scrie-ne pe email sau sună-ne.";

  return (
    <div className="xm-ticket" data-state={open ? "open" : "closed"}>
      <div className="xm-ticket-top">
        <div>
          <div className="xm-ticket-name">{event.ticketName}</div>
          <div className="xm-ticket-sub">
            {open && wave ? `${wave.name}${event.leftVisible && wave.left != null ? ` · mai sunt ${wave.left}` : ""}` : closedTitle}
          </div>
        </div>
        {open && wave ? (
          <div className="xm-ticket-price">
            {lei(wave.priceBani)} <small>lei</small>
          </div>
        ) : null}
      </div>

      {open && wave ? (
        <>
          <div className="xm-ticket-row">
            <div className="xm-stepper" role="group" aria-label="Număr de bilete">
              <button
                type="button"
                aria-label="Un bilet mai puțin"
                onClick={() => setQty((q) => Math.max(1, q - 1))}
                disabled={qty <= 1 || buy.s === "pending"}
              >
                <Minus size={18} strokeWidth={3.2} />
              </button>
              <output aria-live="polite">{qty}</output>
              <button
                type="button"
                aria-label="Un bilet în plus"
                onClick={() => setQty((q) => Math.min(max, q + 1))}
                disabled={qty >= max || buy.s === "pending"}
              >
                <Plus size={18} strokeWidth={3.2} />
              </button>
            </div>
            <div className="xm-ticket-total">
              <span>Total</span>
              <strong>{lei(wave.priceBani * qty)} lei</strong>
            </div>
          </div>
          {qty >= max ? (
            <p className="xm-ticket-max">
              {max < event.maxPerOrder
                ? `La prețul ăsta mai ${max === 1 ? "este un bilet" : `sunt ${max} bilete`}.`
                : `Maximum ${max} bilete pe o comandă.`}
            </p>
          ) : null}
          <button
            type="button"
            className="xm-btn xm-btn-block"
            onClick={onBuy}
            disabled={buy.s === "pending"}
            aria-busy={buy.s === "pending"}
          >
            {buy.s === "pending" ? "Se deschide plata…" : "Cumpără bilet"}
          </button>
          {buy.s === "error" ? (
            <p className="xm-ticket-msg xm-ticket-err" role="alert">
              {buy.msg}
            </p>
          ) : null}
          <p className="xm-ticket-legal">
            Plătești online, cu cardul. Biletele cu QR apar imediat după plată, factura vine pe email. Biletele nu se returnează. Dacă
            evenimentul se anulează din motive care nu țin de noi, îl reprogramăm sau primești un voucher
            cu valoarea biletului. <Link href="/terms#bilete">Termeni și condiții</Link>
          </p>
        </>
      ) : (
        <>
          <p className="xm-ticket-closed">{closedText}</p>
          <button type="button" className="xm-btn xm-btn-block" disabled>
            {closedTitle}
          </button>
        </>
      )}
    </div>
  );
}
