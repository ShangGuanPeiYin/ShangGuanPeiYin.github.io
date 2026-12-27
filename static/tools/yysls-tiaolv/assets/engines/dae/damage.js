// 评分、最终复核和 Excel 导出使用同一组单元格输入。
window.DaeDamage = (() => {
    "use strict";
    const model = window.DaeModel;
    const engine = window.TiaolvEngine;
    function createScorer(ctx) {
        const inputs = model.createInputs(ctx);
        const rate = engine.scorer(ctx.table,ctx.mode);
        return ({raw}) => {
            const value = rate(inputs(raw));
            if (!Number.isFinite(value)) throw new Error("毕业率计算失败：" + ctx.table.file);
            return value * 100;
        };
    }
    function calculate(values,ctx) {
        const cells = model.createInputs(ctx)(values.raw);
        const result = engine.calculate(ctx.table,cells,ctx.mode);
        if (![result.adps,result.rdps,result.rate,result.total].every(Number.isFinite)) {
            throw new Error("大鹅家计算表返回无效结果：" + ctx.table.file);
        }
        return {
            panel:values.panel, className:ctx.name, flowName:ctx.name+"@"+ctx.table.meta.ver,
            totalDamage:result.total, dps:result.adps, rdps:result.rdps,
            graduationRate:result.rate*100, rdpsGraduationRate:null,
            useTime:result.adps ? result.total/result.adps : ctx.table.meta.cells.I8,
            baseline:result.rate ? result.adps/result.rate : result.base
        };
    }
    function workbook(values,ctx) {
        const ov = model.createInputs(ctx)(values.raw);
        const fields = Object.keys(ov);
        return {className:ctx.name,flowName:ctx.name, workbookName:ctx.table.file, fields,
            cells:fields.map(key=>"期望!"+key), kinds:fields.map(key=>typeof ov[key]==="string"?"str":"num"),
            values:fields.map(key=>ov[key]), panel:values.panel};
    }
    return {calculate,workbook,createScorer};
})();
