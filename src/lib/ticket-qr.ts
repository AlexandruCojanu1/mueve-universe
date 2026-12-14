import QRCode from "qrcode";

/** Adresa publică a unui bilet; asta e scrisă în QR (poarta scoate tokenul din ea). */
export const SITE_URL = "https://mueve.ro";
export const ticketUrl = (slug: string, token: string) => `${SITE_URL}/${slug}/bilet/${token}`;

/** QR ca SVG (pentru pagini). */
export function qrSvg(text: string): Promise<string> {
  return QRCode.toString(text, { type: "svg", margin: 1, errorCorrectionLevel: "M", color: { dark: "#1b0b0b", light: "#ffffff" } });
}

/** QR ca PNG (pentru atașamentele din email; Gmail nu afișează imagini data:). */
export function qrPng(text: string): Promise<Buffer> {
  return QRCode.toBuffer(text, { type: "png", margin: 1, width: 480, errorCorrectionLevel: "M" });
}
