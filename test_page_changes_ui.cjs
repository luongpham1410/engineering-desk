// Run against an isolated demo database containing a released 'QA-book.pdf' owned by member 5.
const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const path=require('node:path');

(async()=>{
  const [base,fixtures]=process.argv.slice(2);
  const browser=await chromium.launch({executablePath:process.env.BROWSER_EXE});
  try{
    const ctx=await browser.newContext({baseURL:base,viewport:{width:1366,height:900}});
    assert.equal((await (await ctx.request.get('/api/session')).json()).demo,true);
    const page=await ctx.newPage(),errors=[];
    page.setDefaultTimeout(15000);page.on('pageerror',e=>errors.push(e.message));
    const area=page.locator('[data-board-project="1"] [data-frame-owner="5"]');
    const dialog=page.locator('#dialog');
    const login=async id=>{
      await page.goto('about:blank');
      assert.equal((await ctx.request.post('/api/demo-login',{data:{userId:id},headers:{Origin:base}})).status(),200);
      await page.goto('/#projects');await page.locator('[data-board-project="1"] [data-assignee-toggle][data-owner="5"]').click();await area.waitFor();
    };
    const open=()=>area.getByRole('button',{name:/QA-book.pdf/}).click();
    await login(9);assert.equal(await area.locator('.dispatch-file-card').count(),5);
    await open();await dialog.getByRole('link',{name:'下载受控 PDF'}).waitFor();
    await login(5);await open();
    await dialog.getByLabel('上传变更页').setInputFiles(path.join(fixtures,'delta.pdf'));
    await dialog.locator('form[data-version="2"]').waitFor();
    await dialog.getByLabel('上传变更页').setInputFiles(path.join(fixtures,'scan.pdf'));
    const select=dialog.getByLabel('第 1 页对应位置');await select.waitFor();
    assert.equal(await select.inputValue(),'');await select.selectOption('0');
    await dialog.getByRole('button',{name:'生成完整图册草稿'}).click();
    await dialog.locator('form[data-version="3"]').waitFor();
    await dialog.getByLabel('启用标准化').check();
    await dialog.getByLabel('标准化审核人').selectOption('3');
    await dialog.locator('[name=reviewer_id]').selectOption('6');
    await dialog.getByRole('button',{name:'发起流程'}).click();await dialog.getByRole('button',{name:'确认发送'}).click();await dialog.waitFor({state:'hidden'});
    await login(3);await area.getByRole('button',{name:/QA-book.pdf V0\.03 · 待标准化/}).click();
    const review=dialog.frameLocator('.markup-frame');
    await review.locator('#reading:not([hidden])').waitFor();
    assert.equal(await review.locator('.reading-page:visible').count(),5);
    await review.getByLabel(/只看变更页/).check();
    const displayed=()=>review.locator('.reading-page:visible').evaluateAll(nodes=>nodes.map(node=>Number(node.dataset.page)));
    assert.deepEqual(await displayed(),[2,4,5]);
    assert.equal(await review.locator('.thumb:visible').count(),3);
    await review.getByLabel(/只看变更页/).uncheck();assert.deepEqual(await displayed(),[1,2,3,4,5]);
    assert.deepEqual(errors,[]);
    console.log('PASS office archive, automatic and manual revision, full review and changed-only filter');
  }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
