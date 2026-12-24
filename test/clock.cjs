// 僅由測試程序載入，固定為台北早上八點，避免測試受營業時間影響。CLOCK_START 可以換成別的時間；壓力測試設定 CLOCK_RUNS，讓時間從八點開始往前走。
// 需要時間往後走的測試，用 child.send({ clock: '2030-01-01T00:20:00.000Z' }) 調整，收到 { type: 'clock' } 就是調好了。
const RealDate = Date;
let now = process.env.CLOCK_START || '2030-01-01T00:00:00.000Z';
const passed = () => (process.env.CLOCK_RUNS ? Math.floor(performance.now()) : 0);
global.Date = class extends RealDate {
  constructor(...args) { super(...(args.length ? args : [Date.now()])); }
  static now() { return new RealDate(now).getTime() + passed(); }
};
if (process.send) {
  process.on('message', message => { if (message.clock) { now = message.clock; process.send({ type: 'clock' }); } });
  process.channel.unref();   // 不要因為等訊息而讓程式無法結束
}
