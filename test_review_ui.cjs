// Run only against a fresh demo database. The test returns and revises its sample drawings.
const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const path=require('node:path');
(async()=>{
  const origin=process.argv[2],browser=await chromium.launch({executablePath:process.env.BROWSER_EXE,headless:true});
  try{
    const ctx=await browser.newContext({baseURL:origin,viewport:{width:1400,height:900}}), page=await ctx.newPage();page.setDefaultTimeout(8000);
    const errors=[];page.on('pageerror',e=>errors.push(e.message));
    assert.equal((await (await ctx.request.get('/api/session')).json()).demo,true);
    const as=async n=>assert.equal((await ctx.request.post('/api/demo-login',{data:{userId:n},headers:{Origin:origin}})).status(),200);
    await as(3);await page.goto('/');const task=page.locator('#overview-tasks button[data-action=drawing]',{hasText:'工位防护罩展开图'});await task.click();
    const frame=page.frameLocator('.markup-frame');await frame.locator('canvas:visible').waitFor();assert.equal(await frame.locator('#permission').innerText(),'可批注');
    assert.ok((await page.locator('.markup-frame').boundingBox()).width>1200);
    const sheet=await task.getAttribute('data-id'), endpoint=`/api/drawings/${sheet}/versions/1/markups/1`;
    const marks=async()=>(await (await ctx.request.get(endpoint)).json()).layers[0].marks;
    async function drag(mouse,x,y,dx,dy){
      await mouse.move(x,y);await mouse.down();await mouse.move(x+dx,y+dy,{steps:5});await mouse.up();
    }
    function assertShift(before,after,dx,dy,box){
      assert.equal(after.length,before.length);
      for(const [i,[x,y]] of after.entries()){
        assert.ok(Math.abs((x-before[i][0])*box.width-dx)<1);
        assert.ok(Math.abs((y-before[i][1])*box.height-dy)<1);
      }
    }
    async function checkWheelZoom(host,editor){
      const canvas=editor.locator('#sheet'),stage=editor.locator('#stage');
      const initial=await canvas.boundingBox(),visible=await stage.boundingBox();
      const x=Math.round(visible.x+visible.width*.6),y=Math.round(visible.y+visible.height*.4);
      const u=(x-initial.x)/initial.width,v=(y-initial.y)/initial.height;
      const client=await ctx.newCDPSession(host);
      async function wheel(deltaY,ctrl){
        await client.send('Input.dispatchMouseEvent',{type:'mouseWheel',x,y,deltaX:0,deltaY,modifiers:ctrl?2:0});
        await canvas.evaluate(el=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))));
      }
      try{
        await wheel(-100,true);
        const enlarged=await canvas.boundingBox();assert.ok(enlarged.width>initial.width*1.15);
        assert.ok(Math.abs(enlarged.x+enlarged.width*u-x)<2 && Math.abs(enlarged.y+enlarged.height*v-y)<2,'cursor stays on the same drawing point');
        const top=await stage.evaluate(el=>el.scrollTop);
        await wheel(110,false);assert.ok(await stage.evaluate(el=>el.scrollTop)>top);assert.equal((await canvas.boundingBox()).width,enlarged.width);
        await wheel(100,true);assert.ok(Math.abs((await canvas.boundingBox()).width-initial.width)<2);
      }finally{
        await client.detach();await stage.evaluate(el=>el.scrollTo(0,0));
      }
    }
    await checkWheelZoom(page,frame);
    await frame.getByRole('button',{name:'椭圆',exact:true}).click();const canvas=frame.locator('canvas'),box=await canvas.boundingBox();
    const x=Math.round(box.x+box.width*.2),y=Math.round(box.y+90);
    await drag(page.mouse,x,y,140,50);await frame.getByText('批注已保存').waitFor();
    const [originalCircle]=await marks();
    await drag(page.mouse,x+70,y+25,60,12);await drag(page.mouse,x+130,y+37,14,8);await frame.getByText('批注已保存').waitFor();
    const moved=await marks();assert.equal(moved.length,1);assertShift(originalCircle.points,moved[0].points,74,20,box);
    await frame.getByRole('button',{name:'撤销',exact:true}).click();await frame.getByText('批注已保存').waitFor();
    assertShift(originalCircle.points,(await marks())[0].points,60,12,box);
    await frame.getByRole('button',{name:'重做',exact:true}).click();await frame.getByText('批注已保存').waitFor();assert.deepEqual(await marks(),moved);
    await drag(page.mouse,x+340,y+90,45,35);await frame.getByText('批注已保存').waitFor();
    assert.equal(await frame.locator('#r-ellipse').getAttribute('aria-pressed'),'true');
    await page.mouse.move(x+144,y+45);assert.equal(await canvas.evaluate(c=>c.style.cursor),'crosshair');
    const pop=ctx.waitForEvent('page');await frame.getByRole('button',{name:'新窗口打开 PDF'}).click();const child=await pop;await child.locator('canvas:visible').waitFor();
    await checkWheelZoom(child,child);
    await child.locator('#r-text').click();await child.locator('canvas').click({position:{x:180,y:150}});await child.locator('textarea').fill('调整开孔尺寸');await child.getByRole('button',{name:'添加文字'}).click();await child.getByText('批注已保存').waitFor();
    const textBefore=(await marks())[2],childBox=await child.locator('canvas').boundingBox();
    await drag(child.mouse,childBox.x+183,childBox.y+153,40,20);await child.getByText('批注已保存').waitFor();
    assertShift(textBefore.points,(await marks())[2].points,40,20,childBox);
    await child.locator('#r-full').click();await child.waitForFunction(()=>!!document.fullscreenElement);await child.evaluate(()=>document.exitFullscreen());
    await child.close();await page.bringToFront();await frame.getByText('已载入批注').waitFor();
    if(process.env.SCREENSHOT_DIR)await page.screenshot({path:path.join(process.env.SCREENSHOT_DIR,'drawing-review.png')});
    const saved=await (await ctx.request.get(endpoint)).json();assert.deepEqual(saved.layers[0].marks.map(m=>m.tool),['ellipse','ellipse','text']);
    await page.getByRole('button',{name:'退回修改',exact:true}).click();await page.locator('textarea[name=note]').fill('请按图中标注修改');await page.locator('button[type=submit]').click();await page.getByRole('heading',{name:'已退回修改'}).waitFor();
    await as(5);await page.goto('/');await page.locator('#overview-tasks button[data-action=drawing]',{hasText:'工位防护罩展开图'}).click();await frame.getByText('只读',{exact:true}).waitFor();assert.equal(await frame.locator('#r-rect').isVisible(),false);
    const read=await (await ctx.request.get(endpoint)).json();assert.deepEqual(read.layers[0].marks,saved.layers[0].marks);assert.equal(read.layers[0].marks[2].text,'调整开孔尺寸');assert.equal(read.editable,false);
    await page.setViewportSize({width:390,height:844});assert.ok((await page.locator('.markup-frame').boundingBox()).width<=390);
    const original=`/api/drawings/${sheet}/versions/1`, oldFile=await (await ctx.request.get(original+'/file')).body();
    const pdf=await (await ctx.request.get(original+'/pdf')).body();assert.equal(pdf.subarray(0,5).toString(),'%PDF-');
    const revised=Buffer.concat([pdf,Buffer.from('\n% Revision 2\n')]);
    await page.getByText('请按图中标注修改',{exact:false}).first().waitFor();
    const reviseFile=page.getByLabel('选择修改后的文件');await reviseFile.setInputFiles({name:'机械图-修订.pdf',mimeType:'application/pdf',buffer:revised});
    await page.getByLabel('修订说明（选填）').fill('已调整开孔尺寸');await page.getByRole('button',{name:'保存修订文件并预览'}).click();
    await frame.locator('canvas:visible').waitFor();await page.getByRole('button',{name:'提交输出文件',exact:true}).waitFor();
    assert.equal((await (await ctx.request.get(`/api/drawings/${sheet}`)).json()).drawing.status,'draft');
    await page.getByRole('button',{name:'提交输出文件',exact:true}).click();await page.locator('[name=reviewer_id]').selectOption('6');await page.getByLabel('启用标准化').check();await page.getByLabel('标准化审核人').selectOption('3');await page.getByRole('button',{name:'确认提交'}).click();await page.getByRole('button',{name:'上传新版本'}).waitFor();
    assert.deepEqual(await (await ctx.request.get(original+'/file')).body(),oldFile);
    assert.deepEqual((await (await ctx.request.get(endpoint)).json()).layers,read.layers);
    await as(3);await page.goto('/');await task.click();await frame.getByText('可批注',{exact:true}).waitFor();
    assert.deepEqual(await (await ctx.request.get(`/api/drawings/${sheet}/versions/2/file`)).body(),revised);
    const latest=await (await ctx.request.get(`/api/drawings/${sheet}`)).json();assert.equal(latest.drawing.status,'checking');assert.equal(latest.versions[0].filename,'机械图-修订.pdf');
    assert.deepEqual((await (await ctx.request.get(`/api/drawings/${sheet}/versions/2/markups/1`)).json()).layers,[]);
    assert.equal(await reviseFile.count(),0);

    await as(5);
    const post=async(url,options)=>{const res=await ctx.request.post('/api/'+url,{...options,headers:{Origin:origin,...options.headers}});assert.equal(res.status(),200,await res.text());return res.json();};
    const packName='QA-returned-set';
    const plan=await post('sets/prepare',{data:{project_id:1,checker_id:3,root:packName,files:['A.pdf','B.pdf'].map(name=>({name,size:pdf.length}))}});
    for(const name of ['A.pdf','B.pdf'])await post(`drawings/batch?project=1&checker=3&batch=${plan.token}`,{data:pdf,headers:{'X-Root':packName,'X-Filename':name,'Content-Type':'application/octet-stream'}});
    const setUrl=`sets/${plan.set_id}`;const draftPack=(await (await ctx.request.get('/api/'+setUrl)).json()).set;
    assert.equal(draftPack.status,'draft');await post(setUrl+'/submit',{data:{revision:draftPack.revision,reviewer_id:6,checker_id:3}});
    await as(3);const pack=await (await ctx.request.get('/api/'+setUrl)).json();
    await post(setUrl+'/decision',{data:{decision:'return',stage:'checking',note:'修改第二张图纸',revision:pack.set.revision}});
    await as(5);await page.goto('/');await page.locator('#overview-tasks button',{hasText:packName}).click();
    await page.getByRole('button',{name:'B',exact:true}).click();await reviseFile.setInputFiles({name:'B-revised.pdf',mimeType:'application/pdf',buffer:revised});
    await page.getByRole('button',{name:'保存修订文件并预览'}).click();await page.getByText(/当前文件 · V2/).waitFor();await page.getByRole('button',{name:'图纸包清单',exact:true}).click();
    const savedPack=await (await ctx.request.get('/api/'+setUrl)).json();assert.equal(savedPack.set.status,'returned');assert.deepEqual(savedPack.drawings.map(d=>d.version),[1,2]);
    const b=`drawings/${savedPack.drawings[1].id}`;
    assert.equal((await ctx.request.post(`/api/${b}/revise?version=1`,{headers:{Origin:origin,'X-Filename':'B.pdf'},data:pdf})).status(),409);
    await page.getByRole('button',{name:'提交整包输出文件'}).click();await page.locator('[name=reviewer_id]').selectOption('6');await page.getByLabel('启用标准化').check();await page.getByLabel('标准化审核人').selectOption('3');await page.getByRole('button',{name:'确认提交'}).click();await page.getByRole('heading',{name:'整包已提交审校'}).waitFor();
    await as(3);await page.goto('/');await page.locator('#overview-tasks button',{hasText:packName}).waitFor();
    assert.deepEqual(await (await ctx.request.get(`/api/${b}/versions/2/file`)).body(),revised);
    assert.deepEqual((await (await ctx.request.get('/api/'+setUrl)).json()).drawings.map(d=>d.status),['checking','checking']);
    assert.deepEqual(errors,[]);console.log('PASS: annotated return, designer file replacement, old history, checker inbox and selective package revision');
  }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
