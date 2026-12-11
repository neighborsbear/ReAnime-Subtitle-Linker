# 7z 압축 해제 엔진

이 폴더는 7z-wasm 1.2.0 (7-Zip 24.09) 라이브러리입니다.
원본 프로젝트: https://github.com/use-strict/7z-wasm
원본 커밋: 521d2cf93f5964f4e77b01049e19f1b29305c454
7-Zip 소스: https://github.com/ip7z/7zip/releases/tag/24.09

라이선스: GNU LGPL 2.1 이상 및 unRAR 제한. License.txt, LGPL-2.1.txt,
unRarLicense.txt를 함께 배포합니다. 라이브러리 수정 및 해당 수정의
디버깅을 위한 역공학을 제한하지 않습니다.

7zz.mjs는 원본 7zz.es6.js를 이름만 변경한 파일입니다. 7zz.wasm도
원본 그대로입니다. 다른 서버에서 코드를 내려받거나 실행하지 않습니다.
source-code.zip에는 7-Zip 전체 소스 압축본, Emscripten 패치,
빌드 스크립트와 JavaScript 원본을 포함했습니다. 빌드 설정은 원본을
보존했으며 7-zip.org의 이전 소스 URL 대신 동봉된 7z2409-src.7z를
사용할 수 있습니다. Emscripten 및 빌드 도구는 별도 설치가 필요합니다.
이 파일들의 저작자 표시는 상위 오픈소스의 정보입니다.

SHA-256:
- 7zz.mjs: f2010cb8d734cac7290a2b27278b30f2bbcd0d354f900173b4cad6b7d46a767a
- 7zz.wasm: e16c6997e2eaa89575c0dd1f305074be629c3f4d87246244d37fd19debc8a285
- source-code.zip: 228a9bde6a205954abdc6c73b25d12033c99c796ebd87c1bcafd22613867a2d1
