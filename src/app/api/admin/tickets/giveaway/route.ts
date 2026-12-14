import { NextResponse } from "next/server";
import { auth } from "@/auth";
import { drawWinner } from "@/server/tickets";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Admin: extrage un câștigător dintre biletele scanate la poartă. */
export async function POST(req: Request) {
  const session = await auth();
  if ((session?.user as { role?: string } | undefined)?.role !== "admin")
    return NextResponse.json({ error: "Fără acces." }, { status: 403 });
  if (!req.headers.get("content-type")?.includes("application/json"))
    return NextResponse.json({ error: "Cerere greșită." }, { status: 415 });
  return NextResponse.json(await drawWinner());
}
