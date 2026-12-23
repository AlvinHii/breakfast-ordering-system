'use strict';
// 僅由測試程序載入：把對 Google／GitHub 的請求轉到測試用的假服務，等待上限縮短成十分之一。
const realFetch = globalThis.fetch;
const realTimeout = AbortSignal.timeout;
AbortSignal.timeout = ms => realTimeout.call(AbortSignal, ms / 10);
globalThis.fetch = (address, options) => {
  const url = new URL(address);
  const outside = /(^|\.)(github\.com|googleapis\.com)$/.test(url.hostname);
  return realFetch(outside ? `${process.env.FAKE_LOGIN_SERVICE}${url.pathname}` : address, options);
};
