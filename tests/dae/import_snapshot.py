"""Stage reviewed 大鹅家 data and workbooks. Never edit calculator or compiler source."""
import argparse
import base64
import gzip
import hashlib
import io
import json
import os
import re
import subprocess
import zipfile
from pathlib import Path


def require(value, detail):
    if not value:
        raise ValueError(str(detail))


def child_env():
    # Do not pass credentials, NODE_OPTIONS, require hooks or Python startup
    # overrides to offline reference checks.
    keys = {'PATH', 'SYSTEMROOT', 'WINDIR', 'PATHEXT', 'TMP', 'TEMP', 'LANG', 'LC_ALL'}
    return {key: value for key, value in os.environ.items() if key.upper() in keys}


def node_permissions(read, write=None):
    # Older Node releases expose the same permissions behind an experimental flag.
    help_text = subprocess.check_output(['node', '--help'], env=child_env(), timeout=15)
    if b'--permission ' in help_text:
        flag = '--permission'
    else:
        require(b'--experimental-permission' in help_text, 'Node with file permissions required')
        flag = '--experimental-permission'
    args = ['node', flag, *('--allow-fs-read=' + str(path.resolve()) for path in read)]
    if write is not None:
        args.append('--allow-fs-write=' + str(write.resolve()))
    return args


def safe_filename(name, suffix):
    require(isinstance(name, str) and name.endswith(suffix) and name != suffix and
            not re.search(r'[/\\:*?"<>|\x00-\x1f]', name) and not name.startswith('.'),
            f'Unexpected {suffix} name: {name!r}')
    return name


def read_json(source, name):
    raw = (source / name).read_text(encoding='utf-8')
    return json.JSONDecoder().raw_decode(raw.split('=', 1)[1].lstrip())[0]


def extract_tables(source):
    """Decoding the catalog needs no JavaScript or network access."""
    tables, alt = (read_json(source, name) for name in ['pzdata.js', 'pzdata-alt.js'])
    require(set(tables) == {'version', 'order', 'schools', 'versions', 'altUrl'},
            f'Unsupported workbook catalog: {list(tables)}')
    require(set(tables['schools']) == set(tables['versions']) == set(tables['order']),
            'Inconsistent flow/version catalog')
    require(tables['altUrl'] == 'pzdata-alt.js', 'Unexpected alternate catalog URL')
    required = {}
    for school, versions in tables['versions'].items():
        require(versions and tables['schools'][school]['meta']['ver'] in versions,
                f'Missing default table: {school}')
        for ver in versions:
            entry = alt.get(school, {}).get(ver, tables['schools'][school])
            require(set(entry) == {'file', 'sheets', 'meta'}, f'Unexpected table layout: {school} / {ver}')
            name = safe_filename(entry['file'], '.xlsx')
            info = entry['meta']
            require(info['school'] == school and info['ver'] == ver and name not in required,
                    f'Inconsistent or duplicate table: {school} / {ver} / {name}')
            require(set(info) == {'dv', 'cells', 'school', 'stage', 'cellsRd', 'out', 'dims', 'base', 'ver'},
                    f'Unsupported metadata: {name} / {list(info)}')
            require('期望' in entry['sheets'], f'Missing main sheet: {name}')
            for sheet, values in entry['sheets'].items():
                require(set(values) == {'blocks', 'const'} and
                        all(set(block) == {'f', 'rows'} for block in values['blocks']),
                        f'Unsupported formula blocks: {name} / {sheet}')
            required[name] = (school, ver)

    # Historical, misencoded rows can still appear in the index. Only read the
    # active versions. Never let a workbook, file path or alias escape the catalog.
    files = {}
    for row in read_json(source, 'index.js'):
        name = row['file']
        if name in required:
            require(required[name] == (row['school'], row['ver']) and name not in files,
                    f'Conflicting workbook catalog: {name}')
            files[name] = safe_filename(row['js'], '.js')
    require(required.keys() == files.keys(), f'Missing templates: {required.keys() - files.keys()}')
    require(len(set(files.values())) == len(files), 'Duplicated template script')
    return dict(tables, alternate=alt), files


def extract_xlsx(path):
    match = re.search(r'b64:\s*"([^"]+)"', path.read_text(encoding='utf-8'))
    require(match, f'Missing compressed workbook in {path.name}')
    workbook = gzip.decompress(base64.b64decode(match[1], validate=True))
    with zipfile.ZipFile(io.BytesIO(workbook)) as archive:
        require(not archive.testzip() and 'xl/workbook.xml' in archive.namelist(),
                f'Invalid workbook in {path.name}')
    return workbook


def compact(value):
    return json.dumps(value, ensure_ascii=False, separators=(',', ':'), allow_nan=False)


def stage(source, output):
    tables, files = extract_tables(source)
    # The upstream interpreter is used as an independent oracle in tests only.
    names = ['pzdata.js', 'pzdata-alt.js', 'index.js', *files.values(), 'data.js', 'app.js', 'pzfast.js', 'pzcalc.js']
    hashes = {n: hashlib.sha256((source / n).read_bytes()).hexdigest() for n in names}
    collector = Path(__file__).with_name('panel-data.mjs')
    cmd = node_permissions([collector, source]) + [str(collector), str(source)]
    stats = json.loads(subprocess.check_output(cmd, env=child_env(), timeout=30))
    require({p['style'] for p in stats['professions']} == set(tables['versions']) and
            len(stats['professions']) == len(tables['versions']), 'Panel and workbook flows differ')
    require(all(all('fixed' in t or 'dim' in t for t in row) for row in stats['talents'].values()),
            'Unsupported talent layout')
    scripts = ('// 大鹅家流派计算表 · https://yysls-hello.cc/pzdata.js + pzdata-alt.js\n'
               'window.DaeTables=' + compact(tables) + ';\n'
               '// 面板数据来自 data.js、app.js 及运行配置。仅含静态数据。\n'
               'window.DaeStats=' + compact(stats) + ';\n')
    manifest = dict(source='https://yysls-hello.cc/', version=tables['version'], sha256=hashes)
    target = output / 'assets/engines/dae'
    templates = output / 'excels/dae'
    # A new, isolated output tree is required. Applying validated files is a
    # separate operation of the repository's tiaolv-update-data skill.
    output.mkdir(parents=True, exist_ok=False)
    target.mkdir(parents=True)
    templates.mkdir(parents=True)
    for name, script in files.items():
        (templates / name).write_bytes(extract_xlsx(source / script))
    (target / 'tables.js').write_text(scripts, encoding='utf-8', newline='\n')
    (target / 'manifest.json').write_text(json.dumps(manifest, ensure_ascii=False, indent=2) + '\n',
                                          encoding='utf-8', newline='\n')
    print(f"Staged {tables['version']} / {len(files)} tables under {output}")


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('source', type=Path)
    parser.add_argument('--output', required=True, type=Path, help='New, empty staging site root')
    args = parser.parse_args()
    stage(args.source, args.output)
