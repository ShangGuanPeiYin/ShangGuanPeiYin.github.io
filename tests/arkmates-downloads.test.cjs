// Run after hugo --gc --minify. Verify the final HTML, including platform mapping.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const html = fs.readFileSync('public/arkmates/index.html', 'utf8');
const config = fs.readFileSync('content/arkmates/index.md', 'utf8');
const repo = 'https://github.com/ShangGuanPeiYin/ArkMates';
const links = [...html.matchAll(/<a\b[^>]*?\bhref=["']?([^"'\s>]+)[^>]*>/g)];

test('the site does not replace Quark links with release assets', () => {
  assert.doesNotMatch(html, /data-ark-download|downloads\.min\.|releases\/download\//);
});
if (/^maintenance = true$/m.test(config)) {
  test('maintenance hides all download links', () => {
    assert.match(html, /暂时维护中/);
    assert.doesNotMatch(html, /pan\.quark\.cn|releases\/latest/);
  });
} else {
  test('each installer has its own Quark file and descriptive button', () => {
    const packages = {
      win_exe: 'Windows x64 安装版 EXE',
      win_zip: 'Windows x64 便携版 ZIP',
      mac_arm64_dmg: 'macOS arm64 DMG 镜像',
      mac_arm64_zip: 'macOS arm64 ZIP 压缩包',
      mac_x64_dmg: 'macOS x64 DMG 镜像',
      mac_x64_zip: 'macOS x64 ZIP 压缩包',
      ubuntu_deb: 'Ubuntu x64 DEB 安装包',
      ubuntu_appimage: 'Ubuntu x64 AppImage 便携版',
    };
    const disks = links.filter(([tag, url]) => url.startsWith('https://pan.quark.cn/') && tag.includes('aria-label'));
    assert.equal(disks.length, 8);
    assert.equal(new Set(disks.map(([, url]) => url)).size, 8);
    for (const [key, label] of Object.entries(packages)) {
      const url = config.match(new RegExp('^\\s*' + key + ' = "([^"]+)"', 'm'))[1];
      assert.match(url, /^https:\/\/pan\.quark\.cn\/s\/[a-zA-Z0-9_-]+$/);
      assert.ok(disks.some(([tag, href]) => tag.includes(label) && href === url), key);
    }
  });
  test('offline models have a separate Quark link and local import instructions', () => {
    const url = config.match(/^\s*models = "([^"]+)"/m)[1];
    const shares = links.filter(([, href]) => href.startsWith('https://pan.quark.cn/'));
    assert.equal(shares.length, 10);
    assert.equal(new Set(shares.map(([, href]) => href)).size, 10);
    assert.ok(shares.some(([, href]) => href === url));
    assert.ok(links.some(([, href]) => href === '#models'));
    assert.match(html, /ark-models\.zip[\s\S]*选择目录[\s\S]*models_data\.json[\s\S]*免费版/);
  });
  test('Windows online installer uses a dedicated Quark share with clear offline section heading', () => {
    const onlineWin = config.match(/^\s*online_win = "([^"]+)"/m)[1];
    assert.match(onlineWin, /^https:\/\/pan\.quark\.cn\/s\/[a-zA-Z0-9_-]+$/);
    assert.ok(links.some(([tag, href]) => href === onlineWin && tag.includes('primary')));
    assert.match(html, /Windows 轻量化在线安装器/);
    assert.match(html, /完整离线安装包/);
    assert.doesNotMatch(html, /arkmates\/install\.sh|ArkMates-Online-Install\.command|下方保留各平台完整离线安装包/);
    assert.ok(!fs.existsSync('public/arkmates/ArkMates-Online-Setup.exe'), 'EXE should be downloaded via Quark share, not static site');
    assert.ok(!fs.existsSync('public/arkmates/install.sh'), 'macOS online installer script should not be published on the site');
    assert.ok(fs.existsSync('public/arkmates/installer-config.json') && fs.statSync('public/arkmates/installer-config.json').size > 0);
  });
  test('GitHub source link and both version labels remain available without direct releases button', () => {
    for (const url of [repo, '#downloads']) {
      assert.ok(links.some(([, href]) => href === url), url);
    }
    assert.doesNotMatch(html, /暂时维护中/);
    assert.doesNotMatch(html, /github-download|releases\/latest/);
    const release = config.match(/^release_version = "([\d.]+)"/m)[1];
    assert.deepEqual([...html.matchAll(/data-ark-release[^>]*>v([\d.]+)/g)].map(m => m[1]), [release, release]);
    const version = config.match(/^version = "([\d.]+)"/m)[1];
    assert.deepEqual([...html.matchAll(/data-ark-version[^>]*>v([\d.]+)/g)].map(m => m[1]), [version, version]);
  });
}
