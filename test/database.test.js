'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { fork, spawnSync } = require('node:child_process');
const { once } = require('node:events');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const net = require('node:net');
const { Storage, RECENT } = require('../storage');
const { SqliteStorage } = require('../storage-sqlite');
const { localDatabase } = require('./local-database');
const { openPage } = require('./page');
const { downgrade } = require('./old-file');
const { COUNTED, MONTH_END, OLD_KEY, OLD_CUSTOMER, fillOldOrders, checkPartialSave, checkReports, checkByNumber, checkOnlyTouched, loaded, contents, ids } = require('./old-orders');
const root = path.join(__dirname, '..');

test('PostgreSQL migration, order lifecycle, atomicity and restart persistence', { timeout: 240000 }, async t => {
  const suffix = crypto.randomBytes(6).toString('hex');
  const schema = `test_breakfast_${suffix}`;
  const importedSchema = `${schema}_import`;
  const movedSchema = `${schema}_moved`;
  const oldSchema = `${schema}_old`;
  const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'breakfast-pg-test-'));
  const config = { ...localDatabase(), schema };
  const storage = new Storage(config);
  const imported = new Storage({ ...config, schema: importedSchema });
  const old = new Storage({ ...config, schema: oldSchema });
  const processes = new Set();
  let app;
  async function start(targetSchema = schema, legacyFile = path.join(scratch, 'absent.json'), overrides = {}, execArgv = []) {
    const child = fork(path.join(root, 'server.js'), [], {
      cwd: root,
      env: { ...process.env, NODE_ENV: 'test', PORT: '0', DB_SCHEMA: targetSchema, BOSS_PASSWORD: 'testboss1234', LEGACY_DATA_FILE: legacyFile, DATA_FILE: path.join(scratch, 'absent.db'), UPLOAD_DIR: path.join(scratch, 'uploads'), ...overrides },
      execArgv: ['--require', path.join(__dirname, 'clock.cjs'), ...execArgv],
      stdio: ['ignore', 'ignore', 'pipe', 'ipc'],
    });
    processes.add(child);
    let diagnostic = '';
    child.stderr.on('data', b => { diagnostic += b.toString(); });
    const port = await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('測試服務啟動逾時')), 45000);
      child.once('message', message => { clearTimeout(timer); resolve(message.port); });
      child.once('exit', code => { clearTimeout(timer); reject(new Error(`測試服務未能啟動 (${code})：${diagnostic}`)); });
    });
    return { child, url: `http://127.0.0.1:${port}` };
  }
  async function stop(instance) {
    if (!instance || instance.child.exitCode !== null) return;
    const exited = once(instance.child, 'exit');
    instance.child.kill();
    await exited;
    processes.delete(instance.child);
  }
  async function setClock(time, instance = app) {
    const changed = once(instance.child, 'message');
    instance.child.send({ clock: time });
    await changed;
  }
  // 開啟即時通知；回傳的函式會讀到指定內容出現為止
  async function listen(instance, cookie) {
    const controller = new AbortController();
    const events = (await fetch(instance.url + '/api/events', { headers: { Cookie: cookie }, signal: controller.signal })).body.getReader();
    return async expected => {
      let message = '';
      const deadline = setTimeout(() => controller.abort(), 5000);
      while (!expected.test(message)) message += new TextDecoder().decode((await events.read()).value);
      clearTimeout(deadline);
      controller.abort();
    };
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
  t.after(async () => {
    for (const child of processes) { if (child.exitCode !== null || child.signalCode) continue; const exit = once(child, 'exit'); child.kill(); await exit; }
    // 僅刪除這次測試自行建立、名稱已驗證的 schema。
    for (const name of [schema, importedSchema, movedSchema, oldSchema]) {
      assert.match(name, /^test_breakfast_[a-f0-9]{12}(_import|_moved|_old)?$/);
      await storage.pool.query(`DROP SCHEMA IF EXISTS "${name}" CASCADE`);
    }
    await storage.close();
    await imported.close();
    await old.close();
    fs.rmSync(scratch, { recursive: true, force: true });
  });
  app = await start();
  let boss, customer, orderId, secondOrderId;
  await t.test('seeds schema, validates credentials and enforces roles', async () => {
    const menu = (await api('/api/menu')).value;
    assert.equal(menu.menu.length, 6);
    assert.equal(menu.combos.length, 1);
    await api('/api/boss/orders', { status: 401 });
    await api('/api/login', { body: { username: 'boss', password: 'wrong' }, status: 401 });
    boss = (await api('/api/login', { body: { username: 'boss', password: 'testboss1234' } })).cookie;
    customer = (await api('/api/register', { body: { username: 'student', password: 'student1234', name: '測試同學' } })).cookie;
    await api('/api/boss/orders', { cookie: customer, status: 403 });
    await api('/api/register', { body: { username: 'STUDENT', password: 'student1234', name: '重複' }, status: 409 });
  });
  await t.test('menu, combo and settings edits persist to SQL tables', async () => {
    const item = (await api('/api/boss/menu', { cookie: boss, body: { name: '測試餐點', price: 50, category: '測試', desc: '', groups: [], photo: '' }, status: 201 })).value;
    const combo = (await api('/api/boss/combos', { cookie: boss, body: { name: '測試套餐', price: 45, desc: '', photo: '', items: [{ ref: item.id, qty: 1 }] }, status: 201 })).value;
    await api(`/api/boss/menu/${item.id}`, { cookie: boss, method: 'DELETE', body: {}, status: 400 });
    await api(`/api/boss/combos/${combo.id}`, { cookie: boss, method: 'DELETE', body: {} });
    await api(`/api/boss/menu/${item.id}`, { cookie: boss, method: 'DELETE', body: {} });
    await api('/api/boss/settings', { cookie: boss, method: 'PUT', body: { open: '00:00', close: '23:59', accepting: true, pointRate: 30 } });
    const count = await storage.pool.query(`SELECT count(*)::int AS n FROM "${schema}".menu`);
    assert.equal(count.rows[0].n, 6);
  });
  await t.test('uploaded photos persist in PostgreSQL across server restarts', async () => {
    const bytes = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a2uoAAAAASUVORK5CYII=', 'base64');
    await api('/api/boss/upload', { cookie: customer, body: { dataUrl: 'data:image/png;base64,' + bytes.toString('base64') }, status: 403 });
    const photo = (await api('/api/boss/upload', { cookie: boss, body: { dataUrl: 'data:image/png;base64,' + bytes.toString('base64') } })).value;
    assert.equal(fs.existsSync(path.join(scratch, 'uploads', photo.url.split('/').pop())), false);
    await stop(app);
    app = await start();
    const response = await fetch(app.url + photo.url);
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('content-type'), 'image/png');
    assert.deepEqual(Buffer.from(await response.arrayBuffer()), bytes);
    const health = await api('/healthz');
    assert.equal(health.value.status, 'ok');
  });
  const orderBody = { items: [{ type: 'item', ref: 4, qty: 3, choices: { '冰塊': ['少冰'], '甜度': ['無糖'] } }], pickupTime: '09:00', usePoints: 0, remark: '飲料分開裝', dining: '外帶' };
  await t.test('sold-out state survives restart and blocks items and combos', async () => {
    await api('/api/boss/menu/4/soldout', { cookie: boss, body: { soldOut: true } });
    await stop(app);
    app = await start();
    const menu = (await api('/api/menu')).value;
    assert.equal(menu.menu.find(item => item.id === 4).soldOut, true);
    assert.equal(menu.combos[0].soldOut, true);
    await api('/api/orders', { cookie: customer, body: orderBody, status: 400 });
    await api('/api/orders', { cookie: customer, body: { ...orderBody, items: [{ type: 'combo', ref: 1, qty: 1 }] }, status: 400 });
    await api('/api/boss/menu/4/soldout', { cookie: boss, body: { soldOut: false } });
    await api('/api/orders', { cookie: customer, body: { ...orderBody, remark: '字'.repeat(51) }, status: 400 });
  });
  await t.test('SSE delivers an order only after database commit', async () => {
    const controller = new AbortController();
    const stream = await fetch(app.url + '/api/events', { headers: { Cookie: boss }, signal: controller.signal });
    assert.equal(stream.status, 200);
    const reader = stream.body.getReader();
    const created = await api('/api/orders', { cookie: customer, body: orderBody, status: 201 });
    orderId = created.value.id;
    assert.equal(created.value.status, '待接單');
    assert.equal(created.value.number, null);
    assert.equal(created.value.total, 75);
    assert.equal(created.value.remark, '飲料分開裝');
    let message = '';
    const deadline = setTimeout(() => controller.abort(), 10000);
    try {
      while (!message.includes('event: order')) {
        const { value, done } = await reader.read();
        if (done) break;
        message += new TextDecoder().decode(value);
      }
      assert.match(message, /event: order/);
      const persisted = await storage.pool.query(`SELECT status FROM "${schema}".orders WHERE id=$1`, [orderId]);
      assert.equal(persisted.rows[0].status, '待接單');
    } finally { clearTimeout(deadline); controller.abort(); }
  });
  await t.test('accepts, completes, awards points and stores ratings', async () => {
    const accepted = (await api(`/api/boss/orders/${orderId}/accept`, { cookie: boss, body: {} })).value;
    assert.equal(accepted.number, 'A01');
    await api(`/api/orders/${orderId}/cancel`, { cookie: customer, body: {}, status: 400 });
    await api(`/api/boss/orders/${orderId}/status`, { cookie: boss, body: { status: '製作完成' } });
    await api(`/api/boss/orders/${orderId}/status`, { cookie: boss, body: { status: '已取餐', payMethod: '現金' } });
    assert.equal((await api('/api/me', { cookie: customer })).value.points, 2);
    await api(`/api/orders/${orderId}/rate`, { cookie: customer, body: { ratings: [{ ref: 'item:4', stars: 5, comment: '測試回饋' }] } });
    await api(`/api/orders/${orderId}/rate`, { cookie: customer, body: { ratings: [{ ref: 'item:4', stars: 4, comment: '' }] }, status: 400 });
    const stats = (await api('/api/boss/stats?range=all', { cookie: boss })).value;
    assert.equal(stats.revenue, 75);
    assert.equal(stats.orders, 1);
    const history = (await api('/api/boss/history?from=2030-01-01&to=2030-01-01', { cookie: boss })).value;
    assert.equal(history.summary.revenue, 75);
    assert.equal(history.orders[0].remark, '飲料分開裝');
    assert.equal(history.daily[0].orders, 1);
    await api('/api/boss/history?from=2030-01-01&to=2030-01-01', { cookie: customer, status: 403 });
  });
  await t.test('concurrent redemptions cannot overspend and cancellation refunds', async () => {
    const responses = await Promise.all([1, 2].map(() => fetch(app.url + '/api/orders', {
      method: 'POST', headers: { Cookie: customer, 'Content-Type': 'application/json' }, body: JSON.stringify({ ...orderBody, usePoints: 2 }),
    })));
    assert.deepEqual(responses.map(r => r.status).sort(), [201, 400]);
    const index = responses.findIndex(r => r.status === 201);
    secondOrderId = (await responses[index].json()).id;
    assert.equal((await api('/api/me', { cookie: customer })).value.points, 0);
    await api(`/api/orders/${secondOrderId}/cancel`, { cookie: customer, body: {} });
    assert.equal((await api('/api/me', { cookie: customer })).value.points, 2);
  });
  await t.test('database constraints roll back the complete transaction', async () => {
    await assert.rejects(storage.transaction(async client => {
      const previous = await storage.load(client);
      const invalid = structuredClone(previous);
      invalid.users.find(u => u.username === 'student').points = 100;
      invalid.orders[0].total = -1;
      await storage.save(client, invalid, previous);
    }), error => error.code === '23514');
    assert.equal((await api('/api/me', { cookie: customer })).value.points, 2);
  });
  await t.test('restart preserves sessions, orders, settings and passwords', async () => {
    await stop(app);
    app = await start();
    assert.equal((await api('/api/me', { cookie: customer })).value.name, '測試同學');
    assert.equal((await api('/api/me', { cookie: customer })).value.points, 2);
    const orders = (await api('/api/my/orders', { cookie: customer })).value;
    assert.equal(orders.length, 2);
    assert.equal(orders.find(order => order.id === orderId).remark, '飲料分開裝');
    assert.equal((await api('/api/boss/settings', { cookie: boss })).value.open, '00:00');
    await api('/api/login', { body: { username: 'student', password: 'student1234' } });
  });
  await t.test('imports legacy JSON once, preserves hashes and upgrades old options', async () => {
    const state = await storage.transaction(client => storage.load(client));
    state.menu[0].options = ['原味', '加辣'];
    delete state.menu[0].groups;
    state.seq.user = 0;
    const filename = path.join(scratch, 'data.json');
    const source = JSON.stringify(state);
    fs.writeFileSync(filename, source);
    const importedApp = await start(importedSchema, filename);
    assert.equal(fs.readFileSync(filename, 'utf8'), source);
    const menu = (await api('/api/menu', { instance: importedApp })).value;
    assert.equal(menu.menu[0].groups[0].choices[1].label, '加辣');
    await api('/api/login', { instance: importedApp, body: { username: 'student', password: 'student1234' } });
    await stop(importedApp);
    fs.writeFileSync(filename, '{}');
    const restarted = await start(importedSchema, filename);
    assert.equal((await api('/api/me', { instance: restarted, cookie: customer })).value.points, 2);
    await stop(restarted);
  });
  await t.test('upgrades an existing v1 database without resetting orders or accounts', async () => {
    // 僅在本次測試專屬 schema 模擬舊版結構。
    await imported.pool.query(`ALTER TABLE "${importedSchema}".menu DROP COLUMN sold_out_date`);
    await imported.pool.query(`ALTER TABLE "${importedSchema}".orders DROP COLUMN remark`);
    await imported.pool.query(`ALTER TABLE "${importedSchema}".settings DROP COLUMN slot_capacity`);
    await imported.pool.query(`ALTER TABLE "${importedSchema}".orders DROP COLUMN requested_time`);
    await imported.pool.query(`ALTER TABLE "${importedSchema}".orders DROP COLUMN source, DROP COLUMN dining, DROP COLUMN pay_method, DROP COLUMN cash_received, DROP COLUMN no_show_at`);
    await imported.pool.query(`ALTER TABLE "${importedSchema}".users DROP COLUMN no_show_cleared_at`);
    await imported.pool.query(`UPDATE "${importedSchema}".system_state SET value='1'::jsonb WHERE key='schema_version'`);
    const upgraded = await start(importedSchema);
    assert.equal((await api('/api/me', { instance: upgraded, cookie: customer })).value.points, 2);
    const orders = (await api('/api/my/orders', { instance: upgraded, cookie: customer })).value;
    assert.equal(orders.length, 2);
    assert.equal(orders[0].remark, '');
    assert.ok(orders.every(order => order.source === 'online'));
    const version = await imported.pool.query(`SELECT value FROM "${importedSchema}".system_state WHERE key='schema_version'`);
    assert.equal(version.rows[0].value, 6);
    assert.equal((await imported.pool.query(`SELECT slot_capacity FROM "${importedSchema}".settings`)).rows[0].slot_capacity, 0);
    await stop(upgraded);
  });
  await t.test('refuses to start on a database from a newer version, says why and changes nothing', async () => {
    const version = async () => (await imported.pool.query(`SELECT value FROM "${importedSchema}".system_state WHERE key = 'schema_version'`)).rows[0].value;
    const supported = await version();
    const set = value => imported.pool.query(`UPDATE "${importedSchema}".system_state SET value = to_jsonb($1::int) WHERE key = 'schema_version'`, [value]);
    await set(99);
    try {
      await assert.rejects(start(importedSchema), new RegExp(`資料庫是第 99 版，這個程式只支援到第 ${supported} 版.*docs/CI-CD\\.md`));
      assert.equal(await version(), 99);
    } finally { await set(supported); }   // 後面的測試還要用這個 schema
  });
  await t.test('production replaces public admin password, disables demo login and sends secure cookies', async () => {
    await imported.transaction(async client => {
      const previous = await imported.load(client);
      const next = structuredClone(previous);
      const user = next.users.find(user => user.role === 'boss');
      user.salt = crypto.randomBytes(16).toString('hex');
      user.hash = crypto.scryptSync('boss1234', user.salt, 32).toString('hex');
      await imported.save(client, next, previous);
    });
    const production = await start(importedSchema, path.join(scratch, 'absent.json'), {
      NODE_ENV: 'production', BOSS_PASSWORD: 'ProductionTestPassword1234', RENDER_EXTERNAL_URL: 'https://test.example',
    });
    await api('/api/login', { instance: production, body: { username: 'boss', password: 'boss1234' }, status: 401 });
    await api('/api/login', { instance: production, body: { username: 'demo', password: 'demo1234' }, status: 401 });
    const response = await fetch(production.url + '/api/login', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'boss', password: 'ProductionTestPassword1234' }),
    });
    assert.equal(response.status, 200);
    assert.match(response.headers.get('set-cookie'), /; Secure/);
    await stop(production);
  });
  await t.test('a malformed address gets an error instead of stopping the site', async () => {
    // fetch 會先檢查網址，所以直接用 socket 送出瀏覽器不會送的內容。
    const answer = await new Promise((resolve, reject) => {
      const socket = net.connect(Number(new URL(app.url).port), '127.0.0.1', () => socket.write('GET // HTTP/1.1\r\nHost: x\r\nConnection: close\r\n\r\n'));
      let text = '';
      socket.on('data', chunk => { text += chunk; });
      socket.on('close', () => resolve(text));
      socket.on('error', reject);
    });
    assert.match(answer, /^HTTP\/1\.1 400 /);
    assert.equal((await api('/healthz')).value.status, 'ok');
  });
  await t.test('login pages show demo accounts locally but never in production', async () => {
    const page = async (instance, route) => {
      const response = await fetch(instance.url + route);
      assert.equal(response.status, 200);
      return response.text();
    };
    const hint = /示範帳號|demo1234|boss1234/;
    assert.match(await page(app, '/'), hint);
    assert.match(await page(app, '/boss'), hint);
    const production = await start(importedSchema, path.join(scratch, 'absent.json'), {
      NODE_ENV: 'production', BOSS_PASSWORD: 'ProductionTestPassword1234', RENDER_EXTERNAL_URL: 'https://test.example',
    });
    for (const route of ['/', '/boss', '/shop', '/pos']) {
      const html = await page(production, route);
      assert.doesNotMatch(html, hint, route);
      assert.match(html, /name="password"[\s\S]*<\/form>[\s\S]*<\/html>/, `${route} 仍要有完整的登入表單`);
    }
    await stop(production);
  });
  await t.test('accepting an order after its pickup time cancels it at once instead of only saying so', async () => {
    const site = await start(importedSchema);
    const manager = (await api('/api/login', { instance: site, body: { username: 'boss', password: 'ProductionTestPassword1234' } })).cookie;   // 前面的正式環境測試換過密碼
    const late = (await api('/api/register', { instance: site, body: { username: 'late', password: 'late1234', name: '晚到同學' } })).cookie;
    await storage.pool.query(`UPDATE "${importedSchema}".users SET points = 10 WHERE username = 'late'`);
    const order = (await api('/api/orders', { instance: site, cookie: late, body: { ...orderBody, pickupTime: '08:15', usePoints: 10 }, status: 201 })).value;
    const points = async () => (await api('/api/me', { instance: site, cookie: late })).value.points;
    assert.equal(await points(), 0);
    await setClock('2030-01-01T00:20:00.000Z', site);
    const received = await listen(site, late);
    const answer = await api(`/api/boss/orders/${order.id}/accept`, { instance: site, cookie: manager, body: {}, status: 400 });
    assert.match(answer.value.error, /取餐時間已經過了，系統已自動取消/);
    // 直接查資料庫：不等每 30 秒一次的排程，回應時就已經取消並退回點數
    const saved = (await storage.pool.query(`SELECT status, cancel_reason, number FROM "${importedSchema}".orders WHERE id = $1`, [order.id])).rows[0];
    assert.equal(saved.status, '已取消');
    assert.match(saved.cancel_reason, /未在取餐時間前接單/);
    assert.equal(saved.number, null);
    assert.equal(await points(), 10);
    // 顧客的頁面也會收到通知
    await received(/event: order\ndata: .*已取消/);
    await stop(site);
  });
  await t.test('an order nobody picked up leaves the revenue but keeps its slot, and can still be settled that day', async () => {
    const site = await start(importedSchema);
    const manager = (await api('/api/login', { instance: site, body: { username: 'boss', password: 'ProductionTestPassword1234' } })).cookie;
    const absent = (await api('/api/register', { instance: site, body: { username: 'absent', password: 'absent1234', name: '沒來同學' } })).cookie;
    await storage.pool.query(`UPDATE "${importedSchema}".users SET points = 20 WHERE username = 'absent'`);
    await api('/api/boss/settings', { instance: site, cookie: manager, method: 'PUT', body: { open: '00:00', close: '23:59', accepting: true, pointRate: 30, slotCapacity: 50 } });
    const points = async () => (await api('/api/me', { instance: site, cookie: absent })).value.points;
    const order = async (qty, usePoints = 0) => (await api('/api/orders', { instance: site, cookie: absent, body: { ...orderBody, pickupTime: '08:15', usePoints, items: [{ ...orderBody.items[0], qty }] }, status: 201 })).value;
    const act = (o, action, body = {}, status = 200) => api(`/api/boss/orders/${o.id}/${action}`, { instance: site, cookie: manager, body, status });
    // 統計、歷史報表與今日帳單的數字要一致
    const report = async () => {
      const get = async route => (await api(route, { instance: site, cookie: manager })).value;
      const stats = await get('/api/boss/stats?range=today'), history = (await get('/api/boss/history?from=2030-01-01&to=2030-01-01')).summary, bill = (await get('/api/boss/daily-bill')).summary;
      const same = values => { assert.equal(new Set(values).size, 1, JSON.stringify(values)); return values[0]; };
      const count = status => same([stats, history].map(s => s.statusCounts[status] || 0));
      return { revenue: same([stats.revenue, history.revenue, bill.revenue]), missed: same([count('未取餐'), bill.noShow]), cancelled: same([count('已取消'), bill.cancelled]), portions: (await get('/api/menu')).shop.slotLoad['08:15'] };
    };

    const [missed, spent, cooking, waiting] = [await order(3, 10), await order(2, 10), await order(1), await order(1)];
    for (const o of [missed, spent, cooking]) await act(o, 'accept');
    await act(missed, 'status', { status: '製作完成' });
    const counter = (await api('/api/pos/orders', { instance: site, cookie: manager, body: { items: orderBody.items, dining: '外帶', payMethod: '行動支付' }, status: 201 })).value;
    const accepted = await report();
    // 取餐時間過 30 分鐘以後才能標記，而且只限店家接了、還沒付款的線上訂單
    assert.match((await act(missed, 'no-show', {}, 400)).value.error, /30 分鐘/);
    await setClock('2030-01-01T00:44:00.000Z', site);
    await act(missed, 'no-show', {}, 400);
    await setClock('2030-01-01T00:45:00.000Z', site);
    assert.match((await act(waiting, 'no-show', {}, 400)).value.error, /待接單/);
    assert.match((await act(counter, 'no-show', {}, 400)).value.error, /現場單/);
    await api(`/api/boss/orders/${missed.id}/no-show`, { instance: site, cookie: absent, body: {}, status: 403 });
    assert.deepEqual(await report(), accepted);

    // 從後台按「未取餐」：不算營業額、退回點數；餐點已經做了，時段份數不釋出
    const now = '2030-01-01T00:45:00.000Z';
    const early = await openPage('/boss', { url: site.url, cookie: manager, now: '2030-01-01T00:44:00.000Z' });
    assert.doesNotMatch(early.html('#lReady') + early.html('#lMaking'), /未取餐/, '還沒到時間不顯示按鈕');
    const page = await openPage('/boss', { url: site.url, cookie: manager, now });
    for (const [place, o] of [['#lReady', missed], ['#lMaking', cooking]]) assert.ok(page.html(place).includes(`noShow(${o.id})`), place);
    assert.ok(!page.html('#lMaking').includes(`noShow(${counter.id})`), '現場單已經付款，沒有這個按鈕');
    await page.run(`noShow(${missed.id})`);
    assert.match(page.messages.join(), /未取餐/);
    const saved = async o => (await storage.pool.query(`SELECT status, no_show_at, cancel_reason, points_earned FROM "${importedSchema}".orders WHERE id = $1`, [o.id])).rows[0];
    assert.deepEqual(await saved(missed), { status: '已取消', no_show_at: new Date(now), cancel_reason: '過了取餐時間沒有來取餐', points_earned: 0 });
    assert.deepEqual(await report(), { ...accepted, revenue: accepted.revenue - 65, missed: accepted.missed + 1 });
    assert.equal(await points(), 10);

    // 各畫面都顯示未取餐，不會和一般取消混在一起
    await page.run("show('history')");
    await page.run(`hist.orders = hist.orders.filter(o => o.id === ${missed.id}); renderHistory()`);
    const mine = await openPage('/', { url: site.url, cookie: absent }), paper = await openPage('/bill', { url: site.url, cookie: manager });
    for (const [name, html] of [['後台', page.html('#lDone')], ['歷史報表', page.html('#history')], ['CSV', await page.run('historyCsv()')], ['我的訂單', mine.html('#orders')], ['帳單', paper.html('#bill')]]) assert.match(html, /未取餐/, name);
    assert.match(mine.html('#orders'), /沒有來取餐，使用的點數已退回/);
    assert.match(paper.html('#bill'), /不計入營業額：[^。]*未取餐 1 單/);

    // 當天晚到：補收款後恢復成已取餐，退回的點數再扣一次
    await act(missed, 'status', { status: '已取餐' }, 400);
    assert.match(page.html('#lDone'), new RegExp(`pickUp\\(${missed.id}\\)`));
    await page.run(`pickUp(${missed.id})`);
    await page.run("pay('現金')");
    assert.deepEqual(await saved(missed), { status: '已取餐', no_show_at: null, cancel_reason: null, points_earned: 2 });
    assert.deepEqual(await report(), accepted);
    assert.equal(await points(), 2);
    // 退回的點數已經用掉，或隔天才來，就請顧客重新點餐
    await act(spent, 'no-show');
    assert.equal(await points(), 12);
    await api('/api/orders', { instance: site, cookie: absent, body: { ...orderBody, pickupTime: '09:15', usePoints: 12 }, status: 201 });
    assert.match((await act(spent, 'status', { status: '已取餐', payMethod: '現金' }, 400)).value.error, /點數已經用掉.*POS/);
    await act(cooking, 'no-show');
    await setClock('2030-01-02T00:00:00.000Z', site);
    assert.match((await act(cooking, 'status', { status: '已取餐', payMethod: '現金' }, 400)).value.error, /當天.*POS/);
    assert.equal((await saved(cooking)).status, '已取消');
    await stop(site);
  });
  await t.test('three missed pickups within 30 days pause online ordering until one expires or the boss lifts it', async () => {
    const site = await start(importedSchema);
    const now = '2030-01-01T00:45:00.000Z';
    const manager = (await api('/api/login', { instance: site, body: { username: 'boss', password: 'ProductionTestPassword1234' } })).cookie;
    const regular = (await api('/api/register', { instance: site, body: { username: 'regular', password: 'regular1234', name: '常忘記同學' } })).cookie;
    const send = async (pickupTime, status = 201, extra = {}) => (await api('/api/orders', { instance: site, cookie: regular, body: { ...orderBody, pickupTime, ...extra }, status })).value;
    const act = (o, action, body = {}) => api(`/api/boss/orders/${o.id}/${action}`, { instance: site, cookie: manager, body });
    const blocked = async () => (await api('/api/me', { instance: site, cookie: regular })).value.blocked;
    const list = async () => (await api('/api/boss/blocked', { instance: site, cookie: manager })).value;
    const requestKey = 'ef'.repeat(16);
    const missed = [await send('08:15', 201, { requestKey }), await send('08:15'), await send('08:15')];
    for (const o of missed) await act(o, 'accept');
    await setClock(now, site);
    await act(missed[0], 'no-show');
    await act(missed[1], 'no-show');
    assert.equal(await blocked(), '');
    const next = await send('09:15');   // 兩次以內照常點餐
    await act(next, 'accept');
    assert.deepEqual(await list(), []);

    // 第三次：開著的頁面馬上收到通知，之後不能再下單；已經成立的訂單不受影響
    const received = await listen(site, regular);
    await act(missed[2], 'no-show');
    await received(/event: me\ndata: .*暫停到/);
    const reason = /30 天有 3 次沒有來取餐，線上點餐暫停到 01\/31 08:45/;
    assert.match(await blocked(), reason);
    assert.match((await send('09:30', 403)).error, reason);
    assert.equal((await send('09:30', 200, { requestKey })).id, missed[0].id, '重送以前的訂單仍回傳原本那張');
    const cart = await openPage('/', { url: site.url, cookie: regular });
    await cart.run("cart.push({ type: 'item', ref: 5, qty: 1, key: 'tea', choices: { '冰塊': ['少冰'], '甜度': ['無糖'] } }); renderCart()");
    assert.match(cart.html('#cart'), reason);
    assert.equal(cart.find('#btnSubmit').disabled, true);

    // 其中一次滿 30 天就自動恢復
    const shift = days => storage.pool.query(`UPDATE "${importedSchema}".orders SET no_show_at = no_show_at + make_interval(days => $1) WHERE id = $2`, [days, missed[0].id]);
    await shift(-30);
    assert.equal(await blocked(), '');
    assert.deepEqual(await list(), []);
    await shift(30);
    assert.match(await blocked(), reason);

    // 老闆可以提早恢復，之前的次數不再計算
    await api('/api/boss/blocked', { instance: site, cookie: regular, status: 403 });
    const [customer] = await list();
    assert.deepEqual([customer.name, customer.orders.map(o => o.number).length], ['常忘記同學', 3]);
    await api(`/api/boss/users/${customer.id}/unblock`, { instance: site, cookie: regular, body: {}, status: 403 });
    const office = await openPage('/boss', { url: site.url, cookie: manager, now });
    await office.run("show('settings')");
    assert.match(office.html('#blockPanel'), /常忘記同學[\s\S]*01\/31 08:45/);
    await office.run(`unblock(${customer.id})`);
    assert.doesNotMatch(office.html('#blockPanel'), /常忘記同學/);
    assert.equal(await blocked(), '');
    await send('09:30');
    await setClock('2030-01-01T01:45:00.000Z', site);
    await act(next, 'no-show');
    assert.equal(await blocked(), '');
    // 購物車送出前先說明規則
    const reminder = await openPage('/', { url: site.url, cookie: regular });
    await reminder.run("cart.push({ type: 'item', ref: 5, qty: 1, key: 'tea', choices: { '冰塊': ['少冰'], '甜度': ['無糖'] } }); renderCart(); review()");
    assert.match(reminder.html('#confirmBody'), /30 天內 3 次沒有來取餐，會暫停線上點餐/);
    await stop(site);
  });
  await t.test('a slow login service never blocks other requests, and failed logins create no account', async () => {
    // 假的 GitHub：每個請求要等測試放行才回應，用來模擬對方很慢。
    const held = [];
    let hold = true, profile = { id: 42, login: 'octocat', name: '第三方同學' }, profileStatus = 200;
    const service = http.createServer((req, res) => {
      const answer = () => {
        const token = req.url.includes('access_token');
        res.writeHead(token ? 200 : profileStatus, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(token ? { access_token: 'fake' } : profile));
      };
      if (hold) held.push(answer); else answer();
    });
    await new Promise(resolve => service.listen(0, '127.0.0.1', resolve));
    let site;
    const login = () => fetch(`${site.url}/auth/github/callback?code=c&state=s`, { headers: { Cookie: 'oauth_state=s' }, redirect: 'manual' });
    const members = async () => (await storage.pool.query(`SELECT username, provider_id FROM "${importedSchema}".users WHERE provider = 'github' ORDER BY id`)).rows;
    const until = async ready => { while (!ready()) await new Promise(resolve => setTimeout(resolve, 5)); };
    try {
      site = await start(importedSchema, undefined, {
        GITHUB_CLIENT_ID: 'test', GITHUB_CLIENT_SECRET: 'test', FAKE_LOGIN_SERVICE: `http://127.0.0.1:${service.address().port}`,
      }, ['--require', path.join(__dirname, 'login-service.cjs')]);
      // 登入卡在等待對方時，菜單、登入等其他功能照常回應
      const waiting = login();
      waiting.catch(() => {});   // 前面的檢查失敗時，錯誤訊息才不會被這個請求蓋掉
      await until(() => held.length === 1);
      const others = await Promise.all(['/api/menu', '/api/me', '/api/auth/providers'].map(route => fetch(site.url + route, { signal: AbortSignal.timeout(900) })));
      assert.deepEqual(others.map(r => r.status), [200, 200, 200]);
      assert.deepEqual(await members(), []);
      hold = false;
      held.splice(0).forEach(answer => answer());
      const done = await waiting;
      assert.deepEqual([done.status, done.headers.get('location')], [302, '/']);
      const cookie = done.headers.get('set-cookie').split(';')[0];
      assert.equal((await api('/api/me', { instance: site, cookie })).value.name, '第三方同學');
      assert.equal((await login()).status, 302);
      assert.deepEqual(await members(), [{ username: 'github_42', provider_id: '42' }], '再次登入是同一個帳號');

      // 對方一直沒有回應：到時間就放棄；同時等待的登入太多時，後面的請稍後再試
      hold = true;
      const many = await Promise.all(Array.from({ length: 25 }, login));
      assert.deepEqual([...new Set(many.map(r => r.status))].sort(), [503, 504]);
      assert.equal(many.filter(r => r.status === 504).length, 20);
      assert.match(await many.find(r => r.status === 504).text(), /GitHub 沒有回應/);
      hold = false;
      assert.equal((await login()).status, 302, '等待的名額要釋放');

      // 沒拿到使用者編號就不能登入，否則大家會共用同一個帳號
      profileStatus = 401;
      profile = { message: 'Bad credentials' };
      const failed = await login();
      assert.equal(failed.status, 502);
      assert.equal(failed.headers.get('set-cookie'), null);
      profileStatus = 200;
      assert.equal((await login()).status, 502);
      service.closeAllConnections();
      await new Promise(resolve => service.close(resolve));
      assert.equal((await login()).status, 502, '連不上對方');
      assert.equal((await fetch(`${site.url}/auth/github/callback?code=c&state=other`, { headers: { Cookie: 'oauth_state=s' } })).status, 400);
      assert.equal((await members()).length, 1);
    } finally {
      service.closeAllConnections();
      service.close();
      await stop(site);
    }
  });
  await t.test('the cart and the confirmation tell customers when to pay', async () => {
    const payer = (await api('/api/register', { body: { username: 'payer', password: 'payer1234', name: '付款同學' } })).cookie;
    await storage.pool.query(`UPDATE "${schema}".users SET points = 100 WHERE username = 'payer'`);
    const page = await openPage('/', { url: app.url, cookie: payer });
    assert.doesNotMatch(page.html('#cart'), /付款/, '還沒點餐時不提付款');
    await page.run("cart.push({ type: 'item', ref: 5, qty: 1, key: 'tea', choices: { '冰塊': ['少冰'], '甜度': ['無糖'] } }); renderCart()");
    assert.match(page.html('#totals'), /\$20[\s\S]*取餐時到櫃檯付款/);
    await page.run('review()');
    assert.match(page.html('#confirmBody'), /取餐時到櫃檯付款/);
    // 點數付清就不用再付錢，不可以叫顧客到櫃檯付款
    page.find('#ptsIn').value = '20';
    await page.run('renderTotals(); review()');
    for (const place of ['#totals', '#confirmBody']) {
      assert.match(page.html(place), /不用付款/, place);
      assert.doesNotMatch(page.html(place), /櫃檯付款/, place);
    }
  });
  await t.test('online orders say whether to eat in or take away', async () => {
    const diner = (await api('/api/register', { body: { username: 'diner', password: 'diner1234', name: '用餐同學' } })).cookie;
    for (const dining of [undefined, '站著吃', ['內用']]) {
      const refused = await api('/api/orders', { cookie: diner, body: { ...orderBody, dining }, status: 400 });
      assert.match(refused.value.error, /請選擇內用或外帶/);
    }
    // 從顧客頁點餐：預設外帶；改成內用後，購物車重畫也不會跑掉
    const page = await openPage('/', { url: app.url, cookie: diner });
    await page.run("cart.push({ type: 'item', ref: 5, qty: 1, key: 'tea', choices: { '冰塊': ['少冰'], '甜度': ['無糖'] } }); renderCart(); review()");
    assert.match(page.html('#cart'), /value="外帶" checked/);
    assert.match(page.html('#confirmBody'), /用餐方式：<b>外帶/);
    await page.run("dining = '內用'; renderCart(); review()");
    assert.match(page.html('#cart'), /value="內用" checked/);
    assert.match(page.html('#confirmBody'), /用餐方式：<b>內用/);
    await page.run("$('#cOk').onclick()");
    assert.match(page.html('#orders'), /內用/);
    const [order] = (await api('/api/my/orders', { cookie: diner })).value;
    const saved = async () => (await storage.pool.query(`SELECT dining FROM "${schema}".orders WHERE id = $1`, [order.id])).rows[0].dining;
    assert.deepEqual([order.dining, await saved()], ['內用', '內用']);
    // 老闆備餐和對帳時都看得到
    const views = async () => {
      const [mine, orders, bill] = [await openPage('/', { url: app.url, cookie: diner }), await openPage('/boss', { url: app.url, cookie: boss }), await openPage('/bill', { url: app.url, cookie: boss })];
      return [mine.html('#orders'), orders.html('#lPending'), bill.html('#bill')];
    };
    for (const html of await views()) assert.match(html, /內用/);
    // 以前的線上訂單沒有這個值，畫面照常顯示
    await storage.pool.query(`UPDATE "${schema}".orders SET dining = NULL WHERE id = $1`, [order.id]);
    for (const html of await views()) {
      assert.match(html, new RegExp(`#${order.id}\\b`));
      assert.doesNotMatch(html, /內用|undefined|null/);
    }
    await api(`/api/orders/${order.id}/cancel`, { cookie: diner, body: {} });
  });
  await t.test('online orders record how they were paid at pickup and the daily bill adds up', async () => {
    const buyer = (await api('/api/register', { body: { username: 'buyer', password: 'buyer1234', name: '取餐同學' } })).cookie;
    await storage.pool.query(`UPDATE "${schema}".users SET points = 20 WHERE username = 'buyer'`);
    const summary = async () => (await api('/api/boss/daily-bill', { cookie: boss })).value.summary;
    const before = await summary();
    const move = (order, body, status = 200) => api(`/api/boss/orders/${order.id}/status`, { cookie: boss, body, status });
    const ready = async (qty, usePoints = 0) => {
      const order = (await api('/api/orders', { cookie: buyer, body: { ...orderBody, pickupTime: '11:00', usePoints, items: [{ ...orderBody.items[0], qty }] }, status: 201 })).value;
      await api(`/api/boss/orders/${order.id}/accept`, { cookie: boss, body: {} });
      await move(order, { status: '製作完成' });
      return order;
    };
    const [cash, mobile, unpaid, old] = [await ready(1), await ready(2), await ready(3), await ready(4)];
    const free = (await api('/api/orders', { cookie: buyer, body: { ...orderBody, pickupTime: '11:00', usePoints: 20, items: [{ type: 'item', ref: 5, qty: 1, choices: { '冰塊': ['少冰'], '甜度': ['無糖'] } }] }, status: 201 })).value;
    await api(`/api/boss/orders/${free.id}/accept`, { cookie: boss, body: {} });
    await move(free, { status: '製作完成' });

    // 沒選或選錯付款方式就不能完成取餐，訂單維持原狀
    for (const payMethod of [undefined, '信用卡', ['現金']]) {
      assert.match((await move(cash, { status: '已取餐', payMethod }, 400)).value.error, /請選擇付款方式/);
    }
    const saved = async order => (await storage.pool.query(`SELECT status, pay_method, points_earned FROM "${schema}".orders WHERE id = $1`, [order.id])).rows[0];
    assert.deepEqual(await saved(cash), { status: '製作完成', pay_method: null, points_earned: 0 });

    // 後台按「已取餐」：先問付款方式，選了才完成；點數付清的直接完成
    const page = await openPage('/boss', { url: app.url, cookie: boss });
    await page.run(`pickUp(${cash.id})`);
    assert.equal(page.find('#dlgPay').open, true);
    assert.equal(page.find('#payTotal').textContent, '$25');
    assert.equal((await saved(cash)).status, '製作完成');
    await page.run("pay('現金')");
    assert.equal(page.find('#dlgPay').open, false);
    assert.deepEqual(await saved(cash), { status: '已取餐', pay_method: '現金', points_earned: 0 });
    await page.run(`pickUp(${free.id})`);
    assert.equal(page.find('#dlgPay').open, false);
    assert.deepEqual(await saved(free), { status: '已取餐', pay_method: null, points_earned: 0 });
    await move(mobile, { status: '已取餐', payMethod: '行動支付' });
    assert.deepEqual(await saved(mobile), { status: '已取餐', pay_method: '行動支付', points_earned: 1 });
    // 現場單點餐時已經付過，取餐時不可蓋掉原本的付款方式
    const counter = (await api('/api/pos/orders', { cookie: boss, body: { items: orderBody.items, dining: '內用', payMethod: '行動支付' }, status: 201 })).value;
    await move(counter, { status: '製作完成' });
    assert.equal((await move(counter, { status: '已取餐', payMethod: '現金' })).value.payMethod, '行動支付');
    // 升級前就取餐的訂單沒有記錄付款方式
    await storage.pool.query(`UPDATE "${schema}".orders SET status = '已取餐' WHERE id = $1`, [old.id]);

    const after = await summary();
    const added = kind => [after[kind].orders - before[kind].orders, after[kind].revenue - before[kind].revenue];
    assert.deepEqual(['onlineCash', 'onlineMobile', 'onlineUnpaid', 'onlineUnrecorded', 'onlineFree', 'cash', 'mobile'].map(added),
      [[1, 25], [1, 50], [1, 75], [1, 100], [1, 0], [0, 0], [1, 75]]);
    const kinds = ['cash', 'mobile', 'onlineCash', 'onlineMobile', 'onlineUnpaid', 'onlineUnrecorded', 'onlineFree'];
    const total = field => kinds.reduce((sum, kind) => sum + after[kind][field], 0);
    assert.deepEqual([total('revenue'), total('orders')], [after.revenue, after.orders], '各項加總要等於營業額');
    const paper = (await openPage('/bill', { url: app.url, cookie: boss })).html('#bill');
    for (const text of ['線上現金', '線上行動支付', '線上未付款', '線上未記錄付款方式', '線上點數全額折抵', '線上外帶，現金', '線上外帶，未付款', `現金合計（櫃檯＋線上）</span><span>$${after.cash.revenue + after.onlineCash.revenue}<`]) assert.ok(paper.includes(text), text);
    assert.doesNotMatch(paper, /undefined|null/);
    await api(`/api/boss/orders/${counter.id}/cancel`, { cookie: boss, body: {} });   // 後面的測試會核對現場單的單數
  });
  await t.test('changes missed while live updates were off still alert the boss and the customer', async () => {
    const watcher = (await api('/api/register', { body: { username: 'watcher', password: 'watcher1234', name: '等餐同學' } })).cookie;
    const order = async pickupTime => (await api('/api/orders', { cookie: watcher, body: { ...orderBody, pickupTime }, status: 201 })).value;
    const early = await order('12:00');   // 打開後台之前就有的訂單
    const office = await openPage('/boss', { url: app.url, cookie: boss }), phone = await openPage('/', { url: app.url, cookie: watcher });
    for (const page of [office, phone]) { await page.streams[0].accept(); await page.streams[0].refuse(); }
    const late = await order('12:30');
    const accepted = (await api(`/api/boss/orders/${early.id}/accept`, { cookie: boss, body: {} })).value;
    await api('/api/boss/menu/6/soldout', { cookie: boss, body: { soldOut: true } });
    await storage.pool.query(`UPDATE "${schema}".users SET points = 33 WHERE username = 'watcher'`);
    assert.deepEqual([office.messages, phone.messages], [[], []]);
    for (const page of [office, phone]) { await page.wait(60); await page.streams.at(-1).accept(); }
    // 後台：只提醒中斷期間的新訂單，原本就在的不用
    assert.deepEqual(office.messages, ['新訂單！｜等餐同學・12:30 取餐・$75']);
    assert.ok(office.html('#lPending').includes(`訂單 #${late.id}`));
    assert.ok(office.html('#lMaking').includes(accepted.number));
    // 顧客：接單通知、菜單和點數都要補上
    assert.deepEqual(phone.messages, [`店家已接單｜取餐號碼 ${accepted.number}，預計 12:00 取餐`]);
    assert.match(phone.html('#orders'), /已接單・製作中/);
    assert.match(phone.html('#menu'), /今日售完/);
    assert.match(phone.html('#userbox'), /點數 33/);
    // 補上之後同一件事不再提醒第二次
    await office.streams.at(-1).receive('order', late);
    await phone.streams.at(-1).receive('order', accepted);
    assert.deepEqual([office.messages.length, phone.messages.length], [1, 1]);
    // 顧客看別的網站時餐點完成，按上一頁回來才知道；購物車的內容還在
    await phone.run("cart = [{ type: 'item', ref: 1, key: 'item:1', qty: 2 }]; renderCart()");
    await phone.leave();
    await api(`/api/boss/orders/${early.id}/status`, { cookie: boss, body: { status: '製作完成' } });
    await phone.back();
    await phone.streams.at(-1).accept();
    assert.deepEqual(phone.messages.slice(1), [`餐點完成，請取餐｜取餐號碼 ${accepted.number}`]);
    assert.match(phone.html('#cart'), /蛋餅[\s\S]*<\/button>2<button/);
    // 在同一頁重新登入會換一條新的連線，舊的不可以跟著回來
    const { length } = phone.streams;
    await phone.run('afterLogin(false)');
    await phone.leave();
    await phone.back();
    assert.deepEqual(phone.streams.slice(length - 1).map(s => s.readyState), [2, 2, 0]);
    await api('/api/boss/menu/6/soldout', { cookie: boss, body: { soldOut: false } });
    for (const o of [early, late]) await api(`/api/boss/orders/${o.id}/cancel`, { cookie: boss, body: {} });
  });
  await t.test('the boss and the customer are still alerted while their pages are in the background', async () => {
    const waiting = (await api('/api/register', { body: { username: 'waiting', password: 'waiting1234', name: '背景同學' } })).cookie;
    const office = await openPage('/boss', { url: app.url, cookie: boss }), phone = await openPage('/', { url: app.url, cookie: waiting });
    for (const page of [office, phone]) {
      await page.run("beep = () => toasts.push('提示音')");
      await page.streams[0].accept();
      await page.hide();
    }
    const order = (await api('/api/orders', { cookie: waiting, body: { ...orderBody, pickupTime: '12:00' }, status: 201 })).value;
    for (const page of [office, phone]) await page.streams[0].receive('order', order);   // 伺服器同時通知老闆和這位顧客
    assert.deepEqual(office.messages, ['新訂單！｜背景同學・12:00 取餐・$75', '提示音']);
    const accepted = (await api(`/api/boss/orders/${order.id}/accept`, { cookie: boss, body: {} })).value;
    await phone.streams[0].receive('order', accepted);
    assert.deepEqual(phone.messages, [`店家已接單｜取餐號碼 ${accepted.number}，預計 12:00 取餐`, '提示音']);
    for (const page of [office, phone]) {
      await page.show();
      assert.deepEqual(page.streams.map(s => s.readyState), [1], '切換分頁時連線不可以中斷');
    }
    await api(`/api/boss/orders/${order.id}/cancel`, { cookie: boss, body: {} });
  });
  await t.test('pickup slot capacity blocks full 15-minute slots, frees cancelled portions and survives restart', async () => {
    const settings = { open: '00:00', close: '23:59', accepting: true, pointRate: 30 };
    await api('/api/boss/settings', { cookie: boss, method: 'PUT', body: { ...settings, slotCapacity: 201 }, status: 400 });
    await api('/api/boss/settings', { cookie: customer, method: 'PUT', body: { ...settings, slotCapacity: 4 }, status: 403 });
    await api('/api/boss/settings', { cookie: boss, method: 'PUT', body: { ...settings, slotCapacity: 4 } });
    // 09:00 時段已有一筆已取餐訂單（3 份）；已取消的訂單不佔名額。
    let shop = (await api('/api/menu')).value.shop;
    assert.equal(shop.slotCapacity, 4);
    assert.equal(shop.slotMinutes, 15);
    assert.equal(shop.slotLoad['09:00'], 3);
    const portions = (qty, pickupTime) => ({ ...orderBody, pickupTime, items: [{ ...orderBody.items[0], qty }] });
    const full = await api('/api/orders', { cookie: customer, body: portions(2, '09:10'), status: 409 });
    assert.match(full.value.error, /09:00–09:14 的取餐時段已滿（剩 1 份.*最近可取餐時間為 09:15/);
    const last = (await api('/api/orders', { cookie: customer, body: portions(1, '09:05'), status: 201 })).value;
    assert.equal((await api('/api/menu')).value.shop.slotLoad['09:00'], 4);
    await api('/api/orders', { cookie: customer, body: portions(2, '09:15'), status: 201 });
    await api(`/api/orders/${last.id}/cancel`, { cookie: customer, body: {} });
    shop = (await api('/api/menu')).value.shop;
    assert.equal(shop.slotLoad['09:00'], 3);
    assert.equal(shop.slotLoad['09:15'], 2);
    // 只剩 1 份時，兩張同時送出的訂單只有一張成功。
    const responses = await Promise.all([1, 2].map(() => fetch(app.url + '/api/orders', {
      method: 'POST', headers: { Cookie: customer, 'Content-Type': 'application/json' }, body: JSON.stringify(portions(1, '09:10')),
    })));
    assert.deepEqual(responses.map(r => r.status).sort(), [201, 409]);
    await stop(app);
    app = await start();
    assert.equal((await api('/api/boss/settings', { cookie: boss })).value.slotCapacity, 4);
    assert.equal((await api('/api/menu')).value.shop.slotLoad['09:00'], 4);
    const stored = await storage.pool.query(`SELECT slot_capacity FROM "${schema}".settings`);
    assert.equal(stored.rows[0].slot_capacity, 4);
  });
  await t.test('full slots shift the pickup time with the customer recorded original choice', async () => {
    // 09:00 時段已滿：顧客原選 09:10，前端順延到 09:15 後送出，訂單保留原選時間。
    await api('/api/orders', { cookie: customer, body: { ...orderBody, items: [{ ...orderBody.items[0], qty: 1 }], pickupTime: '09:10' }, status: 409 });
    const shifted = (await api('/api/orders', { cookie: customer, body: { ...orderBody, items: [{ ...orderBody.items[0], qty: 1 }], pickupTime: '09:15', requestedTime: '09:10' }, status: 201 })).value;
    assert.equal(shifted.pickupTime, '09:15');
    assert.equal(shifted.requestedTime, '09:10');
    await api('/api/orders', { cookie: customer, body: { ...orderBody, items: [{ ...orderBody.items[0], qty: 1 }], pickupTime: '09:20', requestedTime: '09:25' }, status: 400 });
    await stop(app);
    app = await start();
    const mine = (await api('/api/my/orders', { cookie: customer })).value;
    assert.equal(mine.find(order => order.id === shifted.id).requestedTime, '09:10');
    assert.equal(mine.filter(order => order.requestedTime).length, 1);
  });
  await t.test('counter POS orders are paid, numbered, counted in slots and never award points', async () => {
    const item = (await api('/api/menu')).value.menu.find(m => m.id === 4);
    const line = { ...orderBody.items[0], qty: 2, price: 1 };   // 前端送的價格不採用，伺服器重新計價
    const pos = (body, status = 201, cookie = boss) => api('/api/pos/orders', { cookie, body, status });
    await pos({ items: [line], dining: '內用', payMethod: '現金', cashReceived: 500 }, 403, customer);
    const short = await pos({ items: [line], dining: '內用', payMethod: '現金', cashReceived: 10 }, 400);
    assert.match(short.value.error, /收款金額不足/);
    await pos({ items: [line], payMethod: '現金', cashReceived: 500 }, 400);
    await pos({ items: [line], dining: '內用', payMethod: '信用卡' }, 400);
    const before = (await api('/api/menu')).value.shop.slotLoad['08:00'] || 0;
    const cash = (await pos({ items: [line], dining: '內用', payMethod: '現金', cashReceived: 500, remark: '不要切' })).value;
    assert.equal(cash.source, 'pos');
    assert.equal(cash.status, '已接單');
    assert.match(cash.number, /^A\d{2}$/);
    assert.equal(cash.total, item.price * 2);
    assert.equal(cash.cashReceived, 500);
    assert.equal(cash.pickupTime, '08:00');
    const mobile = (await pos({ items: [{ type: 'combo', ref: 1, qty: 1, parts: [{}, { '冰塊': ['去冰'], '甜度': ['半糖'] }] }], dining: '外帶', payMethod: '行動支付' })).value;
    assert.equal(mobile.payMethod, '行動支付');
    assert.equal(mobile.cashReceived, undefined);
    assert.notEqual(mobile.number, cash.number);
    // 現場單算進時段份數，不出現在顧客的訂單裡
    assert.equal((await api('/api/menu')).value.shop.slotLoad['08:00'], before + 3);
    assert.ok((await api('/api/my/orders', { cookie: customer })).value.every(order => order.source !== 'pos'));
    // 走完製作流程也不發點數給任何人
    const bossPoints = (await api('/api/me', { cookie: boss })).value.points;
    await api(`/api/boss/orders/${cash.id}/status`, { cookie: boss, body: { status: '製作完成' } });
    const picked = (await api(`/api/boss/orders/${cash.id}/status`, { cookie: boss, body: { status: '已取餐' } })).value;
    assert.equal(picked.pointsEarned, 0);
    assert.equal((await api('/api/me', { cookie: boss })).value.points, bossPoints);
    const stats = (await api('/api/boss/stats?range=today', { cookie: boss })).value;
    assert.equal(stats.bySource.pos.orders, 2);
    assert.equal(stats.bySource.pos.revenue, cash.total + mobile.total);
    await stop(app);
    app = await start();
    const stored = (await api('/api/boss/orders', { cookie: boss })).value.find(order => order.id === cash.id);
    assert.deepEqual([stored.source, stored.dining, stored.payMethod, stored.cashReceived, stored.remark], ['pos', '內用', '現金', 500, '不要切']);
    const row = await storage.pool.query(`SELECT source, pay_method FROM "${schema}".orders WHERE id = $1`, [mobile.id]);
    assert.deepEqual(row.rows[0], { source: 'pos', pay_method: '行動支付' });
  });
  await t.test('daily bill reads the same totals from PostgreSQL', async () => {
    const bill = (await api('/api/boss/daily-bill', { cookie: boss })).value;
    const stats = (await api('/api/boss/stats?range=today', { cookie: boss })).value;
    assert.equal(bill.date, '2030-01-01');
    assert.deepEqual([bill.summary.orders, bill.summary.revenue, bill.summary.pointsUsed], [stats.orders, stats.revenue, stats.pointsUsed]);
    assert.equal(bill.summary.subtotal - bill.summary.pointsUsed, bill.summary.revenue);
    assert.equal(bill.summary.cash.revenue + bill.summary.mobile.revenue, stats.bySource.pos.revenue);
    assert.equal(bill.items.reduce((sum, item) => sum + item.revenue, 0), bill.summary.subtotal);
  });
  await t.test('sending the same order again returns the first one instead of ordering twice', async () => {
    const repeatCustomer = (await api('/api/register', { body: { username: 'repeat1', password: 'repeat1234', name: '重送同學' } })).cookie;
    const otherCustomer = (await api('/api/register', { body: { username: 'repeat2', password: 'repeat1234', name: '另一位同學' } })).cookie;
    await storage.pool.query(`UPDATE "${schema}".users SET points = 10 WHERE username = 'repeat1'`);
    const requestKey = 'ab'.repeat(16);
    const body = { ...orderBody, items: [{ ...orderBody.items[0], qty: 4 }], pickupTime: '13:00', usePoints: 6, requestKey };
    const send = (cookie = repeatCustomer, changes = {}) => fetch(app.url + '/api/orders', { method: 'POST', headers: { Cookie: cookie, 'Content-Type': 'application/json' }, body: JSON.stringify({ ...body, ...changes }) });
    // 連按兩次：同時送達，只建立一張；時段上限 4 份，算兩次就會額滿。
    const both = await Promise.all([send(), send()]);
    assert.deepEqual(both.map(r => r.status).sort(), [200, 201]);
    const [first, second] = await Promise.all(both.map(r => r.json()));
    assert.equal(first.id, second.id);
    assert.deepEqual([first.repeated, second.repeated].filter(Boolean), [true]);
    assert.equal((await api('/api/me', { cookie: repeatCustomer })).value.points, 4, '點數只扣一次');
    assert.equal((await api('/api/menu')).value.shop.slotLoad['13:00'], 4);
    // 沒收到結果、過一陣子才再送：伺服器重啟或老闆已接單都認得
    await stop(app);
    app = await start();
    await api(`/api/boss/orders/${first.id}/accept`, { cookie: boss, body: {} });
    const late = await send(repeatCustomer, { pickupTime: '13:20' });
    assert.equal(late.status, 200);
    assert.equal((await late.json()).pickupTime, '13:00');
    assert.equal((await api('/api/my/orders', { cookie: repeatCustomer })).value.length, 1);
    // 別人剛好用同一個編號，不可看到或擋到對方的訂單
    const other = await send(otherCustomer, { pickupTime: '13:30', usePoints: 0 });
    assert.equal(other.status, 201);
    assert.notEqual((await other.json()).id, first.id);
    assert.equal((await send(repeatCustomer, { pickupTime: '13:45', usePoints: 0, requestKey: 'cd'.repeat(16) })).status, 201, '新的一張照樣可以點');
    for (const bad of ['short', 'x'.repeat(32), ['ab'.repeat(16)], 5]) assert.equal((await send(repeatCustomer, { requestKey: bad })).status, 400);
  });
  await t.test('data from the simple version moves into PostgreSQL with photos and POS orders', async () => {
    const folder = path.join(scratch, 'simple');
    const uploads = path.join(folder, 'uploads');
    const file = path.join(folder, 'shop.db');
    const simple = await start(movedSchema, undefined, { STORAGE: 'sqlite', DATABASE_URL: '', DATA_FILE: file, UPLOAD_DIR: uploads });
    const cookie = (await api('/api/login', { instance: simple, body: { username: 'boss', password: 'testboss1234' } })).cookie;
    const bytes = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a2uoAAAAASUVORK5CYII=', 'base64');
    const photo = (await api('/api/boss/upload', { instance: simple, cookie, body: { dataUrl: 'data:image/png;base64,' + bytes.toString('base64') } })).value;
    const sold = (await api('/api/pos/orders', { instance: simple, cookie, body: { items: [{ type: 'item', ref: 5, qty: 1, choices: { '冰塊': ['去冰'], '甜度': ['半糖'] } }], dining: '外帶', payMethod: '現金', cashReceived: 50 }, status: 201 })).value;
    await stop(simple);
    downgrade(file);   // 店家可能還沒開過新版，就直接改用資料庫版
    const original = fs.readFileSync(file);
    const upgraded = await start(movedSchema, undefined, { STORAGE: 'postgres', DATA_FILE: file, UPLOAD_DIR: uploads });
    assert.ok(original.equals(fs.readFileSync(file)), '原檔保留不變');
    const stored = (await api('/api/boss/orders', { instance: upgraded, cookie })).value;
    assert.deepEqual([stored[0].number, stored[0].total, stored[0].cashReceived], [sold.number, sold.total, 50]);
    const rows = await storage.pool.query(`SELECT data FROM "${movedSchema}".photos WHERE name = $1`, [photo.url.split('/').pop()]);
    assert.deepEqual(rows.rows[0].data, bytes);
    await stop(upgraded);
  });
  const everything = storage => storage.transaction(client => storage.load(client));
  await t.test('orders from long ago move from the simple version into PostgreSQL unchanged', async () => {
    const file = path.join(scratch, 'old.db');
    await stop(await start(oldSchema, undefined, { STORAGE: 'sqlite', DATABASE_URL: '', DATA_FILE: file }));
    const source = new SqliteStorage({ file });
    await source.initialize();
    await fillOldOrders(source);
    const before = await source.load();
    await source.close();
    downgrade(file);   // 舊檔還沒有未取餐的欄位，搬移時照樣要讀到全部
    for (const o of before.orders) delete o.noShowAt;
    await stop(await start(oldSchema, undefined, { DATA_FILE: file }));
    const after = await everything(old);
    assert.equal(after.orders.length, 531);
    assert.deepEqual(contents(after), contents(before));
    assert.deepEqual(after.seq, before.seq);
  });
  await t.test('reading only recent orders never loses the older ones', async () => {
    await old.pool.query(`UPDATE "${oldSchema}".orders SET no_show_at = (order_date || 'T02:00:00Z')::timestamptz WHERE id IN (521, 528, 529)`);   // 補回舊檔沒有的欄位
    await checkPartialSave(old);
  });
  await t.test('orders from long ago still count everywhere and can be handled, without being read every time', async () => {
    const before = await everything(old);
    const site = await start(oldSchema, undefined, MONTH_END, COUNTED);
    const manager = (await api('/api/login', { instance: site, body: { username: 'boss', password: 'testboss1234' } })).cookie;
    const call = async (route, more) => (await api(route, { instance: site, cookie: manager, ...more })).value;
    await call('/api/me');
    assert.deepEqual(await loaded(site), { orders: 4, ratings: 0 }, '兩張沒有結束的，加上兩張 30 天內未取餐的');
    await checkReports(call);
    assert.deepEqual(await loaded(site), { orders: 4, ratings: 0 });
    await checkByNumber(call);
    await stop(site);
    checkOnlyTouched(before, await everything(old));
  });
  await t.test('customers can still see, resend and rate orders from long ago, and missed pickups count for 30 days', async () => {
    const site = await start(oldSchema, undefined, MONTH_END);
    const manager = (await api('/api/login', { instance: site, body: { username: 'boss', password: 'testboss1234' } })).cookie;
    const call = async (route, more) => (await api(route, { instance: site, cookie: `sid=${OLD_CUSTOMER}`, ...more })).value;
    // 自己最近的 50 筆，由新到舊；第 525 號是櫃檯的現場單
    assert.deepEqual(ids(await call('/api/my/orders')), Array.from({ length: 51 }, (_, i) => 531 - i).filter(id => id !== 525));
    const again = await call('/api/orders', { body: { ...orderBody, pickupTime: '12:00', requestKey: OLD_KEY } });
    assert.deepEqual([again.id, again.date, again.repeated], [1, '2029-12-01', true], '很久以前送過的單再送一次，不可變成新的一張');
    assert.match((await call('/api/orders/3/cancel', { body: {}, status: 400 })).error, /店家已處理/);

    const rate = (id, status = 200) => call(`/api/orders/${id}/rate`, { body: { ratings: [{ ref: 'item:5', stars: 1, comment: '補寫的評價' }] }, status });
    assert.equal((await rate(41)).rated, true);
    for (const id of [1, 41]) assert.match((await rate(id, 400)).error, /已經評價過了/);
    await rate(525, 404);   // 不是自己的訂單
    assert.deepEqual((await call('/api/menu')).ratings, { 'item:5': { count: 41, dist: [0, 1, 0, 10, 0, 30], avg: 4.4 } });
    assert.equal((await call('/api/ratings/item:5'))[0].comment, '補寫的評價');

    // 30 天內已經有兩次未取餐，更早的那次不算；再一次就暫停
    assert.equal((await call('/api/me')).blocked, '');
    await api('/api/boss/orders/522/no-show', { instance: site, cookie: manager, body: {} });
    assert.match((await call('/api/me')).blocked, /30 天有 3 次沒有來取餐，線上點餐暫停到 02\/09 10:00/);
    const [blocked] = (await api('/api/boss/blocked', { instance: site, cookie: manager })).value;
    assert.deepEqual([blocked.name, blocked.orders.map(o => o.date)], ['老顧客', ['2030-01-10', '2030-01-20', '2029-12-28']]);
    await stop(site);
    const after = await everything(old);
    assert.deepEqual([after.orders.length, after.ratings.length, after.orders[40].rated, after.orders[521].status], [532, 41, true, '已取消']);
  });
  await t.test('recent orders come from small indexes, and every transaction holds the lock and limits its waiting', async () => {
    const plan = await old.transaction(async client => {
      await client.query('SET LOCAL enable_seqscan = off');   // 測試資料少，資料庫會認為整張表讀過比較快
      return (await client.query(`EXPLAIN SELECT * FROM orders ${RECENT.orders}`, ['2030-01-31', '2030-01-01T00:00:00.000Z'])).rows.map(row => row['QUERY PLAN']).join('\n');
    });
    for (const index of ['orders_date_status', 'orders_open', 'orders_missed']) assert.ok(plan.includes(index), `${index}\n${plan}`);
    const settings = async client => (await client.query(`SELECT current_setting('lock_timeout') AS lock, current_setting('statement_timeout') AS statement, current_setting('max_parallel_workers_per_gather') AS parallel,
      (SELECT count(*)::int FROM pg_locks WHERE locktype = 'advisory' AND pid = pg_backend_pid() AND granted) AS held`)).rows[0];
    const outside = await settings(old.pool);
    assert.deepEqual(await old.transaction(settings), { lock: '15s', statement: '30s', parallel: '0', held: 1 }, '兩個伺服器同時執行時，靠這個鎖一個接一個處理');
    assert.deepEqual(await settings(old.pool), outside, '只在交易裡有效，不影響同一條連線之後的工作');
  });
  await t.test('orders from long ago survive the data.json import, the sample menu tool and a restart', async () => {
    const before = await everything(old), legacy = path.join(scratch, 'old.json');
    fs.writeFileSync(legacy, JSON.stringify({ ...before, seq: {} }));   // 舊檔的編號不能相信，要看實際的訂單
    await old.pool.query(`DROP SCHEMA "${oldSchema}" CASCADE`);
    await stop(await start(oldSchema, legacy, MONTH_END));
    const menu = spawnSync(process.execPath, [path.join(root, 'database/expand-menu.js'), '--apply'], { cwd: root, env: { ...process.env, STORAGE: 'postgres', DB_SCHEMA: oldSchema }, encoding: 'utf8' });
    assert.equal(menu.status, 0, menu.stderr);
    const site = await start(oldSchema, legacy, MONTH_END);
    const manager = (await api('/api/login', { instance: site, body: { username: 'boss', password: 'testboss1234' } })).cookie;
    assert.equal((await api('/api/pos/orders', { instance: site, cookie: manager, body: { items: orderBody.items, dining: '外帶', payMethod: '行動支付' }, status: 201 })).value.id, 533);
    await stop(site);
    const after = await everything(old);
    assert.equal(after.menu.length, 20);
    assert.deepEqual([after.orders.pop().id, contents(after)], [533, contents(before)]);
  });
});
