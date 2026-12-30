import { expect, test } from '@playwright/test';
import { choose, find, open } from './helpers';

test('도로명주소를 여러 꼴로 적어도 찾고, 그곳에서 출발한다', async ({ page }) => {
  await open(page);
  await page.locator('.where').first().click();
  const box = page.getByRole('textbox', { name: '출발지 이름' }), first = page.getByRole('list', { name: '주소 검색 결과' }).getByRole('button').first();
  for (const text of ['진관4로 48-8', '진관4로48-8', '서울시 은평구 진관4로 48-8 101동']) {
    await box.fill(text);
    await expect(first).toContainText('진관4로 48-8');
    await expect(first).toContainText('은평구');
  }
  await first.click();
  await expect(page.locator('.where').first()).toContainText('진관4로 48-8');
  await choose(page, 1, '강남역');
  await find(page);
  await expect(page.locator('.times')).toContainText('진관4로 48-8');
});

test('없는 번호는 짐작한 위치라고 알린다', async ({ page }) => {
  await open(page);
  await page.locator('.where').first().click();
  const box = page.getByRole('textbox', { name: '출발지 이름' });
  await box.fill('은평구 진관4로 49');
  await expect(page.getByRole('list', { name: '주소 검색 결과' })).toContainText('이웃 번호로 짐작한 위치');
});

test('주소 자료를 읽지 못하면 알리고, 역 이름으로는 찾을 수 있다', async ({ page }) => {
  await page.route('**/data/address.bin', (route) => route.abort());
  await open(page);
  await page.locator('.where').first().click();
  await page.getByRole('textbox', { name: '출발지 이름' }).fill('진관4로 48-8');
  await expect(page.locator('section.search')).toContainText('주소 자료를 읽지 못했어요');
  await page.getByRole('textbox', { name: '출발지 이름' }).fill('강남역');
  await expect(page.getByRole('list', { name: '검색 결과', exact: true })).toContainText('강남역');
});

test('지번 주소로 찾고, 자료에 없는 번지는 알린다', async ({ page }) => {
  await open(page);
  await page.locator('.where').first().click();
  const box = page.getByRole('textbox', { name: '출발지 이름' }), hits = page.getByRole('list', { name: '주소 검색 결과' }), first = hits.getByRole('button').first();
  for (const text of ['봉천동 1658-1', '서울시 관악구 봉천동1658-1번지']) {
    await box.fill(text);
    await expect(first).toHaveText(/^봉천동 1658-1서울특별시 관악구$/);
  }
  await box.fill('관악구 봉천동 9999');
  await expect(first).toContainText('동네만 찾았어요');
  // 이름이 '로'로 끝나는 동의 지번
  await box.fill('종로구 세종로 211');
  await expect(hits).toContainText('서울특별시 종로구');
  await box.fill('봉천동 1658-1');
  await expect(first).toContainText('봉천동 1658-1');
  await first.click();
  await expect(page.locator('.where').first()).toContainText('봉천동 1658-1');
});

test('아파트와 건물 이름으로 찾고, 글자가 조금 틀려도 찾는다', async ({ page }) => {
  await open(page);
  await page.locator('.where').first().click();
  const box = page.getByRole('textbox', { name: '출발지 이름' }), first = page.getByRole('list', { name: '건물 검색 결과' }).getByRole('button').first(), unsure = page.getByText('비슷한 이름을 찾았어요');
  for (const text of ['센터스퀘어 서울대점', '관악구 센터스퀘어', '센터스퀘어서울대점 101동 1203호']) {
    await box.fill(text);
    await expect(first).toContainText('센터스퀘어 서울대점서울특별시 관악구 신림동, 신림로 99');
    await expect(unsure).toHaveCount(0);
  }
  await box.fill('센터스퀘어 사울대점');
  await expect(unsure).toBeVisible();
  await expect(first).toContainText('센터스퀘어 서울대점');
  await first.click();
  await expect(page.locator('.where').first()).toContainText('센터스퀘어 서울대점');
  await choose(page, 1, '강남역');
  await find(page);
});

test('역 이름을 조금 틀려도 비슷한 역을 보여준다', async ({ page }) => {
  await open(page);
  await page.locator('.where').first().click();
  await page.getByRole('textbox', { name: '출발지 이름' }).fill('사울대입구역');
  await page.getByRole('list', { name: '비슷한 역과 동네' }).getByRole('button', { name: /^서울대입구역/ }).click();
  await expect(page.locator('.where').first()).toContainText('서울대입구역');
});

test('건물 이름 자료를 읽지 못해도 주소와 역은 찾는다', async ({ page }) => {
  await page.route('**/data/names.bin', (route) => route.abort());
  await open(page);
  await page.locator('.where').first().click();
  const box = page.getByRole('textbox', { name: '출발지 이름' });
  await box.fill('센터스퀘어 서울대점');
  await expect(page.locator('section.search')).toContainText('주소 자료를 읽지 못했어요');
  await box.fill('진관4로 48-8');
  await expect(page.getByRole('list', { name: '주소 검색 결과' })).toContainText('진관4로 48-8');
});
