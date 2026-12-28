import { expect, test, type Page } from '@playwright/test';
import { choose, find, open } from './helpers';

/** 화면에 보이는 글자의 대비를 재서 기준보다 낮은 것을 돌려준다. 시트 뒤는 그 테마의 지도 색으로 본다. */
const weak = (page: Page, least: number) => page.evaluate((least) => {
  type C = [number, number, number, number];
  const parse = (c: string): C => { const n = c.match(/[\d.]+/g)!.map(Number); return [n[0], n[1], n[2], n[3] ?? 1]; };
  const over = (a: C, b: C): C => [0, 1, 2].map((i) => a[i] * a[3] + b[i] * (1 - a[3])).concat(1) as C;
  const light = (c: C) => [0.2126, 0.7152, 0.0722].reduce((s, w, i) => { const v = c[i] / 255; return s + w * (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4); }, 0);
  const map = parse(getComputedStyle(document.querySelector('.map')!).backgroundColor);
  const out: string[] = [];
  for (const el of document.querySelectorAll<HTMLElement>('#root *')) {
    const text = [...el.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent!.trim()).join('');
    const style = getComputedStyle(el);
    if (!text || el.closest('.map, svg, :disabled') || !el.checkVisibility() || parseFloat(style.fontSize) === 0) continue;
    const layers: C[] = [];
    for (let p: HTMLElement | null = el; p && p.id !== 'root'; p = p.parentElement) layers.push(parse(getComputedStyle(p).backgroundColor));
    const back = layers.reverse().reduce((under, c) => over(c, under), map);
    const [a, b] = [light(over(parse(style.color), back)), light(back)].sort((x, y) => y - x), ratio = (a + 0.05) / (b + 0.05);
    if (ratio < least) out.push(`${text.slice(0, 20)} ${ratio.toFixed(2)}`);
  }
  return out;
}, least);

for (const scheme of ['light', 'dark'] as const) for (const high of [false, true]) {
  test(`글자 대비가 충분하다 (${scheme}${high ? ', 고대비' : ''})`, async ({ page }) => {
    const least = high ? 7 : 4.5, check = async () => { await page.waitForTimeout(300); expect(await weak(page, least)).toEqual([]); };
    await page.emulateMedia({ colorScheme: scheme, reducedMotion: 'reduce', contrast: high ? 'more' : 'no-preference' });
    await open(page);
    await choose(page, 0, '강남역');
    await choose(page, 1, '홍대입구역');
    await check();
    await page.getByRole('button', { name: '설정' }).click();
    await expect(page.getByRole('switch', { name: '고대비' })).toBeChecked({ checked: high });
    await check();
    await page.getByRole('button', { name: '추천 기준 알아보기' }).click();
    await check();
    await page.goBack();
    await page.goBack();
    await find(page);
    await check();
    // 고대비에서는 색 말고 번호로도 사람을 구분한다.
    expect(await page.locator('.times em').nth(1).evaluate((el) => getComputedStyle(el, '::after').content)).toBe(high ? '"2"' : 'none');
    await page.locator('.times button').first().click();
    await expect(page.locator('.steps li').first()).toBeVisible();
    await check();
  });
}
