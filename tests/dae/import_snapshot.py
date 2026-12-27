"""Import reviewed public calculator files from yysls-hello.cc. No network or account access."""
import base64
import gzip
import hashlib
import io
import json
import re
import sys
import zipfile
from pathlib import Path

source = Path(sys.argv[1])
root = Path(__file__).resolve().parents[2] / 'static/tools/yysls-tiaolv'
target = root / 'assets/engines/dae'
hashes = {}


def read(name):
    assert Path(name).name == name and name.endswith('.js'), name
    data = (source / name).read_bytes()
    hashes[name] = hashlib.sha256(data).hexdigest()
    return data.decode().replace('\r\n', '\n')


def jsdata(name):
    return json.JSONDecoder().raw_decode(read(name).split('=', 1)[1].lstrip())[0]


def part(text, start, end):
    i = text.index(start)
    return text[i:text.index(end, i)]


def write(name, data):
    (target / name).write_text('\n'.join(line.rstrip() for line in data.strip().splitlines()) + '\n',
                               encoding='utf-8', newline='\n')


tables = jsdata('pzdata.js')
alt = jsdata('pzdata-alt.js')
required = set()
for school, versions in tables['versions'].items():
    for ver in versions:
        entry = alt.get(school, {}).get(ver, tables['schools'][school])
        assert entry['meta']['ver'] == ver, (school, ver)
        required.add(entry['file'])

# The upstream export index may also list obsolete, misencoded template names.
# Only the workbooks referenced by active versions belong to this snapshot.
files = {}
for item in jsdata('index.js'):
    name = item['file']
    if name not in required:
        continue
    assert name not in files, name
    assert Path(name).name == name and name.endswith('.xlsx')
    raw = read(item['js'])
    b = gzip.decompress(base64.b64decode(re.search(r'b64: "([^"]+)"', raw)[1]))
    files[name] = b
    with zipfile.ZipFile(io.BytesIO(b)) as archive:
        assert not archive.testzip() and 'xl/workbook.xml' in archive.namelist()
assert required == files.keys(), required - files.keys()

# Isolate the numerical parts. Do not import the upstream UI, storage, login or network logic.
data = read('data.js')
app = read('app.js')
parts = [
    '// 大鹅家 · https://yysls-hello.cc/ · calculation snapshot, see manifest.json',
    'window.DaeModel = (() => {\n"use strict";\nconst PZDATA = window.DaeTables;',
    'const windowEngine = {PZDATA};',
    'let selectedVersion;\nconst PZ_VER = windowEngine.PZ_VER = {',
    'pick: name => PZDATA.alternate[name]?.[selectedVersion] || PZDATA.schools[name],',
    'wantOf: name => PZ_VER.pick(name).meta.ver };',
    '((window, globalThis) => {',
    read('pzfast.js').replace("if (typeof module !== 'undefined' && module.exports) module.exports = API;", ''),
    read('pzcalc.js').split("  if (typeof document === 'undefined') return;")[0] + '\n})();',
    '})(windowEngine, windowEngine);',
    part(data,'const PROFESSIONS =','const AFFIX_LIBRARY'),
    part(data,'const FLOW_WEAPONS =','function getEquippedWeaponEquips'),
    part(data,'function getAffixMaxValue','function loadRuntimeConfig'),
    part(data,'const CHARACTER_BASE_ATTRS','function getAffixesForSlot'),
    part(data,'function isPercentAffix','function isPercentInputAffix'),
    part(data,'function normalizeAffixName','const TIAOLV_SLOT_DENOMINATOR'),
    part(data,'const PZ_RATE_COORD_MAP','function calculatePanelGraduation').replace('buildPzOverrideFromPanel(map, flowId)', 'buildPzOverrideFromPanel(map, flowId, STATE)'),
    part(data,'const LEFT_SLOTS',';') + ';',
    part(app,'const NO_MAX_VALUE_ATTRS', 'function syncRowValueLock'),
    'function applyLoan(e, LOAN) {',
    part(app,'function isLoanAffixOn()', 'function countLoanTargets()'),
    'return getAffixesWithLoan(e); }',
    part(app,'function buildPanelAttrMap()', 'function resolveCurrentSectName').replace('function buildPanelAttrMap()', 'function buildPanelAttrMap(STATE, getSetForFlow, getBowForFlow)').replace('getAffixesWithLoan(e)', 'e.affixes'),
    'return {applyLoan, PROFESSIONS, FLOW_WEAPONS, FLOW_SETS, FLOW_SET_DEFAULTS, BOWS, RATE_DIVISORS,',
    'getXinfaForFlow, getDefaultXinfaLoadout, getAffixMaxValue, isPercentAffix, getFlowSet, getBow,',
    'buildPanelAttrMap, buildPzOverrideFromPanel, whiteToYellowRate, applyRateCapValue, pzToEffectiveValue,',
    'calcSchool: windowEngine.PZ_ENGINE.calcSchool, makeWb: windowEngine.PZ_ENGINE.makeWb,',
    'select(version, mode) { selectedVersion = version; setJunOutputMode(mode); } };\n})();'
]
out = '\n'.join(parts)
assert not re.search(r'\b(?:document|localStorage|fetch|XMLHttpRequest|eval)\b',out)
for name, content in files.items():
    (root / 'excels/dae' / name).write_bytes(content)
write('tables.js', '// 大鹅家流派计算表 · https://yysls-hello.cc/pzdata.js + pzdata-alt.js\nwindow.DaeTables=' +
      json.dumps(dict(tables, alternate=alt), ensure_ascii=False, separators=(',', ':')) + ';')
write('model.js',out)
write('manifest.json', json.dumps(dict(source='https://yysls-hello.cc/',version=tables['version'],sha256=hashes),ensure_ascii=False,indent=2))
