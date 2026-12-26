// 仅依赖最终面板和输出配置。评分和 Excel 导出使用相同的覆盖单元格。
window.DaeDamage = (() => {
    "use strict";
    const model = window.DaeModel;
    function inputs({raw},ctx) {
        const cells = model.buildPzOverrideFromPanel(raw,ctx.id,{
            selectedFlow:ctx.id, xinfaLoadout:ctx.xinfaLoadout, sets:{[ctx.id]:ctx.set?.id || "none"}
        });
        if (!cells) throw new Error("无法生成流派输入：" + ctx.name);
        if (ctx.table.meta.dv?.G1?.includes(ctx.armory)) cells.G1 = ctx.armory;
        return cells;
    }
    const cache = new Map();
    function calculate(values,ctx) {
        const cells = inputs(values,ctx);
        const key = ctx.table.file + JSON.stringify(cells);
        let result = cache.get(key);
        if (!result) {
            result = model.calcSchool(ctx.name,cells,{});
            if (cache.size >= 4096) cache.delete(cache.keys().next().value);
            cache.set(key, result);
        }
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
        const ov = inputs(values,ctx);
        const fields = Object.keys(ov);
        return {className:ctx.name,flowName:ctx.name, workbookName:ctx.table.file, fields,
            cells:fields.map(key=>"期望!"+key), kinds:fields.map(key=>typeof ov[key]==="string"?"str":"num"),
            values:fields.map(key=>ov[key]), panel:values.panel};
    }
    return {calculate,workbook,clearCache:() => cache.clear()};
})();
