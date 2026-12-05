# 사이쯤

여러 사람이 각자 있는 곳에서 버스·지하철·자동차로 만나기 좋은 중간 장소를 찾을 수 있게 하는 안드로이드·웹 앱. 국내 전용.

## 구조
- packages/engine/: 탐색 알고리즘. 화면과 외부 라이브러리에 의존하지 않는다
- tools/build-graph/: OSM 파일에서 도로망과 장소 데이터를 만든다
- bench/: 알고리즘 비교. 통과 기준은 bench/CRITERIA.md
- apps/mobile/: React + MapLibre 화면, Capacitor 안드로이드
- docs/decisions.md: 결정과 이유. 작업 전에 읽고, 새 결정은 추가

## 규칙
- 요청한 범위만 바꾼다. 새 의존성은 먼저 묻는다.
- 비밀값을 코드, 로그, Git에 넣지 않는다.
- 출발 위치를 서버로 보내지 않는다.
- 배포, 데이터 삭제, 외부 공개는 먼저 확인받는다.
- 엔진 코드는 Node가 바로 실행할 수 있는 TypeScript만 쓴다(enum, 생성자 속성 금지).

## Git
- `main` ← `develop` ← 이슈 브랜치(`번호-짧은-이름`). 작업 전에 이슈를 만들고 `develop`으로 PR을 올린다.
- 이슈: `[Feature|Fix|Docs|Misc] 제목`, 본문은 Background / Requirement / Test Plan
- PR: `#번호: 제목`, 본문은 Summary(`Closes #번호`) / Changes / Test Result. 확인하지 못한 것은 체크하지 않고 적는다.
- 커밋: `feat: #번호 내용` (feat, fix, test, docs, etc)
- 도로망 데이터는 Git 대신 `network-data` 릴리스에 올린다.

## 완료 기준
- 엔진을 바꾸면 `npm test`를 통과한다. 다익스트라 정답과 한 건이라도 다르면 실패다.
- 화면 변경은 에뮬레이터나 브라우저에서 실행해 확인한다.
- 확인하지 못한 것은 보고한다.

## 하지 않을 것 (첫 버전)
로그인, 실시간 교통, 시외버스·KTX, 채팅, 스토어 출시, 회전 금지 규칙
