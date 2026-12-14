import { NextResponse } from "next/server";
import { auth } from "@/auth";
import { EventStateSchema } from "@/contract/event";
import { setSalesState } from "@/server/tickets";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Admin: deschide sau închide vânzarea biletelor. */
export async function POST(req: Request) {
  const session = await auth();
  if ((session?.user as { role?: string } | undefined)?.role !== "admin")
    return NextResponse.json({ error: "Fără acces." }, { status: 403 });
  if (!req.headers.get("content-type")?.includes("application/json"))
    return NextResponse.json({ error: "Cerere greșită." }, { status: 415 });
  const parsed = EventStateSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Cerere greșită." }, { status: 400 });
  return NextResponse.json(await setSalesState(parsed.data));
}
