# 울림 — 작업 인계 문서 (Handoff)

> 갱신: 2026-12-28 KST (1.5.1 — 물 흐르듯 흐르는 재생바, 알림의 재생바, 은은한 유리, 묶음별 설정). 다음 세션은 이 문서 → `README.md` → `RELEASING.md` → `lyrics/README.md` 순서로 읽으면 됩니다.
> 소스: **GitHub `omokdie/ullim` (공개, main)**. 클라우드 세션 작업 폴더 `/home/claude/ullim` (origin = 위 저장소).

## 1. 사용자 요구사항 (반영 상태)

| # | 요구 | 상태 |
|---|---|---|
| 1 | 인터넷의 무료 음장 효과를 모두 써서 Windows 프로그램 + Android 앱, 최대한 심플한 디자인 | ✅ 효과 40종 + 10밴드 EQ, 한 화면 구성 (1.0.0) |
| 2 | 제트오디오와 똑같은 인터페이스 | ❌ 상용 프로그램 디자인 복제는 하지 않기로 함 → 독자 디자인, 효과 · EQ · 재생목록을 한 화면에 |
| 3 | Windows 는 zip 이 아니라 설치형 | ✅ NSIS `Ullim-Setup-<버전>.exe` (시작 메뉴 · 바탕 화면 · 제거, 실행 중이면 닫고 설치) |
| 4 | 1.0.1: 노래 제목에 맞는 가사를 인터넷에서 찾아 띄우기 | ✅ LRCLIB 자동 검색 · 싱크 가사 · 파일 속 가사 · `.lrc` · 직접 검색 |
| 5 | JSE 처럼 GitHub 에 올리고, 곡마다 지정되는 가사를 사용자 피드백으로 | ✅ `lyrics/overrides.json` 공용 목록 + 투표 봇 |
| 6 | 가사가 없는 곡은 사용자가 찾아 고르면 자동 지정 + 피드백 자동 전달, 다른 사람에게도 표시 | ✅ 앱 → ntfy.sh(익명) → Actions(30분) → 공용 목록 → 모든 앱(2시간) |
| 7 | 1.0.2: 있는 노래인데 가사 못 찾음 · 인터넷 되는데 연결 안 됨 | ✅ LRCLIB 503 다시 묻기 · 이름 맞추기 (아래 1.0.2 절) |
| 8 | 1.1.0: 플레이리스트를 만들고 관리 | ✅ 여러 플레이리스트 · 편집(여러 곡 · 끌어서 순서) · 관리 창 · PC M3U |
| 9 | 1.1.0: 이미 받은 사람들(PC · 안드로이드)도 자동 업데이트 | ✅ PC 는 자동 설치. 안드로이드는 1.1.1 부터 알림 + [받기](브라우저) — 아래 1.1.1 절 |
| 10 | 1.1.1: 안드로이드에서 '유해한 앱'이라 설치가 안 됨 | ✅ 1.1.0 의 앱 내 APK 설치 기능(REQUEST_INSTALL_PACKAGES 등) 제거 → 권한이 1.0.2 와 같아짐 |
| 11 | 1.2.0: 유튜브 뮤직처럼 홈에 플레이리스트 타일 2×6(옆으로 밀기) · 최근에 들은 곡 6개(더보기) · 장르별 곡, 기존 기능 유지 | ✅ 아래 1.2.0 절 |
| 12 | 1.2.0: 아이폰 같은 리퀴드 글라스(휴대폰은 가벼운 굴절, 배터리 최소) | ✅ `web/js/glass.js` (자동 · 풍부 · 가볍게 · 끄기, 절약 모드에서 끔) |
| 13 | 1.2.0: 한국 노래 가사를 잘 못 찾음 (예: 내가 바보라서 그래 feat KIXO) | ✅ 가수로 찾기 · 영어 번역/소리 제목 · 피처링 가수 · 파일 이름 (아래) |
| 14 | 1.2.0: 싱크 없는 가사(예: 퇴사할게여)도 노래에 맞춰 넘어가게 | ✅ 자동 싱크 `web/js/autosync.js` (아래) |
| 15 | 1.2.1: 휴대폰에서 좌우로 밀어 홈 · 음장 · EQ · 설정 이동, 로고를 리퀴드 글라스 느낌으로 | ✅ 아래 1.2.1 절 (로고는 1.2.2 에서 다시 바꿈) |
| 16 | 1.2.2: 아이콘을 새 구글 캘린더 · 드라이브처럼(그라데이션) — 시안 중 B(초록 · 노랑 · 파랑), 다크/화이트 모드에 맞춰 바탕 검정/흰색 | ✅ 아래 1.2.2 절 |
| 17 | 1.2.2: 재생 버튼을 울림 표시로 — 재생 중 물결이 움직이고, 멈추면 세모로 서서히 바뀜 | ✅ 아래 1.2.2 절 (1.2.3 에서 물결을 단계식으로) |
| 18 | 1.2.3: PC 메모리 200MB 넘음 → 100MB 목표로 가볍게, 모바일도, 모든 기능 오류 · 끊김 없이 | ✅/△ 아래 1.2.3 절 — 크게 줄었지만 Electron 기본만 윈도우에서 약 100MB 라 '100MB 이내'는 확인 못 함 |
| 19 | 1.2.3: 모바일 백그라운드 재생 · 앱 켜 둘 때 발열 | ✅ 알림 갱신 · 백그라운드 화면 일 · 재생 버튼 애니메이션 · 꺼진 효과 처리기 정리 |
| 20 | 1.2.3: 백그라운드에서 가사 불러오기 자동으로 끄기 | ✅ 화면이 안 보이면 가사 찾기 · 자동 맞춤을 미루고 다시 보일 때 |
| 21 | 1.2.3: 모바일 데이터에서는 기본으로 가사를 불러오지 않기 + 설정으로 켜고 끄기 | ✅ 설정 → 가사 → 모바일 데이터에서 가사 불러오기 (기본 끔) |
| 22 | 1.2.3: 알림 재생 컨트롤에 무작위 · 반복 버튼, 위치 · 크기 깔끔하게 | ✅ 무작위 · 이전 · 재생 · 다음 · 반복, 앱 모양 벡터 아이콘 |
| 23 | 1.2.3: 홈의 재생 중 플레이리스트 테두리가 위 막대를 뚫고 보임 | ✅ `.scroller` · `.mosaic` 에 `isolation: isolate` |
| 24 | 1.2.3: 용량을 전체적으로 줄이기 | ✅ 아래 1.2.3 '용량' — 설치 파일 105→96MB, 설치 후 디스크 약 310→150MB(윈도우 압축, 추정), APK 655→389KB, 앨범아트 저장 중복 제거 |
| 25 | 1.3.0: 음장 효과가 끊기고 지지직 — 인터넷의 좋은 엔진(이미 배포된 것)을 모아 최상의 음질로, 모바일 · PC 따로라도 | ✅ 아래 1.3.0 절 — 네이티브 Web Audio 노드로 다시 만듦, Signalsmith Stretch(키), 끊김 0 측정 |
| 26 | 1.3.0: 설정에서 볼륨만 바꿔도 끊김 | ✅ 모든 값 바꾸기를 setTargetAtTime 으로 (linearRamp 가 0초부터 계산돼 튀던 것) |
| 27 | 1.3.0: 재생 화면에서 속도 조절 · 음장 화면으로 바로 가는 작은 버튼 | ✅ 재생 화면 **1.0×** · **음장** 칩 |
| 28 | 1.3.0: 스위치 말고 휠로 다루는 게 나은 기능은 휠로 | ✅ `web/js/knob.js` — 효과 카드의 연속 값 + 음장 화면 위 **빠른 조절** 6개 |
| 29 | 1.3.0: DAC · 코덱 추가 — "휴대폰에서 가장 높은 품질을 내보낼 수 있는 형식으로" | ✅ 고음질 출력(USB DAC 최고 형식 · 신호 경로 · 원음 비트 그대로) + 코덱 엔진(FFmpeg wasm: DSD · APE · WavPack · ALAC …) |
| 30 | 1.3.1: 파일 여러 개를 선택해서 플레이리스트 만들기 | ✅ 아래 1.3.1 절 — 모든 목록에서 여러 곡 선택 → 새 플레이리스트로, ＋ → 파일(폴더)을 골라 새 플레이리스트로, 모든 곡에서 골라 넣기 |
| 31 | 1.3.1: 똑같이 여러 개 선택해서 다른 플레이리스트로 이동 | ✅ 선택 막대 · 곡 메뉴의 **이동** (듣던 곡을 옮겨도 끊기지 않음) |
| 32 | 1.3.2: 백그라운드로 음악을 켜 두고 다른 앱에서 화면을 바꾸면 끊김 + 여러 방향으로 최적화 · 버그 수정 | ✅ 아래 1.3.2 절 — 휴대폰 출력 버퍼 0.15초(설정으로 끌 수 있음), 끊김 · 바깥 멈춤 진단, 엔진 감시, 화면 엔진이 죽으면 이어 재생 |
| 33 | 1.4.0: 안드로이드 17 · 갤럭시 One UI 9 이상에서 나온 기능을 전부 쓸 수 있게(기능 · 디자인), 버전에 맞게 최적화 + 추가 기능 | ✅/△ 아래 1.4.0 절 — 위젯 · 빠른 설정 · 실시간 정보 · 떠 있는 가사 · 뒤로 가기 미리 보기 · 이어 하기 … One UI 전용 모양(잠금 화면 · 커버 화면 위젯, 나우 바)은 실제 갤럭시 확인 전 |
| 34 | 1.4.0: 모션을 더 부드럽고 렉 덜, 배터리 덜 쓰면서 성능은 더 좋게 (PC 도) | ✅ 아래 1.4.0 절 — `motion.js`, 그리는 일 줄이기, 안 보이면 쉬기 |
| 35 | 1.5.0: "리퀴드 글라스처럼 세련된 걸 부탁했는데 심플하기만 한 디자인으로 바뀜" (1.4.0 을 보고) | ✅ 아래 1.5.0 절 — 1.4.0 에서 배터리를 아끼느라 유리의 빛 · 비침을 뺀 것이 까닭. **앞으로도 배터리를 아끼려고 유리를 덜어 내지 말 것** |
| 36 | 1.5.0: 알림창의 재생 버튼도 울림 아이콘으로 (가능하면) | ✅ 안드로이드 13+ 는 시스템이 제 그림을 그려서 바꿀 수 없음 → 앱이 직접 그린 알림(울림 모양), 잠긴 동안에는 시스템 플레이어 |
| 37 | 1.5.0: 강조색을 단색이 아니라 두 가지 이상 섞인 그라데이션으로, 사람들이 가장 좋아하는 색으로 5가지 | ✅ 바다 · 은하수 · 라일락 · 새싹 · 노을 (`ACCENTS`, app.js) |
| 38 | 1.5.0: 재생 바가 뚝뚝 끊기며 움직임 → 부드럽게 | △ `web/js/flow.js` + 시계로 이은 자리 `barPos()` — 갤럭시에서는 아직 끊겨 보였음 → 39 |
| 39 | 1.5.1: "아직도 갤럭시에서는 앱 내에서 재생바가 띡띡띡 움직여" | ✅ 끝이 14px 번지는 선 + 그 40분의 1씩 걷기(배터리 절약 중에도), `songClock()` — 아래 1.5.1 절 |
| 40 | 1.5.1: 알림창에서 얼마나 들었는지 보여 주는 재생바가 사라졌음 | ✅ 울림 모양 알림에 스스로 흐르는 재생바 + 누르면 그 자리로 (`V33.line`) |
| 41 | 1.5.1: 리퀴드 글라스가 너무 과함 — 적용된 버튼 수는 줄이지 말고 디자인을 덜 과하게. 재생 화면은 적당, 노래 고르는 곳 · 설정 등이 과함 | ✅ 기본 = 은은하게(`light`), 재생 화면만 늘 진하게. **유리로 된 단추를 빼지 말 것 · 재생 화면의 유리는 건드리지 말 것** |
| 42 | 1.5.1: 설정이 너무 많음 → 갤럭시 설정처럼 연관 있는 것끼리 묶어서 | ✅ 묶음 목록 → 묶음별 화면 (`SETS`, app.js). 설정을 더할 때는 맞는 묶음 안에 |
| 43 | 1.5.1: 재생 화면의 노래 파형(앨범 그림 위의 막대) 없애기 | ✅ `.pl-viz` 와 그 그리기를 지움 |

## 2. 구조 요약

- `web/` 두 플랫폼 공통 화면 + 음장 엔진 (빌드 불필요한 ES 모듈). 진입 `js/app.js`, 엔진 `js/engine.js` · `effects.js` · `fx-worklet.js`.
- 가사 `web/js/lyrics.js`: `guessQuery`(태그/파일 이름 → 제목 · 가수), `findOnline`(LRCLIB `/get` → `/search` 점수), `norm`/`songKey`(**봇의 `norm()` 과 반드시 같아야 함** — 33개 까다로운 문자열로 교차 확인함), `loadOverrides`/`communityFor`(공용 목록), `sendFeedback`/`flushFeedback`(의견 보내기 · 오프라인 보관함).
- 찾는 순서(`app.js loadLyrics`): 내가 고른 가사 → 파일 속 가사/.lrc → (자동 찾기 켜짐일 때) 공용 목록의 pick → 이전 자동 결과(avoid 에 든 번호면 버림) → 자동 검색(avoid 제외).
- Windows 셸 `desktop/main.js`: `app://ullim/` 프로토콜(Range 지원)로 음악 파일 제공, IPC `http-get`(LRCLIB · 공용 목록 주소만), `http-post`(의견 메시지함 주소만, 4000바이트 이하), `open-external`(github.com · lrclib.net 만).
- Android 셸 `android/src/kr/ullim/player/MainActivity.java`: `https://appassets.androidplatform.net/` 로 웹 제공, 브리지 `httpGet` · `httpPost` · `openUrl` 같은 허용 목록. static 중첩 클래스 + 람다 위주 (1.4.0 부터 새 d8 이라 꼭 지켜야 하는 것은 아님).
- 가사 봇 `.github/scripts/lyrics_feedback.py` + `.github/workflows/lyrics-feedback.yml` — 규칙은 `README.md` "가사" 절과 `lyrics/README.md`.

### 왜 ntfy.sh 인가
앱에 GitHub 토큰을 넣으면 공개 저장소/앱에서 바로 빠져나가 악용되거나 GitHub 가 자동 폐기함. 서버를 따로 운영하지 않고
계정 없이 익명으로 쓸 수 있는 공개 메시지함(ntfy.sh, 12시간 보관)을 대기열로 쓰고, 확인 · 투표 · 기록은 GitHub Actions 가 함.
대신 메시지함 이름(`ullim-lyrics-259gyx3gfnw7`)은 공개라 누구나 의견을 넣을 수 있음 → 봇의 확인(LRCLIB 실재 · 제목/가수/길이 비교),
1인 1표, 한 번에 1인 30건 상한, `needs-review` 승인, `locked` 고정으로 막음. 더 막아야 하면 Cloudflare Worker 같은 중계(IP 제한)로 바꾸는 것이 다음 단계.

## 3. 시험 · 확인 방법
`RELEASING.md` "시험" 절. 이번에 통과한 것: 봇 자체 시험 · 전체 흐름(가짜 GitHub/LRCLIB/ntfy, 두 번 돌려도 같은 결과),
앱 가사 9가지 상황(공용 pick · 가사 없음 · avoid · 직접 골라 자동 전송 · 틀린 가사 제보 · 가사 없는 곡 · 틀렸다고만 · 오프라인 보관 후 재전송 · 설정 끔),
Electron IPC(허용/거부 주소 · 크기 제한), 기존 가사 · 안드로이드 브리지 시험, APK 서명 키가 1.0.0 과 같음.

### 릴리스
**1.3.2 부터는 GitHub Actions** 로 빌드 · 서명 확인 · 공개한다 (RELEASING.md 'GitHub Actions 로 빌드 · 릴리스'). 아래는 그 전 방법(사용자 PC 브라우저) — Actions 를 못 쓸 때만.
이 클라우드 세션은 GitHub **릴리스 만들기 · 브랜치/태그 삭제가 막혀 있음**(API 403). 코드 push · 이슈 · 라벨 · 워크플로 실행은 됨.
v1.0.1 은 사용자 허락을 받아 **사용자 PC 의 Claude 앱 브라우저**(사용자가 GitHub 로그인)로 만들었음:
1. 파일을 임시 브랜치에 27MB 조각으로 push (설치 파일 104MB 는 한 파일로 못 올림: GitHub 100MB 제한, 장치 전송 30MB 제한)
2. 릴리스 작성 페이지에서 JS 로 `raw.githubusercontent.com/<커밋>/…` 조각을 받아 합치고 SHA-256 확인 → `file-attachment.attach(DataTransfer)` 로 첨부
3. 태그 `v1.0.1`(main) · 제목 · 설명 입력 → Publish. 공개 다운로드 APK 해시가 빌드와 같음을 확인.
임시 브랜치 `release-upload-tmp` 는 이 세션에서 지울 수 없어 남아 있음(사용자 확인 후 웹에서 삭제).
v1.0.2 ~ v1.3.1 도 같은 방법(임시 브랜치는 매번 부모 없는 커밋 하나로 강제 push — 예전 조각을 받아 오지 않음). 주의할 점 (v1.1.0 때 겪음):
- 첨부는 `document.querySelector('file-attachment.js-upload-release-file').attach(dt)` — 첫 번째 `file-attachment` 는 설명 칸(그림용)이라 거부됨.
  첨부하면 GitHub 가 untagged 초안을 만들어 파일을 올림(`is-uploading` 클래스가 빠지면 끝).
- 태그: Tag 버튼 → **Create new tag** → 대화상자에 `v<버전>` → Create (게시할 때 main 에서 만들어짐).
- 첫 Publish 가 회색으로 멈추고 아무것도 안 되면: **Save draft** → 릴리스 목록의 초안 편집 페이지를 새로 열기 → Publish.
- 확인: `gh api repos/omokdie/ullim/releases/tags/v<버전>` 의 assets[].digest(sha256) 가 빌드와 같은지. 그다음 RELEASING 4단계(update/latest.json).
APK 서명 키는 세션 컨테이너에만 있으므로 사용자에게 보관용으로 전달함 — 다음 버전 APK 빌드 때 `android/keystore/` 에 다시 넣어야 함.

### 1.5.1 — 흐르는 재생바 다시 · 알림의 재생바 · 은은한 유리 · 묶음별 설정
**앱 안의 재생바 (`flow.js`)** — 1.5.0 을 갤럭시에서 써 본 사용자가 "아직도 띡띡띡"이라고 함. 까닭 셋:
- 걸음이 CSS 0.5px, 배터리 절약 중에는 1px 이었음 → 휴대폰(화면 배율 2.6 ~ 3)에서는 화면 점 1.5 ~ 3개라 눈에 보임. 이제 배터리 절약 중에도 같은 걸음.
- 가장자리가 딱 떨어지는 조각을 `scaleX` 로 늘리면 크롬이 화면 점 반 개만큼 머물렀다가 튐(확대해서 재 봄, `/tmp` 의 재는 도구는 버림) → 손잡이가 없는 선(미니 플레이어 · 작은 창)은 끝 14px(`--tip` = app.js `TIP`)를 옅게 하고 `translateX` 로 밂(`slide()`).
- `audio.currentTime` 이 뭉치로 건너뜀. 블루투스 · 절전에서는 뭉치가 더 크고 들쭉날쭉 → `songClock()`: 지난 4초 동안 가장 앞섰던 값에 시계를 맞추고 어긋남은 빠르기 3% 안에서 좁힘. 뒤로 가지 않음.
- **걸음을 잘게만 하면 안 됨**: 끝 3px · 화면 점의 1/4 걸음도 매끄럽지만 걸음마다 미니 플레이어와 아래 메뉴의 유리를 둘 다 다시 계산해서 홈 화면의 그래픽 일이 세 배(1초 380 → 1190ms). 눈에 띄는 것은 '한 걸음에 점 하나가 달라지는 양'이므로
  끝을 길게 번지게 하고 걸음은 그 길이의 1/40 로(`SOFT`) → 달라지는 양은 255 가운데 6(1.5.0 은 150 ~ 200), 걸음은 1초에 5번. 끝이 또렷한 막대(PC 손잡이 · 물결 막대)는 화면 점 반 개.
- 잰 값(그래픽 카드 없는 크로뮴이 1초마다 쓰는 CPU ms, 3분 20초 곡, 1.5.0 → 1.5.1): 휴대폰 홈 366 → 308 ~ 356 · 배터리 절약 중 홈 33 → 43 · 재생 화면 597 → 290(막대 파형을 없앰) · 재생 화면의 목록 탭 106 → 108 · PC 776 ~ 826 → 763 ~ 823.
- 배터리 절약 모드를 앱을 보는 중에(알림창에서) 켜면 화면 쪽은 알 길이 없음 → `MainActivity.Saver` 가 시스템의 알림을 받아 `__ullimPower()`(= `watchPower` 가 돌려주는 함수)를 부름. 배터리 20% 아래와 절약 모드는 늘 함께 볼 것.

**알림의 재생바 (`PlaybackService.V33.line`, `res/drawable/n_run.xml`, `n_card*.xml`)**
- 초마다 `notify()` 하면 시스템이 알림을 통째로 새로 만들어 배터리를 쓰고 **마침 누르고 있던 단추가 듣지 않음** → 막대의 앞쪽 조각이 스스로 흐르게 함: 늘 도는 `ProgressBar` 의 그림 자리에 앱의 `animated-vector`(40초 동안 96% 이동).
  움직임의 길이는 정해져 있으니 빠르기는 조각을 놓는 **자리의 너비**로 맞춤(`LinearLayout` 의 `setWeightSum` 두 겹 → 막대의 실제 px 를 몰라도 됨). 지나온 길은 그림(`path`).
- 앱은 알림창이 열린 것을 알 수 없고, 닫혀 있는 동안에는 조각이 멈춰 있음 → 막대의 2% 만큼 흐를 때마다(4 ~ 15초) 다시 띄우고(`beat`), 앱 화면이 가려질 때(알림창을 내리는 중일 수 있음) 바로 한 번(`focus`). 앱을 보고 있는 동안은 15초마다, 단추를 누른 뒤 10초는 쉼.
- 막대를 누르면 그 자리로: 투명한 자리 20칸에 각각 `PendingIntent`(`Cmd` 의 `seekTo`). 끌기는 `RemoteViews` 가 받지 않음.
- 14+ 에서 재생 중에 밀어서 치우면 `gone` — 재생 상태나 곡이 바뀔 때까지 다시 띄우지 않음(안 그러면 몇 초 뒤에 되살아남). 가상 기기에서 밀기는 `input swipe` 보다 `input motionevent` 로 나눠 끄는 편이 잘 먹힘.
- `RemoteViews` 는 시스템 쪽 화면이라 앱 글꼴을 쓸 수 없고, 셰이더에도 붓의 투명도가 곱해짐(먼저 불투명하게).
- **화면이 안 보이는 웹뷰는 멈춘 채 자리를 옮기면 `seeked` 를 재생할 때까지 보내지 않음** → 자리를 옮기는 곳에서 바로 알림에 알릴 것(`seekShown()`, `prev()`).

**유리 (`app.css` 의 `:root`, `glass.js`)** — 기본이 은은한 유리(`light`)이고, 1.5.0 의 모습은 `:root[data-glass="rich"], .player` 한 묶음. 재생 화면(`.player`)은 늘 진한 쪽이라 1.5.0 과 점 하나까지 같음(가사 · 다음 트랙 탭에서 견줌).
유리로 된 것의 수는 그대로. 색 · 빛을 바꿀 때는 두 묶음을 모두 볼 것. 시험: `glass_look` 의 `player_same` · `pages_calmer`.

**설정 (`SETS` · `SETV` · `page*()`, app.js)** — 목록(`#paneSet`) → 묶음(`#viewSub`). 넓은 화면(PC · 펼친 폴드)은 왼쪽 목록 · 오른쪽 내용. 휴대폰 버전마다 되는 것(`platform.sys()`)은 따로 모으지 않고 맞는 묶음 안에. 다른 화면에서 바로 열기 = `openSet('lyr')`.

### 1.5.0 — 리퀴드 글라스 · 알림의 울림 아이콘 · 그라데이션 강조 색 · 흐르는 재생 바
**유리 (`web/css/app.css` 의 `:root` 변수, `web/js/glass.js`)**
- 두 가지뿐: `.glass` = 떠 있는 유리(재생 막대 · 아래 메뉴 · 메뉴 창 — 뒤 화면 흐림 + 가장자리 굴절 + 가장자리를 따라 도는 빛 `--gl-ring`), `.gc` = 배경 위의 유리판(카드 · 왼쪽 메뉴 · 단추 — 흐림 없음).
  `.gc` 뒤에는 배경의 빛(`--ambient`, 앨범의 세 색 `lights()`)뿐이라 흐리나 안 흐리나 똑같이 보임 → 한 번 그려 두면 굴려도 다시 계산하지 않음. 유리 막대의 유리는 맨 뒤에 따로 깐 한 장(`.gbg`).
- 배경의 빛은 화면의 밝고 어두움에 맞춘 밝기로 섞음(`lights()`) → 테마 · 강조 색이 바뀌면 `relight()` 하나로 홈(`--amb`)과 재생 화면(`paintPlayerBg` 의 두 층)을 함께 다시 칠할 것. 재생 화면을 빼먹었더니 밤에 어두운 화면으로 바뀐 뒤 곡이 바뀔 때까지 밝은 배경에 흰 글자가 묻혔음(가상 기기 사진에서 찾음).
- 색을 채운 단추 = `--gem`(위에 맺힌 빛 + `--grad`), 고른 자리 = `--pill` 유리알. 메뉴 · 탭을 옮기면 유리알이 물방울처럼 늘어나며 흘러감(`motion.js` 의 `drip`, `navInd` · `slidePill`). CSS `transition: transform` 을 남겨 두면 두 번 겹쳐 움직이므로 빼 둘 것.
- **유리 위나 바로 옆(40px)에서 무엇이든 바뀌면 크롬은 유리를 통째로 다시 계산한다** (글자 하나, 투명도 `.9999` 로 따로 띄워도 마찬가지). 값 = 유리를 건드린 장면 수 × 한 장 값 → 자주 바뀌는 것(재생 아이콘 0.4초 박자 · 진행 막대 · 시간 글자)을 **같은 장면에 모아** 그림(`flow.js` 의 `beat`).
  왼쪽 메뉴의 막대그래프(`.side-viz`)는 재생 막대에서 42px 넘게 떨어뜨려 둠.
- 굴절은 '흐린 그림을 휘기'가 아니라 **휜 날그림(가장자리) + 따로 흐린 그림(가운데)을 합치기** — 흐린 그림은 작게 만들 수 있지만 휘려면 온 크기로 펴야 해서 1/3 넘게 비쌈. 필터에 든 그림(`feImage`)은 장면마다 통째로 그래픽 쪽에 넘어가므로 1/2 · 1/4 크기로.
- 유리의 부모에 투명도 움직임을 걸면 그동안 뒤 화면이 비치지 않음 → 메뉴 창은 어둡게 덮는 겹(`.dim`)과 유리 창(`.dialog`)을 따로 흐림.
- 옛 화면 엔진(크롬 110 이하 — 안드로이드 12 · 13 의 오래된 웹뷰)은 `color-mix` 를 모르고, **변수에 든 `color-mix` 하나 때문에 그 줄 전체가 사라짐** → `@supports not (color: color-mix(...))` 에 대신할 값. 103 · 113 · 149 에서 눈으로 견줌.
- 재생 중 1초당 CPU(ms, SwiftShader + `deviceScaleFactor 2.625`, 세 번씩, 1.3.2 / 1.4.0 / 1.5.0): 휴대폰 재생 화면 566 / 530 / 566(비슷), **휴대폰 홈 300 / 190 / 503** — 홈은 유리 막대 위에서 진행 막대가 흐르는 값이라 1.4.0 보다 늘었음(유리를 끄면 거의 0). 사용자가 유리와 부드러운 막대를 바라서 받아들인 값.
  켠 뒤 10초쯤은 셰이더를 만드는 일이 섞이므로 버리고 잴 것.

**흐르는 재생 바 (`web/js/flow.js`)**
- (1.5.1 에서 걸음의 크기를 다시 정함 — 위) 한 걸음 0.5px 이하, 재생 아이콘의 박자(0.4초)를 고르게 나눈 때에만 깨어남(3분 20초 곡이면 1초에 5번쯤). 자리가 5px 넘게 바뀌면(누르기 · 건너뛰기 · 다음 곡) 미끄러져 감. transform 만 바꿈.
- **`audio.currentTime` 을 그대로 쓰지 말 것**: 휴대폰은 출력 버퍼(0.15초) 때문에 값이 0.15초씩 뛰어 막대가 뚝뚝 끊김(PC 는 0.02초). `barPos()` 가 시계로 이어 셈(노래의 자리 − 시계 = `SONG.base`, 0.3초 넘게 어긋나면 새로 맞춤, 그 안의 어긋남은 1초에 2ms 씩 따라감).
- 시험: `ui_motion_test.py` 의 `flowing`(걸음의 크기 · 고르기 · 멈추면 쉬는지), `listening`.

**강조 색 (`ACCENTS`, `ramp` — `color.js`)**: 채우는 세 색 `--g1 → --g3`, 글자 · 가는 선에 쓰는 밝기의 같은 색 `--l1 → --l3`. 시스템 · 앨범 · 직접 고른 색은 `ramp()` 가 색상(H)을 양옆으로 벌려 그라데이션으로. 색은 좋아하는 색 조사의 앞자리에서
(한국리서치 2022: 파랑 · 노랑 · 초록 · 연두 · 분홍 · 보라 — 검정 · 흰색은 뺌 https://www.smarttoday.co.kr/ko-kr/articles/25486 , YouGov 2015: 10개국 모두 파랑 1위 https://yougov.com/en-us/articles/12335-why-blue-worlds-favorite-color ).

**재생 알림의 두 모양 (`PlaybackService`, 안드로이드 13+)**
- 13 부터 시스템 플레이어의 재생 단추 그림은 시스템이 `PlaybackState` 만 보고 그림(앱이 그림을 줄 수 있는 것은 덧붙인 동작뿐, https://developer.android.com/media/implement/surfaces/mobile ). 12 까지는 알림에 넣은 그림이 그대로 나옴.
  → **울림 모양**(`own`, 채널 `playback_own`, 번호 9): 앱이 그린 알림 `n_card` · `n_card_big`(위젯과 같은 색 · 단추). 미디어 알림이 아니라 잠금 화면 플레이어가 없음 → 화면이 꺼지거나 잠기면 **시스템 플레이어**(채널 `playback`, 번호 7)로, 풀면 다시 울림 모양으로(`Guard` · `ownNow` · `relook`).
  알림 권한이 있어야 보여서 처음 재생할 때 한 번 물음(앱을 켤 때가 아니라). 권한이 없거나 설정에서 '시스템 플레이어'를 고르면 늘 시스템 플레이어.
- 가상 기기에서 찾은 것: ① `USER_PRESENT`(잠금이 풀림)는 시스템(uid 1000)이 아니라 SystemUI 앱이 보내므로 `RECEIVER_NOT_EXPORTED` 로 등록하면 **오지 않음**(13 ~ 16) → `RECEIVER_EXPORTED` (보호된 방송이라 다른 앱은 못 보냄).
  ② 두 모양을 **같은 번호**로 바꿔 끼우면 SystemUI 가 '미디어가 끝남'으로 보고 그 번호의 알림을 사용자가 치운 것처럼 지움(14 에서 0.2초 뒤에 사라짐) → 번호를 나눔.
  ③ 그 방송이 올 때 `isKeyguardLocked()` 가 아직 참일 수 있음 → 다시 묻지 않고 풀린 것으로 침.
- 미디어 알림이 아닌 보통 알림은 멈춘 동안(ongoing 아님) 짝지은 워치로도 건너감 → `setLocalOnly(true)` ( https://developer.android.com/training/wearables/notifications/bridger ).
- 묶음 열쇠(group)가 없는 알림이 둘 이상이면 시스템이 '울림 2' 한 줄로 묶어 단추가 가려짐(13 ~ 15 에서 수면 타이머 알림과 함께 있을 때 봄, https://developer.android.com/develop/ui/views/notifications/group ) → 울림 모양에 `setGroup(CH_OWN)`. 시험: `live` 의 `not_bundled`.
- **1.5.0 은 2026-12-28 공개함.** 아직 실제 갤럭시에서 못 본 것: One UI 의 빠른 설정 창에 있는 미디어 칸은 울림 모양일 때 비어 보일 수 있음, 알림의 바탕색(colorized)이 어떻게 나오는지 (사용자에게 알림).
- 시험: `android_device.mjs` 의 `card` (단추 · 잠금 · 풀림 · 설정 · 권한), `ui_motion_test.py` 의 `noti_button`.
- PC: 작업 표시줄 미리보기 단추(`updateThumbar`)도 재생 중에는 울림 아이콘(`tb_ullim`), 밝은 작업 표시줄이면 짙은 그림(`_l` — 앱의 테마가 아니라 `shouldUseDarkColorsForSystemIntegratedUI`). Windows 의 미디어 컨트롤(SMTC)은 시스템이 그림.

**곡이 끝나는 순간의 단추 (`ending()`, `P.hold`)**: 크롬은 곡이 끝나면 `paused` 를 먼저 참으로 바꾸고 `pause` · `ended` 이벤트는 조금 뒤에 보냄 → 그 사이에 온 '재생/멈춤'을 '재생'으로 읽어 멈추지 않고 다음 곡으로 넘어갔음(가상 기기 15 에서 알림의 단추를 누르다 봄).
이제 화면이 아직 '재생 중'이면 멈춤으로 보고, 다음 곡을 준비만 해 둔 채 멈춤. 시험: `stability_test.py` 의 `pause_at_the_end`.

### 1.4.0 — 안드로이드 17 · One UI 9 기능, 움직임 · 배터리
**움직임 · 그리기 (`web/`, 두 플랫폼 공통)**
- `motion.js`: 화면을 바꾸는 움직임은 모두 WAAPI 로 transform/opacity 만. 용수철(`springRun`)은 놓은 속도를 이어받음. 움직이는 동안 `html.moving`(재생 화면을 끄는 동안은 `sheeting`)
  → 유리 굴절 끄기, 안드로이드에는 `platform.pace('fast'|'calm')` → `View.setRequestedFrameRate`(API 35+).
- 가만히 있을 때의 일: 재생 표시(물결)는 끝없는 CSS 애니메이션 대신 0.4초 타이머, 비주얼라이저 · 물결 막대는 '화면 시계' 하나(30fps)에 모음, 긴 목록은 보이는 줄만 돌려씀(`fillRow`),
  효과 카드는 바뀐 것만 고침. 안 보이면(폰 `hidden`, PC 는 `window` IPC 의 `off` — 최소화 · 숨김 · 화면 잠금) 그리기를 모두 쉼. PC 에서 다른 창이 앞이면(`front: false`) 움직이는 그림을 15장으로 — 다른 창에 완전히 가려졌는지는 `backgroundThrottling: false` 라 알 수 없음.
- **재생 화면을 여닫을 때 — 덮인 화면을 건드리지 말 것** (`cover()`): 다 열린 뒤 밑의 화면을 `visibility: hidden` 으로 숨기거나(1.3.2 까지) `inert` 를 달면, 안의 스크롤 상자가 '밀 수 없는 것'이 되어 크롬이 층을 다시 나누고
  온 화면을 새로 그림 — 다 열린 때 한 번, 그리고 하필 닫히기 시작하는 첫 장면에 한 번. 안드로이드의 크롬은 온 화면을 채운 스크롤 상자를 '화면의 스크롤'로 치므로(ImplicitRootScroller) 어느 판이든 그렇고,
  PC 크롬에서 보려면 `--enable-blink-features=ImplicitRootScroller` 를 켜고 홈이 굴러갈 만큼 길어야 함. 덮인 층은 합성기가 알아서 건너뛰므로 그냥 두고, 낭독은 `aria-hidden`, 글쇠는 Tab 을 누른 때에만 `inert` 로 막음 (손가락은 위의 재생 화면이 막음).
  함께 지킬 것: ① `.player` 의 `will-change: transform, opacity` 와 `.pl-art` 의 `transform` 은 열려 있는 내내 (움직이기 시작할 때 층이 새로 나뉘면 그만큼 다시 그림 — 빼면 닫을 때의 멈칫이 두 배)
  ② 움직이기 시작하는 순간에 유리 · 배경의 CSS 를 바꾸지 않기 ③ 캔버스는 가려져도 크기를 0 으로 만들지 않기(`sizeViz`). 시험: `ui_motion_test.py` 의 `covered` (다 열린 뒤 · 닫기 시작할 때 다시 그린 조각 수).
- 밝은 화면 ↔ 어두운 화면: 색을 물들이는 0.2초 동안 장면마다 온 화면을 다시 그리므로, 바뀌는 순간에만 `html.swap` 으로 물들이기를 끄고 한 번에 바꿈 (다시 그리는 조각 160 → 80).
- 가상 기기(그래픽 카드 없음 — 한 장면에 0.15초쯤 걸려 절댓값은 실제 휴대폰과 다름)에서 1.3.2 → 1.4.0, 안드로이드 12 · 13 · 14 · 15 · 16 · 17 차례 (`android_device.mjs` 의 `compare`):
  닫을 때 장면 사이의 가장 긴 틈 247 → 128 · 278 → 168 · 483 → 113 · 369 → 125 · 231 → 190 · 692 → 133ms (그동안 나온 장면 2~3 → 5~7장). 같은 앱에서 `inert` 만 도로 달면 14 ~ 17 에서 270 ~ 440ms 로 되돌아감.
  열 때는 157 → 221 · 201 → 273 · 250 → 288 · 355 → 419 · 330 → 399 · 327 → 396ms 로 조금 김: 재생 화면 한 장을 처음 칠하는 시간(그림자 · 색 번짐 · 따로 움직이는 앨범 그림)이 그래픽 카드가 없으면 그대로 보임.
  재생 화면을 연 채 곡이 바뀔 때는 169 → 245 · 322 → 263 · 608 → 508 · 536 → 659 · 578 → 684 · 561 → 679ms 로 엇갈림 (카드 두 장과 배경색을 새로 칠하는 일이 거의 전부. 화면 엔진이 막히는 시간은 컨테이너에서 79 ~ 88 → 19ms 로 줄었음).
  홈에서 재생 중 CPU 31 → 15 · 14 → 7 · 15 → 8 · 23 → 8 · 15 → 10 · 14 → 8%, 재생 화면 153 → 156 · 87 → 83 · 86 → 76 · 88 → 84 · 96 → 85 · 100 → 91% (그래픽 일은 빠진 값), 멈춰 두면 약 1 → 0 ~ 0.1%. 돌릴 때마다 몇 십 ms 씩은 달라짐.
- **여닫는 동안 그리는 양** (`springRun` 의 셋째 칸, `sheetSeen`): 투명도 움직임은 값이 1 이어도 걸려 있는 내내 합성기가 화면만 한 판을 하나 더 그리고, 정말 비치는 장면은 밑의 홈 · 흐린 유리 막대까지 다 그려서 가장 무거움.
  그래서 미니 플레이어 바로 위(q < 0.09)에서만 걸고, 닫을 때는 다 비쳐 안 보이는 q = 0.02 에서 끝냄(0.6 → 0.4초). 열 때도 q = 0.02 에서 시작. 닫힘이 시작되고 0.06초 뒤부터 `pointer-events: none` → 내려가는 동안에도 아래 메뉴가 눌림. 움직이는 화면을 잡으면 그 자리에서 이어짐.
  배경의 둥근 색 번짐은 색이 있는 넓이에만 칠함(`.pl-bg i`). 시험: `ui_motion_test.py` 의 `sheet_motion`.
  소프트웨어 그래픽(SwiftShader)이 0.6초 동안 쓴 CPU 시간: 열 때 1.3.2 960 → 220 ~ 330ms(거의 다 처음 한 번 칠하기), 닫을 때는 처음 0.3초가 거의 0 이고 유리 막대가 다시 드러나는 0.1초에 몰림.
- **캔버스를 되읽을 때는 꼭 CPU 캔버스로** (`getContext('2d', { willReadFrequently: true })`): GPU 캔버스에서 `toDataURL` · `toBlob` · `convertToBlob` · `getImageData` 를 부르면, 그래픽 장치가 밀린 일을 다 할 때까지 화면 엔진과 그래픽 장치가 함께 멈춤.
  1.3.2 부터 두 군데 있었음 — ① 앨범 그림을 줄여 JPEG 로 만들 때(`bigArt`): 하필 곡을 넘기는 움직임 한가운데 ② 유리 지도(`lensMap`): 앱을 켤 때 · 접고 펼 때 · 돌릴 때 · PC 창 크기를 바꿀 때.
  소프트웨어 그래픽에서 곡을 넘길 때 가장 긴 멈춤 220 → 19ms(1.3.2 는 72 ~ 89ms), 펼치거나 돌릴 때 100 ~ 286 → 50ms 미만, 켤 때 막힌 시간 71 → 0.5ms(폰) · 100 → 0.4ms(PC).
  찾는 법: 크롬 추적(`gpu.service`)의 `RasterDecoderImpl::DoReadbackARGBImagePixelsIN`. 시험: `ui_motion_test.py` 의 `song_slide` · `unfold` (되읽는 캔버스가 모두 CPU 것인지).
- **자주 바뀌는 캔버스에 굽은 선 · 묶은 경로를 GPU 로 그리지 말 것**: GPU 캔버스에 경로(`fill` · `stroke`)가 하나라도 있으면 장마다 겹쳐 칠하는(MSAA) 준비가 들어, 1초에 30장 그리는 작은 그림이 화면 전체를 그리는 것보다 비쌌음.
  막대(`drawViz`)는 네모 `fillRect` 를 하나씩(크롬이 한 번에 몰아 그림), 물결(`wave.js`)은 CPU 캔버스 + 제 층(`will-change: transform`, 없으면 둘레 글자까지 다시 칠함). 휴대폰에서 다음 트랙 · 가사를 보는 동안은 물결도 잔잔하게 쉼(`artOn`).
  재는 법이 중요함: 가상 기기의 CPU 숫자(`compare`)에는 **그래픽 일이 안 들어 있음**(에뮬레이터 밖에서 함), 화면 밀도 1 로 재면 작게 나옴 → 크롬을 SwiftShader + GPU 래스터 + `deviceScaleFactor 2.625` 로 켜고 GPU 프로세스까지 더한 CPU 로 잴 것.
  이렇게 잰 1초당 CPU(ms, 세 번 가운데값, 번갈아 잼), 1.3.2 → 1.4.0: 휴대폰 재생 화면 740 → 510 · 가사 132 → 50 · 목록 176 → 144 · 홈 220 → 210(비슷), PC 홈 3,474 → 486 · 재생 화면 1,991 → 630.
  시험: `ui_motion_test.py` 의 `listening`.
- 곡을 넘기는 모습(`artSwap`): 휴대폰은 떠나는 카드와 들어오는 카드가 **같은 빠르기**(같은 곡선 · 시간)로 붙어 지나감. 떠나는 카드(`artGhost`)는 `position: absolute` 라도 격자 칸(`grid-area`)이 남아 있으면 칸의 여백만큼(22px) 밀려 처음에 튀므로 `grid-area: auto`.
  들어오는 카드가 빈 채로 보이지 않게: 재생 화면이 열려 있으면 앞뒤 곡의 작은 그림을 미리 꺼내 두고(`readyNear`), 5초쯤 들은 뒤에는 다음 곡의 큰 그림까지(`readyNext`, `peekBig`). 시험: `song_slide` · `next_art`.
- 재생 화면의 배경색이 바뀌는 것(`paintPlayerBg`)은 온 화면을 겹쳐 칠하는 일이라 화면 갱신마다가 아니라 `steps(20)` 으로 1초에 30번쯤만, 주사율도 올리지 않음(`animate` 의 `calm`).
- **재빨리 오갈 때**: 앞의 움직임이 끝나기 전에 시작한 움직임은 그때 보이던 모습에서 이어져야 함(`halt` 가 그 모습을 돌려주고 멈춤 → 새 움직임의 첫 장면으로). 1.3.2 부터 메뉴를 0.17초 안에 되돌아가면 화면이 16 · 56px 밀려 보였고(나가던 화면의 `top` · `left` 가 남아 있었음),
  곡을 연달아 넘기면 들어오던 카드가 가운데로 튀었음. 넘어가는 카드도 손가락으로 바로 잡힘(떠나는 카드는 `pointer-events: none` — 잡은 요소가 지워지면 그 뒤의 손가락 이벤트가 오지 않아 카드가 멈춰 버림). 시험: `rushed`.
- 움직임은 숫자만 보지 말고 **필름처럼 늘어놓고 눈으로도 볼 것** (CDP `Page.startScreencast`): 빈 카드 · 22px 튐 · PC 에서 메뉴를 바꿀 때 한 장면이 텅 비던 것은 모두 시험을 통과한 뒤에 그렇게 찾음.
- 곡을 넘길 때(`artSwap`) 다시 칠하는 양 줄이기 (84 ~ 88 → 65 ~ 68조각, 그림을 아는 곡이면 67 → 50): 휴대폰은 카드의 자리만 바꿈(투명도는 1 → 1 이어도 걸 때 · 풀 때 카드를 통째로 다시 칠함), 그림이 있는 카드 바탕에는 앨범 색을 쓰지 않음(`.noart` 일 때만),
  가려진 홈의 은은한 색(`--amb`)은 1.2초 뒤에(`homeAmbient`). 배경 두 층(`.pl-bg i`)에 `will-change: opacity` 를 늘 달아 두면 넘길 때는 덜 칠하지만 가만히 있을 때 장면마다 한 겹을 더 그려 배터리에 손해라 달지 않음.
- 재기: `/test` 밖의 임시 스크립트(소프트웨어로 그리는 크롬이라 절댓값은 실제 기기와 다름). 긴 목록 굴리기 7.48 → 3.57 CPU초 · 늦은 프레임 9 → 0.
  PC 앱: 보일 때 80% → 21%, 다른 창을 쓸 때 74% → 14%, 최소화 75% → 4%.

**안드로이드 (`android/src/kr/ullim/player/`)** — targetSdk 37, AndroidX 없음. 새 판의 API 는 `V30 … V37` 묶음 안에만 (옛 판에서는 그 클래스를 읽지 않음)
- `Now`: 지금 곡 · 음장 · 위젯 색의 한 곳. JS `nowPlaying` / `widgets` 가 채우고 → `PlaybackService` · `Widgets` · `Tiles` · `Screen.onNow`. 그림 풀기는 `Now.IO` 스레드. 앱이 닫혀도 그릴 수 있게 SharedPreferences `now` + `files/now.webp`.
- **`Now.direct()`** = 앱이 살아 있고 재생 알림(서비스)이 떠 있음 → 바깥 단추가 방송(`Cmd`)으로 바로. 아니면 `Cmd.open` = 앱을 열면서 `resume`.
  멈춘 채 15분이면 서비스가 닫히고 그 뒤에는 시스템이 언제든 앱을 치울 수 있으므로 단추를 '앱 열기'로 바꿔 그림(`shutdown()` → `Widgets.push`).
- `Widgets` + `HomeWidget`/`LockWidget`/`CoverWidget`(**클래스 이름을 바꾸면 사용자가 놓은 위젯이 사라짐**). 배치 고르기 `layoutFor(w,h)`, 진행 막대는 재생 중 · 화면이 켜졌을 때만 10초마다.
  One UI 9 잠금 화면 위젯은 공개 문서가 없음: `xml/w_lock_oneui.xml`(메타 `samsung.appwidget.monotone.info`, 카테고리 0x2000)은 공개 저장소에서 갤럭시 S25 Edge(One UI 9.0)로 확인했다는 형식을 따름
  (https://github.com/iron1050/repdayrise/pull/4) — **실제 갤럭시에서 아직 못 봄**. 커버 화면은 삼성 코드랩 형식(`com.samsung.android.appwidget.provider`, display=sub_screen).
- `SleepLive`(수면 타이머): 36+ 실시간 정보(`android.requestPromotedOngoing` 을 직접 넣음 — `setRequestPromotedOngoing()` 은 **36.1 부터**라 One UI 8(36.0)에서 앱이 죽음), 37+ `Notification.MetricStyle`. 나우 바는 이 두 가지를 저절로 보여 줌(One UI 9).
  36.0 에는 이름만 있고 띄우지 않는 휴대폰이 있음(`canPostPromotedNotifications()` = false, 가상 기기도) → 그때는 '꺼져 있음'이 아니라 보통 알림으로 봄(`SleepLive.promotes`).
- `Screen`: 가장자리(인셋은 CSS 변수로 넘기고 WebView 에는 0 으로), 뒤로 가기(33 콜백 · 34 미리 보기), 작은 창, 켜는 화면, 주사율, 진동, 시스템 색, 출력 전환 창, 접힌 모양(androidx.window.extensions 를 이름으로 찾아 씀), 이어 하기(37).
  고정 바로 가기(XML)는 CLEAR_TASK 라 소리가 끊겨 코드로 등록(dynamic). `configChanges` 를 모두 받아(`assetsPaths` = 배경 화면 색) 화면을 새로 만들지 않음.
- 가상 기기(에뮬레이터)에서 진짜 APK 를 켜 보고 찾은 것 — 다시 손댈 때 조심:
  - **처음 화면의 뒤로 가기는 늘 우리가 받을 것** (`Screen.backState`, 36+ 는 `SystemOnBackInvokedCallbacks.moveTaskToBackCallback` 이라 홈이 비치는 미리 보기도 나옴).
    시스템에 맡기면 홈 화면의 아이콘으로 연 때만 앱을 뒤로 보내고, 위젯 · 알림 · 빠른 설정 · 설치 직후의 [열기] 로 연 앱은 끝내 버려 음악이 꺼진다.
    그 콜백은 **한 번 받아 끝까지 쥐고 있을 것**(`homeCb`): 시스템은 약하게만 잡고 있어, 놓친 뒤 메모리 청소가 돌면 다음에 달라고 할 때 null 을 준다 → 등록하다 앱이 죽음 (안드로이드 16 · 17 모두).
  - **`<layout>` 에 `minWidth` · `minHeight` 를 적지 말 것**: 떠 있는 작은 창의 최소 크기로도 쓰여 720×360dp 창이 화면 밖으로 넘침.
  - 앨범 그림(data URL)을 만드는 사이에 재생 상태가 바뀌므로 `pushNowPlaying(true)` 는 **보내는 순간의 상태**를 실음 (옛 '멈춤'이 나중에 닿아 알림 · 위젯이 멈춤으로 보이고 깨움 잠금이 풀리던 것 — 1.3.2 에도 있었음).
  - targetSdk 33+ 의 웹뷰는 `prefers-color-scheme` 을 **앱 테마의 isLightTheme** 로만 정함 → 앱 테마를 DayNight 로 두고, 휴대폰의 밝기는 `__ullimNight` 로 따로 알려 줌.
  - 화면 밀도가 바뀌면(설정의 화면 크기 · 다른 디스플레이로 옮긴 창) 웹뷰가 폭을 옛 밀도로 잰 채 남음 → `Screen.nudge` · `refit` (1px 줄인 폭으로 정말 배치된 뒤에 되돌려야 다시 잼).
    웹뷰가 새 밀도를 아는 때가 휴대폰 · 부하마다 달라, 너무 일찍 하면 소용이 없음 → 바로 한 번 + 6초 동안 다섯 번 확인.
  - **앱이 뒤에 있을 때 화면 엔진이 미루는 일**: `canvas.toBlob`/`convertToBlob` 의 JPEG 는 '쉬는 시간'까지 1초 넘게 밀리고(WebP 는 바로), `img.decode()` 는 다시 보일 때까지 안 끝나는 웹뷰가 있음
    → 뒤에서 곡이 바뀌면 잠금 화면 · 위젯이 새 제목 + 옛 그림 · 옛 색이었음. 지금은 곡이 끝나기 20초 전에 다음 곡 그림 · 색을 만들어 두고(`readyNext`), 뒤에서는 WebP 로, 색은 `onload` 로.
  - 곡이 바뀔 때 JS 는 제목을 `wait: true` 로 먼저, 그림 · 색을 뒤이어 보냄 → `Now.take` 가 0.4초까지 모아 알림 · 위젯을 **한 번만** 그림 (전에는 멈춤 → 제목 → 그림 → 색으로 네 번).
    곡이 끝까지 가서 나는 `pause` 는 무시함(곧 `ended` 가 다음 곡으로) — 단추 · 알림이 '멈춤'으로 깜빡이지 않게.
  - **작은 창(PIP)으로 줄어드는 동안**: 시스템은 `onPictureInPictureModeChanged(true)` 를 다 줄어든 **뒤에** 부름 → 그동안 앱 화면이 작은 창에 비침. 단추로 띄울 때는 `enterPictureInPictureMode()` 가 된 순간 `Screen.pipSoon()` 이
    작은 창 모습으로 바꾸고(홈으로 나가며 저절로 뜰 때는 35+ 의 `isTransitioningToPip`), `.pip.grow`(app.css)가 아직 큰 화면의 맨 위 2:1 자리에 다 줄어든 모습 그대로 그려 둠 = `sourceRectHint` 와 같은 자리라 글자가 튀지 않고 이어짐.
  - **위치를 알리는 때**: 자리가 옮겨지면(`seeked`) 바로 `seekShown()` → 알림 · 잠금 화면 · 위젯. 전에는 이어 듣기(곡을 읽은 뒤에 자리를 옮김)와 '이전 곡'(처음부터)이 30초마다 맞추는 때까지 0초 · 옛 자리로 보였음 (1.3.2 까지).
  - 위젯을 고르는 화면의 미리 보기(`Widgets.preview`, 35+)는 하루 한 번만 그림 (시스템도 한 시간에 몇 번으로 막음).
  - 펼친 화면(2076×2152)으로 바꿀 때 그래픽 카드 없는 가상 기기는 한 장면에 5초가 넘어 '응답하지 않음' 창이 뜨기도 함(1.4.0 · 1.5.0 모두, 돌릴 때마다 다름). 그 창이 남으면 다음 부분의 누르기가 [앱 닫기]에 맞아 앱이 꺼짐 → 시험이 [대기]를 눌러 사라졌는지까지 봄.
  - 가상 기기 시험이 어느 부분부터 줄줄이 틀리면 앱보다 **화면이 잠겨 있지 않은지** 먼저 볼 것: 17 은 `wm dismiss-keyguard` 한 번으로 안 풀릴 때가 있어(잠금 화면 시험 뒤) 화면이 꺼진 채 나머지가 모두 틀렸음 → `wake()` 가 부분마다 풀렸는지 확인.
    앱을 지우고 바로 다시 깔아 켜면 14 가 '최근 앱에서 지우는 중'으로 보고 새 앱을 죽임 → `install()` 이 2.5초 기다림.
  - **작은 판(36.1 · 37.1 · 37.2)에도 새 함수가 들어온다.** `SDK_INT >= 36` 은 36.0 도 참이므로 그 함수가 언제 생겼는지 볼 것. `build/android_lint.sh`(가상 기기 시험의 lint 작업)가 API 24 ~ 37 전체를 검사함.
    37.2(안드로이드 17 QPR2)의 새 작은 창 메뉴(재생 단추를 크게)는 빌드가 37.0 이라 이름으로 찾아 부름(`Screen.V37.actions`).
- **1.4.0 은 2026-12-28 공개함.** 실제 갤럭시에서 아직 못 본 것: One UI 9 잠금 화면 위젯 · 플립 커버 위젯 · 나우 바 모양 (사용자에게 봐 달라고 함).
  구글의 개발자 확인 제도(https://developer.android.com/developer-verification)가 2027년에 전 세계로 넓어질 예정 — APK 로 나눠 주는 앱도 개발자 등록이 필요할 수 있음(사용자에게 알림).
- 하지 않은 것: AppFunctions(제미나이가 앱 기능을 부르는 것) — 2026-12 기준 시험 단계이고, 구글 Connected Apps 프로그램에 신청해 앱 번들을 등록해야 쓸 수 있음 (https://developer.android.com/ai/appfunctions). 삼성 전용 흐림 효과 — 공개되지 않음.

### 1.3.2 — 백그라운드 끊김 · 재생 안정성 · Actions 빌드
- **원인**: 안드로이드 WebView 의 `latencyHint:'playback'` 은 약 21ms(1024 샘플) 버퍼(크롬 `GetHighLatencyBufferSize` — 20ms 를 2의 거듭제곱으로 올림, 80ms 는 ChromeOS 만).
  다른 앱이 화면을 바꾸며(전면 앱은 CPU 를 우선 받음) 화면 엔진의 오디오 스레드가 20ms 넘게 밀리면 출력이 빈다(언더런 = 뚝뚝 끊김).
  `test/bg_starve_test.py`(root: 크롬 오디오 서비스는 실시간 우선순위, 모든 코어에 1초마다 FIFO 로 CPU 를 빼앗는 일 — 휴대폰 상황 흉내)로 비교:
  1초마다 80ms 빼앗김 → playback 29번 끊김(0.67초) / 0.15초 0번, 150ms → 78번(1.8초) / 0번, 400ms → 167번 / 6번.
- **고침** (`app.js` `LATENCY` → `Engine({latency})`): 휴대폰은 `latencyHint: 0.15`. 크롬은 숫자 지연을 AAudio **LOW_LATENCY** 성능 모드로 열고
  ('playback' 은 POWER_SAVING — `aaudio_stream_wrapper.cc`) 렌더러 버퍼만 0.15초가 되어, 깨어나는 횟수가 늘어 배터리를 조금 더 쓴다 →
  설정 › 고음질 출력 › **다른 앱을 쓸 때 끊김 방지**(`S.steady`, 기본 켬, 다시 열면 적용). PC 는 그대로 'playback'.
  큰 버퍼에서는 분석기 값이 0.15초마다 몰아서 바뀌고 소리보다 앞서므로 비주얼라이저는 `VQ`(찍어 둔 스펙트럼 중 `getOutputTimestamp` 로 지금 들리는 것)+오르는 쪽 부드럽게.
- **진단** (`STAB`, 설정 › 고음질 출력 › **안정성** 줄): `AudioContext.playbackStats`(크롬 146+)의 언더런 횟수 · 시간을 화면에 보일 때 / 가려졌을 때로 나눠 셈,
  앱이 멈추지 않았는데 온 `pause`(= 다른 앱의 오디오 포커스 · 시스템 — `selfPause()` 표시가 1초 안에 없으면), 곡 읽기 `waiting`, 엔진 멈춤 · `interrupted`.
  사용자가 "끊긴다"고 하면 이 줄을 보면 원인이 갈린다: 끊김 n번 = CPU/버퍼, 바깥 멈춤 = 오디오 포커스(WebView 가 미디어 재생에 포커스를 잡음), 곡 읽기 = 저장소.
- **엔진 감시**: 재생 중인데 AudioContext 가 `suspended` 가 되면 0.25초 뒤 `resume()` (`statechange`), 화면이 다시 보일 때도 확인.
  (엔진이 멈추면 `<audio>` 는 '재생 중'인데 시간이 멈춰 소리가 안 남 — 재생을 다시 눌러야 하던 경우)
- **화면 엔진(렌더러)이 죽으면 이어 재생**: `MainActivity.onRenderProcessGone` → `keepPlaying()` 이 PlaybackService 의 상태(재생 중 · 위치 + 지난 시간 × 속도)로
  `resumeHint` 를 남기고 `recreate()` → 새 화면 `init()` 이 `platform.resumeHint()`(한 번만)로 그 곡을 그 위치부터 자동 재생(이어 듣기 설정과 상관없이).
  2분 안에 4번째로 죽으면 자동 재생 안 함(메모리가 계속 모자라는 경우 되풀이 방지).
- 작은 것: 볼륨 평준화 워클릿이 process() 마다 배열을 만들던 것 없앰, `build_android.sh` 는 키가 없으면 **새 키를 만들지 않고 멈춤**(새 키 = 업데이트 설치 불가).
- **빌드 (이 작업 환경은 dl.google.com 등이 막혀 SDK 를 못 받음)**: `.github/workflows/build.yml` · `release.yml` (RELEASING.md). Actions 가 만든 서명 안 한 APK 는
  1.3.1 과 항목 구성이 같고 resources.arsc 도 바이트까지 같음(빌드 도구 34.0.0). 서명은 `build/ApkSign.java`(apksig 2.3.0 — **v2 만**: 2.3.0 의 v1 서명은
  JDK 9+ 에서 안 돌고, minSdk 24 라 v2 로 충분. 1.3.1 을 다시 서명해 검증 · 내용 동일 확인). nsProcess 유니코드판(4608바이트)은 지난 설치 파일에서 꺼냄.
- 시험: `test/stability_test.py`(가짜 안드로이드 — 버퍼 · 바깥 멈춤 · 곡 넘김/끝은 안 셈 · 엔진 감시 · 비주얼라이저 · 설정 줄 · 스위치 · 이어 재생 · hint 없으면 자동 재생 안 함).
- 실제 휴대폰에서 볼 것: 안정성 줄의 숫자(특히 바깥 멈춤이 많으면 오디오 포커스 — '다른 앱 소리에도 계속 재생' 같은 선택지를 생각할 것),
  배터리(끊김 방지 켬/끔), USB DAC 고음질 출력(LOW_LATENCY 경로에서도 DAC 형식이 적용되는지).
- **게시 (2026-12-11, 사용자 승인 후)**: 처음으로 Actions 로 공개 — 태그 `v1.3.2` = `2a92e82`(main 도 여기로 앞당김), `ci/` 커밋은 `build/1.3.2` 브랜치에만.
  `Ullim-Setup-1.3.2.exe` `e052d244…0d5a`(96,431,578) · `Ullim-1.3.2.apk` `71bdeb97…1b45`(1,106,254, versionCode 12, v2 서명 · 지문 51:C4:…:D6:82).
  설치 프로그램은 Actions 에서 wine 9.0 으로 '1.3.1 위에 /S 덮어 설치 → 파일 · 크기 기록 · 제거' 통과(`installer ok`). 플러그인은 1.3.1 과 바이트까지 같음
  (nsProcess `30c6c3dd…` · WinShell `9be85b98…`). 겪은 것: 위키 nsProcess.zip 은 ANSI 판뿐, WinShell 유니코드판도 가져오는 함수가 `LoadLibraryA` 하나라
  판정에서 중립으로 둠, wine 은 `/tmp` 처럼 남의 폴더 아래에는 접두사를 안 만들어 미리 `mkdir`, apt 가 한 번 10분 넘게 멈춰 단계 시간 제한.
  이 작업 환경에서는 `gh release upload`(GraphQL) · uploads.github.com 바이너리 올리기가 막혀 서명한 APK 는 브랜치 `ci/` 로 보냄.

### 1.3.1 — 여러 곡 고르기: 새 플레이리스트 · 넣기 · 이동
- `app.js` `EDIT` = { on, sel(곡 객체 Set), anchor(Shift 범위 시작), target, have }. 1.1.0 의 편집 모드를 **가상 목록(모든 곡 · 장르 · 최근)까지** 넓힘 —
  가상 목록은 `.listpane.editing.ro`(≡ 없음, 이동 · 빼기 없음). 검색 중에도 고르기 유지(Ctrl+F 가 더는 편집을 끝내지 않음, 끌기 중 검색어가 바뀌면 끌기 취소),
  '모두 선택'은 보이는(찾은) 곡만. 들어가기: 목록 위 `#plSelect`(☑) · 목록/곡 메뉴 · Ctrl/Shift+클릭 · Ctrl+A · 휴대폰 길게 누르기.
- 길게 누르기 = `contextmenu` 의 `pointerType`(없으면 마지막 `pointerdown` 종류)이 touch 일 때 → 고르기 시작/토글 + `platform.haptic()`
  (안드로이드 브리지 `haptic()` = `WebView.performHapticFeedback(LONG_PRESS)`, 권한 필요 없음). 기기에 따라 손을 뗄 때 click 이 따라오면
  같은 누름(`pressAt === downAt`)이면 무시 — 안 그러면 방금 고른 곡이 바로 풀림. 1.3.0 까지 길게 누르기 = 곡 메뉴였음(곡 메뉴는 ⋯ 로).
  고르기 막대가 누른 곡을 가리면 `revealRow` 로 굴림. PC 오른쪽 클릭은 그대로 곡 메뉴, 고르는 중이면 `selMenu`(고른 곡 메뉴).
- 막대(`renderEditBar`): PC 한 줄 [n곡 선택 · 모두 선택 … 새 플레이리스트로 · 플레이리스트에 넣기 · 플레이리스트로 이동 · 빼기 · 완료],
  휴대폰 두 줄(위: n · 모두 선택 · 완료, 아래: 아이콘 아래 짧은 이름 새 목록 · 넣기 · 이동 · 빼기 — `.lb`/`.sl`). 새 목록 · 넣기 · 이동은 끝나면 고르기를
  끝내고, 빼기는 편집을 이어 감(예전처럼). 알림 `toast(msg, {label, fn})` 에 '보기' 단추(5초, `.toast.show.act` 만 눌림).
- `newPlaylistFrom(tracks, {move, src, hint})`: 이름 권하기 `suggestName` = 두 곡 이상이고 앨범(없으면 가수)이 모두 같으면 그 이름, 장르 목록이면 장르,
  아니면 '새 플레이리스트'. 복사는 `mkTrack`(같은 파일 하나만).
- `moveTracksTo(dst, tracks, src)`: **곡 객체째** 옮김(복사 아님 — 곡 객체는 목록마다 하나라 그대로 dst 소속이 됨). dst 에 이미 있는 파일이면 옮긴 쪽을
  `removed` 로 버리고 하나만 남김. src 배열은 `length = 0; push(...)` 로 같은 배열 유지(list 일 수 있음). **지금 듣는 곡을 옮기면** 재생은 그대로 두고
  `playPl = dst; list = dst.tracks; P.index = 새 자리` — 다음 곡은 dst 에서. dst 에 같은 파일이 이미 있었으면 그 자리 객체를 듣는 곡 객체로 바꿔 끼움
  (덱의 `track` · 크로스페이드가 같은 객체를 가리키게). 크로스페이드 대기 중이면 기존 `list.indexOf(t)` 다시 찾기가 처리.
- '모든 곡에서 골라 넣기'(`pickInto(p)`, 빈 플레이리스트 · 플레이리스트 ＋ 메뉴): 모든 곡을 고르기 화면으로 열고 `EDIT.target = p`,
  p 에 이미 있는 곡은 `.row.have`(흐림 · 못 고름). 넣기 · 취소(Esc · 뒤로 · 취소) → `exitEdit()` 가 p 로 돌아감. 다른 화면으로 가는 길(`go` · `setShown` ·
  지우기)은 `exitEdit(false)` 라 돌아가지 않음.
- ＋ → '파일(폴더)을 골라 새 플레이리스트로'(`pickToNew`): 이름 = 고른 파일들이 함께 든 가장 깊은 폴더(`folderName` — PC 경로, 안드로이드
  문서 주소의 문서 번호 `primary:Music/앨범/곡.flac`, 폴더를 모르는 `audio:1234` · blob 은 '새 플레이리스트'). 이름 정하기를 취소하면 `releaseUnused`.
- 파일 · 폴더 고르기 창을 **닫으면 이제 null**(PC `pick-files`/`pick-folder`, 안드로이드 `resolve(id, "null")`, 웹 `cancel`) — 예전에는 [] 라
  폴더 고르기를 닫아도 '폴더에서 음악 파일을 찾지 못했어요'가 떴음.
- 조사: `josa(word, '으로', '로')` 등 (받침 · ㄹ · 숫자 읽기, 영어 등은 '(으)로'). 새로 만든 알림 문구에만 씀.
- 시험: `test/multiselect_test.py`(Ctrl/Shift 클릭 · 새 플레이리스트 · 보기 · 듣던 곡 이동 중 끊김 없음 · 다음 곡이 옮긴 목록에서 · 중복 합치기 ·
  모든 곡에서 골라 넣기 · 이미 있는 곡 · 취소 복귀 · 가상 목록 + 찾기 + 모두 선택 · 오른쪽 클릭 메뉴 · Ctrl+A · 곡 메뉴 이동 · 파일 골라 새 목록 ·
  고르기 창 닫기 · 폴더 이름 · 조사 · 휴대폰 길게 누르기 · 뒤따르는 클릭 무시 · 막대 배치 · 뒤로 가기 · 다시 열기), `test/playlists_test.py`(메뉴 이름 바뀜 반영).

### 1.3.0 — 새 음장 엔진 · 휠 · 재생 속도 · 고음질 출력(DAC) · 코덱 엔진
**엔진** (`web/js/engine.js` · `effects.js`): 효과마다 '칸'(in → dry/wet → sum)을 처음 켤 때 ORDER 자리에 끼워 넣고 앱을 닫을 때까지 빼지 않음.
켜고 끄기는 dry · wet 을 0.12초 겹쳐 바꿈(지연이 큰 키 조절만 잠깐 줄였다 올림). **모든 값 바꾸기는 `setTargetAtTime`** — `linearRampToValueAtTime`
은 앞선 자동화 이벤트가 없으면 0초부터 계산돼 바로 툭 바뀌는 것이 1.2.x 의 '지지직 · 볼륨만 바꿔도 끊김'의 큰 원인이었음.
효과는 거의 모두 네이티브 노드(C++): 리버브 · 공간은 합성 임펄스 응답 컨볼루션(휴대폰은 모노 IR · 1.8초, PC 5초), 3D/가상 스피커는 PannerNode HRTF,
크로스피드는 bs2b 를 IIRFilter 로, 파형 변형은 2~4배 오버샘플링. JS 워클릿은 초저음 · 볼륨 평준화 둘만(그 효과를 켤 때 불러옴).
키 조절은 Signalsmith Stretch 1.3.2 (MIT, `web/js/vendor`, `[ullim]` 표시 두 곳 고침 — moduleUrl · shutdown), CSP 에 `'wasm-unsafe-eval'`.
**음량 단계**: `head`(자동 여유 음량 = 켜진 EQ · 음색 효과가 올리는 최고치의 55%, 1.5kHz 위는 덜) → 효과들 → 리미터(기준 = 최대 레벨 − 1dB, 압축기의
메이크업 이득 `(1/full-range-gain)^0.6` 을 되돌려 기준 아래는 정확히 1배) → 안전망(0.9 부터 소프트 클립, 2배 오버샘플링).
**리미터만 켜져 있으면 효과 경로를 쓰지 않음**(`liveIds`) → 원음 비트 그대로. 시험: `test/preset_level_test.py`(프리셋별 음량 차 · 봉우리 · 안전망이 누른 %),
`test/fx_glitch_test.py`(25개 효과 켜고 끄며 녹음 → 끊김 · 튐 · 언더런 0), `test/run_dsp.py`.
**화면**: `web/js/knob.js`(SVG 휠, 마우스 위아래 · 휠 · Shift 미세 · 터치는 좌우 · 두 번 눌러 기본값 · 키보드), 음장 화면 **빠른 조절**(MACROS — 돌리면 효과가
켜지고 끝까지 내리면 꺼짐), 재생 화면 `#pSpeed`(속도 창: 칩 · 큰 휠 · 음정 유지) · `#pFx`(음장 화면으로) · `#pFmt`(PC: 'FLAC 24/96' 형식 표시).
**고음질 출력 (DAC)**: 설정 → 고음질 출력 — 신호 경로(파일 → 앱 처리 → 출력). 안드로이드 `AudioOut.java`: 출력 장치 · USB DAC 형식을 JSON 으로
(`UllimAndroid.audioOut()`), 안드로이드 14+ 에서 `setPreferredMixerAttributes`(USAGE_MEDIA, 리플렉션 — 빌드의 android.jar 가 33)로 가장 높은 비트 ·
앱 출력의 정수배 샘플레이트(≤192kHz). 장치가 바뀌면 `window.__ullimAudioOut`. 앱을 닫으면 되돌림. **실기기 시험 못 함**(USB DAC · 안드로이드 14 필요).
PC: `AudioContext.setSinkId` 로 출력 장치, 고른 장치로 다음 실행 때 AudioContext 를 만들어 그 장치 샘플레이트로 엶. Windows 소리 설정 열기 IPC.
**코덱 엔진** (`codec/`, `web/js/codec.js` · `codec-worker.js` · `vendor/ullim-codec.wasm`): FFmpeg n7.1.1 최소 빌드(wasm32-wasi) → FLAC fMP4 →
MediaSource. 확장자로 고르고(`needsCodec`), 브라우저 엔진이 못 풀면(error code 3 · 4) 한 번 더 이 엔진으로. 워커는 Blob 으로 띄우고 파일은 메인 스레드가
Range 로 읽어 줌(안드로이드 WebView 가 워커 요청을 가로채지 못할 수 있어서). JSPI 가 없으면 통째로(휴대폰 400MB · PC 1.2GB 상한).
태그는 `tags.js` 의 `setTagFallback`(APE · WV · DSF · AIFF · ASF … 서명일 때). 시험 `test/codec_test.py`(+`--no-jspi`), `test/electron_codec_test.js`.
안드로이드 WebView 의 MSE FLAC · Range 동작은 tags.js 와 같은 길이라 될 것으로 보지만 **실기기 시험 못 함**.

### 1.1.0 — 플레이리스트 여러 개
- `app.js`: `pls`(전체) · `shown`(왼쪽에 보이는 목록) · `playPl`(재생 중인 목록). **`list` 는 항상 `playPl.tracks` 와 같은 배열** — 재생 쪽 코드(playIndex ·
  다음 곡 · 섞기 order · 크로스페이드 · 가사)는 그대로 list/P.index 를 쓴다. 화면 · 편집 함수는 `shown.tracks` 를 쓴다(refreshView · addItems ·
  removeTracks · sortList · moveTrack · clearList). 보이는 목록에서 곡을 누르면 `adoptShown()` 으로 재생 목록이 바뀐다.
- 같은 파일이 여러 목록에 있으면 곡 객체는 목록마다 따로. 안드로이드 파일 권한은 어느 목록에도 안 남은 곡만 돌려줌(`releaseUnused`).
- 저장 `ullim.playlists.v2` = { v:2, play, shown, tracks:[[key,name,title,artist,album,dur,tagged]…], lists:[{id,name,items:[tracks 번호]}] }
  (곡 정보 한 번만 저장). 처음 실행 때 1.0.x 의 `ullim.playlist.v1` 을 '재생목록' 으로 옮기고, v2 저장에 성공하면 v1 은 지움
  (안 지우면 큰 라이브러리가 두 번 저장돼 저장 공간 5MB 를 넘김). 저장 실패 시: 가사 임시 저장 줄이기(`cacheShrink`) → v1 비우고 재시도 →
  그래도 안 되면 v1 되돌리고 안내. 불러오기는 망가진 저장 내용(null · 숫자 · 같은 id)도 견딤.
- 편집 모드(`EDIT`): 곡 고르기(Set of 곡 객체) · ≡ 끌기(`#vlist` 가 포인터를 잡음, 행은 가상 스크롤로 다시 그려져도 됨) · 아래 편집 막대.
- PC M3U: `desktop/main.js` 'save-playlist'(대화상자로 고른 곳에 UTF-8, .m3u 면 BOM) · 'open-playlists'(M3U/M3U8/PLS, 상대 경로 · file:// ·
  CP949 옛 파일, 없는 파일과 인터넷 주소는 건너뜀). 시험용 `ULLIM_PLAYLIST_TEST_DIR`.
- 시험: `test/playlists_test.py`(옮기기 · 만들기 · 넣기 · 편집 · 끌기 · 재생 중 목록 바꾸기 · 권한 · 이름/복사/관리/지우기 · 다시 열기 · 휴대폰 화면),
  `test/electron_playlist_test.js`(M3U 내보내기 · 가져오기).

- 독립 검토(별도 에이전트)에서 나온 9건 모두 고침: 위 저장 공간 문제(높음), 검색 중 끌기 위치(Ctrl+F 는 편집을 끝냄 + 보이는 줄 → 곡 번호),
  크로스페이드 대기 중 목록이 바뀌면 곡으로 다시 찾기, 끌기 취소(Esc · 뒤로 · Delete · 목록 변경), 메뉴가 열려 있으면 단축키 무시,
  창 Esc 는 문서 전체에서 한 번에 맨 위 창만, 아무것도 안 틀었을 때 다음/이전 곡은 보이는 목록에서, M3U 못 찾은 곡 수 · UTF-16BE ·
  못 읽은 파일 안내 · 인터넷 쪽 공유 폴더(\\서버) 경로 건너뛰기(집 · 회사 NAS 는 허용).

### 1.1.0 — 자동 업데이트
- 정보 파일 `update/latest.json` = { version, notes, windows:{url,sha256,size}, android:{url,sha256,size,versionCode} }.
  릴리스에 파일을 올린 **뒤** `build/make_update_manifest.py` 로 만들어 push (RELEASING 4단계). 화면 `web/js/update.js` 가 시작 12초 뒤 · 6시간마다 읽음
  (설정 '자동 업데이트' 끄면 안 읽고, 받아 둔 파일도 지움). 네이티브 쪽은 `v<버전>/Ullim-Setup-<버전>.exe` · `v<버전>/Ullim-<버전>.apk`
  모양의 이 저장소 릴리스 주소만, 지금보다 새 버전만, 크기 · SHA-256 이 맞을 때만 씀.
- Windows `desktop/main.js`: 설치판(실행 파일 옆 Uninstall.exe)일 때만. `%APPDATA%\Ullim\update\` 에 받기 → `quit` 때 `/S` 로 따로 떨어진
  프로세스 실행(윈도우 종료 · 로그오프 중이면 안 함) · '지금 다시 시작' 은 `/S /RELAUNCH`. 설치 프로그램(ullim.nsi)은 조용한 설치일 때 앱이
  스스로 닫힐 때까지 최대 10초 기다린 뒤에만 강제로 닫고(설정 저장 보호), 지운 바탕 화면 바로 가기는 다시 만들지 않고, /RELAUNCH 면 새 버전 실행.
  시작 5초 뒤 지난 버전 설치 파일 · 받다 만 파일 정리. 시험용 `ULLIM_UPDATE_TEST=<주소>/` (받는 곳 바꾸기 + 설치 대신 ran.json 기록).
- (1.1.0 만, 1.1.1 에서 제거) Android `Updater.java`: cacheDir/update 에 받기 → SHA-256 · `getPackageArchiveInfo`(같은 패키지 · 더 큰 versionCode) 확인 →
  [설치] 때 PackageInstaller 세션(`setRequireUserAction(NOT_REQUIRED)`, 권한 `REQUEST_INSTALL_PACKAGES` · `UPDATE_PACKAGES_WITHOUT_USER_ACTION`).
  '이 출처 허용'이 꺼져 있으면 설정 화면 → 돌아오면(onResume) JS `__ullimUpdatePermission` 으로 이어서 설치. 결과는 내부 수신기
  `Updater$StatusReceiver` → JS `__ullimUpdateResult`. 확인 창이 필요하면 화면이 앞에 있을 때만 띄우고 아니면 취소(-1). 새 버전으로 바뀌면
  `Updater$ReplacedReceiver`(MY_PACKAGE_REPLACED)가 '업데이트했어요' 알림(울림이 시작한 업데이트일 때만, filesDir/update-committed 표시).
  재생 중이 아닐 때 뒤로 가기로 나가면 조용히만 설치 시도(12+ · 허용된 경우, 아니면 아무것도 안 함).
- 시험: `test/electron_update_test.js`(실제 Electron + 가짜 GitHub), `test/android_update_test.py`(가짜 브리지로 JS 흐름). 안드로이드 네이티브
  설치 흐름은 실기기가 없어 컴파일 · dex · 매니페스트까지만 확인 → 실제 기기에서 1.1.0 → 다음 버전으로 처음 업데이트할 때 확인 필요.

### 1.1.1 — 안드로이드 '유해한 앱 차단됨' (Play 프로텍트)
- 사용자 확인: 1.0.x 는 설치됐고 **1.1.0 APK 만** 설치가 막힘. 1.1.0 에서 새로 넣은 것 = `REQUEST_INSTALL_PACKAGES` ·
  `UPDATE_PACKAGES_WITHOUT_USER_ACTION` 권한 + 앱이 APK 를 내려받아 PackageInstaller 로 설치하는 코드(Updater.java) → 알려진 악성 앱
  '드로퍼' 모양이라 Play 프로텍트가 PHA(유해) 로 분류한 것으로 판단. 1.1.1 은 이것을 모두 빼서 권한 목록이 1.0.2 와 똑같음.
- 안드로이드 업데이트는 이제 확인 + 알림만: update/latest.json 의 versionCode 가 더 크면 목록 위 알림 [받기] → `openUrl` 로 릴리스의 APK 주소를
  브라우저에서 열기(받은 파일을 사용자가 눌러 설치). [×] 로 그 버전 알림 숨김(`S.updHidden`), '업데이트 확인'을 누르면 다시 보임.
- 그래도 막히면: Play 프로텍트 이의 신청 https://support.google.com/googleplay/android-developer/contact/protectappeals (개발자가 APK 주소 ·
  패키지 kr.ullim.player · 서명 인증서 SHA-256 을 적어 냄). 2026-09 부터 일부 나라, 2027 부터 전 세계로 '개발자 인증'이 단계적으로 필요해지는
  계획이 있음 — 한국 적용 시점이 오면 Android Developer Console 등록이 필요할 수 있음.

### 1.2.0 — 새 화면 (홈 · 플레이리스트 화면 · 재생 화면 · 리퀴드 글라스)
- `index.html` 전면 개편: 왼쪽 메뉴(PC, `#side`) · 위 막대(`#topbar`) · 페이지 스크롤(`#scroller`) 안의 화면들(`#viewHome` · `#viewList` · `#viewFx` ·
  `#viewEq` · `#viewLyr` · `#viewSet`) · 재생 막대(`#pbar`, 휴대폰은 미니 플레이어) · 아래 메뉴(`#bnav`, 휴대폰) · 재생 화면(`#player`).
  휴대폰/PC 배치는 `PHONE_MQ`(899px 이하 = 휴대폰).
- 화면 이동 `go(view)` / `back()` (`NAV`): 홈 · 음장 · EQ · 가사(PC) · 설정은 메뉴 화면, `list`(플레이리스트 화면)는 그 아래로 들어가는 화면.
  안드로이드 뒤로 가기 순서: 대화상자 → 메뉴 → 편집 → 재생 화면 탭 → 재생 화면 → 검색 → 이전 화면 → 홈이면 false(앱이 뒤로).
  옛 시험 호환용으로 `__ullim.setTab()` 남김.
- 홈(`renderHome`): 장르 칩 → 플레이리스트 타일(`.pgrid`, grid-auto-flow column 2줄, 한 화면 6칸/휴대폰 3.3칸) → 최근에 들은 곡(`recent`,
  `ullim.recent.v1`, 5초 넘게 들은 곡) → 장르별(`genreGroups`, 태그 장르를 발라드 · 댄스 등으로 묶음). 내용 서명(`homeSig`)이 같으면 다시 그리지 않음.
  가상 목록(최근 · 장르 · 모든 곡, `virtual: true`)은 진짜 곡 객체를 함께 쓰는 읽기 전용 스냅숏 — 재생은 보통 목록과 같고 저장하지 않음
  (`savePlaylists` 는 가상 목록이면 마지막 진짜 목록 `P.lastReal` 을 기억).
- 장르: `tags.js` 가 TCON/TCO · Vorbis GENRE · MP4 ©gen/gnre · WAV IGNR · ID3v1 을 읽음(`cleanGenre`). 1.1.x 에서 옮겨 온 곡은 장르를 몰라서
  `backfillGenres` 가 화면이 켜져 있고 절약 모드가 아닐 때 쉬는 시간에 한 곡씩 다시 읽음. 저장 행에 8번째 칸(genre) 추가.
- 플레이리스트 화면: 큰 모자이크 그림 · 재생/셔플/추가/⋯ (`#plPlay` `#plShuffle` `#plAdd` `#plMenu`), 목록은 페이지 스크롤 안의 가상 목록
  (`ROW_H` 56, `listTop` 으로 위치 계산), 지금 곡 표시는 파일(key) 기준이라 어느 목록에서든 보임.
- 앨범아트 `thumbs.js`: 160px JPEG + 대표 색을 IndexedDB `ullim-art` 에. 보일 때만(IntersectionObserver) · 한 번에 하나 · 쉬는 시간에.
  지나간 줄은 `forgetPending`. 그림을 만들며 읽은 태그(장르 등)는 `setTagSink` 로 앱에 넘겨 같은 파일을 두 번 읽지 않음. 대표 색은 배경(`--amb`).
- 리퀴드 글라스 `glass.js`: 요소 크기에 맞춘 변위 지도(가장자리일수록 안쪽을 끌어옴)를 SVG feDisplacementMap 으로 `backdrop-filter: url(#lgN)` 에 검.
  크기가 바뀔 때만 지도를 반 해상도로 다시 그림. 모드 `html[data-glass]`: rich(PC) · light(휴대폰: `#pbar` · `#bnav` 만) · off. 자동은
  `navigator.getBattery`(20% 이하 · 충전 아님) + 안드로이드 `UllimAndroid.powerSave()`(PowerManager.isPowerSaveMode, 권한 없음) + '투명도 줄이기'.
  유리 위 진행 막대는 0.5초에 한 번만 바꾸고(`pprog`), 비주얼라이저는 보이는 곳이 있을 때만 30fps.
- 독립 검토(별도 에이전트)에서 나온 15건 고침: PC 재생 화면 메뉴에서 다른 화면으로 가면 재생 화면 닫기, 비주얼라이저가 캔버스가 보이게 될 때
  다시 시작, 다른 목록을 보는 중에는 곡이 바뀌어도 스크롤하지 않기, 목록 줄의 그림 요청만 취소(`thumb(key, {cancelable})`) · 빈 대기열 ·
  같은 그림 두 번 읽기, 장르를 읽는 동안 홈을 자주 다시 그리지 않기(만지는 중 미룸 · 진행 글자만 바꿈), '플레이리스트에 넣기'가 엉뚱한 목록을
  빼던 것, 홈에서 튼 곡의 이어 듣기, 다음 트랙 그림은 보일 때만, 태그를 안 읽은 곡도 장르 채우기, 유리 크기 바뀜 모두 반영,
  PC 재생 막대의 시간 · 진행 막대를 덜 자주 바꾸기(유리 다시 그리기 줄임), 재생 화면이 다 올라온 뒤 뒤 화면 숨기기, 가상 목록이 곡 객체를 함께 씀.
- 재생 화면: 휴대폰은 위로 올라오는 전체 화면(아래로 밀어 닫기), PC 는 재생 막대 위를 덮음. '다음 트랙'(`upcoming`, 무작위 · 반복 반영) ·
  '가사' 탭. 가사 칸(`#paneLyr`)은 하나를 PC 가사 화면 ↔ 재생 화면 사이로 옮겨 씀(`hostLyrics`).

### 1.2.1 — 휴대폰 밀어서 화면 옮기기 · 리퀴드 글라스 로고
- 홈의 '재생 중' 플레이리스트 테두리가 옆으로 밀리는 줄(overflow)에 잘리던 것 → 그림 안쪽 테두리(`.mosaic::after` inset)로.
- 휴대폰: `#main` 에서 좌우로 밀면 `TABS` = 홈 · 음장 · EQ · 설정 순서로 옮김(플레이리스트 화면은 홈 자리: 오른쪽 = 뒤로, 왼쪽 = 음장).
  가로 판정 = 14px 넘게 · 세로의 1.6배 넘게, 옮김 = 화면 폭 22% 넘게 또는 빠르게 40px. 슬라이더 · EQ 막대 · ≡ 손잡이 · 위 막대 위, 화면
  가장자리 20px(안드로이드 뒤로 가기 몸짓)에서는 안 함. 옆으로 밀리는 줄 위에서는 그 줄이 더 밀릴 수 있으면 줄을 밀고 끝에 닿았을 때만 화면을 옮김.
  아래 메뉴를 눌러도 같은 방향으로 미끄러져 들어옴(`slideIn`).
- 로고: `build/make_icons.py` 가 모든 아이콘을 코드로 그림 — 남색 바탕에 파랑 · 보라 · 청록 빛, '울림' 기호(점 + 소리 물결)를 유리 막대로
  (뒤 빛 굴절 · 젖빛 · 왼쪽 위 반짝임 · 그림자 · 색 그림자), 바깥 타일은 유리판 테두리. 만드는 것: `assets/icon-1024 · icon-256 · exe_16/32/48/256 ·
  ullim.ico · ic_launcher_*`, `web/img/icon.png`, 안드로이드 `mipmap-*/ic_launcher.png`(옛 기기) + 적응형 `drawable-*/ic_launcher_bg · _fg · _mono`
  (`mipmap-anydpi-v26/ic_launcher.xml`, 단색은 안드로이드 13 테마 아이콘용). 알림 아이콘(ic_stat) · 작업 표시줄 버튼은 그대로(평면이어야 함).

### 1.2.3 — 가볍게(메모리 · 발열) · 가사 데이터 절약 · 알림 무작위/반복
측정: 리눅스 Electron(xvfb) 에서 `test/mem_driver.js`(개발자 도구를 붙이지 않고 앱 안에서 /proc 의 USS 합계 — Playwright 로 띄우면 Network 도메인이
받은 내용을 렌더러에 쌓아 실제보다 크게 나옴) · `test/cpu_probe.js`. 라이브러리 = JamendoLyrics 22곡(여러 형식 + 3000px 그림) + 짧은 곡 300.

| 장면 (전체 USS MB) | 1.2.2 | 1.2.3 |
|---|---|---|
| 시작 | 205 (프로세스 7) | 183 (5) |
| 곡 322개 추가 · 홈 | 268~292 | 199 |
| 재생 / 재생 화면 | 329 / 378 | 214 / 226 |
| 자동 맞춤(4분 MP3) 최고 → 뒤 | 536 → 402 | 258 → 226 |
| 곡 14번 바꾼 뒤 | 624 | 210 |
| 효과 40개 켬 → 끔 | 685 → 678 | 282 → 254 |

| CPU (코어 하나 = 100%, 소프트웨어 그리기) | 1.2.2 | 1.2.3 |
|---|---|---|
| 휴대폰 크기 · 재생 중 홈 | 30.6 | 6.7 |
| 휴대폰 크기 · 재생 화면 | 28.1 | 14.9 |
| PC · 재생 중 홈 (재생 막대 비주얼라이저 포함) | 106 | 78 |

- 앨범아트(`thumbs.js`): `decodeNear` = WebCodecs `ImageDecoder` 에 원하는 크기를 주면 JPEG 를 1/8 단위로 줄여 바로 풂(원본 크기 버퍼 없음),
  없으면 `createImageBitmap`. 캔버스는 쓰임새마다 하나를 돌려 씀. 재생 중 곡의 큰 그림 `bigArt` = 768px JPEG(최근 3곡만, 30초 뒤 주소 해제) →
  재생 막대 · 재생 화면 · `mediaSession` · 안드로이드 알림(그대로 data URL, 다시 안 풂). 원본 그림 바이트는 `tagMemo` 에 남기지 않음.
  예전에는 원본 blob 을 `<img>` 와 미디어 세션에 줘서 곡마다 34MB 짜리 풀린 그림이 캐시에 쌓였음.
- 태그(`tags.js`): `readTags(src, { picture: false })` — ID3 는 프레임 머리만 읽고 APIC 는 건너뜀, FLAC PICTURE 블록 · MP4 covr 도 건너뜀(MP4 는
  moov 가 크면 상자 머리만 읽으며 필요한 것만). 읽기 조각 32KB 미리 읽기(최근 2조각). 51개 시험 파일로 결과가 예전과 같음을 확인.
- 자동 맞춤: `chunkdec.js` 가 형식별로 15초씩 잘라 `decodeAudioData`(8kHz) → `FeatStream`(`autosync.js`, 예전 `featuresFromPCM` 과 숫자까지 같음).
  MP3/ADTS 프레임 · M4A(샘플 표 → ADTS, Range) · FLAC(STREAMINFO 머리 + 프레임, CRC-8 로 경계 확인) · Ogg(머리 페이지 + 페이지, granule) · WAV(머리 다시 붙임).
  예열 프레임(MP3 10 · AAC 3 · Ogg 3페이지)을 앞에 붙여 풀고, 풀린 소리의 끝을 조각 끝에 맞춤. 첫 조각은 코덱 지연(LAME 앞 여백 + 529, AAC 1024)만큼
  버림 → 통째로 풀 때와 상관 1.000 (모든 형식). 읽기는 BYOB 로 버퍼 하나를 돌려 씀. 모르는 형식(ALAC 등)은 100초 이하만 예전처럼 통째로.
- 효과(`engine.js`): 워클릿은 그 효과를 처음 켤 때 `ensureWorklet`(소리를 줄인 채). 체인에서 빠진 효과는 `_dispose` — 워클릿 처리기에 'stop' 을
  보내 `process()` 가 false 를 돌려 처리 목록에서 빠짐(전에는 끈 효과도 계속 돌았음). 분석기는 비주얼라이저가 그릴 때만 연결(`setTap`).
- PC(`main.js`): `NetworkServiceInProcess2` · `AudioServiceOutOfProcess` 끔(프로세스 2개 줄임), `--expose-gc`. `memHint()`(곡 추가 · 그림 · 자동 맞춤 ·
  효과 · 곡 바뀜 뒤, 15초에 한 번, 쉬는 시간)에 gc + `trim-memory` IPC → `scheduleTrim`: debugger 로 `Memory.simulatePressureNotification({level:'critical'})`
  하나만 보내고 뗌(30초에 한 번까지), 창을 내릴 때도. 'moderate' 는 거의 효과 없음. 비운 뒤 화면 깨짐 없음(캡처로 확인).
- 발열: `onTime` 은 화면이 안 보이면 화면 갱신을 하지 않음(보일 때 한 번에). 알림에 위치를 보내는 것은 30초에 한 번(어긋남 보정용)만.
  `PlaybackService.apply` 는 메타데이터 · 재생 상태 · 알림을 바뀐 것만 다시 보냄(예상 위치와 1.5초 넘게 다르면 위치), 그림은 512px 근처로 풂.
  재생 버튼 물결: 겹친 그림 셋(`.pgc` · `.pgw.w1` · `.w2`), 재생 중에는 `pgIn` · `pgOut` 이 `steps(1)` 로 0.4초마다 한 칸 — 부드러운 숨쉬기(초당 25번)는
  유리 막대를 계속 다시 합성해 휴대폰 렌더링 비용의 80% 였음. 휴대폰 미니 진행선 1초에 한 번.
- 가사: `loadLyrics` 는 `document.hidden` 이면 `LY.key = null` 로 미루고 `visibilitychange` 에서 다시. `maybeAutoSync` 도 숨겨져 있으면 안 함.
  모바일 데이터 = 안드로이드 `Bridge.net()`(ConnectivityManager, TRANSPORT_CELLULAR) + `registerDefaultNetworkCallback` → `__ullimNet`. 데이터이고
  `S.lyrOnData`(기본 false)가 아니면 `LY.state = 'data'`(전에 찾아 둔 가사는 보여 줌) — 와이파이가 되면 다시, [지금 찾기]는 force. 의견 다시 보내기도 미룸.
  **권한 `ACCESS_NETWORK_STATE` 추가**(사용자에게 묻지 않는 일반 권한).
- 알림: 액션 = 무작위 · 이전 · 재생 · 다음 · 반복(접힌 보기 1 · 2 · 3), 아이콘 `res/drawable/ic_n_*.xml`(앱 아이콘 모양, 꺼짐은 투명도 0.42).
  안드로이드 13+ 는 `PlaybackState` 사용자 동작 shuffle · repeat 가 4 · 5번 칸. JS 는 `nowPlaying` 에 `shuffle` · `repeat` · `rate`, 명령 'shuffle' · 'repeat'.
  닫기 버튼 대신 멈춘 채 15분이면 `shutdown()`(+ 지우기 의도 deleteIntent).
- 시험: `test/lyrics_data_test.py`(데이터 · 와이파이 전환 · 설정 · [지금 찾기] · 백그라운드 · 알림 무작위/반복), `test/mem_driver.js`, `test/cpu_probe.js`.

#### 용량 (1.2.3)
| | 1.2.2 | 1.2.3 |
|---|---|---|
| 윈도우 설치 파일 | 104.8MB | 95.8MB |
| 설치 폴더 (파일 크기 합) | 325MB (310MiB) | 293MB (279MiB) |
| 설치 폴더 (디스크, 설정 > 앱) | 같음 | 약 150MB (XPRESS16K 추정 — zlib 16KB 조각으로 어림, 실제 윈도우에서 확인 못 함) |
| APK | 655KB | 389KB |

- `build/build_windows.sh` 가 `dxcompiler.dll`(·`dxil.dll`) · `vk_swiftshader.dll` · `vk_swiftshader_icd.json` · `vulkan-1.dll` 을 뺌. DXC 는 WebGPU(D3D12)
  셰이더용, SwiftShader/Vulkan 은 그래픽 카드를 못 쓸 때 WebGL · WebGPU 를 CPU 로 흉내 내는 것 — 울림은 둘 다 안 씀. 화면 그리기(ANGLE · D3D11)가
  쓰는 `d3dcompiler_47.dll` 은 남김. 그래픽 카드를 못 쓰면 Chromium 은 소프트웨어 합성으로 그림 — 리눅스 Electron 에서 같은 부품을 빼고
  xvfb(그래픽 카드 없음)로 `electron_test` · `electron_theme_test` 통과, 화면 캡처 정상(`getGPUFeatureStatus` = 모두 software).
- 설치 프로그램(`ullim.nsi`): 예전 버전이 넣은 위 부품 · `locales` 폴더를 지우고 복사(업데이트로도 줄어듦) → `compact.exe /C /I /Q /EXE:XPRESS16K`
  로 `*.exe *.dll *.dat *.bin *.html` 압축(WOF — 윈도우 10 부터 기본, 읽을 때 커널이 풀어 줌, 이미지 페이지 공유 · 메모리 그대로, NTFS 가 아니거나
  실패하면 그대로) → `EstimatedSize` = 파일마다 `GetCompressedFileSizeW`(4KB 올림) 합(`${Locate}` + `SumDiskSize`), 0 이면 예전처럼 `${GetSize}`.
  LZX 는 조금 더 작지만 압축 · 첫 실행이 느려서 XPRESS16K. 설치 시간 몇 초 늘어남.
- `test/wine_installer_test.sh <이전 설치 파일> <새 설치 파일>`: wine 11(wow64)으로 이전 버전 설치 → 새 버전 /S 덮어 설치 → 빠진 부품 · 언어 파일 ·
  파일 내용 · 크기 기록 확인 → 제거. wine 에는 compact.exe 가 없어 압축 단계는 실패하고 넘어가는 경로가 시험됨. Mono/Gecko 설치 창이 뜨면 멈추므로
  `WINEDLLOVERRIDES="mscoree=;mshtml="`.
- 인터넷 캐시 `--disk-cache-size` 8MB (음악 · 화면은 app:// 이라 원래 안 쌓이지만 가사 요청 등이 오래 쌓이지 않게).
- 로고 `web/img/icon*.png` 512px → 128px(화면에는 30px), 데스크톱 `assets/` 에 같은 PNG 를 두 번 넣지 않음(리눅스 창 아이콘은 web/img 것).
  안드로이드 아이콘 리소스는 무손실 WebP(보이는 픽셀 같음, `make_icons.py` 의 `save_res`).
- 앨범아트(`thumbs.js`): 그림 바이트 해시(길이 + 32비트 둘, 1MB 넘으면 고르게 골라 읽음)로 `#art#…` 기록 하나 { blob, color }, 곡은 { ref, color }.
  같은 해시가 있으면 풀지 않고 같이 씀(CPU도 절약). 예전 곡별 기록은 `mergeOld` 가 한 번(`ullim.thumbs.merged`), 화면이 보이고 그림을 만들지
  않을 때 100개씩 — 작은 그림 바이트 해시로 묶음. 같은 앨범이라도 형식마다 그림을 다르게 넣은 파일(예: mp3 는 JPEG, flac 은 PNG)은 따로 남음.
  `test/thumbs_dedupe_test.py`. 대표 색을 읽는 캔버스는 `willReadFrequently`(GPU 되읽기 경고 없앰).

### 1.2.2 — 그라데이션 아이콘(다크/화이트) · 울림 재생 버튼
- 아이콘: `build/make_icons.py` 기본이 `--style=gradient --palette=green`(시안 B). 울림 기호(점 + 물결 2겹)를 둥근 막대로 그리고, 색은 자리마다
  초록 · 민트 · 노랑 · 주황 · 파랑 점을 OKLCh(색상환 각도 평균)로 섞은 그라데이션 — 경계 없이 번짐. 타일은 초타원(n=5.6). 구글 로고의 모양 · 색을
  그대로 쓰지는 않음(느낌만). 옛 유리 스타일은 `--style=glass`. `--preview --palettes=blue,green` 으로 시안 비교.
- 다크/화이트: 같은 그림을 흰 바탕(`web/img/icon.png`, `assets/ullim.ico`)과 검은 바탕(`#0c0d10`: `web/img/icon-dark.png`, `assets/ullim-dark.ico`,
  `assets/icon-dark-1024.png`) 두 벌로 만듦. 앱 안 로고 · 파비콘은 `applyTheme()` 가 테마에 맞춰 바꿈. PC 는 `platform.setTheme(bg, light)` →
  IPC `set-theme` → `win.setBackgroundColor` + `win.setIcon(ullim(-dark).ico)` (같은 테마면 다시 넣지 않음, 처음엔 `nativeTheme`). 설치 파일 ·
  바로 가기 아이콘은 흰 바탕 그대로(윈도우가 테마별 아이콘을 지원하지 않음). 안드로이드 적응형 아이콘 바탕은 `@color/ic_bg`
  (`values/colors.xml` 흰색, `values-night/colors.xml` 검정) — 휴대폰 다크 모드를 따름. `drawable-*/ic_launcher_bg.png` 는 지움.
- 재생 버튼(`#btnPlay` · `#pPlay`): `playGlyph()` SVG = 가운데 모양(`path.core`) + 물결 `g.w1`(r 5.3) · `g.w2`(r 8.6). 세모 ↔ 점은 가운데에서 본
  각도 72개마다 거리를 섞어 그림(`PG_TRI` 를 둥근 세모의 거리장으로 한 번 계산, `pgPath(t)`) — 360ms, 멈출 때는 70ms 늦게 시작.
  물결은 CSS 전환(`.pg.ul`: 펼칠 때 살짝 튀어나옴, 0.14 · 0.24초 차례로), 다 펼친 뒤(520ms) `.on` 이 붙어 `pgWave` 로 퍼지듯 움직임
  (초당 25번만 바뀌게 `steps(40)` — 유리 막대 다시 그리기 줄임). 멈출 때는 물결이 접히는 동안(260ms) 움직임을 유지해 번쩍임 없음.
  배터리 절약(`html.saving`, `glass.js watchPower`) · `prefers-reduced-motion` 이면 물결 움직임 없음. `onPlayState` → `setPlayGlyph(playing)`.
- 시험: `test/play_glyph_test.py`(모양 · 중간 단계 · 빠른 연타 · 절약 모드 · 로고 바꿈), `test/electron_theme_test.js`(창 아이콘 · 바탕색).

### 1.2.0 — 한국 노래 가사 · 자동 싱크
- `lyrics.js scanByArtist`: 제목으로 못 찾고 곡 길이를 알 때, 가수(괄호 안 다른 표기 · `aliases.js` · 제목 속 feat 가수)로 검색 →
  길이 2초 안 + (가사 속에 제목의 한글 낱말이 절반 이상 — 흔한 낱말 `COMMON` 제외 — 또는 제목 소리가 같음 `soundAlike`) + 후보 곡이 하나일 때만.
  많은 곡을 낸 가수는 이름 검색 20개 안에 없을 수 있어 제목 낱말을 영어로 바꾼 '가수 + 낱말'(`KO_EN`, 봄 → spring)로도 찾음.
  실제 LRCLIB 로 확인: 벚꽃 엔딩 · 봄이 좋냐?? · 바운스 · 아쿠아맨 · 내가 바보라서 그래 feat KIXO 찾음, 내 사람(SG워너비 · LRCLIB 에 없음)은 엉뚱한 곡 안 고름.
  시험 `test/lyrics_korean_test.py`.
- 파일 이름(`fromFileName`): '가수 - 제목', 띄어쓰지 않은 '아이유-밤편지', [MV] · (Official MV) · [가사 Lyrics] 꼬리, 맥의 풀어 쓴 한글(NFC).
- 자동 싱크 `web/js/autosync.js`: LRCLIB 에 싱크 가사가 없는 한국 노래가 많음(퇴사할게여 · 내가 바보라서 그래 모두 일반 가사뿐) → 가사 화면이
  보일 때만 음악 파일을 한 번 8000Hz 로 풀어(OfflineAudioContext, 60MB · 15분 넘으면 글자 수로만 어림) 가운데 · 목소리 대역 에너지로
  '노래하는 구간' 곡선을 만들고, 줄마다 음절 수 × 빠르기로 길이를 잡아 DP 로 정렬(빠르기 여러 개 시도, 빈 줄 = 쉬는 구간이 길어도 됨).
  결과 · 곡선(Int8, 5분에 약 1.5KB) · 사용자가 맞춘 줄을 IndexedDB `ullim-sync` 에 저장 (곡 키 + 가사 해시 + 길이).
  화면(`app.js runAutoSync` · `anchorLine`): 자동 맞춤 가사는 **줄을 누르면 '지금 이 줄'**(0.3초 앞당김)로 맞추고, 저장해 둔 곡선으로
  나머지를 다시 정렬(`saveAnchors`). 길게 누르기 · 오른쪽 클릭 = 이 줄부터 듣기 · 맞춘 시간 지우기. 확신도 0.6 미만이면 '자동 맞춤(대략)',
  0.25 미만이면 강조를 약하게. 설정 → 가사 → '싱크 없는 가사 자동으로 맞추기'.
  정확도(JamendoLyrics 79곡 · 3,383줄, `test/autosync_bench.mjs`): 음악 분석만으로 줄 시작 1초 안 25.7%(가운데값 오차 4.8초),
  노래하는 시간 중 ±1줄 안 57.8% / 글자 수로만 7.2% / **6줄마다 한 번 눌러 맞추면 1초 안 72%, 가운데값 0.22초**. 확신도 0.6 이상인 곡은 ±1줄 87.5%.
  약한 곳: 가운데에 놓인 악기 솔로 · 전주(목소리로 착각), 긴 '우우 · 라라' 애드리브, 랩 ↔ 느린 후렴처럼 빠르기가 크게 바뀌는 곡.
  분석 시간: 이 VM 에서 곡당 약 0.1초(+ 파일 풀기), 휴대폰은 3~5배.

### 1.0.2 — 가사를 못 찾던 문제 (실제 LRCLIB 로 확인)
- LRCLIB 이 요청의 30~50%를 `503 ServerOverloaded`(Retry-After: 1)로 돌려보냄(2026-11 기준, 더 엄격한 요청 한도 도입). 1.0.1 은 이를
  '인터넷 끊김'으로 보여 주고, 일부 검색만 막혀도 '없음'을 3일 기억했음.
  → `lyrics.js request()`: 429/5xx/시간 초과는 Retry-After(+30% 흔들기) 만큼 기다려 최대 4번. 끝까지 못 물었으면 LookupError('busy'|'offline')
  → '없음'으로 기억하지 않음, 화면에서 '서버 붐빔' / '인터넷 끊김' 구분 + 30초 뒤(또는 연결되면) 자동 재시도. '없음'은 끝까지 찾았을 때만 하루 기억(v:2).
- 이름 맞추기: LRCLIB 은 'IU (아이유)', 'Through the Night (밤편지)' 처럼 괄호 안에 다른 언어 이름을 둠 → `names()` 가 괄호 안 · 밖을 따로 비교,
  여러 가수 나누기, `web/js/aliases.js` 한글 ↔ 영어 가수 이름(아이유 ↔ IU 등)으로 검색 · 비교.
- 받아들이기 규칙(`rate()`): 제목이 같아야 함(일부만 같으면 가수 같고 길이 3초 안). 가수가 다르면 길이 2초 안(한글↔영어 표기면 4초).
  제목 · 가수 같은데 길이가 15초 넘게 다르면 시간 맞춤 없이 가사만. 실제 서버로 13+12곡 시험: 진짜 곡 모두 맞는 싱크 가사, 틀린 짝 0.
- User-Agent 를 LRCLIB 규칙대로 `Ullim v<버전> (https://github.com/omokdie/ullim)`. 더 높은 한도가 필요하면 LRCLIB 개발자 포털에서
  앱 등록(Lrclib-App-Id, 공개 값이라 앱에 넣어도 됨) → 요청 헤더에 추가하면 됨.

## 4. 남은 일 · 아이디어
0. (1.3.0) 실제 안드로이드(14+, USB DAC)에서 고음질 출력 · 코덱 엔진 확인. 비트 퍼펙트는 WebView 출력 형식(48kHz 실수)이 DAC 형식과 달라 쓰지 않음 —
   원하면 원음 재생만 네이티브(AudioTrack)로 따로 보내는 큰 작업이 필요.
1. 같은 곡이 태그 표기만 다른 경우(아이유 / IU) 공용 목록 열쇠가 달라 따로 집계됨 → 별칭 표 또는 LRCLIB 번호 기준 묶기.
2. 공용 목록이 커지면(수만 곡) 첫 글자별로 나눠 받기.
3. Windows 코드 서명 인증서(없으면 SmartScreen 경고). 자동 업데이트는 1.1.0 에서 완료(앱이 직접 받은 파일에는 '인터넷에서 받음' 표시가 붙지 않아 보통 경고 없이 설치됨 — 실제 Windows 에서 첫 업데이트 때 확인).
4. ~~GitHub Actions 로 exe · apk 자동 빌드~~ → 1.3.2 에서 함 (서명은 키가 있는 곳에서).
5. 오디오 포커스: 다른 앱이 소리를 내면 WebView 가 재생을 멈춤(일반 음악 앱과 같음). 안정성 줄의 '바깥 멈춤'이 잦다는 사용자가 있으면
   '다른 앱 소리에도 계속 재생'(멈추면 곧 다시 재생 — 대신 상대 앱이 멈춤) 선택지를 검토.
