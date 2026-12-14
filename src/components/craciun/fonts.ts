import { Pacifico, Poppins } from "next/font/google";

export const xmPoppins = Poppins({
  variable: "--xm-sans",
  subsets: ["latin", "latin-ext"],
  weight: ["400", "500", "600", "700", "800", "900"],
  display: "swap",
});

export const xmPacifico = Pacifico({
  variable: "--xm-script",
  subsets: ["latin", "latin-ext"],
  weight: "400",
  display: "swap",
});

export const xmFontVars = `${xmPoppins.variable} ${xmPacifico.variable}`;
