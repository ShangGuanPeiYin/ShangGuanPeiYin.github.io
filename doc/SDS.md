# 软件设计说明：当前实现

> 编写日期：2026-11-08。代码基线：`fa6a1a9b9de81f81415e710f7131d6e827bc598f`。业务依据：本轮用户逐项确认。实现与验证状态见 [SRS](SRS.md) 和 [验证说明](verification.md)。

计算和搜索部分已于 2026 年 12 月 27 日更新。11 月的 Q7 快照记录保留在文末，供历史复核。当前数值链路见[计算流程](装备面板与毕业率计算流程.md)，需求见 [SRS](SRS.md)。

## 模块与加载

| 源文件 | 当前职责与定位符号 |
| --- | --- |
| [index.html](../static/tools/yysls-tiaolv/index.html) | DOM、脚本顺序、查询版本与页面更新时间 |
| [engine-bootstrap.js](../static/tools/yysls-tiaolv/assets/js/engine-bootstrap.js) | 加载 `dae` 目录内的静态数据和本站自研模块 |
| [engine-runtime-adapter.js](../static/tools/yysls-tiaolv/assets/js/engine-runtime-adapter.js) | 提供 YYSLSCalculation 的 calculate、calculatePanel、calculateFromPanel、exportClassInputData、createSearch 等接口 |
| [面板规则与数据映射](../static/tools/yysls-tiaolv/assets/engines/dae/model.js)、[面板输入](../static/tools/yysls-tiaolv/assets/engines/dae/panel.js) | 按流派、版本及配置汇总原始属性，转换为面板或工作簿输入 |
| [公式编译器](../tools/tiaolv-compiler/)、[生成物](../static/tools/yysls-tiaolv/assets/engines/dae/fast-engine.js)、[输出适配](../static/tools/yysls-tiaolv/assets/engines/dae/damage.js) | 构建时解析公式、生成 WASM，浏览器按表初始化、计算毕业率或全量输出 |
| [app.min.js](../static/tools/yysls-tiaolv/assets/js/app.min.js) | AppState、UIManager、GradModal；装备、方案和搜索主流程 |
| [local-customizations.js](../static/tools/yysls-tiaolv/assets/js/local-customizations.js) | 备份校验恢复、转律扩展、数量分配、显示及历史迁移 |
| [best-build-algorithms.js](../static/tools/yysls-tiaolv/assets/js/best-build-algorithms.js) | 算法注册、品质候选去重、遗传核心 |
| [equip-recycle-bin.js](../static/tools/yysls-tiaolv/assets/js/equip-recycle-bin.js) | 角色级回收站、15 天保留 |
| [cloud-backup.js](../static/tools/yysls-tiaolv/assets/js/cloud-backup.js) | 登录、摘要、延迟上传、冲突和快照 |
| [excel-export.js](../static/tools/yysls-tiaolv/assets/js/excel-export.js) | 当前数据回填工作簿并下载 |

页面先加载装备存档结构和 bootstrap。bootstrap 依次加载 `tables`、`model`、`config`、`panel`、`fast-engine`、`damage`，再由运行时适配器向业务模块提供统一接口。第三方计算站点无需联网访问。

数据命名空间 `YYSLS_ACTIVE_ENGINE = "dae"` 保持存档兼容。运行库和计算表位于 `assets/engines/dae/`，工作簿位于 `excels/dae/`。编译器根据每张表的输出坐标构造依赖图，对常量求值并复用有相同运算和操作数顺序的表达式，保留浮点运算次序。生成的 WASM 模块内嵌在 `fast-engine.js`，由 `TiaolvEngine` 按表惰性实例化。入口 `scorer` 固定表格并返回初筛回调，`calculate` 返回全部结果。两条路径都使用同一张表的双精度毕业率计算。手写源码和生成文件边界见[项目技能](../.agents/skills/tiaolv-update-data/SKILL.md)。

## 数据流

```mermaid
flowchart TD
  A[当前角色装备与方案] --> B[应用有效模拟与计算环境]
  B --> C[本站面板生成未舍入属性]
  C --> D[自研 WASM 计算对应流派版本的输出]
  D --> E[秒伤与毕业率]
  A --> F[候选过滤及承音转律变体]
  F --> G[搜索 满定音 条件检查]
  G --> C
  E --> H[排序 去重 结果显示]
```

`updateStats` 和分析初始化使用 `applySchemeTransmutationSelections` 获取有效装备。该函数返回装备与 invalid 清单，检查装备是否存在、转律位置及目标。扩展层 `installTransmutationVariantFilter` 包装主脚本候选函数，加入武器词库修正和用户排除目标；因此只读主脚本不足以判断完整过滤规则。

## 数据契约与存储

| 数据 | 当前表示 |
| --- | --- |
| 装备 | id、slotId、weaponTypeId、name、level、isChengyin、isPurple、availableClasses、flowType、mainStat、subStats、dingyinStat；词条含 type、value，部分有 isPercent |
| 搜索变体 | 合成 id 含 `_chengyin` 或 `_trans_`；getOriginalEquipId 归并实体，转律元数据含 sourceEquipId、subStatIndex、fromStat、toStat、planned |
| 方案 | 八槽位装备 ID 或空位，加 name、bowType、setType、flowVersion、xinfa、earlySeasonBonus、PVPMode、loanDingyin、loanDingyinValue、classInputOverrides、armory、advancedSettings、transmutationSelections |
| 转律档案 | 角色级映射；active 状态含 subStatIndex、excludedTargets、modelVersion（当前 3），没有槽位记录表示位置未定。旧存档的 isTransmutable 字段已忽略 |
| 方案转律覆盖 | sourceEquipId 为键，保存 subStatIndex、targetStat、planned；不持久化原词条身份 |
| 完整备份 | kind=`yysls-tiaolv-full-backup`、schemaVersion=3、accounts、lastSelectedAccount；每个角色含 equipData、recycleBinData、simulatorData、zhuanlvData、manualGradData |

角色列表键为 `game_account_list`；装备与方案分别使用 `game_equip_data_角色名`、`game_sim_data_角色名`；转律使用 `zhuanlv_status_角色名`；回收站使用 `game_equip_recycle_bin_角色名`；手动表单使用 `grad_manual_form_v2_` 前缀。云元数据以 `tiaolv_cloud_` 为前缀。完整备份不会把可重建计算缓存作为档案权威。

`validateFullBackup` 接受 schema 3 和 2，角色名与装备 ID 查重、装备清洗、方案字段白名单及引用处理后返回规范化账户。旧单角色 JSON 走独立兼容入口。`cloneSafeJson` 检查非有限数字、危险对象键和嵌套深度（30）；这些校验不证明云端 RLS 配置正确。

## 搜索流程与参数

原始仓库 → 部位／武器／流派与显式条件过滤 → 阈值承音候选 → 转律候选与实体互斥 → 满定音计算 → 等效替换与完整复核 → 去重补位与排序 → 最多 20 套。`bestBuildCacheKey` 及转律摘要隔离不同条件。

算法注册对象包含 id、name、description、search(context)，公开到 `YYSLSBestBuildAlgorithms`。遗传核心 `GENETIC_DEFAULTS` 当前为：4 岛、每岛种群 64、最多 40 代、精英 8、锦标赛 4、交叉率 0.85、变异率范围 0.12～0.35、每 5 代迁移 4 个、停滞阈值 10 代、档案容量 200。这些是源码默认设置，不是实际每次必定运行的代数，也不是强化学习训练或 checkpoint 参数。

每次搜索通过 `createBestBuildPools` 生成合法候选。`createReplacementIndex` 复用满定音装备，按部位、武器类型、金紫、定音和主副词条多重集分组。每种弓分别建立 `createSearch` 评分器，按槽位复用已转换的装备词条。遍历和遗传搜索使用 `createBestBuildArchive` 保留至多 200 个不同实物与承音安排。存在等效装备时，额外按等效组代表保留至多 40 个后备候选，仅在合并后不足 20 套时复核补位。

`runBestBuildAlgorithm` 通过 `finalizeBestBuildCandidates` 统一处理入围方案。外部注册算法的输出按 ID 回查合法候选并重算，核对武器占用、承音额度、弓诀、词条数量与面板限制。`finalizeBuilds` 按槽位和承音额度进行动态规划，保留锁定位置并排除同一武器重复占用。逐级优先实物总等级更高、实际转律更少、需承音更少、改动更少的搭配。相同候选与弓诀复用完整评分。面板、毕业率、伤害、DPS 或 RDPS 有差异时，改用相同词条顺序的候选复核，仍有差异则保留原方案。

替换后重建实物 ID、承音与转律明细并去重。按未舍入毕业率降序、需承音件数升序、实际转律件数升序和首次顺序排序。取消时检查 `bestBuildCancelled`，丢弃本次中间结果，同角色同流派的上次完成结果仅供查看。

## 方案应用与重载

```mermaid
flowchart LR
  A[搜索结果] --> B[按原始 ID 查装备库]
  B --> C[内存承音副本与转律覆盖]
  C --> D[主面板计算]
  C --> E[保存装备 ID 与方案设置]
  E --> F[重载时查当前装备库]
```

`applyBuild` 通过原始 ID 关联装备，方案中单独存储承音、转律和满定音设置。重载后按最新原始装备叠加仍有效的模拟项，再调用本地计算接口。

## 云备份与恢复现状

```mermaid
flowchart TD
  A[本地档案变化] --> B[延迟与 SHA256 摘要]
  B --> C{云端基线是否冲突}
  C -->|是| D[暂停自动覆盖 用户选择]
  C -->|否| E[条件更新 latest 与快照]
  F[备份恢复请求] --> G[格式与结构校验]
  G --> H[确认与恢复前保护]
  H --> I[当前实现覆盖同名角色 保留其他角色]
  I --> J{写入成功}
  J -->|否| K[恢复已触及键的旧值]
  J -->|是| L[刷新状态]
```

云端使用 backup_latest 与 backup_snapshots；自动备份延迟 60000 ms，自动快照间隔 30 分钟，历史数量上限 20。通过摘要、条件更新、remote_changed 和账号归属保护避免静默覆盖。云恢复先执行 protectLocalBeforeRestore，再调用共享 restoreFullBackup。服务端表约束、权限策略、真实多设备竞争本次未验证。

当前 restoreFullBackup 合并角色列表并覆盖同名角色，触及键写入失败时回滚；缺失引用可能清理并警告。它不是用户要求的整体替换，也不等于本地成功恢复后有可撤回快照。目标行为见 SRS-DATA-002～004。

## 2026-11-11 Q7快照与Excel导出增量

上游快照为2026年11月10日21:19:51，15个输出版本保持不变，8份模板更新4.0与新基准。Q7 WASM SHA256为 `881f10a3f2d393d06612a2080157a3e3ad2438f351b269594aeaa8450f2659fc`。赛季抗性仍为本地2.45，上游2.15，其他数值按快照同步。

`exportClassInputData`新增`workbookPatch`（来自元数据flowWorkbookPatches）。以前导出器只回填fields/kinds/cells/values，现在同时按sheet分组应用formulas与validations；破竹樽为13项公式和2项下拉补丁，新增第四心法写入期望!E24。只含校验补丁的RD工作表也必须写回。替换公式时删除旧缓存值，保留自动重算标记；模板请求使用no-store，避免同名4.0模板缓存过时。模板源文件保持上游字节一致，补丁仅作用于下载副本。

保留本地`excels/q7/`路径和`ensureExcel`等待，未覆盖上游前端、未修改装备库、方案、搜索和备份行为。导出XML测试证明输入/公式/下拉回填正确；不等价于在Excel或WPS中重算全表并验证其最终数值。

## 2026-11-11 云备份登录反馈修复

`cloud-status`从仅登录后显示的`cloud-logged-in`内部移至登录表单之后的公共区域。登录流程和认证配置不变，未登录时也能看见空输入、进行中、凭据错误、网络失败及SDK缺失提示。自动备份、冲突保护与恢复语义未改。现场发现认证项目域名无法解析；需要在Supabase控制台核对项目状态，不能把前端反馈修复当作服务端已恢复。


## 2026-11-12 Q7快照更新

上游快照2026年11月11日19:14:56，输出版本15→16，新增鸣金虹（流枫）；WASM SHA256为 `0ad22a524ef4d8d65ccf83bca3bca02207ba0f38d48f03f3969e13a785175ab5`。运行时除资源版本变化外与上版一致；元数据、字符串、模板保持上游原字节，配置按上游新增两种流枫版本的心法规则，赛季抗性仍2.45。破竹樽Excel补丁与本地导出器不变，应用与定制脚本未修改。
