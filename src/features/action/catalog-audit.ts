/** Strict audit input and locale-independent ordering, shared by the offline audit only. */
import { csvRecords } from "@/features/atlas/onet-import";
export function auditSourceRows(input: string) {
  return csvRecords(input, ["O*NET-SOC Code", "Element ID", "Element Name", "Scale ID", "Data Value", "Recommend Suppress", "Not Relevant"]);
}
export type AuditPair = { name: string; im?: number; lv?: number; imRef?: string; lvRef?: string };
const fixedCompare = (a: string, b: string) => a < b ? -1 : a > b ? 1 : 0;
export function compareAuditCandidates(a: [string, AuditPair], b: [string, AuditPair]): number {
  return b[1].im! - a[1].im! || b[1].lv! - a[1].lv! || fixedCompare(a[1].name,b[1].name) || fixedCompare(a[0],b[0]);
}
