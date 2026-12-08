'use strict';
/* 视图层（2026-11-27）。任务页与图纸页的多种视图：列表、看板、甘特图、日历。
   版式参照 Lark Base（视图页签、看板、甘特图、日历）与 Jira（看板卡片的结构）。
   只读取 state 里已有的记录；唯一的写操作是看板拖动任务，走的是任务详情里同一个接口。 */

// 视图的「页」有四个：全局的 tasks、drawings，以及项目页里的 ptasks、pdrawings。各记各的视图和筛选条件。
const viewState = {tasks:'check', drawings:'list', ptasks:'list', pdrawings:'func', ptab:'dash', pid:null, group:'project', doneOpen:false,
  scale:'month', collapsed:new Set(), openSubs:new Set(), calMonth:null, calDays:new Map(), scoped:false, ganttLeft:null};
const VIEWS = {
  tasks:[['check','清单','checklist'],['list','表格','table'],['board','看板','board'],['gantt','甘特图','gantt'],['calendar','日历','calendar']],
  drawings:[['list','表格','table'],['board','环节','board'],['people','处理人','users']],
  ptasks:[['list','表格','table'],['board','看板','board'],['gantt','甘特图','gantt'],['calendar','日历','calendar']],
  pdrawings:[['func','按专业','layers'],['board','环节','board'],['list','表格','table'],['people','处理人','users']]
};
const inProject = page => page[0]==='p';
const basePage = page => inProject(page) ? page.slice(1) : page;
// 审签流程的六列。「设计」一列同时放草稿和被退回的图纸，卡片上另有标记。
const FLOW_STEPS = [
  ['design','设计',['draft','returned'],'gray'], ['checking','标准化',['checking'],'blue'], ['reviewing','审核',['reviewing'],'blue'],
  ['approving','批准',['approving'],'blue'], ['awaiting_stamp','盖章',['awaiting_stamp'],'blue'], ['stamped','已盖章',['stamped'],'green']
];
const FLOW_LABEL = {draft:'设计',returned:'设计',checking:'标准化',reviewing:'审核',approving:'批准',awaiting_stamp:'盖章',stamped:'已盖章'};
// 在同一环节等待满 3 天即标为瓶颈环节。取 3 天，是因为它长于一个正常的审图周转，又短到还来得及催办；改这个数即可调整。
const STALL_DAYS = 3;
const GANTT_LEFT = 380;
const GANTT_DAY = {week:36, month:16, quarter:6};

function resetViews(){
  Object.assign(viewState,{tasks:'check',drawings:'list',ptasks:'list',pdrawings:'func',ptab:'dash',pid:null,group:'project',doneOpen:false,scale:'month',calMonth:null,scoped:false,ganttLeft:null});
  viewState.collapsed.clear();
  viewState.calDays.clear();
  viewState.openSubs.clear();
  for(const key of ['tasks','ptasks']) if(typeof filters!=='undefined' && filters[key]) filters[key].who = '';
}
function viewOf(page){return page==='tasks' && filters.tasks.scope==='dispatch' ? 'list' : viewState[page];}
function viewScopes(page){
  if(page==='drawings') return [['all','全部'],['mine','与我有关'],['loose','未关联']];
  const waiting = (state.dispatch_requests || []).filter(r=>r.status==='pending').length;
  // 范围只有三个：我负责、我派发、全部。「待我处理」并进「我负责」（做完的在已完成一列里）；跨组申请只在有申请的时候出现。
  if(page==='tasks') return [['all','全部'],['mine','我负责'],...(state.tasks.some(t=>t.created_by===state.user.id) ? [['assigned','我派发']] : []),...((state.dispatch_requests || []).length ? [['dispatch',`跨组申请 ${waiting}`]] : [])];
  return [['open','待我处理'],['mine','我负责'],['assigned','我派发'],['all','全部'],['dispatch',`跨组申请 ${waiting}`]];
}

/* ---------- 页面骨架：标题、视图页签、范围与筛选、内容 ---------- */
function viewTabs(page){
  const view = viewOf(page), dispatch = page==='tasks' && filters.tasks.scope==='dispatch';
  let ordered = typeof tabOrder==='function' ? tabOrder(page,VIEWS[page]) : VIEWS[page];
  // 任务页平时只摆三种看法：看板、清单、日历。表格和甘特图在「显示设置」里，选了以后才多出一个页签。
  if(page==='tasks') ordered = [...TASK_MAIN_VIEWS.map(id=>VIEWS.tasks.find(([key])=>key===id)),...VIEWS.tasks.filter(([key])=>!TASK_MAIN_VIEWS.includes(key) && key===view)];
  return `<div class="view-tabs" role="tablist" aria-label="视图" data-tabs="${page}">${ordered.map(([id,label,symbol])=>`<button type="button" role="tab" class="view-tab vt-${id}" data-action="view-tab" data-page="${page}" data-id="${id}" aria-selected="${view===id}"${dispatch && id!=='list' ? ' disabled' : ''}>${icon(symbol)}<span>${label}</span></button>`).join('')}</div>`;
}
function workPage(page){
  if(!viewState.scoped){
    // 第一次进入：自己名下有任务就先看自己的，没有（多为管理员）就看全部。
    viewState.scoped = true;
    filters.tasks.scope = state.tasks.some(taskMine) ? 'mine' : 'all';
    // 上次用的视图记在账号上；第一次进来是看板。
    const saved = tasksPrefs().view;
    viewState.tasks = VIEWS.tasks.some(([key])=>key===saved) ? saved : 'board';
  }
  if(page==='tasks' && filters.tasks.scope==='open') filters.tasks.scope = 'mine';
  const view = viewOf(page), f = filters[page];
  const active = state.projects.some(p=>p.status!=='closed');
  const actions = page==='tasks'
    ? (canRootTask() && active ? btn('派发任务','new-task',{icon:'plus',primary:true}) : '')
    : `${isAdmin() ? btn('CAD 引擎','converter-engine',{icon:'refresh'}) : ''}${btn('连续翻图','viewer-list',{icon:'layers'})}${canDraw() && active ? btn('新建单张图纸','new-drawing',{icon:'file'})+btn('上传文件','drawing-batch',{icon:'upload',primary:true}) : ''}`;
  const tabsHtml = viewTabs(page);
  const scope = `<div class="seg" role="group" aria-label="范围">${viewScopes(page).map(([value,label])=>`<button type="button" data-action="scope" data-page="${page}" data-id="${value}" aria-pressed="${f.scope===value}">${label}</button>`).join('')}</div>`;
  const tools = page==='tasks'
    ? searchBar(page,'搜索任务名称、项目、负责人',taskStatus,true)
    : searchBar(page,'搜索图纸包名称、图号、名称、项目',drawingStatus,true);
  const head = page==='tasks' ? pageHead(nav[page][0],'',actions).replace('</h1>','</h1><span class="ph-count" id="tasks-result-count" role="status" aria-live="polite"></span>') : pageHead(nav[page][0],'',actions);
  return `${head}<section class="work" aria-label="${nav[page][0]}">${page==='tasks' ? `<div class="view-tools vt-one">${taskToolbar(page)}</div>` : `${tabsHtml}<div class="view-tools">${scope}${tools}</div>`}${page==='drawings' ? conversionBanner() : ''}<div id="results-${page}" class="view-body view-${view}">${results(page).html}</div></section>${countInit(page)}`;
}

/* ---------- 取数：与列表视图同一套筛选条件 ---------- */
// 项目页里的筛选：项目固定为当前项目，范围固定为全部。
function viewFilter(page){return inProject(page) ? {...filters[page],project:projectCtx() || '',scope:'all'} : filters[page];}
function shownTasks(page='tasks'){
  const f = viewFilter(page), uid = state.user.id;
  return (page==='tasks' && taskPersonalMode()==='only' ? [] : state.tasks).filter(t => rangeMatch(t,f.range) && (!f.status || t.status===f.status) && (!f.project || String(t.project_id)===f.project) && (!f.who || String(t.assignee_id)===String(f.who)) && typeMatch(t,f.type) && dueMatch(t,f.due)
    && (f.scope==='all' || (f.scope==='mine' && taskMine(t)) || (f.scope==='open' && taskMine(t) && t.status!=='done') || (f.scope==='assigned' && t.created_by===uid))
    && matches(f.q,t.title,taskKey(t),t.description,projectName(t.project_id),memberName(t.assignee_id),memberName(t.created_by))).sort(byDue);
}
// 个人任务只有本人看得到：范围是「待我处理」或「我负责」、且没有按项目筛选时，才和派发的任务排在一起。
function personalInScope(page){
  const f = viewFilter(page);
  return !(inProject(page) || taskPersonalMode()==='hide' || (!['open','mine','all'].includes(f.scope) && taskPersonalMode()!=='only') || f.project || f.who || f.type);
}
function shownPersonal(page){
  const f = viewFilter(page);
  if(!personalInScope(page)) return [];
  return myPersonalTasks().filter(t => (!f.status || t.status===f.status) && (f.scope==='mine' || t.status!=='done') && dueMatch(t,f.due) && rangeMatch(t,f.range) && matches(f.q,t.title,t.description)).map(t=>({...t,personal:true}));
}
function shownDrawings(page='drawings'){
  const f = viewFilter(page);
  const packs = packages().filter(s => (!f.status || s.status===f.status) && (!f.project || String(s.project_id)===f.project) && (f.scope==='all' || (f.scope==='loose' ? !s.task_id && !s.plan_card_id : packageMine(s))) && matches(f.q,s.name,projectName(s.project_id)))
    .map(s=>({...s,pack:true,title:s.name}));
  const sheets = state.drawings.filter(d => !d.set_id && (!f.status || d.status===f.status) && (!f.project || String(d.project_id)===f.project) && (f.scope==='all' || (f.scope==='loose' ? !d.task_id && !d.plan_card_id : drawingMine(d))) && matches(f.q,d.code,d.title,projectName(d.project_id),d.description));
  return [...packs,...sheets].sort(byRecent);
}
function viewResults(page, includeHtml=true){
  if(!VIEWS[page]) return null;
  const view = viewOf(page), base = basePage(page);
  if(page==='tasks' && filters.tasks.scope==='dispatch') return null;      // 跨组申请沿用 app.js 里的申请列表
  if(view==='list' && !inProject(page) && base!=='tasks') return null;      // 图纸库的表格视图沿用 app.js 里的列表
  if(base==='tasks'){
    const items = shownTasks(page), own = ['check','board'].includes(view) ? shownPersonal(page) : [];
    const html = !includeHtml ? '' : view==='check' ? checklistView([...items,...own],page) : view==='board' ? taskBoard([...items,...own],page) : view==='gantt' ? ganttView(items,page) : view==='calendar' ? calendarView(items,page) : inProject(page) ? projectTaskTable(items) : items.length ? taskTable(items) : empty('暂无任务');
    return {count:`共 ${items.length+own.length} 条`, html};
  }
  const items = shownDrawings(page);
  return {count:`共 ${items.length} 条`, html:!includeHtml ? '' : view==='func' ? drawingFuncBoard(items,page) : view==='people' ? peopleView(items) : view==='board' ? drawingBoard(items,page) : projectDrawingTable(items)};
}
// 新建入口带上的上下文：在项目页里新建，项目已经确定。
function addAttrs(page,extra=''){const pid = inProject(page) ? projectCtx() : viewFilter(page).project;return `${pid ? ` data-project="${esc(pid)}"` : ''}${extra}`;}
function canAddTask(page){
  const pid = inProject(page) ? projectCtx() : '';
  return canRootTask() && (pid ? project(Number(pid))?.status!=='closed' : state.projects.some(p=>p.status!=='closed'));
}

/* ---------- 小部件 ---------- */
// 人名在哪里都是同一个可以点的小件：头像加姓名，点开是这个人的成员页（手上的任务、参与的项目、在手图纸）。
function who(id){
  const m = member(id);
  if(!m) return `<span class="who"><span class="avatar" aria-hidden="true">?</span><span>${esc(memberName(id))}</span></span>`;
  return `<span class="who is-link" role="button" tabindex="0" data-action="view-person" data-id="${m.id}">${avatar(m)}<span>${esc(m.name)}</span></span>`;
}
function chip(text,tone='gray'){return `<span class="chip ${tone}">${esc(text)}</span>`;}
// 每个项目有一个固定的小色点（七种颜色轮着用），在卡片、表格、侧栏、甘特图里都是同一个颜色，扫一眼就知道是哪个项目的。
function projectHue(id){const picked = typeof projectColorOf==='function' ? projectColorOf(id) : null;return picked ?? Number(id) % 7;}
function projectDot(id){return `<i class="pj-dot" style="--pj:var(--pj-${projectHue(id)})" aria-hidden="true"></i>`;}
function projectChip(id){return `<span class="chip pj" title="${esc(projectName(id))}">${projectDot(id)}<span>${esc(projectName(id))}</span></span>`;}
// 每条任务有一个短编号（T-编号），卡片、表格、任务详情里都写着，口头或聊天里提到某条任务时好指认，搜索框里也能直接搜。
function taskKey(t){return `T-${t.id}`;}
function taskKeyHtml(t){return `<span class="jc-key"><i class="ty${t.parent_id != null ? ' sub' : ''}" aria-hidden="true"></i><span>${taskKey(t)}</span></span>`;}
// 项目的小方块：封面的缩略图（cover.js）。封面怎么来的见 cover.js 开头。
function projectTile(p,size=''){return coverBox(p,`pj-cv ${size}`);}
/* 负责人筛选（Jira 看板上方的那排头像）：点一个头像只看这个人的任务，再点一次取消。按手上未完成的任务数从多到少排。 */
function peopleFilter(page){
  const f = filters[page], pid = inProject(page) ? projectCtx() : f.project;
  const counts = new Map();
  for(const t of state.tasks) if((!pid || String(t.project_id)===String(pid)) && t.status!=='done') counts.set(t.assignee_id,(counts.get(t.assignee_id) || 0)+1);
  const ids = [...counts].sort((x,y)=>y[1]-x[1]).map(([id])=>id).filter(id=>member(id));
  if(ids.length < 2) return '';
  const shown = ids.slice(0,5);
  if(f.who && !shown.includes(Number(f.who)) && member(Number(f.who))) shown[shown.length-1] = Number(f.who);
  return `<div class="av-filter" role="group" aria-label="按负责人筛选">${shown.map(id=>`<button type="button" class="av-pick" data-action="view-who" data-page="${page}" data-id="${id}" aria-pressed="${String(f.who || '')===String(id)}" title="${esc(memberName(id))} · ${counts.get(id)}">${avatar(member(id))}</button>`).join('')}${ids.length > shown.length ? `<span class="av-more">+${ids.length-shown.length}</span>` : ''}${f.who ? `<button type="button" class="text-button av-clear" data-action="view-who" data-page="${page}" data-id="">清除</button>` : ''}</div>`;
}
function shortDay(value){const day = String(value).slice(0,10);return day.slice(0,4)===todayDate().slice(0,4) ? day.slice(5) : day;}
// 截止日期：近的写成倒计时（今天、明天、3 天后），远的写日期；过了就写逾期几天并变红。完整日期在悬停提示里。
function dueLabel(t){
  if(!t.due_at) return '';
  const full = String(t.due_at).slice(0,10), left = dayGap(dayOf(todayDate()),dayOf(t.due_at));
  if(isLate(t)) return `<span class="due late" title="截止 ${esc(full)}">${icon('calendar')}<span>逾期 ${-left} 天</span></span>`;
  const text = left===0 ? '今天' : left===1 ? '明天' : left > 1 && left <= 7 ? `${left} 天后` : shortDay(t.due_at);
  return `<span class="due${left >= 0 && left <= 1 ? ' soon' : ''}" title="截止 ${esc(full)}">${icon('calendar')}<span>${text}</span></span>`;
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
// 颜色与状态标签一致：待开始＝灰，进行中＝蓝，已完成＝绿，已逾期＝红。
function taskTone(t){return t.status==='done' ? 'done' : isLate(t) ? 'late' : t.status==='progress' ? 'run' : 'plan';}
/* 等待时间：从进入当前审签环节算起（后台的 stage_since）；旧后台没有这个字段时退回到更新时间。 */
function waitDays(e){return e.status==='stamped' ? 0 : Math.max(0,dayGap(dayOf(e.stage_since || e.updated_at || todayDate()),dayOf(todayDate())));}
function inFlight(e){return !['stamped','draft'].includes(e.status);}
function isStalled(e){return inFlight(e) && waitDays(e) >= STALL_DAYS;}
function waitChip(e){
  if(e.status==='draft') return '<span class="wait">未提交</span>';
  const days = waitDays(e);
  return `<span class="wait${isStalled(e) ? ' stall' : ''}" title="在当前环节的等待时间">${days ? `等待 ${days} 天` : '今天'}</span>`;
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
// 没签收的任务：别人的写「未签收」；自己的直接给出「签收」按钮。
function receiptChip(t){
  if(t.status==='done' || t.received_at) return '';
  if(t.assignee_id===state.user.id && typeof stepButton==='function') return stepButton(t,['receive']);
  // 「未签收」和它后面的提醒按钮是一件事，包在一起：卡片上是一个小件（标签加一个铃铛），不会被折到两行。
  return `<span class="rc"><span class="wait">未签收</span>${typeof canNudgeTask==='function' && canNudgeTask(t) ? nudgeButton('tasks',t.id,'提醒签收') : ''}</span>`;
}

/* ---------- 项目交付：用数得出来的事实表示进度 ---------- */
const SHEET_ORDER = ['draft','returned','checking','reviewing','approving','awaiting_stamp','stamped'];
function sheetCounts(p){return Object.fromEntries(SHEET_ORDER.map(key=>[key,Number(p.stats?.sheets?.[key]) || 0]));}
function deliveryBar(p){
  const counts = sheetCounts(p), total = SHEET_ORDER.reduce((sum,key)=>sum+counts[key],0), st = p.stats;
  const tasks = st.tasks ? `<span class="dv-task">任务 ${st.tasks_done}/${st.tasks}</span>` : '';
  if(!total) return `<div class="dv">${tasks || '<span class="dv-task">—</span>'}</div>`;
  const bar = SHEET_ORDER.filter(key=>counts[key]).map(key=>`<i class="f-${key}" style="flex:${counts[key]}"></i>`).join('');
  return `<div class="dv">${typeof sheetBarHtml==='function' ? sheetBarHtml(counts) : `<span class="dv-bar" aria-hidden="true">${bar}</span>`}<span class="dv-text">已盖章 ${counts.stamped}/${total}</span>${tasks}</div>`;
}
function deliveryPanel(p){
  const counts = sheetCounts(p), total = SHEET_ORDER.reduce((sum,key)=>sum+counts[key],0), st = p.stats;
  const steps = [['draft','草稿'],['returned','已退回'],['checking','标准化'],['reviewing','审核'],['approving','批准'],['awaiting_stamp','盖章'],['stamped','已盖章']];
  const bar = total ? `<span class="dv-bar" aria-hidden="true">${SHEET_ORDER.filter(key=>counts[key]).map(key=>`<i class="f-${key}" style="flex:${counts[key]}"></i>`).join('')}</span>` : '';
  const legend = total ? `<ul class="dv-legend">${steps.filter(([key])=>counts[key]).map(([key,label])=>`<li><i class="f-${key}"></i><span>${label}</span><b>${counts[key]}</b></li>`).join('')}</ul>` : '';
  const days = st.waiting_since ? Math.max(0,dayGap(dayOf(st.waiting_since),dayOf(todayDate()))) : 0;
  const waiting = st.waiting_since && days ? `<p class="dv-line"><span>最久等待</span><b>${FLOW_LABEL[st.waiting_status] || ''}</b><span class="wait${days >= STALL_DAYS ? ' stall' : ''}">${days} 天</span></p>` : '';
  const tasks = st.tasks ? `<p class="dv-line"><span>任务</span><b>${st.tasks_done}/${st.tasks}</b>${st.tasks_late ? `<span class="wait stall">逾期 ${st.tasks_late}</span>` : ''}</p>` : '';
  return `<section class="dv-panel" aria-label="图纸"><p class="dv-big"><b>${counts.stamped}/${total}</b><span>图纸已盖章</span></p>${bar}${legend}${waiting}${tasks}</section>`;
}

/* ---------- 任务看板：按状态分列，可把自己能更新的任务拖到另一列 ---------- */
// own：按项目分段时，true 是「我的个人任务」那一段（只新建个人任务），false 是项目那一段（不新建个人任务）；不分段时不传。
function taskBoardOne(items,page='tasks',own){
  const f = viewFilter(page);
  const canOwn = !inProject(page) && Array.isArray(state.personal_tasks);
  const dispatch = canAddTask(page) && own!==true, personal = canOwn && own!==false && !dispatch;
  // 卡片照 Jira 的排法：名称；标签一行（项目、父任务、未签收）；图纸进度一行；最下面一行左边是类型图标和编号，右边是子任务数、截止日期和负责人头像。
  // 「完成」的勾在右上角，鼠标移上去才出现（已完成的一直显示），卡片平时是干净的。
  const tick = (id,done,can) => can || done ? `<button type="button" class="ck-box jc-done" data-action="view-check" data-id="${id}" data-done="${done ? 1 : 0}" aria-pressed="${done}" aria-label="${done ? '标为未完成' : '标为已完成'}" title="${done ? '标为未完成' : '标为已完成'}"${can ? '' : ' disabled'}>${icon('check')}</button>` : '';
  const box = (id,done,can) => `<button type="button" class="ck-box" data-action="view-check" data-id="${id}" data-done="${done ? 1 : 0}" aria-pressed="${done}" aria-label="${done ? '标为未完成' : '标为已完成'}" title="${can ? (done ? '标为未完成' : '标为已完成') : '仅负责人可以更新'}"${can ? '' : ' disabled'}>${icon('check')}</button>`;
  const face = id => member(id) ? `<span class="pc-face is-link" role="button" tabindex="-1" data-action="view-person" data-id="${id}" title="${esc(memberName(id))}">${avatar(member(id))}</span>` : '';
  const byType = taskGroup()==='type';
  const card = t => {
    const done = t.status==='done';
    if(t.personal) return `<li><article class="kb-card tk-card jc${done ? ' is-done' : ''}" role="button" tabindex="0" data-action="personal" data-id="${t.id}" data-drag="p${t.id}"><h4>${esc(t.title)}</h4>${cardShow('own') ? `<p class="kb-chips">${chip('个人任务')}</p>` : ''}<footer><span class="jc-key"><i class="ty own" aria-hidden="true"></i></span><span class="kb-facts">${done ? '' : dueLabel(t)}${face(state.user.id)}</span></footer>${cardShow('tick') ? tick(`p${t.id}`,done,true) : ''}</article></li>`;
    const chips = `${byType ? tag(taskStatus,t.status) : ''}${inProject(page) || !cardShow('project') ? '' : projectChip(t.project_id)}${cardShow('type') && !byType ? typeChip(t) : ''}${cardShow('parent') && typeof parentChip==='function' ? parentChip(t) : ''}${cardShow('receipt') || t.assignee_id===state.user.id ? receiptChip(t) : ''}`;
    const docs = cardShow('docs') && typeof taskDocLine==='function' ? taskDocLine(t) : '';
    const kids = cardShow('subs') && typeof taskKids==='function' ? taskKids(t) : [];
    const open = kids.length && viewState.openSubs.has(String(t.id));
    // 子任务：卡片上是一个数（完成数/总数），点一下就在卡片里展开清单，不用离开看板（Asana 的做法）。
    const subs = kids.length ? `<button type="button" class="kb-badge${open ? ' is-on' : ''}" data-action="view-sub-toggle" data-id="${t.id}" data-page="${page}" aria-expanded="${Boolean(open)}" title="子任务">${icon('checklist')}<span>${kids.filter(k=>k.status==='done').length}/${kids.length}</span></button>` : '';
    const list = open ? `<ul class="kb-subs">${kids.map(k=>`<li class="${k.status==='done' ? 'is-done' : ''}">${box(k.id,k.status==='done',k.can_update)}<button type="button" class="kb-subname" data-action="task" data-id="${k.id}">${esc(k.title)}</button>${face(k.assignee_id)}</li>`).join('')}</ul>` : '';
    return `<li><article class="kb-card tk-card jc${done ? ' is-done' : ''}${cardTinted() ? ' is-tint' : ''}" style="--pj:var(--pj-${projectHue(t.project_id)})" role="button" tabindex="0" data-action="task" data-id="${t.id}"${t.can_update ? ` data-drag="${t.id}"` : ''}><h4>${esc(t.title)}</h4>${chips ? `<p class="kb-chips">${chips}</p>` : ''}${docs ? `<p class="tk-progress">${docs}</p>` : ''}<footer>${cardShow('key') ? taskKeyHtml(t) : '<span class="jc-key"></span>'}<span class="kb-facts">${subs}${done ? '' : dueLabel(t)}${face(t.assignee_id)}</span></footer>${cardShow('tick') ? tick(t.id,done,t.can_update) : ''}${list}</article></li>`;
  };
  // 每一列的底部都能新建：能派发的人派发任务（新任务落在这一列的状态）；不能派发的人在「未开始」和「进行中」加个人任务，新任务落在这一列。已完成一列不新建。
  const add = key => key==='done' ? '' : dispatch ? `<button type="button" class="kb-add" data-action="new-task" data-status="${key}"${addAttrs(page)}>${icon('plus')}<span>派发任务</span></button>`
    : personal ? `<button type="button" class="kb-add" data-action="new-personal" data-status="${key}">${icon('plus')}<span>新建个人任务</span></button>` : '';
  const column = key => {
    const list = items.filter(t=>t.status===key);
    const plus = key==='done' ? '' : dispatch ? `<button type="button" class="kb-plus" data-action="new-task" data-status="${key}"${addAttrs(page)} aria-label="派发任务" title="派发任务">${icon('plus')}</button>` : personal ? `<button type="button" class="kb-plus" data-action="new-personal" data-status="${key}" aria-label="新建个人任务" title="新建个人任务">${icon('plus')}</button>` : '';
    return `<section class="kb-col" data-drop="${key}" aria-label="${taskStatus[key][0]}"><header><i class="st-ico ${taskStatus[key][1]}" data-k="${key}" aria-hidden="true"></i><span class="kb-name">${taskStatus[key][0]}</span><b>${list.length}</b>${plus}</header><ul>${list.map(card).join('') || `<li class="kb-none" aria-hidden="true"></li>`}</ul>${add(key)}</section>`;
  };
  if(byType){
    // 按类型分列：输入、采购申请、图纸、物料清单、输出，最后是还没分类的。状态写在卡片上；这种分法不能拖动改状态。
    const typeColumn = ([key,label]) => {
      const list = items.filter(t=>!t.personal && (t.task_type || '')===key);
      return `<section class="kb-col kb-type${key ? '' : ' is-loose'}" aria-label="${label}"><header><span class="kb-name">${label}</span><b>${list.length}</b></header><ul>${list.map(card).join('') || `<li class="kb-none" aria-hidden="true"></li>`}</ul></section>`;
    };
    return `<div class="kb kb-by-type" data-board="tasks">${[...TASK_TYPES,['','未分类']].filter(([key])=>key || items.some(t=>!t.personal && !t.task_type)).map(typeColumn).join('')}</div>`;
  }
  return `<div class="kb" data-board="tasks">${Object.keys(taskStatus).filter(key=>!f.status || key===f.status).map(column).join('')}</div>`;
}
async function moveTask(id,status){
  if(String(id)[0]==='p') return movePersonal(String(id).slice(1),status);
  const t = fromId(state.tasks,String(id));
  if(!t || !t.can_update || t.status===status) return;
  const body = {status};
  // 重新打开已完成的任务：进度从 0 记起（后台规定进行中的进度不超过 99）。
  if(status==='progress') body.progress = t.status==='done' ? 0 : Math.min(99,Number(t.progress) || 0);
  try{
    await api(`tasks/${encodeURIComponent(t.id)}`,{method:'PATCH',body});
    state = await api('state');
    todoBaseline = todoMap(state);
    render();
    // 任务面板开着（比如在父任务里勾了一条子任务）：面板里的内容跟着更新。
    const shown = dialog.open && dialog.querySelector('.tk-head')?.dataset.id;
    const current = shown && fromId(state.tasks,shown);
    if(current) showTask(current);
    showToast('任务状态已更新');
  }catch(error){showToast(error.message,true);}
}
// 个人任务和派发的任务一样有三种状态：待开始、进行中、已完成。
async function movePersonal(id,status){
  const t = fromId(myPersonalTasks(),String(id));
  if(!t || t.status===status || !['pending','progress','done'].includes(status)) return;
  try{
    await api(`personal-tasks/${encodeURIComponent(t.id)}`,{method:'PATCH',body:{status}});
    state = await api('state');
    todoBaseline = todoMap(state);
    render();
    showToast('任务状态已更新');
  }catch(error){showToast(error.message,true);}
}
// 卡片不是 button（为了能拖动），键盘上用回车或空格打开。
document.addEventListener('keydown',event=>{
  if(!['Enter',' '].includes(event.key) || !event.target.matches?.('.kb-card, .mw-row[role=button], .td-card, .pc[role=button]')) return;
  event.preventDefault();
  event.target.click();
});

/* ---------- 环节看板：图纸按审签环节分列，列头写数量和最久等待，等待最久的一列标为瓶颈 ---------- */
function unitCard(e,bare=false,stage=false){
  const holders = holdersOf(e).filter(id=>id != null).map(member).filter(Boolean);
  const faces = e.status==='stamped' ? `<span class="kb-ok" title="已盖章">${icon('check')}</span>` : `${holders.slice(0,2).map(m=>`<span class="pc-face is-link" role="button" tabindex="-1" data-action="view-person" data-id="${m.id}" title="${esc(m.name)}">${avatar(m)}</span>`).join('')}${holders.length > 2 ? `<span class="pc-more">+${holders.length-2}</span>` : ''}`;
  const chips = `${stage ? tag(drawingStatus,e.status) : ''}${bare ? '' : projectChip(e.project_id)}${e.status==='returned' && !stage ? chip('已退回','red') : ''}${signedChip(e)}${typeof taskRefChip==='function' ? taskRefChip(e) : ''}`;
  // 图号是这张图的身份，单独占一行写全（看板的列窄，和等待时间、头像挤在一行时会被截成一个字母）；等待时间和在谁手里放在最下面一行。
  const key = `<p class="kb-id"><i class="ty ${e.pack ? 'pack' : 'sheet'}" aria-hidden="true"></i><span class="mono">${e.pack ? `${e.count} 张` : esc(e.code)}</span>${e.version ? chip(`V${e.version}`) : ''}</p>`;
  return `<li><article class="kb-card jc${isStalled(e) ? ' is-stalled' : ''}" role="button" tabindex="0" data-action="${unitAction(e)}" data-id="${e.id}"><h4>${esc(e.title)}</h4>${key}${chips ? `<p class="kb-chips">${chips}</p>` : ''}<footer>${e.status==='stamped' ? '<span></span>' : waitChip(e)}<span class="kb-facts">${faces}</span></footer></article></li>`;
}
function drawingBoard(items,page='drawings'){
  const f = viewFilter(page);
  const pid = inProject(page) ? projectCtx() : f.project;
  const upload = canDraw() && (pid ? project(Number(pid))?.status!=='closed' : state.projects.some(p=>p.status!=='closed'));
  const maxOf = statuses => Math.max(0,...items.filter(e=>statuses.includes(e.status) && inFlight(e)).map(waitDays));
  const peak = Math.max(0,...FLOW_STEPS.map(([, ,statuses])=>maxOf(statuses)));
  const column = ([key,label,statuses,tone]) => {
    const list = items.filter(e=>statuses.includes(e.status)).sort(key==='stamped' ? byRecent : byWait);
    const longest = maxOf(statuses);
    const worst = longest >= STALL_DAYS && longest === peak;
    return `<section class="kb-col${worst ? ' is-worst' : ''}" data-step="${key}" aria-label="${label}"><header><i class="st-ico ${tone}" data-k="${key}" aria-hidden="true"></i><span class="kb-name">${label}</span><b>${list.length}</b>${longest ? `<span class="col-max${worst ? ' stall' : ''}" title="${worst ? '瓶颈：这一步等得最久' : '本环节最久的等待时间'}">${worst ? icon('alert') : ''}<span>${longest} 天</span></span>` : ''}</header><ul>${list.map(e=>unitCard(e,inProject(page))).join('')}</ul>${key==='design' && upload ? `<button type="button" class="kb-add" data-action="drawing-batch"${addAttrs(page)}>${icon('plus')}<span>上传图纸包</span></button>` : ''}</section>`;
  };
  return `<div class="kb kb-wide" data-board="drawings">${FLOW_STEPS.filter(([, ,statuses])=>!f.status || statuses.includes(f.status)).map(column).join('')}</div>`;
}
/* ---------- 处理人视图：在审图纸按「现在在谁手里」汇总，等待最久的人排在最前 ---------- */
function peopleView(items){
  const flow = items.filter(inFlight);
  if(!flow.length) return empty('暂无在审图纸');
  const groups = new Map();
  // 有会签的图纸在每一位还没通过的人名下各出现一次：他们每个人都在让这张图等待。
  for(const e of flow) for(const id of holdersOf(e)){
    if(!groups.has(id)) groups.set(id,[]);
    groups.get(id).push(e);
  }
  const ranked = [...groups].map(([id,list])=>({id,list:list.sort(byWait),longest:Math.max(...list.map(waitDays))})).sort((a,b)=>b.longest-a.longest || b.list.length-a.list.length);
  const row = e => `<li><button type="button" class="pq-item" data-action="${unitAction(e)}" data-id="${e.id}"><span class="type ${e.pack ? 'pack' : 'sheet'}">${icon(e.pack ? 'folder' : 'file')}</span><span class="pq-title">${esc(e.title)}</span><span class="pq-proj">${projectChip(e.project_id)}</span><span class="pq-step">${tag(drawingStatus,e.status)}</span>${waitChip(e)}</button></li>`;
  const person = ({id,list,longest}) => {
    const m = member(id);
    return `<section class="pq"><header>${id == null ? '<span class="who"><span>未指定</span></span>' : who(id)}${m ? `<small>${esc(roles[m.role]?.[0] || '')}${m.team ? ` · ${esc(m.team)}` : ''}</small>` : ''}<span class="pq-count">${list.length} 件</span><span class="wait${longest >= STALL_DAYS ? ' stall' : ''}">${longest ? `最久 ${longest} 天` : '今天'}</span></header><ul>${list.map(row).join('')}</ul></section>`;
  };
  return `<div class="pq-list">${ranked.map(person).join('')}</div>`;
}

/* ---------- 甘特图：任务按项目分组，条形从派发日期画到截止日期 ---------- */
function ganttView(items,page='tasks'){
  const adding = canAddTask(page);
  if(!items.length) return empty('暂无任务','',adding ? `<button type="button" class="button primary" data-action="new-task"${addAttrs(page)}>${icon('plus')}派发任务</button>` : '');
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
    if(!end) return `<span class="gt-open" style="left:${x(start)}px">未设截止</span>`;
    const length = dayGap(start,end)+1, left = x(start), width = length*dw;
    const label = `${t.title} · ${dayKey(start)} 至 ${dayKey(end)}`;
    // 条形够宽就把天数写在条形里（Lark 的写法），太窄才写在右边。
    const inside = width >= 56;
    return `<button type="button" class="gt-bar ${taskTone(t)}" style="left:${left}px;width:${width}px" data-action="task" data-id="${t.id}" title="${esc(label)}" aria-label="${esc(label)}">${inside ? `<span>${length} 天</span>` : ''}${t.can_edit ? `<i class="gt-grip" data-grip="${t.id}" data-end="${dayKey(end)}" title="拖动改截止日期" aria-hidden="true"></i>` : ''}</button>${inside ? '' : `<span class="gt-len" style="left:${left+width+6}px">${length} 天</span>`}`;
  };
  let body = '';
  for(const [pid,list] of groups){
    const closed = viewState.collapsed.has(String(pid));
    body += `<div class="gt-row gt-group"><div class="gt-left"><button type="button" class="gt-toggle" data-action="view-gantt-toggle" data-id="${pid}" aria-expanded="${!closed}" aria-label="${closed ? '展开' : '收起'}">${icon(closed ? 'chevron' : 'down')}</button>${projectChip(pid)}<b>${list.length}</b></div><div class="gt-track"></div></div>`;
    if(!closed) body += list.map(row=>`<div class="gt-row"><div class="gt-left"><button type="button" class="gt-name" data-action="task" data-id="${row.t.id}" title="${esc(row.t.title)}">${esc(row.t.title)}</button>${who(row.t.assignee_id)}</div><div class="gt-track">${bar(row)}</div></div>`).join('');
    // 每个项目末尾一行用来新建：点左边的按钮，或直接点时间轴上的某一天（那一天就是截止日期）。
    if(!closed && adding && project(pid)?.status!=='closed') body += `<div class="gt-row gt-addrow"><div class="gt-left"><button type="button" class="gt-add" data-action="new-task" data-project="${pid}">${icon('plus')}<span>派发任务</span></button></div><div class="gt-track" data-gt-add="${pid}" title="点击日期派发任务"><i class="gt-ghost" aria-hidden="true"></i></div></div>`;
  }
  const scale = `<div class="seg" role="group" aria-label="时间刻度">${[['week','周'],['month','月'],['quarter','季']].map(([id,label])=>`<button type="button" data-action="view-gantt-scale" data-id="${id}" aria-pressed="${viewState.scale===id}">${label}</button>`).join('')}</div>`;
  const legend = `<div class="gt-legend" aria-label="条形颜色">${[['plan','待开始'],['run','进行中'],['done','已完成'],['late','已逾期']].map(([tone,label])=>`<span><i class="${tone}"></i>${label}</span>`).join('')}</div>`;
  queueMicrotask(()=>{
    const box = document.querySelector('.gt-scroll');
    if(!box) return;
    box.scrollLeft = viewState.ganttLeft ?? Math.max(0,x(today)-Math.max(120,(box.clientWidth-GANTT_LEFT)/3));
    box.addEventListener('scroll',()=>{viewState.ganttLeft = box.scrollLeft;},{passive:true});
  });
  return `<div class="gt-tools">${scale}<button type="button" class="button compact" data-action="view-gantt-today">今天</button>${legend}</div>
    <div class="gt-scroll" tabindex="0" role="region" aria-label="甘特图" data-today="${x(today)}" data-min="${dayKey(min)}" data-dw="${dw}" style="--dw:${dw}px;--tw:${days*dw}px"><div class="gt-inner">
      <div class="gt-row gt-head"><div class="gt-left"><span class="gt-name">任务</span><span class="who">负责人</span></div><div class="gt-track"><div class="gt-months">${months}</div><div class="gt-days${step===1 ? '' : ' weekly'}">${ticks}</div></div></div>
      ${body}<div class="gt-lines" aria-hidden="true">${lines}</div><i class="gt-today" aria-hidden="true" style="left:${GANTT_LEFT+x(today)+dw/2}px"></i>
    </div></div>`;
}

/* ---------- 日历：按截止日期把任务、项目和个人任务放进当天的格子 ---------- */
function calendarView(items,page='tasks'){
  const f = viewFilter(page);
  const dispatch = canAddTask(page), personal = !dispatch && !inProject(page) && Array.isArray(state.personal_tasks);
  const base = viewState.calMonth || new Date();
  const year = base.getFullYear(), month = base.getMonth();
  const first = new Date(year,month,1);
  const lead = (first.getDay()+6)%7;
  const weeks = Math.ceil((lead+new Date(year,month+1,0).getDate())/7);
  const days = viewState.calDays;
  days.clear();
  const push = (key,entry)=>{if(!days.has(key)) days.set(key,[]);days.get(key).push(entry);};
  for(const t of items) if(t.due_at) push(String(t.due_at).slice(0,10),{action:'task',id:t.id,title:t.title,tone:taskTone(t),symbol:''});
  // 第五十三版：项目截止日期、周末要不要显示，在「显示选项」里定；图例只列这张日历上真的有的几种。
  const calOpt = typeof tasksPrefs==='function' ? tasksPrefs().cal : {deadlines:true,rest:true};
  const showMile = calOpt.deadlines!==false && !f.status, showRest = calOpt.rest!==false;
  if(showMile) for(const p of state.projects) if(p.due_at && (!f.project || String(p.id)===f.project) && matches(f.q,p.code,p.name)) push(String(p.due_at).slice(0,10),{action:'project',id:p.id,title:p.name,tone:'mile',symbol:'folder'});
  const showOwn = ['open','mine','all'].includes(f.scope) && !f.project && (typeof taskPersonalMode!=='function' || taskPersonalMode()!=='hide');
  if(showOwn) for(const t of myPersonalTasks()) if(t.due_at && (f.scope==='mine' || t.status!=='done') && (!f.status || t.status===f.status) && matches(f.q,t.title)) push(String(t.due_at).slice(0,10),{action:'personal',id:t.id,title:t.title,tone:'own',symbol:'clock'});
  const item = e => calItem(e);
  const today = todayDate();
  let cells = '';
  for(let i = 0; i < weeks*7; i++){
    if(!showRest && i % 7 > 4) continue;
    const d = addDays(first,i-lead), key = dayKey(d), list = days.get(key) || [];
    const shown = list.length > 4 ? list.slice(0,3) : list;
    // 今天及以后的格子可以直接新建，截止日期就是这一天。
    const add = key < today || !(dispatch || personal) ? '' : `<button type="button" class="cal-add" data-action="${dispatch ? 'new-task' : 'new-personal'}" data-due="${key}"${dispatch ? addAttrs(page) : ''} aria-label="${dispatch ? '派发任务' : '新建个人任务'} ${key}" title="${dispatch ? '派发任务' : '新建个人任务'}">${icon('plus')}</button>`;
    cells += `<div class="cal-cell${d.getMonth()!==month ? ' out' : ''}${key===today ? ' today' : ''}"><span class="cal-num">${d.getDate()}</span>${add}${shown.map(item).join('')}${list.length > shown.length ? `<button type="button" class="cal-more" data-action="view-cal-day" data-id="${key}">+${list.length-shown.length}</button>` : ''}</div>`;
  }
  const legend = `<div class="gt-legend is-dots" aria-label="颜色说明">${[['plan','待开始'],['run','进行中'],['done','已完成'],['late','已逾期']].map(([tone,label])=>`<span><i class="${tone}"></i>${label}</span>`).join('')}${[...(showMile ? [['folder','项目截止']] : []),...(showOwn ? [['clock','个人任务']] : [])].map(([symbol,label])=>`<span class="lg-kind">${icon(symbol)}${label}</span>`).join('')}</div>`;
  return `<div class="cal"><header class="cal-head"><h2>${year} 年 ${month+1} 月</h2><button type="button" class="button compact" data-action="view-cal-month" data-id="0">今天</button><button type="button" class="button icon compact cal-prev" data-action="view-cal-month" data-id="-1" aria-label="上个月" title="上个月">${icon('chevron')}</button><button type="button" class="button icon compact" data-action="view-cal-month" data-id="1" aria-label="下个月" title="下个月">${icon('chevron')}</button>${legend}</header><div class="cal-week${showRest ? '' : ' no-rest'}" aria-hidden="true">${[...'一二三四五六日'].slice(0,showRest ? 7 : 5).map(d=>`<span>${d}</span>`).join('')}</div><div class="cal-grid${showRest ? '' : ' no-rest'}">${cells}</div></div>`;
}

/* ---------- 视图内的操作 ---------- */
function viewAction(button,action,id){
  if(typeof wkAction==='function' && wkAction(button,action,id)) return;
  if(typeof planAction==='function' && planAction(button,action,id)) return;
  const page = button.dataset.page || navPage();
  const tasksPage = typeof projectCtx==='function' && projectCtx() ? 'ptasks' : 'tasks';
  if(typeof pageAction==='function' && pageAction(button,action,id)) return;
  if(action==='tab'){
    if(!VIEWS[page]?.some(([key])=>key===id)) return;
    viewState[page] = id;
    if(page==='tasks') tasksPrefSet({view:id});
    viewState.ganttLeft = null;
    render();
    document.querySelector(`[data-action="view-tab"][data-id="${id}"]`)?.focus({preventScroll:true});
    document.getElementById(`results-${page}`)?.classList.add('is-switch');
    return;
  }
  if(action==='gantt-scale'){viewState.scale = id;viewState.ganttLeft = null;return updateResults(tasksPage);}
  if(action==='gantt-toggle'){
    if(viewState.collapsed.has(id)) viewState.collapsed.delete(id); else viewState.collapsed.add(id);
    const top = document.querySelector('.gt-scroll')?.scrollTop || 0;
    updateResults(tasksPage);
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
    return updateResults(tasksPage);
  }
  if(action==='cal-day'){
    const list = viewState.calDays.get(id) || [];
    return openDialog(id,`<ul class="cal-daylist">${list.map(e=>`<li>${typeof calItem==='function' ? calItem(e) : `<button type="button" class="cal-item ${e.tone}" data-action="${e.action}" data-id="${e.id}">${e.symbol ? icon(e.symbol) : ''}<span>${esc(e.title)}</span></button>`}</li>`).join('')}</ul>`,{footer:btn('关闭','close')});
  }
}

/* ---------- 甘特图：在项目末尾一行的时间轴上点某一天，直接派发截止在这一天的任务 ---------- */
function ganttDay(track,event){
  const box = track.closest('.gt-scroll'), dw = Number(box?.dataset.dw) || 16;
  const index = Math.max(0,Math.floor((event.clientX-track.getBoundingClientRect().left)/dw));
  return {index,dw,date:dayKey(addDays(dayOf(box.dataset.min),index))};
}
document.addEventListener('mousemove',event=>{
  const track = event.target.closest?.('.gt-track[data-gt-add]');
  if(!track) return;
  const {index,dw,date} = ganttDay(track,event), ghost = track.querySelector('.gt-ghost');
  if(ghost){ghost.style.left = `${index*dw}px`;ghost.style.width = `${Math.max(dw,14)}px`;ghost.dataset.date = date.slice(5);}
});
document.addEventListener('click',event=>{
  const track = event.target.closest?.('.gt-track[data-gt-add]');
  if(!track || event.target.closest('button')) return;
  taskForm(null,track.dataset.gtAdd,{due:ganttDay(track,event).date});
});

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
  if(sel.dataset.combo || sel.multiple || sel.options.length < COMBO_MIN || sel.closest('.ag-form,.ag-bar,.combo,.ie-wrap')) return;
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
// 打开的列表浮在最上层（popover），位置按按钮算：这样不会被带圆角、会裁切的容器（子任务清单、弹窗）切掉一半，
// 下面放不下就朝上开。combo.wrap 记着是哪个下拉打开的，因为列表不在它里面了。
const combo = {wrap:null, pop:null};
function closeCombo(){
  if(!combo.wrap) return;
  combo.wrap.classList.remove('open');
  combo.wrap.querySelector('.combo-btn')?.setAttribute('aria-expanded','false');
  combo.pop?.remove();
  Object.assign(combo,{wrap:null,pop:null});
}
function placeCombo(){
  const {wrap,pop} = combo;
  if(!wrap?.isConnected) return closeCombo();
  const box = wrap.getBoundingClientRect();
  pop.style.minWidth = `${Math.round(box.width)}px`;
  const list = pop.querySelector('ul');
  list.style.maxHeight = '';
  const below = innerHeight-box.bottom-12, above = box.top-12, up = pop.offsetHeight > below && above > below;
  list.style.maxHeight = `${Math.max(96,Math.min(248,(up ? above : below)-(pop.offsetHeight-list.offsetHeight)))}px`;
  pop.style.left = `${Math.round(Math.max(8,Math.min(innerWidth-pop.offsetWidth-8,box.left)))}px`;
  pop.style.top = `${Math.round(up ? box.top-pop.offsetHeight-4 : box.bottom+4)}px`;
}
function openCombo(wrap){
  closeCombo();
  const sel = wrap.querySelector('select');
  if(sel.disabled) return;
  const pop = document.createElement('div');
  pop.className = 'combo-pop';
  pop.setAttribute('popover','manual');
  // 分了组的下拉（optgroup）在列表里保留组名；没有值的那一项是占位（「负责人」「请选择」），不当成选项列出来。
  let index = -1;
  const item = o => {index++;return o.value==='' && sel.options.length > 1 ? '' : `<li role="option" data-index="${index}" aria-selected="${o.selected}"${o.disabled ? ' aria-disabled="true"' : ''}>${esc(o.textContent)}</li>`;};
  const rows = [...sel.children].map(node=>node.tagName==='OPTGROUP' ? `<li class="combo-group" role="presentation" aria-disabled="true">${esc(node.label)}</li>${[...node.children].map(item).join('')}` : item(node)).join('');
  pop.innerHTML = `<label class="search">${icon('search')}<input type="search" class="combo-q" aria-label="筛选选项" placeholder="输入关键字筛选" autocomplete="off"></label><ul role="listbox">${rows}</ul><p class="combo-none" hidden>没有匹配的选项</p>`;
  (wrap.closest('dialog[open]') || document.body).append(pop);
  try{pop.showPopover();}catch{/* 旧浏览器没有 popover：按固定定位显示 */}
  Object.assign(combo,{wrap,pop});
  wrap.classList.add('open');
  wrap.querySelector('.combo-btn').setAttribute('aria-expanded','true');
  placeCombo();
  pop.querySelector('[aria-selected="true"]')?.scrollIntoView({block:'nearest'});
  pop.querySelector('.combo-q').focus({preventScroll:true});
}
function pickCombo(item){
  if(!item || item.getAttribute('aria-disabled') === 'true' || !combo.wrap) return;
  const wrap = combo.wrap, sel = wrap.querySelector('select');
  sel.selectedIndex = Number(item.dataset.index);
  closeCombo();
  if(!wrap.dataset.keep) comboLabel(wrap);
  sel.dispatchEvent(new Event('input',{bubbles:true}));
  sel.dispatchEvent(new Event('change',{bubbles:true}));
  wrap.querySelector('.combo-btn')?.focus({preventScroll:true});
}
document.addEventListener('click',event=>{
  const label = event.target.closest?.('label[for]');
  const target = label && document.getElementById(label.htmlFor);
  if(target?.dataset.combo){event.preventDefault();return openCombo(target.parentElement);}
  const item = event.target.closest?.('.combo-pop li');
  if(item) return pickCombo(item);
  const button = event.target.closest?.('.combo-btn');
  if(button){event.stopPropagation();return button.parentElement.classList.contains('open') ? closeCombo() : openCombo(button.parentElement);}
  if(!event.target.closest?.('.combo-pop')) closeCombo();
},true);
document.addEventListener('scroll',event=>{if(combo.pop && !combo.pop.contains(event.target)) closeCombo();},{capture:true,passive:true});
window.addEventListener('resize',closeCombo);
document.addEventListener('input',event=>{
  if(event.target.matches?.('.combo-q')){
    const pop = event.target.closest('.combo-pop'), query = event.target.value;
    let shown = 0;
    for(const item of pop.querySelectorAll('li:not(.combo-group)')){item.hidden = !matches(query,item.textContent);if(!item.hidden) shown++;}
    // 一组里一个都不剩，组名也收起来。
    for(const group of pop.querySelectorAll('li.combo-group')){let next = group.nextElementSibling, any = false;while(next && !next.classList.contains('combo-group')){if(!next.hidden) any = true;next = next.nextElementSibling;}group.hidden = !any;}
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
  if(event.key === 'Escape'){event.preventDefault();event.stopPropagation();const wrap = combo.wrap;closeCombo();return wrap?.querySelector('.combo-btn')?.focus({preventScroll:true});}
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
window.setInterval(()=>document.querySelectorAll('.combo:not([data-keep])').forEach(comboLabel),400);
