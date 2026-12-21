import { NextResponse } from "next/server";
import { auth } from "@/auth";
import { stripe } from "@/lib/stripe";
import { savePromoCodes } from "@/server/tickets";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Admin: codurile de reducere la bilete (cod, procent, prag, pornit/oprit), puse și în Stripe. */
export async function POST(req: Request) {
  const session = await auth();
  if ((session?.user as { role?: string } | undefined)?.role !== "admin")
    return NextResponse.json({ error: "Fără acces." }, { status: 403 });
  if (!req.headers.get("content-type")?.includes("application/json"))
    return NextResponse.json({ error: "Cerere greșită." }, { status: 415 });
  const r = await savePromoCodes(await req.json().catch(() => null), stripe);
  if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.status });
  return NextResponse.json(r.view);
}
