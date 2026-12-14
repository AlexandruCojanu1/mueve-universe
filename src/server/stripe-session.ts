import type Stripe from "stripe";
import { requireStripe, stripeEnabled } from "@/lib/stripe";

/** Sesiunea Stripe după id, sau null (fără Stripe configurat, id greșit, eroare). */
export async function retrieveCheckoutSession(id: string): Promise<Stripe.Checkout.Session | null> {
  if (!stripeEnabled) return null;
  try {
    return await requireStripe().checkout.sessions.retrieve(id);
  } catch {
    return null;
  }
}
