'use strict';
// 北寧路早餐店系統，需要 Node.js 24 以上。架設時用 npm run setup 選擇：
// 簡單版（SQLite，只在店內用 POS 點餐）或資料庫版（PostgreSQL，可公開上線讓客人自己點）。

const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { spawn } = require('child_process');
const { SetupError, storageKind, shopFile, databaseConfig, databaseError } = require('./config');
const { Storage } = require('./storage');
const { SqliteStorage } = require('./storage-sqlite');
const { isLocalNetwork, clientIp, RateLimiter } = require('./network');

const PORT = process.env.PORT === undefined ? 3000 : Number(process.env.PORT);
const PRODUCTION = process.env.NODE_ENV === 'production';
const BASE_URL = (process.env.BASE_URL || process.env.RENDER_EXTERNAL_URL || `http://localhost:${PORT}`).replace(/\/$/, '');
const ROOT = __dirname;
const LEGACY_FILE = path.resolve(process.env.LEGACY_DATA_FILE || path.join(ROOT, 'data.json'));      // 舊 JSON 版的資料，沒有資料時從這裡搬一次
const UPLOAD_DIR = path.resolve(process.env.UPLOAD_DIR || path.join(ROOT, 'uploads'));
const PUBLIC_DIR = path.join(ROOT, 'public');
const MAX_BODY = 64 * 1024;                // 一般請求 64 KB
const MAX_UPLOAD = 4 * 1024 * 1024;        // 上傳照片 4 MB（含 base64）
const MAX_PHOTO = 2 * 1024 * 1024;         // 照片解碼後最多 2 MB
const SESSION_MS = 7 * 24 * 3600 * 1000;   // 登入保留 7 天
const MIN_LEAD = 15;                       // 取餐時間至少在下單後 15 分鐘
const SLOT_MIN = 15;                       // 取餐時段容量以每 15 分鐘為一個時段
const SLOT_CAP_MAX = 200;                  // 每個時段最多可設定的份數
const DINING = ['內用', '外帶'], PAY_METHODS = ['現金', '行動支付'];   // 線上與現場共用，資料庫也只接受這些值
const NO_SHOW = { wait: 30, days: 30, max: 3 };   // 過取餐時間 30 分鐘才能標記未取餐；30 天內滿 3 次就暫停線上點餐
const MAX_PENDING = 5;                     // 每位顧客最多同時有幾張待接單的訂單
const MAX_STREAMS = 20;                    // 每個帳號最多同時開幾個即時通知連線
const MAX_QUEUE = 200;                     // 排隊處理的請求上限，超過先請對方稍後再試
const LOGIN_WAIT = 10 * 1000;              // 第三方登入最多等對方 10 秒
const MAX_LOGINS = 20;                     // 同時在等第三方回應的登入數上限
const requests = new RateLimiter(600, 60 * 1000);             // 每個來源每分鐘 600 次
const registrations = new RateLimiter(30, 10 * 60 * 1000);    // 每個來源 10 分鐘內註冊 30 個帳號；同一個 Wi-Fi 的人會共用來源
let simple = false;                        // 簡單版：只在店內使用，沒有顧客頁
let lan = false;                           // 簡單版是否開放給店裡的平板
let realPassword = false;                  // 已設定正式的老闆密碼，公開的示範密碼就停用

const S = {
  PENDING: '待接單', ACCEPTED: '已接單', READY: '製作完成',
  PICKED: '已取餐', REJECTED: '已拒絕', CANCELLED: '已取消',
};
const ACTIVE_SALE = [S.ACCEPTED, S.READY, S.PICKED];   // 算進銷售的狀態
const FINAL = [S.PICKED, S.REJECTED, S.CANCELLED];
// 未取餐是已取消的一種，另外用 noShowAt 記下時間，統計和帳單才分得開
const statusOf = (o) => (o.noShowAt ? '未取餐' : o.status);

// 客製選項群組：one＝單選必選、maybe＝單選可不選、many＝複選。每個選項可以加價。
const GROUP_TYPES = ['one', 'maybe', 'many'];
const choices = (...list) => list.map((x) => (typeof x === 'string' ? { label: x, price: 0 } : { label: x[0], price: x[1] }));
const G_ICE = { name: '冰塊', type: 'one', choices: choices('正常冰', '少冰', '去冰', '熱') };
const G_SUGAR = { name: '甜度', type: 'one', choices: choices('正常糖', '半糖', '微糖', '無糖') };
const G_ADD = { name: '加料', type: 'many', choices: choices(['加蛋', 10], ['加起司', 10]) };

// ───────────────────────── 時間（台北時區） ─────────────────────────
function taipeiNow() {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Taipei', year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(new Date()).map((x) => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, minutes: Number(p.hour) * 60 + Number(p.minute) };
}
const toMin = (s) => { const m = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(String(s || '')); return m ? Number(m[1]) * 60 + Number(m[2]) : null; };
const toHHMM = (m) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;

function shopState() {
  const { date, minutes } = taipeiNow();
  const s = db.settings;
  const open = toMin(s.open), close = toMin(s.close);
  const earliest = Math.ceil((minutes + MIN_LEAD) / 5) * 5;
  let reason = '';
  if (!s.accepting) reason = '店家目前暫停接單';
  else if (minutes < open) reason = `尚未營業，${s.open} 開始接單`;
  else if (earliest > close) reason = `今日已停止接單（營業至 ${s.close}）`;
  return {
    date, now: minutes, open: s.open, close: s.close, accepting: s.accepting,
    canOrder: !reason, reason, earliestPickup: reason ? null : toHHMM(earliest),
    pointRate: s.pointRate, minLead: MIN_LEAD,
    slotCapacity: s.slotCapacity || 0, slotMinutes: SLOT_MIN, noShow: NO_SHOW,
  };
}

// ───────────────────────── 資料存取 ─────────────────────────
let storage;   // 啟動時依設定建立 PostgreSQL 或 SQLite 版
let db;        // 這個請求讀到的資料；orders 只有 recentOrders() 說的那些，ratings 是空的
let dirty = false;
let pendingEvents = null;
let stateQueue = Promise.resolve();
let waiting = 0;   // 正在處理與排隊中的請求數
const nextId = (k) => ++db.seq[k];
// 原路由只需標示變更；真正提交在整個請求成功後統一進行。
function save() { dirty = true; }
// 平常只讀今天以後的、還沒結束的，以及還在計算期間內的未取餐訂單，訂單累積再多也不會變慢。
// 更早的訂單和所有評價用到時才向 storage 查；報表的數量和金額由資料庫加總。
const recentOrders = () => ({ today: taipeiNow().date, since: new Date(Date.now() - NO_SHOW.days * 86400000).toISOString() });
function withState(action) {
  waiting++;
  const task = stateQueue.then(async () => {
    let previous;
    dirty = false;
    pendingEvents = [];
    try {
      const result = await storage.transaction(async client => {
        db = await storage.load(client, recentOrders());
        previous = structuredClone(db);
        const value = await action(client);
        if (dirty) await storage.save(client, db, previous);
        return value;
      });
      // 資料提交成功後才推播，失敗時不會通知顧客「已成功」。
      const events = pendingEvents;
      pendingEvents = null;
      for (const event of events) {
        try { event(); } catch { console.error('已儲存資料，但有一則即時通知無法送出。'); }
      }
      return result;
    } catch (error) {
      db = previous;
      pendingEvents = null;
      throw error;
    }
  });
  stateQueue = task.catch(() => {}).then(() => { waiting--; });
  return task;
}

function hashPassword(pw, salt = crypto.randomBytes(16).toString('hex')) {
  return { salt, hash: crypto.scryptSync(String(pw), salt, 32).toString('hex') };
}
function checkPassword(user, pw) {
  if (!user.hash) return false;
  const a = Buffer.from(hashPassword(pw, user.salt).hash, 'hex');
  const b = Buffer.from(user.hash, 'hex');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

function seed() {
  db = {
    seq: { user: 0, menu: 0, combo: 0, order: 0, rating: 0 },
    settings: { open: '06:00', close: '21:00', accepting: true, pointRate: 30, slotCapacity: 0 },
    users: [], menu: [], combos: [], orders: [], ratings: [], sessions: {},
  };
  const addUser = (username, pw, name, role) => db.users.push({
    id: nextId('user'), username, name, role, points: 0, provider: 'local',
    ...hashPassword(pw), createdAt: new Date().toISOString(),
  });
  addUser('boss', process.env.BOSS_PASSWORD || 'boss1234', '老闆', 'boss');
  if (!PRODUCTION && !simple) addUser('demo', 'demo1234', '示範同學', 'customer');

  const addItem = (name, price, category, desc, groups = []) => db.menu.push({
    id: nextId('menu'), name, price, category, desc, groups, photo: '', available: true,
  });
  const G_SAUCE = { name: '醬料', type: 'one', choices: choices('醬油膏', '辣椒醬', '醬油膏＋辣', '不加醬') };
  const G_NO = { name: '其他', type: 'many', choices: choices('不要美乃滋', '不要小黃瓜') };
  addItem('蛋餅', 35, '蛋餅', '現煎餅皮加蛋，外酥內軟',
    [{ name: '加料', type: 'many', choices: choices(['加蛋', 10], ['加起司', 10], ['加玉米', 10]) }, G_SAUCE]);
  addItem('火腿蛋堡', 45, '漢堡吐司', '火腿、荷包蛋夾入烤過的漢堡麵包', [G_ADD, G_NO]);
  addItem('火腿蛋吐司', 40, '漢堡吐司', '火腿、荷包蛋與吐司', [G_ADD, G_NO, { name: '吐司', type: 'maybe', choices: choices('去邊', ['加厚片', 5]) }]);
  addItem('奶茶', 25, '飲料', '店內自煮紅茶加奶', [G_ICE, G_SUGAR]);
  addItem('紅茶', 20, '飲料', '古早味紅茶', [G_ICE, G_SUGAR]);
  addItem('豆漿', 20, '飲料', '無糖豆漿', [{ name: '溫度', type: 'one', choices: choices('冰', '熱') }]);
  db.combos.push({
    id: nextId('combo'), name: '早八套餐', price: 65, desc: '火腿蛋堡＋奶茶，奶茶冰塊甜度可選',
    items: [{ ref: 2, qty: 1 }, { ref: 4, qty: 1 }], photo: '', available: true,
  });
}

// 還沒有資料時，資料庫版先找簡單版的 shop.db，再找更早的 data.json；都沒有就回傳 null。
async function importExisting(client) {
  if (storage.kind === 'postgres' && fs.existsSync(shopFile())) {
    const source = new SqliteStorage({ file: shopFile() });
    await source.initialize({ upgrade: false });
    try {
      const state = await source.load();
      if (state) {
        for (const photo of source.photos()) await storage.putPhoto(client, photo.name, photo.content_type, photo.data);
        console.log('正在搬入簡單版的資料；原檔保留不變。');
        return state;
      }
    } finally { await source.close(); }
  }
  if (!fs.existsSync(LEGACY_FILE)) return null;
  console.log('正在搬入舊的 data.json；原檔保留不變。');
  try { return JSON.parse(fs.readFileSync(LEGACY_FILE, 'utf8').replace(/^\uFEFF/, '')); }
  catch { throw new SetupError(`資料檔 ${path.basename(LEGACY_FILE)} 的內容已損壞，系統沒有更動它。請用備份檔還原後再啟動。`); }
}
async function load(client) {
  const firstRun = !db;
  if (firstRun) {
    db = await importExisting(client);
    if (!db) seed();
  }
  // 舊檔的序號不可小於實際 ID，避免匯入後覆寫既有資料。
  if (!db.seq) db.seq = {};
  for (const [key, table] of Object.entries({ user: 'users', menu: 'menu', combo: 'combos', order: 'orders', rating: 'ratings' })) {
    if (!Array.isArray(db[table])) throw new Error('舊資料缺少必要清單');
    db.seq[key] = Math.max(Number(db.seq[key]) || 0, ...db[table].map(row => row.id));
  }
  if (!db.sessions) db.sessions = {};
  if (!Number.isInteger(db.settings.slotCapacity)) db.settings.slotCapacity = 0;   // 舊資料沒有時段容量，預設不限制
  for (const o of db.orders) if (!o.source) o.source = 'online';                   // 舊訂單都是線上訂單
  if (realPassword) {
    // 僅替換已知公開預設密碼，既有自訂密碼不在每次部署時重設。
    for (const user of db.users.filter(user => user.role === 'boss' && checkPassword(user, 'boss1234'))) {
      Object.assign(user, hashPassword(process.env.BOSS_PASSWORD));
      for (const [id, session] of Object.entries(db.sessions)) if (session.userId === user.id) delete db.sessions[id];
      save();
    }
  }
  // 舊版資料：options（單一選項清單）自動轉成選項群組
  let migrated = false;
  for (const m of db.menu) {
    if (!Array.isArray(m.groups)) {
      const old = Array.isArray(m.options) ? m.options : [];
      m.groups = old.length ? [{ name: '選項', type: 'one', choices: choices(...old) }] : [];
      delete m.options;
      migrated = true;
    }
  }
  if (firstRun || migrated) save();
  fs.mkdirSync(UPLOAD_DIR, { recursive: true });
}

// 還在計算期間內的未取餐訂單，從最早的排起
function noShows(user) {
  const since = Math.max(Date.now() - NO_SHOW.days * 86400000, user.noShowClearedAt ? Date.parse(user.noShowClearedAt) : 0);
  return db.orders.filter((o) => o.userId === user.id && Date.parse(o.noShowAt) > since).sort((a, b) => Date.parse(a.noShowAt) - Date.parse(b.noShowAt));
}
// 未取餐太多次就暫停線上點餐：回傳恢復的時間（例如 01/31 08:45），沒有暫停就是空字串
function pausedUntil(user) {
  const first = noShows(user).at(-NO_SHOW.max);   // 這一次過期後，次數就會低於上限
  if (!first) return '';
  const until = new Date(Date.parse(first.noShowAt) + NO_SHOW.days * 86400000);
  return until.toLocaleString('sv-SE', { timeZone: 'Asia/Taipei', dateStyle: 'short', timeStyle: 'short' }).slice(5).replace('-', '/');   // sv-SE 的格式是 2030-01-31 08:45
}
function blockedReason(user) {
  const until = pausedUntil(user);
  return until && `最近 ${NO_SHOW.days} 天有 ${NO_SHOW.max} 次沒有來取餐，線上點餐暫停到 ${until}。可以到店裡點餐，想提早恢復請聯絡店家。`;
}
const publicUser = (u) => u && ({ id: u.id, username: u.username, name: u.name, role: u.role, points: u.points, provider: u.provider, blocked: blockedReason(u) });

// ───────────────────────── 工具 ─────────────────────────
class HttpError extends Error { constructor(status, msg) { super(msg); this.status = status; } }
const fail = (status, msg) => { throw new HttpError(status, msg); };

function parseCookies(req) {
  const out = {};
  for (const part of (req.headers.cookie || '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}
function cookie(name, value, maxAgeSec) {
  return `${name}=${encodeURIComponent(value)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAgeSec}${BASE_URL.startsWith('https://') ? '; Secure' : ''}`;
}
const disabledDemo = user => PRODUCTION && user && user.username === 'demo' && user.provider === 'local' && checkPassword(user, 'demo1234');
function sessionUser(req) {
  const sid = parseCookies(req).sid;
  const s = sid && db.sessions[sid];
  if (!s) return null;
  if (s.exp < Date.now()) { delete db.sessions[sid]; save(); return null; }
  const user = db.users.find((u) => u.id === s.userId) || null;
  return disabledDemo(user) || (simple && user?.role !== 'boss') ? null : user;
}
function startSession(res, user) {
  const sid = crypto.randomBytes(24).toString('hex');
  const now = Date.now();
  for (const [k, v] of Object.entries(db.sessions)) if (v.exp < now) delete db.sessions[k];
  db.sessions[sid] = { userId: user.id, exp: now + SESSION_MS };
  save();
  res.setHeader('Set-Cookie', cookie('sid', sid, SESSION_MS / 1000));
}

const str = (v, max, label, { required = true } = {}) => {
  const s = String(v ?? '').trim();
  if (required && !s) fail(400, `請填寫${label}`);
  if (s.length > max) fail(400, `${label}最多 ${max} 個字`);
  return s;
};
const int = (v, min, max, label) => {
  const n = Number(v);
  if (!Number.isInteger(n) || n < min || n > max) fail(400, `${label}需為 ${min}–${max} 的整數`);
  return n;
};
const oneOf = (list, value, message) => (list.includes(value) ? value : fail(400, message));
const photoPath = (v) => {
  const s = String(v || '');
  if (s && !/^\/uploads\/[a-f0-9]{24}\.(png|jpg|webp|gif)$/.test(s)) fail(400, '照片路徑不正確');
  return s;
};

// ───────────────────────── 即時推播（Server-Sent Events） ─────────────────────────
const clients = new Set();
function push(cl, event, data) {
  if (!cl.res.destroyed && !cl.res.writableEnded) cl.res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
}
function publish(event, data, allowed) {
  const snapshot = structuredClone(data);
  const send = () => { for (const cl of clients) if (allowed(cl)) push(cl, event, snapshot); };
  if (pendingEvents) pendingEvents.push(send); else send();
}
function emitOrder(o) {
  const userId = o.userId;
  publish('order', o, cl => cl.user.role === 'boss' || cl.user.id === userId);
}
function emitUser(u) { const id = u.id; publish('me', publicUser(u), cl => cl.user.id === id); }
function emitMenu() { publish('menu', {}, () => true); }
setInterval(() => { for (const cl of clients) cl.res.write(': ping\n\n'); }, 25000).unref();

// ───────────────────────── 訂單邏輯 ─────────────────────────
function setStatus(o, status) {
  o.status = status;
  o.history.push({ status, at: new Date().toISOString() });
}
function refund(o, { deductEarned = false } = {}) {
  const u = db.users.find((x) => x.id === o.userId);
  if (!u) return;
  let delta = o.pointsUsed;
  if (deductEarned && o.pointsEarned) { delta -= o.pointsEarned; o.pointsEarned = 0; }
  if (delta) { u.points = Math.max(0, u.points + delta); emitUser(u); }
}
// 最近的訂單已經讀進來了，更早的另外查。查到的放進 db.orders，修改後才會一起存檔。
async function getOrder(c) {
  const id = Number(c.params.id);
  const recent = db.orders.find((o) => o.id === id);
  if (recent) return recent;
  const older = Number.isInteger(id) && id > 0 && id <= db.seq.order && await storage.orderById(c.client, id);
  if (!older) fail(404, '找不到訂單');
  db.orders.push(older);
  return older;
}
// 今日售完：soldOutDate 等於今天（台北時區）才算售完，隔天自動恢復，不用老闆手動改回來
const isSoldOut = (m, today = taipeiNow().date) => !!m && m.soldOutDate === today;

// 取餐時段容量：每 15 分鐘一個時段。單品 1 個算 1 份，套餐 1 個也算 1 份；已拒絕、已取消的訂單不佔名額，未取餐的已經做了，仍然要算。
const slotStart = (min) => Math.floor(min / SLOT_MIN) * SLOT_MIN;
const orderPortions = (items) => items.reduce((s, l) => s + l.qty, 0);
function slotLoad(date) {
  const load = {};
  for (const o of db.orders) {
    if (o.date !== date || [S.REJECTED, S.CANCELLED].includes(statusOf(o))) continue;
    const key = toHHMM(slotStart(toMin(o.pickupTime)));
    load[key] = (load[key] || 0) + orderPortions(o.items);
  }
  return load;
}
// 從 fromMin 起找最近一個放得下 want 份的取餐時間（5 分鐘為單位，不晚於打烊）；找不到回傳 null
function nextOpenTime(load, fromMin, want, closeMin, cap) {
  for (let m = fromMin; m <= closeMin; m += 5) {
    if ((load[toHHMM(slotStart(m))] || 0) + want <= cap) return m;
  }
  return null;
}
// 有設定容量時，訂單增減會改變各時段剩餘份數，通知所有頁面重新讀取
function emitSlots() { if (db.settings.slotCapacity) emitMenu(); }

// 檢查顧客選的客製選項，算出加價和要印在訂單上的文字
function resolveChoices(m, picked) {
  const src = picked && typeof picked === 'object' && !Array.isArray(picked) ? picked : {};
  let extra = 0; const parts = []; const clean = {};
  for (const g of m.groups) {
    const want = Array.isArray(src[g.name]) ? [...new Set(src[g.name].map(String))] : [];
    const chosen = g.choices.filter((c) => want.includes(c.label));
    if (chosen.length !== want.length) fail(400, `「${m.name}」的「${g.name}」選項不正確，請重新選擇`);
    if (g.type === 'one' && chosen.length !== 1) fail(400, `請選擇「${m.name}」的${g.name}`);
    if (g.type === 'maybe' && chosen.length > 1) fail(400, `「${m.name}」的${g.name}只能選一個`);
    if (!chosen.length) continue;
    clean[g.name] = chosen.map((c) => c.label);
    parts.push(chosen.map((c) => c.label + (c.price ? `+${c.price}` : '')).join('、'));
    extra += chosen.reduce((s, c) => s + c.price, 0);
  }
  return { extra, note: parts.join('、'), choices: clean };
}

// 取餐時間到了還沒接單的訂單，自動取消並退回點數
function expireOrders() {
  const { date, minutes } = taipeiNow();
  let changed = false;
  for (const o of db.orders) {
    if (o.status !== S.PENDING) continue;
    if (o.date < date || (o.date === date && toMin(o.pickupTime) <= minutes)) {
      o.cancelReason = '店家未在取餐時間前接單，系統已自動取消';
      setStatus(o, S.CANCELLED);
      refund(o);
      emitOrder(o);
      changed = true;
    }
  }
  if (changed) { save(); emitSlots(); }
}

const sourceOf = req => clientIp(req, !!process.env.RENDER);   // 部署在 Render 時由它設定 RENDER
// 登入失敗太多次就暫時鎖住（防止有人一直猜密碼）
const LOGIN_MAX = 5, LOGIN_WINDOW = 10 * 60 * 1000;
const loginFails = new Map();
function loginKey(req, username) { return `${sourceOf(req)}|${String(username || '').toLowerCase()}`; }
function checkLoginLock(key) {
  const f = loginFails.get(key);
  if (f && f.count >= LOGIN_MAX && Date.now() - f.first < LOGIN_WINDOW) {
    fail(429, `登入失敗太多次，請 ${Math.ceil((LOGIN_WINDOW - (Date.now() - f.first)) / 60000)} 分鐘後再試`);
  }
}
function recordLoginFail(key) {
  const f = loginFails.get(key);
  if (!f || Date.now() - f.first >= LOGIN_WINDOW) loginFails.set(key, { count: 1, first: Date.now() });
  else f.count++;
}

async function ratingSummary(client) {
  const out = {};
  for (const r of await storage.ratingTotals(client)) {
    const s = out[r.ref] || (out[r.ref] = { sum: 0, count: 0, dist: [0, 0, 0, 0, 0, 0] });
    s.sum += r.stars * r.count; s.count += r.count; s.dist[r.stars] += r.count;
  }
  for (const s of Object.values(out)) { s.avg = Math.round((s.sum / s.count) * 10) / 10; delete s.sum; }
  return out;
}
const monthOf = (date) => [`${date.slice(0, 7)}-01`, `${date.slice(0, 7)}-31`];
// 一段日期裡各餐點賣出的份數和金額，份數多的在前；份數相同時，先賣出的在前
async function salesBy(client, from, to) {
  const out = {};
  for (const l of await storage.itemTotals(client, from, to)) {
    if (!ACTIVE_SALE.includes(l.status)) continue;
    const s = out[l.ref] || (out[l.ref] = { ref: l.ref, qty: 0, revenue: 0 });
    s.qty += l.qty; s.revenue += l.revenue;
  }
  return Object.values(out).sort((a, b) => b.qty - a.qty);
}
// 把 storage.orderTotals() 的結果合成一份摘要；allOrders 和 statusCounts 包含不算銷售的訂單
function summarize(totals) {
  const out = { orders: 0, revenue: 0, avgOrder: 0, pointsUsed: 0, allOrders: 0, statusCounts: {} };
  for (const t of totals) {
    const status = statusOf({ status: t.status, noShowAt: t.missed });
    out.statusCounts[status] = (out.statusCounts[status] || 0) + t.orders;
    out.allOrders += t.orders;
    if (!ACTIVE_SALE.includes(t.status)) continue;
    out.orders += t.orders; out.revenue += t.revenue; out.pointsUsed += t.points;
  }
  if (out.orders) out.avgOrder = Math.round(out.revenue / out.orders);
  return out;
}
function refInfo(ref) {
  const [type, id] = ref.split(':');
  if (type === 'combo') { const c = db.combos.find((x) => x.id === Number(id)); return { name: c ? c.name : '(已刪除套餐)', category: '套餐' }; }
  const m = db.menu.find((x) => x.id === Number(id));
  return { name: m ? m.name : '(已刪除餐點)', category: m ? m.category : '-' };
}

// ───────────────────────── 路由 ─────────────────────────
const routes = [];
// handler 在資料庫交易裡執行，而交易是一個接一個處理的；要等外部服務的工作放在 before，先做完再進交易。
function route(method, pattern, handler, auth = null, before = null) {
  const keys = [];
  const re = new RegExp('^' + pattern.replace(/:(\w+)/g, (_, k) => { keys.push(k); return '([^/]+)'; }) + '$');
  routes.push({ method, re, keys, handler, auth, before });
}

// 只有線上版才有的功能：顧客帳號、線上下單、評價與第三方登入。簡單版一律拒絕。
const ONLINE_ONLY = /^\/(api\/(register|orders|my|auth)|auth)(\/|$)/;

// 帳號
route('GET', '/api/me', (c) => publicUser(c.user) || null);

route('POST', '/api/register', (c) => {
  const source = sourceOf(c.req);
  if (source && !registrations.hit(source)) fail(429, '這個網路註冊的帳號太多了，請 10 分鐘後再試');
  const username = str(c.body.username, 20, '帳號');
  if (!/^[A-Za-z0-9_]{3,20}$/.test(username)) fail(400, '帳號需為 3–20 個英數字或底線');
  const password = String(c.body.password || '');
  if (password.length < 6) fail(400, '密碼至少 6 個字元');
  const name = str(c.body.name, 20, '暱稱');
  if (db.users.some((u) => u.username.toLowerCase() === username.toLowerCase())) fail(409, '這個帳號已被註冊');
  const u = { id: nextId('user'), username, name, role: 'customer', points: 0, provider: 'local', ...hashPassword(password), createdAt: new Date().toISOString() };
  db.users.push(u);
  startSession(c.res, u);
  return publicUser(u);
});

route('POST', '/api/login', (c) => {
  const key = loginKey(c.req, c.body.username);
  checkLoginLock(key);
  const u = db.users.find((x) => x.username.toLowerCase() === String(c.body.username || '').toLowerCase());
  if (!u || disabledDemo(u) || !checkPassword(u, c.body.password)) { recordLoginFail(key); fail(401, '帳號或密碼錯誤'); }
  loginFails.delete(key);
  if (simple && u.role !== 'boss') fail(403, '簡單版只有老闆帳號可以登入');
  startSession(c.res, u);
  return publicUser(u);
});

route('POST', '/api/logout', (c) => {
  const sid = parseCookies(c.req).sid;
  if (sid && db.sessions[sid]) { delete db.sessions[sid]; save(); }
  c.res.setHeader('Set-Cookie', cookie('sid', '', 0));
  return { ok: true };
});

// 菜單（任何人可看）
route('GET', '/api/menu', async (c) => {
  const st = shopState();
  const sales = await salesBy(c.client, ...monthOf(st.date));
  const popular = sales.filter((s) => s.qty > 0).slice(0, 3).map((s) => s.ref);
  return {
    shop: { ...st, slotLoad: st.slotCapacity ? slotLoad(st.date) : {} },
    menu: db.menu.filter((m) => m.available).map((m) => ({ ...m, soldOut: isSoldOut(m, st.date) })),
    combos: db.combos.filter((c) => c.available).map((c) => {
      const contents = c.items.map((i) => { const m = db.menu.find((x) => x.id === i.ref) || {}; return { ...i, name: m.name || '?', groups: m.groups || [], soldOut: isSoldOut(m, st.date) }; });
      return { ...c, contents, soldOut: contents.some((x) => x.soldOut) };   // 套餐內任一項售完，整個套餐就不能點
    }),
    ratings: await ratingSummary(c.client),
    popular,
  };
});

route('GET', '/api/ratings/:ref', async (c) => {
  const ref = decodeURIComponent(c.params.ref);
  if (!/^(item|combo):\d+$/.test(ref)) return [];   // 不是餐點就不用查，有些字元資料庫也不接受
  return (await storage.ratingsOf(c.client, ref, 30)).map((r) => ({
    stars: r.stars, comment: r.comment, createdAt: r.createdAt,
    name: ((db.users.find((u) => u.id === r.userId) || {}).name || '顧客').replace(/^(.).*$/, '$1**'),
  }));
});

// 檢查送來的品項並以伺服器的菜單重新計價（線上下單與櫃檯 POS 共用）
function buildLines(raw, st) {
  const items = Array.isArray(raw) ? raw : [];
  if (!items.length) fail(400, '訂單沒有餐點');
  if (items.length > 50) fail(400, '品項太多');
  return items.map((it) => {
    const qty = int(it.qty, 1, 20, '數量');
    if (it.type === 'combo') {
      const cb = db.combos.find((x) => x.id === Number(it.ref) && x.available) || fail(400, '套餐不存在或已下架');
      const sent = Array.isArray(it.parts) ? it.parts : [];
      let extra = 0; const notes = []; const parts = [];
      cb.items.forEach((ci, k) => {
        const m = db.menu.find((x) => x.id === ci.ref);
        if (!m || !m.available || isSoldOut(m, st.date)) fail(400, `套餐「${cb.name}」裡的${m ? `「${m.name}」` : '餐點'}目前售完`);
        const r = resolveChoices(m, sent[k]);
        extra += r.extra * ci.qty;
        parts.push(r.choices);
        if (r.note) notes.push(`${m.name}：${r.note}`);
      });
      return { type: 'combo', ref: cb.id, name: cb.name, price: cb.price + extra, qty, note: notes.join('；'), parts };
    }
    const m = db.menu.find((x) => x.id === Number(it.ref) && x.available) || fail(400, '餐點不存在或已下架');
    if (isSoldOut(m, st.date)) fail(400, `「${m.name}」今日已售完`);
    const r = resolveChoices(m, it.choices);
    return { type: 'item', ref: m.id, name: m.name, price: m.price + r.extra, qty, note: r.note, choices: r.choices };
  });
}

// 重複送單防護：每張訂單由前端給一個編號。沒收到結果而再送一次時，回傳已成立的那張，不重複建立。
function readRequestKey(raw) {
  if (raw === undefined) return undefined;
  if (typeof raw !== 'string' || !/^[a-f0-9]{32}$/.test(raw)) fail(400, '送單編號不正確，請重新整理頁面');
  return raw;
}
async function sentBefore(c, requestKey) {
  const o = requestKey && await storage.orderByKey(c.client, c.user.id, requestKey);
  return o ? { ...o, repeated: true } : null;
}

// 顧客：下單、查詢、取消、評價
route('POST', '/api/orders', async (c) => {
  const requestKey = readRequestKey(c.body.requestKey);
  const sent = await sentBefore(c, requestKey);
  if (sent) return sent;
  const blocked = blockedReason(c.user);
  if (blocked) fail(403, blocked);
  const st = shopState();
  if (!st.canOrder) fail(400, st.reason);
  if (db.orders.filter((o) => o.userId === c.user.id && o.status === S.PENDING).length >= MAX_PENDING) fail(429, `你有 ${MAX_PENDING} 張訂單還在等店家接單，請等店家處理後再點`);
  const lines = buildLines(c.body.items, st);

  // 訂單備註（選填）：換行改成空白，最多 50 字
  const remark = str(String(c.body.remark ?? '').replace(/\s+/g, ' '), 50, '備註', { required: false });
  const dining = oneOf(DINING, c.body.dining, '請選擇內用或外帶（沒看到選項時，請重新整理頁面）');

  const pmin = toMin(c.body.pickupTime);
  if (pmin === null) fail(400, '請選擇取餐時間');
  if (pmin < st.now + MIN_LEAD) fail(400, `取餐時間至少需間隔${MIN_LEAD}分鐘`);
  if (pmin > toMin(st.close)) fail(400, `取餐時間需在今日營業時間內（${st.open}–${st.close}）`);

  // 時段容量上限：同一個 15 分鐘時段的份數加上這張訂單不能超過老闆設定的上限。
  // 顧客選的時段額滿時，前端會先順延到最近有名額的時間並經顧客確認，requestedTime 為原本選的時間。
  let requestedTime;
  if (c.body.requestedTime !== undefined && c.body.requestedTime !== null && c.body.requestedTime !== '') {
    const rmin = toMin(c.body.requestedTime);
    if (rmin === null || rmin >= pmin) fail(400, '原選取餐時間不正確');
    requestedTime = toHHMM(rmin);
  }
  if (st.slotCapacity) {
    const load = slotLoad(st.date);
    const start = slotStart(pmin);
    const used = load[toHHMM(start)] || 0;
    const want = orderPortions(lines);
    if (used + want > st.slotCapacity) {
      const next = nextOpenTime(load, pmin, want, toMin(st.close), st.slotCapacity);
      fail(409, `${toHHMM(start)}–${toHHMM(start + SLOT_MIN - 1)} 的取餐時段已滿（剩 ${Math.max(0, st.slotCapacity - used)} 份，這張訂單共 ${want} 份），`
        + (next === null ? '今天已經沒有放得下的時段' : `最近可取餐時間為 ${toHHMM(next)}，請重新確認`));
    }
  }

  const subtotal = lines.reduce((s, l) => s + l.price * l.qty, 0);
  let usePoints = Math.max(0, Math.floor(Number(c.body.usePoints) || 0));
  if (usePoints > c.user.points) fail(400, '點數不足');
  usePoints = Math.min(usePoints, subtotal);
  c.user.points -= usePoints;

  const now = new Date().toISOString();
  const o = {
    id: nextId('order'), source: 'online', userId: c.user.id, customerName: c.user.name, items: lines, remark, dining,
    subtotal, pointsUsed: usePoints, total: subtotal - usePoints, pointsEarned: 0,
    pickupTime: toHHMM(pmin), date: st.date, status: S.PENDING, number: null,
    rejectReason: '', rated: false, createdAt: now, history: [{ status: S.PENDING, at: now }],
    ...(requestedTime ? { requestedTime } : {}), ...(requestKey ? { requestKey } : {}),
  };
  db.orders.push(o);
  save();
  emitOrder(o);
  emitSlots();
  if (usePoints) emitUser(c.user);
  c.status = 201;
  return o;
}, 'customer');

route('GET', '/api/my/orders', (c) => storage.ordersOf(c.client, c.user.id, 50), 'customer');

route('POST', '/api/orders/:id/cancel', async (c) => {
  const o = await getOrder(c);
  if (o.userId !== c.user.id) fail(404, '找不到訂單');
  if (o.status !== S.PENDING) fail(400, '店家已處理這筆訂單，無法取消，請聯絡店家');
  setStatus(o, S.CANCELLED);
  refund(o);
  save(); emitOrder(o); emitSlots();
  return o;
}, 'customer');

route('POST', '/api/orders/:id/rate', async (c) => {
  const o = await getOrder(c);
  if (o.userId !== c.user.id) fail(404, '找不到訂單');
  if (![S.READY, S.PICKED].includes(o.status)) fail(400, '餐點完成後才能評價');
  if (o.rated) fail(400, '這筆訂單已經評價過了');
  const allowed = new Set(o.items.map((l) => `${l.type}:${l.ref}`));
  const list = Array.isArray(c.body.ratings) ? c.body.ratings : [];
  if (!list.length) fail(400, '請至少評價一項餐點');
  const seen = new Set();
  const rows = list.map((r) => {
    const ref = String(r.ref);
    if (!allowed.has(ref) || seen.has(ref)) fail(400, '評價的餐點不在這筆訂單中');
    seen.add(ref);
    return { id: nextId('rating'), orderId: o.id, userId: c.user.id, ref, stars: int(r.stars, 0, 5, '星等'), comment: str(r.comment, 200, '評論', { required: false }), createdAt: new Date().toISOString() };
  });
  db.ratings.push(...rows);
  o.rated = true;
  save(); emitOrder(o); emitMenu();
  return o;
}, 'customer');

// 即時推播
route('GET', '/api/events', (c) => {
  if ([...clients].filter((cl) => cl.user.id === c.user.id).length >= MAX_STREAMS) fail(429, '這個帳號開了太多頁面，請先關掉一些');
  c.afterCommit = () => {
  if (c.req.destroyed || c.res.destroyed) return;
  c.res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-cache', Connection: 'keep-alive' });
  c.res.write('retry: 3000\n\n');
  const cl = { res: c.res, user: c.user };
  clients.add(cl);
  c.req.on('close', () => clients.delete(cl));
  };
  return undefined;   // 保持連線
}, 'user');

// 取餐號碼每天重編，線上與現場共用同一組號碼
const nextNumber = (date) => 'A' + String(db.orders.filter((x) => x.date === date && x.number).length + 1).padStart(2, '0');

// 櫃檯 POS：店員幫現場顧客點餐，收款後直接成立（已接單、立即產生號碼），不需選取餐時間
route('POST', '/api/pos/orders', async (c) => {
  const requestKey = readRequestKey(c.body.requestKey);
  const sent = await sentBefore(c, requestKey);
  if (sent) return sent;
  const st = shopState();
  if (st.now < toMin(st.open)) fail(400, `尚未營業，${st.open} 開始`);
  if (st.now > toMin(st.close)) fail(400, `今日已打烊（營業至 ${st.close}）`);
  const lines = buildLines(c.body.items, st);
  const remark = str(String(c.body.remark ?? '').replace(/\s+/g, ' '), 50, '備註', { required: false });
  const dining = oneOf(DINING, c.body.dining, '請選擇內用或外帶');
  const payMethod = oneOf(PAY_METHODS, c.body.payMethod, '請選擇付款方式');
  const total = lines.reduce((s, l) => s + l.price * l.qty, 0);
  let cashReceived;
  if (payMethod === '現金') {
    cashReceived = int(c.body.cashReceived, 0, 100000, '收款金額');
    if (cashReceived < total) fail(400, `收款金額不足，還差 ${total - cashReceived} 元`);
  }
  const now = new Date().toISOString();
  const o = {
    id: nextId('order'), source: 'pos', userId: c.user.id, customerName: `現場${dining}`, items: lines, remark,
    subtotal: total, pointsUsed: 0, total, pointsEarned: 0,
    pickupTime: toHHMM(st.now), date: st.date, status: S.ACCEPTED, number: nextNumber(st.date),
    rejectReason: '', rated: false, createdAt: now,
    history: [{ status: S.PENDING, at: now }, { status: S.ACCEPTED, at: now }],
    dining, payMethod, ...(cashReceived !== undefined ? { cashReceived } : {}), ...(requestKey ? { requestKey } : {}),
  };
  db.orders.push(o);
  save(); emitOrder(o); emitSlots();
  c.status = 201;
  return o;
}, 'boss');

// 老闆：訂單
route('GET', '/api/boss/orders', () => {
  const today = taipeiNow().date;
  return db.orders.filter((o) => o.date === today || !FINAL.includes(o.status));
}, 'boss');

route('POST', '/api/boss/orders/:id/accept', async (c) => {
  const o = await getOrder(c);
  if (o.status !== S.PENDING) fail(400, `訂單目前為「${o.status}」，無法接單`);
  const { date, minutes } = taipeiNow();
  if (o.date < date || (o.date === date && toMin(o.pickupTime) <= minutes)) {
    expireOrders();
    c.status = 400;   // 不用 fail()：它會讓整筆交易回復原狀，取消就沒有存進去
    return { error: '這筆訂單的取餐時間已經過了，系統已自動取消' };
  }
  o.number = nextNumber(o.date);
  setStatus(o, S.ACCEPTED);
  save(); emitOrder(o);
  return o;
}, 'boss');

route('POST', '/api/boss/orders/:id/reject', async (c) => {
  const o = await getOrder(c);
  if (o.status !== S.PENDING) fail(400, `訂單目前為「${o.status}」，無法拒絕`);
  o.rejectReason = str(c.body.reason, 50, '拒絕原因', { required: false }) || '店家無法接單';
  setStatus(o, S.REJECTED);
  refund(o);
  save(); emitOrder(o); emitSlots();
  return o;
}, 'boss');

route('POST', '/api/boss/orders/:id/status', async (c) => {
  const o = await getOrder(c);
  const to = c.body.status;
  const late = !!o.noShowAt;
  if (to === S.READY && o.status === S.ACCEPTED) setStatus(o, S.READY);
  else if (to === S.PICKED && (o.status === S.READY || late)) {
    const u = db.users.find((x) => x.id === o.userId);
    if (late) {
      // 標記未取餐後顧客才來：退回的點數要再扣一次。隔天的錢不能算進前一天的帳單，所以只限當天
      if (o.date !== taipeiNow().date) fail(400, '只有當天的訂單可以補取餐，請用櫃檯 POS 重新點餐');
      if (u.points < o.pointsUsed) fail(400, '退回的點數已經用掉了，請用櫃檯 POS 重新點餐');
      u.points -= o.pointsUsed;
      delete o.noShowAt;
      delete o.cancelReason;
    }
    // 線上訂單取餐時才付款，記下付款方式才能和收銀機對帳；現場單已經付過，點數全額折抵的不用付
    if (o.source !== 'pos' && o.total) o.payMethod = oneOf(PAY_METHODS, c.body.payMethod, '請選擇付款方式（沒看到選項時，請重新整理頁面）');
    setStatus(o, S.PICKED);
    o.pointsEarned = o.source === 'pos' ? 0 : Math.floor(o.total / db.settings.pointRate);   // 現場單沒有會員，不發點數
    if (o.source !== 'pos' && u && (o.pointsEarned || late)) { u.points += o.pointsEarned; emitUser(u); }
  } else fail(400, `無法從「${o.status}」改為「${to}」`);
  save(); emitOrder(o);
  return o;
}, 'boss');

route('POST', '/api/boss/orders/:id/cancel', async (c) => {
  const o = await getOrder(c);
  if ([S.REJECTED, S.CANCELLED].includes(o.status)) fail(400, '訂單已經結束');
  setStatus(o, S.CANCELLED);
  refund(o, { deductEarned: true });   // 退回使用的點數，並扣回這筆訂單產生的點數
  save(); emitOrder(o); emitSlots();
  return o;
}, 'boss');

// 老闆：顧客點了餐卻沒有來。不算營業額並退回點數，次數太多會暫停線上點餐
route('POST', '/api/boss/orders/:id/no-show', async (c) => {
  const o = await getOrder(c);
  if (o.source === 'pos') fail(400, '現場單點餐時已經付款，不能標記未取餐');
  if (![S.ACCEPTED, S.READY].includes(o.status)) fail(400, `訂單目前為「${statusOf(o)}」，無法標記未取餐`);
  const { date, minutes } = taipeiNow();
  if (o.date === date && minutes < toMin(o.pickupTime) + NO_SHOW.wait) fail(400, `取餐時間過 ${NO_SHOW.wait} 分鐘後才能標記未取餐`);
  o.noShowAt = new Date().toISOString();
  o.cancelReason = '過了取餐時間沒有來取餐';
  setStatus(o, S.CANCELLED);
  refund(o);
  emitUser(db.users.find((u) => u.id === o.userId));   // 沒用點數時，也要通知顧客是否被暫停
  save(); emitOrder(o);
  return o;
}, 'boss');

route('GET', '/api/boss/blocked', () => {
  const missed = new Set(db.orders.filter((o) => o.noShowAt).map((o) => o.userId));
  return db.users.filter((u) => missed.has(u.id) && pausedUntil(u)).map((u) => ({
    id: u.id, name: u.name, until: pausedUntil(u), orders: noShows(u).map((o) => ({ date: o.date, number: o.number })),
  }));
}, 'boss');

route('POST', '/api/boss/users/:id/unblock', (c) => {
  const u = db.users.find((x) => x.id === Number(c.params.id)) || fail(404, '找不到顧客');
  u.noShowClearedAt = new Date().toISOString();
  save(); emitUser(u);
  return { ok: true };
}, 'boss');

// 老闆：照片上傳
route('POST', '/api/boss/upload', async (c) => {
  const m = /^data:image\/(png|jpeg|webp|gif);base64,([A-Za-z0-9+/=]+)$/.exec(String(c.body.dataUrl || ''));
  if (!m) fail(400, '只接受 PNG、JPG、WEBP、GIF 圖片');
  const buf = Buffer.from(m[2], 'base64');
  if (!buf.length || buf.length > MAX_PHOTO) fail(400, '照片不可為空且上限為 2 MB');
  const name = `${crypto.randomBytes(12).toString('hex')}.${m[1] === 'jpeg' ? 'jpg' : m[1]}`;
  await storage.putPhoto(c.client, name, `image/${m[1]}`, buf);
  return { url: `/uploads/${name}` };
}, 'boss');

// 老闆：餐點
function readGroups(raw) {
  const list = Array.isArray(raw) ? raw : [];
  if (list.length > 6) fail(400, '客製選項群組最多 6 組');
  const names = new Set();
  return list.map((g) => {
    const name = str(g && g.name, 10, '群組名稱');
    if (names.has(name)) fail(400, `群組名稱「${name}」重複了`);
    names.add(name);
    if (!GROUP_TYPES.includes(g.type)) fail(400, `「${name}」的選擇方式不正確`);
    const cs = Array.isArray(g.choices) ? g.choices : [];
    if (!cs.length) fail(400, `「${name}」至少要有一個選項`);
    if (cs.length > 12) fail(400, `「${name}」最多 12 個選項`);
    const labels = new Set();
    return {
      name, type: g.type,
      choices: cs.map((c) => {
        const label = str(c && c.label, 12, `「${name}」的選項`);
        if (labels.has(label)) fail(400, `「${name}」有重複的選項「${label}」`);
        labels.add(label);
        return { label, price: int(c.price ?? 0, 0, 500, `「${label}」加價`) };
      }),
    };
  });
}
function readItem(b) {
  return {
    name: str(b.name, 30, '餐點名稱'), price: int(b.price, 1, 9999, '單價'),
    category: str(b.category, 20, '分類'), desc: str(b.desc, 200, '說明', { required: false }),
    groups: readGroups(b.groups), photo: photoPath(b.photo), available: b.available !== false,
  };
}
route('GET', '/api/boss/menu', () => ({ menu: db.menu, combos: db.combos }), 'boss');
route('POST', '/api/boss/menu', (c) => {
  const m = { id: nextId('menu'), ...readItem(c.body) };
  db.menu.push(m); save(); emitMenu(); c.status = 201; return m;
}, 'boss');
route('PUT', '/api/boss/menu/:id', (c) => {
  const m = db.menu.find((x) => x.id === Number(c.params.id)) || fail(404, '找不到餐點');
  Object.assign(m, readItem(c.body)); save(); emitMenu(); return m;
}, 'boss');
route('POST', '/api/boss/menu/:id/soldout', (c) => {
  const m = db.menu.find((x) => x.id === Number(c.params.id)) || fail(404, '找不到餐點');
  if (typeof c.body.soldOut !== 'boolean') fail(400, 'soldOut 需為 true 或 false');
  m.soldOutDate = c.body.soldOut ? taipeiNow().date : '';
  save(); emitMenu(); return m;
}, 'boss');
route('DELETE', '/api/boss/menu/:id', (c) => {
  const id = Number(c.params.id);
  const used = db.combos.filter((cb) => cb.items.some((i) => i.ref === id));
  if (used.length) fail(400, `這道餐點在套餐「${used.map((x) => x.name).join('、')}」中，請先修改套餐，或改成下架`);
  const i = db.menu.findIndex((x) => x.id === id);
  if (i < 0) fail(404, '找不到餐點');
  db.menu.splice(i, 1); save(); emitMenu(); return { ok: true };
}, 'boss');

// 老闆：套餐
function readCombo(b) {
  const items = (Array.isArray(b.items) ? b.items : []).map((i) => {
    const ref = Number(i.ref);
    if (!db.menu.some((m) => m.id === ref)) fail(400, '套餐包含不存在的餐點');
    return { ref, qty: int(i.qty, 1, 10, '套餐內數量') };
  });
  if (!items.length) fail(400, '套餐至少要包含一項餐點');
  return {
    name: str(b.name, 30, '套餐名稱'), price: int(b.price, 1, 9999, '套餐價格'),
    desc: str(b.desc, 200, '說明', { required: false }), items, photo: photoPath(b.photo), available: b.available !== false,
  };
}
route('POST', '/api/boss/combos', (c) => {
  const cb = { id: nextId('combo'), ...readCombo(c.body) };
  db.combos.push(cb); save(); emitMenu(); c.status = 201; return cb;
}, 'boss');
route('PUT', '/api/boss/combos/:id', (c) => {
  const cb = db.combos.find((x) => x.id === Number(c.params.id)) || fail(404, '找不到套餐');
  Object.assign(cb, readCombo(c.body)); save(); emitMenu(); return cb;
}, 'boss');
route('DELETE', '/api/boss/combos/:id', (c) => {
  const i = db.combos.findIndex((x) => x.id === Number(c.params.id));
  if (i < 0) fail(404, '找不到套餐');
  db.combos.splice(i, 1); save(); emitMenu(); return { ok: true };
}, 'boss');

// 老闆：設定
route('GET', '/api/boss/settings', () => ({ ...db.settings, noShow: NO_SHOW }), 'boss');
route('PUT', '/api/boss/settings', (c) => {
  const b = c.body;
  const open = toMin(b.open), close = toMin(b.close);
  if (open === null || close === null) fail(400, '營業時間格式需為 HH:MM');
  if (open >= close) fail(400, '打烊時間需晚於開店時間');
  db.settings = {
    open: b.open, close: b.close, accepting: !!b.accepting, pointRate: int(b.pointRate, 1, 1000, '點數門檻'),
    slotCapacity: int(b.slotCapacity ?? 0, 0, SLOT_CAP_MAX, '每個時段的份數上限'),
  };
  save(); emitMenu(); return db.settings;
}, 'boss');

// 老闆：銷售統計
route('GET', '/api/boss/stats', async (c) => {
  const { date } = taipeiNow();
  const range = c.query.get('range') || 'today';
  const [from, to] = range === 'all' ? ['0000-01-01', '9999-12-31'] : range === 'month' ? monthOf(date) : [date, date];
  const items = (await salesBy(c.client, from, to)).map((s) => ({ ...s, ...refInfo(s.ref) }));
  const summary = await ratingSummary(c.client);
  const ratings = Object.entries(summary).map(([ref, s]) => ({ ref, ...refInfo(ref), ...s })).sort((a, b) => b.avg - a.avg || b.count - a.count);
  const totals = await storage.orderTotals(c.client, from, to);
  const { orders, revenue, avgOrder, pointsUsed, statusCounts } = summarize(totals);
  const bySource = { online: { orders: 0, revenue: 0 }, pos: { orders: 0, revenue: 0 } };
  for (const t of totals) if (ACTIVE_SALE.includes(t.status)) { const b = bySource[t.source]; b.orders += t.orders; b.revenue += t.revenue; }
  return { range, orders, revenue, avgOrder, pointsUsed, items, ratings, statusCounts, bySource };
}, 'boss');

// 老闆：歷史訂單與營收報表（自訂日期區間）
const HISTORY_MAX_DAYS = 366, HISTORY_MAX_ROWS = 500;
const dayToMs = (s) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(s || ''));
  if (!m) return null;
  const ms = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return new Date(ms).toISOString().slice(0, 10) === m[0] ? ms : null;   // 擋掉 2026-02-31 這種不存在的日期
};
route('GET', '/api/boss/history', async (c) => {
  const from = c.query.get('from'), to = c.query.get('to');
  const a = dayToMs(from), b = dayToMs(to);
  if (a === null || b === null) fail(400, '日期格式需為 YYYY-MM-DD');
  if (a > b) fail(400, '結束日期不能早於開始日期');
  const days = (b - a) / 86400000 + 1;
  if (days > HISTORY_MAX_DAYS) fail(400, `查詢區間最多 ${HISTORY_MAX_DAYS} 天`);

  const totals = await storage.orderTotals(c.client, from, to), summary = summarize(totals);
  const byDay = {};
  for (let i = 0; i < days; i++) byDay[new Date(a + i * 86400000).toISOString().slice(0, 10)] = { orders: 0, revenue: 0 };
  for (const t of totals) if (ACTIVE_SALE.includes(t.status)) { byDay[t.date].orders += t.orders; byDay[t.date].revenue += t.revenue; }
  return {
    from, to, days, summary,
    daily: Object.entries(byDay).map(([date, d]) => ({ date, ...d })),
    orders: await storage.ordersBetween(c.client, from, to, HISTORY_MAX_ROWS), truncated: summary.allOrders > HISTORY_MAX_ROWS,
  };
}, 'boss');

// 每張有效訂單只歸到一類，各類加起來就等於營業額
function payKind(o) {
  if (o.source === 'pos') return o.payMethod === '現金' ? 'cash' : 'mobile';
  if (o.payMethod) return o.payMethod === '現金' ? 'onlineCash' : 'onlineMobile';
  if (!o.total) return 'onlineFree';                                   // 點數全額折抵
  return o.status === S.PICKED ? 'onlineUnrecorded' : 'onlineUnpaid';  // 開始記錄付款方式以前就取餐的訂單
}
// 老闆：今日帳單，由 /bill 頁面印成紙本保存。readAt 是讀取訂單的時間，帳單只包含這之前的訂單。
route('GET', '/api/boss/daily-bill', (c) => {
  const { date } = taipeiNow();
  const orders = db.orders.filter((o) => o.date === date).sort((a, b) => a.id - b.id);
  const sold = orders.filter((o) => ACTIVE_SALE.includes(o.status));
  const sum = (list) => ({ orders: list.length, revenue: list.reduce((s, o) => s + o.total, 0) });
  const paid = (kind) => sum(sold.filter((o) => payKind(o) === kind));
  const count = (status) => orders.filter((o) => statusOf(o) === status).length;
  const items = {};
  for (const l of sold.flatMap((o) => o.items)) {
    const row = items[l.name] ||= { name: l.name, qty: 0, revenue: 0 };
    row.qty += l.qty; row.revenue += l.price * l.qty;
  }
  return {
    date, readAt: new Date().toISOString(), printedBy: c.user.name, open: db.settings.open, close: db.settings.close,
    summary: {
      ...sum(sold), portions: sold.reduce((s, o) => s + orderPortions(o.items), 0),
      subtotal: sold.reduce((s, o) => s + o.subtotal, 0), pointsUsed: sold.reduce((s, o) => s + o.pointsUsed, 0),
      cash: paid('cash'), mobile: paid('mobile'), online: sum(sold.filter((o) => o.source !== 'pos')),
      onlineCash: paid('onlineCash'), onlineMobile: paid('onlineMobile'), onlineUnpaid: paid('onlineUnpaid'),
      onlineUnrecorded: paid('onlineUnrecorded'), onlineFree: paid('onlineFree'),
      unpicked: sum(sold.filter((o) => o.status !== S.PICKED)),
      pending: count(S.PENDING), cancelled: count(S.CANCELLED), rejected: count(S.REJECTED), noShow: count('未取餐'),
    },
    items: Object.values(items).sort((a, b) => b.qty - a.qty || b.revenue - a.revenue), orders,
  };
}, 'boss');

// ───────────────────────── 第三方登入（OAuth 2.0） ─────────────────────────
const PROVIDERS = {
  github: {
    label: 'GitHub', id: process.env.GITHUB_CLIENT_ID, secret: process.env.GITHUB_CLIENT_SECRET,
    authUrl: 'https://github.com/login/oauth/authorize', tokenUrl: 'https://github.com/login/oauth/access_token',
    userUrl: 'https://api.github.com/user', scope: 'read:user',
    profile: (p) => ({ pid: p.id, name: p.name || p.login }),
  },
  google: {
    label: 'Google', id: process.env.GOOGLE_CLIENT_ID, secret: process.env.GOOGLE_CLIENT_SECRET,
    authUrl: 'https://accounts.google.com/o/oauth2/v2/auth', tokenUrl: 'https://oauth2.googleapis.com/token',
    userUrl: 'https://openidconnect.googleapis.com/v1/userinfo', scope: 'openid profile',
    profile: (p) => ({ pid: p.sub, name: p.name }),
  },
};
route('GET', '/api/auth/providers', () => Object.fromEntries(Object.entries(PROVIDERS).map(([k, p]) => [k, { label: p.label, enabled: !!(p.id && p.secret) }])));

function providerOf(name) {
  const p = Object.hasOwn(PROVIDERS, name) ? PROVIDERS[name] : fail(404, '不支援的登入方式');
  if (!p.id || !p.secret) fail(400, `${p.label} 登入尚未設定（請設定環境變數，見 README）`);
  return p;
}

route('GET', '/auth/:provider', (c) => {
  const p = providerOf(c.params.provider);
  const state = crypto.randomBytes(16).toString('hex');
  const q = new URLSearchParams({ client_id: p.id, redirect_uri: `${BASE_URL}/auth/${c.params.provider}/callback`, scope: p.scope, state, response_type: 'code' });
  c.afterCommit = () => {
    c.res.writeHead(302, { Location: `${p.authUrl}?${q}`, 'Set-Cookie': cookie('oauth_state', state, 600) });
    c.res.end();
  };
});

// 向第三方查登入者是誰。對方可能很慢或沒有回應，所以不在資料庫交易裡等，並限制時間與同時等待的人數。
let loginsWaiting = 0;
async function readProfile({ req, params, query }) {
  const p = providerOf(params.provider);
  const code = query.get('code');
  const state = query.get('state');
  if (!code || !state || state !== parseCookies(req).oauth_state) fail(400, '登入驗證失敗，請重新登入');
  if (loginsWaiting >= MAX_LOGINS) fail(503, '現在很多人在登入，請稍後再試');
  loginsWaiting++;
  const signal = AbortSignal.timeout(LOGIN_WAIT);   // 下面兩個請求合計的時間
  try {
    const tokRes = await fetch(p.tokenUrl, {
      method: 'POST', headers: { Accept: 'application/json', 'Content-Type': 'application/x-www-form-urlencoded' }, signal,
      body: new URLSearchParams({ client_id: p.id, client_secret: p.secret, code, grant_type: 'authorization_code', redirect_uri: `${BASE_URL}/auth/${params.provider}/callback` }),
    });
    const tok = await tokRes.json();
    if (!tok.access_token) fail(400, `${p.label} 登入失敗，請重新登入`);
    const userRes = await fetch(p.userUrl, { headers: { Authorization: `Bearer ${tok.access_token}`, 'User-Agent': 'breakfast-shop', Accept: 'application/json' }, signal });
    const { pid, name } = userRes.ok ? p.profile(await userRes.json()) : {};
    // 沒有使用者編號就不能登入，否則每個遇到這種狀況的人都會進到同一個帳號
    if (!pid) fail(502, `${p.label} 沒有提供帳號資料，請稍後再試`);
    return { pid: String(pid), name: String(name || `${p.label} 使用者`).slice(0, 20) };
  } catch (error) {
    if (error instanceof HttpError) throw error;
    return signal.aborted ? fail(504, `${p.label} 沒有回應，請稍後再試`) : fail(502, `${p.label} 登入失敗，請稍後再試`);
  } finally { loginsWaiting--; }
}

route('GET', '/auth/:provider/callback', (c) => {
  const provider = c.params.provider;
  const { pid, name } = c.prepared;
  let u = db.users.find((x) => x.provider === provider && x.providerId === pid);
  if (!u) {
    u = { id: nextId('user'), username: `${provider}_${pid}`, name, role: 'customer', points: 0, provider, providerId: pid, createdAt: new Date().toISOString() };
    db.users.push(u);
  }
  startSession(c.res, u);
  c.afterCommit = () => { c.res.writeHead(302, { Location: '/' }); c.res.end(); };
}, null, readProfile);

// ───────────────────────── 靜態檔案 ─────────────────────────
const TYPES = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif' };
const PAGES = { '/': 'index.html', '/boss': 'boss.html', '/shop': 'boss.html', '/pos': 'pos.html', '/bill': 'bill.html', '/style.css': 'style.css', '/common.js': 'common.js' };

async function serveStatic(pathname, res) {
  let file = null;
  if (PAGES[pathname]) file = path.join(PUBLIC_DIR, PAGES[pathname]);
  else {
    const m = /^\/uploads\/([a-f0-9]{24}\.(png|jpg|webp|gif))$/.exec(pathname);
    if (m) {
      const photo = await storage.getPhoto(m[1]);
      if (photo) {
        res.writeHead(200, { 'Content-Type': photo.content_type, 'Content-Length': photo.data.length, 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'public, max-age=31536000, immutable' });
        res.end(photo.data);
        return true;
      }
      file = path.join(UPLOAD_DIR, m[1]);
    }
  }
  if (!file || !fs.existsSync(file)) return false;
  res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream', 'X-Content-Type-Options': 'nosniff' });
  if (path.extname(file) === '.html') {
    let html = fs.readFileSync(file, 'utf8');
    if (realPassword) html = html.replace(/^.*data-demo-hint.*\r?\n/gm, '');   // 示範密碼不能用時就不顯示
    if (simple) html = html.replace(/^.*data-online-only.*\r?\n/gm, '');
    res.end(html);
    return true;
  }
  fs.createReadStream(file).pipe(res);
  return true;
}

// ───────────────────────── 伺服器 ─────────────────────────
function readBody(req, max) {
  return new Promise((resolve, reject) => {
    let size = 0; const chunks = [];
    req.on('data', (ch) => {
      size += ch.length;
      if (size > max) { chunks.length = 0; reject(new HttpError(413, '資料太大')); } else chunks.push(ch);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}
function sendJson(res, status, data) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(data));
}

const server = http.createServer(async (req, res) => {
  // 任何人都能送來格式錯誤的網址，要在這裡擋下，否則整個程式會停止。
  if (!URL.canParse(req.url, 'http://localhost')) return sendJson(res, 400, { error: '網址格式錯誤' });
  const url = new URL(req.url, 'http://localhost');
  try {
    if (simple && !isLocalNetwork(req.socket.remoteAddress)) fail(403, '簡單版只能在店內使用');
    if (req.method === 'GET' && url.pathname === '/healthz') {
      await storage.ping();
      return sendJson(res, 200, { status: 'ok' });
    }
    if (simple && url.pathname === '/') { res.writeHead(302, { Location: '/pos' }); return res.end(); }
    if (req.method === 'GET' && await serveStatic(url.pathname, res)) return;
    if (simple && ONLINE_ONLY.test(url.pathname)) fail(403, '這裡是店內點餐用的簡單版，請到櫃檯點餐');
    const source = sourceOf(req);
    if (source && !requests.hit(source)) fail(429, '操作太頻繁，請等一分鐘再試');
    const r = routes.find((x) => x.method === req.method && x.re.test(url.pathname));
    if (!r) return sendJson(res, 404, { error: '找不到這個頁面' });

    let body = {};
    if (req.method !== 'GET') {
      // 只接受 JSON，搭配 SameSite cookie 防止跨站偽造請求
      if (!String(req.headers['content-type'] || '').startsWith('application/json')) fail(415, '請以 JSON 送出');
      const raw = await readBody(req, url.pathname === '/api/boss/upload' ? MAX_UPLOAD : MAX_BODY);
      try { body = raw ? JSON.parse(raw) : {}; } catch { fail(400, '資料格式錯誤'); }
      if (!body || typeof body !== 'object') body = {};
    }
    const params = {};
    const m = r.re.exec(url.pathname);
    r.keys.forEach((k, i) => { params[k] = m[i + 1]; });
    const query = url.searchParams;
    const prepared = r.before ? await r.before({ req, params, query }) : null;
    let c;
    if (waiting >= MAX_QUEUE) fail(503, '現在很多人在使用，請稍後再試');
    const out = await withState(async client => {
      const user = sessionUser(req);
      if (r.auth && !user) fail(401, '請先登入');
      if (r.auth === 'boss' && user.role !== 'boss') fail(403, '只有老闆可以使用這個功能');
      if (r.auth === 'customer' && user.role !== 'customer') fail(403, '請使用顧客帳號');
      c = { req, res, params, query, body, user, client, prepared, status: 200 };
      return r.handler(c);
    });
    if (c.afterCommit) c.afterCommit();
    if (out === undefined) return;              // 已自行回應（推播、轉址）
    sendJson(res, c.status, out);
  } catch (e) {
    if (!(e instanceof HttpError)) console.error(databaseError(e));
    if (res.headersSent) return res.end();
    res.removeHeader('Set-Cookie');
    const status = e instanceof HttpError ? e.status : 500;
    if (status === 413) res.setHeader('Connection', 'close');   // 不再接收剩下的內容
    const msg = e instanceof HttpError ? e.message : '伺服器發生錯誤';
    if (url.pathname.startsWith('/auth/')) {
      res.writeHead(status, { 'Content-Type': 'text/html; charset=utf-8' });
      return res.end(`<meta charset="utf-8"><p style="font-family:sans-serif">${msg.replace(/[<>&]/g, '')}</p><a href="/">回首頁</a>`);
    }
    sendJson(res, status, { error: msg });
  }
});

// 點「啟動.bat」時幫忙打開瀏覽器
function openBrowser() {
  if (process.argv.includes('--open') && process.platform === 'win32') spawn('cmd', ['/c', 'start', '', `${BASE_URL}${simple ? '/pos' : '/'}`], { stdio: 'ignore' }).unref();
}
// 連接埠被占用時，確認占用的是不是這套系統自己
const alreadyRunning = () => fetch(`http://127.0.0.1:${PORT}/healthz`, { signal: AbortSignal.timeout(3000) }).then(r => r.json()).then(r => r.status === 'ok', () => false);

let expiryTimer;
let stopping = false;
async function start() {
  const kind = storageKind();
  simple = kind === 'sqlite';
  lan = simple && process.env.LAN === 'on';
  if (PRODUCTION && (!process.env.BOSS_PASSWORD || process.env.BOSS_PASSWORD.length < 12 || process.env.BOSS_PASSWORD === 'boss1234')) {
    console.error('正式環境請設定至少 12 字元的 BOSS_PASSWORD。');
    process.exitCode = 1;
    return;
  }
  if (lan && (process.env.BOSS_PASSWORD || '').length < 12) throw new SetupError('要讓平板連線，請先執行 npm run setup 設定至少 12 個字的老闆密碼。');
  realPassword = PRODUCTION || (simple && !!process.env.BOSS_PASSWORD);
  storage = simple ? new SqliteStorage({ file: shopFile() }) : new Storage(databaseConfig());
  await storage.initialize();
  await withState(async client => {
    await load(client);
    // 將本機舊照片匯入，保留檔名及原檔；只在有本機檔案時執行。
    for (const name of fs.readdirSync(UPLOAD_DIR)) {
      if (!/^[a-f0-9]{24}\.(png|jpg|webp|gif)$/.test(name)) continue;
      const data = fs.readFileSync(path.join(UPLOAD_DIR, name));
      await storage.putPhoto(client, name, TYPES[path.extname(name)], data);
    }
    expireOrders();
  });
  if (process.argv.includes('--migrate-only')) {
    console.log(`資料已就緒（${storage.label}）。`);
    await storage.close();
    return;
  }
  // 簡單版預設只有這台電腦打得開；架設時選了平板才開放給店內網路。
  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(PORT, simple && !lan ? '127.0.0.1' : undefined, resolve); });
  expiryTimer = setInterval(() => withState(expireOrders).catch(e => console.error(databaseError(e))), 30000);
  expiryTimer.unref();
  console.log(`北寧路早餐店系統已啟動（${storage.label}）`);
  if (!simple) console.log(`  顧客點餐： ${BASE_URL}/`);
  console.log(`  櫃檯 POS： ${BASE_URL}/pos`);
  console.log(`  老闆後台： ${BASE_URL}/boss`);
  if (lan) {
    // 列出這台電腦的區域網路位址，平板連店內的 Wi-Fi 就能開。
    const addresses = Object.values(os.networkInterfaces()).flat().filter(a => a.family === 'IPv4' && !a.internal && !a.address.startsWith('169.254.'));
    for (const a of addresses) console.log(`  店裡的平板： http://${a.address}:${PORT}/pos`);
  }
  openBrowser();
  if (process.send) process.send({ type: 'ready', port: server.address().port, host: server.address().address });
  // 不輸出密碼或資料庫連線字串。
}
async function shutdown() {
  if (stopping) return;
  stopping = true;
  clearInterval(expiryTimer);
  for (const client of clients) client.res.end();
  await new Promise(resolve => server.close(resolve));
  await stateQueue;
  await storage.close();
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
start().catch(async error => {
  if (error.code === 'EADDRINUSE' && await alreadyRunning()) {
    console.error('系統已經在執行了，請直接使用瀏覽器裡的畫面。要停止系統，請關閉另一個啟動視窗。');
    openBrowser();
  } else console.error(databaseError(error));
  await storage?.close().catch(() => {});
  process.exitCode = 1;
});
