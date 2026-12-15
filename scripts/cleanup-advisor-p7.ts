import { confirmedSeedSql, publicError } from "./advisor-p7-guard";

/**
 * Deletes only zz-fake-p7 users, their own rows, and zz-fake-p7 employers.
 * Refuses, and writes nothing, if a non-fake row is attached to them.
 * Does not touch University of Cincinnati, Test State, or any zz-fake-p5 row.
 * Does not read .env. Run by a human:
 * ADVISOR_SEED_DATABASE_URL=... npx tsx scripts/cleanup-advisor-p7.ts --confirm-host <host>
 */

const REFUSE_IF_ATTACHED = `
do $p7$
begin
  if exists (
    select 1 from rotations rotation
    join users student on student.id = rotation.user_id
    join employers employer on employer.id = rotation.employer_id
    where student.email like 'zz-fake-p7-%' and employer.name not like 'zz-fake-p7-%'
  ) then
    raise exception 'a non-fake employer is attached to a zz-fake-p7 user';
  end if;
  if exists (
    select 1 from rotations rotation
    join users student on student.id = rotation.user_id
    join employers employer on employer.id = rotation.employer_id
    where employer.name like 'zz-fake-p7-%' and student.email not like 'zz-fake-p7-%'
  ) then
    raise exception 'a non-fake user is attached to a zz-fake-p7 employer';
  end if;
  if exists (
    select 1 from coop_feedback item
    join users author on author.id = item.author_user_id
    join employers employer on employer.id = item.employer_id
    where employer.name like 'zz-fake-p7-%' and author.email not like 'zz-fake-p7-%'
  ) then
    raise exception 'a non-fake feedback row is attached to a zz-fake-p7 employer';
  end if;
  if exists (
    select 1 from users other
    join users fake on fake.id = other.invited_by_user_id
    where fake.email like 'zz-fake-p7-%' and other.email not like 'zz-fake-p7-%'
  ) then
    raise exception 'a non-fake user points at a zz-fake-p7 user';
  end if;
  if exists (
    select 1 from points_ledger ledger
    join users owner on owner.id = ledger.user_id
    join users fake on fake.id = ledger.referred_user_id
    where fake.email like 'zz-fake-p7-%' and owner.email not like 'zz-fake-p7-%'
  ) then
    raise exception 'a non-fake points row points at a zz-fake-p7 user';
  end if;
  if exists (
    select 1 from advisor_accounts account
    join users advisor on advisor.id = account.user_id
    join users decider on decider.id = account.decided_by_user_id
    where decider.email like 'zz-fake-p7-%' and advisor.email not like 'zz-fake-p7-%'
  ) then
    raise exception 'a non-fake advisor was decided by a zz-fake-p7 user';
  end if;
  if exists (
    select 1 from advisor_view_log view
    join users advisor on advisor.id = view.advisor_user_id
    join users student on student.id = view.student_user_id
    where advisor.email like 'zz-fake-p7-%' and student.email not like 'zz-fake-p7-%'
  ) then
    raise exception 'a zz-fake-p7 advisor has a view log for a non-fake student';
  end if;
  if exists (
    select 1 from employers employer
    join users creator on creator.id = employer.created_by_user_id
    where creator.email like 'zz-fake-p7-%' and employer.name not like 'zz-fake-p7-%'
  ) then
    raise exception 'a zz-fake-p7 user created a non-fake employer';
  end if;
  if exists (
    select 1 from community_posts post
    join users author on author.id = post.author_user_id
    where author.email like 'zz-fake-p7-%'
  ) then
    raise exception 'a community post is attached to a zz-fake-p7 user';
  end if;
end
$p7$`;

const P7_USER = `email like 'zz-fake-p7-%' and email not like 'zz-fake-p5-%'`;

async function main() {
  const sql = confirmedSeedSql();
  const results = await sql.transaction((txn) => [
    txn.query(REFUSE_IF_ATTACHED),
    txn.query(`delete from advisor_roster where added_by_user_id in (select id from users where ${P7_USER})`),
    txn.query(`delete from users where ${P7_USER} returning id`),
    txn.query(`delete from employers where name like 'zz-fake-p7-%' returning id`),
  ]);
  const removed = Array.isArray(results[2]) ? results[2].length : 0;
  console.log(`Removed ${removed} zz-fake-p7 users.`);
}

main().catch((error: unknown) => {
  console.error(publicError(error));
  process.exit(1);
});
