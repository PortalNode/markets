"""Saudi results ledger. Never edit the original workbook exports."""
import argparse, calendar, json, re, runpy
from datetime import date
from decimal import Decimal, InvalidOperation, ROUND_HALF_UP
from pathlib import Path
from urllib.parse import urlparse, parse_qs

ROOT=Path(__file__).resolve().parents[1]
DIST=ROOT/'dist'
STORE=ROOT/'results'
calendar_code=runpy.run_path(str(ROOT/'scripts/build-earnings-calendar.py'))
period=calendar_code['result_period']
def read(path,default=None):
    return json.loads(path.read_text(encoding='utf-8')) if path.exists() else default
def save(path,obj):
    path.parent.mkdir(parents=True,exist_ok=True)
    text=json.dumps(obj,ensure_ascii=False,separators=(',',':'),allow_nan=False,sort_keys=False)+'\n'
    if not path.exists() or path.read_text()!=text:
        tmp=path.with_suffix('.tmp')
        tmp.write_text(text,encoding='utf-8')
        tmp.replace(path)
FISCAL=read(ROOT/'scripts/fiscal-years.json')
def norm(s):
    return re.sub(r'[\u064b-\u065fـ\u200f\u200e]','',s).translate(str.maketrans('أإآیک٠١٢٣٤٥٦٧٨٩','ااايك0123456789')).strip()
def number(s):
    s=norm(s).replace('٬',',').replace('٫','.').replace('−','-').strip('% ٪')
    if not s or s in ('-','—','--'):return None
    if s.startswith('(') and s.endswith(')'):s='-'+s[1:-1]
    if not re.fullmatch(r'[-+]?(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?',s):return None
    n=Decimal(s.replace(',',''))
    return n if abs(n)<10**16 else None

def metric(label):
    s=norm(label)
    if s.startswith('صافي الربح') and ('لمساهمي المصدر' in s or 'للمساهمين' in s or 'لمالكي' in s):return 'netProfit'
    if s.startswith(('ربحية (خسارة) السهم','ربحية السهم','ربح (خسارة) السهم')):return 'eps'
    if s.startswith(('المبيعات/الايرادات','المبيعات / الايرادات','اجمالي الايرادات (المبيعات','الايرادات/المبيعات')):return 'revenue'
    if s.startswith(('اجمالي الربح (الخسارة)','مجمل الربح')):return 'grossIncome'
    if s.startswith(('الربح (الخسارة) التشغيلي','اجمالي ربح (خسارة) العمليات','الربح التشغيلي')):return 'operatingIncome'
    if s.startswith('اجمالي حقوق الملكية') and 'غير المسيطرة' in s:return 'equity'
    if s.startswith('اجمالي الدخل الشامل العائد'):return 'comprehensive'
    if s.startswith(('ايراد التامين','ايرادات التامين')):return 'insuranceRevenue'
    if s.startswith('اجمالي الاقساط المكتتبة'):return 'gwp'
    if s.startswith('صافي دخل العمولات الخاصة من التمويل'):return 'financingIncome'
    if s.startswith('صافي دخل العمولات الخاصة من الاستثمارات'):return 'investmentIncome'
    if s.startswith('اجمالي الموجودات'):return 'assets'
    if s.startswith(('ودائع العملاء','اجمالي ودائع العملاء')):return 'deposits'
    if s.startswith(('محفظة التمويل','محفظة القروض والسلف')):return 'financing'
    if s.startswith('صافي قيمة الاصول'):return 'nav'
    if s.startswith(('صافي الربح (الخسارة) للصندوق','صافي الربح / الخسارة للصندوق','صافي ربح (خسارة) الفترة')):return 'netProfit'
    if s.startswith(('عائد الوحدة','ربحية الوحدة')):return 'eps'
    if s.startswith('ايرادات الايجار'):return 'rentalIncome'
    if s.startswith('الاموال من العمليات'):return 'ffo'
    return None

def period_key(sym,end,months):
    rule=FISCAL.get(sym,{})
    if end.day!=calendar.monthrange(end.year,end.month)[1] or (end.month-months)%12!=rule.get('endMonth',12)%12:raise ValueError('fiscal')
    fy,q=calendar_code['fiscal_of'](rule.get('endMonth',12),end,months)
    return str(fy-int(rule.get('byStart',False)))+'Q'+str(q)

def declared_scale(body):
    names={'مليار':.001,'مليارات':.001,'مليون':1,'ملايين':1,'الاف':1000,'الف':1000,'حقيقي':1000000,'ريال':1000000}
    units=re.findall(r'جميع الارقام بال\s*\(\s*([^)]*?)\s*\)\s*ريال سعودي',norm(body))
    scales={names.get(x) for x in units}
    if units and (len(scales)!=1 or None in scales):raise ValueError('units')
    return next(iter(scales),None)

def table(body,months):
    rows={'q':{},'period':{}}
    section=None
    for line in body.splitlines():
        cols=re.split(r'\s*[:：]\s*',line)
        if len(cols)<3:continue
        if norm(cols[0])=='بند':
            section='q' if 'الربع الحالي' in cols[1] else 'period' if any(t in cols[1] for t in ['السنة الحالية','الفترة الحالية','العام الحالي']) else 'other'
            continue
        field=metric(cols[0])
        if not field or section=='other':continue
        target=section or ('q' if len(cols)>=6 else 'period')
        if field in rows[target]:raise ValueError('duplicate')
        rows[target][field]=[number(x) for x in cols[1:4]]
    if months==3:
        rows['period']={**rows['q'],**rows['period']}
        rows['q']=rows['period']
    return rows

def scale_from_history(rows,anchors):
    # Legacy exports sometimes omitted the unit. Require independent matches
    # to at least two archived amounts, never infer a scale from magnitude.
    scores={}
    for scale in [.001,1,1000,1000000]:
        hits=set()
        for group,i,reference in anchors:
            for k,vals in rows[group].items():
                ref=reference.get(k)
                if k=='eps' or not ref or vals[i] is None or abs(ref)<.1:continue
                if abs(float(vals[i]/Decimal(str(scale)))-ref)<=max(.015,abs(ref)*.0008):hits.add(k)
        scores[scale]=len(hits)
    winners=[s for s,n in scores.items() if n>=2]
    if len(winners)!=1:raise ValueError('units')
    return winners[0]

def convert(row,index,scale):
    values={k:float(v[index]/(1 if k=='eps' else Decimal(str(scale)))) for k,v in row.items() if len(v)>index and v[index] is not None}
    if 'financingIncome' in values and 'investmentIncome' in values:
        values['netFinancingIncome']=round(values['financingIncome']+values['investmentIncome'],6)
    return values
def enrich(v):
    v=dict(v)
    if v.get('revenue'):
        for k,name in [('netProfit','netMargin'),('grossIncome','grossMargin'),('operatingIncome','operatingMargin')]:
            if v.get(k)!=None:v[name]=v[k]/v['revenue']
    return v

def parse(sym,item,end,months,annual,quarterly,checked=None):
    key=period_key(sym,end,months)
    url=urlparse(item['url']);params=parse_qs(url.query)
    if (url.scheme!='https' or url.hostname!='www.saudiexchange.sa' or params.get('cs')!=[sym] or
        params.get('anId')!=[item['id']] or not item['id'].isdigit() or date.fromisoformat(item['t'][:10])<end):raise ValueError('source')
    y=int(key[:4]);q=months//3
    qs=quarterly.get('quarters',{})
    prev=str(y-1)+key[4:]
    year={r['year']:r['values'] for r in annual['years']}
    raw=table(item['body'],months)
    explicit=declared_scale(item['body'])
    anchors=[('q',0,qs.get(key,{})),('q',1,qs.get(prev,{}))]
    if q==4:anchors+=[('period',0,year.get(y,{})),('period',1,year.get(y-1,{}))]
    if checked:anchors.append(('period' if q==4 else 'q',0,checked))
    scale=explicit or scale_from_history(raw,anchors)
    v=convert(raw['period'],0,scale);p=convert(raw['period'],1,scale)
    standalone=convert(raw['q'],0,scale)
    if 'netProfit' not in v or len(v)<2:raise ValueError('missing')
    if q in (2,3) and 'netProfit' not in standalone:raise ValueError('standalone')
    if q in (2,3):standalone.pop('eps',None)
    if abs(v['netProfit'])>2000000 or abs(v.get('eps',0))>10000:raise ValueError('scale')
    changes={}
    for k,vals in raw['period'].items():
        if k not in v or len(vals)<3 or vals[2] is None or not vals[1]:continue
        calc=float((vals[0]-vals[1])/abs(vals[1])*100)
        if vals[1]>0 and abs(calc-float(vals[2]))<=max(.15,abs(calc)*.002):
            changes[k]=float(vals[2])
        elif k=='netProfit' and abs(vals[1])>10 and abs(abs(calc)-abs(float(vals[2])))>max(1,abs(calc)*.05):raise ValueError('change')
    # Preserve actual printed precision. A value of 5 million may represent
    # 4.718 million, whereas 5.00 million is materially different.
    printed=raw['period' if q==4 else 'q']
    radius={k:float(Decimal('0.5').scaleb(vs[0].as_tuple().exponent)/(1 if k=='eps' else Decimal(str(scale))))
            for k,vs in printed.items() if vs[0] is not None}
    return dict(id=item['id'],key=key,radius=radius,end=end.isoformat(),t=item['t'],url=item['url'],scale=scale,
        unitSource='disclosure' if explicit else 'matched',values=v,previous=p,changes=changes,quarter=standalone)

def entities(root):
    out={}
    for path in sorted(root.glob('*-financials.json')):
        if 'quarterly' in path.name:continue
        slug=path.name[:-len('-financials.json')]
        a=read(path);q=read(root/(slug+'-quarterly-financials.json'),{})
        for c in a.get('companies',a.get('banks',[])):
            out[c['symbol']]=(slug,c,next((k for k in q.get('companies',[]) if k['symbol']==c['symbol']),{}))
    return out
def candidates(item):
    title=norm(item['title'])
    if re.search('عدم (?:ال)?تمكن|عدم (?:ال)?قدرة|تاجيل|تاخر|لقاء|مؤتمر|اجتماع|عدم نشر',title):return
    return period(re.sub('تصحيحي|تصحيح|تعديل','',item['title']))
def collect(only=None):
    ledger=read(STORE/'ledger.json',{})
    verification=read(STORE/'verified.json',{})
    details=read(STORE/"details.json",{})
    for sym,(slug,a,q) in entities(DIST).items():
        if only and sym!=only:continue
        records=ledger.setdefault(sym,{})
        for x in read(DIST/f'announcements/{sym}.json',{}).get('items',[]):
            detail=details.get(sym+'-'+x['id'])
            if detail:x=dict(x,body=detail)
            if 'تقديري' in norm(x['title']) and x['id'] in records:records[x['id']]['estimate']=True
            result=candidates(x)
            if not result:continue
            end,months=result
            check=verification.get(sym,{}).get(str(end),{}).get('values')
            try:
                row=parse(sym,x,end,months,a,q,check)
                if 'تقديري' in norm(x['title']):row['estimate']=True
                row['correction']=bool(re.search('تصحيح|تعديل|الحاق',norm(x['title'])))
            except (ValueError,KeyError,InvalidOperation) as err:
                if records.get(x['id'],{}).get('values'):continue
                row=dict(id=x['id'],end=str(end),t=x['t'],error=str(err),url=x.get('url',''))
            records[x['id']]=row
    return ledger

FLOW={'revenue','grossIncome','operatingIncome','netProfit','comprehensive','netFinancingIncome','insuranceRevenue','gwp','rentalIncome','ffo'}
def last_quarter(full,nine):
    # Do not subtract per-share amounts, balances, ratios or adjusted income.
    return {k:float(Decimal(str(full[k]))-Decimal(str(nine[k]))) for k in sorted(FLOW)
            if k in full and k in nine and None not in (full[k],nine[k])}

def fourth_quarter_eps(full,nine,profit):
    # EPS is not additive. Use a documented weighted share count only when
    # both cumulative disclosures independently reconcile at reported precision.
    shares=nine.get('weightedAverageShares')
    if not shares or shares<=0 or profit is None:return None
    if full.get('weightedAverageShares',shares)!=shares:return None
    def per_share(amount):
        return (Decimal(str(amount))*1000000/Decimal(str(shares))).quantize(Decimal('0.01'),rounding=ROUND_HALF_UP)
    for report in (full,nine):
        v=report['values']
        if v.get('netProfit') is None or v.get('eps') is None or per_share(v['netProfit'])!=Decimal(str(v['eps'])):return None
    return float(per_share(profit))

def close_enough(a,b,r=None,metric='netProfit'):
    radius=(r or {}).get('radius',{}).get(metric,0)
    return abs(a-b)<=max(.025,abs(b)*.002,radius+.000001)

def select(sym,rows,a,q,checks):
    initial=read(STORE/'references.json').get(sym,{})
    reports={k:dict(r,key=k,reference=True) for k,r in initial.items()}
    invalid=[]
    for r in sorted(rows.values(),key=lambda x:(x['t'],x['id'])):
        if r.get('estimate'):continue
        if r.get('error'):
            invalid.append(r);continue
        k=r['key']
        if k in reports and not r['correction'] and reports[k]['id']!=r['id']:
            invalid.append(dict(r,error='duplicate'));continue
        # Never replace an older archive with a divergent inferred-unit record.
        old=q.get('quarters',{}).get(k,{}) if not k.endswith('4') else next((y['values'] for y in a['years'] if y['year']==int(k[:4])),{})
        current=r['quarter'] if not k.endswith('4') else r['values']
        if r['unitSource']=='matched' and old.get('netProfit')!=None and current.get('netProfit')!=None and not close_enough(current['netProfit'],old['netProfit'],r) and 'netProfit' not in checks.get(r['end'],{}).get('values',{}):
            invalid.append(dict(r,error='variance'));continue
        reports[k]=dict(r)
    for k,r in list(reports.items()):
        verified=checks.get(r['end'],{})
        expected=verified.get('values',{})
        actual=r['values'] if k.endswith('4') else r.get('quarter',{})
        common=set(expected)&set(actual)
        if 'netProfit' in common and all(close_enough(actual[m],expected[m],r,m) for m in common):
            r['matched']=verified['url']
        elif 'netProfit' in common:
            invalid.append(dict(r,error='statement'))
            del reports[k]
    for r in reports.values():r.pop('radius',None)
    return reports,invalid

def merge_statements(out,slug,companies,patches):
    path=out/(slug+'-statements.json')
    if not path.exists():return
    doc=read(path);changed=False
    for c in doc['companies']:
        sym=c['symbol']
        for end,rec in sorted(patches.get(sym,{}).items()):
            if not rec.get('columns'):continue
            for col,parts in rec['columns'].items():
                bucket='quarters' if 'Q' in col else 'years'
                label=col if bucket=='quarters' else int(col)
                if label in c.get(bucket,[]):continue
                if not parts['bs'] and not parts['cf']:continue
                c['status']='ok'
                c.setdefault(bucket,[]).append(label);c[bucket].sort()
                if bucket=='quarters':c.setdefault('quarterEnds',{})[col]=end
                elif label not in doc['years']:doc['years']=sorted(doc['years']+[label])
                c.setdefault('files',{})[col]=rec['url']
                for section,values in parts.items():
                    for name,value in values.items():c.setdefault(section,{}).setdefault(name,{})[col]=value
                changed=True
    if changed:save(path,doc)

def calendar_profits(out,a,q,reports):
    # The annual row shows the whole year. Earlier quarters remain standalone.
    sym=a['symbol']
    path=out/'earnings-calendar'/(sym+'.json')
    doc=read(path)
    if not doc:return
    offset=int(FISCAL.get(sym,{}).get('byStart',False))
    annual={r['year']:r['values'].get('netProfit') for r in a['years']}
    for rec in doc['recs']:
        y=rec['fy']-offset
        n=rec['q']
        key=f'{y}Q{n}'
        if n==4:
            now,before=annual.get(y),annual.get(y-1)
        else:
            quarters=q.get('quarters',{})
            now,before=[quarters.get(f'{year}Q{n}',{}).get('netProfit') for year in [y,y-1]]
        if now is None:
            if n==4:rec.update(np=None,yoy=None)
            continue
        rec['np']=now
        rec['yoy']=round((now-before)/abs(before)*100,2) if before else None
        report=reports.get(key,{})
        if n==4 and report.get('end')==rec['pe'] and 'netProfit' in report.get('changes',{}):
            rec['yoy']=report['changes']['netProfit']
    save(path,doc)

def apply(out,ledger):
    checks=read(STORE/'verified.json',{})
    meta={'companies':{},'review':[],'count':sum(map(len,ledger.values()))}
    market=read(out/'data.json')
    stocks={str(x['symbol']):x for s in market['sectors'] for x in s['stocks']}
    fmap=read(out/'financial-map.json');fmap['announced']={}
    for file in sorted(out.glob('*-financials.json')):
        if 'quarterly' in file.name:continue
        slug=file.name[:-len('-financials.json')]
        annual=read(file);qp=out/(slug+'-quarterly-financials.json');quarterly=read(qp,{})
        qmap={c['symbol']:c for c in quarterly.get('companies',[])}
        companies=annual.get('companies',annual.get('banks'))
        for a in companies:
            sym=a['symbol'];q=qmap.get(sym,{})
            rule=FISCAL.get(sym)
            if rule and q:
                q['fiscalYearEnd']=rule['endMonth']
                if rule.get('note'):q['fiscalNote']=rule['note']
            reports,invalid=select(sym,ledger.get(sym,{}),a,q,checks.get(sym,{}))
            oldkeys=[k for k,v in q.get('quarters',{}).items() if any(isinstance(n,(int,float)) for n in v.values())]
            oldkeys.extend(str(y['year'])+'Q4' for y in a['years'] if y['values'].get('netProfit')!=None)
            base=max(oldkeys,default='')
            for k,r in sorted(reports.items()):
                y=int(k[:4]);v=r['values']
                if q:
                    q.setdefault('cumulative',{})[k]=v
                    standalone=r.get('quarter',{})
                    if k.endswith('4') and k[:-1]+'3' in reports:
                        nine=reports[k[:-1]+'3']
                        if nine['end']<r['end']:
                            standalone={**last_quarter(v,nine['values']),**standalone}
                            r['derived']=bool(standalone)
                            prior=q['quarters'].get(k,{})
                            if standalone.get('eps') is None and prior.get('eps') is None:
                                profit=prior.get('netProfit') if prior.get('netProfit') is not None and not r.get('correction') else standalone.get('netProfit')
                                eps=fourth_quarter_eps(r,nine,profit)
                                if eps is not None:
                                    q['quarters'].setdefault(k,{})['eps']=eps
                                    q.setdefault('estimatedEps',{})[k]={'shares':nine['weightedAverageShares'],'url':nine.get('sharesSource')}
                                    r['estimatedEps']=eps
                    if standalone.get('netProfit')!=None:
                        prior=q['quarters'].get(k,{})
                        if not prior or prior.get('netProfit')==None or r.get('correction'):
                            q['quarters'][k]={**prior,**standalone}
                if k.endswith('4'):
                    existing=next((rec for rec in a['years'] if rec['year']==y),None)
                    if existing is None:
                        a['years'].append({'year':y,'period':'FY','values':enrich(v)})
                    elif existing['values'].get('netProfit')==None or r.get('correction'):
                        existing['values']=enrich({**existing['values'],**v})
                    a.setdefault('annualReports',{})[str(y)]=r
            a['years'].sort(key=lambda rec:rec['year'])
            if q:q['quarters']=dict(sorted(q['quarters'].items()))
            calendar_profits(out,a,q,reports)
            current=max(reports,default='')
            latest=reports.get(current) if current>=base else None
            if latest:
                a['filing']=latest
                if q:q['filing']=latest
                meta['companies'][sym]={f:latest[f] for f in ('id','key','end','t','url','derived','matched','correction') if f in latest}
                if current.endswith('4') and latest['values'].get('eps')!=None:
                    eps=latest['values']['eps']
                    fmap['announced'][sym]={'eps':eps,'end':latest['end'],'id':latest['id']}
                    stock=stocks.get(sym)
                    if stock:
                        stock['eps']=eps;stock['disclosedEps']=eps
                        stock['pe']=stock['price']/eps if eps>0 and stock.get('price') else None
            for bad in invalid:
                if latest and bad['end']<latest['end']:continue
                issue={'symbol':sym,'name':a['name'],'page':slug+'.html',**{f:bad[f] for f in ('id','end','error','t')}}
                meta['review'].append(issue);a['review']=issue
        annual['years']=sorted(set(annual['years'])|{r['year'] for c in companies for r in c['years']})
        if quarterly:
            quarterly['quarters']=sorted(set(quarterly['quarters'])|{k for c in qmap.values() for k in c['quarters']})
            save(qp,quarterly)
        save(file,annual)
        merge_statements(out,slug,companies,checks)
    meta['asOf']=max((r['t'] for r in meta['companies'].values()),default=None)
    save(out/'results-status.json',meta)
    save(out/'financial-map.json',fmap);save(out/'data.json',market)
    print('Results:',meta['count'],'events,',len(meta['companies']),'current disclosures,',len(meta['review']),'held for review')

if __name__=='__main__':
    args=argparse.ArgumentParser()
    args.add_argument('--record',action='store_true')
    args.add_argument('--out',type=Path)
    args.add_argument('--only')
    opt=args.parse_args()
    if opt.out and opt.out.resolve()==DIST.resolve():raise SystemExit('Choose a staging directory')
    rows=collect(opt.only)
    if opt.record and not opt.only:save(STORE/'ledger.json',rows)
    if opt.out:apply(opt.out,rows)
