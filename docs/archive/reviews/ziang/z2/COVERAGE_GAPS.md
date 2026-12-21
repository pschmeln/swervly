# O*NET 31.0：13 个职业覆盖缺口审计

审计日期：2026-12-10。仅审计，不修改目录、阈值或目标等级。源记录编号为 CSV 数据记录序号（不含表头；不是物理行号）。

规则保持：IM ≥ 3.5、有效且未 suppressed 的 LV、LV 不为 Not Relevant；每职业最多 15 项。Technology Skills 无 IM/LV，不能补造等级。

## 来源与复现

官方版本入口：https://www.onetcenter.org/database.html；下载路径固定为 https://www.onetcenter.org/dl_files/database/db_31_0_csv/<文件名>。

| 文件 | 字节 | SHA-256 |
| --- | ---: | --- |
| essential_skills.csv | 2328135 | 68c4d31d8c55077238395dca40cc4e6d32e6a608b5474bb8264b1f98ae415bd7 |
| transferable_skills.csv | 6081245 | f17d0419e818a3bf2f55076510c76c4aef01cc8f5aee2670d2f44f6f44ac60f7 |
| knowledge.csv | 8013560 | 88092e17d16096cdebe292fee4389deb460edda24ae8b4637212c69c71562f55 |
| content_model_reference.csv | 235856 | 370033744006dbd5df048431d42a402f6741a00a229b6d0f4e4f4249b6399c04 |
| occupation_data.csv | 268030 | a09eae1d6609686e44e05b7290993a1c8b523d8ca224bc0eedc194c855c3ee02 |

复现：`npx tsx scripts/audit-occupation-skill-coverage.ts <31.0源目录> <新报告路径>`。比较结果应完全一致。

## 分类与处理建议

10 个职业属于阈值短表：源数据存在，解析器没有漏掉达标项。建议保留 3.5 规则并由 Ziang/Peter 签核 3–7 项的职业例外；不自动降低阈值。下表低于阈值的候选仅供比较，未经批准不能进入目录。

3 个职业在这三个官方 IM/LV 文件中无记录。O*NET OnLine 将其列为资料尚未完整的职业。保留空技能列表及 skills_not_ready；继续提供既有非 AI Action 路径。不得借用相邻职业或臆造技能。

### 13-2051.00 Financial and Investment Analysts — 0 项

分类：源数据缺失；IM/LV 原始记录 0 条。阻止技能项目生成，等待官方资料或另经双方批准的来源。

官网：https://www.onetonline.org/link/summary/13-2051.00

### 13-2054.00 Financial Risk Specialists — 0 项

分类：源数据缺失；IM/LV 原始记录 0 条。阻止技能项目生成，等待官方资料或另经双方批准的来源。

官网：https://www.onetonline.org/link/summary/13-2054.00

### 15-1251.00 Computer Programmers — 7 项

分类：阈值短表；IM/LV 原始记录 136 条。建议签核短表例外。

官网：https://www.onetonline.org/link/summary/15-1251.00

| 未达阈值的真实候选 | Element ID | IM / LV | IM 源记录 | LV 源记录 |
| --- | --- | --- | --- | --- |
| Engineering and Technology | 2.C.3.b | 3.47 / 4.15 | knowledge.csv#7477 | knowledge.csv#7478 |

补到 8 项至少需把该职业 IM 门槛降至 3.47。这会改变既定筛选规则，当前不采用。

### 17-3013.00 Mechanical Drafters — 5 项

分类：阈值短表；IM/LV 原始记录 136 条。建议签核短表例外。

官网：https://www.onetonline.org/link/summary/17-3013.00

| 未达阈值的真实候选 | Element ID | IM / LV | IM 源记录 | LV 源记录 |
| --- | --- | --- | --- | --- |
| Computers and Electronics | 2.C.3.a | 3.45 / 3.87 | knowledge.csv#11765 | knowledge.csv#11766 |
| Critical Thinking | 2.A.2.a | 3.38 / 3.62 | essential_skills.csv#3573 | essential_skills.csv#3574 |
| Operations Analysis | 2.B.3.a | 3.38 / 3.12 | transferable_skills.csv#8915 | transferable_skills.csv#8916 |

补到 8 项至少需把该职业 IM 门槛降至 3.38。这会改变既定筛选规则，当前不采用。

### 17-3025.00 Environmental Engineering Technologists and Technicians — 7 项

分类：阈值短表；IM/LV 原始记录 136 条。建议签核短表例外。

官网：https://www.onetonline.org/link/summary/17-3025.00

| 未达阈值的真实候选 | Element ID | IM / LV | IM 源记录 | LV 源记录 |
| --- | --- | --- | --- | --- |
| English Language | 2.C.7.a | 3.42 / 3.83 | knowledge.csv#12191 | knowledge.csv#12192 |

补到 8 项至少需把该职业 IM 门槛降至 3.42。这会改变既定筛选规则，当前不采用。

### 19-4042.00 Environmental Science and Protection Technicians, Including Health — 6 项

分类：阈值短表；IM/LV 原始记录 136 条。建议签核短表例外。

官网：https://www.onetonline.org/link/summary/19-4042.00

| 未达阈值的真实候选 | Element ID | IM / LV | IM 源记录 | LV 源记录 |
| --- | --- | --- | --- | --- |
| Chemistry | 2.C.4.c | 3.48 / 4.27 | knowledge.csv#15871 | knowledge.csv#15872 |
| English Language | 2.C.7.a | 3.48 / 3.82 | knowledge.csv#15887 | knowledge.csv#15888 |

补到 8 项至少需把该职业 IM 门槛降至 3.48。这会改变既定筛选规则，当前不采用。

### 19-4044.00 Hydrologic Technicians — 0 项

分类：源数据缺失；IM/LV 原始记录 0 条。阻止技能项目生成，等待官方资料或另经双方批准的来源。

官网：https://www.onetonline.org/link/summary/19-4044.00

### 19-4099.01 Quality Control Analysts — 7 项

分类：阈值短表；IM/LV 原始记录 136 条。建议签核短表例外。

官网：https://www.onetonline.org/link/summary/19-4099.01

| 未达阈值的真实候选 | Element ID | IM / LV | IM 源记录 | LV 源记录 |
| --- | --- | --- | --- | --- |
| Active Listening | 2.A.1.b | 3.38 / 3.75 | essential_skills.csv#4943 | essential_skills.csv#4944 |

补到 8 项至少需把该职业 IM 门槛降至 3.38。这会改变既定筛选规则，当前不采用。

### 29-2012.00 Medical and Clinical Laboratory Technicians — 6 项

分类：阈值短表；IM/LV 原始记录 136 条。建议签核短表例外。

官网：https://www.onetonline.org/link/summary/29-2012.00

| 未达阈值的真实候选 | Element ID | IM / LV | IM 源记录 | LV 源记录 |
| --- | --- | --- | --- | --- |
| Education and Training | 2.C.6 | 3.49 / 3.94 | knowledge.csv#28425 | knowledge.csv#28426 |
| Computers and Electronics | 2.C.3.a | 3.45 / 4.34 | knowledge.csv#28397 | knowledge.csv#28398 |

补到 8 项至少需把该职业 IM 门槛降至 3.45。这会改变既定筛选规则，当前不采用。

### 43-3031.00 Bookkeeping, Accounting, and Auditing Clerks — 3 项

分类：阈值短表；IM/LV 原始记录 136 条。建议签核短表例外。

官网：https://www.onetonline.org/link/summary/43-3031.00

| 未达阈值的真实候选 | Element ID | IM / LV | IM 源记录 | LV 源记录 |
| --- | --- | --- | --- | --- |
| Mathematics | 2.A.1.e | 3.38 / 3.38 | essential_skills.csv#11669 | essential_skills.csv#11670 |
| English Language | 2.C.7.a | 3.36 / 3.21 | knowledge.csv#38525 | knowledge.csv#38526 |
| Economics and Accounting | 2.C.1.c | 3.35 / 3.34 | knowledge.csv#38483 | knowledge.csv#38484 |
| Active Listening | 2.A.1.b | 3.25 / 3.75 | essential_skills.csv#11663 | essential_skills.csv#11664 |
| Reading Comprehension | 2.A.1.a | 3.25 / 3.75 | essential_skills.csv#11661 | essential_skills.csv#11662 |

补到 8 项至少需把该职业 IM 门槛降至 3.25。这会改变既定筛选规则，当前不采用。

### 51-4061.00 Model Makers, Metal and Plastic — 7 项

分类：阈值短表；IM/LV 原始记录 136 条。建议签核短表例外。

官网：https://www.onetonline.org/link/summary/51-4061.00

| 未达阈值的真实候选 | Element ID | IM / LV | IM 源记录 | LV 源记录 |
| --- | --- | --- | --- | --- |
| Quality Control Analysis | 2.B.3.m | 3.25 / 3.38 | transferable_skills.csv#39035 | transferable_skills.csv#39036 |

补到 8 项至少需把该职业 IM 门槛降至 3.25。这会改变既定筛选规则，当前不采用。

### 51-4062.00 Patternmakers, Metal and Plastic — 5 项

分类：阈值短表；IM/LV 原始记录 136 条。建议签核短表例外。

官网：https://www.onetonline.org/link/summary/51-4062.00

| 未达阈值的真实候选 | Element ID | IM / LV | IM 源记录 | LV 源记录 |
| --- | --- | --- | --- | --- |
| Operation and Control | 2.B.3.h | 3.25 / 3 | transferable_skills.csv#39077 | transferable_skills.csv#39078 |
| Operations Monitoring | 2.B.3.g | 3.12 / 3.12 | transferable_skills.csv#39075 | transferable_skills.csv#39076 |
| Quality Control Analysis | 2.B.3.m | 3.12 / 3.12 | transferable_skills.csv#39085 | transferable_skills.csv#39086 |

补到 8 项至少需把该职业 IM 门槛降至 3.12。这会改变既定筛选规则，当前不采用。

### 51-6092.00 Fabric and Apparel Patternmakers — 5 项

分类：阈值短表；IM/LV 原始记录 136 条。建议签核短表例外。

官网：https://www.onetonline.org/link/summary/51-6092.00

| 未达阈值的真实候选 | Element ID | IM / LV | IM 源记录 | LV 源记录 |
| --- | --- | --- | --- | --- |
| Education and Training | 2.C.6 | 3.38 / 3.5 | knowledge.csv#53307 | knowledge.csv#53308 |
| Active Listening | 2.A.1.b | 3.38 / 3.38 | essential_skills.csv#16143 | essential_skills.csv#16144 |
| Judgment and Decision Making | 2.B.4.e | 3.25 / 3 | transferable_skills.csv#40387 | transferable_skills.csv#40388 |

补到 8 项至少需把该职业 IM 门槛降至 3.25。这会改变既定筛选规则，当前不采用。

## 人工决定

- Ziang：逐职业确认上述例外、技能名称和 LV→目标等级映射，签核 claude/SKILLS_REVIEW.md。
- Peter + Ziang：若改变 8 项最低数量或 3.5 门槛，先批准契约变更；生成物大于 400 行须单独批准发布例外。
- 无原始技能数据的三个职业必须保留阻塞，直至来源与映射获批准；本报告不构成该批准。
