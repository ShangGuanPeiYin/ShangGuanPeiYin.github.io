"""Fetch data or validate an independently reviewed snapshot in an isolated project staging tree."""
import argparse
import concurrent.futures
import datetime
import hashlib
import json
import os
import re
import shutil
import subprocess
import sys
import time
import urllib.parse
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[4]
SITE = Path('static/tools/yysls-tiaolv')
DAE = SITE / 'assets/engines/dae'
BOOKS = SITE / 'excels/dae'
EXPECTED = Path('tests/dae/expected.json')
MANIFEST = DAE / 'manifest.json'
LOGS = ROOT / 'logs'
ORIGIN = 'https://yysls-hello.cc/'
JS = ('pzdata.js', 'pzdata-alt.js', 'data.js', 'app.js', 'pzfast.js', 'pzcalc.js')
sys.path.insert(0, str(ROOT / 'tests/dae'))
from import_snapshot import child_env, extract_tables, node_permissions, require


def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest() if path.is_file() else None


def save(path, value):
    path.write_text(json.dumps(value, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')


def get_json(path):
    return json.loads(path.read_text(encoding='utf-8'))


def git(*args):
    return subprocess.check_output(['git', *args], cwd=ROOT).decode('utf-8').strip()


def download(folder, filename, relative):
    url = ORIGIN + relative
    for attempt in range(3):
        try:
            request = urllib.request.Request(url, headers={'Cache-Control': 'no-cache'})
            with urllib.request.urlopen(request, timeout=45) as response:
                require(response.geturl().startswith(ORIGIN), 'Unexpected redirect: ' + url)
                body = response.read()
            require(body and (filename == 'home.html' or not body[:100].lstrip().lower().startswith(b'<!doctype')),
                    'Bad response: ' + url)
            (folder / filename).write_bytes(body)
            return body
        except OSError:
            if attempt == 2:
                raise
            time.sleep(attempt + 1)


def fetch(job):
    """No JavaScript is run at download time."""
    source = job / 'source'
    source.mkdir()
    page = download(job, 'home.html', '').decode('utf-8')
    refs = re.findall(r'<script\s+src="(([\w.-]+\.js)(?:\?[^"]*)?)"', page)
    paths = {name: url for url, name in refs}
    require(all(n in paths for n in JS if n != 'pzdata-alt.js'), 'Check the upstream script list')
    paths.update({'pzdata-alt.js': 'pzdata-alt.js', 'config.json': 'api/config',
                  'index.js': 'pztpl/index.js?t=' + str(int(time.time()*1000))})
    with concurrent.futures.ThreadPoolExecutor(max_workers=4) as pool:
        def batch(files):
            for t in [pool.submit(download, source, name, path) for name, path in files.items()]:
                t.result()
        batch({name: paths[name] for name in (*JS, 'config.json', 'index.js')})
        tables, files = extract_tables(source)
        batch({name: 'pztpl/' + urllib.parse.quote(name) for name in files.values()})
    prior = get_json(ROOT / MANIFEST)['sha256']
    files = {f.name:digest(f) for f in source.iterdir()}
    save(job/'hashes.json', files)
    changed = [n for n in files if n != 'config.json' and files[n] != prior.get(n)]
    stats = (ROOT / DAE / 'tables.js').read_text(encoding='utf-8').split('window.DaeStats=', 1)[1]
    defaults = json.JSONDecoder().raw_decode(stats)[0]['config']
    config = get_json(source/'config.json')['config']
    if any(config.get(name) != value for name, value in defaults.items()):
        changed.append('config.json')
    print('Data:', tables['version'], 'Changed files:', changed)
    print('Snapshot:', source)


def reference(source, job):
    require(source.is_dir() and source.resolve().is_relative_to(LOGS), 'Use a snapshot under this worktree’s logs/')
    tables, files = extract_tables(source)
    required = [*JS, 'index.js', 'config.json', *files.values()]
    copy = job / 'reference'
    copy.mkdir()
    for name in required:
        file = source / name
        require(file.is_file() and file.resolve() == file, f'Invalid or missing input {file}')
        shutil.copyfile(file, copy / name)
    config = get_json(copy/'config.json')
    cfg = config.get('config', config)
    require(config.get('ok', True) and {'gainResistDivisor', 'affixMaxValue', 'flowBaseAttrsEnabled'} <= cfg.keys(),
            'Unexpected /api/config response')
    return copy, tables, files


def approve_reference(source, tables, reviewed):
    previous = get_json(ROOT / MANIFEST)
    new_version = tables['version']
    require(re.fullmatch(r'\d+(\.\d+)*', new_version), 'Unrecognized data version: ' + new_version)
    semver = lambda value: tuple(map(int, value.split('.')))
    require(semver(new_version) >= semver(previous['version']), 'Older data version: ' + new_version)
    current = (ROOT / DAE / 'tables.js').read_text(encoding='utf-8').split('window.DaeTables=', 1)[1]
    catalog = json.JSONDecoder().raw_decode(current)[0]
    require(set(catalog['versions']) == set(tables['versions']), 'Flow list changed. Adapt and audit supported flows first.')
    for school in catalog['versions']:
        old = catalog['schools'][school]['meta']['ver']
        new = tables['schools'][school]['meta']['ver']
        require(semver(new) >= semver(old), f'Older default table: {school} {old} → {new}')
    changes = {name:digest(source/name) for name in JS if digest(source/name) != previous['sha256'].get(name)}
    if changes:
        token = hashlib.sha256(json.dumps(changes, sort_keys=True).encode()).hexdigest()
        require(reviewed == token, f'Inspect changed reference files {list(changes)} before executing any reference checks. '
                                    f'After review use --reviewed {token}')
    print('Reference:', new_version, len(tables['versions']), 'flows')


def checked_destination(rel, allowed):
    require(rel in allowed, f'Write outside generated files: {rel}')
    path = ROOT / rel
    require(path.resolve() == path and (not path.exists() or path.is_file()), f'Unsafe destination: {path}')
    return path


def run(job, stage, name, *cmd):
    output = job / (name + '.log')
    print(name, flush=True)
    if cmd[0] == 'node':
        read = [stage]
        if name in ('formulas', 'parity'):
            read.append(job / 'reference')
        write = {'compile': DAE/'fast-engine.js', 'parity': EXPECTED}.get(name)
        cmd = node_permissions(read, stage/write if write else None) + list(cmd[1:])
    with output.open('wb') as log:
        proc = subprocess.run(cmd, cwd=stage, stdout=log, stderr=subprocess.STDOUT,
                              timeout=300, env={**child_env(), 'PYTHONUTF8':'1',
                                                'TEMP':str(job), 'TMP':str(job)})
    if proc.returncode:
        print(output.read_text(encoding='utf-8', errors='replace')[-2500:], file=sys.stderr)
        raise RuntimeError('Failed: ' + str(output))


def protected_files():
    scripts = [*ROOT.glob('tools/tiaolv-compiler/*.mjs'),
               *ROOT.glob('tests/dae/*.mjs'), ROOT/'tests/dae/import_snapshot.py',
               *ROOT.glob(str(DAE / '*.js')), *ROOT.glob(str(SITE / 'assets/js/*.js'))]
    return {path.relative_to(ROOT): digest(path) for path in scripts
            if path.relative_to(ROOT) not in (DAE/'tables.js', DAE/'fast-engine.js')}


def mirror(stage, protected):
    for rel in protected:
        path = ROOT / rel
        if rel.parent == SITE/'assets/js' and path.name not in (
                'engine-bootstrap.js', 'engine-runtime-adapter.js', 'equipment-schema.js', 'best-build-algorithms.js'):
            continue
        dest = stage / rel
        dest.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(path, dest)


def audit(protected):
    for rel, expected in protected.items():
        require(digest(ROOT / rel) == expected, f'Source changed during verification: {rel}')


def compare(path, proposed):
    if not path.exists():
        return True
    if path.suffix == '.xlsx':
        return digest(path) != digest(proposed)
    return path.read_text(encoding='utf-8') != proposed.read_text(encoding='utf-8')


def staged_digests(stage):
    digests = {}
    for path in stage.rglob('*'):
        require(path.resolve() == path, f'Unsafe staged path: {path}')
        if path.is_file():
            digests[path.relative_to(stage)] = digest(path)
    return digests


def check_state(stage, allowed, expected, protected, staged):
    audit(protected)
    for rel in allowed:
        require(digest(checked_destination(rel, allowed)) == expected[rel],
                f'Changed during staging: {rel}')
    require(staged_digests(stage) == staged, 'Staged files changed during verification')


def install(job, stage, allowed, before, changed, protected, staged):
    # Keep verified inputs intact. Prepare changes and backups on the same
    # volume, then replace each directory entry in one operation.
    backup = job / 'original'
    pending = job / 'pending'
    written = []
    for rel in changed:
        path = checked_destination(rel, allowed)
        require(not git('status', '--porcelain', '--untracked-files=all', '--', rel.as_posix()),
                f'Preserve local modifications: {rel}')
        if path.exists():
            (backup / rel).parent.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(path, backup / rel)
            require(digest(backup / rel) == before[rel], f'Changed during staging: {rel}')
        (pending / rel).parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(stage / rel, pending / rel)
    check_state(stage, allowed, before, protected, staged)
    after = dict(before)
    try:
        for rel in changed:
            path = checked_destination(rel, allowed)
            require(digest(path) == before[rel], f'Changed during staging: {rel}')
            require(digest(pending / rel) == staged[rel], f'Staged output changed: {rel}')
            os.replace(pending / rel, path)
            written.append(rel)
            after[rel] = staged[rel]
        check_state(stage, allowed, after, protected, staged)
    except BaseException:
        for rel in reversed(written):
            path = ROOT / rel
            if path.resolve() != path or digest(path) != staged[rel]:
                print('Kept concurrent edit:', rel, 'Backup:', backup / rel, file=sys.stderr)
                continue
            if before[rel] is None:
                os.replace(path, pending / rel)
            elif digest(backup / rel) == before[rel]:
                os.replace(backup / rel, path)
            else:
                print('Backup changed; recover manually:', rel, file=sys.stderr)
        raise


def validate(args, job):
    source, tables, files = reference(args.source.resolve(), job)
    approve_reference(source, tables, args.reviewed)
    allowed = {DAE/'tables.js', DAE/'fast-engine.js', MANIFEST, EXPECTED, *(BOOKS/name for name in files)}
    before = {rel: digest(checked_destination(rel, allowed)) for rel in allowed}
    protected = protected_files()
    stage = job / 'stage'
    stage.mkdir()
    run(job, stage, 'import', sys.executable, str(ROOT / 'tests/dae/import_snapshot.py'), str(source),
        '--output', str(stage/SITE))
    mirror(stage, protected)
    staged = staged_digests(stage)
    for rel, value in staged.items():
        require(rel in allowed or protected.get(rel) == value, f'Unexpected output: {rel}')
    save(job / 'protected.json', {k.as_posix():v for k,v in protected.items()})
    run(job, stage, 'compile', 'node', 'tools/tiaolv-compiler/build.mjs')
    staged[DAE/'fast-engine.js'] = digest(stage/DAE/'fast-engine.js')
    run(job, stage, 'rebuild-check', 'node', 'tools/tiaolv-compiler/build.mjs', '--check')
    run(job, stage, 'formulas', 'node', 'tools/tiaolv-compiler/verify.mjs', str(source))
    run(job, stage, 'parity', 'node', 'tests/dae/parity.mjs', str(source), '--random', '10', '--save')
    staged[EXPECTED] = digest(stage/EXPECTED)
    run(job, stage, 'offline', 'node', 'tests/dae/parity.mjs')
    require(all(staged.get(rel) for rel in allowed), 'Missing generated file')
    check_state(stage, allowed, before, protected, staged)
    changed = sorted(rel for rel in allowed if compare(ROOT / rel, stage / rel))
    print('Changes:', [rel.as_posix() for rel in changed])
    report = {rel.as_posix():{'before':before[rel], 'proposed':staged[rel]} for rel in sorted(allowed)}
    save(job/'generated.json', report)
    if args.action == 'apply' and changed:
        install(job, stage, allowed, before, changed, protected, staged)
        print('Applied', len(changed), 'generated files.')
    else:
        check_state(stage, allowed, before, protected, staged)
    print('Verified', len(files), 'workbooks. Handwritten files unchanged:', len(protected))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('action', choices=['fetch', 'check', 'apply'])
    parser.add_argument('source', nargs='?', type=Path)
    parser.add_argument('--reviewed', help='Digest of the reviewed changed JavaScript sources')
    args = parser.parse_args()
    require((args.action == 'fetch') == (args.source is None), 'Use fetch or check/apply <snapshot>')
    require(Path(git('rev-parse', '--show-toplevel')).resolve() == ROOT, 'Not the project worktree')
    stamp = datetime.datetime.now().strftime('%Y%m%d-%H%M%S-%f')
    job = LOGS / 'tiaolv-update-data' / stamp
    require(job.resolve() == job, 'Unexpected redirected logs folder')
    job.mkdir(parents=True)
    print('Run:', job, flush=True)
    if args.action == 'fetch':
        fetch(job)
    else:
        validate(args, job)


if __name__ == '__main__':
    main()
