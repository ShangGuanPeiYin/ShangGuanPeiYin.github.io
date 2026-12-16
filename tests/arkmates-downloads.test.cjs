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
  test('maintenance hides all download folders', () => {
    assert.match(html, /暂时维护中/);
    assert.doesNotMatch(html, /pan\.quark\.cn|releases\/latest/);
  });
} else {
  test('each platform points to its own Quark folder', () => {
    const disks = links.filter(([, url]) => url.startsWith('https://pan.quark.cn/'));
    assert.equal(disks.length, 3);
    assert.equal(new Set(disks.map(([, url]) => url)).size, 3);
    for (const platform of ['Windows', 'macOS', 'Ubuntu']) {
      const url = config.match(new RegExp('^\\s*' + platform.toLowerCase() + ' = "([^"]+)"', 'm'))[1];
      assert.match(url, /^https:\/\/pan\.quark\.cn\/s\/[a-zA-Z0-9_-]+$/);
      assert.ok(disks.some(([tag, href]) => tag.includes(platform + ' 夸克网盘下载') && href === url), platform);
    }
  });
  test('GitHub source, direct downloads and both version labels remain available', () => {
    for (const url of [repo, repo + '/releases/latest', '#downloads']) {
      assert.ok(links.some(([, href]) => href === url), url);
    }
    assert.doesNotMatch(html, /暂时维护中/);
    const version = config.match(/^version = "([\d.]+)"/m)[1];
    assert.deepEqual([...html.matchAll(/data-ark-version[^>]*>v([\d.]+)/g)].map(m => m[1]), [version, version]);
  });
}
