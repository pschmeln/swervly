# Feature map

Where each feature lives, how a user reaches it, and which tests prove it works. Agents use this to find the right tests before changing a feature. Keep it short; update it when a route or test folder moves.

| Feature | Code | User reaches it at | Tests |
| --- | --- | --- | --- |
| Landing and sign-in | src/features/landing, src/features/auth | /, /sign-in, /sign-up, /verify-email | tests/landing/, tests/auth/ |
| Onboarding and profile | src/features/profile, src/features/majors | /onboarding, /profile, /settings | tests/profile/, tests/majors/, tests/profile/account-cross-user.test.ts |
| Home | src/features/home | /home | tests/home/ |
| Reviews of co-op rotations | src/features/review | /reviews, /reviews/new | tests/review/, tests/review/cross-user-authorization.test.ts |
| Direction and career atlas | src/features/direction, src/features/atlas, src/features/explore | /direction, /direction/explore, /direction/atlas | tests/direction/, tests/atlas/, tests/explore/ |
| My plan (action plans) | src/features/action, src/features/action-ui | /action | tests/action/, tests/action-ui/ |
| Community | src/features/community, src/features/moderation | /community | tests/community/ |
| Companies | src/features/companies, src/features/company | /companies, /companies/[id] | tests/companies/, tests/company/ |
| Advisors | src/features/advisors | /advisors, /advisors/students/[id], /advisors/assistant | tests/advisors/, tests/advisors/assistant/isolation.pg.test.ts |
| Co-op feedback | src/features/coop-feedback | /coop-feedback | tests/coop-feedback/ |
| Privacy, terms and account data | src/features/privacy | /privacy, /terms, /privacy-update, /settings | tests/privacy/, tests/profile/delete-account.test.ts |
| Founder tools | src/features/moderation, src/lib/founders.ts | /founders, /founders/feedback | tests/coop-feedback/access-guard.test.ts |
| Shared rules | src/lib, src/app/api | every API route | tests/api-route-conventions.test.ts, tests/server-client-boundary.test.ts, tests/ai/, tests/sentry/ |
