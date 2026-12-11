-- 0016: skill lists, 1–5 skill ratings, AI projects, check-ins, helper chat, service feedback (plan Z2, Dec 2026).
--
-- What it does to existing rows:
--   * action_plans: new columns are nullable or have defaults. Every existing plan gets kind = 'legacy',
--     adjustment_count = 0 and NULL everywhere else. status may now also be 'draft' (setup in progress),
--     draft_source may also be 'ai_project_v1', and at most one draft per user is allowed.
--   * action_tasks: new columns are nullable or have defaults (kind = 'core', added_in_adjustment = false).
--     origin may now also be 'ai'.
--   * Six new tables. Nothing is dropped or rewritten; no existing value changes.
--
-- The catalogue table is action_skills, not skills: "skills" already exists (co-op review skills, 0002).
--
-- ORDER: apply 0015 first (never 0016 before 0015). Apply this migration to dev-peter, dev-li and
-- production BEFORE the code that uses it is deployed: the new schema selects the new columns, and
-- the current code keeps working on a database that already has them.
-- Then load the skill lists: npx tsx scripts/seed-occupation-skills.ts --apply (idempotent, separately approved).
-- Requires a single transaction with lock_timeout set by the approved runner. New indexes on
-- existing tables take locks; measure on the isolated branch before approving shared rollout.
-- Rollback: keep additive schema and restore prior code; do not drop student data.
-- Agents never run drizzle-kit or this file on shared databases; a human does.

-- Fail before touching legacy tables when the actual P1 baseline is absent.
DO $$ BEGIN
  IF to_regclass('public.ai_usage') IS NULL OR
     to_regclass('public.advisor_chat_messages') IS NULL OR
     to_regclass('public.coop_feedback') IS NULL THEN
    RAISE EXCEPTION '0016 requires the P1 / 0015 baseline';
  END IF;
END $$;
--> statement-breakpoint
ALTER TABLE "action_plans" DROP CONSTRAINT "action_plans_status";
--> statement-breakpoint
ALTER TABLE "action_plans" ADD CONSTRAINT "action_plans_status" CHECK ("action_plans"."status" in ('draft', 'active', 'archived'));
--> statement-breakpoint
ALTER TABLE "action_plans" DROP CONSTRAINT "action_plans_draft_source";
--> statement-breakpoint
ALTER TABLE "action_plans" ADD CONSTRAINT "action_plans_draft_source" CHECK ("action_plans"."draft_source" in ('template_v1', 'ai_project_v1'));
--> statement-breakpoint
ALTER TABLE "action_tasks" DROP CONSTRAINT "action_tasks_origin";
--> statement-breakpoint
ALTER TABLE "action_tasks" ADD CONSTRAINT "action_tasks_origin" CHECK ("action_tasks"."origin" in ('template', 'user', 'preserved', 'ai'));
--> statement-breakpoint
ALTER TABLE "action_plans" ADD COLUMN "kind" text DEFAULT 'legacy' NOT NULL;
--> statement-breakpoint
ALTER TABLE "action_plans" ADD COLUMN "occupation_id" text;
--> statement-breakpoint
ALTER TABLE "action_plans" ADD COLUMN "target_skill_ids" text[];
--> statement-breakpoint
ALTER TABLE "action_plans" ADD COLUMN "hours_per_week" smallint;
--> statement-breakpoint
ALTER TABLE "action_plans" ADD COLUMN "total_weeks" smallint;
--> statement-breakpoint
ALTER TABLE "action_plans" ADD COLUMN "budget_usd" smallint;
--> statement-breakpoint
ALTER TABLE "action_plans" ADD COLUMN "style_profile" jsonb;
--> statement-breakpoint
ALTER TABLE "action_plans" ADD COLUMN "summary" text;
--> statement-breakpoint
ALTER TABLE "action_plans" ADD COLUMN "why" text;
--> statement-breakpoint
ALTER TABLE "action_plans" ADD COLUMN "deliverable" text;
--> statement-breakpoint
ALTER TABLE "action_plans" ADD COLUMN "materials" jsonb;
--> statement-breakpoint
ALTER TABLE "action_plans" ADD COLUMN "safety_note" text;
--> statement-breakpoint
ALTER TABLE "action_plans" ADD COLUMN "completion" jsonb;
--> statement-breakpoint
ALTER TABLE "action_plans" ADD COLUMN "proof_url" text;
--> statement-breakpoint
ALTER TABLE "action_plans" ADD COLUMN "resume_bullets" jsonb;
--> statement-breakpoint
ALTER TABLE "action_plans" ADD COLUMN "started_at" timestamp with time zone;
--> statement-breakpoint
ALTER TABLE "action_plans" ADD COLUMN "completed_at" timestamp with time zone;
--> statement-breakpoint
ALTER TABLE "action_plans" ADD COLUMN "adjustment_count" integer DEFAULT 0 NOT NULL;
--> statement-breakpoint
ALTER TABLE "action_plans" ADD COLUMN "prompt_version" text;
--> statement-breakpoint
ALTER TABLE "action_plans" ADD COLUMN "model" text;
--> statement-breakpoint
ALTER TABLE "action_plans" ADD COLUMN "feedback_dismissed_at" timestamp with time zone;
--> statement-breakpoint
ALTER TABLE "action_plans" ADD CONSTRAINT "action_plans_kind" CHECK ("action_plans"."kind" in ('legacy', 'skill_project'));
--> statement-breakpoint
ALTER TABLE "action_plans" ADD CONSTRAINT "action_plans_occupation" CHECK ("action_plans"."occupation_id" is null or "action_plans"."occupation_id" ~ '^occ:onet:[0-9]{2}-[0-9]{4}[.][0-9]{2}$');
--> statement-breakpoint
ALTER TABLE "action_plans" ADD CONSTRAINT "action_plans_hours_per_week" CHECK ("action_plans"."hours_per_week" is null or ("action_plans"."hours_per_week" between 1 and 20));
--> statement-breakpoint
ALTER TABLE "action_plans" ADD CONSTRAINT "action_plans_total_weeks" CHECK ("action_plans"."total_weeks" is null or ("action_plans"."total_weeks" between 2 and 16));
--> statement-breakpoint
ALTER TABLE "action_plans" ADD CONSTRAINT "action_plans_budget_usd" CHECK ("action_plans"."budget_usd" is null or ("action_plans"."budget_usd" between 0 and 300));
--> statement-breakpoint
ALTER TABLE "action_plans" ADD CONSTRAINT "action_plans_adjustment_count" CHECK ("action_plans"."adjustment_count" >= 0);
--> statement-breakpoint
CREATE UNIQUE INDEX "action_plans_one_draft" ON "action_plans" USING btree ("user_id") WHERE "action_plans"."status" = 'draft';
--> statement-breakpoint
ALTER TABLE "action_tasks" ADD COLUMN "week_number" smallint;
--> statement-breakpoint
ALTER TABLE "action_tasks" ADD COLUMN "est_hours" numeric(4, 1);
--> statement-breakpoint
ALTER TABLE "action_tasks" ADD COLUMN "kind" text DEFAULT 'core' NOT NULL;
--> statement-breakpoint
ALTER TABLE "action_tasks" ADD COLUMN "added_in_adjustment" boolean DEFAULT false NOT NULL;
--> statement-breakpoint
ALTER TABLE "action_tasks" ADD CONSTRAINT "action_tasks_kind" CHECK ("action_tasks"."kind" in ('core', 'stretch'));
--> statement-breakpoint
ALTER TABLE "action_tasks" ADD CONSTRAINT "action_tasks_week_number" CHECK ("action_tasks"."week_number" is null or ("action_tasks"."week_number" between 1 and 16));
--> statement-breakpoint
ALTER TABLE "action_tasks" ADD CONSTRAINT "action_tasks_est_hours" CHECK ("action_tasks"."est_hours" is null or ("action_tasks"."est_hours" > 0 and "action_tasks"."est_hours" <= 20));
--> statement-breakpoint
CREATE TABLE "action_skills" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"family" text NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"source" text NOT NULL,
	"onet_element_id" text,
	"active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "action_skills_source" CHECK ("action_skills"."source" in ('onet', 'founder'))
);
--> statement-breakpoint
CREATE TABLE "occupation_skills" (
	"occupation_id" text NOT NULL,
	"skill_id" text NOT NULL,
	"importance" smallint NOT NULL,
	"target_level" smallint NOT NULL,
	CONSTRAINT "occupation_skills_pk" PRIMARY KEY("occupation_id","skill_id"),
	CONSTRAINT "occupation_skills_occupation" CHECK ("occupation_skills"."occupation_id" ~ '^occ:onet:[0-9]{2}-[0-9]{4}[.][0-9]{2}$'),
	CONSTRAINT "occupation_skills_importance" CHECK ("occupation_skills"."importance" between 1 and 5),
	CONSTRAINT "occupation_skills_target_level" CHECK ("occupation_skills"."target_level" between 1 and 5)
);
--> statement-breakpoint
ALTER TABLE "occupation_skills" ADD CONSTRAINT "occupation_skills_skill_id_action_skills_id_fk" FOREIGN KEY ("skill_id") REFERENCES "public"."action_skills"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
CREATE TABLE "student_skills" (
	"user_id" uuid NOT NULL,
	"skill_id" text NOT NULL,
	"rating" smallint NOT NULL,
	"source" text NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "student_skills_pk" PRIMARY KEY("user_id","skill_id"),
	CONSTRAINT "student_skills_rating" CHECK ("student_skills"."rating" between 1 and 5),
	CONSTRAINT "student_skills_source" CHECK ("student_skills"."source" in ('self', 'project'))
);
--> statement-breakpoint
ALTER TABLE "student_skills" ADD CONSTRAINT "student_skills_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "student_skills" ADD CONSTRAINT "student_skills_skill_id_action_skills_id_fk" FOREIGN KEY ("skill_id") REFERENCES "public"."action_skills"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
CREATE TABLE "project_chat_messages" (
	"id" uuid PRIMARY KEY NOT NULL,
	"plan_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"role" text NOT NULL,
	"content" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "project_chat_messages_role" CHECK ("project_chat_messages"."role" in ('user', 'assistant')),
	CONSTRAINT "project_chat_messages_content" CHECK (char_length("project_chat_messages"."content") between 1 and 8000)
);
--> statement-breakpoint
ALTER TABLE "project_chat_messages" ADD CONSTRAINT "project_chat_messages_plan_user_fk" FOREIGN KEY ("plan_id","user_id") REFERENCES "public"."action_plans"("id","user_id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "project_chat_messages" ADD CONSTRAINT "project_chat_messages_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
CREATE INDEX "project_chat_messages_plan_created_idx" ON "project_chat_messages" USING btree ("plan_id","created_at");
--> statement-breakpoint
CREATE INDEX "project_chat_messages_user_idx" ON "project_chat_messages" USING btree ("user_id");
--> statement-breakpoint
CREATE TABLE "project_checkins" (
	"id" uuid PRIMARY KEY NOT NULL,
	"plan_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"week_number" smallint NOT NULL,
	"difficulty" text NOT NULL,
	"hours_spent" numeric(4, 1),
	"note" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "project_checkins_plan_week_uq" UNIQUE("plan_id","week_number"),
	CONSTRAINT "project_checkins_difficulty" CHECK ("project_checkins"."difficulty" in ('too_easy', 'about_right', 'too_hard')),
	CONSTRAINT "project_checkins_week_number" CHECK ("project_checkins"."week_number" between 1 and 16),
	CONSTRAINT "project_checkins_hours_spent" CHECK ("project_checkins"."hours_spent" is null or ("project_checkins"."hours_spent" between 0 and 80)),
	CONSTRAINT "project_checkins_note" CHECK ("project_checkins"."note" is null or char_length("project_checkins"."note") <= 2000)
);
--> statement-breakpoint
ALTER TABLE "project_checkins" ADD CONSTRAINT "project_checkins_plan_user_fk" FOREIGN KEY ("plan_id","user_id") REFERENCES "public"."action_plans"("id","user_id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "project_checkins" ADD CONSTRAINT "project_checkins_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
CREATE INDEX "project_checkins_user_idx" ON "project_checkins" USING btree ("user_id");
--> statement-breakpoint
CREATE TABLE "service_feedback" (
	"id" uuid PRIMARY KEY NOT NULL,
	"user_id" uuid NOT NULL,
	"plan_id" uuid,
	"context" text NOT NULL,
	"rating" smallint NOT NULL,
	"worked" text,
	"change" text,
	"ok_to_contact" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "service_feedback_context" CHECK ("service_feedback"."context" in ('project_complete')),
	CONSTRAINT "service_feedback_rating" CHECK ("service_feedback"."rating" between 1 and 5),
	CONSTRAINT "service_feedback_worked" CHECK ("service_feedback"."worked" is null or char_length("service_feedback"."worked") <= 2000),
	CONSTRAINT "service_feedback_change" CHECK ("service_feedback"."change" is null or char_length("service_feedback"."change") <= 2000)
);
--> statement-breakpoint
ALTER TABLE "service_feedback" ADD CONSTRAINT "service_feedback_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "service_feedback" ADD CONSTRAINT "service_feedback_plan_id_action_plans_id_fk" FOREIGN KEY ("plan_id") REFERENCES "public"."action_plans"("id") ON DELETE set null ON UPDATE no action;
--> statement-breakpoint
-- NO ACTION checks ownership after the single-column SET NULL action on a deleted plan.
ALTER TABLE "service_feedback" ADD CONSTRAINT "service_feedback_plan_user_fk" FOREIGN KEY ("plan_id","user_id") REFERENCES "public"."action_plans"("id","user_id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
CREATE INDEX "service_feedback_user_idx" ON "service_feedback" USING btree ("user_id");
--> statement-breakpoint
CREATE UNIQUE INDEX "service_feedback_plan_uq" ON "service_feedback" USING btree ("plan_id") WHERE "service_feedback"."plan_id" is not null;
--> statement-breakpoint
CREATE INDEX "service_feedback_created_idx" ON "service_feedback" USING btree ("created_at");
