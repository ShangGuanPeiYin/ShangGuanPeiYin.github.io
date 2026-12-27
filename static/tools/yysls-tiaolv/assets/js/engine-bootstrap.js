// dae 是既有存档与数据版本的命名空间。站点只加载本地编译的公式引擎。
window.YYSLS_ACTIVE_ENGINE = "dae";
window.YYSLSWriteEngineScripts = function () {
    const files = ["tables", "model", "config", "panel", "fast-engine", "damage"];
    document.write(files.map(name => `<script src="assets/engines/dae/${name}.js?v=202612271606"><\/script>`).join(""));
};
