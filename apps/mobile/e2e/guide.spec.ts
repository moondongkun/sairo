import { expect, test } from '@playwright/test';
import { gzipSync } from 'node:zlib';
import { choose, find, open, setMode } from './helpers';

test('한 사람을 골라 대중교통 길을 단계별로 안내한다', async ({ page }) => {
  await open(page);
  await choose(page, 0, '강남역');
  await choose(page, 1, '노원역');
  await find(page);
  await page.getByRole('button', { name: '길 안내' }).click();
  await page.getByRole('group', { name: '누구의 길인지' }).getByRole('button', { name: '노원역' }).click();
  await expect(page.locator('.steps li').first()).toBeVisible();
  await expect(page.locator('.ends')).toContainText('노원역');
  const steps = await page.locator('.steps li').count();
  await page.getByRole('button', { name: '길 안내 시작' }).click();
  await expect(page.locator('.progress li')).toHaveCount(steps);
  await expect(page.locator('.eta')).toContainText('도착 예정');
  for (let i = 1; i < steps; i++) await page.getByRole('button', { name: '다음 단계' }).click();
  await page.getByRole('button', { name: '도착했어요' }).click();
  await expect(page.locator('.guide h2')).toContainText('도착했어요');
  await page.getByRole('button', { name: '안내 끝내기' }).click();
  await expect(page.getByRole('heading', { name: '길찾기' })).toBeVisible();
});

test('역에 닿을 때마다 남은 역이 준다', async ({ page, context }) => {
  await context.grantPermissions(['geolocation']);
  await context.setGeolocation({ longitude: 126.9, latitude: 37.5 });
  await open(page);
  await choose(page, 0, '강남역');
  await choose(page, 1, '노원역');
  await find(page);
  await page.getByRole('button', { name: '길 안내' }).click();
  await page.getByRole('button', { name: '길 안내 시작' }).click();
  await expect(page.locator('.progress .done')).toHaveCount(0);
  // 강남역 바로 앞에 서면 역까지 걷는 단계가 끝난다.
  const walking = (await page.locator('.guide h2').textContent())!.includes('걷기');
  if (walking) {
    await context.setGeolocation({ longitude: 127.02762, latitude: 37.49794 });
    await expect(page.locator('.progress .done')).toHaveCount(1);
  }
  // 다음 역에 닿으면 남은 역이 하나 준다.
  const around: Record<string, [number, number]> = { 역삼역: [127.0365, 37.5007], 교대역: [127.0141, 37.4934], 신논현역: [127.0253, 37.5045], 양재역: [127.0342, 37.4846] };
  const toward = (await page.locator('.guide [role=status]').textContent())!.match(/(\S+역) 방면/)![1], rest = page.locator('.guide .rest');
  const before = parseInt((await rest.textContent())!);
  expect(before).toBeGreaterThan(1);
  await context.setGeolocation({ longitude: around[toward][0], latitude: around[toward][1] });
  await expect(rest).toHaveText(before === 2 ? '다음에 내려요' : `${before - 1}번째 역에서 내려요`);
});

test('차로 가는 사람이 있으면 주차장과 시간별 요금을 보여 준다', async ({ page }) => {
  const lots = [['시험주차장', 0, 0, 1, [30, 1000, 10, 500], 20000, 50, '24|09:00-18:00|x', '2026-09'], ['요금모름', 0, 0, 1, 0, 0, 10, '||', '2026-09']];
  // 어디가 중간지점이 되어도 가까이 있도록 서울 전체에 촘촘히 놓는다.
  const rows = [];
  for (let x = 12690000; x < 12715000; x += 600) for (let y = 3745000; y < 3765000; y += 600) for (const l of lots) rows.push([l[0], x, y, ...l.slice(3)]);
  await page.route('**/data/parking.bin', (route) => route.fulfill({ body: gzipSync(JSON.stringify(rows)), contentType: 'application/octet-stream' }));
  await open(page);
  await choose(page, 0, '강남역');
  await choose(page, 1, '노원역');
  await setMode(page, 0, '자동차');
  await find(page);
  await page.locator('.park').click();
  const lot = page.locator('.lots li').filter({ hasText: '시험주차장' }).first();
  await expect(lot.locator('b')).toHaveText('5,500원');
  await page.locator('label').filter({ hasText: '1시간' }).click();
  await expect(lot.locator('b')).toHaveText('2,500원');
  await lot.getByRole('button').click();
  await expect(lot).toContainText('처음 30분 1,000원, 그 뒤 10분마다 500원');
  await expect(lot).toContainText('20,000원');
  await expect(lot).toContainText('공휴일 쉬는 날');
  await expect(page.locator('.lots li').filter({ hasText: '요금모름' }).first().locator('b')).toHaveText('요금 모름');
});

test('대중교통만 쓰면 주차장을 보여 주지 않고, 자료를 못 읽으면 알린다', async ({ page }) => {
  await page.route('**/data/parking.bin', (route) => route.abort());
  await open(page);
  await choose(page, 0, '강남역');
  await choose(page, 1, '노원역');
  await find(page);
  await expect(page.locator('.park')).toHaveCount(0);
  await page.goBack();
  await setMode(page, 0, '자동차');
  await find(page);
  await expect(page.locator('.park')).toContainText('읽지 못했어요');
});

test('서울과 부산은 열차로 만난다', async ({ page }) => {
  await open(page);
  await choose(page, 0, '서울역');
  await choose(page, 1, '부산역');
  await find(page);
  await expect(page.locator('.times small').first()).toContainText(/KTX|SRT|ITX|무궁화호/);
  // KTX가 서는 역을 다른 김천역과 헷갈리지 않는다.
  await expect(page.locator('body')).not.toContainText('김천역');
});

test('지하에서 위치가 끊겨도 지금 구간을 다시 찾고, 이전 단계로 돌아가면 그대로 둔다', async ({ page, context }) => {
  await context.grantPermissions(['geolocation']);
  await context.setGeolocation({ longitude: 129.5, latitude: 36 });
  // 화면이 받은 길을 따라 위치를 옮긴다.
  await page.addInitScript(() => {
    window.Worker = class extends Worker {
      constructor(url: string | URL, options?: WorkerOptions) {
        super(url, options);
        this.addEventListener('message', ({ data }) => { if (data.type === 'ways') Object.assign(window, { ways: data.ways }); });
      }
    };
  });
  await open(page);
  await choose(page, 0, '강남역');
  await choose(page, 1, '노원역');
  await find(page);
  await page.getByRole('button', { name: '길 안내' }).click();
  await expect(page.locator('.steps li').first()).toBeVisible();
  const legs = await page.evaluate(() => (window as unknown as { ways: { transit: { legs: { kind: string; points: [number, number][]; spots: [number, number][] }[] } } }).ways.transit.legs);
  // 역에서 출발하면 승강장까지 가는 길은 단계로 세지 않는다.
  expect(legs[0].kind).toBe('subway');
  expect(legs.length).toBeGreaterThan(1);
  await page.getByRole('button', { name: '길 안내 시작' }).click();
  const done = page.locator('.progress .done');
  await expect(done).toHaveCount(0);
  // 두 역 사이를 반 넘게 지나도 다음 역에 닿기 전에는 남은 역을 줄이지 않는다.
  const [a, b] = legs[0].spots, rest = page.locator('.guide .rest');
  if (legs[0].spots.length > 2) {
    await context.setGeolocation({ longitude: a[0] + (b[0] - a[0]) * 0.7, latitude: a[1] + (b[1] - a[1]) * 0.7 });
    await page.waitForTimeout(300);
    await expect(rest).toHaveText(`${legs[0].spots.length - 1}번째 역에서 내려요`);
  }
  // 구간의 끝에 닿으면 다음 단계로 넘어가고, 돌아오면 그대로 있는다.
  const [x, y] = legs[0].spots.at(-1)!;
  await context.setGeolocation({ longitude: x, latitude: y });
  await expect(done).toHaveCount(1);
  await page.getByRole('button', { name: '이전' }).click();
  await context.setGeolocation({ longitude: x + 1e-5, latitude: y });
  await page.waitForTimeout(300);
  await expect(done).toHaveCount(0);
  // 갈아타는 역을 놓치고 마지막 구간 중간에서 위치가 다시 잡힌다.
  const last = legs.at(-1)!, [lon, lat] = last.spots[Math.floor(last.spots.length / 2)];
  for (let i = 0; i < 3; i++) {
    await context.setGeolocation({ longitude: lon + i * 1e-5, latitude: lat });
    await page.waitForTimeout(200);
  }
  await expect(done).toHaveCount(legs.length - 1);
  await page.getByRole('button', { name: '이전' }).click();
  await context.setGeolocation({ longitude: lon, latitude: lat + 1e-5 });
  await page.waitForTimeout(500);
  await expect(done).toHaveCount(legs.length - 2);
  await page.getByRole('button', { name: '다음 단계' }).click();
  await context.setGeolocation({ longitude: last.spots.at(-1)![0], latitude: last.spots.at(-1)![1] });
  await expect(page.locator('.guide h2')).toContainText('도착했어요');
});
