import { expect, test, type Page } from '@playwright/test';
import { choose, find, open, setMode } from './helpers';

const heading = (page: Page, name: string | RegExp) => page.getByRole('heading', { name, level: 1 });
const HOME = '어디서 출발하나요?';

/** 화면을 열고, 단추와 기기의 뒤로 가기로 한 번씩 돌아와 본다. */
async function both(page: Page, enter: () => Promise<void>, there: () => Promise<void>, home: () => Promise<void>, button = '닫기') {
  for (const back of [() => page.getByRole('button', { name: button, exact: true }).click(), () => page.goBack()]) {
    await enter();
    await there();
    await back();
    await home();
  }
}

test('입력 화면에서 연 화면은 모두 뒤로 갈 수 있다', async ({ page }) => {
  await open(page);
  const home = () => expect(heading(page, HOME)).toBeVisible();
  const search = page.getByRole('textbox', { name: '출발지 이름' });
  const openSearch = () => page.locator('.where').first().click();
  await both(page, openSearch, () => expect(search).toBeVisible(), home);
  // 지도에서 고르기는 검색 화면으로, 거기서 다시 입력 화면으로 돌아간다.
  await openSearch();
  await both(page, () => page.getByRole('button', { name: '지도에서 고르기' }).click(), () => expect(heading(page, /지도를 움직여/)).toBeVisible(), () => expect(search).toBeVisible());
  await page.goBack();
  await home();
  await both(page, () => page.getByRole('button', { name: '설정' }).click(), () => expect(heading(page, '설정')).toBeVisible(), home);
  await both(page, async () => { await page.getByRole('button', { name: '지도 도구' }).click(); await page.getByRole('button', { name: '거리 재기' }).click(); }, () => expect(heading(page, '거리 재기')).toBeVisible(), home);
  // 지도에서 고르고 나면 두 칸을 한 번에 돌아와서, 뒤로 갈 화면이 남지 않는다.
  await openSearch();
  await page.getByRole('button', { name: '지도에서 고르기' }).click();
  await page.getByRole('button', { name: '여기서 출발' }).click();
  await home();
  await expect(page.locator('.where').first()).not.toContainText('출발지 입력');
  expect(await page.evaluate(() => history.state.depth)).toBe(0);
});

test('찾는 도중에 그만두고 입력 화면으로 돌아간다', async ({ page }) => {
  await open(page);
  await choose(page, 0, '강남역');
  await choose(page, 1, '노원역');
  for (const way of ['단추', '기기'] as const) {
    // 탐색 장면은 몇 초면 끝난다. 느린 컴퓨터에서도 끝나기 전에 돌아가도록 단추가 보이는 순간 페이지 안에서 누른다.
    const stopped = page.evaluate((way) => new Promise<boolean>((done) => {
      const look = () => {
        const button = document.querySelector<HTMLElement>('.clock button');
        if (!button) return requestAnimationFrame(look);
        const { left, top, width, height } = button.getBoundingClientRect();
        const reachable = document.elementFromPoint(left + width / 2, top + height / 2) === button;
        if (way === '단추') button.click(); else history.back();
        done(reachable && button.textContent === '그만 찾기');
      };
      look();
    }), way);
    await page.getByRole('button', { name: '중간지점 찾기' }).click();
    expect(await stopped).toBe(true);
    await expect(heading(page, HOME)).toBeVisible();
    await expect(page.locator('.options')).toHaveCount(0);
  }
  // 그만둔 탐색의 결과가 나중에 나타나지 않는다.
  await page.waitForTimeout(5000);
  await expect(page.locator('.options')).toHaveCount(0);
});

/** 자동차가 섞인 결과 화면을 연다. */
async function openResult(page: Page) {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await open(page);
  await choose(page, 0, '강남역');
  await choose(page, 1, '노원역');
  await setMode(page, 1, '자동차');
  await find(page);
  return () => expect(page.getByRole('group', { name: '추천 장소' })).toBeVisible();
}

test('길찾기는 결과로, 길 안내는 길찾기로 돌아간다', async ({ page }) => {
  const result = await openResult(page), way = () => expect(heading(page, '길찾기')).toBeVisible();
  await both(page, () => page.getByRole('button', { name: '길 안내' }).click(), way, result);
  await page.getByRole('button', { name: '길 안내' }).click();
  await both(page, () => page.getByRole('button', { name: '길 안내 시작' }).click(), () => expect(page.locator('div.guide')).toBeVisible(), way, '안내 닫기');
});

test('주차장과 주변 보기는 결과로 돌아간다', async ({ page }) => {
  const result = await openResult(page);
  await both(page, () => page.locator('.park').click(), () => expect(heading(page, '주차장')).toBeVisible(), result);
  await both(page, () => page.getByRole('button', { name: '음식점', exact: true }).click(), () => expect(heading(page, /음식점/)).toBeVisible(), result);
  await expect(page.locator('.chips [aria-pressed=true]')).toHaveCount(0);
});

test('추천 기준은 결과로, 결과는 입력 화면으로 돌아간다', async ({ page }) => {
  const result = await openResult(page);
  await both(page, () => page.getByRole('button', { name: '추천 기준 알아보기' }).click(), () => expect(page.getByRole('heading', { name: '놀거리', exact: true })).toBeVisible(), result);
  await both(page, async () => { if (await page.locator('.options').count() === 0) await find(page); }, result, () => expect(heading(page, HOME)).toBeVisible());
});
