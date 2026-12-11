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


def imports(path):
    """PE32 DLL 이 가져다 쓰는 함수 이름들 (유니코드판인지 보려고: Process32FirstW · lstrcmpiW … 는 유니코드, 끝에 W 가 없거나 A 면 ANSI)"""
    d = open(path, 'rb').read()
    pe = struct.unpack_from('<I', d, 0x3c)[0]
    nsec, optsize = struct.unpack_from('<H', d, pe + 6)[0], struct.unpack_from('<H', d, pe + 20)[0]
    opt = pe + 24
    if struct.unpack_from('<H', d, opt)[0] != 0x10b:
        return set()
    imp_rva = struct.unpack_from('<I', d, opt + 104)[0]
    secs = [struct.unpack_from('<IIII', d, opt + optsize + i * 40 + 8) for i in range(nsec)]   # VirtualSize, VirtualAddress, SizeOfRawData, PointerToRawData

    def off(rva):
        for vs, va, rs, rp in secs:
            if va <= rva < va + max(vs, rs):
                return rva - va + rp
        raise ValueError(rva)

    def cstr(o):
        return d[o:d.index(b'\0', o)].decode('latin-1')
    names, o = set(), off(imp_rva)
    while True:
        oft, _, _, name_rva, ft = struct.unpack_from('<IIIII', d, o)
        if not name_rva:
            break
        t = off(oft or ft)
        while True:
            v = struct.unpack_from('<I', d, t)[0]
            if not v:
                break
            if not v & 0x80000000:
                names.add(cstr(off(v) + 2))
            t += 4
        o += 20
    return names


def charset(path):
    """'unicode' · 'ansi' · '?' — 문자열을 다루는 윈도우 함수의 W/A 판으로 가린다"""
    names = imports(path)
    w = {n for n in names if n.endswith('W') and n[:-1] + 'A' not in names}
    a = {n for n in names if n.endswith('A')} | {n for n in names if n in ('Process32First', 'Process32Next', 'Module32First', 'Module32Next')}
    return ('unicode' if w and not a else 'ansi' if a and not w else '?'), sorted(w)[:6], sorted(a)[:6]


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
    cs = charset(found[0][2])
    print(f'{name} <- {found[0][1]}  {cs}  (후보: {", ".join(r for _, r, _ in found)})')
    if cs[0] == 'ansi':
        sys.exit(f'{name}: ANSI 판이에요 — 유니코드 설치 프로그램에서는 글자를 잘못 읽어요')
    return found[0][2]


def main():
    src, dst = sys.argv[1], sys.argv[2]
    os.makedirs(dst, exist_ok=True)
    shutil.copyfile(pick(src, 'nsProcess.dll', 'nsProcessW.dll'), os.path.join(dst, 'nsProcess.dll'))
    shutil.copyfile(pick(src, 'WinShell.dll'), os.path.join(dst, 'WinShell.dll'))


if __name__ == '__main__':
    main()
