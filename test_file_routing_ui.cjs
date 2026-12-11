// Run against a fresh demo server, with a valid XLSX fixture as the second argument.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const {chromium}=require('playwright');

(async()=>{
  const [origin,workbook]=process.argv.slice(2);
  const browser=await chromium.launch({executablePath:process.env.BROWSER_EXE});
  const base='/api/projects/1/file-cards';
  async function session(id){
    const ctx=await browser.newContext({baseURL:origin});
    assert.equal((await (await ctx.request.get('/api/session')).json()).demo,true);
    assert.equal((await ctx.request.post('/api/demo-login',{headers:{Origin:origin},data:{userId:id}})).status(),200);
    const page=await ctx.newPage();page.setDefaultTimeout(12000);return page;
  }
  try{
    const author=await session(5), reviewer=await session(6), other=await session(7);
    const errors=[];
    for(const page of [author,reviewer,other])page.on('pageerror',e=>errors.push(e.message));
    const upload=async(category,name,data)=>{
      const response=await author.request.post(`${base}/upload?owner=5&category=${category}`,{
        headers:{Origin:origin,'X-Filename':encodeURIComponent(name),'Content-Type':'application/octet-stream'},data});
      assert.equal(response.status(),200);return (await response.json()).id;
    };
    const purchase=await upload('purchase','预请购清单.xlsx',fs.readFileSync(workbook));
    const drawing=await upload('drawings','设计图.pdf',await author.pdf());
    const posts=[];
    author.on('request',r=>{
      if(r.method()==='POST' && /\/file-cards\/.*submit/.test(r.url()))posts.push([new URL(r.url()).pathname,r.postDataJSON()]);
    });
    await author.goto('/#projects');await reviewer.goto('/#overview');await other.goto('/#overview');
    const board=author.locator('[data-board-project="1"]');
    await board.locator('[data-assignee-toggle][data-owner="5"]').click();
    const dialog=author.locator('#dialog'), search=dialog.locator('[data-member-search=reviewer_id]');
    const select=dialog.locator('[name=reviewer_id]'), check=dialog.locator('[data-route-confirmation]');
    const prepare=dialog.getByRole('button',{name:'发起流程',exact:true});
    const send=dialog.getByRole('button',{name:'确认发送'});
    await board.locator(`[data-file-open="${drawing}"]`).click();
    await select.selectOption('6');await search.press('Enter');
    await dialog.getByRole('button',{name:'关闭',exact:true}).click();
    await board.locator(`[data-file-open="${purchase}"]`).click();
    await select.selectOption('7');await prepare.click();await check.getByText(/赵五/).waitFor();
    await search.fill('陈员工');assert.equal(await select.inputValue(),'');assert.equal(await check.count(),0);
    assert.equal(await select.locator('option[value="7"]').count(),0);
    await search.press('Enter');await prepare.click();assert.equal(await check.count(),0);
    await select.selectOption('6');await search.press('Enter');assert.equal(await check.count(),0);
    await prepare.click();await check.getByText(/预请购文件.*预请购清单.xlsx.*V0.01/).waitFor();
    await check.getByText(/审核：陈员工/).waitFor();await check.getByRole('button',{name:'返回修改'}).click();
    assert.deepEqual(posts,[]);
    await prepare.click();await send.click();await dialog.waitFor({state:'hidden'});
    assert.deepEqual(posts,[[`${base}/${purchase}/submit`,{version:1,standardize:false,reviewer_id:6,checker_id:null}]]);
    const ownerState=await (await author.request.get('/api/state')).json();
    const files=ownerState.file_boards[1].find(f=>f.owner===5).files;
    assert.equal(files.find(f=>f.id===purchase).handler_id,6);
    assert.equal(files.find(f=>f.id===drawing).stage,'draft');assert.equal(files.find(f=>f.id===drawing).drawing_id,null);
    await reviewer.getByRole('button',{name:'同步最新数据'}).click();
    const inbox=reviewer.locator('#overview-tasks');
    const todo=inbox.locator(`[data-file-open="${purchase}"]`);
    await todo.getByText(/预请购文件.*李四/).waitFor();await todo.click();
    await reviewer.locator('#dialog').getByRole('heading',{name:'预请购清单.xlsx'}).waitFor();
    await reviewer.locator('#dialog').getByText(/审核人：陈员工.*当前处理人：陈员工/).waitFor();
    assert.equal(await inbox.getByText('设计图.pdf').count(),0);
    const feed=await reviewer.evaluate(()=>JSON.parse(window.__deskState()));
    assert.deepEqual(feed.file_reviews.map(f=>f.id),[purchase]);
    const pet=await reviewer.context().newPage();await pet.addInitScript(()=>{window.pywebview={api:{}};});await pet.goto('/pet');
    await pet.evaluate(()=>window.__deskFeed({user:{id:6},projects:[],file_reviews:[]}));
    await pet.evaluate(st=>window.__deskFeed(st),feed);
    await pet.locator('.todo').filter({hasText:'预请购清单.xlsx'}).waitFor();
    await reviewer.locator('#dialog').getByRole('button',{name:'关闭',exact:true}).click();
    await reviewer.goto('/#projects');const theirBoard=reviewer.locator('[data-board-project="1"]');
    await theirBoard.locator('[data-assignee-toggle][data-owner="5"]').click();
    await theirBoard.locator(`[data-category="purchase"] [data-file-open="${purchase}"]`).waitFor();
    assert.equal(await theirBoard.locator(`[data-file-open="${drawing}"]`).count(),0);
    await other.getByRole('button',{name:'同步最新数据'}).click();
    assert.equal(await other.locator(`#overview-tasks [data-file-open="${purchase}"]`).count(),0);
    assert.equal((await other.request.get(`${base}/${purchase}`)).status(),404);
    assert.equal((await reviewer.request.get(`${base}/${drawing}`)).status(),404);
    const second=await upload('purchase','第二份预请购.xlsx',fs.readFileSync(workbook));
    await author.reload();await board.locator('[data-assignee-toggle][data-owner="5"]').click();
    await board.locator('[data-category="purchase"] [data-batch-submit]').click();
    await select.selectOption('7');await search.fill('陈员工');await search.press('Enter');assert.equal(await select.inputValue(),'');
    await select.selectOption('6');await dialog.getByRole('button',{name:'批量发起流程'}).click();
    await check.getByText(/预请购文件.*全部待发草稿/).waitFor();assert.equal(posts.length,1);
    await send.click();await dialog.waitFor({state:'hidden'});
    assert.equal(posts.length,2);assert.equal(posts[1][0],`${base}/batch-submit`);
    const after=await (await author.request.get('/api/state')).json();
    const updated=after.file_boards[1].find(f=>f.owner===5).files;
    assert.equal(updated.find(f=>f.id===second).handler_id,6);assert.equal(updated.find(f=>f.id===drawing).stage,'draft');
    assert.deepEqual(errors,[]);
    console.log('PASS single purchase recipient, no implicit dispatch, private drawing, inbox, file cards and desktop feed');
  }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
