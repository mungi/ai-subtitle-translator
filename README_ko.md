# AST - AI Subtitle Translator

[English](README.md) · [한국어](README_ko.md) · [日本語](README_ja.md)

Udemy, YouTube, TED, NVIDIA Academy, Vimeo, Coursera, LinkedIn Learning, O'Reilly, NVIDIA On-Demand, DeepLearning.AI, edX의 자막을 번역하여 영상 위에 표시하는 Chrome Manifest V3 확장 프로그램입니다. Google Translate를 바로 사용하거나, 원하는 LLM 제공업체를 연결해 문맥을 반영한 번역을 이용할 수 있습니다.

소개 웹사이트: <https://mungi.github.io/ai-subtitle-translator/>

Chrome 102 이상이 필요합니다.

## 주요 기능

- Udemy, YouTube, TED, NVIDIA Academy, Vimeo, Coursera, LinkedIn Learning, O'Reilly, NVIDIA On-Demand, DeepLearning.AI, edX의 자막을 수집하여 원문 또는 번역 자막으로 표시합니다.
- Vimeo 라이브 이벤트(`vimeo.com/event`, 다른 사이트에 임베드된 경우 포함)는 방송 중 늘어나는 자막을 몇 초마다 다시 받아 이어서 번역합니다. 재생 위치부터 앞쪽으로 번역하고, 지난 구간으로 이동하면 그 구간을 번역합니다.
- Vimeo 플레이어를 쓰는 사이트(컨퍼런스 페이지 등 다른 사이트에 임베드된 경우)는 녹화 영상과 라이브 모두 자동으로 동작합니다. 범용 플레이어 목록에 사이트를 추가할 필요가 없습니다. 이 동작은 Vimeo 사이트와 함께 설정 화면 "지원 사이트"의 Vimeo 항목(또는 그 페이지에서 연 툴바 팝업의 Vimeo 스위치)로 켜고 끕니다. 장식용 배경 영상(`background=1`)과 아주 작은 플레이어는 제외합니다.
- 범용 동영상 플레이어 (테크니컬 프리뷰): 지원 사이트 외 웹사이트의 HTML5 동영상에서도 자막(`<track>` 파일, 플레이어 자막 트랙, HLS 자막)을 찾아 번역합니다. 기본으로 켜져 있지만, 동영상 페이지에서 툴바 팝업의 "추가"로 범용 플레이어 지원 목록에 넣은 사이트에서만 동작합니다. 목록에 있는 사이트는 같은 자리에서 "삭제"할 수 있습니다.
- AST 메뉴에서 영상이 제공하는 원문 자막 언어와 번역 스타일을 바로 선택할 수 있습니다.
- YouTube에서는 실제 플레이어의 자막 응답을 우선 활용하고, 발화 진행에 따라 원문 글자색이 어두운 회색에서 설정한 색으로 바뀝니다. 단어 시간이 없으면 자막 시간으로 진행을 추정하며, 번역문은 문장 단위로 표시합니다. 광고 중에는 AST 자막을 숨깁니다.
- Google Translate, DeepL, OpenAI, Anthropic, Google AI, OpenRouter, NVIDIA NIM, Custom LLM을 지원합니다.
- LLM 번역 시 자막 전체 문맥과 재생 위치를 고려하며, 긴 영상은 나누어 처리합니다.
- Natural, Lecture, Technical, 사용자 정의 번역 스타일을 제공합니다.
- YouTube에 목표 언어 자막이 있으면 원문 자막과 관계없이 그 자막을 번역 대신 보여 줍니다. 사람이 올린 자막, 자동 생성 자막, YouTube 자동 번역 순으로 사용합니다. 플레이어 메뉴의 번역 스타일 또는 설정에서 "YouTube 제공 자막 우선"을 끄면 선택한 스타일로 번역합니다.
- 짧게 끊기는 자동 생성 자막과 문장 중간에서 나뉜 자막을 구문 단위로 다시 묶어 보여 줍니다. 자동 생성 자막은 단어별 원래 시간을 유지해 단어 진행 표시가 말하는 속도를 따라갑니다. 구문 단위 재구성, YouTube 사람 업로드 자막 제외, 단어 진행 표시(YouTube 한정)는 설정에서 켜고 끌 수 있습니다.
- 자막 위치, 크기, 글꼴, 색상, 그림자, 외곽선, 배경을 조정할 수 있습니다.
- 번역 결과를 캐시하고, LLM의 쿼터가 초과되면 Google Translate로 대체 번역합니다.
- 제공업체 연결 테스트, 모델 목록 조회, 설정 백업 및 복원을 제공합니다.

## 설치 방법

1. Chrome에서 `chrome://extensions`를 엽니다.
2. 오른쪽 위의 **개발자 모드**를 켭니다.
3. **압축해제된 확장 프로그램을 로드합니다**를 선택합니다.
4. 이 저장소의 `extension/` 폴더를 선택합니다.
5. 확장 프로그램 옵션에서 번역 제공업체와 대상 언어를 설정합니다.

YouTube 자막 수집기를 적용하려면 확장 프로그램을 다시 로드한 뒤 열려 있던 YouTube 페이지도 새로고침하세요. `scripting` 권한은 YouTube 페이지 시작 시 플레이어의 자막 응답을 수집하는 용도로 사용합니다.

## 빠르게 시작하기

1. 옵션 화면을 열면 `간단 설정`이 기본으로 표시됩니다.
2. API 키를 입력하지 않아도 Google Translate로 자막을 바로 번역할 수 있습니다.
3. Google Gemini를 사용하려면 [Google AI Studio API Keys](https://aistudio.google.com/api-keys)에서 키를 만든 뒤 `Google AI API 키`에 붙여 넣고 `API 키 확인`을 누릅니다. 확인에 성공하면 Gemini 3.1 Flash Lite가 자동 설정됩니다.
4. 다른 번역 제공업체, 자막 모양, 백업·복원은 `고급 설정`에서 조정합니다.

## 사용 방법

1. 자막이 있는 Udemy 강의, YouTube 영상, TED 영상, NVIDIA Academy 강의, Vimeo 영상, Coursera 강의, LinkedIn Learning 강의, O'Reilly 영상, NVIDIA On-Demand 세션, DeepLearning.AI 강의 또는 edX 강의 영상을 엽니다.
2. 영상 도구 모음의 AST 아이콘을 눌러 메뉴를 엽니다.
3. 메뉴에서 원문 자막 언어, 번역 제공업체, 번역 스타일을 선택하거나 설정 화면을 엽니다.
4. `자막 표시` 하위 메뉴에서 `이중 자막`, `원문 자막`, `번역 자막`을 선택합니다. 기본값은 `번역 자막`이며, `원문 자막`은 선택한 원본 언어로, `이중 자막`은 원문을 위에, 번역을 아래에 표시합니다. 번역 대기 또는 실패 시에는 원문을 유지합니다. 표시 모드는 사이트 간 공유되고 다음 사용에도 유지됩니다.

페르시아어, 아랍어, 히브리어 자막은 오른쪽에서 왼쪽으로 표시합니다. 이중 자막은 원문과 번역의 글 방향을 각각 처리하며 영상 위에서는 가운데 정렬을 유지합니다. Udemy 대본의 번역은 해당 언어의 시작 방향에 맞춰 정렬합니다.

LLM 제공업체를 선택하면 현재 재생 위치 부근의 자막을 우선 번역한 뒤 나머지 자막을 처리합니다. 번역 중에도 원문 또는 임시 번역 자막을 계속 볼 수 있습니다.

번역 품질 시험은 [Chrome 내장 번역과 Google Translate 비교](docs/translation-comparison.md)를 참고하세요. Chrome 내장 Translator API는 현재 확장 프로그램에 통합되어 있지 않습니다.

## Custom LLM 설정

Custom LLM은 로컬 LLM과 사용자가 운영하는 OpenAI 호환 `chat/completions` 서버를 함께 지원합니다. 최종 요청 주소에서 `/chat/completions` 앞부분까지만 Base URL에 입력합니다. `localhost`, `127.0.0.1`, 사설망 주소(RFC 1918: `10.x.x.x`, `172.16~31.x.x`, `192.168.x.x`), `.local` 이름은 HTTP 또는 HTTPS를 사용할 수 있고, 그 밖의 외부 사용자 지정 서버는 HTTPS만 허용합니다. HTTP는 암호화되지 않으므로 신뢰할 수 있는 내부망에서만 사용하세요. 자막 텍스트와 API 키(입력한 경우)는 이 서버로 직접 전송됩니다.

```text
Base URL: http://localhost:1234/v1
Request URL: http://localhost:1234/v1/chat/completions
```

## 개인정보 및 제한 사항

- Google Translate는 API 키가 필요 없는 비공식 웹 번역 연동입니다. 공식 Google Cloud Translation API와 다르며, 요청 제한이나 서비스 변경으로 실패할 수 있습니다.
- 자막 텍스트는 선택한 번역 제공업체로 전송될 수 있습니다. 각 제공업체의 이용 약관과 요금 정책을 확인해 주세요.
- Udemy 자막 조회는 로그인 상태와 수강 권한에 따라 달라질 수 있습니다.
- API 키는 로컬 저장소에 암호화하여 저장하고 콘텐츠 스크립트에 전달하지 않습니다. 다만 마스터 비밀번호를 요구하지 않는 편의성 중심 설계이므로, 전용 비밀 관리 도구와 같은 수준의 보안을 제공하지는 않습니다.
- API 키를 화면 공유·공개 문서에 넣지 마세요. 노출이 의심되면 해당 제공업체 콘솔에서 키를 즉시 폐기하고 새 키를 만드세요.

자세한 내용은 개인정보 처리방침 [한국어](PRIVACY_ko.md), [English](PRIVACY.md), [日本語](PRIVACY_ja.md)를 참고해 주세요.

## 개발 및 검증

```text
npm test
npm run check
```

`npm run check`는 Unix `find`·`xargs`를 사용하므로 Windows에서는 Git Bash 또는 WSL에서 실행합니다.

추가 설계와 구현 정보는 [ARCHITECTURE.md](ARCHITECTURE.md), [코드 분석](docs/code-analysis.md), [TASKS.md](TASKS.md)에서 확인할 수 있습니다.

## 릴리스 패키지

Chrome Web Store에 올릴 ZIP 패키지는 릴리스 태그가 현재 커밋을 가리키는 상태에서 생성합니다. 스크립트는 ZIP을 만들고 GitHub Release를 생성하거나 갱신한 뒤 ZIP을 첨부합니다.

```text
./release.sh
```

생성된 파일은 `release/ai-subtitle-translator-v<태그>.zip`이며, GitHub Release asset과 Chrome Web Store 패키지로 사용합니다.

## 라이선스

이 프로젝트는 [MIT License](LICENSE)를 따릅니다.
