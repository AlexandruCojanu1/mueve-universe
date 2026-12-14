import type { TicketEvent, TicketOrderView } from "@/contract/event";
import { COMPANY } from "@/lib/company";
import { SITE_URL, qrPng, ticketUrl } from "@/lib/ticket-qr";

const TZ = "Europe/Bucharest";
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

export type TicketEmail = {
  subject: string;
  text: string;
  html: string;
  attachments: { filename: string; content: Buffer; cid: string; contentType: string }[];
};

/**
 * Emailul cu biletele: un QR pe bilet (PNG atașat, cid:), codul scurt și linkul.
 * Gmail nu afișează imagini data:, de aceea QR-urile sunt atașamente.
 */
export async function buildTicketEmail(ev: TicketEvent, order: TicketOrderView): Promise<TicketEmail> {
  const when = new Date(ev.startsAt).toLocaleDateString("ro-RO", { weekday: "long", day: "numeric", month: "long", timeZone: TZ });
  const start = new Date(ev.startsAt).toLocaleTimeString("ro-RO", { hour: "2-digit", minute: "2-digit", timeZone: TZ });
  const end = new Date(ev.endsAt).toLocaleTimeString("ro-RO", { hour: "2-digit", minute: "2-digit", timeZone: TZ });
  const where = ev.venue ? `${ev.venue.name}, ${ev.venue.address}` : "patinoar (adresa pe pagina evenimentului)";
  const n = order.tickets.length;
  const ordersUrl = `${SITE_URL}/${ev.slug}/bilete?s=${encodeURIComponent(order.sessionId)}`;

  const attachments = await Promise.all(
    order.tickets.map(async (t) => ({
      filename: `bilet-${t.code}.png`,
      content: await qrPng(ticketUrl(ev.slug, t.token)),
      cid: `qr-${t.code}@mueve`,
      contentType: "image/png",
    })),
  );

  const cards = order.tickets
    .map(
      (t) => `
      <div style="background:#ffffff;border-radius:16px;padding:20px;margin:0 0 16px;text-align:center;color:#3a1d1d">
        <div style="font-size:12px;font-weight:800;letter-spacing:.12em;text-transform:uppercase;color:#c40000">Biletul ${t.seq} din ${t.of}</div>
        <img src="cid:qr-${t.code}@mueve" width="220" height="220" alt="QR bilet ${t.code}" style="display:block;margin:12px auto;width:220px;height:220px" />
        <div style="font-size:22px;font-weight:900;letter-spacing:.08em">${t.code}</div>
        <div style="font-size:13px;margin-top:4px">${esc(t.buyerName)} · intră o singură dată</div>
        <a href="${ticketUrl(ev.slug, t.token)}" style="display:inline-block;margin-top:10px;color:#c40000;font-weight:700;font-size:13px">Deschide biletul pe telefon</a>
      </div>`,
    )
    .join("");

  const html = `<!doctype html><html><body style="margin:0;padding:0;background:#c40000;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif">
  <div style="max-width:520px;margin:0 auto;padding:32px 20px;color:#ffffff">
    <div style="text-align:center;font-weight:900;font-size:26px;line-height:1.1;color:#fff200;text-transform:uppercase">${esc(ev.title)}</div>
    <div style="text-align:center;font-size:22px;margin:2px 0 18px">${esc(ev.subtitle)}</div>
    <p style="font-size:15px;line-height:1.5;margin:0 0 6px">Salut, ${esc(order.buyerName.split(" ")[0])}! Ai ${n === 1 ? "biletul" : `${n} bilete`} pentru ${when}, ${start} - ${end}, la ${esc(where)}.</p>
    <p style="font-size:15px;line-height:1.5;margin:0 0 20px">Arată QR-ul la intrare, de pe telefon. Fiecare bilet intră o singură dată, așa că poți trimite câte unul fiecărui prieten.</p>
    ${cards}
    <p style="text-align:center;margin:8px 0 22px"><a href="${ordersUrl}" style="background:#fff200;color:#c40000;text-decoration:none;padding:14px 28px;border-radius:999px;font-weight:900;text-transform:uppercase;font-size:14px;display:inline-block">Toate biletele</a></p>
    <p style="font-size:12px;line-height:1.5;color:#ffd3d3;margin:0">Factura vine într-un email separat. Biletele nu se returnează; dacă evenimentul se anulează din motive care nu țin de noi, îl reprogramăm sau primești un voucher cu valoarea biletului. <a href="${SITE_URL}/terms#bilete" style="color:#fff200">Termeni și condiții</a></p>
    <p style="font-size:11px;line-height:1.5;color:#ffd3d3;margin:14px 0 0">${COMPANY.name} · CUI ${COMPANY.cui} · ${COMPANY.email} · ${COMPANY.phone}</p>
  </div></body></html>`;

  const text = [
    `${ev.title} ${ev.subtitle}`,
    `${when}, ${start} - ${end}, ${where}`,
    "",
    ...order.tickets.map((t) => `Biletul ${t.seq} din ${t.of}: ${t.code}  ${ticketUrl(ev.slug, t.token)}`),
    "",
    `Toate biletele: ${ordersUrl}`,
    "Fiecare bilet intră o singură dată. Biletele nu se returnează.",
  ].join("\n");

  return {
    subject: n === 1 ? `Biletul tău: ${ev.title} ${ev.subtitle}` : `Cele ${n} bilete: ${ev.title} ${ev.subtitle}`,
    text,
    html,
    attachments,
  };
}

/** Pentru previzualizare în admin: QR-urile puse direct în pagină (doar în browser, nu în email). */
export async function ticketEmailPreviewHtml(ev: TicketEvent, order: TicketOrderView): Promise<string> {
  const mail = await buildTicketEmail(ev, order);
  let html = mail.html;
  for (const a of mail.attachments) html = html.replace(`cid:${a.cid}`, `data:image/png;base64,${a.content.toString("base64")}`);
  return html;
}
