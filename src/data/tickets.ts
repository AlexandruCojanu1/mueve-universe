import type {
  AdminTicket,
  EventState,
  EventStats,
  GiveawayState,
  OrderLookup,
  Ticket,
  TicketOrderView,
} from "@/contract/event";
import { FIXTURE_ORDERS } from "@/fixtures/tickets";
import {
  getEventStats as stats,
  getGiveaway as giveaway,
  getOrder,
  getSalesState,
  getTicketByToken,
  latestOrder,
  listTickets as list,
} from "@/server/tickets";
import { retrieveCheckoutSession } from "@/server/stripe-session";

/** Singurul loc din care ecranele de bilete (pe server) iau date: baza de date și Stripe. */

export async function getOrderTickets(sessionId: string): Promise<OrderLookup> {
  return getOrder(sessionId, retrieveCheckoutSession);
}

export async function getTicket(token: string): Promise<Ticket | null> {
  return getTicketByToken(token);
}

export async function listTickets(q?: string): Promise<AdminTicket[]> {
  return list(q);
}

export async function getEventStats(): Promise<EventStats> {
  return stats();
}

export async function getGiveaway(): Promise<GiveawayState> {
  return giveaway();
}

export async function getEventState(): Promise<EventState> {
  return getSalesState();
}

/** Previzualizarea mailului din admin: ultima comandă reală, altfel comanda de probă (doar afișare). */
export async function emailPreviewOrder(): Promise<{ order: TicketOrderView; sample: boolean }> {
  const real = await latestOrder();
  return real ? { order: real, sample: false } : { order: FIXTURE_ORDERS[0], sample: true };
}
