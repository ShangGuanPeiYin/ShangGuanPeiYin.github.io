// Import a variable-length scan independently of the fixed eight-slot OCR workflow.
(function () {
    "use strict";
    function scanner(schema) {
        const weapons = schema.WEAPON_TYPES;
        const kinds = new Map([
            ...weapons.map(w => ["1/"+w.id,w.name]),
            ...schema.SLOTS.filter(s=>s.id!=="1").map(s=>[s.id,s.name])
        ]);
        const levels = [120,115,110,105,100,96];
        const percent = new Set(schema.PERCENT_STATS);
        const survival = "生存类词条";
        const survivalNames = ["气血最大值","最大气血值","气血上限","外功防御","体","御","生存向",survival];
        const ding = new Set(Object.values(schema.DINGYIN_RULES).flat().filter(x=>x!=="无"));
        const sub = [...schema.BASE_SUB_STATS.filter(x=>!survivalNames.includes(x)),"最小无相攻击","最大无相攻击",...weapons.map(w=>w.stat),
            "全武学增效","全奇术增伤","单体类奇术增伤","群体类奇术增伤","对首领单位增伤","对玩家单位增效","生存类词条"];
        const main = [...new Set(Object.values(schema.MAIN_STAT_RULES).flat())].filter(x=>x===survival || !survivalNames.includes(x));
        const names = [...new Set([...main,...sub,...ding,...survivalNames])].sort((a,b)=>b.length-a.length);
        function clean(s) {
            return s.normalize("NFKC").replace(/\s+/g,"").replaceAll("绳镖","绳标")
                .replaceAll("手甲","拳甲").replaceAll("舞绫鼓","鼓").replaceAll("唐刀","横刀")
                .replaceAll("盘龙棒","盘龙棍");
        }
        function detect(header) {
            const s = clean(header).replace(/佩戴|佩带/g,"").replace(/头冠|头盔/g,"冠胄").replace(/护腕|护臂/g,"腕甲")
                .replace(/腿甲|护腿/g,"胫甲").replace(/衣甲|上衣/g,"胸甲").replace(/长枪|长剑/g,m=>m[1]);
            const found = [...kinds].filter(([,name])=>s.includes(name));
            return found.length===1 ? found[0][0] : "";
        }
        function parseRow(line) {
            const s = clean(line.text).replace(/荐/g,"").replace("指定武学增效","指定武学技能增伤")
                .replace(/(.+)武学增伤$/, "$1武学增效");
            const match = s.match(/(?<![-.\d])(\d+(?:\.\d+)?)(%?)$/);
            let label = s.slice(0,match?.index ?? s.length).replace(/[+:]/g,"").replace(/武学增伤$/,"武学增效");
            if (/[·・].*(增效|增伤|增疗)$/.test(label)) label="指定武学技能增伤";
            const name = names.find(x=>label.endsWith(x)) || "";
            const prefix = name ? label.slice(0,-name.length) : label;
            const type = survivalNames.includes(name) && /^(?:\[转\]|【转】|转|主词条|调律)?$/.test(prefix) ? survival : name;
            const value = type===survival ? 0 : match ? Number(match[1]) : "";
            const transfer=/^(?:\[转\]|【转】|转)$/.test(prefix);
            return {type,value,transfer,invalidTransfer:/转/.test(prefix) && !transfer,
                suspect:!match || !type || line.confidence<.9 || !!match[2]!==percent.has(type)
                    || !/^(?:\[转\]|【转】|转|定音|主词条|调律)?$/.test(prefix)};
        }
        function parse(data) {
            if (data?.format!=="yysls-scan-v1" || !Array.isArray(data.items) ||
                !data.items.length || data.items.length>3000) throw Error("请导入助手生成的 scan.json（1 至 3000 格）");
            return data.items.map((item,index)=>{
                for (const lines of [item?.title,item?.stats]) {
                    if (!Array.isArray(lines) || lines.length>60 || lines.some(line=>
                        typeof line?.text!=="string" || line.text.length>512 ||
                        !Number.isFinite(line.confidence) || line.confidence<0 || line.confidence>1))
                        throw Error("第 "+(index+1)+" 格的识别数据格式不正确");
                }
                const title = item.title.map(x=>x.text).join(" ");
                const text = clean(title);
                const kind = detect(title);
                const possible = levels.filter(n=>new RegExp("(?:^|[^0-9])"+n+"(?:级|阶)|(?:等级|装等|Lv\\.?)[:：]?"+n+"(?![0-9])","i").test(text));
                const level = possible.length===1 ? possible[0] : "";
                const purple=/紫色|紫装/.test(text), gold=/金色|金装/.test(text);
                const quality = purple===gold ? "" : purple?"紫装":"金装";
                const rows = item.stats.map(parseRow);
                const ordinary = rows.filter(x=>!ding.has(x.type));
                const recognized = ordinary.filter(x=>x.type);
                // Keep the original row for manual correction if its label was unreadable.
                const affixes = recognized.length===5 ? recognized : ordinary;
                // Older files include partially tuned gear. A final tone cannot fill a missing slot.
                if (affixes.length!==5) return null;
                const last = rows.filter(x=>ding.has(x.type));
                const pos = affixes.findIndex(x=>x.transfer);
                const warn = [];
                if (item.unchanged) warn.push("画面未变化");
                if (last.length>1) warn.push("识别到多个定音，请核对");
                if (rows.some(x=>x.suspect) || item.title.some(x=>x.confidence<.9)) warn.push("文字或单位待核对");
                const ambiguous = rows.some(x=>x.invalidTransfer || (x.transfer && !affixes.includes(x))) || pos===0 || pos>4 ||
                    affixes.filter(x=>x.transfer).length>1;
                if (possible.length>1 || (purple && gold)) warn.push("标题中存在多组等级或品质");
                if (/承音/.test(text) && !/已承音|未承音|可承音/.test(text)) warn.push("请确认是否已承音");
                const stats = Array.from({length:6},(_,i)=>(i===5 ? last[0] : affixes[i]) || {type:"",value:""});
                const image = typeof item.image==="string" && item.image.length<600000 &&
                    /^\/9j\/[A-Za-z0-9+/=]+$/.test(item.image) ? "data:image/jpeg;base64,"+item.image : "";
                const source=["equipped","backpack"].includes(item.source) ? item.source : "";
                return {index,source,title,raw:item.stats.map(x=>x.text).join("\n"),image,kind,quality,level:level||"",
                    chengyin:/已承音/.test(text),
                    transfer:ambiguous ? null : Math.max(0,pos),stats,warn,selected:false};
            }).filter(Boolean);
        }
        function validate(row) {
            if (!kinds.has(row.kind) || !levels.includes(row.level) || !["金装","紫装"].includes(row.quality))
                return "请补齐部位、等级和品质";
            const [slot,weapon] = row.kind.split("/");
            if (!Number.isInteger(row.transfer) || row.transfer<0 || row.transfer>4 ||
                (row.transfer && !row.stats[row.transfer]?.type)) return "请核对转律位置";
            if (row.stats.length!==6) return "请填满 1 条主词条和 4 条副词条";
            for (const [i,stat] of row.stats.entries()) {
                const {type,value} = stat;
                if (i===5 && !type && value==="") continue;
                if (i<5 && !type) return "请填满 1 条主词条和 4 条副词条";
                if (!type || !Number.isFinite(value) || (type===survival ? value!==0 : value<=0)) return "请检查第 "+(i+1)+" 行";
                const allowed = i===0 ? schema.MAIN_STAT_RULES[slot] : i===5 ? schema.DINGYIN_RULES[slot] : sub;
                if (!allowed.includes(type)) return "词条与部位不符";
                const w = weapons.find(w=>w.stat===type);
                if (w && w.id!==weapon) return "武学增效与武器不符";
                const max = schema.MAX_VALUES[type];
                if (value>(max || 10000)) return "数值超过上限，请检查小数点";
            }
            return "";
        }
        function build(row, id, autoName) {
            const error = validate(row);
            if (error) throw Error(error);
            const [slotId,weaponTypeId] = row.kind.split("/");
            const [mainStat,...rest] = row.stats.map(({type,value})=>type ? {type,value,isPercent:percent.has(type)} : null);
            const dingyinStat = rest.pop(), subStats = rest.filter(Boolean);
            return {id,slotId,slotName:schema.SLOTS.find(x=>x.id===slotId).name,weaponTypeId:weaponTypeId||null,
                name:autoName([mainStat,...subStats].map(x=>x.type)) || kinds.get(row.kind),level:row.level,
                isPurple:row.quality==="紫装",isChengyin:row.chengyin,
                mainStat,subStats,dingyinStat,availableClasses:[]};
        }
        function key(item) {
            const stat = s=>s?.type && s.type!=="无" ? [s.type,Number(s.value)] : null;
            return JSON.stringify([String(item.slotId),String(item.weaponTypeId||""),Number(item.level)||105,
                !!item.isPurple,!!item.isChengyin,stat(item.mainStat),(item.subStats||[]).map(stat),stat(item.dingyinStat)]);
        }
        function assess(rows, existing) {
            const seen = new Set(existing.map(key));
            for (const row of rows) {
                row.error = validate(row);
                if (row.error) { row.duplicate=false; row.selected=false; continue; }
                const id = key(build(row,0,()=>""));
                if (!row.duplicate && seen.has(id)) row.selected=false;
                row.duplicate = seen.has(id);
                seen.add(id);
            }
        }
        // Use the raw account data, so importing cannot rewrite old equipment or loadouts.
        function commit(storage, account, rows, baseline, autoName) {
            const dbKey="game_equip_data_"+account, zKey="zhuanlv_status_"+account;
            if (!account || storage.getItem(dbKey)!==baseline) throw Error("装备库发生变化，请重新导入核对");
            const db=JSON.parse(baseline??"[]"), old=storage.getItem(zKey), map=JSON.parse(old??"{}");
            if (!Array.isArray(db) || !map || typeof map!=="object" || Array.isArray(map)) throw Error("原存档异常，已取消写入");
            const ids=new Set(db.map(x=>String(x.id)));
            let id=Date.now(), changed=false;
            const added=[];
            for (const row of rows.filter(x=>x.selected)) {
                while (ids.has(String(id)) || Object.hasOwn(map,id)) id++;
                const item=build(row,id++,autoName);
                added.push(item);
                if (row.transfer) {
                    changed=true;
                    map[item.id]={state:"active",modelVersion:3,subStatIndex:row.transfer-1,excludedTargets:[]};
                }
            }
            if (!added.length) throw Error("尚未选择装备");
            if (changed) storage.setItem(zKey,JSON.stringify(map));
            try {
                storage.setItem(dbKey,JSON.stringify(db.concat(added)));
            } catch (error) {
                if (changed) old===null ? storage.removeItem(zKey) : storage.setItem(zKey,old);
                throw error;
            }
            return added.length;
        }
        return {parse,assess,validate,commit,kinds,levels,main,sub,ding:[...ding],percent,survival};
    }

    if (typeof module!=="undefined" && module.exports) { module.exports=scanner; return; }
    const ui = id=>document.getElementById(id);
    const api=scanner(CommonData), dialog=ui("scan-review"), file=ui("backpack-file");
    let rows=[], account, existing, baseline, current=0, loading=false;
    function el(tag, text) {
        const node=document.createElement(tag);
        if (text!==undefined) node.textContent=text;
        return node;
    }
    function options(node, choices, initial, title) {
        node.add(new Option(title,""));
        for (const entry of choices) {
            const [id,text]=Array.isArray(entry)?entry:[entry,entry];
            node.add(new Option(text,id));
        }
        node.value=initial;
        node.setAttribute("aria-label",title);
        return node;
    }
    const qualities=["金装","紫装"];
    options(ui("scan-kind"),api.kinds,"","缺失部位");
    options(ui("scan-level"),api.levels,"","缺失等级");
    options(ui("scan-quality"),qualities,"","缺失品质");

    function transferText(row) {
        if (row.transfer===null) return "转律位置待核对";
        if (!row.transfer) return "待转律 · 未指定词条";
        return "已转律 · 副 "+row.transfer+" · "+(row.stats[row.transfer].type || "词条缺失");
    }
    function sourceText(row) {
        return row.source==="equipped" ? "穿戴 · " : row.source==="backpack" ? "背包 · " : "";
    }
    function refresh() {
        api.assess(rows,existing);
        let count=0, needs=0, duplicates=0;
        rows.forEach((r,i)=>{
            const label=ui("scan-list").children[i];
            const [check,button]=label.children;
            check.disabled=!!r.error;
            check.checked=r.selected;
            const reason=r.error || (r.duplicate?"疑似重复":r.warn[0]);
            label.classList.toggle("is-current",i===current);
            label.classList.toggle("needs-review",!!reason);
            button.textContent=(r.index+1)+" · "+sourceText(r)+(api.kinds.get(r.kind)||"部位未知")+" "+(r.level||"")+" "+r.quality+" · "+
                (r.duplicate?"疑似重复":r.error?"待补齐":r.warn.length?"待核对":"可录入");
            button.append(el("br"),el("span",transferText(r)));
            if (r.selected) count++;
            if (r.duplicate) duplicates++;
            else if (reason) needs++;
        });
        ui("scan-count").textContent="已选 "+count+" / "+rows.length+"　待核对 "+needs+"　疑似重复 "+duplicates;
        ui("scan-save").disabled=!count;
        const r=rows[current];
        ui("scan-transfer").textContent=transferText(r);
        ui("scan-warning").textContent=[r.error,...r.warn,r.duplicate?"相同词条已在库中或本批出现，请确认是另一件装备再勾选":""].filter(Boolean).join(" · ");
    }
    function edit(i) {
        current=i;
        const r=rows[i], detail=ui("scan-detail");
        const changed=()=>{ r.selected=false; refresh(); };
        function select(choices,obj,field,label,numeric=false) {
            const input=options(el("select"),choices,obj[field],label);
            input.onchange=()=>{
                obj[field]=numeric && input.value!=="" ? Number(input.value) : input.value;
                changed();
            };
            return input;
        }
        detail.replaceChildren(el("strong","第 "+(r.index+1)+" 格　"+sourceText(r)+(r.title || "未识别到标题")));
        const warning=el("p");
        warning.id="scan-warning";
        const status=el("div");
        status.id="scan-transfer";
        status.setAttribute("aria-live","polite");
        detail.append(status,warning);
        if (r.image) {
            const img=el("img");
            img.src=r.image;
            img.alt="第 "+(r.index+1)+" 格的装备标题和词条截图";
            detail.append(img);
        }
        const info=el("details");
        info.append(el("summary","查看识别原文"),el("pre",r.raw));
        const bar=el("div");
        bar.className="scan-tools";
        const cy=el("input"), label=el("label","承音");
        cy.type="checkbox";
        cy.checked=r.chengyin;
        cy.onchange=()=>{ r.chengyin=cy.checked; changed(); };
        label.prepend(cy);
        bar.append(select(api.kinds,r,"kind","部位"),select(api.levels,r,"level","等级",true),
            select(qualities,r,"quality","品质"),label,select([[0,"待转律 · 未指定词条"],[1,"副 1 已转律"],[2,"副 2 已转律"],[3,"副 3 已转律"],[4,"副 4 已转律"]],r,"transfer","请核对转律位置",true));
        const transfer=bar.lastChild;
        transfer.setAttribute("aria-label","转律位置");
        transfer.options[0].disabled=true;
        transfer.value=r.transfer??"";
        detail.append(info,bar);
        for (const [j,stat] of r.stats.entries()) {
            const field=el("div"), title=["主词条","副 1","副 2","副 3","副 4","定音"][j];
            field.className="scan-stat";
            const type=select(j===0?api.main:j===5?api.ding:api.sub,stat,"type",title+"类型");
            const val=el("input"), unit=el("span");
            val.type="number";
            val.min=0;
            val.step="0.01";
            val.value=stat.value;
            val.setAttribute("aria-label",title+"数值");
            val.oninput=()=>{stat.value=val.value===""?"":Number(val.value);changed();};
            const showUnit=()=>{
                val.disabled=stat.type===api.survival;
                val.value=val.disabled?"":stat.value;
                val.placeholder=val.disabled?"占位":"";
                unit.textContent=api.percent.has(stat.type)?"%":"";
            };
            type.addEventListener("change",()=>{
                if (stat.type===api.survival) stat.value=0;
                else if (val.disabled) stat.value="";
                changed();
            });
            type.addEventListener("change",showUnit);
            showUnit();
            field.append(el("span",title),type,val,unit);
            detail.append(field);
        }
        detail.scrollTop=0;
        refresh();
    }
    function selectSafe() {
        api.assess(rows,existing);
        rows.forEach(r=>{r.selected=!r.error && !r.duplicate && !r.warn.length;});
        refresh();
    }
    async function load(input) {
        if (!input || loading || dialog.open) return;
        loading=true;
        try {
            if (input.size>100*1024*1024) throw Error("文件超过 100 MB，请分批扫描");
            account=AppState.currentAccount;
            if (!account) throw Error("请先选择角色");
            const data=JSON.parse(await input.text());
            if (account!==AppState.currentAccount) throw Error("当前角色已切换，请重新选择");
            rows=api.parse(data);
            const skipped=data.items.length-rows.length;
            if (!rows.length) {
                alert("已跳过全部 "+skipped+" 件。只收录 1 条主词条和 4 条副词条齐全的装备，定音不计入。");
                return;
            }
            baseline=localStorage.getItem(DB_KEYS.getDbKey());
            existing=JSON.parse(baseline??"[]");
            const note=skipped ? "已跳过 "+skipped+" 件主副词条数量不符的装备，定音不计入。" : "";
            const message=String(data.message||"").slice(0,160).trim().replace(/。+$/,"");
            ui("scan-note").textContent=account+" · "+note+(message ? message+"。" : "")+
                "补齐仅用于本批一致的字段，修改后请重新勾选。";
            const list=ui("scan-list");
            list.replaceChildren();
            rows.forEach((row,i)=>{
                const line=el("div"),check=el("input"),button=el("button");
                check.type="checkbox";
                check.setAttribute("aria-label","录入第 "+(row.index+1)+" 格");
                check.onchange=()=>{row.selected=check.checked;refresh();};
                button.onclick=()=>edit(i);
                line.append(check,button);
                list.append(line);
            });
            for (const id of ["scan-kind","scan-level","scan-quality"]) ui(id).value="";
            edit(0);
            selectSafe();
            dialog.showModal();
            list.scrollTop=0;
        } catch (err) { alert("无法读取背包扫描结果。"+err.message); }
        finally { file.value="";loading=false; }
    }
    ui("scan-fill").onclick=()=>{
        const missing=rows.filter(r=>!r.kind || !r.level || !r.quality);
        for (const r of rows) {
            r.kind ||= ui("scan-kind").value;
            r.level ||= Number(ui("scan-level").value)||"";
            r.quality ||= ui("scan-quality").value;
        }
        edit(current);
        missing.forEach(r=>{r.selected=!r.error && !r.duplicate && !r.warn.length;});
        refresh();
    };
    ui("scan-safe").onclick=selectSafe;
    ui("scan-cancel").onclick=()=>dialog.close();
    dialog.onclose=()=>{
        // A queued close event may arrive after the next file has reopened the dialog.
        if (dialog.open) return;
        rows=[]; existing=null;baseline=null;
        ui("scan-detail").replaceChildren();
        ui("scan-list").replaceChildren();
    };
    ui("scan-save").onclick=()=>{
        const chosen=rows.filter(r=>r.selected);
        const warnings=chosen.filter(r=>r.duplicate||r.warn.length).length;
        if (!confirm("向「"+account+"」追加 "+chosen.length+" 件装备？"+(warnings?"含 "+warnings+" 件重复或待核对项。":"")+"当前穿搭不会改变。")) return;
        let count;
        try {
            if (AppState.currentAccount!==account) throw Error("角色已切换，请重新导入");
            count=api.commit(localStorage,account,rows,baseline,buildAutoNameFromStats);
        } catch (err) { alert("未写入装备库。"+err.message); return; }
        dialog.close();
        ui("batch-ocr-modal").classList.add("hidden");
        window.GradModal?.clearBestBuildCache?.();
        window.GradModal?.clearCultivationCache?.();
        UIManager.renderLibrary(filterDB(getDB()),getHandlers());
        alert("已向「"+account+"」追加 "+count+" 件装备。当前筛选条件可能隐藏部分装备。");
    };
    ui("backpack-choose").onclick=()=>file.click();
    file.onchange=()=>load(file.files[0]);
    const drop=ui("backpack-drop");
    drop.ondragover=e=>{e.preventDefault();e.stopPropagation();};
    drop.ondrop=e=>{e.preventDefault();e.stopPropagation();load(e.dataTransfer.files[0]);};
})();
