// The key figures strip on each results page shows the company's latest reported
// year-to-date period (3, 6, 9 or 12 months of its fiscal year), summed from the quarterly
// file and compared with the same period a year earlier, whatever view the table shows.
// The page leaves that comparison as a table in a <template class="latest-results"> inside
// its panel; layout.js reads it there and falls back to the visible table when there is none.

export const YEAR_TO_DATE_LABELS = ['', '3 أشهر', '6 أشهر', '9 أشهر', '12 شهرًا'];
const hasData = values => !!values && Object.values(values).some(value => typeof value === 'number' && Number.isFinite(value));

/**
 * Two period columns, [same period last year, latest period], for the company's latest quarter
 * (Q2 → 6 months, Q3 → 9 months …). `sum(company, year, count)` adds up the first `count`
 * quarters of a fiscal year and returns null when one is missing. Returns null when the
 * company has no quarters or its latest period cannot be summed.
 */
export function latestYearToDateColumns(company, sum) {
  const r=company?.filing;
  if(r){
    const year=Number(r.key.slice(0,4)),count=Number(r.key.slice(-1)),sub=YEAR_TO_DATE_LABELS[count];
    const withMargins=v=>{
      const values={...v};
      if(values.revenue)for(const [key,name] of [['grossIncome','grossMargin'],['operatingIncome','operatingMargin'],['netProfit','netMargin']]){
        if(Number.isFinite(values[key]))values[name]=values[key]/values.revenue;
      }
      return values;
    };
    return [{id:String(year-1),label:String(year-1),sub,values:withMargins(r.previous)},
      {id:String(year),label:String(year),sub,values:withMargins(r.values),changes:r.changes}];
  }
  const latest = Object.keys(company?.quarters ?? {}).filter(key => hasData(company.quarters[key])).sort().at(-1);
  if (!latest) return null;
  const year = Number(latest.slice(0, 4)), count = Number(latest.slice(5));
  const values = sum(company, year, count);
  if (!values) return null;
  const sub = YEAR_TO_DATE_LABELS[count];
  return [
    { id: String(year - 1), label: String(year - 1), sub, values: sum(company, year - 1, count) },
    { id: String(year), label: String(year), sub, values }
  ];
}

/** Store the latest-period table in the panel, or remove it (html empty) to use the visible table. */
export function setLatestResults(panel, html) {
  let template = panel?.querySelector('template.latest-results');
  if (!html) { template?.remove(); return; }
  if (!template) {
    template = document.createElement('template');
    template.className = 'latest-results';
    panel.append(template);
  }
  template.innerHTML = html;
}

const ltr=value=>'\u2066'+value+'\u2069';
const shown=date=>ltr(date.split('-').reverse().join('/'));
export function showFiling(panel,company,period,quarter){
  const wrap=panel?.querySelector?.('.annual-table-wrap');
  if(!wrap)return;
  panel.querySelector('.sa-filing')?.remove();
  const report=company.filing;
  if(!report&&!company.review)return;
  const box=document.createElement('div');
  box.className='sa-filing';
  function add(text,cls='',url){
    const el=document.createElement(url?'a':'span');
    if(url&&/^https:\/\/www\.(saudiexchange\.sa|mubasher\.info)\//.test(url)){
      el.href=url;el.target='_blank';el.rel='noopener';
    }
    el.className=cls;el.textContent=text;box.append(el);
  }
  if(report){
    const annual=report.key.endsWith('4');
    add(report.matched?'مطابقة لملخص القوائم':'نتائج معلنة',report.matched?'validated':'declared');
    add((annual?'السنة المالية المنتهية في ':'الفترة المنتهية في ')+shown(report.end));
    add('الإعلان · '+shown(report.t.slice(0,10)),'',report.url);
    if(report.matched)add('القوائم الرسمية','',report.matched);
    if(report.correction)add('إعلان مصحح','computed');
    if(report.derived&&(period==='fy'||period==='q'&&['seq','4'].includes(quarter)))
      add('الربع الرابع محسوب من السنوي بعد طرح التسعة أشهر.','computed');
  }
  if(company.review)add('إفصاح قيد المراجعة · '+shown(company.review.end),'review');
  for(const [year,filing] of Object.entries(company.annualReports||{})){
    if(period==='q'&&['4','seq'].includes(quarter)&&Number.isFinite(filing.estimatedEps)){
      const label='الربع الرابع '+ltr(year);
      if(quarter==='4'||[...wrap.querySelectorAll('thead bdi')].some(el=>el.textContent==='Q4 '+year))
        add('ربحية السهم في '+label+' محسوبة من صافي ربح الربع ومتوسط عدد الأسهم.','computed');
    }
    if(period!=='fy')continue;
    const previous=company.years.find(y=>y.year===Number(year)-1)?.values;
    const mismatch=previous&&Object.keys(filing.previous).some(k=>Number.isFinite(previous[k])&&Math.abs(previous[k]-filing.previous[k])>.015);
    if(mismatch)add('نسب '+ltr(year)+' حسب المقارنة المنشورة في الإعلان. حُفظت أرقام السنة السابقة كما وردت أول مرة.','computed');
    const index=company.years.findIndex(y=>String(y.year)===year);
    if(index<1)continue;
    for(const row of wrap.querySelectorAll('tr[data-metric]')){
      const k=row.dataset.metric,cell=row.querySelectorAll('.annual-change')[index-1];
      const pct=filing.changes?.[k];
      if(!cell||!Number.isFinite(pct))continue;
      const tag=document.createElement('span');
      tag.className='num '+(pct>0?'up':pct<0?'down':'flat');
      tag.textContent=(pct>0?'+':'')+pct.toFixed(2)+'%';
      cell.replaceChildren(tag);
      cell.title='من الإعلان · قيمة المقارنة '+ltr(filing.previous[k]);
    }
  }
  const heading=panel.querySelector('.period-bar')||panel.querySelector('.bank-heading');
  if(heading)heading.after(box);else wrap.before(box);
}
