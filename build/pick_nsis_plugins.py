#!/usr/bin/env python3
"""NSIS 플러그인 압축을 푼 폴더에서 32비트 유니코드(x86-unicode) DLL 을 골라 한 폴더에 모은다 (GitHub Actions 빌드용).

    python3 build/pick_nsis_plugins.py <압축 푼 폴더> <모을 폴더> [지난 설치 파일.exe]

설치 프로그램(build/installer/ullim.nsi)이 쓰는 플러그인: nsProcess(실행 중인 울림 닫기) · WinShell(바로 가기 AUMID).
nsProcess: 위키의 nsProcess.zip(1.7)에는 ANSI 판만 들어 있어(유니코드 설치 프로그램에서는 "Ullim.exe" 를 "U" 로 읽음),
  유니코드판이 없으면 지난 릴리스의 설치 파일 안에 든 것(1.3.1 까지 쓴 4608바이트 유니코드판)을 꺼내 쓴다.
"""
import hashlib
import lzma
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


# 정해진 영문 DLL 이름만 받는 함수라 유니코드 플러그인도 흔히 A 판을 씀 (1.3.1 의 WinShell 도 LoadLibraryA 하나뿐)
NEUTRAL = {'LoadLibraryA', 'GetModuleHandleA'}


def charset(path):
    """'unicode' · 'ansi' · '?' — 문자열을 다루는 윈도우 함수의 W/A 판으로 가린다 ('?' = 가릴 수 없음, 막지 않음)"""
    names = imports(path) - NEUTRAL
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
    sha = hashlib.sha256(open(found[0][2], 'rb').read()).hexdigest()
    print(f'{name} <- {found[0][1]}  {cs}  sha256 {sha[:16]}  (후보: {", ".join(r for _, r, _ in found)})')
    if cs[0] == 'ansi':
        sys.exit(f'{name}: ANSI 판이에요 — 유니코드 설치 프로그램에서는 글자를 잘못 읽어요')
    return found[0][2]


def from_installer(exe, marker):
    """NSIS 설치 파일(SetCompressor /SOLID lzma)의 압축을 앞에서부터 풀어, marker 가 든 DLL 을 찾아 돌려준다 (없으면 None).
    풀린 내용은 [4바이트 길이][데이터] 의 연속 — 맨 앞이 설정 · 그다음 플러그인들, 그 뒤에 앱 파일들"""
    d = open(exe, 'rb').read()
    i = d.find(b'\xef\xbe\xad\xdeNullsoftInst')
    if i < 0:
        return None
    start = i + 24
    props = d[start:start + 5]
    lc, rest = props[0] % 9, props[0] // 9
    filt = {'id': lzma.FILTER_LZMA1, 'dict_size': struct.unpack_from('<I', props, 1)[0], 'lc': lc, 'lp': rest % 5, 'pb': rest // 5}
    buf = lzma.LZMADecompressor(format=lzma.FORMAT_RAW, filters=[filt]).decompress(d[start + 5:], max_length=8_000_000)
    pos = 0
    for _ in range(64):
        if pos + 4 > len(buf):
            break
        ln = struct.unpack_from('<I', buf, pos)[0] & 0x7fffffff
        if pos + 4 + ln > len(buf):
            break
        blob = buf[pos + 4:pos + 4 + ln]
        if blob[:2] == b'MZ' and marker in blob:
            return blob
        pos += 4 + ln
    return None


def main():
    src, dst = sys.argv[1], sys.argv[2]
    prev = sys.argv[3] if len(sys.argv) > 3 else None
    os.makedirs(dst, exist_ok=True)
    out = os.path.join(dst, 'nsProcess.dll')
    try:
        shutil.copyfile(pick(src, 'nsProcess.dll', 'nsProcessW.dll'), out)
    except SystemExit as e:
        if not prev:
            raise
        print(e, '→ 지난 설치 파일에서 꺼냄:', prev)
        blob = from_installer(prev, b'_FindProcess')
        if not blob:
            sys.exit('지난 설치 파일에서도 nsProcess 를 찾지 못했어요')
        open(out, 'wb').write(blob)
        cs = charset(out)
        print(f'nsProcess.dll <- {os.path.basename(prev)} ({len(blob)} 바이트)  {cs}  sha256 {hashlib.sha256(blob).hexdigest()[:16]}')
        if cs[0] == 'ansi' or machine(out) != 0x14c:
            sys.exit('꺼낸 nsProcess 도 유니코드 32비트가 아니에요')
    shutil.copyfile(pick(src, 'WinShell.dll'), os.path.join(dst, 'WinShell.dll'))


if __name__ == '__main__':
    main()
