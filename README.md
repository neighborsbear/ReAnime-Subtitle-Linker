# ReAnime-자막연동기 · Windows Chrome 0.2.64

## 설치

1. [최신 릴리스](https://github.com/neighborsbear/ReAnime-Subtitle-Linker/releases/latest)에서 `ReAnime-Subtitle-Linker-<버전>.zip`을 받습니다.
2. ZIP을 완전히 풀고 manifest.json이 들어 있는 `ReAnime-자막연동기` 폴더를 계속 사용할 위치에 보관합니다.
3. Chrome에서 chrome://extensions를 엽니다.
4. 개발자 모드를 켜고 **압축해제된 확장 프로그램을 로드합니다**를 누릅니다.
5. manifest.json이 들어 있는 `ReAnime-자막연동기` 폴더를 선택합니다.
6. 확장 목록의 ReAnime-자막연동기를 확인하고 ReAnime 재생 페이지를 F5로 새로고침합니다.
7. 자막 설정 상단에서 ReAnime-자막연동기 / v0.2.64을 확인합니다.

설치 후 이 폴더를 옮기거나 삭제하지 마세요. ZIP 자체를 확장 설치 화면에서 선택하는 방식은 아닙니다.

## 업데이트

- 확장이 시작할 때와 6시간마다 GitHub 릴리스를 확인합니다. 새 버전이 있으면 아이콘에 **NEW** 배지가 붙고, 팝업 위쪽에 다운로드 안내가 나옵니다. 팝업 맨 아래 **업데이트 확인**으로 바로 확인할 수도 있습니다.
- 업데이트 방법: 새 ZIP을 풀어 **기존 확장 폴더의 파일을 덮어쓰고**, chrome://extensions에서 확장 카드의 새로고침(↻)을 누릅니다. 같은 폴더를 쓰면 설정과 저장 자막이 유지됩니다.
- 압축해제 방식으로 설치한 확장은 Chrome이 파일을 직접 바꿔 주지 못하므로, 덮어쓰기는 직접 해야 합니다.

### 새 버전 배포 (개발자용)

1. `manifest.json`의 `version`·`version_name`, `lib/update.mjs`의 `buildVersion`, `popup.html`의 버전 표시를 같은 값으로 올립니다.
2. main 브랜치에 푸시하면 GitHub Actions(`.github/workflows/release.yml`)가 ZIP을 만들어 `v<버전>` 릴리스를 게시합니다.
3. 사용자 확장은 다음 확인 때 새 릴리스를 알립니다.

## 참고

PC Chrome 127 이상을 대상으로 합니다.
PC 자막 PiP는 베타이며 확장이 추가한 자막 PIP · 베타 버튼을 사용합니다. 플레이어의 기본 PiP 버튼과 구분합니다.
Chrome 내장 자동번역은 API와 언어팩을 지원하는 환경에서만 사용할 수 있습니다. 번역 중 팝업을 열어 둡니다.
Windows Edge는 edge://extensions → 개발자 모드 → 압축 풀린 확장 로드 경로를 참고할 수 있으나 이 프로젝트의 Edge 실제 재생·번역은 미검증입니다.
Chrome 설치 참고: https://developer.chrome.com/docs/extensions/get-started/tutorial/hello-world

아카라이브 업로드 도우미(0.2.51): 팝업 맨 아래 링크로 엽니다. 자막 폴더를 고르면 화 순서대로 글쓰기 칸(카테고리·제목·본문)을 채우고, 등록 버튼은 직접 누릅니다. 등록되면 다음 화로 넘어갑니다.
아카라이브 자막 글(0.2.52): 제목은 80자 안에서 작품명을 줄이고 " Episode N"을 붙입니다. 본문 첫 줄 "#ReAnime-자막연동기 <작품명 전체> | Episode N"과 끝 줄 "#ReAnime-자막연동기 끝"을 기준으로 자막을 찾아 적용합니다. 이름 변경 전에 올라간 "#씨몽키 …" / "#씨몽키 끝" 글도 계속 읽습니다. 자막 검색 시 아카라이브 gamedata 자막 카테고리를 가장 먼저 확인합니다. 채널이 datark(https://arca.live/b/datark)로 옮겨져도 두 곳을 모두 찾습니다.
자막 추출(0.2.56): 팝업의 **추출** 탭에서 지금 보고 있는 영상의 자막을 찾아 파일로 받습니다. ReAnime가 아닌 사이트에서도 쓸 수 있으며, 처음 쓸 때 사이트 접근 권한을 묻습니다. 한국어 → 일본어 → 영어 순으로 추천하고, AI 번역용으로 SRT로 바꿔 받을 수 있습니다.
업로드 중복 확인(0.2.57): 업로드 도우미가 화를 채우기 전에 같은 작품·같은 화 자막 글이 이미 있는지 확인합니다. 있으면 기존 글을 새 탭에 열고 경고와 함께 멈추며, 표의 **그래도 올리기**를 누른 화만 그대로 올립니다.
