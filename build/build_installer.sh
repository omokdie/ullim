#!/usr/bin/env bash
# 윈도우 설치 파일(Setup.exe) 만들기 — build/win/Ullim 폴더를 NSIS 로 묶음
set -euo pipefail
ROOT=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)
VER=$(python3 -c "import json,sys;print(json.load(open(sys.argv[1]))['version'])" "$ROOT/desktop/package.json")
NSIS=${NSIS:-/home/claude/dl/x/nsis}                     # GitHub Actions: apt 의 nsis → NSIS=/usr/share/nsis MAKENSIS=/usr/bin/makensis
MAKENSIS=${MAKENSIS:-$NSIS/linux/makensis}
PLUG=${PLUG:-/home/claude/dl/x/nsisres/plugins/x86-unicode}
mkdir -p "$ROOT/dist"
cd "$ROOT/build/installer"
NSISDIR="$NSIS" "$MAKENSIS" -V2 -INPUTCHARSET UTF8 \
  -DVERSION="$VER" -DPLUGINS="$PLUG" -DICON="$ROOT/assets/ullim.ico" -DSRC="$ROOT/build/win/Ullim" \
  -DOUTFILE="$ROOT/dist/Ullim-Setup-$VER.exe" ullim.nsi
ls -la "$ROOT/dist/Ullim-Setup-$VER.exe"
