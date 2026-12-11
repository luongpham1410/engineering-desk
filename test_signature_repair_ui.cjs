// Run against a fresh demo server and a two-page PDF without a DESIGN label.
const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const fs=require('node:fs');

(async()=>{
  const [origin,fixture]=process.argv.slice(2),pdf=fs.readFileSync(fixture);
  const browser=await chromium.launch({executablePath:process.env.BROWSER_EXE,headless:true});
  try{
    const ctx=await browser.newContext({baseURL:origin,viewport:{width:1400,height:900}}),page=await ctx.newPage();
    page.setDefaultTimeout(10000);
    const headers={Origin:origin};
    async function post(path,data,extra={}){
      const res=await ctx.request.post('/api/'+path,{data,headers:{...headers,...extra}});
      assert.equal(res.status(),200,await res.text());return res.json();
    }
    assert.equal((await (await ctx.request.get('/api/session')).json()).demo,true);
    await post('demo-login',{userId:5});
    const file=await post('projects/1/file-cards/upload?owner=5&category=drawings',pdf,
      {'Content-Type':'application/octet-stream','X-Filename':'No-design-field.pdf'});
    const submitted=await post(`projects/1/file-cards/${file.id}/submit`,{version:1,checker_id:3,reviewer_id:6});
    const drawingId=submitted.drawing_id;
    for(let i=0;i<100;i++){
      const detail=await (await ctx.request.get(`/api/drawings/${drawingId}`)).json();
      if(detail.preview_state.state==='ready')break;
      await new Promise(resolve=>setTimeout(resolve,100));
    }
    await ctx.request.get(`/api/drawings/${drawingId}/versions/1/pages/1`);
    assert.equal((await (await ctx.request.get(`/api/drawings/${drawingId}`)).json()).signature_repair,true);
    const ink=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAQAAAAECAYAAACp8Z5+AAAAEklEQVR42mMQERH5z4AOSBMEAKIaBO2piWFqAAAAAElFTkSuQmCC','base64');
    await post('me/signature',{png:ink.toString('base64')});

    await page.goto('/#projects');
    const board=page.locator('[data-board-project="1"]'),owner=board.locator('[data-assignee-toggle][data-owner="5"]');
    await owner.click();
    const area=board.locator('[data-frame-owner="5"]');
    await area.getByText('No-design-field.pdf').click();
    await page.getByRole('button',{name:'打开图纸审签'}).click();
    const repair=page.getByRole('button',{name:'补充设计签名位置'});
    await repair.waitFor();await repair.click();
    const sheets=page.locator('.sign-sheet');
    await sheets.first().evaluate(img=>img.decode());
    await page.waitForFunction(()=>document.querySelector('.sign-sheet')?.naturalWidth>0);
    await page.waitForTimeout(100);
    const surface=page.locator('.sign-page').first(),box=await surface.boundingBox();
    await surface.scrollIntoViewIfNeeded();
    await page.mouse.move(box.x+box.width*.25,box.y+box.height*.35);
    await page.mouse.down();await page.mouse.move(box.x+box.width*.37,box.y+box.height*.39,{steps:4});await page.mouse.up();
    await page.getByText('已定位 1 / 2 页').waitFor();
    await page.getByRole('button',{name:'应用到全部页'}).click();
    await page.getByRole('button',{name:'保存设计签名位置'}).click();
    await page.getByRole('button',{name:'补充设计签名位置'}).waitFor({state:'detached'});
    const saved=await (await ctx.request.get(`/api/drawings/${drawingId}`)).json();
    assert.equal(saved.drawing.status,'checking');
    console.log('PASS: author can open the missing-signature repair flow, save positions and keep the review stage unchanged');
  }finally{await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
