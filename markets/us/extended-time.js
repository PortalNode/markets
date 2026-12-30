// The two extended sessions are different from overnight trading.
(() => {
  const {day,start,close,workday,shift}=globalThis.USMarketTime;
  function previous(d){
    do {d=shift(d,-1);} while(!workday(d));
    return d;
  }
  function windowFor(date,kind){
    const open=start(date),end=close(date);
    return {date,kind,from:kind==='pre'?open-19800:end,to:kind==='pre'?open:end+14400,
      baseDate:kind==='pre'?previous(date):date};
  }
  function windows(now){
    const today=day(now),trading=workday(today);
    const pre=windowFor(trading&&now>=start(today)-19800?today:previous(today),'pre');
    const post=windowFor(trading&&now>=close(today)?today:previous(today),'post');
    const kind=pre.from>post.from?'pre':'post';
    const active=now<(kind==='pre'?pre:post).to;
    return {pre,post,kind,active,regular:trading&&now>=start(today)&&now<close(today)};
  }
  globalThis.WaslHours={windows,windowFor};
})();
