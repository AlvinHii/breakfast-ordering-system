'use strict';
// 連線來源與次數限制。
const net = require('node:net');

// 店內網路的位址範圍。簡單版只接受這些來源，就算電腦直接接數據機也不會對外開放。
const local = new net.BlockList();
for (const [address, prefix] of [['127.0.0.0', 8], ['10.0.0.0', 8], ['172.16.0.0', 12], ['192.168.0.0', 16], ['169.254.0.0', 16]]) local.addSubnet(address, prefix);
local.addAddress('::1', 'ipv6');
local.addSubnet('fc00::', 7, 'ipv6');
local.addSubnet('fe80::', 10, 'ipv6');

const plain = address => String(address || '').replace(/^::ffff:/i, '').replace(/%.*$/, '');
function isLocalNetwork(address) {
  const ip = plain(address), version = net.isIP(ip);
  return version !== 0 && local.check(ip, `ipv${version}`);
}

// 部署在 Render 時，連線都來自它的代理伺服器，真正的來源由 Cloudflare 寫在 CF-Connecting-IP。
// 讀不到就回傳 null 不計次，否則所有客人會被當成同一個來源一起擋下。
function clientIp(req, behindProxy) {
  if (!behindProxy) return plain(req.socket.remoteAddress);
  const ip = plain(req.headers['cf-connecting-ip']);
  return net.isIP(ip) ? ip : null;
}

// 每個來源在一段時間內最多幾次；次數只放在記憶體，重新啟動就歸零。
class RateLimiter {
  constructor(limit, windowMs, now = Date.now) {
    Object.assign(this, { limit, windowMs, now, seen: new Map() });
  }
  hit(key) {
    const now = this.now();
    if (this.seen.size > 5000) for (const [k, v] of this.seen) if (now - v.first >= this.windowMs) this.seen.delete(k);
    const entry = this.seen.get(key);
    if (!entry || now - entry.first >= this.windowMs) { this.seen.set(key, { first: now, count: 1 }); return true; }
    return ++entry.count <= this.limit;
  }
}
module.exports = { isLocalNetwork, clientIp, RateLimiter };
