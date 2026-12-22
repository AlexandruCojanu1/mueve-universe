"use client";
import Link from "next/link";
import { useState } from "react";
import { startMerchCheckout } from "@/data/checkout";
import { MERCH_ITEM_IDS, MERCH_ITEMS, type MerchItemId } from "@/lib/merch";

const LABEL: Record<MerchItemId, string> = { hanorac: "Hanorac", tricou: "Tricou", fes: "Fes" };

/** Produsele de merch: fiecare buton deschide plata Stripe, unde se aleg mărimea și cantitatea. */
export default function MerchList() {
  const [pending, setPending] = useState<MerchItemId | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function onBuy(id: MerchItemId) {
    if (pending) return;
    setError(null);
    setPending(id);
    const res = await startMerchCheckout(id);
    if (res.ok) window.location.assign(res.url);
    else setError(res.error);
    setPending(null);
  }

  return (
    <>
      <ul className="xm-merch-list">
        {MERCH_ITEM_IDS.map((id) => {
          const { sizes, amountBani } = MERCH_ITEMS[id];
          return (
            <li key={id} className="xm-merch-item">
              <h3>{LABEL[id]}</h3>
              <p>{sizes.length ? `Mărimi ${sizes[0]} - ${sizes[sizes.length - 1]}` : "Mărime unică"}</p>
              <div className="xm-merch-price">
                {amountBani / 100} <small>lei</small>
              </div>
              <button
                type="button"
                className="xm-btn xm-btn-block"
                aria-label={`Cumpără ${LABEL[id].toLowerCase()}`}
                onClick={() => onBuy(id)}
                disabled={pending !== null}
                aria-busy={pending === id}
              >
                {pending === id ? "Se deschide plata…" : "Cumpără"}
              </button>
            </li>
          );
        })}
      </ul>
      {error ? (
        <p className="xm-merch-err" role="alert">
          {error}
        </p>
      ) : null}
      <p className="xm-merch-legal">
        Plătești online, cu cardul. Mărimea și cantitatea le alegi pe pagina de plată, factura vine pe email.{" "}
        <Link href="/terms">Termeni și condiții</Link>
      </p>
    </>
  );
}
