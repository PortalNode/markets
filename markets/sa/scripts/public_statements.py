"""Read public issuer summary and statement links through the Saudi market's shared client."""
import re, runpy
from pathlib import Path
from urllib.parse import urljoin
from bs4 import BeautifulSoup
reader=runpy.run_path(str(Path(__file__).with_name("update-announcements.py")))
origin=reader["BASE"]+"/"
def get(jar,url,referer):
    if not url.startswith(origin):raise ValueError("foreign URL")
    return reader["curl"](["-c",jar,"-b",jar,"-e",referer,url])
def tables(html):
    return BeautifulSoup(html,"lxml").select('table')
def clean(node):
    return ' '.join(node.get_text(' ',strip=True).split())
def rows(table):
    return [[clean(c) for c in tr.find_all(['th','td'],recursive=False)] for tr in table.select('tr')]
def issuer(url,symbol):
    jar,_=reader['open_session']()
    html=get(jar,url,reader['LANDING'])
    base=re.search(r'<base[^>]+href=["\']([^"\']+)',html,re.I)
    endpoint=re.search(r"""["'](p0/[^'"\s]+NJstatementsTabData=/)["']""",html)
    if not base or not endpoint:raise ValueError('no statement tab in profile')
    summaries=[t for t in map(rows,tables(html)) if len(t)>3 and t[0] and t[0][0].startswith(('قائمة المركز المالي','قائمة الدخل','قائمة التدفقات النقدية'))]
    target=urljoin(urljoin(url,base[1]),endpoint[1])+'?statementType=6&reportType=0&requestLocale=ar&symbol='+symbol
    files=[]
    for table in tables(get(jar,target,url)):
        years=[]
        for row in table.select('tr'):
            cells=row.find_all(['td','th'],recursive=False)
            text=list(map(clean,cells))
            if any(re.fullmatch('[0-9]{4}',v) for v in text[1:]):
                years=[int(v) if re.fullmatch('[0-9]{4}',v) else None for v in text[1:]]
                continue
            for i,c in enumerate(cells[1:]):
                for a in c.select('a[href]'):
                    path=urljoin(origin,a['href'])
                    if path.startswith(origin+'Resources/XBRL_DOCS/') and re.fullmatch(r'\d+_'+symbol+r'_[\d_-]+_ARB\.html',path.rsplit('/',1)[1]):
                        files.append(dict(row=text[0],year=years[i] if i<len(years) else None,url=path,posted=text[i+1]))
    if not files or not summaries:raise ValueError(f'{len(files)} files and {len(summaries)} summaries')
    return dict(files=files,summary=summaries),lambda path:get(jar,path,url)
