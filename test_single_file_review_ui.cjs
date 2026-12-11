// Run against a fresh demo server with a three-page PDF fixture.
const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const fs=require('node:fs');

(async()=>{
  const [origin,fixture]=process.argv.slice(2),pdf=fs.readFileSync(fixture);
  const browser=await chromium.launch({executablePath:process.env.BROWSER_EXE});
  try{
    const ctx=await browser.newContext({baseURL:origin,viewport:{width:1400,height:900}});
    const page=await ctx.newPage(), errors=[];page.on('pageerror',error=>errors.push(error.message));
    const api=ctx.request, headers={Origin:origin};
    assert.equal((await (await api.get('/api/session')).json()).demo,true);
    const login=async userId=>assert.equal((await api.post('/api/demo-login',{headers,data:{userId}})).status(),200);
    const base='/api/projects/1/file-cards';
    async function upload(name,category='drawings'){
      const r=await api.post(`${base}/upload?owner=5&category=${category}`,{headers:{...headers,'Content-Type':'application/octet-stream','X-Filename':name},data:pdf});
      assert.equal(r.status(),200);return (await r.json()).id;
    }
    async function submit(id){
      const r=await api.post(`${base}/${id}/submit`,{headers,data:{version:1,checker_id:3,reviewer_id:6}});
      assert.equal(r.status(),200);return (await r.json()).drawing_id;
    }
    await login(5);
    const id=await upload('Scoped.pdf'),other=await upload('Separate.pdf'),draft=await upload('Private.pdf');
    const drawing=await submit(id);await submit(other);
    const ordinary=await upload('Contract.pdf','input');await submit(ordinary);
    await login(3);
    assert.equal((await api.get(`${base}/${draft}/versions/1/preview`)).status(),404);
    const doc=`/api/drawings/${drawing}/versions/1`;
    await page.goto('/#projects');const area=page.locator('[data-board-project="1"] [data-frame-owner="5"]');
    const ownerButton=page.locator('[data-board-project="1"] [data-assignee-toggle][data-owner="5"]');
    await ownerButton.click();
    await area.getByText('Scoped.pdf').waitFor();assert.equal(await area.locator('.dispatch-file-card').count(),5);
    assert.equal(await area.getByText('Private.pdf').count(),0);
    const resources=[];ctx.on('request',r=>{if(/\/versions\/\d+\/(pages|markups)\//.test(r.url()))resources.push(new URL(r.url()).pathname);});
    await area.getByText('Scoped.pdf').click();const editor=page.frameLocator('.markup-frame');
    const reader=editor.locator('#reading');await reader.waitFor();
    const catalog=await (await api.get(doc+'/sheets')).json();assert.deepEqual(catalog.sheets.map(f=>[f.id,f.version]),[[drawing,1]]);
    assert.equal(await editor.locator('.thumb').count(),3);
    await reader.locator('figure').first().locator('canvas').waitFor();
    await reader.hover();await page.mouse.wheel(0,12000);
    const last=reader.locator('[data-page="3"]');await last.locator('canvas').waitFor();
    await editor.getByText('3 / 3',{exact:true}).waitFor();
    await last.getByRole('button',{name:'批注本页 · 第 3 页'}).click();
    await editor.locator('#r-number').click();const bounds=await editor.locator('#stage').boundingBox();
    await page.mouse.click(bounds.x+130,bounds.y+100);await editor.getByText('批注已保存').waitFor();
    const layers=async n=>(await (await api.get(`${doc}/markups/${n}`)).json()).layers;
    assert.equal((await layers(3))[0].marks.length,1);assert.deepEqual(await layers(1),[]);
    await editor.locator('#r-continuous').click();await last.locator('canvas').waitFor();
    const popupPromise=ctx.waitForEvent('page');await editor.locator('#r-pop').click();const popup=await popupPromise;
    await popup.locator('#reading:visible [data-page="3"] canvas').waitFor();await popup.close();
    await page.goto('/#overview');await page.locator('#overview-tasks [data-action=drawing]').filter({hasText:'Scoped'}).click();
    await editor.locator('#reading:visible canvas').first().waitFor();assert.equal(await editor.locator('.thumb').count(),3);
    assert.ok(resources.length>0&&resources.every(url=>url.startsWith(doc+'/')),resources.join('\n'));
    await page.goto('about:blank');await login(6);await page.goto('/#projects');await ownerButton.click();await area.getByText('Contract.pdf').click();
    const attachment=page.locator('[data-pdf-pages]');await attachment.locator('img').first().waitFor();
    assert.equal(await attachment.locator('img').count(),3);
    await attachment.hover();await page.mouse.wheel(0,12000);const end=attachment.locator('img').last();
    await end.evaluate(img=>img.decode());assert.ok(await end.evaluate(img=>img.naturalWidth>500&&img.closest('[data-pdf-pages]').scrollTop>0));
    assert.deepEqual(errors,[]);console.log('PASS: five reviewer cards, private draft, isolated file from board and inbox, continuous scroll, page 3 annotation, popup and attachment preview');
  }finally{await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
