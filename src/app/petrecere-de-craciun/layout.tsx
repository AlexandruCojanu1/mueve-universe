import { xmFontVars } from "@/components/craciun/fonts";
import "./craciun.css";

/** Paginile de după plată (bilete, bilet, poarta). Pagina petrecerii e pe mueve.ro (/). */
export default function CraciunLayout({ children }: { children: React.ReactNode }) {
  return <div className={xmFontVars}>{children}</div>;
}
