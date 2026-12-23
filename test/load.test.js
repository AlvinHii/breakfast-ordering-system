'use strict';
// 壓力測試工具（npm run test:load）本身的測試：用幾個人很快跑一次，確認流程、統計、核對和清除都正常。
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const path = require('node:path');
const { Pool } = require('pg');
const { localDatabase } = require('./local-database');

const run = (options, env = {}) => new Promise(resolve => {
  const child = spawn(process.execPath, [path.join(__dirname, 'load.js'), ...options], { env: { ...process.env, ...env } });
  let text = '';
  for (const stream of [child.stdout, child.stderr]) stream.on('data', data => { text += data; });
  child.on('close', code => resolve({ code, text, pid: child.pid }));
});

test('load test tool', async t => {
  await t.test('steps up the number of people, checks the saved orders and leaves nothing behind', async () => {
    const { code, text, pid } = await run(['--users=4,8', '--seconds=3', '--orders=20', '--capacity=50', '--pause=0.2']);
    assert.equal(code, 0, text);
    for (const people of [4, 8]) for (const action of ['全部', '開啟頁面', '看菜單', '送單', '老闆操作']) {
      const cells = text.split('\n').find(line => line.startsWith(`| ${people} | ${action} |`))?.split('|').map(cell => cell.trim());
      assert.ok(cells, `${people} 人的「${action}」沒有列出\n${text}`);
      assert.ok(Number(cells[3]) > 0, `${people} 人的「${action}」沒有執行\n${text}`);
      assert.deepEqual(cells.slice(8, 11), ['0%', '0', '0'], text);   // 錯誤率、429、503
    }
    assert.equal(text.match(/核對通過/g)?.length, 2, text);
    const pool = new Pool(localDatabase());
    const { rows } = await pool.query('SELECT nspname FROM pg_namespace WHERE starts_with(nspname, $1)', [`load_breakfast_${pid}_`]);
    await pool.end();
    assert.deepEqual(rows, []);
  });
  await t.test('never touches a database on another computer', async () => {
    const { code, text } = await run(['--users=1', '--seconds=1'], { DATABASE_URL: 'postgresql://someone@ep-shop.example.neon.tech/shop' });
    assert.equal(code, 1);
    assert.match(text, /只能連這台電腦/);
  });
});
