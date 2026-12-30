"""Check each dated disclosure against its exchange summary and linked XBRL file."""
import sys, runpy, re
from results import ROOT, STORE, DIST, read, save, entities, period_key, metric, number, date, Decimal
from statements_xbrl import CACHE, rounding_factor
engine=runpy.run_path(str(ROOT/'scripts/build-statements.py'))
def summary(tables,end,annual):
    for group,table in enumerate(tables):
        if not table or (group==0)!=annual or end not in table[0]:continue
        i=table[0].index(end)
        unit=next((r[i] for r in table if len(r)>i and r[0].startswith('جميع الأرقام')),None)
        if not unit:continue
        result={}
        for r in table:
            if len(r)<=i:continue
            key=metric(r[0]);v=number(r[i])
            if key and v!=None:
                result[key]=float(v*(1 if key=='eps' else Decimal(rounding_factor(unit))/1000000))
        return result
    return {}
def main():
    verified=read(STORE/'verified.json',{})
    records=read(STORE/'ledger.json',{})
    refs=read(STORE/'references.json',{})
    for s,(slug,a,q) in entities(DIST).items():
        if sys.argv[1:] and s not in sys.argv[1:]:continue
        record=read(CACHE/'pages'/(s+'.json'))
        if not record or record.get('symbol')!=s or record.get('error'):continue
        targets={r['end'] for r in [*records.get(s,{}).values(),*refs.get(s,{}).values()]}
        if not targets:continue
        try:
            result,c=engine['build_company'](record,engine['sector_type'](slug))
            print(s,'available statement dates',sorted({f.get('docEnd') for f in c.files if f.get('docEnd')}),'requested',sorted(targets))
            for f in c.files:
                end=f.get('docEnd')
                if end not in targets or not f.get('factor') or not re.fullmatch(r'https://www\.saudiexchange\.sa/Resources/XBRL_DOCS/\d+_'+s+r'_[\d_-]+_ARB\.html',f['url']):continue
                if f['url'].split('/')[-1]!=f['file']:continue
                annual=f['row']=='سنوي'
                values=summary(record.get('summary',[]),end,annual)
                if 'netProfit' not in values:continue
                key=c.fiscal.key(date.fromisoformat(end))
                if annual!=key.endswith('4'):continue
                columns={}
                for col in ([key[:4],key] if annual else [key]):
                    data={kind:{k:v[col] for k,v in result[kind].items() if col in v} for kind in ('bs','cf')}
                    if data['bs'].get('totalAssets',0)>0:columns[col]=data
                entry={'url':f['url'],'values':values,'columns':columns}
                if verified.get(s,{}).get(end,{}).get('url','')<=f['url']:
                    verified.setdefault(s,{})[end]=entry
        except Exception as exc:
            print('::warning::',s,exc)
    save(STORE/'verified.json',verified)
    print('Verified statement periods',sum(map(len,verified.values())))
if __name__=='__main__':main()
