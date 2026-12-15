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
const { eventTickets, appSettings } = await import("@/db/schema");
const { wavesForSold } = await import("@/contract/event");
const { WAVE_PLAN } = await import("@/server/craciun-event");
const T = await import("@/server/tickets");
const { sql } = await import("drizzle-orm");

async function reset() {
  await db.delete(eventTickets);
  await db.delete(appSettings).where(sql`${appSettings.key} like 'event-sales:%' or ${appSettings.key} like 'event-waves:%'`);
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

/** Stripe fals: ține minte ce s-a cerut, nu iese pe internet. */
function fakeStripe(existing: object[] = []) {
  const calls: { prices: unknown[]; sessions: Stripe.Checkout.SessionCreateParams[] } = { prices: [], sessions: [] };
  const stripe = {
    prices: {
      list: async () => ({ data: existing }),
      create: async (p: unknown) => {
        calls.prices.push(p);
        return { id: "price_test" };
      },
    },
    checkout: {
      sessions: {
        create: async (p: Stripe.Checkout.SessionCreateParams) => {
          calls.sessions.push(p);
          return { id: "cs_test_x", url: "https://checkout.stripe.com/c/pay/cs_test_x" };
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
  test("50 la 40 lei, 70 la 50 lei, restul la 60 lei", () => {
    const cur = (sold: number) => {
      const w = wavesForSold(WAVE_PLAN, sold).find((x) => x.status === "current");
      return `${w?.id}:${w?.priceBani}:${w?.left}`;
    };
    assert.equal(cur(0), "wave-1:4000:50");
    assert.equal(cur(49), "wave-1:4000:1");
    assert.equal(cur(50), "wave-2:5000:70");
    assert.equal(cur(119), "wave-2:5000:1");
    assert.equal(cur(120), "wave-3:6000:null");
    assert.equal(cur(5000), "wave-3:6000:null");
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

  test("locuri mai puține la wave 1: trece pe wave 2, cu prețul nou până în Stripe", async () => {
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
    assert.equal(`${cur?.id}:${cur?.priceBani}:${cur?.left}`, "wave-2:5500:3");
    assert.equal(ev.waves[0].status, "past");
    const stats = await T.getEventStats();
    assert.deepEqual(
      stats.waves.map((w) => w.seats),
      [8, 5, null],
    );

    const { stripe, calls } = fakeStripe();
    const order = (o: object) => ({ eventSlug: T.EVENT_SLUG, waveId: "wave-2", quantity: 2, ...o });
    const old = await T.createTicketCheckout(order({ priceBani: 5000 }), null, stripe);
    assert.ok(!old.ok && old.status === 409, "prețul văzut înainte de schimbare e refuzat");
    const tooMany = await T.createTicketCheckout(order({ quantity: 4 }), null, stripe);
    assert.ok(!tooMany.ok && tooMany.status === 409 && tooMany.error.includes("3 bilete"));
    assert.equal(calls.sessions.length, 0);
    const ok = await T.createTicketCheckout(order({ priceBani: 5500, quantity: 3 }), null, stripe);
    assert.ok(ok.ok);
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
      plan({ waves: [{ id: "wave-1", priceBani: 4000, seats: 50 }, { id: "wave-2", priceBani: 5000, seats: 70 }, { id: "wave-3", priceBani: 6000, seats: 10 }] }),
      plan({ waves: [{ id: "wave-1", priceBani: 5000, seats: 50 }, { id: "wave-2", priceBani: 5000, seats: 70 }, { id: "wave-3", priceBani: 6000, seats: null }] }),
      plan({ waves: [{ id: "wave-1", priceBani: 100, seats: 50 }, { id: "wave-2", priceBani: 5000, seats: 70 }, { id: "wave-3", priceBani: 6000, seats: null }] }),
      plan({ waves: [{ id: "wave-1", priceBani: 4000, seats: 0 }, { id: "wave-2", priceBani: 5000, seats: 70 }, { id: "wave-3", priceBani: 6000, seats: null }] }),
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
