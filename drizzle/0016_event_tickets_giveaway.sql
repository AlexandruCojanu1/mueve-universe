-- Giveaway la petrecere: biletul extras din admin. Idempotent.
ALTER TABLE "event_tickets" ADD COLUMN IF NOT EXISTS "won_at" timestamp;
