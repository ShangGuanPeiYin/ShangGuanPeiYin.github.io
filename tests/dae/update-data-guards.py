"""Check write boundaries, concurrent edits and rollback using isolated fixtures."""
from datetime import datetime
import importlib.util
from pathlib import Path
import subprocess
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[2]
SCRIPTS = ROOT / '.agents/skills/tiaolv-update-data/scripts'
spec = importlib.util.spec_from_file_location('update', SCRIPTS/'update.py')
updater = importlib.util.module_from_spec(spec)
spec.loader.exec_module(updater)
from import_snapshot import child_env, node_permissions, safe_filename


def rejected(fn, reason):
    try:
        fn()
    except ValueError as exc:
        if reason not in str(exc):
            raise
        print('Rejected:', reason)
    else:
        raise AssertionError('Expected rejection: ' + reason)


def trial(job, attack=None, timing='before'):
    # A different local tree per test means even unexpected writes stay in logs/.
    root, stage = job/'site', job/'stage'
    updater.ROOT = root
    updater.git = lambda *args: ''
    engine = updater.DAE / 'model.js'
    table = updater.DAE / 'tables.js'
    data = updater.MANIFEST
    other = updater.DAE / 'fast-engine.js'
    allowed = {table, data, other}
    changed = [table, data]
    for folder in (root, stage):
        (folder / updater.DAE).mkdir(parents=True)
        for rel in (engine, *allowed):
            value = 'generated' if folder == stage and rel in changed else 'original'
            (folder/rel).write_text(value)
    protected = {engine:updater.digest(root/engine)}
    before = {rel:updater.digest(root/rel) for rel in allowed}
    staged = updater.staged_digests(stage)

    def install():
        updater.install(job, stage, allowed, before, changed, protected, staged)

    if not attack:
        install()
        for rel in (engine, *allowed):
            assert (root/rel).read_text() == ('generated' if rel in changed else 'original')
        return

    victim = None
    if attack == 'outside':
        changed.insert(0, engine)
        rejected(install, 'Write outside generated files')
    elif attack == 'dirty':
        updater.git = lambda *args: ' M tables.js'
        rejected(install, 'Preserve local modifications')
    else:
        victim, reason = {
            'changed': (root/table, 'Changed during staging'),
            'unchanged': (root/other, 'Changed during staging'),
            'source': (root/engine, 'Source changed during verification'),
            'staged': (stage/table, 'Staged files changed'),
        }[attack]
        real_replace = updater.os.replace

        def replace(source, target):
            real_replace(source, target)
            if target == root/data and source == job/'pending'/data:
                victim.write_text('concurrent')

        if timing == 'before':
            victim.write_text('concurrent')
            rejected(install, reason)
        else:
            with patch.object(updater.os, 'replace', side_effect=replace):
                rejected(install, reason)
        assert victim.read_text() == 'concurrent'
    for rel in (engine, *allowed):
        if root/rel != victim:
            assert (root/rel).read_text() == 'original', rel


def permissions(job):
    stage = job/'stage'
    stage.mkdir(parents=True)
    protected, fixture = stage/'model.js', stage/'expected.json'
    protected.write_text('original')
    private = job/'player.json'
    private.write_text('test')
    # Exercise the same file grants used for reference comparisons.
    cmd = node_permissions([stage], fixture) + ['-e', """
        const fs = require('node:fs'), assert = require('node:assert/strict');
        const [source, privateFile, fixture] = process.argv.slice(1);
        const denied = {code:'ERR_ACCESS_DENIED'};
        assert.throws(() => fs.readFileSync(privateFile), denied);
        assert.throws(() => fs.writeFileSync(source, 'unexpected'), denied);
        fs.writeFileSync(fixture, '{}');
    """, str(protected), str(private), str(fixture)]
    subprocess.run(cmd, check=True, env=child_env(), timeout=15)
    assert protected.read_text() == 'original' and fixture.read_text() == '{}'
    print('Denied outside reads and source writes. Allowed the specific test output.')


def main():
    run = ROOT / 'logs/tiaolv-update-data' / datetime.now().strftime('%Y%m%d-%H%M%S-%f-guards')
    run.mkdir(parents=True)
    rejected(lambda: safe_filename('../model.js', '.js'), 'Unexpected .js name')
    rejected(lambda: safe_filename('..\\model.js', '.js'), 'Unexpected .js name')
    rejected(lambda: safe_filename('model.js', '.xlsx'), 'Unexpected .xlsx name')
    for attack in ('outside', 'dirty'):
        trial(run/attack, attack)
    for attack in ('changed', 'unchanged', 'source', 'staged'):
        for timing in ('before', 'during'):
            trial(run/f'{timing}-{attack}', attack, timing)
    trial(run/'valid')
    permissions(run/'permissions')
    print('Allowed generated update only. Evidence:', run)


if __name__ == '__main__':
    main()
