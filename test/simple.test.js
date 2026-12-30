'use strict';
// 簡單版（SQLite、只在店內使用）與設定指令的測試，不需要 PostgreSQL。
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { fork, spawnSync } = require('node:child_process');
const { once } = require('node:events');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { SqliteStorage } = require('../storage-sqlite');
const { openPage } = require('./page');
const { downgrade } = require('./old-file');
const { COUNTED, MONTH_END, fillOldOrders, checkPartialSave, checkReports, checkByNumber, checkOnlyTouched, loaded, contents } = require('./old-orders');
const root = path.join(__dirname, '..');
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a2uoAAAAASUVORK5CYII=', 'base64');

test('simple version keeps everything in one SQLite file and serves the shop only', { timeout: 120000 }, async t => {
  const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'breakfast-simple-test-'));
  const folder = path.join(scratch, 'shop');
  const dataFile = path.join(folder, 'shop.db');
  const uploads = path.join(scratch, 'uploads');
  const processes = new Set();
  let app;
  const environment = overrides => ({
    ...process.env, NODE_ENV: 'test', PORT: '0', DATABASE_URL: '', STORAGE: 'sqlite', LAN: '', RENDER: '', DATA_FILE: dataFile,
    LEGACY_DATA_FILE: path.join(scratch, 'absent.json'), UPLOAD_DIR: uploads, BOSS_PASSWORD: 'testboss1234', ...overrides,
  });
  const options = (overrides, execArgv = []) => ({ cwd: root, env: environment(overrides), execArgv: ['--require', path.join(__dirname, 'clock.cjs'), ...execArgv], stdio: ['ignore', 'ignore', 'pipe', 'ipc'] });
  async function start(overrides = {}, execArgv = []) {
    const child = fork(path.join(root, 'server.js'), [], options(overrides, execArgv));
    processes.add(child);
    let diagnostic = '';
    child.stderr.on('data', b => { diagnostic += b; });
    const ready = await new Promise((resolve, reject) => {
      child.once('message', resolve);
      child.once('exit', code => reject(new Error(`測試服務未能啟動 (${code})：${diagnostic}`)));
    });
    return { child, host: ready.host, url: `http://127.0.0.1:${ready.port}` };
  }
  async function stop(instance) {
    if (instance.child.exitCode !== null || instance.child.signalCode) return;
    const exited = once(instance.child, 'exit');
    instance.child.kill();
    await exited;
  }
  // 預期啟動失敗：回傳結束代碼與錯誤訊息
  async function failToStart(overrides) {
    const child = fork(path.join(root, 'server.js'), [], options(overrides));
    processes.add(child);
    let message = '';
    child.stderr.on('data', b => { message += b; });
    child.once('message', () => child.kill());
    const [code] = await once(child, 'close');
    return { code, message };
  }
  async function api(route, { cookie, body, method = body === undefined ? 'GET' : 'POST', status = 200, instance = app } = {}) {
    const response = await fetch(instance.url + route, {
      method, headers: { ...(cookie ? { Cookie: cookie } : {}), ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }), signal: AbortSignal.timeout(30000),
    });
    const value = await response.json();
    assert.equal(response.status, status, `${method} ${route}: ${JSON.stringify(value)}`);
    return { value, cookie: response.headers.get('set-cookie')?.split(';')[0] };
  }
  const login = async (instance = app) => (await api('/api/login', { instance, body: { username: 'boss', password: 'testboss1234' } })).cookie;
  // 網站停止後直接讀檔，確認真的存進去了
  async function saved(file = dataFile) {
    const storage = new SqliteStorage({ file });
    await storage.initialize();
    try { return await storage.load(); } finally { await storage.close(); }
  }
  t.after(async () => {
    for (const child of processes) if (child.exitCode === null && !child.signalCode) { const exit = once(child, 'exit'); child.kill(); await exit; }
    fs.rmSync(scratch, { recursive: true, force: true });
  });

  let boss;
  const tea = { type: 'item', ref: 4, qty: 2, choices: { '冰塊': ['少冰'], '甜度': ['無糖'] } };
  const counter = overrides => ({ items: [tea], dining: '外帶', payMethod: '現金', cashReceived: 100, ...overrides });

  await t.test('starts without a database server and keeps orders and photos in one file', async () => {
    app = await start();
    assert.equal(app.host, '127.0.0.1', '預設只有這台電腦連得到');
    assert.equal((await api('/healthz')).value.status, 'ok');
    assert.equal((await api('/api/menu')).value.menu.length, 6);
    boss = await login();
    await api('/api/boss/settings', { cookie: boss, method: 'PUT', body: { open: '00:00', close: '23:59', accepting: true, pointRate: 30, slotCapacity: 4 } });
    const sold = (await api('/api/pos/orders', { cookie: boss, body: counter({ remark: '分開裝' }), status: 201 })).value;
    const photo = (await api('/api/boss/upload', { cookie: boss, body: { dataUrl: 'data:image/png;base64,' + PNG.toString('base64') } })).value;
    await stop(app);
    assert.deepEqual(fs.readdirSync(folder), ['shop.db'], '關閉後只有一個檔案，複製它就是備份');
    app = await start();
    const [order] = (await api('/api/boss/orders', { cookie: boss })).value;
    assert.deepEqual([order.number, order.total, order.cashReceived, order.remark, order.rated], [sold.number, 50, 100, '分開裝', false]);
    const response = await fetch(app.url + photo.url);
    assert.equal(response.headers.get('content-type'), 'image/png');
    assert.deepEqual(Buffer.from(await response.arrayBuffer()), PNG);
  });

  await t.test('customers have no page, no account and no way to order', async () => {
    const front = await fetch(app.url + '/', { redirect: 'manual' });
    assert.deepEqual([front.status, front.headers.get('location')], [302, '/pos']);
    await api('/api/register', { body: { username: 'student', password: 'student1234', name: '測試同學' }, status: 403 });
    await api('/api/orders', { cookie: boss, body: { items: [tea], pickupTime: '09:00' }, status: 403 });
    assert.equal((await fetch(app.url + '/auth/github')).status, 403);
    await api('/api/login', { body: { username: 'demo', password: 'demo1234' }, status: 401 });
    const page = await (await fetch(app.url + '/boss')).text();
    assert.doesNotMatch(page, /顧客頁<\/a>/);
    assert.match(page, /櫃檯 POS<\/a>/);
  });

  await t.test('simultaneous counter orders get different numbers', async () => {
    const orders = await Promise.all([1, 2, 3].map(() => api('/api/pos/orders', { cookie: boss, body: counter(), status: 201 })));
    assert.deepEqual(orders.map(o => o.value.number).sort(), ['A02', 'A03', 'A04']);
  });

  await t.test('confirming the same counter payment twice keeps one order', async () => {
    const count = async () => (await api('/api/boss/orders', { cookie: boss })).value.length;
    const before = await count();
    const requestKey = '12'.repeat(16);
    await api('/api/pos/orders', { cookie: boss, body: counter({ requestKey, cashReceived: 1 }), status: 400 });
    const first = (await api('/api/pos/orders', { cookie: boss, body: counter({ requestKey }), status: 201 })).value;   // 收款不足被退回後，同一張可以再送
    const again = (await api('/api/pos/orders', { cookie: boss, body: counter({ requestKey, cashReceived: 500 }) })).value;
    assert.deepEqual([again.id, again.number, again.cashReceived, again.repeated], [first.id, first.number, 100, true]);
    assert.equal(await count(), before + 1);
  });

  await t.test('a rejected request leaves the file untouched', async () => {
    const before = fs.readFileSync(dataFile);
    await api('/api/pos/orders', { cookie: boss, body: counter({ cashReceived: 1 }), status: 400 });
    await api('/api/boss/settings', { cookie: boss, method: 'PUT', body: { open: '10:00', close: '09:00', accepting: true, pointRate: 30 }, status: 400 });
    assert.ok(before.equals(fs.readFileSync(dataFile)));
    await stop(app);
  });

  await t.test('takes over data.json once, keeps the original and totals the daily bill', async () => {
    // 模擬舊的 JSON 版：有顧客、線上訂單、昨天的訂單、舊格式的選項與資料夾裡的照片
    const state = await saved();
    const base = state.orders[0];
    const at = '2030-01-01T00:00:00.000Z';
    state.users.push({ ...state.users[0], id: 2, username: 'student', name: '測試同學', role: 'customer', points: 7 });
    const online = { source: undefined, dining: undefined, payMethod: undefined, cashReceived: undefined, userId: 2, customerName: '測試同學', pickupTime: '09:00' };
    state.orders = [
      { ...base, ...online, id: 1, number: 'A01', status: '已接單' },
      { ...base, ...online, id: 2, number: null, status: '已取消' },
      { ...base, id: 3, number: 'A02', status: '已取餐', createdAt: at },
      { ...base, id: 4, number: 'A03', status: '已接單', payMethod: '行動支付', cashReceived: undefined },
      { ...base, id: 5, number: 'A77', status: '已取餐', date: '2029-12-31' },
    ];
    state.menu[0].options = ['原味', '加辣'];
    delete state.menu[0].groups;
    delete state.sessions;
    delete state.settings.slotCapacity;
    const legacy = path.join(scratch, 'data.json');
    const photo = 'a'.repeat(24) + '.png';
    fs.writeFileSync(legacy, JSON.stringify(state));
    fs.writeFileSync(path.join(uploads, photo), PNG);
    const original = fs.readFileSync(legacy, 'utf8');
    const overrides = { DATA_FILE: path.join(scratch, 'moved', 'shop.db'), LEGACY_DATA_FILE: legacy };
    app = await start(overrides);
    boss = await login();
    assert.equal((await api('/api/menu')).value.menu[0].groups[0].choices[1].label, '加辣');
    assert.deepEqual(Buffer.from(await (await fetch(`${app.url}/uploads/${photo}`)).arrayBuffer()), PNG);
    await api('/api/login', { body: { username: 'student', password: 'testboss1234' }, status: 403 });

    await api('/api/boss/daily-bill', { status: 401 });
    const bill = (await api('/api/boss/daily-bill', { cookie: boss })).value;
    assert.deepEqual([bill.date, bill.readAt, bill.printedBy, bill.open, bill.close], ['2030-01-01', at, '老闆', '00:00', '23:59']);
    assert.deepEqual(bill.orders.map(o => o.status), ['已接單', '已取消', '已取餐', '已接單']);   // 依下單順序，不含昨天的
    const s = bill.summary;
    assert.deepEqual([s.online, s.cash, s.mobile], [{ orders: 1, revenue: 50 }, { orders: 1, revenue: 50 }, { orders: 1, revenue: 50 }]);
    assert.deepEqual(s.unpicked, { orders: 2, revenue: 100 });
    assert.deepEqual(s.onlineUnpaid, { orders: 1, revenue: 50 });
    // 舊的線上訂單沒有內用外帶與付款方式，畫面照常顯示
    const screen = async (route, place) => (await openPage(route, { url: app.url, cookie: boss })).html(place);
    for (const html of [await screen('/bill', '#bill'), await screen('/boss', '#lMaking')]) {
      assert.match(html, /測試同學|線上/);
      assert.doesNotMatch(html, /undefined|null/);
    }
    assert.deepEqual([s.orders, s.portions, s.subtotal, s.pointsUsed, s.revenue], [3, 6, 150, 0, 150]);
    assert.deepEqual([s.pending, s.cancelled, s.rejected], [0, 1, 0]);
    assert.deepEqual(bill.items, [{ name: '奶茶', qty: 6, revenue: 150 }]);

    await api('/api/pos/orders', { cookie: boss, body: counter(), status: 201 });
    await stop(app);
    app = await start(overrides);   // 第二次啟動不可再匯入一次
    assert.equal((await api('/api/boss/orders', { cookie: boss })).value.length, 5);
    const move = (body, status) => api('/api/boss/orders/1/status', { cookie: boss, body, status });
    await move({ status: '製作完成' });
    await move({ status: '已取餐' }, 400);
    await move({ status: '已取餐', payMethod: '現金' });
    const settled = (await api('/api/boss/daily-bill', { cookie: boss })).value.summary;
    assert.deepEqual([settled.onlineCash, settled.onlineUnpaid], [{ orders: 1, revenue: 50 }, { orders: 0, revenue: 0 }]);
    await stop(app);
    assert.equal(fs.readFileSync(legacy, 'utf8'), original);
    const kept = await saved(overrides.DATA_FILE);
    assert.equal(kept.orders[0].payMethod, '現金');
    assert.equal(kept.users[1].points, 8, '會員的 7 點保留，取餐再得 1 點，之後可以搬到資料庫版');
  });

  await t.test('adds the new columns to a file from the previous version and keeps everything in it', async () => {
    const file = path.join(scratch, 'previous.db');
    fs.copyFileSync(path.join(scratch, 'moved', 'shop.db'), file);
    const before = await saved(file);
    downgrade(file);
    app = await start({ DATA_FILE: file });
    await stop(app);
    assert.deepEqual(await saved(file), before);
    // 升級後可以把以前的線上訂單標記為未取餐
    const order = before.orders.find(o => o.source === 'online' && o.status === '已取餐');
    const storage = new SqliteStorage({ file });
    await storage.initialize();
    await storage.transaction(async () => { const state = await storage.load(), next = structuredClone(state); Object.assign(next.orders.find(o => o.id === order.id), { status: '已接單', payMethod: undefined }); await storage.save(null, next, state); });
    await storage.close();
    app = await start({ DATA_FILE: file });
    boss = await login();
    const changed = once(app.child, 'message');
    app.child.send({ clock: '2030-01-01T01:30:00.000Z' });   // 09:30，取餐時間 09:00
    await changed;
    await api(`/api/boss/orders/${order.id}/no-show`, { cookie: boss, body: {} });
    assert.equal((await api('/api/boss/daily-bill', { cookie: boss })).value.summary.noShow, 1);
    const markup = await (await fetch(app.url + '/boss')).text();
    assert.ok(!/id="blockPanel"|=== 'settings'\) loadBlocked/.test(markup), '簡單版沒有線上點餐，不顯示暫停名單');
    const { html } = await openPage('/boss', { url: app.url, cookie: boss, now: '2030-01-01T01:30:00.000Z' });
    assert.match(html('#lDone'), /未取餐/);
    await stop(app);
    const missed = (await saved(file)).orders.find(o => o.id === order.id);
    assert.deepEqual([missed.status, missed.noShowAt], ['已取消', '2030-01-01T01:30:00.000Z']);
  });

  await t.test('bill page is served and linked from the boss page and the POS', async () => {
    app = await start();
    const page = async route => { const response = await fetch(app.url + route); assert.equal(response.status, 200, route); return response.text(); };
    assert.match(await page('/bill'), /列印時間/);
    assert.match(await page('/boss'), /href="\/bill"/);
    assert.match(await page('/pos'), /href="\/bill"/);
    await stop(app);
  });

  await t.test('a page refused live updates tries again later, waiting longer each time', async () => {
    const shop = await start({ DATA_FILE: path.join(scratch, 'refused.db') });
    const page = await openPage('/boss', { url: shop.url, cookie: await login(shop) });
    // 被伺服器拒絕（429 或 503）後，過幾秒才會再連
    const refused = async () => {
      const { length } = page.streams;
      await page.streams.at(-1).refuse();
      await page.back(false);   // 瀏覽器可能等到連線被拒絕，才說頁面第一次載入完成
      assert.equal(page.streams.length, length, '頁面載入完成時不可以馬上重連');
      for (let seconds = 1; seconds <= 60; seconds++) {
        await page.wait(1);
        if (page.streams.length > length) return seconds;
      }
      assert.fail('等了一分鐘都沒有重連');
    };
    const waits = [];
    for (let i = 0; i < 6; i++) waits.push(await refused());
    assert.ok(waits[0] > 1 && waits[0] <= 10, `過幾秒就要再試：${waits}`);
    assert.ok(waits[0] < waits[1] && waits[1] < waits[2], `間隔要逐次拉長：${waits}`);
    // 接上後重新計算；很多人同時被拒絕時，再連的時間要錯開
    const next = async random => {
      await page.streams.at(-1).accept();
      await page.run(`Math.random = () => ${random}`);
      return refused();
    };
    const [early, late] = [await next(0), await next(0.9)];
    assert.ok(early < late && late <= 10, `${early} 秒、${late} 秒`);
    await stop(shop);
  });

  await t.test('every page catches up on what it missed once live updates are back', async () => {
    const shop = await start({ DATA_FILE: path.join(scratch, 'missed.db') });
    const cookie = await login(shop);
    const sell = async () => (await api('/api/pos/orders', { instance: shop, cookie, body: counter(), status: 201 })).value.number;
    const soldOut = value => api('/api/boss/menu/6/soldout', { instance: shop, cookie, body: { soldOut: value } });
    for (const [route, place, menu] of [['/boss', '#lMaking', '#menuTable'], ['/pos', '#todayList', '#pgrid'], ['/bill', '#bill']]) {
      const page = await openPage(route, { url: shop.url, cookie, now: '2030-01-01T00:00:00.000Z' });
      const stream = () => page.streams.at(-1), shows = number => page.html(place).includes(number);
      await stream().accept();
      await stream().refuse();
      const refused = await sell();
      await soldOut(true);
      await page.wait(60);
      await stream().accept();
      assert.ok(shows(refused), `${route} 被拒絕後重新接上，要補上這段時間的訂單`);
      if (menu) assert.match(page.html(menu), /今日售完<\/span>/, `${route} 的菜單也要更新`);
      await soldOut(false);
      // 中途斷線時瀏覽器會自己重連，同樣要補上
      const { length } = page.streams;
      await stream().drop();
      const dropped = await sell();
      await page.wait(60);
      assert.equal(page.streams.length, length, '瀏覽器會自己重連時，不可以再多開一條');
      await stream().accept();
      assert.ok(shows(dropped), `${route} 斷線後重新接上，要補上這段時間的訂單`);
      // 接上了但資料讀不到（伺服器還在忙）：不可以停在舊資料，過幾秒再試一次
      await stream().drop();
      const unread = await sell();
      await page.run("network = fetch; fetch = async () => { throw new TypeError('連不上') }");
      await stream().accept();
      assert.ok(!shows(unread), route);
      await page.run('fetch = network');
      await page.wait(60);
      await stream().accept();
      assert.ok(shows(unread), `${route} 讀取失敗後要再試一次`);
    }
    await stop(shop);
  });

  await t.test('catching up loses neither new notices nor unsaved settings', async () => {
    const shop = await start({ DATA_FILE: path.join(scratch, 'catch-up.db') });
    const cookie = await login(shop), page = await openPage('/boss', { url: shop.url, cookie });
    const again = async () => { await page.streams[0].drop(); await page.streams[0].accept(); };
    await page.streams[0].accept();
    // 老闆改到一半的設定還沒儲存：店裡的設定沒有變，就不動表單
    await page.run("$('#setForm').slotCapacity.value = '7'");
    await again();
    assert.equal(await page.run("$('#setForm').slotCapacity.value"), '7');
    // 別台裝置改了設定，才換成新的
    const settings = (await api('/api/boss/settings', { instance: shop, cookie })).value;
    await api('/api/boss/settings', { instance: shop, cookie, method: 'PUT', body: { ...settings, slotCapacity: 12 } });
    await again();
    assert.equal(await page.run("$('#setForm').slotCapacity.value"), 12);
    // 資料讀到一半又來了一張新訂單：先讀到的資料裡沒有它，不可以把它蓋掉
    await page.run(`network = fetch; fetch = async (address, options) => {
      const response = await network(address, options);
      if (address === '/api/boss/orders') await new Promise(done => { release = done; });
      return response;
    }`);
    await again();
    const order = (await api('/api/pos/orders', { instance: shop, cookie, body: counter(), status: 201 })).value;
    await page.streams[0].receive('order', order);
    await page.run('release()');
    assert.ok(page.html('#lMaking').includes(order.number));
    await stop(shop);
  });

  await t.test('leaving a page closes its live updates, coming back opens them and catches up', async () => {
    const shop = await start({ DATA_FILE: path.join(scratch, 'leave.db') });
    const cookie = await login(shop);
    const sell = async () => (await api('/api/pos/orders', { instance: shop, cookie, body: counter(), status: 201 })).value.number;
    for (const [route, place] of [['/boss', '#lMaking'], ['/pos', '#todayList'], ['/bill', '#bill']]) {
      const page = await openPage(route, { url: shop.url, cookie });
      await page.back(false);   // 頁面第一次載入完成
      assert.equal(page.streams.length, 1, `${route} 打開時只需要一條連線`);
      await page.streams[0].accept();
      if (route === '/pos') await page.run(`setDining('內用'); $('#remark').value = '不要切';
        for (let i = 0; i < 2; i++) addLine({ type: 'item', ref: 4, choices: { 冰塊: ['少冰'], 甜度: ['無糖'] } })`);
      const ticket = () => page.run("[$('#lines')?.innerHTML, $('#total')?.textContent, $('#remark')?.value, typeof dining === 'string' && dining].join()");
      const before = await ticket();
      // 瀏覽器會保留離開的頁面，連線沒有關就會一直占著，下一頁可能連不上
      await page.leave();
      assert.equal(page.streams[0].readyState, 2, `${route} 離開後連線要關閉`);
      const number = await sell();
      await page.wait(600);
      assert.equal(page.streams.length, 1, `${route} 離開後不可以自己重連`);
      await page.back();
      assert.equal(page.streams.length, 2, `${route} 回來後要重新連線`);
      await page.streams[1].accept();
      assert.ok(page.html(place).includes(number), `${route} 要補上離開期間的訂單`);
      assert.equal(await ticket(), before, '點到一半的內容要留著');
      if (route === '/pos') assert.match(before, /奶茶[\s\S]*少冰、無糖[\s\S]*\$50,不要切,內用$/);
      // 還在等待重連時離開，也不可以在離開後連線
      await page.streams[1].refuse();
      await page.leave();
      await page.wait(600);
      assert.equal(page.streams.length, 2, `${route} 離開後不可以自己重連`);
      await page.back();
      await page.wait(600);
      assert.equal(page.streams.length, 3, `${route} 回來後只需要一條連線`);
    }
    await stop(shop);
  });

  await t.test('a daily bill left in the background holds no connection and catches up when shown again', async () => {
    const shop = await start({ DATA_FILE: path.join(scratch, 'background.db') });
    const cookie = await login(shop);
    const sell = async () => (await api('/api/pos/orders', { instance: shop, cookie, body: counter(), status: 201 })).value.number;
    const page = await openPage('/bill', { url: shop.url, cookie });
    const states = () => page.streams.map(s => s.readyState);   // 每條連線：0 正在連、1 已接上、2 已關閉
    await page.streams[0].accept();
    // 開了沒關的帳單分頁如果各占一條連線，占滿 6 條後，連 POS 都不能操作
    await page.hide();
    assert.deepEqual(states(), [2], '切到背景就要關閉');
    const first = await sell();
    await page.back(false);   // 第一次載入完成的事件可能這時才來
    await page.wait(600);
    assert.deepEqual(states(), [2], '在背景不可以自己重連');
    await page.show();
    assert.deepEqual(states(), [2, 0], '切回來要重新連線');
    await page.streams[1].accept();
    assert.ok(page.html('#bill').includes(first), '要補上在背景時的訂單');
    // 還在等待重連時切到背景，也不可以在背景連線
    await page.streams[1].refuse();
    await page.hide();
    const second = await sell();
    await page.wait(600);
    assert.deepEqual(states(), [2, 2], '在背景不可以自己重連');
    await page.show();
    await page.wait(600);
    assert.deepEqual(states(), [2, 2, 0], '切回來只需要一條連線');
    await page.streams[2].accept();
    assert.ok(page.html('#bill').includes(second), '要補上在背景時的訂單');
    // 在前景時照常即時更新
    const third = await sell();
    await page.streams[2].receive('order', {});
    assert.ok(page.html('#bill').includes(third));
    await stop(shop);
  });

  await t.test('a daily bill opened in the background connects only once it is shown', async () => {
    const shop = await start({ DATA_FILE: path.join(scratch, 'behind.db') });
    const cookie = await login(shop);
    const page = await openPage('/bill', { url: shop.url, cookie, background: true });
    await page.back(false);
    await page.wait(600);
    assert.equal(page.streams.length, 0, '還沒有人看，不需要連線');
    const { number } = (await api('/api/pos/orders', { instance: shop, cookie, body: counter(), status: 201 })).value;
    await page.show();
    assert.equal(page.streams.length, 1);
    await page.streams[0].accept();
    assert.ok(page.html('#bill').includes(number), '要補上打開之後的訂單');
    await stop(shop);
  });

  await t.test('the boss page and the POS keep receiving orders in the background', async () => {
    const shop = await start({ DATA_FILE: path.join(scratch, 'listening.db') });
    const cookie = await login(shop);
    for (const [route, place] of [['/boss', '#lMaking'], ['/pos', '#todayList']]) {
      const page = await openPage(route, { url: shop.url, cookie });
      await page.streams[0].accept();
      await page.hide();
      const order = (await api('/api/pos/orders', { instance: shop, cookie, body: counter(), status: 201 })).value;
      await page.streams[0].receive('order', order);
      assert.ok(page.html(place).includes(order.number), `${route} 在背景也要收到訂單`);
      await page.show();
      assert.deepEqual(page.streams.map(s => s.readyState), [1], `${route} 切換分頁時連線不可以中斷`);
    }
    await stop(shop);
  });

  await t.test('live updates closed on purpose never come back', async () => {
    const shop = await start({ DATA_FILE: path.join(scratch, 'closed.db') });
    const cookie = await login(shop);
    for (const [when, act] of [
      ['已經接上', () => {}],
      ['等待重連', page => page.streams[0].refuse()],
      ['離開頁面後', page => page.leave()],
      ['重新讀取到一半', async page => {
        await page.streams[0].drop();
        await page.run("fetch = () => new Promise((_, fail) => { release = () => fail(new TypeError('連不上')); })");
        await page.streams[0].accept();
      }],
    ]) {
      const page = await openPage('/boss', { url: shop.url, cookie });
      await page.run('release = () => {}');
      await page.streams[0].accept();
      await act(page);
      await page.run('es.close()');
      await page.run('release()');
      await page.wait(600);
      await page.leave();
      await page.back();
      await page.wait(600);
      assert.deepEqual(page.streams.map(s => s.readyState), [2], `${when}主動關閉，不可以再重連`);
    }
    // 今日帳單的連線還會跟著切換分頁開關，主動關閉後同樣不可以再連。沒有登入時頁面自己不會連線，由測試開一條
    for (const [when, act] of [['接上後', page => page.streams[0].accept()], ['等待重連', page => page.streams[0].refuse()], ['切到背景後', page => page.hide()]]) {
      const page = await openPage('/bill', { url: shop.url });
      await page.run('live = connectEvents({}, async () => {}, { pauseInBackground: true })');
      await act(page);
      await page.run('live.close()');
      await page.hide();
      await page.show();
      await page.leave();
      await page.back();
      await page.wait(600);
      assert.deepEqual(page.streams.map(s => s.readyState), [2], `今日帳單${when}主動關閉，不可以再重連`);
    }
    const behind = await openPage('/bill', { url: shop.url, background: true });
    await behind.run('connectEvents({}, async () => {}, { pauseInBackground: true }).close()');
    await behind.show();
    assert.equal(behind.streams.length, 0, '在背景還沒連線就關閉，切過去也不可以連');
    await stop(shop);
  });

  await t.test('menu expansion adds the full sample menu', async () => {
    const file = path.join(scratch, 'menu.db');
    const expand = (...args) => {
      const run = spawnSync(process.execPath, [path.join(root, 'database/expand-menu.js'), ...args], { cwd: root, env: environment({ DATA_FILE: file }), encoding: 'utf8' });
      assert.equal(run.status, 0, run.stderr);
      return JSON.parse(run.stdout);
    };
    await stop(await start({ DATA_FILE: file }));
    downgrade(file);
    const before = fs.readFileSync(file);
    assert.equal(expand().menuCount, 20);
    assert.ok(before.equals(fs.readFileSync(file)), '預覽時不可寫入');
    expand('--apply');
    assert.deepEqual(expand('--apply').added, [], '重複執行不可加出同名餐點');
    const state = await saved(file);
    assert.deepEqual([state.menu.length, state.combos.length, state.users.length], [20, 4, 1]);
  });

  await t.test('reading only recent orders never loses the older ones', async () => {
    const file = path.join(scratch, 'old.db');
    await stop(await start({ DATA_FILE: file }));
    const storage = new SqliteStorage({ file });
    await storage.initialize();
    try {
      await fillOldOrders(storage);
      await checkPartialSave(storage);
    } finally { await storage.close(); }
  });

  await t.test('orders from long ago still count everywhere and can be handled, without being read every time', async () => {
    const file = path.join(scratch, 'old.db'), before = await saved(file);
    const shop = await start({ DATA_FILE: file, ...MONTH_END }, COUNTED), cookie = await login(shop);
    const call = async (route, more) => (await api(route, { instance: shop, cookie, ...more })).value;
    await call('/api/me');
    assert.deepEqual(await loaded(shop), { orders: 4, ratings: 0 }, '兩張沒有結束的，加上兩張 30 天內未取餐的');
    await checkReports(call);
    assert.deepEqual(await loaded(shop), { orders: 4, ratings: 0 });
    await checkByNumber(call);
    await stop(shop);
    checkOnlyTouched(before, await saved(file));
  });

  await t.test('orders from long ago survive the data.json import, the sample menu tool and a restart', async () => {
    const before = await saved(path.join(scratch, 'old.db'));
    const overrides = { DATA_FILE: path.join(scratch, 'old-json.db'), LEGACY_DATA_FILE: path.join(scratch, 'old.json'), ...MONTH_END };
    fs.writeFileSync(overrides.LEGACY_DATA_FILE, JSON.stringify({ ...before, seq: {} }));   // 舊檔的編號不能相信，要看實際的訂單
    await stop(await start(overrides));
    const menu = spawnSync(process.execPath, [path.join(root, 'database/expand-menu.js'), '--apply'], { cwd: root, env: environment(overrides), encoding: 'utf8' });
    assert.equal(menu.status, 0, menu.stderr);
    const shop = await start(overrides);
    assert.equal((await api('/api/pos/orders', { instance: shop, cookie: await login(shop), body: counter(), status: 201 })).value.id, 533);
    await stop(shop);
    const after = await saved(overrides.DATA_FILE);
    assert.equal(after.menu.length, 20);
    assert.deepEqual([after.orders.pop().id, contents(after)], [533, contents(before)]);
  });

  await t.test('opens to tablets only with a real password and hides the sample one', async () => {
    const file = path.join(scratch, 'tablet.db');
    await stop(await start({ DATA_FILE: file, BOSS_PASSWORD: '' }));   // 先用示範密碼試用
    const weak = await failToStart({ DATA_FILE: file, LAN: 'on', BOSS_PASSWORD: '' });
    assert.equal(weak.code, 1);
    assert.match(weak.message, /平板.*老闆密碼/);
    const shop = await start({ DATA_FILE: file, LAN: 'on' });
    assert.notEqual(shop.host, '127.0.0.1');
    await api('/api/login', { instance: shop, body: { username: 'boss', password: 'boss1234' }, status: 401 });
    await login(shop);
    assert.doesNotMatch(await (await fetch(shop.url + '/boss')).text(), /boss1234/);
    await stop(shop);
  });

  await t.test('a password set after a trial run replaces the sample one', async () => {
    const file = path.join(scratch, 'trial.db');
    const trial = await start({ DATA_FILE: file, BOSS_PASSWORD: '' });
    await api('/api/login', { instance: trial, body: { username: 'boss', password: 'boss1234' } });
    assert.match(await (await fetch(trial.url + '/boss')).text(), /boss1234/, '試用時要看得到示範密碼');
    await stop(trial);
    const real = await start({ DATA_FILE: file });
    await api('/api/login', { instance: real, body: { username: 'boss', password: 'boss1234' }, status: 401 });
    await login(real);
    await stop(real);
    const later = await start({ DATA_FILE: file, BOSS_PASSWORD: 'anotherpass5678' });
    await login(later);   // 已經改過的密碼不會被換掉
    await stop(later);
  });

  await t.test('slows down one source that keeps sending requests', async () => {
    const shop = await start({ DATA_FILE: path.join(scratch, 'busy.db') });
    const statuses = [];
    for (let i = 0; i < 13; i++) statuses.push(...await Promise.all(Array.from({ length: 50 }, () => fetch(shop.url + '/api/me').then(async r => { await r.text(); return r.status; }))));
    assert.equal(statuses.filter(s => s === 200).length, 600);
    assert.equal(statuses.filter(s => s === 429).length, 50);
    assert.equal((await fetch(shop.url + '/pos')).status, 200, '畫面本身仍打得開');
    await api('/api/login', { instance: shop, body: { username: 'x'.repeat(70000) }, status: 429 });
    await stop(shop);
  });

  await t.test('starting it twice says so and does not disturb the running shop', async () => {
    const first = await start({ DATA_FILE: path.join(scratch, 'twice.db') });
    const port = new URL(first.url).port;
    const second = await failToStart({ DATA_FILE: path.join(scratch, 'twice.db'), PORT: port });
    assert.match(second.message, /系統已經在執行了/);
    await login(first);
    await stop(first);
    const other = http.createServer((req, res) => res.end('other')).listen(0, '127.0.0.1');
    await once(other, 'listening');
    const blocked = await failToStart({ DATA_FILE: path.join(scratch, 'twice.db'), PORT: String(other.address().port) });
    other.close();
    assert.equal(blocked.code, 1);
    assert.match(blocked.message, /其他程式/);
  });

  await t.test('never touches a damaged file and refuses unsafe or missing choices', async () => {
    for (const [name, key] of [['broken.db', 'DATA_FILE'], ['broken.json', 'LEGACY_DATA_FILE']]) {
      const broken = path.join(scratch, name);
      fs.writeFileSync(broken, '{"menu": [');
      const damaged = await failToStart({ DATA_FILE: path.join(scratch, 'fresh.db'), [key]: broken });
      assert.equal(damaged.code, 1);
      assert.match(damaged.message, new RegExp(`資料檔 ${name} .*損壞`));
      assert.equal(fs.readFileSync(broken, 'utf8'), '{"menu": [');
    }
    const production = await failToStart({ NODE_ENV: 'production' });
    assert.equal(production.code, 1);
    assert.match(production.message, /正式環境.*資料庫/);
    const none = await failToStart({ STORAGE: '' });
    assert.equal(none.code, 1);
    assert.match(none.message, /npm run setup/);
    assert.doesNotMatch(none.message, /at .*\.js:\d+/);   // 給不熟程式的人看，不印程式堆疊
  });
});

test('npm run setup writes the storage choice and keeps other settings', async t => {
  const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'breakfast-setup-test-'));
  t.after(() => fs.rmSync(scratch, { recursive: true, force: true }));
  const file = path.join(scratch, '.env');
  const run = (...answers) => spawnSync(process.execPath, [path.join(root, 'database', 'setup.js'), file], { input: answers.join('\n') + '\n', encoding: 'utf8', timeout: 20000 });
  const read = () => fs.readFileSync(file, 'utf8');

  await t.test('choice 1 needs no database, asks about tablets and sets the boss password', () => {
    const result = run('1', 'y', 'mybreakfast2030');
    assert.equal(result.status, 0, result.stderr);
    assert.match(read(), /^STORAGE=sqlite$/m);
    assert.match(read(), /^LAN=on$/m);
    assert.match(read(), /^BOSS_PASSWORD=mybreakfast2030$/m);
    assert.doesNotMatch(result.stdout, /mybreakfast2030/);
    assert.equal(run('1', 'n', '').status, 0);
    assert.match(read(), /^LAN=off$/m);
  });
  await t.test('choice 2 stores the connection string, replaces the old choice and keeps the rest', () => {
    fs.appendFileSync(file, 'PORT=3005\n');
    const url = 'postgresql://user:secret@127.0.0.1:5432/shop';
    const result = run('2', url, '');
    assert.equal(result.status, 0, result.stderr);
    assert.match(read(), /^STORAGE=postgres$/m);
    assert.doesNotMatch(read(), /STORAGE=sqlite/);
    assert.ok(read().includes(`DATABASE_URL=${url}`));
    assert.match(read(), /^PORT=3005$/m);
    assert.match(read(), /^BOSS_PASSWORD=mybreakfast2030$/m);
    assert.doesNotMatch(result.stdout, /secret/);
  });
  await t.test('wrong answers change nothing', () => {
    const before = read();
    assert.notEqual(run('9').status, 0);
    assert.notEqual(run('2', 'http://example.com').status, 0);
    assert.notEqual(run('1', 'n', 'short').status, 0);
    assert.equal(read(), before);
    const empty = path.join(scratch, 'empty.env');
    const noPassword = spawnSync(process.execPath, [path.join(root, 'database', 'setup.js'), empty], { input: '1\ny\n\n', encoding: 'utf8', timeout: 20000 });
    assert.notEqual(noPassword.status, 0, '要給平板用就一定要設定老闆密碼');
    assert.equal(fs.existsSync(empty), false);
  });
});
