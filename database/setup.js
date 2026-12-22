'use strict';
// 架設時選擇資料儲存方式，結果寫進 .env；其他設定保留。用法：npm run setup
const fs = require('node:fs');
const path = require('node:path');
const readline = require('node:readline');

const file = path.resolve(process.argv[2] || path.join(__dirname, '..', '.env'));
const lines = readline.createInterface({ input: process.stdin })[Symbol.asyncIterator]();
async function ask(question) {
  process.stdout.write(question);
  const { value, done } = await lines.next();
  return done ? '' : value.trim();
}
const stop = message => { throw new Error(message); };

function update(text, values) {
  for (const [key, value] of Object.entries(values)) {
    const line = `${key}=${value}`;
    const pattern = new RegExp(`^${key}=.*$`, 'm');
    text = pattern.test(text) ? text.replace(pattern, () => line) : text + (text && !text.endsWith('\n') ? '\n' : '') + line + '\n';
  }
  return text;
}

async function main() {
  const current = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '';
  console.log('北寧路早餐店系統｜架設設定\n');
  console.log('資料要存在哪裡？');
  console.log('  1  簡單版：存在這台電腦的檔案，不用準備資料庫。同一個 Wi-Fi 的手機、平板可以點餐。');
  console.log('  2  資料庫版：存在 PostgreSQL（例如 Neon）。要公開上線、讓客人在外面也能點餐時選這個。\n');
  const choice = await ask('請輸入 1 或 2：');
  const values = {};
  if (choice === '1') values.STORAGE = 'json';
  else if (choice === '2') {
    const url = await ask('\n請貼上 PostgreSQL 連線網址（postgresql:// 開頭）：');
    if (!/^postgres(ql)?:\/\/\S+$/.test(url) || !URL.canParse(url)) stop('連線網址格式不正確，設定沒有更動。');
    values.STORAGE = 'postgres';
    values.DATABASE_URL = url;
  } else stop('只能輸入 1 或 2，設定沒有更動。');

  const password = await ask('\n設定老闆密碼（至少 12 個字，不含空白；直接按 Enter 就不更動）：');
  if (password) {
    if (password.length < 12 || /[\s"'`#\\]/.test(password)) stop('密碼至少 12 個字，且不能有空白、引號、# 或反斜線。設定沒有更動。');
    values.BOSS_PASSWORD = password;
  }
  fs.writeFileSync(file, update(current, values));

  console.log(`\n設定完成：${choice === '1' ? '簡單版（JSON 檔）' : '資料庫版（PostgreSQL）'}。輸入 npm start 啟動。`);
  if (password) console.log('老闆密碼只在第一次啟動、建立老闆帳號時套用；已經有資料時不會改掉舊密碼。');
  else if (!/^BOSS_PASSWORD=./m.test(current)) console.log('提醒：還沒設定老闆密碼，會使用公開的示範密碼。正式使用前請重新執行 npm run setup 設定。');
  if (choice === '2' && fs.existsSync(path.join(__dirname, '..', 'data.json'))) console.log('找到簡單版的 data.json：如果資料庫是空的，第一次啟動會自動搬進去，原檔保留。');
}
main().then(() => process.exit(0), error => { console.error(`\n${error.message}`); process.exitCode = 1; process.stdin.destroy(); });
