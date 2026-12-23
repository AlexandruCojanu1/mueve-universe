/**
 * Biletele petrecerii: wave-uri, emitere idempotentă, o singură intrare la poartă, plata.
 * Rulează pe o bază de proba, niciodată pe prod:
 *   TICKETS_TEST_DB=postgres://user@localhost:5432/mueve_bilete_t2 npm run test:tickets
 */
import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import type Stripe from "stripe";
import type { StripeLike } from "@/server/tickets";

const url = process.env.TICKETS_TEST_DB;
if (!url || !/@(localhost|127\.0\.0\.1)[:/]/.test(url)) {
  throw new Error("TICKETS_TEST_DB trebuie să fie o bază locală de probă");
}
process.env.DATABASE_URL = url;

const { db } = await import("@/db");
const { eventTickets, eventTicketHolds, appSettings } = await import("@/db/schema");
const { computeWaves } = await import("@/contract/event");
const { WAVE_PLAN } = await import("@/server/craciun-event");
const T = await import("@/server/tickets");
const M = await import("@/server/merch-codes");
const { MerchCodesSchema } = await import("@/contract/merch-codes");
const { sql } = await import("drizzle-orm");

async function reset() {
  await db.delete(eventTickets);
  await db.delete(eventTicketHolds);
  await db
    .delete(appSettings)
    .where(
      sql`${appSettings.key} like 'event-sales:%' or ${appSettings.key} like 'event-waves:%' or ${appSettings.key} like 'event-codes:%' or ${appSettings.key} = 'merch-codes'`,
    );
}

const input = (sessionId: string, quantity = 3) => ({
  sessionId,
  eventSlug: T.EVENT_SLUG,
  waveId: "wave-1",
  priceBani: 4000,
  quantity,
  buyerName: "Ana Test",
  buyerEmail: "ana@test.local",
  buyerPhone: null,
});

function paidSession(id: string, over: Partial<Stripe.Checkout.Session> = {}): Stripe.Checkout.Session {
  return {
    id,
    payment_status: "paid",
    status: "complete",
    metadata: { kind: "ticket", eventSlug: T.EVENT_SLUG, waveId: "wave-2", priceBani: "5000", quantity: "2" },
    customer_details: { email: "mihai@test.local", name: "Card Name", phone: "+40700000000" },
    custom_fields: [{ key: "nume", text: { value: "Mihai Test" } }],
    ...over,
  } as unknown as Stripe.Checkout.Session;
}

let sessionSeq = 0;

/** Stripe fals: ține minte ce s-a cerut, nu iese pe internet. failPromoAt = a câta creare de cod cade. */
function fakeStripe(existing: object[] = [], opts: { failPromoAt?: number } = {}) {
  const calls = {
    prices: [] as unknown[],
    sessions: [] as Stripe.Checkout.SessionCreateParams[],
    coupons: [] as Stripe.CouponCreateParams[],
    promos: [] as Stripe.PromotionCodeCreateParams[],
    promoUpdates: [] as [string, Stripe.PromotionCodeUpdateParams][],
  };
  const couponIds = new Set<string>();
  let promoAttempts = 0;
  const stripe = {
    prices: {
      list: async () => ({ data: existing }),
      create: async (p: Stripe.PriceCreateParams) => {
        calls.prices.push(p);
        return { id: "price_test", product: `prod_${p.metadata?.wave ?? "x"}` };
      },
    },
    coupons: {
      retrieve: async (id: string) => {
        if (couponIds.has(id)) return { id };
        throw Object.assign(new Error("No such coupon"), { code: "resource_missing" });
      },
      create: async (p: Stripe.CouponCreateParams) => {
        calls.coupons.push(p);
        couponIds.add(p.id as string);
        return { id: p.id };
      },
    },
    promotionCodes: {
      create: async (p: Stripe.PromotionCodeCreateParams) => {
        if (++promoAttempts === opts.failPromoAt) throw new Error("Stripe căzut");
        calls.promos.push(p);
        return { id: `promo_${calls.promos.length}` };
      },
      update: async (id: string, p: Stripe.PromotionCodeUpdateParams) => {
        calls.promoUpdates.push([id, p]);
        return { id };
      },
    },
    checkout: {
      sessions: {
        create: async (p: Stripe.Checkout.SessionCreateParams) => {
          calls.sessions.push(p);
          const id = `cs_test_${++sessionSeq}`;
          return { id, url: `https://checkout.stripe.com/c/pay/${id}` };
        },
      },
    },
  } as unknown as StripeLike;
  return { stripe, calls };
}

before(reset);
after(async () => {
  await reset();
  process.exit(0); // închide conexiunile postgres
});

describe("wave-uri", () => {
  test("wave-ul activ, trecerea automată, pauza, saltul din admin, capacitatea (calcul pur)", () => {
    const auto = { activeWaveId: "wave-1", autoAdvance: true, capacity: null as number | null };
    const cur = (sold: Record<string, number>, held: Record<string, number> = {}, opts = auto) => {
      const r = computeWaves(WAVE_PLAN, opts, { sold, held });
      const w = r.waves.find((x) => x.status === "current");
      return `${r.stock}:${w?.id}:${w?.priceBani}:${w?.left}`;
    };
    assert.equal(cur({}), "open:wave-1:4000:50");
    assert.equal(cur({ "wave-1": 49 }), "open:wave-1:4000:1");
    assert.equal(cur({ "wave-1": 50 }), "open:wave-2:5000:70");
    assert.equal(cur({ "wave-1": 45 }, { "wave-1": 5 }), "open:wave-2:5000:70", "biletele în plată contează");
    assert.equal(cur({ "wave-1": 50, "wave-2": 70 }), "open:wave-3:6000:null");
    assert.equal(cur({ "wave-1": 5000 }), "open:wave-2:5000:70");

    const off = { ...auto, autoAdvance: false };
    const paused = computeWaves(WAVE_PLAN, off, { sold: { "wave-1": 50 }, held: {} });
    assert.equal(paused.stock, "paused");
    assert.deepEqual(
      paused.waves.map((w) => `${w.status}:${w.soldOut}`),
      ["past:true", "next:false", "next:false"],
    );

    const jump = computeWaves(WAVE_PLAN, { ...auto, activeWaveId: "wave-2" }, { sold: { "wave-1": 10 }, held: {} });
    assert.deepEqual(
      jump.waves.map((w) => `${w.status}:${w.soldOut}:${w.left}`),
      ["past:false:null", "current:false:70", "next:false:null"],
      "wave 1 sărit din admin nu apare vândut",
    );

    assert.equal(cur({ "wave-1": 25 }, {}, { ...auto, capacity: 30 }), "open:wave-1:4000:5");
    assert.equal(cur({ "wave-1": 25 }, { "wave-1": 5 }, { ...auto, capacity: 30 }), "sold_out:undefined:undefined:undefined");
    const unl = WAVE_PLAN.map((w) => ({ ...w }));
    assert.equal(
      computeWaves(unl, { ...auto, activeWaveId: "wave-3" }, { sold: {}, held: {} }).waves[2].left,
      null,
      "ultimul wave fără limită și fără capacitate: fără „mai sunt”",
    );
  });

  test("pagina trece singură pe wave 2 după 50 de bilete, iar vânzarea închisă le arată încheiate", async () => {
    await reset();
    await T.fulfilTickets(input("cs_test_bulkAAAAAAAAAA", 20));
    await T.fulfilTickets(input("cs_test_bulkBBBBBBBBBB", 20));
    let ev = await T.getEventView(Date.parse("2026-12-14T12:00:00Z"));
    assert.equal(ev.waves.find((w) => w.status === "current")?.left, 10);
    await T.fulfilTickets(input("cs_test_bulkCCCCCCCCCC", 10));
    ev = await T.getEventView(Date.parse("2026-12-14T12:00:00Z"));
    assert.equal(ev.waves.find((w) => w.status === "current")?.id, "wave-2");
    await T.setSalesState({ sales: "closed" });
    ev = await T.getEventView(Date.parse("2026-12-14T12:00:00Z"));
    assert.equal(ev.sales, "closed");
    assert.ok(ev.waves.every((w) => w.status === "past"));
    const after = await T.getEventView(Date.parse("2026-12-24T00:00:00Z"));
    assert.equal(after.sales, "closed");
    await reset();
  });
});

describe("emiterea biletelor", () => {
  test("webhook + pagina de după plată, de mai multe ori deodată: rămân exact N bilete", async () => {
    await reset();
    const id = "cs_test_idemAAAAAAAAAA";
    const all = await Promise.all([1, 2, 3, 4].map(() => T.fulfilTickets(input(id, 3))));
    assert.ok(all.every((o) => o.tickets.length === 3));
    const rows = await db.select().from(eventTickets);
    assert.equal(rows.length, 3);
    assert.equal(new Set(rows.map((r) => r.code)).size, 3);
    assert.equal(new Set(rows.map((r) => r.token)).size, 3);
    assert.ok(rows.every((r) => /^[A-Z2-9]{4}-[A-Z2-9]{4}$/.test(r.code) && r.token.length >= 24));
  });

  test("datele vin din sesiunea Stripe, nu din altă parte", () => {
    const f = T.fulfilInputFromSession(paidSession("cs_test_mapAAAAAAAAAA"));
    assert.equal(f?.buyerName, "Mihai Test");
    assert.equal(f?.quantity, 2);
    assert.equal(f?.priceBani, 5000);
    assert.equal(T.fulfilInputFromSession(paidSession("cs_test_x1", { payment_status: "unpaid" })), null);
    assert.equal(
      T.fulfilInputFromSession(paidSession("cs_test_x2", { metadata: { kind: "merch" } } as never)),
      null,
    );
  });

  test("pagina de după plată: id greșit, plată în lucru, plătită", async () => {
    await reset();
    let asked = 0;
    const retrieve = async (id: string) => {
      asked++;
      if (id === "cs_test_pendAAAAAAAAAA") return paidSession(id, { payment_status: "unpaid", status: "open" });
      if (id === "cs_test_paidAAAAAAAAAA") return paidSession(id);
      return null;
    };
    assert.equal((await T.getOrder("nu-e-sesiune", retrieve)).status, "not_found");
    assert.equal(asked, 0);
    assert.equal((await T.getOrder("cs_test_lipsaAAAAAAAAA", retrieve)).status, "not_found");
    assert.equal((await T.getOrder("cs_test_pendAAAAAAAAAA", retrieve)).status, "pending");
    const r = await T.getOrder("cs_test_paidAAAAAAAAAA", retrieve);
    assert.equal(r.status, "ready");
    if (r.status === "ready") assert.equal(r.order.tickets.length, 2);
    const before = asked;
    assert.equal((await T.getOrder("cs_test_paidAAAAAAAAAA", retrieve)).status, "ready");
    assert.equal(asked, before, "a doua oară citește din baza de date, nu din Stripe");
  });

  test("mailul se marchează o singură dată", async () => {
    await reset();
    await T.fulfilTickets(input("cs_test_mailAAAAAAAAAA", 2));
    const won = await Promise.all([1, 2, 3].map(() => T.claimEmail("cs_test_mailAAAAAAAAAA")));
    assert.equal(won.filter(Boolean).length, 1);
    await T.releaseEmail("cs_test_mailAAAAAAAAAA");
    assert.ok(await T.claimEmail("cs_test_mailAAAAAAAAAA"));
  });
});

describe("poarta", () => {
  test("10 scanări deodată pe același bilet: intră o singură dată", async () => {
    await reset();
    const o = await T.fulfilTickets(input("cs_test_gateAAAAAAAAAA", 2));
    const tk = o.tickets[0];
    const res = await Promise.all(
      Array.from({ length: 10 }, () => T.scanTicket(`https://mueve.ro/petrecere-de-craciun/bilet/${tk.token}`, null)),
    );
    assert.equal(res.filter((r) => r.status === "ok").length, 1);
    assert.equal(res.filter((r) => r.status === "used").length, 9);
  });

  test("codul scris de mână, cu litere mici și fără liniuță; necunoscut și gunoi", async () => {
    const [row] = await db.select().from(eventTickets).where(sql`${eventTickets.seq} = 2`);
    const typed = row.code.replace("-", "").toLowerCase();
    assert.equal((await T.scanTicket(typed, null)).status, "ok");
    assert.equal((await T.scanTicket(row.code, null)).status, "used");
    assert.equal((await T.scanTicket("ZZZZ-ZZZZ", null)).status, "unknown");
    assert.equal((await T.scanTicket("' or 1=1 --", null)).status, "unknown");
    assert.equal((await T.scanTicket("demoAnaTicket1aaaaaaaaa", null)).status, "unknown");
  });

  test("căutarea din admin nu ia % și _ ca wildcard", async () => {
    assert.equal((await T.listTickets("%")).length, 0);
    assert.equal((await T.listTickets("ana@test")).length, 2);
  });
});

describe("plata", () => {
  test("prețul vine de pe server: wave greșit, prea multe, vânzare închisă", async () => {
    await reset();
    const { stripe, calls } = fakeStripe();
    const order = (o: object) => ({ eventSlug: T.EVENT_SLUG, waveId: "wave-1", quantity: 2, ...o });
    assert.equal((await T.createTicketCheckout(order({ waveId: "wave-3" }), null, stripe)).ok, false);
    const many = await T.createTicketCheckout(order({ quantity: 11 }), null, stripe);
    assert.ok(!many.ok && many.status === 400);
    assert.ok(!(await T.createTicketCheckout(order({ eventSlug: "alt" }), null, stripe)).ok);
    assert.ok(!(await T.createTicketCheckout("gunoi", null, stripe)).ok);
    assert.equal(calls.sessions.length, 0);

    const stale = await T.createTicketCheckout(order({ priceBani: 1 }), null, stripe);
    assert.ok(!stale.ok && stale.status === 409);
    assert.equal(calls.sessions.length, 0);
    const ok = await T.createTicketCheckout(order({}), "https://evil.example", stripe);
    assert.ok(ok.ok);
    const s = calls.sessions[0];
    assert.equal((calls.prices[0] as { unit_amount: number }).unit_amount, 4000);
    assert.equal(s.line_items?.[0]?.quantity, 2);
    assert.equal(s.adaptive_pricing?.enabled, false, "plata doar în lei");
    assert.equal(s.metadata?.priceBani, "4000");
    assert.equal(s.allow_promotion_codes, undefined);
    assert.ok(s.success_url?.startsWith("https://mueve.ro/petrecere-de-craciun/bilete?s={CHECKOUT_SESSION_ID}"));
    assert.equal(s.cancel_url, "https://mueve.ro/?plata=anulat");

    await T.setSalesState({ sales: "sold_out" });
    const closed = await T.createTicketCheckout(order({}), null, stripe);
    assert.ok(!closed.ok && closed.status === 409);
    const noStripe = await T.setSalesState({ sales: "open" }).then(() =>
      T.createTicketCheckout(order({}), null, null),
    );
    assert.ok(!noStripe.ok && noStripe.status === 503);
  });
});

describe("giveaway", () => {
  test("doar dintre cei intrați, fără repetări, și 5 apăsări deodată pe 3 bilete intrate", async () => {
    await reset();
    const o = await T.fulfilTickets(input("cs_test_giveAAAAAAAAAA", 5));
    assert.equal((await T.drawWinner()).status, "empty", "nimeni intrat încă");
    for (const t of o.tickets.slice(0, 3)) await T.scanTicket(t.code, null);
    assert.equal((await T.getGiveaway()).eligible, 3);
    const res = await Promise.all([1, 2, 3, 4, 5].map(() => T.drawWinner()));
    const ok = res.filter((r) => r.status === "ok");
    assert.equal(ok.length, 3);
    assert.equal(new Set(ok.map((r) => (r.status === "ok" ? r.winner.code : ""))).size, 3);
    const entered = new Set(o.tickets.slice(0, 3).map((t) => t.code));
    assert.ok(ok.every((r) => r.status === "ok" && entered.has(r.winner.code)));
    const g = await T.getGiveaway();
    assert.equal(g.eligible, 0);
    assert.equal(g.winners.length, 3);
  });
});

describe("prețuri și locuri din admin", () => {
  const NOW = Date.parse("2026-12-14T12:00:00Z");
  const plan = (o: object = {}) => ({
    waves: [
      { id: "wave-1", priceBani: 4000, seats: 50 },
      { id: "wave-2", priceBani: 5000, seats: 70 },
      { id: "wave-3", priceBani: 6000, seats: null },
    ],
    showLeft: "always",
    leftBelow: 15,
    ...o,
  });

  test("fără plan salvat, pagina rămâne exact ca înainte", async () => {
    await reset();
    assert.deepEqual(await T.getTicketPlan(), T.DEFAULT_PLAN);
    const ev = await T.getEventView(NOW);
    const cur = ev.waves.find((w) => w.status === "current");
    assert.equal(`${cur?.id}:${cur?.priceBani}:${cur?.left}`, "wave-1:4000:50");
    assert.equal(ev.leftVisible, true);
  });

  test("bilete mai puține la wave 1: trece pe wave 2, cu prețul nou până în Stripe", async () => {
    await reset();
    await T.fulfilTickets(input("cs_test_planAAAAAAAAAA", 10));
    const r = await T.setTicketPlan(
      plan({
        waves: [
          { id: "wave-1", priceBani: 4000, seats: 8 },
          { id: "wave-2", priceBani: 5500, seats: 5 },
          { id: "wave-3", priceBani: 6500, seats: null },
        ],
      }),
    );
    assert.ok(r.ok);
    const ev = await T.getEventView(NOW);
    const cur = ev.waves.find((w) => w.status === "current");
    assert.equal(`${cur?.id}:${cur?.priceBani}:${cur?.left}`, "wave-2:5500:5");
    assert.equal(ev.waves[0].status, "past");
    assert.equal(ev.waves[0].soldOut, true);
    const stats = await T.getEventStats();
    assert.deepEqual(
      stats.waves.map((w) => w.seats),
      [8, 5, null],
    );

    const { stripe, calls } = fakeStripe();
    const order = (o: object) => ({ eventSlug: T.EVENT_SLUG, waveId: "wave-2", quantity: 2, ...o });
    const old = await T.createTicketCheckout(order({ priceBani: 5000 }), null, stripe);
    assert.ok(!old.ok && old.status === 409, "prețul văzut înainte de schimbare e refuzat");
    const tooMany = await T.createTicketCheckout(order({ quantity: 6 }), null, stripe);
    assert.ok(!tooMany.ok && tooMany.status === 409 && tooMany.error.includes("5 bilete"));
    assert.equal(calls.sessions.length, 0);
    const ok = await T.createTicketCheckout(order({ priceBani: 5500, quantity: 3 }), null, stripe);
    assert.ok(ok.ok);
    const after = await T.getEventView(NOW);
    assert.equal(after.waves.find((w) => w.status === "current")?.left, 2, "cele 3 din plată nu se mai vând altcuiva");
    assert.equal((calls.prices[0] as { unit_amount: number }).unit_amount, 5500);
    assert.equal(calls.sessions[0].metadata?.priceBani, "5500");
    await reset();
  });

  test("preț schimbat la un wave care are deja preț în Stripe: preț nou pe același produs, lookup key mutat", async () => {
    await reset();
    await T.setTicketPlan(
      plan({
        waves: [
          { id: "wave-1", priceBani: 4500, seats: 50 },
          { id: "wave-2", priceBani: 5000, seats: 70 },
          { id: "wave-3", priceBani: 6000, seats: null },
        ],
      }),
    );
    const { stripe, calls } = fakeStripe([{ id: "price_old", unit_amount: 4000, product: "prod_x" }]);
    const order = { eventSlug: T.EVENT_SLUG, waveId: "wave-1", priceBani: 4500, quantity: 1 };
    assert.ok((await T.createTicketCheckout(order, null, stripe)).ok);
    const created = calls.prices[0] as Record<string, unknown>;
    assert.equal(created.unit_amount, 4500);
    assert.equal(created.lookup_key, `mueve_${T.EVENT_SLUG}_wave-1`);
    assert.equal(created.transfer_lookup_key, true);
    assert.equal(created.product, "prod_x");
    assert.equal(created.product_data, undefined);

    // prețul neschimbat: se folosește cel din Stripe, nu se creează altul
    await reset();
    const same = fakeStripe([{ id: "price_old", unit_amount: 4000, product: "prod_x" }]);
    assert.ok((await T.createTicketCheckout({ ...order, priceBani: 4000 }, null, same.stripe)).ok);
    assert.equal(same.calls.prices.length, 0);
    assert.equal(same.calls.sessions[0].line_items?.[0]?.price, "price_old");
    await reset();
  });

  test("„mai sunt X”: mereu, niciodată, doar sub prag", async () => {
    await reset();
    await T.setTicketPlan(plan({ showLeft: "never" }));
    let ev = await T.getEventView(NOW);
    assert.equal(ev.leftVisible, false);
    assert.equal(ev.waves.find((w) => w.status === "current")?.left, 50, "cifra adevărată rămâne pentru plată");
    await T.setTicketPlan(plan({ showLeft: "below", leftBelow: 15 }));
    assert.equal((await T.getEventView(NOW)).leftVisible, false);
    await T.fulfilTickets(input("cs_test_leftAAAAAAAAAA", 10));
    await T.fulfilTickets(input("cs_test_leftBBBBBBBBBB", 10));
    await T.fulfilTickets(input("cs_test_leftCCCCCCCCCC", 10));
    await T.fulfilTickets(input("cs_test_leftDDDDDDDDDD", 5));
    ev = await T.getEventView(NOW);
    assert.equal(ev.waves.find((w) => w.status === "current")?.left, 15);
    assert.equal(ev.leftVisible, true);
    await T.setSalesState({ sales: "closed" });
    assert.equal((await T.getEventView(NOW)).leftVisible, false);
    await reset();
  });

  test("planuri greșite nu se salvează și nu schimbă pagina", async () => {
    await reset();
    const bad = [
      plan({ waves: [{ id: "wave-1", priceBani: 4000, seats: 50 }, { id: "wave-2", priceBani: 5000, seats: null }, { id: "wave-3", priceBani: 6000, seats: null }] }),
      plan({ activeWaveId: "wave-9" }),
      plan({ autoAdvance: "da" }),
      plan({ capacity: 0 }),
      plan({ capacity: 1.5 }),
      plan({ waves: [{ id: "wave-1", priceBani: 5000, seats: 50 }, { id: "wave-2", priceBani: 5000, seats: 70 }, { id: "wave-3", priceBani: 6000, seats: null }] }),
      plan({ waves: [{ id: "wave-1", priceBani: 100, seats: 50 }, { id: "wave-2", priceBani: 5000, seats: 70 }, { id: "wave-3", priceBani: 6000, seats: null }] }),
      plan({ waves: [{ id: "wave-1", priceBani: 4000, seats: -1 }, { id: "wave-2", priceBani: 5000, seats: 70 }, { id: "wave-3", priceBani: 6000, seats: null }] }),
      plan({ waves: [{ id: "wave-1", priceBani: 4000, seats: 50 }, { id: "wave-x", priceBani: 5000, seats: 70 }, { id: "wave-3", priceBani: 6000, seats: null }] }),
      plan({ waves: [{ id: "wave-1", priceBani: 4000, seats: 50 }, { id: "wave-2", priceBani: 5000, seats: null }] }),
      plan({ showLeft: "uneori" }),
      plan({ leftBelow: 0 }),
      "gunoi",
      null,
    ];
    for (const b of bad) {
      const r = await T.setTicketPlan(b);
      assert.ok(!r.ok, JSON.stringify(b));
      assert.ok(r.error.length > 3 && !/invalid|expected/i.test(r.error), r.error);
    }
    assert.deepEqual(await T.getTicketPlan(), T.DEFAULT_PLAN);
    await reset();
  });
});

describe("stoc real: bilete ținute la plată, pauză, salt manual, capacitate", () => {
  const NOW = Date.parse("2026-12-14T12:00:00Z");
  const plan = (o: object = {}) => ({
    waves: [
      { id: "wave-1", priceBani: 4000, seats: 50 },
      { id: "wave-2", priceBani: 5000, seats: 70 },
      { id: "wave-3", priceBani: 6000, seats: null },
    ],
    activeWaveId: "wave-1",
    autoAdvance: true,
    capacity: null,
    showLeft: "always",
    leftBelow: 15,
    ...o,
  });
  const order = (o: object = {}) => ({ eventSlug: T.EVENT_SLUG, waveId: "wave-1", priceBani: 4000, quantity: 3, ...o });
  const holds = async () =>
    (
      await db
        .select({ n: sql<number>`coalesce(sum(${eventTicketHolds.quantity}), 0)::int` })
        .from(eventTicketHolds)
        .where(sql`${eventTicketHolds.expiresAt} > now()`)
    )[0].n;
  const left = async () => (await T.getEventView(NOW)).waves.find((w) => w.status === "current")?.left;

  test("10 plăți deodată pe ultimele 5 bilete: trece una singură, nu se vinde peste stoc", async () => {
    await reset();
    await T.setTicketPlan(plan({ waves: [{ id: "wave-1", priceBani: 4000, seats: 5 }, { id: "wave-2", priceBani: 5000, seats: 70 }, { id: "wave-3", priceBani: 6000, seats: null }], autoAdvance: false }));
    const { stripe } = fakeStripe();
    const rs = await Promise.all(Array.from({ length: 10 }, () => T.createTicketCheckout(order(), null, stripe)));
    assert.equal(rs.filter((r) => r.ok).length, 1);
    assert.ok(rs.filter((r) => !r.ok).every((r) => !r.ok && r.status === 409));
    assert.equal(await holds(), 3);
    assert.equal(await left(), 2);
    await reset();
  });

  test("după plată biletele iau locul celor ținute; un loc expirat se eliberează; Stripe căzut nu ține nimic", async () => {
    await reset();
    const { stripe, calls } = fakeStripe();
    assert.ok((await T.createTicketCheckout(order(), null, stripe)).ok);
    assert.ok((calls.sessions[0].metadata as Record<string, string>).holdId, "sesiunea Stripe știe ce loc ține");
    const sid = `cs_test_${sessionSeq}`;
    assert.equal(await left(), 47);
    await T.fulfilTickets({ ...input(sid, 3) });
    assert.equal(await holds(), 0, "locul ținut s-a șters la emiterea biletelor");
    assert.equal(await left(), 47, "3 vândute, nu 6");

    assert.ok((await T.createTicketCheckout(order({ quantity: 2 }), null, stripe)).ok);
    assert.equal(await left(), 45);
    await db.update(eventTicketHolds).set({ expiresAt: sql`now() - interval '1 minute'` });
    assert.equal(await left(), 47, "plata abandonată eliberează locurile");

    const broken = {
      prices: { list: async () => ({ data: [] }), create: async () => ({ id: "price_x" }) },
      checkout: { sessions: { create: async () => { throw new Error("stripe down"); } } },
    } as unknown as StripeLike;
    await assert.rejects(() => T.createTicketCheckout(order(), null, broken));
    assert.equal(await holds(), 0);
    await reset();
  });

  test("un singur om nu poate ține tot stocul: maximum 20 de bilete în plăți neterminate", async () => {
    await reset();
    const { stripe } = fakeStripe();
    assert.ok((await T.createTicketCheckout(order({ quantity: 10 }), null, stripe, "1.2.3.4")).ok);
    assert.ok((await T.createTicketCheckout(order({ quantity: 10 }), null, stripe, "1.2.3.4")).ok);
    const third = await T.createTicketCheckout(order({ quantity: 1 }), null, stripe, "1.2.3.4");
    assert.ok(!third.ok && third.status === 429);
    assert.ok((await T.createTicketCheckout(order({ quantity: 1 }), null, stripe, "5.6.7.8")).ok, "alt om poate cumpăra");
    await reset();
  });

  test("trecere automată oprită: stocul terminat oprește vânzarea până activează admin-ul wave-ul următor", async () => {
    await reset();
    await T.setTicketPlan(plan({ waves: [{ id: "wave-1", priceBani: 4000, seats: 3 }, { id: "wave-2", priceBani: 5000, seats: 70 }, { id: "wave-3", priceBani: 6000, seats: null }], autoAdvance: false }));
    await T.fulfilTickets(input("cs_test_pauseAAAAAAAA", 3));
    let ev = await T.getEventView(NOW);
    assert.equal(ev.sales, "paused");
    assert.equal(ev.leftVisible, false);
    const { stripe } = fakeStripe();
    const r = await T.createTicketCheckout(order({ quantity: 1 }), null, stripe);
    assert.ok(!r.ok && r.status === 409 && r.error.includes("în curând"));
    // admin suplimentează stocul
    await T.setTicketPlan(plan({ waves: [{ id: "wave-1", priceBani: 4000, seats: 5 }, { id: "wave-2", priceBani: 5000, seats: 70 }, { id: "wave-3", priceBani: 6000, seats: null }], autoAdvance: false }));
    assert.equal(await left(), 2);
    // sau activează wave 2
    await T.setTicketPlan(plan({ activeWaveId: "wave-2", autoAdvance: false }));
    ev = await T.getEventView(NOW);
    assert.equal(ev.sales, "open");
    assert.equal(ev.waves.find((w) => w.status === "current")?.id, "wave-2");
    assert.equal(ev.waves[0].soldOut, false, "wave 1 avea încă bilete: pe pagină scrie Încheiat, nu Vândut");
    const old = await T.createTicketCheckout(order({ quantity: 1 }), null, stripe);
    assert.ok(!old.ok && old.status === 409, "nimeni nu mai cumpără la prețul wave-ului închis");
    assert.ok((await T.createTicketCheckout(order({ waveId: "wave-2", priceBani: 5000, quantity: 1 }), null, stripe)).ok);
    await reset();
  });

  test("capacitatea evenimentului limitează și ultimul wave; setarea veche (fără câmpurile noi) se citește la fel", async () => {
    await reset();
    await T.setTicketPlan(plan({ activeWaveId: "wave-3", capacity: 12 }));
    await T.fulfilTickets(input("cs_test_capAAAAAAAAAA", 10));
    assert.equal(await left(), 2);
    const { stripe } = fakeStripe();
    const over = await T.createTicketCheckout(order({ waveId: "wave-3", priceBani: 6000, quantity: 3 }), null, stripe);
    assert.ok(!over.ok && over.status === 409);
    assert.ok((await T.createTicketCheckout(order({ waveId: "wave-3", priceBani: 6000, quantity: 2 }), null, stripe)).ok);
    assert.equal((await T.getEventView(NOW)).sales, "sold_out");

    await reset();
    await db.insert(appSettings).values({
      key: `event-waves:${T.EVENT_SLUG}`,
      value: { waves: plan().waves, showLeft: "below", leftBelow: 9 },
    });
    const p = await T.getTicketPlan();
    assert.equal(p.showLeft, "below", "setarea salvată înainte nu se pierde");
    assert.equal(p.autoAdvance, true);
    assert.equal(p.capacity, null);
    assert.equal(await left(), 50);
    await reset();
  });
});

describe("invitații", () => {
  const noStripe = async () => {
    throw new Error("invitațiile nu ating Stripe");
  };

  test("preț 0, fără Stripe și fără mail; nu iau din wave, intră în capacitate, la poartă și la giveaway", async () => {
    await reset();
    const before = await T.getEventView();
    const r = await T.createInvite({ name: "  Ioana Pop ", quantity: 3 });
    assert.ok(r.ok);
    assert.match(r.sessionId, /^inv_[A-Za-z0-9_-]{24}$/);

    const look = await T.getOrder(r.sessionId, noStripe);
    assert.equal(look.status, "ready");
    assert.ok(look.status === "ready");
    assert.equal(look.order.tickets.length, 3);
    assert.equal(look.order.buyerName, "Ioana Pop");
    assert.ok(look.order.tickets.every((t) => t.priceBani === 0 && t.waveId === "invitatie" && t.buyerEmail === ""));

    const after = await T.getEventView();
    assert.deepEqual(
      after.waves.map((w) => [w.status, w.left]),
      before.waves.map((w) => [w.status, w.left]),
    );
    const stats = await T.getEventStats();
    assert.equal(stats.sold, 0);
    assert.equal(stats.invites, 3);
    assert.ok(stats.waves.every((w) => w.sold === 0 && w.revenueBani === 0));
    assert.equal(await T.countSold(), 0);
    assert.equal(await T.latestOrder(), null);

    await T.setTicketPlan({ ...T.DEFAULT_PLAN, capacity: 5 });
    assert.equal((await T.getEventView()).waves.find((w) => w.status === "current")?.left, 2);

    const code = look.order.tickets[0].code;
    assert.equal((await T.scanTicket(code, null)).status, "ok");
    assert.equal((await T.scanTicket(code, null)).status, "used");
    assert.equal((await T.getGiveaway()).eligible, 1);
  });

  test("date greșite și linkuri greșite", async () => {
    await reset();
    for (const bad of [{ name: "A", quantity: 1 }, { name: "Ana", quantity: 0 }, { name: "Ana", quantity: 21 }, { name: "Ana" }, "gunoi", null]) {
      assert.equal((await T.createInvite(bad)).ok, false);
    }
    assert.equal((await db.select().from(eventTickets)).length, 0);
    assert.equal((await T.getOrder("inv_x", noStripe)).status, "not_found");
    assert.equal((await T.getOrder(`inv_${"a".repeat(24)}`, noStripe)).status, "not_found");
    assert.equal((await T.getOrder("inv_<script>alert(1)</script>xxxxxxxxxx", noStripe)).status, "not_found");
  });
});

describe("coduri de reducere la merch", () => {
  const code = (c: string, over: object = {}) => ({ code: c, kind: "percent", value: 20, item: "all", active: true, ...over });

  test("procent, lei și pe produs; reducerea schimbată face cupon nou; scos = oprit în Stripe", async () => {
    await reset();
    const { stripe, calls } = fakeStripe();
    const r = await M.saveMerchCodes([code("toate"), code("FES10", { kind: "amount", value: 10, item: "fes" })], stripe);
    assert.ok(r.ok && r.view.every((c) => c.live));
    const [all, fes] = calls.coupons;
    assert.equal(all.percent_off, 20);
    assert.equal(all.applies_to?.products?.length, 4);
    assert.deepEqual([fes.amount_off, fes.currency, fes.percent_off], [1000, "ron", undefined]);
    assert.equal(fes.applies_to?.products?.length, 1);

    // fără schimbări: niciun apel nou
    await M.saveMerchCodes([code("TOATE"), code("FES10", { kind: "amount", value: 10, item: "fes" })], stripe);
    assert.deepEqual([calls.coupons.length, calls.promos.length, calls.promoUpdates.length], [2, 2, 0]);

    // alt produs: codul vechi se oprește, merge unul nou; cel scos din listă se oprește
    const r2 = await M.saveMerchCodes([code("TOATE", { item: "hanorac" })], stripe);
    assert.ok(r2.ok);
    assert.deepEqual(calls.promoUpdates.map(([id, p]) => [id, p.active]).sort(), [["promo_1", false], ["promo_2", false]]);
    assert.equal(calls.coupons.length, 3);
    assert.deepEqual((await M.getMerchCodes()).map((c) => [c.code, c.item, c.live]), [["TOATE", "hanorac", true]]);

    // oprit și repornit: același cod
    await M.saveMerchCodes([code("TOATE", { item: "hanorac", active: false })], stripe);
    await M.saveMerchCodes([code("TOATE", { item: "hanorac" })], stripe);
    assert.equal(calls.promos.length, 3);
    assert.deepEqual(calls.promoUpdates.at(-1), ["promo_3", { active: true }]);
  });

  test("reduceri greșite = 400; Stripe căzut nu dublează codurile", async () => {
    await reset();
    const { stripe, calls } = fakeStripe([], { failPromoAt: 2 });
    for (const bad of [
      code("ABC", { value: 95 }),
      code("ABC", { value: 1.5 }),
      code("ABC", { value: 0 }),
      code("ABC", { kind: "amount", value: 49 }), // fesul costă 50
      code("ABC", { item: "bilet" }),
    ]) {
      const r = await M.saveMerchCodes([bad], stripe);
      assert.ok(!r.ok && r.status === 400);
    }
    assert.ok(MerchCodesSchema.safeParse([code("ABC", { kind: "amount", value: 200, item: "hanorac" })]).success);
    const half = await M.saveMerchCodes([code("UNU"), code("DOI")], stripe);
    assert.ok(!half.ok && half.status === 502);
    assert.ok((await M.saveMerchCodes([code("UNU"), code("DOI")], stripe)).ok);
    assert.deepEqual(calls.promos.map((p) => p.code), ["UNU", "DOI"]);
  });
});

describe("coduri de reducere", () => {
  const order = { eventSlug: T.EVENT_SLUG, waveId: "wave-1", quantity: 1 };
  const code = (c: string, over: object = {}) => ({ code: c, percent: 30, afterSold: 0, active: true, ...over });
  const live = async () => (await T.getPromoCodes()).codes.map((c) => [c.code, c.live]);

  test("pornite din admin, cu prag de bilete plătite; cuponul doar pe biletele; câmpul de cod doar cât merge unul", async () => {
    await reset();
    const { stripe, calls } = fakeStripe();
    const v0 = await T.getPromoCodes();
    assert.deepEqual(
      v0.codes.map((c) => [c.code, c.percent, c.afterSold, c.active, c.live]),
      [
        ["30MUEVE", 30, 0, false, false],
        ["MERRYMUEVE", 30, 0, false, false],
      ],
    );
    await T.createTicketCheckout(order, null, stripe);
    assert.equal(calls.sessions.at(-1)?.allow_promotion_codes, undefined);

    const r1 = await T.savePromoCodes([code(" 30mueve "), code("MERRYMUEVE", { afterSold: 2 })], stripe);
    assert.ok(r1.ok);
    assert.deepEqual(await live(), [
      ["30MUEVE", true],
      ["MERRYMUEVE", false],
    ]);
    assert.equal(calls.coupons.length, 1);
    const c = calls.coupons[0];
    assert.equal(c.id, "mueve-bilete-30MUEVE-30");
    assert.equal(c.percent_off, 30);
    assert.deepEqual(c.applies_to?.products?.sort(), ["prod_wave-1", "prod_wave-2", "prod_wave-3"]);
    assert.deepEqual(calls.promos[0].promotion, { type: "coupon", coupon: "mueve-bilete-30MUEVE-30" });
    assert.equal(calls.promos[0].code, "30MUEVE");
    await T.createTicketCheckout(order, null, stripe);
    assert.equal(calls.sessions.at(-1)?.allow_promotion_codes, true);

    // pragul: invitațiile nu se numără, biletele plătite da
    await T.createInvite({ name: "Ioana", quantity: 5 });
    await T.refreshPromoCodes(stripe);
    assert.deepEqual((await live())[1], ["MERRYMUEVE", false]);
    await T.fulfilTickets(input("cs_test_prag", 2));
    await T.refreshPromoCodes(stripe);
    assert.deepEqual((await live())[1], ["MERRYMUEVE", true]);
    assert.equal(calls.promos.length, 2);

    // fără schimbări: niciun apel la Stripe
    const n = calls.promos.length + calls.promoUpdates.length + calls.coupons.length;
    await T.refreshPromoCodes(stripe);
    await T.savePromoCodes([code("30MUEVE"), code("MERRYMUEVE", { afterSold: 2 })], stripe);
    assert.equal(calls.promos.length + calls.promoUpdates.length + calls.coupons.length, n);

    // oprite din admin: se opresc în Stripe, câmpul de cod dispare
    const off = await T.savePromoCodes([code("30MUEVE", { active: false }), code("MERRYMUEVE", { active: false, afterSold: 2 })], stripe);
    assert.ok(off.ok);
    assert.deepEqual(calls.promoUpdates.slice(-2), [
      ["promo_1", { active: false }],
      ["promo_2", { active: false }],
    ]);
    await T.createTicketCheckout(order, null, stripe);
    assert.equal(calls.sessions.at(-1)?.allow_promotion_codes, undefined);

    // repornit: același cod din Stripe, fără cupon nou
    await T.savePromoCodes([code("30MUEVE"), code("MERRYMUEVE", { active: false })], stripe);
    assert.deepEqual(calls.promoUpdates.at(-1), ["promo_1", { active: true }]);
    assert.equal(calls.promos.length, 2);

    // procent schimbat: codul vechi se oprește, merge unul nou pe cuponul de 20%
    await T.savePromoCodes([code("30MUEVE", { percent: 20 }), code("MERRYMUEVE", { active: false })], stripe);
    assert.deepEqual(calls.promoUpdates.at(-1), ["promo_1", { active: false }]);
    assert.equal(calls.coupons.at(-1)?.id, "mueve-bilete-30MUEVE-20");
    assert.equal(calls.promos.at(-1)?.code, "30MUEVE");

    // scos din listă cât merge: se oprește în Stripe și dispare
    const out = await T.savePromoCodes([code("MERRYMUEVE", { active: false })], stripe);
    assert.ok(out.ok);
    assert.deepEqual(calls.promoUpdates.at(-1), ["promo_3", { active: false }]);
    assert.deepEqual(await live(), [["MERRYMUEVE", false]]);
  });

  test("date greșite nu se salvează; fără Stripe doar codurile oprite; Stripe căzut nu dublează codurile", async () => {
    await reset();
    const { stripe, calls } = fakeStripe([], { failPromoAt: 2 });
    for (const bad of [
      [code("30 MUEVE")],
      [code("AB")],
      [code("ABC", { percent: 95 })],
      [code("ABC", { percent: 0 })],
      [code("ABC", { afterSold: -1 })],
      [code("ABC"), code("abc", { percent: 20 })],
      "gunoi",
    ]) {
      const r = await T.savePromoCodes(bad, stripe);
      assert.ok(!r.ok && r.status === 400);
    }
    assert.equal(calls.coupons.length + calls.promos.length, 0);

    assert.ok((await T.savePromoCodes([code("ABC", { active: false })], null)).ok);
    const noStripe = await T.savePromoCodes([code("ABC")], null);
    assert.ok(!noStripe.ok && noStripe.status === 502);

    const half = await T.savePromoCodes([code("UNU"), code("DOI")], stripe);
    assert.ok(!half.ok && half.status === 502);
    assert.deepEqual(await live(), [
      ["UNU", true],
      ["DOI", false],
    ]);
    const again = await T.savePromoCodes([code("UNU"), code("DOI")], stripe);
    assert.ok(again.ok);
    assert.deepEqual(
      calls.promos.map((p) => p.code),
      ["UNU", "DOI"],
    );
  });

  test("plata cu cod: biletul ține prețul plătit și codul; factura ia suma din Stripe", async () => {
    await reset();
    const s = paidSession("cs_test_cu_cod", {
      amount_total: 7000,
      total_details: { amount_discount: 3000, amount_shipping: 0, amount_tax: 0 },
      discounts: [{ coupon: "mueve-bilete-30MUEVE-30", promotion_code: "promo_1" }],
    } as Partial<Stripe.Checkout.Session>);
    const f = T.fulfilInputFromSession(s);
    assert.equal(f?.priceBani, 3500);
    assert.equal(f?.promoCode, "30MUEVE");
    const plain = T.fulfilInputFromSession(
      paidSession("cs_test_fara_cod", { amount_total: 10000, total_details: { amount_discount: 0 } } as Partial<Stripe.Checkout.Session>),
    );
    assert.equal(plain?.priceBani, 5000);
    assert.equal(plain?.promoCode, null);

    await T.fulfilTickets(f as NonNullable<typeof f>);
    const stats = await T.getEventStats();
    assert.equal(stats.waves.find((w) => w.waveId === "wave-2")?.revenueBani, 7000);
    assert.equal(stats.waves.find((w) => w.waveId === "wave-2")?.sold, 2);
    const rows = await T.listTickets("Mihai");
    assert.ok(rows.length === 2 && rows.every((t) => t.promoCode === "30MUEVE" && t.priceBani === 3500));
  });
});
