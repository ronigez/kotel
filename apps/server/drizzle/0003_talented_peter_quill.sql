CREATE TYPE "public"."bug_status" AS ENUM('new', 'in_progress', 'resolved', 'closed');--> statement-breakpoint
ALTER TABLE "inquiries" ADD COLUMN "bug_status" "bug_status" DEFAULT 'new' NOT NULL;--> statement-breakpoint
UPDATE "inquiries" SET "bug_status" = 'closed' WHERE "type" = 'bug' AND "status" = 'closed';--> statement-breakpoint
UPDATE "inquiries" SET "bug_status" = 'in_progress' WHERE "type" = 'bug' AND "status" = 'answered';