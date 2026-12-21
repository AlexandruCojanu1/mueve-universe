import Link from "next/link";
import { INVITE_WAVE, type Ticket, type TicketEvent } from "@/contract/event";
import { qrSvg, ticketUrl } from "@/lib/ticket-qr";

const TZ = "Europe/Bucharest";
const hm = (iso: string) => new Date(iso).toLocaleTimeString("ro-RO", { hour: "2-digit", minute: "2-digit", timeZone: TZ });
const dm = (iso: string) => new Date(iso).toLocaleDateString("ro-RO", { day: "numeric", month: "long", timeZone: TZ });

/** Un bilet cu QR. Server component: QR-ul se desenează pe server, ca SVG. */
export default async function TicketCard({
  ticket,
  event,
  showLink = false,
}: {
  ticket: Ticket;
  event: TicketEvent;
  showLink?: boolean;
}) {
  const svg = await qrSvg(ticketUrl(event.slug, ticket.token));
  const wave = event.waves.find((w) => w.id === ticket.waveId);
  const used = ticket.usedAt !== null;
  return (
    <article className="xm-tk" data-used={used ? "" : undefined}>
      <header className="xm-tk-head">
        <div>
          <div className="xm-tk-ev">{event.title} {event.subtitle}</div>
          <div className="xm-tk-when">
            {dm(event.startsAt)} · start {hm(event.startsAt)}
          </div>
        </div>
        <div className="xm-tk-n">
          Biletul {ticket.seq} din {ticket.of}
        </div>
      </header>
      <div className="xm-tk-qr" aria-label={`Cod QR pentru biletul ${ticket.code}`} role="img">
        <div dangerouslySetInnerHTML={{ __html: svg }} />
        {used ? <span className="xm-tk-stamp">Folosit</span> : null}
      </div>
      <div className="xm-tk-code">{ticket.code}</div>
      <dl className="xm-tk-meta">
        <div>
          <dt>Pe numele</dt>
          <dd>{ticket.buyerName}</dd>
        </div>
        <div>
          <dt>Bilet</dt>
          <dd>{event.ticketName} · {wave?.name ?? (ticket.waveId === INVITE_WAVE ? "Invitație" : ticket.waveId)}</dd>
        </div>
        <div>
          <dt>Stare</dt>
          <dd>{used ? `Folosit la intrare, ora ${hm(ticket.usedAt!)}` : "Valabil pentru o intrare"}</dd>
        </div>
      </dl>
      {showLink ? (
        <Link className="xm-tk-link" href={`/${event.slug}/bilet/${ticket.token}`}>
          Deschide doar biletul ăsta (îl poți trimite unui prieten)
        </Link>
      ) : null}
    </article>
  );
}
