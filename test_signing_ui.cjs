// Run against a disposable demo server; the fixture PDF is uploaded as two sheets.
const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const fs=require('node:fs');
(async()=>{
  const [origin,fixture,output]=process.argv.slice(2);
  const browser=await chromium.launch({executablePath:process.env.BROWSER_EXE,headless:true});
  try{
    const ctx=await browser.newContext({baseURL:origin,viewport:{width:1400,height:900}}), page=await ctx.newPage();
    page.setDefaultTimeout(10000);
    assert.equal((await (await ctx.request.get('/api/session')).json()).demo,true);
    async function post(path,data,headers={}){
      const res=await ctx.request.post('/api/'+path,{data,headers:{Origin:origin,...headers}});
      assert.equal(res.status(),200,await res.text());return res.json();
    }
    await post('demo-login',{userId:5});
    const pdf=fs.readFileSync(fixture),name='电子签试验',names=['A.pdf','B.pdf'];
    const plan=await post('sets/prepare',{project_id:1,checker_id:3,root:name,files:names.map(name=>({name,size:pdf.length}))});
    for(const f of names)await post(`drawings/batch?project=1&checker=3&batch=${plan.token}`,pdf,{'X-Root':encodeURIComponent(name),'X-Filename':f,'Content-Type':'application/octet-stream'});
    const draft=(await (await ctx.request.get(`/api/sets/${plan.set_id}`)).json()).set;
    assert.equal(draft.status,'draft');await post(`sets/${plan.set_id}/submit`,{revision:draft.revision,reviewer_id:6,checker_id:3});
    await post('demo-login',{userId:3});
    const endpoint=`/api/sets/${plan.set_id}`;
    for(let i=0;i<100;i++){
      if((await (await ctx.request.get(endpoint)).json()).drawings.every(d=>d.pdf_pages===2))break;
      await new Promise(resolve=>setTimeout(resolve,100));
    }
    await page.goto('/');await page.locator('#overview-tasks button').filter({hasText:name}).first().click();
    await page.getByRole('button',{name:'整包审签通过',exact:true}).click();
    await page.getByRole('button',{name:'设置个人签名',exact:true}).click();
    const transparentPng=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAQAAAAECAYAAACp8Z5+AAAAEklEQVR42mMQERH5z4AOSBMEAKIaBO2piWFqAAAAAElFTkSuQmCC','base64');
    await page.locator('input[type=file][accept="image/png"]').setInputFiles({name:'transparent-signature.png',mimeType:'image/png',buffer:transparentPng});
    await page.waitForFunction(()=>{const c=document.querySelector('.ink-pad');if(!c)return false;const d=c.getContext('2d').getImageData(0,0,c.width,c.height).data;
      for(let i=3;i<d.length;i+=4)if(d[i])return true;return false;});
    assert.equal(await page.getByRole('button',{name:'保存个人签名'}).isDisabled(),false);
    assert.equal(await page.locator('.ink-pad').evaluate(c=>c.getContext('2d').getImageData(0,0,1,1).data[3]),0);
    await page.locator('[data-clear]').click();
    const pad=await page.locator('.ink-pad').boundingBox();
    for(const [i,[x,y]] of [[.2,.7],[.32,.22],[.4,.65],[.47,.38],[.7,.58]].entries()){
      await page.mouse.move(pad.x+pad.width*x,pad.y+pad.height*y,{steps:3});if(!i)await page.mouse.down();
    }
    await page.mouse.up();await page.getByRole('button',{name:'保存个人签名'}).click();
    const commit=page.getByRole('button',{name:'确认签字并通过'}),drawings=page.locator('.sign-sheet');
    const region=page.getByRole('region',{name:'签名图纸连续预览'});
    await drawings.first().waitFor();await drawings.first().evaluate(img=>img.decode());
    assert.equal(await drawings.count(),4);assert.ok(await commit.isDisabled());
    async function place(i,x,y,w,h){const r=await drawings.nth(i).boundingBox();await page.mouse.move(r.x+r.width*x,r.y+r.height*y);await page.mouse.down();
      await page.mouse.move(r.x+r.width*(x+w),r.y+r.height*(y+h),{steps:4});await page.mouse.up();}
    async function wheelTo(i){
      const distance=await region.evaluate((el,n)=>el.querySelectorAll('figure')[n].getBoundingClientRect().top-el.getBoundingClientRect().top-8,i);
      await region.hover();await page.mouse.wheel(0,distance);await page.waitForFunction(n=>document.querySelector('[data-pages]').selectedIndex===n,i);
      await drawings.nth(i).evaluate(img=>img.decode());
    }
    await place(0,.24,.09,.1,.025);await page.getByRole('button',{name:'应用到全部页'}).click();
    await page.getByText('已定位 4 / 4 页').waitFor();await wheelTo(3);
    await place(3,.62,.10,.15,.035);
    const boxes=await page.locator('.ink-ghost').evaluateAll(els=>els.map(el=>el.style.cssText));
    assert.deepEqual(boxes.slice(0,3),[boxes[0],boxes[0],boxes[0]]);assert.notEqual(boxes[3],boxes[0]);
    await page.locator('[data-pages]').selectOption('0');await page.locator('[data-next]').click();
    assert.equal(await page.locator('[data-pages]').inputValue(),'1');
    await page.route(`**/api/sets/${plan.set_id}/decision`,async route=>{await route.fetch();await route.abort();},{times:1});
    await commit.click();
    await page.getByRole('heading',{name:'整包标准化通过'}).waitFor();
    await page.waitForFunction(()=>!document.querySelector('form[data-form="package-approve"]'));
    const pack=await (await ctx.request.get(endpoint)).json();assert.equal(pack.set.status,'reviewing');
    const last=pack.drawings.find(s=>s.code==='B');const res=await ctx.request.get(`/api/drawings/${last.id}/versions/1/pdf`);
    assert.equal(res.status(),200);fs.writeFileSync(output,await res.body());
    await page.getByRole('button',{name:'关闭',exact:true}).first().click();
    await page.locator('[data-action=settings]').first().click();await page.getByRole('button',{name:'设置签名',exact:true}).click();
    await page.getByText('已保存签名。更新后只用于新签署的图纸。').waitFor();
    await page.goto('about:blank');await post('demo-login',{userId:5});
    const card='/projects/1/file-cards';
    const file=await post(card.slice(1)+'/upload?owner=5&category=drawings',pdf,{'X-Filename':'Solo.pdf','Content-Type':'application/octet-stream'});
    const single=await post(`${card.slice(1)}/${file.id}/submit`,{version:1,checker_id:3,reviewer_id:6});
    await post('demo-login',{userId:3});await page.goto('/#projects');
    await page.locator('[data-board-project="1"] [data-file-open]').filter({hasText:'Solo.pdf'}).click();
    await page.locator('.markup-frame').waitFor();await page.getByRole('button',{name:'审签通过',exact:true}).click();
    await drawings.first().waitFor();assert.equal(await drawings.count(),2);await wheelTo(1);
    await place(1,.25,.12,.1,.03);await page.getByText('已定位 1 / 2 页').waitFor();assert.ok(await commit.isDisabled());
    await page.locator('[data-batch]').click();
    await page.route(`**/api/drawings/${single.drawing_id}/decision`,async route=>{await route.fetch();await route.abort();},{times:1});
    await commit.click();
    await page.getByRole('heading',{name:'标准化通过'}).waitFor();
    await page.waitForFunction(()=>!document.querySelector('form[data-form="drawing-approve"]'));
    assert.equal((await (await ctx.request.get(`/api/drawings/${single.drawing_id}`)).json()).drawing.status,'reviewing');
    console.log('PASS: single PDF and package continuous signing, wheel navigation, per-page correction, batch approval and signed PDF download');
  }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
