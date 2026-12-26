// The page in a phone-sized browser over test/bridge-server.mjs. node test/e2e.mjs <port> <folder for screenshots>
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
const [port = '4180', shots = '/tmp'] = process.argv.slice(2);
const url = `http://localhost:${port}`;
const browser = await chromium.launch();
const context = await browser.newContext({ viewport: { width: 393, height: 830 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true });
const page = await context.newPage();
const errors = [];
page.on('console', (m) => ['error', 'warning'].includes(m.type()) && errors.push(m.text()));
page.on('pageerror', (e) => errors.push(e.message));
const shot = (name) => page.screenshot({ path: `${shots}/${name}.png` });
const trades = async () => (await fetch(`${url}/t/log`)).json();
const toast = (text) => page.locator('#toast.show', { hasText: text }).waitFor({ timeout: 8000 });
const tab = (text) => page.locator('.panel .segments button', { hasText: text }).first().click();
const tool = (text) => page.locator('.bar-row button', { hasText: text }).first().click();
const frame = (text) => page.locator('.bar-row .frame', { hasText: new RegExp(`^${text}$`) }).click();
const mine = () => tool('اندیکاتورهای من');
/** The round buttons at the bottom left of the chart: the crosshair, and the jump to the live bar. */
const cross = () => page.locator('.chart-tools button[aria-label="نشانگر"]').click();
const live = () => page.locator('.chart-tools button[aria-label="رفتن به کندل زنده"]').click();
/** Every chart on the page, through the canvases it is drawn on: what a pixel test needs. */
const chartShot = (name) => page.locator('.chart').screenshot({ path: `${shots}/${name}.png` });
/** A finger held or moved on the page, as the phone sends it. */
const cdp = await context.newCDPSession(page);
const touch = (type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
const closeSheets = async () => { while (await page.locator('.sheet-back').count()) await page.evaluate(() => window.__back()); };
let step = '';
const test = async (name, run) => { step = name; await run(); console.log('ok  ', name); };

try {
  await fetch(`${url}/t/stop`, { method: 'POST' });
  await page.goto(url);
  await test('connects, with Persian digits in the login', async () => {
    const inputs = page.locator('form input');
    await inputs.nth(0).fill('۵۰۰۱۲۳۴');
    await inputs.nth(1).fill('secret');
    await inputs.nth(2).fill('Test-Demo');
    await page.locator('button[type=submit]').click();
    await page.locator('.chart canvas').first().waitFor({ timeout: 30000 });
    assert.equal((await (await fetch(`${url}/t/state`, { method: 'POST' })).json()).login, '5001234');
    await page.waitForTimeout(6000);
    await shot('1-chart');
  });
  await test('the trading panel opens from the button on the chart', async () => {
    assert.equal(await page.locator('.panel').isVisible(), false);
    await page.locator('.trade-open').click();
    await page.locator('.panel .trade.buy').waitFor();
    await page.waitForTimeout(500);
    await shot('2-panel');
  });
  await test('prices move', async () => {
    const price = page.locator('.panel .buy bdi');
    const before = await price.textContent();
    await page.waitForTimeout(2500);
    assert.notEqual(await price.textContent(), before);
  });
  await test('a wrong stop loss is caught, and a good order is sent once', async () => {
    const sheet = page.locator('.panel');
    const [volume, sl, tp] = [sheet.locator('.stepper input'), sheet.locator('.two input').nth(0), sheet.locator('.two input').nth(1)];
    await volume.fill('0.10');
    const ask = Number(await sheet.locator('.trade.buy bdi').textContent());
    await sl.fill((ask + 0.01).toFixed(5));
    await sheet.locator('.trade.buy').click();
    await toast('حد ضرر');
    assert.equal((await trades()).log.length, 0);
    await sl.fill((ask - 0.003).toFixed(5));
    await tp.fill((ask + 0.003).toFixed(5));
    await sheet.locator('.trade.buy').dblclick();
    await toast('انجام شد');
    await page.waitForTimeout(1500);
    await shot('2-order');
    const { positions, log } = await trades();
    assert.equal(log.length, 1);
    assert.equal(positions[0].volume, 0.1);
  });
  await test('a refusal is told in Persian', async () => {
    await fetch(`${url}/t/refuse`, { method: 'POST', body: JSON.stringify({ ok: false, code: '10019', error: 'There is not enough money.' }) });
    await page.locator('.panel .trade.sell').click();
    await toast('موجودی کافی نیست');
  });
  await test('a pending order is placed, changed and cancelled', async () => {
    const sheet = page.locator('.panel');
    await sheet.locator('.segments button', { hasText: /^لیمیت$/ }).click();
    const bid = Number(await sheet.locator('.trade.sell bdi').textContent());
    await sheet.locator('.fields input').first().fill((bid - 0.002).toFixed(5));
    await sheet.locator('.trade.buy').click();
    await toast('ثبت شد');
    await page.waitForTimeout(1000);
    await shot('3-lines');
    await tab('معامله‌ها');
    await page.waitForTimeout(300);
    await shot('4-trades');
    await page.locator('.item-main', { hasText: 'لیمیت' }).click();
    const manage = page.locator('.sheet').last();
    await manage.locator('input').first().fill((bid - 0.0025).toFixed(5));
    await manage.locator('.main').click();
    await toast('تغییر کرد');
    assert.equal((await trades()).orders[0].price, +(bid - 0.0025).toFixed(5));
    await page.locator('.item-main', { hasText: 'لیمیت' }).click();
    await page.locator('.sheet').last().locator('.danger').click();
    await toast('لغو شد');
    assert.equal((await trades()).orders.length, 0);
  });
  await test('a position is protected, partly closed, reversed and closed', async () => {
    await page.locator('.item-main', { hasText: 'خرید' }).click();
    const manage = page.locator('.sheet').last();
    await shot('5-manage');
    await manage.locator('input').nth(0).fill('');
    await manage.locator('.main').click();
    await toast('حد سود ثبت شد');
    assert.equal((await trades()).positions[0].sl, 0);
    await manage.locator('input').nth(2).fill('0.04');
    await manage.locator('.danger').click();
    await toast('0.04 لات بسته شد');
    assert.equal((await trades()).positions[0].volume, 0.06);
    await manage.locator('button', { hasText: 'معکوس کردن' }).click();
    await page.locator('.sheet').last().locator('.danger').click();
    await toast('معکوس شد');
    await page.waitForTimeout(300);
    await manage.locator('input').nth(2).fill('0.06');
    await manage.locator('.danger').click();
    await toast('معامله بسته شد');
    assert.equal((await trades()).positions.length, 0);
    await closeSheets();
  });
  await test('history opens, and the panel closes', async () => {
    await tab('تاریخچه');
    await page.locator('.panel', { hasText: 'معامله‌ای نیست' }).waitFor();
    await page.locator('.trade-open').click();
    assert.equal(await page.locator('.panel').isVisible(), false);
  });

  const write = async (code) => {
    await page.locator('.cm-content').click();
    await page.keyboard.press('Control+A');
    await page.keyboard.insertText(code);
    await page.locator('.editor .main').click();
  };
  const simple = (body, extra = '') => `defineIndicator({ id: 'x', name: 'Mine', placement: 'overlay', ${extra} plots: [{ key: 'v', title: 'V', color: '#ff00ff' }],\ncalculate({ bars, ta, mtf, chart }) {\n${body}\n} });`;
  const consoleText = page.locator('.editor .console');
  await test('a new indicator from the template runs', async () => {
    await mine();
    await shot('6-indicators');
    await page.locator('.sheet .main').click();
    await page.locator('.editor .main').click();
    await consoleText.locator('.ok').waitFor({ timeout: 10000 });
    await page.waitForTimeout(500);
    await shot('7-editor');
  });
  await test('an error is told with its line', async () => {
    await write(simple('const a = 1;\nreturn { v: nothing.close };'));
    await consoleText.locator('.error', { hasText: 'خط 4' }).waitFor({ timeout: 10000 });
    await write('defineIndicator({');
    await consoleText.locator('.error', { hasText: 'SyntaxError' }).waitFor({ timeout: 10000 });
  });
  await test('an indicator reaches neither the network nor MetaTrader', async () => {
    await write(simple(`const p = Object.getPrototypeOf(Object.getPrototypeOf(self));
      console.log('net', typeof fetch, typeof p.fetch, typeof XMLHttpRequest, typeof WebSocket, typeof importScripts, 'bridge', typeof Mt5Native, typeof window, typeof document);
      return { v: bars.close };`));
    await consoleText.locator('div', { hasText: 'net undefined undefined undefined undefined undefined bridge undefined undefined undefined' }).waitFor({ timeout: 10000 });
  });
  await test('one that never ends is stopped, and the page goes on', async () => {
    await write(simple('for (;;) {}'));
    await page.waitForTimeout(500);
    assert.equal(await page.evaluate(() => 1 + 1), 2);
    await consoleText.locator('.error', { hasText: 'longer than' }).waitFor({ timeout: 10000 });
  });
  await test('another timeframe is read', async () => {
    await write(simple(`console.log('h1', mtf['1h'].length > 10); return { v: ta.ema(bars.close, 20) };`, "timeframes: ['1h'],"));
    await consoleText.locator('div', { hasText: 'h1 true' }).waitFor({ timeout: 15000 });
    await closeSheets();
    await page.waitForTimeout(1500);
    await shot('8-own');
  });
  await test('the chart comes back as it was after the app restarts', async () => {
    await page.waitForTimeout(1500);
    await page.reload();
    await page.locator('.chart canvas').first().waitFor({ timeout: 30000 });
    await page.waitForTimeout(5000);
    await mine();
    assert.equal(await page.locator('.switch.on').count(), 2);
    await closeSheets();
    await shot('9-again');
  });
  await test('every timeframe loads', async () => {
    for (const tf of ['1m', '15m', '1h', '1d']) {
      await frame(tf);
      await page.waitForTimeout(2500);
      await shot(`tf-${tf}`);
    }
  });
  await test('the bar scrolls, and closes like a drawer', async () => {
    const row = page.locator('.bar-row');
    assert.ok(await row.evaluate((el) => el.scrollWidth > el.clientWidth * 2));
    await page.locator('.handle').click();
    assert.equal(await row.isVisible(), false);
    await shot('10-bar-closed');
    await page.locator('.handle').click();
    await row.waitFor();
    await frame('5m');
    await page.waitForTimeout(2000);
  });
  await test('a finger held on the chart pins nothing, with the crosshair on or off', async () => {
    const box = await page.locator('.chart').boundingBox();
    const [x, y] = [box.x + 150, box.y + 260];
    for (const crosshair of [false, true]) {
      if (crosshair) await cross();
      const before = await page.locator('.chart').evaluate((el) => el.querySelectorAll('*').length);
      await touch('touchStart', x, y);
      await page.waitForTimeout(1200);
      await shot(crosshair ? '12-held-crosshair' : '11-held');
      await touch('touchEnd');
      await page.waitForTimeout(300);
      // The chart draws the box on its canvas: the pictures of before, while and after tell; here, that nothing opened.
      assert.equal(await page.locator('.chart').evaluate((el) => el.querySelectorAll('*').length), before);
      await shot(crosshair ? '12-let-go-crosshair' : '11-let-go');
    }
    // The crosshair is on now: the chart holds still, and the live bar comes back only when asked.
    await page.waitForTimeout(1200);
    await live();
    await page.waitForTimeout(600);
    await shot('12b-live');
    await cross();
  });
  await test('the app\'s box indicator comes on and off, and its name has no input values', async () => {
    const name = () => page.locator('.tcw-ind-legend-name-text:visible').filter({ hasText: /^Box Break$/ });
    await mine();
    const item = page.locator('.item', { hasText: 'سقف‌شکن جعبه' });
    await item.locator('.switch').click();
    await closeSheets();
    await page.waitForTimeout(1500);
    assert.equal(await name().count(), 0);
    await mine();
    await item.locator('.switch').click();
    await closeSheets();
    // The legend names it by its short name alone: no input values after it.
    await name().first().waitFor({ timeout: 10000 });
    await page.waitForTimeout(1500);
    await shot('13-box-break');
  });
  await test('two and four charts', async () => {
    for (const [layout, count] of [['2x1', 2], ['2x2', 4]]) {
      await tool('چند نمودار');
      await shot('15-layouts');
      await page.locator(`[data-layout="${layout}"]`).click();
      await page.waitForTimeout(6000);
      assert.equal(await page.locator('.chart .tcw-grid-cell:visible').count(), count);
      await shot(`16-charts-${count}`);
    }
  });
  await test('they come back after the app restarts', async () => {
    await page.reload();
    await page.locator('.chart canvas').first().waitFor({ timeout: 30000 });
    await page.waitForTimeout(8000);
    assert.equal(await page.locator('.chart .tcw-grid-cell:visible').count(), 4);
    await shot('17-charts-again');
    await tool('چند نمودار');
    await page.locator('[data-layout="1x1"]').click();
    await page.waitForTimeout(2500);
    assert.equal(await page.locator('.chart .tcw-grid-cell:visible').count(), 1);
    await shot('18-one-again');
  });
  assert.deepEqual(errors, []);
  console.log('all passed');
} catch (error) {
  await shot('failed');
  console.log('FAIL', step, '\n', error.message, '\nconsole:', errors.slice(0, 10));
  process.exitCode = 1;
}
await browser.close();
