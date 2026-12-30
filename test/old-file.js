'use strict';
// 把簡單版的資料檔改回第 1 版的欄位，用來測試舊檔升級。只用在測試自己建立的檔案。
const { DatabaseSync } = require('node:sqlite');
function downgrade(file) {
  const db = new DatabaseSync(file);
  try {
    db.exec('ALTER TABLE orders DROP COLUMN no_show_at; ALTER TABLE users DROP COLUMN no_show_cleared_at; PRAGMA user_version = 1;');
  } finally { db.close(); }
}
module.exports = { downgrade };
