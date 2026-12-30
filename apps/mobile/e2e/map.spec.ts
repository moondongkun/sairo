import { expect, test, type Page } from '@playwright/test';
import { choose, find, open, openMap } from './helpers';

/** 지도의 빈 곳을 길게 누른다. */
async function hold(page: Page, x: number, y: number): Promise<void> {
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.waitForTimeout(650);
  await page.mouse.up();
}
const heading = (page: Page, name: string) => page.getByRole('heading', { name, exact: true });

test('지도를 길게 눌러 바로 출발지로 넣는다', async ({ page }) => {
  await open(page);
  await choose(page, 0, '강남역');
  await page.waitForTimeout(1000);
  await hold(page, 150, 230);
  await expect(page.locator('.pin')).toBeVisible();
  const label = await page.locator('.panel h1').textContent();
  expect(label).toContain('근처');
  await page.getByRole('button', { name: '여기서 출발' }).click();
  await expect(page.locator('.where').nth(1)).toHaveText(label!);
  await expect(page.locator('.pin')).toHaveCount(0);

  // 자리가 다 찼으면 사람을 더한다. 뒤로 가면 아무것도 바뀌지 않는다.
  await page.waitForTimeout(1000);
  await hold(page, 120, 200);
  await page.goBack();
  await expect(page.locator('.people li')).toHaveCount(2);
  await hold(page, 120, 200);
  await page.getByRole('button', { name: '여기서 출발' }).click();
  await expect(page.locator('.people li')).toHaveCount(3);
});

test('지도를 움직이면 길게 누른 것으로 보지 않는다', async ({ page }) => {
  await openMap(page);
  await page.mouse.move(150, 200);
  await page.mouse.down();
  await page.mouse.move(210, 230, { steps: 6 });
  await page.waitForTimeout(650);
  await page.mouse.up();
  await expect(page.locator('.pin')).toHaveCount(0);
});

test('출발지 시트를 끌어내려 지도를 넓게 보고 다시 올린다', async ({ page }) => {
  await openMap(page);
  const panel = page.locator('.panel'), full = (await panel.boundingBox())!.height;
  const drag = async (dy: number) => {
    const box = (await panel.boundingBox())!, x = box.x + 80, y = box.y + 45;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x, y + dy, { steps: 6 });
    await page.mouse.up();
    await page.waitForTimeout(500);
  };
  await drag(160);
  await expect(page.locator('.people')).toBeHidden();
  expect((await panel.boundingBox())!.height).toBeLessThan(full / 2);
  await expect(heading(page, '어디서 출발하나요?')).toBeInViewport();
  await drag(-120);
  await expect(page.locator('.people')).toBeVisible();
  // 손잡이는 누르기만 해도 된다.
  await page.getByRole('button', { name: '접기' }).click();
  await expect(page.locator('.people')).toBeHidden();
});

test('찾는 기준과 놀거리를 설명한다', async ({ page }) => {
  await open(page);
  await expect(page.getByText('가장 오래 걸리는 사람의 시간을 줄여요.')).toBeVisible();
  await page.getByRole('radio', { name: '빠르게' }).check();
  await expect(page.getByText('모두의 이동시간을 합쳐서 줄여요.')).toBeVisible();
  await page.getByRole('button', { name: /놀거리 많은 곳을 먼저 추천해요/ }).click();
  await expect(page.getByText('만나서 함께 갈 만한 곳이에요.')).toBeVisible();
  await page.goBack();
  await expect(heading(page, '어디서 출발하나요?')).toBeVisible();
});

test('장소를 검색해 저장하고 길을 찾는다', async ({ page }) => {
  await open(page);
  await choose(page, 0, '구파발역');
  await page.getByRole('button', { name: '장소 검색' }).click();
  await page.getByRole('textbox', { name: '장소 이름' }).fill('홍대입구');
  await page.locator('.search li button').first().click();
  await expect(heading(page, '홍대입구역')).toBeVisible();
  await page.getByRole('button', { name: '저장', exact: true }).click();
  await expect(page.getByRole('button', { name: '저장됨' })).toBeVisible();

  await page.getByRole('button', { name: '길찾기' }).click();
  await expect(page.locator('.steps li').first()).toBeVisible();
  const times = page.locator('.segments small');
  for (const i of [0, 1, 2]) await expect(times.nth(i)).toContainText('분');
  await page.getByRole('radio', { name: /걷기/ }).check();
  await expect(page.getByText(/km예요/)).toBeVisible();
  await page.getByRole('button', { name: '출발과 도착 바꾸기' }).click();
  await expect(page.locator('.ends button').first()).toContainText('홍대입구역');

  // 뒤로 가기는 한 화면씩 돌아간다.
  await page.goBack();
  await expect(heading(page, '홍대입구역')).toBeVisible();
  await page.goBack();
  await expect(heading(page, '어디서 출발하나요?')).toBeVisible();
  await page.getByRole('button', { name: '장소 검색' }).click();
  await expect(page.getByRole('list', { name: '저장한 장소' })).toContainText('홍대입구역');
  await expect(page.getByRole('list', { name: '최근 검색' })).toContainText('구파발역');
});

test('추천 장소 주변의 가게를 보고 결과로 돌아온다', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await open(page);
  await choose(page, 0, '강남역');
  await choose(page, 1, '홍대입구역');
  await find(page);
  const name = await page.locator('.panel h1').textContent();
  await page.getByRole('button', { name: '카페', exact: true }).click();
  await expect(heading(page, '주변 카페')).toBeVisible();
  await expect(page.locator('.shops li').first()).toBeVisible({ timeout: 20_000 });
  const shop = await page.locator('.shops span').first().textContent();
  await page.locator('.shops button').first().click();
  await expect(heading(page, shop!)).toBeVisible();
  await page.goBack();
  await page.goBack();
  await expect(heading(page, name!)).toBeVisible();
  await expect(page.locator('.meeting')).toHaveText(name!);
  await page.getByRole('button', { name: '출발지 바꾸기' }).click();
  await expect(heading(page, '어디서 출발하나요?')).toBeVisible();
  await expect(page.locator('.meeting')).toHaveCount(0);
});

test('지도에서 거리를 잰다', async ({ page }) => {
  await open(page);
  await page.getByRole('button', { name: '지도 도구' }).click();
  await page.getByRole('button', { name: '거리 재기' }).click();
  await page.mouse.click(120, 250);
  await page.waitForTimeout(400);
  await page.mouse.click(260, 330);
  await expect(page.locator('.panel h1')).toContainText('km');
  await page.getByRole('button', { name: '하나 지우기' }).click();
  await expect(heading(page, '거리 재기')).toBeVisible();
});

test('주차장을 지도에 모두 보고, 눌러서 요금을 본다', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await openMap(page);
  const toggle = async () => {
    await page.getByRole('button', { name: '지도 도구' }).click();
    await page.getByRole('button', { name: '주차장', exact: true }).click();
  };
  await toggle();
  await expect(page.getByText('요금은 2시간 기준이에요')).toBeVisible();
  await page.getByRole('button', { name: '장소 검색' }).click();
  await page.getByRole('textbox', { name: '장소 이름' }).fill('종로3가역');
  await page.locator('.search li button').first().click();
  // 청계천 옆의 주차장은 종로3가역 표시에서 왼쪽 아래에 있다.
  await expect(async () => {
    const pin = (await page.locator('.pin').boundingBox({ timeout: 500 }))!;
    await page.mouse.click(pin.x + pin.width / 2 - 74, pin.y + pin.height + 167);
    await expect(page.locator('.lot')).toBeVisible({ timeout: 1000 });
  }).toPass({ timeout: 20_000 });
  await expect(page.locator('.lot')).toContainText('2시간18,000원');
  await expect(page.locator('.panel')).toContainText('주차장');
  // 다시 열어도 켜져 있고, 끌 수 있다.
  await openMap(page);
  await page.getByRole('button', { name: '지도 도구' }).click();
  const button = page.getByRole('button', { name: '주차장', exact: true });
  await expect(button).toHaveAttribute('aria-pressed', 'true');
  await button.click();
  await page.getByRole('button', { name: '지도 도구' }).click();
  await expect(button).toHaveAttribute('aria-pressed', 'false');
});

test('주차장 자료를 읽지 못하면 알리고 다시 끈다', async ({ page }) => {
  await page.route('**/data/parking.bin', (route) => route.abort());
  await openMap(page);
  await page.getByRole('button', { name: '지도 도구' }).click();
  await page.getByRole('button', { name: '주차장', exact: true }).click();
  await expect(page.getByText('주차장 자료를 읽지 못했어요')).toBeVisible();
  await page.getByRole('button', { name: '지도 도구' }).click();
  await expect(page.getByRole('button', { name: '주차장', exact: true })).toHaveAttribute('aria-pressed', 'false');
});

test('옆으로 미는 줄은 위아래로 흔들리지 않는다', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await open(page);
  const still = async (row: string) => {
    const at = page.locator(row);
    await expect(at).toBeVisible();
    expect(await at.evaluate((e) => { e.scrollTop = 20; return [e.scrollTop, e.scrollHeight - e.clientHeight, getComputedStyle(e).touchAction]; })).toEqual([0, 0, 'pan-x']);
  };
  await choose(page, 0, '강남역');
  await choose(page, 1, '홍대입구역');
  await find(page);
  await still('.chips');
  await still('.options');
  await page.locator('.times button').first().click();
  await still('.whose');
});
