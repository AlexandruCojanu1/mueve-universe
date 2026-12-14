import type { TicketEvent } from "@/contract/event";
import { getEventView } from "@/server/tickets";

/** Singurul loc din care paginile iau evenimentul: wave-ul curent vine din biletele vândute. */
export async function getTicketEvent(): Promise<TicketEvent> {
  return getEventView();
}
