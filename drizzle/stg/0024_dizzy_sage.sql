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
CREATE TABLE "user_consent_acceptances" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"version_id" uuid NOT NULL,
	"document_sha256" text NOT NULL,
	"accepted_at" timestamp with time zone DEFAULT now() NOT NULL,
	"source" text DEFAULT 'app' NOT NULL
);
--> statement-breakpoint
ALTER TABLE "chat_messages" ADD COLUMN "reply_to_message_id" uuid;--> statement-breakpoint
ALTER TABLE "chat_messages" ADD COLUMN "edited_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "chat_messages" ADD COLUMN "deleted_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "consent_audit_events" ADD CONSTRAINT "consent_audit_events_policy_key_consent_policies_key_fk" FOREIGN KEY ("policy_key") REFERENCES "public"."consent_policies"("key") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "consent_audit_events" ADD CONSTRAINT "consent_audit_events_version_id_consent_versions_id_fk" FOREIGN KEY ("version_id") REFERENCES "public"."consent_versions"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "consent_policies" ADD CONSTRAINT "consent_policies_current_version_id_consent_versions_id_fk" FOREIGN KEY ("current_version_id") REFERENCES "public"."consent_versions"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "consent_versions" ADD CONSTRAINT "consent_versions_policy_key_consent_policies_key_fk" FOREIGN KEY ("policy_key") REFERENCES "public"."consent_policies"("key") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "seller_company_info" ADD CONSTRAINT "seller_company_info_seller_id_accounts_id_fk" FOREIGN KEY ("seller_id") REFERENCES "public"."accounts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_consent_acceptances" ADD CONSTRAINT "user_consent_acceptances_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_consent_acceptances" ADD CONSTRAINT "user_consent_acceptances_version_id_consent_versions_id_fk" FOREIGN KEY ("version_id") REFERENCES "public"."consent_versions"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "consent_versions_policy_version_unique" ON "consent_versions" USING btree ("policy_key","version");--> statement-breakpoint
CREATE UNIQUE INDEX "user_consent_acceptances_user_version_unique" ON "user_consent_acceptances" USING btree ("user_id","version_id");--> statement-breakpoint
CREATE INDEX "user_consent_acceptances_user_time_idx" ON "user_consent_acceptances" USING btree ("user_id","accepted_at");--> statement-breakpoint
ALTER TABLE "chat_messages" ADD CONSTRAINT "chat_messages_reply_to_message_id_chat_messages_id_fk" FOREIGN KEY ("reply_to_message_id") REFERENCES "public"."chat_messages"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "chat_messages_reply_target_idx" ON "chat_messages" USING btree ("reply_to_message_id");