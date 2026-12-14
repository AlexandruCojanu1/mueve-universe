import type { TicketEvent, WavePlan } from "@/contract/event";

/**
 * Petrecerea de Crăciun la patinoar: textele paginii și planul de prețuri.
 * Wave-ul curent nu se alege de mână: primele 50 de bilete la 40 lei, următoarele
 * 70 la 50 lei, restul la 60 lei (decis de Alexandru 14-12).
 */
export const WAVE_PLAN: readonly WavePlan[] = [
  { id: "wave-1", name: "Wave 1", priceBani: 4000, seats: 50 },
  { id: "wave-2", name: "Wave 2", priceBani: 5000, seats: 70 },
  { id: "wave-3", name: "Wave 3", priceBani: 6000, seats: null },
];

export const CRACIUN_BASE: Omit<TicketEvent, "waves" | "sales"> = {
  slug: "petrecere-de-craciun",
  title: "Petrecere de Crăciun",
  subtitle: "la patinoar",
  startsAt: "2026-12-23T16:00:00Z", // 18:00 București
  endsAt: "2026-12-23T21:00:00Z", // 23:00 București
  venue: null, // locul exact se anunță; pagina arată „Locul exact îl anunțăm în curând”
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
    { time: "În timpul serii", title: "Giveaway și cadouri", text: "Fii pe gheață când anunțăm câștigătorii." },
    { time: "23:00", title: "Ultimul tur", text: "Închidem seara pe gheață, împreună." },
  ],
  ticketName: "Acces general",
  maxPerOrder: 10,
};
