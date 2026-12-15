import type { TicketEvent } from "@/contract/event";

/**
 * Textul de sub titlu, din setările din admin: „Primele N bilete...” doar cât timp se vinde primul
 * wave; altfel doar ce e mereu adevărat. În română, de la 20 în sus apare „de” („15 bilete”, „50 de bilete”).
 */
function wavesLead(ev: TicketEvent): string {
  const first = ev.waves[0];
  const generic = ev.waves.length > 1 ? "Prețul crește de la un wave la altul." : "";
  if (ev.waves.length < 2 || first.status !== "current" || first.seats == null || first.seats < 1) return generic;
  if (first.seats === 1) return "Primul bilet e cel mai ieftin, apoi prețul crește.";
  const r = first.seats % 100;
  const de = r === 0 || r >= 20 ? "de " : "";
  return `Primele ${first.seats} ${de}bilete sunt cele mai ieftine, apoi prețul crește.`;
}

/** Wave-urile cu prețul și starea lor. Un wave închis din admin înainte să se vândă scrie „Încheiat”, nu „Vândut”. */
export default function WaveList({ ev }: { ev: TicketEvent }) {
  return (
    <>
      <p className="xm-lead">
        {ev.waves.length} wave-uri. {wavesLead(ev)}
      </p>
      <ul className="xm-waves">
        {ev.waves.map((w) => (
          <li key={w.id} className="xm-wave" data-status={w.status}>
            <span className="xm-wave-name">{w.name}</span>
            <strong>{w.priceBani / 100} lei</strong>
            <span className="xm-wave-state">
              {w.status === "current"
                ? "Acum"
                : w.status === "next"
                  ? "Urmează"
                  : w.soldOut || ev.sales === "sold_out"
                    ? "Vândut"
                    : "Încheiat"}
            </span>
          </li>
        ))}
      </ul>
    </>
  );
}
