import { expect, type Page } from '@playwright/test';

/** 도로 데이터를 다 읽을 때까지 기다린다. */
export async function open(page: Page): Promise<void> {
  await page.goto('/');
  await expect(page.getByRole('button', { name: '중간지점 찾기' })).toBeVisible({ timeout: 30_000 });
}

/** 여는 화면이 걷힌 뒤 시작한다. 마우스를 좌표로 움직이면 Playwright가 가린 화면을 기다려 주지 않는다. */
export async function openMap(page: Page): Promise<void> {
  await open(page);
  await expect(page.locator('.hello')).toHaveCount(0, { timeout: 20_000 });
}

/** n번째 사람(0부터)의 출발지를 이름으로 고른다. */
export async function choose(page: Page, index: number, query: string, pick = query): Promise<void> {
  const rows = page.locator('.people li');
  while ((await rows.count()) <= index) await page.getByRole('button', { name: '사람 추가' }).click();
  await rows.nth(index).locator('.where').click();
  await page.getByRole('textbox', { name: '출발지 이름' }).fill(query);
  await page.locator('.search li button').filter({ hasText: new RegExp(`^${pick}`) }).first().click();
  await expect(rows.nth(index).locator('.where')).toContainText(pick);
}

export async function setMode(page: Page, index: number, mode: '대중교통' | '자동차'): Promise<void> {
  const button = page.locator('.people li').nth(index).locator('.mode');
  if ((await button.textContent()) !== mode) await button.click();
  await expect(button).toHaveText(mode);
}

export async function find(page: Page): Promise<void> {
  await page.getByRole('button', { name: '중간지점 찾기' }).click();
  await expect(page.getByRole('group', { name: '추천 장소' })).toBeVisible({ timeout: 20_000 });
}

/** 결과에 나온 사람별 시간(분) */
export async function minutes(page: Page): Promise<number[]> {
  return (await page.locator('.times b').allTextContents()).map((t) => {
    const h = t.match(/(\d+)시간/), m = t.match(/(\d+)분/);
    return (h ? +h[1] * 60 : 0) + (m ? +m[1] : 0);
  });
}
