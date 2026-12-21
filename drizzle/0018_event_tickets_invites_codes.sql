-- Invitații din admin (bilete cu preț 0, fără plată) și codul de reducere folosit la plată. Idempotent.
ALTER TABLE "event_tickets" DROP CONSTRAINT IF EXISTS "event_tickets_price_check";--> statement-breakpoint
ALTER TABLE "event_tickets" ADD CONSTRAINT "event_tickets_price_check" CHECK ("price_bani" >= 0);--> statement-breakpoint
ALTER TABLE "event_tickets" ADD COLUMN IF NOT EXISTS "promo_code" text;
