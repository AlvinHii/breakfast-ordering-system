// 僅由測試程序載入，固定為台北早上八點，避免測試受營業時間影響。
// 需要時間往後走的測試，用 child.send({ clock: '2030-01-01T00:20:00.000Z' }) 調整，收到 { type: 'clock' } 就是調好了。
const RealDate = Date;
let now = '2030-01-01T00:00:00.000Z';
global.Date = class extends RealDate {
  constructor(...args) { super(...(args.length ? args : [now])); }
  static now() { return new RealDate(now).getTime(); }
};
if (process.send) {
  process.on('message', message => { if (message.clock) { now = message.clock; process.send({ type: 'clock' }); } });
  process.channel.unref();   // 不要因為等訊息而讓程式無法結束
}
