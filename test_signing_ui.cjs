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
    await post(`sets/${plan.set_id}/submit`,{token:plan.token});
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
    const commit=page.getByRole('button',{name:'确认签字并通过'}),drawing=page.locator('.sign-sheet');
    await drawing.waitFor({state:'visible'});assert.ok(await commit.isDisabled());
    async function place(x,y,w,h){const r=await drawing.boundingBox();await page.mouse.move(r.x+r.width*x,r.y+r.height*y);await page.mouse.down();
      await page.mouse.move(r.x+r.width*(x+w),r.y+r.height*(y+h),{steps:4});await page.mouse.up();}
    await place(.24,.09,.1,.025);await page.getByRole('button',{name:'应用到全部页'}).click();
    await page.getByText('已定位 4 / 4 页').waitFor();await page.locator('[data-pages]').selectOption('3');await drawing.waitFor({state:'visible'});
    await place(.62,.10,.15,.035);await commit.click();
    await page.waitForFunction(()=>!document.querySelector('form[data-form="package-approve"]'));
    const pack=await (await ctx.request.get(endpoint)).json();assert.equal(pack.set.status,'reviewing');
    const last=pack.drawings.find(s=>s.code==='B');const res=await ctx.request.get(`/api/drawings/${last.id}/versions/1/pdf`);
    assert.equal(res.status(),200);fs.writeFileSync(output,await res.body());
    await page.getByRole('button',{name:'关闭',exact:true}).first().click();
    await page.locator('[data-action=settings]').first().click();await page.getByRole('button',{name:'设置签名',exact:true}).click();
    await page.getByText('已保存签名。更新后只用于新签署的图纸。').waitFor();
    console.log('PASS: personal setup, settings, batch placement, page override, signed package and PDF download');
  }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
