// Run on a fresh demo server. The optional third argument saves a screenshot for visual inspection.
const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const XLSX=require('./sheetjs-0.20.3.min.js');

(async()=>{
  const [origin,fixture,screenshot]=process.argv.slice(2);
  const browser=await chromium.launch({executablePath:process.env.BROWSER_EXE});
  try{
    const ctx=await browser.newContext({baseURL:origin,viewport:{width:1488,height:760}});
    const headers={Origin:origin};assert.equal((await (await ctx.request.get('/api/session')).json()).demo,true);
    assert.equal((await ctx.request.post('/api/demo-login',{headers,data:{userId:5}})).status(),200);
    async function upload(name,bytes){
      const res=await ctx.request.post('/api/projects/1/file-cards/upload?owner=5&category=purchase',{
        headers:{...headers,'Content-Type':'application/octet-stream','X-Filename':encodeURIComponent(name)},data:bytes});
      assert.equal(res.status(),200);return (await res.json()).id;
    }
    const bytes=fs.readFileSync(fixture),id=await upload('微断.xlsx',bytes);
    const source=XLSX.read(bytes),sheet=source.Sheets[source.SheetNames[0]],last=XLSX.utils.decode_range(sheet['!ref']).e.r+1;
    const sample=XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(sample,XLSX.utils.aoa_to_sheet([['第一页']]),'总览');
    const details=XLSX.utils.aoa_to_sheet([['合并标题'],['0012',1234.5]]);
    details.B2.z='#,##0.00';details['!merges']=[XLSX.utils.decode_range('A1:B1')];
    XLSX.utils.book_append_sheet(sample,details,'明细');
    const legacy=await upload('多表.xls',Buffer.from(XLSX.write(sample,{bookType:'biff8',type:'buffer'})));
    const page=await ctx.newPage(),errors=[],prints=[];page.setDefaultTimeout(10000);
    page.on('pageerror',e=>errors.push(e.message));page.on('request',r=>{if(/\/versions\/\d+\/preview\b/.test(r.url()))prints.push(r.url());});
    await page.goto('/#projects');const board=page.locator('[data-board-project="1"]');
    await board.locator('[data-assignee-toggle][data-owner="5"]').click();
    await board.locator(`[data-file-open="${id}"]`).click();const view=page.locator('workbook-preview');
    const cell=a=>view.locator(`[data-address="${a}"]`),scroll=view.locator('.sheet-scroll');
    await cell('A1').waitFor();assert.equal(await cell('L1').textContent(),'值未限制');
    assert.equal(await cell('L2').textContent(),sheet.L2.w);assert.equal(await cell('B2').textContent(),sheet.B2.v);
    await cell('L2').click();assert.equal(await view.locator('.sheet-address').textContent(),'L2');
    if(screenshot)await page.locator('#dialog').screenshot({path:screenshot});
    await page.setViewportSize({width:480,height:780});await scroll.evaluate(el=>el.scrollTo(el.scrollWidth,el.scrollHeight));
    await cell(`L${last}`).waitFor();assert.equal(await cell(`L${last}`).textContent(),sheet[`L${last}`].w);
    assert.ok(await view.locator('.sheet-cell').count()<1500);
    const align=await view.evaluate(el=>{
      const edge=el.querySelector('[data-address^="L"]').getBoundingClientRect().left;
      return [...el.querySelectorAll('.sheet-columns span')].find(n=>n.textContent==='L').getBoundingClientRect().left-edge;
    });assert.ok(Math.abs(align)<1,`column offset ${align}`);
    await view.getByLabel('表格缩放').selectOption('1.5');await scroll.evaluate(el=>el.scrollTo(0,0));
    await cell('A1').waitFor();assert.equal(await cell('A1').evaluate(el=>getComputedStyle(el).fontSize),'19.5px');
    assert.deepEqual(prints,[]);
    await page.locator('#dialog').getByRole('button',{name:'关闭',exact:true}).click();
    await board.locator(`[data-file-open="${legacy}"]`).click();await cell('A1').waitFor();
    await view.getByLabel('选择工作表').selectOption({label:'明细'});
    await view.locator('.sheet-merge').filter({hasText:'合并标题'}).waitFor();
    assert.equal(await cell('B1').count(),0);assert.equal(await cell('A2').textContent(),'0012');assert.equal(await cell('B2').textContent(),'1,234.50');
    await view.getByRole('button',{name:'打印预览'}).click();
    await view.locator('[data-pdf-pages] img').first().waitFor({timeout:120000});
    await view.getByRole('button',{name:'工作表视图'}).click();await cell('B2').waitFor();
    assert.deepEqual(errors,[]);console.log(`PASS XLSX ${last} rows, A–L, exact identifiers and amounts; mobile scroll, zoom, XLS tabs, merges and print view`);
  }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
