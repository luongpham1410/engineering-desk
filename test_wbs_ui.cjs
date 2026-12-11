const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {spawn} = require('node:child_process');
const {once} = require('node:events');
const {createInterface} = require('node:readline');
const {chromium} = require('playwright');

// Read the two original workbooks; all writes use a disposable demo host.
const [mechanical,electrical,output] = process.argv.slice(2);
const serverCode = `
import os, tempfile, threading
from pathlib import Path
with tempfile.TemporaryDirectory() as tmp:
    os.environ['DESK_DATA']=str(Path(tmp)/'data')
    from server import LocalServer
    import workflow as wf
    db=Path(tmp)/'qa.sqlite3'
    wf.initialize(db,True)
    with LocalServer(('127.0.0.1',0),db,True) as app:
        worker=threading.Thread(target=app.serve_forever); worker.start()
        print(app.server_port,flush=True)
        try: input()
        finally: app.shutdown();worker.join()
`;
async function run(){
  assert(fs.existsSync(mechanical)&&fs.existsSync(electrical)&&output,'pass both source workbooks and an evidence directory');
  fs.mkdirSync(output,{recursive:true});
  const service=spawn(path.resolve(__dirname,'../runtime/python.exe'),['-B','-X','utf8','-c',serverCode],{cwd:__dirname,windowsHide:true,stdio:['pipe','pipe','inherit']});
  const finished=once(service,'exit');
  const lines=createInterface({input:service.stdout});
  let browser;
  try{
    const [port]=await once(lines,'line');const base='http://127.0.0.1:'+port;
    browser=await chromium.launch({channel:'msedge'});
    const page=await browser.newPage({viewport:{width:1500,height:950}}),errors=[];
    page.on('pageerror',e=>errors.push(e.message));page.setDefaultTimeout(10000);
    async function shot(name){await page.screenshot({path:path.join(output,name+'.png')});assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'page overflow '+name);}
    async function call(endpoint,body){const r=await page.request.post(base+'/api/'+endpoint,{headers:{Origin:base},data:body});assert.equal(r.status(),200,await r.text());return r.json();}
    async function data(){return (await page.request.get(base+'/api/state')).json();}
    async function update(project,fields){
      const {wbs}= (await data()).projects.find(p=>p.id===project);
      return call('wbs/update',{project,revision:wbs.revision,...fields});
    }
    function planDate(plan,step,field){return plan.locator(`[data-step="${step}"] [data-date-field="${field}"]`);}
    async function checkDates(plan,step,dates){
      for(const [field,date] of Object.entries(dates))assert.equal((await planDate(plan,step,field).innerText()).trim().split(/\s+/).at(-1),date,`${step} ${field}`);
    }
    async function checkBar(plan,step,{start_at,due_at}){
      const bar=plan.locator(`[data-step="${step}"] [data-schedule-bar]`);
      assert(await bar.isVisible(),`${step} time bar`);
      assert.deepEqual(await bar.evaluate(el=>[el.dataset.from,el.dataset.to]),[start_at,due_at]);
    }
    async function openBook(file){
      await page.getByRole('button',{name:'导入计划表',exact:true}).click();await page.locator('[data-wb-book]').setInputFiles(file);
      await page.locator('[data-prefix]').check();await page.locator('[data-preview]').click();await page.locator('.wb-import-count').waitFor();
    }
    await page.goto(base+'/#overview');await page.locator('[data-wbs=signal]').first().click();await page.locator('[data-wb-filter=filter]').selectOption('');
    await openBook(mechanical);assert.equal(await page.locator('[data-trade]').inputValue(),'机械设计');assert.equal(await page.locator('[data-map=wbs]').inputValue(),'1');
    await page.locator('[data-sheet]').selectOption('后续项目');await page.keyboard.press('Escape');
    await openBook(electrical);assert.equal(await page.locator('[data-map=wbs]').inputValue(),'2');assert.equal(await page.locator('[data-trade]').inputValue(),'电气设计');
    await page.getByText('交付节点日期映射',{exact:true}).click();await page.selectOption('[data-map=brief]','8');await page.locator('[data-preview]').click();await page.locator('.wb-import-count').waitFor();
    const checks=page.locator('[data-include]:checked');await checks.first().waitFor();
    await checks.evaluateAll(inputs=>{for(const input of inputs.slice(1))input.click();});
    await page.locator('[data-commit]').click();await page.locator('.wb-matrix tbody tr').first().waitFor();
    assert.equal(await page.locator('.wb-matrix tbody tr').count(),10);assert(await page.locator('[data-wb-new]').isChecked());
    const p=(await data()).projects.find(p=>p.code==='T-261853');assert(p);
    await page.locator('[data-wb-all]').check();await page.locator('[data-wbs=merge]').click();
    await page.locator('.wb-merge-warning').getByText('共用一条流程',{exact:false}).waitFor();
    assert.equal(await page.locator('.wb-form [type=submit]').isEnabled(),true);
    await page.locator('[name=same_spec]').check();await page.locator('.wb-form [type=submit]').click();await page.locator('.wb-form').waitFor({state:'hidden'});
    await page.locator('[data-wbs=assign]').click();await page.selectOption('[name=owner]','4');await page.getByRole('button',{name:'确认派工'}).click();await page.locator('.wb-form').waitFor({state:'hidden'});
    await page.locator('thead [data-wbs=phase-date][data-value=preparation_total]').click();
    assert.equal(await page.locator('.wb-calendar-month').count(),2);
    await shot('排期日历-桌面');await page.setViewportSize({width:390,height:844});await shot('排期日历-手机');
    assert(await page.locator('.wb-calendar').evaluate(el=>el.scrollWidth>el.clientWidth));await page.setViewportSize({width:1500,height:950});
    const firstDate=await page.locator('[data-wb-calendar-date]').first().getAttribute('data-wb-calendar-date');
    const endDate=await page.evaluate(value=>{const d=new Date(value+'T00:00:00Z');d.setUTCDate(d.getUTCDate()+3);return d.toISOString().slice(0,10);},firstDate);
    await page.locator(`[data-wb-calendar-date="${firstDate}"]`).click();await page.locator(`[data-wb-calendar-date="${endDate}"]`).click();
    assert.equal(await page.locator('[name=start_at_display]').inputValue(),firstDate);assert.equal(await page.locator('[name=due_at_display]').inputValue(),endDate);
    await page.getByRole('button',{name:'保存日期'}).click();await page.locator('.wb-form').waitFor({state:'hidden'});
    assert((await page.locator('.wb-matrix tbody tr').last().innerText()).includes(endDate));
    assert((await page.locator('.wb-phase-date[data-value=preparation_total]').innerText()).includes(endDate));await shot('分配矩阵-桌面');
    await page.setViewportSize({width:390,height:844});await shot('分配矩阵-手机');assert(await page.locator('.wb-scroll').evaluate(el=>el.scrollWidth>el.clientWidth));await page.setViewportSize({width:1500,height:950});
    await openBook(electrical);assert((await page.locator('.wb-preview-rows>div').first().innerText()).includes('10 项已存在'));await page.keyboard.press('Escape');
    await page.locator('[data-wbs=add]').click();await page.fill('[name=wbs]','T-261853.3.1.01.021-032');await page.locator('.wb-form [type=submit]').click();await page.waitForFunction(()=>document.querySelectorAll('.wb-matrix tbody tr').length===2);
    assert((await page.locator('.wb-matrix tbody').innerText()).includes('.032'));
    const electricalRows=(await data()).projects.find(x=>x.id===p.id).wbs.rows;
    const merged=electricalRows.find(r=>r.code.endsWith('.021')), other=electricalRows.find(r=>r.code.endsWith('.031'));
    const preparation={start_at:firstDate,due_at:endDate};
    const production={start_at:'2027-01-05',due_at:'2027-02-18'};
    const bom={start_at:production.start_at,due_at:'2027-02-16'};
    const otherDates={start_at:'2027-03-01',due_at:'2027-03-12'};
    await update(p.id,{action:'date',ids:[merged.id],node:'production_total',...production});
    await update(p.id,{action:'date',ids:[other.id],node:'preparation_total',...otherDates});
    const seed=Array.from({length:24},(_,i)=>({code:'QA-'+i,name:'排程验收项目 '+String(i+1).padStart(2,'0'),wbs:'QA'+i+'.001',product:'试验舱'}));
    await call('wbs/import',{trade:'机械设计',rows:seed});
    await page.goto(base+'/#projects/detail/'+p.id);
    await page.reload();
    const sidebarProjects=page.locator('.desk-project-list');
    await sidebarProjects.waitFor();
    async function scrollProjectsToBottom(){
      const top=await sidebarProjects.evaluate(list=>{
        list.scrollTop=list.scrollHeight;
        return list.scrollTop;
      });
      assert(top>0,'sidebar fixture needs a scrollable project list');
      return top;
    }
    async function openSidebarProject(offset){
      const link=sidebarProjects.getByRole('link').nth(offset);
      const href=await link.getAttribute('href');
      await link.click();
      await sidebarProjects.locator(`[href="${href}"][aria-current=page]`).waitFor({state:'attached'});
    }
    const desktopTop=await scrollProjectsToBottom();
    for(const offset of [-1,-2]){
      await openSidebarProject(offset);
      assert.equal(await sidebarProjects.evaluate(list=>list.scrollTop),desktopTop,'desktop list position after switching projects');
    }
    await shot('左侧项目列表滚动-桌面');
    await page.setViewportSize({width:390,height:844});
    const openNav=page.getByRole('button',{name:'导航',exact:true});
    await openNav.click();
    const mobileTop=await scrollProjectsToBottom();
    await openSidebarProject(-3);
    await openNav.click();
    assert.equal(await sidebarProjects.evaluate(list=>list.scrollTop),mobileTop,'mobile list position after reopening navigation');
    await shot('左侧项目列表滚动-手机');
    await page.setViewportSize({width:1500,height:950});
    await page.goto(base+'/#projects');await page.reload();await page.waitForFunction(()=>document.querySelectorAll('.wb-list-row').length>=25);
    await page.locator('.wb-list-row').filter({hasText:p.name}).click();await page.locator('.wb-detail .wb-person summary').first().click();await shot('项目总表-桌面');
    await page.getByRole('button',{name:'按设计人'}).click();await page.locator('.wb-list-row').filter({hasText:'张三'}).click();await shot('设计人总表-桌面');
    await page.setViewportSize({width:390,height:844});await shot('项目总表-手机');
    await page.goto(base+'/#overview');await page.locator('.wb-signals').waitFor();await shot('交付关注-手机');await page.setViewportSize({width:1500,height:950});await shot('交付关注-桌面');
    await call('demo-login',{userId:4});await page.goto(base+'/#tasks');await page.reload();
    const assignedTask=(await data()).tasks.find(task=>task.project_id===p.id&&task.wbs_due_at!=null);
    assert(assignedTask);
    await page.locator(`.task-record[data-action="task"][data-id="${assignedTask.id}"]`).click();
    const taskDeadline=page.locator('#dialog [data-wbs-task-deadline] time');
    assert.equal(await taskDeadline.getAttribute('datetime'),otherDates.due_at);
    await shot('WBS任务截止日期-桌面');
    await page.setViewportSize({width:390,height:844});await shot('WBS任务截止日期-手机');
    await page.setViewportSize({width:1500,height:950});await page.keyboard.press('Escape');
    await page.goto(base+'/#projects/detail/'+p.id);await page.locator('.desk-section:not([hidden]) .wb-person').first().waitFor();
    assert.equal(await page.locator('.desk-section:not([hidden]) .wb-person').count(),1);assert.equal(await page.locator('[data-wbs=import]').count(),0);
    const designerPlan=page.locator('#workspace-section-plan > .design-plan');
    await designerPlan.locator('[data-plan-body] .flow-lane').first().waitFor();
    await designerPlan.locator(`[data-flow-node=bom] time[datetime="${bom.due_at}"]`).waitFor();
    await designerPlan.locator('[data-flow-node=bom]').click();
    assert.match(await designerPlan.locator('[data-node-files]:visible').innerText(),/2027-01-05 至 2027-02-16/);
    assert.equal(await designerPlan.locator('[data-wb-plan-edit]').count(),0);
    await designerPlan.getByRole('button',{name:'表格',exact:true}).click();
    await designerPlan.locator('[data-plan-body] table').waitFor();
    await checkDates(designerPlan,'preparation_total',preparation);
    await checkDates(designerPlan,'brief',preparation);
    await checkDates(designerPlan,'production_total',production);
    await checkDates(designerPlan,'bom',bom);
    const designerWbs=designerPlan.getByRole('combobox',{name:'选择 WBS'});
    assert.match(await designerWbs.locator('option:checked').innerText(),/021\^030/);
    await designerWbs.selectOption(String(other.flow_id));
    await checkDates(designerPlan,'interface',otherDates);
    assert.equal((await planDate(designerPlan,'bom','due_at').innerText()).trim(),'未排期');
    await designerWbs.selectOption(String(merged.flow_id));
    await designerPlan.getByRole('button',{name:'甘特图',exact:true}).click();
    await designerPlan.locator('[data-plan-body] .wg').waitFor();
    await checkDates(designerPlan,'brief',preparation);
    await checkBar(designerPlan,'brief',preparation);
    await checkBar(designerPlan,'production_total',production);
    await checkBar(designerPlan,'bom',bom);
    assert.equal(await designerPlan.locator('[data-plan-gantt-date]:visible').count(),0);
    await shot('设计人员甘特图-桌面');
    await page.setViewportSize({width:390,height:844});await page.reload();
    await designerPlan.locator('.wg-scroll').scrollIntoViewIfNeeded();await shot('设计人员甘特图-手机');
    assert(await designerPlan.locator('.wg-scroll').evaluate(el=>el.scrollWidth>el.clientWidth));
    await page.setViewportSize({width:1500,height:950});
    await designerPlan.getByRole('button',{name:'流程',exact:true}).click();
    await shot('设计人员计划直接显示-桌面');
    await page.setViewportSize({width:390,height:844});await shot('设计人员计划直接显示-手机');await page.setViewportSize({width:1500,height:950});
    await page.locator('.desk-section:not([hidden]) .wb-person>summary').click();assert((await page.locator('.desk-section:not([hidden]) .wb-work').first().innerText()).includes('021^030'));
    const overview=page.locator('#workspace-section-overview');
    await page.locator('button[data-section=overview]').click();
    assert.equal(await overview.locator('.wb-flows,.wb-tracks').count(),0);
    assert.equal(await overview.locator('.wb-stage-card').count(),1);
    assert.equal(await overview.getByRole('link',{name:'分配矩阵'}).count(),0);
    assert.equal(await page.getByRole('button',{name:'派发任务',exact:true}).count(),0);
    await overview.locator('[data-expand-designer="4"]').click();
    await overview.locator('.wb-work > summary').first().click();
    await overview.getByRole('button',{name:'关联节点文件'}).first().click();await page.locator('.wb-form').waitFor();await page.keyboard.press('Escape');
    await call('demo-login',{userId:1});const extra=await call('wbs/import',{trade:'机械设计',rows:[{name:p.name,code:p.code,wbs:'T-261853.3.1.01.021'}]});
    await update(p.id,{action:'assign',phase:'production',ids:[other.id],owner:6});
    await update(p.id,{action:'date',ids:[other.id],node:'production_total',...production});
    const revision=(await data()).projects.find(x=>x.id===p.id).wbs.revision;
    await call('wbs/update',{action:'assign',project:p.id,revision,ids:[extra.added[0].id],owner:5,due_at:'2027-01-31'});
    await call('demo-login',{userId:5});const upload=await page.request.post(`${base}/api/projects/${p.id}/file-cards/upload?owner=5&category=cost`,{headers:{Origin:base,'Content-Type':'application/octet-stream','X-Filename':'sample-cost.txt'},data:Buffer.from('Sample cost')});assert(upload.ok(),await upload.text());
    const file=(await upload.json()).id,workId=extra.added[0].id;
    await call('wbs/update',{action:'files',project:p.id,revision:(await data()).projects.find(x=>x.id===p.id).wbs.revision,ids:[workId],file});
    await call('demo-login',{userId:6});await page.goto(base+'/#projects/detail/'+p.id+'/plan');await page.reload();
    const splitPlan=page.locator('#workspace-section-plan > .design-plan');
    await splitPlan.locator('[data-flow-node=bom] time').waitFor();
    assert.equal(await splitPlan.locator('[data-flow-node=brief]').count(),0);
    await splitPlan.getByRole('button',{name:'表格',exact:true}).click();
    await checkDates(splitPlan,'production_total',production);
    assert.equal(await splitPlan.locator('[data-step=preparation_total]').count(),0);
    await call('demo-login',{userId:1});await page.goto(base+'/#projects/detail/'+p.id+'/plan');await page.reload();await page.locator('.desk-section:not([hidden]) .wb-tracks').waitFor();
    const managerPlan=page.locator('#workspace-section-plan > .design-plan');
    await managerPlan.locator('[data-plan-person="4"]').click();
    await managerPlan.getByRole('button',{name:'表格',exact:true}).click();
    await managerPlan.getByRole('combobox',{name:'选择 WBS'}).selectOption(String(merged.flow_id));
    await checkDates(managerPlan,'brief',preparation);
    await checkDates(managerPlan,'bom',bom);
    assert.equal(await managerPlan.locator('input[type=date]').count(),0);
    await managerPlan.getByRole('link',{name:'调整排期'}).waitFor();
    await managerPlan.locator('.flow-sheet thead').scrollIntoViewIfNeeded();
    await shot('管理人员计划表-桌面');
    await managerPlan.getByRole('button',{name:'甘特图',exact:true}).click();
    await checkBar(managerPlan,'bom',bom);
    await managerPlan.getByRole('combobox',{name:'选择 WBS'}).selectOption(String(other.flow_id));
    await checkBar(managerPlan,'interface',otherDates);
    assert.equal(await managerPlan.locator('[data-step=bom]').count(),0);
    await managerPlan.getByRole('link',{name:'调整排期'}).click();
    await page.locator(`.wb-matrix [data-wb-id="${other.id}"]:checked`).waitFor();
    assert.match(await page.locator('.wb-tools .primary').innerText(),/电气设计/);
    await page.goBack();
    await managerPlan.getByRole('combobox',{name:'选择 WBS'}).waitFor();
    assert(await page.locator('project-drawing-branches').evaluateAll(nodes=>nodes.every(n=>n.source&&n.row)));
    await page.locator('button[data-section=overview]').click();
    const card=overview.locator('[data-wb-stage-owner="5"]');
    assert.equal(await card.locator('[data-wb-stage-step]').count(),9);
    const cost=card.locator('[data-wb-stage-step=cost]');await cost.click();
    const panel=card.locator(':scope > [data-node-files]');await panel.locator('.wb-node > summary').click();
    await panel.locator('.wb-node .card-file-link').getByText('sample-cost.txt',{exact:true}).waitFor();
    await panel.getByRole('button',{name:'收起明细'}).click();assert(await cost.evaluate(el=>el===document.activeElement));
    await card.locator('[data-expand-designer]').click();await card.locator('.flow-lane').first().waitFor();
    await overview.getByRole('button',{name:'打开计划'}).click();assert(page.url().endsWith('/plan'));
    await page.locator('button[data-section=overview]').click();
    assert.equal(await overview.getByRole('link',{name:'分配矩阵'}).count(),0);
    await page.getByRole('button',{name:'派发任务',exact:true}).click();await page.locator('.wb-matrix').waitFor();
    const projects=(await data()).projects,unassigned=projects.find(x=>x.code==='QA-0');
    await page.goto(`${base}/#projects/detail/${unassigned.id}/overview`);
    const pending=overview.locator('[data-wb-stage-owner="0"]');await pending.locator('[data-expand-designer]').click();await pending.locator('.wb-work').waitFor();
    await pending.locator('[data-wb-stage-step=cost]').click();await pending.locator(':scope > [data-node-files] .wb-node').waitFor();
    const [yesterday,today]=await page.evaluate(()=>[deskGanttDateKey(deskGanttShift(todayDate(),-1)),todayDate()]);
    const deadlines=[
      [merged.id,'dfmea',yesterday],[other.id,'dfmea',today],
      [merged.id,'cost',today],[other.id,'cost',today],[extra.added[0].id,'cost',yesterday]
    ];
    for(const [id,node,date] of deadlines){
      await update(p.id,{action:'date',ids:[id],node,start_at:date,due_at:date});
    }
    await page.goto(base+'/#projects');await page.reload();
    await page.locator('.wb-list-row').filter({hasText:p.name}).click();
    const table=page.locator('.wb-detail .wb-tracks');
    const row=table.locator('tr').filter({has:page.locator('[data-wb-track="4"]')});
    const overdue=row.locator('[data-wb-track-node=dfmea] .overdue');
    await overdue.waitFor();
    assert.match(await overdue.locator('.wb-node-deadline').getAttribute('title'),/1 条流程逾期未交/);
    assert.match(await page.locator('.wb-detail .wb-risk').filter({hasText:'逾期未交'}).textContent(),new RegExp('DFMEA · '+yesterday));
    assert.equal(await row.locator('[data-wb-track-node=cost] .overdue').count(),0);
    assert.equal(await table.locator('tr').filter({has:page.locator('[data-wb-track="5"]')}).locator('[data-wb-track-node=dfmea] .overdue').count(),0);
    const colors=await overdue.evaluate(el=>[getComputedStyle(el).color,getComputedStyle(el.querySelector('.wb-node-deadline')).color,getComputedStyle(el).backgroundColor]);
    assert.equal(colors[0],colors[1]);
    assert.notEqual(colors[2],'rgba(0, 0, 0, 0)');
    await table.scrollIntoViewIfNeeded();await shot('设计流程逾期-桌面');
    await page.setViewportSize({width:390,height:844});await table.scrollIntoViewIfNeeded();await shot('设计流程逾期-手机');
    await page.setViewportSize({width:1500,height:950});
    const cleared=await page.evaluate(({project,flow})=>{
      const copy=structuredClone(state.projects.find(item=>item.id===project));
      const weight=assignmentProgressCategories.find(([key])=>key==='dfmea')[2];
      copy.wbs.rows.filter(r=>r.flow_id===flow).forEach(r=>{r.parts.dfmea=weight;});
      return !wbsDesignerTracks(copy).get(4).nodes.find(n=>n.key==='dfmea').overdue;
    },{project:p.id,flow:merged.flow_id});
    assert(cleared,'credited nodes are no longer overdue');
    await page.goto(`${base}/#projects/detail/${p.id}/overview`);
    const overdueDot=overview.locator('[data-wb-stage-owner="4"] [data-wb-stage-step="dfmea"].overdue');
    await overdueDot.waitFor();
    assert.match(await overdueDot.getAttribute('aria-label'),/1 条流程逾期未交/);
    assert.equal(await overdueDot.locator('i').evaluate(el=>getComputedStyle(el).backgroundColor),'rgb(237, 33, 59)');
    assert.equal(await overdueDot.evaluate(el=>getComputedStyle(el).backgroundColor),'rgba(0, 0, 0, 0)');
    assert.equal(await overview.locator('[data-wb-stage-owner="4"] [data-wb-stage-step="cost"].overdue').count(),0);
    const completedDot=overview.locator('[data-wb-stage-owner="5"] [data-wb-stage-step="cost"]');
    assert.match(await completedDot.getAttribute('class'),/\bdone\b/);
    assert.equal(await completedDot.locator('time').getAttribute('datetime'),yesterday);
    assert.doesNotMatch(await completedDot.getAttribute('class'),/\boverdue\b/);
    await overview.locator('.flow-overview').scrollIntoViewIfNeeded();
    await shot('项目详情逾期-桌面');
    await page.setViewportSize({width:390,height:844});
    await overdueDot.scrollIntoViewIfNeeded();
    await shot('项目详情逾期-手机');
    await page.setViewportSize({width:1500,height:950});
    const legacy=projects.find(x=>x.status==='active'&&!x.review_only&&!x.wbs&&Object.keys(x.assignee_progress||{}).length);assert(legacy);
    const [legacyOwner,legacyParts]=Object.entries(legacy.assignee_progress_parts)[0];
    const legacyNode=await page.evaluate(parts=>assignmentProgressCategories.find(([key,,weight])=>parts[key]<weight)[0],legacyParts);
    const legacyRevision=legacy.step_schedules?.[legacyOwner]?.[legacyNode]?.revision??0;
    const saved=await page.request.patch(`${base}/api/projects/${legacy.id}/designers/${legacyOwner}/schedule/${legacyNode}`,{
      headers:{Origin:base},data:{field:'due_at',value:yesterday,revision:legacyRevision}
    });
    assert(saved.ok(),await saved.text());
    await page.goto(`${base}/#projects/detail/${legacy.id}/overview`);await page.reload();
    await overview.locator(`[data-flow-owner="${legacyOwner}"][data-flow-node="${legacyNode}"].overdue`).waitFor();
    assert.equal(await overview.locator('.wb-stage-card,.wb-stage-key').count(),0);
    await page.locator('button[data-section=plan]').click();
    await page.locator('#workspace-section-plan .flow-sheet [data-step=brief] input[type=date]').first().waitFor();
    assert.equal(await page.locator('#workspace-section-plan [data-wb-plan-flow]').count(),0);
    await page.getByRole('button',{name:'派发任务',exact:true}).click();
    await page.getByText('暂无项目 WBS',{exact:true}).waitFor();
    await page.getByRole('button',{name:'添加 WBS',exact:true}).waitFor();
    await page.getByRole('link',{name:'返回项目详情'}).click();
    await page.getByRole('button',{name:'派发任务',exact:true}).waitFor();
    const archived=projects.find(x=>x.status==='closed');assert(archived);
    await page.goto(`${base}/#projects/detail/${archived.id}/overview`);
    await overview.getByRole('heading',{name:'阶段进度'}).waitFor();
    assert.equal(await page.getByRole('button',{name:'派发任务',exact:true}).count(),0);
    assert.deepEqual(errors,[]);console.log('PASS: workbook import, WBS merge, matching plan dates across matrix/sheet/flow/Gantt, independent WBS and split-phase scope, editable legacy schedule, desktop/mobile screenshots; no page errors.');
  }finally{
    if(browser)await browser.close();service.stdin.end('\n');lines.close();await finished;
  }
}
run().catch(err=>{console.error(err);process.exitCode=1;});
