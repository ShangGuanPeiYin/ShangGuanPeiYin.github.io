# 调率站本地定制清单

> 编写日期：2026-11-08。代码基线：`fa6a1a9b9de81f81415e710f7131d6e827bc598f`。业务依据：本轮用户逐项确认。实现与验证状态见 [SRS](SRS.md) 和 [验证说明](verification.md)。

此清单重建并核对当前本地功能，服务上游更新保护。它描述当前实现，不把 [SRS](SRS.md) 中的期望差异宣称为现有能力。历史同名清单可从基线提交读取，原有修改历史由 Git 及 Codex 日志保留。

## 上游边界

大鹅家是唯一的数据、公式与模板来源。网页只使用本站的面板与 WASM 引擎。同步数据必须走[项目更新技能](../.agents/skills/tiaolv-update-data/SKILL.md)，保护 `tools/tiaolv-compiler/` 及所有手写引擎和前端代码。编译产物 `assets/engines/dae/fast-engine.js` 仅由本地构建生成。上游求值器仅用于离线对照，Q7 归档仅供历史复核。

装备存档结构在 `assets/js/equipment-schema.js`，计算契约在 `assets/js/engine-runtime-adapter.js`，配置、面板和伤害实现在 `assets/engines/dae/`。只传入方案覆盖后的有效装备、流派及配置。引擎无权写入装备库，既有承音装备按存档值读取，模拟满值需要显式选择。数值更新与对照方法见[计算流程](装备面板与毕业率计算流程.md)。

武库选项继续以「通用」存储自动跟随，`AppState.currentArmory` 始终传递实际生效的系别。旧方案中的本系视作自动，跨系选择保留并提示。只有角色级武库的旧存档仅为原流派的当前方案补值。切换、复制或恢复方案时，保护跨系提示和一键跟随按钮。主面板与分析复用 `UIManager.panelRows`，保留原始三率白值，格式化仅用于展示。

## 当前功能与保护位置

所有源文件链接见 [SDS](SDS.md)，以下按功能记录符号，便于定位。

| 本地能力 | 关键位置／依赖 | 更新保护要求 |
| --- | --- | --- |
| 等级、承音、金紫及流派记录 | app 的 handleSaveEquip；local 的 level-select 与迁移 | 保留120级与历史等级选项、真实与需承音区分；等级不限制转律 |
| OCR 与自动命名 | Tesseract、saveOcrResultsToAccount、buildAutoNameFromStats | 保留手动名称及批量入口，定音不参与普通词条命名 |
| 背包扫描试用版 | tools/tiaolv-scan、backpack-scan.js、backpack-scan.css、backpack-scanner.zip | 与八件 OCR 独立。保留玩家手动打开背包、MuMu 1080p 八件穿戴和背包合扫、1 主 4 副筛选（定音可选）、培养页右卡定位、录屏回放，气血最大值和御等按生存类占位。保持局部图片仅供复核、查重、按角色追加及转律位置写入；不覆盖穿搭。源码变更后执行 `python3 tools/tiaolv-scan/package.py` 重新打包，使用 `--check` 检查一致性 |
| 完整备份与旧格式兼容 | local 的 validateFullBackup、restoreFullBackup、schemaVersion=3 | 保留装备ID、角色/方案/转律/手动数据/回收站和校验回滚；当前保留备份外角色，不能声称已整体替换 |
| 云备份 | cloud-backup、Supabase 2.57.4、local 公共接口 | 保留登录、60000ms延迟、SHA256去重、latest/snapshots、条件更新、账号归属、remote_changed、before_restore保护 |
| 回收站 | equip-recycle-bin、YYSLSEquipRecycleBin | 15天保留，恢复只回库；清理、导出恢复及角色隔离一起检查 |
| 数量试算与面板试算 | local 的 allocateManualStatCounts、runManualStatMinCostFlow | 保留8主32副合法分配、动态上限、预设、修正项、输入模式结果隔离和最终面板渲染 |
| 弓诀与存档 | DaeConfig.common.BOW_NAMES、bow-select、renderBestBuildBowChecks | 五种弓使用上游属性。保持原有精准、会心、会意弓的存档键，主页与手动试算保留无弓诀。混合弓参与多选、配装和词条计算，切换角色或恢复备份后不丢失 |
| 角色面板与全部属性 | index.html、character-panel.js / .css、renderSchemeTransmutationSummary、tests/tiaolv/character-panel.mjs | 沿用 renderStats 的数值、方向与溢出类型。宽度达到 1640px 默认常驻右栏，1280px 起可在全部属性手动固定或收回，仅在本机记住选择。手机全屏查看，复用同一个 Excel 导出入口。模拟摘要可展开取消，失效转律自动展开 |
| 词条数量汇总与溢出显示 | renderBuildStatsSummary、renderHomeStatCountSummary、decoratePanelRateOverflow | 主页读取转律覆盖后装备；不含定音；统计数量与数值计算分工明确 |
| 转律位置 | normalizeZhuanlvStatus、commitZhuanlvFromModal | 全部装备默认参与，忽略旧 isTransmutable 标记。未指定位置为待转律，指定有效副词条为已转律；保存装备时提交状态，取消编辑不能提前写档 |
| 转律词库及目标过滤 | getTransmutationVariants、installTransmutationVariantFilter | 保留武器专属过滤/补齐、用户excludedTargets、原词条候选和副词条互斥 |
| 转律编辑实时刷新 | buildZhuanlvTargetView、readSubStatsByRow、resolveZhuanlvExcludedTargets | 使用当前表单；保留各槽位草稿排除目标；保存仍是单个选定位置 |
| 最佳配装与搜索条件 | bestBuildTransmutationMode、getBestBuildCacheKey、getTransmutationStateDigest | 保留三模式。角色、装备与转律排除项、弓诀、算法、流派限制、承音上限、高级设置和计算环境都参与缓存校验。未勾选弓时沿用当前弓，包括无弓诀。条件变化会停止旧任务并阻止应用旧方案。取消后只读查看同角色、同流派的上次完成结果。 |
| 最佳配装算法 | best-build-algorithms、createExhaustivePlan、renderBestBuildSearchSpace、legacy-exhaustive、遗传搜索 | 保留算法注册、承音阈值、弓多选、限制、取消与 Top20。遍历排除同一实体自配，未锁定的同类型双武器只取无序对。按承音预算逐层显示实物、承音、已转律、待转律、弓诀展开后的检查上限。进度和剩余时间计入跳过的分支，检查速度不计。保留主动切换入口，不自动改变搜索条件。遗传搜索从初始种群起更新候选数、代数与复核进度。 |
| 配装评分 | createSearchRate、YYSLSCalculation.createSearch、TiaolvEngine.scorer、calculateBuildRate | 两种搜索均按当前配置和弓建立独立评分器，使用与完整计算相同的表格输入。换装按槽位复用词条转换，保留原始累加顺序。终排用完整接口复核。每次更新逐流派、逐版本对照原始结果。 |
| 配装排序与去重 | compareBuilds、createGeneticPlan、getOriginalEquipId | 先按实体和承音安排保留最佳变体，未锁定的同类双武器互换只算一套。先比未舍入毕业率，再比新增承音件数、实际转律件数和顺序。遗传搜索按武器占用和承音额度生成合法候选，同批去重后评分，报告实际代数。 |
| 等效装备替换 | createBestBuildPools、createReplacementIndex、createBestBuildArchive、finalizeBestBuildCandidates、finalizeBuilds、renderBuildReplacements | 所有算法输出前在全部合法候选中查找相同实战词条，优先总等级高、实际转律少、新增承音少，遵守锁定、双武器互斥与承音额度。逐项复核面板和输出后按新实物去重补位，展示换件明细，应用时使用新实物和对应模拟设置。 |
| 方案模拟 | chengyinSelections、transmutationSelections、effectiveEquippedItems、applySchemeTransmutationSelections | 保存槽位和实物 ID，按满传律模拟需承音装备，已承音装备沿用实录值。应用时同步满定音。转律绑定来源词条，失效时提示并取消对应模拟。保留独立取消、备份校验和回收站引用清理。 |
| 流向与流派标签 | resolveEquipFlowType、matchesFlowTypeFilter、buildFlowTypeTagHtml、buildClassPillsHtml | 保留大小外均可语义，列表筛选不变成搜索隐含条件；颜色与全部流派区别保留 |
| Excel回填 | excel-export、ensureExcel | 等待对应模板就绪；导出使用当前大鹅家模板与有效方案；保留workbookPatch公式/下拉补丁和no-store模板请求 |
| 外观和选择器 | custom-selects、style.css、jianghu.css、jianghu-equipment.css、jianghu-dialogs.css、jianghu-editor.css、jianghu.js | 保留 J 版固定穿搭栏、独立滚动卡片与手机穿搭面板，保留承音文字着色、等宽数字、结果统计位置及标签样式 |
| 页内分析与结果 | GradModal、jianghu-analysis.css、jianghu-build、jianghu-manual、jianghu-advice 的脚本和样式 | 顶栏直接切换配装、毕业率、转律与装备库，保留装备库滚动位置。分析时点击穿戴栏只能查看或选择装备，切换角色和流派后重新计算，六个分析视图与最终面板均在页内显示 |

## 必须一起维护的链路

1. 页面 script 标签 → bootstrap/adapter → local扩展/算法注册 → app → Supabase/云备份/导出；不能因资源同步打断顺序。
2. 转律表单 → 装备转律位置档案 → 候选过滤 → 物理装备互斥 → 方案覆盖 → 面板分析 → 备份恢复。
3. 装备变化与转律模式变化 → 搜索缓存摘要与失效 → 显示结果；不要复用不匹配的缓存。
4. local 的备份公共API → cloud 的恢复前保护 → 恢复完成通知；保留当前接口，不借文档更新改变恢复语义。

## 已移除功能与验证

保持引擎切换与第二套 Assistant 引擎入口缺席。保持转律 CD 功能、旧第三状态和旧目标编辑入口不回归；保留旧数据清理迁移。不要从历史资料恢复这些功能。

修改前后按 [验证说明](verification.md) 执行相关回归测试。字符串检查只能证明保护标记存在，运行正确性仍需针对性验证。最佳配装验证见 V-02 至 V-04、V-07、V-08、V-10、V-15 与 V-16。装备库判重和整体恢复的其他差异仍见 SRS。

## 历史记录（Q7 时期）

### 2026-11-11 同步保护补充

Q7快照更新至2026年11月10日21:19:51。仅为兼容上游新增破竹樽第四心法，向本地excel-export移植工作簿公式/下拉补丁；保持Q7模板路径与ensureExcel保护。app.min.js、local-customizations.js及其全部本地功能保持原样。新增Excel补丁单元回归和浏览器真实工作簿验收，详见[验证说明](verification.md)。


### 2026-11-12 同步保护补充

同步2026年11月11日19:14:56快照，新增鸣金虹（流枫）输出版本。app.min.js、local-customizations.js和excel-export.js均未修改，本地搜索、转律、备份与Excel补丁链路保留；赛季抗性仍2.45。
