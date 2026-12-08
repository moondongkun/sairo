import { expect, test } from '@playwright/test';
import { choose, open } from './helpers';

test('지도에서 고른 위치를 이름 붙여 저장하고 다시 쓴다', async ({ page }) => {
  await open(page);
  await choose(page, 0, '서울대입구역');
  await page.locator('.where').first().click();
  await page.getByRole('button', { name: '지도에서 고르기' }).click();
  await page.getByRole('textbox', { name: '이 위치를 저장할 이름' }).fill('우리 집');
  await page.getByRole('button', { name: '저장하고 여기서 출발' }).click();
  await expect(page.locator('.where').first()).toHaveText('우리 집');

  // 다시 열어도 남아 있고, 이름으로 찾을 수 있다.
  await open(page);
  await page.locator('.where').nth(1).click();
  const saved = page.getByRole('list', { name: '저장한 장소' });
  await expect(saved.getByRole('button', { name: /^우리 집\s*저장한 장소$/ })).toBeVisible();
  await page.getByRole('textbox', { name: '출발지 이름' }).fill('우리');
  await saved.getByRole('button', { name: /^우리 집\s*저장한 장소$/ }).click();
  await expect(page.locator('.where').nth(1)).toHaveText('우리 집');

  // 지울 수 있다.
  await page.locator('.where').nth(1).click();
  await page.getByRole('button', { name: '우리 집 지우기' }).click();
  await expect(saved).toBeHidden();
  expect(await page.evaluate(() => localStorage.getItem('spotonmid.saved'))).toBe('[]');
});
