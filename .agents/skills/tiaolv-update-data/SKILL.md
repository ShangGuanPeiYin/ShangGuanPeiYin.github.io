---
name: tiaolv-update-data
description: 更新或检查本仓库燕云十六声装备调律器的大鹅家数据、公式、流派表格及 Excel 模板。用于同步上游、核实全流派一致性或数据更新后的发布验证，保留本站自研面板和 WebAssembly 引擎。
---

# 调律器数据更新

从仓库根目录运行。先核对 `git status --short --branch`、`git worktree list`、`git remote -v` 和 `git rev-parse HEAD`。按任务要求同步代码并读 `AGENTS.md`、`doc/tiaolv-local-customizations.md`。保护本地改动，不加载 Q7 数据，不在玩家正在使用的浏览器内测试。

## 获取并检查

需要 Python 3.10+、支持文件权限参数的 Node.js 20+ 和 Git。本次在 Node.js 24 验证。PowerShell 示例使用项目现有的 Python 环境，其他环境可改用对应的 Python 可执行文件。

```powershell
$python = (Resolve-Path 'tools/tiaolv-scan/.venv/Scripts/python.exe').Path
$tool = '.agents/skills/tiaolv-update-data/scripts/update.py'
& $python $tool fetch
```

`fetch` 只下载 [大鹅家公开静态文件](https://yysls-hello.cc/) 和公开配置，保存在 `logs/tiaolv-update-data/<时间>/source`。使用本次输出中的实际 Snapshot 路径。已有完整快照时可跳过下载。

```powershell
$source = 'logs/tiaolv-update-data/<本次时间>/source'
& $python $tool check $source
if ($LASTEXITCODE) { throw '检查未通过，请查看本次日志' }
```

- 首次遇到有变化的参考脚本时，命令会在执行参考代码前停止并显示文件与摘要。对照上一份已核验的同名文件，检查变化是否仅涉及数据、公式或预期的业务逻辑。特别检查 `pzdata*.js` 中数据以外的代码、`data.js` 与 `app.js` 的数值逻辑、`pzcalc.js` 与 `pzfast.js` 的参考计算。确认来源、行为和结构后，给本次 `check` 和 `apply` 追加 `--reviewed <本次摘要>`。不要自动回填摘要，无法确认安全性时停下并说明。
- 查看本次目录的 `generated.json`、`protected.json` 和各步骤日志。检查覆盖每个流派和表版本、两种裂石钧输出模式、不同心法和弓、承音、定音、面板和 Excel 输入，并对照原始计算输出及搜索评分。参考脚本仅用于离线抽取和核对。
- 对于旧版本、新流派、未知表结构、缺失模板、不支持的公式、数值差异或并发修改，保留失败日志和原站文件。报告具体表名、单元格或字段，另行修复后重新核对。不要跳过检查、放宽误差或拿参考执行器覆盖本站代码。

离线参考检查使用独立 Node 进程，限制读取目录，只有本地编译和生成测试基准时才分别授权写入暂存目录中的单个产物。面板数据抽取限时 30 秒，其余单步限时 5 分钟。Node 权限与 `vm` 仅用来降低误操作风险，无法安全运行不受信任的脚本。必须先检查来源和变化。

## 应用和验证

只要求检查时，到这里报告差异即可。要求更新时，在已核对差异且目标文件没有未提交修改后执行。

```powershell
& $python $tool apply $source
if ($LASTEXITCODE) { throw '更新未完成，请查看本次日志' }
& $python tests/dae/update-data-guards.py
node tools/tiaolv-compiler/build.mjs --check
node tests/dae/parity.mjs
```

`apply` 会重新在独立目录完成导入、编译、重新生成比对、原始脚本逐值对照和离线回归。无变化时不改站点。只有这些生成文件可以写回。

- `static/tools/yysls-tiaolv/assets/engines/dae/` 下的 `tables.js`、`manifest.json` 和本站编译器生成的 `fast-engine.js`。
- `static/tools/yysls-tiaolv/excels/dae/` 中当前版本清单引用的 `.xlsx`。
- 全部数值核对通过后生成的 `tests/dae/expected.json`。

不允许脚本覆盖手写源文件、引入参考站执行器或更改玩家存档。写回前后会校验生成文件、手写代码与暂存目录。如校验失败，只回滚本次写入且未被再次修改的文件。检查并发改动与日志中的备份后再试。过期模板不会自动删除。检查 `git status` 与实际差异，不要提交 `logs/`、上游脚本、玩家装备或本地路径。

## 发布前

按项目验证文档准备可被 Node 加载的 `playwright-core` 与 Chrome，必要时设置 `NODE_PATH`、`CHROME_PATH` 和 `PYTHON`。有改动时逐项检查退出状态，任一失败都停止发布。

```powershell
$env:PYTHON = $python
node tests/dae/browser-all.mjs
if ($LASTEXITCODE) { throw '浏览器核对失败' }
foreach ($test in Get-ChildItem tests/tiaolv -Filter '*.mjs') {
    node $test.FullName
    if ($LASTEXITCODE) { throw $test.Name }
}
```

再读一次定制清单。按 `AGENTS.md` 维护各脚本的资源版本与页面实际更新时间，执行 `hugo --gc --minify`、`git diff --check`。仅按本次授权和项目发布要求提交推送。核对远端提交、GitHub Pages 与线上资源，报告数据版本、流派和表数量、验证结果、提交号及页面更新时间。
