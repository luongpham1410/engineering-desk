'use strict';
/* 项目页、任务清单、任务名下的图纸（2026-11-27，第六版）。
   项目页：打开一个项目就进入它自己的页面，三个页签——任务（表格、看板、甘特图、日历）、图纸（环节、表格、处理人）、分工。
   任务清单：任务页的默认视图，一行一个勾选框，可按截止日期、项目、派发人分组（版式参照 Google Tasks 和 Notion 的列表视图）。
   任务名下的图纸：上传图纸时可以关联到一个任务，任务卡片和任务详情随审签进度显示「到了哪个环节、在谁手里」。 */

/* ---------- 项目页 ---------- */
function projectCtx(){
  const {page,rest} = navRoute();
  return page==='projects' && rest[0]==='project' && /^\d+$/.test(rest[1] || '') ? rest[1] : null;
}
function daysLeft(due){return dayGap(dayOf(todayDate()),dayOf(due));}
// 截止日期的写法在项目卡片和项目页里一致：逾期写天数，两周内写剩余天数，更远的只写日期。
function dueFact(due,closed=false){
  if(!due) return '<span class="due">未设截止</span>';
  const left = daysLeft(due), day = esc(String(due).slice(0,10));
  if(closed) return `<span class="due">${day}</span>`;
  if(left < 0) return `<span class="due late">逾期 ${-left} 天</span>`;
  return `<span class="due">${day}</span>${left <= 14 ? `<span class="due soon">${left ? `剩 ${left} 天` : '今天'}</span>` : ''}`;
}
function projectFacts(p){
  const st = p.stats || {}, counts = sheetCounts(p), total = SHEET_ORDER.reduce((sum,key)=>sum+counts[key],0);
  const flight = counts.checking+counts.reviewing+counts.approving+counts.awaiting_stamp;
  const days = st.waiting_since ? Math.max(0,dayGap(dayOf(st.waiting_since),dayOf(todayDate()))) : 0;
  const bar = total ? `<span class="dv-bar" aria-hidden="true">${SHEET_ORDER.filter(key=>counts[key]).map(key=>`<i class="f-${key}" style="flex:${counts[key]}"></i>`).join('')}</span>` : '<span class="dv-bar" aria-hidden="true"></span>';
  const taskBar = `<span class="dv-bar" aria-hidden="true">${st.tasks_done ? `<i class="f-stamped" style="flex:${st.tasks_done}"></i>` : ''}${st.tasks > st.tasks_done ? `<i class="f-rest" style="flex:${st.tasks-st.tasks_done}"></i>` : ''}</span>`;
  const fact = (label,value,extra='') => `<div class="pp-fact"><dt>${label}</dt><dd><b>${value}</b>${extra}</dd></div>`;
  return `<dl class="pp-facts">
    ${fact('任务',`${st.tasks_done || 0}/${st.tasks || 0}`,`${taskBar}${st.tasks_late ? `<span class="wait stall">逾期 ${st.tasks_late}</span>` : ''}`)}
    ${fact('图纸已盖章',`${counts.stamped}/${total}`,bar)}
    ${fact('在审',`${flight}`,flight && days ? `<span class="pp-stuck"><span>${FLOW_LABEL[st.waiting_status] || ''}</span><span class="wait${days >= STALL_DAYS ? ' stall' : ''}">等待 ${days} 天</span></span>` : '')}
    <div class="pp-fact"><dt>项目截止日期</dt><dd class="pp-due">${dueFact(p.due_at,p.status==='closed')}</dd></div>
  </dl>`;
}
function projectMenu(p){
  const all = state.drawings.filter(d => d.project_id===p.id && d.version > 0);
  const ready = state.drawings.filter(d => d.project_id===p.id && d.status==='awaiting_stamp' && d.can_stamp);
  const converting = ready.filter(d => d.pdf_state==='pending' || d.pdf_state==='running').length;
  const active = p.status!=='closed';
  const item = (label,action,symbol,attrs='') => `<button type="button" class="menu-item" role="menuitem" data-action="${action}" data-id="${p.id}"${attrs}>${icon(symbol)}<span>${label}</span></button>`;
  const items = [
    active && canDraw() ? item('新建单张图纸','new-drawing','file',` data-project="${p.id}"`) : '',
    all.length ? item(`连续翻图（${all.length} 张）`,'viewer-project','layers') : '',
    ready.length ? item(converting ? `整项目盖章（${ready.length} 张）· 转换中` : `整项目盖章（${ready.length} 张）`,'project-stamp','stamp',converting ? ' disabled' : '') : '',
    item('派发记录','local-flow','task'),
    canProject() ? item('编辑项目','edit-project','edit') : '',
    canProject() ? item('删除项目','delete-project','close',' data-tone="danger"') : ''
  ].filter(Boolean);
  const primary = `${active && canRootTask() ? `<button type="button" class="button primary" data-action="new-task" data-project="${p.id}">${icon('plus')}派发任务</button>` : ''}${active && canDraw() ? `<button type="button" class="button" data-action="drawing-batch" data-project="${p.id}">${icon('upload')}上传图纸包</button>` : ''}`;
  return `${primary}<details class="menu"><summary class="button icon" aria-label="更多操作" title="更多操作">${icon('more')}</summary><div class="menu-list" role="menu">${items.join('')}</div></details>`;
}
function projectPage(){
  const pid = projectCtx(), p = fromId(state.projects,pid);
  if(!p) return `${pageHead('项目')}${empty('项目不可见','','<a class="button" href="#projects">返回项目</a>')}`;
  if(viewState.pid!==pid){
    // 换了一个项目：页签、筛选条件和甘特图的位置都从头开始。
    Object.assign(viewState,{pid,ptab:'tasks',ganttLeft:null});
    Object.assign(filters.ptasks,{q:'',status:''});
    Object.assign(filters.pdrawings,{q:'',status:''});
  }
  const tasks = state.tasks.filter(t=>t.project_id===p.id);
  const units = flowUnits().filter(e=>e.project_id===p.id);
  const people = allocationRows(p);
  const tab = ['tasks','drawings','people'].includes(viewState.ptab) ? viewState.ptab : 'tasks';
  const tabs = [['tasks','任务',tasks.length],['drawings','图纸',units.length],['people','分工',people.length]];
  const tabsHtml = `<div class="pp-tabs" role="tablist" aria-label="项目内容">${tabs.map(([id,label,count])=>`<button type="button" role="tab" data-action="view-ptab" data-id="${id}" aria-selected="${tab===id}"><span>${label}</span><b>${count}</b></button>`).join('')}</div>`;
  let body;
  if(tab==='people') body = `<section class="work" aria-label="分工">${allocationView(people)}</section>`;
  else {
    const page = tab==='tasks' ? 'ptasks' : 'pdrawings';
    const tools = tab==='tasks' ? searchBar(page,'搜索任务名称、项目、负责人',taskStatus,false) : searchBar(page,'搜索图纸包名称、图号、名称、项目',drawingStatus,false);
    body = `<section class="work" aria-label="${tab==='tasks' ? '任务' : '图纸'}">${viewTabs(page)}<div class="view-tools">${tools}</div>${tab==='drawings' ? conversionBanner() : ''}<div id="results-${page}" class="view-body view-${viewOf(page)}">${results(page).html}</div></section>${countInit(page)}`;
  }
  return `<div class="pp"><nav class="crumb" aria-label="位置"><a href="#projects">项目</a><span aria-hidden="true">/</span><span class="mono">${esc(p.code)}</span></nav>
    <header class="page-head pp-head"><div><h1>${esc(p.name)}</h1>${tag(projectStatus,p.status)}</div><div class="page-actions">${projectMenu(p)}</div></header>
    ${p.description ? `<p class="pp-desc">${esc(p.description)}</p>` : ''}${projectFacts(p)}${tabsHtml}${body}</div>`;
}
/* 项目列表：一行一个项目。成员用头像，任务和图纸各是一个数加一条进度，「在审」写等得最久的环节和天数。 */
function projectListTable(items){
  return table(['项目',['成员','pl-h'],['任务','pl-h'],['图纸','pl-h'],['在审','pl-h'],'状态','项目截止日期',['','action-col']],items.map(p=>{
    const st = p.stats || {}, counts = sheetCounts(p), total = SHEET_ORDER.reduce((sum,key)=>sum+counts[key],0);
    const people = [...new Set((p.assignments || []).map(a=>a.assignee_id))].map(member).filter(Boolean);
    const faces = people.length ? `<span class="pc-faces">${people.slice(0,4).map(m=>`<span class="pc-face" title="${esc(m.name)}">${avatar(m)}</span>`).join('')}${people.length > 4 ? `<span class="pc-more">+${people.length-4}</span>` : ''}</span>` : '<span class="muted">尚未派发</span>';
    const taskBar = `<span class="dv-bar" aria-hidden="true">${st.tasks_done ? `<i class="f-stamped" style="flex:${st.tasks_done}"></i>` : ''}${st.tasks > st.tasks_done ? `<i class="f-rest" style="flex:${st.tasks-st.tasks_done}"></i>` : ''}</span>`;
    const sheetBar = `<span class="dv-bar" aria-hidden="true">${SHEET_ORDER.filter(key=>counts[key]).map(key=>`<i class="f-${key}" style="flex:${counts[key]}"></i>`).join('')}</span>`;
    const days = st.waiting_since ? Math.max(0,dayGap(dayOf(st.waiting_since),dayOf(todayDate()))) : 0;
    const flight = counts.checking+counts.reviewing+counts.approving+counts.awaiting_stamp;
    const stuck = flight ? `<span class="pl-stuck"><span>${FLOW_LABEL[st.waiting_status] || ''}</span><span class="wait${days >= STALL_DAYS ? ' stall' : ''}">${days ? `等待 ${days} 天` : '今天'}</span></span>` : '<span class="muted">—</span>';
    const meter = (done,all,bar,extra='') => `<span class="pl-meter"><span class="pl-num"><b>${done}</b>/${all}${extra}</span>${bar}</span>`;
    return `<tr class="row-link" data-action="project" data-id="${p.id}"><td class="wrap">${actionText(p.name,'project',p.id)}<span class="subline mono">${esc(p.code)}</span></td><td>${faces}</td><td>${meter(st.tasks_done || 0,st.tasks || 0,taskBar,st.tasks_late ? `<span class="wait stall">逾期 ${st.tasks_late}</span>` : '')}</td><td>${meter(counts.stamped,total,sheetBar)}</td><td>${stuck}</td><td>${tag(projectStatus,p.status)}</td><td class="nowrap">${p.status==='closed' ? (p.due_at ? time(p.due_at) : '—') : dueFact(p.due_at)}</td><td class="action-col">${actionText('派发记录','local-flow',p.id)}</td></tr>`;
  }),'项目列表');
}
function projectTaskTable(items){
  const adding = canAddTask('ptasks');
  if(!items.length) return empty('暂无任务','',adding ? `<button type="button" class="button primary" data-action="new-task"${addAttrs('ptasks')}>${icon('plus')}派发任务</button>` : '');
  return `${taskTable(items,true)}${adding ? `<button type="button" class="tb-add" data-action="new-task"${addAttrs('ptasks')}>${icon('plus')}<span>派发任务</span></button>` : ''}`;
}
function projectDrawingTable(items){
  if(!items.length) return empty('暂无图纸');
  const packs = items.filter(e=>e.pack), sheets = items.filter(e=>!e.pack);
  return `${packs.length ? packageTable(packs) : ''}${sheets.length ? `${packs.length ? `<p class="list-caption">单张图纸 · ${sheets.length}</p>` : ''}${drawingTable(sheets,true)}` : ''}`;
}

/* ---------- 分工：每个人名下的任务数、逾期数和手里的在审图纸 ---------- */
function allocationRows(p){
  const people = new Map();
  const row = id => {
    if(!people.has(id)) people.set(id,{id,pending:0,progress:0,done:0,late:0,held:0,longest:0});
    return people.get(id);
  };
  for(const t of state.tasks) if(t.project_id===p.id){
    const r = row(t.assignee_id);
    r[t.status] += 1;
    if(isLate(t)) r.late += 1;
  }
  for(const e of flowUnits()) if(e.project_id===p.id && inFlight(e)) for(const id of holdersOf(e)) if(id != null){
    const r = row(id);
    r.held += 1;
    r.longest = Math.max(r.longest,waitDays(e));
  }
  return [...people.values()].sort((a,b)=>b.late-a.late || (b.pending+b.progress)-(a.pending+a.progress) || b.held-a.held || memberName(a.id).localeCompare(memberName(b.id),'zh-CN'));
}
function allocationView(rows){
  if(!rows.length) return empty('暂无分工');
  const num = (n,tone='') => n ? `<span class="al-num ${tone}">${n}</span>` : '<span class="al-num zero">0</span>';
  const bar = r => {
    const total = r.pending+r.progress+r.done;
    return total ? `<span class="al-bar" title="待开始 ${r.pending} · 进行中 ${r.progress} · 已完成 ${r.done}">${[['plan',r.pending],['run',r.progress],['done',r.done]].filter(([,n])=>n).map(([tone,n])=>`<i class="${tone}" style="flex:${n}"></i>`).join('')}</span>` : '<span class="al-bar"></span>';
  };
  return table(['成员','任务','待开始','进行中','已完成','逾期','在手图纸','最久等待'],rows.map(r=>{
    const m = member(r.id), total = r.pending+r.progress+r.done;
    return `<tr><td>${total ? `<button type="button" class="al-person" data-action="view-member-tasks" data-id="${esc(memberName(r.id))}">` : '<span class="al-person">'}${who(r.id)}${m ? `<small>${esc(roles[m.role]?.[0] || '')}${m.team ? ` · ${esc(m.team)}` : ''}</small>` : ''}${total ? '</button>' : '</span>'}</td><td class="al-cell"><span class="al-total">${total}</span>${bar(r)}</td><td>${num(r.pending)}</td><td>${num(r.progress)}</td><td>${num(r.done)}</td><td>${num(r.late,'late')}</td><td>${num(r.held)}</td><td>${r.longest ? `<span class="wait${r.longest >= STALL_DAYS ? ' stall' : ''}">${r.longest} 天</span>` : '<span class="al-num zero">—</span>'}</td></tr>`;
  }),'分工');
}

/* ---------- 任务清单 ---------- */
const CHECK_GROUPS = [['due','截止日期'],['project','项目'],['assigner','派发人']];
function checkGroup(t,mode){
  if(mode==='project') return t.personal ? ['~','个人任务'] : [`${projectName(t.project_id)}#${t.project_id}`,projectName(t.project_id)];
  if(mode==='assigner') return t.personal ? ['~','个人任务'] : [`${memberName(t.created_by)}#${t.created_by}`,memberName(t.created_by)];
  if(!t.due_at) return ['4','未设截止'];
  const left = daysLeft(t.due_at);
  return left < 0 ? ['0','已逾期'] : left===0 ? ['1','今天'] : left <= 7 ? ['2','7 天内'] : ['3','以后'];
}
function checkRow(t,mode){
  const done = t.status==='done', id = t.personal ? `p${t.id}` : t.id, can = t.personal || t.can_update, uid = state.user.id;
  const meta = [];
  if(t.personal){if(mode==='due') meta.push(chip('个人任务'));}
  else {
    if(mode!=='project') meta.push(chip(projectName(t.project_id)));
    // 人名一栏：别人负责的任务写负责人；自己负责的写派发人（已按派发人分组时不重复）。
    if(t.assignee_id!==uid) meta.push(`<span class="ck-who" title="负责人">${who(t.assignee_id)}</span>`);
    else if(mode!=='assigner' && t.created_by!==uid) meta.push(`<span class="ck-who" title="派发人">${who(t.created_by)}</span>`);
    if(t.parent_id != null) meta.push(chip('子任务'));
    if(!done){meta.push(stepButton(t,['receive','start']) || receiptChip(t));meta.push(taskProgressLine(t));}
  }
  return `<li class="ck-row${done ? ' is-done' : ''}"><button type="button" class="ck-box" data-action="view-check" data-id="${id}" data-done="${done ? 1 : 0}" aria-pressed="${done}" aria-label="${done ? '标为未完成' : '标为已完成'}" title="${can ? (done ? '标为未完成' : '标为已完成') : '仅负责人可以更新'}"${can ? '' : ' disabled'}>${icon('check')}</button><div class="ck-main"><button type="button" class="ck-title" data-action="${t.personal ? 'personal' : 'task'}" data-id="${t.id}">${esc(t.title)}</button><span class="ck-meta">${meta.filter(Boolean).join('')}</span></div><span class="ck-due">${done ? '' : dueLabel(t)}</span></li>`;
}
function checklistView(items,page){
  const mode = CHECK_GROUPS.some(([id])=>id===viewState.group) ? viewState.group : 'due';
  const open = items.filter(t=>t.status!=='done'), done = items.filter(t=>t.status==='done');
  const groups = new Map();
  for(const t of open){
    const [key,label] = checkGroup(t,mode);
    if(!groups.has(key)) groups.set(key,{label,list:[]});
    groups.get(key).list.push(t);
  }
  const sorted = [...groups].sort(([a],[b])=>a.localeCompare(b,'zh-CN'));
  const sections = sorted.map(([key,{label,list}])=>`<section class="ck-group${mode==='due' && key==='0' ? ' is-late' : ''}"><h3><span>${esc(label)}</span><b>${list.length}</b></h3><ul>${list.sort(byDue).map(t=>checkRow(t,mode)).join('')}</ul></section>`).join('');
  const seg = `<div class="seg" role="group" aria-label="分组">${CHECK_GROUPS.map(([id,label])=>`<button type="button" data-action="view-group" data-id="${id}" aria-pressed="${mode===id}">${label}</button>`).join('')}</div>`;
  // 个人任务可以在清单顶部直接加：写名称，回车。
  const quick = Array.isArray(state.personal_tasks) ? `<form class="ck-add" data-quick="personal"><span aria-hidden="true">${icon('plus')}</span><input name="title" maxlength="120" required aria-label="新建个人任务" placeholder="新建个人任务" autocomplete="off"><input name="due_at" type="date" aria-label="截止日期"><button type="submit" class="button compact">添加</button></form>` : '';
  const finished = done.length ? `<details class="ck-done"${viewState.doneOpen ? ' open' : ''}><summary><span>已完成</span><b>${done.length}</b></summary><ul>${done.map(t=>checkRow(t,mode)).join('')}</ul></details>` : '';
  return `<div class="ck"><div class="ck-tools">${seg}${quick}</div>${sections || (done.length ? '' : `<p class="home-empty">暂无任务</p>`)}${finished}</div>`;
}
document.addEventListener('toggle',event=>{if(event.target.matches?.('.ck-done')) viewState.doneOpen = event.target.open;},true);
document.addEventListener('submit',async event=>{
  const form = event.target.closest?.('form[data-quick="personal"]');
  if(!form) return;
  event.preventDefault();
  const title = form.elements.title.value.trim();
  if(!title || form.dataset.busy) return;
  form.dataset.busy = '1';
  try{
    await api('personal-tasks',{method:'POST',body:{title,description:'',due_at:form.elements.due_at.value}});
    state = await api('state');
    todoBaseline = todoMap(state);
    render();
    showToast('个人任务已添加');
    document.querySelector('.ck-add input[name=title]')?.focus();
  }catch(error){delete form.dataset.busy;showToast(error.message,true);}
});

/* ---------- 任务进度：一个任务走四步——派发、签收、进行中、完成。
   界面上不让人去选「新状态」，而是直接给出下一步能做的那一个动作；进度用数得出来的事实表示（图纸盖章数、子任务完成数）。 ---------- */
function taskKids(t){return state.tasks.filter(item=>item.parent_id===t.id && item.project_id===t.project_id);}
// 下一步该做什么。负责人先签收，再开始，再完成；管理员可以替负责人开始和完成，但不能替他签收。
function nextStep(t){
  if(t.status==='done') return null;
  if(t.assignee_id===state.user.id && !t.received_at) return ['receive','签收','签收任务'];
  if(!t.can_update) return null;
  return t.status==='pending' ? ['start','开始','开始任务'] : ['finish','完成','完成任务'];
}
function stepButton(t,only){
  const step = nextStep(t);
  if(!step || only && !only.includes(step[0])) return '';
  return `<button type="button" class="mini-act" data-action="view-task-step" data-id="${t.id}" data-step="${step[0]}">${step[1]}</button>`;
}
// 卡片和清单上的一行进度：有图纸就写图纸到了哪一步，另外写子任务完成数。
function taskProgressLine(t){
  const kids = taskKids(t);
  const sub = kids.length ? `<span class="kb-doc">${icon('task')}<span>子任务 ${kids.filter(k=>k.status==='done').length}/${kids.length}</span></span>` : '';
  return `${taskDocLine(t)}${sub}`;
}
async function taskStep(id,step,button){
  const t = fromId(state.tasks,String(id));
  if(!t) return;
  if(button) button.disabled = true;
  const path = `tasks/${encodeURIComponent(t.id)}`;
  try{
    // 负责人直接点「开始」也算签收：先记签收，再改状态。
    if(step==='receive' || step==='start' && !t.received_at && t.assignee_id===state.user.id) await api(`${path}/receive`,{method:'POST',body:{}});
    if(step==='start' || step==='reopen') await api(path,{method:'PATCH',body:{status:'progress',progress:0}});
    if(step==='finish') await api(path,{method:'PATCH',body:{status:'done'}});
    if(step==='back') await api(path,{method:'PATCH',body:{status:'pending'}});
    state = await api('state');
    todoBaseline = todoMap(state);
    const open = dialog.open && dialog.querySelector('.tk-head')?.dataset.id===String(t.id);
    render();
    if(open) showTask(existing(state.tasks,String(t.id)));
    showToast({receive:'已签收',start:'任务已开始',finish:'任务已完成',reopen:'任务已重新打开',back:'任务已改回待开始'}[step]);
  }catch(error){
    if(button?.isConnected) button.disabled = false;
    showToast(error.message,true);
  }
}
function taskHeader(t,kids){
  const docs = taskDocs(t), sealed = docs.filter(e=>e.status==='stamped').length, open = kids.filter(k=>k.status!=='done').length;
  const done = t.status==='done', started = t.status!=='pending';
  const facts = [docs.length ? `图纸 ${sealed}/${docs.length}` : '', kids.length ? `子任务 ${kids.length-open}/${kids.length}` : ''].filter(Boolean).map(text=>`<span>${text}</span>`).join('');
  const steps = [
    ['派发',true,`<span>${time(t.created_at)}</span><span>${esc(memberName(t.created_by))}</span>`],
    ['签收',Boolean(t.received_at),t.received_at ? `<span>${time(t.received_at)}</span>` : `<span>${done ? '—' : '尚未签收'}</span>`],
    ['进行中',done,started ? (facts || (done ? '' : '<span>—</span>')) : ''],
    ['完成',done,done ? `<span>${time(t.updated_at)}</span>` : (t.due_at ? `<span class="${isLate(t) ? 'late' : ''}">截止 ${esc(String(t.due_at).slice(0,10))}</span>` : '')]
  ];
  // 当前所在的步骤：没签收时是「签收」，已经开始时是「进行中」；两者可以同时成立（没签收也可能已经开始）。
  const current = i => !done && (i===1 && !t.received_at || i===2 && t.status==='progress');
  const track = `<ol class="tk-steps" aria-label="任务进度">${steps.map(([label,ok,sub],i)=>`<li class="${ok ? 'is-done' : current(i) ? 'is-now' : ''}"><i aria-hidden="true">${ok ? icon('check') : ''}</i><b>${label}</b><small>${sub}</small></li>`).join('')}</ol>`;
  const step = nextStep(t);
  const blocked = step?.[0]==='finish' && open;
  const primary = step ? `<button type="button" class="button primary" data-action="view-task-step" data-id="${t.id}" data-step="${step[0]}"${blocked ? ' disabled' : ''}>${icon(step[0]==='finish' ? 'check' : step[0]==='start' ? 'arrow' : 'edit')}${step[2]}</button>` : '';
  const hint = blocked ? `<span class="tk-hint">还有 ${open} 个子任务未完成</span>` : step?.[0]==='finish' && docs.length && sealed===docs.length ? `<span class="tk-hint ok">图纸已全部盖章</span>` : '';
  const more = `${t.can_delegate && !done ? btn('派发子任务','new-task',{id:t.id,project:t.project_id,icon:'plus'}) : ''}${t.can_update && t.status==='progress' ? `<button type="button" class="text-button" data-action="view-task-step" data-id="${t.id}" data-step="back">改回待开始</button>` : ''}${t.can_update && done ? `<button type="button" class="button" data-action="view-task-step" data-id="${t.id}" data-step="reopen">${icon('refresh')}重新打开</button>` : ''}`;
  return `<div class="tk-head" data-id="${t.id}">${track}${primary || more || hint ? `<div class="detail-actions">${primary}${hint}${more}</div>` : ''}</div>`;
}

/* ---------- 任务名下的图纸：随审签进度更新 ---------- */
function taskDocs(t){
  return [...packages().filter(s=>s.task_id===t.id).map(s=>({...s,pack:true,title:s.name})),...state.drawings.filter(d=>!d.set_id && d.task_id===t.id)];
}
// 审签的几步各一格：已过的填实，当前的描边。有批准人才有批准这一步。
function stepDots(e){
  const steps = ['checking','reviewing',...(e.approver_id ? ['approving'] : []),'awaiting_stamp'];
  const at = e.status==='stamped' ? steps.length : steps.indexOf(e.status);
  return `<span class="steps" title="${steps.map(s=>FLOW_LABEL[s]).join(' · ')}" aria-hidden="true">${steps.map((s,i)=>`<i class="${i < at ? 'done' : i===at ? 'now' : ''}"></i>`).join('')}</span>`;
}
function docState(e){
  if(e.status==='stamped') return '<span>已盖章</span>';
  if(e.status==='draft') return '<span>未提交</span>';
  const names = holdersOf(e).filter(id=>id != null).map(memberName).join('、');
  const signed = e.stage_signers?.length > 1 ? `<span class="doc-with">已签 ${(e.stage_signed || []).length}/${e.stage_signers.length}</span>` : '';
  return `<span>${e.status==='returned' ? '已退回' : FLOW_LABEL[e.status]}</span>${names ? `<span class="doc-with">待 ${esc(names)}</span>` : ''}${signed}`;
}
function taskDocLine(t){
  const docs = taskDocs(t);
  if(!docs.length) return '';
  const open = docs.filter(e=>e.status!=='stamped').sort(byWait);
  if(!open.length) return `<span class="kb-doc is-done">${icon('check')}<span>图纸已盖章 ${docs.length}/${docs.length}</span></span>`;
  const e = open.find(inFlight) || open[0];
  return `<span class="kb-doc${isStalled(e) ? ' is-stalled' : ''}">${icon('file')}${docState(e)}${docs.length > 1 ? `<b>${docs.length-open.length}/${docs.length}</b>` : ''}</span>`;
}
function taskDocsSection(t){
  const docs = taskDocs(t).sort(byWait), p = project(t.project_id), uid = state.user.id;
  const can = canDraw() && p?.status!=='closed' && t.status!=='done' && (isAdmin() || [t.assignee_id,t.created_by].includes(uid));
  if(!docs.length && !can) return '';
  const row = e => `<li><button type="button" class="doc-row" data-action="${e.pack ? 'package' : 'drawing'}" data-id="${e.id}"><span class="type ${e.pack ? 'pack' : 'sheet'}">${icon(e.pack ? 'folder' : 'file')}</span><span class="doc-title">${esc(e.title)}</span><span class="mono doc-key">${e.pack ? `${e.count} 张` : esc(e.code)}</span>${stepDots(e)}<span class="doc-state">${docState(e)}</span>${['stamped','draft'].includes(e.status) ? '<span></span>' : waitChip(e)}</button></li>`;
  const add = can ? `<div class="doc-add"><button type="button" class="button compact" data-action="drawing-batch" data-project="${t.project_id}" data-task="${t.id}">${icon('upload')}上传图纸包</button><button type="button" class="button compact" data-action="new-drawing" data-project="${t.project_id}" data-task="${t.id}">${icon('file')}新建单张图纸</button></div>` : '';
  return detail(`图纸（${docs.length}）`,`${docs.length ? `<ul class="doc-list">${docs.map(row).join('')}</ul>` : ''}${add}`);
}
/* 上传图纸包、新建单张图纸的表单里的「关联任务」：只列所选项目里自己负责或派发、还没完成的任务。 */
let linkedTask = '';
function setTaskLink(id){linkedTask = id ? String(id) : '';}
function taskLinkField(){return selectField('task_id','关联任务',option('','不关联'));}
function bindTaskLink(){
  const form = dialog.querySelector('form'), select = form?.elements.task_id, proj = form?.elements.project_id;
  if(!select || !proj) return;
  const uid = state.user.id;
  const fill = () => {
    const list = proj.value ? state.tasks.filter(t=>String(t.project_id)===String(proj.value) && (String(t.id)===linkedTask || t.status!=='done' && (isAdmin() || t.assignee_id===uid || t.created_by===uid))).sort(byDue) : [];
    select.replaceChildren(new Option('不关联',''),...list.map(t=>new Option(`${t.title} · ${memberName(t.assignee_id)}`,t.id,false,String(t.id)===linkedTask)));
    select.closest('.field').hidden = !list.length;
  };
  proj.addEventListener('change',fill);
  fill();
}

/* ---------- 任务面板里的上一个、下一个：顺序就是打开它的那个列表的顺序 ---------- */
function taskOrder(){
  if(projectCtx()) return shownTasks('ptasks').map(t=>t.id);
  if(navPage()==='tasks') return shownTasks('tasks').map(t=>t.id);
  if(navPage()==='overview') return actionItems().tasks.filter(e=>e.type==='task').map(e=>e.id);
  return [];
}
function taskNav(t){
  markOpen('task',t.id);
  const ids = taskOrder(), i = ids.indexOf(t.id), close = dialog.querySelector('.dialog-head [data-action="close"]');
  if(i < 0 || ids.length < 2 || !close) return;
  const step = (id,label,dir) => `<button type="button" class="button icon tk-nav ${dir}" data-action="task" data-id="${id ?? ''}" aria-label="${label}" title="${label}"${id == null ? ' disabled' : ''}>${icon('chevron')}</button>`;
  close.insertAdjacentHTML('beforebegin',`<span class="tk-navs"><span class="tk-pos">${i+1} / ${ids.length}</span>${step(ids[i-1],'上一个任务（K）','up')}${step(ids[i+1],'下一个任务（J）','down')}</span>`);
}

/* ---------- 侧栏顶部的搜索：项目、任务、图纸、成员一起找，选中就打开 ---------- */
function findResults(q){
  const pick = (items,test,map) => items.filter(test).slice(0,5).map(map);
  const groups = [
    ['项目',pick(state.projects,p=>matches(q,p.code,p.name),p=>({action:'project',id:p.id,symbol:'folder',title:p.name,sub:p.code}))],
    ['任务',pick(state.tasks,t=>matches(q,t.title,memberName(t.assignee_id)),t=>({action:'task',id:t.id,symbol:'task',title:t.title,sub:projectName(t.project_id)}))],
    ['图纸',[...pick(packages(),s=>matches(q,s.name),s=>({action:'package',id:s.id,symbol:'folder',title:s.name,sub:projectName(s.project_id)})),
      ...pick(state.drawings.filter(d=>!d.set_id),d=>matches(q,d.code,d.title),d=>({action:'drawing',id:d.id,symbol:'file',title:d.title,sub:d.code}))].slice(0,6)],
    ['成员',isAdmin() ? pick(state.members,m=>matches(q,m.name,m.team),m=>({action:'member',id:m.id,symbol:'user',title:m.name,sub:m.team || roles[m.role]?.[0] || ''})) : []]
  ].filter(([,list])=>list.length);
  if(!groups.length) return `<p class="qf-none">没有匹配的结果</p>`;
  return groups.map(([label,list])=>`<section><h3>${label}</h3>${list.map(e=>`<button type="button" class="qf-item" data-action="${e.action}" data-id="${e.id}">${icon(e.symbol)}<span class="qf-title">${esc(e.title)}</span><span class="qf-sub">${esc(e.sub)}</span></button>`).join('')}</section>`).join('');
}
function closeFind(clear=false){
  document.querySelector('.qf-pop')?.remove();
  if(clear){const input = document.querySelector('[data-quick-find]');if(input) input.value = '';}
}
function openFind(input){
  const q = input.value.trim();
  if(!q) return closeFind();
  let pop = document.querySelector('.qf-pop');
  if(!pop){pop = document.createElement('div');pop.className = 'qf-pop';pop.setAttribute('role','listbox');document.body.append(pop);}
  const box = input.closest('.lk-find-box').getBoundingClientRect();
  pop.style.left = `${box.left}px`;
  pop.style.top = `${box.bottom+4}px`;
  pop.innerHTML = findResults(q);
}
document.addEventListener('input',event=>{if(event.target.matches?.('[data-quick-find]')) openFind(event.target);});
document.addEventListener('focusin',event=>{if(event.target.matches?.('[data-quick-find]') && event.target.value.trim()) openFind(event.target);});
document.addEventListener('keydown',event=>{
  const input = event.target.matches?.('[data-quick-find]'), item = event.target.matches?.('.qf-item');
  if(!input && !item) return;
  const items = [...document.querySelectorAll('.qf-pop .qf-item')];
  if(event.key==='Escape'){closeFind(true);document.querySelector('[data-quick-find]')?.blur();return;}
  if(event.key==='Enter' && input){event.preventDefault();items[0]?.click();return;}
  if(!['ArrowDown','ArrowUp'].includes(event.key) || !items.length) return;
  event.preventDefault();
  const at = items.indexOf(event.target), next = event.key==='ArrowDown' ? at+1 : at-1;
  if(next < 0) document.querySelector('[data-quick-find]')?.focus(); else items[Math.min(next,items.length-1)].focus();
});
document.addEventListener('click',event=>{
  if(event.target.closest?.('.qf-item')) return closeFind(true);
  if(!event.target.closest?.('.qf-pop, .lk-find')) closeFind();
});
window.addEventListener('hashchange',()=>closeFind(true));
// 按「/」把光标放进搜索框（正在输入文字或开着对话框时不抢）。
document.addEventListener('keydown',event=>{
  if(event.key!=='/' || event.ctrlKey || event.metaKey || event.altKey || dialog.open || event.target.closest?.('input, textarea, select, [contenteditable]')) return;
  const input = document.querySelector('[data-quick-find]');
  if(!input) return;
  event.preventDefault();
  if(document.querySelector('.shell.lk.is-rail')){document.querySelector('.shell.lk').classList.remove('is-rail');try{localStorage.setItem('desk.side','open');}catch{/* 记不住也不影响使用 */}}
  input.focus();
});

/* ---------- 这几块的操作（由 views.js 的 viewAction 先交到这里） ---------- */
function pageAction(button,action,id){
  switch(action){
    case 'ptab': viewState.ptab = id;viewState.ganttLeft = null;render();document.querySelector(`.pp-tabs [data-id="${id}"]`)?.focus({preventScroll:true});return true;
    case 'group': viewState.group = id;updateResults('tasks');return true;
    case 'check': moveTask(id,button.dataset.done==='1' ? 'progress' : 'done');return true;
    case 'member-tasks': Object.assign(viewState,{ptab:'tasks',ptasks:'list'});filters.ptasks.q = id;filters.ptasks.status = '';render();return true;
    case 'cards-scroll': {
      const row = document.querySelector('.pc-row');
      if(row) row.scrollBy({left:Number(id)*Math.max(280,row.clientWidth*0.8),behavior:'smooth'});
      return true;
    }
    case 'open-tasks':
      // 从首页的数字进任务页：范围放到全部可见任务，状态按点的那个数字筛。
      viewState.scoped = true;
      Object.assign(filters.tasks,{scope:'all',q:'',project:'',status:['progress','pending'].includes(id) ? id : ''});
      viewState.tasks = ['late','week'].includes(id) ? 'check' : 'list';
      viewState.group = 'due';
      go('tasks');
      return true;
    case 'open-cal':
      viewState.scoped = true;
      Object.assign(filters.tasks,{scope:'all',q:'',project:'',status:''});
      viewState.tasks = 'calendar';
      viewState.calMonth = board.weekMonth || null;
      go('tasks');
      return true;
    case 'side-find': {
      // 侧栏收起时点搜索图标：先展开，再把光标放进搜索框。
      document.querySelector('.shell.lk')?.classList.remove('is-rail');
      try{localStorage.setItem('desk.side','open');}catch{/* 记不住也不影响使用 */}
      document.querySelector('[data-quick-find]')?.focus();
      return true;
    }
    case 'side-toggle': {
      // 收起后只留一列图标；记在本机，下次打开还是这个状态。
      const shell = document.querySelector('.shell.lk'), rail = !shell?.classList.contains('is-rail');
      shell?.classList.toggle('is-rail',rail);
      button.setAttribute('aria-pressed',String(!rail));
      try{localStorage.setItem('desk.side',rail ? 'rail' : 'open');}catch{/* 记不住也不影响使用 */}
      return true;
    }
    case 'task-step': taskStep(id,button.dataset.step,button);return true;
    case 'home-weeks': board.week = Number(id) ? (board.week || 0)+Number(id) : 0;renderHomeWeeks();return true;
    case 'home-day': {
      const list = board.days.get(id) || [];
      openDialog(id,`<ul class="cal-daylist">${list.map(e=>`<li><button type="button" class="cal-item ${e.tone}" data-action="${e.action}" data-id="${e.id}">${e.symbol ? icon(e.symbol) : ''}<span>${esc(e.title)}</span></button></li>`).join('')}</ul>`,{footer:btn('关闭','close')});
      return true;
    }
  }
  return false;
}
// 「更多操作」菜单：点菜单外面或选了一项就收起。
document.addEventListener('click',event=>{
  for(const menu of document.querySelectorAll('details.menu[open]')) if(!menu.contains(event.target) || event.target.closest('.menu-item')) menu.open = false;
});
document.addEventListener('keydown',event=>{
  if(event.key!=='Escape') return;
  const menu = document.querySelector('details.menu[open]');
  if(menu){menu.open = false;menu.querySelector('summary')?.focus();}
});

/* ---------- 交互上的细节（第十三版）：提示气泡、打开中的记录高亮、点空白处关闭、键盘上一条下一条、进入页面时的过渡 ---------- */
// 1. 提示气泡：带 title 的控件悬停 0.4 秒后在下方出一个深色小气泡（Lark 的样子），代替浏览器自带的那种慢而且样式不一的提示。
const tip = {timer:0, el:null, target:null};
function hideTip(){
  clearTimeout(tip.timer);
  tip.el?.remove();
  tip.el = null;
  if(tip.target){
    // 把 title 原样放回去：读屏软件和翻译都靠它。
    if(tip.target.dataset.tip != null && !tip.target.hasAttribute('title')) tip.target.setAttribute('title',tip.target.dataset.tip);
    delete tip.target.dataset.tip;
    tip.target = null;
  }
}
function showTip(target){
  const text = target.dataset.tip;
  if(!text || !target.isConnected) return;
  const el = document.createElement('div');
  el.className = 'tip';
  el.setAttribute('role','tooltip');
  el.textContent = text;
  document.body.append(el);
  const box = target.getBoundingClientRect(), w = el.offsetWidth, h = el.offsetHeight;
  let top = box.bottom+6;
  if(top+h > innerHeight-4){top = box.top-h-6;el.classList.add('above');}
  el.style.left = `${Math.max(6,Math.min(innerWidth-w-6,box.left+box.width/2-w/2))}px`;
  el.style.top = `${top}px`;
  tip.el = el;
}
document.addEventListener('mouseover',event=>{
  const target = event.target.closest?.('[title]');
  if(target===tip.target && target) return;
  hideTip();
  // 名称被截断时用来显示全名的 title（表格、卡片里的长文字）不接管，短的控件提示才接管。
  if(!target || !target.title || target.title.length > 40 || target.closest('.avatar, option, iframe')) return;
  tip.target = target;
  target.dataset.tip = target.title;
  target.removeAttribute('title');
  tip.timer = setTimeout(()=>showTip(target),400);
});
document.addEventListener('mouseout',event=>{
  if(tip.target && !tip.target.contains(event.relatedTarget)) hideTip();
});
for(const name of ['mousedown','keydown','wheel']) document.addEventListener(name,hideTip,{capture:true,passive:true});
window.addEventListener('hashchange',hideTip);

// 2. 打开中的记录：详情开着的时候，背后列表或看板里的那一条保持高亮，关掉详情后眼睛能回到原处。
const opened = {action:'',id:''};
function markOpen(action,id){
  Object.assign(opened,{action,id:String(id)});
  document.querySelectorAll('.is-open').forEach(el=>el.classList.remove('is-open'));
  document.querySelectorAll(`#main [data-action="${action}"][data-id="${opened.id}"]`).forEach(el=>(el.closest('tr, li, .kb-card, .td-card, .mw-row, .ht-row, .pq-item') || el).classList.add('is-open'));
}
document.addEventListener('click',event=>{
  const hit = event.target.closest?.('#main [data-action][data-id]');
  if(hit && ['task','drawing','package','personal','dispatch','inbox-set','member'].includes(hit.dataset.action)) Object.assign(opened,{action:hit.dataset.action,id:hit.dataset.id});
},true);
{
  const box = document.getElementById('dialog');
  new MutationObserver(()=>{
    if(box.open && opened.id) markOpen(opened.action,opened.id);
    if(!box.open){document.querySelectorAll('.is-open').forEach(el=>el.classList.remove('is-open'));opened.id = '';}
  }).observe(box,{attributes:true,attributeFilter:['open']});
  // 3. 点对话框外面的空白处：只是查看的对话框直接关掉；带表单的不关，免得丢了填到一半的内容。
  box.addEventListener('mousedown',event=>{box.dataset.down = event.target===box ? '1' : '';});
  box.addEventListener('click',event=>{
    if(event.target!==box || box.dataset.down!=='1' || box.querySelector('form, .markup-frame, .review-stage, [aria-busy="true"]')) return;
    closeDialog();
  });
}
// 4. 任务面板开着时：J 下一个，K 上一个。
document.addEventListener('keydown',event=>{
  if(!['j','k','J','K'].includes(event.key) || event.ctrlKey || event.metaKey || event.altKey || event.target.closest?.('input, textarea, select, [contenteditable]')) return;
  const button = document.querySelector(`#dialog[open] .tk-nav.${event.key.toLowerCase()==='j' ? 'down' : 'up'}:not(:disabled)`);
  if(button){event.preventDefault();button.click();}
});
// 5. 换页时内容轻轻淡入、进度条从左长出来；同一页里的局部刷新不重复播。
function pageEnter(){
  document.body.dataset.enter = '1';
  clearTimeout(pageEnter.timer);
  pageEnter.timer = setTimeout(()=>{delete document.body.dataset.enter;},700);
}
window.addEventListener('hashchange',pageEnter);
window.addEventListener('DOMContentLoaded',pageEnter);
// 6. 首页的项目卡片：滚不动的方向，箭头变灰；顶栏在页面滚动后才出现分隔的阴影。
function syncCardNav(){
  const row = document.querySelector('.pc-row'), nav = document.querySelector('.pc-nav');
  if(!row || !nav) return;
  const [prev,next] = nav.querySelectorAll('button');
  prev.disabled = row.scrollLeft < 4;
  next.disabled = row.scrollLeft+row.clientWidth > row.scrollWidth-4;
}
document.addEventListener('scroll',event=>{if(event.target.classList?.contains('pc-row')) syncCardNav();},true);
window.addEventListener('resize',syncCardNav);
window.addEventListener('scroll',()=>{document.querySelector('.lk-top')?.classList.toggle('is-scrolled',scrollY > 4);},{passive:true});
