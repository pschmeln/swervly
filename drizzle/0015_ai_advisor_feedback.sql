-- AI usage, advisor chat messages and anonymous co-op feedback (Dec 2026, P1; decisions D6, D7, L7).
--
-- New tables only. Existing rows are not changed.
-- ai_usage               one row per model call. The app inserts it before the call (a reservation
--                        that counts toward the per-user caps), then records the model that answered
--                        (primary or fallback) and the tokens. model stays empty while a call is in
--                        flight. scope_id is the plan id for per-project caps. Deleted with the user.
-- advisor_chat_messages  an advisor's chatbot threads (P8). Deleted with the advisor's account.
-- coop_feedback          anonymous co-op feedback for a school's advisors (P4). author_user_id is kept
--                        only so the student can see, edit, delete and export their own items; no
--                        advisor-facing query selects it. Deleted with the author's account. The
--                        employer link is cleared if the employer is deleted; employer_name keeps a
--                        snapshot.
--
-- Apply AFTER 0014_drop_legacy_columns (journal "when" 1796200000000) and BEFORE 0016 (Ziang's,
-- "when" 1796300001000): drizzle-kit skips any migration whose "when" is at or below the last one
-- applied. Forward-only. To go back: drop the three tables.
CREATE TABLE "ai_usage" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"feature" text NOT NULL,
	"scope_id" uuid,
	"model" text,
	"tokens_in" integer,
	"tokens_out" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "ai_usage_feature" CHECK ("ai_usage"."feature" in ('project_gen', 'project_replan', 'project_chat', 'resume_bullets', 'advisor_chat'))
);
--> statement-breakpoint
CREATE TABLE "advisor_chat_messages" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"advisor_user_id" uuid NOT NULL,
	"school_id" uuid NOT NULL,
	"thread_id" uuid NOT NULL,
	"role" text NOT NULL,
	"content" text NOT NULL,
	"tool_calls" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "advisor_chat_messages_role" CHECK ("advisor_chat_messages"."role" in ('user', 'assistant', 'tool'))
);
--> statement-breakpoint
CREATE TABLE "coop_feedback" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"school_id" uuid NOT NULL,
	"author_user_id" uuid NOT NULL,
	"employer_id" uuid,
	"employer_name" text,
	"category" text NOT NULL,
	"body" text NOT NULL,
	"show_name" boolean DEFAULT false NOT NULL,
	"status" text DEFAULT 'visible' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "coop_feedback_category" CHECK ("coop_feedback"."category" in ('workload', 'mentorship', 'safety', 'pay', 'culture', 'other')),
	CONSTRAINT "coop_feedback_body_len" CHECK (char_length("coop_feedback"."body") between 1 and 2000),
	CONSTRAINT "coop_feedback_status" CHECK ("coop_feedback"."status" in ('visible', 'hidden'))
);
--> statement-breakpoint
ALTER TABLE "ai_usage" ADD CONSTRAINT "ai_usage_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "advisor_chat_messages" ADD CONSTRAINT "advisor_chat_messages_advisor_user_id_users_id_fk" FOREIGN KEY ("advisor_user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "advisor_chat_messages" ADD CONSTRAINT "advisor_chat_messages_school_id_schools_id_fk" FOREIGN KEY ("school_id") REFERENCES "public"."schools"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "coop_feedback" ADD CONSTRAINT "coop_feedback_school_id_schools_id_fk" FOREIGN KEY ("school_id") REFERENCES "public"."schools"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "coop_feedback" ADD CONSTRAINT "coop_feedback_author_user_id_users_id_fk" FOREIGN KEY ("author_user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "coop_feedback" ADD CONSTRAINT "coop_feedback_employer_id_employers_id_fk" FOREIGN KEY ("employer_id") REFERENCES "public"."employers"("id") ON DELETE set null ON UPDATE no action;
--> statement-breakpoint
CREATE INDEX "ai_usage_user_feature_created_idx" ON "ai_usage" USING btree ("user_id","feature","created_at");
--> statement-breakpoint
CREATE INDEX "advisor_chat_messages_thread_idx" ON "advisor_chat_messages" USING btree ("advisor_user_id","thread_id","created_at");
--> statement-breakpoint
CREATE INDEX "coop_feedback_school_employer_idx" ON "coop_feedback" USING btree ("school_id","employer_id");
--> statement-breakpoint
CREATE INDEX "coop_feedback_author_idx" ON "coop_feedback" USING btree ("author_user_id");
--> statement-breakpoint
CREATE INDEX "advisor_chat_messages_school_idx" ON "advisor_chat_messages" USING btree ("school_id");
