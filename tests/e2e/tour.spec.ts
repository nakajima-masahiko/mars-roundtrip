import { expect, test, type Page } from '@playwright/test';

const BASE = '?renderer=webgl&quality=low';

/** 画面に出たエラーを集める */
function watch(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  return errors;
}

/** 操作だけを確かめる試験では、画素を減らして、遅い機械でも動きが進むようにする */
const lighten = (page: Page) => page.evaluate(() => {
  const app = (window as any).__app;
  app.engine.ratio = 0.3;
  app.resize();
});

/** 各場面の代表的な時刻。暗転していないところを選ぶ */
const SCENES: [string, number[]][] = [
  ['地球周回軌道', [40]],
  ['地球出発', [75, 86, 93]],
  ['往路の航行', [115, 127, 140, 151, 162]],
  ['火星到着', [186, 180, 200, 222]],
  ['降下と着陸', [238, 246, 252, 264, 288]],
  ['火星滞在', [296, 306, 316, 325, 343, 361, 376, 384]],
  ['火星出発', [408, 432, 446]],
  ['復路と帰還', [466, 476, 490, 498, 530]],
];

for (const [name, times] of SCENES) {
  test(`${name}を描ける`, async ({ page }) => {
    const errors = watch(page);
    await page.goto(`${BASE}&shot=1`);
    await page.waitForFunction(() => '__app' in window);
    for (const t of times) {
      const spread = await page.evaluate(async (time) => {
        const app = (window as any).__app;
        await app.renderAt(time);
        const img = new Image();
        img.src = await app.capture();
        await img.decode();
        const c = document.createElement('canvas');
        c.width = 32;
        c.height = 18;
        const g = c.getContext('2d')!;
        g.drawImage(img, 0, 0, 32, 18);
        const d = g.getImageData(0, 0, 32, 18).data;
        const l: number[] = [];
        for (let i = 0; i < d.length; i += 4) l.push((d[i]! + d[i + 1]! + d[i + 2]!) / 3);
        return Math.max(...l) - Math.min(...l);
      }, t);
      // 真っ黒や一色の画面は失敗とみなす
      expect(spread, `${t}秒`).toBeGreaterThan(20);
    }
    expect(errors).toEqual([]);
  });
}

test('途中で開き直すと、続きから見られる', async ({ page }) => {
  const errors = watch(page);
  await page.goto(BASE);
  await page.locator('#start:enabled').click({ timeout: 60_000 });
  await page.evaluate(() => (window as any).__app.seek(75));
  await page.waitForFunction(() => localStorage.getItem('mars-at') !== null);
  await page.reload();
  await expect(page.locator('#start')).toBeEnabled({ timeout: 60_000 });
  await expect(page.locator('#resume')).toContainText('地球出発');
  await page.locator('#resume').click();
  expect(await page.evaluate(() => (window as any).__app.time)).toBeGreaterThan(74);
  await expect(page.locator('#now')).toContainText('地球出発');
  // 終わりの画面から場面を選ぶと、そこから再生が続く
  await page.evaluate(() => (window as any).__app.seek(540));
  await expect(page.locator('#outro')).toBeVisible({ timeout: 60_000 });
  await page.locator('#pick').click();
  await page.locator('#scenelist button', { hasText: '地球周回軌道' }).click();
  await expect(page.locator('#outro')).toBeHidden();
  expect(await page.evaluate(() => (window as any).__app.playing)).toBe(true);
  expect(errors).toEqual([]);
});

/** 再生中は数秒で操作部が隠れて更新も止まるので、一時停止して場面の名前を確かめる */
const expectScene = async (page: Page, title: string) => {
  await page.evaluate(() => { (window as any).__app.playing = false; });
  await expect(page.locator('#now')).toContainText(title, { timeout: 30_000 });
};

/** 場面が用意できて、描けるようになるまで待つ */
const arrive = (page: Page, t: number) => page.evaluate((time) => (window as any).__app.seek(time), t)
  .then(() => page.waitForFunction((time) => {
    const app = (window as any).__app;
    return app.time >= time && !app.waiting && Boolean(app.scenes.get(app.sceneId)?.ready);
  }, t, { timeout: 60_000 }));

test('先読みが済めば、公開の入れ替えや電波の途切れがあっても続きを見られる', async ({ page, context }) => {
  await page.goto(BASE);
  await page.locator('#start:enabled').click({ timeout: 60_000 });
  await lighten(page);
  await page.waitForSelector('html[data-stocked]', { state: 'attached', timeout: 60_000 });
  await context.setOffline(true);
  await page.waitForSelector('body.quiet', { timeout: 30_000 });
  await arrive(page, 408);
  await expect(page.locator('#fallback')).toBeHidden();
  await expectScene(page, '火星出発');
});

test('古い版のファイルが消えていたら、同じ所から新しい版で続ける', async ({ page }) => {
  // 公開の入れ替えで消えたファイルをまねる。開き直したあとは、新しい版なので読める
  let gone = true;
  await page.route(/assets\/departure-.*\.js/, (r) => (gone ? r.fulfill({ status: 404 }) : r.continue()));
  await page.goto(BASE);
  await page.locator('#start:enabled').click({ timeout: 60_000 });
  await lighten(page);
  page.once('framenavigated', () => { gone = false; });
  await page.evaluate(() => {
    (window as any).__old = true;
    (window as any).__app.seek(75);
  });
  await page.waitForFunction(() => {
    const app = (window as any).__app;
    return !(window as any).__old && app?.time >= 75 && !app.waiting && app.playing;
  }, null, { timeout: 60_000 });
  await expectScene(page, '地球出発');
  await expect(page.locator('#fallback')).toBeHidden();
});

test('素材の読み込みが何度か途切れても、あきらめずに続ける', async ({ page }) => {
  let left = 5;
  await page.route(/assets\/valles_height\.bin/, (r) => (left-- > 0 ? r.abort() : r.continue()));
  await page.goto(BASE);
  await page.locator('#start:enabled').click({ timeout: 60_000 });
  await lighten(page);
  await arrive(page, 186);
  expect(left).toBeLessThanOrEqual(0);
  await expect(page.locator('#fallback')).toBeHidden();
});

test('出発、一時停止、場面の移動、音の切り替えができる', async ({ page }) => {
  const errors = watch(page);
  await page.goto(BASE);
  await page.locator('#start:enabled').click({ timeout: 60_000 });
  await expect(page.locator('#intro')).toHaveClass(/gone/);
  await page.waitForFunction(() => (window as any).__app.time > 0.5);
  await page.keyboard.press(' ');
  await expect(page.locator('#play')).toHaveAttribute('aria-label', '再生');
  const saved = page.waitForEvent('download');
  await page.locator('#photo').click();
  expect((await saved).suggestedFilename()).toMatch(/^mars-1-0-\d\d\.jpg$/);
  await page.keyboard.press('Shift+ArrowRight');
  await expect(page.locator('#now')).toContainText('地球出発');
  await page.locator('#now').click();
  await expect(page.locator('#scenelist button')).toHaveCount(8);
  await expect(page.locator('#scenelist [aria-current]')).toContainText('地球出発');
  await page.locator('#story summary').click();
  await expect(page.locator('#story p').first()).toBeVisible();
  await page.locator('#scenelist button', { hasText: '地球周回軌道' }).click();
  await expect(page.locator('#scenes')).toBeHidden();
  await expect(page.locator('#now')).toContainText('地球周回軌道');
  await page.keyboard.press('m');
  await expect(page.locator('#sound')).toHaveAttribute('aria-pressed', 'true');
  expect(errors).toEqual([]);
});

test('スマートフォンで、端末を傾けて見回せる', async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 390, height: 760 }, hasTouch: true, isMobile: true });
  const page = await context.newPage();
  const errors = watch(page);
  // iPhone と同じように、許可を求める形にする
  await page.addInitScript(() => {
    (DeviceOrientationEvent as any).requestPermission = async () => 'granted';
    (window as any).lean = (alpha: number) => {
      clearInterval((window as any).leaning);
      (window as any).leaning = setInterval(() => dispatchEvent(new DeviceOrientationEvent('deviceorientation', { alpha, beta: 60, gamma: 0 })), 40);
    };
  });
  await page.goto(BASE);
  await page.locator('#start:enabled').click({ timeout: 60_000 });
  await page.waitForFunction(() => (window as any).__app.time > 0.3);
  await page.keyboard.press(' ');
  await lighten(page);
  await page.evaluate(() => (window as any).lean(10));
  await page.locator('#tilt').click();
  await expect(page.locator('#tilt')).toHaveAttribute('aria-pressed', 'true', { timeout: 30_000 });
  await page.evaluate(() => (window as any).lean(40));
  await page.waitForFunction(() => (window as any).__app.view.tilt.yaw > 0.2);
  expect(errors).toEqual([]);
  await context.close();
});

test('火星の基地を歩いて、旅に戻れる', async ({ page }) => {
  test.setTimeout(120_000);
  const errors = watch(page);
  // 操作部が並ぶ、横向きのスマートフォンほどの広さで確かめる
  await page.setViewportSize({ width: 640, height: 320 });
  await page.goto(`${BASE}&t=300`);
  await page.waitForFunction(() => (window as any).__app?.time > 300.1, null, { timeout: 60_000 });
  await lighten(page);
  await page.keyboard.press(' ');
  await page.locator('#now').click();
  await page.locator('#walk').click();
  await page.waitForFunction(() => (window as any).__app.walk, null, { timeout: 60_000 });
  const at = () => page.evaluate(() => { const w = (window as any).__app.walk; return { x: w.x, z: w.z, free: !w.ground.solid(w.x, w.z) }; });
  const from = await at();
  await page.keyboard.down('w');
  await expect.poll(async () => { const p = await at(); return Math.hypot(p.x - from.x, p.z - from.z); }, { timeout: 45_000 }).toBeGreaterThan(1);
  await page.keyboard.up('w');
  // どの場所に移っても、動ける位置に立つ
  for (const name of ['温室の中', '談話室', '氷の櫓', 'アンテナ', '着陸船', '基地の前']) {
    await page.locator('#spots button', { hasText: name }).click();
    expect((await at()).free, name).toBe(true);
  }
  await page.locator('#leave').click();
  await expect(page.locator('#stroll')).toBeHidden();
  await expect(page.locator('#play')).toBeVisible();
  expect(errors).toEqual([]);
});

test('基地の人に話しかけて、暮らしの話を聞ける', async ({ page }) => {
  test.setTimeout(120_000);
  const errors = watch(page);
  await page.setViewportSize({ width: 390, height: 700 });
  await page.goto(`${BASE}&t=300`);
  await page.waitForFunction(() => (window as any).__app?.time > 300.1, null, { timeout: 60_000 });
  await lighten(page);
  await page.keyboard.press(' ');
  await page.locator('#now').click();
  await page.locator('#walk').click();
  await page.waitForFunction(() => (window as any).__app.walk, null, { timeout: 60_000 });
  for (const [spot, people] of [['氷の櫓', ['ice']], ['アンテナ', ['radio']], ['温室の中', ['plant', 'medic']], ['談話室', ['captain', 'shogi', 'song', 'tea']]] as const) {
    await page.locator('#spots button', { hasText: spot }).click();
    await page.waitForFunction((id) => (window as any).__app.walk.folk.some((f: any) => f.id === id), people[0], { timeout: 30_000 });
    // 歩いて行ける所から、全員に話しかけられる
    const reached = await page.evaluate((ids) => {
      const w = (window as any).__app.walk, step = w.room ? 0.1 : 0.2, seen = new Set(['0,0']), queue = [[0, 0]], met = new Set();
      for (const [i, j] of queue) {
        const x = w.x + i! * step, z = w.z + j! * step;
        for (const f of w.folk) if (Math.hypot(f.x - x, f.z - z) < f.reach * 0.9) met.add(f.id);
        if (ids.every((id) => met.has(id)) || queue.length > 60_000) break;
        for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const k = `${i! + a!},${j! + b!}`;
          if (seen.has(k) || w.ground.solid(x + a! * step, z + b! * step)) continue;
          seen.add(k);
          queue.push([i! + a!, j! + b!]);
        }
      }
      return ids.filter((id) => met.has(id));
    }, [...people]);
    expect(reached, spot).toEqual([...people]);
  }
  await page.evaluate(() => {
    const w = (window as any).__app.walk, f = w.folk.find((p: any) => p.id === 'captain');
    w.x = f.x - 1;
    w.z = f.z + 0.6;
    w.yaw = Math.atan2(w.x - f.x, w.z - f.z);
  });
  await expect(page.locator('#call')).toHaveText('隊長に話しかける', { timeout: 30_000 });
  await page.locator('#call').click();
  await expect(page.locator('#talk h2')).toHaveText('隊長');
  await page.locator('#asks button', { hasText: '砂嵐' }).click();
  await expect(page.locator('#talkline')).toContainText('空気が薄い');
  await page.locator('#more').click();
  await expect(page.locator('#talkline')).toContainText('暗さ');
  await expect(page.locator('#asks .asked')).toHaveCount(1);
  await page.locator('#bye').click();
  await expect(page.locator('#talk')).toBeHidden({ timeout: 30_000 });
  await expect(page.locator('#leave')).toBeVisible();
  expect(errors).toEqual([]);
});

test('探査車を運転し、無人ヘリコプターを飛ばせる', async ({ page }) => {
  test.setTimeout(120_000);
  const errors = watch(page);
  await page.setViewportSize({ width: 640, height: 320 });
  await page.goto(`${BASE}&t=300`);
  await page.waitForFunction(() => (window as any).__app?.time > 300.1, null, { timeout: 60_000 });
  await lighten(page);
  await page.keyboard.press(' ');
  await page.locator('#visit').click();
  await page.waitForFunction(() => (window as any).__app.walk, null, { timeout: 60_000 });
  const at = () => page.evaluate(() => { const w = (window as any).__app.walk; return { free: !w.ground.solid(w.x, w.z) }; });
  // 探査車に乗って走り、降りる
  await page.locator('#board').click();
  await page.keyboard.down('w');
  await expect.poll(() => page.evaluate(() => (window as any).__app.walk.rover.speed), { timeout: 45_000 }).toBeGreaterThan(1);
  await page.keyboard.up('w');
  await page.locator('#ride button', { hasText: '運転席から見る' }).click();
  await page.locator('#ride button', { hasText: '降りる' }).click();
  expect(await page.evaluate(() => (window as any).__app.walk.seat)).toBeNull();
  expect((await at()).free).toBe(true);
  // 無人ヘリコプターで上がる
  await page.locator('#fly').click();
  const height = await page.evaluate(() => (window as any).__app.walk.drone.up);
  await page.keyboard.down(' ');
  await expect.poll(() => page.evaluate(() => (window as any).__app.walk.drone.up), { timeout: 45_000 }).toBeGreaterThan(height + 1);
  await page.keyboard.up(' ');
  await page.locator('#ride button', { hasText: '終える' }).click();
  expect((await at()).free).toBe(true);
  await page.locator('#leave').click();
  await expect(page.locator('#stroll')).toBeHidden();
  await expect(page.locator('#play')).toBeVisible();
  expect(errors).toEqual([]);
});

for (const [button, site, t, people] of [
  ['walkship', 'cruise', 135, ['sprout', 'writer', 'diners', 'runner', 'helm']],
  ['floatship', 'departure', 86, ['upside', 'window', 'water']],
  ['evaship', 'eva', 135, ['outside']],
] as const) test(`船の人と話せる（${site}）`, async ({ page }) => {
  test.setTimeout(120_000);
  const errors = watch(page);
  await page.setViewportSize({ width: 390, height: 700 });
  await page.goto(`${BASE}&t=${t}`);
  await page.waitForFunction((v) => (window as any).__app?.time > v, t + 0.1, { timeout: 60_000 });
  await lighten(page);
  await page.keyboard.press(' ');
  await page.evaluate((id) => document.getElementById(id)!.click(), button);
  await page.waitForFunction((v) => (window as any).__app.walk?.site === v && (window as any).__app.walk.folk.length, site, { timeout: 60_000 });
  // 立てる所から、全員に話しかけられる
  const met = await page.evaluate((ids) => {
    const w = (window as any).__app.walk, r = w.site === 'eva' ? 5 : 1.4;
    return ids.filter((who) => {
      const f = w.folk.find((q: any) => q.id === who);
      for (let i = 0; i < 32; i++) {
        const a = (i / 32) * Math.PI * 2, x = f.x + Math.cos(a) * r, z = f.z + Math.sin(a) * r;
        if (w.site === 'cruise' ? w.ground.solid(x, z) : w.site === 'eva' ? x > -4 || z < f.z : Math.abs(x) > 0.85) continue;
        Object.assign(w, { x, z, y: w.floating ? f.face[1] : w.y, vx: 0, vz: 0, pitch: 0, yaw: Math.atan2(x - f.x, z - f.z) });
        if (w.near?.id === who) return true;
      }
      return false;
    });
  }, [...people]);
  expect(met).toEqual([...people]);
  // 最後の人と、実際に話す
  await page.locator('#call').click();
  await expect(page.locator('#talk')).toBeVisible();
  expect(await page.evaluate(() => (window as any).__app.walk.friend)).toBe(people.at(-1));
  await page.locator('#asks button').first().click();
  await page.locator('#more').click();
  await expect(page.locator('#asks .asked')).toHaveCount(1);
  await page.locator('#bye').click();
  await expect(page.locator('#talk')).toBeHidden();
  expect(errors).toEqual([]);
});

test('船の居住区を歩いて、旅に戻れる', async ({ page }) => {
  test.setTimeout(120_000);
  const errors = watch(page);
  await page.setViewportSize({ width: 640, height: 320 });
  await page.goto(`${BASE}&t=135`);
  await page.waitForFunction(() => (window as any).__app?.time > 135.1, null, { timeout: 60_000 });
  await lighten(page);
  await page.keyboard.press(' ');
  await page.locator('#visit').click();
  await page.waitForFunction(() => (window as any).__app.walk, null, { timeout: 60_000 });
  for (const name of ['食卓', '菜園', '机', '運動の場所', '通路']) {
    await page.locator('#spots .deck', { hasText: name }).click();
    expect(await page.evaluate(() => { const w = (window as any).__app.walk; return w.ground.solid(w.x, w.z); }), name).toBe(false);
  }
  await page.locator('#leave').click();
  await expect(page.locator('#play')).toBeVisible();
  expect(errors).toEqual([]);
});

test('重さのない船内と、船の外を漂える', async ({ page }) => {
  test.setTimeout(120_000);
  const errors = watch(page);
  await page.setViewportSize({ width: 640, height: 320 });
  await page.goto(`${BASE}&t=86`);
  await page.waitForFunction(() => (window as any).__app?.time > 86.1, null, { timeout: 60_000 });
  await lighten(page);
  await page.keyboard.press(' ');
  // 重さのない通路では、押した向きへ流れる
  await page.locator('#now').click();
  await page.locator('#floatship').click();
  await page.waitForFunction(() => (window as any).__app.walk?.site === 'departure', null, { timeout: 60_000 });
  const z = await page.evaluate(() => (window as any).__app.walk.z);
  await page.keyboard.down('w');
  await expect.poll(() => page.evaluate(() => (window as any).__app.walk.z), { timeout: 45_000 }).toBeGreaterThan(z + 0.3);
  await page.keyboard.up('w');
  await page.locator('#leave').click();
  // 船の外を飛ぶ
  await page.locator('#now').click();
  await page.locator('#evaship').click();
  await page.waitForFunction(() => (window as any).__app.walk?.site === 'eva', null, { timeout: 60_000 });
  await page.locator('#spots .eva', { hasText: '回る輪' }).click();
  await page.locator('#leave').click();
  await expect(page.locator('#play')).toBeVisible();
  expect(errors).toEqual([]);
});
