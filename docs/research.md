# 알고리즘과 도구 조사 (2026-12-05)

## 두 지점 사이 길찾기

서유럽 도로망(교차점 1,800만 개)에서 잰 값이다. 출처: [Route Planning in Transportation Networks, 표 1](https://arxiv.org/abs/1504.05140)

| 알고리즘 | 질의 시간 | 전체 저장 공간 |
|---|---|---|
| 다익스트라 | 2,195ms | 0.4GiB |
| 양방향 다익스트라 | 1,206ms | 0.4GiB |
| CRP | 1.65ms | 0.9GiB |
| Contraction Hierarchies | 0.11ms | 0.4GiB |
| Hub Labeling | 0.00056ms | 18.8GiB |

2025년의 O(m log^(2/3) n) 알고리즘은 [구현 실험](https://arxiv.org/abs/2511.03007)에서 다익스트라보다 3~4배 느렸다.

## 중간지점 찾기

모두가 동시에 출발해 퍼져 나갈 때 전원이 처음 도달한 지점이, 가장 늦는 사람의 시간이 최소인 지점이다. 이 방식은 정확하지만 거리가 멀면 많은 도로를 훑는다.

- [Yan 외, 도로망의 최적 만남 지점](https://homes.luddy.indiana.edu/yanda/papers/road.pdf): 거리 하한으로 후보를 줄인다.
- [Buchhold·Wagner, CCH 최근접 장소](https://arxiv.org/abs/2103.10359): 구역 하한으로 건너뛴다. 읽은 범위에서는 출발지 하나만 다룬다.

## 오픈소스와 데이터

| 이름 | 용도 | 조건 | 사용 |
|---|---|---|---|
| [OSRM](https://github.com/Project-OSRM/osrm-backend), [GraphHopper](https://github.com/graphhopper/graphhopper), [Valhalla](https://github.com/valhalla/valhalla) | 길찾기 서버 | 서버 필요 | 안 함 |
| [RoutingKit](https://github.com/RoutingKit/RoutingKit) | CCH 구현 | BSD-2 | 참고만 |
| [Geofabrik 한국 OSM](https://download.geofabrik.de/asia/south-korea.html) | 도로와 장소 | ODbL, 출처 표시 | 사용 |
| [OpenFreeMap](https://openfreemap.org/) | 배경 지도 | 키 없음, 상업 사용 가능, 출처 표시 | 사용 |
| [카카오모빌리티 길찾기](https://developers.kakaomobility.com/price) | 실시간 교통 경로 | 하루 1만 건 무료 | 나중에 |
| [카카오 장소 검색](https://developers.kakao.com/docs/ko/getting-started/quota) | 주소·상호 검색 | 하루 10만 건 무료 | 나중에 |
