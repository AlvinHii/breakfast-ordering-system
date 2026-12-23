'use strict';
const path = require('node:path');
const fs = require('node:fs');
const filename = path.join(__dirname, '.env');
if (fs.existsSync(filename)) process.loadEnvFile(filename);
// 設定問題：訊息由程式自己寫，不含密碼或連線網址，可以直接顯示給架設的人看。
class SetupError extends Error {}
// STORAGE 由 npm run setup 寫入；沒有設定但已有 DATABASE_URL 時（例如 Render）沿用 PostgreSQL。
function storageKind() {
  let kind = process.env.STORAGE || (process.env.DATABASE_URL ? 'postgres' : '');
  if (kind === 'json') kind = 'sqlite';   // 舊的 JSON 版設定；第一次啟動會把 data.json 搬進 shop.db
  if (!kind) throw new SetupError('還沒完成設定，請先點兩下「安裝.bat」，或執行 npm run setup');
  if (!['sqlite', 'postgres'].includes(kind)) throw new SetupError('STORAGE 只能是 sqlite 或 postgres，請重新執行 npm run setup');
  // 雲端主機重新部署時本機檔案會消失，所以正式環境只用資料庫。
  if (kind === 'sqlite' && process.env.NODE_ENV === 'production') throw new SetupError('正式環境請使用資料庫版（STORAGE=postgres），本機的資料檔會在重新部署時消失');
  return kind;
}
// 簡單版的資料檔
function shopFile() { return path.resolve(process.env.DATA_FILE || path.join(__dirname, 'shop.db')); }
function databaseConfig() {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) throw new SetupError('資料庫版需要 DATABASE_URL，請執行 npm run setup 選 2');
  return { connectionString, schema: process.env.DB_SCHEMA || 'breakfast_shop' };
}
// 資料庫是不是就在這台電腦上。網址後面的 host 參數會蓋過前面的主機名稱，所以有寫就不算。
function isLocalDatabase(connectionString) {
  if (!URL.canParse(connectionString)) return false;
  const url = new URL(connectionString);
  return ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname) && !url.searchParams.has('host');
}
// 不輸出原始錯誤內容：連線網址及 PostgreSQL DETAIL 可能含私人資料。
function databaseError(error) {
  if (error instanceof SetupError) return error.message;
  const hints = {
    '28P01': '資料庫帳號或密碼不正確，請重新複製 Neon 連線字串。',
    '3D000': '指定的資料庫不存在。',
    '42501': '資料庫帳號沒有建立資料表或讀寫的權限。',
    ENOTFOUND: '無法解析資料庫網址，請檢查連線設定與網路。',
    ECONNREFUSED: '資料庫拒絕連線，請確認服務與網址。',
    ECONNRESET: '資料庫連線中斷，請檢查網路後重試。',
    ENOSPC: '磁碟空間不足，這次的變更沒有存進去。',
    EPERM: '資料檔被其他程式占用或沒有寫入權限，這次的變更沒有存進去。',
    EBUSY: '資料檔被其他程式占用，這次的變更沒有存進去。',
    EADDRINUSE: '網站要用的連接埠被其他程式占用了，請先關掉那個程式再啟動。',
  };
  return hints[error.code] || `資料庫操作失敗（${/^[A-Z0-9_]+$/.test(error.code || '') ? error.code : '請檢查連線設定或資料格式'}）。`;
}
module.exports = { SetupError, storageKind, shopFile, databaseConfig, databaseError, isLocalDatabase };
