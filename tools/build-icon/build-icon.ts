/** apps/mobile/src/cat.ts의 그림 하나로 웹 아이콘, 안드로이드 아이콘, README의 캐릭터 시트를 만든다. */
import { readFileSync, writeFileSync } from 'node:fs';
import { chromium } from '@playwright/test';
import { ACCENT, cat, FUR, LINE, PINK, SQUEEZED, WALL, WALLS, type Pose } from '../../apps/mobile/src/cat.ts';

const app = new URL('../../apps/mobile/', import.meta.url), res = new URL('android/app/src/main/res/', app);
const svg = (clip = '') => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024">${clip}<g${clip ? ' clip-path="url(#round)"' : ''}>${WALL}${SQUEEZED}</g></svg>\n`;

/** 안드로이드 벡터에는 원과 네모가 없으므로 길로 바꾼다. */
function vector(drawing: string, note: string): string {
  const out = drawing.replace(/<(\/?)(\w+)([^>]*?)\/?>/g, (_, end: string, tag: string, rest: string) => {
    if (end) return '</group>\n';
    const a = Object.fromEntries([...rest.matchAll(/([\w-]+)="([^"]*)"/g)].map(([, k, v]) => [k, v])), n = (key: string) => Number(a[key] ?? 0);
    if (tag === 'g') {
      const [, x, y, turn, size] = a.transform.match(/translate\((\S+) (\S+)\) rotate\((\S+)\) scale\((\S+)\)/)!;
      return `<group android:translateX="${x}" android:translateY="${y}" android:rotation="${turn}" android:scaleX="${size}" android:scaleY="${size}">\n`;
    }
    const [rx, ry] = tag === 'circle' ? [n('r'), n('r')] : [n('rx'), n('ry')];
    const d = tag === 'path' ? a.d
      : tag === 'rect' ? `M${n('x')},${n('y')}h${n('width')}v${n('height')}h${-n('width')}Z`
      : `M${n('cx') - rx},${n('cy')}a${rx},${ry} 0 1,0 ${2 * rx},0a${rx},${ry} 0 1,0 ${-2 * rx},0Z`;
    const paint = [a.fill !== 'none' && `android:fillColor="${a.fill}"`, a.opacity && `android:fillAlpha="${a.opacity}"`, a.stroke && `android:strokeColor="${a.stroke}" android:strokeWidth="${a['stroke-width']}" android:strokeLineCap="round" android:strokeLineJoin="round"`];
    return `<path android:pathData="${d}" ${paint.filter(Boolean).join(' ')} />\n`;
  });
  // 가운데 72dp가 보이는 부분이다. 그 자리에 아이콘 한 장을 맞춘다.
  return `<?xml version="1.0" encoding="utf-8"?>\n<!-- ${note} tools/build-icon/build-icon.ts가 만든다. -->\n<vector xmlns:android="http://schemas.android.com/apk/res/android" android:width="108dp" android:height="108dp" android:viewportWidth="108" android:viewportHeight="108">\n<group android:translateX="18" android:translateY="18" android:scaleX="0.0703125" android:scaleY="0.0703125">\n${out}</group>\n</vector>\n`;
}

writeFileSync(new URL('public/icon.svg', app), svg('<clipPath id="round"><rect width="1024" height="1024" rx="230"/></clipPath>'));
writeFileSync(new URL('drawable/ic_launcher_background.xml', res), vector(WALL, '고양이가 들어간 두 벽.'));
writeFileSync(new URL('drawable/ic_launcher_foreground.xml', res), vector(SQUEEZED, '벽 사이로 나온 쏙이.'));

const POSES: [Pose, string, string][] = [
  ['wait', '기다려요', '먼저 와서 가운데에 앉아 있어요'], ['peek', '쏙', '만나는 곳 이름표 위로 고개를 내밀어요'], ['look', '찾아요', '모두에게 가까운 곳을 두리번거려요'],
  ['found', '왔다!', '도착하면 두 발을 들고 반겨요'], ['lost', '어라?', '길이나 장소를 못 찾았어요'], ['nap', '쿨쿨', '늦어도 괜찮아요. 한숨 자요'],
];
const chips = [[FUR, '흰 털'], [LINE, '먹색 선'], [ACCENT, '핀 무늬'], [PINK, '귀와 볼'], [WALLS[0], '왼쪽 벽'], [WALLS[1], '오른쪽 벽'], [WALLS[2], '틈']];
// 다른 크로미움을 쓰려면 CHROMIUM에 경로를 넣는다.
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM });
const small = await browser.newPage({ viewport: { width: 180, height: 180 } });
await small.setContent(`<body style="margin:0">${svg()}`);
await small.screenshot({ path: new URL('public/apple-touch-icon.png', app).pathname });
const sheet = await browser.newPage({ viewport: { width: 960, height: 900 }, deviceScaleFactor: 2 });
await sheet.setContent(`<style>
  body { margin: 0; padding: 44px; background: #f0f0ed; color: #1f2126; font: 16px/1.5 'Noto Sans KR', 'Noto Sans CJK KR', sans-serif; word-break: keep-all }
  header { display: grid; grid-template-columns: 240px 1fr; gap: 36px; align-items: center } header > svg { width: 240px; border-radius: 54px }
  h1 { margin: 0; font-size: 52px; line-height: 1.2 } p { margin: 8px 0 0 } b { display: block; font-size: 18px }
  main { display: grid; grid-template-columns: repeat(3, 1fr); gap: 16px; margin: 32px 0 } main div { padding: 16px; border-radius: 24px; background: #fff; text-align: center } main svg { width: 132px; height: 132px } main div:nth-child(even) { background: #222326; color: #e4e6ea }
  footer { display: flex; justify-content: space-between; font-size: 14px } i { display: block; width: 100px; height: 36px; border-radius: 12px; margin-bottom: 6px }
</style><header>${svg()}<div><h1>쏙이</h1><p style="font-size:20px">모두의 가운데에서 먼저 기다리는 흰 고양이</p><p>좁은 틈이면 어디든 쏙 들어가요. 누구 편도 들지 않고 딱 가운데에 앉아요. 말수는 적지만 반가우면 두 발을 번쩍 들어요. 이마에는 약속 장소를 가리키는 핀 무늬가 있어요.</p></div></header>
<main>${POSES.map(([pose, name, text]) => `<div>${cat(pose)}<b>${name}</b>${text}</div>`).join('')}</main>
<footer>${chips.map(([color, name]) => `<span><i style="background:${color}"></i>${name}<br>${color}</span>`).join('')}</footer>`);
await sheet.screenshot({ path: new URL('../../docs/readme/mascot.png', import.meta.url).pathname, fullPage: true });
await browser.close();
for (const file of ['public/icon.svg', 'android/app/src/main/res/drawable/ic_launcher_foreground.xml']) console.log(file, readFileSync(new URL(file, app)).length);
