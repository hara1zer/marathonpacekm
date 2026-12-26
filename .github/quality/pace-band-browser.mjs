// Development-only: actual Chromium layout, interaction and PDF verification.
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url);
const {chromium}=require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const root=path.resolve(new URL('../../',import.meta.url).pathname);
const output=process.env.QA_OUTPUT || '/tmp/pace-band-qa';
fs.mkdirSync(output,{recursive:true});
const server=http.createServer((req,res)=>{
 const pathname=decodeURIComponent(new URL(req.url,'http://localhost').pathname);
 let file=path.resolve(root,'.'+pathname);
 if(file!==root&&!file.startsWith(root+path.sep)){res.writeHead(403);return res.end();}
 if(fs.existsSync(file)&&fs.statSync(file).isDirectory())file=path.join(file,'index.html');
 if(!fs.existsSync(file)){res.writeHead(404);return res.end();}
 const mime={'.html':'text/html','.css':'text/css','.js':'text/javascript','.svg':'image/svg+xml','.pdf':'application/pdf'};
 res.setHeader('Content-Type',mime[path.extname(file)]||'application/octet-stream');
 fs.createReadStream(file).pipe(res);
});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const base='http://127.0.0.1:'+server.address().port;
const browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_PATH || undefined,args:JSON.parse(process.env.CHROMIUM_ARGS || '[]')});
const context=await browser.newContext({acceptDownloads:true,permissions:['clipboard-read','clipboard-write']});
await context.route('**/*',route=>new URL(route.request().url()).origin===base?route.continue():route.abort());
await context.addInitScript(()=>{
 localStorage.setItem('mpkm_analytics_choice_v1','allow');
 window.qaEvents=[];window.gtag=(...args)=>window.qaEvents.push(args);
 window.print=()=>{window.qaPrintRequested=true;};
});
const page=await context.newPage();
const errors=[];page.on('pageerror',e=>errors.push(e.message));
const report=[];const manifest=[];
const go=q=>page.goto(base+'/printable-pace-band/?'+q,{waitUntil:'load'});
const events=()=>page.evaluate(()=>window.qaEvents.filter(e=>e[0]==='event'));
const plans=[['marathon-km','h=3&m=30&s=0&unit=km&strategy=even','3:30:00'],['marathon-mi','h=4&m=0&s=0&unit=mi&strategy=even','4:00:00'],['half-km','distance=half&h=2&m=0&s=0&unit=km&strategy=even','2:00:00'],['half-mi','distance=half&h=2&m=0&s=0&unit=mi&strategy=even','2:00:00']];
const directions=['along','across'];
const checkContentFits=async()=>{
 const outside=await page.locator('#wristPreview .band-cell-content, #wristPreview .band-brand-content').evaluateAll(els=>els.filter(el=>{
  const a=el.getBoundingClientRect(),b=el.parentElement.getBoundingClientRect();
  return a.left<b.left-1||a.right>b.right+1||a.top<b.top-1||a.bottom>b.bottom+1;
 }).map(el=>el.textContent));
 assert.deepEqual(outside,[],'all rotated and standard content must fit inside its printed cell');
};
try {
 for(const width of [375,1280]){
  await page.setViewportSize({width,height:812});
  await page.goto(base+'/');
  await page.click('[data-preset="12600"]');
  await page.click('#band-link');
  await page.waitForURL('**/printable-pace-band/**');
  assert.deepEqual(await page.locator('#miniBand strong').allTextContents(),['24:53','1:45:00','3:30:00']);
  assert.equal(await page.locator('#wristPreview .band-time').last().textContent(),'3:30:00');
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  await page.screenshot({path:path.join(output,'entry-'+width+'.png')});
  await page.locator('#unit').press('Tab');
  for(const id of ['printBtn','downloadBtn']){
   assert.equal(await page.evaluate(()=>document.activeElement.id),id);
   await page.keyboard.press('Tab');
  }
  await page.locator('.advanced-options summary').press('Enter');
  await page.keyboard.press('Tab');
  assert.equal(await page.evaluate(()=>document.activeElement.id),'readingDirection');
  await page.check('input[value=half]');
  await page.selectOption('#unit','mi');
  await page.fill('#h','2');
  await page.fill('#m','0');
  assert.match(await page.locator('#miniBand').textContent(),/3 MI.*HALF1:00:00.*FINISH2:00:00/);
  assert.equal(await page.inputValue('#sheetDetail'),'key');
  await page.locator('#sheetDetail').press('End');
  assert.equal(await page.inputValue('#sheetDetail'),'all');
  await page.click('#printA4Btn');
  await page.waitForFunction(()=>window.qaPrintRequested);
  assert.equal(await page.locator('#checkpointPrint tbody tr').count(),15);
  assert.equal(await page.locator('#wristPreview .band-time').count(),6);
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  await page.click('#printBtn');
  assert.equal(await page.locator('body').getAttribute('data-print-layout'),'wrist');
 }
 const sheets=[];
 for(const [name,query,goal] of plans){
  for(const strategy of ['even','controlled','negative']){
   await go(query+'&sheet=all');
   await page.selectOption('#strategy',strategy);
   await page.click('.advanced-options > summary');
   const unit=name.endsWith('mi')?'mi':'km';
   const distance=name.startsWith('half')?21.0975:42.195;
   const steps=distance/(unit==='mi'?1.609344:1);
   const expected=await page.locator('#splitTableWrap tbody tr').evaluateAll(rows=>rows.map(r=>r.cells[2].textContent));
   assert.equal(expected.length,Math.floor(steps)+1);
   assert.equal(expected.at(-1),goal);
   const labels=expected.map((_,i)=>i===expected.length-1?'FINISH':(i+1)+' '+unit);
   const halfTime=await page.locator('#wristPreview .band-cell').filter({hasText:'HALF'}).locator('.band-time').textContent();
   expected.splice(Math.floor(steps/2),0,halfTime);
   labels.splice(Math.floor(steps/2),0,'HALF');
   for(const paper of ['a4','letter']){
    await page.selectOption('#paper',paper);
    await page.evaluate(()=>{window.qaPrintRequested=false;});
    await page.click('#printA4Btn');
    await page.waitForFunction(()=>window.qaPrintRequested);
    assert.deepEqual(await page.locator('#checkpointPrint tbody th').allTextContents(),labels);
    assert.deepEqual(await page.locator('#checkpointPrint tbody td').allTextContents(),expected);
    const file='sheet-'+[name,strategy,paper].join('-')+'.pdf';
    await page.pdf({path:path.join(output,file),preferCSSPageSize:true});
    sheets.push({file,paper,expected});
   }
  }
 }
 fs.writeFileSync(path.join(output,"sheets.json"),JSON.stringify(sheets));
 for(const [name,query,goal] of plans){
  for(const width of [1280,390,320]){
   await page.setViewportSize({width,height:900});await go(query);
   assert.equal((await events()).length,0,'initial rendering must not count as editing');
   assert.equal(await page.locator('input[name=distance]:checked').count(),1);
   await page.click('.advanced-options > summary');
   for(const reading of directions) for(const wrist of ['150','200']){
    await page.selectOption('#readingDirection',reading);
    await page.selectOption('#wristSize',wrist);
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),`${name} ${width}px page overflow`);
    const overflowing=await page.locator('#wristPreview .band-time, #wristPreview .band-distance').evaluateAll(els=>els.filter(el=>el.scrollWidth>el.clientWidth+1).map(el=>el.textContent));
    assert.deepEqual(overflowing,[],`${name} ${width}px checkpoint overflow`);
    await checkContentFits();
    assert.equal(await page.locator('#wristPreview .pace-band').getAttribute('data-reading'),reading);
    assert.equal(await page.locator('#printSheet .pace-band[data-reading="'+reading+'"]').count(),3);
   }
   assert.match(await page.locator('#wristPreview').innerText(),new RegExp(goal));
   assert.equal(await page.locator('.pace-conversion').getAttribute('open'),null);
   await page.locator('#printBtn').scrollIntoViewIfNeeded();
   await page.screenshot({path:path.join(output,`${name}-${width}.png`)});
   report.push(`${name} ${width}px, both directions and wrist sizes: passed`);
  }
  await page.setViewportSize({width:1280,height:900});
  for(const paper of ['a4','letter']) for(const wrist of ['150','200']) for(const reading of directions){
   await go(query);await page.click('.advanced-options > summary');await page.selectOption('#paper',paper);await page.selectOption('#wristSize',wrist);await page.selectOption('#readingDirection',reading);
   await page.click('#printBtn');await page.waitForFunction(()=>window.qaPrintRequested);
   await page.emulateMedia({media:'print'});
   const geometry=await page.evaluate(()=>{
    const rect=el=>{const r=el.getBoundingClientRect();return {width:r.width*25.4/96,height:r.height*25.4/96};};
    return {bands:[...document.querySelectorAll('#printSheet .pace-band')].map(rect),scale:rect(document.querySelector('.print-scale-line')),times:[...document.querySelectorAll('#printSheet .band-time')].map(el=>parseFloat(getComputedStyle(el).fontSize)*72/96),labels:[...document.querySelectorAll('#printSheet .band-distance')].map(el=>parseFloat(getComputedStyle(el).fontSize)*72/96),sheetHeight:rect(document.querySelector('#printSheet')).height,sheetDisplay:getComputedStyle(document.querySelector('#printSheet')).display};
   });
   assert.equal(geometry.bands.length,3);
   for(const r of geometry.bands){assert.ok(Math.abs(r.width-(Number(wrist)+24))<0.1);assert.ok(Math.abs(r.height-38)<0.1);}
   assert.ok(Math.abs(geometry.scale.width-50)<0.1);
   assert.ok(geometry.times.every(v=>Math.abs(v-10)<0.01));assert.ok(geometry.labels.every(v=>Math.abs(v-8)<0.01));
   assert.equal(geometry.sheetDisplay,'block','print bands must not fragment as flex items');
   assert.ok(geometry.sheetHeight<175,'print sheet leaves room for mobile printer margins');
   const file=`${name}-${paper}-${wrist}-${reading}.pdf`;
   await page.pdf({path:path.join(output,file),preferCSSPageSize:true,printBackground:true,displayHeaderFooter:false});
   manifest.push({file,paper,wrist:Number(wrist),goal,reading});
   await page.emulateMedia({media:'screen'});
  }
 }
 for(const query of ['h=4&m=0&s=0&strategy=controlled&start=5','h=4&m=0&s=0&style=neg&offset=1&reading=across']){
  await go(query);assert.equal(await page.locator('#printBtn').isEnabled(),true);
  const before=await page.locator('#wristPreview').innerHTML();
  await page.click('.advanced-options > summary');
  await page.click('#copyBtn');await page.waitForFunction(()=>document.querySelector('#status').textContent.includes('copied'));
  const url=await page.evaluate(()=>navigator.clipboard.readText());await page.goto(url);
  assert.equal(await page.locator('#wristPreview').innerHTML(),before);
 }
 await go('distance=half&h=2&m=0&s=0&unit=mi&strategy=negative&negative=0.7&paper=letter&wrist=150');
 assert.equal(await page.locator('input[name=distance]:checked').inputValue(),'half');
 assert.equal(await page.locator('#paper').inputValue(),'letter');
 assert.equal(await page.locator('#wristSize').inputValue(),'150');
 assert.equal(await page.locator('#printBtn').isEnabled(),true);
 await go('h=3&m=30&s=0&name=PrivateName&race=PrivateRace');
 await page.selectOption('#unit','mi');assert.equal(await page.locator('#h').inputValue(),'3');assert.equal(await page.locator('#m').inputValue(),'30');
 await page.fill('#s','60');await page.locator('#s').press('Tab');assert.equal(await page.locator('#printBtn').isEnabled(),false);
 await page.fill('#s','0');assert.equal(await page.locator('#printBtn').isEnabled(),true);
 await page.getByText('Calculate a goal from pace (optional)',{exact:true}).click();
 await page.fill('#paceS','60');assert.equal(await page.locator('#outputs').isVisible(),false);
 await page.fill('#paceS','30');assert.equal(await page.locator('#outputs').isVisible(),true);
 await page.selectOption('#strategy','negative');await page.fill('#negativeMargin','1.3');assert.equal(await page.locator('#printBtn').isEnabled(),false);
 await page.fill('#negativeMargin','2');assert.equal(await page.locator('#printBtn').isEnabled(),true);
 const download=page.waitForEvent('download');await page.click('#downloadBtn');const image=await download;
 assert.match(image.suggestedFilename(),/\.png$/);await image.saveAs(path.join(output,'phone-card.png'));
 const tracked=await events();assert.equal(tracked.filter(e=>e[1]==='pace_band_plan_ready').length,1);
 assert.ok(!JSON.stringify(tracked).match(/PrivateName|PrivateRace|\?h=|3:30|confirmed_print/));
 assert.equal(tracked.filter(e=>e[1]==='pace_band_phone_generation').length,1);
 // A four-hour rotated band must retain exact full-distance arithmetic.
 await go('h=4&m=0&s=0&reading=across');
 assert.deepEqual(await page.locator('#wristPreview .band-time').allTextContents(),['28:26','56:53','1:25:19','1:53:45','2:00:00','2:22:12','2:50:38','3:19:05','3:47:31','4:00:00']);
 await page.click('.advanced-options > summary');
 await page.click('#printA4Btn');
 assert.equal(await page.locator('body').getAttribute('data-print-layout'),'checkpoints');
 assert.match(await page.locator('#checkpointPrint').textContent(),/2:22:12/);
 await page.click('#printBtnInline');
 assert.equal(await page.locator('body').getAttribute('data-print-layout'),'wrist');
 // Old links and unknown direction values retain the default.
 await go('h=4&m=0&s=0&reading=unexpected');
 assert.equal(await page.locator('#readingDirection').inputValue(),'along');
 // Long goals and maximum-length optional names, including a narrow-screen check.
 await go('distance=half&h=24&m=59&s=59&unit=mi&name='+('W'.repeat(40))+'&race='+('W'.repeat(50)));
 assert.equal(await page.locator('#printBtn').isEnabled(),true,'supported long goal');
 await page.setViewportSize({width:320,height:900});
 assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
 await page.click('.advanced-options > summary');
 for(const reading of directions) for(const wrist of ['150','170','190','200']){
  await page.selectOption('#readingDirection',reading);await page.selectOption('#wristSize',wrist);
  await checkContentFits();
 }
 // Static fallback remains useful without JavaScript and has the same exact times.
 const noJS=await browser.newContext({javaScriptEnabled:false});
 await noJS.route('**/*',route=>new URL(route.request().url()).origin===base?route.continue():route.abort());
 const staticPage=await noJS.newPage();await staticPage.goto(base+'/printable-pace-band/');
 assert.deepEqual(await staticPage.locator('#wristPreview .band-time').allTextContents(),['28:26','56:53','1:25:19','1:53:45','2:00:00','2:22:12','2:50:38','3:19:05','3:47:31','4:00:00']);
 // The fixed guide download works at phone width without JavaScript or a print dialog.
 await staticPage.setViewportSize({width:320,height:900});
 await staticPage.goto(base+'/sub-4-marathon-pace-km/');
 const fixedPdfLink=staticPage.getByRole('link',{name:'Download sub-4 pace band (PDF)'});
 assert.ok(await fixedPdfLink.isVisible());
 assert.ok(await staticPage.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
 const fixedDownload=staticPage.waitForEvent('download');
 await fixedPdfLink.click();
 const fixedPdf=await fixedDownload;
 const fixedFile='sub-4-marathon-pace-band.pdf';
 assert.equal(fixedPdf.suggestedFilename(),fixedFile);
 await fixedPdf.saveAs(path.join(output,fixedFile));
 manifest.push({file:fixedFile,paper:'a4',wrist:170,goal:'3:59:59',reading:'along',fixedSub4:true});
 await noJS.close();
 // Editing the calculator updates the custom handoff, not the fixed download.
 await page.goto(base+'/sub-4-marathon-pace-km/');
 await page.fill('#m','58');
 await page.click('#calcBtn');
 const customUrl=new URL(await page.locator('[data-goal-band]').getAttribute('href'),base);
 assert.equal(customUrl.pathname,'/printable-pace-band/');
 assert.equal(customUrl.searchParams.get('m'),'58');
 assert.equal(await page.getByRole('link',{name:'Download sub-4 pace band (PDF)'}).getAttribute('href'),
   '/assets/original/sub-4-marathon-pace-band-v1.pdf');
 report.push('Sub-4 guide: fixed PDF download without JavaScript and editable generator handoff passed');
 assert.deepEqual(errors,[]);
 report.push('Legacy/new sharing, invalid/recovery, keyboard, PNG and analytics checks: passed');
 fs.writeFileSync(path.join(output,'manifest.json'),JSON.stringify(manifest,null,2));
 console.log(report.join('\n'));
} finally {
 fs.writeFileSync(path.join(output,'browser-results.json'),JSON.stringify({report,errors},null,2));
 await browser.close();await new Promise(resolve=>server.close(resolve));
}
