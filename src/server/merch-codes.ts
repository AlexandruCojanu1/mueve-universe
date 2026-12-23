import type Stripe from "stripe";
import { eq, sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { appSettings } from "@/db/schema";
import {
  MerchCodeSchema,
  MerchCodesSchema,
  merchCodeItems,
  type MerchCode,
  type MerchCodesView,
} from "@/contract/merch-codes";
import { MERCH_ITEMS, merchPrice } from "@/lib/merch";

const KEY = "merch-codes";

type StripeLike = Pick<Stripe, "prices" | "coupons" | "promotionCodes">;

const StoredSchema = MerchCodeSchema.and(
  z.object({
    /** promotion code-ul din Stripe și cuponul din spatele lui; null până la prima pornire */
    promoId: z.string().nullable(),
    couponId: z.string().nullable(),
    live: z.boolean(),
  }),
);
type Stored = z.infer<typeof StoredSchema>;

async function readCodes(q: Pick<typeof db, "select"> = db): Promise<Stored[]> {
  const [row] = await q.select({ value: appSettings.value }).from(appSettings).where(eq(appSettings.key, KEY)).limit(1);
  // o setare stricată nu se înlocuiește pe tăcute: am pierde legătura cu codurile din Stripe
  return row ? z.object({ codes: z.array(StoredSchema) }).parse(row.value).codes : [];
}

const viewOf = (codes: Stored[]): MerchCodesView =>
  codes.map(({ code, kind, value, item, active, live }) => ({ code, kind, value, item, active, live }));

export async function getMerchCodes(): Promise<MerchCodesView> {
  return viewOf(await readCodes());
}

/** Cuponul Stripe nu se poate schimba: id-ul ține tot ce îl definește, deci o reducere nouă = cupon nou. */
const couponIdOf = (c: MerchCode) =>
  `mueve-merch-${c.code}-${c.value}${c.kind === "percent" ? "p" : "lei"}-${merchCodeItems(c.item).join("_")}`;

async function ensureCoupon(stripe: StripeLike, c: MerchCode): Promise<string> {
  const id = couponIdOf(c);
  try {
    const got = await stripe.coupons.retrieve(id);
    if (!(got as { deleted?: boolean }).deleted) return id;
  } catch (err) {
    if ((err as { code?: string })?.code !== "resource_missing") throw err;
  }
  const products: string[] = [];
  for (const item of merchCodeItems(c.item)) products.push((await merchPrice(stripe, MERCH_ITEMS[item])).product);
  await stripe.coupons.create({
    id,
    ...(c.kind === "percent" ? { percent_off: c.value } : { amount_off: c.value * 100, currency: "ron" }),
    duration: "once",
    // doar merch: același cod nu merge la bilete sau la abonamente
    applies_to: { products },
    name: `Merch ${c.code}`,
    metadata: { kind: "merch", code: c.code },
  });
  return id;
}

export type SaveMerchCodesOutcome = { ok: true; view: MerchCodesView } | { ok: false; status: number; error: string };

/**
 * Aduce Stripe la lista din admin. Salvările trec una câte una (blocare în baza de date), iar ce s-a făcut
 * în Stripe înainte de o eroare se păstrează, ca la următoarea încercare să nu dubleze codurile.
 */
export async function saveMerchCodes(input: unknown, stripe: StripeLike | null): Promise<SaveMerchCodesOutcome> {
  const parsed = MerchCodesSchema.safeParse(input);
  if (!parsed.success) return { ok: false, status: 400, error: parsed.error.issues[0]?.message ?? "Date greșite." };
  const next = parsed.data;
  return db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${KEY}))`);
    const stored = await readCodes(tx);
    const old = new Map(stored.map((c) => [c.code, c]));
    const list: Stored[] = next.map((c) => {
      const o = old.get(c.code);
      return { ...c, promoId: o?.promoId ?? null, couponId: o?.couponId ?? null, live: o?.live ?? false };
    });
    // codurile scoase se opresc întâi în Stripe; până reușește oprirea, rămân în listă, oprite
    const dropped = stored
      .filter((c) => c.live && !next.some((x) => x.code === c.code))
      .map((c) => ({ ...c, active: false }));

    let error: string | null = null;
    try {
      for (const c of [...dropped, ...list]) {
        const fresh = c.couponId !== couponIdOf(c);
        if (c.active === c.live && !(c.active && fresh)) continue;
        if (!stripe) throw new Error("plățile nu sunt configurate.");
        if (c.promoId && c.live) {
          await stripe.promotionCodes.update(c.promoId, { active: false });
          c.live = false;
        }
        if (!c.active) continue;
        if (c.promoId && !fresh) {
          await stripe.promotionCodes.update(c.promoId, { active: true });
        } else {
          const coupon = await ensureCoupon(stripe, c);
          const p = await stripe.promotionCodes
            .create({ promotion: { type: "coupon", coupon }, code: c.code, metadata: { kind: "merch" } })
            .catch((err: unknown) => {
              if (err instanceof Error && err.message.includes("already exists"))
                throw new Error(`codul ${c.code} e deja folosit în altă parte (de exemplu la bilete). Alege alt nume.`);
              throw err;
            });
          Object.assign(c, { promoId: p.id, couponId: coupon });
        }
        c.live = true;
      }
    } catch (err) {
      error = err instanceof Error ? err.message : "nu a răspuns.";
    }
    const codes = [...list, ...dropped.filter((c) => c.live)];
    await tx
      .insert(appSettings)
      .values({ key: KEY, value: { codes } })
      .onConflictDoUpdate({ target: appSettings.key, set: { value: { codes }, updatedAt: new Date() } });
    if (error) return { ok: false, status: 502, error: `Stripe: ${error}` };
    return { ok: true, view: viewOf(codes) };
  });
}
