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
  seats: z.number().int().min(0).nullable(),
  /** past = s-a terminat (vândut sau expirat), current = la vânzare acum, next = urmează */
  status: z.enum(["past", "current", "next"]),
  /** câte bilete mai sunt în wave-ul curent; null la celelalte și la cel fără limită */
  left: z.number().int().min(0).nullable(),
  /** toate locurile wave-ului s-au vândut (sau sunt în plată); un wave sărit din admin NU e „vândut” */
  soldOut: z.boolean(),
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
  /**
   * open = se vând bilete, sold_out = toate wave-urile vândute, closed = vânzarea s-a încheiat,
   * paused = wave-ul activ s-a terminat și trecerea automată e oprită: așteaptă admin-ul
   */
  sales: z.enum(["open", "sold_out", "closed", "paused"]),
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

/** Un wave din plan, cu numele lui. */
export type WavePlan = { id: string; name: string; priceBani: number; seats: number | null };

/** Câte bilete are fiecare wave: vândute (emise după plată) și ținute (oameni pe pagina de plată). */
export type WaveCounts = { sold: Record<string, number>; held: Record<string, number> };

export type WaveOptions = { activeWaveId?: string; autoAdvance: boolean; capacity: number | null };

/**
 * Wave-ul curent și câte bilete mai sunt, din plan și din biletele reale.
 * - pornește de la wave-ul activ ales în admin;
 * - dacă s-a terminat și trecerea automată e pornită, merge la următorul care mai are locuri;
 * - dacă e oprită, vânzarea stă (paused) până suplimentează admin-ul sau activează alt wave;
 * - capacitatea evenimentului (dacă e setată) limitează tot.
 */
export function computeWaves(
  plan: readonly WavePlan[],
  opts: WaveOptions,
  c: WaveCounts,
): { waves: Wave[]; stock: "open" | "paused" | "sold_out" } {
  const n = (r: Record<string, number>, id: string) => r[id] ?? 0;
  const sum = (r: Record<string, number>) => Object.values(r).reduce((a, x) => a + x, 0);
  const capLeft = opts.capacity == null ? Infinity : Math.max(0, opts.capacity - sum(c.sold) - sum(c.held));
  const waveLeft = (w: WavePlan) =>
    w.seats == null ? Infinity : Math.max(0, w.seats - n(c.sold, w.id) - n(c.held, w.id));
  const active = Math.max(
    0,
    plan.findIndex((w) => w.id === opts.activeWaveId),
  );

  let cur = -1;
  if (capLeft > 0) {
    for (let i = active; i < plan.length; i++) {
      if (waveLeft(plan[i]) > 0) {
        cur = i;
        break;
      }
      if (!opts.autoAdvance) break;
    }
  }
  const stock = cur >= 0 ? "open" : capLeft > 0 && !opts.autoAdvance ? "paused" : "sold_out";

  const waves = plan.map((w, i): Wave => {
    let status: Wave["status"];
    if (cur >= 0) status = i < cur ? "past" : i === cur ? "current" : "next";
    else if (stock === "paused") status = i <= active ? "past" : "next";
    else status = "past";
    const l = Math.min(waveLeft(w), capLeft);
    return {
      id: w.id,
      name: w.name,
      priceBani: w.priceBani,
      seats: w.seats,
      status,
      left: i === cur && Number.isFinite(l) ? l : null,
      soldOut: waveLeft(w) === 0,
    };
  });
  return { waves, stock };
}

/**
 * Setările de bilete din /admin/bilete („Gestionare bilete”). Wave-urile rămân aceleași (biletele și
 * Stripe țin de id); se schimbă prețul, câte bilete are fiecare, wave-ul activ, trecerea automată,
 * capacitatea și când apare „mai sunt X”. Prețurile cresc de la un wave la altul, ca textul de pe
 * pagină („prețul crește”) să rămână adevărat. Câmpurile noi au valori implicite, ca o setare
 * salvată înainte să se citească la fel.
 */
export const MIN_PRICE_BANI = 200; // Stripe nu ia plăți în lei sub 2 lei
export const MAX_SEATS = 10_000;

const BAD_PLAN = "Datele trimise nu sunt bune. Reîncarcă pagina.";

const PlanWaveSchema = z.object(
  {
    id: z.string({ error: BAD_PLAN }).min(1, BAD_PLAN),
    priceBani: z
      .number({ error: "Scrie prețul în lei." })
      .int()
      .min(MIN_PRICE_BANI, "Prețul minim e 2 lei.")
      .max(100_000, "Prețul maxim e 1000 de lei."),
    /** câte bilete se pun la vânzare în wave; null = fără limită (doar ultimul: restul până la capacitate) */
    seats: z
      .number({ error: "Scrie câte bilete are wave-ul." })
      .int("Biletele sunt un număr întreg.")
      .min(0, "Numărul de bilete nu poate fi negativ.")
      .max(MAX_SEATS, "Maximum 10000 de bilete.")
      .nullable(),
  },
  { error: BAD_PLAN },
);

export const TicketPlanSchema = z
  .object(
    {
      waves: z.array(PlanWaveSchema, { error: BAD_PLAN }).min(1, BAD_PLAN).max(10, BAD_PLAN),
      /** wave-ul de la care pornește vânzarea; lipsă = primul */
      activeWaveId: z.string({ error: BAD_PLAN }).min(1, BAD_PLAN).optional(),
      /** când se termină wave-ul activ: true = trece singur la următorul, false = vânzarea stă */
      autoAdvance: z.boolean({ error: BAD_PLAN }).default(true),
      /** câte bilete încap la eveniment, în total; null = fără limită */
      capacity: z
        .number({ error: "Scrie capacitatea ca număr." })
        .int("Capacitatea e un număr întreg.")
        .min(1, "Capacitatea e cel puțin 1.")
        .max(100_000, "Capacitatea e prea mare.")
        .nullable()
        .default(null),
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
      if (!last && w.seats === null)
        ctx.addIssue({
          code: "custom",
          path: ["waves", i, "seats"],
          message: `Wave ${i + 1} are nevoie de un număr de bilete (doar ultimul poate fi fără limită).`,
        });
      if (i > 0 && w.priceBani <= p.waves[i - 1].priceBani)
        ctx.addIssue({
          code: "custom",
          path: ["waves", i, "priceBani"],
          message: `Wave ${i + 1} trebuie să coste mai mult decât Wave ${i}.`,
        });
    });
    if (p.activeWaveId !== undefined && !p.waves.some((w) => w.id === p.activeWaveId))
      ctx.addIssue({ code: "custom", path: ["activeWaveId"], message: BAD_PLAN });
  });
export type TicketPlan = z.output<typeof TicketPlanSchema>;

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
  waveId: z.string().min(1), // INVITE_WAVE la invitații
  priceBani: z.number().int().min(0), // cât s-a plătit pe bilet (cu reducere); 0 la invitații
  buyerName: z.string().min(1),
  buyerEmail: z.string(), // gol la invitații
  usedAt: z.iso.datetime().nullable(),
});
export type Ticket = z.infer<typeof TicketSchema>;

/** Rândul din /admin/bilete: biletul + comanda din care face parte (pentru link-ul de retrimis). */
export const AdminTicketSchema = TicketSchema.extend({
  sessionId: z.string().min(1),
  promoCode: z.string().nullable(),
});
export type AdminTicket = z.infer<typeof AdminTicketSchema>;

export const TicketOrderViewSchema = z.object({
  sessionId: z.string().min(1),
  eventSlug: z.string().min(1),
  buyerName: z.string().min(1),
  buyerEmail: z.string(),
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
      seats: z.number().int().min(0).nullable(),
      sold: z.number().int().min(0),
      /** bilete ținute acum: oameni pe pagina de plată (se eliberează singure după 40 de minute) */
      held: z.number().int().min(0),
      revenueBani: z.number().int().min(0),
    }),
  ),
  /** bilete plătite (fără invitații) */
  sold: z.number().int().min(0),
  invites: z.number().int().min(0),
  used: z.number().int().min(0),
});
export type EventStats = z.infer<typeof EventStatsSchema>;

// ── Invitații și coduri de reducere (din /admin/bilete) ──

/** Wave-ul biletelor de invitație: nu ia din locurile puse la vânzare, intră doar în capacitate. */
export const INVITE_WAVE = "invitatie";

/** Comanda unei invitații: sesiune „inv_…” în loc de sesiunea Stripe. */
export const isInviteSession = (sessionId: string) => sessionId.startsWith("inv_");

export const InviteSchema = z.object({
  name: z.string().trim().min(2, "Scrie numele invitatului.").max(60, "Numele are maximum 60 de caractere."),
  quantity: z.number().int().min(1, "Minimum o invitație.").max(20, "Maximum 20 de invitații deodată."),
});
export type Invite = z.infer<typeof InviteSchema>;

/** Un cod de reducere la bilete, scris de om pe pagina de plată Stripe. */
export const PromoCodeSchema = z.object({
  code: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z0-9]{3,20}$/, "Codul are 3-20 litere sau cifre, fără spații."),
  percent: z.number().int().min(1, "Reducerea minimă e 1%.").max(90, "Reducerea maximă e 90%."),
  /** pornește după atâtea bilete plătite (invitațiile nu se numără); 0 = imediat */
  afterSold: z.number().int().min(0, "Pragul nu poate fi negativ.").max(100000),
  /** butonul din admin; codul merge doar dacă e pornit ȘI s-a atins pragul */
  active: z.boolean(),
});
export type PromoCode = z.infer<typeof PromoCodeSchema>;

export const PromoCodesSchema = z
  .array(PromoCodeSchema)
  .max(20, "Maximum 20 de coduri.")
  .refine((a) => new Set(a.map((c) => c.code)).size === a.length, "Același cod apare de două ori.");

/** Codul cum îl vede admin-ul: merge acum pe pagina de plată sau nu. */
export const PromoCodeViewSchema = PromoCodeSchema.extend({ live: z.boolean() });
export type PromoCodeView = z.infer<typeof PromoCodeViewSchema>;

export const PromoCodesViewSchema = z.object({
  codes: z.array(PromoCodeViewSchema),
  /** bilete plătite până acum (cu ele se compară pragul) */
  sold: z.number().int().min(0),
});
export type PromoCodesView = z.infer<typeof PromoCodesViewSchema>;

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
