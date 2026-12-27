#!/usr/bin/env python3
"""GitHub Actions(.github/workflows/release.yml)에서: 서명한 APK 를 초안 릴리스에 붙이고, 원하면 공개한다.

build/<버전> 브랜치의 ci/ 폴더를 본다.
  ci/Ullim-<버전>.apk  서명한 APK — 울림 키 지문 · versionCode · 서명 안 한 APK 와 같은 내용인지 확인하고 Ullim-<버전>.apk 로 붙임
  ci/release.md        첫 줄 '# 제목', 나머지는 본문. {SHA_EXE} · {SHA_APK} 는 붙은 파일의 SHA-256 으로 바뀜
  ci/PUBLISH           있으면 (위 확인과 파일이 다 갖춰졌을 때) 초안을 공개 — 태그 v<버전> 이 빌드한 커밋에 생김
서명 키는 GitHub 에 없다. 서명은 키가 있는 곳에서 build/ApkSign.java 로.
"""
import glob
import hashlib
import json
import os
import re
import subprocess
import sys
import tempfile

CERT = os.environ.get('CERT_SHA256', '').lower().replace(':', '')
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def run(*cmd, capture=True):
    r = subprocess.run(cmd, capture_output=capture, text=True)
    if r.returncode:
        sys.exit(f'실패: {" ".join(cmd)}\n{r.stdout}\n{r.stderr}')
    return r.stdout if capture else ''


def sha256(path):
    h = hashlib.sha256()
    with open(path, 'rb') as f:
        for b in iter(lambda: f.read(1 << 20), b''):
            h.update(b)
    return h.hexdigest()


def main():
    ver = json.load(open(os.path.join(ROOT, 'desktop/package.json')))['version']
    vc = re.search(r'^VC=(\d+)$', open(os.path.join(ROOT, 'build/build_android.sh')).read(), re.M).group(1)
    tag = f'v{ver}'
    bt = sorted(glob.glob(os.path.join(os.environ['ANDROID_HOME'], 'build-tools', '3[6-9]*')), key=lambda p: [int(x) for x in re.findall(r'\d+', os.path.basename(p))])[-1]      # 가장 새 것 (release.yml 이 깔아 둠)
    rel = json.loads(run('gh', 'release', 'view', tag, '--json', 'isDraft,assets'))
    publish = os.path.exists(os.path.join(ROOT, 'ci/PUBLISH'))
    if not rel['isDraft']:
        if publish:
            print(f'{tag} 는 이미 공개됐어요')
            return
        sys.exit(f'{tag} 는 초안이 아니에요 — 공개된 릴리스는 건드리지 않아요')
    names = {a['name'] for a in rel['assets']}
    tmp = tempfile.mkdtemp()
    apk_name, unsigned_name, exe_name = f'Ullim-{ver}.apk', f'Ullim-{ver}-unsigned.apk', f'Ullim-Setup-{ver}.exe'
    apk = os.path.join(ROOT, 'ci', apk_name)

    if os.path.exists(apk):
        out = run(os.path.join(bt, 'apksigner'), 'verify', '--min-sdk-version', '24', '--print-certs', '-v', apk)
        print(out)
        certs = re.findall(r'certificate SHA-256 digest: ([0-9a-f]+)', out)
        if not CERT or certs != [CERT]:
            sys.exit(f'울림 서명 키가 아니에요: {certs}')
        badging = run(os.path.join(bt, 'aapt2'), 'dump', 'badging', apk).splitlines()[0]
        if f"versionCode='{vc}'" not in badging or f"versionName='{ver}'" not in badging:
            sys.exit(f'버전이 맞지 않아요: {badging}')
        local = sha256(apk)
        have = None
        if apk_name in names:
            run('gh', 'release', 'download', tag, '-p', apk_name, '-D', os.path.join(tmp, 'cur'), '--clobber')
            have = sha256(os.path.join(tmp, 'cur', apk_name))
        if have != local:
            if unsigned_name not in names:
                sys.exit('비교할 서명 안 한 APK 가 릴리스에 없어요 — 빌드를 다시 돌려 주세요')
            run('gh', 'release', 'download', tag, '-p', unsigned_name, '-D', tmp, '--clobber')
            print(run(sys.executable, os.path.join(ROOT, 'build/apk_same_content.py'), os.path.join(tmp, unsigned_name), apk))
            run('gh', 'release', 'upload', tag, apk, '--clobber')   # 파일 이름 그대로 Ullim-<버전>.apk
            names.add(apk_name)
            print(f'붙임: {apk_name} {local}')
        else:
            print(f'이미 붙어 있음: {apk_name}')

    if not publish:
        return
    need = [exe_name, apk_name, 'ffmpeg-n7.1.1-source.tar.xz']
    missing = [n for n in need if n not in names]
    if missing or not os.path.exists(apk):
        sys.exit(f'공개하려면 파일이 더 있어야 해요: {missing or [apk]}')
    run('gh', 'release', 'download', tag, '-p', exe_name, '-p', apk_name, '-D', os.path.join(tmp, 'fin'), '--clobber')
    sha_exe, sha_apk = sha256(os.path.join(tmp, 'fin', exe_name)), sha256(os.path.join(tmp, 'fin', apk_name))
    if sha_apk != sha256(apk):
        sys.exit('릴리스의 APK 가 ci/ 의 것과 달라요')
    text = open(os.path.join(ROOT, 'ci/release.md'), encoding='utf-8').read().replace('{SHA_EXE}', sha_exe).replace('{SHA_APK}', sha_apk)
    first, _, body = text.partition('\n')
    if not first.startswith('# '):
        sys.exit('ci/release.md 첫 줄은 "# 제목" 이어야 해요')
    notes = os.path.join(tmp, 'notes.md')
    open(notes, 'w', encoding='utf-8').write(body.strip() + '\n')
    if unsigned_name in names:
        run('gh', 'release', 'delete-asset', tag, unsigned_name, '-y')
    run('gh', 'release', 'edit', tag, '--title', first[2:].strip(), '--notes-file', notes, '--draft=false', '--latest')
    print(f'공개함: {tag}\n  {exe_name} {sha_exe}\n  {apk_name} {sha_apk}')


if __name__ == '__main__':
    main()
