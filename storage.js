'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { SetupError, isLocalDatabase } = require('./config');
const VERSION = 6;   // database/schema.sql 的版本

// SQL 識別字只取自固定定義；使用者輸入一律使用 $1 等參數。
const tables = {
  users: [
    ['id', 'id'], ['username', 'username'], ['name', 'name'], ['role', 'role'],
    ['points', 'points'], ['provider', 'provider'], ['provider_id', 'providerId', 'optional'],
    ['salt', 'salt', 'optional'], ['password_hash', 'hash', 'optional'], ['created_at', 'createdAt'],
    ['no_show_cleared_at', 'noShowClearedAt', 'optional'],
  ],
  menu: [
    ['id', 'id'], ['name', 'name'], ['price', 'price'], ['category', 'category'],
    ['description', 'desc'], ['photo', 'photo'], ['available', 'available'], ['option_groups', 'groups', 'json'],
    ['sold_out_date', 'soldOutDate', 'optional'],
  ],
  combos: [
    ['id', 'id'], ['name', 'name'], ['price', 'price'], ['description', 'desc'],
    ['photo', 'photo'], ['available', 'available'], ['items', 'items', 'json'],
  ],
  orders: [
    ['id', 'id'], ['user_id', 'userId'], ['customer_name', 'customerName'], ['items', 'items', 'json'],
    ['subtotal', 'subtotal'], ['points_used', 'pointsUsed'], ['total', 'total'], ['points_earned', 'pointsEarned'],
    ['pickup_time', 'pickupTime'], ['order_date', 'date'], ['status', 'status'], ['number', 'number'],
    ['reject_reason', 'rejectReason'], ['cancel_reason', 'cancelReason', 'optional'], ['rated', 'rated'],
    ['created_at', 'createdAt'], ['history', 'history', 'json'], ['remark', 'remark'],
    ['requested_time', 'requestedTime', 'optional'], ['source', 'source'], ['dining', 'dining', 'optional'],
    ['pay_method', 'payMethod', 'optional'], ['cash_received', 'cashReceived', 'optional'],
    ['request_key', 'requestKey', 'optional'], ['no_show_at', 'noShowAt', 'optional'],
  ],
  ratings: [
    ['id', 'id'], ['order_id', 'orderId'], ['user_id', 'userId'], ['ref', 'ref'],
    ['stars', 'stars'], ['comment', 'comment'], ['created_at', 'createdAt'],
  ],
  sessions: [['id', 'id'], ['user_id', 'userId'], ['expires_at', 'exp']],
};
function records(state, table) {
  if (!state) return [];
  return table === 'sessions' ? Object.entries(state.sessions).map(([id, value]) => ({ id, ...value })) : state[table];
}
// 只有這些表的資料可以刪除，先刪引用別人的。訂單、評價和帳號沒有刪除功能；訂單平常只讀一部分，沒讀到不代表已刪除。
const DELETABLE = ['sessions', 'combos', 'menu'];
// load() 有給範圍時只讀這些：訂單是今天以後的、還沒結束的，以及 since 之後標記的未取餐；評價不讀。
// 還沒結束的寫法要和 database/schema.sql 的 orders_open 相同，資料庫才會用那個索引。
const RECENT = { orders: "WHERE order_date >= $1 OR status IN ('待接單', '已接單', '製作完成') OR no_show_at > $2", ratings: 'WHERE FALSE' };

// 兩種資料庫共用的查詢：平常沒有讀進來的訂單和評價，用到時才查；數量和金額由資料庫加總，不必把每一筆都搬出來。
// 兩邊只差 rows()、toRecord() 和 lines：lines 把一張訂單的餐點展開成一項一列，value 是內容，key 是第幾項。
class Queries {
  async find(client, table, condition, values) {
    return (await this.rows(client, `SELECT * FROM ${table} WHERE ${condition}`, values)).map(row => this.toRecord(table, row));
  }
  async orderById(client, id) { return (await this.find(client, 'orders', 'id = $1', [id]))[0]; }
  async orderByKey(client, userId, requestKey) { return (await this.find(client, 'orders', 'user_id = $1 AND request_key = $2', [userId, requestKey]))[0]; }
  ordersOf(client, userId, limit) { return this.find(client, 'orders', 'user_id = $1 ORDER BY id DESC LIMIT $2', [userId, limit]); }
  ordersBetween(client, from, to, limit) { return this.find(client, 'orders', 'order_date BETWEEN $1 AND $2 ORDER BY order_date DESC, id DESC LIMIT $3', [from, to, limit]); }
  ratingsOf(client, ref, limit) { return this.find(client, 'ratings', 'ref = $1 ORDER BY id DESC LIMIT $2', [ref, limit]); }
  // 以下的加總都依第一次出現的先後排列，畫面上的順序才固定。
  // 每種餐點、每個星等各有幾則評價
  ratingTotals(client) {
    return this.rows(client, 'SELECT ref, stars, count(*) AS count FROM ratings GROUP BY ref, stars ORDER BY min(id)');
  }
  // 一段日期裡，每天、每種狀態和來源的訂單有幾張，共多少錢、用了多少點數；missed 是未取餐
  orderTotals(client, from, to) {
    return this.rows(client, `SELECT order_date AS date, status, source, no_show_at IS NOT NULL AS missed, count(*) AS orders, sum(total) AS revenue, sum(points_used) AS points
      FROM orders WHERE order_date BETWEEN $1 AND $2 GROUP BY order_date, status, source, missed ORDER BY min(id)`, [from, to]);
  }
  // 一段日期裡，每種餐點在各種訂單狀態下共幾份、多少錢。一張訂單最多 50 項，所以編號乘 100 加上第幾項就是先後
  itemTotals(client, from, to) {
    return this.rows(client, `SELECT (line.value ->> 'type') || ':' || (line.value ->> 'ref') AS ref, status, sum(CAST(line.value ->> 'qty' AS INTEGER)) AS qty,
        sum(CAST(line.value ->> 'price' AS INTEGER) * CAST(line.value ->> 'qty' AS INTEGER)) AS revenue
      FROM orders, ${this.lines} WHERE order_date BETWEEN $1 AND $2 GROUP BY ref, status ORDER BY min(orders.id * 100 + line.key)`, [from, to]);
  }
}

class Storage extends Queries {
  constructor({ connectionString, schema = 'breakfast_shop' }) {
    super();
    if (!/^[a-z][a-z0-9_]{0,62}$/.test(schema)) throw new SetupError('DB_SCHEMA 格式不正確');
    let url;
    try { url = new URL(connectionString); }
    catch { throw new SetupError('DATABASE_URL 格式不正確，請填入完整 PostgreSQL 網址'); }
    if (!['postgres:', 'postgresql:'].includes(url.protocol)) throw new SetupError('DATABASE_URL 必須是 PostgreSQL 網址');
    // 雲端連線維持 TLS 憑證驗證。
    if (!isLocalDatabase(connectionString)) url.searchParams.set('sslmode', 'verify-full');
    const { Pool } = require('pg');   // 簡單版用不到，選資料庫版才需要 npm ci 安裝
    this.kind = 'postgres';
    this.label = 'PostgreSQL';
    this.schema = schema;
    this.lines = 'jsonb_array_elements(items) WITH ORDINALITY AS line(value, key)';
    this.pool = new Pool({ connectionString: url.toString(), max: 3, connectionTimeoutMillis: 15000, idleTimeoutMillis: 30000 });
    this.pool.on('error', error => console.error('PostgreSQL 閒置連線中斷：', error.code || 'CONNECTION_ERROR'));
  }
  async transaction(action) {
    const client = await this.pool.connect();
    try {
      // 開始交易、只在這次交易有效的設定、取得鎖，一次送出，少等幾次和雲端資料庫的往返。schema 名稱建立時檢查過，可以直接寫進 SQL。
      // 加總時不另外開平行工作：訂單在幾萬筆以內，開工作的時間比加總還久。
      // 同一專案的資料更新及取號依序處理，避免重複取號、超額折抵。
      await client.query(`BEGIN; SET LOCAL lock_timeout = '15s'; SET LOCAL statement_timeout = '30s';
        SET LOCAL max_parallel_workers_per_gather = 0; SET LOCAL search_path = "${this.schema}";
        SELECT pg_advisory_xact_lock(hashtext('breakfast-shop:${this.schema}'))`);
      const result = await action(client);
      await client.query('COMMIT');
      return result;
    } catch (error) {
      await client.query('ROLLBACK').catch(() => {});
      throw error;
    } finally { client.release(); }
  }
  async initialize() {
    await this.transaction(async client => {
      await client.query(`CREATE SCHEMA IF NOT EXISTS "${this.schema}"`);
      await client.query(fs.readFileSync(path.join(__dirname, 'database', 'schema.sql'), 'utf8'));
      const { rows } = await client.query("SELECT value FROM system_state WHERE key = 'schema_version'");
      if (rows.length && !(rows[0].value >= 1 && rows[0].value <= VERSION)) throw new SetupError(`資料庫是第 ${rows[0].value} 版，這個程式只支援到第 ${VERSION} 版，所以沒有啟動。處理步驟見 docs/CI-CD.md 的「部署出問題時」。`);
      await client.query("INSERT INTO system_state(key, value) VALUES ('schema_version', $1::jsonb) ON CONFLICT(key) DO UPDATE SET value=EXCLUDED.value", [VERSION]);
    });
  }
  // 每一列先轉成 JSON 再取回，時間和數字的格式才會和 load() 相同。
  async rows(client, sql, values) {
    const { rows } = await client.query(`SELECT to_jsonb(data) AS row FROM (${sql}) data`, values);
    return rows.map(({ row }) => row);
  }
  toRecord(table, row) {
    return Object.fromEntries(tables[table].flatMap(([column, key, type]) => {
      let value = row[column];
      if (type === 'optional' && value === null) return [];
      if (value instanceof Date) value = value.toISOString();
      if (table === 'sessions' && column === 'expires_at') value = Number(value);
      return [[key, value]];
    }));
  }
  // recent 是 { today, since }，只有平常的請求會給。沒有給就讀全部，搬移資料和補菜單都要用全部。
  async load(client, recent) {
    // 一次往返讀取一致的交易快照，避免雲端連線逐表往返。
    const names = ['system_state', 'settings', ...Object.keys(tables)];
    const { rows: [snapshot] } = await client.query('SELECT ' + names.map(table =>
      `(SELECT COALESCE(jsonb_agg(row_data), '[]'::jsonb) FROM (SELECT * FROM ${table} ${recent && RECENT[table] || ''} ORDER BY ${table === 'system_state' ? 'key' : 'id'}) row_data) AS ${table}`
    ).join(', ') + ', (SELECT max(id) FROM orders) AS last_order, (SELECT max(id) FROM ratings) AS last_rating', recent && [recent.today, recent.since]);
    const meta = snapshot.system_state;
    const values = Object.fromEntries(meta.map(r => [r.key, r.value]));
    if (!values.initialized) return null;
    const settings = snapshot.settings;
    if (!settings.length) throw new Error('資料庫缺少營業設定');
    const s = settings[0];
    // 新編號要比資料庫裡最大的還大，否則存檔時會蓋掉沒讀進來的訂單。
    const seq = { ...values.seq, order: Math.max(values.seq.order || 0, snapshot.last_order), rating: Math.max(values.seq.rating || 0, snapshot.last_rating) };
    const state = { seq, settings: { open: s.open_time, close: s.close_time, accepting: s.accepting, pointRate: s.point_rate, slotCapacity: s.slot_capacity ?? 0 } };
    for (const table of Object.keys(tables)) {
      const list = snapshot[table].map(row => this.toRecord(table, row));
      state[table] = table === 'sessions' ? Object.fromEntries(list.map(({ id, ...value }) => [id, value])) : list;
    }
    return state;
  }
  async save(client, state, previous = null) {
    // 只寫入變動資料列；複雜選項與歷史餐點快照使用 JSONB。
    for (const table of DELETABLE) {
      const ids = new Set(records(state, table).map(row => row.id));
      for (const row of records(previous, table)) if (!ids.has(row.id)) await client.query(`DELETE FROM ${table} WHERE id = $1`, [row.id]);
    }
    for (const [table, fields] of Object.entries(tables)) {
      const old = new Map(records(previous, table).map(row => [row.id, row]));
      const columns = fields.map(([column]) => column);
      const query = `INSERT INTO ${table} (${columns.join(', ')}) VALUES (${columns.map((_, i) => `$${i + 1}`).join(', ')})
        ON CONFLICT (id) DO UPDATE SET ${columns.slice(1).map(column => `${column} = EXCLUDED.${column}`).join(', ')}`;
      for (const row of records(state, table)) {
        if (JSON.stringify(old.get(row.id)) === JSON.stringify(row)) continue;
        await client.query(query, fields.map(([, key, type]) => type === 'json' ? JSON.stringify(row[key]) : (row[key] ?? (key === 'remark' ? '' : null))));
      }
    }
    if (!previous || JSON.stringify(previous.settings) !== JSON.stringify(state.settings)) {
      const s = state.settings;
      await client.query(`INSERT INTO settings(id, open_time, close_time, accepting, point_rate, slot_capacity) VALUES (1,$1,$2,$3,$4,$5)
        ON CONFLICT(id) DO UPDATE SET open_time=$1, close_time=$2, accepting=$3, point_rate=$4, slot_capacity=$5`, [s.open, s.close, s.accepting, s.pointRate, s.slotCapacity ?? 0]);
    }
    await client.query(`INSERT INTO system_state(key, value) VALUES ('seq',$1::jsonb), ('initialized','true')
      ON CONFLICT(key) DO UPDATE SET value=EXCLUDED.value`, [JSON.stringify(state.seq)]);
  }
  async ping() { await this.pool.query('SELECT 1'); }
  async close() { await this.pool.end(); }
  async putPhoto(client, name, contentType, data) {
    await client.query('INSERT INTO photos(name, content_type, data) VALUES ($1,$2,$3) ON CONFLICT(name) DO NOTHING', [name, contentType, data]);
  }
  async getPhoto(name) {
    const { rows } = await this.pool.query(`SELECT content_type, data FROM "${this.schema}".photos WHERE name=$1`, [name]);
    return rows[0] || null;
  }
}
module.exports = { Storage, Queries, tables, records, DELETABLE, RECENT };
