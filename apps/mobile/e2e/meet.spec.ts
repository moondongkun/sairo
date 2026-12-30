import { expect, test } from '@playwright/test';
import { choose, find, minutes, open, setMode } from './helpers';

test('대중교통으로 두 사람의 중간지점을 찾고 길을 보여준다', async ({ page }) => {
  await open(page);
  await choose(page, 0, '강남역');
  await choose(page, 1, '홍대입구역');
  await find(page);
  await expect(page.getByRole('group', { name: '추천 장소' }).getByRole('button')).toHaveCount(3);
  const [a, b] = await minutes(page);
  expect(Math.abs(a - b)).toBeLessThanOrEqual(10);
  expect(Math.max(a, b)).toBeLessThan(40);
  // 사람마다 타는 노선이 있고, 누르면 길찾기가 열린다.
  await expect(page.locator('.times small').first()).toContainText('호선');
  await page.locator('.times button').first().click();
  await expect(page.locator('.steps li').first()).toBeVisible();
  await expect(page.getByRole('link', { name: '카카오맵에서 열기' })).toHaveAttribute('href', /map\.kakao\.com\/link\/by\/traffic\//);
});

test('빛이 다 퍼지면 만나는 곳에서 한 번 빛난 뒤 결과를 보여준다', async ({ page }) => {
  // 느린 기기에서도 순서를 확인할 수 있게, 빛이 생기는 순간에 결과 패널이 있었는지 기록한다.
  await page.addInitScript(() => {
    new MutationObserver(() => {
      const w = window as unknown as { pulseBeforeResult?: boolean };
      if (w.pulseBeforeResult === undefined && document.querySelector('.pulse')) w.pulseBeforeResult = !document.querySelector('.options');
    }).observe(document, { childList: true, subtree: true });
  });
  await open(page);
  await choose(page, 0, '강남역');
  await choose(page, 1, '홍대입구역');
  await find(page);
  expect(await page.evaluate(() => (window as unknown as { pulseBeforeResult?: boolean }).pulseBeforeResult)).toBe(true);
});

test('자동차와 대중교통을 섞어도 찾는다', async ({ page }) => {
  await open(page);
  await choose(page, 0, '잠실역');
  await choose(page, 1, '신촌역');
  await choose(page, 2, '노원역');
  await setMode(page, 2, '자동차');
  await find(page);
  await expect(page.locator('.times li')).toHaveCount(3);
  await expect(page.locator('.times small').nth(2)).toHaveText('자동차');
  await page.locator('.times button').nth(2).click();
  await expect(page.getByRole('link', { name: '카카오맵에서 열기' })).toHaveAttribute('href', /link\/by\/car\//);
});

test('대중교통으로 갈 수 없는 사이면 자동차로 바꾸라고 알린다', async ({ page }) => {
  // 도시 사이 노선과 선로를 못 읽어도 앱은 열리고, 서울과 부산은 이어지지 않는다.
  await page.route('**/data/intercity.json', (route) => route.abort());
  await page.route('**/data/rails.bin', (route) => route.abort());
  await open(page);
  await choose(page, 0, '서울역');
  await choose(page, 1, '부산역');
  await page.getByRole('button', { name: '중간지점 찾기' }).click();
  await expect(page.getByRole('alert')).toContainText('자동차로 바꿔');
  await expect(page.getByRole('heading', { name: '어디서 출발하나요?' })).toBeVisible();
});

test('뒤로 가기는 입력 화면으로 돌아가고 출발지를 남긴다', async ({ page }) => {
  await open(page);
  await choose(page, 0, '서면역');
  await choose(page, 1, '해운대역');
  await find(page);
  await page.goBack();
  await expect(page.getByRole('heading', { name: '어디서 출발하나요?' })).toBeVisible();
  await expect(page.locator('.where').first()).toContainText('서면역');
});

test('배경 지도를 받지 못해도 중간지점을 찾는다', async ({ page }) => {
  await page.route(/openfreemap/, (route) => route.abort());
  await open(page);
  await choose(page, 0, '대전역');
  await choose(page, 1, '유성온천역');
  await find(page);
  expect((await minutes(page)).every((m) => m > 0)).toBe(true);
});

test('모션 줄이기를 켜면 애니메이션 없이 바로 결과를 보여준다', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await open(page);
  await choose(page, 0, '동대구역');
  await choose(page, 1, '반월당역');
  const started = Date.now();
  await find(page);
  expect(Date.now() - started).toBeLessThan(2500);
});

test('근처에 정류장이 없는 출발지는 그 사람을 짚어 알린다', async ({ page }) => {
  await open(page);
  await choose(page, 0, '서울역');
  await choose(page, 1, '서귀포시');
  await page.getByRole('button', { name: '중간지점 찾기' }).click();
  await expect(page.getByRole('alert')).toContainText('서귀포시에는 걸어갈 수 있는 정류장이 없어요');
});
