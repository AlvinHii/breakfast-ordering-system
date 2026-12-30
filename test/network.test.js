'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { isLocalNetwork, clientIp, RateLimiter } = require('../network');
const { localDatabase } = require('./local-database');

test('connection sources', async t => {
  await t.test('only addresses inside the shop count as local', () => {
    for (const ip of ['127.0.0.1', '::1', '::ffff:192.168.1.23', '192.168.1.23', '10.0.0.5', '172.31.255.1', 'fe80::1%12', 'fd00::5']) assert.equal(isLocalNetwork(ip), true, ip);
    for (const ip of ['8.8.8.8', '::ffff:203.0.113.9', '172.32.0.1', '192.169.0.1', '2001:db8::1', '', undefined, 'abc']) assert.equal(isLocalNetwork(ip), false, String(ip));
  });
  await t.test('visitors behind the hosting proxy are told apart, and headers are ignored elsewhere', () => {
    const request = headers => ({ headers, socket: { remoteAddress: '::ffff:10.1.2.3' } });
    assert.equal(clientIp(request({ 'cf-connecting-ip': '203.0.113.9' }), true), '203.0.113.9');
    assert.equal(clientIp(request({}), true), null, '分不出是誰時不可以把所有客人算成同一個');
    assert.equal(clientIp(request({ 'cf-connecting-ip': '203.0.113.9' }), false), '10.1.2.3', '店內不可用標頭冒充別人');
  });
  await t.test('the limit applies per source and resets after the window', () => {
    let now = 0;
    const limiter = new RateLimiter(2, 1000, () => now);
    assert.deepEqual([limiter.hit('a'), limiter.hit('a'), limiter.hit('a'), limiter.hit('b')], [true, true, false, true]);
    now = 1000;
    assert.equal(limiter.hit('a'), true);
    for (let i = 0; i < 6000; i++) limiter.hit('x' + i);
    now = 2000;
    limiter.hit('c');
    assert.ok(limiter.seen.size < 10, '過期的紀錄要清掉，不可一直占記憶體');
  });
});

test('tests refuse any database that is not on this computer', t => {
  const before = process.env.DATABASE_URL;
  t.after(() => { if (before === undefined) delete process.env.DATABASE_URL; else process.env.DATABASE_URL = before; });
  for (const url of ['postgresql://someone@localhost:5432/shop', 'postgres://someone@127.0.0.1/shop', 'postgresql://someone@[::1]/shop']) {
    process.env.DATABASE_URL = url;
    assert.equal(localDatabase().connectionString, url);
  }
  // 最後兩個看起來像本機，實際上會連到別的主機
  for (const url of ['postgresql://someone@ep-shop.example.neon.tech/shop', 'postgresql://someone@192.168.1.5/shop', 'postgresql://someone@localhost.example.com/shop', 'postgresql://someone@localhost/shop?host=db.example.com']) {
    process.env.DATABASE_URL = url;
    assert.throws(localDatabase, /只能連這台電腦/, url);
  }
});
