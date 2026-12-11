// Run against an isolated demo server with fresh seed data.
const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const path=require('node:path');

(async()=>{
  const [base,shots]=process.argv.slice(2);
  const browser=await chromium.launch({executablePath:process.env.BROWSER_EXE});
  try{
    const ctx=await browser.newContext({baseURL:base,viewport:{width:1366,height:900}});
    assert.equal((await (await ctx.request.get('/api/session')).json()).demo,true);
    const page=await ctx.newPage(),errors=[];page.setDefaultTimeout(9000);page.on('pageerror',e=>errors.push(e.message));
    const login=async id=>{
      await page.goto('about:blank');assert.equal((await ctx.request.post('/api/demo-login',{data:{userId:id},headers:{Origin:base}})).status(),200);
      await page.goto('/#projects');await board.waitFor();
      assert.equal(await board.locator('[data-frame-owner]').count(),0);
      const toggle=board.locator('[data-assignee-toggle][data-owner="5"]');
      if(await toggle.count())await toggle.click();
    };
    const board=page.locator('[data-board-project="1"]'), frame=id=>board.locator(`[data-frame-owner="${id}"]`);
    const own=frame(5), dialog=page.locator('#dialog'), file=(name,text)=>({name,mimeType:'application/octet-stream',buffer:Buffer.from(text)});
    const open=name=>own.getByRole('button',{name:new RegExp(name)}).click();
    const closed=()=>dialog.waitFor({state:'hidden'});
    const send=async()=>{
      await dialog.getByRole('button',{name:'发起流程'}).click();
      await dialog.getByRole('button',{name:'确认发送'}).click();await closed();
    };
    await login(5);assert.equal(await own.locator('.dispatch-file-card').count(),5);
    await own.getByLabel('向项目输入文件添加文件').setInputFiles([file('项目说明.txt','one'),file('合同.docx','two')]);
    await own.getByText('合同.docx',{exact:true}).waitFor();await own.getByText('项目说明.txt',{exact:true}).waitFor();
    await own.getByRole('button',{name:'新建图纸类型'}).click();await dialog.getByLabel('类型名称').fill('电气接线图');
    await dialog.getByRole('button',{name:'创建',exact:true}).click();await closed();
    const group=own.locator('.drawing-file-group').filter({hasText:'电气接线图'});
    const transfer=await page.evaluateHandle(()=>{const dt=new DataTransfer();dt.items.add(new File(['Drawing bytes'],'接线.dwg'));return dt;});
    await group.dispatchEvent('dragover',{dataTransfer:transfer});await group.dispatchEvent('drop',{dataTransfer:transfer});
    await group.getByText('接线.dwg').waitFor();await transfer.dispose();
    const branches=own.locator('project-drawing-branches'),fold=own.locator('[data-drawing-fold]');
    const parent=own.locator('.dispatch-file-card[data-category=drawings]');
    assert.equal(await parent.locator('.drawing-file-group').count(),0);
    await fold.click();assert.equal(await branches.isVisible(),false);
    await page.reload();await board.locator('[data-assignee-toggle][data-owner="5"]').click();await fold.waitFor();assert.equal(await fold.getAttribute('aria-expanded'),'false');
    for(const name of ['结构详图','辅控详图','接地图','基础载荷图','竣工文件']){
      await parent.getByRole('button',{name:'新建图纸类型'}).click();await dialog.getByLabel('类型名称').fill(name);
      await dialog.getByRole('button',{name:'创建',exact:true}).click();await closed();await branches.getByRole('heading',{name,exact:true}).waitFor();
    }
    assert.equal(await fold.getAttribute('aria-expanded'),'true');
    const coords=async()=>own.evaluate(el=>{
      const box=node=>node.getBoundingClientRect(), center=b=>b.x+b.width/2;
      const source=box(el.querySelector('[data-category=drawings]')), groups=[...el.querySelectorAll('.drawing-file-group')].map(box);
      const rail=el.querySelector('.drawing-branch-links'), band=box(rail), drawing=rail.firstElementChild.getAttribute('d')||'';
      return {start:center(source), first:source.bottom, top:groups[0].top, sameRow:groups.every(b=>Math.abs(b.top-groups[0].top)<1),
        from:band.left+Number(drawing.match(/^M(\d+) 0/)?.[1]),arrows:(drawing.match(/m-3\.5/g)||[]).length,
        inset:box(el.querySelector('.card-person')).left-box(el.closest('.dispatch-project')).left};
    });
    await page.waitForFunction(()=>document.querySelector('.drawing-branch-links path[d*="m-3.5"]'));
    const desktop=await coords();assert.ok(desktop.sameRow&&desktop.top-desktop.first>=30&&Math.abs(desktop.from-desktop.start)<2&&desktop.arrows===6&&desktop.inset>=16,JSON.stringify(desktop));
    await board.locator('[data-action=project][data-id="1"]').first().click();
    const detailFold=dialog.locator('[data-frame-owner="5"] [data-drawing-fold]');await detailFold.click();
    assert.equal(await branches.isVisible(),false);await dialog.getByRole('button',{name:'关闭',exact:true}).click();await fold.click();
    if(shots)await board.screenshot({path:path.join(shots,'cards-desktop.png')});
    await page.setViewportSize({width:390,height:844});assert.ok(await own.evaluate(el=>el.scrollWidth<=el.clientWidth+1 && el.getBoundingClientRect().right<=innerWidth));
    await page.waitForFunction(()=>{
      const path=document.querySelector('.drawing-branch-links path');
      return (path?.getAttribute('d')?.match(/m-3\.5/g)||[]).length<6;
    });
    if(shots)await own.screenshot({path:path.join(shots,'cards-mobile.png')});
    const mobile=await coords();assert.ok(mobile.sameRow&&mobile.top-mobile.first>=30&&mobile.arrows<6&&mobile.inset>=10,JSON.stringify(mobile));
    await branches.locator('.drawing-type-row').evaluate(el=>{el.scrollLeft=el.scrollWidth;});
    await branches.getByRole('heading',{name:'竣工文件'}).scrollIntoViewIfNeeded();
    assert.ok(await branches.getByRole('heading',{name:'竣工文件'}).evaluate(el=>el.getBoundingClientRect().right<=innerWidth));
    await page.setViewportSize({width:1366,height:900});
    await login(6);assert.equal(await frame(5).count(),0);
    await login(1);assert.equal(await frame(5).count(),0);
    await login(5);await open('项目说明');await dialog.getByLabel('审核人',{exact:false}).first().selectOption('6');await send();
    await login(6);assert.equal(await own.locator('.dispatch-file-card').count(),5);
    assert.equal(await own.locator('input[type=file],.drawing-file-group').count(),0);
    assert.equal(await own.locator('.card-empty').count(),4);
    assert.equal(await own.locator('.card-review-badge').textContent(),'1 待审');assert.equal(await own.getByText('合同.docx').count(),0);
    await page.goto('/#overview');await page.locator('#overview-tasks [data-file-open]').first().click();
    await dialog.getByLabel('审核意见').fill('请补充说明');await dialog.getByRole('button',{name:'退回修改'}).click();await closed();
    await login(5);await open('项目说明');await dialog.getByText('请补充说明').waitFor();
    await dialog.getByLabel('项目说明.txt 升版').setInputFiles(file('修订说明.txt','two'));
    await dialog.getByRole('heading',{name:'修订说明.txt',exact:true}).waitFor();await dialog.locator('[name=reviewer_id]').selectOption('6');await send();
    await login(6);await open('修订说明');await dialog.getByRole('button',{name:'审核通过'}).click();await closed();
    await login(5);await open('修订说明');await dialog.getByLabel('修订说明.txt 升版').setInputFiles(file('下一版草稿.txt','private'));
    await dialog.getByRole('heading',{name:'下一版草稿.txt',exact:true}).waitFor();
    const deleteDraft=async()=>{
      await dialog.getByRole('button',{name:'删除草稿',exact:true}).click();
      await dialog.getByRole('button',{name:'确认删除',exact:true}).click();await closed();
    };
    await dialog.getByRole('button',{name:'删除草稿',exact:true}).click();await dialog.getByRole('button',{name:'取消',exact:true}).click();
    await dialog.getByRole('heading',{name:'下一版草稿.txt',exact:true}).waitFor();await deleteDraft();
    await open('修订说明');assert.equal(await dialog.getByRole('button',{name:'删除草稿',exact:true}).count(),0);
    await dialog.getByLabel('修订说明.txt 升版').setInputFiles(file('第二份草稿.txt','V4'));
    await dialog.getByRole('heading',{name:'第二份草稿.txt',exact:true}).waitFor();await dialog.getByText(/V0\.04 · 私人草稿/).first().waitFor();await deleteDraft();
    await open('接线.dwg');await deleteDraft();await group.getByText('接线.dwg',{exact:true}).waitFor({state:'detached'});
    assert.equal(await group.getByLabel('向电气接线图添加文件').count(),1);
    await open('合同.docx');await dialog.getByLabel('合同.docx 升版').setInputFiles(file('合同修订.docx','revised'));
    await dialog.getByRole('heading',{name:'合同修订.docx',exact:true}).waitFor();await dialog.getByText('版本记录').click();
    await dialog.locator('.file-history').getByRole('button',{name:'删除草稿'}).click();
    await dialog.getByText(/「合同.docx」的 V0\.01/).waitFor();await dialog.getByRole('button',{name:'确认删除'}).click();await closed();
    await open('合同修订.docx');await dialog.getByText('版本记录').click();await dialog.locator('.file-history b').first().waitFor();
    assert.deepEqual(await dialog.locator('.file-history b').allTextContents(),['V0.02']);
    await login(4);
    const myCenter=board.locator('[data-assignee-toggle][data-owner="4"]'), peer=board.locator('[data-assignee-toggle][data-owner="5"]');
    await board.evaluate(el=>{for(const id of [5,4,4,5,4])el.querySelector(`[data-assignee-toggle][data-owner="${id}"]`).click();});
    await page.waitForFunction(()=>!document.querySelector('[data-project-files="1"]').getAnimations().length);
    await frame(4).waitFor();assert.equal(await frame(5).count(),0);
    await myCenter.press('Enter');await frame(4).waitFor({state:'detached'});await peer.press('Space');
    assert.deepEqual(await board.locator('[data-frame-owner]').evaluateAll(nodes=>nodes.map(n=>n.dataset.frameOwner)),['5']);
    assert.equal(await own.locator('.dispatch-file-card').count(),1);assert.equal(await own.locator('input[type=file]').count(),0);
    assert.equal(await own.locator('.card-review-badge').count(),0);await open('修订说明');await dialog.getByText('版本记录').click();
    const link=dialog.locator('.file-history').getByRole('link',{name:'修订说明.txt'});const url=await link.getAttribute('href');
    assert.equal(await (await ctx.request.get(url)).text(),'two');assert.equal((await ctx.request.get(url.replace(/2$/,'3'))).status(),404);
    await login(5);await group.getByLabel('向电气接线图添加文件').setInputFiles(file('接线说明.txt','说明'));
    await open('接线说明');await dialog.locator('[name=reviewer_id]').selectOption('6');await dialog.getByLabel('启用标准化').check();await dialog.getByLabel('标准化审核人').selectOption('8');await send();
    await login(8);await open('接线说明');await dialog.getByRole('button',{name:'标准化通过'}).click();await closed();
    await page.reload();await board.locator('[data-assignee-toggle][data-owner="5"]').click();await own.getByText('接线说明.txt',{exact:true}).waitFor();
    assert.equal(await own.locator('.dispatch-file-card').count(),5);
    await group.getByRole('button',{name:/接线说明.*待审核.*我已审核/}).waitFor();
    assert.equal(await own.locator('.card-review-badge').count(),0);
    await own.getByText('修订说明.txt',{exact:true}).waitFor();
    assert.equal(await own.getByText('合同修订.docx',{exact:true}).count(),0);
    await login(6);assert.equal(await branches.locator('.drawing-file-group').count(),1);
    assert.equal(await parent.locator('.card-review-badge').textContent(),'1 待审');
    assert.equal(await group.locator('.card-review-badge').textContent(),'1 待审');
    assert.equal(await branches.locator('input[type=file]').count(),0);assert.equal(await group.getByText('接线.dwg').count(),0);
    await fold.click();assert.equal(await branches.isVisible(),false);assert.equal(await parent.locator('.card-review-badge').textContent(),'1 待审');
    assert.deepEqual(errors,[]);console.log('PASS project cards, subtype upload, draft deletion and cancellation, historical draft deletion, revisions after deletion, review badges and shared closed versions');
  }finally{await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
