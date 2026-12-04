# Meetwave

두 명 이상이 각자 출발할 때, 실제 도로 이동시간을 기준으로 공평한 만남 장소를 찾는 국내용 앱.

- 탐색은 서버 없이 기기 안에서 실행한다.
- 안드로이드 앱과 웹사이트가 같은 코드를 쓴다.

| 문서 | 내용 |
|---|---|
| [docs/research.md](docs/research.md) | 길찾기 알고리즘, 오픈소스, 지도 API 조사 |
| [docs/algorithm.md](docs/algorithm.md) | 중간지점 탐색 알고리즘 |
| [bench/CRITERIA.md](bench/CRITERIA.md) | 실행 전에 정한 통과 기준 |
| [docs/decisions.md](docs/decisions.md) | 결정과 이유 |

도로 데이터: © [OpenStreetMap](https://www.openstreetmap.org/copyright) contributors (ODbL).

## 성능

전국 교차점 90만 개에서 탐색의 95%가 1ms 안에 끝난다(PC 기준). 504개 질의에서 다익스트라 정답과 모두 일치했다. 자세한 비교는 [bench/results/latest.md](bench/results/latest.md)에 있다.

## 실행

Node 24 이상이 필요하다. 도로 데이터는 Git에 없으므로 처음 한 번 만든다(약 1분).

1. [south-korea-latest.osm.pbf](https://download.geofabrik.de/asia/south-korea.html)를 `data/raw/`에 받는다.
2. 아래를 실행한다.

```
npm install
npm run graph
npm run dev -w apps/mobile
```

안드로이드 APK는 JDK 21과 Android SDK가 있을 때 만든다.

```
npm run android -w apps/mobile
cd apps/mobile/android
./gradlew assembleDebug
```
