import type { Metadata } from "next";
import Link from "next/link";
import { getTicketEvent } from "@/data/event";
import { getOrderTickets } from "@/data/tickets";
import { COMPANY } from "@/lib/company";
import TicketCard from "@/components/craciun/TicketCard";
import AutoRefresh from "@/components/craciun/AutoRefresh";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Biletele tale", robots: { index: false, follow: false } };

/** Aici ajunge cumpărătorul după plată (?s = sesiunea Stripe). */
export default async function OrderTicketsPage({ searchParams }: { searchParams: Promise<{ s?: string }> }) {
  const { s } = await searchParams;
  const ev = await getTicketEvent();
  const res = s ? await getOrderTickets(s) : ({ status: "not_found" } as const);

  return (
    <main className="xm xm-sub">
      <Link href="/" className="xm-sub-back">
        ← {ev.title} {ev.subtitle}
      </Link>

      {res.status === "ready" ? (
        <>
          <h1 className="xm-sub-title">
            Gata, ai {res.order.tickets.length === 1 ? "bilet" : `${res.order.tickets.length} bilete`}!
          </h1>
          <p className="xm-sub-lead">
            Salvează pagina asta sau fă o poză fiecărui QR. Fiecare bilet are QR-ul lui și intră o singură dată:
            arată-l la intrare, de pe telefon. Factura vine pe email, la <strong>{res.order.buyerEmail}</strong>.
          </p>
          <div className="xm-tk-list">
            {res.order.tickets.map((t) => (
              <TicketCard key={t.token} ticket={t} event={ev} showLink={res.order.tickets.length > 1} />
            ))}
          </div>
        </>
      ) : res.status === "pending" ? (
        <>
          <h1 className="xm-sub-title">Plata se confirmă…</h1>
          <p className="xm-sub-lead">
            Durează câteva secunde. Pagina se reîncarcă singură, iar biletele ajung și pe email.
          </p>
          <AutoRefresh seconds={4} />
        </>
      ) : (
        <>
          <h1 className="xm-sub-title">Nu găsim comanda</h1>
          <p className="xm-sub-lead">
            Linkul nu e complet sau comanda nu există. Dacă ai plătit, biletele sunt în emailul de confirmare. Dacă nu le
            găsești, scrie-ne la <a href={`mailto:${COMPANY.email}`}>{COMPANY.email}</a> sau sună la{" "}
            <a href={COMPANY.phoneHref}>{COMPANY.phone}</a>.
          </p>
        </>
      )}
    </main>
  );
}
