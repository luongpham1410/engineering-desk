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
/* 项目页顶部（第五十一版）：一行基本信息（截止日期、客户、小组、成员、审签人），一条进度。不加框，不再列一排数字
   （任务几条、逾期几条、图纸几张这些在下面的概览里看）。编号已经写在上面的路径里。
   lean：项目弹窗里用的精简版，没有审签人。 */
function projectFacts(p,lean=false){
  const st = p.stats || {}, percent = projectPercent(p);
  const people = [...new Set((p.assignments || []).map(a=>a.assignee_id))].map(member).filter(Boolean);
  const face = (m,title) => `<span class="pc-face is-link" role="button" tabindex="-1" data-action="view-person" data-id="${m.id}" title="${esc(title)}">${avatar(m)}</span>`;
  const faces = people.length ? `<span class="pc-faces">${people.slice(0,5).map(m=>face(m,m.name)).join('')}${people.length > 5 ? `<span class="pc-more">+${people.length-5}</span>` : ''}</span>` : '';
  const teams = (st.teams || []).map(t=>t.team).filter(Boolean);
  const signers = [['审核',p.reviewer_id],['批准',p.approver_id],['盖章',p.stamper_id]].map(([role,id])=>[role,member(id)]).filter(([,m])=>m);
  const sign = signers.length ? `<span class="pp-sign">${signers.map(([role,m])=>`<span class="pp-signer" role="button" tabindex="-1" data-action="view-person" data-id="${m.id}" title="${role}"><span class="pp-role">${role}</span>${avatar(m)}<span>${esc(m.name)}</span></span>`).join('')}</span>` : '';
  const item = (label,value) => value ? `<div class="pi"><dt>${label}</dt><dd>${value}</dd></div>` : '';
  const info = `<dl class="pp-info">${item('截止日期',`<span class="pp-due">${dueFact(p.due_at,p.status==='closed')}</span>`)}${p.client ? item('客户',esc(p.client)) : ''}${item('参与小组',teams.length ? `<span>${esc(teams.join('、'))}</span>` : '')}${item('项目成员',faces)}${lean ? '' : item('审签人',sign)}</dl>`;
  return `<section class="pp-sum${lean ? ' is-lean' : ''}" aria-label="项目信息">${info}${typeof planPercentOf==='function' && planPercentOf(p.id) != null ? planFacts(p) : `<div class="pp-prog" title="项目进度：按一级任务平均，子任务计入。任务 ${st.tasks_done || 0}/${st.tasks || 0}"><span class="pp-pct"><b>${percent}</b><i>%</i></span>${pctBar(percent,'pp-bar')}</div>`}</section>`;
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
    Object.assign(viewState,{pid,ptab:viewState.ptabNext || 'dash',ganttLeft:null,plEdit:false});
    Object.assign(filters.ptasks,{q:'',status:''});
    Object.assign(filters.pdrawings,{q:'',status:''});
  }
  const tasks = state.tasks.filter(t=>t.project_id===p.id);
  const units = flowUnits().filter(e=>e.project_id===p.id);
  const people = allocationRows(p);
  viewState.ptabNext = null;
  const hasPlan = typeof projectPlanTab==='function' && Array.isArray(state.plan_cards);
  const tab = ['dash','tasks','drawings','people',...(hasPlan ? ['plan'] : [])].includes(viewState.ptab) ? viewState.ptab : 'dash';
  // 「计划」页签上的数字是还没结束的步骤数。
  // 第五十七版：任务和图纸不再是页签（步骤就是任务，图纸在步骤里交）；从概览的图表点进去还能看到清单，上面有一行回概览。
  const tabs = [['dash','概览',null],...(hasPlan ? [['plan','计划',planHas(p.id) ? planTop(p.id).filter(planOpen).length : null]] : []),['people','分工',people.length]];
  let ordered = typeof tabOrder==='function' ? tabOrder('project',tabs) : tabs;
  if(hasPlan && typeof tabSaved==='function' && tabSaved('project').length && !tabSaved('project').includes('plan')){
    // 以前排过页签顺序的人：新的「计划」放在概览后面。
    const plan = ordered.find(item=>item[0]==='plan');
    ordered = ordered.filter(item=>item!==plan);
    ordered.splice(ordered.findIndex(item=>item[0]==='dash')+1,0,plan);
  }
  const tabsHtml = `<div class="pp-tabs" role="tablist" aria-label="项目内容" data-tabs="project">${ordered.map(([id,label,count])=>`<button type="button" role="tab" data-action="view-ptab" data-id="${id}" aria-selected="${tab===id || (id==='dash' && (tab==='tasks' || tab==='drawings'))}"><span>${label}</span>${count==null ? '' : `<b>${count}</b>`}</button>`).join('')}</div>`;
  // 概览里放什么由自己定：入口在页签这一行的右边，只在概览页签出现。
  const custom = tab!=='dash' || !(p.stats?.tasks || units.length) || viewState.plEdit ? '' : `<button type="button" class="button compact pp-custom" data-action="view-project-layout" data-id="${p.id}" title="选择概览里放哪些内容和图表">${icon('settings')}<span>自定义概览</span></button>`;
  const tabRow = `<div class="pp-tabrow">${tabsHtml}${custom}</div>`;
  let body;
  if(tab==='dash') body = projectDash(p);
  else if(tab==='plan') body = projectPlanTab(p);
  else if(tab==='people') body = `<section class="work" aria-label="分工">${allocationView(people)}</section>`;
  else {
    const page = tab==='tasks' ? 'ptasks' : 'pdrawings';
    const tools = tab==='tasks' ? searchBar(page,'搜索任务名称、项目、负责人',taskStatus,false) : searchBar(page,'搜索图纸包名称、图号、名称、项目',drawingStatus,false);
    const toolbar = tab==='tasks' ? taskToolbar(page) : `<div class="vt-left">${tools}</div><div class="vt-right">${viewSeg(page)}</div>`;
    body = `<section class="work" aria-label="${tab==='tasks' ? '任务' : '图纸'}"><div class="pp-drill"><button type="button" class="button compact" data-action="view-ptab" data-id="dash">${icon('back')}<span>概览</span></button><strong>${tab==='tasks' ? '这个项目的任务' : '这个项目的图纸'}</strong></div><div class="view-tools vt-one">${toolbar}</div>${tab==='drawings' ? conversionBanner() : ''}<div id="results-${page}" class="view-body view-${viewOf(page)}">${results(page).html}</div></section>${countInit(page)}`;
  }
  return `<div class="pp"><nav class="crumb" aria-label="当前位置"><a href="#projects">项目</a><span aria-hidden="true">/</span><span class="mono">${esc(p.code)}</span></nav>
    ${coverBox(p,'pp-cover',canCover(p) ? `<span class="cv-tools"><button type="button" class="cv-btn" data-action="view-cover-open" data-id="${p.id}">${icon('image')}<span>更换封面</span></button></span>` : '')}
    <header class="page-head pp-head"><div><h1><span>${esc(p.name)}</span></h1>${tag(projectStatus,p.status)}${typeof projectColorPicker==='function' ? projectColorPicker(p) : ''}</div><div class="page-actions">${projectMenu(p)}</div></header>
    ${p.description ? `<p class="pp-desc">${esc(p.description)}</p>` : ''}${projectFacts(p)}${tabRow}${body}</div>`;
}
/* 项目列表：一行一个项目。成员用头像，任务和图纸各是一个数加一条进度，「在审」写等得最久的环节和天数。 */
/* 项目页有两种看法，记在这台电脑上：
   · 卡片（默认）：和首页同一种卡片，带封面，一眼看出是哪个项目、进度和卡在哪。
   · 表格：一行一个项目，适合项目多的时候横向比较。列宽是定好的，项目名称那一列最宽，日期不折行。 */
function projectsView(){
  try{return localStorage.getItem('desk.projectsView')==='list' ? 'list' : 'cards';}catch{return 'cards';}
}
function projectViewSwitch(){
  const now = projectsView();
  return `<div class="seg pj-view" role="group" aria-label="显示方式">${[['cards','卡片','grid'],['list','表格','table']].map(([key,label,symbol])=>`<button type="button" data-action="view-projects-view" data-id="${key}" aria-pressed="${now===key}">${icon(symbol)}<span>${label}</span></button>`).join('')}</div>`;
}
function projectListBody(items){
  if(projectsView()==='cards' && typeof projectCard==='function') return `<ul class="pjg">${items.map(projectCard).join('')}</ul>`;
  const html = table(['项目',['成员','pl-h'],['任务','pl-h'],['图纸','pl-h'],['在审','pl-h'],'状态','截止日期',['','action-col']],items.map(p=>{
    const st = p.stats || {}, counts = sheetCounts(p), total = SHEET_ORDER.reduce((sum,key)=>sum+counts[key],0);
    const people = [...new Set((p.assignments || []).map(a=>a.assignee_id))].map(member).filter(Boolean);
    const faces = people.length ? `<span class="pc-faces">${people.slice(0,3).map(m=>`<span class="pc-face is-link" role="button" tabindex="-1" data-action="view-person" data-id="${m.id}">${avatar(m)}</span>`).join('')}${people.length > 3 ? `<span class="pc-more">+${people.length-3}</span>` : ''}</span>` : '<span class="muted">尚未派发</span>';
    const taskBar = `${taskBarHtml(st.tasks_done || 0,st.tasks || 0)}`;
    const sheetBar = `${sheetBarHtml(counts)}`;
    const days = st.waiting_since ? Math.max(0,dayGap(dayOf(st.waiting_since),dayOf(todayDate()))) : 0;
    const flight = counts.checking+counts.reviewing+counts.approving+counts.awaiting_stamp;
    const stuck = flight ? `<span class="pl-stuck"><span>${FLOW_LABEL[st.waiting_status] || ''}</span><span class="wait${days >= STALL_DAYS ? ' stall' : ''}">${days ? `等待 ${days} 天` : '今天'}</span></span>` : '<span class="muted">—</span>';
    const meter = (done,all,bar,extra='') => `<span class="pl-meter"><span class="pl-num"><b>${done}</b>/${all}${extra}</span>${bar}</span>`;
    return `<tr class="row-link" data-action="project" data-id="${p.id}"><td><span class="pjt-name">${projectTile(p)}<span class="pjt-text">${actionText(p.name,'project',p.id)}<span class="subline mono">${esc(p.code)}</span></span></span></td><td>${faces}</td><td>${meter(st.tasks_done || 0,st.tasks || 0,taskBar,st.tasks_late ? `<span class="wait stall">逾期 ${st.tasks_late}</span>` : '')}</td><td>${meter(counts.stamped,total,sheetBar)}</td><td>${stuck}</td><td>${tag(projectStatus,p.status)}</td><td class="pjt-due">${p.status==='closed' ? (p.due_at ? time(p.due_at) : '—') : dueFact(p.due_at)}</td><td class="action-col"><button type="button" class="button icon compact" data-action="local-flow" data-id="${p.id}" aria-label="派发记录" title="派发记录">${icon('clock')}</button></td></tr>`;
  }),'项目列表');
  const widths = ['',140,148,148,168,124,128,52];
  return html.replace('<table class="table"','<table class="table pjt"').replace('<thead>',`<colgroup>${widths.map(w=>w ? `<col style="width:${w}px">` : '<col>').join('')}</colgroup><thead>`);
}
function projectTaskTable(items){
  const adding = canAddTask('ptasks');
  if(!items.length) return empty('暂无任务','',adding ? `<button type="button" class="button primary" data-action="new-task"${addAttrs('ptasks')}>${icon('plus')}派发任务</button>` : '');
  return `${taskTable(items,true)}${adding ? `<button type="button" class="tb-add" data-action="new-task"${addAttrs('ptasks')}>${icon('plus')}<span>派发任务</span></button>` : ''}`;
}
function projectDrawingTable(items){
  if(!items.length) return empty('暂无图纸');
  const packs = items.filter(e=>e.pack), sheets = items.filter(e=>!e.pack);
  if(packs.length && sheets.length && typeof foldSection==='function') return foldSection('p-packs','图纸包',packs.length,packageTable(packs))+foldSection('p-sheets','单张图纸',sheets.length,drawingTable(sheets,true));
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
    return total ? `<span class="al-bar" style="width:${Math.max(10,Math.round(total/most*120))}px" title="待开始 ${r.pending} · 进行中 ${r.progress} · 已完成 ${r.done}">${[['plan',r.pending],['run',r.progress],['done',r.done]].filter(([,n])=>n).map(([tone,n])=>`<i class="${tone}" style="flex:${n}"></i>`).join('')}</span>` : '<span class="al-bar"></span>';
  };
  // 色条的长度按任务数比例画（最多的人画满），这样一眼能比出谁手上的多。
  const most = Math.max(1,...rows.map(r=>r.pending+r.progress+r.done));
  const legend = `<p class="al-legend" aria-hidden="true"><span>任务一栏的色条：长度是任务数，</span><span><i class="sw plan"></i>待开始</span><span><i class="sw run"></i>进行中</span><span><i class="sw done"></i>已完成</span></p>`;
  return legend+table(['成员','任务','待开始','进行中','已完成','逾期','在手图纸','最久等待'],rows.map(r=>{
    const m = member(r.id), total = r.pending+r.progress+r.done;
    return `<tr><td>${m ? `<button type="button" class="al-person" data-action="view-person" data-id="${r.id}" title="看这个人的任务">` : '<span class="al-person">'}${who(r.id)}${m ? `<small>${esc(roles[m.role]?.[0] || '')}${m.team ? ` · ${esc(m.team)}` : ''}</small>` : ''}${m ? '</button>' : '</span>'}</td><td class="al-cell"><span class="al-total">${total}</span>${bar(r)}</td><td>${num(r.pending)}</td><td>${num(r.progress)}</td><td>${num(r.done)}</td><td>${num(r.late,'late')}</td><td>${num(r.held)}</td><td>${r.longest ? `<span class="wait${r.longest >= STALL_DAYS ? ' stall' : ''}">${r.longest} 天</span>` : '<span class="al-num zero">—</span>'}</td></tr>`;
  }),'分工');
}

/* ---------- 任务清单 ---------- */
const CHECK_GROUPS = [['due','截止日期'],['project','项目'],['assigner','派发人']];
function checkGroup(t,mode){
  if(mode==='project') return t.personal ? ['~','我的个人任务'] : [`${projectName(t.project_id)}#${t.project_id}`,projectName(t.project_id)];
  if(mode==='assigner') return t.personal ? ['~','我的个人任务'] : [`${memberName(t.created_by)}#${t.created_by}`,memberName(t.created_by)];
  if(!t.due_at) return ['4','未设截止'];
  const left = daysLeft(t.due_at);
  return left < 0 ? ['0','已逾期'] : left===0 ? ['1','今天'] : left <= 7 ? ['2','7 天内'] : ['3','以后'];
}
function checkRow(t,mode){
  const done = t.status==='done', id = t.personal ? `p${t.id}` : t.id, can = t.personal || t.can_update, uid = state.user.id;
  const meta = [];
  if(t.personal){if(mode==='due') meta.push(chip('个人任务'));}
  else {
    if(mode!=='project') meta.push(projectChip(t.project_id));
    if(t.task_type && typeof typeChip==='function') meta.push(typeChip(t));
    // 人名一栏：别人负责的任务写负责人；自己负责的写派发人（已按派发人分组时不重复）。
    if(t.assignee_id!==uid) meta.push(`<span class="ck-who" title="负责人">${who(t.assignee_id)}</span>`);
    else if(mode!=='assigner' && t.created_by!==uid) meta.push(`<span class="ck-who" title="派发人">${who(t.created_by)}</span>`);
    if(t.parent_id != null) meta.push(parentChip(t));
    if(!done){meta.push(stepButton(t,['receive','start']) || receiptChip(t));meta.push(taskProgressLine(t));}
  }
  return `<li class="ck-row${done ? ' is-done' : ''}"><button type="button" class="ck-box" data-action="view-check" data-id="${id}" data-done="${done ? 1 : 0}" aria-pressed="${done}" aria-label="${done ? '标为未完成' : '标为已完成'}" title="${can ? (done ? '标为未完成' : '标为已完成') : '仅负责人可以更新'}"${can ? '' : ' disabled'}>${icon('check')}</button><div class="ck-main"><button type="button" class="ck-title" data-action="${t.personal ? 'personal' : 'task'}" data-id="${t.id}">${esc(t.title)}</button><span class="ck-meta">${meta.filter(Boolean).join('')}</span></div><span class="ck-due">${!t.personal && t.can_delegate && !done ? `<button type="button" class="cell-edit ck-add" data-action="view-sub-add" data-id="${t.id}" aria-label="添加子任务" title="添加子任务">${icon('plus')}</button>` : ''}${done ? '' : dueLabel(t)}</span></li>`;
}
function checklistView(items,page){
  const mode = CHECK_GROUPS.some(([id])=>id===viewState.group) ? viewState.group : 'project';
  const open = items.filter(t=>t.status!=='done'), done = items.filter(t=>t.status==='done');
  const groups = new Map();
  for(const t of open){
    const [key,label] = checkGroup(t,mode);
    if(!groups.has(key)) groups.set(key,{label,list:[]});
    groups.get(key).list.push(t);
  }
  const sorted = [...groups].sort(([a],[b])=>a.localeCompare(b,'zh-CN'));
  /* 「待我处理」里也列出等我审签的图纸：要动手的事都在这一页，不用再去图纸库找。 */
  const f = filters.tasks;
  const signing = page==='tasks' && f.scope==='open' && !f.project && !f.who && !f.status && typeof signRow==='function'
    ? [...todoMap(state).values()].filter(e=>['drawing','set'].includes(e.kind) && matches(f.q,e.item.title || e.item.name,e.item.code,projectName(e.item.project_id))).map(e=>e.kind==='set' ? {...e.item,pack:true,title:e.item.name} : e.item).sort(byWait) : [];
  const signSection = signing.length ? `<section class="ck-group ck-sign"><h3><span>等我处理的图纸</span><b>${signing.length}</b></h3><ul>${signing.map(signRow).join('')}</ul></section>` : '';
  const sections = signSection+sorted.map(([key,{label,list}])=>`<details class="ck-group tsec${mode==='due' && key==='0' ? ' is-late' : ''}" data-sec="ck:${mode}:${esc(key)}"${typeof foldClosed==='function' && foldClosed(`ck:${mode}:${key}`) ? '' : ' open'}><summary><h3>${icon('chevron')}${mode==='project' ? secLead(key) : ''}<span>${esc(label)}</span><b>${list.length}</b></h3></summary><ul>${list.sort(byDue).map(t=>checkRow(t,mode)).join('')}</ul></details>`).join('');
  const seg = `<div class="seg" role="group" aria-label="分组">${CHECK_GROUPS.map(([id,label])=>`<button type="button" data-action="view-group" data-id="${id}" aria-pressed="${mode===id}">${label}</button>`).join('')}</div>`;
  // 个人任务可以在清单顶部直接加：写名称，回车。
  const quick = Array.isArray(state.personal_tasks) ? `<form class="ck-add" data-quick="personal"><span aria-hidden="true">${icon('plus')}</span><input name="title" maxlength="120" required aria-label="新建个人任务" placeholder="新建个人任务" autocomplete="off"><input name="due_at" type="date" aria-label="截止日期"><button type="submit" class="button compact">添加</button></form>` : '';
  const finished = done.length ? `<details class="ck-done"${viewState.doneOpen ? ' open' : ''}><summary><span>已完成</span><b>${done.length}</b></summary><ul>${done.map(t=>checkRow(t,mode)).join('')}</ul></details>` : '';
  return `<div class="ck">${quick ? `<div class="ck-tools">${quick}</div>` : ''}${sections || (done.length ? '' : `<p class="home-empty">暂无任务</p>`)}${finished}</div>`;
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
/* 任务显示到哪一步：后台的任务状态只有待开始、进行中、已完成三个。名下有图纸时，「进行中」再分出两种——
   图纸都交上去了、正在审签，写「审签中」；有图纸被退回，写「图纸被退回」。图纸全部盖章后，后台把任务自动改成已完成。 */
function taskStageMap(){return {...taskStatus, reviewing:['审签中','blue'], returned:['图纸被退回','red']};}
function taskStage(t){
  if(t.status!=='progress') return t.status;
  const docs = taskDocs(t);
  if(!docs.length) return 'progress';
  if(docs.some(e=>e.status==='returned')) return 'returned';
  return docs.every(e=>e.status!=='draft') && docs.some(inFlight) ? 'reviewing' : 'progress';
}
function taskTag(t){return tag(taskStageMap(),taskStage(t));}
/* 提醒：派发人和管理员可以提醒负责人（签收、处理）；图纸的设计人、审签人和管理员可以提醒当前处理人。一天一次。 */
function nudgedToday(kind,id){return (state.nudges || []).some(n=>n.from_id===state.user.id && n.kind===kind && n.ref_id===Number(id) && String(n.created_at).slice(0,10)===todayDate());}
function canNudgeTask(t){return Array.isArray(state.nudges) && t.status!=='done' && t.assignee_id!==state.user.id && (isAdmin() || t.created_by===state.user.id);}
function canNudgeDoc(e){
  const uid = state.user.id;
  return Array.isArray(state.nudges) && inFlight(e) && !holdersOf(e).includes(uid) && (isAdmin() || [e.author_id,e.checker_id,e.reviewer_id,e.approver_id,e.stamper_id].includes(uid));
}
function nudgeButton(kind,id,label,cls='mini-act'){
  const sent = nudgedToday({tasks:'task',drawings:'drawing',sets:'set'}[kind],id);
  return `<button type="button" class="${cls} nd" data-action="view-nudge" data-kind="${kind}" data-id="${id}" title="${sent ? '今天已经提醒过，明天可以再提醒一次' : '给对方发一条提醒通知'}"${sent ? ' disabled' : ''}>${icon('bell')}<span>${sent ? '今天已提醒' : label}</span></button>`;
}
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
  // 评论和附件各一个小数字：有才显示。
  const talk = `${t.comments ? `<span class="kb-doc" title="评论">${icon('comment')}<span>${t.comments}</span></span>` : ''}${t.files ? `<span class="kb-doc" title="附件">${icon('clip')}<span>${t.files}</span></span>` : ''}`;
  return `${taskDocLine(t)}${sub}${talk}`;
}
async function taskStep(id,step,button){
  const t = fromId(state.tasks,String(id));
  if(!t) return;
  if(step==='finish' && taskDocs(t).some(e=>e.status!=='stamped') && !confirm('这个任务名下还有图纸没有盖章。图纸全部盖章后，任务会自动完成。现在就标为完成吗？')) return;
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
    // 面板里显示的可能是这条任务，也可能是它的父任务（在子任务清单里点的）：显示哪条就刷新哪条。
    const shown = dialog.open && dialog.querySelector('.tk-head')?.dataset.id;
    render();
    const current = shown && fromId(state.tasks,shown);
    if(current) showTask(current);
    showToast({receive:'已签收',start:'任务已开始',finish:'任务已完成',reopen:t.assignee_id===state.user.id ? '任务已重新打开' : '已退回重做',back:'任务已改回待开始'}[step]);
  }catch(error){
    if(button?.isConnected) button.disabled = false;
    showToast(error.message,true);
  }
}
function taskHeader(t,kids){
  const docs = taskDocs(t), sealed = docs.filter(e=>e.status==='stamped').length, open = kids.filter(k=>k.status!=='done').length;
  const done = t.status==='done', started = t.status!=='pending';
  const facts = [docs.length ? `图纸 ${sealed}/${docs.length}` : '', kids.length ? `子任务 ${kids.length-open}/${kids.length}` : ''].filter(Boolean).map(text=>`<span>${text}</span>`).join('');
  const stage = taskStage(t), inReview = ['reviewing','returned'].includes(stage);
  const kidFact = kids.length ? `<span>子任务 ${kids.length-open}/${kids.length}</span>` : '';
  const steps = [
    ['派发',true,`<span>${time(t.created_at)}</span>${typeof personName==='function' ? personName(t.created_by) : `<span>${esc(memberName(t.created_by))}</span>`}`],
    ['签收',Boolean(t.received_at),t.received_at ? `<span>${time(t.received_at)}</span>` : `<span>${done ? '—' : '尚未签收'}</span>`],
    ['进行中',done || inReview,started ? ((docs.length ? kidFact : facts) || (done || inReview ? '' : '<span>—</span>')) : ''],
    // 名下有图纸时多一步「审签」：图纸交上去以后，在这一步等标准化、审核、批准和盖章。
    ...(docs.length ? [['审签',done || sealed===docs.length,`<span>图纸已盖章 ${sealed}/${docs.length}</span>${stage==='returned' ? '<span class="late">有图纸被退回</span>' : ''}`]] : []),
    ['完成',done,done ? `<span>${time(t.updated_at)}</span>` : (t.due_at ? `<span class="${isLate(t) ? 'late' : ''}">截止 ${esc(String(t.due_at).slice(5,10))}</span>` : '')]
  ];
  // 当前所在的步骤只标一个：没签收时是「签收」（即使派发时选了立即开始）；签收后是「进行中」，图纸都交上去以后是「审签」。
  const current = i => !done && (i===1 && !t.received_at || i===2 && t.status==='progress' && !inReview && Boolean(t.received_at) || i===3 && docs.length && inReview && Boolean(t.received_at));
  const track = `<ol class="tk-steps" aria-label="任务进度">${steps.map(([label,ok,sub],i)=>`<li class="${ok ? 'is-done' : current(i) ? 'is-now' : ''}"><i aria-hidden="true">${ok ? icon('check') : ''}</i><b>${label}</b><small>${sub}</small></li>`).join('')}</ol>`;
  const step = nextStep(t);
  const blocked = step?.[0]==='finish' && open;
  const primary = step ? `<button type="button" class="button primary" data-action="view-task-step" data-id="${t.id}" data-step="${step[0]}"${blocked ? ' disabled' : ''}>${icon(step[0]==='finish' ? 'check' : step[0]==='start' ? 'arrow' : 'edit')}${step[2]}</button>` : '';
  const ready = step?.[0]==='finish' && !open && (kids.length || docs.length) && sealed===docs.length;
  const hint = blocked ? `<span class="tk-hint">还有 ${open} 个子任务未完成</span>` : ready ? `<span class="tk-hint ok">${kids.length ? '子任务已全部完成' : '图纸已全部盖章'}</span>` : !done && docs.length && sealed < docs.length ? `<span class="tk-hint">图纸全部盖章后，任务自动完成</span>` : '';
  // 我不能动手时，写明现在该谁做什么：签收、开始还是完成。
  const verb = done ? '' : !t.received_at ? '签收' : t.status==='pending' ? '开始' : '完成';
  const actor = !step && verb ? `<span class="tk-next"><span>下一步</span>${who(t.assignee_id)}<b>${verb}</b></span>` : '';
  // 不是自己的任务、对方还没签收或还没做完：派发人和管理员可以提醒一下。
  const remind = canNudgeTask(t) ? nudgeButton('tasks',t.id,t.received_at ? '提醒处理' : '提醒签收','button compact') : '';
  // 任务改过之后要对方重新确认：清掉签收状态，对方再签收一次。不受「一天提醒一次」的限制。
  const reack = canNudgeTask(t) && t.received_at && project(t.project_id)?.status!=='closed' ? `<button type="button" class="button compact nd" data-action="view-nudge" data-kind="tasks" data-id="${t.id}" data-ack-reminder title="任务有改动时用：清除签收状态，对方重新签收">${icon('refresh')}<span>重新签收</span></button>` : '';
  // 状态只在一个地方改：点状态按钮，菜单里列出「我现在能做的几步」，每一步后面写着会变成什么状态。不能改的人，按钮是灰的，提示里写明谁能改。
  const mine = t.assignee_id===state.user.id;
  const moves = [
    mine && !t.received_at && !done ? ['receive','签收任务',''] : null,
    t.can_update && t.status==='pending' ? ['start','开始','progress'] : null,
    t.can_update && t.status==='progress' ? ['finish','完成','done',Boolean(open)] : null,
    t.can_update && t.status==='progress' ? ['back','改回待开始','pending'] : null,
    (t.can_reopen ?? (t.can_update && done)) ? ['reopen',mine || !('can_reopen' in t) ? '重新打开' : '退回重做','progress'] : null
  ].filter(Boolean);
  let [stText,stTone] = taskStageMap()[stage];
  // 还没签收的任务，状态写「待签收」：旁边的按钮就是「签收任务」，两处说的是同一件事，不再一个写进行中、一个让签收。
  if(!t.received_at && !done) stText = '待签收';
  const status = moves.length
    ? `<details class="menu st-menu"><summary class="st-btn ${stTone}" title="更改状态"><span>${stText}</span>${icon('down')}</summary><div class="menu-list" role="menu">${moves.map(([key,label,to,off])=>`<button type="button" class="menu-item" role="menuitem" data-action="view-task-step" data-id="${t.id}" data-step="${key}"${off ? ' disabled' : ''}><span>${label}</span>${to ? `<span class="st-to">${icon('arrow')}${tag(taskStatus,to)}</span>` : ''}</button>`).join('')}</div></details>`
    : `<span class="st-btn ${stTone} is-fixed" title="只有负责人 ${esc(memberName(t.assignee_id))} 或管理员可以更改"><span>${stText}</span></span>`;
  const more = '';
  const up = t.parent_id != null ? fromId(state.tasks,String(t.parent_id)) : null;
  const crumb = t.parent_id == null ? '' : up ? `<button type="button" class="tk-parent" data-action="task" data-id="${up.id}">${icon('back')}<span>父任务</span><b>${esc(up.title)}</b></button>` : `<p class="tk-parent"><span>父任务不可见</span></p>`;
  const ask = subMode.mode==='self' && subMode.id===String(t.id) && t.can_delete
    ? `<div class="tk-confirm" role="alertdialog" aria-label="删除任务"><span class="sub-ask">${icon('alert')}<span>删除这条任务？删除后不能恢复。${kids.length ? '它下面还有子任务，要先删除或完成子任务。' : ''}</span></span><button type="button" class="button compact danger" data-action="view-sub-del-yes" data-id="${t.id}"${kids.length ? ' disabled' : ''}>删除任务</button><button type="button" class="button compact" data-action="view-sub-mode" data-id="">取消</button></div>` : '';
  return `<div class="tk-head" data-id="${t.id}">${crumb}${track}<div class="detail-actions">${status}${primary}${actor}${remind}${reack}${hint}</div>${ask}</div>`;
}

/* ---------- 子任务：父任务面板里的一个清单；派发完就落在这里 ----------
   一行一条：勾选圈（完成）、名称（点开就是这条子任务的面板）、负责人、截止、状态或下一步的动作。
   标题右边写完成数和一条进度；能下派的人在最下面有一行「派发子任务」。卡片和列表里的子任务带一个写着父任务名称的标签。 */
function parentChip(t){
  if(t.parent_id == null) return '';
  const up = fromId(state.tasks,String(t.parent_id));
  return `<span class="chip sub" title="${esc(up ? up.title : '')}">${icon('arrow')}<span>${esc(up ? up.title : '子任务')}</span></span>`;
}
/* 子任务这一块一直都在（任务已完成又没有子任务时除外），因为「怎么加子任务」要一眼找得到：
   · 标题右边一个「添加子任务」；清单最下面一行可以直接填：名称、负责人、截止日期，回车就加，可以连着加几条。
     要写说明、一次派给几个人，点「更多选项」开完整的派发表单。
   · 不能加的人看到一句话：谁可以加。
   · 普通成员可以把自己的任务拆成几步，只能留给自己（负责人一栏只有自己）；组长及以上可以派给别人。 */
const subDraft = {id:'',assignee:'',due:''};
// 清单里正在改或者正在确认删除的那一行（一次只有一行）；mode 为 self 时是任务面板自己的删除确认。
const subMode = {id:'',mode:''};
function directPeople(){
  const routes = state.dispatch_routes || {};
  return state.members.filter(m=>m.active!==0 && routes[m.id] && !routes[m.id].blocked && !routes[m.id].cross);
}
// 面板里换了内容再画一遍时，滚动位置留在原处。
function reshowTask(id){
  const t = fromId(state.tasks,String(id));
  if(!t) return closeDialog();
  const top = dialog.querySelector('.dialog-body')?.scrollTop || 0;
  showTask(t);
  const body = dialog.querySelector('.dialog-body');
  if(body) body.scrollTop = top;
}
function subSetMode(id,mode){
  Object.assign(subMode,{id:String(id || ''),mode:id ? mode : ''});
  const shown = dialog.dataset.view?.startsWith('task:') ? dialog.dataset.view.slice(5) : '';
  if(shown) reshowTask(shown);
}
async function taskDelete(id,button){
  const t = fromId(state.tasks,String(id));
  if(!t) return;
  if(button) button.disabled = true;
  try{
    await api(`tasks/${encodeURIComponent(t.id)}`,{method:'DELETE',body:{}});
    state = await api('state');
    todoBaseline = todoMap(state);
    Object.assign(subMode,{id:'',mode:''});
    render();
    // 删的是清单里的子任务：留在父任务面板。删的是面板里这条任务本身：回到它的父任务，没有父任务就关掉面板。
    const shown = dialog.dataset.view?.startsWith('task:') ? dialog.dataset.view.slice(5) : '';
    const back = shown && shown!==String(t.id) ? shown : t.parent_id != null ? String(t.parent_id) : '';
    if(back && fromId(state.tasks,back)) reshowTask(back);
    else closeDialog();
    showToast(`已删除「${t.title}」`);
  }catch(problem){
    if(button?.isConnected) button.disabled = false;
    showToast(problem.message,true);
  }
}
function subQuickAdd(t){
  const routes = state.dispatch_routes || {};
  // 这里只列一步就能派到的人：本组的直接派发；跨组的要走审批，带着说明；抄送人还没定的（要另选）留给完整表单。
  const people = state.members.filter(m=>m.active!==0 && routes[m.id] && !routes[m.id].blocked && !(routes[m.id].cross && !routes[m.id].cc_id));
  if(!people.length) return '';
  const limit = t.due_at ? String(t.due_at).slice(0,10) : '';
  const same = subDraft.id===String(t.id);
  const due = same && subDraft.due && (!limit || subDraft.due <= limit) ? subDraft.due : limit;
  // 只有自己一个可选（普通成员拆自己的任务）时直接选好，不用再点一次。
  const solo = people.length===1 && people[0].id===state.user.id;
  const picked = solo ? String(state.user.id) : same ? subDraft.assignee : '';
  const group = (label,list) => list.length ? `<optgroup label="${label}">${list.map(m=>`<option value="${m.id}"${String(m.id)===picked ? ' selected' : ''}>${esc(m.name)} · ${esc(m.team || roles[m.role][0])}</option>`).join('')}</optgroup>` : '';
  return `<form class="sub-new" data-sub-form="${t.id}" data-project="${t.project_id}" novalidate><span class="sub-plus" aria-hidden="true">${icon('plus')}</span><input type="text" name="title" maxlength="160" autocomplete="off" placeholder="子任务名称，按回车添加" aria-label="子任务名称"><select name="assignee" aria-label="负责人"${solo ? ' title="成员只能把子任务留给自己"' : ''}>${solo ? '' : '<option value="">负责人</option>'}${group(solo ? '留给自己' : '直接派发',people.filter(m=>!routes[m.id].cross))}${group('跨组，需要对方上级审批',people.filter(m=>routes[m.id].cross))}</select><input type="date" name="due" value="${esc(due)}"${limit ? ` max="${esc(limit)}"` : ''} aria-label="截止日期" title="${limit ? `不能晚于父任务的截止日期 ${esc(limit)}` : '截止日期'}"><button type="submit" class="button primary compact">添加</button>${canRootTask() ? `<button type="button" class="button icon compact sub-more" data-action="new-task" data-id="${t.id}" data-project="${t.project_id}" aria-label="更多选项" title="更多选项：写说明、一次派给几个人">${icon('more')}</button>` : '<span></span>'}<p class="sub-error" role="alert" hidden></p></form>`;
}
function subtaskSection(t,kids){
  const can = Boolean(t.can_delegate) && t.status!=='done';
  // 没有子任务、自己又不能加的人，不摆一个空栏。
  if(!kids.length && (t.status==='done' || !can) && !(state.dispatch_requests || []).some(r=>r.parent_id===t.id && r.status==='pending')) return '';
  const done = kids.filter(k=>k.status==='done').length;
  /* 一行里的每一格，能改的人直接点那一格就改（Asana 子任务的做法），不用先找「编辑」：
     · 名称：点一下变成输入框，回车保存，Esc 取消。
     · 负责人：点一下出可以搜索的名单，选了就改派（对方要重新签收）。
     · 截止日期：点一下出日期。
     · 状态：点一下出「我现在能做的几步」。
     能改的格子鼠标移上去有一圈边框。不能改的人看到的是普通文字，点名称是打开这条子任务。
     最右边：打开详情（一直在），删除（鼠标移到这一行才出现）。 */
  const people = directPeople();
  const row = k => {
    const finished = k.status==='done';
    if(subMode.id===String(k.id) && subMode.mode==='del' && k.can_delete) return `<li class="sub-row is-confirm" data-sub="${k.id}"><span class="sub-ask">${icon('alert')}<span>删除「${esc(k.title)}」？删除后不能恢复。</span></span><button type="button" class="button compact danger" data-action="view-sub-del-yes" data-id="${k.id}">删除</button><button type="button" class="button compact" data-action="view-sub-mode" data-id="">取消</button></li>`;
    const m = member(k.assignee_id);
    const name = k.can_edit
      ? `<span class="ie-host sub-name"><button type="button" class="sub-title sub-cell" data-action="view-cell-edit" data-field="title" data-id="${k.id}" title="点一下改名称">${esc(k.title)}</button></span>`
      : `<span class="sub-name"><button type="button" class="sub-title" data-action="task" data-id="${k.id}">${esc(k.title)}</button></span>`;
    const choices = k.can_delete && m && !state.tasks.some(x=>x.parent_id===k.id) ? (people.some(x=>x.id===m.id) ? people : [m,...people]) : [];
    const owner = choices.length > 1
      ? `<span class="combo sub-combo" data-keep="1"><button type="button" class="combo-btn sub-cell" aria-haspopup="listbox" aria-label="负责人" title="点一下改派">${avatar(m)}<span>${esc(m.name)}</span></button><select class="combo-native" data-combo="1" data-sub-assign="${k.id}" tabindex="-1" aria-hidden="true">${choices.map(x=>`<option value="${x.id}"${x.id===m.id ? ' selected' : ''}>${esc(x.name)} · ${esc(x.team || roles[x.role][0])}</option>`).join('')}</select></span>`
      : `<span class="sub-who">${who(k.assignee_id)}</span>`;
    const due = finished ? '<span class="sub-due"></span>' : k.can_edit
      ? `<span class="ie-host sub-due"><button type="button" class="sub-cell" data-action="view-cell-edit" data-field="due" data-id="${k.id}" title="点一下改截止日期">${dueLabel(k)}</button></span>`
      : `<span class="sub-due">${dueLabel(k)}</span>`;
    const state_ = stepButton(k,['receive']) || (!finished && !k.received_at ? `<span class="wait">未签收</span>${canNudgeTask(k) ? nudgeButton('tasks',k.id,'提醒签收','mini-act is-icon') : ''}` : typeof statusCell==='function' ? statusCell(k) : taskTag(k));
    const acts = `${k.can_delete ? `<button type="button" class="cell-edit" data-action="view-sub-mode" data-id="${k.id}" data-mode="del" aria-label="删除子任务" title="删除子任务">${icon('trash')}</button>` : ''}<button type="button" class="cell-edit sub-go" data-action="task" data-id="${k.id}" aria-label="打开子任务" title="打开子任务">${icon('expand')}</button>`;
    return `<li class="sub-row${finished ? ' is-done' : ''}" data-sub="${k.id}"><button type="button" class="ck-box" data-action="view-check" data-id="${k.id}" data-done="${finished ? 1 : 0}" aria-pressed="${finished}" aria-label="${finished ? '标为未完成' : '标为已完成'}" title="${k.can_update ? (finished ? '标为未完成' : '标为已完成') : '仅负责人可以更新'}"${k.can_update ? '' : ' disabled'}>${icon('check')}</button>${name}${owner}${due}<span class="sub-state">${state_}</span><span class="sub-acts">${acts}</span></li>`;
  };
  // 派给别的小组的人，要先等对方直属上级审批：审批前还不是任务，但发起人要在这里看得到它卡在谁那里。
  const waiting = (state.dispatch_requests || []).filter(r=>r.parent_id===t.id && r.status==='pending').map(r=>`<li class="sub-row is-pending"><span class="sub-clock" aria-hidden="true">${icon('clock')}</span><span class="sub-name"><button type="button" class="sub-title" data-action="dispatch" data-id="${r.id}">${esc(r.title)}</button></span><span class="sub-who">${who(r.assignee_id)}</span><span class="sub-due">${dueText(r.due_at)}</span><span class="sub-state"><span class="wait" title="跨组派发：对方直属上级同意后，任务才会派给负责人">待 ${esc(memberName(r.approver_id))} 审批</span></span><span class="sub-acts"><button type="button" class="cell-edit sub-go" data-action="dispatch" data-id="${r.id}" aria-label="查看申请" title="查看申请">${icon('expand')}</button></span></li>`).join('');
  const meter = kids.length ? `<span class="sub-meter"><b>${done}/${kids.length}</b><span class="dv-bar" aria-hidden="true">${done ? `<i class="f-stamped" style="flex:${done}"></i>` : ''}${kids.length > done ? `<i class="f-rest" style="flex:${kids.length-done}"></i>` : ''}</span></span>` : '';
  const add = can ? subQuickAdd(t) : '';
  const open = can && add ? `<button type="button" class="button compact sub-open" data-action="view-sub-add" data-id="${t.id}">${icon('plus')}添加子任务</button>` : '';
  const none = kids.length ? '' : `<p class="sub-none">${can ? (canRootTask() ? '还没有子任务。可以把这件事拆成几块，各有负责人和截止日期。' : '还没有子任务。可以把这件事拆成几步，各有截止日期。') : '还没有子任务。'}</p>`;
  const note = can ? '' : `<p class="sub-note">${icon('help')}<span>子任务由这条任务的负责人或管理员添加。</span></p>`;
  return `<section class="detail-section sub-section"><h3><span>子任务</span>${meter}${open}</h3><div class="sub-list">${kids.length || waiting ? `<ul>${kids.map(row).join('')}${waiting}</ul>` : none}${add}</div>${note}</section>`;
}
function subFocus(id){
  const input = dialog.querySelector(`.sub-new[data-sub-form="${CSS.escape(String(id))}"] input[name=title]`);
  if(!input) return false;
  input.scrollIntoView({block:'nearest'});
  input.focus();
  return true;
}
// 从表格、卡片上点「添加子任务」：打开这条任务，光标直接落在那一行里。
function subAdd(id){
  const t = fromId(state.tasks,String(id));
  if(!t) return showToast('这条任务已不可见。',true);
  if(!(dialog.open && dialog.dataset.view===`task:${t.id}`)) showTask(t);
  if(!subFocus(t.id)) showToast('子任务由这条任务的负责人或管理员添加。',true);
}
async function subSubmit(form){
  const parentId = form.dataset.subForm, error = form.querySelector('.sub-error');
  const title = form.elements.title.value.trim(), assignee = form.elements.assignee.value, due = form.elements.due.value;
  const max = form.elements.due.max;
  const missing = !title ? ['title','请填写子任务名称。'] : !assignee ? ['assignee','请选择负责人。'] : !due ? ['due','请选择截止日期。'] : max && due > max ? ['due',`截止日期不能晚于父任务的 ${max}。`] : null;
  for(const el of form.querySelectorAll('.is-bad')) el.classList.remove('is-bad');
  if(missing){
    error.textContent = missing[1];
    error.hidden = false;
    form.elements[missing[0]].classList.add('is-bad');
    form.elements[missing[0]].focus();
    return;
  }
  error.hidden = true;
  Object.assign(subDraft,{id:String(parentId),assignee,due});
  const submit = form.querySelector('[type=submit]');
  submit.disabled = true;
  try{
    const out = await api('tasks',{method:'POST',body:{project_id:Number(form.dataset.project),parent_id:Number(parentId),title,description:'',due_at:due,status:'progress',assignee_ids:[Number(assignee)]}});
    state = await api('state');
    todoBaseline = todoMap(state);
    render();
    taskAssigned(out.ids || [],out.request_ids || [],parentId);
    subFocus(parentId);
  }catch(problem){
    if(submit.isConnected) submit.disabled = false;
    error.textContent = problem.message;
    error.hidden = false;
  }
}
document.addEventListener('submit',event=>{
  if(!event.target.matches?.('.sub-new')) return;
  event.preventDefault();
  event.stopImmediatePropagation();
  subSubmit(event.target);
},true);
// 子任务行里选了新的负责人：直接改派，可以撤销。
document.addEventListener('change',event=>{
  const id = event.target.dataset?.subAssign;
  if(!id) return;
  const k = fromId(state.tasks,String(id)), value = Number(event.target.value);
  if(k && value && value!==k.assignee_id) taskEdit(k,'assignee',value,k.assignee_id);
});
/* 派发之后：不弹结果窗，留在原地。子任务回到父任务的面板，新的一行闪一下；一级任务留在当前页，新卡片或新行闪一下。
   提示条写清楚派出了几个、几个要等跨组审批，并带一个「查看」。 */
function flashNew(ids,scope=document){
  let first = null;
  for(const id of ids) for(const el of scope.querySelectorAll(`[data-sub="${id}"], #main [data-action="task"][data-id="${id}"]`)){
    const box = el.closest('.sub-row, tr, .kb-card, .ck-row, .td-card, .ht-row') || el;
    box.classList.add('is-new');
    first ||= box;
    setTimeout(()=>box.classList.remove('is-new'),2600);
  }
  first?.scrollIntoView({block:'nearest',behavior:'smooth'});
}
function toastAction(message,label,run){
  showToast(message);
  if(!label) return;
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'toast-act';
  button.textContent = label;
  button.onclick = () => {toast.hidden = true;run();};
  const close = toast.querySelector('.toast-x');
  if(close) close.before(button); else toast.append(button);
}
function taskAssigned(ids,requestIds,parentId){
  const requests = requestIds.map(id=>fromId(state.dispatch_requests,String(id))).filter(Boolean);
  const parent = parentId ? fromId(state.tasks,String(parentId)) : null;
  // 子任务：直接把面板换回父任务。先关再开的话，关闭事件晚一步才到，会把「现在开着的是哪条任务」清掉，之后从这里点开子任务再关闭就回不到父任务。
  if(parent){showTask(parent);flashNew(ids,dialog);}
  else{closeDialog();flashNew(ids);}
  const noun = parent ? '个子任务' : '个任务';
  const waiting = requests.length ? `${requests.length} 个待 ${[...new Set(requests.map(r=>memberName(r.approver_id)))].join('、')} 审批` : '';
  const message = ids.length ? `已派发 ${ids.length} ${noun}${waiting ? `，${waiting}` : ''}` : waiting;
  if(ids.length && !parent) return toastAction(message,'查看',()=>{const task = fromId(state.tasks,String(ids[0]));if(task) showTask(task);});
  if(!ids.length && requests.length) return toastAction(message,'查看申请',()=>showDispatch(requests[0].id));
  toastAction(message);
}

/* ---------- 表单：缺了什么，就在那一项下面用红字写出来；顶上汇总一句；提交按钮一直可点 ---------- */
function dueQuick(limit){
  const today = dayOf(todayDate()), toFriday = (5-today.getDay()+7)%7;
  const options = [['今天',0],['明天',1],['本周五',toFriday || 7],['一周后',7],['两周后',14]].filter(([label,n],i,list)=>list.findIndex(([,m])=>m===n)===i);
  return `<div class="due-quick" role="group" aria-label="快速选择">${options.map(([label,n])=>{const value = dayKey(addDays(today,n));return `<button type="button" data-due-quick="${value}"${limit && value > limit ? ' disabled' : ''}>${label}</button>`;}).join('')}</div>`;
}
function fieldBox(el){return el.closest('.field, .tf-row') || el;}
function fieldLabel(el){
  const row = el.closest('.tf-row');
  if(row) return `${row.querySelector('legend').textContent} · ${el.getAttribute('aria-label') || ''}`;
  const label = fieldBox(el).querySelector('label, legend');
  return (label?.textContent || el.getAttribute('aria-label') || el.name || '').replace(/\s*\*\s*$/,'').trim();
}
function setFieldError(el,message){
  const box = fieldBox(el);
  box.classList.add('is-invalid');
  let note = box.querySelector(':scope > .field-error');
  if(!note){note = document.createElement('small');note.className = 'field-error';note.setAttribute('role','alert');box.append(note);}
  note.textContent = message;
}
function clearFieldError(box){
  if(!box) return;
  box.classList.remove('is-invalid');
  box.querySelector(':scope > .field-error')?.remove();
  const form = box.closest('form'), summary = form?.querySelector('.form-error');
  if(summary && form.dataset.checked && !form.querySelector('.is-invalid')){summary.hidden = true;delete form.dataset.checked;}
}
function validateForm(form){
  form.querySelectorAll('.is-invalid').forEach(box=>{box.classList.remove('is-invalid');box.querySelector(':scope > .field-error')?.remove();});
  const off = el => el.disabled || el.closest('[hidden]') || el.closest('fieldset:disabled');
  const problems = [];
  for(const el of form.querySelectorAll('input[required],select[required],textarea[required]')){
    if(off(el) || el.type==='file' || String(el.value).trim()) continue;
    const label = fieldLabel(el);
    problems.push([el,label,`${el.tagName==='SELECT' || el.type==='date' ? '请选择' : '请填写'}${el.closest('.tf-row') ? (el.getAttribute('aria-label') || '') : label}`]);
  }
  for(const el of form.querySelectorAll('input[type=date][max]')){
    if(off(el) || !el.value || !el.max || el.value <= el.max) continue;
    problems.push([el,fieldLabel(el),`不能晚于父任务的截止日期 ${el.max}`]);
  }
  if(form.dataset.form==='task' && !form.querySelector('[name=assignee_ids]:checked')) problems.push([form.querySelector('.dispatch-roster'),'负责人','请至少选择一位负责人']);
  const summary = form.querySelector('.form-error');
  if(!problems.length) return true;
  for(const [el,,message] of problems) setFieldError(el,message);
  if(summary){
    summary.hidden = false;
    // 每个项目名各占一个文字节点，英文界面才能逐个翻译。
    summary.innerHTML = `<span>还有 ${problems.length} 项需要补充：</span>${[...new Set(problems.map(([,label])=>label))].map(label=>`<b>${esc(label)}</b>`).join('<span>、</span>')}`;
    form.dataset.checked = '1';
  }
  const first = problems[0][0];
  (first.matches('input,select,textarea') ? first : first.querySelector('input'))?.focus();
  fieldBox(first).scrollIntoView({block:'nearest',behavior:'smooth'});
  return false;
}
// 用自己的校验代替浏览器的气泡提示：先关掉浏览器的，再在提交时检查。
for(const name of ['pointerdown','keydown']) document.addEventListener(name,event=>{
  const form = event.target.closest?.('dialog form[data-form]');
  if(form) form.noValidate = true;
},true);
document.addEventListener('submit',event=>{
  const form = event.target.closest?.('dialog form[data-form]');
  if(form && !validateForm(form)){event.preventDefault();event.stopImmediatePropagation();}
},true);
for(const name of ['input','change']) document.addEventListener(name,event=>{
  const el = event.target;
  if(!el.closest?.('dialog form[data-form]')) return;
  const box = el.closest('.is-invalid');
  if(box && (el.type==='checkbox' ? el.checked : String(el.value).trim())) clearFieldError(box);
  // 截止日期填了过去的日子：不拦，但提醒一句。
  if(el.type==='date' && /^due_at/.test(el.name)){
    const field = fieldBox(el);
    field.querySelector(':scope > .field-warn')?.remove();
    if(el.value && el.value < todayDate()) field.insertAdjacentHTML('beforeend','<small class="field-warn">这个日期已经过了</small>');
  }
});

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
/* 任务里的「审签」：这个任务的图纸从提交到盖章都在这里看、在这里办。
   一份图纸一块：上面是名称和现在该谁动手（轮到我就是「去审签」，轮到别人可以「提醒」）；
   中间是五个环节各由谁负责、过了没有；下面是最近的一步（退回时带上退回意见）。 */
function docSteps(e){
  const steps = [['draft','设计',e.author_id],['checking','标准化',e.checker_id],['reviewing','审核',e.reviewer_id],...(e.approver_id ? [['approving','批准',e.approver_id]] : []),['awaiting_stamp','盖章',e.stamper_id]];
  const at = e.status==='stamped' ? steps.length : e.status==='returned' ? 0 : steps.findIndex(s=>s[0]===e.status);
  return `<ol class="ds-flow" aria-label="审签环节">${steps.map(([key,label,id],i)=>`<li class="${i < at ? 'is-done' : i===at ? (e.status==='returned' ? 'is-back' : 'is-now') : ''}"${i===at ? ' aria-current="step"' : ''}><i aria-hidden="true">${i < at ? icon('check') : ''}</i><b>${label}</b>${typeof personName==='function' ? personName(id,'small') : `<small>${esc(memberName(id))}</small>`}</li>`).join('')}</ol>`;
}
function docLatest(e){
  const last = (state.feed || []).find(f=>f.kind===(e.pack ? 'set' : 'drawing') && f.ref===e.id);
  if(!last) return '';
  return `<p class="dx-last">${typeof personName==='function' ? personName(last.actor_id,'b') : `<b>${esc(memberName(last.actor_id))}</b>`}<span>${typeof feedVerb==='function' ? feedVerb(last) : ''}</span>${typeof ago==='function' ? ago(last.created_at) : ''}${last.note && last.action==='returned' ? `<q class="fd-note">${esc(last.note)}</q>` : ''}</p>`;
}
// 一份图纸一块：任务里和计划步骤里用的是同一块。
// 图纸的第一页缩略图：转换好了才有。图纸包用包里第一张转换好的图纸。
function docPreview(e){
  const ready = d => d.version > 0 && d.pdf_state==='ready' && d.pdf_pages > 0;
  const d = e.pack ? state.drawings.find(item=>item.set_id===e.id && ready(item)) : ready(e) ? e : null;
  return d ? `<span class="dx-pre"><img src="/api/drawings/${encodeURIComponent(d.id)}/versions/${encodeURIComponent(d.version)}/pages/1?r=${encodeURIComponent(d.sign_rev || '')}" loading="lazy" decoding="async" alt=""></span>` : '';
}
function docBlock(e){
  const uid = state.user.id, mine = holdersOf(e).includes(uid) && e.status!=='stamped';
  const open = `data-action="${e.pack ? 'package' : 'drawing'}" data-id="${e.id}"`;
  const act = mine ? `<button type="button" class="button primary compact" ${open}>${e.status==='draft' ? '去提交' : e.status==='returned' ? '去修改' : `去${FLOW_LABEL[e.status]}`}</button>` : canNudgeDoc(e) ? nudgeButton(e.pack ? 'sets' : 'drawings',e.id,'提醒') : '';
  return `<li class="dx${e.status==='returned' ? ' is-back' : ''}"><div class="dx-head"><button type="button" class="dx-open" ${open}>${docPreview(e) || `<span class="type ${e.pack ? 'pack' : 'sheet'}">${icon(e.pack ? 'folder' : 'file')}</span>`}<span class="doc-title">${esc(e.title)}</span><span class="mono doc-key">${e.pack ? `${e.count} 张` : esc(e.code)}</span></button><span class="doc-state">${docState(e)}</span>${['stamped','draft'].includes(e.status) ? '' : waitChip(e)}${act}</div>${docSteps(e)}${docLatest(e)}</li>`;
}
function docMeter(docs){
  const sealed = docs.filter(e=>e.status==='stamped').length;
  return docs.length ? `<span class="sub-meter"><b>${sealed}/${docs.length}</b><span class="dv-bar" aria-hidden="true">${sealed ? `<i class="f-stamped" style="flex:${sealed}"></i>` : ''}${docs.length > sealed ? `<i class="f-rest" style="flex:${docs.length-sealed}"></i>` : ''}</span></span>` : '';
}
// 还没归到任何任务或计划步骤的图纸。
function docLoose(e){return !e.task_id && !e.plan_card_id;}
function taskDocsSection(t){
  const docs = taskDocs(t).sort(byWait), p = project(t.project_id), uid = state.user.id;
  const can = canDraw() && p?.status!=='closed' && t.status!=='done' && (isAdmin() || [t.assignee_id,t.created_by].includes(uid));
  if(!docs.length && !can) return '';
  const block = docBlock;
  // 第三个入口：项目里已经有、还没挂到任何任务名下的图纸，可以直接关联过来。
  const loose = can ? flowUnits().filter(e=>e.project_id===t.project_id && docLoose(e)).sort((a,b)=>String(a.title).localeCompare(String(b.title),'zh-CN')) : [];
  const attach = loose.length ? `<details class="menu tl-menu"><summary class="button compact" title="把项目里已有的图纸挂到这个任务名下">${icon('link')}<span>关联已有图纸</span></summary><div class="menu-list" role="menu">${loose.slice(0,40).map(e=>`<button type="button" class="menu-item" role="menuitem" data-action="view-doc-link" data-kind="${e.pack ? 'sets' : 'drawings'}" data-id="${e.id}" data-task="${t.id}"><i class="ty ${e.pack ? 'pack' : 'sheet'}" aria-hidden="true"></i><span>${esc(e.title)}</span><span class="mono tl-code">${e.pack ? `${e.count} 张` : esc(e.code)}</span></button>`).join('')}</div></details>` : '';
  const add = can ? `<div class="doc-add"><button type="button" class="button compact" data-action="drawing-batch" data-project="${t.project_id}" data-task="${t.id}">${icon('upload')}上传图纸包</button><button type="button" class="button compact" data-action="new-drawing" data-project="${t.project_id}" data-task="${t.id}">${icon('file')}新建单张图纸</button>${attach}</div>` : '';
  const lead = docs.length ? '' : `<p class="dx-none">传到这个任务名下的图纸，审签进度记在这里。全部盖章后任务自动完成。</p>`;
  return `<section class="detail-section dx-section"><h3><span>图纸审签</span>${docMeter(docs)}</h3>${lead}${docs.length ? `<ul class="dx-list">${docs.map(block).join('')}</ul>` : ''}${add}</section>`;
}
/* 上传图纸包、新建单张图纸的表单里的「归到」：这份图纸算哪项工作的。
   可以归到计划里的一个图纸步骤，也可以归到一个任务，只归一处。归过去以后，图纸全部盖章，那项工作自动完成。
   计划步骤只列所选项目里自己能推进、还没完成的；任务只列自己负责或派发、还没完成的。 */
let linkedTask = '';
function setTaskLink(id){linkedTask = id ? String(id) : '';}
function taskLinkField(){return selectField('task_id','归到',option('','不关联'));}
function bindTaskLink(){
  const form = dialog.querySelector('form'), select = form?.elements.task_id, proj = form?.elements.project_id;
  if(!select || !proj) return;
  const uid = state.user.id;
  const fill = () => {
    const list = proj.value ? state.tasks.filter(t=>String(t.project_id)===String(proj.value) && (String(t.id)===linkedTask || t.status!=='done' && (isAdmin() || t.assignee_id===uid || t.created_by===uid))).sort(byDue) : [];
    // 没有指定任务时：这个项目里派给我的未完成任务只有一条，就先选上（多半就是为它出的图），可以改成不关联。
    const mine = list.filter(t=>t.assignee_id===uid && t.status!=='done');
    const steps = proj.value && typeof planLinkable==='function' ? planLinkable(Number(proj.value),linkedTask) : [];
    const pick = linkedTask || (mine.length===1 && !steps.length ? String(mine[0].id) : '');
    const group = (label,items) => {const g = document.createElement('optgroup');g.label = typeof planT==='function' ? planT(label) : label;g.append(...items);return g;};
    select.replaceChildren(new Option('不关联',''),
      ...(steps.length ? [group('计划步骤',steps.map(c=>new Option(`${planTitle(c)}${c.owner_id != null ? ` · ${memberName(c.owner_id)}` : ''}`,`s:${c.id}`,false,`s:${c.id}`===pick)))] : []),
      ...(list.length ? [group('我的任务',list.map(t=>new Option(`${t.title} · ${memberName(t.assignee_id)}`,t.id,false,String(t.id)===pick)))] : []));
    const box = select.closest('.field');
    box.hidden = !list.length && !steps.length;
    if(!box.querySelector('small')) box.insertAdjacentHTML('beforeend','<small>归到计划步骤或任务后，图纸全部盖章，它就自动完成。</small>');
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
  dialog.querySelector('#dialog-title')?.insertAdjacentHTML('beforebegin',taskKeyHtml(t));
  dialog.querySelector('.dialog-head [data-action="close"]')?.insertAdjacentHTML('beforebegin',`<button type="button" class="button icon tk-link" data-action="view-copy-link" data-id="${t.id}" aria-label="复制链接" title="复制链接">${icon('link')}</button>`);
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
    ['任务',pick(state.tasks,t=>matches(q,t.title,taskKey(t),memberName(t.assignee_id)),t=>({action:'task',id:t.id,symbol:'task',title:t.title,sub:`${taskKey(t)} · ${projectName(t.project_id)}`}))],
    ['图纸',[...pick(packages(),s=>matches(q,s.name),s=>({action:'package',id:s.id,symbol:'folder',title:s.name,sub:projectName(s.project_id)})),
      ...pick(state.drawings.filter(d=>!d.set_id),d=>matches(q,d.code,d.title),d=>({action:'drawing',id:d.id,symbol:'file',title:d.title,sub:d.code}))].slice(0,6)],
    ['成员',pick(state.members,m=>matches(q,m.name,m.team),m=>({action:'view-person',id:m.id,symbol:'user',title:m.name,sub:m.team || roles[m.role]?.[0] || ''}))],
    // 标准资料：包里自带的项目资料模板，点了到标准图库里定位到这个文件。
    ['标准资料',typeof lib==='object' && lib.files ? pick(lib.files,f=>matches(q,f.path),f=>({action:'view-lib-find',id:f.path,symbol:'book',title:f.path.slice(f.path.lastIndexOf('/')+1),sub:f.path.includes('/') ? f.path.slice(0,f.path.indexOf('/')) : ''})) : []]
  ].filter(([,list])=>list.length);
  if(!groups.length) return `<p class="qf-none">没有匹配的结果</p>`;
  return groups.map(([label,list])=>`<section><h3>${label}</h3>${list.map(e=>`<button type="button" class="qf-item" data-action="${e.action}" data-id="${esc(e.id)}">${icon(e.symbol)}<span class="qf-title">${esc(e.title)}</span><span class="qf-sub">${esc(e.sub)}</span></button>`).join('')}</section>`).join('');
}
function closeFind(clear=false){
  document.querySelector('.qf-pop')?.remove();
  if(clear){const input = document.querySelector('[data-quick-find]');if(input) input.value = '';}
}
function openFind(input){
  if(typeof libLoad==='function') libLoad();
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
  input.focus();
});

/* ---------- 侧栏里的项目（Jira 侧栏的 Spaces）：一行「项目」通向项目列表，下面是进行中的项目，最紧急的在前，各带自己的方块标 ---------- */
/* ---------- 侧栏由自己安排 ----------
   每个人在这台电脑上决定侧栏里放哪些入口、按什么顺序（存在浏览器里，按账号分开）：
   · 「自定义侧栏」里拖动或者用上下箭头调顺序，用开关隐藏或恢复；首页不能隐藏。
   · 「项目」下面要不要列出进行中的项目，也是这里的一个开关（以前是侧栏里的一个小箭头）。
   隐藏只是不在侧栏里占地方，页面还在：搜索、首页上的链接照样能到。 */
function sidePrefs(){
  return uiPref('nav') || {};
}
function sidePrefsSave(prefs){
  uiPrefSet('nav',prefs);
}
function sideAvailable(){
  return ['overview','tasks','drawings','projects',...(canViewDirectory() ? ['members'] : []),...(canSearchGeneral() || typeof libView==='function' ? ['general'] : []),'contracts'];
}
// 全部入口按自己排的顺序（新出现的入口排在最后）；hidden 是被隐藏的那些。
function sideOrder(available=sideAvailable()){
  // 默认排法（第四十版把任务挪到项目前面）：首页、任务、项目三个最常用的在上面，一条分隔线（'-'），其余的在下面；图纸库默认不放（在这里可以加回来）。
  const all = [...available,'-'];
  const prefs = sidePrefs(), saved = (prefs.order || []).filter(key=>all.includes(key));
  // 第五十五版：「计划」不再是侧栏里单独的一项，它是「项目」页上的进度表、人员、卡点三个页签。
  const main = ['overview','tasks','projects'].filter(key=>available.includes(key));
  const order = saved.length ? [...saved,...all.filter(key=>!saved.includes(key))] : [...main,'-',...available.filter(key=>!main.includes(key))];
  const hidden = new Set((prefs.hidden || ['drawings']).filter(key=>key!=='overview' && all.includes(key)));
  return {order,hidden};
}
function sideProjectsOpen(){
  const prefs = sidePrefs();
  if(typeof prefs.projects==='boolean') return prefs.projects;
  try{return localStorage.getItem('desk.sideProjects')!=='closed';}catch{return true;}
}
function sideNavHtml(link,available){
  const {order,hidden} = sideOrder(available);
  let html = '', run = [];
  const flush = () => {if(run.length){html += `<nav class="lk-nav" aria-label="导航">${run.map(link).join('')}</nav>`;run = [];}};
  for(const key of order){
    if(hidden.has(key)) continue;
    if(key==='-'){flush();if(html && !html.endsWith('<hr class="lk-div">')) html += '<hr class="lk-div">';}
    else if(key==='projects'){flush();html += sideProjects();}
    else run.push(key);
  }
  flush();
  if(html.endsWith('<hr class="lk-div">')) html = html.slice(0,-'<hr class="lk-div">'.length);
  return `${html}<button type="button" class="lk-link lk-act lk-custom" data-action="view-side-custom" title="自定义侧栏">${icon('settings')}<span>自定义侧栏</span></button>`;
}
function sideCustomizeHtml(){
  const {order,hidden} = sideOrder();
  const rows = order.map((key,i)=>{
    const on = !hidden.has(key), fixed = key==='overview', line = key==='-';
    return `<li class="sn-row${on ? '' : ' is-off'}${line ? ' is-line' : ''}" data-key="${key}"><span class="sn-grip" aria-hidden="true" title="拖动调整顺序">${icon('grip')}</span>${line ? '<span class="sn-rule" aria-hidden="true"></span><span class="sn-name">分隔线</span>' : `<span class="sn-ico">${icon(nav[key][1])}</span><span class="sn-name">${nav[key][0]}</span>`}<span class="sn-move"><button type="button" class="button icon compact" data-action="view-side-move" data-id="${key}" data-dir="-1" aria-label="上移" title="上移"${i ? '' : ' disabled'}>${icon('down')}</button><button type="button" class="button icon compact" data-action="view-side-move" data-id="${key}" data-dir="1" aria-label="下移" title="下移"${i < order.length-1 ? '' : ' disabled'}>${icon('down')}</button></span><label class="sn-switch" title="${fixed ? '首页一直显示' : on ? '在侧栏里显示' : '已隐藏'}"><input type="checkbox" data-side-show="${key}"${on ? ' checked' : ''}${fixed ? ' disabled' : ''}><span>显示</span></label></li>`;
  }).join('');
  return `<div class="sn"><p class="sn-hint">拖动调整顺序，用开关隐藏不常用的入口。分隔线上面放最常用的。设置跟着你的账号走。</p><ul class="sn-list">${rows}</ul><label class="sn-opt"><input type="checkbox" data-side-projects${sideProjectsOpen() ? ' checked' : ''}><span>在「项目」下面列出进行中的项目</span></label></div>`;
}
function sideCustomize(){
  openDialog('自定义侧栏',sideCustomizeHtml(),{footer:`<button type="button" class="button" data-action="view-side-reset">恢复默认</button>${btn('关闭','close',{primary:true})}`});
  dialog.classList.add('sn-dialog');
  if(typeof markDialog==='function') markDialog('sidenav','1');
}
function sideApply(change,focus=''){
  const {order,hidden} = sideOrder(), prefs = {...sidePrefs(),order,hidden:[...hidden]};
  change(prefs);
  sidePrefsSave(prefs);
  render();
  const box = dialog.open && dialog.querySelector('.sn');
  if(box) box.outerHTML = sideCustomizeHtml();
  if(focus) dialog.querySelector(focus)?.focus({preventScroll:true});
}
function sideMove(key,to){
  sideApply(prefs=>{
    const from = prefs.order.indexOf(key);
    if(from < 0) return;
    prefs.order.splice(from,1);
    prefs.order.splice(Math.max(0,Math.min(prefs.order.length,to)),0,key);
  });
}
document.addEventListener('change',event=>{
  const key = event.target.dataset?.sideShow;
  if(key) return sideApply(prefs=>{prefs.hidden = event.target.checked ? prefs.hidden.filter(k=>k!==key) : [...new Set([...prefs.hidden,key])];},`[data-side-show="${key}"]`);
  if(event.target.matches?.('[data-side-projects]')) sideApply(prefs=>{prefs.projects = event.target.checked;},'[data-side-projects]');
});
function sideProjects(){
  const open = state.projects.filter(p=>p.status!=='closed');
  const here = projectCtx(), onList = (navPage()==='projects' && !here) || navPage()==='plan';
  const rank = p => typeof projectUrgency==='function' ? projectUrgency(p) : 0;
  const shown = sideProjectsOpen();
  // 要不要在「项目」下面列出进行中的项目，在「自定义侧栏」里定。不列的时候只留「项目」这一行；正在看某个项目时，这个项目那一行还留着，知道自己在哪。
  let list = shown ? [...open].sort((x,y)=>rank(y)-rank(x) || String(x.due_at || '9999').localeCompare(String(y.due_at || '9999'))).slice(0,6) : [];
  const current = here && !list.some(p=>String(p.id)===here) ? fromId(state.projects,here) : null;
  if(current) list.push(current);
  const row = p => `<div class="lk-row"><a class="lk-link lk-proj" href="#projects/project/${p.id}" data-project="${p.id}" aria-label="${esc(p.name)}"${String(p.id)===here ? ' aria-current="page"' : ''}>${projectTile(p,'sm')}<span>${esc(p.name)}</span></a>${canRootTask() ? `<button type="button" class="lk-add" data-action="new-task" data-project="${p.id}" title="派发任务" aria-label="在 ${esc(p.name)} 派发任务">${icon('plus')}</button>` : ''}</div>`;
  return `<nav class="lk-nav lk-projects${shown ? '' : ' is-folded'}" aria-label="项目"><div class="lk-sec"><a class="lk-link" href="#projects" title="项目"${onList ? ' aria-current="page"' : here ? ' data-within="1"' : ''}>${icon('folder')}<span>项目</span><b class="lk-count">${open.length}</b></a>${canProject() ? `<button type="button" class="lk-secbtn" data-action="new-project" aria-label="新建项目" title="新建项目">${icon('plus')}</button>` : ''}</div>${list.map(row).join('')}${shown && open.length > list.length ? `<a class="lk-link lk-all" href="#projects"><span>全部 ${open.length} 个项目</span></a>` : ''}${shown && !open.length ? '<p class="lk-none">暂无项目</p>' : ''}</nav>`;
}

/* ---------- 项目弹窗：点项目先看概况，要细看再点右上角的展开按钮进项目页 ----------
   里面是项目经理最先要知道的几件事：四个数（任务、图纸、在审、截止）、卡在哪（等得最久的几件图纸，在谁手里）、
   接下来要到期的任务、每个人手上的量。普通成员看到的是同一个弹窗，数据范围是自己看得到的那部分。 */
function taskRowHtml(t){
  return `<li><button type="button" class="ht-row" data-action="task" data-id="${t.id}"><i class="ty${t.parent_id != null ? ' sub' : ''}" aria-hidden="true"></i><span class="ht-text"><span class="ht-title">${esc(t.title)}</span><span class="ht-sub">${taskKey(t)} · ${esc(projectName(t.project_id))}</span></span><span class="ht-due">${t.status==='done' ? tag(taskStatus,'done') : dueLabel(t)}</span>${member(t.assignee_id) ? `<span class="pc-face" title="${esc(memberName(t.assignee_id))}">${avatar(member(t.assignee_id))}</span>` : '<span></span>'}</button></li>`;
}
function projectPeek(p){
  const tasks = state.tasks.filter(t=>t.project_id===p.id);
  const open = tasks.filter(t=>t.status!=='done').sort((x,y)=>Number(isLate(y))-Number(isLate(x)) || byDue(x,y));
  const stuck = flowUnits().filter(e=>e.project_id===p.id && inFlight(e)).sort(byWait);
  const people = allocationRows(p);
  const active = p.status!=='closed';
  // 和项目卡片一样讲计划：走到哪一步、谁负责、哪天到期。按任务类型数的那一行和计划的步骤重复，不再放。
  const strip = typeof planStrip==='function' && planReady(p.id) ? planStrip(p) : null;
  const unit = e => `<li><button type="button" class="pk-unit" data-action="${e.pack ? 'package' : 'drawing'}" data-id="${e.id}"><i class="ty ${e.pack ? 'pack' : 'sheet'}" aria-hidden="true"></i><span class="ht-text"><span class="ht-title">${esc(e.title)}</span><span class="ht-sub">${FLOW_LABEL[e.status]} · ${esc(holdersOf(e).filter(id=>id != null).map(memberName).join('、') || '—')}</span></span>${waitChip(e)}</button></li>`;
  const person = r => `<li class="pk-person"><button type="button" class="pk-who" data-action="view-person" data-id="${r.id}" data-project="${p.id}" title="看这个人的任务"${member(r.id) ? '' : ' disabled'}>${who(r.id)}</button><span class="pk-nums"><span>进行中 <b>${r.pending+r.progress}</b></span>${r.late ? `<span class="wait stall">逾期 ${r.late}</span>` : ''}${r.held ? `<span>在手图纸 <b>${r.held}</b></span>` : ''}</span></li>`;
  const block = (title,count,body,none) => `<section class="pk-block"><h3><span>${title}</span>${count ? `<b>${count}</b>` : ''}</h3>${body || `<p class="pk-none">${none}</p>`}</section>`;
  const html = `${p.description ? `<p class="pp-desc">${esc(p.description)}</p>` : ''}${projectFacts(p,true)}${strip ? `<section class="pk-pipe pk-plan"><h3><span>设计计划</span></h3>${strip.bar}${strip.now}</section>` : ''}<div class="pk">
    ${block('近期任务',open.length,open.length ? `<ul class="pk-list">${open.slice(0,5).map(taskRowHtml).join('')}</ul>` : '','暂无未完成的任务')}
    <div class="pk-col">${block('在审图纸',stuck.length,stuck.length ? `<ul class="pk-list">${stuck.slice(0,5).map(unit).join('')}</ul>` : '','无在审图纸')}</div></div>`;
  const footer = `${active && canRootTask() ? `<button type="button" class="button" data-action="new-task" data-project="${p.id}">${icon('plus')}派发任务</button>` : ''}${active && canDraw() ? `<button type="button" class="button" data-action="drawing-batch" data-project="${p.id}">${icon('upload')}上传图纸包</button>` : ''}<button type="button" class="button primary" data-action="view-project-open" data-id="${p.id}">${icon('expand')}打开项目页</button>`;
  openDialog(p.name,html,{wide:true,footer});
  dialog.classList.add('peek');
  const title = dialog.querySelector('#dialog-title');
  title.insertAdjacentHTML('beforebegin',projectTile(p,'lg'));
  title.insertAdjacentHTML('afterend',`<span class="mono pk-code">${esc(p.code)}</span>${tag(projectStatus,p.status)}<button type="button" class="button icon pk-open" data-action="view-project-open" data-id="${p.id}" aria-label="打开项目页" title="打开项目页">${icon('expand')}</button>`);
  if(typeof markDialog==='function') markDialog('project',p.id);
}

/* ---------- 这几块的操作（由 views.js 的 viewAction 先交到这里） ---------- */
function pageAction(button,action,id){
  if(typeof dashAction==='function' && dashAction(button,action,id)) return true;
  switch(action){
    case 'ptab': viewState.ptab = id;viewState.ganttLeft = null;render();document.querySelector(`.pp-tabs [data-id="${id}"]`)?.focus({preventScroll:true});document.querySelector('.pp-tabrow')?.nextElementSibling?.classList.add('is-switch');return true;
    case 'group': viewState.group = id;render();return true;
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
    case 'side-custom': sideCustomize();return true;
    case 'side-move': {const {order} = sideOrder();sideMove(id,order.indexOf(id)+Number(button.dataset.dir));dialog.querySelector(`.sn-row[data-key="${id}"] [data-dir="${button.dataset.dir}"]:not(:disabled), .sn-row[data-key="${id}"] [data-dir]:not(:disabled)`)?.focus({preventScroll:true});return true;}
    case 'side-reset': sidePrefsSave({});try{localStorage.removeItem('desk.sideProjects');}catch{/* 同上 */}render();{const box = dialog.querySelector('.sn');if(box) box.outerHTML = sideCustomizeHtml();}return true;
    case 'side-toggle': {
      // 窄窗口里这个按钮是侧栏的开关：点一下钉住，再点收起。
      if(typeof sideNarrow==='function' && sideNarrow()){sideFlySet(!(sideFly.open && sideFly.pinned),true);return true;}
      // 收起后只留一列图标；记在本机，下次打开还是这个状态。
      const shell = document.querySelector('.shell.lk'), rail = !shell?.classList.contains('is-rail');
      shell?.classList.toggle('is-rail',rail);
      button.setAttribute('aria-pressed',String(!rail));
      try{localStorage.setItem('desk.side',rail ? 'rail' : 'open');}catch{/* 记不住也不影响使用 */}
      return true;
    }
    case 'copy-link': {
      const url = `${location.origin}${location.pathname}#projects/task/${id}`;
      (navigator.clipboard?.writeText(url) || Promise.reject()).then(()=>showToast('链接已复制'),()=>showToast(url));
      return true;
    }
    case 'help': showHelp();return true;
    case 'tour': closeDialog();if(navPage()!=='overview'){tour.pending = true;go('overview');} else startTour();return true;
    case 'tour-next': tourGo(tour.at+1);return true;
    case 'tour-back': tourGo(tour.at-1);return true;
    case 'tour-end': endTour();return true;
    case 'projects-view': try{localStorage.setItem('desk.projectsView',id==='list' ? 'list' : 'cards');}catch{/* 存不了就只在这一次有效 */}render();return true;
    case 'project-open': closeDialog();if(location.hash===`#projects/project/${id}`) render(); else location.hash = `#projects/project/${id}`;return true;
    case 'who': {
      const f = filters[button.dataset.page || 'tasks'];
      f.who = String(f.who || '')===String(id) ? '' : id;
      render();
      return true;
    }
    case 'sub-toggle': {
      if(viewState.openSubs.has(id)) viewState.openSubs.delete(id); else viewState.openSubs.add(id);
      updateResults(button.dataset.page || 'tasks');
      return true;
    }
    case 'task-step': taskStep(id,button.dataset.step,button);return true;
    case 'home-weeks': board.week = Number(id) ? (board.week || 0)+Number(id) : 0;renderHomeWeeks();return true;
    case 'home-day': {
      const list = board.days.get(id) || [];
      openDialog(id,`<ul class="cal-daylist">${list.map(e=>`<li>${typeof calItem==='function' ? calItem(e) : `<button type="button" class="cal-item ${e.tone}" data-action="${e.action}" data-id="${e.id}">${e.symbol ? icon(e.symbol) : ''}<span>${esc(e.title)}</span></button>`}</li>`).join('')}</ul>`,{footer:btn('关闭','close')});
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
    if(typeof dismissDialog==='function') dismissDialog(); else closeDialog();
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

/* ---------- 引导与帮助 ----------
   第一次进首页，依次指给新用户看五个地方（搜索与新建、导航、项目、待我处理、帮助入口），每步一句话，可以随时跳过。
   顶栏的问号里有：快捷键、任务怎么流转（谁做哪一步）、图纸怎么审签，以及「再看一遍引导」。 */
const TOUR = [
  ['.lk-mid','搜索与新建','按 / 搜索项目、任务、图纸；派发任务和上传图纸都在「新建」里。'],
  ['.lk-side','导航','页面和进行中的项目都在这里。顺序和显示哪些，点最下面的「自定义侧栏」来定。'],
  ['.home-projects','项目','一张卡片一个项目：任务完成多少、图纸盖了几张、现在卡在谁手里。点开看概况。'],
  ['.home-work','待我处理','下一步在你这里的事。多数可以直接点右边的按钮办完。'],
  ['.lk-help','随时再看','快捷键、任务流转和这段引导都在问号里。']
];
const tour = {at:-1, pending:false};
function tourSeen(){try{return localStorage.getItem('desk.tour')==='done';}catch{return true;}}
function maybeTour(){
  if(tour.at >= 0) return;
  if(tour.pending || !tourSeen()){tour.pending = false;setTimeout(()=>{if(navPage()==='overview' && !dialog.open) startTour();},500);}
}
function startTour(){tourGo(0);}
function endTour(){
  tour.at = -1;
  document.querySelector('.tour')?.remove();
  try{localStorage.setItem('desk.tour','done');}catch{/* 记不住就下次再出现一次 */}
}
function tourGo(index){
  if(index >= TOUR.length) return endTour();
  const [selector,title,text] = TOUR[Math.max(0,index)];
  const target = document.querySelector(selector);
  if(!target || !target.offsetParent && getComputedStyle(target).position!=='fixed'){tour.at = index;return index+1 < TOUR.length ? tourGo(index+1) : endTour();}
  tour.at = Math.max(0,index);
  target.scrollIntoView({block:'nearest'});
  let box = document.querySelector('.tour');
  if(!box){box = document.createElement('div');box.className = 'tour';document.body.append(box);}
  const r = target.getBoundingClientRect(), pad = 6;
  const hole = {left:Math.max(4,r.left-pad),top:Math.max(4,r.top-pad),width:Math.min(innerWidth-8,r.width+pad*2),height:Math.min(innerHeight-8,r.height+pad*2)};
  box.innerHTML = `<i class="tour-hole" style="left:${hole.left}px;top:${hole.top}px;width:${hole.width}px;height:${hole.height}px"></i><section class="tour-card" role="dialog" aria-label="${title}"><p class="tour-step">${tour.at+1} / ${TOUR.length}</p><h3>${title}</h3><p>${text}</p><footer><button type="button" class="text-button" data-action="view-tour-end">跳过</button><span>${tour.at ? `<button type="button" class="button" data-action="view-tour-back">上一步</button>` : ''}<button type="button" class="button primary" data-action="view-tour-next">${tour.at+1===TOUR.length ? '知道了' : '下一步'}</button></span></footer></section>`;
  const card = box.querySelector('.tour-card'), w = card.offsetWidth, h = card.offsetHeight;
  // 卡片放在目标的下方；放不下就放右边或上方。
  let left = hole.left, top = hole.top+hole.height+12;
  if(top+h > innerHeight-8){top = hole.top-h-12;}
  if(top < 8){top = Math.max(8,Math.min(innerHeight-h-8,hole.top));left = hole.left+hole.width+12;}
  card.style.left = `${Math.max(8,Math.min(innerWidth-w-8,left))}px`;
  card.style.top = `${Math.max(8,top)}px`;
  card.querySelector('.button.primary').focus({preventScroll:true});
}
document.addEventListener('keydown',event=>{
  if(tour.at < 0) return;
  if(event.key==='Escape'){event.preventDefault();endTour();}
  if(event.key==='ArrowRight'){event.preventDefault();tourGo(tour.at+1);}
  if(event.key==='ArrowLeft' && tour.at){event.preventDefault();tourGo(tour.at-1);}
});
window.addEventListener('resize',()=>{if(tour.at >= 0) tourGo(tour.at);});
window.addEventListener('hashchange',()=>{if(tour.at >= 0 && !tour.pending) endTour();});
function showHelp(){
  const key = (keys,label) => `<li><span>${label}</span><span class="hp-keys">${keys.map(k=>`<kbd>${k}</kbd>`).join('')}</span></li>`;
  const flow = steps => `<ol class="hp-flow">${steps.map(([name,who])=>`<li><b>${name}</b><small>${who}</small></li>`).join('')}</ol>`;
  // 演示环境：列出几个内容多少不同的样例人员，点一下就换成这个人，用来看各种情形下页面的样子。
  const scenes = session.demo ? [[27,'还没有任何工作的新成员'],[28,'只参与一个项目的成员'],[13,'参与两个项目的成员'],[24,'参与三个项目的成员'],[18,'参与六个项目的设计人'],[2,'带十二个项目的组长'],[1,'看得到全部项目的超级管理员']].filter(([id])=>session.demoUsers?.some(m=>m.id===id)) : [];
  const scene = ([id,label]) => `<li><span>${label}</span><button type="button" class="button compact" data-action="demo-login" data-id="${id}"${id===state.user.id ? ' disabled' : ''}>${esc(session.demoUsers.find(m=>m.id===id).name)}</button></li>`;
  openDialog('使用帮助',`<div class="hp">${scenes.length ? `<section><h3>样例场景</h3><p class="hp-note">演示环境里可以直接换成下面的人，看内容多和内容少时页面各是什么样子。</p><ul class="hp-list hp-scenes">${scenes.map(scene).join('')}</ul></section>` : ''}
    <section><h3>任务怎么流转</h3>${flow([['派发','组长或管理员'],['签收','负责人'],['进行中','负责人'],['完成','负责人']])}<p class="hp-note">派发人可以把已完成的任务退回重做；有子任务没完成时，上级任务不能完成。</p></section><section><h3>系统自动做的事</h3><ol class="hp-tips"><li>图纸挂到一条还没开始的任务上，任务变成进行中。</li><li>图纸提交后，依次出现在每位审签人的「待我处理」里，不另建任务。</li><li>图纸被退回，回到设计人手里，任务显示「图纸被退回」。</li><li>任务名下的图纸全部盖章，任务自动完成。</li><li>子任务开始，上级任务跟着开始。</li><li>跨组派发经对方直属上级同意后，任务才建出来。</li></ol></section><section><h3>图纸放在哪里</h3><ul class="hp-tips"><li>每张图纸、每个图纸包都属于一个项目，上传时选定。项目决定由谁审核、批准和盖章。</li><li>还可以挂到这个项目的一条任务上（可选），之后在图纸页顶上可以改。</li><li>从项目页或任务页点上传，项目和任务会自动填好。</li><li>新建单张图纸时可以直接选文件，建好就提交审签。</li></ul></section><section><h3>派发、子任务和修改</h3><ul class="hp-tips"><li>加子任务：打开任务，在清单最下面一行填名称、负责人和截止日期，按回车。</li><li>谁可以加：负责人和管理员。普通成员只能拆给自己。</li><li>改：在子任务清单里直接点名称、负责人、截止日期或状态。派发人和管理员可以改。</li><li>删：派发人和管理员可以删除没完成、下面没有子任务和图纸的任务。</li><li>跨组派发：派给别的小组的人，要先经对方直属上级同意，结果会通知你。</li><li>子任务的截止日期不能晚于父任务；子任务全部完成后，父任务才能完成。</li></ul></section>
    <section><h3>图纸怎么审签</h3>${flow([['设计','设计人上传'],['标准化','标准化人'],['审核','审核人与会签人'],['批准','批准人与会签人'],['盖章','盖章人']])}</section>
    <section><h3>谁可以改什么</h3><ul class="hp-list hp-who"><li><span>任务的名称、说明、截止日期</span><b>派发人、管理员</b></li><li><span>任务的状态（签收、开始、完成）</span><b>负责人、管理员</b></li><li><span>把已完成的任务退回重做</span><b>派发人、管理员</b></li><li><span>把图纸关联到任务，或取消关联</span><b>设计人、任务负责人或派发人</b></li><li><span>在图纸上批注，通过或退回</span><b>当前环节的审签人</b></li><li><span>提醒对方</span><b>任务派发人、图纸的设计人和审签人</b></li></ul><p class="hp-note">能改的地方，鼠标移上去会出现一支笔；不能改的地方，鼠标停一下会写明谁能改。</p></section>
    <section><h3>任务和图纸怎么配合</h3><ul class="hp-tips"><li>任务是要做的事，图纸是做出来的东西。图纸属于项目，可以挂在一个任务名下。</li><li>要你动手的事都在「待我处理」：派给你的任务和等你审签的图纸。</li><li>计划里有负责人和完成日期的步骤，会自动出现在负责人的任务里。</li><li>每一步的图纸和文件都放在这一步里；部门的标准资料在「标准图库」。</li><li>挂图纸：在任务里上传，在任务里点「关联已有图纸」，或在图纸页顶上选任务。</li><li>审签在图纸页里做：在图上批注，再点「审签通过」或「退回修改」。</li></ul></section>
    <section><h3>几个省事的用法</h3><ul class="hp-tips"><li>点任何一个人名，看这个人手上的任务、参与的项目和在手图纸。</li><li>鼠标停在人名、项目或图纸上，会出一张小卡片，不用点进去。</li><li>侧栏收起后，鼠标移到图标上可以看到任务、图纸和项目。</li><li>换项目封面：在项目页把鼠标移到顶上的图片，点「更换封面」。</li><li>在一个弹窗里又打开了别的，关掉后会回到上一个，不会全部关掉。</li><li>拖动侧栏里的项目可以调整顺序，页签也可以拖。</li><li>改错了：点通知上的「撤销」，或按 Ctrl+Z。</li><li>任务表格：点列名排序，点箭头收起子任务；甘特图里拖条形右端改截止日期。</li><li>对方还没签收任务，或者图纸在某个环节停住了，点「提醒」给对方发一条通知，一天一次。</li><li>图纸传到任务名下，审签进度就记在任务里；最后一张盖章后，任务自动完成。</li></ul></section>
    <section><h3>快捷键</h3><ul class="hp-list">${key(['/'],'搜索')}${key(['J','K'],'任务详情里下一个、上一个')}${key(['Esc'],'关闭弹窗')}${key(['Ctrl','Z'],'撤销上一步')}${key(['P','R','O','A','T'],'批注：画笔、矩形、椭圆、箭头、文字')}${key(['H','V','E'],'批注：平移、移动标记、删除标记')}${key(['Enter'],'打开选中的卡片或行')}</ul></section></div>`,
    {footer:`<button type="button" class="button" data-action="view-tour">${icon('arrow')}再看一遍引导</button>${btn('关闭','close')}`});
}
