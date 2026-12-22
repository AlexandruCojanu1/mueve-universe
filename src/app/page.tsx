import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { db } from "@/db";
import { sections, appSettings } from "@/db/schema";
import { asc, eq } from "drizzle-orm";
import SiteShell from "@/components/site/SiteShell";
import ComingSoon from "@/components/site/ComingSoon";
import InLucru from "@/components/site/InLucru";
import { LAUNCH_AT } from "@/lib/launch-window";
import { auth } from "@/auth";
import CraciunLanding from "@/components/craciun/CraciunLanding";
import { getTicketEvent } from "@/data/event";

export const dynamic = "force-dynamic";
export const revalidate = 0;

// Site public în mentenanță: landing-ul arată doar „ÎN LUCRU”.
// Pune false ca să revină site-ul normal.
const MAINTENANCE = true;

// Decembrie 2026: mueve.ro arată pagina petrecerii de Crăciun, pentru toată lumea
// (și pentru cei logați). Pune false după petrecere ca să revină „ÎN LUCRU”.
const PARTY = true;

export const metadata: Metadata = PARTY
  ? {
      title: "Petrecere de Crăciun la patinoar · 23 decembrie",
      description:
        "Miercuri, 23 decembrie, start 18:00, la Patinoar VIVO Constanța: DJ desk, candy bar, 50% reducere la patinoar, cadou Catena și giveaway. Bilete online.",
      alternates: { canonical: "/" },
      openGraph: {
        url: "/",
        title: "Petrecere de Crăciun la patinoar",
        description: "23 decembrie, start 18:00, Patinoar VIVO Constanța. DJ desk, candy bar, cadouri și giveaway.",
        images: [{ url: "/mueve-logo.png", width: 1200, height: 630, alt: "MUEVE UNIVERSE" }],
      },
    }
  : {};

export default async function Home({ searchParams }: { searchParams: Promise<{ plata?: string; merch?: string }> }) {
  if (PARTY) {
    const { plata, merch } = await searchParams;
    return <CraciunLanding ev={await getTicketEvent()} plata={plata} merchPaid={merch === "success"} />;
  }

  // Authenticated members shouldn't land on the marketing page — bounce
  // them to their dashboard based on role.
  const session = await auth();
  if (session?.user) {
    const role = (session.user as { role?: string }).role;
    if (role === "admin") redirect("/admin");
    if (role === "partner") redirect("/partner");
    if (role === "coach") redirect("/coach");
    redirect("/dashboard");
  }

  if (MAINTENANCE) return <InLucru />;

  // Pre-launch: hide the whole marketing site behind the full-screen countdown.
  // Decided server-side so no site content is sent before the reveal moment.
  // eslint-disable-next-line react-hooks/purity -- pagina e force-dynamic, ora serverului la cerere
  if (Date.now() < LAUNCH_AT) {
    return <ComingSoon />;
  }

  const rows = await db.select().from(sections).orderBy(asc(sections.order));
  const [launchRow] = await db
    .select({ value: appSettings.value })
    .from(appSettings)
    .where(eq(appSettings.key, "launch"))
    .limit(1);
  const launch = (launchRow?.value as {
    state: "pre" | "countdown" | "live";
    startAt?: string;
    gate?: boolean;
    winners?: {
      winner: { name: string | null; gender: "f" | "m" } | null;
      shownAt?: string;
    } | null;
  }) ?? { state: "live" as const };
  // Content version: lets open clients soft-refresh when admin edits content.
  const v = rows.reduce((m, r) => Math.max(m, r.updatedAt?.getTime() ?? 0), 0);
  return <SiteShell sections={rows} launch={{ ...launch, v }} />;
}
