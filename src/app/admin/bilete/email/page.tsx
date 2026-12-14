import Link from "next/link";
import { getTicketEvent } from "@/data/event";
import { emailPreviewOrder } from "@/data/tickets";
import { ticketEmailPreviewHtml } from "@/lib/ticket-email";
import "../bilete.css";

export const dynamic = "force-dynamic";

/** Cum arată emailul cu biletele (ultima comandă reală sau comanda de probă). */
export default async function AdminTicketEmailPreview() {
  const event = await getTicketEvent();
  const { order, sample } = await emailPreviewOrder();
  const html = await ticketEmailPreviewHtml(event, order);
  return (
    <>
      <header className="dash-page-head">
        <div className="dash-page-eyebrow">Bilete</div>
        <h1 className="dash-page-title">Emailul cu biletele</h1>
        <p className="dash-page-sub">
          Ce primește cumpărătorul după plată{sample ? " (comandă de probă)" : ", pe ultima comandă"}.{" "}
          <Link href="/admin/bilete">Înapoi la bilete</Link>
        </p>
      </header>
      <iframe className="tk-mail" title="Emailul cu biletele" srcDoc={html} sandbox="" />
    </>
  );
}
