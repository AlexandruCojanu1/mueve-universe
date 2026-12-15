-- Bilete ținute cât omul plătește (anti-supravânzare). Idempotent: se poate rula de mai multe ori.
CREATE TABLE IF NOT EXISTS "event_ticket_holds" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "event_slug" text NOT NULL,
  "wave_id" text NOT NULL,
  "quantity" integer NOT NULL,
  "client_key" text,
  "stripe_session_id" text,
  "expires_at" timestamp NOT NULL,
  "created_at" timestamp DEFAULT now() NOT NULL,
  CONSTRAINT "event_ticket_holds_stripe_session_id_unique" UNIQUE ("stripe_session_id"),
  CONSTRAINT "event_ticket_holds_quantity_ck" CHECK ("quantity" BETWEEN 1 AND 20)
);
CREATE INDEX IF NOT EXISTS "event_ticket_holds_event_exp_idx" ON "event_ticket_holds" ("event_slug", "expires_at");
