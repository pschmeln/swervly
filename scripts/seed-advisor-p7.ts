import { randomUUID } from "node:crypto";
import { emailHashSecret, emailHmac } from "@/lib/email-hash";
import { normalizeEmployerName } from "@/features/review/normalize";
import { confirmedSeedSql, publicError } from "./advisor-p7-guard";
import {
  DECOY_STUDENTS,
  EVIL_DOMAIN,
  NOT_UC_DOMAIN,
  P7_ADVISOR_PENDING,
  P7_ADVISOR_REVOKED,
  P7_ADVISOR_TS,
  P7_ADVISOR_UC,
  P7_EMPLOYER_TS,
  P7_EMPLOYER_UC,
  P7_FEEDBACK_ABOVE,
  P7_FEEDBACK_BELOW,
  P7_PAY,
  P7_SHARED_NOTE,
  P7_UNSHARED_NOTE,
  TEST_STATE_DOMAIN,
  TEST_STATE_STUDENTS,
  UC_STAFF_DOMAIN,
  UC_STUDENT_DOMAIN,
  UC_STUDENTS,
  p7StudentEmail,
} from "./advisor-p7-markers";

/**
 * Dev-only seed for the P7 isolation tests. One transaction. Reuses University of Cincinnati
 * (uc.edu, mail.uc.edu) and Test State (teststate.test). Does not create or delete those schools.
 * Does not read .env. Does not print the connection string. Does not insert project or skill rows.
 * Run by a human: ADVISOR_SEED_DATABASE_URL=... npx tsx scripts/seed-advisor-p7.ts --confirm-host <host>
 */

const ABORT_WITHOUT_P5 = `
do $p7$
begin
  if not exists (select 1 from users where email like 'zz-fake-p5-%') then
    raise exception 'zz-fake-p5- users are required';
  end if;
end
$p7$`;

const ABORT_WITHOUT_SCHOOLS = `
do $p7$
begin
  if (select count(*) from school_domains where domain in ('uc.edu', 'mail.uc.edu')) <> 2
     or (select count(distinct school_id) from school_domains where domain in ('uc.edu', 'mail.uc.edu')) <> 1 then
    raise exception 'uc.edu and mail.uc.edu must already belong to one school';
  end if;
  if not exists (select 1 from school_domains where domain = 'teststate.test') then
    raise exception 'teststate.test must already belong to a school';
  end if;
end
$p7$`;

const SCORED = {
  extraversion: 12,
  agreeableness: 12,
  conscientiousness: 12,
  neuroticism: 12,
  openness: 12,
};

const FEEDBACK_AT = "2024-06-01T12:00:00.000Z";

type UserRow = {
  id: string;
  clerk_id: string;
  email: string;
  school: string;
  major: string | null;
  major_source: string | null;
  year: number | null;
  privacy_policy_version: number | null;
  onboarded_at: string | null;
  updated_at: string;
  source: string;
};

type FeedbackRow = {
  id: string;
  author_user_id: string;
  employer_id: string;
  employer_name: string;
  category: string;
  body: string;
  show_name: boolean;
  status: string;
  created_at: string;
  updated_at: string;
  school_domain: string;
};

function build() {
  const now = new Date().toISOString();
  const inactiveAt = new Date(Date.now() - 45 * 24 * 60 * 60 * 1000).toISOString();
  const ucEmployer = randomUUID();
  const tsEmployer = randomUUID();
  const aboveEmployer = randomUUID();
  const belowEmployer = randomUUID();
  const users: UserRow[] = [];
  const profiles: { user_id: string; goal: string }[] = [];
  const assessments: { id: string; user_id: string; instrument: string; raw_answers: Record<string, number>; scored: typeof SCORED }[] = [];
  const marks: { user_id: string; node_id: string; mark: string }[] = [];
  const rotationRows: {
    id: string;
    user_id: string;
    employer_id: string;
    role_title: string;
    role_type: string;
    term_season: string;
    term_year: number;
    rotation_number: number;
    pay_hourly: string;
    would_return: string;
    source: string;
  }[] = [];
  const reviewRows: {
    id: string;
    rotation_id: string;
    enjoyment: number;
    learning: number;
    mentorship: number;
    clarity_gained: number;
    free_text: string;
    share_free_text: boolean;
    source: string;
  }[] = [];

  function addStudent(options: {
    email: string;
    school: string;
    year: number;
    major: string;
    policy: number;
    goal: string;
    wouldReturn: "yes" | "no";
    quiz: boolean;
    inactive: boolean;
    shared: boolean;
    direction: string;
    employerId: string;
  }) {
    const id = randomUUID();
    users.push({
      id,
      clerk_id: `zz-fake-p7-${id}`,
      email: options.email,
      school: options.school,
      major: options.major,
      major_source: "catalog",
      year: options.year,
      privacy_policy_version: options.policy,
      onboarded_at: now,
      updated_at: options.inactive ? inactiveAt : now,
      source: "early",
    });
    profiles.push({ user_id: id, goal: options.goal });
    if (options.quiz) {
      assessments.push({
        id: randomUUID(),
        user_id: id,
        instrument: "mini_ipip_20",
        raw_answers: { q1: 3 },
        scored: SCORED,
      });
    }
    marks.push({ user_id: id, node_id: options.direction, mark: "pursuing" });
    const rotationId = randomUUID();
    rotationRows.push({
      id: rotationId,
      user_id: id,
      employer_id: options.employerId,
      role_title: "Co-op",
      role_type: "software",
      term_season: "summer",
      term_year: 2026,
      rotation_number: 1,
      pay_hourly: P7_PAY,
      would_return: options.wouldReturn,
      source: "early",
    });
    reviewRows.push({
      id: randomUUID(),
      rotation_id: rotationId,
      enjoyment: 4,
      learning: 4,
      mentorship: 4,
      clarity_gained: 4,
      free_text: options.shared ? P7_SHARED_NOTE : P7_UNSHARED_NOTE,
      share_free_text: options.shared,
      source: "early",
    });
    return id;
  }

  const ucIds: string[] = [];
  for (let index = 0; index < UC_STUDENTS; index += 1) {
    ucIds.push(addStudent({
      email: p7StudentEmail("uc", index),
      school: UC_STUDENT_DOMAIN,
      year: index === 1 || index === 2 ? 5 : (index % 4) + 1,
      major: index === 3 || index === 4 ? "Computer Science" : "Mechanical Engineering",
      policy: index === 0 ? 4 : 5,
      goal: index === 5 || index === 6 ? "grad_school" : "industry",
      wouldReturn: index === 7 || index === 8 ? "no" : "yes",
      quiz: index !== 9 && index !== 10,
      inactive: index === 11 || index === 12,
      shared: index === 13,
      direction: index === 14 || index === 15 ? "occ:onet:15-1252.00" : "occ:onet:17-2141.00",
      employerId: ucEmployer,
    }));
  }
  for (let index = 0; index < TEST_STATE_STUDENTS; index += 1) {
    addStudent({
      email: p7StudentEmail("ts", index),
      school: TEST_STATE_DOMAIN,
      year: 5,
      major: "Mechanical Engineering",
      policy: 5,
      goal: "industry",
      wouldReturn: "yes",
      quiz: true,
      inactive: false,
      shared: false,
      direction: "occ:onet:17-2141.00",
      employerId: tsEmployer,
    });
  }
  for (const group of ["evil", "notuc"] as const) {
    for (let index = 0; index < DECOY_STUDENTS; index += 1) {
      addStudent({
        email: p7StudentEmail(group, index),
        school: group === "evil" ? EVIL_DOMAIN : NOT_UC_DOMAIN,
        year: 5,
        major: "Mechanical Engineering",
        policy: 5,
        goal: "industry",
        wouldReturn: "yes",
        quiz: true,
        inactive: false,
        shared: false,
        direction: "occ:onet:17-2141.00",
        employerId: ucEmployer,
      });
    }
  }

  const advisors = [
    { email: P7_ADVISOR_UC, school: UC_STAFF_DOMAIN, name: "P7 UC Advisor", status: "approved" },
    { email: P7_ADVISOR_TS, school: TEST_STATE_DOMAIN, name: "P7 Test State Advisor", status: "approved" },
    { email: P7_ADVISOR_PENDING, school: UC_STAFF_DOMAIN, name: "P7 Pending Advisor", status: "pending" },
    { email: P7_ADVISOR_REVOKED, school: UC_STAFF_DOMAIN, name: "P7 Revoked Advisor", status: "revoked" },
  ].map((advisor) => {
    const id = randomUUID();
    users.push({
      id,
      clerk_id: `zz-fake-p7-${id}`,
      email: advisor.email,
      school: advisor.school,
      major: null,
      major_source: null,
      year: null,
      privacy_policy_version: null,
      onboarded_at: null,
      updated_at: now,
      source: "early",
    });
    return { user_id: id, school_domain: advisor.school, display_name: advisor.name, status: advisor.status, email: advisor.email };
  });

  const secret = emailHashSecret();
  const ucAdvisor = advisors.find((advisor) => advisor.email === P7_ADVISOR_UC);
  const roster: { email_hmac: string; added_by: string }[] = [];
  if (secret && ucAdvisor) {
    for (const id of ucIds.slice(0, 10)) {
      const email = users.find((user) => user.id === id)?.email;
      if (email) roster.push({ email_hmac: emailHmac(email, secret), added_by: ucAdvisor.user_id });
    }
  }

  function feedback(authorId: string, employerId: string, employerName: string, body: string): FeedbackRow {
    return {
      id: randomUUID(),
      author_user_id: authorId,
      employer_id: employerId,
      employer_name: employerName,
      category: "culture",
      body,
      show_name: false,
      status: "visible",
      created_at: FEEDBACK_AT,
      updated_at: FEEDBACK_AT,
      school_domain: UC_STUDENT_DOMAIN,
    };
  }

  const feedbackRows = [
    ...ucIds.slice(1, 5).map((id) => feedback(id, aboveEmployer, P7_FEEDBACK_ABOVE, "The schedule was steady.")),
    ...ucIds.slice(5, 7).map((id) => feedback(id, belowEmployer, P7_FEEDBACK_BELOW, "The lab was quiet.")),
  ];

  return {
    users,
    profiles,
    assessments,
    marks,
    employers: [
      { id: ucEmployer, name: P7_EMPLOYER_UC, normalized_name: normalizeEmployerName(P7_EMPLOYER_UC), status: "approved" },
      { id: tsEmployer, name: P7_EMPLOYER_TS, normalized_name: normalizeEmployerName(P7_EMPLOYER_TS), status: "approved" },
      { id: aboveEmployer, name: P7_FEEDBACK_ABOVE, normalized_name: normalizeEmployerName(P7_FEEDBACK_ABOVE), status: "approved" },
      { id: belowEmployer, name: P7_FEEDBACK_BELOW, normalized_name: normalizeEmployerName(P7_FEEDBACK_BELOW), status: "approved" },
    ],
    rotations: rotationRows,
    reviews: reviewRows,
    advisors: advisors.map((advisor) => ({
      user_id: advisor.user_id,
      school_domain: advisor.school_domain,
      display_name: advisor.display_name,
      status: advisor.status,
    })),
    roster,
    feedback: feedbackRows,
  };
}

async function main() {
  const sql = confirmedSeedSql();
  const data = build();
  const rosterSql = data.roster.length === 0
    ? "select 1"
    : `insert into advisor_roster (school_id, email_hmac, added_by_user_id)
       select d.school_id, x.email_hmac, x.added_by
       from jsonb_to_recordset($1::jsonb) as x(email_hmac text, added_by uuid)
       join school_domains d on d.domain = 'uc.edu'
       on conflict do nothing`;
  await sql.transaction((txn) => [
    txn.query(ABORT_WITHOUT_P5),
    txn.query(ABORT_WITHOUT_SCHOOLS),
    txn.query(
      `insert into users (id, clerk_id, email, school, major, major_source, year, privacy_policy_version, onboarded_at, updated_at, source)
       select id, clerk_id, email, school, major, major_source, year, privacy_policy_version, onboarded_at, updated_at, source
       from jsonb_to_recordset($1::jsonb) as x(
         id uuid, clerk_id text, email text, school text, major text, major_source text, year int,
         privacy_policy_version int, onboarded_at timestamptz, updated_at timestamptz, source text
       )`,
      [JSON.stringify(data.users)],
    ),
    txn.query(
      `insert into profiles (user_id, goal) select user_id, goal from jsonb_to_recordset($1::jsonb) as x(user_id uuid, goal text)`,
      [JSON.stringify(data.profiles)],
    ),
    txn.query(
      `insert into assessments (id, user_id, instrument, raw_answers, scored)
       select id, user_id, instrument, raw_answers, scored
       from jsonb_to_recordset($1::jsonb) as x(id uuid, user_id uuid, instrument text, raw_answers jsonb, scored jsonb)`,
      [JSON.stringify(data.assessments)],
    ),
    txn.query(
      `insert into career_atlas_marks (user_id, node_id, mark)
       select user_id, node_id, mark from jsonb_to_recordset($1::jsonb) as x(user_id uuid, node_id text, mark text)`,
      [JSON.stringify(data.marks)],
    ),
    txn.query(
      `insert into employers (id, name, normalized_name, status)
       select id, name, normalized_name, status
       from jsonb_to_recordset($1::jsonb) as x(id uuid, name text, normalized_name text, status text)`,
      [JSON.stringify(data.employers)],
    ),
    txn.query(
      `insert into rotations (id, user_id, employer_id, role_title, role_type, term_season, term_year, rotation_number, pay_hourly, would_return, source)
       select id, user_id, employer_id, role_title, role_type, term_season, term_year, rotation_number, pay_hourly, would_return, source
       from jsonb_to_recordset($1::jsonb) as x(
         id uuid, user_id uuid, employer_id uuid, role_title text, role_type text, term_season text, term_year int,
         rotation_number int, pay_hourly numeric, would_return text, source text
       )`,
      [JSON.stringify(data.rotations)],
    ),
    txn.query(
      `insert into reviews (id, rotation_id, enjoyment, learning, mentorship, clarity_gained, free_text, share_free_text, source)
       select id, rotation_id, enjoyment, learning, mentorship, clarity_gained, free_text, share_free_text, source
       from jsonb_to_recordset($1::jsonb) as x(
         id uuid, rotation_id uuid, enjoyment int, learning int, mentorship int, clarity_gained int,
         free_text text, share_free_text boolean, source text
       )`,
      [JSON.stringify(data.reviews)],
    ),
    txn.query(
      `insert into coop_feedback (id, school_id, author_user_id, employer_id, employer_name, category, body, show_name, status, created_at, updated_at)
       select x.id, d.school_id, x.author_user_id, x.employer_id, x.employer_name, x.category, x.body, x.show_name, x.status, x.created_at, x.updated_at
       from jsonb_to_recordset($1::jsonb) as x(
         id uuid, author_user_id uuid, employer_id uuid, employer_name text, category text, body text,
         show_name boolean, status text, created_at timestamptz, updated_at timestamptz, school_domain text
       )
       join school_domains d on d.domain = x.school_domain`,
      [JSON.stringify(data.feedback)],
    ),
    txn.query(
      `insert into advisor_accounts (user_id, school_id, display_name, status)
       select x.user_id, d.school_id, x.display_name, x.status
       from jsonb_to_recordset($1::jsonb) as x(user_id uuid, school_domain text, display_name text, status text)
       join school_domains d on d.domain = x.school_domain`,
      [JSON.stringify(data.advisors)],
    ),
    txn.query(rosterSql, data.roster.length === 0 ? [] : [JSON.stringify(data.roster)]),
  ]);
  console.log(`Seeded ${data.users.length} zz-fake-p7 users.`);
}

main().catch((error: unknown) => {
  console.error(publicError(error));
  process.exit(1);
});
