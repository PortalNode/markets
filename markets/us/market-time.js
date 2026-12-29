// NYSE / Nasdaq regular sessions. Update the published holiday lists annually.
// https://www.nyse.com/trade/hours-calendars
// https://www.nasdaq.com/market-activity/stock-market-holiday-schedule
(() => {
  const holidays = new Set([
    '2026-01-01','2026-01-19','2026-02-16','2026-04-03','2026-05-25','2026-06-19','2026-07-03','2026-09-07','2026-11-26','2026-12-25',
    '2027-01-01','2027-01-18','2027-02-15','2027-03-26','2027-05-31','2027-06-18','2027-07-05','2027-09-06','2027-11-25','2027-12-24',
    '2028-01-17','2028-02-21','2028-04-14','2028-05-29','2028-06-19','2028-07-04','2028-09-04','2028-11-23','2028-12-25',
    '2029-01-01','2029-01-15','2029-02-19','2029-03-30','2029-05-28','2029-06-19','2029-07-04','2029-09-03','2029-11-22','2029-12-25'
  ]);
  const early = new Set(['2026-11-27','2026-12-24','2027-11-26','2028-07-03','2028-11-24','2029-07-03','2029-11-23','2029-12-24']);
  const fmt = new Intl.DateTimeFormat('en-GB',{timeZone:'America/New_York',hour:'2-digit',hourCycle:'h23'});
  const offsets = new Map();
  function offset(date) {
    if (!offsets.has(date)) {
      const noon = Date.parse(date+'T12:00:00Z');
      offsets.set(date,(Number(fmt.format(noon))-12)*3600);
    }
    return offsets.get(date);
  }
  const iso = t => new Date(t*1000).toISOString();
  // Session times never cross a DST transition. Around midnight use the actual zone.
  const dayFmt = new Intl.DateTimeFormat('sv-SE',{timeZone:'America/New_York',year:'numeric',month:'2-digit',day:'2-digit'});
  function day(t) {
    if (typeof t !== 'number') return t;
    return t%86400 < 21600 ? dayFmt.format(t*1000) : iso(t).slice(0,10);
  }
  const hm = t => iso(t+offset(day(t))).slice(11,16);
  const start = date => Date.parse(date+'T09:30:00Z')/1000-offset(date);
  const duration = date => early.has(date) ? 12600 : 23400;
  const close = date => start(date)+duration(date);
  function workday(date) {
    const dow = new Date(date).getUTCDay();
    return dow >= 1 && dow <= 5 && !holidays.has(date);
  }
  const shift = (date,n) => iso(Date.parse(date)/1000+n*86400).slice(0,10);
  function next(date) { do { date=shift(date,1); } while (!workday(date)); return date; }
  const slots = (d,step) => Math.ceil(duration(d)/step);
  function advance(t,n,step) {
    let d=day(t), slot=Math.floor((t-start(d))/step)+n;
    while (slot>=slots(d,step)) { slot-=slots(d,step); d=next(d); }
    return start(d)+slot*step;
  }
  function distance(a,b,step) {
    if (b<=a) return 0;
    let d=day(a), end=day(b), count=-Math.floor((a-start(d))/step);
    for (; d<end; d=next(d)) count+=slots(d,step);
    return Math.max(0,count+Math.floor((b-start(end))/step));
  }
  globalThis.USMarketTime={day,hm,start,duration,close,workday,shift,advance,distance};
})();
