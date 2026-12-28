# 빌드 · 새 버전 내보내기

울림은 Gradle · npm 없이 SDK 도구로 직접 빌드합니다. 빌드는 이 저장소를 받은 리눅스 작업 환경에서 하고,
결과물(설치 파일 · APK)은 GitHub **Releases** 에 올립니다.

## 버전 올리기 (모두 같은 번호로)

| 파일 | 고칠 곳 |
|---|---|
| `desktop/package.json` | `"version"` — Windows 앱 폴더 · README.txt · 실행 파일 정보(`pe_patch.py`) · 설치 프로그램(`ullim.nsi`)이 여기서 읽어 감 |
| `web/js/app.js` | `const VERSION` — 설정 화면 표시, 가사 의견의 앱 버전 |
| `build/build_android.sh` | `VER=`, `VC=` (versionCode — **매번 1씩 올림**, 안 올리면 업데이트 설치가 안 됨) |

(실행 파일 · 설치 프로그램의 버전은 1.5.0 부터 손으로 적지 않음. 빌드의 `prepare` 가 위 세 곳이 같은지 보고, 설치 시험이 '설정 > 앱'에 적히는 버전을 확인함.)

## GitHub Actions 로 빌드 · 릴리스 (1.3.2 부터 — 작업 환경에 안드로이드 SDK · NSIS · Electron 이 없어도 됨)

서명 키는 GitHub 에 올리지 않는다. Actions 는 **서명 안 한** APK 와 설치 파일을 **초안**(draft) 릴리스에 붙이고,
서명은 키가 있는 곳에서 해 브랜치로 올린다.

0. (선택) 릴리스 전에 안드로이드 쪽만 시험하려면 `test/<이름>` 브랜치로 push → **안드로이드 가상 기기 시험**(아래 '가상 기기')만 돈다. 초안 릴리스는 안 건드림.
1. 버전을 올린 커밋을 `build/<버전>` 브랜치로 push → **설치 파일 빌드** (`.github/workflows/build.yml`, 약 6분) + 가상 기기 시험
   - `v<버전>` 초안 릴리스(대상 = 그 커밋)에 `Ullim-<버전>-unsigned.apk` · `Ullim-Setup-<버전>.exe` · `ffmpeg-n7.1.1-source.tar.xz`(지난 릴리스의 것)
   - 설치 프로그램은 wine 으로 '지난 버전 위에 /S 덮어 설치 → 제거'까지 시험(`test/wine_installer_test.sh`). nsProcess 유니코드판은 지난 설치 파일에서 꺼냄
     (위키의 nsProcess.zip 1.7 은 ANSI 판뿐 — `build/pick_nsis_plugins.py`)
   - 같은 브랜치에 코드를 다시 push 하면 다시 빌드해 초안의 파일을 바꾼다 (`ci/` 만 바꾼 push 는 빌드하지 않음)
2. 서명 안 한 APK 를 받아 서명 (안드로이드 SDK 없이 — 구글 apksig, v2):
   ```bash
   gh api repos/omokdie/ullim/releases --jq '.[] | select(.tag_name=="v<버전>") | .assets[] | {id,name}'   # 초안은 API 로만 보임
   gh api -H "Accept: application/octet-stream" repos/omokdie/ullim/releases/assets/<id> > /tmp/u.apk
   curl -fsSLO https://repo1.maven.org/maven2/com/android/tools/build/apksig/2.3.0/apksig-2.3.0.jar
   java --add-exports java.base/sun.security.x509=ALL-UNNAMED --add-exports java.base/sun.security.pkcs=ALL-UNNAMED \
     -cp apksig-2.3.0.jar build/ApkSign.java android/keystore/ullim-release.jks android/keystore/keystore.properties /tmp/u.apk ci/Ullim-<버전>.apk
   ```
   찍힌 인증서 SHA-256 이 아래 지문과 같은지 확인.
3. `ci/Ullim-<버전>.apk` 와 `ci/release.md`(첫 줄 `# 제목`, 본문의 `{SHA_EXE}` · `{SHA_APK}` 는 자동으로 채워짐)를 **코드와 다른 커밋**으로 push
   → **릴리스** 워크플로(`release.yml` · `build/ci_release.py`)가 지문 · versionCode · 서명 안 한 APK 와 같은 내용인지 확인하고 초안에 붙임.
4. (확인을 받은 뒤) `ci/PUBLISH` 파일을 더해 push → 초안을 공개(태그 `v<버전>` 이 빌드한 커밋에 생김).
5. main 을 코드 커밋으로 앞당김: `git push origin <코드 커밋>:main` (`ci/` 커밋은 main 에 넣지 않음).
6. 아래 '릴리스' 4단계(update/latest.json) — 받은 설치 파일 · APK 를 `dist/` 에 두고 `VERSION_CODE=<VC> python3 build/make_update_manifest.py …`.

## 빌드 (작업 환경에서 직접 — 도구가 있을 때)

```bash
python3 build/make_icons.py      # (로고를 바꿀 때만) 모든 아이콘 다시 그리기 — --preview 로 미리 보기
bash codec/build_codec.sh        # (코덱 엔진을 바꿀 때만) web/js/vendor/ullim-codec.wasm — FFmpeg n7.1.1 wasm (codec/README.md)
bash build/build_windows.sh      # build/win/Ullim  (Electron win32-x64 + 앱, Ullim.exe 아이콘·버전 정보)
bash build/build_installer.sh    # dist/Ullim-Setup-<버전>.exe  (NSIS, 약 5분)
#   (1.2.3 부터 dxcompiler · SwiftShader · vulkan-1 은 빼고, 설치할 때 compact /EXE 로 압축 — HANDOFF '용량')
bash build/build_android.sh      # dist/Ullim-<버전>.apk        (aapt2 · javac · d8 · zipalign · apksigner)
rm -f dist/*.idsig
```

필요한 도구 (작업 환경의 `/home/claude/dl/` 아래, 경로는 각 스크립트 맨 위에서 바꿀 수 있음)
- Electron 45.2.1 `electron-v45.2.1-win32-x64.zip`
- NSIS 3 (리눅스용 makensis) + WinShell · nsProcess 플러그인
- Android SDK `platforms/android-37*/android.jar`(1.4.0 부터 targetSdk 37), build-tools 36 이상 (`aapt2`, `d8.jar`, `zipalign`, `apksigner.jar`), JDK 17+
  — `build/build_android.sh` 가 `$ANDROID_HOME` 에서 가장 새것을 고름 (`BT=` · `JAR=` 로 지정 가능). Actions 는 `build/ci_android_sdk.sh` 가 받아 둠
- (설치 프로그램 시험) wine 11 wow64 `/home/claude/dl/x/wine/wine-11.0-amd64-wow64` — 32비트 i386 라이브러리 없이 32비트 NSIS 를 돌림

### APK 서명 키

`android/keystore/ullim-release.jks` + `keystore.properties` (저장소에 **올리지 않음**, `.gitignore`).
처음 1.0.0 부터 같은 키로 서명했습니다. 키가 바뀌면 사용자가 앱을 지우고 다시 설치해야 하므로 키 파일과 비밀번호를 따로 안전하게 보관하세요.
서명 인증서 SHA-256: `51:c4:77:b3:20:d1:10:c7:a1:ca:4d:a1:6a:14:19:60:0b:df:43:4a:0f:18:c9:a1:d4:45:58:09:9e:05:d6:82`

## 시험

```bash
python3 test/server.py &                       # http://127.0.0.1:8766
python3 test/run_dsp.py                        # 음장 효과 측정
python3 test/fx_glitch_test.py http://127.0.0.1:8766/web/index.html   # 효과 켜고 끄기 끊김 · 튐 · 언더런 (녹음해서 셈)
python3 test/preset_level_test.py              # 프리셋 음량 · 봉우리 · 안전망 (꽉 찬 음원 · 여유 있는 음원)
python3 test/codec_test.py && python3 test/codec_test.py --no-jspi   # 코덱 엔진 (ffmpeg · node 필요)
python3 test/ui_func.py                        # 화면 동작
python3 test/lyrics_test.py                    # 가사 찾기 (LRCLIB 가짜 응답)
python3 test/lyrics_share_test.py              # 공용 가사 목록 · 자동 의견 보내기 (가짜 응답)
python3 test/lyrics_retry_test.py              # 가사 서버가 붐빌 때(503/429) 다시 묻기 · 괄호 이름 · 가수 별칭 · 받아들일지 규칙
python3 test/lyrics_korean_test.py             # 한국 노래: 영어 번역/소리 제목 · 피처링 가수 · 흔한 낱말만 겹치면 안 고름 · 파일 이름
node test/autosync_test.mjs                    # 자동 싱크 (글자 수 · 머리말 · 맞춘 줄 · 합성 신호 정렬 · 속도)
node test/autosync_bench.mjs                   # (선택) 자동 싱크 정확도 — JamendoLyrics 79곡이 /home/claude/f90/jamendolyrics 에 있을 때
python3 test/playlists_test.py                 # 플레이리스트 여러 개 (가짜 안드로이드 연결층 · 저장 · 파일 권한)
python3 test/multiselect_test.py               # 여러 곡 고르기: 새 플레이리스트 · 넣기 · 이동(듣던 곡 끊김 없음) · 모든 곡에서 골라 넣기 · 길게 누르기
python3 test/play_glyph_test.py                # 재생 버튼 (울림 표시 ↔ 세모 · 물결 움직임 · 절약 모드) · 밝은/어두운 화면 로고
python3 test/lyrics_data_test.py               # 가사: 모바일 데이터 · 와이파이 전환 · 설정 · 백그라운드 미루기 + 알림 무작위/반복 (가짜 안드로이드)
python3 test/thumbs_dedupe_test.py             # 앨범아트: 같은 그림은 한 번만 저장 · 예전 곡별 기록 합치기 (/tmp/ullim-lib — test/make_library.py)
python3 .github/scripts/lyrics_feedback.py selftest
python3 test/lyrics_bot_test.py                # 가사 봇 전체 흐름 (가짜 GitHub · LRCLIB · ntfy)
python3 test/android_bridge.py                 # 안드로이드 연결층 흉내
python3 test/android_update_test.py            # 안드로이드 자동 업데이트 (JS 쪽: 받기 · [설치] · '이 출처 허용' · 결과 · 끄기)
python3 test/stability_test.py                 # 재생 안정성: 휴대폰 출력 버퍼 0.15초 · 끊김 진단 · 바깥 멈춤 · 엔진 감시 · 화면 엔진이 죽은 뒤 이어 재생 · 끊김 방지 설정
sudo python3 test/bg_starve_test.py            # (선택) CPU 를 빼앗길 때 출력 버퍼별 끊김(언더런) 비교 — root 필요, --burst=80 --lat=playback,0.15
xvfb-run -a node test/electron_test.js <electron> build/desktop-app       # 실제 Electron (리눅스 빌드)
xvfb-run -a node test/electron_ipc_test.js <electron> build/desktop-app   # 가사 의견 · 공용 목록 IPC
xvfb-run -a node test/electron_playlist_test.js <electron> build/desktop-app /tmp/pltest   # M3U 내보내기 · 가져오기
xvfb-run -a node test/electron_update_test.js <electron> build/desktop-app     # 자동 업데이트 (가짜 GitHub · 받기 · 거절 · 닫을 때 /S · 다시 시작 /RELAUNCH)
xvfb-run -a node test/electron_theme_test.js <electron> build/desktop-app      # 테마에 맞춰 창 아이콘(흰/검은 바탕) · 창 바탕색
xvfb-run -a node test/electron_codec_test.js <electron> build/desktop-app      # 코덱 엔진을 app:// 로 (먼저 /tmp/codec 에 a.dsf · a.wv · a_alac.m4a)
xvfb-run -a node test/electron_window_test.js <electron> build/desktop-app     # (1.4.0) 최소화 · 숨김이면 그리기 쉼 · 미니 창 · 작업 표시줄 · Windows 강조 색
python3 test/ui_motion_test.py                 # (1.4.0) 재생 화면 끌기 · 뒤로 가기 미리 보기 · 물결 막대 · 위젯 색 · 기기별 설정 · 이어 하기, (1.5.0) 유리 · 그라데이션 · 흐르는 재생 바 · 유리알 · 알림 모양 설정
                                               #   일부만: python3 test/ui_motion_test.py 8766 flowing glass_look …
bash test/wine_installer_test.sh dist/Ullim-Setup-<이전>.exe dist/Ullim-Setup-<새>.exe   # 설치 프로그램: 덮어 설치(업데이트) · 빠진 부품 지움 · 크기 기록 · 제거 (wine)
xvfb-run -a <electron> --no-sandbox test/mem_driver.js build/desktop-app /tmp/memlib   # (선택) 장면별 메모리 — 개발자 도구 없이 · --gc · --dump
xvfb-run -a <electron> --no-sandbox test/cpu_probe.js build/desktop-app phone          # (선택) 재생 중 CPU (발열 비교)
```

### 가상 기기 (1.4.0 부터 — 진짜 APK 를 깔아 봄: `test/**` 는 안드로이드 17 ~ 12 여섯 판, `build/**` 는 17 · 14)

`build/**` · `test/**` 브랜치에 push 하면 `.github/workflows/android-test.yml` 이 GitHub 의 에뮬레이터(KVM)에서 `test/android_device.mjs` 를 돌린다:
처음 켜기 · 재생 · 백그라운드(안드로이드 17 의 소리 규칙을 켠 채) · 잠금 화면 · 재생 알림의 두 모양(1.5.0: 단추 누르기 · 잠그고 풀기 · 권한 묻기) · 재생바(1.5.1: 앱 안과 알림에서 흐르는 걸음 · 눌러서 옮기기 · 밀어서 치우기, `bar`) · 수면 타이머 실시간 정보 · 빠른 설정 · 위젯(앱을 죽인 뒤 다시 누르기까지) ·
떠 있는 창 · 뒤로 가기 미리 보기 · 밝기/돌리기/펼치기/글자 크기/배경 색 바꾸기 · 막대 유리(1.5.2: 뒤의 것이 한 번만 비치는지) · 아이콘이 많은 목록이 겹쳐 그려지지 않는지(`drawn`) · 자판 · 지난 버전과 CPU 견주기.
- 화면(WebView)은 개발자 도구 연결로, 시스템 쪽은 adb 로 본다. 일부만 돌리려면 `test/android_parts` 에 `widget,pip` 처럼 적어 push (다 보고 나면 지울 것).
- 그림은 실행의 Artifacts(`android-<API>`)와 로그에 모두 남는다. Artifacts 저장소가 막힌 작업 환경에서는 로그에서 꺼냄:
  `gh api repos/omokdie/ullim/actions/jobs/<id>/logs > /tmp/j.log && python3 test/android_shots.py /tmp/j.log /tmp/shots`
- 같은 실행의 lint 작업(`build/android_lint.sh`)이 **안드로이드 7 ~ 17 가운데 그 판에 없는 함수를 부르는 곳**을 찾는다 (1.4.0 을 만들 때 안드로이드 16.0 에서만 죽는 것을 이렇게 놓칠 뻔함).
- 갤럭시(One UI)는 공개된 가상 기기가 없어 **One UI 9 잠금 화면 위젯 · 플립 커버 화면 위젯 · 나우 바 모양은 실제 갤럭시에서 봐야 함**.

## 릴리스

1. 위 순서로 빌드하고 시험.
2. main 에 커밋 · 푸시.
3. GitHub 저장소 → **Releases → Draft a new release** → **Choose a tag** 에 `v<버전>` 입력 후 *Create new tag* (대상 main)
   → 제목 · 설명 → `Ullim-Setup-<버전>.exe`, `Ullim-<버전>.apk` 를 끌어다 놓기 → **Publish release**.
   (1.3.0 부터) FFmpeg 소스 묶음 `ffmpeg-n7.1.1-source.tar.xz`(코덱 엔진의 LGPL 소스, `git -C /tmp/wasm/ffmpeg archive --prefix=ffmpeg-n7.1.1/ n7.1.1 | xz`)도 함께.
   README 의 "최신 릴리스" 링크가 자동으로 새 버전을 가리킵니다.
4. **자동 업데이트 알리기** — 릴리스에 두 파일이 올라간 **뒤에**:
   ```bash
   python3 build/make_update_manifest.py <버전> "바뀐 점 한 줄"   # update/latest.json (크기 · SHA-256 · versionCode)
   git add update/latest.json && git commit -m "업데이트 정보 <버전>" && git push
   ```
   설치된 앱(1.1.0+)이 시작 12초 뒤 · 6시간마다 이 파일을 읽어 새 버전을 받아요. 릴리스 파일 이름은 반드시
   `v<버전>/Ullim-Setup-<버전>.exe`, `v<버전>/Ullim-<버전>.apk` (앱이 이 모양의 주소만 받음). 올린 파일을 바꾸면 이 파일도 다시 만들어야 해요(SHA-256).
   APK 는 `--version-code` 를 올리고 **같은 키**로 서명해야 설치돼요. 안드로이드 앱은 알림만 하고 사용자가 브라우저로 받아 설치해요.
   **안드로이드 권한을 함부로 늘리지 마세요**(1.2.3 에서 일반 권한 `ACCESS_NETWORK_STATE`, 1.4.0 에서 `POST_PROMOTED_NOTIFICATIONS`(실시간 정보 알림) 하나씩만 추가) — 특히 `REQUEST_INSTALL_PACKAGES`(앱이 다른 APK 설치)를 넣었던 1.1.0 은 Play 프로텍트가
   '유해한 앱'으로 막았어요. 새 권한이 필요하면 빌드 뒤 `aapt2 dump permissions dist/Ullim-<버전>.apk` 를 이전 버전과 비교해 보세요.

APK 서명 키(`android/keystore/`)는 저장소에 없으니, 새 작업 환경에서 APK 를 빌드할 때는 보관해 둔 키 파일 두 개를 그 폴더에 다시 넣어야 합니다.
(키 없이 빌드하면 새 키가 만들어져, 기존 사용자는 앱을 지우고 다시 설치해야 합니다)
