"use client";
import { useRouter } from "next/navigation";
import { useEffect } from "react";

/** Reîncarcă pagina (datele de pe server) la câteva secunde, cât plata se confirmă. */
export default function AutoRefresh({ seconds }: { seconds: number }) {
  const router = useRouter();
  useEffect(() => {
    const id = setInterval(() => router.refresh(), seconds * 1000);
    return () => clearInterval(id);
  }, [router, seconds]);
  return null;
}
