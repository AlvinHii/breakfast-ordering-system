'use strict';
// 檢查所有 JavaScript 的語法，包含 HTML 頁面裡的 <script> 和 onclick 這類屬性。只編譯，不執行。
// 本機和 GitHub Actions 都用 npm run check。頁面程式在執行時才產生的按鈕（樣板字串裡的 onclick）不在檢查範圍。
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.resolve(process.argv[2] || path.join(__dirname, '..'));
const SKIP = new Set(['node_modules', '.git', '.claude', 'uploads', 'work']);
const MARKS = ['data-demo-hint', 'data-online-only'];   // server.js 送出頁面前，會依版本拿掉有這些標記的行
const errors = [];
let checked = 0;

function filesIn(folder) {
  return fs.readdirSync(folder, { withFileTypes: true }).flatMap((entry) => {
    if (SKIP.has(entry.name)) return [];
    const file = path.join(folder, entry.name);
    return entry.isDirectory() ? filesIn(file) : [file];
  });
}
function compile(action, note = '') {
  checked++;
  try { action(); return true; } catch (error) {
    // stack 的開頭是「檔案:行號、那一行程式、指出位置的 ^、錯誤說明」
    errors.push(error.stack.split(/\n\s+at /)[0] + note);
    return false;
  }
}
function checkPage(filename, html, note) {
  const lineOf = (index) => html.slice(0, index).split('\n').length - 1;
  let ok = true;
  const rest = html.replace(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi, (tag, attributes, code, index) => {
    const type = /\btype\s*=\s*["']?([^"'\s>]+)/i.exec(attributes)?.[1] ?? '';
    const options = { filename, lineOffset: lineOf(index + tag.indexOf('>') + 1) };
    if (/^module$/i.test(type)) ok = compile(() => { throw new SyntaxError(`${filename}：檢查工具還不支援 type="module"，請先補上`); }) && ok;
    else if (!/\bsrc\s*=/i.test(attributes) && (!type || /javascript/i.test(type))) ok = compile(() => new vm.Script(code, options), note) && ok;
    return tag.replace(/[^\n]/g, ' ');   // 換成空白，後面找屬性時行號不變
  });
  for (const m of rest.matchAll(/\son[a-z]+\s*=\s*(?:"([^"]*)"|'([^']*)')/gi)) {
    const code = (m[1] ?? m[2]).replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
    ok = compile(() => vm.compileFunction(code, ['event'], { filename, lineOffset: lineOf(m.index + 1) }), note) && ok;
  }
  return ok;
}

for (const file of filesIn(root)) {
  const filename = path.relative(root, file);
  if (/\.c?js$/.test(file)) {
    const code = fs.readFileSync(file, 'utf8');
    // 瀏覽器的程式和 Node.js 的模組規則不同，例如模組最外層可以寫 return
    if (filename.startsWith('public')) compile(() => new vm.Script(code, { filename }));
    else compile(() => vm.compileFunction(code, ['exports', 'require', 'module', '__filename', '__dirname'], { filename }));
  } else if (file.endsWith('.html')) {
    const html = fs.readFileSync(file, 'utf8');
    if (!checkPage(filename, html)) continue;
    for (const mark of MARKS) checkPage(filename, html.replace(new RegExp(`^.*${mark}.*$`, 'gm'), ''), `\n（拿掉 ${mark} 的行之後才會發生）`);
  }
}

if (errors.length) console.error(`${errors.join('\n\n')}\n\n語法檢查失敗：${errors.length} 處錯誤`);
else if (!checked) console.error(`語法檢查失敗：${root} 裡沒有找到程式`);
else console.log(`語法檢查通過，共 ${checked} 段程式`);
process.exitCode = errors.length || !checked ? 1 : 0;
