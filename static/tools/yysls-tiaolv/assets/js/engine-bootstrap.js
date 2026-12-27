// 静态部署只注册一个计算来源。装备存档不持有引擎或工作簿对象。
window.YYSLS_ACTIVE_ENGINE = "dae";
window.YYSLSWriteEngineScripts = function () {
    const files = ["tables", "model", "config", "panel", "damage"];
    document.write(files.map(name => `<script src="assets/engines/dae/${name}.js?v=202612271442"><\/script>`).join(""));
};
