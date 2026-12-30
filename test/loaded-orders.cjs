'use strict';
// 由測試載入到伺服器：收到 { loaded: true } 就回報上一個請求讀了幾筆訂單和評價。
// 少讀了會有其他測試發現；多讀了結果還是對的，只會越來越慢，所以要另外數。
const { Storage } = require('../storage');
const { SqliteStorage } = require('../storage-sqlite');
let last = {};
for (const { prototype } of [Storage, SqliteStorage]) {
  const { load } = prototype;
  prototype.load = async function (...args) {
    const state = await load.apply(this, args);
    last = { orders: state?.orders.length, ratings: state?.ratings.length };
    return state;
  };
}
process.on('message', message => { if (message.loaded) process.send({ type: 'loaded', ...last }); });
