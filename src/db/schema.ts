import {
  pgTable,
  pgEnum,
  uuid,
  text,
  integer,
  boolean,
  jsonb,
  timestamp,
  primaryKey,
  index,
  uniqueIndex,
} from "drizzle-orm/pg-core";

// ── Content ──
export const theme = pgTable("theme", {
  id: text("id").primaryKey().default("default"),
  colors: jsonb("colors").$type<Record<string, string>>().notNull(),
  fonts: jsonb("fonts").$type<{ heading: string; body: string }>().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

export const sections = pgTable("sections", {
  id: uuid("id").primaryKey().defaultRandom(),
  type: text("type").notNull(),
  order: integer("order").notNull(),
  visible: boolean("visible").notNull().default(true),
  data: jsonb("data").$type<Record<string, unknown>>().notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

// ── Auth + users ──
export const userRole = pgEnum("user_role", ["user", "coach", "admin", "partner"]);

export const users = pgTable(
  "users",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    email: text("email").notNull().unique(),
    emailVerified: timestamp("email_verified", { mode: "date" }),
    name: text("name"),
    image: text("image"),
    passwordHash: text("password_hash"),
    role: userRole("role").notNull().default("user"),
    stripeCustomerId: text("stripe_customer_id"),
    qrToken: text("qr_token").unique(),
    lastScanAt: timestamp("last_scan_at"),
    deviceId: text("device_id"),
    deviceBoundAt: timestamp("device_bound_at"),
    walletAddedAt: timestamp("wallet_added_at"),
    gender: text("gender"), // "feminin" | "masculin" | null (prefer să nu spună)
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (t) => [index("users_stripe_customer_id_idx").on(t.stripeCustomerId)],
);

export const accounts = pgTable(
  "accounts",
  {
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    type: text("type").notNull(),
    provider: text("provider").notNull(),
    providerAccountId: text("provider_account_id").notNull(),
    refresh_token: text("refresh_token"),
    access_token: text("access_token"),
    expires_at: integer("expires_at"),
    token_type: text("token_type"),
    scope: text("scope"),
    id_token: text("id_token"),
    session_state: text("session_state"),
  },
  (a) => [primaryKey({ columns: [a.provider, a.providerAccountId] })],
);

/**
 * Permanently-blocked device fingerprints. When a user switches devices,
 * the old device cookie is moved here and never accepted again — even if
 * the user logs in correctly. Prevents account sharing.
 */
export const blockedDevices = pgTable("blocked_devices", {
  id: uuid("id").primaryKey().defaultRandom(),
  userId: uuid("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  deviceId: text("device_id").notNull(),
  ipAddress: text("ip_address"),
  userAgent: text("user_agent"),
  blockedAt: timestamp("blocked_at").notNull().defaultNow(),
});

export const sessions = pgTable("sessions", {
  sessionToken: text("session_token").primaryKey(),
  userId: uuid("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  expires: timestamp("expires", { mode: "date" }).notNull(),
});

export const verificationTokens = pgTable(
  "verification_tokens",
  {
    identifier: text("identifier").notNull(),
    token: text("token").notNull(),
    expires: timestamp("expires", { mode: "date" }).notNull(),
  },
  (v) => [primaryKey({ columns: [v.identifier, v.token] })],
);

// ── Stripe ──
export const subscriptionStatus = pgEnum("subscription_status", [
  "active",
  "trialing",
  "past_due",
  "canceled",
  "unpaid",
  "incomplete",
  "incomplete_expired",
  "paused",
]);

export const subscriptions = pgTable(
  "subscriptions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    stripeSubscriptionId: text("stripe_subscription_id").unique(),
    stripePriceId: text("stripe_price_id"),
    stripeProductId: text("stripe_product_id"),
    planId: text("plan_id"),
    planName: text("plan_name"),
    status: subscriptionStatus("status").notNull(),
    currentPeriodStart: timestamp("current_period_start", { mode: "date" }),
    currentPeriodEnd: timestamp("current_period_end", { mode: "date" }),
    cancelAtPeriodEnd: boolean("cancel_at_period_end").notNull().default(false),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  (t) => [index("subscriptions_user_status_idx").on(t.userId, t.status)],
);

// ── Attendance ──
export const attendanceMethod = pgEnum("attendance_method", ["qr", "manual"]);

export const attendances = pgTable(
  "attendances",
  {
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    slotId: text("slot_id").notNull(),
    slotDate: text("slot_date").notNull(),
    method: attendanceMethod("method").notNull().default("qr"),
    validatedAt: timestamp("validated_at").defaultNow().notNull(),
    validatedBy: uuid("validated_by").references(() => users.id),
    notes: text("notes"),
  },
  (a) => [primaryKey({ columns: [a.userId, a.slotId, a.slotDate] })],
);

export const payments = pgTable(
  "payments",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    stripePaymentIntentId: text("stripe_payment_intent_id").unique(),
    // Unique: Stripe fires both invoice.paid and invoice.payment_succeeded for
    // the same invoice, and invoice-sourced rows carry no payment intent id —
    // this is the only thing that keeps a subscription payment from landing twice.
    stripeInvoiceId: text("stripe_invoice_id").unique(),
    stripeCheckoutSessionId: text("stripe_checkout_session_id"),
    amount: integer("amount").notNull(),
    currency: text("currency").notNull().default("ron"),
    status: text("status").notNull(),
    planId: text("plan_id"),
    planName: text("plan_name"),
    mode: text("mode"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (t) => [index("payments_user_created_idx").on(t.userId, t.createdAt)],
);

// ── App settings (small key-value store: launch state, raffle results) ──
export const appSettings = pgTable("app_settings", {
  key: text("key").primaryKey(),
  value: jsonb("value").$type<Record<string, unknown>>().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

// ── Launch gate entries (name + email collected before the site opens; raffle pool) ──
export const raffleEntries = pgTable("raffle_entries", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull(),
  email: text("email").notNull().unique(),
  gender: text("gender").notNull(), // "f" | "m"
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

// ── Oblio invoices (one per Stripe payment; stripe_ref = PI / invoice id) ──
export const oblioInvoices = pgTable("oblio_invoices", {
  id: uuid("id").primaryKey().defaultRandom(),
  stripeRef: text("stripe_ref").notNull().unique(),
  series: text("series"),
  number: text("number"),
  link: text("link"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

// ── Webhook idempotency (Stripe event replay protection) ──
export const processedWebhookEvents = pgTable("processed_webhook_events", {
  eventId: text("event_id").primaryKey(),
  source: text("source").notNull().default("stripe"),
  processedAt: timestamp("processed_at").defaultNow().notNull(),
});

// ── Class credits (pass-gated access) ──
export const creditSource = pgEnum("credit_source", ["purchase", "pass_included"]);

export const classCredits = pgTable(
  "class_credits",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    sourceType: creditSource("source_type").notNull().default("purchase"),
    stripePaymentIntentId: text("stripe_payment_intent_id"),
    stripeCheckoutSessionId: text("stripe_checkout_session_id"),
    planId: text("plan_id"),
    planName: text("plan_name"),
    purchasedAt: timestamp("purchased_at").defaultNow().notNull(),
    expiresAt: timestamp("expires_at").notNull(),
    consumedAt: timestamp("consumed_at"),
    consumedSlotId: text("consumed_slot_id"),
    consumedSlotDate: text("consumed_slot_date"),
  },
  (t) => [
    index("class_credits_user_consumed_expires_idx").on(
      t.userId,
      t.consumedAt,
      t.expiresAt,
    ),
  ],
);

// ── Partners (reduceri) ──
export const partners = pgTable("partners", {
  id: uuid("id").primaryKey().defaultRandom(),
  userId: uuid("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" })
    .unique(),
  companyName: text("company_name").notNull(),
  discountPercent: integer("discount_percent").notNull().default(10),
  discountDescription: text("discount_description").notNull().default(""),
  logoUrl: text("logo_url"),
  active: boolean("active").notNull().default(true),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

export const partnerVisits = pgTable(
  "partner_visits",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    partnerId: uuid("partner_id")
      .notNull()
      .references(() => partners.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    memberEmail: text("member_email").notNull(),
    memberName: text("member_name"),
    valid: boolean("valid").notNull(),
    reason: text("reason"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (t) => [
    index("partner_visits_partner_created_idx").on(t.partnerId, t.createdAt),
    index("partner_visits_created_idx").on(t.createdAt),
  ],
);

// ── Audit log for admin actions ──
export const adminActions = pgTable(
  "admin_actions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    actorUserId: uuid("actor_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    actorEmail: text("actor_email").notNull(),
    action: text("action").notNull(),
    targetType: text("target_type").notNull(),
    targetId: text("target_id"),
    metadata: jsonb("metadata").$type<Record<string, unknown>>(),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (t) => [
    index("admin_actions_actor_created_idx").on(t.actorUserId, t.createdAt),
    index("admin_actions_target_idx").on(t.targetType, t.targetId),
  ],
);

// ── Reservations ──
export const reservationStatus = pgEnum("reservation_status", [
  "active",
  "cancelled",
  "attended",
]);

export const reservations = pgTable(
  "reservations",
  {
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    slotId: uuid("slot_id").notNull(),
    slotDate: text("slot_date").notNull(),
    status: reservationStatus("status").notNull().default("active"),
    creditId: uuid("credit_id"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    cancelledAt: timestamp("cancelled_at"),
  },
  (r) => [
    primaryKey({ columns: [r.userId, r.slotId, r.slotDate] }),
    index("reservations_slot_date_status_idx").on(r.slotId, r.slotDate, r.status),
    index("reservations_user_status_date_idx").on(r.userId, r.status, r.slotDate),
  ],
);

// ── Class slots (coach-level schedule) ──
export const classSlots = pgTable(
  "class_slots",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    coachId: uuid("coach_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    dayOfWeek: integer("day_of_week").notNull(),
    startTime: text("start_time").notNull(),
    durationMin: integer("duration_min").notNull().default(60),
    classType: text("class_type").notNull().default(""),
    capacity: integer("capacity").notNull().default(20),
    // Outdoor sessions have no headcount limit; `capacity` is ignored when true.
    unlimited: boolean("unlimited").notNull().default(false),
    // Free sessions don't require/consume a class credit (e.g. The Big Social Run).
    free: boolean("free").notNull().default(false),
    active: boolean("active").notNull().default(true),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  (t) => [index("class_slots_coach_active_idx").on(t.coachId, t.active)],
);

// ── XP ledger ──
// Single source of truth for all XP. Total XP for a user = SUM(awarded_xp).
// Append-only + idempotent (unique idempotency_key) so XP is monotonic and
// can never be double-awarded. See src/lib/xp.ts for the engine.
export const xpSource = pgEnum("xp_source", [
  "attendance",
  "strava",
  "challenge",
  "milestone",
  "adjustment",
]);

export const xpEvents = pgTable(
  "xp_events",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    source: xpSource("source").notNull(),
    refId: text("ref_id"), // slotId / strava activity id / challenge id…
    baseXp: integer("base_xp").notNull().default(0),
    multiplierBp: integer("multiplier_bp").notNull().default(100), // 100 = ×1.0
    awardedXp: integer("awarded_xp").notNull(),
    // Award-once guarantee. e.g. "attendance:{user}:{slot}:{date}",
    // "strava:{activityId}", "challenge:{week}:{id}:{user}",
    // "milestone:sessions-50:{user}".
    idempotencyKey: text("idempotency_key").notNull().unique(),
    occurredAt: timestamp("occurred_at").notNull(),
    metadata: jsonb("metadata").$type<Record<string, unknown>>(),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (t) => [
    index("xp_events_user_idx").on(t.userId),
    index("xp_events_user_source_idx").on(t.userId, t.source),
  ],
);

// ── Types ──
export type Theme = typeof theme.$inferSelect;
export type Section = typeof sections.$inferSelect;
export type NewSection = typeof sections.$inferInsert;
export type User = typeof users.$inferSelect;
export type UserRole = (typeof userRole.enumValues)[number];
export type Subscription = typeof subscriptions.$inferSelect;
export type Payment = typeof payments.$inferSelect;
export type SubscriptionStatus = (typeof subscriptionStatus.enumValues)[number];
export type Attendance = typeof attendances.$inferSelect;
export type AttendanceMethod = (typeof attendanceMethod.enumValues)[number];
export type ClassCredit = typeof classCredits.$inferSelect;
export type NewClassCredit = typeof classCredits.$inferInsert;
export type CreditSource = (typeof creditSource.enumValues)[number];
export type Partner = typeof partners.$inferSelect;
export type NewPartner = typeof partners.$inferInsert;
export type PartnerVisit = typeof partnerVisits.$inferSelect;
export type NewPartnerVisit = typeof partnerVisits.$inferInsert;
export type ClassSlot = typeof classSlots.$inferSelect;
export type NewClassSlot = typeof classSlots.$inferInsert;
export type Reservation = typeof reservations.$inferSelect;
export type NewReservation = typeof reservations.$inferInsert;
export type ReservationStatus = (typeof reservationStatus.enumValues)[number];
export type XpEvent = typeof xpEvents.$inferSelect;
export type NewXpEvent = typeof xpEvents.$inferInsert;
export type XpSource = (typeof xpSource.enumValues)[number];

// ── Bilete la evenimente (petrecerea de Crăciun): un rând = o intrare, cu QR ──
export const eventTickets = pgTable(
  "event_tickets",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    eventSlug: text("event_slug").notNull(),
    stripeSessionId: text("stripe_session_id").notNull(),
    seq: integer("seq").notNull(),
    ofCount: integer("of_count").notNull(),
    waveId: text("wave_id").notNull(),
    priceBani: integer("price_bani").notNull(),
    buyerName: text("buyer_name").notNull(),
    buyerEmail: text("buyer_email").notNull(),
    buyerPhone: text("buyer_phone"),
    token: text("token").notNull().unique(),
    code: text("code").notNull().unique(),
    usedAt: timestamp("used_at"),
    usedBy: uuid("used_by"),
    emailedAt: timestamp("emailed_at"),
    wonAt: timestamp("won_at"), // câștigător la giveaway (extras din /admin/bilete)
    promoCode: text("promo_code"), // codul de reducere scris la plată (ex. 30MUEVE); priceBani = cât s-a plătit
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex("event_tickets_session_seq_uq").on(t.stripeSessionId, t.seq),
    index("event_tickets_event_idx").on(t.eventSlug),
  ],
);

/**
 * Locuri ținute cât omul e pe pagina de plată Stripe (35 de minute), ca două plăți în paralel
 * să nu vândă aceleași bilete. Expiră singure după expires_at; la plată se șterg (biletele le iau locul).
 */
export const eventTicketHolds = pgTable(
  "event_ticket_holds",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    eventSlug: text("event_slug").notNull(),
    waveId: text("wave_id").notNull(),
    quantity: integer("quantity").notNull(),
    clientKey: text("client_key"), // hash din IP, ca un singur om să nu țină tot stocul
    stripeSessionId: text("stripe_session_id").unique(),
    expiresAt: timestamp("expires_at").notNull(),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (t) => [index("event_ticket_holds_event_exp_idx").on(t.eventSlug, t.expiresAt)],
);
