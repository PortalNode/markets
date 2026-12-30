"""Re-read the details of incomplete legacy entries. Keep the original archive."""
import runpy,time
from results import STORE,DIST,read,save,entities,candidates,parse,collect
feed=runpy.run_path(str(DIST.parent/'scripts/update-announcements.py'))
jar,_=feed['open_session']()
ledger=collect()
patches=read(STORE/'details.json',{})
for sym,(_,a,q) in entities(DIST).items():
    for x in read(DIST/f'announcements/{sym}.json',{}).get('items',[]):
        row=ledger.get(sym,{}).get(x['id'],{})
        if not x['id'].isdigit() or row.get('error') not in ('units','variance','missing'):continue
        if 'تصحيح' in x['title'] or 'إلحاق' in x['title']:continue
        try:
            detail=feed['fetch_detail'](jar,feed['DETAIL'].format(id=x['id'],symbol=sym))
            if detail.get('body') and candidates(detail)==candidates(x):
                trial=dict(x,body=detail['body'])
                parsed=parse(sym,trial,*candidates(x),a,q)
                if parsed['unitSource']=='disclosure':
                    patches[sym+'-'+x['id']]=detail['body']
        except Exception as e:
            print('Unverified',sym,x['id'],type(e).__name__)
        time.sleep(.7)
if patches:save(STORE/'details.json',patches)
print('Recovered details',len(patches))
