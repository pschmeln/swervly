# Z2 A — Catalog review and proposed eligibility (not activated)

Base: main f124bfded20f0866a1655ed315fd8a47e38c398b (P3/#99).
This candidate contains catalog/source validation only. It creates no schema, runtime routes or database writes.

## Reproduction
Use the exact O*NET 31.0 source hashes and builder arguments in claude/OCCUPATION_SKILLS_SOURCE.json and COVERAGE_GAPS.md. Generated src/content/occupation-skills.ts is separate from handwritten scripts/tests. Compare LF-normalized SHA-256 and repeat generation byte-for-byte. Current catalog SHA-256: 70a531462c9d735db5fe44608d3ed1fafffbfb56aa19fb4b84ce72439f0d4ea3.

## Proposal requiring Ziang + Peter approval
111 of 124 visible occupations meet the unchanged 8–15 reviewed skills requirement. Propose a hash-bound, explicit occupation allowlist for those 111 only. The 13 gaps remain disabled for skill projects; legacy Action remains available. Three have no source IM/LV records; ten have 3–7 qualifying skills. Do not lower IM >= 3.5, borrow other occupations, fabricate target levels, or fill missing skills using Technology Skills without IM/LV.

This document does not implement eligibility, approve short-list exceptions, change product contracts, or authorize seed. assertCatalogReady still requires every visible occupation to meet 8–15 and matching human signoff; current whole-catalog seed remains blocked. A future contract-approved implementation must bind source/catalog/allowlist hashes and test disabled occupations before any writes.

## Review and rollback
Review original CSV provenance, suppression/Not Relevant handling, fixed ranking, duplicate conflict rejection and reproducibility. No independent PASS is claimed. Reverting this candidate removes static preparation only; no database rollback applies. Large generated data and sensitive scripts/content still require publication approval. B adds the entire migration; C depends on A+B for runtime/catalog consumption. No Z3–Z7 code is included.
