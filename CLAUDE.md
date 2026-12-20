# CLAUDE.md

크롬 확장 **ReAnime-자막연동기**(구 이름 씨몽키). ReAnime(`reanime.cz`) 재생 페이지의 Flixcloud 플레이어 위에 한국어 자막을 덧씌운다. 자막은 아카라이브 gamedata 채널, 블로그·드라이브 출처, 사용자 파일, Chrome 내장 번역에서 가져온다. Windows PC Chrome 127+ 대상, Manifest V3.

## 빌드·실행·테스트

- 빌드 단계, 번들러, `package.json`, 테스트 코드가 **없다**. 소스 파일이 그대로 확장 폴더다.
- 실행: `chrome://extensions` → 개발자 모드 → "압축해제된 확장 프로그램 로드"로 이 폴더 선택. 고친 뒤에는 확장 카드의 새로고침(↻)과 ReAnime 탭 F5.
- 검증은 실제 브라우저에서만 가능하다. 순수 함수(`lib/arca.mjs`, `lib/subtitles.mjs`, `lib/state.mjs` 등)는 `node --input-type=module`로 import해서 확인할 수 있다(`chrome` 전역을 쓰지 않는 함수만).

## 버전 올리기·배포

버전은 **세 곳을 같은 값으로** 올린다.
1. `manifest.json`의 `version`, `version_name`
2. `lib/update.mjs`의 `buildVersion`
3. `popup.html`의 버전 표시 (README 첫 줄·설치 안내의 버전도 함께)

main에 `manifest.json`이 바뀐 커밋이 푸시되면 `.github/workflows/release.yml`이 `manifest.json`과 `buildVersion`이 같은지 검사하고, 폴더 전체(`.git`, `.github`, `dist`, `CLAUDE.md` 제외)를 `ReAnime-자막연동기/` 폴더에 담아 `ReAnime-Subtitle-Linker-<버전>.zip`으로 묶어(GitHub이 첨부 이름의 한글을 지우므로 ZIP 이름은 영문) `v<버전>` 릴리스를 만든다. 확장은 시작할 때와 6시간마다 GitHub 최신 릴리스를 확인해 아이콘에 NEW 배지를 띄운다(`lib/update-check.mjs`).

## 구조

| 파일 | 역할 |
|---|---|
| `background.js` | 서비스 워커(module). 탭별 상태(`states` Map), 검색·선택·저장, 메시지 라우팅, 업데이트 알람 |
| `site.js` | `reanime.cz` 콘텐츠 스크립트. URL(`/watch/<slug>?ep=N`)을 500ms마다 확인해 `EPISODE`/`LEAVE` 전송, 우하단 상태 상자 |
| `player.js` | `flixcloud.cc/e/*` 모든 프레임, `document_start`. 자막 오버레이 렌더링, 자막 PiP 버튼, `PLAYER_READY` 전송 |
| `popup.html/js/css` | 확장 팝업(자막 설정): 후보 선택, 파일 열기, 싱크·위치·모양, 번역, 업데이트 안내 |
| `uploader.html/js/css` | 아카라이브 반자동 업로드 도우미(팝업 맨 아래 링크로 연다) |
| `lib/search.mjs` | 검색 본체: `identifyEpisode`, `loadCatalog`(anissia), `searchSubtitles`, `searchDirectSource`, `downloadSubtitle`, `allowedUrl` |
| `lib/arca.mjs` | 아카라이브 자막 글 형식·검색·본문 추출(`findArcaSubtitles`, `extractArcaSubtitle`) |
| `lib/arca-tab.mjs` | Cloudflare에 막히면 비활성 탭으로 arca.live를 열어 HTML을 읽음 |
| `lib/arca-upload.mjs` | 업로더 도우미 로직, `fillArcaForm`(아카라이브 글쓰기 탭 MAIN world에서 실행) |
| `lib/subtitles.mjs` | 인코딩 판별(`decodeSubtitle`), SMI/SRT/VTT/ASS 파싱, `activeCues` |
| `lib/state.mjs` | 순수 상태 전이(`initialState`, `beginSearch`, `acceptResult`, `replaceSubtitle`) |
| `lib/render.mjs`, `lib/pip.mjs` | 자막 그리기, Document PiP 컨트롤러 |
| `lib/player-bridge.mjs` | `controlNativeSubtitles`: 플레이어(artplayer) 내장 자막 트랙 조회·켜기·끄기, 메뉴 안의 위치 목록(`list`, 끄기 항목 포함 1부터) (MAIN world 주입) |
| `lib/translation.mjs` | 원본(ja/en) 트랙 읽기, Chrome 내장 Translator로 번역 |
| `lib/discovery.mjs`, `lib/google.mjs`, `lib/naver.mjs`, `lib/ohli.mjs` | 한국어 제목 찾기(Wikidata), 구글 검색 결과, 네이버 블로그, ohli 출처 |
| `lib/zip.mjs`, `lib/sevenzip.mjs`, `vendor/7zip/` | ZIP/7z/RAR 압축 해제(7-Zip wasm, LGPL), 파일명에서 화 번호 읽기 |
| `lib/extract.mjs` | 팝업 추출 탭: 지금 보는 탭(모든 사이트)의 자막 트랙 찾기(Artplayer·JW Player·<track>·텍스트 트랙·내려받은 파일·페이지 코드의 자막 주소·HLS m3u8 자막), 진단 정보(`diagnoseFrame`), 한국어→일본어→영어 순 정렬, 파일 받기·SRT 변환 |
| `lib/batch.mjs` | 팝업에서 연 파일을 화에 배정. 파일 하나는 파일명 번호와 관계없이 현재 화에만, 여러 파일·묶음 압축·폴더(`folder`, 하위 폴더 포함)는 파일명 번호의 화에 나눔. 폴더는 못 읽는 파일을 건너뛰고(`notes`), 같은 화는 최신 버전을 고르며, 여러 하위 폴더에 같은 화가 있으면 멈춤 |
| `lib/update.mjs`, `lib/update-check.mjs` | 실행 중 코드 버전(`buildVersion`), GitHub 릴리스 확인 |

`player.js`가 동적 import하는 `lib/render.mjs`, `lib/subtitles.mjs`, `lib/translation.mjs`, `lib/pip.mjs`는 `web_accessible_resources`에 들어 있어야 한다. 새 모듈을 player 쪽에서 import하면 manifest에도 추가한다. 외부 주소를 새로 읽으려면 `host_permissions`와 `lib/search.mjs`의 `allowedUrl` 허용 목록을 **둘 다** 고친다.

## 자막 검색 순서 (`searchSubtitles`)

1. **아카라이브 자막 채널(gamedata → datark) 자막 카테고리를 가장 먼저** 확인. 찾으면 바로 반환
2. anissia 자막 목록(카탈로그, 24시간 캐시)에 등록된 제작자 블로그
   - anissia는 제작자마다 **최신 화 글 주소 하나**만 남긴다(`anime/caption/animeNo/<번호>`, 최근 자막 페이지와 같은 데이터, 화별 기록 없음). 그 글을 기점으로 찾는다.
   - 요청 화 = 최신 화: 그 글을 직접 열어 파일 하나로 확정되면 바로 쓴다.
   - 지난 화: 그 글 첨부에서 해당 화 번호 파일을 고른다(한 글에 전 화를 모으는 제작자). 파일 번호가 최신 화보다 크면 통산 번호로 보고 차이만큼 옮긴 파일을 확인 후보로 낸다. 없으면 그 글 제목에서 화 번호를 뗀 작품 표기(`creatorTitle`)를 블로그 검색어·비교 이름에 더한다. 라틴 문자만인 표기(예: `NANA`)는 일반 별칭 비교(`titleQueries`, 한글 별칭만 씀)에서 빠지므로 `latinName`으로 그 제작자의 티스토리·네이버 블로그에서만 한 번 더 찾고, 후보 작품명·시즌은 anissia 기준으로 돌린다.
   - 공개 Google Drive 폴더(`driveFolderId`): `https://drive.google.com/embeddedfolderview?id=<폴더>`(로그인 없이 HTML 목록)에서 파일을 모은다(`driveFolderFiles`, 하위 폴더 한 단계·폴더 6개까지, 극장판·특별편 폴더 제외). 화 번호가 맞는 파일이 하나이고 번호가 최신 화를 넘지 않으면 자동 적용한다. 직접 입력한 폴더 링크도 같은 방식(확인 후보).
   - 티스토리 글에 카카오 첨부가 없으면 본문의 Google Drive 단일 파일 링크를 후보로 쓴다(felia 등, `tistoryCandidates`).
   - 등록 글 안의 Google Drive 링크도 본다(`driveLabel`: 링크 글자 "4화"·"09"는 화 번호, "1 ~ 52화"는 범위). 등록 글에 걸린 같은 블로그 다른 글 링크(같은 카테고리 목록 등) 중 요청 화 글이 있으면 먼저 연다.
   - 등록 글 제목의 화수가 anissia 최신 화와 같으면(제작자가 같은 번호 체계를 씀) 그 제목의 작품 표기를 믿는다(`trusted`). 그 제작자의 후보가 하나이고 글 제목이 그 표기·요청 화와 정확히 맞으면 확인 후보를 자동 적용으로 올린다. 화수가 다르면(예: 등록 글 25화, anissia 13화 = 통산 번호) 올리지 않는다.
   - 검색 뒤 제작자별 정리(`pickEpisodeFiles`): 다른 화가 적힌 압축 파일과, 같은 화 파일이 있을 때의 "[이전 화 포함]" 압축은 뺀다. 파일 이름(또는 Drive 링크 글자)에 요청 화가 적힌 파일이 남으면 최신 버전 하나를 자동 적용한다(`versionScore`: v2·ver.3 → 수정본·fix·final → 글에서 나중에 나온 파일). 글 제목이 작품명·믿는 제작자 표기와 정확히 맞거나(`postTitleFits`, "(01~07화)" 같은 범위 제목 포함) anissia 등록 글·폴더 자체일 때만 올린다. 통산 번호·시즌이 다른 글은 남긴다.
   - 해당 화가 적힌 파일이 없고 묶음 파일만 있으면 그중 하나(요청 화를 포함하는 가장 좁은 범위 → 최신 버전)를 자동 적용한다(`bundle:true`, `requireEpisode:true`). 받을 때 압축 안에서 해당 화 번호가 적힌 파일 하나만 고르고, 없거나 여럿이면 실패해 다음 후보로 넘어간다. 묶음 후보는 다른 자동 적용 후보 뒤로 정렬한다.
   - 다운로드 크기: 압축 파일 32MB(`ARCHIVE_LIMIT`, `extractSubtitle` 입력도 32MB), 압축이 아닌 자막과 풀어낸 자막은 4MB(`plainSize`).
   - 묶음 파일(범위 Drive 링크, 화 번호 없는 시리즈 글의 압축 파일)은 그 제작자에게서 다른 후보를 못 찾았을 때만 확인 후보로 낸다(`fallbacks`).
   - 제목의 "9, 10화" 나열은 그 화가 들어 있으면 확인 후보(`matchPost`). Drive 폴더 파일명에 `Ep. 01`·`S01E01`처럼 화가 명시돼 있으면 제목 속 Special 같은 단어로 특별편 처리하지 않는다.
   - 폰트 첨부(`fontFile`)는 후보에서 뺀다. Jamaker WinPNG(PNG 픽셀에 파일을 담는 형식, `hasWinPng`)는 디코더 라이선스가 없어 직접 풀지 않고 `source.viewerUrl`로 제작자 쪽 뷰어(`harnenim.github.io/Jamaker/WinPNG/Viewer.html?url=<글>`) 링크만 안내한다. `erulabo.com`(직접 만든 블로그)은 파일이 Cloudflare Turnstile 사람 확인 뒤에 있어 자동으로 받지 않고, 원문에서 받으라는 안내만 낸다(우회 금지).
3. 구글 웹 검색(넓은 검색 포함)

`exact` 후보를 차례로 받아 자동 적용한다. 다 실패하면 웹 검색을 한 번 더 돈다. 플레이어에 한국어 내장 트랙이 있으면 `applyNativeKorean`이 그것을 쓰고 자동 검색 결과는 적용하지 않는다. 사용자가 직접 고른 것(`manual`, `local:`, 번역)은 자동 선택이 덮어쓰지 않는다.

## 아카라이브 자막 글 형식 (`lib/arca.mjs`)

- 제목: `<작품명> Episode N`. 80자(`TITLE_LIMIT`)를 넘으면 작품명을 줄이고 `…`를 붙인다. 제목은 검색 후보를 좁힐 때만 쓴다.
- 본문 첫 줄: `#ReAnime-자막연동기 <작품명 전체> | Episode N`. **실제 판정 기준**이다(작품명은 NFKC 후 글자·숫자만 비교).
- 본문 끝 줄: `#ReAnime-자막연동기 끝`. 없으면 글이 잘린 것으로 보고 버린다.
- 새 글은 `MARK`/`END_MARK`로 쓴다. 이름 변경 전 표시 `#씨몽키`(`LEGACY_MARKS`)로 올라간 글도 **계속 읽어야 한다**. `parseHeader`가 반환하는 `mark`와 같은 표시의 끝 줄(`<mark> 끝`)을 찾는다. 읽기 호환을 지우지 않는다.
- 채널: `ARCA_BOARDS`(`gamedata`, 이전 예정인 `datark`)를 앞에서부터 검색하고, 찾으면 멈춘다. 목록에서는 두 채널의 글 주소를 모두 받으므로 gamedata가 datark로 넘겨져도 동작한다. 없는 채널(HTTP 404)은 숨은 탭으로 다시 열지 않고 안내하지도 않는다. 채널을 바꾸거나 더할 때는 `ARCA_BOARDS`만 고친다.
- 검색: `https://arca.live/b/<채널>?category=subtitle&target=<title|title_content>&keyword=…`. 키워드는 라틴 제목이면 앞 3단어, 그 밖이면 앞 10글자. 먼저 **제목 검색**(`target=title`)으로 `<키워드> Episode N`을 찾는다(아카라이브 제목 검색은 모든 단어를 포함한 글만 돌려줘서 그 화 글만 나온다). 못 찾으면 `title_content`로 키워드만 넓게 찾는다. 본문 검색으로는 `#ReAnime-자막연동기` 표시를 찾을 수 없다. 페이지마다 제목의 화 번호가 같은 글을 열어 본문 첫 줄로 확인하고, 다른 시즌·작품이면 다음 페이지를 계속 본다(80자로 잘린 제목은 시즌끼리 똑같아 보인다). 공지는 건너뛰고, 화 번호를 못 읽은 글은 마지막에 연다. 최대 5페이지, 글 8개까지 연다.
- 본문은 HTML을 줄로 되돌린 뒤(`htmlToLines`) 빈 줄이 사라진 SRT/VTT 블록을 `repairBlocks`로 복구한다.

## 업로드 도우미 (`uploader.*`)

화 순서대로 아카라이브 글쓰기 탭을 열어 카테고리(기본 `자막`)·제목·본문을 채운다. **등록 버튼은 사용자가 직접 누른다**(자동 등록 금지). 글 주소(`/b/<채널>/<번호>`)로 이동하면 등록으로 보고 다음 화로 넘어간다. 채우기 전에 자막 채널(gamedata·datark)에서 같은 작품·같은 화 글(본문 첫 줄 기준, `findArcaSubtitles`)을 찾고, 있으면 기존 글을 새 탭에 열고 경고와 함께 멈춘다. 표의 "그래도 올리기"를 누른 화만 이 확인을 건너뛴다. 올린 기록은 `chrome.storage.local`의 `arcaUpload`에 작품별(`titleKey`)로 저장한다. 본문은 Froala 인스턴스 → 붙여넣기 이벤트 → `innerHTML` 순으로 시도하고, `<`·`>`는 이스케이프해 SMI 태그를 글자로 남긴다.

## 저장소 키 (`chrome.storage`)

- local `record:<slug>:<ep>|<자막 id>`: 큐, 싱크(offset), 모양, `parserVersion`
- local `choice:<slug>:<ep>`: 그 화에서 고른 자막
- local `appearancePrefs`: 마지막으로 고른 자막 모양(크기·배경·외곽선·그림자·위치). 모든 화에 이어서 쓰고 화별 저장값보다 우선한다. 싱크(offset)는 화별로 둔다.
- local `extractSrt`: 추출 탭의 "SRT로 바꿔서 받기" 선택값
- local `catalog`, `updateInfo`, `arcaUpload`, `arcaUploadSettings`, `engineReloadAttempt`, `pendingEngineUpdate`
- session `tab:<tabId>`: 큐를 뺀 탭 상태

자막 파서 결과가 바뀌면 `background.js`의 `parserVersion`을 올린다. 그러면 저장된 기록을 다시 받는다(`local:`·`native` 기록 제외).

## 코드 규칙

- 코드는 공백을 최소화한 압축된 한 줄 스타일이다. 기존 스타일을 따르고 재포맷하지 않는다.
- 주석, 사용자에게 보이는 문구, 오류 메시지는 한국어로 쓴다.
- `chrome.scripting.executeScript`로 주입하는 함수(`fillArcaForm`, `readArcaDocument`, `controlNativeSubtitles`, `readGoogleResults`)는 직렬화되어 실행되므로 **바깥 변수나 import를 쓰면 안 된다**.
- `publish`는 탭의 현재 화와 다른 화의 상태를 버린다. 화 자체를 바꿀 때만(`episodeChanged`, `syncTab`) `navigate=true`로 부른다. `getState`를 기다린 뒤 `states.set`을 직접 할 때는 `states.get`으로 다시 읽는다(이전 화 자막이 다음 화로 새는 것 방지).
- 사이트는 화를 넘길 때 **주소를 먼저 바꾸고 플레이어 iframe은 나중에** 바꾼다. 그래서 `player.js`는 문서가 만들어질 때의 화(`PLAYER_BIND`, `boundKey`)를 기억하고, 다른 화에서는 연결하거나 자막을 그리지 않는다. 내장 자막 기록은 이 확인을 거친 것(`selection.bound`)만 다시 쓴다.
- 비동기 작업은 `requestId`/토큰으로 낡은 결과를 버린다. `await` 뒤에는 상태가 바뀌었는지 다시 확인하는 기존 패턴을 지킨다.
- 자막 추출은 자막 파일을 **그 프레임 안에서**(`fetchSubtitleBytes`, ISOLATED world) 받는다. Flixcloud 자막 서버는 Referer/Origin이 플레이어 사이트가 아니면 404를 돌려준다. ReAnime·Flixcloud 밖에서는 `optional_host_permissions`의 `<all_urls>`를 처음 쓸 때 요청한다.
- 메시지 종류를 추가하면 `background.js` `handle()`의 발신자별 `allowed` 목록에도 넣는다.
