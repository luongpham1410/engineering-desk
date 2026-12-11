'use strict';

const wbsUI={mode:'projects', filter:'', query:'', status:'active', selected:0, person:0, trade:'机械设计', ids:new Set(), phases:new Set(), batch:[], onlyNew:false, matrix:0};
const wbsSignals={late:['逾期未交','clock'],soon:['七日内应交','calendar'],returned:['文件退回','back'],missing:['缺少排期','edit']};
const wbsTrades=['机械设计','电气设计'];
const wbsPhases=[['preparation','设计准备'],['production','设计生产']];
function wbsPhaseFor(key){return prepCards.some(([node])=>node===key)?'preparation':'production';}
function wbsPhaseAssignment(row,phase){return row.phases?.[phase]??row;}
function wbsNodeOwner(row,key){return wbsPhaseAssignment(row,wbsPhaseFor(key)).owner_id||0;}
function resetWbs(){Object.assign(wbsUI,{mode:'projects',filter:'',query:'',status:'active',selected:0,person:0,trade:wbsTrades[0],ids:new Set(),phases:new Set(),batch:[],onlyNew:false,matrix:0});}
function canAssignWbs(p){return Boolean(p&&!p.review_only&&p.status!=='closed'&&(isAdmin()||p.phase_manager));}
function wbsButton(label,action,value='',symbol='',active=false){return `<button type="button" class="button compact${active?' primary':''}" data-wbs="${action}" data-value="${esc(value)}">${symbol?icon(symbol):''}${esc(label)}</button>`;}
function wbsNames(){return Object.fromEntries(assignmentProgressCategories.map(([key,label])=>[key,label]).concat([['preparation_total','设计准备主时间'],['production_total','设计生产主时间']]));}
function wbsUnique(rows,key){return [...new Map(rows.map(r=>[r[key],r])).values()];}
function wbsAvg(rows){return rows.length?Number((rows.reduce((a,r)=>a+r.progress,0)/rows.length).toFixed(1)):0;}
function wbsMeter(n){return `<span class="wb-meter"><progress max="100" value="${Number(n)||0}"></progress><b>${Number(n)||0}%</b></span>`;}
function wbsCodes(rows){
  const codes=[...new Set(rows.map(r=>r.code))].sort();
  const pieces=codes.map(c=>/^(.*?)(\d+)$/.exec(c));
  if(codes.length>1 && pieces.every((m,i)=>m && m[1]===pieces[0][1] && m[2].length===pieces[0][2].length && (!i || Number(m[2])===Number(pieces[i-1][2])+1)))return codes[0]+'^'+pieces.at(-1)[2];
  return codes.join('、');
}
function wbsDateIsLate(date,today){return Boolean(date&&date<today);}
function wbsAlerts(p){
  const hits={late:[],soon:[],returned:[],missing:[],next:null};
  if(p.status==='closed'||p.review_only)return hits;
  const today=todayDate(), end=deskGanttDateKey(deskGanttShift(today,7)), names=wbsNames();
  function dateHit(date,label,owner,step=label){
    if(!date)hits.missing.push(label);else if(wbsDateIsLate(date,today))hits.late.push(`${label} · ${date}`);else if(date<=end)hits.soon.push(`${label} · ${date}`);
    if(date && (!hits.next||date<hits.next.date))hits.next={date,step,owner};
  }
  for(const t of state.tasks.filter(t=>t.project_id===p.id&&t.status!=='done'&&!(p.wbs&&t.description==='具体分工见 WBS 分配矩阵。'&&wbsTrades.some(trade=>t.title===`${trade} · WBS 设计`))))dateHit(t.due_at?.slice(0,10),t.title,t.assignee_id);
  const cards=wbsUnique(fileFrames(p.id).flatMap(f=>f.files).sort((a,b)=>b.version-a.version),'id');
  for(const f of cards.filter(f=>f.stage==='returned'))hits.returned.push(f.filename);
  const linked=new Set(cards.map(f=>f.drawing_id));
  for(const d of state.drawings.filter(d=>d.project_id===p.id&&d.status==='returned'&&!linked.has(d.id)))hits.returned.push(d.title);
  if(p.wbs){
    for(const r of wbsUnique(p.wbs.rows,'flow_id'))for(const [key,,weight] of assignmentProgressCategories){
      if(r.parts[key]<weight)dateHit(p.wbs.plans[r.plan_id]?.[key]?.due_at,`${r.code} · ${r.trade.slice(0,2)} · ${names[key]}`,wbsNodeOwner(r,key),names[key]);
    }
  }else{
    for(const r of designerRows(p))for(const n of r.nodes)if(!n.credited)dateHit(p.step_schedules?.[r.owner]?.[n.key]?.due_at,`${r.name} · ${n.label}`,r.owner,n.label);
  }
  if(p.due_at && p.progress<100)dateHit(p.due_at,'项目交付',p.reviewer_id);
  if(!p.wbs && !Object.keys(p.assignee_progress||{}).length && !p.due_at)hits.missing.push('项目交付');
  return hits;
}
function wbsHome(){
  const alerts=state.projects.filter(p=>!p.review_only).map(wbsAlerts);
  return `<section class="wb-home"><header><h2>交付关注</h2><a href="#projects">项目总表 ${icon('chevron')}</a></header><div class="wb-signals">${Object.entries(wbsSignals).map(([key,[label,symbol]])=>`<button class="wb-signal ${key}" type="button" data-wbs="signal" data-value="${key}"><i>${icon(symbol)}</i><span>${label}</span><strong>${alerts.filter(a=>a[key].length).length}<small>个项目</small></strong></button>`).join('')}</div></section>`;
}
function wbsDesignerTracks(p){
  const files=wbsUnique(fileFrames(p.id).flatMap(a=>a.files).sort((a,b)=>a.version-b.version),'id');
  const byId=new Map(files.map(f=>[f.id,f]));
  const byOwner=new Map(), today=todayDate(), showOverdue=p.status!=='closed'&&!p.review_only;
  for(const r of p.wbs.rows)for(const owner of new Set(wbsPhases.map(([phase])=>wbsPhaseAssignment(r,phase).owner_id||0))){
    if(!p.phase_manager&&!isAdmin()&&owner!==state.user.id)continue;
    if(!byOwner.has(owner))byOwner.set(owner,new Map());
    const groups=byOwner.get(owner);
    if(!groups.has(r.flow_id))groups.set(r.flow_id,[]);
    groups.get(r.flow_id).push(r);
  }
  const tracks=new Map();
  for(const [owner,groups] of byOwner){
    const flows=[...groups.values()].map(group=>{
      const r=group[0],assigned=assignmentProgressCategories.filter(([key])=>wbsNodeOwner(r,key)===owner);
      const keys=new Set(assigned.map(([key])=>key));
      const linked=r.files.map(id=>byId.get(id)).filter(f=>f&&keys.has(f.category));
      const active=linked.filter(f=>f.handler_id||f.stage==='returned').map(f=>f.category);
      const overdueKeys=new Set(assigned.filter(([key,,weight])=>{
        const due=p.wbs.plans[r.plan_id]?.[key]?.due_at;
        return showOverdue&&r.parts[key]<weight&&wbsDateIsLate(due,today);
      }).map(([key])=>key));
      const percent=100*assigned.reduce((total,[key])=>total+r.parts[key],0)/assigned.reduce((total,[,,weight])=>total+weight,0);
      return {...r,group,keys,progress:Math.min(100,percent),active,overdueKeys,returned:linked.some(f=>f.stage==='returned')};
    });
    const count=new Set(flows.flatMap(f=>f.group.map(r=>r.item_id))).size;
    const late=flows.filter(f=>f.overdueKeys.size).length,back=flows.filter(f=>f.returned).length;
    const summary=`${flows.length} 条流程 · ${count} 个 WBS${late?' · '+late+' 条逾期':''}${back?' · '+back+' 条退回':''}`;
    tracks.set(owner,{owner,flows,summary,files,nodes:wbsTrackNodes(owner,flows,p.wbs.plans)});
  }
  return tracks;
}
function wbsReleaseState(p,owner,flows){return owner&&flows.some(f=>f.keys.has('drawings'))?`<p>生产放行 · ${p.production_ready?.[owner]?'已就绪':'等待设计准备完成'}</p>`:'';}
function wbsProjectFlows(p,tracks=wbsDesignerTracks(p)){
  const people=[...tracks.values()];
  return `<section class="wb-flows"><header><h3>设计流程</h3></header>${wbsTracks(people)}${people.map(({owner,flows,summary,files,nodes})=>
    `<details class="wb-person" data-wb-person="${owner}"><summary><span><b>${owner?esc(memberName(owner)):'待分配'}</b><small>${summary}</small></span>${wbsMeter(wbsAvg(flows))}${people.length===1?wbsLine(flows,nodes):''}</summary>${wbsReleaseState(p,owner,flows)}${flows.map(f=>wbsFlowDetail(p,f.group,files,f)).join('')}</details>`).join('')}</section>`;
}
const wbsShortNodes=['交底','DFMEA','成本','长周期','提资','预请购','图纸','BOM','输出'];
const wbsNodeLabels={current:'有待处理文件',done:'已计入进度',partial:'部分完成',next:'首个待交节点',idle:'待交付',outside:'其他阶段',overdue:'逾期未交'};
function wbsTrackNodes(owner,flows,plans){
  const firstOpen=flows.map(f=>assignmentProgressCategories.find(([k,,w])=>(!f.keys||f.keys.has(k))&&(f.parts[k]??0)<w)?.[0]);
  return assignmentProgressCategories.map(([key,label,weight])=>{
    const assigned=flows.filter(f=>!f.keys||f.keys.has(key));
    const complete=assigned.filter(f=>f.parts[key]>=weight).length;
    const overdue=assigned.filter(f=>f.overdueKeys.has(key)).length;
    const partial=assigned.some(f=>f.parts[key]>0&&f.parts[key]<weight);
    const pending=assigned.some(f=>f.active?.includes(key));
    const tone=!assigned.length?'outside':pending?'current':complete===assigned.length?'done':complete||partial?'partial':owner&&firstOpen.includes(key)?'next':'idle';
    const deadlines=plans?[...new Set(assigned.map(f=>plans[f.plan_id]?.[key]?.due_at||''))]:[];
    const status=wbsNodeLabels[tone];
    const due=deadlines.length>1?'多项日期':deadlines[0]||'';
    const hint=`${label} · ${status}${assigned.length?` · ${complete}/${assigned.length} 条流程已计入`:''}${due?` · 截止 ${due}`:''}${overdue?` · ${overdue} 条流程逾期未交`:''}`;
    return {key,label,tone,status,hint,due,overdue};
  });
}
function wbsNodeDeadline(due,hint){
  if(!due)return '';
  const isDate=/^\d{4}-/.test(due);
  const title=esc(hint||(isDate?`截止 ${due}`:'各 WBS 排期不同'));
  return isDate?`<time class="wb-node-deadline" datetime="${esc(due)}" title="${title}">${esc(due.slice(5))}</time>`:`<abbr class="wb-node-deadline" title="${title}">多日期</abbr>`;
}
function wbsTracks(tracks){
  if(tracks.length<2)return '';
  const head=`<thead><tr><th rowspan="2">设计人</th><th colspan="5">设计准备 · 40%</th><th colspan="4">设计生产 · 60%</th></tr><tr>${wbsShortNodes.map(n=>`<th>${n}</th>`).join('')}</tr></thead>`;
  const body=tracks.map(({owner,nodes})=>{
    const cells=nodes.map(({key,tone,hint,due,overdue})=>`<td data-wb-track-node="${key}" title="${esc(hint)}"><div class="wb-track-node${overdue?' overdue':''}"><span class="wb-mark ${tone}" role="img" aria-label="${esc(hint)}">${({done:'✓',current:'◆',partial:'◐',next:'◇',idle:'·',outside:'—'})[tone]}</span>${wbsNodeDeadline(due,overdue?hint:'')}</div></td>`);
    return `<tr><th><button type="button" class="text-button" data-wb-track="${owner||0}">${owner?esc(memberName(owner)):'待分配'}</button></th>${cells.join('')}</tr>`;
  }).join('');
  const overdueKey=tracks.some(track=>track.nodes.some(node=>node.overdue))?'<span class="wb-overdue-key">逾期未交</span>':'';
  return `<div class="wb-tracks" tabindex="0" aria-label="各设计人节点对照"><table>${head}<tbody>${body}</tbody></table></div><p class="wb-key">◆ 待处理　◇ 首个待交　◐ 部分完成　✓ 已计入进度${overdueKey}</p>`;
}
function wbsLine(flows,nodes=[]){return `<span class="wb-line" aria-label="设计准备至设计生产">${assignmentProgressCategories.map(([k,label,weight],i)=>{
  const assigned=flows.filter(f=>!f.keys||f.keys.has(k)), done=assigned.filter(f=>f.parts[k]>=weight).length;
  const node=nodes[i];
  return `<span class="${!assigned.length?'outside':done===assigned.length?'done':done?'partial':''} ${i===5?'phase-start':''}${node?.overdue?' overdue':''}" title="${esc(node?.hint||`${label} · ${done}/${assigned.length} 条流程已计入`)}"><i></i><small>${wbsShortNodes[i]}</small>${wbsNodeDeadline(node?.due,node?.overdue?node.hint:'')}</span>`;
}).join('')}</span>`;}
function wbsReleasedFiles(p,row,key){
  return (row.releases||[]).filter(f=>f.category===key).map(f=>`<p><a href="/api/${fileBase(p.id)}/${f.id}/versions/${f.version}/controlled.pdf" download>${esc(f.filename)} · ${esc(f.edition)} · 受控 PDF</a></p>`).join('');
}
function wbsFlowNode(p,r,cards,[key,label,weight],caption=label){
  const files=cards.filter(f=>f.category===key&&(key==='brief'||r.files.includes(f.id)));
  const handlers=[...new Set(files.filter(f=>f.handler_id).map(f=>memberName(f.handler_id)))];
  const planned=p.wbs.plans[r.plan_id]?.[key];
  const releases=wbsReleasedFiles(p,r,key);
  const pending=files.find(f=>f.stage==='returned')||files.find(f=>f.handler_id);
  const status=pending?stageLabel(pending):r.parts[key]>=weight?'已计入进度':r.parts[key]>0?'部分计入':files.length?stageLabel(files[0]):'待交付';
  return `<details class="wb-node"><summary><span>${esc(caption)}</span><small>${planned?.due_at?`截止 ${esc(planned.due_at)} · `:''}${handlers.length?esc(handlers.join('、'))+' · ':''}${esc(status)}</small></summary><p>计划 ${esc(planned?.start_at||'未定')} 至 ${esc(planned?.due_at||'未定')}</p>${fileList(files)+releases||'<p>暂无可见文件</p>'}</details>`;
}
function wbsFlowDetail(p,group,cards=wbsUnique(fileFrames(p.id).flatMap(a=>a.files).sort((a,b)=>a.version-b.version),'id'),flow){
  const r=group[0];
  const nodes=assignmentProgressCategories.filter(([key])=>!flow||flow.keys.has(key)).map(category=>wbsFlowNode(p,r,cards,category));
  const mine=wbsPhases.some(([phase])=>wbsPhaseAssignment(r,phase).owner_id===state.user.id);
  const members=group.length>1?`<details class="wb-node"><summary>共用此流程的 ${group.length} 个 WBS</summary>${group.map(x=>`<p>${esc(x.code)} · ${esc(x.product)} · ${x.progress}%</p>`).join('')}</details>`:'';
  return `<details class="wb-work"><summary><span>${esc(wbsCodes(group))}</span><small>${r.trade} · ${Number((flow?.progress??r.progress).toFixed(1))}%</small></summary>${members}${nodes.join('')}${mine&&p.status!=='closed'?wbsButton('关联节点文件','own-files',p.id+':'+group.map(x=>x.id).join(','),'file'):''}</details>`;
}
function wbsStageCard(p,track,row,scope){
  const {owner,flows,summary,nodes}=track;
  const name=owner?memberName(owner):'待分配',panelId=`${scope}-person-${owner}`;
  const active=nodes.filter(n=>n.tone==='current');
  const next=nodes.filter(n=>n.tone==='next');
  const average=wbsAvg(flows);
  const hint=p.status==='closed'?'项目已关闭':!owner?'等待派工':active.length?'待处理 · '+active.map(n=>n.label).join('、'):next.length?'待交 · '+next.map(n=>n.label).join('、'):nodes.every(n=>n.tone==='done')?'全部节点已计入进度':'部分流程待完成';
  const dots=nodes.map((node,index)=>{
    const hint=esc(node.hint);
    const tone=node.tone+(node.overdue?' overdue':'');
    return `<button type="button" data-wb-stage-step="${node.key}" aria-expanded="false" ${node.tone==='outside'?'disabled':''} class="flow-dot ${tone}" aria-label="${hint}" title="${hint}"><i aria-hidden="true"></i><small><span>${esc(node.label)}</span><abbr title="${node.overdue?hint:esc(node.label)}">${wbsShortNodes[index]}</abbr></small>${wbsNodeDeadline(node.due,node.overdue?node.hint:'')}</button>`;
  }).join('');
  return `<section class="flow-person wb-stage-card" data-wb-stage-owner="${owner}" data-node-scope>
    <button type="button" class="flow-person-toggle" data-expand-designer="${owner}" aria-expanded="false" aria-controls="${panelId}">${owner&&member(owner)?avatar(member(owner)):''}<strong>${esc(name)}</strong><span>${esc(hint)}</span><b class="wb-stage-average" title="每条独立设计流程计一次，合并的 WBS 共用一条流程"><progress aria-hidden="true" max="100" value="${average}"></progress>WBS 均值 ${average}%</b>${icon('down')}</button>
    <div class="wb-stage-meta"><span>${summary}</span>${row?.total!=null?`<span>项目记录 ${row.total}%</span>`:''}</div>
    <div class="flow-line-scroll"><div class="flow-nine"><div class="flow-line-labels"><small>设计准备 · 40%</small><small>设计生产 · 60%</small></div><div class="flow-dots labelled">${dots}</div></div></div>
    <div data-node-files hidden></div><div id="${panelId}" class="flow-expanded" hidden></div></section>`;
}
function wbsStageExpansion(p,track,row){
  const {owner,flows,files}=track;
  return `<section class="wb-stage-detail"><h4>WBS 流程</h4>${wbsReleaseState(p,owner,flows)}${flows.map(f=>wbsFlowDetail(p,f.group,files,f)).join('')}</section>${row?`<h4 class="wb-record-title">项目级流程记录</h4>${deskFlowCards(row)}`:''}`;
}
function wbsStageNodePanel(p,track,key,row){
  const category=assignmentProgressCategories.find(([k])=>k===key);
  const node=track.nodes.find(n=>n.key===key),projectNode=row?.nodes.find(n=>n.key===key);
  const records=track.flows.filter(f=>f.keys.has(key)).map(f=>wbsFlowNode(p,f,track.files,category,`${wbsCodes(f.group)} · ${f.trade}`)).join('');
  return `<header><div><small>${esc(track.owner?memberName(track.owner):'待分配')} · ${esc(node.status)}</small><h4 tabindex="-1">${esc(node.label)} · WBS 明细</h4></div><button type="button" class="button compact icon" data-close-node aria-label="收起明细">${icon('close')}</button></header>${records}${projectNode?`<h4 class="wb-record-title">项目记录 · ${esc(projectNode.status)}</h4>${fileList(projectNode.files)||'<p class="flow-empty">暂无可见文件</p>'}`:''}`;
}
function wbsPeople(p){
  const owners=new Map();
  if(p.wbs)for(const [owner,track] of wbsDesignerTracks(p))if(owner)owners.set(owner,track.flows);
  for(const [id,progress] of Object.entries(p.assignee_progress||{}))if(!owners.has(+id))owners.set(+id,[{progress}]);
  return owners;
}
function wbsPortfolio(){
  const actions=isAdmin()?wbsButton('导入计划表','import','','upload')+btn('新建项目','new-project',{icon:'plus',primary:true}):'';
  const statuses=option('active','进行中',wbsUI.status)+option('closed','已归档',wbsUI.status)+option('','全部状态',wbsUI.status);
  const alerts=option('','全部交付状态',wbsUI.filter)+Object.entries(wbsSignals).map(([k,[label]])=>option(k,label,wbsUI.filter)).join('');
  return `<div class="wb-page">${pageHead('项目管理','',actions)}<div class="wb-tools"><div class="wb-switch">${['projects','people'].map((k,i)=>wbsButton(i?'按设计人':'按项目','mode',k,'',wbsUI.mode===k)).join('')}</div><label class="wb-search">${icon('search')}<input data-wbs-query aria-label="搜索项目、WBS 或设计人" placeholder="搜索项目、WBS 或设计人" value="${esc(wbsUI.query)}"></label><select aria-label="项目状态" data-wb-filter="status">${statuses}</select><select aria-label="交付关注" data-wb-filter="filter">${alerts}</select></div><div id="wb-results">${wbsResults()}</div></div>`;
}
function wbsResults(){
  const list=state.projects.filter(p=>!wbsUI.status||p.status===wbsUI.status).map(p=>({p,a:wbsAlerts(p),people:wbsPeople(p)})).filter(({p,a,people})=>(!wbsUI.filter||a[wbsUI.filter].length)&&matches(wbsUI.query,p.name,p.code,...(p.wbs?.rows||[]).map(r=>r.code),...[...people.keys()].map(memberName)));
  const entry=list.find(({p})=>p.id===wbsUI.selected)||list[0];
  if(!entry)return empty('没有符合条件的项目');
  let rows='',detail='';
  if(wbsUI.mode==='people'){
    const people=new Map();
    for(const e of list)for(const [owner,flows] of e.people){const person=people.get(owner)||{entries:[],flows:[]};person.entries.push(e);person.flows.push(...flows);people.set(owner,person);}
    if(!people.size)return empty('这些项目尚未分配设计人');
    const owner=people.has(wbsUI.person)?wbsUI.person:people.keys().next().value;
    rows=[...people].map(([id,x])=>`<button class="wb-list-row ${owner===id?'selected':''}" data-wbs="person" data-value="${id}"><span><b>${esc(memberName(id))}</b><small>${x.entries.length} 个项目 · ${x.flows.length} 条流程</small></span>${wbsMeter(wbsAvg(x.flows))}</button>`).join('');
    detail=`<header><h2>${esc(memberName(owner))}</h2><small>个人平均进度</small></header>${people.get(owner).entries.map(({p,people:projectPeople})=>`<section class="wb-detail-section"><a href="#projects/detail/${p.id}">${esc(p.name)} ${icon('chevron')}</a>${p.wbs&&projectPeople.get(owner)?.[0]?.group?projectPeople.get(owner).map(f=>wbsFlowDetail(p,f.group,undefined,f)).join(''):wbsLegacy(p,owner)}</section>`).join('')}`;
  }else{
    rows=list.map(({p,a})=>{
      const due=a.next?`<b>${esc(a.next.step)}</b><small>${esc(a.next.date.slice(5))} · ${esc(memberName(a.next.owner))}</small>`:'<small>未排期</small>';
      const status=Object.entries(wbsSignals).filter(([k])=>a[k].length).slice(0,1).map(([k,[label]])=>`<em class="${k}">${label}</em>`).join('');
      return `<button class="wb-list-row wb-project-row ${p.id===entry.p.id?'selected':''}" data-wbs="project" data-value="${p.id}"><span><b>${esc(p.name)}</b><small>${esc(p.code)} · ${p.wbs?new Set(p.wbs.rows.map(r=>r.item_id)).size+' 个 WBS':'项目级计划'}</small></span><span class="wb-delivery">${due}</span><span class="wb-indicator">${status}</span>${wbsMeter(p.progress)}</button>`;
    }).join('');
    const {p,a}=entry;
    const matrix=p.review_only?'':`<a href="#projects/matrix/${p.id}">WBS 分配 ${icon('chevron')}</a>`;
    detail=`<header><small>${esc(p.code)}</small><h2>${esc(p.name)}</h2><div class="wb-links"><a href="#projects/detail/${p.id}">项目详情 ${icon('chevron')}</a>${matrix}</div></header>${Object.entries(wbsSignals).filter(([k])=>a[k].length&&(!wbsUI.filter||wbsUI.filter===k)).map(([k,[label]])=>`<details class="wb-risk" ${k===wbsUI.filter?'open':''}><summary>${label}<b>${a[k].length}</b></summary><ul>${a[k].map(x=>`<li>${esc(x)}</li>`).join('')}</ul></details>`).join('')}${p.wbs?wbsProjectFlows(p):wbsLegacy(p)}`;
  }
  const labels=wbsUI.mode==='projects'?'<div class="wb-list-labels"><span>项目 / WBS</span><span>最近待交 / 负责人</span><span>交付状态</span><span>整体进度</span></div>':'';
  return `<div class="wb-split"><section class="wb-list"><header><h2>${wbsUI.mode==='projects'?'项目总表':'人员总表'}</h2><small>${list.length} 个项目</small></header>${labels}<div class="wb-list-scroll">${rows}</div></section><aside class="wb-detail">${detail}</aside></div>`;
}
function wbsLegacy(p,owner){
  const rows=designerRows(p).filter(r=>!owner||r.owner===owner);
  const plans=p.step_schedules||{};
  const tracks=rows.map(r=>{
    const flows=[{
      plan_id:r.owner,
      parts:Object.fromEntries(r.nodes.map(n=>[n.key,n.value])),
      active:r.nodes.filter(n=>n.pending||n.returned).map(n=>n.key),
      overdueKeys:new Set(r.nodes.filter(n=>n.overdue).map(n=>n.key))
    }];
    return {owner:r.owner,flows,nodes:wbsTrackNodes(r.owner,flows,plans)};
  });
  return `<section class="wb-flows"><h3>项目级设计流程</h3>${wbsTracks(tracks)}${rows.map((r,i)=>`<details class="wb-person" data-wb-person="${r.owner}"><summary>${esc(r.name)}${wbsMeter(r.total)}</summary>${rows.length===1?wbsLine(tracks[i].flows,tracks[i].nodes):''}${r.nodes.map(n=>`<details class="wb-node"><summary>${esc(n.label)}<small>${esc(n.status)}${n.pending?.handler_id?' · '+esc(memberName(n.pending.handler_id)):''}</small></summary>${fileList(n.files)||'<p>暂无可见文件</p>'}</details>`).join('')}</details>`).join('')||'<p>尚无可见的设计流程</p>'}</section>`;
}
function wbsMatrixTargets(p,ids,trade){
  const selected=new Set(ids);
  return (p.wbs?.rows||[]).filter(r=>selected.has(r.id)).map(r=>{
    if(!trade||r.trade===trade)return r;
    return {id:r.id,item_id:r.item_id,code:r.code,product:r.product,trade,sharedOnly:true,suggested:'',owner_id:null,files:[],releases:[]};
  });
}
function wbsMatrixScope(visibleIds){
  return wbsUI.ids.size?[...wbsUI.ids]:visibleIds.length===1?visibleIds:[];
}
function wbsRangeSummary(p,node,rows){
  const ranges=rows.map(r=>r.sharedOnly?{}:p.wbs.plans[r.plan_id]?.[node]||{});
  const {start_at:start='',due_at:end=''}=ranges[0]||{};
  const mixed=ranges.some(r=>(r.start_at||'')!==start||(r.due_at||'')!==end);
  return {start_at:mixed?'':start,due_at:mixed?'':end,mixed};
}
function wbsHeaderDateLabel(p,node,rows){
  const range=wbsRangeSummary(p,node,rows);
  if(!rows.length)return '选取 WBS';
  if(range.mixed)return '日期不一致';
  return range.start_at||range.due_at?`${range.start_at||'未定'} 至 ${range.due_at||'未定'}`:'未排期';
}
function wbsHeaderOwner(p,phase,rows){
  if(!rows.length)return '选取 WBS';
  const assignments=rows.map(r=>wbsPhaseAssignment(r,phase));
  const owners=new Set(assignments.map(a=>a.owner_id||0));
  const pending=new Set(assignments.filter(a=>a.request_status==='pending').map(a=>a.requested_owner));
  const owner=owners.values().next().value;
  const label=owners.size>1?'多位设计人':owner?memberName(owner):canAssignWbs(p)?'待分配':'无可见分工';
  if(!pending.size)return label;
  const request=pending.size===1?memberName(pending.values().next().value):'多位设计人';
  return `${label} · 审批中 ${request}`;
}
function wbsDispatchPhase(){
  return wbsUI.phases.size===1?wbsUI.phases.values().next().value:'both';
}
function wbsDispatchLabel(phase){
  return wbsPhases.find(([key])=>key===phase)?.[1]||'设计准备与设计生产';
}
function wbsSelectionText(){
  const phase=wbsDispatchPhase();
  return `已选 ${wbsUI.ids.size} 项${wbsUI.phases.size?` · ${wbsDispatchLabel(phase)}`:''}`;
}
function wbsUpdateMatrixHeader(matrix){
  const p=project(Number(matrix.closest('[data-wb-project]').dataset.wbProject));
  const ids=wbsMatrixScope([...matrix.querySelectorAll('[data-wb-id]')].map(cb=>Number(cb.dataset.wbId)));
  const rows=wbsMatrixTargets(p,ids,wbsUI.trade);
  for(const date of matrix.querySelectorAll('[data-wbs=phase-date]')){
    date.disabled=!isOwner()||p.status==='closed'||!rows.length;
    const label=wbsHeaderDateLabel(p,date.dataset.value,rows);
    date.title=label;
    date.querySelector('[data-wb-date-label]').textContent=label;
  }
  for(const owner of matrix.querySelectorAll('[data-wb-phase-owner]')){
    owner.title=owner.textContent=wbsHeaderOwner(p,owner.dataset.wbPhaseOwner,rows);
  }
}
function wbsMatrix(p){
  if(!p||p.review_only)return empty('项目不可访问');
  if(wbsUI.matrix!==p.id){wbsUI.matrix=p.id;wbsUI.ids.clear();wbsUI.phases.clear();if(!wbsUI.batch.some(x=>x.project===p.id))wbsUI.onlyNew=false;}
  const w=p.wbs||{rows:[],plans:{}},batch=wbsUI.batch.filter(r=>r.project===p.id).map(r=>r.id), locked=p.status==='closed', admin=isAdmin();
  const tradeRows=w.rows.filter(r=>r.trade===wbsUI.trade);
  const rows=tradeRows.filter(r=>!wbsUI.onlyNew||batch.includes(r.id));
  const visibleItems=wbsUnique(w.rows,'item_id');
  const tradeItemIds=new Set(tradeRows.map(r=>r.item_id));
  const missingItems=visibleItems.filter(item=>!tradeItemIds.has(item.item_id));
  const sharedOnly=wbsUI.onlyNew?[]:missingItems.map(r=>({...r,sharedOnly:true}));
  const displayRows=[...rows,...sharedOnly];
  const displayedIds=new Set(displayRows.map(r=>r.id));
  for(const id of wbsUI.ids)if(!displayedIds.has(id))wbsUI.ids.delete(id);
  const canAssign=canAssignWbs(p);
  const missingTrade=canAssign?'待分配':'无可见分工';
  const scopeRows=wbsMatrixTargets(p,wbsMatrixScope([...displayedIds]),wbsUI.trade);
  const names={...wbsNames(),longlead:'长周期请购',purchase:'预请购',bom:'BOM',output:'项目输出'};
  const groups=wbsPhases.map(([phase])=>({phase,total:`${phase}_total`,nodes:(phase==='preparation'?prepCards:productionCards).map(([key])=>key)}));
  const choices=wbsUI.batch.length?`<div class="wb-batch"><label><input type="checkbox" data-wb-new ${wbsUI.onlyNew?'checked':''}> 仅本批${wbsUI.batch.some(r=>r.supplemented)?'导入':'新增'}</label><select data-wb-batch aria-label="本批项目">${[...new Set(wbsUI.batch.map(r=>r.project))].map(id=>option(id,projectName(id),p.id)).join('')}</select></div>`:'';
  const body=displayRows.map(r=>{
    const shared=!!r.sharedOnly;
    const phaseCells=groups.flatMap(({nodes})=>nodes.map((key,index)=>{
      const d=shared?null:w.plans[r.plan_id]?.[key];
      return `<td${index===0?' class="wb-phase-start"':''}><button type="button" data-wbs="date" data-value="${r.id}:${key}" ${!isOwner()||locked?'disabled':''} aria-label="${esc(r.code+' '+names[key]+' 日期')}">${d?.start_at||d?.due_at?`<small>${esc(d.start_at||'未定')}</small><strong>${esc(d.due_at||'未定')}</strong>`:icon('calendar')}</button></td>`;
    })).join('');
    const scope=shared?'<small>项目共用 WBS</small><small>暂无排期</small>':`<small>计划 #${r.plan_id}</small><small>流程 #${r.flow_id}</small>`;
    const suggested=!shared&&r.suggested?`<small class="wb-row-suggested">表内 · ${esc(r.suggested)}</small>`:'';
    return `<tr${shared?' class="wb-shared-row"':''}><th scope="row"><label><input type="checkbox" data-wb-id="${r.id}" ${shared?'data-wb-shared':''} ${!canAssign?'disabled':''} ${wbsUI.ids.has(r.id)?'checked':''}><b>${esc(r.code)}</b></label>${!locked&&admin?`<button type="button" class="text-button wb-product" data-wbs="product" data-value="${r.id}" title="编辑项目共用产品规格">${esc(r.product||'填写产品规格')}</button>`:`<small>${esc(r.product||'未填产品规格')}</small>`}${suggested}</th>${phaseCells}<td>${scope}</td></tr>`;
  }).join('');
  const actions=!locked&&isAdmin()?wbsButton('添加 WBS','add',p.id,'plus')+wbsButton('导入计划表','import','','upload'):'';
  const scheduleTools=isOwner()?wbsButton('共用计划','share','','calendar')+wbsButton('合并流程','merge','','layers')+wbsButton('拆分','split','','restore'):'';
  const fileTools=isAdmin()?wbsButton('关联文件','files','','file')+wbsButton('共用受控图纸','release','','stamp'):'';
  const toolbar=canAssign&&displayRows.length?`<div class="wb-actions"><span id="wb-selection" role="status">${wbsSelectionText()}</span>${wbsButton('分配设计人','assign','','users')}${scheduleTools}${fileTools}</div>`:'';
  const selectionState=!canAssign||!displayRows.length?'disabled':displayRows.every(r=>wbsUI.ids.has(r.id))?'checked':'';
  const groupHead=groups.map(({phase,total,nodes})=>{
    const label=names[total], owner=esc(wbsHeaderOwner(p,phase,scopeRows));
    const checkLabel=`选择${wbsDispatchLabel(phase)}派工`;
    const check=canAssign?`<label class="wb-phase-check" title="${checkLabel}"><input type="checkbox" data-wb-dispatch-phase="${phase}" aria-label="${checkLabel}" ${wbsUI.phases.has(phase)?'checked':''}></label>`:'';
    const dateLabel=esc(wbsHeaderDateLabel(p,total,scopeRows));
    const date=`<button type="button" class="wb-phase-date" data-wbs="phase-date" data-value="${total}" aria-label="${label} 日期" title="${dateLabel}" ${!isOwner()||locked||!scopeRows.length?'disabled':''}>${icon('calendar')}<span data-wb-date-label>${dateLabel}</span></button>`;
    return `<th scope="colgroup" colspan="${nodes.length}" class="wb-phase-head" aria-labelledby="wb-head-${phase}"><div class="wb-phase-bar"><span class="wb-phase-title" id="wb-head-${phase}">${label}</span>${date}<div class="wb-phase-assignee"><span data-wb-phase-owner="${phase}" title="${owner}">${owner}</span>${check}</div></div></th>`;
  }).join('');
  const nodeHead=groups.flatMap(({phase,nodes})=>nodes.map((key,index)=>`<th scope="col" headers="wb-head-${phase}"${index===0?' class="wb-phase-start"':''}>${names[key]}</th>`)).join('');
  const matrix=`<div class="wb-scroll" tabindex="0" aria-label="WBS 排期矩阵"><table class="wb-matrix"><colgroup span="1"></colgroup>${groups.map(({nodes})=>`<colgroup span="${nodes.length}"></colgroup>`).join('')}<colgroup span="1"></colgroup><thead><tr><th scope="col" rowspan="2" class="wb-row-head"><label><input type="checkbox" data-wb-all aria-label="选择本页 WBS" ${selectionState}>WBS 编号</label></th>${groupHead}<th scope="col" rowspan="2">共用范围</th></tr><tr>${nodeHead}</tr></thead><tbody>${body}</tbody></table></div>`;
  const count=`${admin?'项目共用':'可见共享'} WBS ${visibleItems.length} 项 · ${wbsUI.trade}分工 ${tradeItemIds.size} 项 · ${missingTrade} ${missingItems.length} 项${wbsUI.onlyNew?` · 本批显示 ${rows.length} 项`:''}`;
  return `<div class="wb-page" data-wb-project="${p.id}"><a class="wb-back" href="#projects/detail/${p.id}">${icon('back')} 返回项目详情</a>${pageHead(p.name,'WBS 分配 · '+p.code,actions)}<div class="wb-tools"><div class="wb-switch">${wbsTrades.map(t=>wbsButton(t,'trade',t,'',t===wbsUI.trade)).join('')}</div>${choices}<span>${count}</span></div>${toolbar}${displayRows.length?matrix:empty('暂无项目 WBS',wbsUI.onlyNew?'本批在该专业没有新增项。':isAdmin()?'可以添加 WBS 或从计划表导入。':'')}</div>`;
}
function wbsForm(title,html,submit,callback){
  openDialog(title,`<form class="wb-form"><div>${html}</div><p class="wb-error" role="alert"></p><footer><button type="button" class="button" data-action="close">取消</button><button type="submit" class="button primary">${esc(submit)}</button></footer></form>`);
  const form=dialog.querySelector('.wb-form');form.onsubmit=async e=>{e.stopPropagation();e.preventDefault();const b=form.querySelector('[type=submit]');b.disabled=true;try{await callback(Object.fromEntries(new FormData(form)),form); }catch(err){form.querySelector('.wb-error').textContent=err.message;}finally{b.disabled=false;}};
}
function wbsDateKey(date){return `${date.getFullYear()}-${String(date.getMonth()+1).padStart(2,'0')}-${String(date.getDate()).padStart(2,'0')}`;}
function wbsParseDate(key){const [y,m,d]=(key||'').split('-').map(Number);return y&&m&&d?new Date(y,m-1,d):null;}
function wbsCalendarMonth(date){return new Date(date.getFullYear(),date.getMonth(),1);}
function wbsCalendarHTML(month,range){
  const names=['一','二','三','四','五','六','日'];
  return `<div class="wb-calendar-months">${[0,1].map(offset=>{
    const first=new Date(month.getFullYear(),month.getMonth()+offset,1),year=first.getFullYear(),monthIndex=first.getMonth(),days=new Date(year,monthIndex+1,0).getDate(),pad=(first.getDay()+6)%7;
    const cells=[...Array(pad).fill(null),...Array.from({length:days},(_,i)=>i+1)];
    while(cells.length%7)cells.push(null);
    const cellsHtml=cells.map(day=>{
      if(!day)return '<span class="wb-calendar-empty" aria-hidden="true"></span>';
      const key=wbsDateKey(new Date(year,monthIndex,day)),start=key===range.start_at,end=key===range.due_at,inside=range.start_at&&range.due_at&&key>range.start_at&&key<range.due_at;
      return `<button type="button" data-wb-calendar-date="${key}" class="${start?'start ':''}${end?'end ':''}${inside?'in-range':''}" aria-label="${year}年${monthIndex+1}月${day}日" aria-pressed="${start||end}"${key===todayDate()?' aria-current="date"':''}>${day}</button>`;
    }).join('');
    return `<section class="wb-calendar-month" aria-label="${year}年${monthIndex+1}月"><header><strong>${year}年${monthIndex+1}月</strong>${offset===0?`<button type="button" class="button icon compact" data-wb-calendar-shift="-1" aria-label="上一个月">${icon('back')}</button>`:`<button type="button" class="button icon compact" data-wb-calendar-shift="1" aria-label="下一个月">${icon('chevron')}</button>`}</header><div class="wb-calendar-grid wb-calendar-weekdays">${names.map(n=>`<span>${n}</span>`).join('')}</div><div class="wb-calendar-grid">${cellsHtml}</div></section>`;
  }).join('')}</div>`;
}
function wbsDatePicker(p,node,rows,r,save){
  const {mixed,...range}=wbsRangeSummary(p,node,rows);
  const plans=new Set(rows.filter(x=>!x.sharedOnly).map(x=>x.plan_id));
  const newPlans=rows.filter(x=>x.sharedOnly).length;
  const linked=newPlans+p.wbs.rows.filter(x=>plans.has(x.plan_id)).length;
  let changed=false;
  const base=wbsParseDate(range.start_at)||wbsParseDate(range.due_at)||new Date();let month=wbsCalendarMonth(base);
  const planCount=plans.size+newPlans;
  const idText=`<p class="wb-context">${esc(p.name)} · ${r.trade} · ${rows.length} 个已选 WBS</p><p class="wb-calendar-context">本次会同步至 ${planCount} 个计划，当前排期关联 ${linked} 个 WBS。先点开始日期，再点结束日期；点击第三个日期可重新选择。</p>`;
  const fields=`${idText}<div class="wb-range-fields"><label>计划开始<input type="text" name="start_at_display" readonly value="${esc(range.start_at)}" placeholder="选择开始日期"></label><span aria-hidden="true">至</span><label>计划结束<input type="text" name="due_at_display" readonly value="${esc(range.due_at)}" placeholder="选择结束日期"></label></div><input type="hidden" name="start_at" value="${esc(range.start_at)}"><input type="hidden" name="due_at" value="${esc(range.due_at)}"><div class="wb-calendar" aria-label="选择计划日期范围">${wbsCalendarHTML(month,range)}</div><div class="wb-calendar-actions"><button type="button" class="text-button" data-wb-calendar-clear>清除日期</button><span role="status" aria-live="polite"></span></div>`;
  wbsForm(wbsNames()[node],fields,'保存日期',f=>saveWbsDate(f));
  const form=dialog.querySelector('.wb-form');
  function refresh(focusTarget){
    form.querySelector('.wb-calendar').innerHTML=wbsCalendarHTML(month,range);
    form.elements.start_at.value=range.start_at;form.elements.due_at.value=range.due_at;
    form.elements.start_at_display.value=range.start_at;form.elements.due_at_display.value=range.due_at;
    form.querySelector('[role=status]').textContent=mixed&&!changed?'所选 WBS 日期不一致':range.start_at&&range.due_at?`${range.start_at} 至 ${range.due_at}`:range.start_at?`开始 ${range.start_at}，请选择结束日期`:'请选择开始日期';
    if(focusTarget)form.querySelector(focusTarget)?.focus({preventScroll:true});
  }
  async function saveWbsDate(){
    if(mixed&&!changed)throw new Error('请选择统一的日期，或点击清除日期。');
    if(range.start_at&&range.due_at&&range.start_at>range.due_at)throw new Error('计划开始日期不能晚于结束日期。');
    await save({node,start_at:range.start_at,due_at:range.due_at});
  }
  form.addEventListener('click',event=>{
    const shift=event.target.closest('[data-wb-calendar-shift]');
    if(shift){const value=shift.dataset.wbCalendarShift;month=new Date(month.getFullYear(),month.getMonth()+Number(value),1);refresh(`[data-wb-calendar-shift="${value}"]`);return;}
    if(event.target.closest('[data-wb-calendar-clear]')){changed=true;range.start_at='';range.due_at='';refresh('[data-wb-calendar-clear]');return;}
    const day=event.target.closest('[data-wb-calendar-date]');if(!day)return;
    changed=true;
    const key=day.dataset.wbCalendarDate;
    if(!range.start_at||range.due_at){range.start_at=key;range.due_at='';}
    else if(key<range.start_at){range.due_at=range.start_at;range.start_at=key;}
    else range.due_at=key;
    refresh(`[data-wb-calendar-date="${key}"]`);
  });
  refresh();
}
function wbsMergeIssues(p,rows){
  const issues=[];
  if(rows.length<2)issues.push('至少选择两个 WBS。');
  const ids=new Set(rows.map(r=>r.id)),flowIds=new Set(rows.map(r=>r.flow_id));
  if(rows.some(r=>!p.wbs.rows.filter(x=>flowIds.has(x.flow_id)).every(x=>ids.has(x.id))))issues.push('请选中每个已有流程组的全部 WBS，或先拆分流程。');
  const products=[...new Set(rows.map(r=>r.product.trim()))];
  if(products.some(x=>!x))issues.push('有 WBS 尚未填写产品规格，请先补全规格。');
  else if(products.length>1)issues.push('产品规格文本不一致，请先在矩阵中统一规格。');
  const owners=new Set(rows.map(r=>wbsPhases.map(([phase])=>wbsPhaseAssignment(r,phase).owner_id||0).join(':')));
  if(owners.size>1)issues.push('所选 WBS 的阶段设计人不同，请先统一派工或拆分流程。');
  const suggestions=[...new Set(rows.map(r=>r.suggested.trim()).filter(Boolean))];
  if(owners.size===1&&owners.has('0:0')&&suggestions.length>1)issues.push('未派工 WBS 的表内建议设计人不同，请先统一或按设计人拆分。');
  if(rows.some(r=>wbsPhases.some(([phase])=>wbsPhaseAssignment(r,phase).request_status==='pending')))issues.push('存在待审批的派工申请，请审批完成后再合并。');
  const dates=new Map();
  for(const r of rows)for(const [key,value] of Object.entries(p.wbs.plans[r.plan_id]||{}))for(const field of ['start_at','due_at']){
    const date=value[field];if(!date)continue;
    const slot=dates.get(key)||{};if(slot[field]&&slot[field]!==date)issues.push(`${wbsNames()[key]||key}的${field==='start_at'?'开始':'结束'}日期不一致，请先统一。`);else slot[field]=date;dates.set(key,slot);
  }
  const linked=new Set(rows.flatMap(r=>r.files||[])),released=new Map();
  for(const r of rows)for(const f of r.releases||[]){
    if(linked.has(f.id))issues.push(`受控文件「${f.filename}」同时作为普通文件关联，请先解除冲突引用。`);
    const version=released.get(f.id);if(version&&version!==f.version)issues.push(`受控文件「${f.filename}」版本不同，请先统一版本。`);else released.set(f.id,f.version);
  }
  return [...new Set(issues)];
}
function wbsMergeDialog(p,ids,rows,r,save){
  const issues=wbsMergeIssues(p,rows),products=[...new Set(rows.map(x=>x.product.trim()).filter(Boolean))];
  const owner=wbsPhases.map(([phase,label])=>{const id=wbsPhaseAssignment(rows[0],phase).owner_id;return `${label} ${id?memberName(id):'待分配'}`;}).join(' · ');
  const info=`<p class="wb-context">${esc(p.name)} · ${r.trade} · ${rows.length} 个 WBS</p><p>产品规格：${products.length?products.map(esc).join(' / '):'未填写'}<br>设计人：${esc(owner)}</p><p>核对标准：同专业、产品规格字段一致，并确认产品型号、关键尺寸/接口和交付范围相同。程序只能核对规格文本，实际图纸和技术要求需由你人工确认。</p><p class="wb-merge-warning">合并后共用一条流程和排期，已关联文件会扩展到该流程下所有 WBS。WBS 编号及各自记录仍保留，可在流程详情中展开查看。</p>${issues.length?`<div class="wb-merge-issues" role="alert"><strong>当前不能合并</strong><ul>${issues.map(x=>`<li>${esc(x)}</li>`).join('')}</ul></div>`:`<label class="wb-check"><input required type="checkbox" name="same_spec">我已核对产品型号、图纸和交付要求一致，确认合并</label>`}`;
  openDialog('合并设计流程',`<form class="wb-form"><div>${info}</div><p class="wb-error" role="alert"></p><footer><button type="button" class="button" data-action="close">取消</button><button type="submit" class="button primary"${issues.length?' disabled':''}>确认合并</button></footer></form>`);
  const form=dialog.querySelector('.wb-form');form.onsubmit=async e=>{e.preventDefault();const button=form.querySelector('[type=submit]');button.disabled=true;try{await save({same_spec:new FormData(form).has('same_spec')});}catch(error){form.querySelector('.wb-error').textContent=error.message;}finally{button.disabled=false;}};
}
async function wbsSync(){const uid=state.user.id;++scheduleChangeSequence;const latest=await api('state');if(state?.user.id===uid&&latest.user.id===uid){state=latest;render();}}
function bindWbsAssigneePicker(form,people,suggested){
  const search=form.querySelector('[data-wb-assignee-search]');
  const status=form.querySelector('[data-wb-assignee-status]');
  const select=form.elements.owner;
  const submit=form.querySelector('[type=submit]');
  const groups=new Map();
  const byName=new Intl.Collator('zh-CN',{numeric:true});
  const byTeam=new Intl.Collator('zh-CN-u-co-stroke',{numeric:true});
  for(const person of people.slice().sort((a,b)=>byName.compare(a.name,b.name))){
    const team=person.team?.trim()||'未分组';
    if(!groups.has(team))groups.set(team,[]);
    groups.get(team).push(person);
  }
  const teams=[...groups.keys()].filter(team=>team!=='未分组').sort(byTeam.compare);
  if(groups.has('未分组'))teams.push('未分组');
  function filter(selected){
    const query=search.value.normalize('NFKC').trim();
    let count=0;
    const options=teams.map(team=>{
      const matchesInTeam=groups.get(team).filter(person=>matches(query,person.name.normalize('NFKC')));
      count+=matchesInTeam.length;
      return matchesInTeam.length?`<optgroup label="${esc(team)}">${matchesInTeam.map(person=>option(person.id,person.name,selected)).join('')}</optgroup>`:'';
    }).join('');
    select.innerHTML=options;
    select.value=selected??'';
    status.textContent=count?`${count} 位设计人`:(people.length?'没有匹配的设计人':'当前专业暂无可选设计人');
    status.dataset.empty=String(!count);
    select.disabled=!count;
    submit.disabled=!count;
  }
  filter(suggested);
  search.addEventListener('input',()=>filter(select.value));
  search.addEventListener('keydown',event=>{
    if(event.key==='Enter'&&!event.isComposing&&event.keyCode!==229)event.preventDefault();
  });
}
function wbsEdit(p,act,ids,node,matrixTrade){
  const phase=wbsDispatchPhase();
  const electricalDefault=act==='assign' && phase==='both' && isAdmin() && !ids.length && matrixTrade===wbsTrades[1] && p.wbs?.rows.length;
  const rows=wbsMatrixTargets(p,ids,matrixTrade);
  const shared=rows.filter(r=>r.sharedOnly);
  const r=rows[0]||(electricalDefault?{trade:matrixTrade}:null);
  if(!r) return showToast('请先选择 WBS。',true);
  const revision=p.wbs.revision;
  const target=act==='product'?{ids}:{ids:rows.filter(row=>!row.sharedOnly).map(row=>row.id),items:shared.map(row=>row.item_id),trade:r.trade};
  const save=async(fields)=>{await api('wbs/update',{method:'POST',body:{project:p.id,revision,action:act,...target,...fields}});if(shared.length)wbsUI.ids.clear();await wbsSync();closeDialog();showToast('已保存');};
  const idsText=`<p class="wb-context">${esc(p.name)} · ${r.trade} · ${electricalDefault?'全项目':rows.length+' 个'} WBS</p>`;
  if(act==='product'){wbsForm('编辑产品规格',`${idsText}<label>产品规格<input required name="product" maxlength="240" value="${esc(r.product)}"></label>`,'保存规格',save);return;}
  if(act==='date'){
    wbsDatePicker(p,node,rows,r,save);return;
  }
  if(act==='assign'){
    const elect=isAdmin()&&r.trade===wbsTrades[1],people=state.members.filter(m=>m.active&&m.discipline===r.trade);
    const ccRole=state.user.role==='lead'?'admin':'owner';
    const cc=!isOwner()?`<label>跨组派工抄送<select name="cc_id"><option value="">沿用主机规则</option>${peopleOptions(state.members.filter(m=>m.role===ccRole&&m.active))}</select></label>`:'';
    const defaultBox=elect&&phase==='both'?`<label class="wb-check"><input type="checkbox" name="default" ${electricalDefault||(!wbsUI.phases.size&&!p.wbs.default_owner)?'checked':''} ${electricalDefault?'required':''}> 项目全部电气 WBS 共用此设计人（含后续新增）</label>`:'';
    const suggestions=new Set(rows.map(row=>row.suggested).filter(Boolean));
    const candidates=people.filter(m=>suggestions.has(m.name));
    const suggested=!shared.length&&suggestions.size===1&&candidates.length===1?candidates[0].id:undefined;
    const picker=`<div class="wb-assignee-picker"><label>搜索设计人<input type="search" data-wb-assignee-search aria-controls="wb-assignee-list" placeholder="输入姓名" autofocus></label><label for="wb-assignee-list">设计人</label><select id="wb-assignee-list" name="owner" size="7" required></select><p role="status" data-wb-assignee-status></p></div>`;
    wbsForm('分配设计人',`${idsText}<p class="wb-dispatch-scope">${wbsDispatchLabel(phase)}</p>${picker}${cc}${defaultBox}`,'确认派工',f=>save({...f,phase,default:!!f.default}));
    bindWbsAssigneePicker(dialog.querySelector('.wb-form'),people,suggested);
    return;
  }
  if(act==='files'){
    const ownOnly=!matrixTrade;
    const files=wbsUnique(fileFrames(p.id).flatMap(a=>a.files).filter(f=>f.id>0&&f.category!=='input'&&(!ownOnly||rows.every(row=>wbsNodeOwner(row,f.category)===state.user.id))).sort((a,b)=>b.version-a.version),'id');
    wbsForm('关联节点文件',`${idsText}<label>项目文件<select name="file" required><option value="">选择可见文件</option>${files.map(f=>option(f.id,`${fileCategoryName(f.category)} · ${f.filename} · ${f.edition}`)).join('')}</select></label><label>操作<select name="op"><option>关联到所选流程</option><option value="remove">解除所选流程的关联</option></select></label>`,'保存关联',f=>save({file:f.file,remove:f.op==='remove'}));return;
  }
  if(act==='release'){
    const versions=p.wbs.controlled||[];
    if(!versions.length)return openDialog('共用受控图纸',idsText+empty('暂无可共用的受控图纸','图纸完成主机审签并盖章后，可按版本关联到 WBS。'));
    wbsForm('共用受控图纸',`${idsText}<label>受控版本<select name="release" required><option value="">请选择图纸版本</option>${versions.map(f=>option(f.id+':'+f.version,`${f.filename} · ${f.edition}`)).join('')}</select></label><label>操作<select name="op"><option>关联此版本</option><option value="remove">解除此版本关联</option></select></label>`,'保存引用',f=>{const [file,version]=f.release.split(':');return save({file,version,remove:f.op==='remove'});});return;
  }
  if(act==='merge'){wbsMergeDialog(p,ids,rows,r,save);return;}
  const labels={share:['共用计划','所选 WBS 将联动节点日期，分别保留文件及流程。'],split:['拆分流程与排期','所选 WBS 各自保留当前日期和文件引用，后续可独立维护。']};
  const plans=new Set(rows.map(r=>r.plan_id)),scope=p.wbs.rows.filter(r=>plans.has(r.plan_id)).length;
  wbsForm(labels[act][0],idsText+`<p>${labels[act][1]}</p>${act!=='split'&&scope>rows.length?`<p>含已有共用关系，排期共涉及 ${scope} 个 WBS。</p>`:''}`,labels[act][0],()=>save({}));
}
document.addEventListener('input',e=>{if(e.target.matches('[data-wbs-query]')){wbsUI.query=e.target.value;document.querySelector('#wb-results').innerHTML=wbsResults();}});
document.addEventListener('change',e=>{
  const t=e.target;
  if(t.dataset.wbFilter){wbsUI[t.dataset.wbFilter]=t.value;render();}
  if(t.matches('[data-wb-new]')){wbsUI.onlyNew=t.checked;wbsUI.ids.clear();wbsUI.phases.clear();render();}
  if(t.matches('[data-wb-batch]'))go('projects/matrix/'+t.value);
  if(t.matches('[data-wb-dispatch-phase]')){
    const phase=t.dataset.wbDispatchPhase;
    if(t.checked)wbsUI.phases.add(phase);else wbsUI.phases.delete(phase);
    document.querySelector('#wb-selection').textContent=wbsSelectionText();
  }
  if(t.matches('[data-wb-all],[data-wb-id]')){
    const matrix=t.closest('.wb-matrix');
    const all=[...matrix.querySelectorAll('[data-wb-id]:not(:disabled)')];
    for(const cb of (t.hasAttribute('data-wb-all')?all:[t])){cb.checked=t.checked;if(t.checked)wbsUI.ids.add(+cb.dataset.wbId);else wbsUI.ids.delete(+cb.dataset.wbId);}
    matrix.querySelector('[data-wb-all]').checked=all.every(cb=>cb.checked);
    document.querySelector('#wb-selection').textContent=wbsSelectionText();
    wbsUpdateMatrixHeader(matrix);
  }
});
document.addEventListener('click',e=>{
  const person=e.target.closest('[data-wb-track]');if(person){const target=person.closest('.wb-flows').querySelector(`[data-wb-person="${person.dataset.wbTrack}"]`);if(target){target.open=true;target.querySelector('summary').focus();}return;}
  const b=e.target.closest('[data-wbs]');if(!b)return;
  const a=b.dataset.wbs,v=b.dataset.value,p=project(Number(document.querySelector('[data-wb-project]')?.dataset.wbProject));
  if(a==='import')return wbsImportDialog();
  if(a==='add')return wbsManual(p);
  if(a==='signal'){Object.assign(wbsUI,{filter:v,status:'active',mode:'projects',query:''});return go('projects');}
  if(a==='own-files'){const [pid,ids]=v.split(':');return wbsEdit(project(+pid),'files',ids.split(',').map(Number));}
  if(['project','person','mode','trade'].includes(a)){
    const scroll=b.closest('.wb-list-scroll')?.scrollTop||0;
    if(a==='project')wbsUI.selected=+v;
    if(a==='person')wbsUI.person=+v;
    if(a==='mode')wbsUI.mode=v;
    if(a==='trade'&&wbsUI.trade!==v){wbsUI.trade=v;wbsUI.ids.clear();wbsUI.phases.clear();wbsUI.onlyNew=false;}
    render();
    if(['project','person'].includes(a)){const list=document.querySelector('.wb-list-scroll');if(list)list.scrollTop=scroll;if(matchMedia('(max-width:740px)').matches)document.querySelector('.wb-detail')?.scrollIntoView({block:'start'});}return;
  }
  if(a==='date'){const [id,k]=v.split(':');return wbsEdit(p,a,[+id],k,wbsUI.trade);}
  if(a==='phase-date'){
    const visibleIds=[...b.closest('.wb-matrix').querySelectorAll('[data-wb-id]')].map(cb=>Number(cb.dataset.wbId));
    return wbsEdit(p,'date',wbsMatrixScope(visibleIds),v,wbsUI.trade);
  }
  if(a==='product')return wbsEdit(p,a,wbsUI.ids.has(+v)?[...wbsUI.ids]:[+v],undefined,wbsUI.trade);
  if(p)wbsEdit(p,a,[...wbsUI.ids],undefined,wbsUI.trade);
});
