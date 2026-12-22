'use strict';
// 簡單版：帳號、菜單、訂單和照片都存在一個 SQLite 檔。SQLite 內建在 Node.js，不用另外安裝或設定資料庫。
// 方法名稱和 storage.js 的 PostgreSQL 版相同，server.js 不必分辨用的是哪一種。
const fs = require('node:fs');
const path = require('node:path');
const { SetupError } = require('./config');
const { tables, records } = require('./storage');

const VERSION = 1;
const BOOLEAN = new Set(['available', 'rated']);
const DEFAULTS = { remark: '', rejectReason: '', rated: false, photo: '', desc: '', comment: '', source: 'online' };   // 舊資料可能沒有的欄位
const toColumn = (row, key, type) => {
  const value = row[key] ?? DEFAULTS[key] ?? null;
  if (type === 'json') return JSON.stringify(value);
  return typeof value === 'boolean' ? Number(value) : value;
};

class SqliteStorage {
  constructor({ file }) {
    this.kind = 'sqlite';
    this.label = `簡單版，資料存在 ${path.basename(file)}`;
    this.file = file;
  }
  async initialize() {
    const { DatabaseSync } = require('node:sqlite');
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    try {
      this.db = new DatabaseSync(this.file, { timeout: 5000 });
      if (this.db.prepare('PRAGMA quick_check(1)').get().quick_check !== 'ok') throw Object.assign(new Error(), { errcode: 11 });
      const version = this.db.prepare('PRAGMA user_version').get().user_version;
      if (version > VERSION) throw new SetupError(`資料檔 ${path.basename(this.file)} 是較新版本的系統建立的，請更新程式後再啟動。`);
      this.db.exec('PRAGMA synchronous = FULL');
      if (version < VERSION) this.db.exec(`BEGIN IMMEDIATE;\n${fs.readFileSync(path.join(__dirname, 'database', 'schema-sqlite.sql'), 'utf8')}\nCOMMIT;`);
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
  async load() {
    const meta = Object.fromEntries(this.db.prepare('SELECT key, value FROM system_state').all().map(row => [row.key, JSON.parse(row.value)]));
    if (!meta.initialized) return null;
    const s = this.db.prepare('SELECT * FROM settings').get();
    const state = { seq: meta.seq, settings: { open: s.open_time, close: s.close_time, accepting: Boolean(s.accepting), pointRate: s.point_rate, slotCapacity: s.slot_capacity } };
    for (const [table, fields] of Object.entries(tables)) {
      const list = this.db.prepare(`SELECT * FROM ${table} ORDER BY id`).all().map(row => Object.fromEntries(fields.flatMap(([column, key, type]) => {
        const value = row[column];
        if (type === 'optional' && value === null) return [];
        return [[key, type === 'json' ? JSON.parse(value) : BOOLEAN.has(key) ? Boolean(value) : value]];
      })));
      state[table] = table === 'sessions' ? Object.fromEntries(list.map(({ id, ...value }) => [id, value])) : list;
    }
    return state;
  }
  async save(_client, state, previous = null) {
    // 只寫入變動的資料列；刪除時先刪引用別人的表。
    for (const table of ['ratings', 'sessions', 'orders', 'combos', 'menu', 'users']) {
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
