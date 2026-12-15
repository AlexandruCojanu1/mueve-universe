import type { TicketEvent } from "@/contract/event";

/**
 * Datele false pentru faza 1 (textele din design). Locul și ora giveaway-ului
 * nu sunt confirmate încă: venue = null, „[ORA]” rămâne la vedere.
 */
export const CRACIUN: TicketEvent = {
  slug: "petrecere-de-craciun",
  title: "Petrecere de Crăciun",
  subtitle: "la patinoar",
  startsAt: "2026-12-23T16:00:00Z", // 18:00 București
  endsAt: "2026-12-23T21:00:00Z", // 23:00 București
  venue: null,
  heroTags: ["DJ desk\ncandy bar", "giveaway\ncadou surpriză"],
  includes: [
    { icon: "headphones", title: "DJ desk", text: "Muzică toată seara pe gheață." },
    { icon: "candy", title: "Candy bar", text: "Dulciuri pentru încă un tur." },
    { icon: "percent", title: "50% reducere patinoar", text: "Patinezi la jumătate de preț." },
    { icon: "gift", title: "Cadou Catena", text: "Un cadou Catena pentru tine." },
    { icon: "star", title: "Giveaway", text: "Șansa de a câștiga premiul nostru." },
  ],
  program: [
    { time: "18:00", title: "Se deschide gheața", text: "Intri, îți legi patinele și prinzi primul tur." },
    { time: "Toată seara", title: "DJ desk și candy bar", text: "Muzica nu se oprește. Nici dulciurile." },
    { time: "[ORA]", title: "Giveaway și cadouri", text: "Fii pe gheață când anunțăm câștigătorii." },
    { time: "23:00", title: "Ultimul tur", text: "Închidem seara pe gheață, împreună." },
  ],
  ticketName: "Acces general",
  waves: [
    { id: "wave-1", name: "Wave 1", priceBani: 4000, seats: 50, status: "current", left: 50, soldOut: false },
    { id: "wave-2", name: "Wave 2", priceBani: 5000, seats: 70, status: "next", left: null, soldOut: false },
    { id: "wave-3", name: "Wave 3", priceBani: 6000, seats: null, status: "next", left: null, soldOut: false },
  ],
  sales: "open",
  maxPerOrder: 10,
  leftVisible: true,
};

/** Stările de verificat în faza 1, alese cu ?stare= pe pagină. */
export const CRACIUN_SCENARIOS = {
  "wave-1": CRACIUN,
  "wave-2": {
    ...CRACIUN,
    waves: CRACIUN.waves.map((w, i) => ({ ...w, status: i === 0 ? "past" : i === 1 ? "current" : "next" })),
  },
  "wave-3": {
    ...CRACIUN,
    waves: CRACIUN.waves.map((w, i) => ({ ...w, status: i < 2 ? "past" : "current" })),
  },
  "sold-out": {
    ...CRACIUN,
    sales: "sold_out",
    waves: CRACIUN.waves.map((w) => ({ ...w, status: "past" })),
  },
  "dupa": {
    ...CRACIUN,
    startsAt: "2025-12-23T16:00:00Z",
    endsAt: "2025-12-23T21:00:00Z",
    sales: "closed",
    waves: CRACIUN.waves.map((w) => ({ ...w, status: "past" })),
  },
  "loc-confirmat": {
    ...CRACIUN,
    venue: { name: "[Patinoar]", address: "[Adresa], Constanța" },
  },
} satisfies Record<string, TicketEvent>;

export type CraciunScenario = keyof typeof CRACIUN_SCENARIOS;
