import { z } from "zod";

/**
 * Contractul de date pentru un eveniment cu bilete (ex. petrecerea de Crăciun
 * la patinoar). Singura sursă pentru forma datelor: fixtures în faza 1,
 * API-ul în faza 4.
 */

export const WaveSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1), // „Wave 1”
  priceBani: z.number().int().positive(), // 4000 = 40 lei
  /** câte bilete are wave-ul; null = fără limită (ultimul wave) */
  seats: z.number().int().positive().nullable(),
  /** past = s-a terminat (vândut sau expirat), current = la vânzare acum, next = urmează */
  status: z.enum(["past", "current", "next"]),
  /** câte bilete mai sunt în wave-ul curent; null la celelalte și la cel fără limită */
  left: z.number().int().min(0).nullable(),
});

export const IncludeSchema = z.object({
  icon: z.enum(["headphones", "candy", "percent", "gift", "star"]),
  title: z.string().min(1),
  text: z.string().min(1),
});

export const ProgramItemSchema = z.object({
  time: z.string().min(1), // „18:00”, „Toată seara”
  title: z.string().min(1),
  text: z.string(), // gol = doar ora și titlul
});

export const EventSchema = z.object({
  slug: z.string().min(1),
  title: z.string().min(1),
  subtitle: z.string().min(1),
  /** ISO UTC; ora de început și de final a serii */
  startsAt: z.iso.datetime(),
  endsAt: z.iso.datetime(),
  /** null cât timp nu e confirmat locul */
  venue: z
    .object({
      name: z.string().min(1),
      address: z.string().min(1),
    })
    .nullable(),
  heroTags: z.tuple([z.string(), z.string()]),
  includes: z.array(IncludeSchema).min(1),
  program: z.array(ProgramItemSchema).min(1),
  ticketName: z.string().min(1), // „Acces general”
  waves: z.array(WaveSchema).min(1),
  /** open = se vând bilete, sold_out = toate wave-urile vândute, closed = vânzarea s-a încheiat */
  sales: z.enum(["open", "sold_out", "closed"]),
  maxPerOrder: z.number().int().min(1).max(20),
  /** pagina arată „mai sunt X” la wave-ul curent (ales din admin: mereu, niciodată, doar spre final) */
  leftVisible: z.boolean(),
});

export type Wave = z.infer<typeof WaveSchema>;
export type EventInclude = z.infer<typeof IncludeSchema>;
export type ProgramItem = z.infer<typeof ProgramItemSchema>;
export type TicketEvent = z.infer<typeof EventSchema>;

/** Ce trimite pagina când apeși „Cumpără bilet” (faza 4: body-ul cererii de checkout). */
export const TicketOrderSchema = z.object({
  eventSlug: z.string().min(1),
  waveId: z.string().min(1),
  quantity: z.number().int().min(1).max(20),
  /** prețul pe care l-a văzut omul; dacă între timp s-a schimbat din admin, plata se refuză */
  priceBani: z.number().int().positive().optional(),
});
export type TicketOrder = z.infer<typeof TicketOrderSchema>;

export function currentWave(ev: TicketEvent): Wave | null {
  return ev.waves.find((w) => w.status === "current") ?? null;
}

/** Planul de prețuri: wave-ul se schimbă singur după numărul de bilete emise. */
export type WavePlan = { id: string; name: string; priceBani: number; seats: number | null };

export function wavesForSold(plan: readonly WavePlan[], sold: number): Wave[] {
  let before = 0;
  let found = false;
  return plan.map((w) => {
    const end = w.seats == null ? Number.POSITIVE_INFINITY : before + w.seats;
    let status: Wave["status"];
    let left: number | null = null;
    if (found) status = "next";
    else if (sold >= end) status = "past";
    else {
      status = "current";
      found = true;
      left = w.seats == null ? null : end - sold;
    }
    before = end;
    return { id: w.id, name: w.name, priceBani: w.priceBani, seats: w.seats, status, left };
  });
}

/**
 * Prețurile și locurile, setate din /admin/bilete. Wave-urile rămân aceleași (biletele și Stripe
 * țin de id), se schimbă doar prețul și câte locuri are fiecare. Ultimul wave e fără limită,
 * prețurile cresc de la un wave la altul, ca textul de pe pagină să rămână adevărat.
 */
export const MIN_PRICE_BANI = 200; // Stripe nu ia plăți în lei sub 2 lei

const BAD_PLAN = "Datele trimise nu sunt bune. Reîncarcă pagina.";

const PlanWaveSchema = z.object(
  {
    id: z.string({ error: BAD_PLAN }).min(1, BAD_PLAN),
    priceBani: z
      .number({ error: "Scrie prețul în lei." })
      .int()
      .min(MIN_PRICE_BANI, "Prețul minim e 2 lei.")
      .max(100_000, "Prețul maxim e 1000 de lei."),
    seats: z
      .number({ error: "Scrie câte locuri are wave-ul." })
      .int("Locurile sunt un număr întreg.")
      .min(1, "Un wave are cel puțin un loc.")
      .max(10_000, "Maximum 10000 de locuri.")
      .nullable(),
  },
  { error: BAD_PLAN },
);

export const TicketPlanSchema = z
  .object(
    {
      waves: z.array(PlanWaveSchema, { error: BAD_PLAN }).min(1, BAD_PLAN).max(10, BAD_PLAN),
      /** always = mereu „mai sunt X”, never = niciodată, below = doar când mai sunt cel mult leftBelow */
      showLeft: z.enum(["always", "never", "below"], { error: "Alege când apare „mai sunt X”." }),
      leftBelow: z
        .number({ error: "Scrie de la câte bilete rămase apare „mai sunt X”." })
        .int("Pragul e un număr întreg.")
        .min(1, "Pragul e cel puțin 1.")
        .max(10_000, "Pragul e prea mare."),
    },
    { error: BAD_PLAN },
  )
  .superRefine((p, ctx) => {
    p.waves.forEach((w, i) => {
      const last = i === p.waves.length - 1;
      if (last && w.seats !== null)
        ctx.addIssue({ code: "custom", path: ["waves", i, "seats"], message: "Ultimul wave nu are limită de locuri." });
      if (!last && w.seats === null)
        ctx.addIssue({
          code: "custom",
          path: ["waves", i, "seats"],
          message: `Wave ${i + 1} are nevoie de un număr de locuri.`,
        });
      if (i > 0 && w.priceBani <= p.waves[i - 1].priceBani)
        ctx.addIssue({
          code: "custom",
          path: ["waves", i, "priceBani"],
          message: `Wave ${i + 1} trebuie să coste mai mult decât Wave ${i}.`,
        });
    });
  });
export type TicketPlan = z.infer<typeof TicketPlanSchema>;

/** Arată pagina „mai sunt X”? Doar la un wave cu limită, după alegerea din admin. */
export function isLeftVisible(plan: Pick<TicketPlan, "showLeft" | "leftBelow">, left: number | null): boolean {
  if (left == null || plan.showLeft === "never") return false;
  return plan.showLeft === "always" || left <= plan.leftBelow;
}

// ── Bilete cu QR (după plată) ──

/** Un bilet = o intrare. token = secretul din QR; code = varianta scurtă, de citit cu ochiul. */
export const TicketSchema = z.object({
  token: z.string().min(16),
  code: z.string().regex(/^[A-Z0-9]{4}-[A-Z0-9]{4}$/),
  eventSlug: z.string().min(1),
  seq: z.number().int().min(1), // al câtelea bilet din comandă
  of: z.number().int().min(1), // câte bilete are comanda
  waveId: z.string().min(1),
  priceBani: z.number().int().positive(),
  buyerName: z.string().min(1),
  buyerEmail: z.string().min(1),
  usedAt: z.iso.datetime().nullable(),
});
export type Ticket = z.infer<typeof TicketSchema>;

/** Rândul din /admin/bilete: biletul + comanda din care face parte (pentru link-ul de retrimis). */
export const AdminTicketSchema = TicketSchema.extend({ sessionId: z.string().min(1) });
export type AdminTicket = z.infer<typeof AdminTicketSchema>;

export const TicketOrderViewSchema = z.object({
  sessionId: z.string().min(1),
  eventSlug: z.string().min(1),
  buyerName: z.string().min(1),
  buyerEmail: z.string().min(1),
  paidAt: z.iso.datetime(),
  tickets: z.array(TicketSchema).min(1),
});
export type TicketOrderView = z.infer<typeof TicketOrderViewSchema>;

/** Ce primește poarta după o scanare. */
export const ScanResultSchema = z.discriminatedUnion("status", [
  z.object({ status: z.literal("ok"), ticket: TicketSchema }),
  z.object({ status: z.literal("used"), ticket: TicketSchema }),
  z.object({ status: z.literal("unknown") }),
]);
export type ScanResult = z.infer<typeof ScanResultSchema>;

export const ScanRequestSchema = z.object({ raw: z.string().min(1).max(300) });

/** Starea vânzării, schimbată din /admin. Wave-ul nu se alege: vine din numărul de bilete. */
export const EventStateSchema = z.object({
  sales: z.enum(["open", "sold_out", "closed"]),
});
export type EventState = z.infer<typeof EventStateSchema>;

export const EventStatsSchema = z.object({
  waves: z.array(
    z.object({
      waveId: z.string(),
      seats: z.number().int().positive().nullable(),
      sold: z.number().int().min(0),
      revenueBani: z.number().int().min(0),
    }),
  ),
  sold: z.number().int().min(0),
  used: z.number().int().min(0),
});
export type EventStats = z.infer<typeof EventStatsSchema>;

/** Scoate tokenul dintr-un QR (link .../bilet/<token>) sau dintr-un cod scris de mână. */
export function tokenFromScan(raw: string): { token?: string; code?: string } {
  const s = raw.trim();
  const m = s.match(/\/bilet\/([A-Za-z0-9_-]{16,})/);
  if (m) return { token: m[1] };
  const c = s.toUpperCase().replace(/[^A-Z0-9]/g, "");
  if (c.length === 8) return { code: `${c.slice(0, 4)}-${c.slice(4)}` };
  if (/^[A-Za-z0-9_-]{16,}$/.test(s)) return { token: s };
  return {};
}

/** Giveaway: se extrage din admin, doar dintre biletele scanate la poartă, fără repetări. */
export const GiveawayWinnerSchema = z.object({
  code: z.string().min(1),
  buyerName: z.string().min(1),
  seq: z.number().int().min(1),
  of: z.number().int().min(1),
  wonAt: z.iso.datetime(),
});
export type GiveawayWinner = z.infer<typeof GiveawayWinnerSchema>;

export const GiveawayStateSchema = z.object({
  /** bilete intrate care n-au câștigat încă */
  eligible: z.number().int().min(0),
  winners: z.array(GiveawayWinnerSchema),
});
export type GiveawayState = z.infer<typeof GiveawayStateSchema>;

export const DrawResultSchema = z.discriminatedUnion("status", [
  z.object({ status: z.literal("ok"), winner: GiveawayWinnerSchema }),
  z.object({ status: z.literal("empty") }),
]);
export type DrawResult = z.infer<typeof DrawResultSchema>;

/** Ce vede cumpărătorul când revine de la plată: biletele, plata încă în lucru, sau link greșit. */
export const OrderLookupSchema = z.discriminatedUnion("status", [
  z.object({ status: z.literal("ready"), order: TicketOrderViewSchema }),
  z.object({ status: z.literal("pending") }),
  z.object({ status: z.literal("not_found") }),
]);
export type OrderLookup = z.infer<typeof OrderLookupSchema>;
