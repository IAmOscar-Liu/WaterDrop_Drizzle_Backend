ALTER TYPE "public"."account_wallet_transaction_type" ADD VALUE 'advertisement_budget_return';--> statement-breakpoint
ALTER TYPE "public"."account_wallet_transaction_type" ADD VALUE 'seller_deposit';--> statement-breakpoint
ALTER TYPE "public"."account_wallet_transaction_type" ADD VALUE 'seller_withdrawal';--> statement-breakpoint
ALTER TYPE "public"."refund_status" ADD VALUE 'rejected' BEFORE 'pending';--> statement-breakpoint
ALTER TYPE "public"."transaction_type" ADD VALUE 'budget_withdrawal' BEFORE 'view_debit';--> statement-breakpoint
CREATE TABLE "account_email_verification_tokens" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"account_id" uuid NOT NULL,
	"email_snapshot" text NOT NULL,
	"target_email" text NOT NULL,
	"purpose" text NOT NULL,
	"token_hash" text NOT NULL,
	"credential_version" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"used_at" timestamp with time zone,
	"revoked_at" timestamp with time zone,
	CONSTRAINT "account_email_verification_tokens_token_hash_unique" UNIQUE("token_hash"),
	CONSTRAINT "account_email_verification_expiry_ck" CHECK ("account_email_verification_tokens"."expires_at" > "account_email_verification_tokens"."created_at"),
	CONSTRAINT "account_email_verification_version_ck" CHECK ("account_email_verification_tokens"."credential_version" >= 0),
	CONSTRAINT "account_email_verification_purpose_ck" CHECK ("account_email_verification_tokens"."purpose" in ('verify', 'change') and ("account_email_verification_tokens"."purpose" <> 'verify' or "account_email_verification_tokens"."target_email" = "account_email_verification_tokens"."email_snapshot"))
);
--> statement-breakpoint
CREATE TABLE "account_password_reset_tokens" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"account_id" uuid NOT NULL,
	"token_hash" text NOT NULL,
	"credential_version" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"used_at" timestamp with time zone,
	"revoked_at" timestamp with time zone,
	CONSTRAINT "account_password_reset_tokens_token_hash_unique" UNIQUE("token_hash"),
	CONSTRAINT "account_password_reset_expiry_check" CHECK ("account_password_reset_tokens"."expires_at" > "account_password_reset_tokens"."created_at"),
	CONSTRAINT "account_password_reset_version_check" CHECK ("account_password_reset_tokens"."credential_version" >= 0)
);
--> statement-breakpoint
CREATE TABLE "account_recovery_rate_limits" (
	"key" text PRIMARY KEY NOT NULL,
	"window_started_at" timestamp with time zone NOT NULL,
	"last_accepted_at" timestamp with time zone NOT NULL,
	"attempts" integer NOT NULL,
	CONSTRAINT "account_recovery_rate_attempts_check" CHECK ("account_recovery_rate_limits"."attempts" > 0)
);
--> statement-breakpoint
CREATE TABLE "account_refresh_tokens" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"session_id" uuid NOT NULL,
	"token_hash" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"used_at" timestamp with time zone,
	CONSTRAINT "account_refresh_tokens_token_hash_unique" UNIQUE("token_hash")
);
--> statement-breakpoint
CREATE TABLE "account_sessions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"account_id" uuid NOT NULL,
	"credential_version" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"revoked_at" timestamp with time zone,
	"revocation_reason" text,
	CONSTRAINT "account_sessions_expiry_check" CHECK ("account_sessions"."expires_at" > "account_sessions"."created_at"),
	CONSTRAINT "account_sessions_version_check" CHECK ("account_sessions"."credential_version" >= 0)
);
--> statement-breakpoint
CREATE TABLE "ad_auto_refills" (
	"advertisement_id" uuid PRIMARY KEY NOT NULL,
	"enabled" boolean DEFAULT false NOT NULL,
	"amount" numeric(18, 2) DEFAULT '500' NOT NULL,
	"waiting_since" timestamp with time zone,
	"last_reason" text,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "ad_auto_refill_amount_check" CHECK ("ad_auto_refills"."amount" >= 100)
);
--> statement-breakpoint
CREATE TABLE "ad_funding_batches" (
	"key" text PRIMARY KEY NOT NULL,
	"actor_id" uuid NOT NULL,
	"input" text NOT NULL,
	"result" jsonb NOT NULL
);
--> statement-breakpoint
CREATE TABLE "ad_refill_events" (
	"advertisement_id" uuid PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "admin_chat_feed_events" (
	"scope" text NOT NULL,
	"sequence" bigint NOT NULL,
	"chat_room_id" uuid NOT NULL,
	"access_version" integer NOT NULL,
	"event_type" text NOT NULL,
	"payload" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	CONSTRAINT "admin_chat_feed_events_scope_sequence_pk" PRIMARY KEY("scope","sequence"),
	CONSTRAINT "admin_chat_events_valid_ck" CHECK ("admin_chat_feed_events"."sequence" > 0 and "admin_chat_feed_events"."access_version" > 0 and "admin_chat_feed_events"."event_type" in ('message.created', 'messages.read', 'chatroom.updated', 'chatroom.removed', 'stream.reset'))
);
--> statement-breakpoint
CREATE TABLE "admin_chat_feeds" (
	"scope" text PRIMARY KEY NOT NULL,
	"head" bigint DEFAULT 0 NOT NULL,
	"retained_after" bigint DEFAULT 0 NOT NULL,
	"list_version" bigint DEFAULT 1 NOT NULL,
	CONSTRAINT "admin_chat_feeds_sequence_ck" CHECK ("admin_chat_feeds"."retained_after" >= 0 and "admin_chat_feeds"."head" >= "admin_chat_feeds"."retained_after" and "admin_chat_feeds"."head" < 9007199254740991 and "admin_chat_feeds"."list_version" > 0 and "admin_chat_feeds"."list_version" < 9007199254740991)
);
--> statement-breakpoint
CREATE TABLE "admin_chat_list_snapshots" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"account_id" uuid NOT NULL,
	"scope" text NOT NULL,
	"query_key" text NOT NULL,
	"page_size" integer NOT NULL,
	"rooms" jsonb NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	CONSTRAINT "admin_chat_snapshots_page_size_ck" CHECK ("admin_chat_list_snapshots"."page_size" between 1 and 100)
);
--> statement-breakpoint
CREATE TABLE "chat_feed_events" (
	"user_id" uuid NOT NULL,
	"sequence" bigint NOT NULL,
	"chat_room_id" uuid NOT NULL,
	"access_version" integer NOT NULL,
	"event_type" text NOT NULL,
	"payload" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	CONSTRAINT "chat_feed_events_user_id_sequence_pk" PRIMARY KEY("user_id","sequence"),
	CONSTRAINT "chat_feed_events_valid_ck" CHECK ("chat_feed_events"."sequence" > 0 and "chat_feed_events"."access_version" > 0 and "chat_feed_events"."event_type" in ('message.created', 'messages.read', 'chatroom.updated', 'chatroom.removed', 'stream.reset'))
);
--> statement-breakpoint
CREATE TABLE "chat_user_feeds" (
	"user_id" uuid PRIMARY KEY NOT NULL,
	"head" bigint DEFAULT 0 NOT NULL,
	"retained_after" bigint DEFAULT 0 NOT NULL,
	"list_version" bigint DEFAULT 1 NOT NULL,
	CONSTRAINT "chat_user_feeds_sequence_ck" CHECK ("chat_user_feeds"."retained_after" >= 0 and "chat_user_feeds"."head" >= "chat_user_feeds"."retained_after" and "chat_user_feeds"."head" < 9007199254740991 and "chat_user_feeds"."list_version" > 0 and "chat_user_feeds"."list_version" < 9007199254740991)
);
--> statement-breakpoint
CREATE TABLE "chat_list_snapshots" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"page_size" integer NOT NULL,
	"rooms" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	CONSTRAINT "chat_list_snapshots_page_size_ck" CHECK ("chat_list_snapshots"."page_size" between 1 and 100)
);
--> statement-breakpoint
CREATE TABLE "consent_audit_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"policy_key" text NOT NULL,
	"version_id" uuid,
	"actor_account_id" uuid,
	"action" text NOT NULL,
	"revision" integer NOT NULL,
	"enforcement_enabled" boolean NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "consent_policies" (
	"key" text PRIMARY KEY NOT NULL,
	"current_version_id" uuid,
	"enforcement_enabled" boolean DEFAULT false NOT NULL,
	"revision" integer DEFAULT 0 NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "consent_policy_revision_nonnegative" CHECK ("consent_policies"."revision" >= 0),
	CONSTRAINT "consent_policy_enforcement_initialized" CHECK (NOT "consent_policies"."enforcement_enabled" OR "consent_policies"."current_version_id" IS NOT NULL)
);
--> statement-breakpoint
CREATE TABLE "consent_versions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"policy_key" text NOT NULL,
	"version" text NOT NULL,
	"title" text NOT NULL,
	"locale" text DEFAULT 'zh-TW' NOT NULL,
	"object_key" text NOT NULL,
	"draft_encryption_key" text,
	"document_url" text,
	"document_sha256" text NOT NULL,
	"byte_size" integer NOT NULL,
	"content_type" text DEFAULT 'text/html; charset=utf-8' NOT NULL,
	"created_by_account_id" uuid,
	"published_by_account_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"published_at" timestamp with time zone,
	CONSTRAINT "consent_versions_object_key_unique" UNIQUE("object_key"),
	CONSTRAINT "consent_versions_size_positive" CHECK ("consent_versions"."byte_size" > 0),
	CONSTRAINT "consent_versions_publication_complete" CHECK ("consent_versions"."published_at" IS NULL OR ("consent_versions"."document_url" IS NOT NULL AND "consent_versions"."draft_encryption_key" IS NULL))
);
--> statement-breakpoint
CREATE TABLE "notification_feed_events" (
	"user_id" uuid NOT NULL,
	"sequence" bigint NOT NULL,
	"notification_id" uuid NOT NULL,
	"event_type" text NOT NULL,
	"payload" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	CONSTRAINT "notification_feed_events_user_id_sequence_pk" PRIMARY KEY("user_id","sequence"),
	CONSTRAINT "notification_feed_events_valid_ck" CHECK ("notification_feed_events"."sequence" > 0 and "notification_feed_events"."event_type" in ('notification.created', 'notification.updated', 'notification.deleted', 'stream.reset'))
);
--> statement-breakpoint
CREATE TABLE "notification_user_feeds" (
	"user_id" uuid PRIMARY KEY NOT NULL,
	"head" bigint DEFAULT 0 NOT NULL,
	"retained_after" bigint DEFAULT 0 NOT NULL,
	"version" bigint DEFAULT 1 NOT NULL,
	CONSTRAINT "notification_user_feeds_sequence_ck" CHECK ("notification_user_feeds"."retained_after" >= 0 and "notification_user_feeds"."head" >= "notification_user_feeds"."retained_after" and "notification_user_feeds"."head" < 9007199254740991 and "notification_user_feeds"."version" > 0 and "notification_user_feeds"."version" < 9007199254740991)
);
--> statement-breakpoint
CREATE TABLE "notification_list_snapshots" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"query_key" text NOT NULL,
	"page_size" integer NOT NULL,
	"notification_ids" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	CONSTRAINT "notification_snapshots_page_size_ck" CHECK ("notification_list_snapshots"."page_size" between 1 and 100)
);
--> statement-breakpoint
CREATE TABLE "order_payment_attempts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"order_id" uuid NOT NULL,
	"merchant_trade_no" text NOT NULL,
	"idempotency_key" text NOT NULL,
	"amount" integer NOT NULL,
	"method" "order_payment" NOT NULL,
	"state" text DEFAULT 'prepared' NOT NULL,
	"provider_data" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "order_payment_attempts_amount_ck" CHECK ("order_payment_attempts"."amount" > 0),
	CONSTRAINT "order_payment_attempts_state_ck" CHECK ("order_payment_attempts"."state" in ('prepared', 'succeeded', 'failed', 'settled'))
);
--> statement-breakpoint
CREATE TABLE "refund_shipping_breakdowns" (
	"refund_id" uuid PRIMARY KEY NOT NULL,
	"shipment_id" uuid,
	"shipping_amount" numeric(18, 2) DEFAULT '0' NOT NULL,
	"other_amount" numeric(18, 2) DEFAULT '0' NOT NULL
);
--> statement-breakpoint
CREATE TABLE "seller_company_info" (
	"seller_id" uuid PRIMARY KEY NOT NULL,
	"company_name" text,
	"tax_id" text,
	"company_address" text,
	"contact_name" text,
	"contact_phone" text,
	"bank_name" text,
	"bank_code" text,
	"bank_account" text,
	"bank_account_name" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "seller_revenue_accounts" (
	"seller_id" uuid PRIMARY KEY NOT NULL,
	"debt" numeric(24, 6) DEFAULT '0' NOT NULL,
	CONSTRAINT "seller_revenue_debt_nonnegative" CHECK ("seller_revenue_accounts"."debt" >= 0)
);
--> statement-breakpoint
CREATE TABLE "seller_revenue_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"seller_id" uuid NOT NULL,
	"event_key" text NOT NULL,
	"type" text NOT NULL,
	"cash" numeric(24, 6) DEFAULT '0' NOT NULL,
	"coin_value" numeric(24, 6) DEFAULT '0' NOT NULL,
	"gross_cash" numeric(24, 6) DEFAULT '0' NOT NULL,
	"gross_coin_value" numeric(24, 6) DEFAULT '0' NOT NULL,
	"debt_after" numeric(24, 6) NOT NULL,
	"actor_account_id" uuid,
	"detail" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "seller_revenue_events_event_key_unique" UNIQUE("event_key")
);
--> statement-breakpoint
CREATE TABLE "seller_revenue_lots" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"seller_id" uuid NOT NULL,
	"source_key" text NOT NULL,
	"order_item_id" uuid,
	"cash" numeric(24, 6) DEFAULT '0' NOT NULL,
	"coin_value" numeric(24, 6) DEFAULT '0' NOT NULL,
	"release_at" timestamp with time zone NOT NULL,
	"released" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "seller_revenue_lots_source_key_unique" UNIQUE("source_key"),
	CONSTRAINT "seller_revenue_lot_balances" CHECK ("seller_revenue_lots"."cash" >= 0 and "seller_revenue_lots"."coin_value" >= 0)
);
--> statement-breakpoint
CREATE TABLE "seller_sale_snapshots" (
	"order_item_id" uuid PRIMARY KEY NOT NULL,
	"seller_id" uuid NOT NULL,
	"gross_cash" numeric(24, 6) NOT NULL,
	"gross_coin_value" numeric(24, 6) NOT NULL,
	"product_value" numeric(24, 6) NOT NULL,
	"refunded_value" numeric(24, 6) DEFAULT '0' NOT NULL,
	"commission_rate" numeric(6, 4) DEFAULT '0.1' NOT NULL,
	"confirmed_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "seller_shipment_snapshots" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"source_key" text NOT NULL,
	"order_id" uuid NOT NULL,
	"seller_id" uuid NOT NULL,
	"order_item_ids" uuid[] NOT NULL,
	"buyer_paid_amount" numeric(18, 2),
	"standard_cost" numeric(18, 2),
	"subsidy" numeric(18, 2) DEFAULT '0' NOT NULL,
	"logistics_type" text NOT NULL,
	"claimed_by_refund_id" uuid,
	"claim_completed" boolean DEFAULT false NOT NULL,
	CONSTRAINT "seller_shipment_snapshots_source_key_unique" UNIQUE("source_key")
);
--> statement-breakpoint
CREATE TABLE "seller_wallet_requests" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"seller_id" uuid NOT NULL,
	"wallet" text NOT NULL,
	"direction" text NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"requested_cash" numeric(24, 6) NOT NULL,
	"requested_coins" numeric(24, 6) NOT NULL,
	"cash" numeric(24, 6) NOT NULL,
	"coins" numeric(24, 6) NOT NULL,
	"idempotency_key" text NOT NULL,
	"reason" text,
	"actor_account_id" uuid,
	"history" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "seller_wallet_requests_idempotency_key_unique" UNIQUE("idempotency_key"),
	CONSTRAINT "seller_wallet_request_amounts" CHECK ("seller_wallet_requests"."cash" >= 0 and "seller_wallet_requests"."coins" >= 0 and "seller_wallet_requests"."cash" <= "seller_wallet_requests"."requested_cash" and "seller_wallet_requests"."coins" <= "seller_wallet_requests"."requested_coins")
);
--> statement-breakpoint
CREATE TABLE "user_badge_states" (
	"user_id" uuid PRIMARY KEY NOT NULL,
	"version" bigint DEFAULT 0 NOT NULL,
	"claimable_unopened_boxes" integer DEFAULT 0 NOT NULL,
	"unread_notifications" integer DEFAULT 0 NOT NULL,
	"unread_chat_messages" integer DEFAULT 0 NOT NULL,
	"next_reconcile_at" timestamp with time zone,
	"last_sent_version" bigint DEFAULT 0 NOT NULL,
	"retry_at" timestamp with time zone,
	"failures" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "user_badge_counts_ck" CHECK ("user_badge_states"."claimable_unopened_boxes" >= 0 and "user_badge_states"."unread_notifications" >= 0 and "user_badge_states"."unread_chat_messages" >= 0),
	CONSTRAINT "user_badge_version_ck" CHECK ("user_badge_states"."version" >= 0 and "user_badge_states"."version" < 9007199254740991 and "user_badge_states"."last_sent_version" >= 0 and "user_badge_states"."last_sent_version" <= "user_badge_states"."version" and "user_badge_states"."failures" >= 0)
);
--> statement-breakpoint
CREATE TABLE "user_badge_work" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"force_delivery" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "user_consent_acceptances" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"version_id" uuid NOT NULL,
	"document_sha256" text NOT NULL,
	"accepted_at" timestamp with time zone DEFAULT now() NOT NULL,
	"source" text DEFAULT 'app' NOT NULL
);
--> statement-breakpoint
ALTER TABLE "account_wallet_transactions" DROP CONSTRAINT "account_wallet_transactions_type_sign";--> statement-breakpoint
ALTER TABLE "account_wallet_transactions" DROP CONSTRAINT "account_wallet_transactions_funding_ad_required";--> statement-breakpoint
ALTER TABLE "account_wallet_transactions" DROP CONSTRAINT "account_wallet_transactions_admin_actor_required";--> statement-breakpoint
ALTER TABLE "accounts" ALTER COLUMN "real_name" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "accounts" ALTER COLUMN "phone" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "accounts" ADD COLUMN "profile_completed_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "accounts" ADD COLUMN "email_verified_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "accounts" ADD COLUMN "credential_version" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "account_wallets" ADD COLUMN "auto_refill_stop_threshold" numeric(18, 2) DEFAULT '0' NOT NULL;--> statement-breakpoint
ALTER TABLE "categories" ADD COLUMN "deleted_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "chat_messages" ADD COLUMN "reply_to_message_id" uuid;--> statement-breakpoint
ALTER TABLE "chat_messages" ADD COLUMN "client_message_id" uuid;--> statement-breakpoint
ALTER TABLE "chat_messages" ADD COLUMN "sender_identity" text;--> statement-breakpoint
ALTER TABLE "chat_messages" ADD COLUMN "request_fingerprint" text;--> statement-breakpoint
ALTER TABLE "chat_messages" ADD COLUMN "edited_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "chat_messages" ADD COLUMN "deleted_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "chat_messages" ADD COLUMN "version" integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE "chat_rooms" ADD COLUMN "version" integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE "chat_rooms" ADD COLUMN "access_version" integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE "deliveries" ADD COLUMN "received_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "deliveries" ADD COLUMN "receipt_evidence" jsonb;--> statement-breakpoint
ALTER TABLE "order_items" ADD COLUMN "refund_window_hours_at_sale" integer DEFAULT 192;--> statement-breakpoint
ALTER TABLE "order_items" ADD COLUMN "refund_window_starts_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "order_items" ADD COLUMN "original_refund_deadline_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "order_items" ADD COLUMN "refund_deadline_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "products" ADD COLUMN "refund_window_days" integer DEFAULT 8;--> statement-breakpoint
ALTER TABLE "product_variants" ADD COLUMN "refund_window_hours" integer DEFAULT 192;--> statement-breakpoint
ALTER TABLE "refund_items" ADD COLUMN "original_request" jsonb;--> statement-breakpoint
ALTER TABLE "refund_items" ADD COLUMN "client_request_id" uuid;--> statement-breakpoint
ALTER TABLE "refund_items" ADD COLUMN "request_fingerprint" text;--> statement-breakpoint
ALTER TABLE "refund_items" ADD COLUMN "rejected_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "refund_items" ADD COLUMN "rejected_by" uuid;--> statement-breakpoint
ALTER TABLE "refund_items" ADD COLUMN "rejection_reason" text;--> statement-breakpoint
ALTER TABLE "refund_items" ADD COLUMN "rejection_deadline_before" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "refund_items" ADD COLUMN "rejection_deadline_after" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "refund_logs" ADD COLUMN "actor_account_id" uuid;--> statement-breakpoint
ALTER TABLE "refund_logs" ADD COLUMN "audit" jsonb;--> statement-breakpoint
ALTER TABLE "user_notifications" ADD COLUMN "version" integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE "user_notifications" ADD COLUMN "deleted_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "account_email_verification_tokens" ADD CONSTRAINT "account_email_verification_tokens_account_id_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."accounts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "account_password_reset_tokens" ADD CONSTRAINT "account_password_reset_tokens_account_id_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."accounts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "account_refresh_tokens" ADD CONSTRAINT "account_refresh_tokens_session_id_account_sessions_id_fk" FOREIGN KEY ("session_id") REFERENCES "public"."account_sessions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "account_sessions" ADD CONSTRAINT "account_sessions_account_id_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."accounts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ad_auto_refills" ADD CONSTRAINT "ad_auto_refills_advertisement_id_advertisements_id_fk" FOREIGN KEY ("advertisement_id") REFERENCES "public"."advertisements"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ad_funding_batches" ADD CONSTRAINT "ad_funding_batches_actor_id_accounts_id_fk" FOREIGN KEY ("actor_id") REFERENCES "public"."accounts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ad_refill_events" ADD CONSTRAINT "ad_refill_events_advertisement_id_advertisements_id_fk" FOREIGN KEY ("advertisement_id") REFERENCES "public"."advertisements"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "admin_chat_feed_events" ADD CONSTRAINT "admin_chat_feed_events_scope_admin_chat_feeds_scope_fk" FOREIGN KEY ("scope") REFERENCES "public"."admin_chat_feeds"("scope") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "admin_chat_list_snapshots" ADD CONSTRAINT "admin_chat_list_snapshots_account_id_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."accounts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "admin_chat_list_snapshots" ADD CONSTRAINT "admin_chat_list_snapshots_scope_admin_chat_feeds_scope_fk" FOREIGN KEY ("scope") REFERENCES "public"."admin_chat_feeds"("scope") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "chat_feed_events" ADD CONSTRAINT "chat_feed_events_user_id_chat_user_feeds_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."chat_user_feeds"("user_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "chat_user_feeds" ADD CONSTRAINT "chat_user_feeds_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "chat_list_snapshots" ADD CONSTRAINT "chat_list_snapshots_user_id_chat_user_feeds_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."chat_user_feeds"("user_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "consent_audit_events" ADD CONSTRAINT "consent_audit_events_policy_key_consent_policies_key_fk" FOREIGN KEY ("policy_key") REFERENCES "public"."consent_policies"("key") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "consent_audit_events" ADD CONSTRAINT "consent_audit_events_version_id_consent_versions_id_fk" FOREIGN KEY ("version_id") REFERENCES "public"."consent_versions"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "consent_policies" ADD CONSTRAINT "consent_policies_current_version_id_consent_versions_id_fk" FOREIGN KEY ("current_version_id") REFERENCES "public"."consent_versions"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "consent_versions" ADD CONSTRAINT "consent_versions_policy_key_consent_policies_key_fk" FOREIGN KEY ("policy_key") REFERENCES "public"."consent_policies"("key") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notification_feed_events" ADD CONSTRAINT "notification_feed_events_user_id_notification_user_feeds_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."notification_user_feeds"("user_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notification_user_feeds" ADD CONSTRAINT "notification_user_feeds_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notification_list_snapshots" ADD CONSTRAINT "notification_list_snapshots_user_id_notification_user_feeds_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."notification_user_feeds"("user_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "order_payment_attempts" ADD CONSTRAINT "order_payment_attempts_order_id_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."orders"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "refund_shipping_breakdowns" ADD CONSTRAINT "refund_shipping_breakdowns_refund_id_refund_items_id_fk" FOREIGN KEY ("refund_id") REFERENCES "public"."refund_items"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "refund_shipping_breakdowns" ADD CONSTRAINT "refund_shipping_breakdowns_shipment_id_seller_shipment_snapshots_id_fk" FOREIGN KEY ("shipment_id") REFERENCES "public"."seller_shipment_snapshots"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "seller_company_info" ADD CONSTRAINT "seller_company_info_seller_id_accounts_id_fk" FOREIGN KEY ("seller_id") REFERENCES "public"."accounts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "seller_revenue_accounts" ADD CONSTRAINT "seller_revenue_accounts_seller_id_accounts_id_fk" FOREIGN KEY ("seller_id") REFERENCES "public"."accounts"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "seller_revenue_events" ADD CONSTRAINT "seller_revenue_events_seller_id_seller_revenue_accounts_seller_id_fk" FOREIGN KEY ("seller_id") REFERENCES "public"."seller_revenue_accounts"("seller_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "seller_revenue_events" ADD CONSTRAINT "seller_revenue_events_actor_account_id_accounts_id_fk" FOREIGN KEY ("actor_account_id") REFERENCES "public"."accounts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "seller_revenue_lots" ADD CONSTRAINT "seller_revenue_lots_seller_id_seller_revenue_accounts_seller_id_fk" FOREIGN KEY ("seller_id") REFERENCES "public"."seller_revenue_accounts"("seller_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "seller_revenue_lots" ADD CONSTRAINT "seller_revenue_lots_order_item_id_order_items_id_fk" FOREIGN KEY ("order_item_id") REFERENCES "public"."order_items"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "seller_sale_snapshots" ADD CONSTRAINT "seller_sale_snapshots_order_item_id_order_items_id_fk" FOREIGN KEY ("order_item_id") REFERENCES "public"."order_items"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "seller_sale_snapshots" ADD CONSTRAINT "seller_sale_snapshots_seller_id_accounts_id_fk" FOREIGN KEY ("seller_id") REFERENCES "public"."accounts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "seller_shipment_snapshots" ADD CONSTRAINT "seller_shipment_snapshots_order_id_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."orders"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "seller_shipment_snapshots" ADD CONSTRAINT "seller_shipment_snapshots_seller_id_accounts_id_fk" FOREIGN KEY ("seller_id") REFERENCES "public"."accounts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "seller_shipment_snapshots" ADD CONSTRAINT "seller_shipment_snapshots_claimed_by_refund_id_refund_items_id_fk" FOREIGN KEY ("claimed_by_refund_id") REFERENCES "public"."refund_items"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "seller_wallet_requests" ADD CONSTRAINT "seller_wallet_requests_seller_id_accounts_id_fk" FOREIGN KEY ("seller_id") REFERENCES "public"."accounts"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "seller_wallet_requests" ADD CONSTRAINT "seller_wallet_requests_actor_account_id_accounts_id_fk" FOREIGN KEY ("actor_account_id") REFERENCES "public"."accounts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_badge_states" ADD CONSTRAINT "user_badge_states_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_badge_work" ADD CONSTRAINT "user_badge_work_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_consent_acceptances" ADD CONSTRAINT "user_consent_acceptances_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_consent_acceptances" ADD CONSTRAINT "user_consent_acceptances_version_id_consent_versions_id_fk" FOREIGN KEY ("version_id") REFERENCES "public"."consent_versions"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "account_email_verification_account_idx" ON "account_email_verification_tokens" USING btree ("account_id");--> statement-breakpoint
CREATE INDEX "account_email_verification_expiry_idx" ON "account_email_verification_tokens" USING btree ("expires_at");--> statement-breakpoint
CREATE INDEX "account_password_reset_account_idx" ON "account_password_reset_tokens" USING btree ("account_id");--> statement-breakpoint
CREATE INDEX "account_password_reset_expiry_idx" ON "account_password_reset_tokens" USING btree ("expires_at");--> statement-breakpoint
CREATE INDEX "account_recovery_rate_window_idx" ON "account_recovery_rate_limits" USING btree ("window_started_at");--> statement-breakpoint
CREATE INDEX "account_refresh_tokens_session_idx" ON "account_refresh_tokens" USING btree ("session_id");--> statement-breakpoint
CREATE UNIQUE INDEX "account_refresh_tokens_one_current_idx" ON "account_refresh_tokens" USING btree ("session_id") WHERE "account_refresh_tokens"."used_at" IS NULL;--> statement-breakpoint
CREATE INDEX "account_sessions_account_idx" ON "account_sessions" USING btree ("account_id");--> statement-breakpoint
CREATE INDEX "account_sessions_expiry_idx" ON "account_sessions" USING btree ("expires_at");--> statement-breakpoint
CREATE INDEX "admin_chat_events_retention_idx" ON "admin_chat_feed_events" USING btree ("created_at","scope");--> statement-breakpoint
CREATE INDEX "admin_chat_snapshots_account_idx" ON "admin_chat_list_snapshots" USING btree ("account_id");--> statement-breakpoint
CREATE INDEX "admin_chat_snapshots_expiry_idx" ON "admin_chat_list_snapshots" USING btree ("expires_at");--> statement-breakpoint
CREATE INDEX "chat_feed_events_retention_idx" ON "chat_feed_events" USING btree ("created_at","user_id");--> statement-breakpoint
CREATE INDEX "chat_list_snapshots_user_idx" ON "chat_list_snapshots" USING btree ("user_id","created_at");--> statement-breakpoint
CREATE INDEX "chat_list_snapshots_expiry_idx" ON "chat_list_snapshots" USING btree ("expires_at");--> statement-breakpoint
CREATE UNIQUE INDEX "consent_versions_policy_version_unique" ON "consent_versions" USING btree ("policy_key","version");--> statement-breakpoint
CREATE INDEX "notification_feed_events_retention_idx" ON "notification_feed_events" USING btree ("created_at","user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "notification_snapshots_user_query_uk" ON "notification_list_snapshots" USING btree ("user_id","query_key");--> statement-breakpoint
CREATE INDEX "notification_snapshots_expiry_idx" ON "notification_list_snapshots" USING btree ("expires_at");--> statement-breakpoint
CREATE UNIQUE INDEX "order_payment_attempts_order_uk" ON "order_payment_attempts" USING btree ("order_id");--> statement-breakpoint
CREATE UNIQUE INDEX "order_payment_attempts_trade_uk" ON "order_payment_attempts" USING btree ("merchant_trade_no");--> statement-breakpoint
CREATE INDEX "order_payment_attempts_state_idx" ON "order_payment_attempts" USING btree ("state","updated_at");--> statement-breakpoint
CREATE INDEX "seller_revenue_event_history_idx" ON "seller_revenue_events" USING btree ("seller_id","created_at");--> statement-breakpoint
CREATE INDEX "seller_revenue_lot_due_idx" ON "seller_revenue_lots" USING btree ("released","release_at");--> statement-breakpoint
CREATE INDEX "seller_wallet_request_seller_idx" ON "seller_wallet_requests" USING btree ("seller_id","status");--> statement-breakpoint
CREATE INDEX "user_badge_due_idx" ON "user_badge_states" USING btree ("next_reconcile_at");--> statement-breakpoint
CREATE INDEX "user_badge_retry_idx" ON "user_badge_states" USING btree ("retry_at");--> statement-breakpoint
CREATE INDEX "user_badge_work_user_idx" ON "user_badge_work" USING btree ("user_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "user_consent_acceptances_user_version_unique" ON "user_consent_acceptances" USING btree ("user_id","version_id");--> statement-breakpoint
CREATE INDEX "user_consent_acceptances_user_time_idx" ON "user_consent_acceptances" USING btree ("user_id","accepted_at");--> statement-breakpoint
ALTER TABLE "chat_messages" ADD CONSTRAINT "chat_messages_reply_to_message_id_chat_messages_id_fk" FOREIGN KEY ("reply_to_message_id") REFERENCES "public"."chat_messages"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "refund_items" ADD CONSTRAINT "refund_items_rejected_by_accounts_id_fk" FOREIGN KEY ("rejected_by") REFERENCES "public"."accounts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "refund_logs" ADD CONSTRAINT "refund_logs_actor_account_id_accounts_id_fk" FOREIGN KEY ("actor_account_id") REFERENCES "public"."accounts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "chat_messages_reply_target_idx" ON "chat_messages" USING btree ("reply_to_message_id");--> statement-breakpoint
CREATE INDEX "chat_messages_unread_room_idx" ON "chat_messages" USING btree ("chat_room_id","sender_type") WHERE "chat_messages"."is_read" = false;--> statement-breakpoint
CREATE INDEX "chat_messages_room_history_idx" ON "chat_messages" USING btree ("chat_room_id","created_at" DESC NULLS LAST,"id" DESC NULLS LAST);--> statement-breakpoint
CREATE UNIQUE INDEX "chat_messages_client_retry_uk" ON "chat_messages" USING btree ("chat_room_id","sender_identity","client_message_id");--> statement-breakpoint
CREATE UNIQUE INDEX "refund_items_item_client_request_uk" ON "refund_items" USING btree ("order_item_id","client_request_id");--> statement-breakpoint
CREATE INDEX "treasure_boxes_badge_user_idx" ON "treasure_boxes" USING btree ("user_id") WHERE "treasure_boxes"."is_active" = true and "treasure_boxes"."is_opened" = false;--> statement-breakpoint
CREATE INDEX "user_notifications_user_history_idx" ON "user_notifications" USING btree ("user_id","created_at" DESC NULLS LAST,"id" DESC NULLS LAST) WHERE "user_notifications"."deleted_at" is null;--> statement-breakpoint
ALTER TABLE "accounts" ADD CONSTRAINT "accounts_credential_version_nonnegative" CHECK ("accounts"."credential_version" >= 0);--> statement-breakpoint
ALTER TABLE "account_wallets" ADD CONSTRAINT "account_wallets_auto_refill_threshold_nonnegative" CHECK ("account_wallets"."auto_refill_stop_threshold" >= 0);--> statement-breakpoint
ALTER TABLE "account_wallet_transactions" ADD CONSTRAINT "account_wallet_transactions_type_sign" CHECK ((
        "account_wallet_transactions"."type"::text in ('legacy_opening_balance', 'admin_credit', 'advertisement_budget_return', 'seller_deposit')
        and "account_wallet_transactions"."amount" > 0
      ) or (
        "account_wallet_transactions"."type"::text in ('advertisement_funding_debit', 'seller_withdrawal')
        and "account_wallet_transactions"."amount" < 0
      ));--> statement-breakpoint
ALTER TABLE "account_wallet_transactions" ADD CONSTRAINT "account_wallet_transactions_funding_ad_required" CHECK ("account_wallet_transactions"."type"::text not in ('advertisement_funding_debit', 'advertisement_budget_return') or "account_wallet_transactions"."advertisement_id" is not null);--> statement-breakpoint
ALTER TABLE "account_wallet_transactions" ADD CONSTRAINT "account_wallet_transactions_admin_actor_required" CHECK ("account_wallet_transactions"."type"::text not in ('admin_credit', 'advertisement_budget_return') or "account_wallet_transactions"."actor_account_id" is not null);--> statement-breakpoint
ALTER TABLE "chat_messages" ADD CONSTRAINT "chat_messages_version_ck" CHECK ("chat_messages"."version" > 0);--> statement-breakpoint
ALTER TABLE "chat_messages" ADD CONSTRAINT "chat_messages_retry_identity_ck" CHECK ("chat_messages"."client_message_id" is null or ("chat_messages"."sender_identity" is not null and "chat_messages"."request_fingerprint" is not null));--> statement-breakpoint
ALTER TABLE "chat_rooms" ADD CONSTRAINT "chat_rooms_version_ck" CHECK ("chat_rooms"."version" > 0 and "chat_rooms"."access_version" > 0);--> statement-breakpoint
ALTER TABLE "order_items" ADD CONSTRAINT "order_items_refund_window_hours_ck" CHECK ("order_items"."refund_window_hours_at_sale" is null or "order_items"."refund_window_hours_at_sale" between 0 and 87600000);--> statement-breakpoint
ALTER TABLE "order_items" ADD CONSTRAINT "order_items_refund_window_ck" CHECK ((
      "order_items"."refund_window_starts_at" is null and "order_items"."original_refund_deadline_at" is null and "order_items"."refund_deadline_at" is null
    ) or (
      "order_items"."refund_window_starts_at" is not null and (
        (("order_items"."refund_window_hours_at_sale" is null or "order_items"."refund_window_hours_at_sale" = 0)
          and "order_items"."original_refund_deadline_at" is null and "order_items"."refund_deadline_at" is null)
        or ("order_items"."refund_window_hours_at_sale" is not null and "order_items"."refund_window_hours_at_sale" > 0 and "order_items"."original_refund_deadline_at" is not null and "order_items"."refund_deadline_at" is not null
          and "order_items"."original_refund_deadline_at" > "order_items"."refund_window_starts_at" and "order_items"."refund_deadline_at" >= "order_items"."original_refund_deadline_at")
      )
    ));--> statement-breakpoint
ALTER TABLE "products" ADD CONSTRAINT "products_refund_window_days_ck" CHECK ("products"."refund_window_days" is null or "products"."refund_window_days" between 0 and 3650000);--> statement-breakpoint
ALTER TABLE "product_variants" ADD CONSTRAINT "product_variants_refund_window_hours_ck" CHECK ("product_variants"."refund_window_hours" is null or "product_variants"."refund_window_hours" between 0 and 87600000);--> statement-breakpoint
ALTER TABLE "user_notifications" ADD CONSTRAINT "user_notifications_version_ck" CHECK ("user_notifications"."version" > 0);