"""Verify actual Chromium PDFs and render evidence; developer-only PyMuPDF."""
import json, sys
from fractions import Fraction
from pathlib import Path
import fitz
root=Path(sys.argv[1]); manifest=json.loads((root/'manifest.json').read_text()); results=[]
for case in manifest:
 doc=fitz.open(root/case['file'])
 assert len(doc)==1, (case['file'], 'page count', len(doc))
 page=doc[0]; w,h=(297,210) if case['paper']=='a4' else (279.4,215.9)
 assert abs(page.rect.width*25.4/72-w)<0.5 and abs(page.rect.height*25.4/72-h)<0.5
 text=page.get_text(); assert text.count('FINISH')==3, (case['file'], text)
 assert text.count('HALF')>=3 and text.count(case['goal'])>=6
 if case.get('fixedSub4'):
  # Recompute every checkpoint independently from the exact race distance.
  labels=text.splitlines()
  for km in ('5','10','15','20','21.0975','25','30','35','40','42.195'):
   elapsed=Fraction(14399)*Fraction(km)/Fraction('42.195')
   seconds=(2*elapsed.numerator+elapsed.denominator)//(2*elapsed.denominator)
   hours,remainder=divmod(seconds,3600)
   minutes,seconds=divmod(remainder,60)
   clock=f'{hours}:{minutes:02}:{seconds:02}' if hours else f'{minutes}:{seconds:02}'
   assert labels.count(clock)>=3, (km,clock,'missing from a printed strip')
 assert 'Predictor' not in text and 'Privacy' not in text and 'Create your printable' not in text
 spans=[s for b in page.get_text('dict')['blocks'] if 'lines' in b for l in b['lines'] for s in l['spans']]
 times=[s for s in spans if s['text']==case['goal'] and abs(s['size']-10)<0.15]
 labels=[s for s in spans if s['text']=='FINISH']
 assert len(times)>=3 and len(labels)==3
 assert all(abs(s['size']-8)<0.15 for s in labels)
 # Verify actual PDF text orientation, not just a CSS attribute or preview.
 finish_dirs=[l['dir'] for b in page.get_text('dict')['blocks'] if 'lines' in b for l in b['lines'] if any(s['text']=='FINISH' for s in l['spans'])]
 expected_dir=(0,-1) if case.get('reading')=='across' else (1,0)
 assert len(finish_dirs)==3 and all(abs(d[0]-expected_dir[0])<0.01 and abs(d[1]-expected_dir[1])<0.01 for d in finish_dirs), (case['file'],'reading direction',finish_dirs)
 for s in spans:
  x0,y0,x1,y1=s['bbox']; assert x0>=27 and y0>=27 and x1<=page.rect.width-27 and y1<=page.rect.height-27, (case['file'],s)
 # Calibration rule appears as a 50mm horizontal path in the real PDF.
 paths=[item for d in page.get_drawings() for item in d['items']]
 # Chromium represents a CSS border as a thin filled rectangle. Accept either encoding.
 rules=[(abs(i[2].x-i[1].x),abs(i[2].y-i[1].y)) for i in paths if i[0]=='l']
 rules += [(i[1].width,i[1].height) for i in paths if i[0]=='re']
 assert any(abs(width*25.4/72-50)<0.25 and height<=1 for width,height in rules), (case['file'],'calibration rule missing')
 page.get_pixmap(matrix=fitz.Matrix(1.3,1.3)).save(root/(case['file']+'.png'))
 results.append({'file':case['file'],'pages':1,'width_mm':w,'height_mm':h,'reading':case.get('reading','along'),'verified':True})
(root/'pdf-results.json').write_text(json.dumps(results,indent=2))
print(f'{len(results)} actual PDFs passed page count, paper dimensions, margins, copy count, fonts and calibration checks')

sheets=json.loads((root/'sheets.json').read_text())
assert len(sheets)==24
for case in sheets:
 with fitz.open(root/case['file']) as doc:
  assert len(doc)==1, case['file']
  page=doc[0]
  w,h=(297,210) if case['paper']=='a4' else (279.4,215.9)
  assert abs(page.rect.width*25.4/72-w)<0.5 and abs(page.rect.height*25.4/72-h)<0.5
  words=page.get_text('words')
  tokens=[word[4] for word in words]
  assert tokens.count('HALF')==tokens.count('FINISH')==1, case['file']
  assert all(t in tokens for t in case['expected']), case['file']
  assert all(x>=27 and y>=27 and r<=page.rect.width-27 and b<=page.rect.height-27
             for x,y,r,b,*_ in words), case['file']
print(f'{len(sheets)} detailed checkpoint PDFs passed page size, margins and elapsed time checks')
