-- 0017: a project budget may be up to $500 (was $300). Dec 15, 2026, Peter.
--
-- What it does to existing rows: nothing changes. The check on action_plans.budget_usd is replaced
-- by a wider one (0 to 500, or NULL); every existing value (0 to 300 or NULL) already passes it.
--
-- ORDER: after 0016. Apply to dev-peter, dev-li and production BEFORE the code that offers more than
-- $300 is deployed, or a student who picks more than $300 gets a database error.
-- One transaction. The new check is validated against existing rows under a short lock on
-- action_plans (a handful of rows today).
-- Rollback: put back the 0 to 300 check only after no plan has a budget above 300.
-- Agents never run drizzle-kit or this file on shared databases; a human does.
ALTER TABLE "action_plans" DROP CONSTRAINT "action_plans_budget_usd";
--> statement-breakpoint
ALTER TABLE "action_plans" ADD CONSTRAINT "action_plans_budget_usd" CHECK ("action_plans"."budget_usd" is null or ("action_plans"."budget_usd" between 0 and 500));
