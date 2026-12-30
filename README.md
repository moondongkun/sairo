<p align="center"><img src="apps/mobile/public/icon.svg" width="112" alt="" /></p>

<h1 align="center">사이로 · Sairo</h1>

<p align="center"><strong>우리 사이로 모여요.</strong><br />Finds the fairest place in Korea for a group to meet, by bus, subway or car.</p>

<p align="center">
  <a href="https://github.com/moondongkun/sairo/actions/workflows/app-ci.yaml">Download the APK from the latest App CI run</a> ·
  <a href="docs/algorithm.md">How the search works</a> ·
  <a href="bench/accuracy/README.md">Travel-time accuracy</a>
</p>

Sairo (사이로) is an Android app for two to six people deciding where to meet. Each person enters where they start and how they travel. The app finds the place where the person with the longest trip still arrives soonest and there is plenty to do, and shows why on a map: each person's reach spreads along real roads and transit lines, and where the lights overlap they turn white.

The search runs on the phone. Starting points never leave the device, and the app works without a network once installed. The interface is in Korean.

## Screenshots

| Who starts where | Search in progress | Bus and subway | Subway and car together | 3D map |
| :---: | :---: | :---: | :---: | :---: |
| <img src="docs/readme/start.png" alt="Three people entered, two by transit and one by car" width="190" /> | <img src="docs/readme/search.png" alt="Colour spreading from each start along roads and subway lines" width="190" /> | <img src="docs/readme/transit-result.png" alt="Two people meeting at 신림역 by line 2 in 23 and 25 minutes" width="190" /> | <img src="docs/readme/mixed-result.png" alt="Three people meeting at 건대입구역, two by subway and one by car" width="190" /> | <img src="docs/readme/three.png" alt="Tilted map with a column of light at each place, taller where there is more to do" width="190" /> |

## Ssoki

<img src="docs/readme/mascot.png" alt="Ssoki the white cat: app icon, six poses and colours" width="560" />

쏙이 (Ssoki) is a white cat that gets to the middle first and waits for everyone. It fits into any gap and never takes sides. `CHROMIUM=<path, optional> node tools/build-icon/build-icon.ts` draws the app icons and this sheet from `apps/mobile/src/cat.ts`.

## Features

- **Two goals:** 공평하게 minimises the longest trip; 빠르게 balances the longest trip and the total.
- **Per-person travel mode:** 대중교통 (bus, subway, trains including KTX, some intercity buses, and walking) or 자동차, mixed freely in one search.
- **Places with more to do first:** a place with little to do counts as up to 15 minutes further away for everyone, so a lively area wins over a quiet station nearby. It is on by default, explained in the app, and can be switched off in settings. See [docs/hot-places.md](docs/hot-places.md).
- **3D map:** buildings, and a column of light at each place that is taller where there is more to do.
- **Real meeting places:** stations, terminals and busy neighbourhoods rather than a point in the middle of a road. Next to the best place, the app suggests two others at least 1 km apart.
- **Address search:** type a road-name address such as 진관4로 48-8, a lot-number address such as 봉천동 1658-1, or the name of an apartment complex or building, and start from there. The search runs on the phone. A number missing from the data is placed between its neighbours and labelled as an estimate, and a slightly misspelt name finds the closest one. See [docs/address.md](docs/address.md).
- **Names:** give each person a name, shown on the map, in the result and in directions. Names stay in memory and are gone when the app closes.
- **Exact starting points:** press and hold the map to start from there, drag a start point on the map to move it, or pick a spot on a zoomed-in map and save it by name (for example 우리 집). Saved places stay on the phone.
- **Map tools:** place search, directions by transit, car or foot, restaurants and cafés nearby, saved places, subway lines drawn along the real tracks, every public parking lot in the data with its fee, and distance measuring. See [docs/map-features.md](docs/map-features.md) for what is and is not included.
- **Step-by-step transit guidance:** pick one of the people and follow their route: walk, board, get off. With location permission it moves to the next step by itself; the location stays on the phone.
- **Parking for drivers:** car parks within 1 km of the place, with the price for 1, 2 and 4 hours. Mostly public car parks, and no live availability.
- **Links out:** driving guidance in Kakao Map and restaurant reviews in Naver Map.
- **Offline:** the road and transit networks ship inside the app. Without a network the app draws its own roads instead of the background map.
- **Light and dark:** a white map and a dark grey one. The app follows the device, or you choose in settings.
- **Accessibility:** text contrast of at least 4.5:1, a high-contrast mode (7:1, with a number for each person), large touch targets, screen-reader labels, and no animation when reduced motion is on.

## How It Works

| | Driving | Bus and subway |
| --- | --- | --- |
| Network | 906,316 junctions from OpenStreetMap (8.2 MB) | 38,728 stops, 3,808 lines (1.4 MB) |
| Search | Customizable Contraction Hierarchy, then a best-first search over its separator tree that skips every region which cannot beat the best place found so far | A RAPTOR-style scan of whole lines, processed in one-minute buckets of arrival time |
| Speed (laptop) | Under 1 ms median for 2–6 people | 17 ms per person |
| Exactness | Same result as Dijkstra in 10,000 random and 504 nationwide queries | Same as Dijkstra in 10,000 random queries |

The driving search was compared with four other exact methods, including RPHAST, the fastest of them. See [bench/results/latest.md](bench/results/latest.md) and [docs/algorithm.md](docs/algorithm.md).

Travel times are weekday daytime estimates, calibrated against measured bus times, subway timetables and predicted driving times. Held-out driving trips are still 17% short on average. See [bench/accuracy/README.md](bench/accuracy/README.md).

## Getting Started

### Install the app

Open the latest successful [App CI run](https://github.com/moondongkun/sairo/actions/workflows/app-ci.yaml), download the `sairo-debug-apk` artifact and install it on an Android 8.0 (API 26) or later phone. It is a debug build, so Android asks to allow installs from that source.

### Build from source

Requirements: **Node.js 24**, and for the Android app **JDK 21** and the **Android SDK 37** (Android Studio includes both).

```bash
git clone https://github.com/moondongkun/sairo.git
cd sairo
npm install
```

The networks are built from public data (about 870 MB of downloads, then a few minutes):

```bash
npm run data     # download sources into data/raw/
npm run graph    # build roads, places and transit into data/graph/ and apps/mobile/public/graph/
```

Members of this repository can skip both steps with `gh release download network-data --dir apps/mobile/public/graph`.

Run the web version, or build the Android app:

```bash
npm run dev -w apps/mobile          # http://localhost:5173
npm run android -w apps/mobile      # copy the web app into the Android project
cd apps/mobile/android && ./gradlew assembleDebug
```

On Windows, use `.\gradlew.bat`. Keep the checkout on a path without Korean characters; Gradle fails on such paths.

## Testing

| Command | What it checks |
| --- | --- |
| `npm test` | Engine: both searches against Dijkstra on random networks, data formats, recommendations |
| `npm run e2e -w apps/mobile` | The app in a browser with the real networks: transit, mixed groups, unreachable groups, back navigation, no background map, reduced motion |
| `npm run bench:app` | Time of each step of the app's own worker, with a fingerprint of its results |
| `npm run bench` | Speed and exactness of five driving searches on the nationwide network |
| `node bench/accuracy/transit.ts` | Subway rides against real trains, and the bus model against measured times |

[Engine CI](.github/workflows/engine-ci.yaml) runs the tests with coverage on every pull request. [App CI](.github/workflows/app-ci.yaml) runs the end-to-end tests and builds the APK.

## Technology

| Part | Stack |
| --- | --- |
| Search engine | TypeScript with typed arrays, no dependencies |
| App | React 19, MapLibre GL 6 with a custom WebGL layer, Vite |
| Android | Capacitor 9 |
| Tests | Node test runner, Playwright |
| Map tiles | [OpenFreeMap](https://openfreemap.org/), no API key |

## Data Sources

| Source | Use | Terms |
| --- | --- | --- |
| [OpenStreetMap](https://www.openstreetmap.org/copyright) via [Geofabrik](https://download.geofabrik.de/asia/south-korea.html) | Roads, places, subway lines outside Seoul and Busan, buses in other cities | © OpenStreetMap contributors, ODbL 1.0 |
| [OpenFreeMap](https://openfreemap.org/) | Background map tiles | Attribution required, commercial use allowed |
| 서울교통공사 [열차운행시각표](https://www.data.go.kr/data/15098251/fileData.do) | Lines 1–9 ride times and frequencies | 이용허락범위 제한 없음 |
| 부산교통공사 [운행 정보](https://www.data.go.kr/data/15082980/fileData.do) | Busan lines 1–4 | 이용허락범위 제한 없음 |
| 서울특별시 [버스노선별 정류소](https://data.seoul.go.kr/dataList/OA-1095/F/1/datasetView.do), [노선 기본정보](https://data.seoul.go.kr/dataList/OA-15262/F/1/datasetView.do), [구간별 운행시간](https://data.seoul.go.kr/dataList/OA-21217/F/1/datasetView.do) | Seoul bus routes, frequencies and measured times | 이용허락범위 제한 없음 |
| 서울특별시 상권분석서비스 [추정매출](https://data.seoul.go.kr/dataList/OA-15572/S/1/datasetView.do), [상권 영역](https://data.seoul.go.kr/dataList/OA-15560/S/1/datasetView.do) | How much there is to do near each place in Seoul | 이용허락범위 제한 없음 |
| 경기도 [BMS 노선 경유정류소](https://data.gg.go.kr/portal/data/service/selectServicePage.do?infId=TEXYY9BODHAA8QZ1ZZG233176356&infSeq=1), [노선 인가정보](https://data.gg.go.kr/portal/data/service/selectServicePage.do?infId=NY6BP8AQTV2KDB1EAJFK34349407&infSeq=1) | Gyeonggi bus routes (2023) | 상업적 이용 및 변경 허용 |
| 인천광역시 [버스노선별 정류장](https://www.data.go.kr/data/15048265/fileData.do), 부산광역시 [버스노선별 승하차](https://www.data.go.kr/data/15123610/fileData.do), 대구광역시 [정류소별 노선별 배차간격](https://www.data.go.kr/data/15060936/fileData.do) | Bus routes in those cities | 이용허락범위 제한 없음 |
| 국토교통부 [전국 버스정류장 위치정보](https://www.data.go.kr/data/15067528/fileData.do) | Stop locations | 이용허락범위 제한 없음 |
| 전국 [주차장정보표준데이터](https://www.data.go.kr/data/15012896/standard.do) | Car parks, opening hours and prices | 이용허락범위 제한 없음 |
| 소상공인시장진흥공단 [상가정보](https://www.data.go.kr/data/15083033/fileData.do), 한국승강기안전공단 [건물 좌표](https://www.data.go.kr/data/15156424/fileData.do), 한국부동산원 [공동주택 단지 식별정보](https://www.data.go.kr/data/15106861/fileData.do), 전국 [CCTV표준데이터](https://www.data.go.kr/data/15013094/standard.do) | Road-name and lot-number addresses and their coordinates | 이용허락범위 제한 없음 |
| 한국철도공사 [KTX 노선별 역정보](https://www.data.go.kr/data/15127571/fileData.do), [여객열차 운행횟수](https://www.data.go.kr/data/15068409/fileData.do) | Checked by hand when listing train stops and frequencies | 이용허락범위 제한 없음 |
| 한국도로공사 [버스 소요시간](https://www.data.go.kr/data/15103539/fileData.do), [강원](https://www.data.go.kr/data/15160531/fileData.do)·[광양](https://www.data.go.kr/data/15041760/fileData.do) 시외버스 | Intercity buses, see [docs/intercity.md](docs/intercity.md) | 이용허락범위 제한 없음 |

The KTDB public-transport GTFS is not used, because its terms require prior approval for redistribution and commercial use. Raw downloads stay out of Git (`data/raw/`).

## Project Documentation

- [Algorithm](docs/algorithm.md) and [research notes](docs/research.md)
- [Decisions](docs/decisions.md)
- [Search benchmark](bench/results/latest.md) and [its pass criteria](bench/CRITERIA.md)
- [Travel-time accuracy](bench/accuracy/README.md)

## Author

[Dongkun Moon](https://github.com/moondongkun)
