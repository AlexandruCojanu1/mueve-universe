import { emailEnabled, sendEmail } from "@/lib/mailer";
import { captureError } from "@/lib/observability";
import { buildTicketEmail } from "@/lib/ticket-email";
import { claimEmail, getEventView, releaseEmail } from "@/server/tickets";

/** Trimite o singură dată mailul cu biletele unei comenzi. Nu aruncă: biletele sunt deja pe pagină. */
export async function sendTicketsEmail(sessionId: string): Promise<void> {
  if (!emailEnabled()) return;
  try {
    const order = await claimEmail(sessionId);
    if (!order) return;
    const mail = await buildTicketEmail(await getEventView(), order);
    const res = await sendEmail({ to: order.buyerEmail, ...mail });
    if (!res.ok) await releaseEmail(sessionId);
  } catch (err) {
    captureError(err, { scope: "ticket-email", session: sessionId });
    await releaseEmail(sessionId).catch(() => {});
  }
}
