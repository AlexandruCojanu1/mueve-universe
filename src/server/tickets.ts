import crypto from "node:crypto";
import type Stripe from "stripe";
import { z } from "zod";
import { and, asc, desc, eq, ilike, isNotNull, isNull, or, sql } from "drizzle-orm";
import { db } from "@/db";
import { appSettings, eventTickets } from "@/db/schema";
import {
  AdminTicketSchema,
  EventSchema,
  EventStateSchema,
  GiveawayWinnerSchema,
  ScanResultSchema,
  TicketOrderSchema,
  TicketOrderViewSchema,
  TicketPlanSchema,
  TicketSchema,
  currentWave,
  isLeftVisible,
  tokenFromScan,
  wavesForSold,
  type AdminTicket,
  type DrawResult,
  type EventState,
  type GiveawayState,
  type EventStats,
  type OrderLookup,
  type ScanResult,
  type Ticket,
  type TicketEvent,
  type TicketOrderView,
  type TicketPlan,
  type Wave,
  type WavePlan,
} from "@/contract/event";
import { CRACIUN_BASE, WAVE_PLAN } from "@/server/craciun-event";

/**
 * Logica de server pentru bilete: evenimentul cu wave-ul calculat, plata Stripe,
 * emiterea biletelor (idempotent pe sesiunea Stripe), scanarea la poartă
 * (o singură intrare, atomic) și cifrele pentru admin.
 */

export const EVENT_SLUG = CRACIUN_BASE.slug;
const SALES_KEY = `event-sales:${EVENT_SLUG}`;
const PLAN_KEY = `event-waves:${EVENT_SLUG}`;

// ── Starea vânzării și evenimentul ──

export async function getSalesState(): Promise<EventState> {
  const [row] = await db
    .select({ value: appSettings.value })
    .from(appSettings)
    .where(eq(appSettings.key, SALES_KEY))
    .limit(1);
  const parsed = EventStateSchema.safeParse(row?.value);
  return parsed.success ? parsed.data : { sales: "open" };
}

export async function setSalesState(state: EventState): Promise<EventState> {
  const v = EventStateSchema.parse(state);
  await db
    .insert(appSettings)
    .values({ key: SALES_KEY, value: v })
    .onConflictDoUpdate({ target: appSettings.key, set: { value: v, updatedAt: new Date() } });
  return v;
}

export async function countSold(): Promise<number> {
  const [r] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(eventTickets)
    .where(eq(eventTickets.eventSlug, EVENT_SLUG));
  return r?.n ?? 0;
}

// ── Prețurile și locurile (din admin) ──

export const DEFAULT_PLAN: TicketPlan = {
  waves: WAVE_PLAN.map(({ id, priceBani, seats }) => ({ id, priceBani, seats })),
  showLeft: "always",
  leftBelow: 15,
};

/** Același șir de wave-uri ca în WAVE_PLAN, în aceeași ordine (biletele și Stripe țin de id). */
function sameWaves(plan: TicketPlan): boolean {
  return plan.waves.length === WAVE_PLAN.length && plan.waves.every((w, i) => w.id === WAVE_PLAN[i].id);
}

export async function getTicketPlan(): Promise<TicketPlan> {
  const [row] = await db
    .select({ value: appSettings.value })
    .from(appSettings)
    .where(eq(appSettings.key, PLAN_KEY))
    .limit(1);
  const parsed = TicketPlanSchema.safeParse(row?.value);
  return parsed.success && sameWaves(parsed.data) ? parsed.data : DEFAULT_PLAN;
}

export type SavePlanOutcome = { ok: true; plan: TicketPlan } | { ok: false; error: string };

export async function setTicketPlan(input: unknown): Promise<SavePlanOutcome> {
  const parsed = TicketPlanSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Date greșite." };
  if (!sameWaves(parsed.data)) return { ok: false, error: "Wave-urile nu se pot adăuga sau scoate, doar modifica." };
  const v = parsed.data;
  await db
    .insert(appSettings)
    .values({ key: PLAN_KEY, value: v })
    .onConflictDoUpdate({ target: appSettings.key, set: { value: v, updatedAt: new Date() } });
  return { ok: true, plan: v };
}

/** Planul cu numele wave-urilor, cum îl cere wavesForSold. */
export function planWaves(plan: TicketPlan): WavePlan[] {
  return plan.waves.map((w, i) => ({ ...w, name: WAVE_PLAN[i].name }));
}

/** Evenimentul cum îl vede pagina: wave-ul curent vine din câte bilete s-au emis. */
export async function getEventView(now = Date.now()): Promise<TicketEvent> {
  const [state, sold, plan] = await Promise.all([getSalesState(), countSold(), getTicketPlan()]);
  const sales = now >= Date.parse(CRACIUN_BASE.endsAt) ? "closed" : state.sales;
  let waves: Wave[] = wavesForSold(planWaves(plan), sold);
  if (sales !== "open") waves = waves.map((w) => ({ ...w, status: "past", left: null }));
  const leftVisible = sales === "open" && isLeftVisible(plan, currentWaveOf(waves)?.left ?? null);
  return EventSchema.parse({ ...CRACIUN_BASE, waves, sales, leftVisible });
}

function currentWaveOf(waves: Wave[]): Wave | null {
  return waves.find((w) => w.status === "current") ?? null;
}

// ── Bilete: rând din baza de date → contract ──

type Row = typeof eventTickets.$inferSelect;

function toTicket(r: Row): Ticket {
  return TicketSchema.parse({
    token: r.token,
    code: r.code,
    eventSlug: r.eventSlug,
    seq: r.seq,
    of: r.ofCount,
    waveId: r.waveId,
    priceBani: r.priceBani,
    buyerName: r.buyerName,
    buyerEmail: r.buyerEmail,
    usedAt: r.usedAt ? r.usedAt.toISOString() : null,
  });
}

async function rowsForSession(sessionId: string): Promise<Row[]> {
  return db
    .select()
    .from(eventTickets)
    .where(eq(eventTickets.stripeSessionId, sessionId))
    .orderBy(asc(eventTickets.seq));
}

function orderView(rows: Row[]): TicketOrderView {
  const first = rows[0];
  return TicketOrderViewSchema.parse({
    sessionId: first.stripeSessionId,
    eventSlug: first.eventSlug,
    buyerName: first.buyerName,
    buyerEmail: first.buyerEmail,
    paidAt: first.createdAt.toISOString(),
    tickets: rows.map(toTicket),
  });
}

// ── Emiterea biletelor după plată ──

const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // fără 0/O și 1/I

function newCode(): string {
  const b = crypto.randomBytes(8);
  let c = "";
  for (let i = 0; i < 8; i++) c += CODE_ALPHABET[b[i] % CODE_ALPHABET.length];
  return `${c.slice(0, 4)}-${c.slice(4)}`;
}

export const FulfilSchema = z.object({
  sessionId: z.string().min(1),
  eventSlug: z.string().min(1),
  waveId: z.string().min(1),
  priceBani: z.number().int().positive(),
  quantity: z.number().int().min(1).max(20),
  buyerName: z.string().min(1).max(120),
  buyerEmail: z.string().min(3).max(200),
  buyerPhone: z.string().max(40).nullable(),
});
export type FulfilInput = z.infer<typeof FulfilSchema>;

/**
 * Emite biletele unei plăți. Idempotent: webhook-ul Stripe și pagina de după plată
 * pot să-l cheme amândouă, de câte ori vor; (sesiune, seq) e unic, deci rămân N bilete.
 */
export async function fulfilTickets(input: FulfilInput): Promise<TicketOrderView> {
  const f = FulfilSchema.parse(input);
  for (let attempt = 0; ; attempt++) {
    try {
      await db
        .insert(eventTickets)
        .values(
          Array.from({ length: f.quantity }, (_, i) => ({
            eventSlug: f.eventSlug,
            stripeSessionId: f.sessionId,
            seq: i + 1,
            ofCount: f.quantity,
            waveId: f.waveId,
            priceBani: f.priceBani,
            buyerName: f.buyerName,
            buyerEmail: f.buyerEmail,
            buyerPhone: f.buyerPhone,
            token: crypto.randomBytes(18).toString("base64url"),
            code: newCode(),
          })),
        )
        .onConflictDoNothing({ target: [eventTickets.stripeSessionId, eventTickets.seq] });
      break;
    } catch (err) {
      // 23505 pe token/code (aproape imposibil): mai încercăm cu coduri noi
      if ((err as { code?: string })?.code === "23505" && attempt < 3) continue;
      throw err;
    }
  }
  return orderView(await rowsForSession(f.sessionId));
}

/** Datele pentru fulfilTickets dintr-o sesiune Stripe plătită (metadata pusă de noi la checkout). */
export function fulfilInputFromSession(s: Stripe.Checkout.Session): FulfilInput | null {
  if (s.metadata?.kind !== "ticket" || s.payment_status !== "paid") return null;
  const email = s.customer_details?.email;
  if (!email) return null;
  const name =
    s.custom_fields?.find((f) => f.key === "nume")?.text?.value?.trim() || s.customer_details?.name || email;
  return FulfilSchema.parse({
    sessionId: s.id,
    eventSlug: s.metadata.eventSlug,
    waveId: s.metadata.waveId,
    priceBani: Number(s.metadata.priceBani),
    quantity: Number(s.metadata.quantity),
    buyerName: name.slice(0, 120),
    buyerEmail: email,
    buyerPhone: s.customer_details?.phone ?? null,
  });
}

/** Ce vede omul la întoarcerea de la plată. Dacă webhook-ul n-a ajuns încă, emitem noi biletele. */
export async function getOrder(
  sessionId: string,
  retrieve: (id: string) => Promise<Stripe.Checkout.Session | null>,
): Promise<OrderLookup> {
  if (!/^cs_(live|test)_[A-Za-z0-9]{10,200}$/.test(sessionId)) return { status: "not_found" };
  const rows = await rowsForSession(sessionId);
  if (rows.length > 0) return { status: "ready", order: orderView(rows) };
  const s = await retrieve(sessionId);
  if (!s || s.metadata?.kind !== "ticket") return { status: "not_found" };
  const input = fulfilInputFromSession(s);
  if (input) return { status: "ready", order: await fulfilTickets(input) };
  return s.status === "expired" ? { status: "not_found" } : { status: "pending" };
}

export async function getTicketByToken(token: string): Promise<Ticket | null> {
  if (!/^[A-Za-z0-9_-]{16,64}$/.test(token)) return null;
  const [r] = await db.select().from(eventTickets).where(eq(eventTickets.token, token)).limit(1);
  return r ? toTicket(r) : null;
}

/** Marchează o singură dată mailul trimis; întoarce comanda doar celui care a câștigat marcajul. */
export async function claimEmail(sessionId: string): Promise<TicketOrderView | null> {
  const won = await db
    .update(eventTickets)
    .set({ emailedAt: new Date() })
    .where(
      and(eq(eventTickets.stripeSessionId, sessionId), eq(eventTickets.seq, 1), isNull(eventTickets.emailedAt)),
    )
    .returning({ id: eventTickets.id });
  if (won.length === 0) return null;
  return orderView(await rowsForSession(sessionId));
}

export async function releaseEmail(sessionId: string): Promise<void> {
  await db
    .update(eventTickets)
    .set({ emailedAt: null })
    .where(and(eq(eventTickets.stripeSessionId, sessionId), eq(eventTickets.seq, 1)));
}

// ── Poarta ──

/** O singură intrare: UPDATE ... WHERE used_at IS NULL, deci două scanări simultane nu trec amândouă. */
export async function scanTicket(raw: string, userId: string | null): Promise<ScanResult> {
  const { token, code } = tokenFromScan(raw);
  if (!token && !code) return { status: "unknown" };
  const match = token ? eq(eventTickets.token, token) : eq(eventTickets.code, code as string);
  const where = and(match, eq(eventTickets.eventSlug, EVENT_SLUG));
  const won = await db
    .update(eventTickets)
    .set({ usedAt: new Date(), usedBy: userId })
    .where(and(where, isNull(eventTickets.usedAt)))
    .returning();
  if (won[0]) return ScanResultSchema.parse({ status: "ok", ticket: toTicket(won[0]) });
  const [r] = await db.select().from(eventTickets).where(where).limit(1);
  return r ? ScanResultSchema.parse({ status: "used", ticket: toTicket(r) }) : { status: "unknown" };
}

// ── Admin ──

export async function listTickets(q?: string): Promise<AdminTicket[]> {
  const s = q?.trim().slice(0, 80);
  const like = s ? `%${s.replace(/[%_\\]/g, (m) => `\\${m}`)}%` : null;
  const rows = await db
    .select()
    .from(eventTickets)
    .where(
      like
        ? and(
            eq(eventTickets.eventSlug, EVENT_SLUG),
            or(
              ilike(eventTickets.buyerName, like),
              ilike(eventTickets.buyerEmail, like),
              ilike(eventTickets.code, like),
            ),
          )
        : eq(eventTickets.eventSlug, EVENT_SLUG),
    )
    .orderBy(desc(eventTickets.createdAt), asc(eventTickets.seq))
    .limit(1000);
  return rows.map((r) => AdminTicketSchema.parse({ ...toTicket(r), sessionId: r.stripeSessionId }));
}

export async function getEventStats(): Promise<EventStats> {
  const plan = await getTicketPlan();
  const rows = await db
    .select({
      waveId: eventTickets.waveId,
      sold: sql<number>`count(*)::int`,
      revenue: sql<number>`coalesce(sum(${eventTickets.priceBani}), 0)::int`,
      used: sql<number>`count(${eventTickets.usedAt})::int`,
    })
    .from(eventTickets)
    .where(eq(eventTickets.eventSlug, EVENT_SLUG))
    .groupBy(eventTickets.waveId);
  const by = new Map(rows.map((r) => [r.waveId, r]));
  return {
    waves: plan.waves.map((w) => ({
      waveId: w.id,
      seats: w.seats,
      sold: by.get(w.id)?.sold ?? 0,
      revenueBani: by.get(w.id)?.revenue ?? 0,
    })),
    sold: rows.reduce((a, r) => a + r.sold, 0),
    used: rows.reduce((a, r) => a + r.used, 0),
  };
}

/** Cea mai nouă comandă reală, pentru previzualizarea mailului în admin. */
export async function latestOrder(): Promise<TicketOrderView | null> {
  const [r] = await db
    .select({ s: eventTickets.stripeSessionId })
    .from(eventTickets)
    .where(eq(eventTickets.eventSlug, EVENT_SLUG))
    .orderBy(desc(eventTickets.createdAt))
    .limit(1);
  return r ? orderView(await rowsForSession(r.s)) : null;
}

// ── Plata ──

export type CheckoutOutcome = { ok: true; url: string } | { ok: false; status: number; error: string };

export type StripeLike = Pick<Stripe, "prices" | "checkout">;

async function ticketPrice(stripe: StripeLike, ev: TicketEvent, wave: Wave): Promise<string> {
  const lookupKey = `mueve_${ev.slug}_${wave.id}`;
  const find = async () =>
    (await stripe.prices.list({ lookup_keys: [lookupKey], active: true, limit: 1 })).data[0];
  const current = await find();
  if (current && current.unit_amount === wave.priceBani) return current.id;
  try {
    const price = await stripe.prices.create({
      currency: "ron",
      unit_amount: wave.priceBani,
      lookup_key: lookupKey,
      transfer_lookup_key: current ? true : undefined,
      ...(current
        ? { product: current.product as string }
        : { product_data: { name: `Bilet ${ev.title} ${ev.subtitle} · ${wave.name}` } }),
      metadata: { event: ev.slug, wave: wave.id },
    });
    return price.id;
  } catch (err) {
    // două prime cumpărări în aceeași secundă: cealaltă a creat deja prețul
    const again = await find();
    if (again && again.unit_amount === wave.priceBani) return again.id;
    throw err;
  }
}

const ALLOWED_ORIGIN = /^(https:\/\/(www\.)?mueve\.ro|http:\/\/localhost:\d{2,5})$/;

export async function createTicketCheckout(
  body: unknown,
  originHeader: string | null,
  stripe: StripeLike | null,
): Promise<CheckoutOutcome> {
  const parsed = TicketOrderSchema.safeParse(body);
  if (!parsed.success) return { ok: false, status: 400, error: "Comanda nu e validă." };
  const o = parsed.data;
  if (o.eventSlug !== EVENT_SLUG) return { ok: false, status: 400, error: "Eveniment necunoscut." };
  const ev = await getEventView();
  const wave = currentWave(ev);
  if (ev.sales !== "open" || !wave) return { ok: false, status: 409, error: "Vânzarea biletelor s-a închis." };
  if (wave.id !== o.waveId || (o.priceBani !== undefined && o.priceBani !== wave.priceBani))
    return { ok: false, status: 409, error: "Prețul s-a schimbat între timp. Reîncarcă pagina și încearcă din nou." };
  if (o.quantity > ev.maxPerOrder)
    return { ok: false, status: 400, error: `Maximum ${ev.maxPerOrder} bilete pe o comandă.` };
  if (wave.left != null && o.quantity > wave.left)
    return {
      ok: false,
      status: 409,
      error: `La prețul ăsta mai ${wave.left === 1 ? "este un singur bilet" : `sunt ${wave.left} bilete`}. Alege mai puține.`,
    };
  if (!stripe) return { ok: false, status: 503, error: "Plățile nu sunt configurate momentan." };

  const origin = originHeader && ALLOWED_ORIGIN.test(originHeader) ? originHeader : "https://mueve.ro";
  const price = await ticketPrice(stripe, ev, wave);
  const planName = `Bilet ${ev.title} ${ev.subtitle} · ${wave.name}`;
  const base = {
    mode: "payment",
    locale: "ro",
    line_items: [{ price, quantity: o.quantity }],
    phone_number_collection: { enabled: true },
    custom_fields: [
      {
        key: "nume",
        label: { type: "custom" as const, custom: "Nume complet (apare pe bilete)" },
        type: "text" as const,
        text: { minimum_length: 3, maximum_length: 60 },
      },
    ],
    billing_address_collection: "auto",
    expires_at: Math.floor(Date.now() / 1000) + 35 * 60, // Stripe cere minimum 30 de minute
    success_url: `${origin}/${ev.slug}/bilete?s={CHECKOUT_SESSION_ID}`,
    cancel_url: `${origin}/?plata=anulat`,
    payment_intent_data: { description: `${o.quantity} x ${planName}` },
    metadata: {
      kind: "ticket",
      eventSlug: ev.slug,
      waveId: wave.id,
      priceBani: String(wave.priceBani),
      quantity: String(o.quantity),
      planName,
    },
  } satisfies Stripe.Checkout.SessionCreateParams;

  let session: Stripe.Checkout.Session;
  try {
    session = await stripe.checkout.sessions.create({
      ...base,
      consent_collection: { terms_of_service: "required" },
      custom_text: {
        terms_of_service_acceptance: {
          message: `Sunt de acord cu [Termenii și condițiile](${origin}/terms#bilete). Biletele nu se returnează.`,
        },
      },
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "";
    if (!msg.includes("terms of service")) throw err;
    session = await stripe.checkout.sessions.create(base);
  }
  if (!session.url) return { ok: false, status: 502, error: "Nu am putut deschide plata. Încearcă din nou." };
  return { ok: true, url: session.url };
}

// ── Giveaway ──

function toWinner(r: Row) {
  return GiveawayWinnerSchema.parse({
    code: r.code,
    buyerName: r.buyerName,
    seq: r.seq,
    of: r.ofCount,
    wonAt: (r.wonAt ?? new Date()).toISOString(),
  });
}

export async function getGiveaway(): Promise<GiveawayState> {
  const [[c], won] = await Promise.all([
    db
      .select({ n: sql<number>`count(*)::int` })
      .from(eventTickets)
      .where(
        and(eq(eventTickets.eventSlug, EVENT_SLUG), isNotNull(eventTickets.usedAt), isNull(eventTickets.wonAt)),
      ),
    db
      .select()
      .from(eventTickets)
      .where(and(eq(eventTickets.eventSlug, EVENT_SLUG), isNotNull(eventTickets.wonAt)))
      .orderBy(desc(eventTickets.wonAt)),
  ]);
  return { eligible: c?.n ?? 0, winners: won.map(toWinner) };
}

/**
 * Extrage la întâmplare un bilet intrat la poartă care n-a mai câștigat. Extragerile trec una câte una
 * (blocare în baza de date), deci două apăsări deodată dau doi oameni diferiți.
 */
export async function drawWinner(): Promise<DrawResult> {
  return db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`giveaway:${EVENT_SLUG}`}))`);
    const [pick] = await tx
      .select({ id: eventTickets.id })
      .from(eventTickets)
      .where(and(eq(eventTickets.eventSlug, EVENT_SLUG), isNotNull(eventTickets.usedAt), isNull(eventTickets.wonAt)))
      .orderBy(sql`random()`)
      .limit(1);
    if (!pick) return { status: "empty" } as const;
    const [won] = await tx
      .update(eventTickets)
      .set({ wonAt: new Date() })
      .where(eq(eventTickets.id, pick.id))
      .returning();
    return { status: "ok", winner: toWinner(won) } as const;
  });
}
