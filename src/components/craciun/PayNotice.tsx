"use client";
import { useState } from "react";
import { X } from "lucide-react";

/** Mesajul când cumpărătorul renunță la plată (?plata=anulat). După o plată reușită ajunge pe /bilete. */
export default function PayNotice() {
  const [open, setOpen] = useState(true);
  if (!open) return null;
  return (
    <div className="xm-pay" role="status">
      <div>
        <strong>Plata a fost anulată.</strong>
        <p>Nu ți-am luat niciun ban. Poți încerca din nou oricând.</p>
      </div>
      <button type="button" aria-label="Închide mesajul" onClick={() => setOpen(false)}>
        <X size={20} strokeWidth={2.6} />
      </button>
    </div>
  );
}
