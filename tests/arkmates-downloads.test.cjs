// Run after hugo --minify, so these tests exercise the HTML and JS sent to visitors.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const dir = 'public/arkmates/';
const html = fs.readFileSync(dir + 'index.html', 'utf8');
if (/^maintenance = true$/m.test(fs.readFileSync('content/arkmates/index.md', 'utf8'))) {
  test('maintenance removes download links and updater', () => {
    assert.match(html, /暂时维护中/);
    assert.doesNotMatch(html, /data-ark-download|downloads\.min\.|releases\//);
  });
} else {
const script = fs.readFileSync(dir + html.match(/src=["']?[^>"']*?(downloads\.min\.[a-f0-9]+\.js)/)[1], 'utf8');
const version = fs.readFileSync('content/arkmates/index.md', 'utf8').match(/version = "([\d.]+)"/)[1];
const next = '99.10.12';
const base = 'https://github.com/ShangGuanPeiYin/ArkMates/releases/download/v';
function names(v) {
  return ['ArkMates-Setup-' + v + '.exe', ...[
    'win-x64.zip', 'mac-arm64.dmg', 'mac-arm64.zip', 'mac-x64.dmg', 'mac-x64.zip',
    'linux-amd64.deb', 'linux-x86_64.AppImage',
  ].map(file => 'ArkMates-' + v + '-' + file)];
}
function release(v = next) {
  return { tag_name: 'v' + v, assets: names(v).map(name => ({ name, state: 'uploaded', size: 42 })) };
}
async function verify(data, expected) {
  const links = Array.from(html.matchAll(/<a [^>]*data-ark-download[^>]*href=["']?([^"'>\s]+)/g),
    match => ({ href: match[1] }));
  const labels = Array.from(html.matchAll(/data-ark-version[^>]*>([^<]+)/g), match => ({ textContent: match[1] }));
  const document = { querySelectorAll: selector => selector === '[data-ark-download]' ? links : labels };
  let url;
  const fetch = async input => {
    url = input;
    if (data === null) throw Error('offline');
    return { ok: true, json: async () => data };
  };
  await vm.runInNewContext(script, { document, fetch, AbortSignal });
  assert.equal(url, 'https://api.github.com/repos/ShangGuanPeiYin/ArkMates/releases/latest');
  const files = names(expected);
  assert.deepEqual(links.map(link => link.href), [files[0], ...files].map(name => base + expected + '/' + name));
  assert.deepEqual(labels.map(label => label.textContent), ['v' + expected, 'v' + expected]);
}
test('the hero, all eight files and both labels switch together', () => verify(release(), next));
test('the built links remain usable offline and during incomplete releases', async () => {
  const incomplete = release();
  incomplete.assets.pop();
  const empty = release();
  empty.assets[1].size = 0;
  const pending = release();
  pending.assets[0].state = 'new';
  for (const data of [null, incomplete, empty, pending, release('0.0.1'),
    { ...release(), draft: true }, { ...release(), prerelease: true }, release('99.10.12-rc.1')]) {
    await verify(data, version);
  }
});

}
