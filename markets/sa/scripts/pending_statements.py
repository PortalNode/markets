import os, time
from results import STORE,read,entities,DIST
verified=read(STORE/'verified.json',{})
symbols=entities(DIST)
if os.environ.get('SYMBOL'):
    s=os.environ['SYMBOL']
    if s not in symbols:raise SystemExit('Invalid Saudi symbol')
    print(s)
else:
    pending=[]
    for sym,rows in read(STORE/'ledger.json').items():
        if sym not in symbols or symbols[sym][0]=='reits':continue
        dates=[r['t'] for r in rows.values() if r.get('values') and not r.get('estimate') and r['end'] not in verified.get(sym,{})]
        if dates:pending.append((max(dates),sym))
    pending.sort(reverse=True)
    if pending:
        offset=int(time.time()//21600)*10%len(pending)
        for _,sym in dict.fromkeys(pending[:2]+(pending+pending)[offset:offset+10]):print(sym)
