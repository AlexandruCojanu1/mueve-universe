import { z } from "zod";
import { MERCH_ITEM_IDS, MERCH_ITEMS, type MerchItemId } from "@/lib/merch";

/** Un cod de reducere la merch, scris de om pe pagina de plată Stripe. */
export const MerchCodeSchema = z
  .object({
    code: z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^[A-Z0-9]{3,20}$/, "Codul are 3-20 litere sau cifre, fără spații."),
    /** percent = procente din comandă; amount = lei întregi, scăzuți o dată din totalul comenzii */
    kind: z.enum(["percent", "amount"]),
    value: z.number("Scrie reducerea ca număr întreg.").int("Scrie reducerea ca număr întreg.").min(1, "Reducerea minimă e 1."),
    /** un singur produs sau toate */
    item: z.enum(["all", ...MERCH_ITEM_IDS]),
    active: z.boolean(),
  })
  .superRefine((c, ctx) => {
    if (c.kind === "percent" && c.value > 90)
      ctx.addIssue({ code: "custom", path: ["value"], message: "Reducerea maximă e 90%." });
    // Stripe nu încasează sub 2 lei
    const cheapest = Math.min(...merchCodeItems(c.item).map((id) => MERCH_ITEMS[id].amountBani)) / 100;
    if (c.kind === "amount" && c.value > cheapest - 2)
      ctx.addIssue({
        code: "custom",
        path: ["value"],
        message: `Reducerea maximă aici e ${cheapest - 2} lei (cel mai ieftin produs costă ${cheapest} lei).`,
      });
  });
export type MerchCode = z.infer<typeof MerchCodeSchema>;

export const merchCodeItems = (item: "all" | MerchItemId): readonly MerchItemId[] =>
  item === "all" ? MERCH_ITEM_IDS : [item];

export const MerchCodesSchema = z
  .array(MerchCodeSchema)
  .max(20, "Maximum 20 de coduri.")
  .refine((a) => new Set(a.map((c) => c.code)).size === a.length, "Același cod apare de două ori.");

/** Codul cum îl vede admin-ul: merge acum pe pagina de plată sau nu. */
export const MerchCodesViewSchema = z.array(MerchCodeSchema.and(z.object({ live: z.boolean() })));
export type MerchCodesView = z.infer<typeof MerchCodesViewSchema>;
