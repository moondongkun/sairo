import { expect, test } from '@playwright/test';
import { choose, find, open, setMode } from './helpers';

test('사람에게 이름을 붙이면 입력, 지도, 결과, 길찾기에 보인다', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await open(page);
  await page.locator('.where').first().click();
  await page.getByRole('textbox', { name: '출발하는 사람 이름' }).fill('민지');
  await page.getByRole('button', { name: '닫기', exact: true }).click();
  await expect(page.locator('.where').first()).toContainText('민지');
  await choose(page, 0, '강남역');
  await expect(page.locator('.where').first()).toHaveText('민지강남역');
  await choose(page, 1, '노원역');
  await expect(page.locator('.start b')).toHaveText(['민지']);
  await find(page);
  await expect(page.locator('.times li').first()).toContainText(/^민지[^에]*선/);
  await expect(page.locator('.times li').nth(1)).toContainText('노원역');
  await page.locator('.times button').first().click();
  await expect(page.getByRole('group', { name: '누구의 길인지' }).getByRole('button')).toHaveText(['민지', '노원역']);
  // 이름을 지우면 다시 출발지로 부른다.
  await page.goBack();
  await page.goBack();
  await page.locator('.where').first().click();
  await page.getByRole('textbox', { name: '출발하는 사람 이름' }).fill('');
  await page.goBack();
  await expect(page.locator('.where').first()).toHaveText('강남역');
});

test('세 사람이어도 주차장이 첫 화면에 보인다', async ({ page }) => {
  await page.setViewportSize({ width: 393, height: 659 }); // 주소창이 보이는 아이폰 15
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await open(page);
  await page.locator('.where').first().click();
  await page.getByRole('textbox', { name: '출발하는 사람 이름' }).fill('민지');
  await page.goBack();
  await choose(page, 0, '진관동 73-5');
  await choose(page, 1, '신촌역');
  await choose(page, 2, '노원역');
  await setMode(page, 2, '자동차');
  await find(page);
  const box = async (selector: string) => (await page.locator(selector).boundingBox())!;
  const park = await box('.park'), panel = await box('main.panel'), zoom = await box('[aria-label="장소 가까이 보기"]'), tools = await box('[aria-label="지도 도구"]');
  // 지도 단추가 시트에 가리지 않는다.
  expect(Math.max(zoom.y + zoom.height, tools.y + tools.height)).toBeLessThanOrEqual(panel.y);
  expect(park.y + park.height).toBeLessThanOrEqual(panel.y + panel.height);
});
