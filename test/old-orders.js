'use strict';
// 兩種版本共用：一份有 531 張舊訂單的資料，以及「平常不讀舊訂單，但結果一筆都不能少」的檢查。
const assert = require('node:assert/strict');
const { once } = require('node:events');
const path = require('node:path');

const COUNTED = ['--require', path.join(__dirname, 'loaded-orders.cjs')];   // 啟動伺服器時加上，loaded() 才問得到
const MONTH_END = { CLOCK_START: '2030-01-31T00:00:00.000Z' };   // 台北早上八點；選月底，本月排行才要算到月初的訂單
const RECENT = { today: '2030-01-31', since: '2030-01-01T00:00:00.000Z' };
const OLD_KEY = 'a1'.repeat(16);        // 第 1 張訂單的送單編號
const OLD_CUSTOMER = 'c0'.repeat(24);   // 老顧客的登入紀錄

// 放進剛建立、還沒有訂單的資料。編號 1～520 是十二月每天 20 張的紅茶，前 40 張有評價；521～531 是各種狀態。
function addOldOrders(state) {
  const customer = { id: ++state.seq.user, username: 'oldfriend', name: '老顧客', role: 'customer', points: 100, provider: 'google', providerId: 'oldfriend', createdAt: '2029-11-30T00:00:00.000Z' };
  state.users.push(customer);
  state.sessions[OLD_CUSTOMER] = { userId: customer.id, exp: Date.parse('2030-03-01T00:00:00.000Z') };
  const numbers = {};
  function add(date, ref, qty, changes = {}) {
    const { name, price } = state.menu.find(m => m.id === ref);
    const at = `${date}T01:00:00.000Z`, subtotal = price * qty, pointsUsed = changes.pointsUsed || 0;
    numbers[date] = (numbers[date] || 0) + 1;
    const order = {
      id: ++state.seq.order, source: 'online', userId: customer.id, customerName: customer.name, items: [{ type: 'item', ref, name, price, qty, note: '', choices: {} }],
      remark: '', dining: '外帶', payMethod: '現金', subtotal, pointsUsed, total: subtotal - pointsUsed, pointsEarned: 0, pickupTime: '09:00', date, status: '已取餐',
      number: `A${String(numbers[date]).padStart(2, '0')}`, rejectReason: '', rated: false, createdAt: at, history: [{ status: '待接單', at }], ...changes,
    };
    state.orders.push(order);
    return order;
  }
  for (let i = 0; i < 520; i++) {
    const order = add(`2029-12-${String(1 + Math.floor(i / 20)).padStart(2, '0')}`, 5, 1);
    if (i >= 40) continue;
    order.rated = true;
    state.ratings.push({ id: ++state.seq.rating, orderId: order.id, userId: customer.id, ref: 'item:5', stars: i < 10 ? 3 : 5, comment: `第 ${i + 1} 則`, createdAt: order.createdAt });
  }
  Object.assign(state.orders[0], { requestKey: OLD_KEY });
  Object.assign(state.orders[1], { pointsEarned: 2 });
  const missed = date => add(date, 1, 1, { status: '已取消', noShowAt: `${date}T02:00:00.000Z`, payMethod: undefined });
  missed('2029-12-27');                              // 521：超過 30 天的未取餐
  add('2029-12-28', 1, 1, { status: '已接單', payMethod: undefined });      // 522：一直沒有結束
  add('2030-01-02', 6, 3);                           // 523：豆漿和下一張的火腿蛋堡同樣 3 份，先賣出的排前面
  add('2030-01-03', 2, 3);
  add('2030-01-05', 4, 6, { source: 'pos', userId: 1, customerName: '現場外帶', cashReceived: 200 });
  add('2030-01-08', 1, 9, { pointsUsed: 15 });
  add('2030-01-09', 3, 20, { status: '已取消' });    // 527：取消的份數再多也不算銷售
  missed('2030-01-10');
  missed('2030-01-20');
  add('2030-01-30', 1, 1, { status: '製作完成', payMethod: undefined });    // 530：昨天沒有結束
  add('2030-01-30', 1, 1, { status: '待接單', pointsUsed: 5, number: null, payMethod: undefined });   // 531：啟動後會自動取消並退回點數
}

async function fillOldOrders(storage) {
  await storage.transaction(async client => {
    const state = await storage.load(client), previous = structuredClone(state);
    addOldOrders(state);
    await storage.save(client, state, previous);
  });
}

// 時間的寫法在兩種資料庫不同，換成一樣的再比
const contents = ({ orders, ratings, users }) => Object.fromEntries(Object.entries({ orders, ratings, users }).map(([table, rows]) =>
  [table, rows.map(row => Object.fromEntries(Object.entries(row).filter(([, value]) => value !== undefined).map(([key, value]) => [key, key.endsWith('At') ? new Date(value).toISOString() : value])))]));
const ids = rows => rows.map(row => row.id);

// 只讀平常需要的訂單再存檔：沒讀到的不可以被當成已刪除，新編號也不可以和它們重複
async function checkPartialSave(storage) {
  const everything = () => storage.transaction(client => storage.load(client));
  const before = await everything();
  assert.equal(before.orders.length, 531, '沒有指定範圍就要讀到全部');
  await storage.transaction(async client => {
    const state = await storage.load(client, RECENT), previous = structuredClone(state);
    assert.deepEqual([ids(state.orders), state.ratings], [[522, 528, 529, 530, 531], []]);
    assert.deepEqual(contents(state).orders, contents(before).orders.filter(o => ids(state.orders).includes(o.id)));
    state.orders[0].remark = '改過備註';
    // 就算程式寫錯，把讀到的訂單和帳號弄丟，也不可以刪掉資料；編號被改小也一樣
    await storage.save(client, { ...state, orders: [state.orders[0]], users: [], seq: { ...state.seq, order: 0, rating: 0 } }, previous);
  });
  const after = await everything();
  assert.equal(after.orders[521].remark, '改過備註');
  after.orders[521].remark = '';
  assert.deepEqual(contents(after), contents(before));
  const { seq } = await storage.transaction(client => storage.load(client, RECENT));
  assert.deepEqual([seq.order, seq.rating], [531, 40]);
}

// 伺服器上一個請求讀了幾筆
async function loaded({ child }) {
  const answer = once(child, 'message');
  child.send({ loaded: true });
  const [{ orders, ratings }] = await answer;
  return { orders, ratings };
}

// 以下的 call(網址, { body, status }) 以老闆的身分送出請求，時間是一月三十一日，當天還沒有訂單。

// 排行、評價、統計、歷史報表和後台看板都要算到舊訂單
async function checkReports(call) {
  const menu = await call('/api/menu');
  assert.deepEqual(menu.popular, ['item:1', 'item:4', 'item:6']);
  assert.deepEqual(menu.ratings, { 'item:5': { count: 40, dist: [0, 0, 0, 10, 0, 30], avg: 4.5 } });
  const reviews = await call('/api/ratings/item:5');
  assert.deepEqual([reviews.length, reviews[0].comment, reviews[0].name, reviews.at(-1).comment], [30, '第 40 則', '老**', '第 11 則']);
  for (const ref of ['item:999', 'nothing', '%00']) assert.deepEqual(await call(`/api/ratings/${ref}`), []);

  const stats = async range => {
    const s = await call(`/api/boss/stats?range=${range}`);
    return { ...s, items: s.items.map(i => `${i.name} ${i.qty} 份 ${i.revenue} 元`), statusCounts: Object.entries(s.statusCounts).join(' ') };   // 畫面依這個順序列出狀態
  };
  const ratings = [{ ref: 'item:5', name: '紅茶', category: '飲料', count: 40, dist: [0, 0, 0, 10, 0, 30], avg: 4.5 }];
  assert.deepEqual(await stats('all'), {
    range: 'all', orders: 526, revenue: 11115, avgOrder: 21, pointsUsed: 15, ratings,
    items: ['紅茶 520 份 10400 元', '蛋餅 11 份 385 元', '奶茶 6 份 150 元', '豆漿 3 份 60 元', '火腿蛋堡 3 份 135 元'],
    statusCounts: '已取餐,524 未取餐,3 已接單,1 已取消,2 製作完成,1',
    bySource: { online: { orders: 525, revenue: 10965 }, pos: { orders: 1, revenue: 150 } },
  });
  assert.deepEqual(await stats('month'), {
    range: 'month', orders: 5, revenue: 680, avgOrder: 136, pointsUsed: 15, ratings,
    items: ['蛋餅 10 份 350 元', '奶茶 6 份 150 元', '豆漿 3 份 60 元', '火腿蛋堡 3 份 135 元'],
    statusCounts: '已取餐,4 已取消,2 未取餐,2 製作完成,1',
    bySource: { online: { orders: 4, revenue: 530 }, pos: { orders: 1, revenue: 150 } },
  });
  for (const range of ['today', 'week']) {   // 不認得的範圍當作今天
    assert.deepEqual(await stats(range), { range, orders: 0, revenue: 0, avgOrder: 0, pointsUsed: 0, ratings, items: [], statusCounts: '', bySource: { online: { orders: 0, revenue: 0 }, pos: { orders: 0, revenue: 0 } } });
  }

  const december = await call('/api/boss/history?from=2029-12-01&to=2029-12-31');
  assert.deepEqual(december.summary, { orders: 521, revenue: 10435, avgOrder: 20, pointsUsed: 0, allOrders: 522, statusCounts: { 已取餐: 520, 未取餐: 1, 已接單: 1 } });
  assert.deepEqual([december.daily.length, december.daily[0], december.daily[27], december.daily[30]],
    [31, { date: '2029-12-01', orders: 20, revenue: 400 }, { date: '2029-12-28', orders: 1, revenue: 35 }, { date: '2029-12-31', orders: 0, revenue: 0 }]);
  assert.deepEqual([december.truncated, ids(december.orders)], [true, Array.from({ length: 500 }, (_, i) => 522 - i)], '明細只列最新的 500 筆，並註明沒有列完');
  const full = await call('/api/boss/history?from=2029-12-01&to=2029-12-25');
  assert.deepEqual([full.summary.allOrders, full.orders.length, full.truncated], [500, 500, false], '剛好 500 筆就是全部');
  const yesterday = await call('/api/boss/history?from=2030-01-30&to=2030-01-30');
  assert.deepEqual(Object.keys(yesterday.summary.statusCounts), ['製作完成', '已取消'], '狀態依訂單的先後列出');
  const january = await call('/api/boss/history?from=2030-01-01&to=2030-01-31');
  assert.deepEqual([january.summary.revenue, january.summary.allOrders, january.truncated, ids(january.orders)], [680, 9, false, [531, 530, 529, 528, 527, 526, 525, 524, 523]]);
  assert.deepEqual([january.orders[5].items[0].name, january.orders[5].items[0].qty, january.orders[5].total, january.orders[5].payMethod], ['蛋餅', 9, 300, '現金']);

  assert.deepEqual(ids(await call('/api/boss/orders')), [522, 530], '前幾天沒有結束的訂單要留在看板上');
}

// 依編號操作舊訂單，並接著點新的一張
async function checkByNumber(call) {
  const act = (id, action, body = {}, status = 200) => call(`/api/boss/orders/${id}/${action}`, { body, status });
  for (const id of ['532', '0', '-1', '1.5', 'abc', '99999999999', '1e99', '%00']) assert.equal((await act(id, 'cancel', {}, 404)).error, '找不到訂單', id);
  assert.match((await act(3, 'reject', {}, 400)).error, /目前為「已取餐」/);
  assert.match((await act(521, 'status', { status: '已取餐', payMethod: '現金' }, 400)).error, /只有當天的訂單可以補取餐/);
  assert.match((await act(531, 'accept', {}, 400)).error, /目前為「已取消」/, '昨天沒有接的訂單在啟動時就取消');
  const cancelled = await act(2, 'cancel');
  assert.deepEqual([cancelled.status, cancelled.date, cancelled.pointsEarned], ['已取消', '2029-12-01', 0]);

  const body = { requestKey: 'b2'.repeat(16), items: [{ type: 'item', ref: 5, qty: 2, choices: { 冰塊: ['少冰'], 甜度: ['無糖'] } }], dining: '外帶', payMethod: '行動支付' };
  const sold = await call('/api/pos/orders', { body, status: 201 });
  assert.deepEqual([sold.id, sold.number], [532, 'A01'], '編號接在最後一張舊訂單後面，取餐號碼從今天重新算');
  assert.equal((await call('/api/pos/orders', { body })).id, 532);
  const bill = await call('/api/boss/daily-bill');
  assert.deepEqual([ids(bill.orders), bill.summary.revenue], [[532], 40]);
  const revenue = async range => (await call(`/api/boss/stats?range=${range}`)).revenue;
  assert.deepEqual([await revenue('all'), await revenue('month'), await revenue('today')], [11115 - 20 + 40, 680 + 40, 40], '本月包含 31 日');
  assert.equal((await call('/api/boss/history?from=2029-12-01&to=2029-12-01')).summary.revenue, 400 - 20);
}

// 上面的操作之後：改過的只有第 2、531、532 號訂單和老顧客的點數
function checkOnlyTouched(before, after) {
  const [was, now] = [before, after].map(contents);
  assert.deepEqual(now.orders.filter(o => ![2, 531, 532].includes(o.id)), was.orders.filter(o => ![2, 531].includes(o.id)));
  assert.deepEqual([1, 530, 531].map(i => [now.orders[i].status, now.orders[i].cancelReason]), [['已取消', undefined], ['已取消', '店家未在取餐時間前接單，系統已自動取消'], ['已接單', undefined]]);
  assert.deepEqual(now.ratings, was.ratings);
  assert.deepEqual(now.users.map(u => u.points), [0, 103], '退回 5 點，再扣掉取消的那張送的 2 點');
}

module.exports = { COUNTED, MONTH_END, OLD_KEY, OLD_CUSTOMER, fillOldOrders, checkPartialSave, checkReports, checkByNumber, checkOnlyTouched, loaded, contents, ids };
