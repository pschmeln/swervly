# Swervly plan: skills-based Action and the full-access advisor portal

Dec 9, 2026 (rev 5: anonymous co-op feedback, 1–5 skill ratings, personality-based projects, reactive scheduling, service feedback) · for every coding agent (Claude, Cursor, Grok) · follows `AGENTS.md` · builds on `main` at #89

This replaces Li Ziang's "Action planner rewrite" (Track B in `STATUS_DEC9.md`) and the opt-in advisor model from Stage 6 (`STAGE0_PLAN.md`).

**The work is split into two lanes that run in parallel:**
- **`claude/WORKFLOW_PETER.md`:** foundations (AI client, migration 0015), hiding Community, terms v5, anonymous co-op feedback, and the advisor portal and chatbot. Peter, with Claude.
- **`claude/WORKFLOW_ZIANG.md`:** the Action flow (skill lists, migration 0016, setup with 1–5 skill ratings, gap ranking and personality style, personalized project generation, weekly view with reactive scheduling, resume bullets, service feedback). Ziang, with Cursor.

Both docs carry the same contract and the same two handoffs. This doc holds only the decisions and risks that apply to both.

---

## Decisions

### Locked by Peter (Dec 9)
- **L1. The Action flow, in this order:**
  1. Confirm direction.
  2. Choose a timeframe: hours per week, total weeks, and money the student is willing to spend.
  3. Skill ratings: the student rates each of the direction's skills from 1 to 5, the same way as the personality quiz, so Swervly can find the skills that need work.
  4. Direction, skill ratings, personality and timeframe go to an AI **through OpenRouter**, which designs a project, gives a week-by-week breakdown, helps the student complete it, and **adjusts the schedule as the project goes** (adds more if it's too easy, lightens it if it's too hard).
  5. When the project is complete, the AI gives the student resume bullet points. Then the student can optionally give Swervly feedback.
- **L2.** Advisors get **full access** to their students' data. There is no student opt-in. The terms say so. The one exception is L7.
- **L3.** Nobody outside the founders gets advisor access until a lawyer has reviewed this. The full-access code ships behind `ADVISOR_FULL_ACCESS`, off for non-founders.
- **L4. Community is hidden for everyone** for now. Its code and data stay.
- **L5. Terms are required.** Anyone who doesn't accept the current terms can't use Swervly. Declining leaves only export and delete.
- **L6. Two lanes:** Peter and Ziang work in parallel with minimal waiting. See the workflow docs.
- **L7. Anonymous co-op feedback.** Students can send feedback about a co-op to their school's advisors without their name, so fear of the advisor doesn't stop them being honest. This is separate from the named co-op review.
- **L8. Personalized projects.** Each project depends on **both** personality and skill ratings. Two students with different personalities working on the same skill get two different projects.
- **L9. Service feedback.** After finishing a project, students can optionally give Swervly feedback to improve the service.

### Defaults (Peter can override; agents use them until he does)
- **D1.** An advisor's students = everyone whose verified email domain belongs to the advisor's school. The roster becomes a "My caseload" filter.
- **D2. Full access covers** profile, quiz, direction, skill ratings, projects (weekly progress, check-ins, project-helper chats, resume bullets) and named co-op reviews. It does **not** cover who wrote an anonymous co-op feedback item (L7), or service feedback to Swervly (L9), which advisors never see.
- **D3. Anonymous co-op feedback:**
  - Advisors see it grouped by employer, and only once **3 or more different students** have sent feedback about that employer. That stops "only one of my students worked there."
  - It shows no date finer than "last 12 months," and no major or year.
  - The student can tick "Show my name" (for example to get follow-up). Named feedback appears right away.
  - The form says details in the text could still identify them, and that urgent or safety issues should go straight to the co-op office.
- **D4. Skill ratings 1–5** with fixed anchors:
  1. Never used it
  2. Seen it in class
  3. Can do it with help
  4. Can do it on my own
  5. Could teach it

  Each occupation skill has a target level (1–5) and an importance (1–5). Gap = importance × max(0, target − rating).
- **D5.** Timeframe limits: 1–20 hours per week; 2–16 weeks; budget $0 / $25 / $50 / $100 / custom up to $300.
- **D6.** OpenRouter for all AI. Model ids live in `src/lib/ai/models.ts`. Use only models with structured output and tool calls, and validate everything with zod. Put a monthly credit limit on the key.
  - **Privacy (Dec 9):** the OpenRouter account enforces Zero Data Retention with Safety Retention off, and **every request also sends `zdr: true` and `data_collection: "deny"`**, with a test that checks both. `data_collection: "deny"` alone is weaker: it still allows endpoints that aren't zero-retention.
  - **Models (Dec 9, checked against OpenRouter's live zero-retention list):** each job has a primary and a fallback, sent as OpenRouter's model list so a provider outage doesn't stop the feature. `project`: `anthropic/claude-sonnet-5.5`, fallback `moonshotai/kimi-k3.1-pro`. `chat`: `anthropic/claude-haiku-5.5`, fallback `deepseek/deepseek-v4.1-flash`. `advisor`: `anthropic/claude-sonnet-5.5`, fallback `x-ai/grok-4.7`. The Claude models have only one zero-retention endpoint with structured outputs (Google Vertex), which is why the fallbacks matter. Recheck prices before P1 merges. Z5's founder read includes a few projects from the fallback.
- **D7. Caps:**
  - Per student: 5 project generations a week; 3 schedule adjustments a week; 30 helper messages a day; 3 bullet generations per project.
  - Per advisor: 50 chatbot messages a day.
- **D8.** The project helper coaches. It doesn't hand over the finished deliverable.
- **D9.** No mains AC, high voltage or other unsupervised hazards. Battery, soldering and power-tool projects carry a safety note.
- **D10.** Each founder merges their own lane's PRs once a cross-model review passes. A change to the contract needs both founders' yes.
- **D11. Personality changes the style, not the bar.** Big Five scores map in code to a style profile:
  - open-ended vs. clearly specified
  - detailed plan vs. short sprints with quick wins
  - demo or presentation vs. solo build with a written write-up
  - helping-people framing vs. benchmark or optimize framing
  - more checkpoints vs. bigger chunks

  The target skills, the total effort and the level reached stay the same for every personality.
- **D12. Reactive scheduling:** code decides *when* to offer a change (weekly check-in answers, pace against plan). The AI proposes *what* changes. The student sees a before/after and accepts or skips. Finished tasks never change. Hours per week and budget limits still apply.
- **D13. Service feedback:**
  - Questions: a 1–5 rating, "What worked?", "What should we change?", and an "OK to contact me" box.
  - Optional, asked once per finished project.
  - Founders read it on `/founders/feedback`.

---

## Risks (ranked)

- **R1, major: anonymity that isn't.** With few students per employer, an advisor can guess who wrote anonymous feedback. **Fix (P4):** the 3-student threshold, no fine dates, no major or year, the warning on the form, and tests that no advisor-facing code path (page, stats, chatbot tool) returns the author.
- **R2, major: unreachable safety reports.** An anonymous report of harassment or unsafe work can't be followed up. **Fix:** the "Show my name" option, plus a link to the co-op office on the form.
- **R3, major: invented resume numbers.** Models make up metrics. **Fix (Z7):** bullets come only from the plan and the student's answers. A server check rejects any number that isn't in the answers.
- **R4, major: cross-school leaks.** The school id always comes from the advisor's session, never from the URL, the request body or the model. Isolation tests are in P5 and P7.
- **R5, major: personality as a gimmick or a stereotype.** Without a rule, "high neuroticism" turns into "easier project." **Fix (D11):** a pure-code style profile with fixed rules and tests. Effort and skill target are identical across personalities, and the founder review compares pairs.
- **R6, major: unrealistic or runaway schedules.** Free generation and repeated "add more" can blow past hours or budget. **Fix (Z5, Z6):** server checks on every generation and adjustment, the cap of 3 adjustments a week, finished tasks locked, and student approval of every change.
- **R7, major: inflated self-ratings.** Students overrate themselves, which hides real gaps. **Fix:** the D4 anchors. Finishing a project raises the rating by 1 (capped at the target), and students can re-rate any time.
- **R8, major: two lanes colliding.** **Fix:** the shared contract and file-ownership table. Migrations are numbered 0015 (Peter) then 0016 (Ziang) and applied in that order. Shared files are add-only.
- **R9, minor: half-hidden Community.** **Fix (P2):** one switch and a no-link test.
- **R10, minor: survey fatigue.** Service feedback is optional, has only 3 questions, and is asked once per project.
- **R11, minor: resume scope.** Bullets only for finished Swervly projects. No resume upload or rewriting.
- **R12, minor: prompt injection.** Student text is wrapped as data. Tools are read-only or limited to the student's own project.
- **R13, minor: AI provider terms.** On the lawyer's list, along with OpenRouter's data settings.
