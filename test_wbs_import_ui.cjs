const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {spawn} = require('node:child_process');
const {once} = require('node:events');
const {createInterface} = require('node:readline');
const {chromium} = require('playwright');
const XLSX = require('./sheetjs-0.20.3.min.js');

const serverCode = `
import os, tempfile, threading
from pathlib import Path
with tempfile.TemporaryDirectory() as tmp:
    os.environ['DESK_DATA']=str(Path(tmp)/'data')
    from server import LocalServer
    import workflow as wf
    db=Path(tmp)/'qa.sqlite3'
    wf.initialize(db,True)
    with wf.database(db,True) as conn:
        conn.execute("UPDATE members SET team='机械设计一组' WHERE id IN (3,5)")
        conn.execute("UPDATE members SET team='机械设计二组',discipline='机械设计' WHERE id=7")
    with LocalServer(('127.0.0.1',0),db,True) as app:
        worker=threading.Thread(target=app.serve_forever); worker.start()
        print(app.server_port,flush=True)
        try: input()
        finally: app.shutdown();worker.join()
`;

async function run(){
  const output=process.argv[2];assert(output,'pass an evidence directory');fs.mkdirSync(output,{recursive:true});
  const python=path.resolve(__dirname,'../runtime/python.exe');
  const service=spawn(python,['-B','-X','utf8','-c',serverCode],{cwd:__dirname,windowsHide:true,stdio:['pipe','pipe','inherit']});
  const finished=once(service,'exit'),lines=createInterface({input:service.stdout});let browser;
  try{
    const [port]=await once(lines,'line'),base=`http://127.0.0.1:${port}`;
    browser=await chromium.launch({channel:'msedge'});
    const page=await browser.newPage({viewport:{width:1440,height:950}}),errors=[];
    page.on('pageerror',e=>errors.push(e.message));page.setDefaultTimeout(10000);
    const call=async(endpoint,body)=>{
      const response=await page.request.post(`${base}/api/${endpoint}`,{headers:{Origin:base},data:body});
      assert.equal(response.status(),200,await response.text());return response.json();
    };
    const state=async()=>(await page.request.get(`${base}/api/state`)).json();
    const shot=async name=>{
      await page.screenshot({path:path.join(output,name+'.png'),animations:'disabled'});
      assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),`page overflow: ${name}`);
      assert(await page.evaluate(()=>{
        const picker=document.querySelector('dialog[open] .wb-assignee-picker');
        return !picker||picker.scrollWidth<=picker.clientWidth+1;
      }),`assignee picker overflow: ${name}`);
    };

    const name='跨专业导入关联验收',wbs='QA-IMPORT.001';
    await page.goto(`${base}/#projects`);await page.locator('[data-wbs=import]').waitFor();
    const created=await call('wbs/import',{trade:'机械设计',rows:[{name,code:'MECH-QA',wbs,product:'同规格产品',designer:'机械计划甲'}]});
    const projectId=created.added[0].project;await page.reload();await page.locator('[data-wbs=import]').waitFor();

    const workbook=XLSX.utils.book_new();
    const sheet=XLSX.utils.aoa_to_sheet([['项目名称','项目编号','WBS 编号','产品规格','负责人'],[name,'ELEC-QA',wbs,'同规格产品','电气计划乙']]);
    XLSX.utils.book_append_sheet(workbook,sheet,'电气计划');
    const bytes=Buffer.from(XLSX.write(workbook,{type:'buffer',bookType:'xlsx'}));
    await page.locator('[data-wbs=import]').click();
    await page.locator('[data-wb-book]').setInputFiles({name:'电气导入关联验收.xlsx',mimeType:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',buffer:bytes});
    await page.locator('[data-preview]').click();await page.locator('.wb-import-count').waitFor();
    await page.locator('[data-preview-filter]').fill('不存在');assert.equal(await page.locator('.wb-preview-rows>div:not([hidden])').count(),0);
    await page.locator('[data-preview-filter]').fill(name);assert.equal(await page.locator('.wb-preview-rows>div:not([hidden])').count(),1);
    await shot('跨专业自动匹配-桌面');await page.setViewportSize({width:390,height:844});await shot('跨专业自动匹配-手机');await page.setViewportSize({width:1440,height:950});
    const preview=await page.locator('.wb-preview-rows>div').first().innerText();
    assert(preview.includes('新增电气设计分工'),preview);assert(preview.includes('电气计划乙'),preview);
    assert(preview.includes('关联项目 · MECH-QA'),preview);
    await page.locator('[data-commit]').click();await page.locator('.wb-matrix tbody tr').first().waitFor();
    assert(await page.locator('[data-wb-new]').isChecked());
    await page.getByRole('button',{name:'机械设计',exact:true}).click();
    assert.equal(await page.locator('[data-wb-new]').isChecked(),false);
    assert.match(await page.locator('.wb-matrix tbody').innerText(),/机械计划甲/);

    const projects=(await state()).projects.filter(p=>p.name===name);assert.equal(projects.length,1);
    const rows=projects[0].wbs.rows;assert.equal(new Set(rows.map(r=>r.item_id)).size,1);
    assert.deepEqual(Object.fromEntries(rows.map(r=>[r.trade,r.suggested])),{'机械设计':'机械计划甲','电气设计':'电气计划乙'});

    const electricOnly=await call('wbs/import',{trade:'电气设计',rows:[{name:'仅电气分工显示验收',code:'ELEC-ONLY',wbs:'QA-ELECTRIC.001'}]});
    const electricOnlyId=electricOnly.added[0].project;
    await page.goto(`${base}/#projects/detail/${electricOnlyId}/overview`);await page.reload();
    const dispatch=page.getByRole('button',{name:'派发任务',exact:true});
    await dispatch.waitFor();
    assert.equal(await page.getByRole('link',{name:'分配矩阵',exact:true}).count(),0);
    await dispatch.click();
    await page.locator('.wb-matrix tbody tr').first().waitFor();
    const sharedRow=page.locator('.wb-matrix tbody tr.wb-shared-row');
    assert.equal(await sharedRow.count(),1);assert((await sharedRow.innerText()).includes('QA-ELECTRIC.001'));
    assert.match(await page.locator('.wb-tools').innerText(),/机械设计分工 0 项 · 待分配 1 项/);
    assert(await sharedRow.locator('[data-wb-id]').isEnabled());
    assert(await page.locator('[data-wb-all]').isEnabled());
    assert.deepEqual(await page.locator('[data-wb-phase-owner]').allTextContents(),['待分配','待分配']);
    assert.match(await sharedRow.innerText(),/暂无排期/);
    const toolbar=page.locator('.wb-actions button');
    assert.deepEqual((await toolbar.allTextContents()).map(t=>t.trim()),['分配设计人','共用计划','合并流程','拆分','关联文件','共用受控图纸']);
    const preparationDate=page.locator('.wb-matrix thead [data-wbs=phase-date][data-value=preparation_total]');
    await preparationDate.click();
    assert.equal(await page.locator('.wb-calendar-month').count(),2);
    assert.deepEqual(await page.locator('.wb-matrix .wb-phase-title').allTextContents(),['设计准备主时间','设计生产主时间']);
    assert.equal(await page.locator('.wb-matrix thead tr:nth-child(2) th').count(),9);
    assert.equal(await page.locator('.wb-matrix tbody [data-value$="_total"]').count(),0);
    await page.keyboard.press('Escape');
    assert.equal((await state()).projects.find(p=>p.id===electricOnlyId).wbs.rows.length,1);
    await shot('机械页-仅显示项目共用WBS-桌面');await page.setViewportSize({width:390,height:844});await shot('机械页-仅显示项目共用WBS-手机');await page.setViewportSize({width:1440,height:950});
    const preparationCheck=page.getByRole('checkbox',{name:'选择设计准备派工'});
    const productionCheck=page.getByRole('checkbox',{name:'选择设计生产派工'});
    await page.locator('[data-wb-all]').check();await preparationCheck.check();await page.locator('[data-wbs=assign]').click();
    const search=page.getByRole('searchbox',{name:'搜索设计人'});
    const assignees=page.getByRole('listbox',{name:'设计人',exact:true});
    assert.deepEqual(await assignees.locator('optgroup[label^="机械设计"]').evaluateAll(groups=>groups.map(g=>g.label)),['机械设计一组','机械设计二组']);
    assert.equal(await assignees.getByRole('option',{name:'张三'}).count(),0);
    await shot('设计人按组选择-桌面');
    await page.setViewportSize({width:390,height:844});await shot('设计人按组选择-手机');
    await page.setViewportSize({width:1440,height:950});
    await search.fill('无此人员');
    assert.equal(await assignees.getByRole('option').count(),0);
    assert.match(await page.locator('[data-wb-assignee-status]').innerText(),/没有匹配/);
    assert(await page.getByRole('button',{name:'确认派工'}).isDisabled());
    await search.fill('  李四  ');await search.press('Enter');
    assert.deepEqual(await assignees.getByRole('option').allTextContents(),['李四']);
    assert.equal(await page.locator('.wb-form [name=due_at]').count(),0);
    assert.equal(await page.locator('.wb-form [name=phase]').count(),0);
    assert.equal(await page.locator('.wb-dispatch-scope').innerText(),'设计准备');
    await page.selectOption('[name=owner]','5');
    await shot('机械直接派工');await page.getByRole('button',{name:'确认派工'}).click();await page.locator('.wb-form').waitFor({state:'hidden'});
    assert.equal(await page.locator('.wb-matrix tbody tr.wb-shared-row').count(),0);
    await page.locator('[data-wb-all]').check();await preparationCheck.uncheck();await productionCheck.check();await page.locator('[data-wbs=assign]').click();
    assert.equal(await page.locator('.wb-dispatch-scope').innerText(),'设计生产');
    await page.selectOption('[name=owner]','7');
    await page.getByRole('button',{name:'确认派工'}).click();await page.locator('.wb-form').waitFor({state:'hidden'});
    assert.equal(await page.locator('[data-wb-phase-owner=preparation]').innerText(),'李四');
    assert.equal(await page.locator('[data-wb-phase-owner=production]').innerText(),(await state()).members.find(m=>m.id===7).name);
    await shot('分阶段派工-桌面');
    const mechanicalBook=XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(mechanicalBook,XLSX.utils.aoa_to_sheet([
      ['姓 名','WBS号','项目名称','产品名称','BOM搭建时间'],
      ['机械表计划人','', '仅电气分工显示验收','','2027-02-05']
    ]),'计划');
    await page.locator('[data-wbs=import]').click();
    await page.locator('[data-wb-book]').setInputFiles({name:'机械计划补录.xlsx',mimeType:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',buffer:Buffer.from(XLSX.write(mechanicalBook,{type:'buffer',bookType:'xlsx'}))});
    await page.locator('[data-preview]').click();await page.locator('[data-resolve]').waitFor();
    await page.locator('[data-resolve]').click();await page.locator('[data-project-query]').fill('仅电气分工');
    await page.selectOption('[data-known]',String(electricOnlyId));await page.selectOption('[data-known-wbs]','QA-ELECTRIC.001');
    await shot('机械项目补录匹配');await page.locator('[data-confirm]').click();await page.locator('.wb-resolution').waitFor({state:'detached'});
    assert.match(await page.locator('.wb-preview-rows').innerText(),/补录 1 项机械设计分工/);
    assert(await page.locator('[data-include]').isChecked());await page.locator('[data-commit]').click();await page.locator('.wb-import').waitFor({state:'hidden'});
    assert.match(await page.locator('.wb-matrix tbody').innerText(),/表内 · 机械表计划人/);
    assert.match(await page.locator('.wb-matrix tbody').innerText(),/2027-02-05/);
    const mechanical=(await state()).projects.find(p=>p.id===electricOnlyId).wbs.rows.find(r=>r.trade==='机械设计');
    assert.equal(mechanical.phases.preparation.owner_id,5);assert.equal(mechanical.phases.production.owner_id,7);
    await page.getByRole('button',{name:'电气设计',exact:true}).click();
    assert.equal(await page.locator('.wb-matrix tbody tr.wb-shared-row').count(),0);
    assert.equal(await page.locator('.wb-matrix tbody tr').count(),1);

    const toolsProject=await call('wbs/import',{trade:'电气设计',rows:[{name:'共用 WBS 操作验收',code:'QA-TOOLS',wbs:'QA-TOOLS.001-002',product:'相同产品'}]});
    const toolsProjectId=toolsProject.added[0].project;
    await page.goto(`${base}/#projects/matrix/${toolsProjectId}`);await page.reload();
    await page.locator('.wb-shared-row').first().waitFor();
    await page.locator('[data-wb-all]').check();
    for(const button of await toolbar.all())assert(await button.isEnabled());
    await page.locator('[data-wbs=merge]').click();
    await page.locator('[name=same_spec]').check();
    await page.getByRole('button',{name:'确认合并'}).click();
    await page.waitForFunction(()=>document.querySelectorAll('.wb-matrix tbody tr:not(.wb-shared-row)').length===2);
    const toolsRows=(await state()).projects.find(p=>p.id===toolsProjectId).wbs.rows;
    assert.equal(new Set(toolsRows.filter(r=>r.trade==='机械设计').map(r=>r.flow_id)).size,1);
    assert.equal(new Set(toolsRows.filter(r=>r.trade==='电气设计').map(r=>r.flow_id)).size,2);
    assert.deepEqual(errors,[]);console.log('PASS: cross-trade import, mechanical assignment, unassigned-WBS toolbar and merge, calendar, supplemental import and responsive screenshots.');
  }finally{
    if(browser)await browser.close();service.stdin.end('\n');lines.close();await finished;
  }
}

run().catch(err=>{console.error(err);process.exitCode=1;});
