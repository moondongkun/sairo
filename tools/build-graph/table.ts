import { readFileSync } from 'node:fs';
import { inflateRawSync } from 'node:zlib';

export type Row = Record<string, string>;

/** 첫 줄이 열 이름인 CSV를 읽는다. 공공데이터는 UTF-8과 CP949가 섞여 있다. */
export const readCsv = (path: URL): Row[] => readCsvBytes(readFileSync(path));

export function readCsvBytes(bytes: Uint8Array): Row[] {
  let text: string;
  try { text = new TextDecoder('utf-8', { fatal: true }).decode(bytes); } catch { text = new TextDecoder('euc-kr').decode(bytes); }
  const rows: string[][] = [];
  let row: string[] = [], field = '', quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c !== '"') field += c;
      else if (text[i + 1] === '"') { field += '"'; i++; }
      else quoted = false;
    } else if (c === '"') quoted = true;
    else if (c === ',') { row.push(field); field = ''; }
    else if (c === '\n') { row.push(field.replace(/\r$/, '')); rows.push(row); row = []; field = ''; }
    else field += c;
  }
  if (field || row.length) { row.push(field); rows.push(row); }
  return toRows(rows);
}

/** 큰 CSV를 한 줄씩 읽는다. 칸 안의 줄바꿈은 없다고 본다. */
export function* readLines(bytes: Buffer): Generator<string[]> {
  for (let from = 0; from < bytes.length;) {
    let to = bytes.indexOf(10, from);
    if (to < 0) to = bytes.length;
    const line = bytes.toString('utf8', from, to).trim(), out: string[] = [];
    from = to + 1;
    if (!line) continue;
    for (let i = 0; i <= line.length;) {
      const quoted = line[i] === '"';
      let end = quoted ? line.indexOf('"', i + 1) : line.indexOf(',', i);
      while (quoted && line[end + 1] === '"') end = line.indexOf('"', end + 2);
      if (end < 0) end = line.length;
      out.push(line.slice(quoted ? i + 1 : i, end));
      i = end + (quoted ? 2 : 1);
    }
    yield out;
  }
}

/** 엑셀 파일의 첫 시트를 읽는다. */
export function readXlsx(path: URL): Row[] {
  const files = unzip(path, /sharedStrings|sheet1\.xml$/);
  const plain = (xml: string) => [...xml.matchAll(/<t[^>]*>([^<]*)<\/t>/g)].map((m) => m[1]).join('').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
  const shared = [...(files.get('xl/sharedStrings.xml')?.toString() ?? '').matchAll(/<si>([\s\S]*?)<\/si>/g)].map((m) => plain(m[1]));
  const rows: string[][] = [];
  for (const r of files.get('xl/worksheets/sheet1.xml')!.toString().matchAll(/<row[^>]*>([\s\S]*?)<\/row>/g)) {
    const row: string[] = [];
    for (const c of r[1].matchAll(/<c ([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const column = [...(c[1].match(/r="([A-Z]+)/)?.[1] ?? '')].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0) - 1;
      const value = c[2]?.match(/<v>([^<]*)<\/v>/)?.[1] ?? '';
      row[column < 0 ? row.length : column] = /t="s"/.test(c[1]) ? shared[+value] : /t="inlineStr"/.test(c[1]) ? plain(c[2] ?? '') : value;
    }
    rows.push(row);
  }
  return toRows(rows);
}

/** ZIP 안에서 이름이 맞는 파일을 꺼낸다. */
export function unzip(path: URL, wanted: RegExp): Map<string, Buffer> {
  const zip = readFileSync(path), files = new Map<string, Buffer>();
  let end = zip.length - 22;
  while (zip.readUInt32LE(end) !== 0x06054b50) end--;
  let p = zip.readUInt32LE(end + 16);
  for (let i = zip.readUInt16LE(end + 10); i > 0; i--) {
    const method = zip.readUInt16LE(p + 10), size = zip.readUInt32LE(p + 20), nameLen = zip.readUInt16LE(p + 28), at = zip.readUInt32LE(p + 42);
    const name = zip.toString('utf8', p + 46, p + 46 + nameLen);
    const start = at + 30 + zip.readUInt16LE(at + 26) + zip.readUInt16LE(at + 28), data = zip.subarray(start, start + size);
    if (wanted.test(name)) files.set(name, method ? inflateRawSync(data) : data);
    p += 46 + nameLen + zip.readUInt16LE(p + 30) + zip.readUInt16LE(p + 32);
  }
  return files;
}

function toRows([head, ...rows]: string[][]): Row[] {
  const names = head.map((h) => h.replace(/^\uFEFF/, '').trim());
  return rows.filter((r) => r.length > 1).map((r) => Object.fromEntries(names.map((n, i) => [n, (r[i] ?? '').trim()])));
}
