"use client";
import { useState } from "react";
import { X } from "lucide-react";

/**
 * Mesajul la întoarcerea din plată: anulată (?plata=anulat) sau merch plătit (?merch=success).
 * După o plată reușită de bilete ajunge pe /bilete.
 */
export default function PayNotice({ merchPaid = false }: { merchPaid?: boolean }) {
  const [open, setOpen] = useState(true);
  if (!open) return null;
  return (
    <div className="xm-pay" role="status">
      <div>
        <strong>{merchPaid ? "Mulțumim! Am primit comanda." : "Plata a fost anulată."}</strong>
        <p>
          {merchPaid
            ? "Factura vine pe email. Pentru întrebări, scrie-ne sau sună-ne."
            : "Nu ți-am luat niciun ban. Poți încerca din nou oricând."}
        </p>
      </div>
      <button type="button" aria-label="Închide mesajul" onClick={() => setOpen(false)}>
        <X size={20} strokeWidth={2.6} />
      </button>
    </div>
  );
}
