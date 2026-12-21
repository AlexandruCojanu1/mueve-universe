import { NextResponse } from "next/server";
import { auth } from "@/auth";
import { createInvite } from "@/server/tickets";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Admin: invitații (bilete gratuite, fără mail). Întoarce comanda, pentru link-ul de trimis. */
export async function POST(req: Request) {
  const session = await auth();
  if ((session?.user as { role?: string } | undefined)?.role !== "admin")
    return NextResponse.json({ error: "Fără acces." }, { status: 403 });
  if (!req.headers.get("content-type")?.includes("application/json"))
    return NextResponse.json({ error: "Cerere greșită." }, { status: 415 });
  const r = await createInvite(await req.json().catch(() => null));
  if (!r.ok) return NextResponse.json({ error: r.error }, { status: 400 });
  return NextResponse.json({ sessionId: r.sessionId });
}
