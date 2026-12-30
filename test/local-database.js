'use strict';
// 測試會建立和刪除資料，所以只准連這台電腦上的 PostgreSQL，避免 .env 裡的正式資料庫被拿來測試。
const { databaseConfig, isLocalDatabase } = require('../config');
function localDatabase() {
  const config = databaseConfig();
  if (!isLocalDatabase(config.connectionString)) throw new Error('測試只能連這台電腦上的 PostgreSQL。請把 DATABASE_URL 改成 localhost 的測試資料庫再執行。');
  return config;
}
module.exports = { localDatabase };
