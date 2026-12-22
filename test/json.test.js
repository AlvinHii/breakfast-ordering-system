'use strict';
// 簡單版（JSON 檔）與設定指令的測試，不需要 PostgreSQL。
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { fork, spawnSync } = require('node:child_process');
const { once } = require('node:events');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const root = path.join(__dirname, '..');

test('JSON storage keeps the same order rules without a database', { timeout: 120000 }, async t => {
  const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'breakfast-json-test-'));
  const dataFile = path.join(scratch, 'data.json');
  const uploads = path.join(scratch, 'uploads');
  const processes = new Set();
  let app;
  const environment = overrides => ({ ...process.env, NODE_ENV: 'test', PORT: '0', DATABASE_URL: '', STORAGE: 'json', DATA_FILE: dataFile, UPLOAD_DIR: uploads, BOSS_PASSWORD: 'testboss1234', ...overrides });
  const options = overrides => ({ cwd: root, env: environment(overrides), execArgv: ['--require', path.join(__dirname, 'clock.cjs')], stdio: ['ignore', 'ignore', 'pipe', 'ipc'] });
  async function start(overrides = {}) {
    const child = fork(path.join(root, 'server.js'), [], options(overrides));
    processes.add(child);
    let diagnostic = '';
    child.stderr.on('data', b => { diagnostic += b; });
    const port = await new Promise((resolve, reject) => {
      child.once('message', message => resolve(message.port));
      child.once('exit', code => reject(new Error(`測試服務未能啟動 (${code})：${diagnostic}`)));
    });
    return { child, url: `http://127.0.0.1:${port}` };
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
  async function api(route, { cookie, body, method = body === undefined ? 'GET' : 'POST', status = 200 } = {}) {
    const response = await fetch(app.url + route, {
      method, headers: { ...(cookie ? { Cookie: cookie } : {}), ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }), signal: AbortSignal.timeout(30000),
    });
    const value = await response.json();
    assert.equal(response.status, status, `${method} ${route}: ${JSON.stringify(value)}`);
    return { value, cookie: response.headers.get('set-cookie')?.split(';')[0] };
  }
  const saved = () => JSON.parse(fs.readFileSync(dataFile, 'utf8'));
  t.after(async () => {
    for (const child of processes) if (child.exitCode === null && !child.signalCode) { const exit = once(child, 'exit'); child.kill(); await exit; }
    fs.rmSync(scratch, { recursive: true, force: true });
  });

  let boss, customer, cash, mobile, online;
  const tea = { type: 'item', ref: 4, qty: 2, choices: { '冰塊': ['少冰'], '甜度': ['無糖'] } };

  await t.test('starts without DATABASE_URL and keeps accounts, orders and photos in files', async () => {
    app = await start();
    assert.equal((await api('/healthz')).value.status, 'ok');
    assert.equal((await api('/api/menu')).value.menu.length, 6);
    boss = (await api('/api/login', { body: { username: 'boss', password: 'testboss1234' } })).cookie;
    customer = (await api('/api/register', { body: { username: 'student', password: 'student1234', name: '測試同學' } })).cookie;
    await api('/api/boss/settings', { cookie: boss, method: 'PUT', body: { open: '00:00', close: '23:59', accepting: true, pointRate: 30, slotCapacity: 4 } });
    online = (await api('/api/orders', { cookie: customer, body: { items: [tea], pickupTime: '09:00', usePoints: 0, remark: '分開裝' }, status: 201 })).value;
    const bytes = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a2uoAAAAASUVORK5CYII=', 'base64');
    const photo = (await api('/api/boss/upload', { cookie: boss, body: { dataUrl: 'data:image/png;base64,' + bytes.toString('base64') } })).value;
    await stop(app);
    app = await start();
    assert.equal((await api('/api/my/orders', { cookie: customer })).value[0].remark, '分開裝');
    const response = await fetch(app.url + photo.url);
    assert.equal(response.headers.get('content-type'), 'image/png');
    assert.deepEqual(Buffer.from(await response.arrayBuffer()), bytes);
    assert.equal(saved().orders.length, 1);
    assert.equal(fs.existsSync(dataFile + '.tmp'), false);
  });

  await t.test('simultaneous orders cannot oversell the last slot portions', async () => {
    const attempt = () => fetch(app.url + '/api/orders', {
      method: 'POST', headers: { Cookie: customer, 'Content-Type': 'application/json' },
      body: JSON.stringify({ items: [tea], pickupTime: '09:05', usePoints: 0 }),
    }).then(response => response.status);
    assert.deepEqual((await Promise.all([attempt(), attempt()])).sort(), [201, 409]);
    const second = saved().orders.at(-1);
    await api(`/api/orders/${second.id}/cancel`, { cookie: customer, body: {} });
  });

  await t.test('a rejected request leaves the file untouched', async () => {
    const before = fs.readFileSync(dataFile, 'utf8');
    await api('/api/orders', { cookie: customer, body: { items: [tea], pickupTime: '09:00', usePoints: 999 }, status: 400 });
    await api('/api/pos/orders', { cookie: boss, body: { items: [tea], dining: '內用', payMethod: '現金', cashReceived: 1 }, status: 400 });
    assert.equal(fs.readFileSync(dataFile, 'utf8'), before);
  });

  await t.test('daily bill lists only today with exact times and totals that add up', async () => {
    await api('/api/boss/daily-bill', { status: 401 });
    await api('/api/boss/daily-bill', { cookie: customer, status: 403 });
    await api(`/api/boss/orders/${online.id}/accept`, { cookie: boss, body: {} });
    cash = (await api('/api/pos/orders', { cookie: boss, body: { items: [{ type: 'item', ref: 1, qty: 1, choices: { '加料': ['加蛋'], '醬料': ['辣椒醬'] } }], dining: '內用', payMethod: '現金', cashReceived: 100 }, status: 201 })).value;
    mobile = (await api('/api/pos/orders', { cookie: boss, body: { items: [tea], dining: '外帶', payMethod: '行動支付' }, status: 201 })).value;
    await api(`/api/boss/orders/${cash.id}/status`, { cookie: boss, body: { status: '製作完成' } });
    await api(`/api/boss/orders/${cash.id}/status`, { cookie: boss, body: { status: '已取餐' } });
    // 放一筆昨天的訂單，確認不會混進今天的帳單
    await stop(app);
    const state = saved();
    state.orders.push({ ...state.orders[0], id: ++state.seq.order, date: '2029-12-31', number: 'A77', status: '已取餐' });
    fs.writeFileSync(dataFile, JSON.stringify(state));
    app = await start();

    const bill = (await api('/api/boss/daily-bill', { cookie: boss })).value;
    assert.equal(bill.date, '2030-01-01');
    assert.equal(bill.readAt, '2030-01-01T00:00:00.000Z');
    assert.equal(bill.printedBy, '老闆');
    assert.deepEqual([bill.open, bill.close], ['00:00', '23:59']);
    assert.deepEqual(bill.orders.map(o => o.status), ['已接單', '已取消', '已取餐', '已接單']);   // 依下單順序，不含昨天的
    assert.ok(bill.orders.every(o => o.date === '2030-01-01' && o.createdAt));
    const s = bill.summary;
    assert.deepEqual(s.online, { orders: 1, revenue: 50 });
    assert.deepEqual(s.cash, { orders: 1, revenue: 45 });
    assert.deepEqual(s.mobile, { orders: 1, revenue: 50 });
    assert.deepEqual(s.unpicked, { orders: 2, revenue: 100 });
    assert.deepEqual([s.orders, s.portions, s.subtotal, s.pointsUsed, s.revenue], [3, 5, 145, 0, 145]);
    assert.deepEqual([s.pending, s.cancelled, s.rejected], [0, 1, 0]);
    assert.deepEqual(bill.items, [{ name: '奶茶', qty: 4, revenue: 100 }, { name: '蛋餅', qty: 1, revenue: 45 }]);
  });

  await t.test('bill page is served and linked from the boss page and the POS', async () => {
    const page = async route => { const response = await fetch(app.url + route); assert.equal(response.status, 200, route); return response.text(); };
    assert.match(await page('/bill'), /列印時間/);
    assert.match(await page('/boss'), /href="\/bill"/);
    assert.match(await page('/pos'), /href="\/bill"/);
  });

  await t.test('opens a data.json written by the first JSON version', async () => {
    await stop(app);
    const state = saved();
    state.menu[0].options = ['原味', '加辣'];
    delete state.menu[0].groups;
    delete state.sessions;
    delete state.settings.slotCapacity;
    for (const order of state.orders) delete order.source;
    const old = path.join(scratch, 'old.json');
    fs.writeFileSync(old, JSON.stringify(state));
    app = await start({ DATA_FILE: old });
    assert.equal((await api('/api/menu')).value.menu[0].groups[0].choices[1].label, '加辣');
    const cookie = (await api('/api/login', { body: { username: 'student', password: 'student1234' } })).cookie;
    assert.equal((await api('/api/my/orders', { cookie })).value[0].source, 'online');
    await stop(app);
  });

  await t.test('menu expansion adds the full sample menu to the JSON version', async () => {
    const file = path.join(scratch, 'menu.json');
    const expand = (...args) => {
      const run = spawnSync(process.execPath, [path.join(root, 'database/expand-menu.js'), ...args], { cwd: root, env: environment({ DATA_FILE: file }), encoding: 'utf8' });
      assert.equal(run.status, 0, run.stderr);
      return JSON.parse(run.stdout);
    };
    await stop(await start({ DATA_FILE: file }));
    const before = fs.readFileSync(file, 'utf8');
    assert.equal(expand().menuCount, 20);
    assert.equal(fs.readFileSync(file, 'utf8'), before, '預覽時不可寫入');
    expand('--apply');
    assert.deepEqual(expand('--apply').added, [], '重複執行不可加出同名餐點');
    const shop = await start({ DATA_FILE: file });
    const menu = await (await fetch(shop.url + '/api/menu')).json();
    await stop(shop);
    assert.equal(menu.menu.length, 20);
    assert.equal(menu.combos.length, 4);
    assert.deepEqual(JSON.parse(fs.readFileSync(file, 'utf8')).users, JSON.parse(before).users);
  });

  await t.test('never overwrites a damaged file and refuses unsafe or missing choices', async () => {
    const broken = path.join(scratch, 'broken.json');
    fs.writeFileSync(broken, '{"menu": [');
    const damaged = await failToStart({ DATA_FILE: broken });
    assert.equal(damaged.code, 1);
    assert.match(damaged.message, /資料檔/);
    assert.equal(fs.readFileSync(broken, 'utf8'), '{"menu": [');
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

  await t.test('choice 1 needs no database and sets the boss password', () => {
    const result = run('1', 'mybreakfast2030');
    assert.equal(result.status, 0, result.stderr);
    assert.match(read(), /^STORAGE=json$/m);
    assert.match(read(), /^BOSS_PASSWORD=mybreakfast2030$/m);
    assert.doesNotMatch(result.stdout, /mybreakfast2030/);
  });
  await t.test('choice 2 stores the connection string, replaces the old choice and keeps the rest', () => {
    fs.appendFileSync(file, 'PORT=3005\n');
    const url = 'postgresql://user:secret@127.0.0.1:5432/shop';
    const result = run('2', url, '');
    assert.equal(result.status, 0, result.stderr);
    assert.match(read(), /^STORAGE=postgres$/m);
    assert.doesNotMatch(read(), /STORAGE=json/);
    assert.ok(read().includes(`DATABASE_URL=${url}`));
    assert.match(read(), /^PORT=3005$/m);
    assert.match(read(), /^BOSS_PASSWORD=mybreakfast2030$/m);
    assert.doesNotMatch(result.stdout, /secret/);
  });
  await t.test('wrong answers change nothing', () => {
    const before = read();
    assert.notEqual(run('9').status, 0);
    assert.notEqual(run('2', 'http://example.com').status, 0);
    assert.notEqual(run('1', 'short').status, 0);
    assert.equal(read(), before);
  });
});
