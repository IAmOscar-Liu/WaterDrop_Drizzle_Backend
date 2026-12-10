ALTER TABLE "chat_messages" ADD COLUMN "edited_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "chat_messages" ADD COLUMN "deleted_at" timestamp with time zone;
--> statement-breakpoint
-- Preserve the cleared-message markers created by the previous implementation.
-- Their earlier removed text/attachment rows cannot be reconstructed.
UPDATE "chat_messages" AS message
SET "deleted_at" = message."updated_at"
WHERE message."content" IS NULL
  AND NOT EXISTS (
    SELECT 1 FROM "chat_message_attachments" AS attachment
    WHERE attachment."chat_message_id" = message."id"
  );
