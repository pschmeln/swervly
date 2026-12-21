# Workflow: Ziang's lane (Action)

Dec 9, 2026 (rev 2) · coding agent: Ziang's (Cursor; branches `cursor/<topic>`) · follows `AGENTS.md` · decisions (L1–L9, D1–D13) and risks (R1–R13) are in `claude/PLAN_ACTION_ADVISOR.md`

This replaces the "Action planner rewrite" in `STATUS_DEC9.md`. Peter's lane is in `claude/WORKFLOW_PETER.md`. The two lanes meet only at the **contract** (section 1) and the **two handoffs** (section 2). Everything else runs in parallel.

---

## 1. The contract (identical in both workflow docs)

Peter's P1 PR creates all of these files, so neither lane waits on the other's code.

### 1a. AI client: `src/lib/ai/` (owned by Peter)
```ts
// models.ts
export const MODELS = {               // D6: primary + fallback, sent as OpenRouter's model list
  project: { primary: 'anthropic/claude-sonnet-5.5', fallback: 'moonshotai/kimi-k3.1-pro' },
  chat:    { primary: 'anthropic/claude-haiku-5.5',  fallback: 'deepseek/deepseek-v4.1-flash' },
  advisor: { primary: 'anthropic/claude-sonnet-5.5', fallback: 'x-ai/grok-4.7' },
} as const;

// client.ts
export type AiFeature =
  | 'project_gen' | 'project_replan' | 'project_chat' | 'resume_bullets' | 'advisor_chat';
export class AiCapError extends Error {}           // thrown when a D7 cap is hit
export async function aiObject<T>(o: {
  feature: AiFeature; userId: string; scopeId?: string;  // scopeId: the plan id, for per-project caps
  schema: z.ZodType<T>;
  system: string; prompt: string; model?: keyof typeof MODELS;
}): Promise<T>;                                   // checks cap, calls OpenRouter (zdr: true, data_collection: 'deny'), validates, logs ai_usage and the model that answered
export async function aiStream(o: {
  feature: AiFeature; userId: string; scopeId?: string; system: string;
  messages: { role: 'user' | 'assistant'; content: string }[];
  tools?: Record<string, Tool>; model?: keyof typeof MODELS;
}): Promise<StreamTextResult>;                    // same cap + logging; the cap and key checks finish before the stream starts, so a route can return 429 or "AI unavailable" cleanly

// caps.ts: the D7 numbers (project_gen 5/week, project_replan 3/week,
// project_chat 30/day, resume_bullets 3/project (counted by scopeId), advisor_chat 50/day)
// scopeId is required at runtime for resume_bullets: a call without it throws before any network call.
```

### 1b. Action read layer: `src/features/action/read.ts` (owned by Ziang)
P1 creates it with typed **stubs** that return empty results. Ziang fills in the bodies in Z2. The advisor lane only ever reads Action data through these functions, never from Ziang's tables directly.
```ts
export type SkillRating = {
  skillId: string; name: string; family: string;
  rating: 1 | 2 | 3 | 4 | 5 | null;     // null = not rated yet
  targetLevel: number; importance: number;
  gap: number;                          // importance × max(0, target − rating)
  source: 'self' | 'project' | null;
};
export type StudentSkills = { occupationId: string | null; skills: SkillRating[] };
export type ProjectSummary = {
  planId: string; title: string; status: 'draft' | 'active' | 'done';
  occupationId: string | null; targetSkills: { skillId: string; name: string }[];
  styleTags: string[];                  // from the D11 style profile
  hoursPerWeek: number | null; totalWeeks: number | null; budgetUsd: number | null;
  currentWeek: number | null; tasksDone: number; tasksTotal: number; onTrack: boolean;
  lastDifficulty: 'too_easy' | 'about_right' | 'too_hard' | null;
  adjustments: number;                  // accepted schedule changes
  startedAt: string | null; completedAt: string | null; resumeBullets: string[] | null;
};
export async function getStudentSkills(userId: string): Promise<StudentSkills>;
export async function getProjectsForUsers(userIds: string[]): Promise<ProjectSummary[]>;
export async function getProjectChat(planId: string): Promise<{ role: 'user' | 'assistant'; content: string; createdAt: string }[]>;
export async function getSkillGapCounts(userIds: string[]): Promise<{ occupationId: string; skillId: string; name: string; studentsWithGap: number; avgGap: number }[]>;
```
`read.ts` never returns service feedback (L9). To change a signature, the owner opens a small PR that changes only this file, and the other founder approves it.

### 1c. Shared copy: `src/features/advisors/notice.ts` (owned by Peter)
```ts
export const ADVISOR_VISIBILITY_NOTICE = 'Your co-op advisor can see this.';
export const SERVICE_FEEDBACK_NOTICE = 'This goes to the Swervly team only. Your advisor won't see it.';
```
Ziang shows the first in the project helper and the second on the service-feedback form.

### 1d. File ownership
| Area | Owner | The other lane may… |
|---|---|---|
| `src/lib/ai/*`, `src/features/advisors/*`, `/advisors/*`, co-op review form and anonymous co-op feedback, `/privacy`, terms, `policy-version.ts`, Settings, Community switch | Peter | read and import only |
| `src/features/action/*`, My plan pages, `src/features/home/hub.tsx`, `scripts/build-occupation-skills.ts`, `src/content/occupation-skills.ts`, `src/content/project-examples.ts`, service feedback and `/founders/feedback` | Ziang | read and import only (P2 may remove Community links in `hub.tsx`; it merges first) |
| `src/db/schema.ts`, `drizzle/meta/_journal.json`, account export and deletion (`src/features/profile/server.ts`, `src/app/api/account/export/route.ts`) | shared | add your own lines only; don't reorganize; whoever merges second rebases and keeps both |

- **Privacy version:** only Peter raises it (to 5 in P3). P3's text covers Ziang's features (OpenRouter, skill ratings, personality-based projects, check-ins, project-helper chats, service feedback). If Ziang adds a data use not listed there, he tells Peter and doesn't raise the version himself.
- **Migrations:** Peter owns `0015`. Ziang owns `0016`, whose journal `when` is 0015's + 1000. Apply in number order. Each owner applies their own migration to dev-peter, dev-li and production. **Never apply 0016 before 0015.**
- **Reviews and merging:** every PR gets a cross-model review (Grok or Claude, never the author's model). Once it passes, the lane's founder merges their own PR. Contract changes need the other founder's yes.

---

## 2. Handoffs (identical in both docs)

| # | What | From → to | Needed before | If it's late |
|---|---|---|---|---|
| H-A | P1 merged: AI client, `read.ts` stubs, notices, migration 0015 | Peter → Ziang | Z2 (migration 0016), Z5 (AI generator) | Ziang keeps working on Z1, Z3, Z4 |
| H-B | Z2 merged: migration 0016 applied, `read.ts` implemented | Ziang → Peter | Project data in P7's seed and real numbers in P5/P6 | P5 and P6 ship with the stubs (empty project sections). P7 seeds non-project data first. |

That's all the waiting there is. A 15-minute check-in once a week covers anything else.

---

## 3. Ziang's stages

Keep `getActivePlan`, `plan.goalTitle`, `task.status` and `task.title` working: Home reads them (#84). A project is a plan and a task is a step within a week.

### Z1. Skill lists per occupation (no database; start right away). Branch `cursor/occupation-skills`
- `scripts/build-occupation-skills.ts`, run on Ziang's own machine. It reads the O\*NET database files (Skills, Knowledge, Technology Skills) for every occupation visible under the engineering filter.
  - It keeps items with importance ≥ 3.5 of 5 and caps each occupation at 15 skills.
  - It records **importance** (1–5) and a **target level** (1–5), converted from O\*NET's 0–7 Level scale: 0–1.4 → 1, 1.5–2.9 → 2, 3–4.4 → 3, 4.5–5.9 → 4, 6+ → 5.
  - It writes `src/content/occupation-skills.ts` (id, plain name, family, one-line description, importance, target level).
- Write `claude/SKILLS_REVIEW.md` to the project (one table per occupation). Ziang cleans names, fixes odd target levels and signs it off. Peter may spot-check, but it doesn't block.
- **Done when:** every visible occupation has 8–15 skills with importance and target level.

### Z2. Migration 0016 + read layer (after H-A). Branch `cursor/0016-action`
- **Migration `0016_skills_projects_feedback.sql`** (journal `when` = 0015's + 1000):
  - `action_skills` (**not** `skills`: a `skills` table with uuid ids already exists for the student skill list, so a second `skills` would fail): `id text pk`, `name`, `family`, `description`, `source check in ('onet','founder')`, `onet_element_id`, `active`, timestamps
  - `occupation_skills`: `occupation_id`, `skill_id`, `importance smallint 1..5`, `target_level smallint 1..5`, pk on both
  - `student_skills`: `user_id → users cascade`, `skill_id`, `rating smallint check 1..5`, `source check in ('self','project')`, `updated_at`, pk on both
  - Plan table additions:
    - `kind default 'legacy' check in ('legacy','skill_project')`
    - `occupation_id`, `target_skill_ids text[]`
    - `hours_per_week 1..20`, `total_weeks 2..16`, `budget_usd 0..300`
    - `style_profile jsonb` (Z4 output, saved so advisors and later adjustments see the same profile)
    - `summary`, `why`, `deliverable`, `materials jsonb`, `safety_note`
    - `completion jsonb`, `proof_url`, `resume_bullets jsonb`, `completed_at`
    - `adjustment_count int default 0`
    - `prompt_version`, `model`
  - Task table additions: `week_number smallint`, `est_hours numeric(4,1)`, `kind check in ('core','stretch') default 'core'`, `added_in_adjustment boolean default false`
  - `project_chat_messages`: `id`, `plan_id → plans cascade`, `user_id → users cascade`, `role`, `content`, `created_at`
  - `project_checkins`: `id`, `plan_id → plans cascade`, `user_id → users cascade`, `week_number`, `difficulty check in ('too_easy','about_right','too_hard')`, `hours_spent numeric(4,1)`, `note text`, `created_at`, unique `(plan_id, week_number)`
  - `service_feedback`: `id`, `user_id → users cascade`, `plan_id → plans set null`, `context check in ('project_complete')`, `rating smallint 1..5`, `worked text`, `change text`, `ok_to_contact boolean default false`, `created_at`

  Confirm the real plan and task table names in `schema.ts`.
- A seed loads `occupation-skills.ts` into `action_skills` and `occupation_skills`. `occupation_skills.skill_id` and `student_skills.skill_id` reference `action_skills.id`.
- Implement the bodies in `read.ts` (1b). `onTrack` = tasks done ≥ the tasks planned for the weeks so far. `styleTags` come from `style_profile`. `read.ts` never touches `service_feedback`.
- Export and deletion cover all the new tables and columns.
- Apply 0016 to all three databases, in order after 0015. Tell Peter (H-B).

### Z3. Flow steps 1–3. Branch `cursor/action-setup`
On My plan, a three-step setup with a progress bar. A draft plan row saves after each step, so students can leave and come back.
1. **Confirm direction.** Shows the chosen career with "Change" linking to Direction. If none is chosen: "Pick a direction first." Direction and Action read the same chosen career.
2. **Timeframe.** Hours per week (1–20), weeks (2–16), budget ($0 / $25 / $50 / $100 / custom up to $300). Show the total, for example "≈ 48 hours over 8 weeks, up to $50."
3. **Skill ratings.** The direction's skills grouped by family, each rated 1–5 with the same control and look as the personality quiz. The D4 anchors sit under the scale:
   1. Never used it
   2. Seen it in class
   3. Can do it with help
   4. Can do it on my own
   5. Could teach it

   Each skill shows its one-line description. Saves to `student_skills` (`source = 'self'`). Ratings carry over to later projects, and students can re-rate any time.
- **Done when:** the steps save, resume and export, every skill must be rated before moving on, and the flow works at 375px.

### Z4. Gap ranking and personality style (pure code, no AI). Branch `cursor/action-gaps-style`
- `src/features/action/gaps.ts`: `rankGaps(occupationSkills, ratings)` returns skills with gap = importance × max(0, target − rating), sorted by gap, then importance, then id. The top 6 go to Z5.
- `src/features/action/style.ts`: `styleProfile(bigFive, ratings)` reads the student's latest Big Five sums (each 4–20) through the existing assessment code. Each trait is grouped as low ≤ 9, mid 10–14 or high ≥ 15, which gives fixed settings:

  | Trait | Low | High |
  |---|---|---|
  | Openness | clear spec with a reference design | open-ended, with a "choose your own twist" step |
  | Conscientiousness | short sprints, a visible win every week, light docs | detailed plan, documentation as part of the deliverable |
  | Extraversion | solo build, written write-up | includes a demo, presentation or interview with an engineer |
  | Agreeableness | benchmark framing (hit a target, optimize) | framing around helping a real person or group |
  | Neuroticism | bigger chunks, stretch goal from week 1 | more checkpoints, a small first week, an "if you're stuck" fallback for each week |

  Mid scores use a neutral setting. The profile also lists the student's **strong skills** (rating ≥ 4), which the project should build on, and the archetype name.
- **D11 rule, tested:** the style profile never changes the target skills, total hours or target level.
- If no skill has a gap: "You've hit the target level on every skill for this direction," with options for a stretch skill from a related career or to re-rate.
- **Tests:**
  - the same input always gives the same output
  - three students with different ratings get different top 6 lists
  - two students with the same ratings but different Big Five sums get different style profiles and the same top 6
- **Done when:** the tests pass.

### Z5. Generate a personalized project (after H-A). Branch `cursor/action-generate`
- `generateProject(planId)` calls `aiObject({ feature: 'project_gen', … })` with:
  - direction, year, timeframe and budget
  - the top 6 gaps, each with its current rating and target level
  - the style profile, including strong skills and archetype
  - 2–3 example projects per skill family from `src/content/project-examples.ts` (Ziang writes these)

  Prompts live in `src/features/action/prompts/` with `PROMPT_VERSION`. The prompt says the style profile decides the project's **shape, framing and pacing**, and the ratings decide its **difficulty**: aim one level above the current rating, and use strong skills as stepping stones.
- Zod output:
  - `target_skill_ids` (1–3, from the top 6) with a reason each
  - `title`, `summary`, `why`, `deliverable`
  - `style_notes`: one line per style setting, saying how the project reflects it
  - `materials` (item and cost, no links)
  - `safety_note`
  - `weeks`: exactly `total_weeks` entries, each a goal plus 2–5 core tasks with hours
- **Server checks:**
  - each week ≤ hours per week × 1.1, and total ≥ 80% of hours per week × weeks (so the timeline is actually used)
  - materials ≤ budget; with $0, everything must be free
  - week count matches
  - target skills come from the top 6
  - no hazard keywords (mains, 120V/240V AC, high voltage)

  Retry once with the errors listed. Then: "Couldn't fit a project in that timeframe. Try more weeks or hours."
- **Accept** writes the weekly tasks and saves `style_profile` on the plan. **Regenerate** counts against the cap; catch `AiCapError` and show a friendly limit message. After accepting, tasks can be renamed or deleted.
- **Done when:** Ziang reads 20 projects across 5 occupations and 3 budgets ($0, $50, $300), including **5 pairs of personas with identical ratings and different personalities**. Each pair must clearly differ in deliverable and structure while targeting the same skills at the same total effort, and no project may break a check. Peter may spot-check, but it doesn't block.

### Z6. Weekly view, helper and reactive scheduling (after P2 has merged, because both touch `hub.tsx`). Branch `cursor/action-weekly`
- **This week:** the week's goal and tasks (stretch tasks marked) with checkboxes, a progress bar, and later weeks collapsed. Students can move ahead early.
- **Home:** shows the next unchecked task of this week (keep the #84 fields).
- **Project helper:** a chat panel using `aiStream({ feature: 'project_chat', … })`. Its context is the project, the style profile, the current week, what's checked off and the ratings. It coaches rather than handing over the finished deliverable, and adds safety notes. Show `ADVISOR_VISIBILITY_NOTICE` above the input. Save messages to `project_chat_messages`.
- **Weekly check-in:** when a week's tasks are all checked, or the first time the student opens the project after a week ends, ask:
  - How did this week feel? (too easy / about right / too hard)
  - Hours actually spent
  - An optional note

  Answers save to `project_checkins`.
- **Reactive scheduling (D12):** code in `src/features/action/adjust.ts` decides *when* to offer a change:

  | Signal | Offer |
  |---|---|
  | "too easy", or all of the week's tasks done with hours spent < 70% of planned | **Add more:** stretch tasks in the coming weeks, or harder versions of core tasks |
  | "too hard", or hours spent > 130% of planned | **Lighten:** split or simplify the coming tasks, keeping the target skills |
  | behind by ≥ one week's worth of tasks | **Catch up:** spread the remaining tasks over the remaining weeks, or ask to add weeks |
  | ahead by ≥ one week | **Add more** or **Finish early** |

  The AI (`aiObject`, feature `project_replan`) rewrites only the remaining weeks, with the same checks as Z5. Pacing may change to fit the student; the style profile stays the same.

  The student sees a before/after and taps **Accept** or **Keep my plan**. Finished tasks never change. Accepted changes increase `adjustment_count`. Cap: 3 a week.

  A manual "Change my timeframe" (hours, weeks, budget) uses the same path.
- **Done when:**
  - a student can work through all the weeks, use the helper, and see each of the four offers triggered in tests
  - an accepted "add more" never breaks the hours or budget limits
  - Home shows the right task

### Z7. Completion, resume bullets and service feedback. Branch `cursor/action-complete`
- **Finish project** asks four questions: what you built; a result or a number you actually measured (optional); the hardest part and how you solved it; a link (optional). They save to `completion` and `proof_url`.
- `aiObject({ feature: 'resume_bullets', … })` writes 3 bullets (verb + what + how + result, under about 25 words each) from **only** the plan and those answers. **Server check:** any number in a bullet must appear in the answers; if not, regenerate once, then remove the number. Bullets are editable, with "Copy all," and up to 3 regenerations.
- Finishing sets `completed_at` and raises each target skill's rating by 1 (capped at the target level, `source = 'project'`). The student can re-rate.
- **Service feedback (L9, D13):** after the bullets, an optional card titled "Help us improve Swervly":
  - 1–5 rating
  - "What worked?"
  - "What should we change?"
  - an "OK to contact me" box
  - `SERVICE_FEEDBACK_NOTICE` shown on the card

  "Skip" dismisses it for that project. Saves to `service_feedback`.
- **`/founders/feedback`** (founders only, using the existing founder check): a list with the average rating, filterable by occupation and date, plus CSV export. No advisor code path reads this table.
- Then offer "Start your next project" (back to step 2 with the timeframe pre-filled and the updated ratings). Past projects and their bullets stay listed.
- **Done when:**
  - the full flow 1→5 works at 375px
  - a test proves bullets never contain numbers that aren't in the answers
  - service feedback shows up on `/founders/feedback` and nowhere advisors can reach

### Order
Z1 → (H-A) Z2 → Z3 → Z4 → Z5 → (after P2) Z6 → Z7. Z1, Z3 and Z4 don't need H-A. Z3 and Z4 can start on local branches before 0016 merges, as long as they merge after Z2.

---

## 4. Ziang's own to-dos
1. Run the O\*NET script on your machine. Clean and sign off `SKILLS_REVIEW.md`, including target levels.
2. Write the 2–3 example projects per skill family.
3. Confirm the Big Five field names in the existing assessment code before writing `style.ts`.
4. Apply 0016 to all three databases (after 0015). Tell Peter (H-B).
5. If you need a new AI feature name or a change to `read.ts`, open a contract-only PR and ask Peter.
