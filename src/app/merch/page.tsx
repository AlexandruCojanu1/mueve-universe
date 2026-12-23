import type { Metadata } from "next";
import Link from "next/link";
import MerchList from "@/components/craciun/MerchList";
import PayNotice from "@/components/craciun/PayNotice";
import { xmFontVars } from "@/components/craciun/fonts";
import "@/app/petrecere-de-craciun/craciun.css";

export const metadata: Metadata = {
  title: "Merch",
  description: "Hanorac, tricou, tricou sport și fes MUEVE. Plătești online, cu cardul.",
  alternates: { canonical: "/merch" },
};

export default async function MerchPage({ searchParams }: { searchParams: Promise<{ plata?: string }> }) {
  const { plata } = await searchParams;
  return (
    <main className={`xm ${xmFontVars}`}>
      {plata === "ok" || plata === "anulat" ? <PayNotice merchPaid={plata === "ok"} /> : null}
      <section className="xm-sec xm-light xm-merch">
        <div className="xm-wrap">
          <h1 className="xm-h2">Merch</h1>
          <MerchList />
          <p className="xm-merch-legal">
            <Link href="/">Înapoi la mueve.ro</Link>
          </p>
        </div>
      </section>
    </main>
  );
}
