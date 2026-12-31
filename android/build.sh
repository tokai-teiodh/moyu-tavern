#!/usr/bin/env bash
# 墨语 Moyu 安卓原生壳 B0 —— 零 Gradle 构建管线
#   aapt2 compile -> aapt2 link (-A assets) -> javac --release 17 -> jar -> d8 -> zipalign -> apksigner
# 用法：
#   bash android/build.sh --orientation portrait|landscape [--version-name X] [--version-code N]
# 产物：moyu-tavern/release/Moyu-<Portrait|Landscape>-<version>.apk
set -euo pipefail

ROTATION="portrait"
VERSION_NAME=""
VERSION_CODE=""

usage() {
  cat <<'EOF'
用法: bash android/build.sh [选项]
  --orientation portrait|landscape   屏幕方向（默认 portrait）
  --version-name NAME                覆盖 versionName（默认读取 package.json）
  --version-code N                   覆盖 versionCode（默认 1）
  -h, --help                         显示帮助
环境变量: ANDROID_SDK_DIR / BUILD_TOOLS_DIR / ANDROID_JAR / MOYU_JDK_BIN / MOYU_KEYSTORE / MOYU_KS_PASS / MOYU_KEY_ALIAS / MOYU_KEY_PASS
EOF
}

while [ $# -gt 0 ]; do
  case "$1" in
    --orientation) ROTATION="${2:-}"; shift 2 ;;
    --orientation=*) ROTATION="${1#*=}"; shift ;;
    --version-name) VERSION_NAME="${2:-}"; shift 2 ;;
    --version-name=*) VERSION_NAME="${1#*=}"; shift ;;
    --version-code) VERSION_CODE="${2:-}"; shift 2 ;;
    --version-code=*) VERSION_CODE="${1#*=}"; shift ;;
    -h|--help) usage; exit 0 ;;
    *) echo "未知参数: $1" >&2; usage; exit 2 ;;
  esac
done

case "$ROTATION" in
  portrait)  SCREEN_ORIENTATION="portrait"; OUT_TAG="Portrait" ;;
  landscape) SCREEN_ORIENTATION="sensorLandscape"; OUT_TAG="Landscape" ;;
  *) echo "无效的 --orientation: $ROTATION（只接受 portrait 或 landscape）" >&2; exit 2 ;;
esac

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"
DIST_DIR="$PROJECT_ROOT/dist"
PLUGINS_DIR="$PROJECT_ROOT/plugins"
RELEASE_DIR="$PROJECT_ROOT/release"

SDK_DIR="${ANDROID_SDK_DIR:-D:/Android/Sdk}"
BT_DIR="${BUILD_TOOLS_DIR:-$SDK_DIR/build-tools/36.0.0}"
ANDROID_JAR="${ANDROID_JAR:-$SDK_DIR/platforms/android-34/android.jar}"
KEYSTORE="${MOYU_KEYSTORE:-D:/Android/debug.keystore}"
KS_PASS="${MOYU_KS_PASS:-android}"
KEY_ALIAS="${MOYU_KEY_ALIAS:-androiddebugkey}"
KEY_PASS="${MOYU_KEY_PASS:-android}"

fail() { echo "构建失败: $*" >&2; exit 1; }
need_file() { [ -f "$1" ] || fail "找不到文件: $1"; }

# ---- 工具链定位 ----
JDK_BIN=""
for cand in "${MOYU_JDK_BIN:-}" "D:/Program Files/Java/jdk-21/bin" "${JAVA_HOME:-}/bin"; do
  [ -n "$cand" ] || continue
  if [ -x "$cand/javac.exe" ] || [ -x "$cand/javac" ]; then JDK_BIN="$cand"; break; fi
done
if [ -z "$JDK_BIN" ]; then
  JAVAC_FOUND="$(command -v javac 2>/dev/null || true)"
  if [ -n "$JAVAC_FOUND" ]; then JDK_BIN="$(dirname "$JAVAC_FOUND")"; fi
fi
[ -n "$JDK_BIN" ] || fail "找不到 JDK（javac）。请设置 MOYU_JDK_BIN 或 JAVA_HOME。"

JAVAC="$JDK_BIN/javac.exe"; [ -x "$JAVAC" ] || JAVAC="$JDK_BIN/javac"
JAR="$JDK_BIN/jar.exe"; [ -x "$JAR" ] || JAR="$JDK_BIN/jar"
AAPT2="$BT_DIR/aapt2.exe"; [ -x "$AAPT2" ] || AAPT2="$BT_DIR/aapt2"
D8="$BT_DIR/d8.bat"; [ -f "$D8" ] || D8="$BT_DIR/d8"
ZIPALIGN="$BT_DIR/zipalign.exe"; [ -x "$ZIPALIGN" ] || ZIPALIGN="$BT_DIR/zipalign"
APKSIGNER="$BT_DIR/apksigner.bat"; [ -f "$APKSIGNER" ] || APKSIGNER="$BT_DIR/apksigner"

need_file "$ANDROID_JAR"
need_file "$KEYSTORE"
[ -x "$JAVAC" ] || fail "找不到 javac: $JAVAC"
[ -x "$JAR" ] || fail "找不到 jar: $JAR"
[ -x "$AAPT2" ] || fail "找不到 aapt2: $AAPT2"
[ -f "$D8" ] || fail "找不到 d8: $D8"
[ -x "$ZIPALIGN" ] || fail "找不到 zipalign: $ZIPALIGN"
[ -f "$APKSIGNER" ] || fail "找不到 apksigner: $APKSIGNER"
[ -f "$DIST_DIR/index.html" ] || fail "缺少 $DIST_DIR/index.html，请先在 moyu-tavern 下执行 npm run build"

if [ -z "$VERSION_NAME" ]; then
  VERSION_NAME="$(sed -n 's/.*"version"[[:space:]]*:[[:space:]]*"\([^"]*\)".*/\1/p' "$PROJECT_ROOT/package.json" | head -1)"
fi
[ -n "$VERSION_NAME" ] || VERSION_NAME="1.0.0"
VERSION_CODE="${VERSION_CODE:-1}"

# 可选 Python（修正 Windows 版 aapt2 写入 assets 的反斜杠分隔路径）
PYTHON_BIN="${MOYU_PYTHON:-}"
if [ -z "$PYTHON_BIN" ]; then
  for cand in "D:/Scripts/python.exe" "python.exe" "python" "python3" "py"; do
    if command -v "$cand" >/dev/null 2>&1 || [ -x "$cand" ]; then PYTHON_BIN="$cand"; break; fi
  done
fi

# MSYS 路径 -> Windows 路径（给 .bat 用）
winpath() {
  if command -v cygpath >/dev/null 2>&1; then cygpath -m "$1"; else printf '%s' "$1"; fi
}

BUILD_DIR="$SCRIPT_DIR/build/$ROTATION"
echo "== 配置 =="
echo "  工程:     $PROJECT_ROOT"
echo "  方向:     $ROTATION ($SCREEN_ORIENTATION)"
echo "  版本:     $VERSION_NAME ($VERSION_CODE)"
echo "  JDK:      $JDK_BIN"
echo "  SDK:      $BT_DIR"
echo "  Keystore: $KEYSTORE"

rm -rf "$BUILD_DIR"
mkdir -p "$BUILD_DIR/assets" "$BUILD_DIR/gen" "$BUILD_DIR/classes" "$BUILD_DIR/dex"

echo "== 准备 assets =="
cp -R "$DIST_DIR" "$BUILD_DIR/assets/dist"
if [ -d "$PLUGINS_DIR" ]; then cp -R "$PLUGINS_DIR" "$BUILD_DIR/assets/plugins"; fi
cp "$SCRIPT_DIR/assets/native-shim.js" "$BUILD_DIR/assets/native-shim.js"
echo "  dist 文件数: $(find "$BUILD_DIR/assets/dist" -type f | wc -l | tr -d ' ')"
echo "  plugins 数量: $(find "$BUILD_DIR/assets/plugins" -maxdepth 1 -mindepth 1 -type d 2>/dev/null | wc -l | tr -d ' ')"

echo "== 生成 Manifest =="
sed "s/__SCREEN_ORIENTATION__/$SCREEN_ORIENTATION/g" "$SCRIPT_DIR/AndroidManifest.xml" > "$BUILD_DIR/AndroidManifest.xml"
if grep -q "__SCREEN_ORIENTATION__" "$BUILD_DIR/AndroidManifest.xml"; then fail "Manifest 方向占位符未替换"; fi

echo "== aapt2 compile =="
"$AAPT2" compile --dir "$SCRIPT_DIR/res" -o "$BUILD_DIR/res.zip"

echo "== aapt2 link =="
"$AAPT2" link \
  -o "$BUILD_DIR/base.apk" \
  -I "$ANDROID_JAR" \
  --manifest "$BUILD_DIR/AndroidManifest.xml" \
  -A "$BUILD_DIR/assets" \
  --java "$BUILD_DIR/gen" \
  --min-sdk-version 26 \
  --target-sdk-version 34 \
  --version-code "$VERSION_CODE" \
  --version-name "$VERSION_NAME" \
  "$BUILD_DIR/res.zip"

echo "== javac =="
SRC_FILES=("$SCRIPT_DIR"/src/com/moyu/tavern/*.java)
R_JAVA="$BUILD_DIR/gen/com/moyu/tavern/R.java"
need_file "$R_JAVA"
"$JAVAC" --release 17 -encoding UTF-8 -Xlint:-options -cp "$ANDROID_JAR" -d "$BUILD_DIR/classes" "${SRC_FILES[@]}" "$R_JAVA"

echo "== jar =="
(cd "$BUILD_DIR/classes" && "$JAR" cf ../classes.jar .)

echo "== d8 =="
rm -f "$BUILD_DIR"/dex/*.dex
"$D8" --lib "$ANDROID_JAR" --min-api 26 --output "$(winpath "$BUILD_DIR/dex")" "$(winpath "$BUILD_DIR/classes.jar")"
[ -f "$BUILD_DIR/dex/classes.dex" ] || fail "d8 未生成 classes.dex"

echo "== package =="
cp "$BUILD_DIR/base.apk" "$BUILD_DIR/unsigned.apk"
(cd "$BUILD_DIR" && "$JAR" uf unsigned.apk -C dex classes.dex)
if [ -n "$PYTHON_BIN" ] && [ -f "$SCRIPT_DIR/tools/fix_asset_paths.py" ]; then
  echo "== 修正 assets 路径分隔符（Windows aapt2 反斜杠 -> 正斜杠）=="
  "$PYTHON_BIN" "$(winpath "$SCRIPT_DIR/tools/fix_asset_paths.py")" "$(winpath "$BUILD_DIR/unsigned.apk")" "$(winpath "$BUILD_DIR/unsigned-fixed.apk")"
  mv -f "$BUILD_DIR/unsigned-fixed.apk" "$BUILD_DIR/unsigned.apk"
else
  echo "警告: 未找到 Python，跳过 assets 路径分隔符修正（运行期由 AssetServlet 回退处理）" >&2
fi
"$ZIPALIGN" -f 4 "$BUILD_DIR/unsigned.apk" "$BUILD_DIR/aligned.apk"

echo "== sign =="
mkdir -p "$RELEASE_DIR"
OUT_APK="$RELEASE_DIR/Moyu-${OUT_TAG}-${VERSION_NAME}.apk"
rm -f "$OUT_APK" "${OUT_APK}.idsig"
"$APKSIGNER" sign \
  --ks "$KEYSTORE" \
  --ks-pass "pass:$KS_PASS" \
  --key-pass "pass:$KEY_PASS" \
  --ks-key-alias "$KEY_ALIAS" \
  --out "$(winpath "$OUT_APK")" \
  "$(winpath "$BUILD_DIR/aligned.apk")"

echo "== verify =="
"$APKSIGNER" verify --print-certs "$(winpath "$OUT_APK")" || fail "apksigner verify 失败"
echo "-- aapt2 dump badging --"
"$AAPT2" dump badging "$OUT_APK" | grep -E "^(package:|minSdkVersion|targetSdkVersion|uses-permission|launchable-activity|application-label:)" || true
echo "-- manifest 关键属性 --"
"$AAPT2" dump xmltree --file AndroidManifest.xml "$OUT_APK" | grep -E "screenOrientation|usesCleartextTraffic|allowBackup|windowSoftInputMode|configChanges" || true
echo "-- assets 检查 --"
"$JAR" tf "$OUT_APK" | grep -c "^assets/dist/" | sed 's/^/  assets\/dist 条目: /' || true
"$JAR" tf "$OUT_APK" | grep -c '^assets/.*\\' | sed 's/^/  反斜杠分隔条目: /' || true
"$JAR" tf "$OUT_APK" | grep -E "^assets/(dist/index.html|plugins/[^/]+/plugin.json)$" | head -4 || true
echo "== 完成 =="
ls -la "$OUT_APK"
