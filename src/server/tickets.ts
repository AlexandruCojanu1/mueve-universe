import crypto from "node:crypto";
import type Stripe from "stripe";
import { z } from "zod";
import { and, asc, desc, eq, ilike, isNotNull, isNull, ne, or, sql } from "drizzle-orm";
import type { PgDatabase } from "drizzle-orm/pg-core";
import type { PostgresJsQueryResultHKT } from "drizzle-orm/postgres-js";
import { db } from "@/db";
import * as schema from "@/db/schema";
import { appSettings, eventTicketHolds, eventTickets } from "@/db/schema";
import {
  AdminTicketSchema,
  EventSchema,
  EventStateSchema,
  GiveawayWinnerSchema,
  INVITE_WAVE,
  InviteSchema,
  PromoCodeSchema,
  PromoCodesSchema,
  ScanResultSchema,
  TicketOrderSchema,
  TicketOrderViewSchema,
  TicketPlanSchema,
  TicketSchema,
  computeWaves,
  currentWave,
  isInviteSession,
  isLeftVisible,
  tokenFromScan,
  type AdminTicket,
  type DrawResult,
  type EventState,
  type GiveawayState,
  type EventStats,
  type OrderLookup,
  type PromoCode,
  type PromoCodesView,
  type ScanResult,
  type Ticket,
  type TicketEvent,
  type TicketOrderView,
  type TicketPlan,
  type Wave,
  type WaveCounts,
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
const CODES_KEY = `event-codes:${EVENT_SLUG}`;

/** Baza de date sau o tranzacție deschisă (aceleași interogări). */
type Q = PgDatabase<PostgresJsQueryResultHKT, typeof schema>;

/** Cât ține un loc cel care e pe pagina de plată (Stripe închide sesiunea după 35 de minute). */
export const HOLD_MINUTES = 40;
/** Câte bilete poate ține deodată, în plăți neterminate, un singur om (după IP). */
export const MAX_HELD_PER_CLIENT = 20;

// ── Starea vânzării și evenimentul ──

export async function getSalesState(q: Q = db): Promise<EventState> {
  const [row] = await q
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

/** Bilete plătite (invitațiile nu se numără): cu ele se compară pragul codurilor de reducere. */
export async function countSold(q: Q = db): Promise<number> {
  const [r] = await q
    .select({ n: sql<number>`count(*)::int` })
    .from(eventTickets)
    .where(and(eq(eventTickets.eventSlug, EVENT_SLUG), ne(eventTickets.waveId, INVITE_WAVE)));
  return r?.n ?? 0;
}

// ── Gestionare bilete (din admin) ──

export const DEFAULT_PLAN: TicketPlan = {
  waves: WAVE_PLAN.map(({ id, priceBani, seats }) => ({ id, priceBani, seats })),
  activeWaveId: WAVE_PLAN[0].id,
  autoAdvance: true,
  capacity: null,
  showLeft: "always",
  leftBelow: 15,
};

/** Același șir de wave-uri ca în WAVE_PLAN, în aceeași ordine (biletele și Stripe țin de id). */
function sameWaves(plan: TicketPlan): boolean {
  return plan.waves.length === WAVE_PLAN.length && plan.waves.every((w, i) => w.id === WAVE_PLAN[i].id);
}

export async function getTicketPlan(q: Q = db): Promise<TicketPlan> {
  const [row] = await q
    .select({ value: appSettings.value })
    .from(appSettings)
    .where(eq(appSettings.key, PLAN_KEY))
    .limit(1);
  const parsed = TicketPlanSchema.safeParse(row?.value);
  return parsed.success && sameWaves(parsed.data) ? parsed.data : DEFAULT_PLAN;
}

export type SavePlanOutcome = { ok: true; plan: TicketPlan } | { ok: false; error: string };

/** Doar admin (verificat în rută). Biletele vândute, facturile și QR-urile nu se ating. */
export async function setTicketPlan(input: unknown): Promise<SavePlanOutcome> {
  const parsed = TicketPlanSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Date greșite." };
  if (!sameWaves(parsed.data)) return { ok: false, error: "Wave-urile nu se pot adăuga sau scoate, doar modifica." };
  const v: TicketPlan = { ...parsed.data, activeWaveId: parsed.data.activeWaveId ?? WAVE_PLAN[0].id };
  await db
    .insert(appSettings)
    .values({ key: PLAN_KEY, value: v })
    .onConflictDoUpdate({ target: appSettings.key, set: { value: v, updatedAt: new Date() } });
  return { ok: true, plan: v };
}

/** Planul cu numele wave-urilor, cum îl cere computeWaves. */
export function planWaves(plan: TicketPlan): WavePlan[] {
  return plan.waves.map((w, i) => ({ ...w, name: WAVE_PLAN[i].name }));
}

/** Bilete vândute și ținute (plăți în curs, neexpirate), pe fiecare wave. */
export async function waveCounts(q: Q = db): Promise<WaveCounts> {
  const sold = await q
    .select({ waveId: eventTickets.waveId, n: sql<number>`count(*)::int` })
    .from(eventTickets)
    .where(eq(eventTickets.eventSlug, EVENT_SLUG))
    .groupBy(eventTickets.waveId);
  const held = await q
    .select({ waveId: eventTicketHolds.waveId, n: sql<number>`coalesce(sum(${eventTicketHolds.quantity}), 0)::int` })
    .from(eventTicketHolds)
    .where(and(eq(eventTicketHolds.eventSlug, EVENT_SLUG), sql`${eventTicketHolds.expiresAt} > now()`))
    .groupBy(eventTicketHolds.waveId);
  return {
    sold: Object.fromEntries(sold.map((r) => [r.waveId, r.n])),
    held: Object.fromEntries(held.map((r) => [r.waveId, r.n])),
  };
}

/** Evenimentul cum îl vede pagina: wave-ul activ, câte mai sunt (din biletele reale), starea vânzării. */
export async function getEventView(now = Date.now(), q: Q = db): Promise<TicketEvent> {
  const state = await getSalesState(q);
  const counts = await waveCounts(q);
  const plan = await getTicketPlan(q);
  const computed = computeWaves(planWaves(plan), plan, counts);
  let sales: TicketEvent["sales"] = now >= Date.parse(CRACIUN_BASE.endsAt) ? "closed" : state.sales;
  if (sales === "open" && computed.stock !== "open") sales = computed.stock;
  let waves: Wave[] = computed.waves;
  if (sales === "closed" || sales === "sold_out") waves = waves.map((w) => ({ ...w, status: "past", left: null }));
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
  /** cât s-a plătit pe un bilet (cu reducerea, dacă a scris un cod) */
  priceBani: z.number().int().positive(),
  quantity: z.number().int().min(1).max(20),
  buyerName: z.string().min(1).max(120),
  buyerEmail: z.string().min(3).max(200),
  buyerPhone: z.string().max(40).nullable(),
  promoCode: z.string().max(20).nullable().optional(),
});
export type FulfilInput = z.infer<typeof FulfilSchema>;

type Issue = Omit<FulfilInput, "priceBani" | "buyerEmail"> & { priceBani: number; buyerEmail: string };

/** Scrie biletele unei comenzi (plătită sau invitație). Idempotent: (sesiune, seq) e unic. */
async function issueTickets(f: Issue): Promise<void> {
  for (let attempt = 0; ; attempt++) {
    try {
      await db.transaction(async (tx) => {
        // aceeași blocare ca la plată: biletele noi și locul ținut nu se pot număra de două ori sau deloc
        await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`tickets:${EVENT_SLUG}`}))`);
        await tx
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
              promoCode: f.promoCode ?? null,
              token: crypto.randomBytes(18).toString("base64url"),
              code: newCode(),
            })),
          )
          .onConflictDoNothing({ target: [eventTickets.stripeSessionId, eventTickets.seq] });
        // biletele iau locul celor ținute pe durata plății
        await tx.delete(eventTicketHolds).where(eq(eventTicketHolds.stripeSessionId, f.sessionId));
      });
      return;
    } catch (err) {
      // 23505 pe token/code (aproape imposibil): mai încercăm cu coduri noi
      if ((err as { code?: string })?.code === "23505" && attempt < 3) continue;
      throw err;
    }
  }
}

/**
 * Emite biletele unei plăți. Idempotent: webhook-ul Stripe și pagina de după plată
 * pot să-l cheme amândouă, de câte ori vor; (sesiune, seq) e unic, deci rămân N bilete.
 */
export async function fulfilTickets(input: FulfilInput): Promise<TicketOrderView> {
  const f = FulfilSchema.parse(input);
  await issueTickets(f);
  return orderView(await rowsForSession(f.sessionId));
}

export type InviteOutcome = { ok: true; sessionId: string } | { ok: false; error: string };

/**
 * Admin: invitații (bilete cu preț 0, fără plată, fără mail și fără factură). Nu iau din locurile
 * wave-urilor; intră în capacitatea evenimentului și la giveaway, ca orice bilet scanat.
 */
export async function createInvite(input: unknown): Promise<InviteOutcome> {
  const parsed = InviteSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Date greșite." };
  const sessionId = `inv_${crypto.randomBytes(18).toString("base64url")}`;
  await issueTickets({
    sessionId,
    eventSlug: EVENT_SLUG,
    waveId: INVITE_WAVE,
    priceBani: 0,
    quantity: parsed.data.quantity,
    buyerName: parsed.data.name,
    buyerEmail: "",
    buyerPhone: null,
  });
  return { ok: true, sessionId };
}

/** Cuponul codurilor noastre are id-ul mueve-bilete-<COD>-<procent>; de aici luăm codul scris la plată. */
const COUPON_ID = /^mueve-bilete-([A-Z0-9]{3,20})-\d{1,2}$/;

/** Datele pentru fulfilTickets dintr-o sesiune Stripe plătită (metadata pusă de noi la checkout). */
export function fulfilInputFromSession(s: Stripe.Checkout.Session): FulfilInput | null {
  if (s.metadata?.kind !== "ticket" || s.payment_status !== "paid") return null;
  const email = s.customer_details?.email;
  if (!email) return null;
  const name =
    s.custom_fields?.find((f) => f.key === "nume")?.text?.value?.trim() || s.customer_details?.name || email;
  const quantity = Number(s.metadata.quantity);
  // cu un cod de reducere, biletul costă cât s-a plătit (reducerea e pe toată comanda, la fel pe fiecare bilet)
  const discounted = (s.total_details?.amount_discount ?? 0) > 0 && s.amount_total != null;
  const coupon = s.discounts?.[0]?.coupon;
  const couponId = typeof coupon === "string" ? coupon : coupon?.id;
  return FulfilSchema.parse({
    sessionId: s.id,
    eventSlug: s.metadata.eventSlug,
    waveId: s.metadata.waveId,
    priceBani: discounted ? Math.round((s.amount_total as number) / quantity) : Number(s.metadata.priceBani),
    quantity,
    buyerName: name.slice(0, 120),
    buyerEmail: email,
    buyerPhone: s.customer_details?.phone ?? null,
    promoCode: discounted ? (couponId?.match(COUPON_ID)?.[1] ?? null) : null,
  });
}

/** Ce vede omul la întoarcerea de la plată. Dacă webhook-ul n-a ajuns încă, emitem noi biletele. */
export async function getOrder(
  sessionId: string,
  retrieve: (id: string) => Promise<Stripe.Checkout.Session | null>,
): Promise<OrderLookup> {
  const invite = isInviteSession(sessionId);
  if (invite ? !/^inv_[A-Za-z0-9_-]{20,40}$/.test(sessionId) : !/^cs_(live|test)_[A-Za-z0-9]{10,200}$/.test(sessionId))
    return { status: "not_found" };
  const rows = await rowsForSession(sessionId);
  if (rows.length > 0) return { status: "ready", order: orderView(rows) };
  if (invite) return { status: "not_found" };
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
  return rows.map((r) =>
    AdminTicketSchema.parse({ ...toTicket(r), sessionId: r.stripeSessionId, promoCode: r.promoCode }),
  );
}

export async function getEventStats(): Promise<EventStats> {
  const [plan, counts] = await Promise.all([getTicketPlan(), waveCounts()]);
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
      held: counts.held[w.id] ?? 0,
      revenueBani: by.get(w.id)?.revenue ?? 0,
    })),
    sold: rows.reduce((a, r) => a + (r.waveId === INVITE_WAVE ? 0 : r.sold), 0),
    invites: by.get(INVITE_WAVE)?.sold ?? 0,
    used: rows.reduce((a, r) => a + r.used, 0),
  };
}

/** Cea mai nouă comandă reală, pentru previzualizarea mailului în admin. */
export async function latestOrder(): Promise<TicketOrderView | null> {
  const [r] = await db
    .select({ s: eventTickets.stripeSessionId })
    .from(eventTickets)
    .where(and(eq(eventTickets.eventSlug, EVENT_SLUG), ne(eventTickets.waveId, INVITE_WAVE)))
    .orderBy(desc(eventTickets.createdAt))
    .limit(1);
  return r ? orderView(await rowsForSession(r.s)) : null;
}

// ── Plata ──

export type CheckoutOutcome = { ok: true; url: string } | { ok: false; status: number; error: string };

export type StripeLike = Pick<Stripe, "prices" | "checkout" | "coupons" | "promotionCodes">;

type PriceRef = { id: string; product: string };
const priceRef = (p: Stripe.Price): PriceRef => ({
  id: p.id,
  product: typeof p.product === "string" ? p.product : p.product.id,
});

async function ticketPrice(stripe: StripeLike, ev: TicketEvent, wave: Wave): Promise<PriceRef> {
  const lookupKey = `mueve_${ev.slug}_${wave.id}`;
  const find = async () =>
    (await stripe.prices.list({ lookup_keys: [lookupKey], active: true, limit: 1 })).data[0];
  const current = await find();
  if (current && current.unit_amount === wave.priceBani) return priceRef(current);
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
    return priceRef(price);
  } catch (err) {
    // două prime cumpărări în aceeași secundă: cealaltă a creat deja prețul
    const again = await find();
    if (again && again.unit_amount === wave.priceBani) return priceRef(again);
    throw err;
  }
}

const ALLOWED_ORIGIN = /^(https:\/\/(www\.)?mueve\.ro|http:\/\/localhost:\d{2,5})$/;

type Fail = { ok: false; status: number; error: string };
const fail = (status: number, error: string): Fail => ({ ok: false, status, error });

/**
 * Plata: verifică pe server wave-ul, prețul și câte bilete mai sunt, apoi ține locurile cât omul e pe
 * pagina de plată. Verificarea și ținerea trec una câte una (blocare în baza de date), deci două
 * plăți deodată nu pot lua aceleași ultime bilete.
 */
export async function createTicketCheckout(
  body: unknown,
  originHeader: string | null,
  stripe: StripeLike | null,
  client: string | null = null,
): Promise<CheckoutOutcome> {
  const parsed = TicketOrderSchema.safeParse(body);
  if (!parsed.success) return fail(400, "Comanda nu e validă.");
  const o = parsed.data;
  if (o.eventSlug !== EVENT_SLUG) return fail(400, "Eveniment necunoscut.");
  if (o.quantity > CRACIUN_BASE.maxPerOrder) return fail(400, `Maximum ${CRACIUN_BASE.maxPerOrder} bilete pe o comandă.`);
  const clientKey = client ? crypto.createHash("sha256").update(client).digest("hex").slice(0, 32) : null;

  type Reserved = Fail | { ok: true; ev: TicketEvent; wave: Wave; holdId: string; codes: boolean };
  const reserved = await db.transaction(async (tx): Promise<Reserved> => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`tickets:${EVENT_SLUG}`}))`);
    const ev = await getEventView(Date.now(), tx);
    const wave = currentWave(ev);
    if (ev.sales === "paused") return fail(409, "Biletele din wave-ul ăsta s-au terminat. Următoarele apar aici în curând.");
    if (ev.sales !== "open" || !wave) return fail(409, "Vânzarea biletelor s-a închis.");
    if (wave.id !== o.waveId || (o.priceBani !== undefined && o.priceBani !== wave.priceBani))
      return fail(409, "Prețul s-a schimbat între timp. Reîncarcă pagina și încearcă din nou.");
    if (wave.left != null && o.quantity > wave.left)
      return fail(
        409,
        `La prețul ăsta mai ${wave.left === 1 ? "este un singur bilet" : `sunt ${wave.left} bilete`}. Alege mai puține.`,
      );
    if (!stripe) return fail(503, "Plățile nu sunt configurate momentan.");
    if (clientKey) {
      const [mine] = await tx
        .select({ n: sql<number>`coalesce(sum(${eventTicketHolds.quantity}), 0)::int` })
        .from(eventTicketHolds)
        .where(and(eq(eventTicketHolds.clientKey, clientKey), sql`${eventTicketHolds.expiresAt} > now()`));
      if ((mine?.n ?? 0) + o.quantity > MAX_HELD_PER_CLIENT)
        return fail(429, "Ai deja plăți începute. Termină-le sau încearcă din nou peste 40 de minute.");
    }
    await tx.delete(eventTicketHolds).where(sql`${eventTicketHolds.expiresAt} < now() - interval '1 day'`);
    const [h] = await tx
      .insert(eventTicketHolds)
      .values({
        eventSlug: EVENT_SLUG,
        waveId: wave.id,
        quantity: o.quantity,
        clientKey,
        expiresAt: sql`now() + (${HOLD_MINUTES} * interval '1 minute')`,
      })
      .returning({ id: eventTicketHolds.id });
    const codes = (await readCodes(tx)).some((c) => c.live);
    return { ok: true, ev, wave, holdId: h.id, codes };
  });
  if (!reserved.ok) return reserved;
  const { ev, wave, holdId, codes } = reserved;
  const release = () => db.delete(eventTicketHolds).where(eq(eventTicketHolds.id, holdId));

  try {
    const url = await openStripeCheckout(stripe as StripeLike, ev, wave, o.quantity, originHeader, holdId, codes);
    if (!url) {
      await release();
      return fail(502, "Nu am putut deschide plata. Încearcă din nou.");
    }
    return { ok: true, url };
  } catch (err) {
    await release();
    throw err;
  }
}

async function openStripeCheckout(
  stripe: StripeLike,
  ev: TicketEvent,
  wave: Wave,
  quantity: number,
  originHeader: string | null,
  holdId: string,
  codes: boolean,
): Promise<string | null> {
  const o = { quantity };
  const origin = originHeader && ALLOWED_ORIGIN.test(originHeader) ? originHeader : "https://mueve.ro";
  const { id: price } = await ticketPrice(stripe, ev, wave);
  const planName = `Bilet ${ev.title} ${ev.subtitle} · ${wave.name}`;
  const base = {
    mode: "payment",
    adaptive_pricing: { enabled: false }, // doar lei; altfel Stripe propune dolari, cu comision de conversie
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
    // câmpul de cod apare pe pagina Stripe doar cât merge măcar un cod din admin
    ...(codes ? { allow_promotion_codes: true } : {}),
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
      holdId,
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
  if (!session.url) return null;
  // locul ținut se leagă de sesiune: la plată, biletele îl înlocuiesc (fulfilTickets)
  await db.update(eventTicketHolds).set({ stripeSessionId: session.id }).where(eq(eventTicketHolds.id, holdId));
  return session.url;
}

// ── Coduri de reducere: promotion codes în Stripe, puse doar pe produsele biletelor ──

const StoredCodeSchema = PromoCodeSchema.extend({
  /** promotion code-ul din Stripe și procentul cuponului din spatele lui; null până la prima pornire */
  promoId: z.string().nullable(),
  promoPercent: z.number().int().nullable(),
  /** activ în Stripe acum: merge pe pagina de plată */
  live: z.boolean(),
});
type StoredCode = z.infer<typeof StoredCodeSchema>;

/** Cerute de Catalin pe 20-12; pornesc oprite, le pornește el din admin. */
const DEFAULT_CODES: StoredCode[] = ["30MUEVE", "MERRYMUEVE"].map((code) => ({
  code,
  percent: 30,
  afterSold: 0,
  active: false,
  promoId: null,
  promoPercent: null,
  live: false,
}));

async function readCodes(q: Q = db): Promise<StoredCode[]> {
  const [row] = await q
    .select({ value: appSettings.value })
    .from(appSettings)
    .where(eq(appSettings.key, CODES_KEY))
    .limit(1);
  if (!row) return DEFAULT_CODES;
  // o setare stricată nu se înlocuiește pe tăcute: am pierde legătura cu codurile din Stripe
  return z.object({ codes: z.array(StoredCodeSchema) }).parse(row.value).codes;
}

const viewOf = (codes: StoredCode[], sold: number): PromoCodesView => ({
  codes: codes.map(({ code, percent, afterSold, active, live }) => ({ code, percent, afterSold, active, live })),
  sold,
});

export async function getPromoCodes(): Promise<PromoCodesView> {
  const [codes, sold] = await Promise.all([readCodes(), countSold()]);
  return viewOf(codes, sold);
}

/** Merge pe pagina de plată: pornit din admin și s-a atins pragul de bilete plătite. */
const wanted = (c: PromoCode, sold: number) => c.active && sold >= c.afterSold;

/** Produsele Stripe ale biletelor, câte unul pe wave (le creează pe cele care lipsesc). */
async function ticketProducts(stripe: StripeLike, q: Q): Promise<string[]> {
  const ev = await getEventView(Date.now(), q);
  const ids = new Set<string>();
  for (const w of ev.waves) ids.add((await ticketPrice(stripe, ev, w)).product);
  return [...ids];
}

/** Cuponul unui cod: id fix mueve-bilete-<COD>-<procent>, ca să știm la plată ce cod s-a folosit. */
async function ensureCoupon(stripe: StripeLike, c: PromoCode, products: string[]): Promise<string> {
  const id = `mueve-bilete-${c.code}-${c.percent}`;
  try {
    const got = await stripe.coupons.retrieve(id);
    if (!(got as { deleted?: boolean }).deleted) return got.id;
  } catch (err) {
    if ((err as { code?: string })?.code !== "resource_missing") throw err;
  }
  const created = await stripe.coupons.create({
    id,
    percent_off: c.percent,
    duration: "once",
    // doar biletele: același cod nu merge la tricou sau la abonamente
    applies_to: { products },
    name: `Bilete ${c.code} -${c.percent}%`,
    metadata: { event: EVENT_SLUG, code: c.code },
  });
  return created.id;
}

export type SaveCodesOutcome = { ok: true; view: PromoCodesView } | { ok: false; status: number; error: string };

/**
 * Aduce Stripe la starea din admin: un cod merge doar dacă e pornit și s-a atins pragul de bilete plătite.
 * next = lista nouă din admin; null = doar recalculare (după o plată, pragul se poate atinge).
 * Cheamă Stripe doar când se schimbă ceva; trec una câte una (blocare în baza de date). Ce s-a făcut
 * în Stripe înainte de o eroare se salvează, ca la următoarea încercare să nu dubleze codurile.
 */
async function syncCodes(next: PromoCode[] | null, stripe: StripeLike | null): Promise<SaveCodesOutcome> {
  return db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`codes:${EVENT_SLUG}`}))`);
    const stored = await readCodes(tx);
    const sold = await countSold(tx);
    const before = JSON.stringify(stored);
    const old = new Map(stored.map((c) => [c.code, c]));
    const list: StoredCode[] = next
      ? next.map((c) => {
          const o = old.get(c.code);
          return { ...c, promoId: o?.promoId ?? null, promoPercent: o?.promoPercent ?? null, live: o?.live ?? false };
        })
      : stored.map((c) => ({ ...c }));
    // codurile scoase din listă se opresc în Stripe; până reușește oprirea, rămân în listă, oprite
    const dropped = new Set(stored.filter((c) => c.live && next && !next.some((x) => x.code === c.code)).map((c) => c.code));
    list.push(...stored.filter((c) => dropped.has(c.code)).map((c) => ({ ...c, active: false })));

    let error: string | null = null;
    try {
      let products: string[] | null = null;
      for (const c of list) {
        const want = wanted(c, sold);
        const fresh = !c.promoId || c.promoPercent !== c.percent;
        if (!(want && fresh) && !(c.promoId && c.live !== want)) continue;
        if (!stripe) throw new Error("Plățile nu sunt configurate.");
        if (c.promoId && c.live) {
          await stripe.promotionCodes.update(c.promoId, { active: false });
          c.live = false;
        }
        if (want && fresh) {
          products ??= await ticketProducts(stripe, tx);
          const coupon = await ensureCoupon(stripe, c, products);
          const p = await stripe.promotionCodes.create({
            promotion: { type: "coupon", coupon },
            code: c.code,
            metadata: { event: EVENT_SLUG },
          });
          Object.assign(c, { promoId: p.id, promoPercent: c.percent, live: true });
        } else if (want) {
          await stripe.promotionCodes.update(c.promoId as string, { active: true });
          c.live = true;
        }
      }
    } catch (err) {
      error = err instanceof Error ? err.message : "Stripe nu a răspuns.";
    }
    const saved = list.filter((c) => !(dropped.has(c.code) && !c.live));
    if (JSON.stringify(saved) !== before) {
      await tx
        .insert(appSettings)
        .values({ key: CODES_KEY, value: { codes: saved } })
        .onConflictDoUpdate({ target: appSettings.key, set: { value: { codes: saved }, updatedAt: new Date() } });
    }
    if (error) return { ok: false, status: 502, error: `Stripe: ${error}` };
    return { ok: true, view: viewOf(saved, sold) };
  });
}

/** Admin: lista de coduri (cod, procent, prag, pornit/oprit). */
export async function savePromoCodes(input: unknown, stripe: StripeLike | null): Promise<SaveCodesOutcome> {
  const parsed = PromoCodesSchema.safeParse(input);
  if (!parsed.success) return { ok: false, status: 400, error: parsed.error.issues[0]?.message ?? "Date greșite." };
  return syncCodes(parsed.data, stripe);
}

/** După o plată: pornește codurile al căror prag s-a atins. */
export async function refreshPromoCodes(stripe: StripeLike): Promise<void> {
  const r = await syncCodes(null, stripe);
  if (!r.ok) throw new Error(r.error);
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
