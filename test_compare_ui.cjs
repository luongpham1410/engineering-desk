// Disposable demo server and a folder containing the multipage fixtures A.pdf and B.pdf.
const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const path=require('node:path');

(async()=>{
  const [origin,folder]=process.argv.slice(2), name=path.basename(folder);
  const browser=await chromium.launch({executablePath:process.env.BROWSER_EXE,headless:true});
  try{
    const ctx=await browser.newContext({baseURL:origin,viewport:{width:1440,height:900}});
    const page=await ctx.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));page.setDefaultTimeout(15000);
    const get=async url=>{const r=await ctx.request.get('/api/'+url);assert.equal(r.status(),200);return r.json();};
    const login=async userId=>assert.equal((await ctx.request.post('/api/demo-login',{data:{userId},headers:{Origin:origin}})).status(),200);
    assert.equal((await get('session')).demo,true);
    await login(5);await page.goto('/#projects');await page.locator('[data-action=project][data-id="1"]').first().click();
    await page.getByRole('button',{name:'文件夹上传',exact:true}).click();
    await page.locator('input[webkitdirectory]').setInputFiles(folder);await page.getByRole('button',{name:'开始上传'}).click();
    await page.getByRole('heading',{name:'文件夹上传完成'}).waitFor();
    let catalogueRequests=0;
    await page.route('**/versions/1/sheets',async route=>{
      const response=await route.fetch(),catalog=await response.json();catalogueRequests++;
      if(catalogueRequests===1){catalog.sheets=catalog.sheets.filter(d=>d.code==='A');catalog.preparing=true;}
      await route.fulfill({response,json:catalog});
    });
    await page.getByRole('button',{name:'预览图纸',exact:true}).click();
    const pack=(await get('state')).sets.find(p=>p.name===name),endpoint=`sets/${pack.id}`;
    assert.equal(pack.status,'draft');assert.equal(pack.current_assignee_id,5);
    const editor=page.frameLocator('.markup-frame');
    await editor.locator('#sheet:visible').waitFor();assert.equal(await editor.locator('#permission').innerText(),'只读');
    assert.equal(await editor.locator('#workflow-stage').innerText(),'草稿');
    await editor.locator('.thumb').filter({hasText:'B · 1/'}).waitFor();assert.ok(catalogueRequests>=2);
    const draft=await get(endpoint);assert.deepEqual(draft.drawings.map(d=>d.status),['draft','draft']);
    const draftMenu=editor.locator('.thumb-item').filter({hasText:'B · 2/'});
    await draftMenu.hover();await draftMenu.getByRole('button',{name:/图纸操作$/}).click();
    const draftWindow=ctx.waitForEvent('page');await editor.getByRole('button',{name:'在新窗口打开'}).click();
    const readonly=await draftWindow;await readonly.locator('#sheet:visible').waitFor();
    assert.equal(await readonly.locator('#permission').innerText(),'只读');
    assert.match(await readonly.locator('.thumb[aria-current=true]').innerText(),/B · 2\//);
    await readonly.close();
    await page.getByRole('button',{name:'提交整包输出文件',exact:true}).click();await page.locator('[name=reviewer_id]').selectOption('6');await page.getByLabel('启用标准化').check();await page.getByLabel('标准化审核人').selectOption('3');await page.getByRole('button',{name:'确认提交'}).click();
    await page.getByRole('heading',{name:'整包已提交审校'}).waitFor();
    await login(3);await page.goto('/');await page.locator('#overview-tasks button').filter({hasText:name}).first().click();
    const thumb=(code,n)=>editor.locator('button.thumb').filter({hasText:new RegExp(`^${code} · ${n}/`)});
    const count=draft.drawings.reduce((n,d)=>n+d.pdf_pages,0);
    await thumb('B',2).waitFor();assert.equal(await editor.locator('.thumb').count(),count);
    assert.equal(await thumb('B',2).locator('small').innerText(),'待标准化');
    const thumbnail=thumb('A',1).locator('img');await thumbnail.evaluate(im=>im.decode());
    assert.ok(await thumbnail.evaluate(im=>im.naturalWidth<=224&&im.naturalHeight<=132));
    await thumb('B',1).click();await page.getByRole('button',{name:'打开这张图纸的详情'}).waitFor();
    assert.equal(await page.getByRole('button',{name:'整包审签通过'}).isVisible(),false);
    await thumb('A',2).click();await page.getByRole('button',{name:'整包审签通过'}).waitFor();
    async function compare(code,n){await thumb(code,n).click({button:'right'});await editor.getByRole('button',{name:'加入对比展示'}).click();}
    await compare('B',2);const right=editor.frameLocator('.compare-pane iframe').first();await right.locator('#sheet:visible').waitFor();
    const l=editor.locator('#sheet'),r=right.locator('#sheet'),width=async el=>(await el.boundingBox()).width;
    const leftBox=await l.boundingBox(),rightBox=await r.boundingBox();assert.ok(rightBox.x>=leftBox.x+leftBox.width-1);
    await right.locator('#r-in').click();assert.ok(await width(r)>rightBox.width*1.15);assert.equal(await width(l),leftBox.width);
    await right.locator('#r-hand').click();const stage=right.locator('#stage'),box=await stage.boundingBox();
    await page.mouse.move(box.x+200,box.y+160);await page.mouse.down();await page.mouse.move(box.x+100,box.y+100,{steps:5});await page.mouse.up();
    assert.ok(await stage.evaluate(el=>el.scrollLeft>0));assert.equal(await editor.locator('#stage').evaluate(el=>el.scrollLeft),0);
    async function mark(frame,x){await frame.locator('#r-number').click();const s=await frame.locator('#stage').boundingBox();await page.mouse.click(s.x+x,s.y+50);await frame.getByText('批注已保存').waitFor();}
    await mark(editor,80);await mark(right,90);
    for(const d of draft.drawings){const key=`drawings/${d.id}/versions/1/markups/`;assert.equal((await get(key+'2')).layers[0].marks.length,1);assert.deepEqual((await get(key+'1')).layers,[]);}
    await thumb('B',2).click({button:'right'});
    assert.equal(await editor.locator('#compare-add').isDisabled(),true);
    const opened=ctx.waitForEvent('page');await editor.getByRole('button',{name:'在新窗口打开'}).click();
    const separate=await opened;await separate.locator('#sheet:visible').waitFor();
    assert.match(await separate.locator('.thumb[aria-current=true]').innerText(),/B · 2\//);
    assert.match(await editor.locator('.thumb[aria-current=true]').innerText(),/A · 2\//);
    const otherThumb=separate.locator('.thumb').filter({hasText:'A · 1/'});await otherThumb.click();
    await separate.locator('#r-number').click();await separate.locator('#sheet').click({position:{x:100,y:75}});
    await separate.getByText('批注已保存').waitFor();
    assert.equal((await get(`drawings/${draft.drawings[0].id}/versions/1/markups/1`)).layers[0].marks.length,1);
    await separate.locator('.thumb').filter({hasText:'B · 2/'}).click({button:'right'});
    await separate.locator('#compare-add').click();await separate.frameLocator('.compare-pane iframe').locator('#sheet:visible').waitFor();
    await separate.close();
    await compare('A',1);const third=editor.frameLocator('.compare-pane iframe').nth(1);await third.locator('#sheet:visible').waitFor();
    await third.getByRole('button',{name:'移出对比'}).click();assert.equal(await editor.locator('.compare-pane').count(),1);
    if(process.env.SCREENSHOT_DIR)await page.screenshot({path:path.join(process.env.SCREENSHOT_DIR,'compare.png')});
    await page.setViewportSize({width:390,height:844});const rail=editor.locator('#thumb-list');
    assert.ok(await rail.evaluate(el=>el.scrollWidth>el.clientWidth));
    await rail.hover();await page.mouse.wheel(0,320);await page.waitForFunction(()=>document.querySelector('.markup-frame').contentDocument.querySelector('#thumb-list').scrollLeft>0);
    assert.deepEqual(errors,[]);console.log('PASS: folder draft, manual handoff, thumbnail selection, three panes, independent zoom/pan/annotations, narrow viewport');
  }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
