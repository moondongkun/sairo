import { expect, test, type Page } from '@playwright/test';
import { choose, find, open } from './helpers';

/** 검색창 아래 지도 띠의 평균 밝기(0~255) */
async function brightness(page: Page): Promise<number> {
  const png = (await page.screenshot({ clip: { x: 60, y: 62, width: 240, height: 40 } })).toString('base64');
  return page.evaluate(async (png) => {
    const image = new Image();
    image.src = `data:image/png;base64,${png}`;
    await image.decode();
    const c = Object.assign(document.createElement('canvas'), { width: image.width, height: image.height }).getContext('2d')!;
    c.drawImage(image, 0, 0);
    const { data } = c.getImageData(0, 0, image.width, image.height);
    return data.reduce((sum, v, i) => (i % 4 === 3 ? sum : sum + v), 0) / ((data.length / 4) * 3);
  }, png);
}
const setTheme = async (page: Page, name: string) => {
  await page.getByRole('button', { name: '설정' }).click();
  await page.getByRole('radio', { name }).check();
  await page.getByRole('button', { name: '닫기' }).click();
};

test('테마를 고르면 지도까지 바로 바뀌고 다시 열어도 남는다', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' });
  await open(page);
  await expect.poll(() => brightness(page)).toBeGreaterThan(190);

  // 기기 설정을 따르는 동안에는 기기를 바꾸면 함께 바뀐다.
  await page.emulateMedia({ colorScheme: 'dark' });
  await expect.poll(() => brightness(page)).toBeLessThan(80);

  await setTheme(page, '밝게');
  await expect.poll(() => brightness(page)).toBeGreaterThan(190);
  await page.reload();
  await expect(page.locator('html')).not.toHaveClass(/dark/);
  await expect.poll(() => brightness(page), { timeout: 20_000 }).toBeGreaterThan(190);

  await setTheme(page, '어둡게');
  await page.emulateMedia({ colorScheme: 'light' });
  await expect.poll(() => brightness(page)).toBeLessThan(80);
});

test('만나는 곳 이름표에 쏙이가 앉아 있다', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await open(page);
  await choose(page, 0, '강남역');
  await choose(page, 1, '홍대입구역');
  await find(page);
  const sign = page.locator('.meeting'), sitter = sign.locator('.sitter');
  await expect(sitter).toBeVisible();
  const [a, b] = [(await sign.boundingBox())!, (await sitter.boundingBox())!];
  expect(b.y + b.height).toBeGreaterThan(a.y);
  expect(b.y).toBeLessThan(a.y - 40);
});

test('쏙이는 출발지를 가리지 않고, 가까이 보면 다시 나온다', async ({ page }) => {
  await page.setViewportSize({ width: 393, height: 659 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await open(page);
  await choose(page, 0, '사당역');
  await choose(page, 1, '왕십리역');
  await find(page);
  const sitter = page.locator('.sitter');
  await expect(sitter).toBeHidden();
  await page.getByRole('button', { name: '장소 가까이 보기' }).click();
  await expect(sitter).toBeVisible();
});
