# A — Hydrogen 逐项回复（待新 SHA 复审）

原审查 A=156cd294d482dca22b5e959da7e6032d4d3a76d8，结论 CONDITIONAL PASS；不将其改写为新版本 PASS。

- A-3 CSV：独立 auditSourceRows 要求全部 7 列，逐列缺失回归；审计与构建均不接受缺失的 Element Name / Recommend Suppress / Not Relevant。
- A-3 排序：固定 code-unit 名称比较，最后用 skill ID 打破平局，测试大小写/非 ASCII 与输入反序；不再调用 localeCompare。
- A-3 注释：builder 的四份必填 CSV、两个位置参数与三份输出一致；seed helper 明确仅构造 O*NET 行、拒绝 founder skill mapping，不授予数据库覆盖权限。
- A-1：founderSignoff=pending、13 个缺口与全目录 seed 阻断保留。111/13 eligibility 仍为未启用提案，等待 Ziang/Peter 合同批准。
- A-2：完整 preflight 的 exit 3 继续如实记录；未获 push/PR/seed 授权。

复现与源 hash 证据、目录 LF hash、原始报告及最终测试结果见新复审包。生成数据没有手工补造。没有 Neon、真实 seed、付费 AI 或远端发布。
