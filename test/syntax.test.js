'use strict';
// 語法檢查（npm run check）本身的測試：在暫存副本放進錯誤，確認真的擋得下來。
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const root = path.join(__dirname, '..');

test('npm run check covers the JavaScript inside pages', async t => {
  const copy = fs.mkdtempSync(path.join(os.tmpdir(), 'breakfast-check-test-'));
  t.after(() => fs.rmSync(copy, { recursive: true, force: true }));
  fs.cpSync(path.join(root, 'public'), path.join(copy, 'public'), { recursive: true });
  const check = folder => {
    const { status, stdout, stderr } = spawnSync(process.execPath, [path.join(__dirname, 'check-syntax.js'), folder], { encoding: 'utf8' });
    return { status, text: stdout + stderr };
  };
  // 把某一頁的一段文字換掉後檢查，再還原並確認恢復通過
  const breakPage = (name, from, to) => {
    const file = path.join(copy, 'public', name);
    const original = fs.readFileSync(file, 'utf8');
    assert.ok(original.includes(from), `${name} 找不到要改的地方`);
    fs.writeFileSync(file, original.replace(from, to));
    const result = check(copy);
    fs.writeFileSync(file, original);
    assert.equal(check(copy).status, 0, '還原後要通過');
    return { ...result, line: original.slice(0, original.indexOf(from)).split('\n').length };
  };

  await t.test('the project itself passes, and an empty folder does not count as passing', () => {
    const project = check(root);
    assert.equal(project.status, 0, project.text);
    const empty = path.join(copy, 'empty');
    fs.mkdirSync(empty);
    assert.equal(check(empty).status, 1);
  });

  await t.test('a mistake in pos.html fails with its file and line, and passes once restored', () => {
    const broken = breakPage('pos.html', 'let ticket = []', 'let ticket = [,,');
    assert.equal(broken.status, 1);
    assert.match(broken.text, new RegExp(`pos\\.html:${broken.line}\\b`));
  });

  await t.test('shared scripts, click handlers and lines removed for the simple version are covered', () => {
    assert.match(breakPage('common.js', 'const money =', 'const const money =').text, /common\.js:\d+/);
    assert.match(breakPage('boss.html', 'onclick="editItem()"', 'onclick="editItem("').text, /boss\.html:\d+/);
    // 伺服器會拿掉 data-online-only 的行；拿掉後才壞掉的寫法，在資料庫版看不出來
    const split = breakPage('boss.html', "links.push('<a href=\"/\"", "links.push(\n    '<a href=\"/\"");
    assert.equal(split.status, 1);
    assert.match(split.text, /data-online-only/);
  });
});
