"""Collect public US issuer disclosures from the SEC daily index, independently of prices."""
import datetime as dt
import json
import re
import time
from pathlib import Path
from urllib.request import Request, urlopen
from urllib.error import HTTPError
from zoneinfo import ZoneInfo

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / 'filings.json'
FORMS = {'8-K':'إفصاح عن حدث جوهري','10-Q':'تقرير ربع سنوي','10-K':'تقرير سنوي',
         '6-K':'إفصاح شركة أجنبية','20-F':'تقرير سنوي لشركة أجنبية','DEF 14A':'دعوة اجتماع المساهمين'}

def get(path):
    time.sleep(0.5)
    request = Request('https://www.sec.gov/' + path, headers={
        'User-Agent':'Wasl markets PortalNode https://github.com/PortalNode/markets'})
    with urlopen(request, timeout=12) as response:
        return response.read().decode('latin-1')

def parse(text, companies):
    for line in text.splitlines():
        fields = line.split('|')
        if len(fields)!=5:
            continue
        cik, _, form, date, path = fields
        if cik not in companies or form not in FORMS or not re.fullmatch(r'edgar/data/\d+/[\d-]+\.txt',path):
            continue
        if not re.fullmatch(r'\d{4}-\d{2}-\d{2}',date):
            continue
        for symbol in companies[cik]:
            yield dict(symbol=symbol,id=path.split('/')[-1],title=FORMS[form]+' ⁦'+form+'⁩',t=date,
                       url='https://www.sec.gov/Archives/'+path[:-4]+'-index.htm')

def main():
    saved = json.loads(OUT.read_text()) if OUT.exists() else {'items':[], 'days':[]}
    today = dt.datetime.now(ZoneInfo('America/New_York')).date()
    missing = [today-dt.timedelta(days=i) for i in range(1,9)]
    missing = [d for d in missing if d.weekday()<5 and d.isoformat() not in saved['days']]
    if not missing:
        return
    listed = {s['symbol'] for group in json.loads((ROOT/'data.json').read_text())['sectors'] for s in group['stocks']}
    companies = {}
    for row in json.loads(get('files/company_tickers.json')).values():
        if row['ticker'] in listed:
            companies.setdefault(str(row['cik_str']),[]).append(row['ticker'])
    if len(companies)<len(listed)*0.8:
        raise ValueError('incomplete listing')
    for d in missing:
        try:
            doc = get(f'Archives/edgar/daily-index/{d.year}/QTR{(d.month-1)//3+1}/master.{d:%Y%m%d}.idx')
        except HTTPError as ex:
            if ex.code==404:
                continue
            raise
        if 'CIK|Company Name|Form Type' not in doc:
            continue
        saved['items'].extend(parse(doc,companies))
        saved['days'].append(d.isoformat())
    saved['days']=sorted(set(saved['days']))[-35:]
    saved['items']=sorted((e for e in saved['items'] if e['t'] in saved['days']),key=lambda e:e['t'],reverse=True)
    if saved['days']:
        OUT.write_text(json.dumps(saved,ensure_ascii=False)+'\n')
        print('Latest disclosure index:',saved['days'][-1],len(saved['items']))
if __name__=='__main__':
    main()
