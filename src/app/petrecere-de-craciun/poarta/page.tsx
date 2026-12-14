import type { Metadata } from "next";
import Link from "next/link";
import { getTicketEvent } from "@/data/event";
import { getEventStats } from "@/data/tickets";
import GateScanner from "@/components/craciun/GateScanner";
import { auth } from "@/auth";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Poarta", robots: { index: false, follow: false } };

/** Intrarea la petrecere: doar adminii scanează biletele (aici și în /api/tickets/scan). */
export default async function GatePage() {
  const session = await auth();
  const allowed = (session?.user as { role?: string } | undefined)?.role === "admin";
  const ev = await getTicketEvent();
  const stats = allowed ? await getEventStats() : null;

  return (
    <main className="xm xm-sub xm-gate-page">
      <div className="xm-sub-back">Poarta · {ev.title} {ev.subtitle}</div>
      {allowed && stats ? (
        <GateScanner sold={stats.sold} used={stats.used} />
      ) : (
        <>
          <h1 className="xm-sub-title">Nu ai acces la poartă</h1>
          <p className="xm-sub-lead">
            Pagina e doar pentru cei care scanează biletele la intrare. Intră cu un cont de admin.
          </p>
          <Link className="xm-btn" href="/login?from=/petrecere-de-craciun/poarta">
            Intră în cont
          </Link>
        </>
      )}
    </main>
  );
}
