ALTER TYPE "public"."bug_status" ADD VALUE 'awaiting_verification' BEFORE 'resolved';--> statement-breakpoint
CREATE TABLE "cube_owners" (
	"cube_id" integer NOT NULL,
	"user_id" uuid NOT NULL,
	"assigned_by" uuid,
	"assigned_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "cube_owners_cube_id_user_id_pk" PRIMARY KEY("cube_id","user_id")
);
--> statement-breakpoint
CREATE TABLE "cubes" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "cubes_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"name" text NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "update_images" (
	"update_id" integer PRIMARY KEY NOT NULL,
	"mime" text NOT NULL,
	"data" text NOT NULL
);
--> statement-breakpoint
ALTER TABLE "flow_updates" ADD COLUMN "cube_id" integer;--> statement-breakpoint
ALTER TABLE "flow_updates" ADD COLUMN "is_important" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "flow_updates" ADD COLUMN "link_url" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "inquiries" ADD COLUMN "cube_id" integer;--> statement-breakpoint
ALTER TABLE "inquiries" ADD COLUMN "resolution_verified_by" uuid;--> statement-breakpoint
ALTER TABLE "inquiries" ADD COLUMN "resolution_verified_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "updates_seen_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "cube_owners" ADD CONSTRAINT "cube_owners_cube_id_cubes_id_fk" FOREIGN KEY ("cube_id") REFERENCES "public"."cubes"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cube_owners" ADD CONSTRAINT "cube_owners_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cube_owners" ADD CONSTRAINT "cube_owners_assigned_by_users_id_fk" FOREIGN KEY ("assigned_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "update_images" ADD CONSTRAINT "update_images_update_id_flow_updates_id_fk" FOREIGN KEY ("update_id") REFERENCES "public"."flow_updates"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "cube_owners_user_idx" ON "cube_owners" USING btree ("user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "cubes_name_lower_key" ON "cubes" USING btree (lower("name"));--> statement-breakpoint
ALTER TABLE "flow_updates" ADD CONSTRAINT "flow_updates_cube_id_cubes_id_fk" FOREIGN KEY ("cube_id") REFERENCES "public"."cubes"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inquiries" ADD CONSTRAINT "inquiries_cube_id_cubes_id_fk" FOREIGN KEY ("cube_id") REFERENCES "public"."cubes"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inquiries" ADD CONSTRAINT "inquiries_resolution_verified_by_users_id_fk" FOREIGN KEY ("resolution_verified_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "flow_updates_cube_idx" ON "flow_updates" USING btree ("cube_id");--> statement-breakpoint
CREATE INDEX "flow_updates_author_idx" ON "flow_updates" USING btree ("author_id");--> statement-breakpoint
CREATE INDEX "inquiries_cube_idx" ON "inquiries" USING btree ("cube_id");