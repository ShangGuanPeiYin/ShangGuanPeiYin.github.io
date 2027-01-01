#!/bin/bash
set -euo pipefail

# Double-clickable macOS online installer launcher for ArkMates.
# Compatible with macOS system /bin/bash 3.2 (safe zero-argument expansion).

INSTALL_URLS=(
  "https://www.fromfuture.top/arkmates/install.sh"
  "https://raw.githubusercontent.com/ShangGuanPeiYin/ArkMates/main/installer/macos/install.sh"
)

for url in "${INSTALL_URLS[@]}"; do
  if script="$(curl -fsSL --connect-timeout 8 --max-time 15 "$url" 2>/dev/null)"; then
    rc=0
    bash -s -- ${1+"$@"} <<< "$script" || rc=$?
    if [[ $rc -ne 0 ]]; then
      echo ""
      read -r -p "安装未完成（退出码 ${rc}），按回车键关闭窗口..."
    fi
    exit "$rc"
  fi
done

echo "[ArkMates] 无法获取在线安装脚本，请检查网络或访问 https://www.fromfuture.top/arkmates/ 手动下载。"
read -r -p "按回车键关闭窗口..."
exit 1
