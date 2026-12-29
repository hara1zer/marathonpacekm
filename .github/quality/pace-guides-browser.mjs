// Integration coverage for the November references. Dependencies stay outside the site.
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url);
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const root=path.resolve(new URL('../../',import.meta.url).pathname);
const output=process.env.QA_OUTPUT||'/tmp/marathonpacekm-qa';fs.mkdirSync(output,{recursive:true});
const server=http.createServer((req,res)=>{
  let file=path.join(root,decodeURIComponent(new URL(req.url,'http://localhost').pathname));
  if(!file.startsWith(root+path.sep)){res.writeHead(403);return res.end();}
  if(fs.existsSync(file)&&fs.statSync(file).isDirectory())file=path.join(file,'index.html');
  if(!fs.existsSync(file)){res.writeHead(404);return res.end();}
  res.setHeader('Content-Type',({'.html':'text/html','.js':'text/javascript','.css':'text/css','.png':'image/png','.csv':'text/csv'})[path.extname(file)]||'application/octet-stream');
  fs.createReadStream(file).pipe(res);
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const base='http://127.0.0.1:'+server.address().port;
const browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_PATH||undefined,args:process.env.CHROMIUM_ARGS?JSON.parse(process.env.CHROMIUM_ARGS):[]});
const context=await browser.newContext({viewport:{width:1280,height:900}});
await context.route('**/*',r=>new URL(r.request().url()).hostname==='127.0.0.1'?r.continue():r.abort());
const page=await context.newPage(),errors=[],results=[];page.on('pageerror',e=>errors.push(e.message));
const go=route=>page.goto(base+route,{waitUntil:'load'});
const text=id=>page.locator('#'+id).innerText();
async function test(name,fn){try{await fn();results.push({name,pass:true});}catch(e){results.push({name,pass:false,error:e.message});}}
const half='/half-marathon-pace-chart/',track='/blog/400m-pace-chart/',taper='/blog/half-marathon-taper/',easy='/blog/easy-run-pace/';
try {
await test('Half-marathon inputs, exact distance, mile band handoff and invalid clearing',async()=>{
  await go(half);assert.match(await text('hc-summary'),/2:00:00 finish.*5:41.3\/km/);
  await page.fill('#hc-value','1:50:00');await page.selectOption('#hc-unit','mile');
  let url=new URL(await page.locator('#hc-band').getAttribute('href'),base);
  assert.equal(url.searchParams.get('distance'),'half');assert.equal(url.searchParams.get('unit'),'mi');assert.equal(url.searchParams.get('m'),'50');
  await page.fill('#hc-value','1:99:00');assert.equal(await page.locator('#hc-result').isVisible(),false);assert.equal(await page.locator('#hc-band').getAttribute('href'),null);
  await page.selectOption('#hc-mode','pace');await page.fill('#hc-value','6:00');
  assert.match(await text('hc-summary'),/^1:18:39 finish/);
  await page.selectOption('#hc-mode','finish');await page.fill('#hc-value','2:00:00');
  await page.locator('#hc-band').click();
  await page.waitForURL('**/printable-pace-band/**');
  assert.equal(await page.locator('input[name="distance"][value="half"]').isChecked(),true);
});
await test('Track conversion works in both pace units and backwards from a lap',async()=>{
  await go(track);await page.selectOption('#track-mode','lap');await page.fill('#track-value','1:50');
  assert.match(await text('track-summary'),/4:35.0\/km.*7:22.6\/mile/);
  assert.match(await text('track-times'),/1,600 m\s+7:20.0/);
  await page.selectOption('#track-mode','mile');await page.fill('#track-value','8:00');assert.match(await text('track-summary'),/1:59.3 per 400 m/);
  await page.fill('#track-value','5:99');assert.equal(await page.locator('#track-result').isVisible(),false);
});
await test('Track repeats include only intervening rests and clear invalid results',async()=>{
  await go(track);
  const print=page.locator('[data-pace-print="#calculator"]');
  await page.selectOption('#track-plan','repeats');
  assert.equal(await text('track-rep-time'),'2:00');
  assert.equal(await text('track-fast-distance'),'2.4 km');
  assert.equal(await text('track-fast-time'),'12:00');
  assert.equal(await text('track-total'),'17:00');
  assert.match(await text('track-rest'),/5 × 1:00 = 5:00/);
  await page.selectOption('#track-mode','mile');
  assert.equal(await text('track-total'),'17:00');
  await page.fill('#track-value','8:00');
  assert.equal(await text('track-total'),'16:55.8');
  assert.equal(await text('track-fast-miles'),'1.491 mi');
  await page.selectOption('#track-mode','lap');await page.fill('#track-value','1:50');
  await page.fill('#track-distance','1000');await page.fill('#track-count','3');await page.fill('#track-recovery','45');
  assert.equal(await text('track-laps'),'2 × 400 m in 1:50 each, then 200 m in 0:55');
  assert.equal(await text('track-total'),'15:15');
  await page.fill('#track-count','1');await page.fill('#track-distance','200');
  assert.equal(await text('track-laps'),'200 m in 0:55');assert.equal(await text('track-total'),'0:55');
  await page.fill('#track-count','2');await page.fill('#track-recovery','0');
  assert.equal(await text('track-total'),'1:50');
  for(const [id,bad] of [['value','2:60'],['distance',''],['recovery','-1'],['count','1.5'],['count','0']]){
    const field=page.locator('#track-'+id),original=await field.inputValue();
    await field.fill(bad);await page.locator('#track-submit').press('Enter');
    assert.equal(await field.getAttribute('aria-invalid'),'true');
    assert.ok(await print.isDisabled());assert.ok(await page.locator('#track-result').isHidden());
    await field.fill(original);
  }
  await page.fill('#track-count','0');await page.selectOption('#track-plan','splits');
  assert.ok(await page.locator('#track-splits').isVisible());assert.ok(await print.isEnabled());
});
await test('Taper day totals add up; miles, race-day distance and zero shares remain distinct',async()=>{
  await go(taper);assert.match(await text('ht-summary'),/^20.0 km/);assert.match(await text('ht-days'),/6.7 km/);assert.match(await text('ht-total'),/41.1 km/);
  await page.selectOption('#ht-unit','miles');await page.fill('#ht-warmup','1');assert.match(await text('ht-total'),/13.1094 miles race = 34.1 miles/);
  for(const id of ['ht-day-5','ht-day-3','ht-day-1'])await page.fill('#'+id,'0');
  assert.equal(await page.locator('#ht-result').isVisible(),false);
  await page.fill('#ht-day-5','1');assert.equal(await page.locator('#ht-result').isVisible(),true);
  await page.fill('#ht-baseline','');assert.equal(await page.locator('#ht-result').isVisible(),false);
});
await test('The embedded run-walk guide uses the same component and arithmetic as the goal page',async()=>{
  for(const route of ['/blog/run-walk-marathon-pacing/','/5-00-marathon-pace-km/']){
    await go(route);assert.equal(await text('rw-running-pace'),'6:46.2 / km');
    await page.fill('#rw-stops','0');await page.locator('#run-walk-form button[type="submit"]').click();
    assert.equal(await text('rw-running-pace'),'6:53.3 / km');
    await page.fill('#rw-run','');assert.equal(await page.locator('#rw-output').isVisible(),false);
  }
});
await test('Run-walk schedule agrees with the guide for a four-hour target',async()=>{
  await go('/blog/run-walk-marathon-pacing/');
  await page.fill('#h','4');
  await page.locator('#run-walk-form button[type="submit"]').click();
  assert.equal(await text('rw-running-pace'),'5:18.8 / km');
  const plan=await page.evaluate(()=>window.MPKMRunWalk.schedule({
    target:14400,run:540,walk:60,walkingPace:600,stops:[{km:20,seconds:300}]
  }));
  assert.equal(plan.runningPace.toFixed(1),'318.8');
  const stop=plan.rows.find(row=>row.km===20);
  assert.equal(stop.departure-stop.arrival,300);
  assert.equal(plan.rows.at(-1).arrival,14400);
});
await test('Custom run-walk arrivals stay consistent through preview, paper, sharing and phone',async()=>{
  for(const width of [375,1280]){
    await page.setViewportSize({width,height:850});
    await go('/blog/run-walk-marathon-pacing/');
    await page.fill('#h','4');
    const link=page.locator('#rw-band');
    await page.locator('#rw-list input').nth(1).fill('60');
    assert.equal(await link.getAttribute('href'),null);
    assert.equal(await link.isVisible(),false);
    await page.locator('#rw-list input').nth(1).fill('300');
    await link.scrollIntoViewIfNeeded();
    await page.screenshot({path:path.join(output,'guide-band-'+width+'.png')});
    await link.click();
    await page.waitForURL('**/printable-pace-band/**');
    await page.evaluate(()=>{window.print=()=>window.printed=true;});
    assert.equal(await page.inputValue('#strategy'),'runwalk');
    assert.match(await text('intervalDetails'),/20 km: arrive 1:51:26, leave 1:56:26/);
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    await page.screenshot({path:path.join(output,'custom-'+width+'.png')});
    const times=['1:23:27','1:51:26','2:02:16','2:23:56','4:00:00'];
    for(const id of ['wristPreview','phonePreview','printBand1','printBand2','printBand3']){
      const content=await page.locator('#'+id).textContent();
      for(const t of times) assert.ok(content.includes(t),id+' '+t);
    }
    await page.click('#printBtn');
    await page.waitForFunction(()=>window.printed);
    await page.pdf({path:path.join(output,'custom-'+width+'.pdf'),preferCSSPageSize:true});
    await page.click('.advanced-options summary');
    for(const detail of ['key','all']){
      await page.selectOption('#sheetDetail',detail);
      await page.click('#printA4Btn');
      const sheet=await page.locator('#checkpointPrint').textContent();
      for(const t of times) assert.ok(sheet.includes(t),detail+' '+t);
      await page.pdf({path:path.join(output,'custom-'+width+'-'+detail+'.pdf'),preferCSSPageSize:true});
    }
    const download=page.waitForEvent('download');
    await page.click('#downloadBtn');
    await (await download).saveAs(path.join(output,'card-'+width+'.png'));
    await page.fill('#m','10');
    assert.match(await text('miniBand'),/4:10:00/);
    await page.selectOption('#unit','mi');
    assert.match(await text('phonePreview'),/3 MI/);
    await page.click('#printA4Btn');
    assert.match(await page.locator('#checkpointPrint').textContent(),/4:10:00/);
    const changed=page.waitForEvent('download');
    await page.click('#downloadBtn');
    await (await changed).saveAs(path.join(output,'changed-'+width+'.png'));
    const share=await page.locator('#embedCode').evaluate(el=>new DOMParser().parseFromString(el.value,'text/html').querySelector('iframe').src);
    await page.goto(share);
    assert.equal(await page.inputValue('#strategy'),'runwalk');
    assert.match(await text('intervalDetails'),/20 km/);
    await page.click('#editIntervals');
    await page.waitForURL('**/blog/run-walk-marathon-pacing/**');
    assert.equal(await page.inputValue('#m'),'10');
    assert.equal(await page.inputValue('#rw-unit'),'mi');
    await page.click('#rw-add');
    const stops=page.locator('#rw-list input');
    await stops.nth(1).fill('120');
    await stops.nth(2).fill('30');
    await stops.nth(3).fill('180');
    assert.deepEqual(new URL(await link.getAttribute('href'),base).searchParams.getAll('stop'),['20:120','30:180']);
    await stops.nth(2).fill('43');
    assert.equal(await link.getAttribute('href'),null);
    await page.getByRole('button',{name:'Remove stop 2'}).click();
    await page.fill('#rw-stops','0');
    await link.click();
    await page.waitForURL('**/printable-pace-band/**');
    assert.match(await text('intervalDetails'),/No stops/);
    await go('/printable-pace-band/?h=4&m=0&s=0&unit=km&strategy=even');
    assert.equal(await page.inputValue('#strategy'),'even');
    assert.match(await text('miniBand'),/2:00:00/);
  }
});
await test('Existing mile reference converts direct pace and clears invalid output',async()=>{
  await go('/marathon-pace-chart-min-per-mile/');assert.equal(await text('pc-summary'),'5:00.0 /km = 8:02.8 /mile');
  await page.selectOption('#pc-unit','mile');await page.fill('#pc-value','8:00');assert.equal(await text('pc-summary'),'4:58.3 /km = 8:00.0 /mile');
  await page.fill('#pc-value','');assert.equal(await page.locator('#pc-result').isVisible(),false);
});
await test('Reference events retain consent gating and send no entered values',async()=>{
  await go(half);await page.evaluate(()=>{window.print=()=>{};});
  await page.locator('#half-chart-form button[type="submit"]').click();
  assert.equal(await page.evaluate(()=>(window.dataLayer||[]).filter(x=>x[0]==='event').length),0);
  await page.getByRole('button',{name:'Allow analytics',exact:true}).click();
  await page.locator('#half-chart-form button[type="submit"]').click();
  await page.locator('[data-pace-print="#chart"]').click();
  const events=await page.evaluate(()=>(window.dataLayer||[]).filter(x=>x[0]==='event').map(x=>[x[1],x[2]]));
  assert.ok(events.some(x=>x[0]==='pace_calculator_calculate'));
  assert.ok(events.some(x=>x[0]==='pace_reference_print'));
  for(const [,params] of events){assert.deepEqual(Object.keys(params),['page_location']);assert.equal(params.page_location,base+half);}
});
await test('Repeat mode counts explicit valid actions once and excludes inputs',async()=>{
  await go(track+'?private=example');await page.evaluate(()=>{window.print=()=>{};});
  await page.selectOption('#track-plan','repeats');await page.fill('#track-count','0');
  await page.locator('#track-submit').press('Enter');await page.fill('#track-count','6');
  const events=()=>page.evaluate(()=>(window.dataLayer||[]).filter(x=>x[0]==='event').map(x=>[x[1],x[2]]));
  assert.deepEqual(await events(),[]);
  await page.locator('#track-submit').press('Enter');
  await page.locator('[data-pace-print="#calculator"]').click();
  assert.deepEqual(await events(),['pace_calculator_calculate','pace_reference_print'].map(name=>[name,{page_location:base+track}]));
});
const singles='/norwegian-singles-workouts/';
await test('Choose a displayed estimate, edit a timed session and print without sending inputs',async()=>{
  await go('/sub-threshold-pace-calculator/');
  const calculate=page.locator('#threshold-calculator button[type="submit"]');
  await calculate.click();
  assert.equal(await text('pace-range'),'4:42 to 4:50');
  for(const target of ['conservative','moderate','advanced']){
    const link=new URL(await page.locator('[data-target="'+target+'"]').evaluate(a=>a.href));
    assert.equal(link.search,'');
    assert.equal(link.hash,'#workout-builder?'+new URLSearchParams({target,pace:await text('pace-'+target)}));
  }
  await page.fill('#minutes','46');assert.ok(await page.locator('#workout-options').isHidden());
  await page.fill('#minutes','45');await calculate.click();
  await page.locator('[data-target="moderate"]').press('Enter');
  await page.waitForURL(base+singles+'#workout-builder*');
  await page.evaluate(()=>{window.print=()=>{};});
  const print=page.locator('[data-pace-print="#workout-builder"]'),submit=page.locator('#singles-form [type=submit]');
  const events=()=>page.evaluate(()=>(window.dataLayer||[]).filter(x=>x[0]==='event').map(x=>[x[1],x[2]]));
  assert.equal(await text('singles-set'),'3 × 5 min at 4:46/km');
  assert.match(await text('singles-source'),/Moderate/);
  assert.equal(await text('singles-lap'),'1:54.4');
  assert.match(await text('singles-distance'),/2 laps \+ 249 m/);
  await page.fill('#singles-pace','5:60');await submit.click();
  assert.ok(await print.isDisabled());assert.ok(await page.locator('#singles-result').isHidden());
  await page.fill('#singles-pace','5:00');await page.fill('#singles-count','4');
  await page.fill('#singles-duration','2.5');await page.fill('#singles-rest','45');
  assert.equal(await text('singles-total'),'12:15');
  await page.locator('[data-minutes="7"]').press('Enter');
  assert.equal(await text('singles-set'),'3 × 7 min at 5:00/km');assert.equal(await text('singles-total'),'22:30');
  await page.fill('#singles-rest','60');assert.equal(await text('singles-total'),'23:00');
  await page.locator('[data-minutes="5"]').press('Enter');
  assert.equal(await text('singles-source'),'Pace entered by you');
  assert.equal(await text('singles-work'),'15:00');assert.equal(await text('singles-total'),'17:00');
  assert.deepEqual(await events(),[]);
  await submit.click();await print.click();
  assert.deepEqual(await events(),['pace_calculator_calculate','pace_reference_print'].map(name=>[name,{page_location:base+singles}]));
});
await test('New references work at phone/tablet widths and retain accessible controls',async()=>{
  const axe=fs.readFileSync(path.join(process.env.AXE_MODULE||require.resolve('axe-core/package.json').replace(/package.json$/,''),'axe.min.js'),'utf8');
  for(const route of [half,track,taper,easy,singles]){
    for(const width of [320,390,768,1280]){
      await page.setViewportSize({width,height:900});await go(route);
      if(route===track)await page.selectOption('#track-plan','repeats');
      assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth+1),true,route+' '+width);
    }
    await page.addScriptTag({content:axe});
    const violations=await page.evaluate(async()=> (await axe.run(document.querySelector('main'),{runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21a','wcag21aa']}})).violations.map(v=>v.id));
    assert.deepEqual(violations,[],route);
  }
});
await test('Static fallbacks retain charts and hide unavailable forms',async()=>{
  const nojs=await browser.newContext({javaScriptEnabled:false,viewport:{width:390,height:844}});
  await nojs.route('**/*',r=>new URL(r.request().url()).hostname==='127.0.0.1'?r.continue():r.abort());
  const p=await nojs.newPage();
  for(const [route,count] of [[half,28],[track,21]]){
    await p.goto(base+route);assert.equal(await p.locator('#chart tbody tr').count(),count);assert.equal(await p.locator('form').isVisible(),false);
  }
  await p.goto(base+singles);assert.ok(await p.locator('#singles-form').isHidden());
  assert.equal(await p.locator('#singles-total').innerText(),'17:00');
  await nojs.close();
});
await test('Actual PDFs retain the selected chart or record without clipping',async()=>{
  await page.setViewportSize({width:1280,height:900});
  for(const [route,target,name] of [[half,'#chart','half-chart'],[track,'#chart','track-chart'],[track,'#calculator','track-session'],[taper,'#planner','half-taper'],[easy,'#record','easy-record'],[singles,'#workout-builder','singles']]){
    await go(route);await page.evaluate(()=>{window.print=()=>{};});
    if(name==='track-session')await page.selectOption('#track-plan','repeats');
    await page.locator('[data-pace-print="'+target+'"]').click();
    assert.equal(await page.locator(target).evaluate(e=>e.classList.contains('print-target')),true);
    await page.pdf({path:path.join(output,'reference-'+name+'.pdf'),format:'A4',printBackground:true,margin:{top:'10mm',bottom:'10mm',left:'10mm',right:'10mm'}});
    await page.screenshot({path:path.join(output,'reference-'+name+'.png'),fullPage:false});
  }
});
assert.deepEqual(errors,[],'Browser JavaScript errors');
} finally {
  fs.writeFileSync(path.join(output,'pace-guides-results.json'),JSON.stringify({results,errors},null,2));
  await browser.close();await new Promise(r=>server.close(r));
}
console.log(JSON.stringify(results,null,2));
if(results.some(x=>!x.pass))process.exitCode=1;
