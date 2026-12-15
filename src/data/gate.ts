import {
  DrawResultSchema,
  ScanResultSchema,
  type DrawResult,
  type EventState,
  type ScanResult,
  type TicketPlan,
} from "@/contract/event";

/** Poarta: trimite ce a citit camera (sau codul scris) și primește verdictul. */
export async function scanTicket(raw: string): Promise<ScanResult> {
  const res = await fetch("/api/tickets/scan", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ raw: raw.slice(0, 300) }),
  });
  if (res.status === 403) throw new Error("Nu mai ești logat ca admin. Intră din nou în cont.");
  if (!res.ok) throw new Error("Nu am putut verifica biletul. Încearcă din nou.");
  return ScanResultSchema.parse(await res.json());
}

/** Admin: deschide sau închide vânzarea. */
export async function saveSalesState(state: EventState): Promise<void> {
  const res = await fetch("/api/admin/tickets/state", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(state),
  });
  if (!res.ok) throw new Error("Nu am putut salva. Încearcă din nou.");
}

/** Admin: prețurile și locurile wave-urilor. Mesajul de eroare vine de la server (ex. „Prețul minim e 2 lei.”). */
export async function saveTicketPlan(plan: TicketPlan): Promise<void> {
  const res = await fetch("/api/admin/tickets/waves", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(plan),
  });
  if (res.status === 403) throw new Error("Nu mai ești logat ca admin. Intră din nou în cont.");
  if (!res.ok) {
    const data = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(data.error || "Nu am putut salva. Încearcă din nou.");
  }
}

/** Admin: extrage câștigătorul la giveaway. */
export async function drawGiveaway(): Promise<DrawResult> {
  const res = await fetch("/api/admin/tickets/giveaway", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: "{}",
  });
  if (!res.ok) throw new Error("Nu am putut extrage. Încearcă din nou.");
  return DrawResultSchema.parse(await res.json());
}

/** Admin: trimite din nou pe mail biletele unei comenzi. */
export async function resendTicketEmail(sessionId: string): Promise<void> {
  const res = await fetch("/api/admin/tickets/email", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ sessionId }),
  });
  if (res.status === 403) throw new Error("Nu mai ești logat ca admin.");
  if (!res.ok) throw new Error("Mailul nu a plecat.");
}
