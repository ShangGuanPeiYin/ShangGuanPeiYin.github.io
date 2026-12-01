import { execFileSync } from "node:child_process";

export const baseUrl = "https://yysls.leoq7.com";

// Match the production snapshot fetcher: resolve versioned scripts from a fresh
// homepage and bypass cached WASM. curl honors the environment proxy on Node 22.
export function fetchUpstreamSnapshot(scriptNames) {
  const fetchBytes = url => execFileSync("curl", [
    "--fail", "--silent", "--show-error", "--location", "--compressed",
    "--retry", "2", "--connect-timeout", "15", "--max-time", "60", url,
  ], { maxBuffer: 64 * 1024 * 1024 });
  const snapshot = Date.now().toString();
  const homepage = fetchBytes(`${baseUrl}/?snapshot=${snapshot}`).toString("utf8");
  const scripts = {};
  for (const filename of scriptNames) {
    const escaped = filename.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const match = homepage.match(new RegExp(`src=["'](assets/js/${escaped}\\?[^"']+)["']`));
    if (!match) throw new Error(`Q7 upstream versioned script missing: ${filename}`);
    scripts[filename] = fetchBytes(new URL(match[1], baseUrl).href);
  }
  const wasm = fetchBytes(`${baseUrl}/assets/wasm/yysls_calc.wasm?snapshot=${snapshot}`);
  return { scripts, wasm };
}
