'use strict';
/* 视图层（2026-11-27）。任务页与图纸页的多种视图：列表、看板、甘特图、日历。
   版式参照 Lark Base（视图页签、看板、甘特图、日历）与 Jira（看板卡片的结构）。
   只读取 state 里已有的记录；唯一的写操作是看板拖动任务，走的是任务详情里同一个接口。 */

const viewState = {tasks:'list', drawings:'list', scale:'month', collapsed:new Set(), calMonth:null, calDays:new Map(), scoped:false, ganttLeft:null};
const VIEWS = {
  tasks:[['list','列表','list'],['board','看板','board'],['gantt','甘特图','gantt'],['calendar','日历','calendar']],
  drawings:[['list','列表','list'],['board','流程看板','board'],['people','处理人','users']]
};
// 审签流程的六列。「设计」一列同时放草稿和被退回的图纸，卡片上另有标记。
const FLOW_STEPS = [
  ['design','设计',['draft','returned'],'gray'], ['checking','标准化',['checking'],'blue'], ['reviewing','审核',['reviewing'],'blue'],
  ['approving','批准',['approving'],'blue'], ['awaiting_stamp','盖章',['awaiting_stamp'],'amber'], ['stamped','已盖章',['stamped'],'green']
];
const FLOW_LABEL = {draft:'设计',returned:'设计',checking:'标准化',reviewing:'审核',approving:'批准',awaiting_stamp:'盖章',stamped:'已盖章'};
// 在同一环节等待满 3 天即标为卡点。取 3 天，是因为它长于一个正常的审图周转，又短到还来得及催办；改这个数即可调整。
const STALL_DAYS = 3;
const GANTT_LEFT = 380;
const GANTT_DAY = {week:36, month:16, quarter:6};

function resetViews(){
  Object.assign(viewState,{tasks:'list',drawings:'list',scale:'month',calMonth:null,scoped:false,ganttLeft:null});
  viewState.collapsed.clear();
  viewState.calDays.clear();
}
function viewOf(page){return page==='tasks' && filters.tasks.scope==='dispatch' ? 'list' : viewState[page];}
function viewScopes(page){
  if(page==='drawings') return [['all','全部可见'],['mine','与我有关']];
  const waiting = (state.dispatch_requests || []).filter(r=>r.status==='pending').length;
  return [['open','我的待办'],['mine','我负责的'],['assigned','我派发的'],['all','全部可见'],['dispatch',`跨组派工 (${waiting})`]];
}

/* ---------- 页面骨架：标题、视图页签、范围与筛选、内容 ---------- */
function workPage(page){
  if(!viewState.scoped){
    // 第一次进入：自己名下有任务就先看自己的，没有（多为管理员）就看全部。
    viewState.scoped = true;
    filters.tasks.scope = state.tasks.some(taskMine) ? 'mine' : 'all';
  }
  const view = viewOf(page), f = filters[page];
  const active = state.projects.some(p=>p.status!=='closed');
  const actions = page==='tasks'
    ? (canRootTask() && active ? btn('派发任务','new-task',{icon:'plus',primary:true}) : '')
    : `${isAdmin() ? btn('CAD 引擎','converter-engine',{icon:'refresh'}) : ''}${btn('连续翻图','viewer-list',{icon:'layers'})}${canDraw() && active ? btn('发起单图审签','new-drawing',{icon:'file'})+btn('提交图纸包','drawing-batch',{icon:'upload',primary:true}) : ''}`;
  const dispatch = page==='tasks' && f.scope==='dispatch';
  const tabsHtml = `<div class="view-tabs" role="tablist" aria-label="视图">${VIEWS[page].map(([id,label,symbol])=>`<button type="button" role="tab" class="view-tab vt-${id}" data-action="view-tab" data-page="${page}" data-id="${id}" aria-selected="${view===id}"${dispatch && id!=='list' ? ' disabled title="跨组派工只有列表视图"' : ''}>${icon(symbol)}<span>${label}</span></button>`).join('')}</div>`;
  const scope = `<div class="seg" role="group" aria-label="范围">${viewScopes(page).map(([value,label])=>`<button type="button" data-action="scope" data-page="${page}" data-id="${value}" aria-pressed="${f.scope===value}">${label}</button>`).join('')}</div>`;
  const tools = page==='tasks'
    ? searchBar(page,'搜索任务名称、项目、负责人',taskStatus,true)
    : searchBar(page,'搜索图纸包名称、图号、名称、项目',drawingStatus,true);
  return `${pageHead(nav[page][0],'',actions)}<section class="work" aria-label="${nav[page][0]}">${tabsHtml}<div class="view-tools">${scope}${tools}</div>${page==='drawings' ? conversionBanner() : ''}<div id="results-${page}" class="view-body view-${view}">${results(page).html}</div></section>${countInit(page)}`;
}

/* ---------- 取数：与列表视图同一套筛选条件 ---------- */
function shownTasks(){
  const f = filters.tasks, uid = state.user.id;
  return state.tasks.filter(t => (!f.status || t.status===f.status) && (!f.project || String(t.project_id)===f.project)
    && (f.scope==='all' || (f.scope==='mine' && taskMine(t)) || (f.scope==='open' && taskMine(t) && t.status!=='done') || (f.scope==='assigned' && t.created_by===uid))
    && matches(f.q,t.title,t.description,projectName(t.project_id),memberName(t.assignee_id),memberName(t.created_by))).sort(byDue);
}
function shownDrawings(){
  const f = filters.drawings;
  const packs = packages().filter(s => (!f.status || s.status===f.status) && (!f.project || String(s.project_id)===f.project) && (f.scope==='all' || packageMine(s)) && matches(f.q,s.name,projectName(s.project_id)))
    .map(s=>({...s,pack:true,title:s.name}));
  const sheets = state.drawings.filter(d => !d.set_id && (!f.status || d.status===f.status) && (!f.project || String(d.project_id)===f.project) && (f.scope==='all' || drawingMine(d)) && matches(f.q,d.code,d.title,projectName(d.project_id),d.description));
  return [...packs,...sheets].sort(byRecent);
}
function viewResults(page, includeHtml=true){
  const view = viewOf(page);
  if(view==='list') return null;
  if(page==='tasks'){
    const items = shownTasks();
    const html = !includeHtml ? '' : view==='board' ? taskBoard(items) : view==='gantt' ? ganttView(items) : calendarView(items);
    return {count:`共 ${items.length} 条`, html};
  }
  const items = shownDrawings();
  return {count:`共 ${items.length} 条`, html:!includeHtml ? '' : view==='people' ? peopleView(items) : drawingBoard(items)};
}

/* ---------- 小部件 ---------- */
function who(id){
  const m = member(id);
  return `<span class="who">${m ? avatar(m) : '<span class="avatar" aria-hidden="true">?</span>'}<span>${esc(memberName(id))}</span></span>`;
}
function chip(text,tone='gray'){return `<span class="chip ${tone}">${esc(text)}</span>`;}
function dueLabel(t){
  if(!t.due_at) return '<span class="due none">无截止日期</span>';
  if(isLate(t)) return `<span class="due late">逾期 ${dayGap(dayOf(t.due_at),dayOf(todayDate()))} 天</span>`;
  return `<span class="due">截止 ${esc(String(t.due_at).slice(5,10))}</span>`;
}
function dayOf(value){
  const text = String(value);
  if(text.length <= 10){const [y,m,d] = text.split('-').map(Number);return new Date(y,m-1,d);}
  const d = new Date(text);
  return new Date(d.getFullYear(),d.getMonth(),d.getDate());
}
function addDays(date,n){return new Date(date.getFullYear(),date.getMonth(),date.getDate()+n);}
function dayGap(a,b){return Math.round((b-a)/864e5);}
function dayKey(d){return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;}
// 颜色与状态标签一致：待开始＝蓝，进行中＝黄，已完成＝绿，已逾期＝红。
function taskTone(t){return t.status==='done' ? 'done' : isLate(t) ? 'late' : t.status==='progress' ? 'run' : 'plan';}
/* 等待时间：从进入当前审签环节算起（后台的 stage_since）；旧后台没有这个字段时退回到更新时间。 */
function waitDays(e){return e.status==='stamped' ? 0 : Math.max(0,dayGap(dayOf(e.stage_since || e.updated_at || todayDate()),dayOf(todayDate())));}
function inFlight(e){return !['stamped','draft'].includes(e.status);}
function isStalled(e){return inFlight(e) && waitDays(e) >= STALL_DAYS;}
function waitChip(e){
  if(e.status==='draft') return '<span class="wait">尚未提交</span>';
  const days = waitDays(e);
  return `<span class="wait${isStalled(e) ? ' stall' : ''}">${days ? `已等待 ${days} 天` : '今天进入本环节'}</span>`;
}
// 图纸现在在谁手里。有会签时是还没通过的所有人；草稿和被退回的图纸在设计人手里。
function holdersOf(e){
  if(['draft','returned'].includes(e.status)) return [e.author_id];
  return e.pending_assignees?.length ? e.pending_assignees : [e.current_assignee_id];
}
function holderOf(e){return holdersOf(e)[0];}
function holderHtml(e){
  const ids = holdersOf(e).filter(id=>id != null);
  if(!ids.length) return '<span>—</span>';
  return `${who(ids[0])}${ids.length > 1 ? `<span class="more-people" title="${esc(ids.map(memberName).join('、'))}">另 ${ids.length-1} 人</span>` : ''}`;
}
function signedChip(e){return e.stage_signers?.length > 1 && inFlight(e) ? chip(`已签 ${(e.stage_signed || []).length}/${e.stage_signers.length}`) : '';}
function byWait(a,b){return waitDays(b)-waitDays(a) || String(a.title).localeCompare(String(b.title),'zh-CN');}
function flowUnits(){return [...packages().map(s=>({...s,pack:true,title:s.name})),...state.drawings.filter(d=>!d.set_id)];}
function unitAction(e){return e.pack ? 'package' : 'drawing';}
// 任务是否已被负责人签收，是一个可以核对的事实，所以写在卡片上；它是提示而不是警示，警示色留给逾期。
function receiptChip(t){
  if(t.status==='done' || t.received_at) return '';
  const days = Math.max(0,dayGap(dayOf(t.created_at),dayOf(todayDate())));
  return `<span class="wait">${days ? `未签收 ${days} 天` : '未签收'}</span>`;
}

/* ---------- 项目交付：用数得出来的事实表示进度 ---------- */
const SHEET_ORDER = ['draft','returned','checking','reviewing','approving','awaiting_stamp','stamped'];
function sheetCounts(p){return Object.fromEntries(SHEET_ORDER.map(key=>[key,Number(p.stats?.sheets?.[key]) || 0]));}
function deliveryBar(p){
  const counts = sheetCounts(p), total = SHEET_ORDER.reduce((sum,key)=>sum+counts[key],0), st = p.stats;
  const tasks = st.tasks ? `<span class="dv-task">任务完成 ${st.tasks_done}/${st.tasks}</span>` : '';
  if(!total) return `<div class="dv"><span class="dv-text">尚无图纸</span>${tasks}</div>`;
  const bar = SHEET_ORDER.filter(key=>counts[key]).map(key=>`<i class="f-${key}" style="flex:${counts[key]}"></i>`).join('');
  return `<div class="dv"><span class="dv-bar" aria-hidden="true">${bar}</span><span class="dv-text">已盖章 ${counts.stamped}/${total} 张</span>${tasks}</div>`;
}
function deliveryPanel(p){
  const counts = sheetCounts(p), total = SHEET_ORDER.reduce((sum,key)=>sum+counts[key],0), st = p.stats;
  const steps = [['draft','草稿'],['returned','待修改'],['checking','标准化'],['reviewing','审核'],['approving','批准'],['awaiting_stamp','盖章'],['stamped','已盖章']];
  const bar = total ? `<span class="dv-bar" aria-hidden="true">${SHEET_ORDER.filter(key=>counts[key]).map(key=>`<i class="f-${key}" style="flex:${counts[key]}"></i>`).join('')}</span>` : '';
  const legend = total ? `<ul class="dv-legend">${steps.filter(([key])=>counts[key]).map(([key,label])=>`<li><i class="f-${key}"></i><span>${label}</span><b>${counts[key]}</b></li>`).join('')}</ul>` : '<p class="dv-empty">尚无图纸</p>';
  const days = st.waiting_since ? Math.max(0,dayGap(dayOf(st.waiting_since),dayOf(todayDate()))) : 0;
  const waiting = st.waiting_since ? `<p class="dv-line"><span>等待最久的环节</span><b>${FLOW_LABEL[st.waiting_status] || ''}</b><span class="wait${days >= STALL_DAYS ? ' stall' : ''}">${days ? `已等待 ${days} 天` : '今天进入本环节'}</span></p>` : '';
  const tasks = st.tasks ? `<p class="dv-line"><span>任务</span><b>已完成 ${st.tasks_done}/${st.tasks}</b>${st.tasks_late ? `<span class="wait stall">${st.tasks_late} 项逾期</span>` : ''}</p>` : '<p class="dv-line"><span>任务</span><b>尚未派工</b></p>';
  return `<section class="dv-panel" aria-label="交付"><h3 class="dl-title">图纸交付</h3>${total ? `<p class="dv-big"><b>${counts.stamped}</b><span>/ ${total} 张已盖章</span></p>` : ''}${bar}${legend}${waiting}${tasks}</section>`;
}

/* ---------- 任务看板：按状态分列，可把自己能更新的任务拖到另一列 ---------- */
function taskBoard(items){
  const f = filters.tasks;
  const active = state.projects.some(p=>p.status!=='closed');
  const card = t => `<li><article class="kb-card" role="button" tabindex="0" data-action="task" data-id="${t.id}"${t.can_update ? ` draggable="true" data-drag="${t.id}"` : ''}><h4>${esc(t.title)}</h4><p class="kb-chips">${chip(projectName(t.project_id))}${t.parent_id != null ? chip('子任务') : ''}</p><footer>${who(t.assignee_id)}<span class="kb-facts">${receiptChip(t)}${dueLabel(t)}</span></footer></article></li>`;
  const column = key => {
    const list = items.filter(t=>t.status===key);
    return `<section class="kb-col" data-drop="${key}" aria-label="${taskStatus[key][0]}"><header>${tag(taskStatus,key)}<b>${list.length}</b></header><ul>${list.map(card).join('') || '<li class="kb-none">暂无任务</li>'}</ul>${key==='pending' && canRootTask() && active ? `<button type="button" class="kb-add" data-action="new-task">${icon('plus')}<span>派发任务</span></button>` : ''}</section>`;
  };
  return `<div class="kb" data-board="tasks">${Object.keys(taskStatus).filter(key=>!f.status || key===f.status).map(column).join('')}</div>`;
}
async function moveTask(id,status){
  const t = fromId(state.tasks,String(id));
  if(!t || !t.can_update || t.status===status) return;
  const body = {status};
  if(status==='progress') body.progress = Number(t.progress) || 0;
  try{
    await api(`tasks/${encodeURIComponent(t.id)}`,{method:'PATCH',body});
    state = await api('state');
    todoBaseline = todoMap(state);
    render();
    showToast('任务状态已更新');
  }catch(error){showToast(error.message,true);}
}
document.addEventListener('dragstart',event=>{
  const card = event.target.closest?.('[data-drag]');
  if(!card) return;
  event.dataTransfer.setData('text/plain',card.dataset.drag);
  event.dataTransfer.effectAllowed = 'move';
  card.classList.add('dragging');
  document.body.dataset.dragTask = card.dataset.drag;
});
document.addEventListener('dragend',event=>{
  event.target.closest?.('[data-drag]')?.classList.remove('dragging');
  delete document.body.dataset.dragTask;
  document.querySelectorAll('.kb-col.over').forEach(col=>col.classList.remove('over'));
});
document.addEventListener('dragover',event=>{
  const col = event.target.closest?.('.kb-col[data-drop]');
  if(!col || !document.body.dataset.dragTask) return;
  event.preventDefault();
  event.dataTransfer.dropEffect = 'move';
  document.querySelectorAll('.kb-col.over').forEach(other=>{if(other!==col) other.classList.remove('over');});
  col.classList.add('over');
});
document.addEventListener('drop',event=>{
  const col = event.target.closest?.('.kb-col[data-drop]');
  const id = document.body.dataset.dragTask;
  if(!col || !id) return;
  event.preventDefault();
  col.classList.remove('over');
  moveTask(id,col.dataset.drop);
});
// 卡片不是 button（为了能拖动），键盘上用回车或空格打开。
document.addEventListener('keydown',event=>{
  if(!['Enter',' '].includes(event.key) || !event.target.matches?.('.kb-card')) return;
  event.preventDefault();
  event.target.click();
});

/* ---------- 流程看板：图纸按审签环节分列，每列写明数量和等待最久的天数，等待最久的一列标为卡点 ---------- */
function flowSummary(items){
  const flow = items.filter(inFlight), stalled = flow.filter(isStalled);
  if(!flow.length) return '<p class="flow-line"><span>目前没有在途的图纸。</span></p>';
  const worst = flow.slice().sort(byWait)[0];
  const first = stalled.length ? `<span>在途 ${flow.length} 项。</span><mark>${stalled.length} 项已在同一环节等待满 ${STALL_DAYS} 天。</mark>` : `<span>在途 ${flow.length} 项，没有一项在同一环节等待满 ${STALL_DAYS} 天。</span>`;
  const second = waitDays(worst) ? `<span>等待最久的是「${FLOW_LABEL[worst.status]}」环节的一项，在 ${esc(memberName(holderOf(worst)))} 手里已 ${waitDays(worst)} 天。</span>` : '';
  return `<p class="flow-line">${first}${second}</p>`;
}
function unitCard(e){
  const strip = e.status==='stamped' ? `<span class="kb-ok">${icon('check')}<span>已盖章</span></span>` : `<span class="kb-holders">${holderHtml(e)}</span>`;
  return `<li><article class="kb-card${isStalled(e) ? ' is-stalled' : ''}" role="button" tabindex="0" data-action="${unitAction(e)}" data-id="${e.id}"><h4>${esc(e.title)}</h4><p class="kb-key"><span class="type ${e.pack ? 'pack' : 'sheet'}">${icon(e.pack ? 'folder' : 'file')}</span><span class="mono">${e.pack ? `图纸包 · ${e.count} 张` : esc(e.code)}</span>${e.version ? `<span class="mono kb-ver">V${esc(e.version)}</span>` : ''}</p><p class="kb-chips">${chip(projectName(e.project_id))}${e.status==='returned' ? chip('待修改','red') : ''}${signedChip(e)}</p><footer class="kb-strip">${strip}${e.status==='stamped' ? '' : waitChip(e)}</footer></article></li>`;
}
function drawingBoard(items){
  const f = filters.drawings;
  const maxOf = statuses => Math.max(0,...items.filter(e=>statuses.includes(e.status) && inFlight(e)).map(waitDays));
  const peak = Math.max(0,...FLOW_STEPS.map(([, ,statuses])=>maxOf(statuses)));
  const column = ([key,label,statuses,tone]) => {
    const list = items.filter(e=>statuses.includes(e.status)).sort(key==='stamped' ? byRecent : byWait);
    const longest = maxOf(statuses);
    const worst = longest >= STALL_DAYS && longest === peak;
    return `<section class="kb-col${worst ? ' is-worst' : ''}" aria-label="${label}"><header><span class="tag ${tone}">${label}</span><b>${list.length}</b>${longest ? `<span class="col-max${worst ? ' stall' : ''}">${worst ? '<em>卡点</em>' : ''}<span>最久 ${longest} 天</span></span>` : ''}</header><ul>${list.map(unitCard).join('') || '<li class="kb-none">暂无图纸</li>'}</ul></section>`;
  };
  return `${flowSummary(items)}<div class="kb kb-wide" data-board="drawings">${FLOW_STEPS.filter(([, ,statuses])=>!f.status || statuses.includes(f.status)).map(column).join('')}</div>`;
}
/* ---------- 处理人视图：在途图纸按「现在在谁手里」汇总，等待最久的人排在最前 ---------- */
function peopleView(items){
  const flow = items.filter(inFlight);
  if(!flow.length) return `${flowSummary(items)}${empty('目前没有在途的图纸')}`;
  const groups = new Map();
  // 有会签的图纸在每一位还没通过的人名下各出现一次：他们每个人都在让这张图等待。
  for(const e of flow) for(const id of holdersOf(e)){
    if(!groups.has(id)) groups.set(id,[]);
    groups.get(id).push(e);
  }
  const ranked = [...groups].map(([id,list])=>({id,list:list.sort(byWait),longest:Math.max(...list.map(waitDays))})).sort((a,b)=>b.longest-a.longest || b.list.length-a.list.length);
  const row = e => `<li><button type="button" class="pq-item" data-action="${unitAction(e)}" data-id="${e.id}"><span class="type ${e.pack ? 'pack' : 'sheet'}">${icon(e.pack ? 'folder' : 'file')}</span><span class="pq-title">${esc(e.title)}</span><span class="pq-proj">${chip(projectName(e.project_id))}</span><span class="pq-step">${tag(drawingStatus,e.status)}</span>${waitChip(e)}</button></li>`;
  const person = ({id,list,longest}) => {
    const m = member(id);
    return `<section class="pq"><header>${id == null ? '<span class="who"><span>未指定处理人</span></span>' : who(id)}${m ? `<small>${esc(roles[m.role]?.[0] || '')}${m.team ? ` · ${esc(m.team)}` : ''}</small>` : ''}<span class="pq-count">在手 ${list.length} 项</span><span class="wait${longest >= STALL_DAYS ? ' stall' : ''}">${longest ? `最久 ${longest} 天` : '均为今天进入'}</span></header><ul>${list.map(row).join('')}</ul></section>`;
  };
  return `${flowSummary(items)}<div class="pq-list">${ranked.map(person).join('')}</div>`;
}

/* ---------- 甘特图：任务按项目分组，条形从派发日期画到截止日期 ---------- */
function ganttView(items){
  if(!items.length) return empty('暂无任务');
  const today = dayOf(todayDate());
  const rows = items.map(t=>{
    let start = dayOf(t.created_at || t.due_at || todayDate());
    const end = t.due_at ? dayOf(t.due_at) : null;
    if(end && end < start) start = end;
    return {t,start,end};
  });
  let min = new Date(Math.min(today,...rows.map(r=>r.start)));
  let max = new Date(Math.max(today,...rows.map(r=>r.end || r.start)));
  min = addDays(min,-7); max = addDays(max,14);
  min = addDays(min,-((min.getDay()+6)%7));          // 对齐到周一，周末底纹才对得上
  max = addDays(max,(7-max.getDay())%7);
  const days = Math.min(dayGap(min,max)+1,1500);
  const dw = GANTT_DAY[viewState.scale] || GANTT_DAY.month;
  const x = date => dayGap(min,date)*dw;
  // 表头：上层是月份，下层是日期（周视图每天一格，其余视图每周一格）
  let months = '', lines = '';
  for(let cursor = new Date(min.getFullYear(),min.getMonth(),1); cursor <= max; cursor = new Date(cursor.getFullYear(),cursor.getMonth()+1,1)){
    const from = cursor < min ? min : cursor;
    const next = new Date(cursor.getFullYear(),cursor.getMonth()+1,1);
    const width = (dayGap(from,next > max ? addDays(max,1) : next))*dw;
    months += `<span style="width:${width}px"><b>${cursor.getFullYear()} 年 ${cursor.getMonth()+1} 月</b></span>`;
    if(cursor > min) lines += `<i style="left:${x(cursor)}px"></i>`;
  }
  let ticks = '';
  const step = viewState.scale==='week' ? 1 : 7;
  for(let i = 0; i < days; i += step){
    const d = addDays(min,i);
    if(step===1 && dayGap(d,today)===0) continue;      // 今天这一格由下面的蓝色日期标出
    ticks += `<span style="left:${i*dw}px;width:${step*dw}px">${d.getDate()}</span>`;
  }
  ticks += `<span class="now" style="left:${x(today)}px" title="今天">${today.getDate()}</span>`;
  const groups = new Map();
  for(const row of rows){
    if(!groups.has(row.t.project_id)) groups.set(row.t.project_id,[]);
    groups.get(row.t.project_id).push(row);
  }
  const bar = ({t,start,end}) => {
    if(!end) return `<span class="gt-open" style="left:${x(start)}px">无截止日期</span>`;
    const length = dayGap(start,end)+1, left = x(start), width = length*dw;
    const label = `${t.title} · ${dayKey(start)} 至 ${dayKey(end)}`;
    return `<button type="button" class="gt-bar ${taskTone(t)}" style="left:${left}px;width:${width}px" data-action="task" data-id="${t.id}" title="${esc(label)}" aria-label="${esc(label)}"></button><span class="gt-len" style="left:${left+width+6}px">${length} 天</span>`;
  };
  let body = '';
  for(const [pid,list] of groups){
    const closed = viewState.collapsed.has(String(pid));
    body += `<div class="gt-row gt-group"><div class="gt-left"><button type="button" class="gt-toggle" data-action="view-gantt-toggle" data-id="${pid}" aria-expanded="${!closed}" aria-label="${closed ? '展开' : '收起'}">${icon(closed ? 'chevron' : 'down')}</button>${chip(projectName(pid))}<b>${list.length}</b></div><div class="gt-track"></div></div>`;
    if(!closed) body += list.map(row=>`<div class="gt-row"><div class="gt-left"><button type="button" class="gt-name" data-action="task" data-id="${row.t.id}" title="${esc(row.t.title)}">${esc(row.t.title)}</button>${who(row.t.assignee_id)}</div><div class="gt-track">${bar(row)}</div></div>`).join('');
  }
  const scale = `<div class="seg" role="group" aria-label="时间刻度">${[['week','周'],['month','月'],['quarter','季']].map(([id,label])=>`<button type="button" data-action="view-gantt-scale" data-id="${id}" aria-pressed="${viewState.scale===id}">${label}</button>`).join('')}</div>`;
  const legend = `<div class="gt-legend" aria-label="条形颜色">${[['plan','待开始'],['run','进行中'],['done','已完成'],['late','已逾期']].map(([tone,label])=>`<span><i class="${tone}"></i>${label}</span>`).join('')}</div>`;
  queueMicrotask(()=>{
    const box = document.querySelector('.gt-scroll');
    if(!box) return;
    box.scrollLeft = viewState.ganttLeft ?? Math.max(0,x(today)-Math.max(120,(box.clientWidth-GANTT_LEFT)/3));
    box.addEventListener('scroll',()=>{viewState.ganttLeft = box.scrollLeft;},{passive:true});
  });
  return `<div class="gt-tools">${scale}<button type="button" class="button compact" data-action="view-gantt-today">今天</button><span class="gt-note">条形从派发日期到截止日期</span>${legend}</div>
    <div class="gt-scroll" tabindex="0" role="region" aria-label="甘特图" data-today="${x(today)}" style="--dw:${dw}px;--tw:${days*dw}px"><div class="gt-inner">
      <div class="gt-row gt-head"><div class="gt-left"><span class="gt-name">任务</span><span class="who">负责人</span></div><div class="gt-track"><div class="gt-months">${months}</div><div class="gt-days${step===1 ? '' : ' weekly'}">${ticks}</div></div></div>
      ${body}<div class="gt-lines" aria-hidden="true">${lines}</div><i class="gt-today" aria-hidden="true" style="left:${GANTT_LEFT+x(today)+dw/2}px"></i>
    </div></div>`;
}

/* ---------- 日历：按截止日期把任务、项目和临时任务放进当天的格子 ---------- */
function calendarView(items){
  const f = filters.tasks;
  const base = viewState.calMonth || new Date();
  const year = base.getFullYear(), month = base.getMonth();
  const first = new Date(year,month,1);
  const lead = (first.getDay()+6)%7;
  const weeks = Math.ceil((lead+new Date(year,month+1,0).getDate())/7);
  const days = viewState.calDays;
  days.clear();
  const push = (key,entry)=>{if(!days.has(key)) days.set(key,[]);days.get(key).push(entry);};
  for(const t of items) if(t.due_at) push(String(t.due_at).slice(0,10),{action:'task',id:t.id,title:t.title,tone:taskTone(t),symbol:''});
  if(!f.status) for(const p of state.projects) if(p.due_at && (!f.project || String(p.id)===f.project) && matches(f.q,p.code,p.name)) push(String(p.due_at).slice(0,10),{action:'project',id:p.id,title:p.name,tone:'mile',symbol:'folder'});
  if(['open','mine'].includes(f.scope) && !f.project) for(const t of myPersonalTasks()) if(t.due_at && (f.scope==='mine' || t.status==='progress') && (!f.status || t.status===f.status) && matches(f.q,t.title)) push(String(t.due_at).slice(0,10),{action:'personal',id:t.id,title:t.title,tone:'own',symbol:'clock'});
  const item = e => `<button type="button" class="cal-item ${e.tone}" data-action="${e.action}" data-id="${e.id}" title="${esc(e.title)}">${e.symbol ? icon(e.symbol) : ''}<span>${esc(e.title)}</span></button>`;
  const today = todayDate();
  let cells = '';
  for(let i = 0; i < weeks*7; i++){
    const d = addDays(first,i-lead), key = dayKey(d), list = days.get(key) || [];
    const shown = list.length > 4 ? list.slice(0,3) : list;
    cells += `<div class="cal-cell${d.getMonth()!==month ? ' out' : ''}${key===today ? ' today' : ''}"><span class="cal-num">${d.getDate()}</span>${shown.map(item).join('')}${list.length > shown.length ? `<button type="button" class="cal-more" data-action="view-cal-day" data-id="${key}">还有 ${list.length-shown.length} 项</button>` : ''}</div>`;
  }
  const legend = `<div class="gt-legend" aria-label="颜色说明">${[['plan','待开始'],['run','进行中'],['done','已完成'],['late','已逾期'],['mile','项目截止'],['own','临时任务']].map(([tone,label])=>`<span><i class="${tone}"></i>${label}</span>`).join('')}</div>`;
  return `<div class="cal"><header class="cal-head"><h2>${year} 年 ${month+1} 月</h2><button type="button" class="button compact" data-action="view-cal-month" data-id="0">今天</button><button type="button" class="button icon compact cal-prev" data-action="view-cal-month" data-id="-1" aria-label="上个月" title="上个月">${icon('chevron')}</button><button type="button" class="button icon compact" data-action="view-cal-month" data-id="1" aria-label="下个月" title="下个月">${icon('chevron')}</button>${legend}</header><div class="cal-week" aria-hidden="true">${[...'一二三四五六日'].map(d=>`<span>${d}</span>`).join('')}</div><div class="cal-grid">${cells}</div></div>`;
}

/* ---------- 视图内的操作 ---------- */
function viewAction(button,action,id){
  const page = button.dataset.page || navPage();
  if(action==='tab'){
    if(!VIEWS[page]?.some(([key])=>key===id)) return;
    viewState[page] = id;
    viewState.ganttLeft = null;
    render();
    document.querySelector(`.view-tab[data-id="${id}"]`)?.focus({preventScroll:true});
    return;
  }
  if(action==='gantt-scale'){viewState.scale = id;viewState.ganttLeft = null;return updateResults('tasks');}
  if(action==='gantt-toggle'){
    if(viewState.collapsed.has(id)) viewState.collapsed.delete(id); else viewState.collapsed.add(id);
    const top = document.querySelector('.gt-scroll')?.scrollTop || 0;
    updateResults('tasks');
    queueMicrotask(()=>{const box = document.querySelector('.gt-scroll');if(box) box.scrollTop = top;});
    return;
  }
  if(action==='gantt-today'){
    const box = document.querySelector('.gt-scroll');
    if(box) box.scrollTo({left:Math.max(0,Number(box.dataset.today)-Math.max(120,(box.clientWidth-GANTT_LEFT)/3)),behavior:'smooth'});
    return;
  }
  if(action==='cal-month'){
    const base = viewState.calMonth || new Date();
    viewState.calMonth = Number(id) ? new Date(base.getFullYear(),base.getMonth()+Number(id),1) : null;
    return updateResults('tasks');
  }
  if(action==='cal-day'){
    const list = viewState.calDays.get(id) || [];
    return openDialog(`${id} 截止事项`,`<ul class="cal-daylist">${list.map(e=>`<li><button type="button" class="cal-item ${e.tone}" data-action="${e.action}" data-id="${e.id}">${e.symbol ? icon(e.symbol) : ''}<span>${esc(e.title)}</span></button></li>`).join('')}</ul>`,{footer:btn('关闭','close')});
  }
}

/* ---------- 可搜索的下拉：选项多于 8 个时，原生下拉要靠滚动找人找项目，改成可以输入关键字筛选的列表 ----------
   原来的 <select> 仍然留在表单里并保持为取值来源，所以提交、校验和已有的联动代码都不用改。 */
const COMBO_MIN = 9;
function comboLabel(wrap){
  const sel = wrap.querySelector('select'), text = sel.selectedOptions[0]?.textContent || '';
  if(wrap.dataset.src === text && wrap.dataset.off === String(sel.disabled)) return;
  wrap.dataset.src = text;
  wrap.dataset.off = String(sel.disabled);
  const button = wrap.querySelector('.combo-btn');
  button.disabled = sel.disabled;
  button.innerHTML = `<span>${esc(text)}</span>${icon('down')}`;
}
function enhanceSelect(sel){
  if(sel.dataset.combo || sel.multiple || sel.options.length < COMBO_MIN || sel.closest('.ag-form,.ag-bar,.combo')) return;
  sel.dataset.combo = '1';
  const wrap = document.createElement('span');
  wrap.className = `combo${sel.classList.contains('filter') ? ' combo-filter' : ''}`;
  sel.before(wrap);
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'combo-btn';
  button.setAttribute('aria-haspopup','listbox');
  if(sel.getAttribute('aria-label')) button.setAttribute('aria-label',sel.getAttribute('aria-label'));
  wrap.append(button,sel);
  sel.classList.add('combo-native');
  sel.tabIndex = -1;
  comboLabel(wrap);
}
function closeCombo(){
  const open = document.querySelector('.combo.open');
  if(!open) return;
  open.classList.remove('open');
  open.querySelector('.combo-pop')?.remove();
  open.querySelector('.combo-btn')?.setAttribute('aria-expanded','false');
}
function openCombo(wrap){
  closeCombo();
  const sel = wrap.querySelector('select');
  if(sel.disabled) return;
  const pop = document.createElement('div');
  pop.className = 'combo-pop';
  pop.innerHTML = `<label class="search">${icon('search')}<input type="search" class="combo-q" aria-label="筛选选项" placeholder="输入关键字筛选" autocomplete="off"></label><ul role="listbox">${[...sel.options].map((o,i)=>`<li role="option" data-index="${i}" aria-selected="${o.selected}"${o.disabled ? ' aria-disabled="true"' : ''}>${esc(o.textContent)}</li>`).join('')}</ul><p class="combo-none" hidden>没有匹配的选项</p>`;
  wrap.append(pop);
  wrap.classList.add('open');
  wrap.querySelector('.combo-btn').setAttribute('aria-expanded','true');
  pop.querySelector('[aria-selected="true"]')?.scrollIntoView({block:'nearest'});
  pop.querySelector('.combo-q').focus({preventScroll:true});
}
function pickCombo(item){
  if(!item || item.getAttribute('aria-disabled') === 'true') return;
  const wrap = item.closest('.combo'), sel = wrap.querySelector('select');
  sel.selectedIndex = Number(item.dataset.index);
  closeCombo();
  comboLabel(wrap);
  sel.dispatchEvent(new Event('input',{bubbles:true}));
  sel.dispatchEvent(new Event('change',{bubbles:true}));
  wrap.querySelector('.combo-btn').focus({preventScroll:true});
}
document.addEventListener('click',event=>{
  const label = event.target.closest?.('label[for]');
  const target = label && document.getElementById(label.htmlFor);
  if(target?.dataset.combo){event.preventDefault();return openCombo(target.parentElement);}
  const item = event.target.closest?.('.combo-pop li');
  if(item) return pickCombo(item);
  const button = event.target.closest?.('.combo-btn');
  if(button) return button.parentElement.classList.contains('open') ? closeCombo() : openCombo(button.parentElement);
  if(!event.target.closest?.('.combo-pop')) closeCombo();
});
document.addEventListener('input',event=>{
  if(event.target.matches?.('.combo-q')){
    const pop = event.target.closest('.combo-pop'), query = event.target.value;
    let shown = 0;
    for(const item of pop.querySelectorAll('li')){item.hidden = !matches(query,item.textContent);if(!item.hidden) shown++;}
    pop.querySelectorAll('li.active').forEach(item=>item.classList.remove('active'));
    pop.querySelector('.combo-none').hidden = shown > 0;
    return;
  }
  // 派发任务里的成员树：按姓名、分组或角色筛选；命中的人连同他的上级一起保留，方便看出汇报关系。
  if(event.target.matches?.('[data-roster-search]')){
    const box = event.target.closest('fieldset').querySelector('.dispatch-picker'), query = event.target.value.trim();
    const visit = item => {
      let keep = !query || matches(query,item.querySelector(':scope > .report-person')?.textContent || '');
      for(const child of item.querySelectorAll(':scope > ul > li')) if(visit(child)) keep = true;
      item.hidden = !keep;
      return keep;
    };
    for(const tree of box.querySelectorAll(':scope > .report-tree')){
      let any = false;
      for(const item of tree.querySelectorAll(':scope > li')) if(visit(item)) any = true;
      tree.hidden = !any;
      if(tree.previousElementSibling?.matches('.branch-heading')) tree.previousElementSibling.hidden = !any;
    }
  }
});
document.addEventListener('keydown',event=>{
  const pop = event.target.closest?.('.combo-pop');
  if(!pop) return;
  if(event.key === 'Escape'){event.preventDefault();event.stopPropagation();const wrap = pop.closest('.combo');closeCombo();return wrap.querySelector('.combo-btn').focus({preventScroll:true});}
  if(!['ArrowDown','ArrowUp','Enter'].includes(event.key)) return;
  event.preventDefault();
  const items = [...pop.querySelectorAll('li:not([hidden]):not([aria-disabled="true"])')];
  const at = items.indexOf(pop.querySelector('li.active'));
  if(event.key === 'Enter') return pickCombo(items[at] || (items.length === 1 ? items[0] : null));
  const next = items[Math.max(0,Math.min(items.length-1,at + (event.key === 'ArrowDown' ? 1 : -1)))] || items[0];
  pop.querySelectorAll('li.active').forEach(item=>item.classList.remove('active'));
  next?.classList.add('active');
  next?.scrollIntoView({block:'nearest'});
},true);
new MutationObserver(records=>{
  for(const record of records) for(const node of record.addedNodes){
    if(node.nodeType !== 1) continue;
    if(node.matches?.('select')) enhanceSelect(node);
    node.querySelectorAll?.('select:not([data-combo])').forEach(enhanceSelect);
  }
}).observe(document.documentElement,{childList:true,subtree:true});
// 表单里有些联动会直接改 select 的值或选项而不触发事件，这里定时把按钮上的文字对齐。
window.setInterval(()=>document.querySelectorAll('.combo').forEach(comboLabel),400);
