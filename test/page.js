'use strict';
// 在 Node.js 裡執行 public/ 的網頁程式，連到測試伺服器，檢查畫面產生的內容，不需要瀏覽器。
// 只模擬用得到的功能；版面和實際點按仍要用瀏覽器檢查（docs/TD.md 第 5 節）。
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const folder = path.join(__dirname, '..', 'public');

async function openPage(route, { url, cookie, now }) {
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
  const context = vm.createContext({
    console, crypto, URL, Blob, Intl, structuredClone,
    document: { querySelector: find, querySelectorAll: () => [], getElementById: id => find('#' + id), createElement: () => element(), addEventListener() {}, body: element(), head: element() },
    async fetch(address, options = {}) {
      loading++;
      try { return await fetch(url + address, { ...options, headers: { ...options.headers, ...(cookie ? { Cookie: cookie } : {}) } }); }
      finally { setImmediate(() => { loading--; }); }
    },
    EventSource: class { addEventListener() {} close() {} },
    IntersectionObserver: class { observe() {} },
    location: { reload() {} }, addEventListener() {}, matchMedia: () => ({ matches: false }), CSS: { escape: text => text },
    setInterval() {}, setTimeout() {}, confirm: message => { messages.push(message); return true; }, prompt: (_, text) => text, print() {},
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
  return { run, find, messages, html: selector => find(selector).innerHTML };
}
module.exports = { openPage };
