import { NextResponse } from "next/server";
import { auth } from "@/auth";
import { resendTicketsEmail } from "@/server/ticket-mail";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Admin: trimite din nou mailul cu biletele unei comenzi. */
export async function POST(req: Request) {
  const session = await auth();
  if ((session?.user as { role?: string } | undefined)?.role !== "admin")
    return NextResponse.json({ error: "Fără acces." }, { status: 403 });
  if (!req.headers.get("content-type")?.includes("application/json"))
    return NextResponse.json({ error: "Cerere greșită." }, { status: 415 });
  const body = (await req.json().catch(() => null)) as { sessionId?: unknown } | null;
  const sessionId = typeof body?.sessionId === "string" ? body.sessionId : "";
  if (!/^cs_(live|test)_[A-Za-z0-9]{10,200}$/.test(sessionId))
    return NextResponse.json({ error: "Comandă greșită." }, { status: 400 });
  const status = await resendTicketsEmail(sessionId);
  return NextResponse.json({ status }, { status: status === "sent" ? 200 : status === "not_found" ? 404 : 503 });
}
