'use strict';
// 簡單版：帳號、菜單、訂單和照片都存在一個 SQLite 檔。SQLite 內建在 Node.js，不用另外安裝或設定資料庫。
// 方法名稱和 storage.js 的 PostgreSQL 版相同，server.js 不必分辨用的是哪一種。
const fs = require('node:fs');
const path = require('node:path');
const { SetupError } = require('./config');
const { Queries, tables, records, DELETABLE, RECENT } = require('./storage');

const VERSION = 2;
// 從第 1 版開始，每一版升到下一版要改的欄位；新檔案直接用 schema-sqlite.sql 建立
const UPGRADES = ["ALTER TABLE orders ADD COLUMN no_show_at TEXT CHECK (no_show_at IS NULL OR status = '已取消'); ALTER TABLE users ADD COLUMN no_show_cleared_at TEXT;"];
const BOOLEAN = new Set(['available', 'rated']);
const DEFAULTS = { remark: '', rejectReason: '', rated: false, photo: '', desc: '', comment: '', source: 'online' };   // 舊資料可能沒有的欄位
const toColumn = (row, key, type) => {
  const value = row[key] ?? DEFAULTS[key] ?? null;
  if (type === 'json') return JSON.stringify(value);
  return typeof value === 'boolean' ? Number(value) : value;
};

class SqliteStorage extends Queries {
  constructor({ file }) {
    super();
    this.kind = 'sqlite';
    this.lines = 'json_each(items) AS line';
    this.label = `簡單版，資料存在 ${path.basename(file)}`;
    this.file = file;
  }
  // upgrade: false 用在只讀出內容、不更動舊檔的時候
  async initialize({ upgrade = true } = {}) {
    const { DatabaseSync } = require('node:sqlite');
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    try {
      this.db = new DatabaseSync(this.file, { timeout: 5000 });
      if (this.db.prepare('PRAGMA quick_check(1)').get().quick_check !== 'ok') throw Object.assign(new Error(), { errcode: 11 });
      const version = this.db.prepare('PRAGMA user_version').get().user_version;
      if (version > VERSION) throw new SetupError(`資料檔 ${path.basename(this.file)} 是較新版本的系統建立的，請更新程式後再啟動。`);
      this.db.exec('PRAGMA synchronous = FULL');
      const changes = version ? UPGRADES.slice(version - 1).join('\n') : fs.readFileSync(path.join(__dirname, 'database', 'schema-sqlite.sql'), 'utf8');
      if (version < VERSION && (upgrade || !version)) this.db.exec(`BEGIN IMMEDIATE;\n${changes}\nPRAGMA user_version = ${VERSION};\nCOMMIT;`);
    } catch (error) {
      if (this.db?.isOpen) this.db.close();
      // 11：內容損壞，26：不是 SQLite 檔
      if ([11, 26].includes(error.errcode)) throw new SetupError(`資料檔 ${path.basename(this.file)} 的內容已損壞，系統沒有更動它。請用備份檔還原後再啟動。`);
      throw error;
    }
  }
  // 請求全部成功才提交；中途失敗就全部取消，檔案維持原樣。
  async transaction(action) {
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const result = await action(this.db);
      this.db.exec('COMMIT');
      return result;
    } catch (error) {
      if (this.db.isTransaction) this.db.exec('ROLLBACK');
      throw error;
    }
  }
  // SQL 用 $1、$2 依序對應 values，和 PostgreSQL 版的寫法相同。
  async rows(_client, sql, values = []) {
    return this.db.prepare(sql).all(Object.fromEntries(values.map((value, i) => [`$${i + 1}`, value])));
  }
  toRecord(table, row) {
    return Object.fromEntries(tables[table].flatMap(([column, key, type]) => {
      const value = row[column];
      if (type === 'optional' && (value ?? null) === null) return [];   // 還沒升級的舊檔沒有新欄位
      return [[key, type === 'json' ? JSON.parse(value) : BOOLEAN.has(key) ? Boolean(value) : value]];
    }));
  }
  // recent 的用法和 PostgreSQL 版相同，沒有給就讀全部。
  async load(client, recent) {
    const meta = Object.fromEntries(this.db.prepare('SELECT key, value FROM system_state').all().map(row => [row.key, JSON.parse(row.value)]));
    if (!meta.initialized) return null;
    const s = this.db.prepare('SELECT * FROM settings').get();
    const [last] = await this.rows(client, 'SELECT (SELECT max(id) FROM orders) AS orders, (SELECT max(id) FROM ratings) AS ratings');
    const seq = { ...meta.seq, order: Math.max(meta.seq.order || 0, last.orders), rating: Math.max(meta.seq.rating || 0, last.ratings) };   // 新編號不可以和沒讀進來的重複
    const state = { seq, settings: { open: s.open_time, close: s.close_time, accepting: Boolean(s.accepting), pointRate: s.point_rate, slotCapacity: s.slot_capacity } };
    for (const table of Object.keys(tables)) {
      const rows = await this.rows(client, `SELECT * FROM ${table} ${recent && RECENT[table] || ''} ORDER BY id`, recent && table === 'orders' ? [recent.today, recent.since] : []);
      const list = rows.map(row => this.toRecord(table, row));
      state[table] = table === 'sessions' ? Object.fromEntries(list.map(({ id, ...value }) => [id, value])) : list;
    }
    return state;
  }
  async save(_client, state, previous = null) {
    // 只寫入變動的資料列。
    for (const table of DELETABLE) {
      const ids = new Set(records(state, table).map(row => row.id));
      for (const row of records(previous, table)) if (!ids.has(row.id)) this.db.prepare(`DELETE FROM ${table} WHERE id = ?`).run(row.id);
    }
    for (const [table, fields] of Object.entries(tables)) {
      const old = new Map(records(previous, table).map(row => [row.id, JSON.stringify(row)]));
      const columns = fields.map(([column]) => column);
      const write = this.db.prepare(`INSERT INTO ${table} (${columns.join(', ')}) VALUES (${columns.map(() => '?').join(', ')})
        ON CONFLICT (id) DO UPDATE SET ${columns.slice(1).map(column => `${column} = excluded.${column}`).join(', ')}`);
      for (const row of records(state, table)) {
        if (old.get(row.id) !== JSON.stringify(row)) write.run(...fields.map(([, key, type]) => toColumn(row, key, type)));
      }
    }
    const s = state.settings;
    if (!previous || JSON.stringify(previous.settings) !== JSON.stringify(s)) {
      this.db.prepare('INSERT OR REPLACE INTO settings(id, open_time, close_time, accepting, point_rate, slot_capacity) VALUES (1, ?, ?, ?, ?, ?)')
        .run(s.open, s.close, Number(s.accepting), s.pointRate, s.slotCapacity ?? 0);
    }
    const meta = this.db.prepare('INSERT OR REPLACE INTO system_state(key, value) VALUES (?, ?)');
    if (!previous) meta.run('initialized', 'true');
    if (JSON.stringify(previous?.seq) !== JSON.stringify(state.seq)) meta.run('seq', JSON.stringify(state.seq));
  }
  async putPhoto(_client, name, contentType, data) {
    this.db.prepare('INSERT INTO photos(name, content_type, data) VALUES (?, ?, ?) ON CONFLICT(name) DO NOTHING').run(name, contentType, data);
  }
  async getPhoto(name) {
    return this.db.prepare('SELECT content_type, data FROM photos WHERE name = ?').get(name) || null;
  }
  photos() { return this.db.prepare('SELECT name, content_type, data FROM photos').all(); }
  async ping() { this.db.prepare('SELECT 1').get(); }
  async close() { if (this.db?.isOpen) this.db.close(); }
}
module.exports = { SqliteStorage };
