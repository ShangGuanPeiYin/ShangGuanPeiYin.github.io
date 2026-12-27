// 应用端契约。搜索、转律、试算和主页均走同一组同步接口。
(() => {
    "use strict";
    function createService({id, config, panel, damage, workbookRoot}) {
        const runtime = {
            engineId:id, workbookRoot, available:true, config, metadata:config.metadata,
            ready:Promise.resolve(), isExcelReady:() => true,
            async ensureExcel() { return runtime; },
            loadedExcelFlows:() => Object.keys(config.metadata.classRotationStats),
            // Scorers are scoped to one search. There is no global result cache to invalidate.
            clearCache() {},
            createSearch(options, acceptsPanel = null) {
                const ctx = config.context(options);
                const valuesFor = panel.createSearch(ctx,options);
                const score = damage.createScorer(ctx);
                return equippedItems => {
                    const values = valuesFor(equippedItems,!!acceptsPanel);
                    if (acceptsPanel && !acceptsPanel(values.panel)) return null;
                    return score(values);
                };
            },
            calculatePanel(options) {
                return panel.calculate(options,config.context(options)).panel;
            },
            calculateFromPanel(values,options) {
                const ctx = config.context(options);
                return damage.calculate(panel.fromDisplay(values,ctx),ctx);
            },
            calculate(options) {
                const ctx = config.context(options);
                return damage.calculate(panel.calculate(options,ctx),ctx);
            },
            exportClassInputData(options) {
                const ctx = config.context(options);
                return damage.workbook(panel.calculate(options,ctx),ctx);
            }
        };
        return runtime;
    }
    window.YYSLSCalculation = createService({
        id:window.YYSLS_ACTIVE_ENGINE, config:window.DaeConfig,
        panel:window.DaePanel, damage:window.DaeDamage, workbookRoot:"excels/dae/"
    });
})();
