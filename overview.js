'use strict';

const boardColors = ['#af83ff','#45d8aa','#ffb24e','#ff8196','#69b2ff','#c3e550','#f582c3','#48d6e8'];
const projectTints = boardColors.map(hex=>hex.slice(1).match(/../g).map(pair=>parseInt(pair,16)).join(' '));
const deckTurns = new WeakMap();
const boardShortcuts = ['bom'];
const board = {project:null, month:null, day:'', wheelAt:0, work:null};
function resetOverview(){Object.assign(board,{project:null,month:null,day:'',wheelAt:0,work:null});Object.assign(homeView,{editing:false,waiting:'tasks',weeks:0});dispatchExpandedDesigners.clear();taskMonthOffset=0;}
function boardKey(d){return [d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-');}
function boardLink(kind,id){return `#projects/${kind}/${encodeURIComponent(id)}`;}

const deskTaskViews={board:['看板','layers'],check:['清单','task'],calendar:['日历','calendar'],table:['表格','table'],gantt:['甘特图','gantt']};
const sessionTaskViews=new Map();
let taskMonthOffset=0;
function deskTaskFilterCount(){const f=filters.tasks;return [f.project,f.who,f.status,f.due].filter(Boolean).length||'';}
function deskTaskView(){
  let saved=sessionTaskViews.get(state.user.id);
  if(!saved)try{saved=localStorage.getItem(`desk.task-view.${state.user.id}`);}catch{}
  return Object.hasOwn(deskTaskViews,saved)?saved:'board';
}
function deskTaskPage(){
  const f=filters.tasks, uid=state.user.id, view=deskTaskView();
  if(!f.scope)f.scope=state.tasks.some(taskMine)||myPersonalTasks().length?'mine':'all';
  const scopes=[['all','全部'],['mine','我负责']];
  if(state.tasks.some(t=>t.created_by===uid))scopes.push(['assigned','我派发']);
  if(state.dispatch_requests?.length)scopes.push(['dispatch','跨组申请']);
  const scopeTools=`<div class="flow-views" role="group" aria-label="任务范围">${scopes.map(([id,label])=>`<button type="button" data-page="tasks" data-action="scope" data-id="${id}" aria-pressed="${id===f.scope}">${label}</button>`).join('')}</div>`;
  const dispatch=canRootTask()&&activeProjects().length;
  const actions=btn('新建临时任务','new-personal',{icon:'plus',primary:!dispatch})+(dispatch?btn('派发任务','new-task',{icon:'plus',primary:true}):'');
  const header=pageHead('任务','',actions);
  if(f.scope==='dispatch')return `${header}<section class="task-desk">${scopeTools}${searchBar('tasks','搜索跨组申请',dispatchStatus,true)}<div id="results-tasks">${results('tasks').html}</div></section>${countInit('tasks')}`;
  const choice=(key,label,choices)=>`<label>${label}<select data-filter-page="tasks" data-filter="${key}">${choices.map(([id,name])=>option(id,name,f[key])).join('')}</select></label>`;
  const people=[...new Set([uid,...state.tasks.map(t=>t.assignee_id)])].map(id=>[id,memberName(id)]);
  const filterMenu=`<details class="task-menu"><summary class="button compact">${icon('filter')}筛选<span data-task-filter-count>${deskTaskFilterCount()}</span></summary><div class="task-popover">${choice('project','任务归属',[['','全部归属'],['projects','所有项目任务'],['personal','仅个人临时任务'],...state.projects.map(p=>[p.id,`${p.code} · ${p.name}`])])}${choice('status','任务状态',[['','全部状态'],...Object.entries(taskStatus).map(([key,[name]])=>[key,name])])}${choice('due','截止日期',[['','不限日期'],['late','已逾期'],['week','7 天内截止'],['none','未设截止']])}${choice('who','负责人',[['','全部负责人'],...people])}<button type="button" class="text-button" data-action="task-clear">清除筛选</button></div></details>`;
  const viewButton=key=>`<button type="button" data-action="task-view" data-id="${key}" aria-pressed="${view===key}">${icon(deskTaskViews[key][1])}${deskTaskViews[key][0]}</button>`;
  const mainViews=['board','check','calendar'];
  const viewTools=`<div class="flow-views" role="group" aria-label="任务视图">${[...mainViews,...(mainViews.includes(view)?[]:[view])].map(viewButton).join('')}</div>`;
  const more=`<details class="task-menu"><summary class="button compact" aria-label="更多任务视图" title="更多任务视图">${icon('settings')}</summary><div class="task-popover task-more">${['table','gantt'].map(viewButton).join('')}</div></details>`;
  const search=`<label class="search">${icon('search')}<input type="search" data-filter-page="tasks" data-filter="q" value="${esc(f.q)}" placeholder="搜索任务、项目、负责人" aria-label="搜索任务、项目、负责人"></label>`;
  const result=deskTaskResults(true);
  return `${header}<section class="task-desk" aria-label="任务工作台"><div class="task-toolbar"><div>${scopeTools}${search}</div><div>${viewTools}${filterMenu}${more}</div></div><div class="task-count" id="tasks-result-count" role="status">${result.count}</div><div id="results-tasks">${result.html}</div></section>`;
}
function deskTaskResults(includeHtml){
  const f=filters.tasks,uid=state.user.id, today=todayDate(),next=new Date();next.setDate(next.getDate()+7);
  const through=boardKey(next);
  const rows=[];
  function add(t,personal){
    const owner=personal?uid:t.assignee_id, group=personal?'personal':String(t.project_id), due=t.due_at?.slice(0,10);
    if(f.scope==='assigned'&&(personal||t.created_by!==uid) || f.scope==='mine'&&owner!==uid)return;
    if(f.project && !(f.project==='projects'?!personal:f.project===group))return;
    if(f.status&&t.status!==f.status || f.who&&String(owner)!==f.who)return;
    if(f.due==='late'&&!isLate(t) || f.due==='none'&&due || f.due==='week'&&(!due||due<today||due>through||t.status==='done'))return;
    const label=personal?'个人临时任务':projectName(t.project_id),key=personal?'':`T-${t.id}`;
    if(matches(f.q,t.title,t.description,label,key,memberName(owner),personal?'':memberName(t.created_by)))rows.push({t,personal,group,owner,label,key});
  }
  state.tasks.forEach(t=>add(t,false));myPersonalTasks().forEach(t=>add(t,true));
  const count=`共 ${rows.length} 项`;
  if(!includeHtml)return {count,html:''};
  rows.sort((a,b)=>Number(!a.t.due_at)-Number(!b.t.due_at)||byDue(a.t,b.t)||b.t.id-a.t.id);
  const view=deskTaskView();
  if(view==='calendar')return {count,html:deskTaskCalendar(rows)};
  const groups=new Map();
  for(const row of rows){if(!groups.has(row.group))groups.set(row.group,[]);groups.get(row.group).push(row);}
  const filtered=Boolean(f.q.trim()||f.project||f.status||f.due||f.who);
  if(!filtered&&f.scope!=='assigned'&&!groups.has('personal'))groups.set('personal',[]);
  const sorted=[...groups].sort(([a],[b])=>Number(a==='personal')-Number(b==='personal'));
  const html=sorted.map(([id,items])=>{
    const p=id==='personal'?null:project(Number(id));
    const name=p?`<a href="${boardLink('detail',p.id)}"><i class="desk-thumb ${deskCover(p)}"></i>${esc(p.name)}</a><small>${esc(p.code)}</small>`:id==='personal'?`${icon('clock')}个人临时任务`:esc(items[0].label);
    const info=p?deskDesignProgress(p):null;
    const progress=info?.team==null?'':`<small class="task-group-progress">项目进度 <i class="flow-meter"><i style="width:${Number(info.team)}%"></i></i>${info.averaged?'约 ':''}${esc(info.team)}%</small>`;
    const heading=`<header class="task-group-head"><h2>${name}</h2><span>${items.length}</span>${progress}</header>`;
    let body;
    if(!items.length)body='<p class="task-quiet">暂无个人临时任务</p>';
    else if(view==='board')body=deskTaskBoard(items,id);
    else if(view==='table')body=table(['任务','负责人','截止日期','状态'],items.map(r=>`<tr><td>${actionText(r.t.title,r.personal?'personal':'task',r.t.id)}</td><td>${esc(memberName(r.owner))}</td><td>${time(r.t.due_at)}</td><td>${tag(taskStatus,r.t.status)}</td></tr>`),'任务表格');
    else if(view==='gantt')body=deskTaskTimeline(items);
    else body=`<ul class="task-checks">${items.map(r=>`<li>${deskTaskCheck(r)}${deskTaskCard(r,true)}${tag(taskStatus,r.t.status)}</li>`).join('')}</ul>`;
    return `<section class="task-group" data-task-group="${esc(id)}">${heading}${body}</section>`;
  }).join('');
  return {count,html:html||empty(filtered?'没有匹配的任务':'暂无任务')};
}
function deskTaskCheck(r){
  const done=r.t.status==='done', action=done?'重新打开':'标为完成';
  return `<button class="task-tick" type="button" data-action="task-toggle" data-kind="${r.personal?'personal':'task'}" data-id="${r.t.id}" aria-pressed="${done}" aria-label="${action}：${esc(r.t.title)}" title="${action}"${r.personal||r.t.can_update?'':' disabled'}>${done?icon('check'):''}</button>`;
}
function deskTaskCard(r,compact=false){
  const {t,personal}=r, kind=personal?'personal':'task';
  const facts=[r.key,t.parent_id!=null?'子任务':'',personal?`${Number(t.progress)||0}%`:!t.received_at&&t.status!=='done'?'待签收':''].filter(Boolean);
  const label=esc(memberName(r.owner));
  return `<button type="button" class="task-record${compact?' compact':''}" data-action="${kind}" data-id="${t.id}"${!compact&&(personal||t.can_update)?' draggable="true"':''}><strong>${esc(t.title)}</strong><span class="task-record-facts">${facts.map(x=>`<small>${esc(x)}</small>`).join('')}<span class="task-owner">${label}</span><span class="${isLate(t)?'late':''}">${isLate(t)?'逾期 · ':''}${t.due_at?time(t.due_at):'无截止日期'}</span></span></button>`;
}
function deskTaskBoard(items,group){
  const statuses=(group==='personal'?['pending','progress','done']:Object.keys(taskStatus)).filter(key=>!filters.tasks.status||key===filters.tasks.status);
  return `<div class="task-columns" style="--columns:${statuses.length}">${statuses.map(key=>{
    const list=items.filter(r=>r.t.status===key);
    return `<section class="task-column" data-task-lane="${key}"><h3><i class="task-state"></i>${taskStatus[key][0]}<small>${list.length}</small></h3>${list.map(r=>`<div class="task-card">${deskTaskCard(r)}${deskTaskCheck(r)}</div>`).join('')||'<p class="task-quiet">暂无任务</p>'}</section>`;
  }).join('')}</div>`;
}
function deskTaskCalendar(rows){
  const now=new Date(), first=new Date(now.getFullYear(),now.getMonth()+taskMonthOffset,1),year=first.getFullYear(),month=first.getMonth();
  const start=(first.getDay()+6)%7,days=new Date(year,month+1,0).getDate(), today=todayDate(),byDate=new Map();
  for(const r of rows){const key=r.t.due_at?.slice(0,10)||'';if(!byDate.has(key))byDate.set(key,[]);byDate.get(key).push(r);}
  const entry=r=>`<button type="button" class="task-event${r.personal?' personal':''}" data-action="${r.personal?'personal':'task'}" data-id="${r.t.id}"><small>${esc(r.label)}</small><strong>${esc(r.t.title)}</strong></button>`;
  const cells=Array.from({length:Math.ceil((start+days)/7)*7},(_,i)=>{
    const day=i-start+1;if(day<1||day>days)return '<div class="task-cal-gap" aria-hidden="true"></div>';
    const date=boardKey(new Date(year,month,day)),list=byDate.get(date)||[];
    return `<div class="task-day${list.length?' has-tasks':''}"${date===today?' aria-current="date"':''}><time datetime="${date}">${day}<small>日</small></time>${list.map(entry).join('')}</div>`;
  }).join('');
  const move=(step,label,symbol)=>`<button type="button" class="button compact${symbol?' icon':''}" data-action="task-month" data-id="${step}" aria-label="${label}" title="${label}">${symbol?icon(symbol):label}</button>`;
  return `<section class="task-calendar"><header><h2>${year} 年 ${month+1} 月</h2>${move(-1,'上个月','back')}${move(0,'本月','')}${move(1,'下个月','arrow')}</header><div class="task-dates">${[...'一二三四五六日'].map(w=>`<b class="task-weekday">周${w}</b>`).join('')}${cells}</div>${rows.some(r=>r.t.due_at?.startsWith(boardKey(first).slice(0,7)))?'':'<p class="task-quiet">本月没有到期任务</p>'}</section>${byDate.has('')?`<section class="task-undated"><h3>未设截止日期</h3>${byDate.get('').map(entry).join('')}</section>`:''}`;
}
function deskTaskTimeline(items){
  const day=v=>v?Date.parse(v.slice(0,10)+'T00:00:00Z'):NaN;
  const spans=items.map(r=>{const end=day(r.t.due_at),created=day(r.t.created_at);return {r,end,start:Number.isFinite(created)?Math.min(created,end):end};});
  const dated=spans.filter(s=>Number.isFinite(s.end));
  const min=Math.min(...dated.map(s=>s.start)),max=Math.max(...dated.map(s=>s.end)),duration=Math.max(86400000,max-min);
  const date=n=>new Date(n).toISOString().slice(0,10);
  return `<div class="task-timeline">${dated.length?`<div class="task-axis"><span>创建至截止</span><div><time>${date(min)}</time><time>${date(max)}</time></div></div>`:''}${spans.map(({r,start,end})=>`<div>${actionText(r.t.title,r.personal?'personal':'task',r.t.id)}<span>${Number.isFinite(end)?`<i title="${date(start)} 至 ${date(end)}" style="left:${(start-min)*100/duration}%;width:${(end-start)*100/duration}%"></i>`:'未设截止日期'}</span></div>`).join('')}</div>`;
}

async function deskSetTaskStatus(kind,id,status){
  const personal=kind==='personal', row=fromId(personal?myPersonalTasks():state.tasks,id);
  if(!row||row.status===status||!(personal||row.can_update))return;
  const uid=state.user.id;
  await api(`${personal?'personal-tasks':'tasks'}/${encodeURIComponent(id)}`,{method:'PATCH',body:{status}});
  const next=await api('state');
  if(next.user.id!==uid||state?.user.id!==uid)return;
  state=next;render();showToast('任务状态已更新');
}
function deskTaskAction(button){
  const {action,id,kind}=button.dataset;
  if(action==='task-view'){
    if(!Object.hasOwn(deskTaskViews,id))return;
    sessionTaskViews.set(state.user.id,id);
    try{localStorage.setItem(`desk.task-view.${state.user.id}`,id);}catch{/* Keep the selected view for this session. */}
    render();root.querySelector(`[data-action="task-view"][data-id="${id}"]`)?.focus();
  }else if(action==='task-month'){
    taskMonthOffset=Number(id)?taskMonthOffset+Number(id):0;updateResults('tasks');
    root.querySelector(`[data-action="task-month"][data-id="${id}"]`)?.focus();
  }else if(action==='task-clear'){
    Object.assign(filters.tasks,{project:'',status:'',q:'',due:'',who:''});render();
    root.querySelector('.task-menu summary')?.focus();
  }else if(action==='task-toggle'){
    button.disabled=true;
    return deskSetTaskStatus(kind,id,button.getAttribute('aria-pressed')==='true'?'progress':'done').finally(()=>{button.disabled=false;});
  }
}
let draggedDeskTask=null;
document.addEventListener('dragstart',e=>{
  const card=e.target.closest('.task-record[draggable="true"]');if(!card)return;
  draggedDeskTask={group:card.closest('[data-task-group]').dataset.taskGroup,kind:card.dataset.action,id:card.dataset.id};
  e.dataTransfer.effectAllowed='move';e.dataTransfer.setData('text/plain',card.textContent);
});
document.addEventListener('dragend',()=>{draggedDeskTask=null;});
for(const type of ['dragover','drop'])document.addEventListener(type,e=>{
  const lane=e.target.closest('[data-task-lane]');
  if(!lane||!draggedDeskTask||draggedDeskTask.group!==lane.closest('[data-task-group]').dataset.taskGroup)return;
  e.preventDefault();
  if(type==='drop'){
    const {kind,id}=draggedDeskTask;draggedDeskTask=null;
    deskSetTaskStatus(kind,id,lane.dataset.taskLane).catch(error=>showToast(error.message,true));
  }
});
document.addEventListener('click',e=>{
  for(const menu of document.querySelectorAll('.task-menu[open]'))if(!menu.contains(e.target))menu.open=false;
});
document.addEventListener('keydown',e=>{
  if(e.key!=='Escape')return;
  const menu=document.querySelector('.task-menu[open]');if(menu){menu.open=false;menu.querySelector('summary').focus();}
});
function openProjectRoute(){
  const [kind,id,section] = navRoute().rest;
  if(!['project','task','dispatch','personal'].includes(kind) || !/^\d+$/.test(id || '')) return;
  history.replaceState(null,'',`${location.pathname}${location.search}#projects`);
  const item = fromId(({project:state.projects,task:state.tasks,dispatch:state.dispatch_requests,personal:myPersonalTasks()})[kind] || [],id);
  if(!item) return showToast('记录已不可见，请刷新项目管理。',true);
  if(kind==='personal') personalForm(item);
  else if(kind==='dispatch') showDispatch(id);
  else if(kind==='task') showTask(item);
  else showProject(item,null,section);
}
function boardButton(action,id,label,symbol,extra=''){
  return `<button type="button" class="op-btn ${extra}" data-action="board-${action}" data-id="${esc(id)}" title="${esc(label)}" aria-label="${esc(label)}">${icon(symbol)}</button>`;
}
function boardHeading(label,title,controls=''){
  return `<header class="op-head"><div><small>${label}</small><h2>${title}</h2></div>${controls}</header>`;
}
function boardInbox(){
  const tasks = state.tasks.filter(t=>taskMine(t) && t.status==='progress').sort(byDue);
  const reqs = (state.dispatch_requests || []).filter(r=>r.needs_ack || r.status==='pending' && r.approver_id===state.user.id);
  const todos=[...todoMap(state).values()];
  const workflow=todos.filter(({kind,item})=>['drawing','set'].includes(kind)&&project(item.project_id)?.status!=='closed').map(({kind,item})=>({type:kind,id:item.id,version:item.version,title:item.title||item.name,project:projectName(item.project_id),note:drawingStatus[item.status]?.[0]||'待处理'}));
  const files=todos.filter(t=>t.kind==='file').map(({item:f})=>({type:'file',id:f.id,pid:f.project_id,version:f.version,title:f.filename,project:`${projectName(f.project_id)} · ${fileCategoryName(f.category)} · ${memberName(f.owner_id)}`,note:fileStages[f.stage]||'待处理'}));
  const entries = [...files,...workflow,...reqs.map(r=>({type:'dispatch',id:r.id,title:r.title,project:r.project_name,note:r.needs_ack?'派工退回':'待审批'})),
    ...myPersonalTasks().filter(t=>t.status!=='done').map(t=>({type:'personal',id:t.id,title:t.title,project:'个人临时任务',note:`${t.due_at?`${isLate(t)?'逾期':'截止'} ${t.due_at.slice(5)}`:'进行中'} · ${Number(t.progress)||0}%`})),
    ...tasks.map(t=>({type:'task',id:t.id,title:t.title,project:projectName(t.project_id),note:`${t.due_at?`${isLate(t)?'逾期':'截止'} ${t.due_at.slice(5)} · `:''}${t.progress || 0}%`}))];
  const controls=`<div class="op-controls">${canDraw()&&state.projects.some(p=>p.status!=='closed')?`<button type="button" class="op-btn" data-action="new-drawing" title="发起单图审签" aria-label="发起单图审签">${icon('file')}</button><button type="button" class="op-btn" data-action="drawing-batch" title="提交图纸包" aria-label="提交图纸包">${icon('upload')}</button>`:''}<button type="button" class="op-btn" data-action="new-personal" title="新建临时任务" aria-label="新建临时任务">${icon('plus')}</button><a href="#projects" class="op-btn" title="进入项目管理" aria-label="进入项目管理">${icon('arrow')}</a></div>`;
  const row=e=>{const contents=`<span class="op-item-dot${e.type==='personal'?' dot-personal':''}"></span><span><b>${esc(e.title)}</b><small>${esc(e.project)}</small></span><em>${esc(e.note)}</em>`;if(e.type==='file')return `<button class="op-work-item" data-file-open="${e.id}" data-pid="${e.pid}" data-version="${e.version}">${contents}</button>`;return ['set','drawing'].includes(e.type)?`<button class="op-work-item" data-action="${e.type==='set'?'inbox-set':'drawing'}" data-id="${e.id}" ${e.type==='drawing'?`data-version="${e.version}"`:''}>${contents}</button>`:`<a href="${boardLink(e.type,e.id)}">${contents}</a>`;};
  return `<section class="op-inbox" id="legacy-inbox">${boardHeading('01 / INBOX','待办任务',controls)}<div class="op-total">${String(entries.length).padStart(2,'0')}<small>项待办</small></div>${entries.length ? `<ul class="op-todos">${entries.map(e=>`<li>${row(e)}</li>`).join('')}</ul>` : '<p class="op-quiet">当前没有需要处理的任务</p>'}</section>`;
}
function deckProjects(){return [...state.projects].sort((a,b)=>Number(a.status==='closed')-Number(b.status==='closed') || byRecent(a,b) || b.id-a.id);}
function deckTint(project){return `--project-rgb:${projectTints[(project.id-1)%projectTints.length]}`;}
function deckContents(){
  const projects=deckProjects(), n=projects.length;
  const i=Math.max(0,projects.findIndex(p=>p.id===board.project)), p=projects[i];
  if(!p) return boardHeading('03 / PORTFOLIO','项目卡片')+`<div class="deck-empty"><div class="empty-wallet" aria-hidden="true"><i></i><i></i><i>${icon('folder')}</i></div><p>暂无分配给你的项目</p></div>`;
  board.project=p.id;
  const counter=`<div class="op-controls"><span>${i+1} / ${n}</span>${n>1 ? boardButton('flip',-1,'上一项目','chevron','op-prev')+boardButton('flip',1,'下一项目','chevron') : ''}</div>`;
  return `${boardHeading('03 / PORTFOLIO','项目卡片',counter)}<div class="op-stack" style="--layers:${Math.min(2,n-1)}">${deckCards(projects,i)}</div>`;
}
function deckCards(projects,i){
  const p=projects[i], count=Math.min(2,projects.length-1);
  const tasks=state.tasks.filter(t=>t.project_id===p.id);
  const peek=Array.from({length:count},(_,k)=>{
    const offset=count-k, other=projects[(i+offset)%projects.length];
    return `<button type="button" class="op-peek layer-${offset}" style="${deckTint(other)}" data-action="board-project" data-id="${other.id}" title="${esc(other.name)}">${icon('folder')}<span>${esc(other.name)}</span></button>`;
  }).join('');
  const row=(label,value)=>`<div><dt>${label}</dt><dd>${esc(value)}</dd></div>`;
  const senders=[...new Set(tasks.filter(t=>t.parent_id==null).map(t=>memberName(t.created_by)))];
  const cover=`<div class="deck-cover"><div class="op-card-meta"><span>${icon('folder')} ${esc(p.code)}</span><span>${esc(projectStatus[p.status][0])}</span></div><h3>${esc(p.name)}</h3>${p.description ? `<p class="op-project-desc">${esc(p.description)}</p>` : ''}<div class="op-meter"><label>${p.progress_basis==='team'?'团队平均进度':'我的设计进度'} <b>${p.progress || 0}%</b></label><progress max="100" value="${p.progress || 0}"></progress></div></div>`;
  const details=`<div class="deck-pocket"><dl class="op-facts">${row('项目创建人',memberName(p.created_by))}${row('派发人',senders.join('、') || '尚未派工')}${row('截止日期',p.due_at || '未设置')}</dl><h4>模块负责人 / 项目进度</h4><dl class="op-facts op-modules">${assignmentModuleList(p) || row('设计任务','待分配')}${row('项目总负责人',memberName(p.reviewer_id))}</dl><a class="op-detail" href="${boardLink('project',p.id)}">项目详情 ${icon('arrow')}</a></div>`;
  return `${peek}<article class="op-front" style="${deckTint(p)}" data-id="${p.id}">${cover}${details}</article>`;
}

function deckBox(node){return {x:node.offsetLeft,y:node.offsetTop,width:node.offsetWidth,height:node.offsetHeight};}
function alignCard(from,to){
  return `translate(${to.x-from.x}px,${to.y-from.y}px) scale(${to.width/from.width})`;
}
function animateDeck(stack,previous,positions,oldHeight,forward){
  const front=stack.querySelector('.op-front'), box=deckBox(front), height=stack.offsetHeight;
  const direction=forward?1:-1;
  const options={duration:860,easing:'cubic-bezier(.35,.08,.2,1)'};
  const start=positions.get(front.dataset.id);
  const collapsed='inset(0 0 calc(100% - 36px) 0 round 21px)';
  const expanded='inset(0 0 0 0 round 21px)';
  stack.classList.add('deck-turning');
  const entrance=front.animate([
    {transform:start?`${alignCard(box,start)} perspective(1200px) rotateX(${direction*12}deg) translate3d(0,${direction*5}px,0) scale(.965)`: `perspective(1200px) rotateX(${direction*16}deg) translate3d(0,${direction*28}px,0) scale(.95)`,clipPath:start?collapsed:expanded,opacity:start?.2:.25},
    {transform:'perspective(1200px) rotateX(-2deg) translate3d(0,0,0) scale(1.005)',clipPath:expanded,opacity:1,offset:.82},
    {transform:'none',clipPath:expanded,opacity:1}
  ],options);
  previous.className='deck-leaving';
  previous.inert=true;
  previous.setAttribute('aria-hidden','true');
  stack.append(previous);
  const destination=stack.querySelector(`.op-peek[data-id="${previous.dataset.id}"]`);
  const exit=previous.animate([
    {transform:'perspective(1200px) rotateX(0deg) translate3d(0,0,0) scale(1)',clipPath:expanded,opacity:1},
    {transform:destination?`${alignCard(deckBox(previous),deckBox(destination))} perspective(1200px) rotateX(${direction*-42}deg) translate3d(0,${direction*-8}px,0) scale(.92)`:`perspective(1200px) rotateX(${direction*-68}deg) translate3d(0,${direction*-12}px,0) scale(.9)`,
     clipPath:destination?collapsed:expanded,opacity:0}
  ],{...options,duration:760,fill:'forwards'});
  exit.finished.then(()=>{previous.remove();stack.classList.remove('deck-turning');},()=>{previous.remove();stack.classList.remove('deck-turning');});
  for(const peek of stack.querySelectorAll('.op-peek')){
    const before=positions.get(peek.dataset.id);
    const replacingFront=peek===destination;
    peek.animate([
      {transform:before?`${alignCard(deckBox(peek),before)} translate3d(0,${direction*-4}px,0)`: 'translate3d(0,-12px,0) scale(.97)',opacity:replacingFront||!before?0:1},
      {transform:'translate3d(0,0,0) scale(1)',opacity:1}
    ],{...options,duration:750,delay:replacingFront?85:20});
  }
  if(oldHeight!==height) stack.animate([{height:`${oldHeight}px`},{height:`${height}px`}],options);
  return entrance.finished;
}
function flipProject(delta,id){
  const projects=deckProjects(); if(projects.length<2) return;
  const deck=document.getElementById('op-deck'); if(!deck) return;
  const stack=deck.querySelector('.op-stack'); if(!stack)return;
  const turn=deckTurns.get(stack);
  const i=Math.max(0,projects.findIndex(p=>p.id===(turn?.next??board.project)));
  const next=id || projects[(i+delta+projects.length)%projects.length].id;
  if(turn){turn.next=next;turn.forward=id?true:delta>0;return;}
  if(next===board.project) return;
  const index=projects.findIndex(p=>p.id===next);if(index<0)return;
  const front=stack.querySelector('.op-front'),height=stack.offsetHeight;
  const motion=stack.animate&&!matchMedia('(prefers-reduced-motion: reduce)').matches;
  const positions=motion?new Map(Array.from(stack.children,node=>[node.dataset.id,deckBox(node)])):null;
  const restoreFocus=stack.contains(document.activeElement);
  board.project=next;
  stack.innerHTML=deckCards(projects,index);
  deck.querySelector('.op-controls span').textContent=`${index+1} / ${projects.length}`;
  if(restoreFocus)deck.focus({preventScroll:true});
  if(motion){
    const pending={next};
    deckTurns.set(stack,pending);
    const finish=()=>{
      deckTurns.delete(stack);
      if(stack.isConnected&&pending.next!==board.project)flipProject(pending.forward?1:-1,pending.next);
    };
    animateDeck(stack,front,positions,height,delta>=0).then(finish,finish);
  }
}
document.addEventListener('wheel',event=>{
  if(!event.target.closest('#op-deck') || event.ctrlKey || !event.deltaY || state.projects.length<2) return;
  event.preventDefault(); const now=performance.now();
  const sameGesture=board.wheelAt && now-board.wheelAt<180;
  board.wheelAt=now;
  if(!sameGesture)flipProject(Math.sign(event.deltaY));
},{passive:false});
document.addEventListener('keydown',event=>{
  if(event.target.matches('.op-clock')&&['Enter',' '].includes(event.key)){event.preventDefault();alarmForm();return;}
  if(!event.target.closest('#op-deck') || state.projects.length<2 || !['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(event.key)) return;
  event.preventDefault(); if(!event.repeat) flipProject(['ArrowRight','ArrowDown'].includes(event.key)?1:-1);
});
function calendarContents(){
  const today=new Date(), date=board.month || today, year=date.getFullYear(), month=date.getMonth();
  const prefix=boardKey(new Date(year,month,1)).slice(0,7);
  const events=[...state.projects.map(p=>({kind:'project',id:p.id,name:p.name,due:p.due_at})),...state.tasks.map(t=>({kind:'task',id:t.id,name:t.title,due:t.due_at})),...myPersonalTasks().filter(t=>t.status!=='done').map(t=>({kind:'personal',id:t.id,name:`临时 · ${t.title}`,due:t.due_at}))].filter(e=>e.due?.startsWith(prefix)).sort((a,b)=>a.due.localeCompare(b.due));
  const marks=new Map(); for(const e of events){if(!marks.has(e.due)) marks.set(e.due,new Set()); marks.get(e.due).add(e.kind);}
  let cells=Array.from({length:(new Date(year,month,1).getDay()+6)%7},()=>'<span></span>').join('');
  for(let d=1;d<=new Date(year,month+1,0).getDate();d++){
    const key=`${prefix}-${String(d).padStart(2,'0')}`, dots=[...(marks.get(key)||[])];
    cells+=`<button type="button" class="op-day${key===boardKey(today)?' today':''}" data-action="board-day" data-id="${key}" aria-pressed="${key===board.day}" aria-label="${key}${dots.map(k=>k==='project'?' 项目截止':k==='personal'?' 临时任务截止':' 任务截止').join('')}">${d}<i>${dots.map(k=>`<b class="dot-${k}"></b>`).join('')}</i></button>`;
  }
  const agenda=events.filter(e=>!board.day || e.due===board.day);
  return `${boardHeading('04 / SCHEDULE','截止日历',`<div class="op-controls">${boardButton('month',-1,'上个月','chevron','op-prev')}${boardButton('month',0,'返回本月','clock')}${boardButton('month',1,'下个月','chevron')}</div>`)}<div class="op-cal-title"><b>${year} 年 ${month+1} 月</b><small><i class="dot-project"></i>项目 <i class="dot-task"></i>任务 <i class="dot-personal"></i>临时</small></div><div class="op-days">${[...'一二三四五六日'].map(d=>`<small>${d}</small>`).join('')}${cells}</div><div class="op-agenda-title">${board.day || '本月截止事项'}<span>${agenda.length} 项</span></div><ul class="op-agenda">${agenda.map(e=>`<li><a href="${boardLink(e.kind,e.id)}"><i class="dot-${e.kind}"></i><time>${e.due.slice(5)}</time><span>${esc(e.name)}</span></a></li>`).join('') || '<li class="op-quiet">没有截止事项</li>'}</ul>`;
}
function renderCalendar(){const box=document.getElementById('op-calendar'); if(box) box.innerHTML=calendarContents();}
function clockCard(){
  const ticks=Array.from({length:60},(_,i)=>`<path d="M60 8v${i%5?1.3:4.7}" stroke-width="${i%5?.55:1.45}" opacity="${i%5?.45:1}" transform="rotate(${i*6} 60 60)"/>`).join('');
  const stars=[[34,29,1.1],[44,47,.75],[78,32,1],[89,51,.7],[35,72,.7],[78,82,1.1],[57,22,.65],[95,69,.55]];
  const starField=stars.map(([x,y,r],i)=>`<circle class="dial-star star-${i%3}" cx="${x}" cy="${y}" r="${r}"/>`).join('');
  const alarms=[...(state.overview_prefs?.alarms||[])].filter(a=>new Date(a.at).getTime()>Date.now()).sort((a,b)=>a.at.localeCompare(b.at));
  const next=alarms[0],nextLine=next?`<p id="op-alarm-next" class="op-alarm-next"><i></i><span>${esc(next.label)} · ${new Date(next.at).toLocaleTimeString('zh-CN',{hour:'2-digit',minute:'2-digit',hourCycle:'h23'})}</span></p>`:'<p id="op-alarm-next" class="op-alarm-next is-empty">暂无预定闹钟</p>';
  return `<section class="op-clock" data-action="board-alarm" tabindex="0" aria-label="时钟，点击设置工作闹钟">${boardHeading('02 / TIME','时钟',boardButton('alarm','','设置工作闹钟','clock'))}<svg class="op-dial" viewBox="0 0 120 120" aria-hidden="true"><circle class="dial-face" cx="60" cy="60" r="57"/><g class="dial-stars">${starField}</g><g stroke="currentColor">${ticks}</g><g stroke="currentColor" stroke-linecap="round"><path data-hand="hour" d="M60 60V35" stroke-width="3.1"/><path data-hand="minute" d="M60 60V20" stroke-width="1.9"/><path class="dial-second" data-hand="second" d="M60 67V16" stroke-width=".85"/></g><circle class="dial-pin" cx="60" cy="60" r="1.9"/></svg><time id="op-time"></time>${nextLine}</section>`;
}
function tickOverviewClock(){const time=document.getElementById('op-time'); if(!time) return; const d=new Date(),s=d.getSeconds(),m=d.getMinutes()+s/60,h=d.getHours()%12+m/60;
  for(const [hand,deg] of [['hour',30*h],['minute',6*m],['second',6*s]]) document.querySelector(`[data-hand="${hand}"]`).setAttribute('transform',`rotate(${deg} 60 60)`);
  time.textContent=d.toLocaleTimeString('zh-CN',{hour12:false,hourCycle:'h23'});
  const line=document.getElementById('op-alarm-next');
  if(line){
    const next=(state.overview_prefs?.alarms||[]).filter(alarm=>new Date(alarm.at).getTime()>Date.now()).sort((a,b)=>a.at.localeCompare(b.at))[0];
    if(next){line.classList.remove('is-empty');line.innerHTML=`<i></i><span>${esc(next.label)} · ${new Date(next.at).toLocaleTimeString('zh-CN',{hour:'2-digit',minute:'2-digit',hourCycle:'h23'})}</span>`;}
    else{line.classList.add('is-empty');line.textContent='暂无预定闹钟';}
  }
}
window.setInterval(()=>{if(!document.hidden) tickOverviewClock();},1000);

function alarmWheel(name,label,count,initial){
  const values=Array.from({length:count},(_,n)=>`<span aria-hidden="true">${String(n).padStart(2,'0')}</span>`).join('');
  return `<div class="alarm-wheel-column"><small>${label}</small><div class="alarm-wheel-frame"><div class="alarm-wheel" tabindex="0" role="spinbutton" aria-label="${label}" aria-valuemin="0" aria-valuemax="${count-1}" aria-valuenow="${initial}">${values}</div></div><input type="hidden" name="${name}" value="${String(initial).padStart(2,'0')}"></div>`;
}
function initAlarmWheel(wheel){
  const input=wheel.parentElement.nextElementSibling;
  const step=wheel.firstElementChild.offsetHeight, max=wheel.childElementCount-1;
  let programmaticScroll=false, programmaticTimer;
  const update=(n,behavior='auto')=>{
    const value=Math.min(max,Math.max(0,n));
    input.value=String(value).padStart(2,'0');
    wheel.setAttribute('aria-valuenow',String(value));
    if(behavior==='smooth'){
      programmaticScroll=true;clearTimeout(programmaticTimer);
      programmaticTimer=setTimeout(()=>{programmaticScroll=false;},700);
    }
    wheel.scrollTo({top:step*value,behavior});
  };
  update(Number(input.value));
  let wheelRemainder=0;
  wheel.addEventListener('wheel',e=>{
    e.preventDefault();
    if(!e.deltaY)return;
    const direction=Math.sign(e.deltaY),delta=e.deltaMode===1?1:Math.abs(e.deltaY);
    wheelRemainder+=delta;
    if(wheelRemainder<(e.deltaMode===1?1:40))return;
    wheelRemainder=0;
    update(Number(input.value)+direction,'smooth');
  },{passive:false});
  wheel.addEventListener('scrollend',()=>{
    if(programmaticScroll)return;
    const nearest=Math.min(max,Math.max(0,Math.round(wheel.scrollTop/step)));
    if(nearest!==Number(input.value))update(nearest);
  });
  wheel.addEventListener('click',e=>{if(e.target.parentNode===wheel)update(Array.prototype.indexOf.call(wheel.children,e.target));});
  wheel.addEventListener('keydown',e=>{
    const n=Number(input.value),targets={ArrowDown:n+1,ArrowUp:n-1,PageDown:n+5,PageUp:n-5,Home:0,End:max};
    if(Object.hasOwn(targets,e.key)){e.preventDefault();update(targets[e.key],'smooth');}
  });
}
function alarmForm(){
  const alarms=[...(state.overview_prefs?.alarms||[])].sort((a,b)=>a.at.localeCompare(b.at));
  const rows=alarms.length?`<ul class="op-alarm-list">${alarms.map(alarm=>{
    const date=new Date(alarm.at),past=date.getTime()<=Date.now();
    return `<li><span><b>${esc(alarm.label)}</b><small>${Number.isFinite(date.getTime())?date.toLocaleString('zh-CN',{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}):esc(alarm.at)}${past?' · 已过时':''}</small></span><button type="button" class="op-btn" data-action="board-alarm-delete" data-id="${esc(alarm.id)}" title="删除闹钟" aria-label="删除闹钟 ${esc(alarm.label)}">${icon('close')}</button></li>`;
  }).join('')}</ul>`:'<p class="op-quiet">还没有预定的工作闹钟</p>';
  const initial=new Date(Date.now()+15*60000);
  const wheels=alarmWheel('alarm_hour','时',24,initial.getHours())+alarmWheel('alarm_minute','分',60,initial.getMinutes());
  const add=`<div class="alarm-when">${field('alarm_date','提醒日期',boardKey(initial),{type:'date',required:true,attrs:`min="${boardKey(new Date())}"`})}<div class="alarm-wheels">${wheels}</div></div><div class="alarm-event">${area('alarm_label','提醒内容','',{required:true,max:80})}<p class="op-alarm-hint">桌宠会在预定时间前 10 分钟提醒一次。</p></div>`;
  dialogForm('工作闹钟',`${rows}<div class="op-alarm-create">${add}</div>`,{form:'board-alarm',commit:'预定闹钟'});
  dialog.querySelectorAll('.alarm-wheel').forEach(initAlarmWheel);
}
async function deleteBoardAlarm(id){
  const alarms=(state.overview_prefs?.alarms||[]).filter(alarm=>alarm.id!==id);
  state.overview_prefs=await api('overview/preferences',{method:'PATCH',body:{alarms}});
  closeDialog();render();showToast('工作闹钟已删除');
}

function boardWork(){
  const uid=Number(state.user.id);
  const ownedProjects=deckProjects().filter(p=>{
    if(p.status==='closed')return false;
    const hasTask=(p.assignment_flow||[]).some(t=>Number(t.assignee_id)===uid)
      ||state.tasks.some(t=>Number(t.project_id)===Number(p.id)&&Number(t.assignee_id)===uid);
    const hasFiles=(state.file_boards?.[p.id]||[]).some(frame=>Number(frame.owner)===uid);
    return hasTask||hasFiles||Object.hasOwn(p.assignee_progress_parts||{},uid);
  }).map(p=>({key:`project-${p.id}`,kind:'project',p,name:p.name,
    progress:Number(p.assignee_progress?.[uid]??p.progress)||0,
    parts:p.assignee_progress_parts?.[uid]||p.assignee_progress_parts?.[String(uid)]||p.progress_parts||null,
    color:boardColors[(p.id-1)%boardColors.length]}));
  const personal=(state.personal_tasks||[]).filter(t=>t.status!=='done').map(t=>({
    key:`personal-${t.id}`,kind:'personal',task:t,name:t.title,progress:Math.max(0,Math.min(100,Number(t.progress)||0)),
    color:'#46bfa4',due:t.due_at||''}));
  return [...ownedProjects,...personal];
}
function shareCard(){
  const rows=boardWork();
  const index=Math.max(0,rows.findIndex(row=>row.key===board.work));
  const current=rows[index]||null;
  if(current)board.work=current.key;
  const categories=assignmentProgressCategories;
  const shape=roundedWorkRing, gradientId=`overview-ring-${current?.key||'empty'}`;
  let start=0;
  const parts=current?.parts;
  const gradients=current?.kind==='project'&&parts?categories.map(([key])=>`<linearGradient id="${gradientId}-${key}" gradientUnits="userSpaceOnUse" x1="12" y1="3" x2="145" y2="96"><stop stop-color="${assignmentRingColors[key][0]}"/><stop offset=".38" stop-color="${assignmentRingColors[key][1]}"/><stop offset=".67" stop-color="${assignmentRingColors[key][0]}"/><stop offset="1" stop-color="${assignmentRingColors[key][1]}"/></linearGradient>`).join(''):'';
  const arcs=current?.kind==='project'?categories.map(([key,,weight])=>{
    const gap=.9,usable=weight-gap,offset=start+gap/2;
    const done=Math.max(0,Math.min(weight,Number(parts?.[key])||0)),active=usable*done/weight;
    const track=`<path class="assignment-donut-track" d="${shape}" pathLength="100" stroke-dasharray="${usable} ${100-usable}" stroke-dashoffset="${-offset}"/>`;
    const value=active?`<path class="assignment-donut-value" d="${shape}" pathLength="100" stroke-dasharray="${active} ${100-active}" stroke-dashoffset="${-offset}" stroke="url(#${gradientId}-${key})"/>`:'';
    start+=weight;return track+value;
  }).join(''):current?.kind==='personal'?`<path class="assignment-donut-track" d="${shape}" pathLength="100"/><path d="${shape}" pathLength="100" stroke="${current.color}" stroke-dasharray="${current.progress} ${100-current.progress}"/>`:`<path class="assignment-donut-track" d="${shape}" pathLength="100"/>`;
  const categoryInfo=current?.kind==='project'?[[prepCards,'设计准备',40,'#258878'],[productionCards,'设计生产',60,'#3566e8']].map(([cards,label,weight,color])=>{
    const value=parts?Number(cards.reduce((sum,[key])=>sum+Number(parts[key]||0),0).toFixed(2)):null;
    return `<span class="share-category" style="--ring-color:${color}"><i></i><b>${label}</b><small>${value==null?'—':`${value}% / ${weight}%`}</small></span>`;
  }).join(''):current?.kind==='personal'?`<span class="share-personal-progress"><i></i><b>临时任务进度</b><small>${current.progress}%${current.due?` · 截止 ${esc(current.due)}`:''}</small></span>`:'';
  const legend=rows.map((row,n)=>`<li><button type="button" data-action="board-share-select" data-id="${esc(row.key)}" aria-pressed="${row.key===current?.key}" class="${row.key===current?.key?'is-selected':''}"><i style="background:${row.color}"></i><span>${row.kind==='personal'?'临时任务 · ':''}${esc(row.name)}</span><b>${row.progress}%</b></button></li>`).join('')||'<li class="op-quiet">没有进行中的项目或临时任务</li>';
  const news=latestWorkflowEntries();
  const newsRows=news.map(item=>{
    const content=`<span class="op-flow-icon ${item.tone}">${icon(item.icon)}</span><span class="op-flow-copy"><b>${esc(item.title)}</b><small>${esc(item.project)} · ${esc(item.detail)}</small></span><time>${esc(item.time)}</time>`;
    if(item.kind==='file')return `<li><button type="button" class="op-flow-item" data-file-open="${item.id}" data-pid="${item.pid}" data-version="${item.version}">${content}</button></li>`;
    if(item.kind==='dispatch')return `<li><button type="button" class="op-flow-item" data-action="dispatch" data-id="${item.id}">${content}</button></li>`;
    if(item.kind==='drawing')return `<li><button type="button" class="op-flow-item" data-action="drawing" data-id="${item.id}" data-version="${item.version}">${content}</button></li>`;
    if(item.kind==='set')return `<li><button type="button" class="op-flow-item" data-action="package" data-id="${item.id}">${content}</button></li>`;
    return `<li><span class="op-flow-item">${content}</span></li>`;
  }).join('');
  const toggle=boardButton('share-flip','','翻转卡片查看流程动态','repeat','op-flip-toggle');
  const chart=current?`<div class="op-chart share-progress-chart"><svg viewBox="0 0 156 100" role="img" aria-label="${esc(current.name)} ${current.kind==='project'?'四模块项目进度':'临时任务进度'}"><defs>${gradients}</defs>${arcs}</svg><span><b>${esc(current.name)}</b><small>${current.kind==='personal'?'临时任务':'项目'} · ${current.progress}%</small></span></div>`:'';
  const front=`<div class="op-share-face op-share-front"><div class="op-share-head">${boardHeading('05 / MY WORK','我的项目进度',toggle)}</div>${chart}<div class="share-category-list">${categoryInfo}</div><ul class="op-legend" aria-label="我参与的项目和临时任务">${legend}</ul></div>`;
  const back=`<div class="op-share-face op-share-back" aria-hidden="true"><header class="op-share-back-head"><div><small>05 / ACTIVITY</small><h3>${state.user.role==='member'?'我的提交流程':'最新通知'}</h3></div>${boardButton('share-flip','','返回项目占比','repeat','op-flip-toggle')}</header><ul class="op-flow-list">${newsRows||'<li class="op-quiet">暂无新的文件流转动态</li>'}</ul><div class="op-reserved-note"><span>设计注意事项</span><small>预留模块</small></div></div>`;
  return `<section class="op-share"><div class="op-share-flipper">${front}${back}</div></section>`;
}
function latestWorkflowEntries(){
  const items=[],own=state.user.role==='member',linkedDrawings=new Set();
  for(const [pid,frames] of Object.entries(state.file_boards||{}))for(const frame of frames||[]){
    if(own&&frame.owner!==state.user.id)continue;
    const latest=new Map();
    for(const file of frame.files||[]){
      if(file.stage==='draft')continue;
      const old=latest.get(file.id);if(!old||Number(file.version)>Number(old.version))latest.set(file.id,file);
    }
    for(const file of latest.values()){
      const project=state.projects.find(p=>String(p.id)===String(pid));
      const stage=(typeof fileStages!=='undefined'&&fileStages[file.stage])||file.stage||'流程处理中';
      if(file.drawing_id!=null)linkedDrawings.add(Number(file.drawing_id));
      items.push({kind:'file',id:file.id,pid:file.project_id,version:file.version,title:file.filename||file.name,project:project?.name||'项目',detail:`${stage}${file.handler_id!=null?` · ${memberName(file.handler_id)}处理中`:''}`,time:file.activity_at||file.uploaded_at||'',tone:file.stage==='returned'?'red':file.stage==='completed'?'green':'blue',icon:'file'});
    }
  }
  for(const drawing of state.drawings||[]){
    if(drawing.status==='draft'||own&&drawing.author_id!==state.user.id||linkedDrawings.has(drawing.id))continue;
    const project=state.projects.find(p=>p.id===drawing.project_id);
    items.push({kind:'drawing',id:drawing.id,version:drawing.version,title:drawing.title||drawing.code||'图纸',project:project?.name||'项目',detail:`${drawingStatus[drawing.status]?.[0]||drawing.status}${drawing.current_assignee_id!=null?` · ${memberName(drawing.current_assignee_id)}处理中`:''}`,time:drawing.updated_at||'',tone:drawing.status==='returned'?'red':drawing.status==='stamped'?'green':'blue',icon:'file'});
  }
  for(const pack of state.sets||[]){
    if(pack.status==='draft'||own&&pack.author_id!==state.user.id)continue;
    const project=state.projects.find(p=>p.id===pack.project_id);
    items.push({kind:'set',id:pack.id,title:pack.name||'图纸包',project:project?.name||'项目',detail:`${drawingStatus[pack.status]?.[0]||pack.status}${pack.current_assignee_id!=null?` · ${memberName(pack.current_assignee_id)}处理中`:''}`,time:pack.updated_at||'',tone:pack.status==='returned'?'red':pack.status==='stamped'?'green':'blue',icon:'folder'});
  }
  for(const request of state.dispatch_requests||[]){
    if(request.needs_ack||request.status==='pending')items.push({kind:'dispatch',id:request.id,title:request.title,project:request.project_name||'项目',detail:request.needs_ack?'派工已退回待确认':'跨组派工待审批',time:request.decided_at||request.created_at||'',tone:request.needs_ack?'red':'amber',icon:'alert'});
  }
  return items.sort((a,b)=>String(b.time).localeCompare(String(a.time))).slice(0,4).map(item=>({...item,time:item.time?new Date(item.time).toLocaleDateString('zh-CN',{month:'numeric',day:'numeric'}):''}));
}
function shareForm(id){
  board.work=String(id);const section=document.querySelector('.op-share');if(!section)return;
  const flipped=section.classList.contains('is-flipped');section.outerHTML=shareCard();
  if(flipped){const card=document.querySelector('.op-share');card.classList.add('is-flipped');card.querySelector('.op-share-back')?.setAttribute('aria-hidden','false');card.querySelector('.op-share-front')?.setAttribute('aria-hidden','true');}
}
async function saveBoardForm(kind,data){
  let payload;
  if(kind==='board-shortcuts') payload={shortcuts:data.getAll('shortcut')};
  else if(kind==='board-alarm'){
    const label=String(data.get('alarm_label')||'').trim();
    const at=`${data.get('alarm_date')}T${data.get('alarm_hour')}:${data.get('alarm_minute')}`;
    const timestamp=new Date(at).getTime();
    if(!label||!Number.isFinite(timestamp)) throw new Error('请填写提醒内容和预定时间。');
    if(timestamp<=Date.now()) throw new Error('预定时间需要晚于当前时间。');
    const id=crypto.randomUUID?.()||`${Date.now()}-${Math.random().toString(36).slice(2,10)}`;
    payload={alarms:[...(state.overview_prefs?.alarms||[]),{id,at,label}]};
  }
  else payload={weights:state.overview_prefs?.weights||{}};
  const prefs=await api('overview/preferences',{method:'PATCH',body:payload}); state.overview_prefs=prefs;
}
function shortcutBar(){const keys=state.overview_prefs?.shortcuts || [];
  const links = keys.filter(k=>boardShortcuts.includes(k)).map(k=>{
    const tool = toolboxTools.get(k);
    return `<a href="#${k}">${icon(tool.icon)}${esc(tool.label)}</a>`;
  });
  return `<section class="op-shortcuts">${boardHeading('06 / LAUNCHER','快捷指令')}<div>${links.join('')}${boardButton('shortcuts','','设置快捷指令','plus')}</div></section>`;
}
function boardAction(action,id){
  if(action==='board-flip') return flipProject(Number(id));
  if(action==='board-project') return flipProject(0,Number(id));
  if(action==='board-month'){const date=board.month || new Date(); board.month=Number(id)?new Date(date.getFullYear(),date.getMonth()+Number(id),1):null; board.day=''; return renderCalendar();}
  if(action==='board-day'){board.day=board.day===id?'':id;return renderCalendar();}
  if(action==='board-share-select') return shareForm(id);
  if(action==='board-share-flip'){
    const card=document.querySelector('.op-share');if(!card)return;
    const flipped=card.classList.toggle('is-flipped');
    card.querySelector('.op-share-back')?.setAttribute('aria-hidden',String(!flipped));
    card.querySelector('.op-share-front')?.setAttribute('aria-hidden',String(flipped));
    card.querySelectorAll('.op-flip-toggle').forEach(button=>button.setAttribute('aria-pressed',String(flipped)));
    return;
  }
  if(action==='board-alarm') return alarmForm();
  if(action==='board-alarm-delete') return deleteBoardAlarm(id);
  if(action==='board-shortcuts') return dialogForm('设置快捷指令',boardShortcuts.map(k=>{
    const tool = toolboxTools.get(k);
    return `<label class="op-option"><input type="checkbox" name="shortcut" value="${k}" ${(state.overview_prefs?.shortcuts || []).includes(k)?'checked':''}>${icon(tool.icon)}${esc(tool.label)}<small>预留模块</small></label>`;
  }).join(''),{form:'board-shortcuts',commit:'保存'});
  if(action==='board-dispatch') return openDialog('跨组派工',dispatchTable(state.dispatch_requests),{wide:true});
}
const deskCovers=['blueprint','contour','mountains','coast','iso','mesh','factory','desert'];
const deskCoverSubjects=[['光伏','solar'],['储能','storage'],['变电','substation'],['升压','substation'],['输电','substation'],['风电','wind'],['数据中心','city'],['配电','circuit'],['电气','circuit'],['电力','circuit'],['检测','blueprint'],['工站','factory']];
function deskCover(p){return 'cv-'+(deskCoverSubjects.find(([word])=>p.name.includes(word))?.[1] || deskCovers[Number(p.id)%deskCovers.length]);}
function deskDesignProgress(p){
  const people=p.assignee_progress || {}, mine=people[state.user.id] ?? null;
  const values=Object.values(people), readiness=Object.values(p.production_ready || {});
  const ready=readiness.filter(Boolean).length;
  // A designer's snapshot carries their own total and the rounded totals of all designers.
  const averaged=p.progress_basis==='designer' && values.length>1;
  const team=averaged ? Number((values.reduce((sum,n)=>sum+n,0)/values.length).toFixed(2)) : p.progress;
  const phase=p.status==='closed' ? '已归档' : !readiness.length ? '待派工' : ready===0 ? '设计准备' : ready===readiness.length ? '设计生产' : '准备与生产并行';
  const waiting=fileFrames(p.id).flatMap(frame=>frame.files).filter(f=>
    fileCategories.some(([key])=>key===f.category) && !f.legacy &&
    (f.stage==='returned' ? f.can_revise : f.handler_id!=null && ['checking','reviewing','approving','awaiting_stamp'].includes(f.stage)));
  return {mine,team,averaged,phase,ready,assigned:readiness.length,waiting};
}
function deskProgressRows(info){
  const row=(label,value,kind,approx=false)=>{
    const text=value==null?'未分配':`${approx?'约 ':''}${value}%`;
    const hint=approx?'按主机返回的各设计人进度取平均，可能有末位舍入差异':`${label} ${text}`;
    return `<span class="design-meter ${kind}" title="${hint}"><span>${label}</span><span class="design-track" aria-hidden="true"><i style="width:${Number(value)||0}%"></i></span><b>${text}</b></span>`;
  };
  return `<span class="design-meters">${row('项目整体',info.team,'team',info.averaged)}${row('我的进度',info.mine,'mine')}</span>`;
}
function deskFlowNote(p,info){
  if(p.status==='closed')return '';
  const f=info.waiting[0];
  if(f)return `${fileCategoryName(f.category)} · ${stageLabel(f)}${f.handler_id!=null?' · '+memberName(f.handler_id):''}${info.waiting.length>1?` 等 ${info.waiting.length} 项`:''}`;
  if(!info.assigned)return '等待分配设计人员';
  const mine=p.progress_basis==='designer', parts=p.progress_parts;
  const cards=(mine?p.production_ready[state.user.id]:info.ready===info.assigned)?productionCards:prepCards;
  const remaining=parts && cards.filter(([key])=>parts[key]<assignmentProgressCategories.find(([k])=>k===key)[2]);
  if(remaining?.length)return `${mine?'我的待交付':'待交付'} · ${remaining[0][1]}${remaining.length>1?`等 ${remaining.length} 项`:''}`;
  return `${info.ready}/${info.assigned} 人已进入生产`;
}
function designerRows(p){
  if(p.review_only)return [];
  const today=todayDate();
  const frames=fileFrames(p.id), shared=frames.flatMap(frame=>frame.files.filter(f=>f.category==='brief'));
  const weights=new Map(assignmentProgressCategories.map(([key,,w])=>[key,w]));
  const stages=[['设计准备',prepCards,'interface'],['设计生产',productionCards,'drawings']];
  return Object.entries(p.assignee_progress_parts||{}).filter(([id])=>p.phase_manager||Number(id)===state.user.id).map(([id,parts])=>{
    const owner=Number(id), name=memberName(owner), files=frames.find(frame=>frame.owner===owner)?.files||[];
    const groups=p.drawing_groups?.[id]||[];
    const phases=stages.map(([title,categories,drawingCategory],phaseIndex)=>{
      const share=categories.reduce((n,[key])=>n+weights.get(key),0);
      const nodes=categories.map(([key,label])=>{
        const visible=key==='brief'?shared:files.filter(f=>f.category===key);
        const latest=new Map();
        for(const f of visible)if(!latest.has(f.id)||latest.get(f.id).version<f.version)latest.set(f.id,f);
        const records=[...latest.values()], weight=weights.get(key), value=parts?.[key]??null;
        const credited=value!=null && value>=weight, locked=phaseIndex===1 && !p.production_ready?.[id];
        const overdue=p.status!=='closed'&&!credited&&wbsDateIsLate(p.step_schedules?.[id]?.[key]?.due_at,today);
        const waived=key==='dfmea' && (p.dfmea_skipped||[]).includes(owner);
        const pending=records.find(f=>f.stage==='returned' && f.can_revise)||records.find(f=>f.handler_id!=null && ['checking','reviewing','approving','awaiting_stamp'].includes(f.stage));
        const returned=records.some(f=>f.stage==='returned');
        const status=waived?'已免做':pending?stageLabel(pending):returned?'可见版本已退回':credited?'已计入进度':value>0?'部分计入':locked?'待准备就绪':records.some(f=>f.stage==='draft'&&!uploadOnly(key))?'待提交':value==null?'无进度明细':'待交付';
        const tone=waived?'done':pending?(pending.stage==='returned'?'warn':'active'):returned?'warn':credited?'done':value>0?'active':'idle';
        return {key,label,weight,value,credited,overdue,locked,pending,returned,waived,status,tone,files:visible,count:latest.size,stageWeight:Math.round(weight*100/share)};
      });
      const percent=nodes.some(n=>n.value==null)?null:Number((nodes.reduce((sum,n)=>sum+n.value,0)*100/share).toFixed(2));
      const types=groups.filter(group=>group.category===drawingCategory).map(group=>({
        ...group,count:files.filter(file=>file.group_id===group.id).length
      }));
      return {title,share,nodes,percent,types};
    });
    return {projectId:p.id,owner,name,phases,nodes:phases.flatMap(phase=>phase.nodes),total:p.assignee_progress?.[id]??null,closed:p.status==='closed'};
  });
}
function priorityNodes(nodes){
  const rank=n=>n.pending?.stage==='returned'?0:n.pending?1:n.returned?2:n.locked?5:n.value>0||n.count?3:4;
  return nodes.filter(n=>!n.waived && (!n.credited||n.pending||n.returned)).sort((a,b)=>rank(a)-rank(b));
}
function deskNodeAttrs(row,node){return `type="button" data-flow-owner="${row.owner}" data-flow-node="${node.key}" aria-expanded="false"`;}
function deskPlanSchedule(p,owner,planId){
  return (planId==null?p?.step_schedules?.[owner]:p?.wbs?.plans?.[planId])||{};
}
function deskScheduleAttrs(row){
  return `data-plan-project="${row.projectId}" data-designer="${row.owner}"${row.wbsFlow?` data-wb-plan="${row.wbsFlow.plan_id}"`:''}`;
}
function deskStepSchedule(schedule,row){
  return schedule[row.dataset.scheduleStep||row.dataset.step];
}
function deskWbsPlanRow(row,track,flow,p){
  const linked=new Set(flow.files);
  const phases=row.phases.flatMap(phase=>{
    const nodes=phase.nodes.filter(node=>flow.keys.has(node.key)).map(node=>{
      const files=track.files.filter(f=>f.category===node.key&&(node.key==='brief'||linked.has(f.id)));
      const value=flow.parts[node.key],credited=value>=node.weight;
      const pending=files.find(f=>f.stage==='returned')||files.find(f=>f.handler_id);
      const released=flow.releases.filter(f=>f.category===node.key&&!files.some(record=>record.id===f.id&&record.version===f.version));
      const status=pending?stageLabel(pending):node.waived?'已免做':credited?'已计入进度':value>0?'部分计入':node.locked?'待准备就绪':'待交付';
      const tone=pending?.stage==='returned'?'warn':credited?'done':pending||value>0?'active':'idle';
      return {...node,value,credited,files,pending,status,tone,count:files.length+released.length,released};
    });
    if(!nodes.length)return [];
    const types=phase.types.map(type=>({...type,count:nodes.find(node=>node.key===type.category)?.files.filter(f=>f.group_id===type.id).length||0}));
    const percent=Number((100*nodes.reduce((sum,node)=>sum+node.value,0)/phase.share).toFixed(2));
    return [{...phase,nodes,types,percent}];
  });
  return {...row,phases,nodes:phases.flatMap(phase=>phase.nodes),wbsFlow:flow,wbsDates:deskPlanSchedule(p,row.owner,flow.plan_id)};
}
function deskNodeDots(row,nodes,withLabels){
  const current=row.closed?null:priorityNodes(nodes)[0];
  const shortNames={brief:'交底',dfmea:'DFMEA',cost:'成本',longlead:'长周期',interface:'提资',purchase:'请购',drawings:'图纸',bom:'BOM',output:'输出'};
  const dots=nodes.map(node=>{
    const hint=esc([node.label,node.status,node.overdue?wbsNodeLabels.overdue:''].filter(Boolean).join(' · '));
    const tone=node.tone+(node.overdue?' overdue':'');
    const label=assignmentProgressCategories.find(([key])=>key===node.key)[1];
    const caption=withLabels?`<small><span>${esc(label)}</span><abbr title="${node.overdue?hint:esc(node.label)}">${shortNames[node.key]}</abbr></small>`:'';
    return `<button ${deskNodeAttrs(row,node)} class="flow-dot ${tone}"${node===current?' aria-current="step"':''} title="${hint}" aria-label="${hint}"><i aria-hidden="true"></i>${caption}</button>`;
  }).join('');
  return `<div class="flow-dots${withLabels?' labelled':''}">${dots}</div>`;
}
function deskFlowCards(row){
  return row.phases.map((phase,i)=>`<section class="flow-lane" data-node-scope><header><span class="flow-seq">${i+1}</span><h4>${phase.title}</h4><small>占项目 ${phase.share}%</small><span class="flow-meter"><i style="width:${phase.percent||0}%"></i></span><b>${phase.percent??'—'}%</b></header><ol class="flow-cards">${phase.nodes.map(n=>{
    const due=row.wbsDates?.[n.key]?.due_at;
    const deadline=due?`<span class="wb-card-deadline">截止 <time datetime="${esc(due)}">${esc(due)}</time></span>`:'';
    return `<li><button ${deskNodeAttrs(row,n)} class="flow-card ${n.tone}"><span class="flow-card-top"><i aria-hidden="true"></i><strong>${esc(n.label)}</strong><small title="占本阶段的比重">${n.stageWeight}%</small></span><span class="flow-card-info">${esc(n.pending?.handler_id?memberName(n.pending.handler_id)+' · '+n.status:n.status)}</span>${deadline}<span class="flow-card-foot"><span>${n.key==='brief'?'共享文件':'可见文件'} ${n.count}</span><span>${icon('folder')}</span></span></button></li>`;
  }).join('')}</ol><div data-node-files hidden></div></section>`).join('');
}
function deskPersonStage(row,phase){
  const upcoming=row.closed?[]:priorityNodes(phase.nodes).slice(0,2);
  const steps=upcoming.map((n,i)=>`<div class="flow-step"><small>${i?'下一项':'现在'}</small><button ${deskNodeAttrs(row,n)}><strong>${esc(n.label)}</strong><span>${esc(n.status)}</span></button></div>`).join('');
  return `<section class="flow-person-stage" data-node-scope><header><h4>${phase.title}</h4><span>${phase.nodes.filter(n=>n.credited).length}/${phase.nodes.length} 项已计入</span></header>${deskNodeDots(row,phase.nodes,false)}${steps||`<p>${row.closed?'项目已关闭':'本阶段已全部计入进度'}</p>`}<div data-node-files hidden></div></section>`;
}
function deskManagerRow(row,scope,expanded=false){
  const current=priorityNodes(row.nodes)[0];
  const hint=row.closed?'项目已关闭':current?`${current.label} · ${current.status}`:'全部节点已计入进度';
  const panelId=`${scope}-person-${row.owner}`;
  return `<section class="flow-person" data-node-scope><button class="flow-person-toggle" type="button" data-expand-designer="${row.owner}" aria-expanded="${expanded}" aria-controls="${panelId}">${member(row.owner)?avatar(member(row.owner)):''}<strong>${esc(row.name)}</strong><span>${esc(hint)}</span><b>${row.total??'—'}%</b>${icon('down')}</button><div class="flow-line-scroll"><div class="flow-nine"><div class="flow-line-labels">${row.phases.map(ph=>`<small>${ph.title} · ${ph.share}%</small>`).join('')}</div>${deskNodeDots(row,row.nodes,true)}</div></div><div data-node-files hidden></div><div id="${panelId}" class="flow-expanded"${expanded?'':' hidden'}>${expanded?deskFlowCards(row):''}</div></section>`;
}
function deskStageProgress(p,people,expanded,scope='flow',tracks){
  const inList=expanded!==undefined;
  let rows;
  if(tracks?.size){
    const byOwner=new Map(people.map(row=>[row.owner,row]));
    const owners=new Set([...byOwner.keys(),...tracks.keys()]);
    rows=[...owners].map(owner=>tracks.has(owner)?wbsStageCard(p,tracks.get(owner),byOwner.get(owner),scope):deskManagerRow(byOwner.get(owner),scope)).join('');
  }else rows=(inList||p.phase_manager)
    ?people.map(row=>deskManagerRow(row,inList?`dispatch-${p.id}`:scope,expanded?.has(row.owner))).join('')
    :people[0]?.phases.map(ph=>deskPersonStage(people[0],ph)).join('');
  const placeholder=p.review_only?'仅参与审签，可在项目文件中查看授权资料。':p.phase_manager?'项目尚未分配设计人员。':'当前账号没有可见的个人设计计划。';
  const heading=`<header class="flow-heading"><h3>阶段进度</h3><span>标准设计流程</span><button type="button" class="text-button" data-open-plan>打开计划</button></header>`;
  const legend=tracks?.size?`<div class="wb-stage-key" aria-label="WBS 节点状态">${['current','next','partial','done','idle','overdue'].map(k=>`<span><i class="${k}" aria-hidden="true"></i>${wbsNodeLabels[k]}</span>`).join('')}</div>`:'';
  return `<section class="flow-overview">${heading}${legend}<div class="flow-people">${rows||`<p class="flow-empty">${placeholder}</p>`}</div></section>`;
}
function deskProjectOverview(p,people,scope,tracks){
  const visibleTasks=p.review_only?[]:state.tasks.filter(t=>t.project_id===p.id && t.status!=='done' && (p.phase_manager||t.assignee_id===state.user.id));
  const groups=[['逾期任务',visibleTasks.filter(isLate)],['待签收',visibleTasks.filter(t=>!isLate(t)&&!t.received_at)]];
  const attention=groups.filter(([,items])=>items.length).map(([label,items])=>`<div class="flow-attention-group"><h4>${label} <small>${items.length}</small></h4>${items.sort(byDue).map(t=>`<button type="button" data-action="task" data-id="${t.id}">${icon('task')}<strong>${esc(t.title)}</strong><small>${esc(memberName(t.assignee_id))}${t.due_at?' · '+esc(t.due_at.slice(0,10)):''}</small></button>`).join('')}</div>`).join('');
  return deskStageProgress(p,people,undefined,scope,tracks)+(attention?`<section class="flow-attention"><header class="flow-heading"><h3>需要关注</h3></header>${attention}</section>`:'');
}
function deskPlanSheet(row){
  const columns=['步骤','计划开始','计划完成','状态','项目进度贡献','可见文件'];
  const phases=row.phases.map(phase=>{
    const totalStep=phase.title==='设计准备'?'preparation_total':'production_total';
    const totalLabel=phase.title==='设计准备'?'设计准备主时间':'设计生产主时间';
    const total=`<tr class="flow-sheet-phase" data-step="${totalStep}" data-step-label="${totalLabel}">
      <th scope="rowgroup"><span>${totalLabel} <small>占项目 ${phase.share}%</small></span></th>
      <td class="flow-date" data-date-field="start_at"><span data-date-value></span></td>
      <td class="flow-date" data-date-field="due_at"><span data-date-value></span></td>
      <td colspan="3"></td>
    </tr>`;
    const steps=phase.nodes.map(node=>`<tr data-step="${node.key}" data-step-label="${esc(node.label)}">
      <th scope="row"><button class="text-button" ${deskNodeAttrs(row,node)}>${esc(node.label)}</button></th>
      <td class="flow-date" data-date-field="start_at"></td><td class="flow-date" data-date-field="due_at"></td><td>${esc(node.status)}</td>
      <td class="flow-contribution">${node.value??'—'}% / ${node.weight}%</td><td>${node.count}</td>
    </tr>`).join('')+phase.types.map(type=>`<tr class="flow-type-row" data-step="drawing_group_${type.id}" data-step-label="${esc(type.name)}"${row.wbsFlow?` data-schedule-step="${type.category}"`:''}>
      <th scope="row"><span>${esc(type.name)}</span></th><td class="flow-date" data-date-field="start_at"></td><td class="flow-date" data-date-field="due_at"></td><td>${row.wbsFlow?'沿用节点日期':'图纸类型'}</td>
      <td class="flow-contribution">—</td><td>${type.count||'—'}</td>
    </tr>`).join('');
    return `<tbody>${total}${steps}</tbody>`;
  }).join('');
  return `<div class="flow-sheet-scroll" tabindex="0" role="region" aria-label="${esc(row.name)}的计划表格"><table class="flow-sheet" ${deskScheduleAttrs(row)}><thead><tr>${columns.map(label=>`<th scope="col">${label}</th>`).join('')}</tr></thead>${phases}</table></div>`;
}
const savingStepDates=new Set();
let scheduleChangeSequence=0;
function syncPlanDates(root=document,settledKey=''){
  for(const plan of root.querySelectorAll('[data-plan-project]')){
    const p=project(Number(plan.dataset.planProject)), owner=plan.dataset.designer;
    const visible=p && !p.review_only && (p.phase_manager || Number(owner)===state.user.id) && Object.hasOwn(p.assignee_progress_parts||{},owner);
    const editable=visible && isOwner() && p.can_edit_schedule && !plan.hasAttribute('data-wb-plan');
    const schedules=visible?deskPlanSchedule(p,owner,plan.dataset.wbPlan):{};
    for(const row of plan.querySelectorAll('[data-step]')){
      const step=row.dataset.step, schedule=deskStepSchedule(schedules,row);
      const key=`${state.user.id}/${p?.id}/${owner}/${step}`, busy=savingStepDates.has(key);
      for(const cell of row.querySelectorAll('[data-date-field]')){
        const field=cell.dataset.dateField, value=schedule?.[field]||'';
        const holder=cell.querySelector('[data-date-value]')||cell;
        if(!editable){holder.textContent=value||'未排期';continue;}
        let input=holder.querySelector('input');
        if(!input){
          input=document.createElement('input');input.type='date';
          const stepName=row.dataset.stepLabel||row.querySelector('[data-flow-node]')?.textContent.trim()||step;
          input.setAttribute('aria-label',`${memberName(Number(owner))} · ${stepName} · ${field==='start_at'?'计划开始':'计划完成'}`);
          holder.replaceChildren(input);
        }
        input.disabled=busy;
        if(key!==settledKey && input.dataset.revision!==undefined && (busy || input===document.activeElement))continue;
        if(input.value!==value)input.value=value;
        input.defaultValue=value;
        input.dataset.revision=String(schedule?.revision??0);
      }
    }
    if(plan.classList.contains('flow-gantt'))syncGanttSchedule(plan,p,schedules,editable);
  }
}
function syncGanttSchedule(gantt,p,schedules,editable){
  const rows=[...gantt.querySelectorAll('[data-step]')];
  const zoom=gantt.dataset.zoom==='week'?'week':'day', width=zoom==='week'?12:26;
  const dates=rows.flatMap(row=>{
    const schedule=deskStepSchedule(schedules,row);
    return [schedule?.start_at,schedule?.due_at].filter(Boolean);
  });
  const range=deskGanttRange(p,dates), days=range.days, widthPx=days*width;
  const box=gantt.querySelector('.wg-box'), wg=gantt.querySelector('.wg');
  if(box)box.style.setProperty('--wg-w',`${widthPx}px`);
  if(wg){wg.dataset.w=String(width);wg.dataset.min=range.min;}
  const message=gantt.querySelector('[data-gantt-empty]');
  if(message)message.hidden=dates.length>0;

  const months=[],weeks=[],ticks=[];
  for(let i=0;i<days;){
    const date=deskGanttShift(range.min,i), nextMonth=new Date(Date.UTC(date.getUTCFullYear(),date.getUTCMonth()+1,1));
    const count=Math.min(days-i,deskGanttDayGap(date,nextMonth));
    const monthLabel=`${date.getUTCFullYear()}年${date.getUTCMonth()+1}月`;
    months.push(`<span style="left:${i*width}px;width:${count*width}px"><b>${count*width>70?monthLabel:''}</b></span>`);
    i+=count;
  }
  const today=todayDate();
  for(let i=0;i<days;i+=7){
    const date=deskGanttShift(range.min,i), thursday=deskGanttShift(date,3);
    const yearStart=new Date(Date.UTC(thursday.getUTCFullYear(),0,1));
    const week=Math.ceil((deskGanttDayGap(yearStart,thursday)+1)/7);
    const containsToday=deskGanttDayGap(date,today)>=0&&deskGanttDayGap(date,today)<7;
    weeks.push(`<i class="${containsToday?'is-current':''}" style="left:${i*width}px;width:${Math.min(7,days-i)*width}px" title="${deskGanttDateKey(date)}">${thursday.getUTCFullYear()}年第${week}周</i>`);
  }
  for(let i=0;i<days;i++){
    const date=deskGanttShift(range.min,i), key=deskGanttDateKey(date), weekend=date.getUTCDay()===0||date.getUTCDay()===6;
    if(zoom==='day')ticks.push(`<i class="${weekend?'is-off':''}${key===today?' is-today':''}" style="left:${i*width}px;width:${width}px" title="${key}">${date.getUTCDate()}</i>`);
    else if(date.getUTCDay()===1)ticks.push(`<i style="left:${i*width}px;width:${7*width}px" title="${key}">${date.getUTCMonth()+1}/${date.getUTCDate()}</i>`);
  }
  const axis=gantt.querySelector('[data-gantt-axis-track]');
  if(axis){
    axis.style.width=`${widthPx}px`;
    axis.querySelector('[data-gantt-months]').innerHTML=months.join('');
    axis.querySelector('[data-gantt-weeks]').innerHTML=weeks.join('');
    axis.querySelector('[data-gantt-ticks]').innerHTML=ticks.join('');
  }
  const overlay=gantt.querySelector('[data-gantt-overlay-track]');
  if(overlay){
    overlay.style.width=`${widthPx}px`;
    const weekdayGrid=zoom==='day'
      ?`linear-gradient(90deg,var(--wg-off) 0,var(--wg-off) ${2*width}px,transparent ${2*width}px),linear-gradient(90deg,var(--line) 1px,transparent 1px)`
      :`linear-gradient(90deg,var(--line) 1px,transparent 1px)`;
    overlay.style.backgroundImage=weekdayGrid;
    overlay.style.backgroundSize=zoom==='day'?`${7*width}px 100%,${width}px 100%`:`${7*width}px 100%`;
    overlay.style.backgroundPosition=zoom==='day'?`${5*width}px 0,0 0`:'0 0';
    const todayLine=overlay.querySelector('[data-gantt-today-line]');
    todayLine.style.left=`${deskGanttDayGap(range.min,today)*width+width/2}px`;
    const due=gantt.querySelector('[data-gantt-due-line]');
    if(due&&p.due_at){due.hidden=false;due.style.left=`${deskGanttDayGap(range.min,String(p.due_at).slice(0,10))*width+width}px`;}
    else if(due)due.hidden=true;
  }
  for(const track of gantt.querySelectorAll('[data-gantt-grid]'))track.style.width=`${widthPx}px`;
  for(const row of rows){
    const schedule=deskStepSchedule(schedules,row)||{},bar=row.querySelector('[data-schedule-bar]');
    const start=schedule.start_at||'',end=schedule.due_at||'',from=start||end,to=end||start;
    const setButton=row.querySelector('[data-plan-gantt-date]');
    if(setButton)setButton.hidden=!editable||Boolean(from);
    if(!bar)continue;
    bar.classList.toggle('can-drag',editable&&Boolean(from));
    if(!from){bar.hidden=true;bar.removeAttribute('aria-label');continue;}
    const left=deskGanttDayGap(range.min,from)*width,span=Math.max(1,deskGanttDayGap(from,to)+1);
    const status=row.dataset.ganttStatus;
    const late=Boolean(end&&end<today&&status!=='done'&&status!=='skip');
    bar.hidden=false;
    bar.style.left=`${left}px`;bar.style.width=`${span*width}px`;
    bar.dataset.from=from;bar.dataset.to=to;
    bar.classList.toggle('is-late',late);
    bar.title=[start&&`计划开始 ${start}`,end&&`计划完成 ${end}`,late?'已逾期':''].filter(Boolean).join(' · ');
    bar.setAttribute('aria-label',bar.title);
    const label=bar.querySelector('.wg-bar-t');
    if(label)label.textContent=span*width>90?row.querySelector('.wg-task-name')?.textContent.trim()||'':'';
    const leftHandle=bar.querySelector('[data-wg-h="l"]'),rightHandle=bar.querySelector('[data-wg-h="r"]');
    if(leftHandle)leftHandle.hidden=!(editable&&start&&end&&start!==end);
    if(rightHandle)rightHandle.hidden=!(editable&&start&&end&&start!==end);
  }
}
async function savePlanDate(input){
  const sheet=input.closest('[data-plan-project]'), row=input.closest('[data-step]');
  if(sheet.hasAttribute('data-wb-plan'))return false;
  const pid=Number(sheet.dataset.planProject), owner=sheet.dataset.designer, step=row.dataset.step;
  const uid=state.user.id, key=`${uid}/${pid}/${owner}/${step}`;
  if(savingStepDates.has(key)||input.validity.badInput||input.value===input.defaultValue)return false;
  const field=input.closest('[data-date-field]').dataset.dateField, value=input.value, revision=Number(input.dataset.revision);
  function report(message,error=false){
    for(const table of document.querySelectorAll(`[data-plan-project="${pid}"][data-designer="${owner}"]`)){
      const status=table.closest('.design-plan').querySelector('[data-date-status]');
      status.textContent=message;status.classList.toggle('error',error);
    }
  }
  savingStepDates.add(key);
  report('正在保存…');
  syncPlanDates();
  try{
    const updated=await api(`projects/${pid}/designers/${owner}/schedule/${step}`,{method:'PATCH',body:{field,value,revision}});
    if(state?.user.id!==uid)return;
    scheduleChangeSequence++;
    const p=project(pid);
    if(p?.can_edit_schedule){
      const schedules=p.step_schedules[owner]??={};
      if((schedules[step]?.revision??0)<=updated.revision)schedules[step]=updated;
    }
    if(updated.steps){
      const p=project(pid);
      if(p){
        const schedules=p.step_schedules[owner]??(p.step_schedules[owner]={});
        for(const [child,values] of Object.entries(updated.steps)){
          if((schedules[child]?.revision??0)<=values.revision)schedules[child]=values;
        }
      }
      delete updated.steps;
    }
    const label=row.dataset.stepLabel||row.querySelector('[data-flow-node]')?.textContent.trim()||step;
    report(`${memberName(Number(owner))} · ${label}的计划日期已保存`);
    return true;
  }catch(error){
    if(state?.user.id!==uid)return;
    scheduleChangeSequence++;
    await refreshData(true,true);
    if(state?.user.id===uid)report(error.message,true);
    return false;
  }finally{
    savingStepDates.delete(key);
    if(state?.user.id===uid)syncPlanDates(document,key);
  }
}
const DESK_GANTT_DAY=86400000;
function deskGanttDateKey(date){return date.toISOString().slice(0,10);}
function deskGanttShift(value,days){const date=value instanceof Date?value:new Date(`${value}T00:00:00Z`);return new Date(date.getTime()+days*DESK_GANTT_DAY);}
function deskGanttDayGap(start,end){const a=start instanceof Date?start:new Date(`${start}T00:00:00Z`),b=end instanceof Date?end:new Date(`${end}T00:00:00Z`);return Math.round((b-a)/DESK_GANTT_DAY);}
function deskGanttRange(p,values){
  const dates=[todayDate(),String(p.due_at||'').slice(0,10),...values].filter(value=>/^\d{4}-\d{2}-\d{2}$/.test(value)).sort();
  let min=deskGanttShift(dates[0],-7),max=deskGanttShift(dates.at(-1),21);
  min=deskGanttShift(min,-((min.getUTCDay()+6)%7));
  max=deskGanttShift(max,(7-max.getUTCDay())%7);
  return{min:deskGanttDateKey(min),days:deskGanttDayGap(min,max)+1};
}
async function saveGanttDates(row,start,due){
  const gantt=row.closest('[data-plan-project]'),pid=Number(gantt.dataset.planProject),owner=gantt.dataset.designer;
  if(gantt.hasAttribute('data-wb-plan'))return;
  const p=project(pid),schedule=p?.step_schedules?.[owner]?.[row.dataset.step]||{};
  if(!isOwner()||!p?.can_edit_schedule)return;
  const fields=Object.fromEntries([...row.querySelectorAll('.flow-gantt-date')].map(cell=>[cell.dataset.dateField,cell.querySelector('input')]));
  if(!fields.start_at||!fields.due_at)return;
  const changes=[['start_at',start],['due_at',due]].filter(([field,value])=>value!==String(schedule[field]||''));
  if((schedule.start_at||'')<start)changes.reverse();
  for(const [field,value] of changes){
    const input=fields[field];if(!input||input.value===value)continue;
    input.value=value;
    if(!await savePlanDate(input))break;
  }
}
function deskPlanGantt(row,zoom='day'){
  const p=project(row.projectId),editable=!row.wbsFlow&&isOwner()&&p?.can_edit_schedule;
  const dateFields=()=>`<div class="wg-date-fields">
    <label class="flow-gantt-date" data-date-field="start_at"><span>开始</span><span data-date-value></span></label>
    <label class="flow-gantt-date" data-date-field="due_at"><span>完成</span><span data-date-value></span></label>
  </div>`;
  const scheduleBar=(status='plan')=>`<div class="wg-bar ${status}" data-schedule-bar role="img" hidden>${editable?'<i class="wg-h l" data-wg-h="l" hidden></i>':''}<span class="wg-bar-t"></span>${editable?'<i class="wg-h r" data-wg-h="r" hidden></i>':''}</div>`;
  const ganttPhase=phase=>{
    const totalLabel=phase.title==='设计准备'?'设计准备主时间':'设计生产主时间';
    return `<li class="wg-ph" data-step="${phase.title==='设计准备'?'preparation_total':'production_total'}" data-step-label="${totalLabel}" data-gantt-status="plan">
    <div class="wg-name"><div class="wg-phase-title"><strong class="wg-task-name">${totalLabel}</strong><small>占项目 ${phase.share}%</small></div>${dateFields()}</div>
    <div class="wg-track" data-gantt-grid>${scheduleBar()}</div>
  </li>`;
  };
  const ganttRow=(step,label,status='plan',node=null,parentStep='')=>`<li class="wg-row" data-step="${step}" data-step-label="${esc(label)}" data-gantt-status="${status}"${parentStep?` data-schedule-step="${parentStep}"`:''}>
      <div class="wg-name">
        <div class="wg-task">${node?`<button class="text-button wg-task-name" ${deskNodeAttrs(row,node)} title="${esc(label)}">${esc(label)}</button>`:`<strong class="wg-task-name">${esc(label)}</strong>`}<small>${node?esc(node.status):parentStep?'沿用节点日期':'图纸类型'}</small></div>
        ${dateFields()}
      </div>
      <div class="wg-track" data-gantt-grid><button type="button" class="wg-set" data-plan-gantt-date${editable?'':' hidden'} aria-label="${esc(label)}排日期">+ 排日期</button>
        ${scheduleBar(status)}
      </div>
    </li>`;
  const nodes=row.phases.map(phase=>`
    ${ganttPhase(phase)}
    ${phase.nodes.map(node=>{
      const status=node.waived?'skip':node.credited?'done':node.tone==='warn'?'warn':node.tone==='active'||node.value>0?'run':'plan';
      return ganttRow(node.key,node.label,status,node)+phase.types.filter(type=>type.category===node.key).map(type=>ganttRow(`drawing_group_${type.id}`,type.name,'plan',null,row.wbsFlow?node.key:'')).join('');
    }).join('')}`).join('');
  const tools=`<div class="wg-tools">
    <div class="seg" role="group" aria-label="甘特图刻度">${[['day','按天'],['week','按周']].map(([key,label])=>`<button type="button" data-plan-gantt-scale="${key}" aria-pressed="${zoom===key}">${label}</button>`).join('')}</div>
    <button type="button" class="button compact" data-plan-gantt-today>${icon('calendar')}<span>回到今天</span></button>
    <span class="grow"></span>
    <div class="wg-legend" aria-label="图例"><span><i class="wg-smp is-plan"></i>计划时间</span><span><i class="wg-smp is-done"></i>已完成</span><span><i class="wg-smp is-warn"></i>需处理</span></div>
  </div>`;
  return `<section class="flow-gantt" ${deskScheduleAttrs(row)} data-zoom="${zoom}">
    ${tools}
    <div class="wg" data-w="${zoom==='week'?12:26}" data-min="">
      <div class="wg-scroll" tabindex="0" role="region" aria-label="${esc(row.name)}设计计划甘特图">
        <div class="wg-box">
          <div class="wg-head"><div class="wg-name"><span>步骤</span><small>周刻度 / 日刻度</small></div><div class="wg-track" data-gantt-axis-track><span class="wg-months" data-gantt-months></span><span class="wg-weeks" data-gantt-weeks></span><span class="wg-ticks" data-gantt-ticks></span></div></div>
          <ul class="wg-list">${nodes}</ul>
          <div class="wg-over" aria-hidden="true"><div class="wg-name"></div><div class="wg-track" data-gantt-overlay-track><i class="wg-now" data-gantt-today-line><b>今天</b></i><i class="wg-due-line" data-gantt-due-line hidden><b>项目截止</b></i></div></div>
        </div>
      </div>
    </div>
    <p class="flow-gantt-empty" data-gantt-empty hidden>尚未安排计划日期。${editable?'可在左侧填写日期，也可拖动时间条排期。':''}</p>
    <p class="flow-gantt-hint">${icon('grip')}<span>${editable?'横向滚动查看日期；拖动时间条移动计划，拖动两端调整开始或完成日期，也可直接编辑左侧日期。':'时间轴可横向滚动；时间条与表格中的计划开始、计划完成日期一致。'}</span></p>
  </section>`;
}
function deskDesignPlan(p,people,tracks){
  if(!people.length)return `<p class="flow-empty">${p.review_only?'当前账号仅参与审签。':'暂无可见的设计人员计划。'}</p>`;
  const picker=p.phase_manager?`<div class="flow-picker"><span>设计人员</span><div class="flow-owner-tabs" role="group" aria-label="选择设计人员" data-plan-owner>${people.map((row,index)=>`<button type="button" data-plan-person="${row.owner}" aria-pressed="${index===0}">${esc(row.name)}</button>`).join('')}</div></div>`:`<strong>${esc(people[0].name)}的设计计划</strong>`;
  const wbsPicker=tracks?.size?`<label class="flow-picker wb-plan-picker" data-wb-plan-picker hidden><span>WBS</span><select data-wb-plan-flow aria-label="选择 WBS"></select></label>`:'';
  const editPlan=tracks?.size&&isOwner()&&p.can_edit_schedule?`<a class="button compact" href="#projects/matrix/${p.id}" data-wb-plan-edit hidden>${icon('calendar')}调整排期</a>`:'';
  return `<section class="design-plan"><div class="flow-plan-tools"><div class="wb-plan-filters">${picker}${wbsPicker}${editPlan}</div><div class="flow-views" role="group" aria-label="计划视图">${[['sheet','表格','table'],['flow','流程','layers'],['gantt','甘特图','gantt']].map(([key,label,symbol])=>`<button type="button" data-plan-view="${key}" aria-pressed="${key==='sheet'}">${icon(symbol)}${label}</button>`).join('')}</div></div><div data-plan-body data-node-scope></div></section>`;
}
function deskBindProject(root,people,{owner,flowId,expanded,openPlan,initialView,onPlanChange,tracks}={}){
  const rowFor=id=>people.find(row=>row.owner===Number(id));
  const picker=root.querySelector('[data-plan-owner]'), body=root.querySelector('[data-plan-body]');
  const wbsPicker=root.querySelector('[data-wb-plan-picker]'), wbsSelect=wbsPicker?.querySelector('select');
  const wbsEdit=root.querySelector('[data-wb-plan-edit]');
  let selectedOwner=rowFor(owner)?.owner??people[0]?.owner;
  let planRow;
  const selectedFlows=new Map([[selectedOwner,flowId]]);
  const setSelectedOwner=id=>{
    selectedOwner=rowFor(id)?.owner??people[0]?.owner;
    if(picker)for(const button of picker.querySelectorAll('[data-plan-person]'))
      button.setAttribute('aria-pressed',String(Number(button.dataset.planPerson)===selectedOwner));
  };
  const currentOwner=()=>picker?Number(picker.querySelector('[data-plan-person][aria-pressed="true"]')?.dataset.planPerson||selectedOwner):selectedOwner;
  setSelectedOwner(selectedOwner);
  let ganttZoom='day';
  try{ganttZoom=localStorage.getItem(`desk.plan-gantt-scale.${state.user.id}`)==='week'?'week':'day';}catch{}
  let ganttPosition=null,ganttRestoring=false,ganttDrag=null;
  function ganttKey(row){return `${row.projectId}:${row.owner}:${row.wbsFlow?.flow_id??''}:${ganttZoom}`;}
  function placeGantt(force=false,smooth=false,focusToday=false){
    const box=body?.querySelector('.wg-scroll'),wg=body?.querySelector('.wg'),row=planRow;
    if(!box||!wg||!row)return;
    const key=ganttKey(row),width=Number(wg.dataset.w);
    const schedule=deskPlanSchedule(project(row.projectId),row.owner,row.wbsFlow?.plan_id);
    const planned=[...wg.querySelectorAll('[data-step]')].flatMap(step=>{
      const dates=deskStepSchedule(schedule,step);
      return [dates?.start_at,dates?.due_at].filter(Boolean);
    }).sort();
    let focus=todayDate();
    if(!focusToday&&planned.length){
      if(row.wbsFlow)focus=planned[0];
      else if(planned[0]>focus)focus=planned[0];
    }
    const offset=window.innerWidth<=600?24:140;
    const left=!force&&ganttPosition?.key===key?ganttPosition.left:Math.max(0,deskGanttDayGap(wg.dataset.min,focus)*width-offset);
    ganttRestoring=true;
    if(smooth)box.scrollTo({left,behavior:'smooth'});else box.scrollLeft=left;
    ganttPosition={key,left};
    requestAnimationFrame(()=>{ganttPosition={key,left:box.scrollLeft};ganttRestoring=false;});
    box.onscroll=()=>{if(!ganttRestoring)ganttPosition={key,left:box.scrollLeft};};
  }
  function finishGanttDrag(cancel=false){
    const drag=ganttDrag;ganttDrag=null;
    if(!drag)return;
    document.body.classList.remove('wg-dragging');
    drag.bar.classList.remove('is-drag');
    drag.tip?.remove();
    if(cancel||!drag.on){drag.bar.style.left=`${drag.left}px`;drag.bar.style.width=`${drag.width}px`;return;}
    const box=body.querySelector('.wg-scroll'),row=planRow;
    if(box&&row)ganttPosition={key:ganttKey(row),left:box.scrollLeft};
    saveGanttDates(drag.row,drag.start,drag.due);
  }
  let view=['flow','gantt'].includes(initialView)?initialView:'sheet';
  function paintPlan(){
    if(!body)return;
    const baseRow=rowFor(currentOwner())||people[0];
    const p=project(baseRow.projectId),track=tracks?.get(baseRow.owner);
    const flows=track?.flows||[];
    const flow=flows.find(item=>item.flow_id===selectedFlows.get(baseRow.owner))||flows[0];
    if(wbsPicker){
      wbsPicker.hidden=!flow;
      wbsSelect.innerHTML=flows.map(item=>option(item.flow_id,`${wbsCodes(item.group)} · ${item.trade}`,flow?.flow_id)).join('');
    }
    if(wbsEdit){
      wbsEdit.hidden=!flow;
      wbsEdit.onclick=event=>{
        if(!flow||event.ctrlKey||event.metaKey||event.shiftKey||event.altKey)return;
        wbsUI.matrix=p.id;
        wbsUI.trade=flow.trade;
        wbsUI.ids=new Set(flow.group.map(row=>row.id));
        wbsUI.phases.clear();
        wbsUI.onlyNew=false;
      };
    }
    const row=flow?deskWbsPlanRow(baseRow,track,flow,p):baseRow;
    planRow=row;
    selectedOwner=row.owner;
    const content=view==='flow'?deskFlowCards(row):view==='gantt'?deskPlanGantt(row,ganttZoom):deskPlanSheet(row);
    body.innerHTML=(view==='sheet'||view==='gantt'?'<div class="flow-date-status" data-date-status role="status"></div>':'')+content+(view==='flow'?'':'<div data-node-files hidden></div>');
    if(view==='sheet'||view==='gantt')syncPlanDates(body);
    for(const b of root.querySelectorAll('[data-plan-view]'))b.setAttribute('aria-pressed',String(b.dataset.planView===view));
    onPlanChange?.(row.owner,view,flow?.flow_id);
    if(view==='gantt')requestAnimationFrame(()=>placeGantt());
  }
  function openNode(button){
    const stageKey=button.dataset.wbStageStep;
    const track=stageKey?tracks.get(Number(button.closest('[data-wb-stage-owner]').dataset.wbStageOwner)):null;
    const row=body?.contains(button)?planRow:rowFor(track?track.owner:button.dataset.flowOwner), key=stageKey||button.dataset.flowNode;
    const node=row?.nodes.find(n=>n.key===key);
    if(!node&&!track)return;
    if(row){
      selectedOwner=row.owner;
      if(picker && !body.contains(button) && currentOwner()!==row.owner){setSelectedOwner(row.owner);paintPlan();}
    }
    const scope=button.closest('[data-node-scope]'), panel=scope.querySelector(':scope > [data-node-files]');
    const same=!panel.hidden && panel.dataset.key===key;
    for(const b of scope.querySelectorAll('[data-flow-node],[data-wb-stage-step]'))if(b.closest('[data-node-scope]')===scope)b.setAttribute('aria-expanded','false');
    panel.hidden=same;panel.dataset.key=key;
    if(same)return;
    button.setAttribute('aria-expanded','true');
    if(track)panel.innerHTML=wbsStageNodePanel(project(Number(root.dataset.deskProject)),track,key,row);
    else{
      const dates=row.wbsDates?.[key];
      const planned=dates?.start_at||dates?.due_at?`<p class="wb-plan-range">计划 ${esc(dates.start_at||'未定')} 至 ${esc(dates.due_at||'未定')}</p>`:'';
      const files=fileList(node.files)+(node.released?.length?wbsReleasedFiles(project(row.projectId),{releases:node.released},key):'');
      panel.innerHTML=`<header><div><small>${esc(row.name)}${node.key==='brief'?' · 项目共享':''} · ${esc(node.status)}${node.value==null?'':` · 已计入 ${node.value}% / ${node.weight}%`}</small><h4 tabindex="-1">${esc(node.label)} · 文件</h4></div><button type="button" class="button compact icon" data-close-node aria-label="收起文件">${icon('close')}</button></header>${planned}${files||'<p class="flow-empty">当前没有可见文件</p>'}`;
    }
    panel.querySelector('h4').focus({preventScroll:true});panel.scrollIntoView({block:'nearest'});
  }
  if(body){
    body.onkeydown=e=>{
      const input=e.target;if(!input.matches('.flow-date input,.flow-gantt-date input'))return;
      // Native date fields can emit a change for each digit of a partially typed year.
      if(/^\d$/.test(e.key))input.dataset.typing='1';
      if(e.key==='Enter' && input.dataset.typing){delete input.dataset.typing;savePlanDate(input);}
    };
    body.onpointerdown=e=>{if(e.target.matches('.flow-date input'))delete e.target.dataset.typing;};
    body.onchange=e=>{if(e.target.matches('.flow-date input,.flow-gantt-date input')&&!e.target.dataset.typing)savePlanDate(e.target);};
    body.onfocusout=e=>{
      const input=e.target;if(!input.matches('.flow-date input,.flow-gantt-date input'))return;
      if(input.dataset.typing){delete input.dataset.typing;savePlanDate(input);}
      requestAnimationFrame(()=>syncPlanDates(body));
    };
    body.onpointerdown=e=>{
      const bar=e.target.closest?.('.wg-bar.can-drag');
      if(!bar||e.button!==0)return;
      const row=bar.closest('[data-step]'),wg=bar.closest('.wg'),handle=e.target.closest('[data-wg-h]');
      if(!row||!wg)return;
      ganttDrag={bar,row,mode:handle?.dataset.wgH||'m',x:e.clientX,width:bar.getBoundingClientRect().width,left:parseFloat(bar.style.left)||0,W:Number(wg.dataset.w),from:bar.dataset.from,to:bar.dataset.to,on:false};
      bar.setPointerCapture?.(e.pointerId);
      e.preventDefault();
    };
    body.onpointermove=e=>{
      const drag=ganttDrag;if(!drag)return;
      const dx=e.clientX-drag.x;
      if(!drag.on&&Math.abs(dx)<4)return;
      drag.on=true;drag.bar.classList.add('is-drag');document.body.classList.add('wg-dragging');
      const span=Math.max(1,Math.round(drag.width/drag.W));
      let days=Math.round(dx/drag.W);
      if(drag.mode==='l')days=Math.min(days,span-1);
      if(drag.mode==='r')days=Math.max(days,1-span);
      const start=drag.mode==='r'?drag.from:deskGanttDateKey(deskGanttShift(drag.from,days));
      const due=drag.mode==='l'?drag.to:deskGanttDateKey(deskGanttShift(drag.to,days));
      drag.bar.style.left=`${drag.left+(drag.mode==='r'?0:days*drag.W)}px`;
      drag.bar.style.width=`${drag.width+(drag.mode==='m'?0:drag.mode==='l'?-days*drag.W:days*drag.W)}px`;
      let tip=drag.bar.querySelector('.wg-tip');
      if(!tip){tip=document.createElement('b');tip.className='wg-tip';drag.bar.append(tip);}
      tip.textContent=`${start} 至 ${due}`;
      drag.tip=tip;drag.start=start;drag.due=due;
    };
    body.onpointerup=()=>finishGanttDrag(false);
    body.onpointercancel=()=>finishGanttDrag(true);
  }
  if(wbsSelect)wbsSelect.onchange=()=>{
    selectedFlows.set(currentOwner(),Number(wbsSelect.value));
    paintPlan();
  };
  paintPlan();
  root.onclick=e=>{
    const button=e.target.closest('button');if(!button)return;
    if(button.hasAttribute('data-plan-person')){
      setSelectedOwner(button.dataset.planPerson);paintPlan();return;
    }
    if(button.hasAttribute('data-open-plan')){
      if(openPlan)return openPlan(selectedOwner);
      const tab=root.querySelector('[data-section="plan"]');tab.click();tab.focus();return;
    }
    if(button.hasAttribute('data-expand-designer')){
      const box=root.querySelector(`#${button.getAttribute('aria-controls')}`), open=box.hidden;
      const id=Number(button.dataset.expandDesigner),row=rowFor(id),track=tracks?.get(id);
      if(open&&!box.childElementCount)box.innerHTML=track?wbsStageExpansion(project(Number(root.dataset.deskProject)),track,row):deskFlowCards(row);
      box.hidden=!open;button.setAttribute('aria-expanded',String(open));
      if(open&&row){setSelectedOwner(id);expanded?.add(id);if(picker)paintPlan();}
      else expanded?.delete(id);
      return;
    }
    if(button.hasAttribute('data-flow-node')||button.hasAttribute('data-wb-stage-step'))return openNode(button);
    if(button.hasAttribute('data-close-node')){
      const panel=button.closest('[data-node-files]'), trigger=[...panel.parentElement.querySelectorAll(':is([data-flow-node],[data-wb-stage-step])[aria-expanded="true"]')].find(b=>b.closest('[data-node-scope]')===panel.parentElement);
      panel.hidden=true;trigger?.setAttribute('aria-expanded','false');trigger?.focus();return;
    }
    if(button.hasAttribute('data-plan-gantt-scale')){
      const box=body.querySelector('.wg-scroll'),row=planRow;
      if(box&&row)ganttPosition={key:ganttKey(row),left:box.scrollLeft};
      ganttZoom=button.dataset.planGanttScale;
      try{localStorage.setItem(`desk.plan-gantt-scale.${state.user.id}`,ganttZoom);}catch{}
      paintPlan();return;
    }
    if(button.hasAttribute('data-plan-gantt-today')){placeGantt(true,true,true);return;}
    if(button.hasAttribute('data-plan-gantt-date')){
      const input=button.closest('[data-step]')?.querySelector('[data-date-field="start_at"] input');
      if(input){input.focus();try{input.showPicker?.();}catch{}}
      return;
    }
    if(button.hasAttribute('data-plan-view')){view=button.dataset.planView;paintPlan();}
  };
}
const dispatchExpandedDesigners=new Map();
customElements.define('project-stage-progress',class extends HTMLElement{
  connectedCallback(){
    const p=project(Number(this.dataset.project));if(!p)return;
    const people=designerRows(p), key=`${state.user.id}:${p.id}`;
    const expanded=dispatchExpandedDesigners.get(key)??new Set();
    dispatchExpandedDesigners.set(key,expanded);
    this.innerHTML=deskStageProgress(p,people,expanded);
    deskBindProject(this,people,{expanded,owner:[...expanded].at(-1),openPlan:owner=>{
      const current=project(p.id);
      if(current)showProject(current,null,'plan',owner);
    }});
  }
});
function deskProjectStrip(limit=6){
  const late=new Map();
  for(const t of state.tasks)if(isLate(t))late.set(t.project_id,(late.get(t.project_id)||0)+1);
  const today=todayDate(),priority=p=>Number(!!p.due_at&&p.due_at<today)*2+Number(late.has(p.id));
  const items=deckProjects().filter(p=>p.status!=='closed').sort((a,b)=>priority(b)-priority(a)||String(a.due_at||'9999').localeCompare(String(b.due_at||'9999'))||byRecent(a,b));
  const tiles=items.slice(0,limit).map(p=>{
    const info=deskDesignProgress(p), note=deskFlowNote(p,info);
    const overdue=late.has(p.id)?`<span class="late">${late.get(p.id)} 条任务逾期</span>`:'';
    return `<a href="${boardLink('project',p.id)}/plan" class="desk-tile"><span class="desk-thumbnail ${deskCover(p)}" aria-hidden="true"></span><span class="design-tile-body"><span class="design-tile-head"><strong>${esc(p.name)}</strong><span class="design-phase-label">${info.phase}</span></span>${deskProgressRows(info)}<span class="design-tile-foot"><span>${esc(note)}</span>${overdue}<small>${p.due_at?'截止 '+esc(p.due_at):'未设截止'}</small></span></span></a>`;
  }).join('');
  return `<section class="desk-projects" aria-label="项目进度"><header><h2>项目进度</h2><b>${items.length}</b><a href="#projects">${items.length>limit?`全部 ${items.length} 个项目`:'全部项目'}</a><small class="design-weights">设计准备 40% · 设计生产 60%</small></header>${tiles?`<div class="desk-tiles">${tiles}</div>`:'<p class="design-note">暂无进行中的项目</p>'}</section>`;
}

const deskRiskKinds={good:['流程良好','#258878'],soon:['7 天内到期','#c28a2d'],late:['已逾期','#df4b53'],unplanned:['待分配 / 缺少排期','#7c8794']};
const deskProductionNodes=new Set(['purchase','drawings','bom','output']);
function deskFileDate(files,key){
  const dates=files.filter(file=>file.category===key).map(file=>{
    if(deskProductionNodes.has(key))return file.submitted_at||file.activity_at||'';
    if(['brief','dfmea','cost'].includes(key))return file.uploaded_at||'';
    return file.activity_at||file.submitted_at||'';
  }).map(value=>String(value).slice(0,10)).filter(value=>/^\d{4}-\d{2}-\d{2}$/.test(value));
  return dates.sort().at(-1)||'';
}
function deskWorkflowNodes(p){
  const nodes=[],frames=fileFrames(p.id),byFile=new Map();
  for(const frame of frames)for(const file of frame.files||[]){
    const previous=byFile.get(file.id);
    if(!previous||Number(file.version)>Number(previous.version))byFile.set(file.id,file);
  }
  if(p.wbs?.rows?.length){
    for(const row of p.wbs.rows)for(const [key,label,weight] of assignmentProgressCategories){
      const owner=wbsNodeOwner(row,key);if(!owner)continue;
      const plan=p.wbs.plans?.[row.plan_id]||{},due=plan[key]?.due_at||'';
      const files=(row.files||[]).map(id=>byFile.get(id)).filter(Boolean);
      nodes.push({project:p,owner,key,label,code:row.code||'',due,complete:Number(row.parts?.[key]||0)>=weight-.01,
        completedAt:deskFileDate(files,key),performance:true});
    }
  }else{
    const owners=p.assignee_progress_parts||{};
    for(const [rawOwner,parts] of Object.entries(owners)){
      const owner=Number(rawOwner),schedules=p.step_schedules?.[rawOwner]||{};
      const ownFiles=frames.filter(frame=>Number(frame.owner)===owner).flatMap(frame=>frame.files||[]);
      const sharedBrief=frames.flatMap(frame=>frame.files||[]).filter(file=>file.category==='brief');
      for(const [key,label,weight] of assignmentProgressCategories){
        const files=key==='brief'?sharedBrief:ownFiles,due=schedules[key]?.due_at||'';
        nodes.push({project:p,owner,key,label,code:'',due,complete:Number(parts?.[key]||0)>=weight-.01,
          completedAt:deskFileDate(files,key),performance:true});
      }
    }
  }
  return nodes;
}
function deskWorkflowAnalysis(){
  const today=todayDate(),end=new Date();end.setDate(end.getDate()+7);const soonThrough=boardKey(end);
  const visible=state.projects.filter(p=>!p.review_only),projectRows=[],people=new Map();
  const phaseStatus={
    preparation:{label:'设计准备',total:0,counts:{late:0,soon:0,planned:0,missing:0}},
    production:{label:'设计生产',total:0,counts:{late:0,soon:0,planned:0,missing:0}}
  };
  const preparationNodes=new Set(['brief','dfmea','cost','longlead','interface']);
  const addPhaseNode=node=>{
    if(node.complete)return;
    const phase=preparationNodes.has(node.key)?phaseStatus.preparation:phaseStatus.production;
    const status=!node.due?'missing':node.due<today?'late':node.due<=soonThrough?'soon':'planned';
    phase.total++;phase.counts[status]++;
  };
  const addPerson=(node,active)=>{
    if(!node.owner)return;
    const id=Number(node.owner);let person=people.get(id);
    if(!person){person={id,name:memberName(id),eligible:0,onTime:0,completed:[],late:[]};people.set(id,person);}
    if(node.complete&&node.due&&node.completedAt){
      person.eligible++;if(node.completedAt<=node.due)person.onTime++;
      person.completed.push({...node,onTime:node.completedAt<=node.due});
    }
    if(active&&!node.complete&&node.due&&node.due<today)person.late.push(node);
  };
  for(const p of visible){
    const nodes=deskWorkflowNodes(p),riskNodes=nodes.filter(node=>!node.complete);
    if(p.status==='active'&&p.progress<100&&p.due_at)riskNodes.push({project:p,owner:p.reviewer_id,key:'delivery',label:'项目交付',code:'',due:p.due_at,complete:false,completedAt:'',performance:false});
    if(p.status==='active')for(const node of nodes)addPhaseNode(node);
    for(const node of nodes)addPerson(node,p.status==='active');
    const late=riskNodes.filter(node=>node.due&&node.due<today),soon=riskNodes.filter(node=>node.due&&node.due>=today&&node.due<=soonThrough);
    const missing=riskNodes.filter(node=>!node.due),assigned=nodes.length;
    const risk=p.status!=='active'?'closed':late.length?'late':soon.length?'soon':missing.length||!assigned?'unplanned':'good';
    if(p.status==='active')projectRows.push({project:p,nodes,risk,late,soon,missing,assigned});
  }
  const active=projectRows.filter(row=>row.project.status==='active');
  const rated=[...people.values()].filter(person=>person.eligible).map(person=>({...person,rate:Math.round(person.onTime*100/person.eligible)}));
  const peopleRows=[...people.values()].map(person=>({...person,rate:person.eligible?Math.round(person.onTime*100/person.eligible):null}))
    .sort((a,b)=>(b.rate??-1)-(a.rate??-1)||b.late.length-a.late.length||a.name.localeCompare(b.name,'zh-CN'));
  const eligible=rated.reduce((sum,person)=>sum+person.eligible,0),onTime=rated.reduce((sum,person)=>sum+person.onTime,0);
  return {today,active,people:peopleRows,rated,eligible,onTime,rate:eligible?Math.round(onTime*100/eligible):null,phaseStatus,
    riskCounts:Object.fromEntries(Object.keys(deskRiskKinds).map(key=>[key,active.filter(row=>row.risk===key).length]))};
}
function deskAnalyticsProjectDialog(analysis,key){
  const rows=analysis.active.filter(row=>row.risk===key).sort((a,b)=>b.late.length-a.late.length||b.soon.length-a.soon.length||a.project.name.localeCompare(b.project.name,'zh-CN'));
  const content=rows.map(row=>{
    const warning=row.late[0]||row.soon[0]||row.missing[0];
    const note=warning?`${warning.code?`${warning.code} · `:''}${warning.label}${warning.due?` · 截止 ${warning.due}`:' · 未设节点日期'}`:'当前未完成节点均已排期';
    return `<li><a href="${boardLink('detail',row.project.id)}/plan"><strong>${esc(row.project.name)}</strong><small>${esc(row.project.code)} · ${esc(note)}</small></a><b>${row.late.length?`${row.late.length} 项逾期`:row.soon.length?`${row.soon.length} 项临期`:row.missing.length?`${row.missing.length} 项待排期`:'流程正常'}</b></li>`;
  }).join('');
  return openDialog(`${deskRiskKinds[key][0]} · ${rows.length} 个项目`,rows.length?`<ul class="desk-analysis-dialog-list">${content}</ul>`:empty('当前没有此类项目'));
}
function deskAnalyticsPersonDialog(person){
  const rows=[...person.completed.map(node=>({...node,kind:node.onTime?'按期完成':'延时完成'})),...person.late.map(node=>({...node,kind:'当前逾期'}))]
    .sort((a,b)=>String(b.due||'').localeCompare(String(a.due||''))).slice(0,50);
  const content=rows.map(node=>`<li><a href="${boardLink('detail',node.project.id)}/plan"><strong>${esc(node.project.name)}${node.code?` · ${esc(node.code)}`:''}</strong><small>${esc(node.label)} · ${node.kind} · 截止 ${esc(node.due||'未排期')}${node.completedAt?` · 流程日期 ${esc(node.completedAt)}`:''}</small></a></li>`).join('');
  const rate=person.rate==null?'暂无可核算节点':`${person.rate}%（${person.onTime}/${person.eligible}）`;
  return openDialog(`${esc(person.name)} · ${rate}`,rows.length?`<ul class="desk-analysis-dialog-list">${content}</ul>`:empty('暂无可核验的节点记录'));
}
function deskAnalyticsPhaseChart(phaseStatus){
  const statuses=[['late','已逾期','#df4b53'],['soon','7 天内到期','#c28a2d'],['planned','已排期','#258878'],['missing','缺少排期','#7c8794']];
  const phases=Object.entries(phaseStatus),totals=Object.fromEntries(statuses.map(([status])=>[status,phases.reduce((sum,[,phase])=>sum+phase.counts[status],0)]));
  const headings=statuses.map(([status,label,color])=>`<span class="desk-node-column ${status}" role="columnheader" style="--segment-color:${color}"><i></i><strong>${label}</strong><small>${totals[status]}</small></span>`).join('');
  const rows=phases.map(([key,phase])=>{
    const cells=statuses.map(([status,label,color])=>{
      const count=phase.counts[status],share=phase.total?count*100/phase.total:0;
      return `<span class="desk-node-cell ${status}" data-status="${status}" data-count="${count}" role="cell" aria-label="${label} ${count} 个"><strong>${count}</strong><i><b style="width:${share}%;--segment-color:${color}"></b></i></span>`;
    }).join('');
    return `<div class="desk-node-phase" data-phase="${key}" role="row"><span class="desk-node-phase-name" role="rowheader"><strong>${phase.label}</strong><small>${phase.total} 个未完成节点</small></span>${cells}</div>`;
  }).join('');
  return `<section class="desk-node-chart" aria-label="设计节点状态分布"><header><h3>设计节点状态</h3><span>进行中项目 · ${phases.reduce((sum,[,phase])=>sum+phase.total,0)} 个未完成节点</span></header><div class="desk-node-matrix" role="table" aria-label="设计准备与设计生产节点状态"><div class="desk-node-matrix-head" role="row"><span role="columnheader">阶段</span>${headings}</div>${rows}</div></section>`;
}
function deskOverdueStages(active){
  const stages=new Map();
  for(const {project,late} of active){
    for(const node of late){
      if(node.key==='delivery')continue;
      if(!stages.has(node.key))stages.set(node.key,{label:node.label,count:0,projects:new Map()});
      const stage=stages.get(node.key);
      stage.count++;
      stage.projects.set(project,(stage.projects.get(project)||0)+1);
    }
  }
  const sorted=[...stages.values()].sort((a,b)=>b.count-a.count||a.label.localeCompare(b.label,'zh-CN'));
  const rows=sorted.map(stage=>{
    const links=[...stage.projects].sort((a,b)=>b[1]-a[1]).map(([project,count])=>`<li><a href="${boardLink('detail',project.id)}/plan">${esc(project.name)}</a><span>${count} 项</span></li>`).join('');
    return `<details><summary><span>${esc(stage.label)}</span><i aria-hidden="true"><b style="width:${100*stage.count/sorted[0].count}%"></b></i><strong>${stage.count} 项</strong>${icon('chevron')}</summary><ul>${links}</ul></details>`;
  }).join('');
  return `<section class="desk-stage-ranking" aria-label="逾期节点排行"><header><h3>逾期集中环节</h3><span>按逾期节点数排序</span></header>${rows?`<div class="desk-stage-list">${rows}</div>`:'<p class="design-note">当前没有逾期的设计节点。</p>'}</section>`;
}
function deskAnalyticsPeople(analysis){
  const rated=analysis.people.filter(person=>person.rate!=null),highestRate=rated.length?Math.max(...rated.map(person=>person.rate)):null,lowestRate=rated.length?Math.min(...rated.map(person=>person.rate)):null;
  const maxLate=Math.max(1,...analysis.people.map(person=>person.late.length));
  const people=[...analysis.people].sort((a,b)=>b.late.length-a.late.length||(a.rate??101)-(b.rate??101)||a.name.localeCompare(b.name,'zh-CN'));
  const summary=analysis.rate==null
    ?`<div class="desk-people-summary unavailable"><div><small>整体按期率</small><strong>暂无样本</strong><span>${analysis.people.length?`${analysis.people.length} 位人员暂无同时具备截止日和流程日期的已完成节点。`:'当前没有已分配的设计流程。'}</span></div></div>`
    :`<div class="desk-people-summary"><div><small>整体按期率</small><strong>${analysis.rate}%</strong><span>${analysis.onTime} / ${analysis.eligible} 个已完成节点按期</span></div><div class="desk-people-summary-result"><span class="on-time"><i></i><small>按期完成</small><b>${analysis.onTime} 个</b></span><span class="delayed"><i></i><small>延时完成</small><b>${analysis.eligible-analysis.onTime} 个</b></span></div></div>`;
  const rows=people.map(person=>{
    const rank=person.rate==null||rated.length<2?'':highestRate===lowestRate?'同率':person.rate===highestRate?'最高':person.rate===lowestRate?'最低':'';
    const rate=person.rate==null?'<span class="desk-person-rate-unavailable">暂无样本</span>':`<span class="desk-person-meter"><strong>${person.rate}%</strong><i><b style="width:${person.rate}%"></b></i><small>${person.onTime}/${person.eligible} 个节点</small></span>`;
    const overdue=person.late.length?`<span class="desk-person-overdue"><strong>${person.late.length}<small>个节点</small></strong><i><b style="width:${person.late.length*100/maxLate}%"></b></i><small>${person.late.length>=3?'优先跟进':'当前逾期'}</small></span>`:'<span class="desk-person-clear"><strong>0</strong><small>无逾期节点</small></span>';
    return `<li><button type="button" class="desk-person-row${person.late.length>=3?' high-load':''}" data-action="home-person" data-id="${person.id}" title="查看 ${esc(person.name)} 的节点明细"><span class="desk-person-name"><strong>${esc(person.name)}</strong>${rank?`<em class="${rank==='最低'?'low':''}">${rank}</em>`:''}</span>${rate}${overdue}</button></li>`;
  }).join('');
  const noPeople='<div class="desk-analytics-empty"><strong>暂无设计人员流程</strong><span>完成任务分配后，此处将显示人员按期率与当前逾期节点。</span></div>';
  return `<div class="desk-people-workload">${summary}<section class="desk-rate-chart" aria-label="设计人员按期率与逾期负荷">${analysis.people.length?`<div class="desk-person-columns"><span>设计人员</span><span>按期完成率</span><span>当前逾期节点</span></div><ol>${rows}</ol>`:noPeople}</section></div>`;
}
function deskProjectAnalytics(){
  const a=deskWorkflowAnalysis(),total=a.active.length;
  const riskCards=Object.entries(deskRiskKinds).map(([key,[label,color]])=>{
    const count=a.riskCounts[key]||0,share=total?Math.round(count*100/total):0;
    return `<button type="button" class="desk-risk-card ${key}" data-action="home-risk" data-id="${key}" aria-label="查看${label}项目，共${count}个"><span>${label}</span><strong>${count}<small>个项目</small></strong><i aria-hidden="true"><b style="width:${share}%;--risk-color:${color}"></b></i></button>`;
  }).join('');
  const method=`<details class="desk-analytics-method"><summary>统计口径</summary><p>按期率只纳入已完成且具备计划截止日与流程日期的节点；生产节点优先使用提交日期，旧服务缺少该字段时以文件流程活动日期估算。未完成、未排期或缺少日期的节点不计入分母。已关闭项目只参与人员历史按期率，不计入项目风险分布。</p></details>`;
  return `<section class="desk-projects desk-analytics" aria-label="项目与人员流程分析"><header class="desk-analytics-head"><h2>流程状态分析</h2><small>${total} 个进行中项目</small><a href="#projects">项目总表 ${icon('chevron')}</a></header><div class="desk-analytics-projects" aria-label="项目风险分布，点击类别查看项目"><div class="desk-risk-cards">${riskCards}</div></div><div class="desk-stage-comparison">${deskAnalyticsPhaseChart(a.phaseStatus)}${deskOverdueStages(a.active)}</div><div class="desk-people-analysis"><header><h3>人员流程表现</h3><span>${a.people.length} 位设计人员</span></header>${deskAnalyticsPeople(a)}${method}</div></section>`;
}

const homeSections={projects:'项目进度',work:'待我处理',waiting:'等别人处理',calendar:'截止日历',late:'逾期任务',week:'7 天内到期',sent:'我派发的任务',personal:'我的个人任务',links:'快捷链接',oldInbox:'待办任务',deck:'项目卡片',month:'月度截止日历',share:'我的项目进度',clock:'时钟',shortcuts:'快捷指令'};
const homeGallery={auto:'随时间变化',city:'城市夜景',wind:'风电场',coast:'海岸',solar:'光伏电站',mountains:'群山',contour:'等高线'};
const homeView={editing:false,waiting:'tasks',weeks:0};
const homeMemory=new Map();
function homeStorageKey(){return `engineering.home.v1.${state.user.id}`;}
function defaultHome(){
  const base=canRootTask()?['projects','work','waiting','calendar']:['work','waiting','projects','calendar'];
  const extra=Object.keys(homeSections).filter(key=>!base.includes(key));
  return {order:[...base,...extra],hidden:extra,width:{work:'half',waiting:'half'},tiles:6,say:true,cover:'auto'};
}
function homeLayout(){
  const key=homeStorageKey(), base=defaultHome();
  let saved=homeMemory.get(key);
  if(!saved)try{saved=JSON.parse(localStorage.getItem(key));}catch{/* Use defaults if the browser cannot read its settings. */}
  if(!Array.isArray(saved?.order)||!Array.isArray(saved.hidden))return base;
  const known=k=>base.order.includes(k), order=[...new Set([...saved.order.filter(known),...base.order])];
  const width={...base.width};
  for(const k of order)if(['half','full'].includes(saved.width?.[k]))width[k]=saved.width[k];
  return {order,width,hidden:[...new Set([...saved.hidden.filter(known),...base.hidden.filter(k=>!saved.order.includes(k))])],tiles:[3,6,9].includes(saved.tiles)?saved.tiles:6,say:saved.say!==false,cover:Object.hasOwn(homeGallery,saved.cover)?saved.cover:'auto'};
}
function saveHome(layout){
  const key=homeStorageKey();homeMemory.set(key,layout);
  try{localStorage.setItem(key,JSON.stringify(layout));}catch{showToast('此设备仅保留本次首页设置。');}
}
window.addEventListener('storage',e=>{if(state?.user && e.key===homeStorageKey()){homeMemory.delete(e.key);if(navPage()==='overview'&&!dialog.open)render();}});

function homeRecord(kind,item){
  const who=kind==='task'?item.assignee_id:kind==='dispatch'?item.approver_id:kind==='file'?item.handler_id:item.current_assignee_id;
  const action=kind==='set'?'inbox-set':kind;
  const attrs=kind==='file'?`data-file-open="${item.id}" data-pid="${item.project_id}" data-version="${item.version}"`:`data-action="${action}" data-id="${item.id}"`;
  const title=item.title||item.name||item.filename;
  const stage=kind==='task'?(!item.received_at&&item.status!=='done'?'待签收':taskStatus[item.status]?.[0]):kind==='file'?stageLabel(item):kind==='dispatch'?(item.needs_ack?'已退回':'待审批'):drawingStatus[item.status]?.[0];
  const subtitle=[kind==='personal'?'个人任务':item.project_name||projectName(item.project_id),stage].filter(Boolean).join(' · ');
  const due=item.due_at?.slice(0,10), mark={task:'task',personal:'clock',dispatch:'users',set:'folder',drawing:'file',file:'file'}[kind];
  const person=member(who);
  return `<li><button type="button" class="home-record" ${attrs}><span class="home-kind">${icon(mark)}</span><span class="home-record-copy"><strong>${esc(title)}</strong><small>${esc(subtitle)}</small></span>${due?`<time datetime="${esc(due)}" class="${isLate(item)?'late':''}">${due===todayDate()?'今天':esc(due.slice(5))}</time>`:''}${person?`<span title="${esc(person.name)}" aria-label="${esc(person.name)}">${avatar(person)}</span>`:''}</button></li>`;
}
function homeInboxGroups(){
  const groups=new Map(), uid=state.user.id;
  const put=(label,kind,item)=>{if(!groups.has(label))groups.set(label,[]);groups.get(label).push([kind,item]);};
  const end=new Date();end.setDate(end.getDate()+7);
  for(const {kind,item} of todoMap(state).values()){
    if(kind==='task'||kind==='personal'||(item.project_id&&project(item.project_id)?.status==='closed'))continue;
    if(kind==='dispatch'&&!item.needs_ack&&item.approver_id!==uid)continue;
    put(kind==='dispatch'?'待审批':'待审签',kind,item);
  }
  for(const [kind,list] of [['task',myOpenTasks()],['personal',myPersonalTasks().filter(p=>p.status!=='done')]]){
    for(const t of list){
      if(kind==='task'&&project(t.project_id)?.status==='closed')continue;
      const label=kind==='task'&&!t.received_at?'待签收':isLate(t)?'已逾期':t.due_at&&t.due_at.slice(0,10)<=boardKey(end)?'7 天内截止':'之后';
      put(label,kind,t);
    }
  }
  return ['待审批','待审签','待签收','已逾期','7 天内截止','之后'].filter(k=>groups.has(k)).map(k=>[k,groups.get(k)]);
}
function homeHead(title,count,tools=''){return `<header class="home-head"><h2>${title}</h2>${count==null?'':`<b>${count}</b>`}<div class="home-tools">${tools}</div></header>`;}
function homeQuiet(title,hint=''){return `<div class="home-quiet"><i>${icon('check')}</i><strong>${title}</strong>${hint?`<span>${hint}</span>`:''}</div>`;}
function homeRecords(items){return `<ul class="home-records">${items.map(([kind,item])=>homeRecord(kind,item)).join('')}</ul>`;}
function homeWork(groups,count){
  const body=groups.map(([label,rows])=>`<div class="home-group"><h3>${label} <b>${rows.length}</b></h3>${homeRecords(rows)}</div>`).join('');
  const tools=`<button type="button" class="text-button" data-action="home-tasks">全部任务</button><button type="button" class="button icon compact" data-action="new-personal" title="新建个人任务" aria-label="新建个人任务">${icon('plus')}</button>`;
  return `<section class="home-panel" id="overview-tasks">${homeHead('待我处理',count,tools)}<div class="home-scroll">${body||homeQuiet('没有等你处理的事项','派给你的任务和等你审签、审批的事项会排在这里。')}</div></section>`;
}
function homeWaiting(){
  const uid=state.user.id, active=t=>project(t.project_id)?.status!=='closed';
  const rank=t=>isLate(t)?0:!t.received_at?1:2;
  const outgoing=state.tasks.filter(t=>t.created_by===uid && t.assignee_id!==uid && t.status!=='done' && active(t)).sort((a,b)=>rank(a)-rank(b)||byDue(a,b));
  const requests=(state.dispatch_requests||[]).filter(r=>r.requester_id===uid&&r.status==='pending'&&r.approver_id!==uid&&active(r));
  const tasks=[...requests.map(t=>['dispatch',t]),...outgoing.map(t=>['task',t])];
  const drawings=[...packages().map(p=>['set',p]),...state.drawings.filter(d=>!d.set_id).map(d=>['drawing',d])].filter(([,d])=>active(d)&&!['stamped','draft'].includes(d.status)&&d.current_assignee_id!==uid&&(canRootTask()||d.author_id===uid)).sort((a,b)=>byRecent(a[1],b[1]));
  if(!tasks.length&&!drawings.length)return '';
  const options=[['tasks','我派出的任务',tasks],['drawings','在审图纸',drawings]].filter(([, ,list])=>list.length);
  const [selected,,rows]=options.find(([k])=>k===homeView.waiting)||options[0];
  const tabs=options.map(([key,label,list])=>`<button type="button" data-action="home-wait" data-id="${key}" aria-pressed="${key===selected}">${label} <b>${list.length}</b></button>`).join('');
  return `<section class="home-panel">${homeHead('等别人处理',tasks.length+drawings.length)}<div class="home-switch" role="group" aria-label="等别人处理的分类">${tabs}</div><div class="home-scroll">${homeRecords(rows)}</div></section>`;
}
function homeDeadlines(){
  const entries=new Map();
  const add=(kind,items)=>{for(const item of items){const day=item.due_at?.slice(0,10);if(!day)continue;if(!entries.has(day))entries.set(day,[]);entries.get(day).push([kind,item]);}};
  add('task',state.tasks.filter(t=>t.status!=='done'));add('project',state.projects.filter(p=>p.status!=='closed'));add('personal',myPersonalTasks().filter(t=>t.status!=='done'));
  return entries;
}
function homeCalendar(){
  const now=new Date(), start=new Date(now.getFullYear(),now.getMonth(),now.getDate()-(now.getDay()+6)%7+14*homeView.weeks);
  const entries=homeDeadlines(),key=boardKey(now);
  const move=(n,label,symbol)=>`<button type="button" class="button compact${symbol?' icon':''}" data-action="home-weeks" data-id="${n}" aria-label="${label}" title="${label}">${symbol?icon(symbol):label}</button>`;
  const days=Array.from({length:14},(_,i)=>{
    const day=new Date(start);day.setDate(start.getDate()+i);const date=boardKey(day), items=entries.get(date)||[];
    const labels=items.slice(0,2).map(([kind,t])=>`<span class="home-cal-item ${kind}">${esc(t.title||t.name)}</span>`).join('');
    return `<button type="button" class="home-date${date===key?' today':''}" data-action="home-date" data-id="${date}" aria-label="${date}，${items.length} 项截止"><span>${i%7===0||day.getDate()===1?`${day.getMonth()+1}/`:''}${day.getDate()}</span>${labels}${items.length>2?`<small>+${items.length-2}</small>`:''}</button>`;
  }).join('');
  return `<section class="home-panel home-calendar">${homeHead('截止日历',null,move(-1,'前两周','back')+move(0,'今天','')+move(1,'后两周','arrow'))}<div class="home-days">${[...'一二三四五六日'].map(d=>`<b>周${d}</b>`).join('')}${days}</div></section>`;
}
function homeBanner(prefs,count,late){
  const date=new Date(),hour=date.getHours(),hello=hour<5?'晚上好':hour<11?'上午好':hour<13?'中午好':hour<18?'下午好':'晚上好';
  const cover=prefs.cover==='auto'?(hour<5||hour>=19?'city':hour<11?'wind':hour<16?'coast':'solar'):prefs.cover;
  const message=count?`有 ${count} 件事等你处理${late?`，其中 ${late} 件已经逾期`:''}。`:'现在没有等你处理的事，可以安心画图。';
  return `<header class="desk-banner home-banner cv-${cover}"><div><h1>${hello}，${esc(state.user.name)}</h1><time datetime="${boardKey(date)}">${boardKey(date)} &nbsp;周${'日一二三四五六'[date.getDay()]}</time>${prefs.say?`<p>${message}</p>`:''}</div><button class="home-edit-entry" type="button" data-action="home-settings">${icon('settings')}编辑首页</button></header>`;
}
function homeExtra(key){
  if(key==='personal')return personalSection();
  if(key==='links')return `<section class="home-panel">${homeHead('快捷链接')}<div class="home-links"><button class="button" data-action="home-tasks">任务</button><a class="button" href="#projects">项目</a>${[...toolboxTools].filter(([,t])=>!t.allowed||t.allowed()).map(([k,t])=>`<a class="button" href="#${k}">${esc(t.label)}</a>`).join('')}</div></section>`;
  const end=new Date();end.setDate(end.getDate()+7);
  const rows=key==='sent'?state.tasks.filter(t=>t.created_by===state.user.id&&t.status!=='done').sort(byDue):myOpenTasks().filter(t=>key==='late'?isLate(t):t.due_at&&!isLate(t)&&t.due_at.slice(0,10)<=boardKey(end));
  if(!rows.length)return '';
  return `<section class="home-panel">${homeHead(homeSections[key],rows.length)}<div class="home-scroll">${homeRecords(rows.map(t=>['task',t]))}</div></section>`;
}
function homeSection(key,prefs,groups,count){
  switch(key){
    case 'projects':return canRootTask()?deskProjectAnalytics():deskProjectStrip(prefs.tiles);
    case 'work':return homeWork(groups,count);
    case 'waiting':return homeWaiting();
    case 'calendar':return homeCalendar();
    case 'oldInbox':return boardInbox();
    case 'month':return `<section id="op-calendar">${calendarContents()}</section>`;
    case 'deck':return `<section id="op-deck" tabindex="0" aria-label="项目卡片">${deckContents()}</section>`;
    case 'share':return shareCard();
    case 'clock':return clockCard();
    case 'shortcuts':return shortcutBar();
    default:return homeExtra(key);
  }
}
const legacyHomeKeys=['oldInbox','month','deck','share','clock','shortcuts'];
function homeControl(action,id,label,symbol,extra=''){
  return `<button type="button" class="button icon compact" data-action="home-${action}" data-id="${id}" title="${label}" aria-label="${label}" ${extra}>${icon(symbol)}</button>`;
}
function homeGrip(key){return `<span class="home-grip" data-home-grip="${key}" title="拖动调整顺序" aria-hidden="true">⠿</span>`;}
function homeMoveButtons(key,order){
  const i=order.indexOf(key);
  return homeControl('up',key,'上移'+homeSections[key],'down',i===0?'disabled':'')+homeControl('down',key,'下移'+homeSections[key],'down',i===order.length-1?'disabled':'');
}
function homeWidths(key,prefs){
  return `<span class="home-segments" role="group" aria-label="${homeSections[key]}的宽度">${[['full','整行'],['half','半行']].map(([w,label])=>`<button type="button" data-action="home-${w}" data-id="${key}" aria-pressed="${(prefs.width[key]||'full')===w}">${label}</button>`).join('')}</span>`;
}
function homeSettingsBody(prefs){
  const rows=prefs.order.map(key=>`<li class="home-setting-row" data-home-key="${key}">${homeGrip(key)}<label><input type="checkbox" data-home-visible="${key}" ${prefs.hidden.includes(key)?'':'checked'}><span>${homeSections[key]}</span></label>${homeWidths(key,prefs)}<span class="home-moves">${homeMoveButtons(key,prefs.order)}</span></li>`).join('');
  const covers=Object.entries(homeGallery).map(([k,v])=>option(k,v,prefs.cover)).join('');
  return `<div class="home-editor"><p>布局保存在当前设备的当前账号。相邻的半行栏目可并排显示。</p><ul class="home-settings-list">${rows}</ul><div class="home-options"><div><span>项目卡片</span><span class="home-segments" role="group" aria-label="项目卡片数量">${[3,6,9].map(n=>`<button type="button" data-action="home-tiles" data-id="${n}" aria-pressed="${n===prefs.tiles}">${n} 张</button>`).join('')}</span></div><label>首页封面<select data-home-cover>${covers}</select></label><label>问候下面的一句话<input type="checkbox" data-home-say ${prefs.say?'checked':''}></label></div></div>`;
}
function showHomeEditor(){
  openDialog('编辑首页',homeSettingsBody(homeLayout()),{wide:true,footer:btn('恢复默认','home-reset')+btn('在页面上拖动','home-inline')+btn('完成','close',{primary:true})});
}
function overview(){
  const prefs=homeLayout(),groups=homeInboxGroups(),count=groups.reduce((n,[,rows])=>n+rows.length,0),editing=homeView.editing;
  const late=groups.reduce((n,[,rows])=>n+rows.filter(([kind,t])=>(kind==='task'||kind==='personal')&&isLate(t)).length,0);
  const enabled=prefs.order.filter(k=>!prefs.hidden.includes(k));
  const blocks=enabled.map(key=>{
    const content=homeSection(key,prefs,groups,count),legacy=legacyHomeKeys.includes(key);
    if(!content&&!editing)return null;
    const bar=editing?`<div class="home-block-bar">${homeGrip(key)}<strong>${homeSections[key]}</strong>${homeWidths(key,prefs)}<span class="home-moves">${homeMoveButtons(key,enabled)}</span>${homeControl('hide',key,'隐藏'+homeSections[key],'close')}</div>`:'';
    return {key,html:`<div class="home-block${editing?' editable':''}" data-home-key="${key}">${bar}<div class="${legacy?'home-legacy op-grid':'home-content'}"${editing?' inert':''}>${content||`<p class="home-no-block">暂无${homeSections[key]}</p>`}</div></div>`};
  }).filter(Boolean);
  let body='';
  for(let i=0;i<blocks.length;i++){
    const a=blocks[i],b=blocks[i+1];
    if(b&&prefs.width[a.key]==='half'&&prefs.width[b.key]==='half'){
      const split=a.key==='work'&&b.key==='waiting'?' work-first':a.key==='waiting'&&b.key==='work'?' work-last':'';
      body+=`<div class="home-pair${split}">${a.html}${b.html}</div>`;i++;
    }else body+=a.html;
  }
  const add=editing&&prefs.hidden.length?`<section class="home-add"><h2>可添加</h2>${prefs.order.filter(k=>prefs.hidden.includes(k)).map(k=>btn(homeSections[k],'home-add',{id:k,icon:'plus',compact:true})).join('')}</section>`:'';
  const manage=editing?`<div class="home-inline-bar"><strong>编辑首页</strong>${btn('更多选项','home-settings')}${btn('恢复默认','home-reset')}${btn('完成编辑','home-done',{primary:true})}</div>`:'';
  const entry=editing?'':`<div class="home-edit-foot">${btn('编辑首页','home-settings',{icon:'settings',compact:true})}</div>`;
  return `<div id="ops-board" class="home-v56">${homeBanner(prefs,count,late)}${manage}<div class="home-flow">${body||'<p class="home-no-block">暂无显示的栏目</p>'}</div>${add}${entry}</div>`;
}
function homeRepaint(focusSelector){
  if(navPage()==='overview')render();
  const editor=dialog.open&&dialog.querySelector('.home-editor');
  if(editor){const scroller=editor.parentElement,top=scroller.scrollTop,pos=dialog.scrollTop;editor.outerHTML=homeSettingsBody(homeLayout());scroller.scrollTop=top;dialog.scrollTop=pos;}
  if(focusSelector)(editor?dialog:root).querySelector(focusSelector)?.focus({preventScroll:true});
}
function moveHome(prefs,key,target){
  const from=prefs.order.indexOf(key),to=prefs.order.indexOf(target);
  if(from<0||to<0||from===to)return;
  prefs.order.splice(from,1);prefs.order.splice(to,0,key);
}
function homeAction(button){
  const {action,id}=button.dataset;
  if(action==='home-settings')return showHomeEditor();
  if(action==='home-inline'){closeDialog();homeView.editing=true;return go('overview');}
  if(action==='home-done'){homeView.editing=false;render();return root.querySelector('.home-edit-entry')?.focus({preventScroll:true});}
  if(action==='home-tasks'){Object.assign(filters.tasks,{scope:'all',q:'',project:'',status:'',who:'',due:''});return go('tasks');}
  if(action==='home-wait'){homeView.waiting=id;return homeRepaint(`[data-action="home-wait"][data-id="${id}"]`);}
  if(action==='home-weeks'){homeView.weeks=Number(id)?homeView.weeks+Number(id):0;return homeRepaint(`[data-action="home-weeks"][data-id="${id}"]`);}
  if(action==='home-risk')return deskAnalyticsProjectDialog(deskWorkflowAnalysis(),id);
  if(action==='home-person'){
    const person=deskWorkflowAnalysis().people.find(row=>row.id===Number(id));
    return person?deskAnalyticsPersonDialog(person):showToast('人员数据已更新，请刷新页面。',true);
  }
  if(action==='home-date'){
    const entries=homeDeadlines().get(id)||[];
    return openDialog(`${id} · 截止事项`,entries.length?`<ul class="home-records">${entries.map(([kind,t])=>kind==='project'?`<li>${actionText(t.name,'project',t.id)}<small>项目截止</small></li>`:homeRecord(kind,t)).join('')}</ul>`:empty('当天没有截止事项'));
  }
  let prefs=homeLayout();
  if(action==='home-reset')prefs=defaultHome();
  else if(action==='home-tiles')prefs.tiles=Number(id);
  else if(Object.hasOwn(homeSections,id)){
    if(action==='home-up'||action==='home-down'){
      const order=dialog.open?prefs.order:prefs.order.filter(k=>!prefs.hidden.includes(k));
      moveHome(prefs,id,order[order.indexOf(id)+(action==='home-up'?-1:1)]);
    }else if(action==='home-full'||action==='home-half')prefs.width[id]=action.slice(5);
    else if(action==='home-hide')prefs.hidden=[...new Set([...prefs.hidden,id])];
    else if(action==='home-add')prefs.hidden=prefs.hidden.filter(k=>k!==id);
  }
  saveHome(prefs);homeRepaint(`[data-action="${action}"]${id?`[data-id="${id}"]`:''}`);
}
document.addEventListener('change',event=>{
  const field=event.target;if(!field.closest('.home-editor'))return;
  const prefs=homeLayout(),key=field.dataset.homeVisible;
  if(key){prefs.hidden=prefs.hidden.filter(k=>k!==key);if(!field.checked)prefs.hidden.push(key);}
  else if(field.matches('[data-home-say]'))prefs.say=field.checked;
  else if(field.matches('[data-home-cover]'))prefs.cover=field.value;
  else return;
  saveHome(prefs);homeRepaint(key?`[data-home-visible="${key}"]`:field.matches('select')?'[data-home-cover]':'[data-home-say]');
});
document.addEventListener('pointerdown',event=>{
  const grip=event.target.closest('[data-home-grip]');if(!grip||event.button!==0)return;
  const scope=grip.closest('.home-settings-list,.home-flow'),key=grip.dataset.homeGrip;
  let target=null;
  const mark=e=>{
    target?.classList.remove('home-drop');target=document.elementFromPoint(e.clientX,e.clientY)?.closest('[data-home-key]');
    if(!scope.contains(target)||target?.dataset.homeKey===key)target=null;
    target?.classList.add('home-drop');
  };
  grip.setPointerCapture(event.pointerId);grip.onpointermove=mark;
  const finish=e=>{
    grip.onpointermove=grip.onpointerup=grip.onpointercancel=grip.onlostpointercapture=null;
    if(e.type==='pointerup')mark(e);target?.classList.remove('home-drop');
    if(e.type==='pointerup'&&target){const prefs=homeLayout();moveHome(prefs,key,target.dataset.homeKey);saveHome(prefs);homeRepaint();}
  };
  grip.onpointerup=grip.onpointercancel=grip.onlostpointercapture=finish;
});
