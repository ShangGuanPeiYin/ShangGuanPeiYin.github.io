#!/bin/bash
set -euo pipefail

# ArkMates macOS Unified Online Installer (Apple Silicon arm64 + Intel x64)
# Usage: curl -fsSL https://www.fromfuture.top/arkmates/install.sh | bash

REPO="ShangGuanPeiYin/ArkMates"
EXPECTED_BUNDLE_ID="com.shangguanpeiyin.arkmates"
CONFIG_URL="${ARKMATES_INSTALLER_CONFIG_URL:-https://www.fromfuture.top/arkmates/installer-config.json}"
DEFAULT_MIRRORS=(
  "https://ghfast.top/https://github.com/${REPO}/releases/download/v{version}/"
  "https://gh-proxy.com/https://github.com/${REPO}/releases/download/v{version}/"
  "https://github.com/${REPO}/releases/download/v{version}/"
)

log() { printf '[ArkMates] %s\n' "$*"; }
fail() { printf '[ArkMates] 错误: %s\n' "$*" >&2; exit 1; }

if [[ "$(uname -s)" != "Darwin" ]]; then
  fail "此脚本仅用于 macOS（Windows 请使用 ArkMates-Online-Setup.exe）。"
fi

RAW_ARCH="$(uname -m)"
case "$RAW_ARCH" in
  arm64)  ARCH="arm64"; LIPO_ARCH="arm64" ;;
  x86_64) ARCH="x64";   LIPO_ARCH="x86_64" ;;
  *)      fail "暂不支持的 macOS 架构: ${RAW_ARCH}" ;;
esac

if [[ -n "${ARKMATES_INSTALL_DIR:-}" ]]; then
  INSTALL_DIR="$ARKMATES_INSTALL_DIR"
elif [[ -w "/Applications" ]]; then
  INSTALL_DIR="/Applications"
else
  INSTALL_DIR="${HOME}/Applications"
fi
mkdir -p "$INSTALL_DIR"

WORK_DIR="$(mktemp -d "${TMPDIR:-/tmp}/arkmates-online.XXXXXX")"
STAGE_IN_DEST=""
BACKUP_IN_DEST=""
cleanup() {
  rm -rf "$WORK_DIR"
  [[ -n "$STAGE_IN_DEST" ]] && rm -rf "$STAGE_IN_DEST" || true
  [[ -n "$BACKUP_IN_DEST" ]] && rm -rf "$BACKUP_IN_DEST" || true
}
trap cleanup EXIT

# 1. Load dynamic mirror list from website config via safe JXA argv passing (no string interpolation).
MIRRORS=()
CONFIG_FILE="${WORK_DIR}/installer-config.json"
if curl -fsSL --connect-timeout 6 --max-time 10 "$CONFIG_URL" -o "$CONFIG_FILE" 2>/dev/null; then
  if command -v osascript >/dev/null 2>&1; then
    while IFS= read -r line; do
      if [[ "$line" == https://* && "$line" == *"{version}"* ]]; then
        [[ "$line" == */ ]] || line="${line}/"
        MIRRORS+=("$line")
      fi
    done < <(
      /usr/bin/osascript -l JavaScript - "$CONFIG_FILE" <<'JXA' 2>/dev/null || true
ObjC.import("Foundation");
function run(argv) {
  var data = $.NSData.dataWithContentsOfFile(argv[0]);
  if (!data) return "";
  var str = $.NSString.alloc.initWithDataEncoding(data, $.NSUTF8StringEncoding).js;
  var cfg = JSON.parse(str);
  if (!cfg || cfg.schema !== 1 || !Array.isArray(cfg.mirrors)) return "";
  if (cfg.repo && cfg.repo.toLowerCase() !== "shangguanpeiyin/arkmates") return "";
  return cfg.mirrors
    .map(function (m) { return m && typeof m.releaseBase === "string" ? m.releaseBase.trim() : ""; })
    .filter(Boolean)
    .join("\n");
}
JXA
    )
  fi
fi
if [[ ${#MIRRORS[@]} -eq 0 ]]; then
  MIRRORS=("${DEFAULT_MIRRORS[@]}")
fi

# 2. Resolve latest stable version via 302 Location header (no GitHub API rate limit).
resolve_version() {
  local candidates=("https://github.com/${REPO}/releases/latest")
  for m in "${MIRRORS[@]}"; do
    if [[ "$m" == *"https://github.com/"* ]]; then
      local prefix="${m%%https://github.com/*}"
      if [[ -n "$prefix" ]]; then
        candidates+=("${prefix}https://github.com/${REPO}/releases/latest")
      fi
    fi
  done

  local url loc ver
  for url in "${candidates[@]}"; do
    loc="$(curl -fsSI --connect-timeout 6 --max-time 10 "$url" 2>/dev/null | awk 'tolower($1)=="location:"{print $2}' | tr -d '\r' | head -n 1 || true)"
    ver="$(printf '%s' "$loc" | sed -nE 's|.*/releases/tag/v([0-9]+\.[0-9]+\.[0-9]+)([/?#].*)?$|\1|p')"
    if [[ -n "$ver" ]]; then
      printf '%s' "$ver"
      return 0
    fi
  done
  return 1
}

log "检测到 macOS (${RAW_ARCH})，正在获取最新正式版信息…"
VERSION="${ARKMATES_VERSION:-$(resolve_version || true)}"
if [[ ! "$VERSION" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]]; then
  fail "无法获取最新正式版版本号，请检查网络连接或访问 https://www.fromfuture.top/arkmates/ 手动下载。"
fi

PKG_NAME="ArkMates-${VERSION}-mac-${ARCH}.zip"
ZIP_PART="${WORK_DIR}/${PKG_NAME}.part"
ZIP_FILE="${WORK_DIR}/${PKG_NAME}"
log "最新正式版: v${VERSION} (${PKG_NAME})"

# 3. Concurrently probe mirrors for 206 partial support, non-HTML payload and throughput.
PROBE_DIR="${WORK_DIR}/probes"
mkdir -p "$PROBE_DIR"
PIDS=()
IDX=0
for base in "${MIRRORS[@]}"; do
  IDX=$((IDX + 1))
  (
    probe_url="${base//\{version\}/$VERSION}${PKG_NAME}"
    out_file="${PROBE_DIR}/${IDX}.res"
    if metrics="$(curl -fsSL --connect-timeout 4 --max-time 6 --range 0-65535 -o /dev/null -w '%{http_code} %{size_download} %{speed_download} %{content_type}' "$probe_url" 2>/dev/null)"; then
      read -r code sz spd ctype <<< "$metrics"
      spd_int="${spd%%.*}"
      if [[ "$code" == "206" && "${sz:-0}" -gt 0 && "${sz:-0}" -le 65536 && "${ctype:-}" != *html* && "${spd_int:-0}" -gt 0 ]]; then
        printf '%s|%s\n' "$spd_int" "$base" > "$out_file"
      fi
    fi
  ) &
  PIDS+=("$!")
done
for pid in "${PIDS[@]}"; do
  wait "$pid" 2>/dev/null || true
done

BEST_MIRRORS=()
if compgen -G "${PROBE_DIR}/*.res" >/dev/null 2>&1; then
  while IFS='|' read -r _spd base; do
    [[ -n "$base" ]] && BEST_MIRRORS+=("$base")
  done < <(cat "${PROBE_DIR}"/*.res | sort -t'|' -k1,1nr)
fi
for base in "${MIRRORS[@]}"; do
  already=0
  for b in "${BEST_MIRRORS[@]:-}"; do
    [[ "$b" == "$base" ]] && already=1 && break
  done
  [[ $already -eq 0 ]] && BEST_MIRRORS+=("$base")
done

# 4. Obtain authoritative SHA-256 digest before installing (from GitHub release metadata or website config).
EXPECTED_SHA256=""
if command -v osascript >/dev/null 2>&1; then
  API_FILE="${WORK_DIR}/release-api.json"
  if curl -fsSL --connect-timeout 6 --max-time 10 "https://api.github.com/repos/${REPO}/releases/tags/v${VERSION}" -o "$API_FILE" 2>/dev/null; then
    EXPECTED_SHA256="$(/usr/bin/osascript -l JavaScript - "$API_FILE" "$PKG_NAME" <<'JXA' 2>/dev/null || true
ObjC.import("Foundation");
function run(argv) {
  var data = $.NSData.dataWithContentsOfFile(argv[0]);
  if (!data) return "";
  var str = $.NSString.alloc.initWithDataEncoding(data, $.NSUTF8StringEncoding).js;
  var rel = JSON.parse(str);
  var asset = (rel.assets || []).find(function (a) { return a && a.name === argv[1]; });
  return asset && typeof asset.digest === "string" && asset.digest.indexOf("sha256:") === 0 ? asset.digest.slice(7) : "";
}
JXA
    )"
  if [[ ! "$EXPECTED_SHA256" =~ ^[a-f0-9]{64}$ && -s "$CONFIG_FILE" ]]; then
    EXPECTED_SHA256="$(/usr/bin/osascript -l JavaScript - "$CONFIG_FILE" "$PKG_NAME" <<'JXA' 2>/dev/null || true
ObjC.import("Foundation");
function run(argv) {
  var data = $.NSData.dataWithContentsOfFile(argv[0]);
  if (!data) return "";
  var str = $.NSString.alloc.initWithDataEncoding(data, $.NSUTF8StringEncoding).js;
  var cfg = JSON.parse(str);
  var map = cfg && cfg.checksumsSha256;
  return map && typeof map[argv[1]] === "string" ? map[argv[1]].trim() : "";
}
JXA
    )"
  fi
fi

# Fail closed when official SHA-256 cannot be retrieved unless explicitly opted in.
if [[ ! "$EXPECTED_SHA256" =~ ^[a-f0-9]{64}$ ]]; then
  if [[ "${ARKMATES_ALLOW_UNVERIFIED_SHA256:-0}" != "1" ]]; then
    fail "无法从 GitHub 官方获取 ${PKG_NAME} 的 SHA-256 校验摘要，为确保安全已中止安装。请检查网络后重试，或访问 https://www.fromfuture.top/arkmates/ 手动下载（如确需跳过在线摘要核对，可设置 ARKMATES_ALLOW_UNVERIFIED_SHA256=1）。"
  fi
  log "警告：已显式跳过远程 SHA-256 核对（ARKMATES_ALLOW_UNVERIFIED_SHA256=1）。"
fi

# 5. Download with automatic mirror fallback, HTTP Range resume (handling CURLE_RANGE_ERROR=33) and ZIP integrity check.
DOWNLOADED=0
for base in "${BEST_MIRRORS[@]}"; do
  url="${base//\{version\}/$VERSION}${PKG_NAME}"
  log "正在下载: ${url}"
  rc=0
  curl -fL --continue-at - --connect-timeout 12 --speed-time 15 --speed-limit 1024 --progress-bar -o "$ZIP_PART" "$url" || rc=$?
  if [[ $rc -eq 33 ]]; then
    log "当前线路不支持断点续传，重置后重新下载…"
    rm -f "$ZIP_PART"
    rc=0
    curl -fL --connect-timeout 12 --speed-time 15 --speed-limit 1024 --progress-bar -o "$ZIP_PART" "$url" || rc=$?
  fi
  if [[ $rc -eq 0 && -s "$ZIP_PART" ]]; then
    # Reject HTML error pages returned with HTTP 200 before exiting mirror loop.
    if unzip -tq "$ZIP_PART" >/dev/null 2>&1; then
      mv -f "$ZIP_PART" "$ZIP_FILE"
      DOWNLOADED=1
      break
    fi
    log "下载内容不是有效的 ZIP 安装包，已丢弃并切换下一线路…"
    rm -f "$ZIP_PART"
    continue
  fi
  log "当前线路中断 (exit ${rc})，尝试切换下一条线路续传…"
done

if [[ $DOWNLOADED -ne 1 || ! -s "$ZIP_FILE" ]]; then
  fail "所有下载线路均未完成下载，请重试或前往 https://www.fromfuture.top/arkmates/ 下载完整安装包。"
fi

# 6. Verify SHA-256 digest.
if [[ "$EXPECTED_SHA256" =~ ^[a-f0-9]{64}$ ]]; then
  ACTUAL_SHA256="$(shasum -a 256 "$ZIP_FILE" | awk '{print $1}')"
  if [[ "$ACTUAL_SHA256" != "$EXPECTED_SHA256" ]]; then
    fail "SHA-256 完整性校验失败（预期 ${EXPECTED_SHA256}，实际 ${ACTUAL_SHA256}）。"
  fi
  log "SHA-256 完整性校验通过。"
fi

# 7. Extract into same filesystem as INSTALL_DIR for atomic rename, and verify bundle identity & signature.
STAGE_IN_DEST="${INSTALL_DIR}/.ArkMates.staging.$$"
BACKUP_IN_DEST="${INSTALL_DIR}/.ArkMates.backup.$$"
mkdir -p "$STAGE_IN_DEST"
log "正在解压并校验应用签名与版本…"
ditto -x -k "$ZIP_FILE" "$STAGE_IN_DEST"

STAGED_APP="${STAGE_IN_DEST}/ArkMates.app"
if [[ ! -d "$STAGED_APP" ]]; then
  fail "压缩包中未找到 ArkMates.app。"
fi
codesign --verify --deep --strict "$STAGED_APP"
lipo "$STAGED_APP/Contents/MacOS/ArkMates" -verify_arch "$LIPO_ARCH"
ACTUAL_BUNDLE_ID="$(plutil -extract CFBundleIdentifier raw "$STAGED_APP/Contents/Info.plist")"
if [[ "$ACTUAL_BUNDLE_ID" != "$EXPECTED_BUNDLE_ID" ]]; then
  fail "应用 Bundle ID 不符（预期 ${EXPECTED_BUNDLE_ID}，实际 ${ACTUAL_BUNDLE_ID}）。"
fi
ACTUAL_VER="$(plutil -extract CFBundleShortVersionString raw "$STAGED_APP/Contents/Info.plist")"
if [[ "$ACTUAL_VER" != "$VERSION" ]]; then
  fail "应用版本不符（预期 ${VERSION}，实际 ${ACTUAL_VER}）。"
fi
if [[ ! -f "$STAGED_APP/Contents/Resources/runtime-manifest.json" ]]; then
  fail "应用缺少 runtime-manifest.json。"
fi

# 8. Gracefully stop running ArkMates and atomically swap inside INSTALL_DIR.
TARGET_APP="${INSTALL_DIR}/ArkMates.app"
if pgrep -x "ArkMates" >/dev/null 2>&1; then
  log "正在关闭运行中的 ArkMates…"
  osascript -e 'tell application "ArkMates" to quit' >/dev/null 2>&1 || true
  for _ in 1 2 3 4 5 6 7 8 9 10; do
    pgrep -x "ArkMates" >/dev/null 2>&1 || break
    sleep 0.5
  done
  if pgrep -x "ArkMates" >/dev/null 2>&1; then
    pkill -TERM -x "ArkMates" >/dev/null 2>&1 || true
    sleep 1
  fi
fi

if [[ -d "$TARGET_APP" ]]; then
  mv "$TARGET_APP" "$BACKUP_IN_DEST"
fi

if ! mv "$STAGED_APP" "$TARGET_APP"; then
  if [[ -d "$BACKUP_IN_DEST" && ! -d "$TARGET_APP" ]]; then
    mv "$BACKUP_IN_DEST" "$TARGET_APP" || true
  fi
  fail "无法写入目标目录 ${TARGET_APP}。"
fi

xattr -dr com.apple.quarantine "$TARGET_APP" 2>/dev/null || true
log "ArkMates v${VERSION} 已安装到 ${TARGET_APP}（后续更新将自动采用增量更新）。"
open -a "$TARGET_APP"
