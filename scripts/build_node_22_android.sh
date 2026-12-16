#!/usr/bin/env bash
# build_node_22_android.sh — 自建 16KB 页对齐的 Node 22 Android libnode.so（WSL/Linux + NDK）。
#
# 背景（2026-12 评估）：
#   - 上游 nodejs-mobile 最新只发到 18.20.4（官方 18.20.4-2 已按 16KB 重编）；
#   - 社区 fork AtFlun/nodejs-mobile 有 Node 22.23.2 预编译，但实测 PT_LOAD 仍是 4KB（0x1000）对齐，
#     不能用于 Android 15 16KB 页设备；
#   - 官方 16KB 修法（nodejs-mobile commit d9552e0 / PR #154）是在构建时设置
#     LDFLAGS='-Wl,-z,max-page-size=16384'。
#
# 本脚本把该修法复用到 fork v22.23.2 源码：
#   1) clone（或复用已 clone 的）AtFlun/nodejs-mobile tag；
#   2) LDFLAGS='-Wl,-z,max-page-size=16384' ./android-configure <NDK> <API> <arch>；
#   3) make；拷贝 out_android/bin/<abi>/libnode.so + include/node；
#   4) 用 NDK llvm-readelf 校验 PT_LOAD 最小对齐 >= 0x4000 且 node::Start 导出，否则失败。
#
# 前置（需要 Linux 版 NDK；Windows SDK 里的 NDK 只有 windows-x86_64 prebuilt，不能直接在 WSL 用）：
#   - Android NDK r27b/r27c Linux（例如解压到 /opt/android-ndk-r27b）
#   - git / make / g++ / python3 (3.10–3.14) / unzip
#   - 内存建议 >= 8GB（7–8GB 机器可加 swap；建议 --jobs 6）
#
# 用法：
#   bash scripts/build_node_22_android.sh --ndk /opt/android-ndk-r27b --abi arm64-v8a
#   bash scripts/build_node_22_android.sh --ndk /opt/android-ndk-r27b --abi x86_64 --out /mnt/c/Users/one/apkdev/node-runtime/v22.23.2-16k
# 产物根目录结构：bin/<abi>/libnode.so + include/node，可直接作为 Windows 侧：
#   powershell scripts\node_prep.ps1 -Abi arm64-v8a -Version 22.23.2 -LibnodeRoot <out>
#
# 注意：自建产物需要在真机验证（16KB 页设备启动、hello、selftest、站点脚本）；
#       未验证前默认引擎仍是官方 18.20.4-2（16KB 对齐）。
set -euo pipefail

NDK="${ANDROID_NDK_HOME:-${ANDROID_NDK_ROOT:-}}"
ABI="arm64-v8a"
TAG="v22.23.2"
REPO="${NODE22_REPO:-https://github.com/AtFlun/nodejs-mobile.git}"
WORKDIR="${NODE22_WORKDIR:-$HOME/.cache/rou-node22-build}"
OUT=""
JOBS="$(nproc 2>/dev/null || echo 4)"
API="24"
SRC_OPT="${NODE22_SRC:-}"

usage() {
  sed -n '1,40p' "$0" | sed 's/^# \{0,1\}//'
  cat <<'EOF'

Options:
  --ndk <dir>      Android NDK（Linux prebuilt）目录
  --abi <abi>      arm64-v8a（默认）| x86_64
  --tag <tag>      fork tag/分支（默认 v22.23.2）
  --repo <url>     fork git 地址（默认 https://github.com/AtFlun/nodejs-mobile.git）
  --workdir <dir>  工作目录（默认 ~/.cache/rou-node22-build）
  --src <dir>      已解压的源码目录（可选；离线/已下载 tarball 时用，免 clone）
  --out <dir>      产物目录（默认 <workdir>/out_android）
  --api <n>        ANDROID_TARGET_SDK_VERSION（默认 24；nodejs-mobile CI 用 24）
  --jobs <n>       make -j（默认 nproc）
  -h, --help       显示帮助
EOF
}

while [ $# -gt 0 ]; do
  case "$1" in
    --ndk) NDK="$2"; shift 2 ;;
    --abi) ABI="$2"; shift 2 ;;
    --tag) TAG="$2"; shift 2 ;;
    --repo) REPO="$2"; shift 2 ;;
    --workdir) WORKDIR="$2"; shift 2 ;;
    --src) SRC_OPT="$2"; shift 2 ;;
    --out) OUT="$2"; shift 2 ;;
    --api) API="$2"; shift 2 ;;
    --jobs) JOBS="$2"; shift 2 ;;
    -h|--help) usage; exit 0 ;;
    *) echo "未知参数: $1" >&2; usage >&2; exit 2 ;;
  esac
done

case "$ABI" in
  arm64-v8a) ARCH="arm64" ;;
  x86_64) ARCH="x86_64" ;;
  armeabi-v7a) ARCH="arm" ;;
  *) echo "不支持的 ABI: $ABI（Node 22 只支持 arm64-v8a / x86_64）" >&2; exit 2 ;;
esac

if [ -z "$NDK" ] || [ ! -d "$NDK" ]; then
  echo "缺少 Linux Android NDK：请用 --ndk 指定（参见脚本头注释）" >&2
  exit 2
fi
if [ ! -d "$NDK/toolchains/llvm/prebuilt/linux-x86_64" ]; then
  echo "NDK 不是 Linux 版或缺少 linux-x86_64 工具链: $NDK/toolchains/llvm/prebuilt/linux-x86_64" >&2
  ls "$NDK/toolchains/llvm/prebuilt" 2>/dev/null >&2 || true
  exit 2
fi

READELF="$NDK/toolchains/llvm/prebuilt/linux-x86_64/bin/llvm-readelf"
for bin in git make g++ python3; do
  command -v "$bin" >/dev/null 2>&1 || { echo "缺少构建命令: $bin" >&2; exit 2; }
done
[ -x "$READELF" ] || { echo "缺少 llvm-readelf: $READELF" >&2; exit 2; }

mkdir -p "$WORKDIR"
SRC="${SRC_OPT:-$WORKDIR/nodejs-mobile-$TAG}"
if [ -f "$SRC/android-configure" ]; then
  echo "[1/4] 复用源码 $SRC"
elif [ ! -d "$SRC/.git" ]; then
  echo "[1/4] clone $REPO @ $TAG -> $SRC"
  git clone --depth 1 --branch "$TAG" "$REPO" "$SRC"
else
  echo "[1/4] 复用源码 $SRC"
fi

cd "$SRC"
echo "[2/4] android-configure (NDK=$NDK api=$API arch=$ARCH)"
# 关键：16KB 对齐（与官方 nodejs-mobile commit d9552e0 / PR #154 相同的构建参数）
export LDFLAGS="-Wl,-z,max-page-size=16384"
# GitHub tarball 里的 configure 可能没有执行位（android_configure 会 exec ./configure，失败会被吞掉）
chmod +x configure android-configure 2>/dev/null || true
bash ./android-configure "$NDK" "$API" "$ARCH"
[ -f config.gypi ] || { echo "android-configure 未生成 config.gypi（检查 ./configure 执行位与 LDFLAGS）" >&2; exit 1; }

echo "[3/4] make -j$JOBS（首次约 15–40 分钟）"
make -j"$JOBS"

LIB=""
for cand in out/Release/lib.target/libnode.so out/Release/obj.target/libnode.so; do
  if [ -f "$cand" ]; then LIB="$cand"; break; fi
done
[ -n "$LIB" ] || { echo "构建结束但找不到 libnode.so（out/Release/lib.target 或 obj.target）" >&2; exit 1; }

OUT="${OUT:-$WORKDIR/out_android}"
mkdir -p "$OUT/bin/$ABI" "$OUT/include"
cp "$LIB" "$OUT/bin/$ABI/libnode.so"
rm -rf "$OUT/include/node"
cp -R include/node "$OUT/include/node"

echo "[4/4] 校验 ELF 对齐 / 符号"
MIN_ALIGN="$("$READELF" -l "$OUT/bin/$ABI/libnode.so" \
  | awk '$1=="LOAD"{print $NF}' | sort | head -1)"
[ -n "$MIN_ALIGN" ] || { echo "无法解析 LOAD 对齐" >&2; exit 1; }
echo "  PT_LOAD 最小对齐: $MIN_ALIGN"
# 0x4000 的十六进制字符串比较（sort/awk 后一般是 0x4000）
if [ "$((MIN_ALIGN))" -lt 16384 ]; then
  echo "FAIL: PT_LOAD 最小对齐 $MIN_ALIGN < 0x4000（16KB），不能用于 16KB 页设备" >&2
  echo "      检查 android-configure 是否清掉了 LDFLAGS（node.gyp common ldflags）" >&2
  exit 1
fi
"$READELF" --dyn-syms "$OUT/bin/$ABI/libnode.so" | grep -q '_ZN4node5StartEiPPc' \
  || { echo "FAIL: node::Start 符号未导出" >&2; exit 1; }

echo ""
echo "OK: $OUT"
echo "  bin/$ABI/libnode.so  $(ls -lh "$OUT/bin/$ABI/libnode.so" | awk '{print $5}')"
echo "  include/node/       $(find "$OUT/include/node" -type f | wc -l) files"
echo ""
echo "Windows 侧打包（示例）："
echo "  powershell -NoProfile -ExecutionPolicy Bypass -File scripts\\node_prep.ps1 -Abi $ABI -Version 22.23.2 -LibnodeRoot <linux-to-windows-path>"
