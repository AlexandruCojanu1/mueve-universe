import type Stripe from "stripe";

/**
 * MUEVE CLUB TEE — pre-sale tricou. Physical good sold through a dedicated
 * guest checkout (no account / no Pass needed). Buyers are people from the
 * community and tees are handed over in person, so NO shipping address is
 * collected — only full name, phone, email and size (all required) on
 * Stripe's hosted page. The Stripe price is provisioned on demand and keyed
 * by a stable lookup_key so we never create duplicates.
 */
export const MERCH_TEE = {
  lookupKey: "mueve_club_tee_presale",
  productName: "MUEVE CLUB TEE (Pre-Sale)",
  amountBani: 7900, // 79.00 RON, TVA inclus
  currency: "ron",
  sizes: ["S", "M", "L", "XL", "XXL"],
} as const;

export type MerchProduct = {
  lookupKey: string;
  productName: string;
  amountBani: number;
  currency: string;
  sizes: readonly string[];
};

/** Produsele de pe mueve.ro/merch. Mărimea nu apare pe pagină, se alege la plată (fesul e mărime unică). */
export const MERCH_ITEMS = {
  hanorac: { lookupKey: "mueve_hanorac", productName: "Hanorac MUEVE", amountBani: 25000, currency: "ron", sizes: MERCH_TEE.sizes },
  tricou: { lookupKey: "mueve_tricou", productName: "Tricou MUEVE", amountBani: 12000, currency: "ron", sizes: MERCH_TEE.sizes },
  "tricou-sport": { lookupKey: "mueve_tricou_sport", productName: "Tricou sport MUEVE", amountBani: 7000, currency: "ron", sizes: MERCH_TEE.sizes },
  fes: { lookupKey: "mueve_fes", productName: "Fes MUEVE", amountBani: 5000, currency: "ron", sizes: [] },
} as const satisfies Record<string, MerchProduct>;

export type MerchItemId = keyof typeof MERCH_ITEMS;
export const MERCH_ITEM_IDS = Object.keys(MERCH_ITEMS) as [MerchItemId, ...MerchItemId[]];

/**
 * Get-or-create the live Stripe price for a merch product. Idempotent: reuses
 * the price carrying our lookup_key, otherwise creates a product + price once.
 */
export async function getOrCreateMerchPrice(stripe: Stripe, item: MerchProduct = MERCH_TEE): Promise<string> {
  return (await merchPrice(stripe, item)).id;
}

/** Prețul și produsul Stripe din spatele lui (codurile de reducere se leagă de produs). */
export async function merchPrice(
  stripe: Pick<Stripe, "prices">,
  item: MerchProduct,
): Promise<{ id: string; product: string }> {
  const existing = await stripe.prices.list({
    lookup_keys: [item.lookupKey],
    active: true,
    limit: 1,
  });
  const current = existing.data[0];
  // A Stripe price is immutable, so when the amount here changes we mint a new
  // one and move the lookup_key onto it (the old price stays, archived).
  if (current && current.unit_amount === item.amountBani) return { id: current.id, product: current.product as string };

  const price = await stripe.prices.create({
    currency: item.currency,
    unit_amount: item.amountBani,
    lookup_key: item.lookupKey,
    transfer_lookup_key: current ? true : undefined,
    ...(current ? { product: current.product as string } : { product_data: { name: item.productName } }),
    metadata: { merch: item.lookupKey },
  });
  return { id: price.id, product: price.product as string };
}

/** Full-name text field (required — guest checkout collects no address, so
 * without it we'd only have the email to identify the buyer). */
export function merchNameField() {
  return {
    key: "nume",
    label: { type: "custom" as const, custom: "Nume complet" },
    type: "text" as const,
    text: { minimum_length: 3, maximum_length: 60 },
  };
}

/** Size dropdown shown on the Stripe Checkout page (required by default). */
export function merchSizeField(sizes: readonly string[]) {
  return {
    key: "marime",
    label: { type: "custom" as const, custom: "Mărime (pentru toate bucățile din comandă)" },
    type: "dropdown" as const,
    dropdown: {
      options: sizes.map((s) => ({ label: s, value: s.toLowerCase() })),
    },
  };
}

/** Buyer name for a merch session: the required custom field, with fallbacks
 * for sessions created before it existed (they collected a shipping name). */
export function merchBuyerName(session: Stripe.Checkout.Session): string | null {
  const custom = session.custom_fields?.find((f) => f.key === "nume")?.text?.value;
  return (
    custom ||
    session.collected_information?.shipping_details?.name ||
    session.customer_details?.name ||
    null
  );
}
