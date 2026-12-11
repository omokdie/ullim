#!/usr/bin/env python3
"""NSIS 플러그인 압축을 푼 폴더에서 32비트 유니코드(x86-unicode) DLL 을 골라 한 폴더에 모은다 (GitHub Actions 빌드용).

    python3 build/pick_nsis_plugins.py <압축 푼 폴더> <모을 폴더>

설치 프로그램(build/installer/ullim.nsi)이 쓰는 플러그인: nsProcess(실행 중인 울림 닫기) · WinShell(바로 가기 AUMID).
nsProcess 1.6 은 Plugin/nsProcessW.dll 이 유니코드판(→ nsProcess.dll 로 이름 바꿈), 새 판은 Plugins/x86-unicode/nsProcess.dll.
"""
import os
import shutil
import struct
import sys


def machine(path):
    """PE 파일의 CPU (0x14c = 32비트 x86, 0x8664 = x64), PE 가 아니면 None"""
    with open(path, 'rb') as f:
        head = f.read(0x40)
        if head[:2] != b'MZ':
            return None
        f.seek(struct.unpack_from('<I', head, 0x3c)[0])
        pe = f.read(6)
    return struct.unpack_from('<H', pe, 4)[0] if pe[:4] == b'PE\0\0' else None


def pick(root, name, unicode_alias=None):
    found = []
    for dp, _, files in os.walk(root):
        for f in files:
            low = f.lower()
            if low not in (name.lower(), (unicode_alias or '').lower()):
                continue
            p = os.path.join(dp, f)
            if machine(p) != 0x14c:
                continue
            rel = os.path.relpath(p, root).lower().replace('\\', '/')
            score = (10 if 'x86-unicode' in rel else 0) + (5 if 'unicode' in rel else 0) + (4 if unicode_alias and low == unicode_alias.lower() else 0) - (10 if 'ansi' in rel else 0)
            found.append((score, rel, p))
    if not found:
        sys.exit(f'{name}: 32비트 DLL 을 찾지 못했어요')
    found.sort(reverse=True)
    print(f'{name} <- {found[0][1]}  (후보: {", ".join(r for _, r, _ in found)})')
    return found[0][2]


def main():
    src, dst = sys.argv[1], sys.argv[2]
    os.makedirs(dst, exist_ok=True)
    shutil.copyfile(pick(src, 'nsProcess.dll', 'nsProcessW.dll'), os.path.join(dst, 'nsProcess.dll'))
    shutil.copyfile(pick(src, 'WinShell.dll'), os.path.join(dst, 'WinShell.dll'))


if __name__ == '__main__':
    main()
