// The HTML contains a complete, working set even without JavaScript or GitHub API access.
(async () => {
  const repo = 'ShangGuanPeiYin/ArkMates';
  const versions = document.querySelectorAll('[data-ark-version]');
  const links = Array.from(document.querySelectorAll('[data-ark-download]'));
  const current = versions[0].textContent.trim();
  const response = await fetch('https://api.github.com/repos/' + repo + '/releases/latest', {
    cache: 'no-cache', credentials: 'omit', signal: AbortSignal.timeout(6000),
  });
  if (!response.ok) return;
  const release = await response.json();
  const tag = release.tag_name;
  if (release.draft || release.prerelease || !/^v\d+\.\d+\.\d+$/.test(tag)) return;
  if (tag.localeCompare(current, 'en', { numeric: true }) <= 0) return;

  // Build URLs locally and verify every attachment before changing any button.
  const uploaded = new Set(release.assets
    .filter(asset => asset.state === 'uploaded' && asset.size > 0)
    .map(asset => asset.name));
  const base = 'https://github.com/' + repo + '/releases/download/';
  const names = links.map(link => link.href.split('/').pop()
    .replace(current.slice(1), tag.slice(1)));
  if (new Set(names).size !== 8 || !names.every(name => uploaded.has(name))) return;
  links.forEach((link, i) => { link.href = base + tag + '/' + names[i]; });
  versions.forEach(label => { label.textContent = tag; });
})().catch(() => {
  // Offline, rate limited, or invalid response. Keep the static release.
});
