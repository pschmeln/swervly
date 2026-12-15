/** Stable names for the P7 dev seed. Tools never import this file. */

export const P7_PREFIX = "zz-fake-p7-";
export const P5_PREFIX = "zz-fake-p5-";
export const P7_UNSHARED_NOTE = "ZZ-UNSHARED-NOTE-P7";
export const P7_SHARED_NOTE = "The team explained the work clearly.";
export const P7_PAY = "31.17";

export const P7_ADVISOR_UC = "zz-fake-p7-advisor-uc@uc.edu";
export const P7_ADVISOR_TS = "zz-fake-p7-advisor-ts@teststate.test";
export const P7_ADVISOR_PENDING = "zz-fake-p7-advisor-uc-pending@uc.edu";
export const P7_ADVISOR_REVOKED = "zz-fake-p7-advisor-uc-revoked@uc.edu";

export const P7_EMPLOYER_UC = "zz-fake-p7-uc-employer";
export const P7_EMPLOYER_TS = "zz-fake-p7-ts-employer";
export const P7_FEEDBACK_ABOVE = "zz-fake-p7-above-employer";
export const P7_FEEDBACK_BELOW = "zz-fake-p7-below-employer";

export const UC_STUDENT_DOMAIN = "mail.uc.edu";
export const UC_STAFF_DOMAIN = "uc.edu";
export const TEST_STATE_DOMAIN = "teststate.test";
export const EVIL_DOMAIN = "mail.uc.edu.evil.test";
export const NOT_UC_DOMAIN = "notuc.edu";

export const UC_STUDENTS = 120;
export const TEST_STATE_STUDENTS = 80;
export const DECOY_STUDENTS = 4;

export function p7StudentEmail(group: "uc" | "ts" | "evil" | "notuc", index: number): string {
  const domain = { uc: UC_STUDENT_DOMAIN, ts: TEST_STATE_DOMAIN, evil: EVIL_DOMAIN, notuc: NOT_UC_DOMAIN }[group];
  return `${P7_PREFIX}${group}-${index}@${domain}`;
}
