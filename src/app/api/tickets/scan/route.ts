import { NextResponse } from "next/server";
import { auth } from "@/auth";
import { ScanRequestSchema } from "@/contract/event";
import { scanTicket } from "@/server/tickets";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Scanarea la poartă. Doar adminii; middleware-ul nu acoperă ruta, deci verificăm aici. */
export async function POST(req: Request) {
  const session = await auth();
  const user = session?.user as { id?: string; role?: string } | undefined;
  if (!user || user.role !== "admin") return NextResponse.json({ error: "Fără acces." }, { status: 403 });
  if (!req.headers.get("content-type")?.includes("application/json"))
    return NextResponse.json({ error: "Cerere greșită." }, { status: 415 });
  const parsed = ScanRequestSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Cerere greșită." }, { status: 400 });
  return NextResponse.json(await scanTicket(parsed.data.raw, user.id ?? null));
}
