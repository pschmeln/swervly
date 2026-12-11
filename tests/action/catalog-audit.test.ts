import { describe, expect, it } from "vitest";
import { auditSourceRows, compareAuditCandidates, type AuditPair } from "@/features/action/catalog-audit";
import { occupationSkillSeedRows } from "@/features/action/skill-seed";
const columns=["O*NET-SOC Code","Element ID","Element Name","Scale ID","Data Value","Recommend Suppress","Not Relevant"];
describe("offline audit strict CSV and reproducible ranking",()=>{
  it.each(columns)("rejects a missing required column: %s",column=>{
    expect(()=>[...auditSourceRows(columns.filter(c=>c!==column).join(",")+"\n")]).toThrow();
  });
  it("accepts a valid header and preserves actual source fields",()=>{
    const rows=[...auditSourceRows(columns.join(",")+'\n17-2141.00,2.A.1.e,Mathematics,IM,3.47,N,N\n')];
    expect(rows[0]["Element Name"]).toBe("Mathematics");
    expect(rows[0]["Data Value"]).toBe("3.47");
  });
  it("uses fixed code-unit name ordering and explicit ID ties independent of input order",()=>{
    const pairs:[string,AuditPair][]=[["b",{name:"A",im:3,lv:4}],["a",{name:"A",im:3,lv:4}],["c",{name:"a",im:3,lv:4}],["d",{name:"Ä",im:3,lv:4}]];
    expect([...pairs].sort(compareAuditCandidates).map(p=>p[0])).toEqual(["a","b","c","d"]);
    expect([...pairs].reverse().sort(compareAuditCandidates)).toEqual([...pairs].sort(compareAuditCandidates));
  });
  it("refuses founder mappings even if a caller puts them in the known set",()=>{
    expect(()=>occupationSkillSeedRows({"occ:onet:17-2141.00":[{skillId:"founder:x",importance:4,targetLevel:3}]},new Set(["founder:x"]))).toThrow("Only O*NET");
  });
});
