'use strict';
// 在 Node.js 裡執行 public/ 的網頁程式，連到測試伺服器，檢查畫面產生的內容，不需要瀏覽器。
// 只模擬用得到的功能；版面和實際點按仍要用瀏覽器檢查（docs/TD.md 第 5 節）。
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const folder = path.join(__dirname, '..', 'public');

// background：在背景打開（例如用 Ctrl＋點連結），還沒切過去看
async function openPage(route, { url, cookie, now, background = false }) {
  const html = await (await fetch(url + route)).text();
  const markup = html.replace(/<script\b[\s\S]*?<\/script>/g, '');   // 程式裡的樣板文字不是畫面上的標籤
  const elements = new Map();
  let loading = 0;

  // 依照 id 從頁面或程式產生的內容找出標籤，讀出 value、disabled 這些屬性
  function build(id) {
    for (const source of [...[...elements.values()].map(e => e.innerHTML), markup]) {
      const tag = new RegExp(`<(\\w+)([^>]*\\sid="${id}"[^>]*)>`).exec(source);
      if (!tag) continue;
      const attribute = name => new RegExp(`\\s${name}(?:="([^"]*)")?(?=[\\s/]|$)`).exec(tag[2]);
      const inside = tag[1] === 'select' ? source.slice(tag.index, source.indexOf('</select>', tag.index)) : '';
      const picked = /<option value="([^"]*)"[^>]*\sselected/.exec(inside) || /<option value="([^"]*)"/.exec(inside);
      const built = element({ value: picked?.[1] ?? attribute('value')?.[1] ?? '', max: attribute('max')?.[1] ?? '', disabled: !!attribute('disabled'), classes: attribute('class')?.[1] ?? '' });
      if (tag[1] === 'form') {   // 表單的欄位用 form.欄位名稱 取得
        for (const [, name] of source.slice(tag.index, source.indexOf('</form>', tag.index)).matchAll(/\sname="(\w+)"/g)) built[name] = element();
      }
      return built;
    }
    return null;
  }
  function element({ classes = '', ...values } = {}) {
    const names = new Set(classes.split(/\s+/).filter(Boolean));
    let content = '';
    const nothing = () => {};
    return {
      value: '', textContent: '', checked: false, disabled: false, open: false, dataset: {}, style: {}, ...values,
      get innerHTML() { return content; },
      set innerHTML(text) {
        content = String(text);
        for (const [, id] of content.matchAll(/\sid="([^"]+)"/g)) elements.delete(id);   // 重畫後是新的元素
      },
      classList: {
        add: name => names.add(name), remove: name => names.delete(name), contains: name => names.has(name),
        toggle: (name, on = !names.has(name)) => { if (on) names.add(name); else names.delete(name); },
      },
      showModal() { this.open = true; }, close() { this.open = false; },
      querySelector: () => element(), querySelectorAll: () => [], getBoundingClientRect: () => ({ height: 100 }),
      addEventListener: nothing, appendChild: nothing, removeChild: nothing, setAttribute: nothing, focus: nothing, scrollIntoView: nothing, remove: nothing, reset: nothing,
    };
  }
  const find = selector => {
    const id = /^#([\w-]+)$/.exec(selector)?.[1];
    if (!id) return null;
    if (!elements.has(id)) { const built = build(id); if (built) elements.set(id, built); }
    return elements.get(id) || null;
  };
  const messages = [];

  // 假的即時通知連線，由測試決定發生什麼事：accept 接上、refuse 被伺服器拒絕（瀏覽器不會再連）、
  // drop 中途斷線（瀏覽器會用同一條自己重連）、receive 收到通知
  const streams = [];
  class EventSource extends EventTarget {
    static CONNECTING = 0;
    static OPEN = 1;
    static CLOSED = 2;
    readyState = EventSource.CONNECTING;
    constructor() { super(); streams.push(this); }
    close() { this.readyState = EventSource.CLOSED; }
    async happen(event, readyState = this.readyState) {
      if (this.readyState === EventSource.CLOSED) throw new Error('這條連線已經關閉，瀏覽器不會再送出事件');
      this.readyState = readyState;
      this.dispatchEvent(event);
      await settle();
    }
    accept() { return this.happen(new Event('open'), EventSource.OPEN); }
    refuse() { return this.happen(new Event('error'), EventSource.CLOSED); }
    drop() { return this.happen(new Event('error'), EventSource.CONNECTING); }
    receive(name, data) { return this.happen(new MessageEvent(name, { data: JSON.stringify(data) })); }
  }
  // 網頁的計時器不會自己跑，由測試用 wait(秒數) 讓時間往前走
  const timers = new Map();
  let clock = 0, lastTimer = 0;
  async function wait(seconds) {
    const until = clock + seconds * 1000;
    for (;;) {
      const [id, next] = [...timers].filter(([, timer]) => timer.at <= until).sort(([, a], [, b]) => a.at - b.at)[0] ?? [];
      if (!next) break;
      timers.delete(id);
      clock = next.at;
      next.action();
      await settle();
    }
    clock = until;
  }
  // 視窗與分頁的事件，順序照 Edge 實際的情況：
  // hide 切到別的分頁、show 切回來：只有 visibilitychange
  // leave 離開頁面：先 pagehide，再 visibilitychange；back 按上一頁回來：先 visibilitychange，再 pageshow
  // 瀏覽器保留原本的頁面時 persisted 是 true；第一次載入完成也會有 pageshow，那時是 false，可能等連線關閉才發生
  const view = new EventTarget(), tab = new EventTarget();
  let hidden = background;
  const look = value => { if (hidden !== value) { hidden = value; tab.dispatchEvent(new Event('visibilitychange')); } };
  const turn = (name, persisted) => view.dispatchEvent(Object.assign(new Event(name), { persisted }));
  const hide = async () => { look(true); await settle(); }, show = async () => { look(false); await settle(); };
  const leave = async () => { turn('pagehide', true); look(true); await settle(); };
  const back = async (persisted = true) => { if (persisted) look(false); turn('pageshow', persisted); await settle(); };

  const context = vm.createContext({
    console, crypto, URL, Blob, Intl, structuredClone,
    document: {
      querySelector: find, querySelectorAll: () => [], getElementById: id => find('#' + id), createElement: () => element(), body: element(), head: element(),
      get hidden() { return hidden; }, addEventListener: tab.addEventListener.bind(tab), removeEventListener: tab.removeEventListener.bind(tab),
    },
    async fetch(address, options = {}) {
      loading++;
      try { return await fetch(url + address, { ...options, headers: { ...options.headers, ...(cookie ? { Cookie: cookie } : {}) } }); }
      finally { setImmediate(() => { loading--; }); }
    },
    EventSource,
    IntersectionObserver: class { observe() {} },
    location: { reload() {} }, addEventListener: view.addEventListener.bind(view), removeEventListener: view.removeEventListener.bind(view), matchMedia: () => ({ matches: false }), CSS: { escape: text => text },
    setInterval() {}, setTimeout(action, ms = 0) { timers.set(++lastTimer, { action, at: clock + ms }); return lastTimer; }, clearTimeout(id) { timers.delete(id); },
    confirm: message => { messages.push(message); return true; }, prompt: (_, text) => text, print() {},
  });
  context.window = context;
  if (now) vm.runInContext(`Date = class extends Date { constructor(...a) { super(...(a.length ? a : [${JSON.stringify(now)}])); } static now() { return new Date().getTime(); } };`, context);
  const settle = async () => {
    for (let quiet = 0; quiet < 3; quiet = loading ? 0 : quiet + 1) await new Promise(resolve => setTimeout(resolve, 5));
  };
  const run = async code => { const value = await vm.runInContext(code, context); await settle(); return value; };

  vm.runInContext(fs.readFileSync(path.join(folder, 'common.js'), 'utf8'), context, { filename: 'common.js' });
  // 收集提示訊息，測試可以檢查顧客看到什麼
  vm.runInContext('toast = (text) => { toasts.push(text); }', Object.assign(context, { toasts: messages }));
  for (const [, code] of html.matchAll(/<script>([\s\S]*?)<\/script>/g)) await run(code);
  return { run, find, messages, streams, wait, hide, show, leave, back, html: selector => find(selector).innerHTML };
}
module.exports = { openPage };
