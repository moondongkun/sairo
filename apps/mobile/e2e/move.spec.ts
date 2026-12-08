import { expect, test } from '@playwright/test';
import { choose, find, open } from './helpers';

test('지도에서 출발지 점을 끌어 옮긴다', async ({ page }) => {
  await open(page);
  await choose(page, 0, '강남역');
  const marker = page.locator('.start.movable').first();
  await expect(marker).toBeVisible();
  // 지도가 출발지로 움직이는 동안은 기다린다.
  await page.waitForTimeout(1000);
  const box = (await marker.boundingBox())!;
  const x = box.x + box.width / 2, y = box.y + box.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 40, y + 50, { steps: 8 });
  await page.mouse.up();
  const where = page.locator('.where').first();
  await expect(where).toContainText('근처');
  await expect(where).not.toContainText('강남역');
  // 옮긴 뒤에도 지도는 그대로이고 점은 손가락을 뗀 곳에 있다.
  const moved = (await marker.boundingBox())!;
  expect(Math.abs(moved.x + moved.width / 2 - (x + 40))).toBeLessThan(4);

  // 탐색 중과 결과 화면에서는 끌 수 없다.
  await choose(page, 1, '홍대입구역');
  await find(page);
  await expect(page.locator('.start.movable')).toHaveCount(0);
});
