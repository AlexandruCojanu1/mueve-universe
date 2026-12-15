import { NextResponse } from "next/server";
import { requireStripe, stripeEnabled } from "@/lib/stripe";
import { rateLimitAsync, clientKey } from "@/lib/rate-limit";
import { captureError } from "@/lib/observability";
import { createTicketCheckout } from "@/server/tickets";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Plata pentru bilete, fără cont. Prețul vine de pe server (wave-ul curent), nu din cerere. */
export async function POST(req: Request) {
  const rl = await rateLimitAsync(clientKey(req, "checkout-tickets"), 10, 60_000);
  if (!rl.ok) {
    return NextResponse.json(
      { error: "Prea multe încercări. Reîncearcă în puțin timp." },
      { status: 429, headers: { "Retry-After": String(Math.ceil(rl.retryAfter / 1000)) } },
    );
  }
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Comanda nu e validă." }, { status: 400 });
  }
  try {
    const res = await createTicketCheckout(
      body,
      req.headers.get("origin"),
      stripeEnabled ? requireStripe() : null,
      clientKey(req, "tickets-hold"),
    );
    if (!res.ok) return NextResponse.json({ error: res.error }, { status: res.status });
    return NextResponse.json({ url: res.url });
  } catch (err) {
    captureError(err, { scope: "checkout-tickets" });
    return NextResponse.json({ error: "Nu am putut deschide plata. Încearcă din nou." }, { status: 500 });
  }
}
