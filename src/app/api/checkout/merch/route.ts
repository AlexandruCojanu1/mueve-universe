import { NextResponse } from "next/server";
import { z } from "zod";
import { requireStripe, stripeEnabled } from "@/lib/stripe";
import { rateLimitAsync, clientKey } from "@/lib/rate-limit";
import {
  getOrCreateMerchPrice,
  merchNameField,
  merchSizeField,
  MERCH_ITEM_IDS,
  MERCH_ITEMS,
  MERCH_TEE,
  type MerchProduct,
} from "@/lib/merch";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// fără item = tricoul din pre-sale (butonul vechi din secțiunea de prețuri)
const BodySchema = z.object({ item: z.enum(MERCH_ITEM_IDS).optional() });

/**
 * Guest checkout for merch. Unlike /api/checkout (classes/Pass),
 * this needs NO login and NO active Pass — merch is a plain physical good.
 * Products are handed over in person (community pre-sale, no courier), so no
 * shipping address: Stripe's hosted page collects email, full name, phone and
 * size, all mandatory; fulfilment data lives on the Stripe session.
 */
export async function POST(req: Request) {
  const rl = await rateLimitAsync(clientKey(req, "checkout-merch"), 10, 60_000);
  if (!rl.ok) {
    return NextResponse.json(
      { error: "Prea multe încercări. Reîncearcă în puțin timp." },
      { status: 429, headers: { "Retry-After": String(Math.ceil(rl.retryAfter / 1000)) } },
    );
  }

  const parsed = BodySchema.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) {
    return NextResponse.json({ error: "Produsul nu există." }, { status: 400 });
  }
  const id = parsed.data.item;
  const item: MerchProduct = id ? MERCH_ITEMS[id] : MERCH_TEE;

  if (!stripeEnabled) {
    return NextResponse.json(
      { error: "Plățile nu sunt configurate momentan." },
      { status: 503 },
    );
  }

  const stripe = requireStripe();
  const priceId = await getOrCreateMerchPrice(stripe, item);
  const origin = req.headers.get("origin") ?? new URL(req.url).origin;

  const baseParams = {
    mode: "payment",
    adaptive_pricing: { enabled: false }, // doar lei; altfel Stripe propune dolari, cu comision de conversie
    line_items: [
      {
        price: priceId,
        quantity: 1,
        adjustable_quantity: { enabled: true, minimum: 1, maximum: 10 },
      },
    ],
    customer_creation: "always",
    phone_number_collection: { enabled: true },
    custom_fields: item.sizes.length ? [merchNameField(), merchSizeField(item.sizes)] : [merchNameField()],
    allow_promotion_codes: true,
    billing_address_collection: "auto",
    success_url: id ? `${origin}/merch?plata=ok` : `${origin}/?merch=success`,
    cancel_url: id ? `${origin}/merch?plata=anulat` : `${origin}/#pricing`,
    metadata: { kind: "merch", planName: item.productName },
  } satisfies Parameters<typeof stripe.checkout.sessions.create>[0];

  // Ask for Terms acceptance when the ToS URL is set in the Dashboard; fall
  // back to a plain session so payments never break if it isn't.
  let checkout;
  try {
    checkout = await stripe.checkout.sessions.create({
      ...baseParams,
      consent_collection: { terms_of_service: "required" },
      custom_text: {
        terms_of_service_acceptance: {
          message: `Sunt de acord cu [Termenii și condițiile](${origin}/terms) MUEVE UNIVERSE.`,
        },
      },
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "";
    if (!msg.includes("terms of service")) throw err;
    checkout = await stripe.checkout.sessions.create(baseParams);
  }

  return NextResponse.json({ url: checkout.url });
}
