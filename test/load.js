'use strict';
// 壓力測試（npm run test:load）：逐步增加同時使用的人數，記錄回應時間、錯誤率和 429／503 次數。
// 伺服器由這裡啟動，資料放在這台電腦上 PostgreSQL 的臨時 schema，每個階段重新建立、測完刪除；不能指定其他網址。
//
// 顧客：在階段的前三分之一陸續打開網頁，順序和真的顧客頁一樣，並保持即時通知連線；
//       之後每 3～7 秒做一件事，每四次有三次重新讀菜單、一次送出兩個餐點的訂單。
// 老闆：一個程式，收到新訂單就依序接單、完成、取餐收款，一次做一件，所以比真人快很多。
const { parseArgs } = require('node:util');
const { fork } = require('node:child_process');
const { once } = require('node:events');
const { setTimeout: sleep } = require('node:timers/promises');
const crypto = require('node:crypto');
const os = require('node:os');
const path = require('node:path');
const { databaseError } = require('../config');
const { Storage } = require('../storage');
const { localDatabase } = require('./local-database');

const { values: options } = parseArgs({ options: {
  users: { type: 'string', default: '10,50,100,200' },   // 每個階段的人數
  seconds: { type: 'string', default: '30' },            // 每個階段幾秒
  orders: { type: 'string', default: '0' },              // 開始前資料庫裡已經有幾筆舊訂單
  capacity: { type: 'string', default: '0' },            // 時段容量上限，0 是不限制
  today: { type: 'string', default: '2030-01-01' },      // 當作哪一天。選月底時，菜單的銷量排行要加總整個月的訂單
  'same-source': { type: 'boolean', default: false },    // 所有人用同一個網路來源，會碰到每分鐘 600 次的限制
  pause: { type: 'string', default: '1' },               // 停頓時間的倍數，只有測試這個工具時會調小
} });
const stages = options.users.split(',').map(Number);
const [seconds, oldOrders, capacity, pause] = ['seconds', 'orders', 'capacity', 'pause'].map(name => Number(options[name]));

const root = path.join(__dirname, '..');
const TODAY = options.today;   // clock.cjs 讓伺服器從這天早上八點開始，不管幾點執行結果都一樣
const DAY = 24 * 3600 * 1000;
const STEPS = [['accept', {}], ['status', { status: '製作完成' }], ['status', { status: '已取餐', payMethod: '現金' }]];
const random = list => list[Math.floor(Math.random() * list.length)];
const orderable = menu => menu.filter(m => m.available && !m.soldOut);
const firstChoices = m => Object.fromEntries(m.groups.filter(g => g.type === 'one').map(g => [g.name, [g.choices[0].label]]));

// 直接寫入測試用的顧客、登入紀錄和舊訂單。舊訂單都在過去的日期，屬於另一位顧客，所以各階段只差在資料量
function fill(state, people) {
  Object.assign(state.settings, { open: '08:00', close: '22:00', slotCapacity: capacity });
  const createdAt = new Date(`${TODAY}T00:00:00Z`).toISOString(), exp = Date.parse(createdAt) + DAY;
  const add = name => {
    const id = ++state.seq.user, username = `load${id}`;
    const user = { id, username, name, role: 'customer', points: 0, provider: 'google', providerId: username, createdAt };   // 直接給登入紀錄，不需要密碼
    state.users.push(user);
    return user;
  };
  const former = add('以前的顧客'), menu = orderable(state.menu);
  for (let i = 0; i < oldOrders; i++) {
    const at = new Date(Date.parse(createdAt) - DAY * (1 + Math.floor(i / 50))).toISOString();   // 每天 50 張
    const items = [menu[i % menu.length], menu[(i + 1) % menu.length]].map(m => ({ type: 'item', ref: m.id, name: m.name, price: m.price, qty: 1, note: Object.values(firstChoices(m)).flat().join('、'), choices: firstChoices(m) }));
    const total = items.reduce((sum, item) => sum + item.price, 0);
    state.orders.push({
      id: ++state.seq.order, source: 'online', userId: former.id, customerName: former.name, items, remark: '', dining: '外帶', payMethod: '現金',
      subtotal: total, pointsUsed: 0, total, pointsEarned: 0, pickupTime: '09:00', date: at.slice(0, 10), status: '已取餐', number: `A${String(i % 50 + 1).padStart(2, '0')}`,
      rejectReason: '', rated: false, createdAt: at, history: ['待接單', '已接單', '製作完成', '已取餐'].map(status => ({ status, at })),
    });
  }
  for (const person of people) {
    const user = person.boss ? state.users.find(u => u.role === 'boss') : add(person.name);
    const sid = crypto.randomBytes(24).toString('hex');
    state.sessions[sid] = { userId: user.id, exp };
    person.headers.Cookie = `sid=${sid}`;
  }
}

async function runStage(users) {
  const schema = `load_breakfast_${process.pid}_${crypto.randomBytes(4).toString('hex')}`;   // 程式編號讓測試分得出是哪一次執行建立的
  const storage = new Storage({ ...localDatabase(), schema });
  const closing = new AbortController();   // 結束時關掉所有即時通知連線
  let server;
  cleanUp = async () => {
    cleanUp = async () => {};
    closing.abort();
    if (server && server.exitCode === null) { server.kill(); await once(server, 'exit'); }
    await storage.pool.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
    await storage.close();
  };
  try {
    server = fork(path.join(root, 'server.js'), [], {
      cwd: root, execArgv: ['--require', path.join(__dirname, 'clock.cjs')], stdio: ['ignore', 'ignore', 'pipe', 'ipc'],
      env: {
        ...process.env, NODE_ENV: 'test', STORAGE: 'postgres', PORT: '0', DB_SCHEMA: schema, CLOCK_RUNS: '1', CLOCK_START: `${TODAY}T00:00:00.000Z`,
        LEGACY_DATA_FILE: path.join(os.tmpdir(), schema, 'absent.json'), DATA_FILE: path.join(os.tmpdir(), schema, 'absent.db'),
        RENDER: options['same-source'] ? '' : 'true',   // 部署在 Render 時，伺服器才會用 CF-Connecting-IP 分辨來源
      },
    });
    let problems = '';
    server.stderr.on('data', data => { problems += data; });
    const [{ port }] = await Promise.race([once(server, 'message'), once(server, 'exit').then(() => { throw new Error(`伺服器沒有啟動：${problems}`); })]);

    const boss = { boss: true, name: '老闆', headers: { 'CF-Connecting-IP': '10.0.0.1' } };
    const customers = Array.from({ length: users }, (_, i) => ({ name: `顧客${i + 1}`, headers: { 'CF-Connecting-IP': `10.1.${i >> 8}.${i & 255}` } }));
    await storage.transaction(async client => {
      const state = await storage.load(client), before = structuredClone(state);
      fill(state, [boss, ...customers]);
      await storage.save(client, state, before);
    });

    const results = [];
    let offline = 0;   // 即時通知沒有接上的人數
    const started = performance.now(), until = started + seconds * 1000;
    const open = performance.now.bind(performance);
    async function call(person, action, route, body) {
      const begin = open();
      let status = 0, value;   // 連線失敗時 status 維持 0
      try {
        const response = await fetch(`http://127.0.0.1:${port}${route}`, {
          method: body ? 'POST' : 'GET', headers: { ...person.headers, ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body && JSON.stringify(body),
        });
        value = await response.json();
        status = response.status;
      } catch {}
      results.push({ action, status, ms: open() - begin });
      return status >= 200 && status < 300 ? value : null;
    }
    // 即時通知：接上後一直讀到階段結束
    async function listen(person, onEvent) {
      const begin = open();
      let response, text = '';
      try { response = await fetch(`http://127.0.0.1:${port}/api/events`, { headers: person.headers, signal: closing.signal }); } catch {}
      results.push({ action: '開啟頁面', status: response?.status ?? 0, ms: open() - begin });
      if (!response?.ok) { offline++; return; }
      (async () => {
        for await (const chunk of response.body.pipeThrough(new TextDecoderStream())) {
          const parts = (text + chunk).split('\n\n');
          text = parts.pop();
          for (const part of parts) {
            const message = /^event: (.+)\ndata: (.+)$/.exec(part);
            if (message) onEvent(message[1], JSON.parse(message[2]));
          }
        }
      })().catch(() => {});
    }

    let created = 0;
    async function customer(person, index) {
      await sleep(Math.random() * seconds * 1000 / 3);
      const readMenu = async () => { menu = await call(person, '看菜單', '/api/menu') ?? menu; };
      let menu;
      await call(person, '開啟頁面', '/api/me');
      await readMenu();
      await Promise.all([
        listen(person, event => { if (event === 'menu') readMenu(); }),
        call(person, '開啟頁面', '/api/my/orders'), call(person, '開啟頁面', '/api/auth/providers'),
      ]);
      for (let turn = index; ; turn++) {   // 每個人從不同的次序開始，送單才會平均分散
        const wait = (3 + Math.random() * 4) * 1000 * pause;
        if (open() + wait >= until) return;
        await sleep(wait);
        if (!menu || turn % 4) { await readMenu(); continue; }
        const [hour, minute] = menu.shop.earliestPickup.split(':').map(Number);
        const pickup = hour * 60 + minute + 5 * Math.floor(Math.random() * 120);   // 分散在接下來 10 小時
        const items = [1, 2].map(() => random(orderable(menu.menu))).map(m => ({ type: 'item', ref: m.id, qty: 1, choices: firstChoices(m) }));
        const order = { requestKey: crypto.randomBytes(16).toString('hex'), items, dining: '外帶', usePoints: 0, pickupTime: `${String(Math.floor(pickup / 60)).padStart(2, '0')}:${String(pickup % 60).padStart(2, '0')}` };
        if (await call(person, '送單', '/api/orders', order)) created++;
      }
    }
    async function work() {
      const waiting = [];
      await listen(boss, (event, data) => {
        if (event === 'order' && data.status === '待接單') waiting.push({ id: data.id, step: 0 });
        if (event === 'menu') for (const route of ['/api/boss/menu', '/api/boss/settings']) call(boss, '老闆操作', route);
      });
      while (open() < until) {
        const order = waiting.shift();
        if (!order) { await sleep(20); continue; }
        const [route, body] = STEPS[order.step];
        if (await call(boss, '老闆操作', `/api/boss/orders/${order.id}/${route}`, body)) order.step++;
        else await sleep(1000 * pause);   // 沒成功就等一下再按一次
        if (order.step < STEPS.length) waiting.push(order);
      }
    }
    await Promise.all([work(), ...customers.map(customer)]);
    const elapsed = (open() - started) / 1000;

    // 壓力之下資料也要正確：成功的訂單都有存到、取餐號碼沒有重複、點數相符，而且伺服器還活著
    const { rows: [saved] } = await storage.pool.query(`SELECT count(*)::int AS orders, count(number)::int AS numbered, count(DISTINCT number)::int AS numbers,
      sum(points_earned)::int = (SELECT sum(points) FROM "${schema}".users WHERE username LIKE 'load%')::int AS points FROM "${schema}".orders WHERE order_date = $1`, [TODAY]);
    const alive = await fetch(`http://127.0.0.1:${port}/healthz`).then(r => r.ok, () => false);
    const correct = alive && saved.orders === created && saved.numbers === saved.numbered && (saved.points || !created);
    return { results, elapsed, offline, correct, summary: `成功送出 ${created} 張，資料庫 ${saved.orders} 張，取餐號碼 ${saved.numbered} 個（不重複 ${saved.numbers} 個）` };
  } finally { await cleanUp(); }
}

// 回應時間只算成功的請求；被擋下的回得很快，混進來會讓數字變好看
function describe(results, elapsed) {
  const times = results.filter(r => r.status >= 200 && r.status < 300).map(r => r.ms).sort((a, b) => a - b);
  const at = share => times.length ? `${Math.round(times[Math.ceil(times.length * share) - 1])} ms` : '—';
  const count = status => results.filter(r => r.status === status).length;
  const failed = results.length - times.length;
  return [results.length, (results.length / elapsed).toFixed(1), at(0.5), at(0.95), at(1), `${failed ? (failed / results.length * 100).toFixed(1) : 0}%`, count(429), count(503)];
}

let cleanUp = async () => {};
process.once('SIGINT', () => cleanUp().finally(() => process.exit(1)));
(async () => {
  const realDay = /^\d{4}-\d{2}-\d{2}$/.test(TODAY) && new Date(Date.parse(TODAY) || 0).toISOString().startsWith(TODAY);   // 擋掉二月三十一日
  if (!realDay || ![...stages, seconds, pause].every(n => n > 0) || ![oldOrders, capacity].every(n => Number.isInteger(n) && n >= 0)) throw new Error('選項要填數字，例如 --users=10,50 --seconds=30 --orders=5000；日期例如 --today=2030-01-31');
  const pool = new Storage(localDatabase()).pool;
  const { rows: [{ server_version: version }] } = await pool.query('SHOW server_version');
  await pool.end();
  console.log(`${os.cpus()[0].model.trim()}，Node.js ${process.version}，PostgreSQL ${version}`);
  console.log(`每階段 ${seconds} 秒｜${options['same-source'] ? '所有人同一個來源' : '每人不同來源'}｜原有 ${oldOrders} 筆訂單｜${capacity ? `每個時段最多 ${capacity} 份` : '時段容量不限'}｜日期 ${TODAY}\n`);
  console.log('| 人數 | 動作 | 次數 | 每秒 | 中位數 | 第 95 百分位 | 最慢 | 錯誤率 | 429 | 503 |\n|---|---|---|---|---|---|---|---|---|---|');
  const notes = [];
  for (const users of stages) {
    const stage = await runStage(users);
    for (const action of ['全部', '開啟頁面', '看菜單', '送單', '老闆操作']) {
      const rows = stage.results.filter(r => action === '全部' || r.action === action);
      if (rows.length) console.log(`| ${users} | ${action} | ${describe(rows, stage.elapsed).join(' | ')} |`);
    }
    const other = [...new Set(stage.results.map(r => r.status))].filter(s => (s < 200 || s >= 300) && ![429, 503].includes(s)).map(s => `${s || '連線失敗'} ${stage.results.filter(r => r.status === s).length} 次`);
    notes.push(`${users} 人：${stage.correct ? '核對通過' : '核對不符'}，${stage.summary}${stage.offline ? `；${stage.offline} 人沒接上即時通知` : ''}${other.length ? `；其他錯誤：${other.join('、')}` : ''}`);
    if (!stage.correct) process.exitCode = 1;
  }
  console.log(`\n${notes.join('\n')}`);
})().catch(error => { console.error(error.code ? databaseError(error) : error.message); process.exitCode = 1; });
