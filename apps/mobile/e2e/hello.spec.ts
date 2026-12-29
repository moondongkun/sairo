import { expect, test } from '@playwright/test';

test('쏙이가 틈으로 나온 뒤 벽이 열리고 바로 쓸 수 있다', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('.hello canvas')).toBeVisible();
  await expect(page.locator('.hello')).toHaveCount(0, { timeout: 20_000 });
  await expect(page.locator('.host')).toBeVisible();
  await page.getByRole('button', { name: '설정' }).click();
  await expect(page.getByRole('heading', { name: '설정' })).toBeVisible();
});

test('지도를 받지 못해도 여는 화면이 걷힌다', async ({ page }) => {
  await page.route('https://tiles.openfreemap.org/**', (route) => route.abort());
  await page.goto('/');
  await expect(page.locator('.hello')).toBeVisible();
  await expect(page.locator('.hello')).toHaveCount(0, { timeout: 20_000 });
  await expect(page.getByRole('heading', { name: '어디서 출발하나요?' })).toBeVisible();
});

test('여는 화면을 누르면 바로 넘어간다', async ({ page }) => {
  // 지도를 붙잡아 두어 저절로 걷히지 않게 한다.
  await page.route('https://tiles.openfreemap.org/**', () => {});
  await page.goto('/');
  await page.locator('.hello').click();
  await expect(page.locator('.hello')).toHaveCount(0, { timeout: 3000 });
});
