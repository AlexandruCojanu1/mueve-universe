import Link from "next/link";
import { getTicketEvent } from "@/data/event";
import { getEventState, getEventStats, getGiveaway, getTicketPlan, listTickets } from "@/data/tickets";
import TicketsBoard from "@/components/admin/TicketsBoard";
import "./bilete.css";

export const dynamic = "force-dynamic";

export default async function AdminTicketsPage({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const { q = "" } = await searchParams;
  const [event, state, stats, tickets, giveaway, plan] = await Promise.all([
    getTicketEvent(),
    getEventState(),
    getEventStats(),
    listTickets(q),
    getGiveaway(),
    getTicketPlan(),
  ]);
  return (
    <>
      <header className="dash-page-head">
        <div className="dash-page-eyebrow">Administrare</div>
        <h1 className="dash-page-title">Bilete</h1>
        <p className="dash-page-sub">
          {event.title} {event.subtitle}: cât s-a vândut, starea vânzării și cine a intrat.{" "}
          <Link href="/">Pagina</Link> · <Link href={`/${event.slug}/poarta`}>Poarta</Link> ·{" "}
          <Link href="/admin/bilete/email">Emailul cu biletele</Link>
        </p>
      </header>
      <TicketsBoard event={event} state={state} stats={stats} tickets={tickets} q={q} giveaway={giveaway} plan={plan} />
    </>
  );
}
