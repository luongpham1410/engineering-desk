/* ---------- 第三十七版：任务类型、各小组的工作、按自己的习惯安排界面 ----------
   这一版把另一份试改稿里的功能接了过来，样式沿用现在的设计：
   · 任务多了一个「类型」：输入、采购申请、图纸、物料清单、输出（一个项目的工作大致按这个顺序走）。
   · 项目进度用百分比：按一级任务平均，有子任务的任务按子任务完成的份数算（后台 task_portions）。
   · 项目概览多了「各小组的工作」：一行一个小组，写出负责人、进度和五种类型各完成了几条。
   · 首页可以直接在页面上编辑：拖动调整顺序，点 − 移除，下面的「可添加」里加回来。
   · 任务页的「显示」面板：看板按状态还是按类型分列、卡片上显示哪些内容。
   · 设置里可以选强调色。默认还是蓝色；逾期红、等待黄、完成绿不跟着变。
   这些个人设置存在账号上（members.overview_prefs 里的 ui），换一台电脑、换成桌面客户端都还在。 */

/* ---------- 个人设置：先改本地，稍后一次存到后台 ---------- */
let uiCache = null, uiCacheFor = null, uiTimer = 0;
function uiAll(){
  const uid = state?.user?.id ?? null;
  if(uiCacheFor!==uid){uiCacheFor = uid;uiCache = null;}
  if(!uiCache){
    const server = state?.overview_prefs?.ui;
    let local = null;
    try{local = JSON.parse(localStorage.getItem(`desk.ui.${uid}`));}catch{/* 读不到就用后台的 */}
    uiCache = (server && Object.keys(server).length ? server : local) || {};
  }
  return uiCache;
}
function uiPref(key){return uiAll()[key];}
function uiPrefSet(key,value){
  const all = {...uiAll()};
  if(value == null) delete all[key];else all[key] = value;
  uiCache = all;
  try{localStorage.setItem(`desk.ui.${state.user.id}`,JSON.stringify(all));}catch{/* 存不了就只靠后台 */}
  clearTimeout(uiTimer);
  uiTimer = setTimeout(()=>{
    api('overview/preferences',{method:'PATCH',body:{ui:all}}).then(prefs=>{if(state) state.overview_prefs = prefs;}).catch(()=>{/* 旧后台不认识这一项：设置仍然留在这台电脑上 */});
  },500);
}

/* ---------- 强调色 ---------- */
const ACCENTS = [['blue','蓝色'],['teal','青色'],['indigo','靛蓝'],['plum','紫红'],['slate','灰蓝']];
function accentNow(){const saved = uiPref('accent');return ACCENTS.some(([key])=>key===saved) ? saved : 'blue';}
function applyAccent(){
  const root = document.documentElement, now = state?.user ? accentNow() : 'blue';
  if(now==='blue') delete root.dataset.accent;else root.dataset.accent = now;
}
function accentPicker(){
  const now = accentNow();
  return `<fieldset class="accent-options"><legend>强调色</legend><div class="ac-row" role="group" aria-label="强调色">${ACCENTS.map(([key,label])=>`<button type="button" class="ac-sw ac-${key}" data-action="view-accent" data-id="${key}" aria-pressed="${now===key}"><i aria-hidden="true"></i><span>${label}</span></button>`).join('')}</div><p class="ac-hint">按钮、链接和选中的地方用这个颜色。逾期、等待、完成的颜色不变。</p></fieldset>`;
}

/* ---------- 任务类型 ---------- */
const TASK_TYPES = [['input','输入'],['purchase_requisition','采购申请'],['drawing','图纸'],['bill_of_materials','物料清单'],['output','输出']];
function taskTypeLabel(key){return TASK_TYPES.find(([id])=>id===key)?.[1] || '未分类';}
function typeChip(t){return t.task_type ? `<span class="chip ty-chip">${taskTypeLabel(t.task_type)}</span>` : '';}
function taskTypeOptions(selected=''){return option('','未分类',selected)+TASK_TYPES.map(([id,label])=>option(id,label,selected)).join('');}
function taskTypeFilter(page){
  const f = filters[page];
  return `<select class="filter" data-filter-page="${page}" data-filter="type" aria-label="按类型筛选">${option('','所有类型',f.type || '')}${TASK_TYPES.map(([id,label])=>option(id,label,f.type || '')).join('')}${option('none','未分类',f.type || '')}</select>`;
}
function typeMatch(t,type){return !type || (type==='none' ? !t.task_type : t.task_type===type);}
function dueMatch(t,due){
  if(!due) return true;
  if(due==='late') return isLate(t);
  if(t.status==='done' || !t.due_at || isLate(t)) return false;
  return dayGap(dayOf(todayDate()),dayOf(t.due_at)) <= 7;
}
// 任务弹窗里的「类型」一行：派发人和管理员直接在下拉里改，改了就保存；其他人只看。
function taskTypeRow(t){
  const list = dialog.querySelector('.fr');
  if(!list || list.querySelector('[data-type-row]') || !('task_type' in t)) return;
  const value = t.can_set_type ? `<select class="ty-select" data-task-type="${t.id}" aria-label="类型">${taskTypeOptions(t.task_type || '')}</select>` : `<span${t.task_type ? '' : ' class="muted"'}>${taskTypeLabel(t.task_type)}</span>`;
  list.insertAdjacentHTML('beforeend',`<div data-type-row><dt><span>类型</span></dt><dd>${value}</dd></div>`);
}
async function taskTypeSave(id,value){
  try{
    await api(`tasks/${encodeURIComponent(id)}`,{method:'PATCH',body:{task_type:value}});
    state = await api('state');
    todoBaseline = todoMap(state);
    refreshViews();
    showToast('类型已修改');
  }catch(error){
    refreshViews();
    showToast(error.message,true);
  }
}
document.addEventListener('change',event=>{
  const select = event.target.closest?.('[data-task-type]');
  if(select) taskTypeSave(select.dataset.taskType,select.value);
});

/* ---------- 进度条和百分比 ---------- */
function projectPercent(p){return Number(p.stats?.progress?.percent ?? (p.stats?.tasks ? Math.floor((p.stats.tasks_done || 0)*100/p.stats.tasks) : 0));}
function pctBar(percent,cls=''){return `<span class="pg ${cls}" role="img" aria-label="进度 ${percent}%"><i style="width:${Math.max(0,Math.min(100,percent))}%"></i></span>`;}

/* ---------- 首页的项目卡片（精简版）：封面、名称、进度百分比、各小组的进度、截止日期 ----------
   原来卡片上的图纸张数、在审环节和成员头像收到项目页和悬停卡片里，卡片只回答「做到哪了、哪个小组落后」。 */
const TASK_TYPE_SHORT = {input:'输入',purchase_requisition:'采购',drawing:'图纸',bill_of_materials:'BOM',output:'输出'};
// 一个项目里五种任务类型各有几条、完成几条、逾期几条（后台按小组给，这里加起来；team 有值时只算这个小组）。
function typeTotals(p,team=''){
  const out = {};
  for(const t of p.stats?.teams || []){
    if(team && (t.team || '-')!==team) continue;
    for(const [key,c] of Object.entries(t.types || {})){
      const sum = out[key] || (out[key] = {n:0,done:0,late:0});
      sum.n += c.n;sum.done += c.done;sum.late += c.late;
    }
  }
  return out;
}
// 工作流一行五格：输入、采购、图纸、物料、输出，每格一条进度和「完成数/总数」。做完的打勾，有逾期的数字标红，没有任务的写一条短横线。
function workPipe(p){
  const totals = typeTotals(p);
  const step = ([key,label]) => {
    const c = totals[key] || {n:0,done:0,late:0};
    const tone = !c.n ? 'none' : c.done===c.n ? 'done' : c.late ? 'late' : 'open';
    return `<li class="wp-step is-${tone}" title="${label}"><span class="wp-name">${TASK_TYPE_SHORT[key]}</span><span class="wp-bar"><i style="width:${c.n ? Math.round(c.done*100/c.n) : 0}%"></i></span><span class="wp-n">${tone==='done' ? icon('check') : ''}<span>${c.n ? `${c.done}/${c.n}` : '—'}</span></span></li>`;
  };
  return `<ol class="wp" aria-label="工作流">${TASK_TYPES.map(step).join('')}</ol>`;
}
function projectCard(p){
  const st = p.stats || {}, closed = p.status==='closed', percent = projectPercent(p);
  const mine = state.tasks.filter(t=>t.project_id===p.id && taskMine(t) && t.status!=='done').length;
  return `<li><div class="pc has-cover is-lean${closed ? ' is-closed' : ''}" role="button" tabindex="0" data-action="project" data-id="${p.id}">${coverBox(p,'pc-cover',`${closed ? '<span class="cp-tag">已关闭</span>' : ''}${projectQuick(p)}`)}<span class="pc-head"><span class="pc-titles"><strong class="pc-name">${esc(p.name)}</strong><span class="mono pc-code">${esc(p.code)}</span></span></span>
    <span class="pc-prog" title="项目进度：按一级任务平均，子任务计入"><span class="pc-pct"><b>${percent}</b><i>%</i></span>${pctBar(percent,'is-big')}</span>
    ${st.tasks ? workPipe(p) : '<span class="pc-none">尚未派发任务</span>'}
    <span class="pc-foot">${st.tasks_late ? `<span class="wait stall">${st.tasks_late} 条任务逾期</span>` : ''}${mine ? `<span class="pc-mine">我的任务 <b>${mine}</b></span>` : ''}<span class="pc-due">${dueFact(p.due_at,closed)}</span></span></div></li>`;
}

/* ---------- 首页：直接在页面上编辑 ----------
   首页由四块组成：项目、待我处理、等别人处理、截止日历。点「编辑首页」以后：
   · 每一块上面出现一条把手：拖动整块调整顺序（也可以用上移、下移），点 − 移除；
   · 移除的块排在最下面的「可添加」里，点一下加回来；
   · 「完成」退出编辑。改动当场生效、自动保存，不用另外点保存。
   「待我处理」和「等别人处理」挨在一起时并排（一宽一窄），分开时各占一行。 */
const HOME_SECTIONS = [['projects','项目进度'],['work','待我处理'],['waiting','等别人处理'],['calendar','截止日历']];
function homeLayout(){
  const all = HOME_SECTIONS.map(([key])=>key), saved = uiPref('home') || {};
  // 默认顺序跟着角色走：管项目的人（组长、管理员）先看项目进度，再看要自己处理的事；成员先看自己手上的事，项目排在后面。
  const base = canRootTask() ? ['projects','work','waiting','calendar'] : ['work','waiting','projects','calendar'];
  const kept = (saved.order || []).filter(key=>all.includes(key));
  const order = kept.length ? [...kept,...base.filter(key=>!kept.includes(key))] : base;
  const hidden = new Set((saved.hidden || []).filter(key=>all.includes(key)));
  return {order,hidden};
}
function homeLayoutSave(change){
  const {order,hidden} = homeLayout(), next = {order:[...order],hidden:[...hidden]};
  change(next);
  uiPrefSet('home',next);
  render();
}
function homeFlow(){
  const {order,hidden} = homeLayout(), editing = Boolean(board.homeEdit);
  const draw = {projects:homeProjectList,work:homeWork,waiting:homeWaiting,calendar:homeCalendar};
  const label = Object.fromEntries(HOME_SECTIONS);
  const shown = order.filter(key=>!hidden.has(key)).map(key=>[key,draw[key]()]).filter(([,html])=>html || editing);
  const bar = (key,i) => editing ? `<div class="hs-bar"><span class="hs-grip" title="拖动调整顺序">${icon('grip')}<span>拖动</span></span><span class="hs-btns"><button type="button" class="button icon compact hs-up" data-action="view-home-move" data-id="${key}" data-dir="-1" aria-label="上移" title="上移"${i ? '' : ' disabled'}>${icon('down')}</button><button type="button" class="button icon compact" data-action="view-home-move" data-id="${key}" data-dir="1" aria-label="下移" title="下移"${i < shown.length-1 ? '' : ' disabled'}>${icon('down')}</button><button type="button" class="hs-remove" data-action="view-home-hide" data-id="${key}" aria-label="移除${label[key]}" title="移除">−</button></span></div>` : '';
  const block = ([key,html],i,cls) => `<div class="hs hs-${key} ${cls}" data-home="${key}"${editing ? ` draggable="true" aria-label="${label[key]}"` : ''}>${editing ? `${bar(key,i)}<div class="hs-body">${html || `<div class="hs-empty">${icon('check')}<span><b>${label[key]}</b>：现在没有内容</span></div>`}</div>` : html}</div>`;
  // 不在编辑时，每一块的内容直接放在这一层里（不多包一层），原来按「.home-side > .home-panel」写的版式规则照旧生效。
  let html = '';
  for(let i = 0;i < shown.length;i++){
    const key = shown[i][0], next = shown[i+1]?.[0];
    if((key==='work' && next==='waiting') || (key==='waiting' && next==='work')){
      const side = k => k==='work' ? 'home-main' : 'home-side';
      html += `<div class="home-grid${key==='waiting' ? ' is-flip' : ''}">${block(shown[i],i,side(key))}${block(shown[i+1],i+1,side(next))}</div>`;
      i++;
    }else if(key==='work' || key==='waiting') html += `<div class="home-grid is-solo">${block(shown[i],i,'home-main')}</div>`;
    else html += block(shown[i],i,'');
  }
  const off = order.filter(key=>hidden.has(key));
  const editBar = editing ? `<div class="he-bar" role="region" aria-label="编辑首页"><span class="he-tip">${icon('grip')}<span>拖动调整顺序，点 − 移除。改动自动保存。</span></span><span class="he-acts"><button type="button" class="button" data-action="view-home-reset">恢复默认</button><button type="button" class="button primary" data-action="view-home-done">完成编辑</button></span></div>` : '';
  const tray = editing && off.length ? `<div class="he-tray"><span class="he-k">可添加</span>${off.map(key=>`<button type="button" class="he-add" data-action="view-home-show" data-id="${key}">${icon('plus')}<span>${label[key]}</span></button>`).join('')}</div>` : '';
  const none = !shown.length && !editing ? `<div class="hs-empty is-all">${icon('settings')}<span>首页上的内容都被移除了。</span><button type="button" class="button" data-action="view-home-edit">编辑首页</button></div>` : '';
  const entry = editing ? '' : `<div class="home-edit"><button type="button" class="text-button" data-action="view-home-edit">${icon('settings')}<span>编辑首页</span></button></div>`;
  return `${editBar}<div class="home-flow${editing ? ' is-editing' : ''}">${html}${none}</div>${tray}${entry}`;
}
// 拖动：整块都能抓。落在另一块的上半（并排时是左半）就排到它前面，下半就排到后面；落点用一条蓝线标出来。
const homeDrag = {key:null,over:null,after:false};
function homeDropClear(){document.querySelectorAll('.hs.drop-before,.hs.drop-after').forEach(el=>el.classList.remove('drop-before','drop-after'));}
document.addEventListener('dragstart',event=>{
  const block = event.target.closest?.('.home-flow.is-editing .hs');
  if(!block || event.target!==block) return;
  homeDrag.key = block.dataset.home;
  event.dataTransfer.effectAllowed = 'move';
  try{event.dataTransfer.setData('text/plain',homeDrag.key);}catch{/* 有的内核不让写，不影响拖动 */}
  requestAnimationFrame(()=>block.classList.add('is-drag'));
});
document.addEventListener('dragover',event=>{
  if(!homeDrag.key) return;
  const block = event.target.closest?.('.home-flow.is-editing .hs');
  if(!block || block.dataset.home===homeDrag.key) return;
  event.preventDefault();
  const box = block.getBoundingClientRect(), paired = Boolean(block.closest('.home-grid:not(.is-solo)'));
  const after = paired ? event.clientX > box.left+box.width/2 : event.clientY > box.top+box.height/2;
  if(homeDrag.over!==block || homeDrag.after!==after){
    homeDropClear();
    block.classList.add(after ? 'drop-after' : 'drop-before');
    Object.assign(homeDrag,{over:block,after});
  }
});
document.addEventListener('drop',event=>{
  if(!homeDrag.key || !homeDrag.over) return;
  event.preventDefault();
  const from = homeDrag.key, to = homeDrag.over.dataset.home, after = homeDrag.after;
  Object.assign(homeDrag,{key:null,over:null});
  homeLayoutSave(next=>{
    next.order = next.order.filter(key=>key!==from);
    const at = next.order.indexOf(to);
    next.order.splice(at+(after ? 1 : 0),0,from);
  });
});
document.addEventListener('dragend',()=>{
  if(!homeDrag.key && !homeDrag.over) return;
  Object.assign(homeDrag,{key:null,over:null});
  homeDropClear();
  document.querySelectorAll('.hs.is-drag').forEach(el=>el.classList.remove('is-drag'));
});

/* ---------- 任务页：常用的筛选直接摆出来，显示方式收在一个面板里 ----------
   · 两个带数量的快捷筛选：逾期、7 天内截止。再点一下取消。
   · 「显示」面板：看板按状态还是按类型分列；卡片上要不要显示项目、类型、编号、子任务、图纸进度。
     截止日期和负责人一直显示，这两项每个人都要看。面板开着的时候改动当场生效，能看到效果。
   · 上次用的视图会记住，下次进来还是它；第一次进来是看板。 */
const CARD_FIELDS = [['project','项目'],['type','类型'],['subs','子任务'],['docs','图纸进度'],['key','编号']];
function tasksPrefs(){
  const saved = uiPref('tasks') || {};
  return {view:saved.view || '',group:saved.group==='type' ? 'type' : 'status',card:{project:true,type:true,subs:true,docs:true,key:true,...(saved.card || {})}};
}
function tasksPrefSet(change){
  const now = tasksPrefs();
  uiPrefSet('tasks',{...now,...change,card:{...now.card,...(change.card || {})}});
}
function cardShow(key){return tasksPrefs().card[key]!==false;}
function taskGroup(){return tasksPrefs().group;}
function taskQuick(page){
  const f = viewFilter(page);
  if(page==='tasks' && f.scope==='dispatch') return '';
  const base = (typeof shownTasks==='function' ? shownTasksBase(page) : []);
  const chip = (key,label,cls) => {
    const n = base.filter(t=>dueMatch(t,key)).length;
    return n || f.due===key ? `<button type="button" class="${cls}" data-action="view-tasks-due" data-page="${page}" data-id="${key}" aria-pressed="${f.due===key}"><span>${label}</span><b>${n}</b></button>` : '';
  };
  const chips = chip('late','逾期','is-late')+chip('week','7 天内截止','');
  return `<div class="chips tq" data-tq="${page}" role="group" aria-label="快捷筛选"${chips ? '' : ' hidden'}>${chips}</div>`;
}
// 范围、搜索、下拉筛选变了以后只重画结果，这两个数量也要跟着变。
function taskQuickSync(page){
  const box = document.querySelector(`.tq[data-tq="${page}"]`);
  if(box) box.outerHTML = taskQuick(page);
  const summary = document.querySelector('.tk-filter>summary');
  if(summary && page==='tasks') summary.innerHTML = taskFilterSummary(page);
}
// 数快捷筛选的数量时，不带「逾期 / 7 天内」这一条本身，否则选中一个另一个就成了 0。
function shownTasksBase(page){
  const f = filters[page], kept = f.due;
  f.due = '';
  try{return shownTasks(page);}finally{f.due = kept;}
}
function taskDisplayMenu(page='tasks'){
  const prefs = tasksPrefs(), board = viewOf(page)==='board';
  const seg = `<div class="seg" role="group" aria-label="看板分列">${[['status','按状态'],['type','按类型']].map(([key,label])=>`<button type="button" data-action="view-tasks-group" data-id="${key}" aria-pressed="${prefs.group===key}">${label}</button>`).join('')}</div>`;
  const fields = CARD_FIELDS.map(([key,label])=>`<button type="button" class="dp-chip" data-action="view-tasks-card" data-id="${key}" aria-pressed="${prefs.card[key]!==false}">${icon('check')}<span>${label}</span></button>`).join('');
  const more = page==='tasks' ? `<section><h4>更多视图</h4><div class="dp-chips">${VIEWS.tasks.filter(([key])=>!TASK_MAIN_VIEWS.includes(key)).map(([key,label,symbol])=>`<button type="button" class="dp-chip is-view" data-action="view-tab" data-page="tasks" data-id="${key}" aria-pressed="${viewOf(page)===key}">${icon(symbol)}<span>${label}</span></button>`).join('')}</div></section>` : '';
  return `<details class="menu tk-display"${viewState.displayOpen ? ' open' : ''}><summary class="button" title="看板怎么分列、卡片上显示什么">${icon('settings')}<span>显示设置</span></summary><div class="menu-list dp" role="group" aria-label="显示设置">
    <section><h4>看板分列</h4>${seg}<p class="dp-note">${prefs.group==='type' ? '按输入、采购申请、图纸、物料清单、输出分列。' : '按待开始、进行中、已完成分列，可以拖动卡片改状态。'}</p></section>
    <section><h4>卡片上显示</h4><div class="dp-chips">${fields}</div><p class="dp-note">截止日期和负责人一直显示。${board ? '' : '这两项设置用在看板视图里。'}</p></section>
    ${more}
    <footer><button type="button" class="text-button" data-action="view-tasks-reset">恢复默认</button></footer></div></details>`;
}
function reopenDisplay(){render();}
// 「筛选」「显示设置」两个面板开着的时候，页面重画以后还开着：记住它们的开合。
document.addEventListener('toggle',event=>{
  const menu = event.target;
  if(menu.matches?.('.tk-display')) viewState.displayOpen = menu.open;
  else if(menu.matches?.('.tk-filter')) viewState.filterOpen = menu.open;
},true);
const TASK_MAIN_VIEWS = ['board','check','calendar'];
function taskFilterCount(page){const f = filters[page];return [f.type,f.status,f.who].filter(Boolean).length;}
function taskFilterSummary(page){const n = taskFilterCount(page);return `<span>筛选</span>${n ? `<b class="tk-n">${n}</b>` : ''}`;}
function taskFilterMenu(page){
  const f = filters[page];
  const status = `<select class="filter" data-filter-page="${page}" data-filter="status" aria-label="按状态筛选">${option('','全部状态',f.status)}${Object.entries(taskStatus).map(([key,[label]])=>option(key,label,f.status)).join('')}</select>`;
  const people = typeof peopleFilter==='function' ? peopleFilter(page) : '';
  return `<details class="menu tk-filter"${viewState.filterOpen ? ' open' : ''}><summary class="button" title="按类型、状态、负责人筛选">${taskFilterSummary(page)}</summary><div class="menu-list dp" role="group" aria-label="筛选">
    <section><h4>类型</h4>${taskTypeFilter(page)}</section>
    <section><h4>状态</h4>${status}</section>
    ${people ? `<section><h4>负责人</h4>${people}</section>` : ''}
    <footer><button type="button" class="text-button" data-action="view-tasks-clear" data-page="${page}">清除筛选</button></footer></div></details>`;
}

/* ---------- 这一版的动作 ---------- */
function customAction(button,action,id){
  switch(action){
    case 'accent':
      uiPrefSet('accent',id==='blue' ? null : id);
      applyAccent();
      button.closest('.ac-row')?.querySelectorAll('.ac-sw').forEach(el=>el.setAttribute('aria-pressed',String(el.dataset.id===id)));
      return true;
    case 'home-edit': board.homeEdit = true;render();document.querySelector('.he-bar .button.primary')?.focus({preventScroll:true});return true;
    case 'home-done': board.homeEdit = false;render();return true;
    case 'home-reset': uiPrefSet('home',null);render();return true;
    case 'home-hide': homeLayoutSave(next=>{next.hidden = [...new Set([...next.hidden,id])];});return true;
    case 'home-show': homeLayoutSave(next=>{next.hidden = next.hidden.filter(key=>key!==id);});return true;
    case 'home-move':
      homeLayoutSave(next=>{
        const shown = next.order.filter(key=>!next.hidden.includes(key)), at = shown.indexOf(id), swap = shown[at+Number(button.dataset.dir)];
        if(at < 0 || !swap) return;
        const a = next.order.indexOf(id), b = next.order.indexOf(swap);
        [next.order[a],next.order[b]] = [next.order[b],next.order[a]];
      });
      document.querySelector(`.hs[data-home="${id}"] .hs-btns button:not(:disabled)`)?.focus({preventScroll:true});
      return true;
    case 'tasks-due': {
      const page = button.dataset.page || 'tasks';
      filters[page].due = filters[page].due===id ? '' : id;
      render();
      return true;
    }
    case 'tasks-clear': {
      const page = button.dataset.page || 'tasks';
      Object.assign(filters[page],{type:'',status:'',who:''});
      render();
      return true;
    }
    case 'work-team': viewState.wbTeam = viewState.wbTeam===id ? '' : id;render();return true;
    case 'work-done': {
      const open = viewState.wbDone || (viewState.wbDone = new Set());
      if(open.has(id)) open.delete(id);else open.add(id);
      render();
      return true;
    }
    case 'tasks-group': tasksPrefSet({group:id});reopenDisplay();return true;
    case 'tasks-card': tasksPrefSet({card:{[id]:!cardShow(id)}});reopenDisplay();return true;
    case 'tasks-reset': uiPrefSet('tasks',{view:tasksPrefs().view});reopenDisplay();return true;
    default: return false;
  }
}

/* ---------- 第三十八版：项目概览的工作流看板 ----------
   手绘稿上的排法：一个项目的工作从左往右走——输入、采购申请、图纸、物料清单、输出；各小组（电气、机械……）各有负责人。
   · 上面一行是小组：小组名、牵头人、进度。点一个小组，下面的看板只看这个小组的任务，再点一次取消。
   · 看板一列一种任务类型，列头写「完成数 / 总数」。卡片只有名称、状态、截止日期和负责人；做完的收在列底，点开才看。
   · 能派发的人，每一列底下可以直接派发这一类的任务。
   列头的数量是后台按整个项目算的（项目参与人看到同一组数）；卡片只有自己看得到的任务，少了的会写明还有几条。 */
function taskTeam(t){
  let top = t, hops = 0;
  while(top.parent_id != null && hops++ < 20){
    const up = fromId(state.tasks,String(top.parent_id));
    if(!up) break;
    top = up;
  }
  return member(top.assignee_id)?.team || '';
}
function workTeams(p){
  const teams = p.stats?.teams || [];
  if(viewState.wbTeam != null && viewState.wbTeam!=='' && !teams.some(t=>(t.team || '-')===viewState.wbTeam)) viewState.wbTeam = '';
  return teams;
}
// 小组不再单独占一行：是看板标题旁边的一排小按钮（小组名和进度），点一个只看这个小组，下面多一行写牵头人和逾期。
function workStrip(p){
  const teams = workTeams(p);
  if(teams.length < 2) return '';
  const now = viewState.wbTeam || '';
  const chip = t => {
    const key = t.team || '-';
    return `<button type="button" data-action="view-work-team" data-id="${esc(key)}" aria-pressed="${now===key}" title="只看这个小组的任务"><span>${t.team ? esc(t.team) : '未分组'}</span><b>${t.percent}%</b></button>`;
  };
  return `<div class="chips ws" role="group" aria-label="各小组"><button type="button" data-action="view-work-team" data-id="${esc(now)}" aria-pressed="${!now}"${now ? '' : ' disabled'}><span>全部小组</span></button>${teams.map(chip).join('')}</div>`;
}
function workBoard(p){
  const teams = workTeams(p), pick = viewState.wbTeam || '';
  const scope = pick ? teams.filter(t=>(t.team || '-')===pick) : teams;
  const count = key => scope.reduce((sum,t)=>{const c = t.types?.[key];return c ? {n:sum.n+c.n,done:sum.done+c.done,late:sum.late+c.late} : sum;},{n:0,done:0,late:0});
  const mine = state.tasks.filter(t=>t.project_id===p.id && (!pick || (taskTeam(t) || '-')===pick));
  const can = p.status!=='closed' && canRootTask();
  const open = viewState.wbDone || new Set();
  const face = id => member(id) ? `<span class="pc-face" title="${esc(memberName(id))}">${avatar(member(id))}</span>` : '';
  const card = t => {
    const done = t.status==='done', kids = typeof taskKids==='function' ? taskKids(t) : [];
    const subs = kids.length ? `<span class="kb-badge" title="子任务">${icon('checklist')}<span>${kids.filter(k=>k.status==='done').length}/${kids.length}</span></span>` : '';
    return `<li><article class="kb-card wb-card${done ? ' is-done' : ''}" role="button" tabindex="0" data-action="task" data-id="${t.id}"><h4>${esc(t.title)}</h4><footer>${tag(taskStatus,t.status)}<span class="kb-facts">${subs}${done ? '' : dueLabel(t)}${face(t.assignee_id)}</span></footer></article></li>`;
  };
  const column = ([key,label]) => {
    const c = count(key), list = mine.filter(t=>(t.task_type || '')===key).sort((a,b)=>Number(isLate(b))-Number(isLate(a)) || byDue(a,b));
    const todo = list.filter(t=>t.status!=='done'), done = list.filter(t=>t.status==='done');
    const shownDone = open.has(key || 'none');
    const hidden = Math.max(0,c.n-list.length);
    const percent = c.n ? Math.floor(c.done*100/c.n) : 0;
    const body = `${todo.map(card).join('')}${done.length ? `<li class="wb-more"><button type="button" data-action="view-work-done" data-id="${key || 'none'}" aria-expanded="${shownDone}">${icon('chevron')}<span>已完成 ${done.length}</span></button></li>${shownDone ? done.map(card).join('') : ''}` : ''}${hidden ? `<li class="wb-note">另有 ${hidden} 条不在你的可见范围</li>` : ''}`;
    const add = can ? `<button type="button" class="kb-add" data-action="new-task" data-project="${p.id}" data-type="${key}">${icon('plus')}<span>派发任务</span></button>` : '';
    return `<section class="kb-col wb-col${c.n ? '' : ' is-empty'}" aria-label="${label}"><header><span class="kb-name">${label}</span>${c.n ? `<b title="已完成 / 全部">${c.done}/${c.n}</b>` : ''}${c.late ? `<span class="wait stall">逾期 ${c.late}</span>` : ''}</header>${pctBar(percent,'wb-bar')}<ul>${body || '<li class="wb-none">还没有这一类任务</li>'}</ul>${add}</section>`;
  };
  const loose = count('').n || mine.some(t=>!t.task_type);
  const cols = loose ? [...TASK_TYPES,['','未分类']] : TASK_TYPES;
  const team = pick ? teams.find(t=>(t.team || '-')===pick) : null, lead = team ? member((team.owners || [])[0]) : null;
  const about = team ? `<p class="wb-team"><span>牵头人</span>${lead ? `<span class="ws-lead">${avatar(lead)}<b>${esc(lead.name)}</b></span>` : '<span>—</span>'}<span>进度 <b>${team.percent}%</b></span>${team.late ? `<span class="wait stall">逾期 ${team.late}</span>` : ''}</p>` : '';
  return `<section class="wb" aria-label="工作流"><header class="wb-head"><h3>工作流</h3>${workStrip(p)}<button type="button" class="text-button wb-all" data-action="view-ptab" data-id="tasks">全部任务</button></header>${about}<div class="kb wb-kb" style="--wb-cols:${cols.length}">${cols.map(column).join('')}</div></section>`;
}

/* ---------- 第三十八版：任务弹窗分主次 ----------
   进度条（派发、签收、进行中、完成）只是看一眼的，挪到右边资料栏的最上面，竖着排；左边主栏从「下一步做什么」开始。
   右边原来的「状态」一行和左边的状态按钮说的是同一件事，去掉。 */
function taskDialogArrange(){
  const main = dialog.querySelector('.dl-main'), side = dialog.querySelector('.dl-side');
  if(!main || !side) return;
  dialog.classList.add('tk-dialog');
  // 还没签收的任务：下一步是签收，「上传图纸包」先不抢眼（一页只有一个主按钮）。
  dialog.classList.toggle('tk-wait',Boolean(main.querySelector('.tk-head [data-step="receive"]')));
  const steps = main.querySelector('.tk-steps');
  if(steps){steps.classList.add('is-side');side.prepend(steps);}
  side.querySelector('.dl-status')?.remove();
}

/* ---------- 第四十版：首页和项目页各管各的 ----------
   两页以前摆的是同一种项目卡片，新来的人分不清。现在：
   · 首页 = 我今天要做什么。先是待我处理和等别人处理，项目只是一张紧凑的进度清单（一行一个：名称、进度、逾期、截止），
     最多六行，最要紧的在前，点一行出项目弹窗，「全部项目」去项目页。
   · 项目页 = 全部项目。带封面的完整卡片（进度和工作流五格）或者表格，可以搜索、按状态筛选，
     上面一排快捷筛选（有逾期、审签滞留、14 天内截止、有我的任务）从首页挪到了这里。 */
const HOME_PROJECT_TILES = 6;
// 首页的项目是一排小卡片：左边封面，右边名称、进度和一行要紧的事（逾期几条、哪天截止）。
// 比项目页的大卡片小得多，也没有工作流五格——首页只要认得出是哪个项目、走到百分之几。
function homeProjectList(){
  const items = state.projects.filter(p=>p.status!=='closed').sort((x,y)=>projectUrgency(y)-projectUrgency(x) || String(x.due_at || '9999').localeCompare(String(y.due_at || '9999')) || byRecent(x,y));
  if(!items.length) return homeProjects();
  const tile = p => {
    const st = p.stats || {}, percent = projectPercent(p);
    const mine = state.tasks.filter(t=>t.project_id===p.id && taskMine(t) && t.status!=='done').length;
    const flag = st.tasks_late ? `<span class="wait stall">${st.tasks_late} 条任务逾期</span>` : mine ? `<span class="pc-mine">我的任务 <b>${mine}</b></span>` : '';
    return `<li><div class="hp-tile" role="button" tabindex="0" data-action="project" data-id="${p.id}" data-hc-project="${p.id}">${coverBox(p,'hp-cv')}<span class="hp-text"><strong class="hp-name">${esc(p.name)}</strong><span class="hp-prog">${pctBar(percent)}<b>${percent}%</b></span><span class="hp-foot"><span class="hp-flag">${flag}</span><span class="hp-due">${dueFact(p.due_at)}</span></span></span></div></li>`;
  };
  const rest = items.length-HOME_PROJECT_TILES;
  const all = `<a class="text-button" href="#projects">${rest > 0 ? `全部 ${items.length} 个项目` : '全部项目'}</a>`;
  return `<section class="home-projects hp" id="home-projects" aria-label="项目进度"><header class="home-bar"><h2>项目进度</h2><span class="home-count">${items.length}</span>${all}</header><ul class="hp-grid">${items.slice(0,HOME_PROJECT_TILES).map(tile).join('')}</ul></section>`;
}
function projectListTable(items){
  const options = [['all','全部'],['late','有逾期'],['stall','审签滞留'],['soon','14 天内截止'],['mine','有我的任务']];
  const open = items.filter(p=>p.status!=='closed');
  const flags = new Map(open.map(p=>[p.id,projectFlags(p)]));
  const counts = Object.fromEntries(options.map(([id])=>[id,id==='all' ? items.length : open.filter(p=>flags.get(p.id)[id]).length]));
  if(!counts[board.pfilter]) board.pfilter = 'all';
  const usable = options.filter(([id])=>id==='all' || counts[id]);
  const chips = items.length >= 4 && usable.length > 1 ? `<div class="chips pc-filter pj-chips" role="group" aria-label="筛选项目">${usable.map(([id,label])=>`<button type="button" class="${id==='late' ? 'is-late' : ''}" data-action="view-home-pfilter" data-id="${id}" aria-pressed="${board.pfilter===id}"><span>${label}</span><b>${counts[id]}</b></button>`).join('')}</div>` : '';
  const shown = board.pfilter==='all' ? items : open.filter(p=>flags.get(p.id)[board.pfilter]);
  return `${chips}${projectListBody(shown)}`;
}

/* ---------- 第四十三版：派发任务的表单按「什么事、给谁、什么时候」来排 ----------
   派发的人脑子里是这三件事，表单就只把这三件摆在明面上：
   · 什么事：名称；类型是一排看得见的选项（输入、采购申请、图纸、物料清单、输出），点一下选中，再点一下取消，不用打开下拉。
   · 给谁：名单上面多一行「常用」——最近派得最多的人和直属下级，点一下就选中；要找别人再往下搜、往下勾。
   · 什么时候：截止日期和几个常用的日子。
   不常改的收进「更多选项」：派发后立即开始还是稍后开始、给每位负责人单独填名称和日期。
   最下面的按钮写明派给谁（「派给 袁组长」「派发给 3 人」），按下去之前再看一眼。 */
function taskTypeField(selected=''){
  return `<fieldset class="field tf-type"><legend>类型</legend><div class="tf-types">${TASK_TYPES.map(([id,label])=>`<label class="tf-typ"><input type="radio" name="task_type" value="${id}"${selected===id ? ' checked' : ''}><span>${label}</span></label>`).join('')}</div><p class="tf-typehint">可以不选，之后在任务里再改。</p></fieldset>`;
}
function taskFormEnhance(form){
  const main = form.querySelector('.tf-main'), grid = form.querySelector('.form-grid');
  if(!main || !grid) return;
  form.elements.title.placeholder = '例如：一次系统图';
  // 类型：放在名称下面单独一行；选中的再点一下就取消（回到未分类）。
  const type = form.querySelector('.tf-type');
  if(type){
    form.querySelector('.tf-title')?.after(type);
    const radios = [...type.querySelectorAll('input')], mark = () => radios.forEach(r=>{r.dataset.was = r.checked ? '1' : '';});
    type.addEventListener('click',event=>{
      const radio = event.target.closest('input');
      if(!radio) return;
      if(radio.dataset.was==='1') radio.checked = false;
      mark();
    });
    mark();
  }
  // 不常改的两项收起来；从看板「待开始」一列进来的，已经选了「稍后开始」，就展开给人看到。
  const start = form.querySelector('.pick2'), split = form.querySelector('.tf-split'), rows = form.querySelector('[data-personal]');
  if((start || split) && rows){
    const more = document.createElement('details');
    more.className = 'tf-more';
    more.innerHTML = `<summary>${icon('chevron')}<span>更多选项</span></summary><div class="tf-more-body"></div>`;
    const body = more.querySelector('.tf-more-body');
    if(start) body.append(start);
    if(split) body.append(split);
    rows.before(more);
    if(form.querySelector('[name=status][value=pending]')?.checked) more.open = true;
  }
  // 常用的人：我派得最多的在前，再补上直属下级，最多五个。
  const boxes = new Map([...form.querySelectorAll('[name=assignee_ids]')].filter(box=>!box.disabled).map(box=>[Number(box.value),box]));
  const uid = state.user.id, count = new Map();
  for(const t of state.tasks) if(t.created_by===uid && t.assignee_id!==uid && boxes.has(t.assignee_id)) count.set(t.assignee_id,(count.get(t.assignee_id) || 0)+1);
  const often = [...count].sort((a,b)=>b[1]-a[1]).map(([id])=>id);
  for(const m of state.members) if(m.manager_id===uid && boxes.has(m.id) && !often.includes(m.id)) often.push(m.id);
  const roster = form.querySelector('.dispatch-roster');
  if(often.length && roster) roster.insertAdjacentHTML('beforebegin',`<div class="tf-quick" role="group" aria-label="常用"><span class="tf-quick-k">常用</span>${often.slice(0,5).map(id=>`<button type="button" class="tf-q" data-quick-pick="${id}" aria-pressed="false">${avatar(member(id))}<span>${esc(memberName(id))}</span></button>`).join('')}</div>`);
  form.addEventListener('click',event=>{
    const quick = event.target.closest('[data-quick-pick]');
    if(!quick) return;
    const box = boxes.get(Number(quick.dataset.quickPick));
    if(!box) return;
    box.checked = !box.checked;
    box.dispatchEvent(new Event('change',{bubbles:true}));
  });
  // 按钮上写明派给谁。
  const submit = form.querySelector('.dialog-actions button[type=submit]');
  submit?.closest('.dialog-actions')?.insertAdjacentHTML('afterbegin','<p class="tf-cross" hidden></p>');
  const note = form.querySelector('.tf-cross');
  const sync = () => {
    const picked = [...form.querySelectorAll('[name=assignee_ids]:checked')].map(box=>Number(box.value));
    form.querySelectorAll('[data-quick-pick]').forEach(button=>button.setAttribute('aria-pressed',String(picked.includes(Number(button.dataset.quickPick)))));
    // 跨组的人不是马上派到，要等对方直属上级同意：按钮和旁边的一行字都照实写。
    const cross = picked.filter(id=>state.dispatch_routes?.[id]?.cross).length, direct = picked.length-cross;
    if(submit) submit.textContent = !picked.length ? '派发任务' : !direct ? '提交跨组申请' : cross ? `派发 ${direct} 人，申请 ${cross} 人` : picked.length===1 ? `派给 ${memberName(picked[0])}` : `派发给 ${picked.length} 人`;
    if(note){note.hidden = !cross;note.textContent = cross ? `${cross} 人跨组：对方直属上级同意后，任务才派到。` : '';}
  };
  form.addEventListener('change',sync);
  form.addEventListener('click',event=>{if(event.target.closest('[data-unpick]')) sync();});
  sync();
}
