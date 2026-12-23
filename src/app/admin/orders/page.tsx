import MerchCodesCard from "@/components/admin/MerchCodesCard";
import OrdersBoard from "@/components/admin/OrdersBoard";
import { getMerchCodes } from "@/data/merch-codes";
import "../bilete/bilete.css";

export const dynamic = "force-dynamic";

export default async function AdminOrdersPage() {
  const codes = await getMerchCodes();
  return (
    <>
      <header className="dash-page-head">
        <div className="dash-page-eyebrow">Administrare</div>
        <h1 className="dash-page-title">Comenzi</h1>
        <p className="dash-page-sub">
          Comenzile de merch din Stripe: client, telefon, mărime și statusul predării (fără curier, predare personală).
        </p>
      </header>
      <MerchCodesCard initial={codes} />
      <OrdersBoard />
    </>
  );
}
