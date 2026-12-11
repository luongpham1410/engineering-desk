const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const {spawn}=require('node:child_process');
const {once}=require('node:events');
const {createInterface}=require('node:readline');

const serverCode=`
import os,tempfile,threading
from pathlib import Path
with tempfile.TemporaryDirectory() as tmp:
    os.environ['DESK_DATA']=str(Path(tmp)/'data')
    from server import LocalServer
    import workflow as wf
    db=Path(tmp)/'qa.sqlite3'
    wf.initialize(db,True)
    with LocalServer(('127.0.0.1',0),db,True) as app:
        worker=threading.Thread(target=app.serve_forever);worker.start()
        print(app.server_port,flush=True)
        try: input()
        except EOFError: pass
        finally: app.shutdown();worker.join()
`;

async function main(){
  const service=spawn(path.resolve(__dirname,'../runtime/python.exe'),['-B','-X','utf8','-c',serverCode],{cwd:__dirname,windowsHide:true,stdio:['pipe','pipe','inherit']});
  const lines=createInterface({input:service.stdout}),[port]=await once(lines,'line'),origin=`http://127.0.0.1:${port}`;
  const output=fs.mkdtempSync(path.join(os.tmpdir(),'manager-analytics-'));
  const launchOptions=process.env.BROWSER_EXE?{executablePath:process.env.BROWSER_EXE,headless:true}:{channel:'msedge',headless:true};
  let browser;
  try{
    browser=await chromium.launch(launchOptions);
    const context=await browser.newContext({baseURL:origin,viewport:{width:1440,height:1000}}),page=await context.newPage(),errors=[];
    page.on('pageerror',error=>errors.push(error.message));page.setDefaultTimeout(8000);
    const login=await context.request.post('/api/demo-login',{data:{userId:1},headers:{Origin:origin}});assert.equal(login.status(),200);
    await page.addInitScript(()=>localStorage.setItem('engineering.home.v1.1',JSON.stringify({order:['delivery','projects','work'],hidden:[],width:{},tiles:6})));
    const today=await page.evaluate(()=>{const d=new Date();return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;});
    const shift=(delta)=>{const d=new Date(`${today}T12:00:00`);d.setDate(d.getDate()+delta);return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;};
    const categories=['brief','dfmea','cost','longlead','interface','purchase','drawings','bom','output'];
    const weights={brief:6,dfmea:6,cost:6,longlead:6,interface:16,purchase:9,drawings:36,bom:9,output:6};
    let omitActualDates=false,projectMode='normal';
    await page.route('**/api/state',async route=>{
      const response=await route.fetch(),data=await response.json();
      const staff=data.members.filter(person=>!['owner','admin','developer'].includes(person.role));
      assert(staff.length>=2,'demo state needs at least two design participants');
      let fileId=90000;
      const buildProject=(id,name,owner,dueConfig,completed=[])=>{
        const planId=id,flowId=id,parts=Object.fromEntries(categories.map(key=>[key,0])),files=[];
        const dates=Object.fromEntries(categories.map(key=>[key,{start_at:shift(-12),due_at:shift(24)}]));
        for(const [key,due] of Object.entries(dueConfig))dates[key]={start_at:shift(-12),due_at:due||''};
        for(const [key,due,actual,late] of completed){
          parts[key]=weights[key];dates[key]={start_at:shift(-12),due_at:due};
          const id=++fileId;files.push({id,project_id:id,owner_id:owner,category:key,group_id:null,version:1,stage:'completed',uploaded_at:actual,submitted_at:key==='purchase'?'':actual,activity_at:actual,filename:key+'.pdf'});
        }
        const row={id,code:`WBS-${id}`,product:'测试规格',trade:'机械设计',plan_id:planId,flow_id:flowId,owner_id:owner,
          phases:{preparation:{owner_id:owner},production:{owner_id:owner}},parts,files:files.map(file=>file.id)};
        const base=data.projects[0]||{};
        return {project:{...base,id,code:`P-${id}`,name,status:'active',progress:35,review_only:false,reviewer_id:null,
          assignee_progress_parts:{[owner]:parts},step_schedules:{},wbs:{rows:[row],plans:{[planId]:dates},revision:1}},files};
      };
      const ownerA=staff[0].id,ownerB=staff[1].id;
      const overdue=buildProject(99001,'分析测试 · 已逾期',ownerA,{brief:shift(-4),dfmea:shift(-4),cost:shift(-4)});
      const soon=buildProject(99002,'分析测试 · 临近',ownerB,{dfmea:shift(3)},[['brief',shift(-5),shift(-4)]]);
      const good=buildProject(99003,'分析测试 · 良好',ownerA,{brief:shift(18)},[['purchase',shift(-5),shift(-6)]]);
      const unplanned=buildProject(99004,'分析测试 · 缺排期',ownerB,{brief:''});
      const projects=[overdue,soon,good,unplanned];
      if(projectMode==='busy'){
        for(let i=0;i<22;i++){
          const owner=staff[i%staff.length].id;
          const dates=i%4===0?{drawings:shift(-3),bom:shift(-1)}:i%4===1?{drawings:shift(-7)}:i%4===2?{output:shift(4)}:{};
          projects.push(buildProject(99100+i,`测试项目 ${i+1}`,owner,dates));
        }
      }
      if(projectMode==='clear')projects.splice(0,projects.length,good);
      if(omitActualDates)for(const item of projects)for(const file of item.files){file.uploaded_at='';file.submitted_at='';file.activity_at='';}
      data.projects=projects.map(item=>item.project);data.tasks=[];data.personal_tasks=[];
      data.file_boards=Object.fromEntries(projects.map(item=>[item.project.id,[{owner:item.files[0]?.owner_id||item.project.wbs.rows[0].owner_id,groups:[],files:item.files}]]));
      await route.fulfill({response,json:data});
    });
    await page.goto('/#overview');await page.locator('.desk-analytics').waitFor();
    assert.equal(await page.getByText('交付关注',{exact:true}).count(),0,'legacy delivery panel should not be restored from saved home layout');
    assert.equal(await page.locator('.desk-risk-chart').count(),0,'project risk should not be repeated as both donut and count cards');
    assert.equal(await page.locator('.desk-analytics-method[open]').count(),0,'detailed calculation notes should start collapsed');
    assert.deepEqual(await page.locator('.desk-risk-card').evaluateAll(cards=>cards.map(card=>[card.classList[1],card.querySelector('strong').innerText.trim().match(/^\d+/)[0]])),[['good','1'],['soon','1'],['late','1'],['unplanned','1']]);
    assert.equal(await page.locator('.desk-follow-up').count(),0,'people with overdue items should not be duplicated in a second list');
    assert.equal(await page.locator('[data-phase="preparation"] .desk-node-phase-name').innerText(),'设计准备\n19 个未完成节点');
    assert.equal(await page.locator('[data-phase="production"] .desk-node-phase-name').innerText(),'设计生产\n15 个未完成节点');
    assert.equal(await page.locator('[data-phase="preparation"] [data-status="late"]').getAttribute('data-count'),'3');
    assert.equal(await page.locator('[data-phase="preparation"] [data-status="soon"]').getAttribute('data-count'),'1');
    assert.equal(await page.locator('[data-phase="preparation"] [data-status="missing"]').getAttribute('data-count'),'1');
    assert.equal(await page.locator('.desk-node-column').count(),4,'status legend should appear once for both phases');
    assert.equal((await page.locator('.desk-people-summary>div:first-child strong').innerText()).trim(),'50%');
    const rowTexts=await page.locator('.desk-person-row').allInnerTexts();assert(rowTexts.some(text=>text.includes('100%')));assert(rowTexts.some(text=>text.includes('0%')));
    assert.equal(await page.locator('.desk-person-row').count(),2);
    assert.equal(await page.locator('.desk-person-overdue,.desk-person-clear').count(),2,'rate and overdue load should be shown together');
    assert.equal(await page.locator('.desk-person-row em').count(),2,'highest and lowest rated designers should be identified');
    const firstStage=page.locator('.desk-stage-list details').first();
    await firstStage.locator('summary').click();
    assert.equal(await firstStage.getByRole('link').getAttribute('href'),'#projects/detail/99001/plan');
    await firstStage.locator('summary').click();
    await page.screenshot({path:path.join(output,'manager-analytics-desktop.png'),fullPage:true,animations:'disabled'});
    await page.locator('.desk-risk-card.late').click();await page.locator('dialog[open]').getByText('分析测试 · 已逾期').waitFor();await page.locator('dialog[open] .dialog-head button').click();
    assert.equal(await page.locator('.desk-person-row.high-load .desk-person-overdue strong').innerText(),'3个节点');
    await page.locator('.desk-person-row').first().click();await page.locator('dialog[open] .desk-analysis-dialog-list').waitFor();await page.locator('dialog[open] .dialog-head button').click();
    await page.setViewportSize({width:390,height:844});await page.reload();await page.locator('.desk-analytics').waitFor();
    assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'mobile horizontal overflow');
    await page.screenshot({path:path.join(output,'manager-analytics-mobile.png'),fullPage:true,animations:'disabled'});
    omitActualDates=true;await page.setViewportSize({width:1440,height:1000});await page.reload();await page.locator('.desk-analytics').waitFor();
    assert.equal(await page.locator('.desk-person-meter').count(),0,'participants without completion dates should not be shown as empty rate bars');
    assert.equal(await page.locator('.desk-person-rate-unavailable').count(),2,'missing rate samples should be explicit for each person');
    assert.equal(await page.locator('.desk-people-summary.unavailable').count(),1,'overall rate summary should clearly show that no samples exist');
    assert.equal(await page.locator('.desk-person-row.high-load .desk-person-overdue strong').innerText(),'3个节点','overdue workload stays visible when rate samples are unavailable');
    const noRateRow=page.locator('.desk-person-row.high-load'),nameBox=await noRateRow.locator('.desk-person-name').boundingBox(),overdueBox=await noRateRow.locator('.desk-person-overdue').boundingBox();
    assert(overdueBox.x>nameBox.x+nameBox.width,'missing rate sample must not shift overdue workload into the designer column');
    assert(Math.abs(overdueBox.y-nameBox.y)<16,'designer and workload cells should remain on the same desktop row');
    await page.screenshot({path:path.join(output,'manager-analytics-overdue-default.png'),fullPage:true,animations:'disabled'});
    projectMode='busy';omitActualDates=false;await page.reload();
    await page.locator('.desk-stage-list details').first().waitFor();
    assert.match(await firstStage.locator('summary').innerText(),/项目图纸/);
    assert.equal(await firstStage.locator('strong').innerText(),'12 项');
    await firstStage.locator('summary').click();assert.equal(await firstStage.getByRole('link').count(),12);await firstStage.locator('summary').click();
    for(const width of [1440,1280,1024,768,390,320]){
      await page.setViewportSize({width,height:900});
      const metrics=await page.locator('.desk-analytics').evaluate(area=>{
        const rect=s=>area.querySelector(s).getBoundingClientRect();
        const nodes=rect('.desk-node-chart'),stages=rect('.desk-stage-ranking'),people=rect('.desk-people-analysis');
        return {fit:area.scrollWidth<=area.clientWidth+1,separate:nodes.right<=stages.left+1||nodes.bottom<=stages.top+1,below:people.top>=Math.max(nodes.bottom,stages.bottom)-1};
      });
      assert(metrics.fit&&metrics.separate&&metrics.below,`analytics overlaps or overflows at ${width}px: ${JSON.stringify(metrics)}`);
      if(width===1440||width===390){
        await page.evaluate(()=>window.scrollTo(0,0));
        await page.screenshot({path:path.join(output,`analytics-26-projects-${width}.png`),fullPage:true,animations:'disabled'});
      }
    }
    projectMode='clear';await page.reload();await page.getByText('当前没有逾期的设计节点。').waitFor();
    assert.deepEqual(errors,[],'no browser exceptions');
    console.log(`manager analytics UI passed; screenshots: ${output}`);
    await context.close();
  }finally{
    await browser?.close();service.stdin.end();
    await once(service,'exit');
  }
}

main().catch(error=>{console.error(error);process.exitCode=1;});
