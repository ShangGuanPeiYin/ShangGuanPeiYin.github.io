# Project Agent Instructions

This is a Hugo + Blowfish static blog. The live site is published through GitHub Pages.

## Publishing after edits

Publish successful edits unless the user asks for analysis only or no publication. Verify main, the expected origin, a clean index and matching remote HEAD. Build with `hugo --gc --minify`. Stop on failure. Review each hunk, stage only exact task files, commit and push to origin/main. Verify the remote commit, Actions and the live page separately.

## Safety

- Do not use destructive git commands.
- Do not reset or discard user changes.
- If unrelated changes already exist, mention them and stage only task-related files.
- If the user explicitly asks not to publish, build or test locally but do not commit or push.

## ArkMates 官网

每次 ArkMates 发布后，先核对 GitHub 最新正式版的 8 个安装包和夸克网盘的 3 个独立文件夹（Windows 2 个、macOS 4 个、Ubuntu 2 个）。按本机 ArkMates 仓库的 `skills/update-quark-downloads/SKILL.md` 操作。每个安装包单独创建一个夸克文件分享。验证 8 个访客页面各自仅显示一个正确文件后，再同步 `content/arkmates/index.md` 的 version 和 [quark] 下的 8 条独立文件链接。按系统、架构、格式显示 8 个下载按钮，禁止用文件夹链接代替。两处版本号以网盘已验证版本为准。保留 GitHub 源码和 Releases 直接下载入口。维护时设置 maintenance = true。先执行 `hugo --gc --minify`，再运行 `node --test tests/arkmates-downloads.test.cjs`，按上方流程发布并核对线上入口。Mac 使用免费临时签名，不宣称已获 Apple 公证。

## Tiaolv calculator engine

The live tool has one locally developed calculator. The only source of numerical data, formulas and templates is 大鹅家 (`https://yysls-hello.cc/`). Use the project skill [.agents/skills/tiaolv-update-data/SKILL.md](.agents/skills/tiaolv-update-data/SKILL.md) for each data update. Preserve the handwritten compiler and runtime in `tools/tiaolv-compiler/`, the local panel, adapter, search and UI. Never replace them with upstream code. Upstream scripts are offline references only.

The `dae` namespace identifies the data and preserves saved settings. The browser uses the locally compiled `assets/engines/dae/fast-engine.js`. Rebuild this file from the verified tables with the local compiler. Stop publication on unsupported formulas, changes outside the data update allowlist or any mismatch with the reference.

Preserve `study/q7/`, `assets/engines/q7/`, `assets/wasm/q7/` and `excels/q7/` for historical reference. Do not load Q7 in production.

## Local app and customization preservation

`static/tools/yysls-tiaolv/` is a locally maintained application. Never overwrite its frontend files from the reference site. Before and after any Tiaolv edit, read and preserve the local customization inventory `doc/tiaolv-local-customizations.md`.

Pay special attention to preserving:

- `static/tools/yysls-tiaolv/assets/js/local-customizations.js`;
- the `index.html` script tag that loads `local-customizations.js`;
- local customizations embedded in `app.min.js`: equipment levels, JSON import/export, max-needed-Chengyin filtering, `(承音)` / `(需承音)` distinction, needed-Chengyin count display, Top20 best-build results, `renderBuildStatsSummary` call, cancel-search support, stats text above border line.
- best-build transmutation integration: three search modes, `getOriginalEquipId` physical-equipment mutual exclusion, transmutation-aware cache digest, Chengyin-state Top20 deduplication, result metadata, and non-destructive `transmutationSelections` scheme overlays.
- the cross-file transmutation chain: `index.html` mode/summary controls, `app.min.js` search and scheme calculation, `local-customizations.js` backup validation, and reverse guards that keep the removed transmutation-CD feature absent.

After editing the Tiaolv tool, run:

```bash
for test_file in tests/tiaolv/*.mjs; do node "$test_file" || exit 1; done
```

## Tiaolv tests

- For engine or data changes, check reproducibility with `node tools/tiaolv-compiler/build.mjs --check`. Against the reviewed source snapshot run `node tools/tiaolv-compiler/verify.mjs <source>` and `node tests/dae/parity.mjs <source> --random 10`. Verify every flow and table version before updating saved expected values.
- Run `node tests/dae/parity.mjs` for saved references and `node tests/dae/browser-all.mjs` for browser and XLSX verification. See [doc/verification.md](doc/verification.md) for scope and prerequisites.
- `tests/q7/` covers archived assets only.
- Frontend app regression tests live in `tests/tiaolv/`.

## Tiaolv JS version tags

**每次推送涉及调率站前端文件时，必须同时完成两件事，缺一不可：**

1. 将 `static/tools/yysls-tiaolv/index.html` 中**所有被修改过的** JS 文件的 `?v=` 更新为当前时间戳（格式 `YYYYMMDDHHmm`，如 `?v=202606081843`）
2. 按上述发布流程 将改动推送到线上

需要维护版本号的文件：

- `app.min.js`
- `local-customizations.js`
- `generated-best40-stats.js`

现役数据与引擎脚本的版本号在 `static/tools/yysls-tiaolv/assets/js/engine-bootstrap.js` 中维护（`assets/engines/dae/*.js?v=`）。

同一次推送中多次修改同一文件，只需在最终推送时更新一次版本号即可。

## Tiaolv site update time

**每次完成并准备发布任何调率站更新时，必须同步更新页面顶部的“最后更新时间”，不得继续沿用上一次发布时间。**

发布时间使用实际最终发布时间，格式为 `YYYY年M月D日 HH:mm:ss`。发布前必须同时修改：

1. `static/tools/yysls-tiaolv/index.html` 中 `#xinli-hint` 的 `data-site-update-time` 属性（页面实际显示值）；
2. `static/tools/yysls-tiaolv/index.html` 中 `#xinli-hint` 的占位文字。

更新现役计算资源时，在 `engine-bootstrap.js` 中维护对应文件的 `?v=`，并同步更新其自身在 `index.html` 的 `?v=`。

不要修改各流派 `classRotationStats.*.updateTime`，那些字段表示对应 Excel/流派数据本身的更新时间，不是网站发布时间。

每次调率站更新发布成功后的最终回复，必须同时明确告知用户：

- 本次发布的 Git 提交版本号；
- 页面实际显示的“最后更新时间”。

不得只报告版本号而遗漏最后更新时间。
