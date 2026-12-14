import type { Metadata } from "next";
import Link from "next/link";
import { getTicketEvent } from "@/data/event";
import { getTicket } from "@/data/tickets";
import TicketCard from "@/components/craciun/TicketCard";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Bilet", robots: { index: false, follow: false } };

/** Un singur bilet (linkul din QR și din email). Doar îl arată: intrarea se marchează numai la poartă. */
export default async function TicketPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const ev = await getTicketEvent();
  const t = await getTicket(token);

  return (
    <main className="xm xm-sub">
      <Link href="/" className="xm-sub-back">
        ← {ev.title} {ev.subtitle}
      </Link>
      {t ? (
        <>
          <h1 className="xm-sub-title xm-sub-title-sm">Biletul tău</h1>
          <p className="xm-sub-lead">Arată QR-ul la intrare. Intră o singură dată.</p>
          <div className="xm-tk-list xm-tk-one">
            <TicketCard ticket={t} event={ev} />
          </div>
        </>
      ) : (
        <>
          <h1 className="xm-sub-title">Biletul nu există</h1>
          <p className="xm-sub-lead">Verifică linkul din email sau deschide biletele din emailul de confirmare.</p>
        </>
      )}
    </main>
  );
}
