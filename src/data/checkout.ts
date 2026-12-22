import type { MerchItemId } from "@/lib/merch";
import { TicketOrderSchema, type TicketOrder } from "@/contract/event";

export type CheckoutResult = { ok: true; url: string } | { ok: false; error: string };

/** Pornește plata pentru bilete: întoarce pagina de plată Stripe. */
export async function startTicketCheckout(order: TicketOrder): Promise<CheckoutResult> {
  return openCheckout("/api/checkout/tickets", TicketOrderSchema.parse(order));
}

/** Pornește plata pentru un produs de merch: întoarce pagina de plată Stripe. */
export async function startMerchCheckout(item: MerchItemId): Promise<CheckoutResult> {
  return openCheckout("/api/checkout/merch", { item });
}

async function openCheckout(path: string, body: unknown): Promise<CheckoutResult> {
  try {
    const res = await fetch(path, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
    const data = (await res.json().catch(() => ({}))) as { url?: string; error?: string };
    if (res.ok && data.url) return { ok: true, url: data.url };
    return { ok: false, error: data.error || "Nu am putut deschide plata. Încearcă din nou." };
  } catch {
    return { ok: false, error: "Nu am putut deschide plata. Verifică internetul și încearcă din nou." };
  }
}
