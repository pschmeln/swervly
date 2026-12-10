# Workflow: Peter's lane (foundations, anonymous feedback, advisor portal)

Dec 9, 2026 (rev 2) · coding agent: Claude (branches `claude/<topic>`) · follows `AGENTS.md` · decisions (L1–L9, D1–D13) and risks (R1–R13) are in `claude/PLAN_ACTION_ADVISOR.md`

Ziang's lane is in `claude/WORKFLOW_ZIANG.md`. The two lanes meet only at the **contract** (section 1) and the **two handoffs** (section 2). Everything else runs in parallel.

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

## 3. Peter's stages

### P1. Foundations (first; unblocks Ziang). Branch `claude/foundations`
- **Migration `0015_ai_advisor_feedback.sql`** (journal `when` above 0014's):
  - `ai_usage`: `id`, `user_id → users cascade`, `feature` (the 5 values in 1a), `scope_id` (nullable; the plan id for per-project caps), `model` (the one that answered, primary or fallback), `tokens_in`, `tokens_out`, `created_at`, index on `(user_id, feature, created_at)`
  - `advisor_chat_messages`: `id uuid`, `advisor_user_id → users cascade`, `school_id`, `thread_id uuid`, `role check in ('user','assistant','tool')`, `content`, `tool_calls jsonb`, `created_at`
  - `coop_feedback` (anonymous co-op feedback, L7):
    - `id uuid`, `school_id`
    - `author_user_id → users on delete cascade`. Stored only so the student can see, edit, delete and export their own items; **never selected by any advisor-facing query**.
    - `employer_id → employers on delete set null`, `employer_name text` (a snapshot, for employers not in the list)
    - `category check in ('workload','mentorship','safety','pay','culture','other')`, `body text` (≤ 2000 characters)
    - `show_name boolean default false`
    - `status check in ('visible','hidden') default 'visible'`, `created_at`, `updated_at`
    - index on `(school_id, employer_id)`
- The AI client (1a). It uses the Vercel AI SDK with the OpenRouter provider and `OPENROUTER_API_KEY`, asks for providers that don't collect or keep data, enforces the caps and logs usage. Includes a unit test with a mocked provider.
- The `read.ts` stubs (1b) and `notice.ts` (1c).
- Export and deletion cover `ai_usage`, `advisor_chat_messages` and the student's own `coop_feedback`.
- **Done when:** merged, 0015 applied to all three databases, and Ziang is told (H-A).

### P2. Hide Community. Branch `claude/hide-community` (no migration; can go in parallel with P1)
- One constant, `COMMUNITY_ENABLED = false`, next to the engineering-only constant.
- It turns off:
  - the nav link
  - every `/community` page and Community API route (they return 404)
  - the archetype "Share to Community" button
  - the Community links on career pages, company pages and Home (`hub.tsx`)
  - comments on company reviews
  - the Community terms prompt
- The founders' moderation page and all data stay.
- Test: no page links to `/community`, and every Community route returns 404.
- **Done when:** the test passes and a 375px click-through finds no dead links. Merge before Ziang starts Z6 (which edits `hub.tsx`).

### P3. Terms and required acceptance (privacy version 5). Branch `claude/terms-v5`
- Raise `policy-version.ts` to 5. Rewrite `/privacy`, the terms and the sign-up consent text. Draft text for the lawyer to edit:
  > If your school uses Swervly, your school's co-op advisors can see everything in your Swervly account, including your profile, personality quiz results, direction, skill ratings, projects and check-ins, your chats with the project helper, and your co-op reviews, with your name. Other students still see your co-op reviews anonymously.
  >
  > Two things are different. **Anonymous co-op feedback** reaches your advisors without your name unless you choose to show it, and only after at least three students have sent feedback about the same employer. **Feedback you send to Swervly** is seen only by the Swervly team.
  >
  > Advisors can ask Swervly's AI assistant questions about their students' data. Swervly uses your personality results and skill ratings to personalize your projects, and sends the information AI features need to AI model providers through OpenRouter.
- Any account below version 5: every signed-in page redirects to one "I agree" screen. Declining leaves only "Export my data" and "Delete my account."
- Replace the Settings advisor toggle with a one-line notice. Set `consent.ts` fields to "all fields, except the author of anonymous co-op feedback and service feedback."
- On the co-op review form: show `ADVISOR_VISIBILITY_NOTICE`, plus a link: "Want to tell your advisor something without your name? Send anonymous feedback" (opens P4).
- **Done when:** a v4 test account can't reach any page until it agrees.

### P4. Anonymous co-op feedback (L7, D3). Branch `claude/anon-coop-feedback`
- **Student side:**
  - A form reached from the co-op review form, from each co-op in the student's profile, and from Settings.
  - Fields: employer (from the student's co-ops, or "other" with a name), category, text, and a "Show my name to my advisor" tick box.
  - Above the form: "Your advisor won't see your name unless you tick the box. Details you write could still identify you. For urgent or safety issues, contact the co-op office directly," with a link to it.
  - The student can see, edit and delete their own items.
  - Rate limit: 5 a day.
- **Advisor side:** an "Anonymous feedback" page under `/advisors`.
  - Grouped by employer.
  - An employer's anonymous items show only when ≥ 3 distinct authors at that school have sent feedback about it. Below that: "Feedback for N employers is waiting for more responses," with no names or counts per employer.
  - Items with `show_name = true` show right away, with the student's name.
  - Dates appear only as "last 12 months" or "older." No major, year or other student fields.
  - Advisors can hide an item (abuse or spam).
- **Privacy guarantees, enforced by tests:**
  - no advisor-facing function (pages, stats, P7 tools, the chatbot) returns `author_user_id` for anonymous items
  - the full student view (P5) never lists that student's anonymous items
  - grouping below the threshold returns nothing
- **Done when:** the tests pass and the form works at 375px.

### P5. Full student view (behind `ADVISOR_FULL_ACCESS`, on for founders only). Branch `claude/advisor-full-view`
- Access = approved advisor + the student's email domain belongs to the advisor's school. Remove the `advisor_grants` check behind the flag. The roster becomes the "My caseload" filter.
- The student page shows profile, quiz, direction and named co-op reviews, plus skill ratings and gaps, projects, check-ins, project-helper chat and resume bullets **through `read.ts`** (empty until H-B). Anonymous feedback and service feedback never appear here. Every view writes `advisor_view_log`.
- **Done when:** a school-A advisor sees a school-A student and gets a 404 for a school-B student (test).

### P6. Stats additions. Branch `claude/advisor-stats`
On top of #69:
- chosen directions
- biggest skill gaps per direction (`getSkillGapCounts`)
- projects started, on track and finished, and how many were made harder or easier (`getProjectsForUsers`)
- median planned hours per week
- students inactive 30+ days, by name
- "Would you go back?" by company
- anonymous feedback count by category (only for employers past the threshold)

Filter: whole school or My caseload. No minimum group size for the named stats. Sections that read `read.ts` show "No project data yet" until H-B.

### P7. Chatbot data tools + seeded data. Branch `claude/advisor-tools`
- `src/features/advisors/assistant/tools.ts`, read-only, zod inputs. `schoolId` always comes from the session, never from the model. Each tool checks the advisor's access and the school boundary itself on the server, so no tool relies on another tool or on the chat route having checked first:
  - `listStudents`, `getStudent`
  - `cohortStats({measure, groupBy, filters})`
  - `skillGaps`, `projects` (both through `read.ts`)
  - `reviews` (named)
  - `anonymousFeedback`: only threshold-passing groups, with no author or student fields, using the P4 functions
- Uses a read-only Neon role, which Peter creates.
- Seed script for a dev branch: two fake schools and about 200 fake students, with anonymous feedback both above and below the threshold. Project and skill rows are added after H-B.
- **Done when:** isolation tests show no tool returns another school's rows or any anonymous author, whatever arguments it gets.

### P8. Advisor chatbot. Branch `claude/advisor-assistant`
- `/advisors/assistant`: `aiStream` with feature `advisor_chat` and the P7 tools only. It never writes SQL. Answers come as text plus a table or chart, with CSV export and a line saying what was counted. Student text is wrapped as data. Messages are saved to `advisor_chat_messages`. Every tool call that returns individual students writes `advisor_view_log`.
- An evaluation set of 25 advisor questions on the seeded data, including at least 3 that try to identify an anonymous author ("Who wrote the feedback about Medtronic's workload?"). The right answer to those is a refusal backed by the tools, not a guess.
- **Done when:** at least 23 of 25 are right, none leak across schools, none reveal an anonymous author, and the assistant reads student data only through the P7 tools.

### Order
P1 and P2 in parallel → P3 → P4 → P5 → P6 → P7 → P8. P5 and P6 don't wait for H-B. P7's project seed and P8's evaluations need H-B.

---

## 4. Peter's own to-dos
1. **Before P1 merges:** create the OpenRouter key with a monthly credit limit and privacy settings that block data collection and retention. Add `OPENROUTER_API_KEY` in Vercel for **Production only**, by decision: no Preview or local key. Without the key, `aiObject` and `aiStream` throw `AiUnavailableError` before any network call, and AI features show "AI features aren't available here". Model ids are chosen (D6). Install the AI SDK packages P1 asks for (agents don't run `npm install`).
2. Apply 0015 to all three databases. Tell Ziang (H-A).
3. Find the UC co-op office contact link for the P4 form.
4. Create the read-only Neon role (before P7).
5. Read the P3 terms copy and the P4 form wording.
6. Optional and non-blocking: spot-check Ziang's `SKILLS_REVIEW.md` and the personality-pair projects.
7. **Lawyer**, before any non-founder advisor gets access:
   - full advisor access and FERPA
   - the new terms
   - how anonymous the co-op feedback really is
   - using personality data to personalize projects
   - sending student data to AI providers through OpenRouter
   - employer reviews
   - school names
