-- Bilete la evenimente (petrecerea de Crăciun). Idempotent: rulează la fel pe prod și pe o bază goală.
-- Primele 5 instrucțiuni aduc pe o bază nouă ce există deja pe prod dar lipsea din migrări (no-op pe prod).
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "wallet_added_at" timestamp;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "gender" text;--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "app_settings" (
	"key" text PRIMARY KEY NOT NULL,
	"value" jsonb NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "raffle_entries" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"email" text NOT NULL,
	"gender" text NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "raffle_entries_email_unique" UNIQUE("email")
);--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "oblio_invoices" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"stripe_ref" text NOT NULL,
	"series" text,
	"number" text,
	"link" text,
	"created_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "oblio_invoices_stripe_ref_unique" UNIQUE("stripe_ref")
);--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "event_tickets" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"event_slug" text NOT NULL,
	"stripe_session_id" text NOT NULL,
	"seq" integer NOT NULL,
	"of_count" integer NOT NULL,
	"wave_id" text NOT NULL,
	"price_bani" integer NOT NULL,
	"buyer_name" text NOT NULL,
	"buyer_email" text NOT NULL,
	"buyer_phone" text,
	"token" text NOT NULL,
	"code" text NOT NULL,
	"used_at" timestamp,
	"used_by" uuid,
	"emailed_at" timestamp,
	"created_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "event_tickets_token_unique" UNIQUE("token"),
	CONSTRAINT "event_tickets_code_unique" UNIQUE("code"),
	CONSTRAINT "event_tickets_seq_check" CHECK ("seq" >= 1 AND "seq" <= "of_count"),
	CONSTRAINT "event_tickets_price_check" CHECK ("price_bani" > 0)
);--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "event_tickets_session_seq_uq" ON "event_tickets" USING btree ("stripe_session_id","seq");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "event_tickets_event_idx" ON "event_tickets" USING btree ("event_slug");
