import type { EventState, Ticket, TicketOrderView } from "@/contract/event";

/**
 * Bilete false pentru faza 1: trei comenzi, unul dintre bilete deja scanat la poartă.
 * Tokenurile sunt inventate; în faza 4 vin din baza de date.
 */
const SLUG = "petrecere-de-craciun";

const t = (p: Partial<Ticket> & Pick<Ticket, "token" | "code" | "seq" | "of" | "buyerName" | "buyerEmail">): Ticket => ({
  eventSlug: SLUG,
  waveId: "wave-1",
  priceBani: 4000,
  usedAt: null,
  ...p,
});

export const FIXTURE_ORDERS: TicketOrderView[] = [
  {
    sessionId: "cs_demo_ana",
    eventSlug: SLUG,
    buyerName: "Ana Popescu",
    buyerEmail: "ana.popescu@example.com",
    paidAt: "2026-12-14T15:02:00Z",
    tickets: [
      t({ token: "demoAnaTicket1aaaaaaaaa", code: "K7P2-M4QX", seq: 1, of: 3, buyerName: "Ana Popescu", buyerEmail: "ana.popescu@example.com" }),
      t({ token: "demoAnaTicket2bbbbbbbbb", code: "R9DT-2WLC", seq: 2, of: 3, buyerName: "Ana Popescu", buyerEmail: "ana.popescu@example.com" }),
      t({ token: "demoAnaTicket3ccccccccc", code: "H3VN-8ZJE", seq: 3, of: 3, buyerName: "Ana Popescu", buyerEmail: "ana.popescu@example.com", usedAt: "2026-12-23T16:12:00Z" }),
    ],
  },
  {
    sessionId: "cs_demo_mihai",
    eventSlug: SLUG,
    buyerName: "Mihai Ionescu",
    buyerEmail: "mihai.ionescu@example.com",
    paidAt: "2026-12-15T09:40:00Z",
    tickets: [
      t({ token: "demoMihaiTicket1ddddddd", code: "B5QF-7NRA", seq: 1, of: 1, buyerName: "Mihai Ionescu", buyerEmail: "mihai.ionescu@example.com", waveId: "wave-2", priceBani: 5000 }),
    ],
  },
  {
    sessionId: "cs_demo_ioana",
    eventSlug: SLUG,
    buyerName: "Ioana Marin",
    buyerEmail: "ioana.marin@example.com",
    paidAt: "2026-12-20T18:21:00Z",
    tickets: [
      t({ token: "demoIoanaTicket1eeeeeee", code: "T2XW-9KDM", seq: 1, of: 2, buyerName: "Ioana Marin", buyerEmail: "ioana.marin@example.com", waveId: "wave-3", priceBani: 6000 }),
      t({ token: "demoIoanaTicket2fffffff", code: "P6LC-3HYB", seq: 2, of: 2, buyerName: "Ioana Marin", buyerEmail: "ioana.marin@example.com", waveId: "wave-3", priceBani: 6000 }),
    ],
  },
];

export const FIXTURE_EVENT_STATE: EventState = { sales: "open" };
