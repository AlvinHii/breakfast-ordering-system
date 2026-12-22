'use strict';
// 簡單版：資料存在一個 JSON 檔、照片存在 uploads/，不用準備資料庫。
// 方法名稱和 storage.js 的 PostgreSQL 版相同，server.js 不必分辨用的是哪一種。
const fs = require('node:fs/promises');
const path = require('node:path');
const { SetupError } = require('./config');

const PHOTO_TYPES = { '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif' };
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));

class JsonStorage {
  constructor({ file, uploadDir }) {
    this.kind = 'json';
    this.label = `簡單版，資料存在 ${path.basename(file)}`;
    this.file = file;
    this.uploadDir = uploadDir;
  }
  async initialize() {
    await fs.mkdir(path.dirname(this.file), { recursive: true });
    await fs.mkdir(this.uploadDir, { recursive: true });
  }
  // 請求全部成功才寫檔；中途失敗就丟掉變更，檔案維持原樣。server.js 會讓請求依序執行，不會同時寫。
  async transaction(action) {
    this.next = null;
    const result = await action(this);
    if (this.next !== null) await this.write(this.next);
    return result;
  }
  async load() {
    let text;
    try { text = await fs.readFile(this.file, 'utf8'); }
    catch (error) { if (error.code === 'ENOENT') return null; throw error; }
    try { return JSON.parse(text.replace(/^\uFEFF/, '')); }
    catch { throw new SetupError(`資料檔 ${path.basename(this.file)} 的內容已損壞，系統沒有更動它。請用備份檔還原後再啟動。`); }
  }
  async save(_client, state) { this.next = JSON.stringify(state, null, 2); }
  // 先寫暫存檔再改名，寫到一半斷電也不會弄壞原本的資料檔。
  async write(text) {
    const temporary = this.file + '.tmp';
    const handle = await fs.open(temporary, 'w');
    try { await handle.writeFile(text); await handle.sync(); }
    finally { await handle.close(); }
    for (let attempt = 1; ; attempt++) {
      try { return await fs.rename(temporary, this.file); }
      catch (error) {
        // Windows 的防毒或雲端同步可能短暫占用檔案，稍等再試。
        if (attempt >= 10 || !['EPERM', 'EBUSY', 'EACCES'].includes(error.code)) throw error;
        await wait(50);
      }
    }
  }
  async putPhoto(_client, name, _contentType, data) {
    try { await fs.writeFile(path.join(this.uploadDir, name), data, { flag: 'wx' }); }
    catch (error) { if (error.code !== 'EEXIST') throw error; }
  }
  async getPhoto(name) {
    try { return { content_type: PHOTO_TYPES[path.extname(name)], data: await fs.readFile(path.join(this.uploadDir, name)) }; }
    catch (error) { if (error.code === 'ENOENT') return null; throw error; }
  }
  async ping() { await fs.access(path.dirname(this.file)); }
  async close() {}
}
module.exports = { JsonStorage };
