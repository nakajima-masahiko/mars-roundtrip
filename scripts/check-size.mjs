// 計画書 第6章の転送量の上限を確かめる: 最初の場面まで 8 MB、全体で 60 MB
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';

const root = new URL('../dist', import.meta.url).pathname;
const files = readdirSync(root, { recursive: true }).map(String).filter((f) => statSync(join(root, f)).isFile());
const raw = (f) => statSync(join(root, f)).size;
const sent = (f) => (/\.(js|css|html)$/.test(f) ? gzipSync(readFileSync(join(root, f))).length : raw(f));
const MB = 1024 * 1024;

const FIRST = ['earth_day.jpg', 'earth_mask.jpg', 'stars.bin', 'milkyway.jpg'].map((f) => `assets/${f}`);
const missing = FIRST.filter((f) => !files.includes(f));
if (missing.length) throw new Error(`最初の場面の素材がありません: ${missing.join(', ')}`);
// 場面ごとのコードも含めて多めに見積もる
const first = [...FIRST, ...files.filter((f) => /\.(js|css|html)$/.test(f))].reduce((s, f) => s + sent(f), 0);
const total = files.reduce((s, f) => s + raw(f), 0);
console.log(`最初の場面まで ${(first / MB).toFixed(2)} MB / 8 MB、全体 ${(total / MB).toFixed(2)} MB / 60 MB`);
if (first > 8 * MB || total > 60 * MB) {
  console.error('転送量の上限を超えています');
  process.exit(1);
}
