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

test('구간의 끝에 닿으면 다음 단계로 넘어간다', async ({ page, context }) => {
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
  if (walking) await context.setGeolocation({ longitude: 127.02762, latitude: 37.49794 });
  else await page.getByRole('button', { name: '다음 단계' }).click();
  await expect(page.locator('.progress .done')).toHaveCount(1);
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
});
