import { expect, test } from '@playwright/test';
import { open } from './helpers';

test('넓은 화면에서는 패널이 왼쪽에 붙고 지도를 가리지 않는다', async ({ page }) => {
  await open(page);
  const box = (await page.locator('.panel').boundingBox())!;
  expect(box.width).toBeLessThan(420);
  expect(box.x).toBeLessThan(40);
});

test('검색 결과가 없으면 다른 이름을 권한다', async ({ page }) => {
  await open(page);
  await page.locator('.where').first().click();
  await page.getByRole('textbox', { name: '출발지 이름' }).fill('없는장소이름');
  await expect(page.getByText('검색 결과가 없어요')).toBeVisible();
});
