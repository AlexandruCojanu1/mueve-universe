import type { MerchCodesView } from "@/contract/merch-codes";
import { getMerchCodes as codes } from "@/server/merch-codes";

export async function getMerchCodes(): Promise<MerchCodesView> {
  return codes();
}
