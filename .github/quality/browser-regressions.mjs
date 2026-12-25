import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url);
const {chromium:pw}=require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const root=path.resolve(new URL('../../',import.meta.url).pathname);
const output=process.env.QA_OUTPUT || '/tmp/marathonpacekm-qa';fs.mkdirSync(output,{recursive:true});
const redirects=fs.readFileSync(root+'/_redirects','utf8').split('\n').filter(x=>x.trim()&&!x.startsWith('#')).map(x=>x.trim().split(/\s+/));
const server=http.createServer((req,res)=>{
  const u=new URL(req.url,'http://localhost');const pathname=decodeURIComponent(u.pathname);
  const redirect=redirects.find(x=>x[0]===pathname);
  if(redirect){res.writeHead(Number(redirect[2]),{location:redirect[1]});return res.end();}
  let target=path.join(root,pathname);if(!target.startsWith(root)) {res.writeHead(403);return res.end();}
  if(fs.existsSync(target)&&fs.statSync(target).isDirectory()) target=path.join(target,'index.html');
  let status=200;if(!fs.existsSync(target)){status=404;target=root+'/404.html';}
  const ext=path.extname(target);const mime={'.html':'text/html','.js':'text/javascript','.css':'text/css','.svg':'image/svg+xml','.png':'image/png','.xml':'application/xml','.txt':'text/plain','.ico':'image/x-icon'}[ext]||'application/octet-stream';
  res.setHeader('Content-Type',mime+'; charset=utf-8');
  if(!pathname.startsWith('/printable-pace-band/'))res.setHeader('X-Frame-Options','DENY');
  res.writeHead(status);fs.createReadStream(target).pipe(res);
});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const base='http://127.0.0.1:'+server.address().port;
const browser=await pw.launch({headless:true,executablePath:process.env.CHROMIUM_PATH || undefined,args:process.env.CHROMIUM_ARGS ? JSON.parse(process.env.CHROMIUM_ARGS) : []});
import assert from 'node:assert/strict';
const context=await browser.newContext({viewport:{width:1280,height:900},timezoneId:'Australia/Melbourne',acceptDownloads:true});
await context.route('**/*',r=>new URL(r.request().url()).hostname==='127.0.0.1'?r.continue():r.abort());
const page=await context.newPage();page.setDefaultTimeout(5000);const results=[];const errors=[];page.on('pageerror',e=>errors.push(e.message));
const go=route=>page.goto(base+route,{waitUntil:'domcontentloaded'});
const text=id=>page.locator('#'+id).innerText();
const values=async obj=>page.evaluate(obj=>{for(const [id,v] of Object.entries(obj)){let el=document.getElementById(id);el.value=v;el.dispatchEvent(new Event('input',{bubbles:true}));el.dispatchEvent(new Event('change',{bubbles:true}));}},obj);
async function test(name,fn){try{await fn();results.push({name,pass:true});}catch(e){results.push({name,pass:false,error:e.message});}}
try{
await test('Retired pace-band presets redirect and restore all eight exact goals',async()=>{
 const presets={'3-00':[3,0,0],'3-15':[3,15,0],'3-30':[3,30,0],'3-45':[3,45,0],'4-00':[4,0,0],'4-30':[4,30,0],'5-00':[5,0,0],'sub-4':[3,59,59]};
 for(const [slug,goal] of Object.entries(presets)){
  for(const suffix of ['','/','/index.html']){
   const response=await context.request.get(base+'/pace-band/'+slug+suffix,{maxRedirects:0});
   assert.equal(response.status(),301);
  }
  await go('/pace-band/'+slug+'/');
  assert.equal(new URL(page.url()).pathname,'/printable-pace-band/');
  assert.deepEqual(await page.locator('#h,#m,#s').evaluateAll(inputs=>inputs.map(input=>Number(input.value))),goal);
  assert.equal(await page.locator('#unit').inputValue(),'km');
  assert.equal(await page.locator('#strategy').inputValue(),'even');
  const finish=goal[0]+':'+String(goal[1]).padStart(2,'0')+':'+String(goal[2]).padStart(2,'0');
  assert.match(await text('wristPreview'),new RegExp(finish));
  assert.equal(await page.locator('link[rel=canonical]').getAttribute('href'),'https://marathonpacekm.com/printable-pace-band/');
  await go('/'+slug+'-marathon-pace-km/');
  assert.ok(await page.locator('a[href="/assets/original/checkpoint-'+slug+'.svg"]').isVisible(),'retained reference card is visible on the goal guide');
 }
 await go('/pace-band/3:15/');assert.equal(await page.locator('#m').inputValue(),'15');
});
await test('Homepage full marathon, mile conversion and invalid input',async()=>{
 await go('/');assert.match(await text('result-km'),/5:41/);assert.match(await text('result-mi'),/9:09/);
 await page.locator('details').filter({has:page.locator('#split-unit')}).locator('summary').click();await page.selectOption('#split-unit','mi');assert.match(await text('splits-body'),/4:00:00/);
 await values({m:60});await page.click('#calcBtn');assert.ok(await page.locator('#input-error').isVisible());
 await page.click('#resetBtn');await page.selectOption('#dist','5');await page.click('#calcBtn');
 const rows=await page.locator('#splits-body tr').count();assert.equal(rows,5);
});
await test('Homepage CSV export',async()=>{await go('/');const d=page.waitForEvent('download');await page.click('#download-btn');const download=await d;assert.match(download.suggestedFilename(),/\.csv$/);const stream=await download.createReadStream();let csv='';for await(const b of stream)csv+=b;assert.match(csv,/4:00:00/);});
await test('Fueling actual scheduled intake and drinks-only case',async()=>{
 await go('/marathon-fueling-calculator/');assert.equal((await text('outPlannedGels')).trim(),'9');assert.match(await text('actualIntake'),/56.3/);
 await page.check('#useDrink');await values({drinkCarbs:80,drinkServings:1});await page.click('#calculateBtn');assert.equal((await text('outPlannedGels')).trim(),'0');
 await values({gelCarbs:''});await page.click('#calculateBtn');assert.ok(await page.locator('#fuelError').isVisible());assert.ok(await page.locator('#copyPlanBtn').isDisabled());
});
await test('Predictor Riegel scenarios and invalid seconds',async()=>{
 await go('/marathon-time-predictor/');await values({rh:1,rm:50,rs:57});await page.click('#calcBtn');let out=await text('results');
 for(const time of ['3:51:30','3:54:30','3:58:00'])assert.ok(out.includes(time),out);
 await values({wk:100,lr:35});await page.click('#calcBtn');for(const time of ['3:51:30','3:54:30','3:58:00'])assert.ok((await text('results')).includes(time));
 await values({rs:60});await page.click('#calcBtn');assert.match(await text('results'),/valid|whole|59/i);
});
await test('Planner includes zero weeks and rejects absent baseline/injury',async()=>{
 await go('/monthly-training-plan/');await page.click('#btnLoadDemo');await values({w1:60,w2:0,w3:60,w4:0});await page.click('#btnGenerate');
 const state=await page.evaluate(()=>JSON.parse(localStorage.getItem('mpkm_marathonplanner_v1')));assert.equal(state.avg4,30,JSON.stringify(state));
 assert.ok((await page.locator('#tableBody tr').count())>0);
 await values({w1:0,w3:0});await page.click('#btnGenerate');assert.match(await text('previewSubtitle'),/zero weeks/);
 await values({w1:60,injuryStatus:'red'});await page.click('#btnGenerate');assert.match(await text('previewSubtitle'),/individual assessment/);
});
await test('Condition adjuster normal/hot and invalid fields',async()=>{
 await go('/race-conditions-pace-adjuster/');await page.click('#calcBtn');const normal=await text('results');assert.match(normal,/4:/);
 await values({tempC:32});await page.click('#calcBtn');assert.notEqual(await text('results'),normal);
 await values({m:60});await page.click('#calcBtn');assert.match(await text('results'),/valid values/);
});
await test('Pace band strategies preserve finish and A4 print/PNG work',async()=>{
 await go('/printable-pace-band/?h=4&m=0&s=0&strategy=even');
 for(const strategy of ['even','controlled','negative']){await page.selectOption('#strategy',strategy);assert.match(await page.locator('#outputs').innerText(),/4:00:00|4:00/);}
 await page.getByText('Share, checkpoint sheet and optional details',{exact:true}).click();
 await page.evaluate(()=>{window.print=()=>window.printed=true;});await page.click('#printA4Btn');await page.waitForTimeout(100);assert.equal(await page.evaluate(()=>document.body.dataset.printLayout),'checkpoints');assert.ok(await page.evaluate(()=>window.printed));assert.match(await text('checkpointPrint'),/4:00:00/);
 await page.pdf({path:output+'/checkpoint-a4.pdf',format:'A4'});
 await page.click('#printBtn');assert.equal(await page.evaluate(()=>document.body.dataset.printLayout),'wrist');await page.pdf({path:output+'/wrist-band.pdf',format:'A4'});
 const d=page.waitForEvent('download');await page.click('#downloadBtn');assert.match((await d).suggestedFilename(),/\.png$/);
});
await test('Pace-band cumulative segments, units and invalid input',async()=>{
 await go('/printable-pace-band/?h=3&m=59&s=59&strategy=even');
 for(const unit of ['km','mi'])for(const strategy of ['even','controlled','negative']){
  await page.selectOption('#unit',unit);await page.selectOption('#strategy',strategy);
  const rows=await page.locator('#splitTableWrap tbody tr').allTextContents();assert.ok(rows.length>25);
  const cells=await page.locator('#splitTableWrap tbody tr').evaluateAll(rows=>rows.map(r=>[...r.cells].map(c=>c.textContent.trim())));
  const seconds=s=>s.split(':').reduce((a,b)=>a*60+Number(b),0);
  assert.equal(seconds(cells.at(-1).at(-1)),14399);
  assert.equal(cells.reduce((a,r)=>a+seconds(r[1]),0),14399);
 }
 await values({m:60});assert.ok(await page.locator('#outputs').isHidden());assert.match(await text('goalError'),/valid/);assert.equal(await page.locator('#m').getAttribute('aria-invalid'),'true');
});
await test('Shared calculator exact 5 km and invalid minutes',async()=>{
 await go('/3-00-marathon-pace-km/');await values({dist:5,h:0,m:25,s:0});await page.click('#calcBtn');
 assert.match(await text('results'),/25:00/);assert.equal(await page.locator('#results table').last().locator('tbody tr').count(),5);
 await values({m:60});await page.click('#calcBtn');assert.match(await text('results'),/whole hours/);
});
await test('Standalone calculator halfway for shorter races',async()=>{
 await go('/marathon-pace-calculator/');await values({dist:5,h:0,m:25,s:0});await page.click('#calcBtn');assert.match(await text('results'),/12:30/);
 await values({m:60});await page.click('#calcBtn');assert.match(await text('results'),/valid whole/);
});
await test('All 20 goal pages: defaults, KM/mile maths, edited bands and invalid input',async()=>{
 const inventory=JSON.parse(fs.readFileSync(root+'/.github/quality/goal-page-baseline.json','utf8'));
 const clock=total=>{const t=Math.round(total);return `${Math.floor(t/3600)}:${String(Math.floor(t/60)%60).padStart(2,'0')}:${String(t%60).padStart(2,'0')}`;};
 const pace=(seconds,tenth=false)=>{const rounded=tenth?Math.round(seconds*10)/10:Math.round(seconds);return `${Math.floor(rounded/60)}:${(rounded%60).toFixed(tenth?1:0).padStart(tenth?4:2,'0')}`;};
 for(const slug of Object.keys(inventory)){
  try {
  await go('/'+slug+'/');await page.click('#calcBtn');
  const fields=await page.evaluate(()=>['h','m','s'].map(id=>Number(document.getElementById(id).value)));
  const total=fields[0]*3600+fields[1]*60+fields[2];
  const expected=slug.startsWith('sub-4')?14399:Number(slug[0])*3600+Number(slug.slice(2,4))*60;
  assert.equal(total,expected,slug+' default target');
  const modern=await page.locator('#result-km').count();
  if(modern){
   assert.equal(await text('result-km'),pace(total/42.195,true),slug+' KM');
   assert.equal(await text('result-mi'),pace(total/42.195*1.609344,true),slug+' mile');
   assert.ok((await text('key-splits-body')).includes(clock(total/2)),slug+' halfway');
   assert.ok((await text('key-splits-body')).includes(clock(total)),slug+' finish');
  }else{
   const result=await text('results');
   for(const expected of [pace(total/42.195),clock(total/2),clock(total)]) assert.ok(result.includes(expected),slug+' '+expected);
   if(!await page.locator('script[src^="/assets/app.js"]').count()) assert.ok(result.includes(pace(total/42.195*1.609344)),slug+' mile');
  }
  const band=page.locator('[data-current-band],[data-goal-band],#generator-link').first();
  assert.equal(new URL(await band.getAttribute('href'),base).pathname,'/printable-pace-band/',slug+' band');
  await values({h:4,m:12,s:34});await page.click('#calcBtn');
  const url=new URL(await band.getAttribute('href'),base);
  assert.equal(url.searchParams.get('h'),'4',slug);assert.equal(url.searchParams.get('m'),'12',slug);assert.equal(url.searchParams.get('s'),'34',slug);
  for(const invalid of [{m:60},{m:''},{m:30.5},{h:24},{s:-1}]){
   await values({h:4,m:12,s:34,...invalid});await page.click('#calcBtn');
   const id=Object.keys(invalid)[0];
   assert.equal(await page.locator('#'+id).inputValue(),String(invalid[id]),slug+' must not silently change invalid '+id);
   assert.equal(await band.getAttribute('href'),null,slug+' invalid goal cannot be exported');
   assert.ok(await page.locator('#calculator [role=alert]').isVisible(),slug+' validation '+JSON.stringify(invalid));
  }
  } catch(error) {
   const details=await page.locator('#calcBtn').evaluate(el=>({print:matchMedia('print').matches,ancestors:[el,el.parentElement,el.parentElement.parentElement].map(x=>({tag:x.tagName,id:x.id,classes:x.className,display:getComputedStyle(x).display,box:x.getBoundingClientRect().toJSON()}))}));
   throw new Error(slug+': '+error.message+' '+JSON.stringify(details));
  }
 }
});
await test('Five priority decisions and goal controls fit 320px phones',async()=>{
 await page.setViewportSize({width:320,height:800});
 for(const [goal,decision] of [['3-30','late-race-decision'],['4-30','worked-plan'],['3-50','race-strategy'],['sub-4','goal-fit'],['4-00','how-to-race']]){
  await go('/'+goal+'-marathon-pace-km/');
  if(await page.getByRole('button',{name:'Decline',exact:true}).isVisible()) await page.getByRole('button',{name:'Decline',exact:true}).click();
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2),goal+' horizontal overflow');
  assert.ok(await page.locator('#calculator').isVisible(),goal+' calculator');
  assert.ok(await page.locator('#'+decision).isVisible(),goal+' practical decision');
  await page.screenshot({path:output+'/'+goal+'-goal-320.png',fullPage:true});
  await page.locator('#'+decision).screenshot({path:output+'/'+goal+'-decision-320.png'});
 }
 await page.setViewportSize({width:1280,height:900});
});
await test('Planner calendar export preserves local dates',async()=>{
 await go('/monthly-training-plan/');await page.click('#btnLoadDemo');await page.click('#btnGenerate');
 const d=page.waitForEvent('download');await page.click('#btnIcs');const download=await d;assert.match(download.suggestedFilename(),/\.ics$/);
 const stream=await download.createReadStream();let ics='';for await(const b of stream)ics+=b;assert.match(ics,/BEGIN:VCALENDAR/);assert.match(ics,/DTSTART;VALUE=DATE:\d{8}/);
});
await test('Article predictor scenarios and ordered range',async()=>{
 for(const [slug,inputs,expected] of [
  ['marathon-pace-from-5k',{t5:'25:00',exp:'1.06'},'3:59:47'],
  ['marathon-pace-from-10k',{t10:'50:00',exp:'1.05'},'3:46:43'],
  ['half-marathon-to-marathon-pace',{thm:'1:45:00',mode:'bal'},'3:38:55'],
  ['race-time-predictor-marathon',{thm:'1:45:00'},'3:38:10']
 ]) {
  await go('/blog/'+slug+'/');await values(inputs);await page.click('#calc');
  const out=await text('out');assert.ok(out.includes(expected),out);
  if(slug==='marathon-pace-from-5k')assert.match(out,/3:59:47 – 4:10:14/);
 }
});
await test('Personal articles preserve identity, dates and discovery links',async()=>{
 const studies=JSON.parse(fs.readFileSync(root+'/.github/quality/running-lab-studies.json','utf8')).studies;
 const articles=[
  ['/blog/rebuilding-after-sydney-marathon/','Personal training intentions'],
  ['/blog/marathon-fueling-experiments/','Personal experience, not a product ranking'],
  ['/blog/sydney-marathon-2026-personal-review/','Personal race review']
 ];
 const titles=[];
 for(const [route,byline] of articles){
  const study=studies.find(item=>item.url===route);
  await go(route);
  const data=await page.evaluate(()=>{
   const schemas=[...document.querySelectorAll('script[type="application/ld+json"]')].flatMap(s=>{const d=JSON.parse(s.textContent);return d['@graph']||[d];});
   return {
    h1:document.querySelector('h1').textContent.trim(),
    title:document.title,
    description:document.querySelector('meta[name="description"]').content,
    ogTitle:document.querySelector('meta[property="og:title"]').content,
    twitterTitle:document.querySelector('meta[name="twitter:title"]').content,
    canonical:document.querySelector('link[rel="canonical"]').href,
    article:schemas.find(s=>s['@type']==='Article')
   };
  });
  assert.ok(data.title.trim().length > 15 && data.title.length <= 64, 'Search title must identify the article concisely');
  assert.ok(!titles.some(([, , , title]) => title === data.title), 'Articles need distinct search titles');
  assert.equal(data.ogTitle,data.h1);assert.equal(data.twitterTitle,data.h1);
  assert.equal(data.canonical,'https://marathonpacekm.com'+route);
  assert.equal(data.article.headline,data.h1);assert.equal(data.article.description,data.description);
  assert.equal(data.article.author.name,'Davin Pinto');
  assert.equal(data.article.datePublished,study.published);
  assert.equal(data.article.dateModified,study.modified);
  assert.match(await page.locator('.byline').innerText(),new RegExp(byline));
  titles.push([route,data.h1,data.description,data.title]);
 }
 await go('/blog/');
 for(const [route,title,description] of titles){
  const link=page.locator('#personal-experience a[href="'+route+'"]');
  assert.equal(await link.innerText(),title);
  assert.ok((await page.locator('#personal-experience').innerText()).includes(description));
 }
 const list=await page.locator('script[type="application/ld+json"]').first().evaluate(s=>JSON.parse(s.textContent).itemListElement);
 assert.equal(list.length,39);assert.equal(new Set(list.map(x=>x.url)).size,39);
 for(const [route] of articles)assert.ok(list.some(x=>x.url==='https://marathonpacekm.com'+route));
 const sitemap=await (await page.request.get(base+'/sitemap.xml')).text();
 for(const [route] of articles){
  const {modified}=studies.find(item=>item.url===route);
  assert.ok(sitemap.includes('<loc>https://marathonpacekm.com'+route+'</loc><lastmod>'+modified+'</lastmod>'));
 }
});
await test('Fueling article worked example agrees with the calculator',async()=>{
 await go('/blog/marathon-fueling-experiments/');
 const example=await text('arithmetic');assert.ok(example.includes('68.75 g/h'));assert.ok(example.includes('62.5 g/h'));
 const times=[];for(let t=20;t<240;t+=20)times.push(t);
 assert.equal(times.length,11);assert.equal(times.length*25/4,68.75);assert.equal((times.length-1)*25/4,62.5);
 await go('/marathon-fueling-calculator/');
 await values({finishHours:4,finishMinutes:0,gelCarbs:25,firstGel:20,interval:20});await page.click('#calculateBtn');
 assert.equal((await text('outPlannedGels')).trim(),'11');assert.match(await text('actualIntake'),/68\.8/);
});
await test('Mobile menu works with keyboard and navigation at small widths',async()=>{
 for(const width of [320,390,760]){
  await page.setViewportSize({width,height:900});await go('/blog/');
  const menu=page.locator('.mpkm-mobile-menu');const summary=menu.locator(':scope > summary');
  assert.ok(await summary.isVisible());assert.equal(await menu.getAttribute('open'),null);
  await summary.focus();await page.keyboard.press('Enter');assert.notEqual(await menu.getAttribute('open'),null);
  assert.equal(await menu.locator('.mpkm-nav-list > li').count(),6);
  await menu.locator('summary[aria-label="Training links"]').click();
  assert.ok(await menu.locator('a[href="/monthly-training-plan/"]').isVisible());
  await summary.focus();
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2));
  await page.keyboard.press('Enter');assert.equal(await menu.getAttribute('open'),null);
  await summary.click();await menu.locator('summary[aria-label="Calculators links"]').click();await menu.locator('a[href="/marathon-fueling-calculator/"]').click();
  assert.ok(page.url().endsWith('/marathon-fueling-calculator/'));
 }
 await page.setViewportSize({width:1280,height:900});await go('/blog/');
 assert.ok(await page.locator('.mpkm-mobile-menu').isHidden());assert.ok(await page.locator('.mpkm-main-nav').isVisible());
});
await test('Reading layout and stacked comparisons preserve values and labels',async()=>{
 await page.setViewportSize({width:390,height:900});await go('/blog/marathon-fueling-experiments/');
 const table=page.locator('#arithmetic table');assert.equal(await table.getAttribute('role'),'table');
 assert.equal(await table.locator('tbody tr').count(),3);
 assert.ok((await table.innerText()).includes('68.75 g/h'));assert.ok((await table.innerText()).includes('62.5 g/h'));
 const cells=await table.locator('tbody td').evaluateAll(cells=>cells.map(c=>({label:c.dataset.label,width:c.getBoundingClientRect().width,right:c.getBoundingClientRect().right})));
 assert.ok(cells.every(c=>c.label&&c.right<=390&&c.width>250));
 const caption=await table.locator('caption').boundingBox();assert.ok(caption.x+caption.width<=390);
 await page.setViewportSize({width:1280,height:900});await go('/blog/rebuilding-after-sydney-marathon/');
 assert.ok((await page.locator('main').boundingBox()).width<=820);
 await go('/monthly-training-plan/');assert.ok((await page.locator('.wrap').first().boundingBox()).width>900);
 await go('/');assert.equal(await page.locator('#runner-story .mpkm-story-card').count(),4);
 assert.ok(await page.evaluate(()=>document.getElementById('runner-story').compareDocumentPosition(document.getElementById('guides'))&Node.DOCUMENT_POSITION_FOLLOWING));
 await go('/blog/');assert.equal(await page.locator('#personal-experience .mpkm-story-card').count(),4);
});
await test('Delayed top anchors preserve the mobile reading position without an empty slot',async()=>{
 // External requests are blocked. Replay the padding and matching scroll observed
 // in the same task, checking the first painted frame as well as the final one.
 for(const [width,height] of [[360,800],[800,360]]){
  await page.setViewportSize({width,height});
  for(const route of ['/','/marathon-pace-calculator/','/printable-pace-band/','/3-30-marathon-pace-km/']){
   await go(route);
   const offsets=await page.evaluate(async inset=>{
    const frame=()=>new Promise(resolve=>requestAnimationFrame(resolve));
    const elements=[...document.querySelectorAll('.mpkm-site-header, .mpkm-breadcrumbs, h1, main')];
    const positions=()=>elements.map(el=>el.getBoundingClientRect().top);
    await frame();await frame();
    const initial=positions();
    const samples=[initial];
    for(const padding of [inset,0]){
     const delta=padding-scrollY;
     document.body.style.paddingTop=padding+'px';
     window.scrollBy(0,delta);
     await frame();samples.push(positions());
     await frame();samples.push(positions());
    }
    return {top:initial[0],scroll:scrollY,max:Math.max(...samples.flatMap(row=>row.map((y,i)=>Math.abs(y-initial[i]))))};
   },width===360?330:110);
   assert.ok(offsets.top===0&&offsets.scroll===0&&offsets.max<1,JSON.stringify({route,width,offsets}));
  }
 }
});
assert.equal(errors.length,0,errors.join('\n'));
}finally{fs.writeFileSync(output+'/functional-results.json',JSON.stringify(results,null,2));console.log(JSON.stringify(results,null,2));await browser.close();server.close();}

if(results.some(r=>!r.pass))process.exitCode=1;
