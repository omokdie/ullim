#!/usr/bin/env python3
"""두 APK 의 내용(서명 파일 META-INF/*.SF · *.RSA · *.EC · *.DSA · MANIFEST.MF 와 서명 블록 말고)이 같은지 확인한다.

    python3 build/apk_same_content.py <서명 안 한.apk> <서명한.apk>

GitHub Actions 가 만든 APK 를 다른 곳에서 서명해 올렸을 때, 서명 말고는 아무것도 바뀌지 않았는지 보는 데 쓴다.
압축을 푼 내용 · 압축 방식 · 무압축 항목의 4바이트 정렬(안드로이드 11+ 는 resources.arsc 가 그래야 설치됨)까지 본다.
"""
import re
import struct
import sys
import zipfile

SIG = re.compile(r'^META-INF/([^/]+\.(SF|RSA|DSA|EC)|MANIFEST\.MF)$', re.I)


def entries(path):
    out = {}
    raw = open(path, 'rb').read()
    with zipfile.ZipFile(path) as z:
        for i in z.infolist():
            if SIG.match(i.filename):
                continue
            n, e = struct.unpack_from('<HH', raw, i.header_offset + 26)
            start = i.header_offset + 30 + n + e
            out[i.filename] = (i.compress_type, i.CRC, i.file_size, z.read(i), start)
    return out


def main():
    a, b = entries(sys.argv[1]), entries(sys.argv[2])
    bad = sorted(set(a) ^ set(b))
    bad += [k for k in sorted(set(a) & set(b)) if a[k][:4] != b[k][:4]]
    misaligned = [k for k, v in b.items() if v[0] == zipfile.ZIP_STORED and v[4] % 4]
    if bad or misaligned:
        print('다름:', bad[:20], '정렬 안 됨:', misaligned[:20])
        sys.exit(1)
    print(f'같은 내용 ({len(b)}개 항목), 무압축 항목 정렬 OK')


if __name__ == '__main__':
    main()
