import { expect, test } from '@playwright/test';
import { choose, find, minutes, open } from './helpers';

test('놀거리를 켜면 할 것이 많은 곳을, 끄면 시간이 가장 공평한 곳을 추천한다', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await open(page);
  await choose(page, 0, '잠실역');
  await choose(page, 1, '신촌역');
  const name = page.locator('.panel h1');
  await expect(page.getByText('놀거리 많은 곳을 먼저 추천해요')).toBeVisible();
  await find(page);
  await expect(page.locator('.fun')).toContainText('많아요');
  const lively = await name.textContent(), slower = Math.max(...(await minutes(page)));

  await page.goBack();
  await page.getByRole('button', { name: '설정' }).click();
  const toggle = page.getByRole('switch', { name: '놀거리 많은 곳 먼저' });
  await expect(toggle).toBeChecked();
  await toggle.uncheck();
  await page.getByRole('switch', { name: '네이버 리뷰 버튼' }).uncheck();
  await page.getByRole('button', { name: '닫기' }).click();
  await expect(page.getByText('이동시간만 보고 추천해요')).toBeVisible();
  await find(page);
  await expect(name).not.toHaveText(lively!);
  await expect(page.locator('.fun')).not.toContainText('많아요');
  expect(Math.max(...(await minutes(page)))).toBeLessThanOrEqual(slower);
  await expect(page.getByRole('link', { name: '네이버 맛집 리뷰' })).toHaveCount(0);

  // 다시 열어도 끈 채로 남는다.
  await open(page);
  await expect(page.getByText('이동시간만 보고 추천해요')).toBeVisible();
});

test('3D 지도를 켜고, 장소를 가까이 보고, 다시 2D로 돌아온다', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await open(page);
  await choose(page, 0, '강남역');
  await choose(page, 1, '홍대입구역');
  await find(page);
  const three = page.getByRole('button', { name: '3D 지도' });
  await three.click();
  await expect(three).toHaveAttribute('aria-pressed', 'true');
  // 폰에서는 시트가 접혀 지도가 보이고, 다시 펼칠 수 있다.
  await expect(page.locator('.times')).toBeHidden();
  await page.getByRole('button', { name: '장소 가까이 보기' }).click();
  await expect(page.locator('.meeting')).toBeInViewport();
  await page.getByRole('button', { name: '펼치기' }).click();
  await expect(page.locator('.times li')).toHaveCount(2);
  await three.click();
  await expect(three).toHaveAttribute('aria-pressed', 'false');
});
