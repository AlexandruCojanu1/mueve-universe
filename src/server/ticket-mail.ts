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

/** Admin: trimite din nou mailul cu biletele unei comenzi, chiar dacă a mai plecat o dată. */
export async function resendTicketsEmail(sessionId: string): Promise<"sent" | "not_configured" | "not_found" | "failed"> {
  if (!emailEnabled()) return "not_configured";
  try {
    await releaseEmail(sessionId);
    const order = await claimEmail(sessionId);
    if (!order) return "not_found";
    const mail = await buildTicketEmail(await getEventView(), order);
    const res = await sendEmail({ to: order.buyerEmail, ...mail });
    if (res.ok) return "sent";
  } catch (err) {
    captureError(err, { scope: "ticket-email-resend", session: sessionId });
  }
  await releaseEmail(sessionId).catch(() => {});
  return "failed";
}
