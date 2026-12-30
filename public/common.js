// 共用工具：顧客頁與老闆後台都會載入
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const money = (n) => `$${n}`;

async function api(path, { method = 'GET', body } = {}) {
  const opt = { method, headers: {} };
  if (body !== undefined) { opt.headers['Content-Type'] = 'application/json'; opt.body = JSON.stringify(body); }
  let r;
  try { r = await fetch(path, opt); }
  catch { throw Object.assign(new Error('連線中斷，請確認網路後再試一次'), { unsure: true }); }
  let data = null;
  try { data = await r.json(); } catch (_) { /* 無內容 */ }
  if (!r.ok) throw Object.assign(new Error((data && data.error) || `發生錯誤（${r.status}）`), { unsure: r.status >= 500 && !(data && data.error) });
  return data;
}

// 重複送單防護：同樣內容再送一次時用同一個編號，伺服器就認得是同一張；內容改了或已經成立才換新的編號。
let sending = null;
function requestKeyFor(content) {
  const text = JSON.stringify(content);
  if (!sending || sending.text !== text) sending = { text, key: Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('') };
  return sending.key;
}
function orderSent() { sending = null; }
const UNSURE = '連線中斷，還不確定訂單有沒有送出。請直接再按一次，不會重複下單。';

function toast(msg, type = '') {
  let box = $('#toasts');
  if (!box) { box = document.createElement('div'); box.id = 'toasts'; document.body.appendChild(box); }
  const el = document.createElement('div');
  el.className = `toast ${type}`;
  el.textContent = msg;
  box.appendChild(el);
  setTimeout(() => el.classList.add('out'), 4200);
  setTimeout(() => el.remove(), 4700);
}

// 提示音：瀏覽器規定要使用者先點一下頁面才能播放
let audioCtx = null;
document.addEventListener('click', () => {
  if (!audioCtx) { try { audioCtx = new (window.AudioContext || window.webkitAudioContext)(); } catch (_) { /* 不支援 */ } }
  if (audioCtx) audioCtx.resume();
});
function beep(times = 2) {
  if (!audioCtx) return;
  for (let i = 0; i < times; i++) {
    const o = audioCtx.createOscillator(), g = audioCtx.createGain();
    o.connect(g); g.connect(audioCtx.destination);
    o.frequency.value = 880; g.gain.value = 0.15;
    const t = audioCtx.currentTime + i * 0.35;
    o.start(t); o.stop(t + 0.22);
  }
}
function askNotifyPermission() {
  if ('Notification' in window && Notification.permission === 'default') Notification.requestPermission();
}
function notify(title, body, type = 'ok') {
  toast(`${title}${body ? '｜' + body : ''}`, type);
  beep();
  if ('Notification' in window && Notification.permission === 'granted' && document.hidden) {
    try { new Notification(title, { body }); } catch (_) { /* 部分瀏覽器不支援 */ }
  }
}

const STATUS_CLASS = { 待接單: 'st-pending', 已接單: 'st-accepted', 製作完成: 'st-ready', 已取餐: 'st-done', 已拒絕: 'st-bad', 已取消: 'st-bad', 未取餐: 'st-bad' };
const statusText = (o) => (o.noShowAt ? '未取餐' : o.status);   // 未取餐是已取消的一種，另外記了時間
const statusTag = (o) => { const s = statusText(o); return `<span class="status ${STATUS_CLASS[s] || ''}">${esc(s === '已接單' ? '已接單・製作中' : s)}</span>`; };
const starText = (avg) => { const n = Math.round(avg); return '★'.repeat(n) + '☆'.repeat(5 - n); };
const timeOf = (iso) => new Date(iso).toLocaleTimeString('zh-TW', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'Asia/Taipei' });
const lineText = (l) => `${esc(l.name)}${l.note ? `（${esc(l.note)}）` : ''} x&nbsp;${l.qty}`;
const thumb = (photo, name, cls = 'ph') => photo
  ? `<img class="${cls}" src="${esc(photo)}" alt="${esc(name)}" loading="lazy">`
  : `<div class="${cls} ph-empty">無照片</div>`;

// 客製選項：算加價與顯示文字（和伺服器的 resolveChoices 一致，伺服器會再檢查一次）
const GROUP_HINT = { one: '必選一項', maybe: '可不選，最多一項', many: '可複選' };
function calcChoices(groups, picked = {}) {
  let extra = 0; const parts = [];
  for (const g of groups || []) {
    const chosen = g.choices.filter((c) => (picked[g.name] || []).includes(c.label));
    if (!chosen.length) continue;
    extra += chosen.reduce((s, c) => s + c.price, 0);
    parts.push(chosen.map((c) => c.label + (c.price ? `+${c.price}` : '')).join('、'));
  }
  return { extra, note: parts.join('、') };
}

// 出單機的熱感紙：寬 80mm，長度依內容決定，印完不會多出一大段空白
function rollPaper(el) {
  let style = $('#rollPaper');
  if (!style) { style = document.createElement('style'); style.id = 'rollPaper'; document.head.appendChild(style); }
  const mm = Math.max(90, Math.ceil(el.getBoundingClientRect().height * 25.4 / 96) + 2);
  style.textContent = `@page { size: 80mm ${mm}mm; margin: 0; }`;
}

// 即時推播連線（Server-Sent Events）。中途斷線時瀏覽器會自己重連；被伺服器拒絕（429 或 503）時
// 瀏覽器不會再試，由這裡過幾秒再連。沒連上的時候通知不會補送，所以接上後用 reload 重新讀取資料。
// pauseInBackground 是分頁切到背景時關閉、切回來再接上，只能用在沒有提醒和提示音的頁面
function connectEvents(handlers, reload, { pauseInBackground = false } = {}) {
  let es, timer, tries = 0, missed = false;
  function connect() {
    const source = es = new EventSource('/api/events');
    let ready;   // 重新讀取完才處理新的通知，才不會被較早讀到的資料蓋掉
    for (const [ev, fn] of Object.entries(handlers)) source.addEventListener(ev, async (e) => { await ready; fn(JSON.parse(e.data)); });
    source.addEventListener('open', () => {
      if (!missed) return;
      missed = false;
      ready = reload().then(() => { tries = 0; }, () => {
        if (source.readyState !== EventSource.CLOSED) { source.close(); retry(); }   // 讀不到資料也當作沒接上
      });
    });
    source.addEventListener('error', () => {
      missed = true;
      if (source.readyState === EventSource.CLOSED) retry();
    });
  }
  // 第一次等 3～6 秒，之後每次加倍，最多 30～60 秒；時間有一點隨機，大家才不會同時重連
  function retry() {
    missed = true;
    timer = setTimeout(connect, Math.min(30, 3 * 2 ** tries++) * 1000 * (1 + Math.random()));
  }
  // 離開頁面時關閉：瀏覽器會保留上一頁，沒關的連線會用滿每個網站 6 條的上限（HTTP/1.1），下一頁就要等很久。
  // 按上一頁回來時頁面內容都還在，重新連線就好；persisted 是 false 表示頁面剛打開，已經連過了
  const stop = () => { clearTimeout(timer); es?.close(); };
  const leave = () => { missed = true; stop(); };
  const resume = () => {
    if (pauseInBackground && document.hidden) missed = true;   // 在背景打開的分頁，切過去看時才連
    else if (!es || es.readyState === EventSource.CLOSED) connect();   // 按上一頁回來時 back 和 switched 都會執行，只能連一次
  };
  const back = (e) => { if (e.persisted) resume(); };
  const switched = () => { if (document.hidden) leave(); else resume(); };
  addEventListener('pagehide', leave);
  addEventListener('pageshow', back);
  if (pauseInBackground) document.addEventListener('visibilitychange', switched);
  resume();
  return { close() { stop(); removeEventListener('pagehide', leave); removeEventListener('pageshow', back); document.removeEventListener('visibilitychange', switched); } };
}
