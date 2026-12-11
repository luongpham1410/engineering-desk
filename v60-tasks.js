/* ============================================================================
   Engineering Desk, version 60: the Tasks page, the task window and the small
   parts of the shell that version 59 has and the V2 build does not.

   Method: each part is the version 59 function, copied here under the prefix
   tk6, with its markup and class names kept (the styles are version 59's own,
   in refine.css and desk.css) and only the data access changed to V2's data.
   V2's own functions, actions and API calls stay; they are wrapped, not edited.

   Sections
     1. State, preferences and small parts      (views.js, dash.js)
     2. Tasks page: toolbar, Filter, Display     (workPage, taskToolbar, taskFilterMenu, taskDisplayMenu)
     3. Board, checklist, calendar, table, Gantt (taskBoard, checklistView, calendarView, taskTableX, ganttView)
     4. Lift and drop                            (custom.js "lift")
     5. Dialog stack and motion                  (dash.js dstack, app.js closeDialog, desk.js side panel)
     6. Task window, personal task window, forms (taskHeader, subtaskSection, showTask)
     7. Shell: bell, help, sidebar, hover cards  (notif*, showHelp, side*, hover.js)
     8. Actions and wiring
   ============================================================================ */

/* ---------- 1. State, preferences and small parts ---------- */
filters.tasks.type = filters.tasks.type || '';
const tk6 = {
  calMonth:null, calDays:new Map(), sort:'', dir:1, closed:new Set(), openSubs:new Set(), folded:new Set(),
  scale:'month', ganttLeft:null, collapsed:new Set(), filterOpen:false, displayOpen:false, doneOpen:false,
  pending:null, user:null, closeTimer:0, swapClose:false, subDraft:{id:'', assignee:'', due:''}
};
const TK6_EASE = 'cubic-bezier(.2,.8,.2,1)';
const TK6_MAIN_VIEWS = ['board', 'check', 'calendar'];
const TK6_VIEW_ICONS = {board:'board', check:'checklist', calendar:'calendar', table:'table', gantt:'gantt'};
// Subtasks are not offered in this version (the owner's decision of 10 December 2026): a task that V2 stored under another
// one is shown as an ordinary task, with no parent chip, count or subtask list.
// Round six (message 9): version 59's card fields (custom.js CARD_FIELDS) mapped to V2's tasks. V2 has no parent
// tasks, subtasks or drawing progress; its plan-step tag and file state take the places of the last two.
const TK6_CARD_FIELDS = [['project', '项目'], ['type', '类型'], ['node', '关联步骤'], ['receipt', '签收'], ['files', '文件状态'], ['key', '编号'], ['tick', '完成勾'], ['own', '临时任务标签']];
const TK6_CHECK_GROUPS = [['due', '截止日期'], ['project', '项目'], ['assigner', '派发人']];
// Version 59's task types (input, drawing, output...) do not exist in V2. A V2 task is a WBS design task (finished
// through its plan steps) or an ordinary assigned task; a personal task is the third kind.
const TK6_TYPES = [['wbs', 'WBS 设计任务'], ['task', '一般任务'], ['personal', '临时任务']];
// Version 59's due ranges (TASK_DUE_RANGES), plus V2's "no due date".
const TK6_DUE_RANGES = [['late', '已逾期'], ['1', '明天之前到期'], ['7', '1 周内到期'], ['14', '2 周内到期'], ['21', '3 周内到期'], ['month', '1 个月内到期'], ['none', '未设截止']];
const TK6_GANTT_LEFT = 380, TK6_GANTT_DAY = {week:36, month:16, quarter:6};

function tk6T(text){return window.I18N ? I18N.t(text) : text;}
function tk6Reduced(){return window.matchMedia('(prefers-reduced-motion: reduce)').matches;}
/* Display options (version 59's taskDisplayMenu) live in the shared display menu of v60.js under "tk6Display": every
   choice is saved per account and "Reset to default" clears them. The spec always lists every option, so that
   get() knows each default; the rows the current view does not use are drawn empty. */
const TK6_DM = 'tk6Display';
function tk6DmSpec(view = deskTaskView()){
  const now = v6Dm.has(TK6_DM) ? v6Display(TK6_DM) : {};
  const hidden = (pref, def) => ({type:'html', pref, default:def, html:''});
  const sw = (pref, label, def, shown) => shown ? {type:'switch', pref, label, default:def} : hidden(pref, def);
  const board = view === 'board', cal = view === 'calendar', check = view === 'check';
  const chip = (pref, label) => `<button type="button" class="dp-chip" data-action="view-tk6-dmchip" data-id="${pref}" aria-pressed="${Boolean(now[pref])}">${icon('check')}<span>${label}</span></button>`;
  const fields = board ? `<div class="dp-chips tk6-dpc">${TK6_CARD_FIELDS.filter(([key]) => now.cols !== 'type' || key !== 'type').map(([key, label]) => chip(`c_${key}`, label)).join('')}</div><p class="dp-note">截止日期和负责人一直显示。</p>` : '';
  const rest = ['table', 'gantt'].filter(key => key !== view);
  const more = `<div class="dp-chips tk6-dpc">${rest.map(key => `<button type="button" class="dp-chip is-view" data-action="view-tk6-view" data-id="${key}">${icon(TK6_VIEW_ICONS[key])}<span>${deskTaskViews[key][0]}</span></button>`).join('')}</div>`;
  const sections = [];
  if(board) sections.push({rows:[
    {type:'seg', pref:'cols', label:'看板分列', options:[['status', '按状态'], ['type', '按类型']], default:'status'},
    {type:'switch', pref:'sections', label:'按项目分段', default:true},
    {type:'switch', pref:'tint', label:'卡片按项目上色', default:false}]});
  if(board) sections.push({title:'卡片上显示', rows:[{type:'html', html:fields}]});
  // The three groupings do not fit beside a label in English, so the choice sits under its title (version 59).
  const groupSeg = `<div class="dp-row"><div class="seg" role="group" aria-label="清单分组">${TK6_CHECK_GROUPS.map(([id, label]) => `<button type="button" data-action="view-v6dm" data-dm="${TK6_DM}" data-id="group" data-v="${id}" aria-pressed="${(now.group || 'project') === id}">${label}</button>`).join('')}</div></div>`;
  if(check) sections.push({title:'清单分组', rows:[{type:'html', pref:'group', default:'project', options:TK6_CHECK_GROUPS, html:groupSeg}]});
  if(cal) sections.push({title:'每条上显示', rows:[
    {type:'switch', pref:'cal_who', label:'负责人', default:false},
    {type:'switch', pref:'cal_project', label:'项目', default:false},
    {type:'switch', pref:'cal_type', label:'类型', default:false}]});
  // "Hide completed" (message 9's rule for every long view): finished tasks pile up in every view.
  sections.push({title:'还显示', rows:[
    sw('cal_deadlines', '项目截止日期', true, cal), sw('cal_rest', '周末', true, cal),
    {type:'switch', pref:'done', label:'已完成的任务', default:true}]});
  if(rest.length) sections.push({title:'更多视图', rows:[{type:'html', html:more}]});
  // Every option keeps its default, drawn or not.
  const listed = new Set(sections.flatMap(s => s.rows).map(r => r.pref).filter(Boolean));
  const all = [hidden('cols', 'status'), hidden('sections', true), hidden('tint', false), hidden('group', 'project'),
    hidden('cal_who', false), hidden('cal_project', false), hidden('cal_type', false), hidden('cal_deadlines', true), hidden('cal_rest', true),
    ...TK6_CARD_FIELDS.map(([key]) => hidden(`c_${key}`, key !== 'type'))];
  sections[sections.length - 1].rows.push(...all.filter(r => !listed.has(r.pref)));
  return {key:TK6_DM, cls:'tk-display', compact:false, onChange(pref){if(pref == null) uiPrefSet('tk6Tasks', null); tk6.displayOpen = true; render();}, sections};
}
v6DisplayDefine(tk6DmSpec('board'));
function tk6Prefs(){
  const saved = uiPref('tk6Tasks'), s = saved && typeof saved === 'object' ? saved : {}, d = v6Display(TK6_DM);
  return {cols:d.cols === 'type' ? 'type' : 'status', group:d.group, sections:d.sections, tint:d.tint, done:d.done !== false,
    order:Array.isArray(s.order) ? s.order.map(String) : [],
    card:Object.fromEntries(TK6_CARD_FIELDS.map(([key]) => [key, Boolean(d[`c_${key}`])])),
    cal:{who:d.cal_who, project:d.cal_project, type:d.cal_type, deadlines:d.cal_deadlines !== false, rest:d.cal_rest !== false}};
}
function tk6PrefSet(patch){
  const saved = uiPref('tk6Tasks');
  uiPrefSet('tk6Tasks', {...(saved && typeof saved === 'object' ? saved : {}), ...patch});
}
// Personal tasks shown with the others, hidden, or alone (version 59's taskPersonalMode), remembered per account.
function tk6PersonalMode(){const mode = uiPref('tk6Personal'); return mode === 'hide' || mode === 'only' ? mode : 'with';}
function tk6Type(r){return r.personal ? 'personal' : tk6IsWbs(r.t) ? 'wbs' : 'task';}
function tk6TypeLabel(key){return TK6_TYPES.find(([id]) => id === key)?.[1] || '';}
// Version 59's rangeMatch, on V2's dates (a WBS design task takes its plan's date).
function tk6RangeMatch(t, range){
  if(!range) return true;
  const due = tk6Due(t);
  if(range === 'none') return !due;
  if(range === 'late') return tk6Late(t);
  if(t.status === 'done' || !due) return false;
  const gap = tk6DaysLeft(String(due).slice(0, 10));
  return gap >= 0 && gap <= (range === 'month' ? 31 : range === 'week' ? 7 : Number(range));
}
deskTaskFilterCount = function(){
  const f = filters.tasks;
  return [f.project, f.who, f.status, f.due, f.type, tk6PersonalMode() !== 'with'].filter(Boolean).length || '';
};
function tk6DayOf(value){
  const text = String(value);
  if(text.length <= 10){const [y, m, d] = text.split('-').map(Number); return new Date(y, m - 1, d);}
  const d = new Date(text);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate());
}
function tk6AddDays(date, n){return new Date(date.getFullYear(), date.getMonth(), date.getDate() + n);}
function tk6DayGap(a, b){return Math.round((b - a) / 864e5);}
function tk6DayKey(d){return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;}
function tk6DaysLeft(due){return tk6DayGap(tk6DayOf(todayDate()), tk6DayOf(due));}
// A WBS design task has no date of its own; V2 shows the date of its WBS plan instead.
function tk6Due(t){return t.wbs_due_at ?? t.due_at ?? '';}
function tk6Late(t){const due = tk6Due(t); return t.status !== 'done' && Boolean(due) && String(due).slice(0, 10) < todayDate();}
function tk6ShortDay(value){const day = String(value).slice(0, 10); return day.slice(0, 4) === todayDate().slice(0, 4) ? day.slice(5) : day;}
function tk6DueLabel(t, words=false){
  const due = tk6Due(t);
  if(!due) return '';
  // Round six: version 59's dueLabel. Near dates read as a countdown (today, tomorrow, in 3 days), later ones as the
  // date; a late task says how late it is, in red. The full date is in the tooltip. A card frames it as version 59's
  // date chip; a list (words) shows the same words without the frame.
  const full = String(due).slice(0, 10), left = tk6DaysLeft(full);
  // Round six: the shared due chip (v60.css .v6-chip): rounded, red when overdue, amber fill within 7 days, quiet grey
  // for a later date.
  // 11 December 2026 (night), the owner: "Task box làm như ver 59 đi, ko dùng box này". Version 59's own date chip
  // (views.js dueLabel): .due, .due.late, .due.soon for today and tomorrow.
  if(tk6Late(t)) return `<span class="due late tk6-due" title="截止 ${esc(full)}">${icon('calendar')}<span>逾期 ${-left} 天</span></span>`;
  const text = left === 0 ? '今天' : left === 1 ? '明天' : left > 1 && left <= 7 ? `${left} 天后` : tk6ShortDay(full);
  return `<span class="due tk6-due${left >= 0 && left <= 1 ? ' soon' : ''}" title="截止 ${esc(full)}">${icon('calendar')}<span>${esc(text)}</span></span>`;
}
function tk6Tone(t){return t.status === 'done' ? 'done' : tk6Late(t) ? 'late' : t.status === 'progress' ? 'run' : 'plan';}
function tk6StatusTag(key){
  // Round six: version 59's status tags (taskStatus tones): Not started grey, In progress blue, Done green.
  const tone = {pending:'gray', progress:'blue', done:'green'}[key] || 'gray';
  return `<span class="tag st ${tone}" data-k="${esc(key)}">${taskStatus[key]?.[0] || '未知'}</span>`;
}
// A person's name opens V2's member window for the people who may see the directory; for others it is plain text.
function tk6CanOpen(id){return canViewDirectory() && Boolean(state.org?.nodes.some(n => n.id === id));}
function tk6Who(id){
  const m = member(id);
  if(!m) return `<span class="who"><span class="avatar" aria-hidden="true">?</span><span>${esc(memberName(id))}</span></span>`;
  return tk6CanOpen(id) ? `<span class="who is-link" role="button" tabindex="0" data-action="member" data-id="${m.id}">${avatar(m)}<span>${esc(m.name)}</span></span>` : `<span class="who">${avatar(m)}<span>${esc(m.name)}</span></span>`;
}
function tk6PersonName(id){
  const m = member(id);
  return m && tk6CanOpen(id) ? `<span class="pn" role="button" tabindex="0" data-action="member" data-id="${m.id}">${esc(m.name)}</span>` : `<span>${esc(memberName(id))}</span>`;
}
function tk6Face(id){
  const m = member(id);
  if(!m) return '';
  return tk6CanOpen(id) ? `<span class="pc-face is-link" role="button" tabindex="-1" data-action="member" data-id="${id}" title="${esc(m.name)}">${avatar(m)}</span>` : `<span class="pc-face" title="${esc(m.name)}">${avatar(m)}</span>`;
}
function tk6Chip(text, tone='gray'){return `<span class="chip ${tone}">${esc(text)}</span>`;}
function tk6Hue(id){return Number(id) % 7;}
// Round six: the project is marked by a small cover picture, as everywhere a project appears (not a coloured square).
function tk6ProjectChip(id){const p = project(id); return `<span class="chip pj tk6-pjchip" title="${esc(projectName(id))}">${p ? `<span class="cv tk6-cvxs ${deskCover(p)}" aria-hidden="true"></span>` : ''}<span>${esc(projectName(id))}</span></span>`;}
function tk6Key(t){return `T-${t.id}`;}
function tk6KeyHtml(t){return `<span class="jc-key"><span>${tk6Key(t)}</span></span>`;}
function tk6Cover(p, size=''){return `<span class="cv pj-cv ${size} ${deskCover(p)}" aria-hidden="true"></span>`;}
function tk6PctBar(percent, cls=''){return `<span class="pg ${cls}${percent >= 100 ? ' is-full' : ''}" role="img" aria-label="进度 ${percent}%"><i style="width:${Math.max(0, Math.min(100, percent))}%"></i></span>`;}
function tk6Quiet(symbol, title, text='', extra=''){return `<div class="hq"><span class="hq-ico">${icon(symbol)}</span><strong>${title}</strong>${text ? `<p>${text}</p>` : ''}${extra}</div>`;}
function tk6AgoParts(value){
  const then = new Date(String(value).length === 10 ? `${value}T00:00` : value), now = new Date();
  const minutes = Math.max(0, Math.round((now - then) / 6e4)), days = tk6DayGap(tk6DayOf(tk6DayKey(then)), tk6DayOf(todayDate()));
  if(minutes < 1) return '刚刚';
  if(minutes < 60) return `${minutes} 分钟前`;
  if(days === 0) return `${Math.round(minutes / 60)} 小时前`;
  if(days === 1) return '昨天';
  if(days < 7) return `${days} 天前`;
  return `${then.getMonth() + 1}-${String(then.getDate()).padStart(2, '0')}`;
}
function tk6Ago(value){return `<time datetime="${esc(value)}" title="${esc(time(value, true).replace(/<[^>]+>/g, ''))}">${tk6AgoParts(value)}</time>`;}
function tk6Kids(){return [];}
function tk6Personal(id){return fromId(myPersonalTasks(), String(id));}
// The id on a card or a tick: "p12" is personal task 12, "12" is task 12.
function tk6Ref(ref){
  const personal = String(ref)[0] === 'p', id = personal ? String(ref).slice(1) : String(ref);
  return {personal, id, row:personal ? tk6Personal(id) : fromId(state.tasks, id)};
}

/* The rows are chosen exactly as V2 chooses them: scope, the four filters and the search words. */
function tk6Rows(){
  const f = filters.tasks, uid = state.user.id, rows = [], mode = tk6PersonalMode();
  function add(t, personal){
    const owner = personal ? uid : t.assignee_id, group = personal ? 'personal' : String(t.project_id);
    if(f.scope === 'assigned' && (personal || t.created_by !== uid) || f.scope === 'mine' && owner !== uid) return;
    // Personal tasks with the others, hidden or alone (Filter); a project or a type chosen leaves them out.
    if(personal ? mode === 'hide' || f.type || /^\d+$/.test(f.project) : mode === 'only') return;
    if(f.project && !(f.project === 'projects' ? !personal : f.project === group)) return;
    if(f.type && (personal ? 'personal' : tk6IsWbs(t) ? 'wbs' : 'task') !== f.type) return;
    if(f.status && t.status !== f.status || f.who && String(owner) !== f.who) return;
    if(!tk6RangeMatch(t, f.due)) return;
    const label = personal ? '临时任务' : projectName(t.project_id), key = personal ? '' : `T-${t.id}`;
    if(matches(f.q, t.title, personal ? '' : tk6Title(t), t.description, label, key, memberName(owner), personal ? '' : memberName(t.created_by))) rows.push({t, personal, group, owner, label, key});
  }
  for(const t of state.tasks) add(t, false);
  for(const t of myPersonalTasks()) add(t, true);
  return rows.sort((a, b) => Number(!tk6Due(a.t)) - Number(!tk6Due(b.t)) || String(tk6Due(a.t)).localeCompare(String(tk6Due(b.t))) || b.t.id - a.t.id);
}
function tk6Filtered(){const f = filters.tasks; return Boolean(f.q.trim() || f.project || f.status || f.due || f.who || f.type || tk6PersonalMode() !== 'with');}
function tk6CanDispatch(p){return canRootTask() && (p ? p.status !== 'closed' && !p.review_only : activeProjects().length > 0);}

/* ---------- 2. Tasks page: head, one toolbar, results ----------
   Left of the toolbar answers "whose tasks, which one" (scope and search); right answers "how to look at them"
   (view, Filter, Display). There is no Overdue button on the toolbar: overdue is a choice under Filter. */
function tk6ViewSeg(){
  const view = deskTaskView(), list = [...TK6_MAIN_VIEWS, ...(TK6_MAIN_VIEWS.includes(view) ? [] : [view])];
  return `<div class="seg vw" role="group" aria-label="视图">${list.map(id => `<button type="button" data-action="view-tk6-view" data-id="${id}" aria-pressed="${view === id}" title="${deskTaskViews[id][0]}">${icon(TK6_VIEW_ICONS[id])}<span>${deskTaskViews[id][0]}</span></button>`).join('')}</div>`;
}
function tk6PeopleFilter(){
  const f = filters.tasks, counts = new Map();
  for(const t of state.tasks) if(t.status !== 'done') counts.set(t.assignee_id, (counts.get(t.assignee_id) || 0) + 1);
  const all = [...new Set([state.user.id, ...state.tasks.map(t => t.assignee_id)])].filter(id => member(id));
  const ids = [...all].sort((x, y) => (counts.get(y) || 0) - (counts.get(x) || 0));
  if(ids.length < 2) return '';
  const shown = ids.slice(0, 5);
  const rest = ids.filter(id => !shown.includes(id));
  const picks = shown.map(id => `<button type="button" class="av-pick" data-action="view-tk6-who" data-id="${id}" aria-pressed="${String(f.who || '') === String(id)}" title="${esc(memberName(id))} · ${counts.get(id) || 0}">${avatar(member(id))}</button>`).join('');
  const more = rest.length ? `<select class="filter tk6-who-more" data-tk6-who aria-label="其他负责人">${option('', `其他 ${rest.length} 人`, rest.includes(Number(f.who)) ? f.who : '')}${rest.map(id => option(id, memberName(id), f.who)).join('')}</select>` : '';
  return `<div class="av-filter" role="group" aria-label="按负责人筛选">${picks}${more}${f.who ? '<button type="button" class="text-button av-clear" data-action="view-tk6-who" data-id="">清除</button>' : ''}</div>`;
}
// Version 59's Filter panel (taskFilterMenu): project, type and status, due date, personal tasks, assignee; the
// button carries the number of filters in use.
function tk6FilterSummary(){const n = deskTaskFilterCount(); return `${icon('filter')}<span>筛选</span><b class="tk-n" data-task-filter-count>${n}</b>`;}
function tk6FilterMenu(){
  const f = filters.tasks, mode = tk6PersonalMode();
  const sel = (key, label, choices) => `<select class="filter" data-filter-page="tasks" data-filter="${key}" aria-label="${label}">${choices.map(([id, name]) => option(id, name, f[key] === 'week' && id === '7' ? '7' : f[key] || '')).join('')}</select>`;
  const people = tk6PeopleFilter();
  const personal = Array.isArray(state.personal_tasks) ? `<section><h4>临时任务</h4><div class="seg" role="group" aria-label="临时任务">${[['with', '一起显示'], ['hide', '隐藏'], ['only', '只看临时任务']].map(([key, label]) => `<button type="button" data-action="view-tk6-personal" data-id="${key}" aria-pressed="${mode === key}">${label}</button>`).join('')}</div></section>` : '';
  return `<details class="menu tk-filter"${tk6.filterOpen ? ' open' : ''}><summary class="button" title="按项目、类型、状态、截止日期、负责人筛选">${tk6FilterSummary()}</summary><div class="menu-list dp" role="group" aria-label="筛选">
    <section><h4>项目</h4>${sel('project', '按项目筛选', [['', '所有项目'], ...state.projects.map(p => [String(p.id), `${p.code} · ${p.name}`])])}</section>
    <section class="dp-two"><div><h4>类型</h4>${sel('type', '按类型筛选', [['', '所有类型'], ...TK6_TYPES.filter(([key]) => key !== 'personal')])}</div><div><h4>状态</h4>${sel('status', '按状态筛选', [['', '全部状态'], ...Object.entries(taskStatus).map(([key, [name]]) => [key, name])])}</div></section>
    <section><h4>截止日期</h4>${sel('due', '按截止日期筛选', [['', '不限截止日期'], ...TK6_DUE_RANGES])}</section>
    ${personal}
    ${people ? `<section><h4>负责人</h4>${people}</section>` : ''}
    <footer><button type="button" class="text-button" data-action="task-clear">清除筛选</button></footer></div></details>`;
}
function tk6Switch(action, key, label, on){return `<button type="button" class="dp-sw" role="switch" aria-checked="${Boolean(on)}" data-action="${action}" data-id="${key}"><span>${label}</span><i aria-hidden="true"></i></button>`;}
// Version 59's Display menu (taskDisplayMenu), drawn by the shared display menu with only the current view's options.
function tk6DisplayMenu(){
  const spec = tk6DmSpec();
  v6Dm.get(TK6_DM).open = tk6.displayOpen;
  return v6DisplayMenu(spec);
}
function tk6Toolbar(){
  const f = filters.tasks, uid = state.user.id;
  const waiting = (state.dispatch_requests || []).filter(r => r.status === 'pending' && r.approver_id === uid || r.needs_ack).length;
  // Short scope names keep the toolbar on one row at 1280 px in English ("Mine", "By me", "Requests"); the
  // tooltip gives the full name.
  const scopes = [['all', '全部', '全部任务'], ['mine', '我负责', '我负责的']];
  if(state.tasks.some(t => t.created_by === uid)) scopes.push(['assigned', '我派发', '我派发的']);
  if(state.dispatch_requests?.length) scopes.push(['dispatch', '跨组申请', '跨组派发申请', waiting]);
  const scope = `<div class="seg tk6-scope" role="group" aria-label="范围">${scopes.map(([id, label, full, n]) => `<button type="button" data-action="scope" data-page="tasks" data-id="${id}" aria-pressed="${f.scope === id}" title="${n ? `${full}：${n} 条等你处理` : full}"><span>${label}</span>${n ? `<b class="tk-n" aria-label="${n} 条等你处理">${n}</b>` : ''}</button>`).join('')}</div>`;
  if(f.scope === 'dispatch') return `<div class="vt-left">${scope}${searchBar('tasks', '搜索跨组申请', dispatchStatus, true)}</div>`;
  const search = `<label class="search">${icon('search')}<input type="search" value="${esc(f.q)}" data-filter-page="tasks" data-filter="q" aria-label="搜索任务名称、项目、负责人" placeholder="搜索任务、项目、负责人"></label>`;
  return `<div class="vt-left">${scope}${search}</div><div class="vt-right">${tk6ViewSeg()}${tk6FilterMenu()}${tk6DisplayMenu()}</div>`;
}
{
  deskTaskPage = function(){
    const f = filters.tasks, view = deskTaskView();
    if(!f.scope) f.scope = state.tasks.some(taskMine) || myPersonalTasks().length ? 'mine' : 'all';
    const dispatch = tk6CanDispatch();
    // One primary action: assigning for the people who may assign, a personal task for everyone else.
    // One creation button in the head (version 59): assigning for those who may assign; personal tasks are added in their own section.
    // As in V2, both creation buttons sit at the head of the page: 新建临时任务 beside the primary 派发任务.
    const actions = dispatch ? btn('新建临时任务', 'new-personal', {icon:'plus'}) + btn('派发任务', 'new-task', {icon:'plus', primary:true}) : btn('新建临时任务', 'new-personal', {icon:'plus', primary:true});
    const head = pageHead('任务', canRootTask() ? '' : '项目任务由组长或管理员派发。', actions).replace('</h1>', '</h1><span class="ph-count" id="tasks-result-count" role="status" aria-live="polite"></span>');
    const listView = f.scope === 'dispatch' ? 'list' : view;
    return `${head}<section class="work tk6-work" aria-label="任务"><div class="view-tools vt-one">${tk6Toolbar()}</div><div id="results-tasks" class="view-body view-${listView}">${results('tasks').html}</div></section>${countInit('tasks')}`;
  };
  deskTaskResults = function(includeHtml){
    // "Also show: completed tasks" off leaves finished tasks out of every view, unless Done is the chosen status.
    const all = tk6Rows(), rows = tk6Prefs().done || filters.tasks.status === 'done' ? all : all.filter(r => r.t.status !== 'done'), count = `共 ${rows.length} 项`;
    if(!includeHtml) return {count, html:''};
    const view = deskTaskView();
    const html = view === 'check' ? tk6Checklist(rows) : view === 'calendar' ? tk6Calendar(rows) : view === 'table' ? tk6Table(rows) : view === 'gantt' ? tk6Gantt(rows) : tk6Board(rows);
    return {count, html};
  };
}

/* Version 59's date field, as the Plan's bulk fill has it: the date typed as 2026-12-18 (whatever the computer's
   locale), with a calendar button that opens the browser's picker behind it. tk6DateBox turns a date input into it
   in place: the same element, name and value, so the form that reads it is unchanged. */
function tk6DateBox(input){
  if(!input || input.dataset.tk6Date) return;
  input.dataset.tk6Date = '1';
  const old = input.parentElement?.classList.contains('v6-dwrap') || input.parentElement?.classList.contains('tq-dwrap') ? input.parentElement : null;
  const wrap = document.createElement('span');
  wrap.className = 'dk-dwrap tk6-dbox';
  (old || input).before(wrap);
  const max = input.getAttribute('max') || '', min = input.getAttribute('min') || '';
  input.type = 'text';
  input.inputMode = 'numeric'; input.maxLength = 10; input.autocomplete = 'off';
  input.placeholder = `例如 ${todayDate()}`;
  wrap.append(input);
  old?.remove();
  wrap.insertAdjacentHTML('beforeend', `<button type="button" class="tk6-dcal" data-tk6-cal aria-label="选择日期" title="选择日期">${icon('calendar')}</button><input type="date" class="tk6-cal-pick" tabindex="-1" aria-hidden="true" data-tk6-pick${max ? ` max="${esc(max)}"` : ''}${min ? ` min="${esc(min)}"` : ''}>`);
  tk6DateCheck(input);
}
// The same field written as markup: attrs go on the typed input (name, id, required, aria-label).
function tk6DateHtml(attrs, value='', max='', hint=''){
  return `<span class="dk-dwrap tk6-dbox"><input type="text" ${attrs} value="${esc(value)}" data-tk6-date="1" inputmode="numeric" maxlength="10" autocomplete="off" placeholder="${hint || `例如 ${todayDate()}`}"><button type="button" class="tk6-dcal" data-tk6-cal aria-label="选择日期" title="选择日期">${icon('calendar')}</button><input type="date" class="tk6-cal-pick" tabindex="-1" aria-hidden="true" data-tk6-pick${max ? ` max="${esc(max)}"` : ''}></span>`;
}
// A typed date must read 年-月-日 and be a real day; the browser says so on submit as for any required field.
function tk6DateCheck(input){
  const v = input.value.trim(), ok = !v || /^\d{4}-\d{2}-\d{2}$/.test(v) && tk6DayKey(new Date(`${v}T00:00:00`)) === v;
  input.setCustomValidity(ok ? '' : tk6T(`请按 年-月-日 填写日期，比如 ${todayDate()}`));
}
document.addEventListener('click', event => {
  const button = event.target.closest?.('[data-tk6-cal]'), pick = button?.parentElement.querySelector('input[data-tk6-pick]');
  if(!pick) return;
  const typed = button.parentElement.querySelector('input[data-tk6-date]')?.value.trim() || '';
  if(/^\d{4}-\d{2}-\d{2}$/.test(typed)) pick.value = typed;
  try{pick.showPicker();}catch{pick.focus();}
});
document.addEventListener('change', event => {
  const pick = event.target.closest?.('input[data-tk6-pick]');
  if(!pick) return;
  event.stopPropagation();
  const text = pick.parentElement.querySelector('input[data-tk6-date]');
  text.value = pick.value; tk6DateCheck(text); text.focus();
  text.dispatchEvent(new Event('input', {bubbles:true})); text.dispatchEvent(new Event('change', {bubbles:true}));
}, true);
document.addEventListener('input', event => {if(event.target?.dataset?.tk6Date) tk6DateCheck(event.target);}, true);

/* ---------- 3. Board, checklist, calendar, table, Gantt ---------- */
/* Board (taskBoardOne). A card: name; a row of chips (project, parent task, not acknowledged); at the foot the key on
   the left and subtask count, due date and face on the right. The tick sits in the corner and shows on hover.
   own: true is the personal section, false a project section, undefined one board for everything. */
function tk6BoardOne(rows, own, p, fold){
  const prefs = tk6Prefs(), f = filters.tasks, show = key => prefs.card[key] !== false, uid = state.user.id, byType = prefs.cols === 'type';
  const tick = (ref, done, can) => can || done ? `<button type="button" class="ck-box jc-done" data-action="view-tk6-check" data-id="${ref}" data-done="${done ? 1 : 0}" aria-pressed="${done}" aria-label="${done ? '标为未完成' : '标为已完成'}" title="${done ? '标为未完成' : '标为已完成'}"${can ? '' : ' disabled'}>${icon('check')}</button>` : '';
  // A WBS design task finishes through its design steps: its circle is shown like the others but is not a control.
  const auto = done => `<span class="ck-box jc-done tk6-auto${done ? ' is-on' : ''}" role="img" aria-label="${done ? '设计步骤已全部完成' : '设计步骤全部完成后自动完成'}" title="${done ? '设计步骤已全部完成' : '设计步骤全部完成后自动完成'}">${icon('check')}</span>`;
  /* A card (version 59): the name; a row of tags (project when the board is not split by project, the linked plan
     step, what its files ask, acknowledge); at the foot the key, the due date and the assignee's face. A WBS design
     task has no tick: it is finished through its steps, so a click opens it. */
  const card = r => {
    const t = r.t, done = t.status === 'done', title = tk6Title(t);
    // Columns by type (version 59): the status is a tag on the card, and a card cannot be dragged to a column.
    const state0 = byType ? tk6StatusTag(t.status) : '';
    if(r.personal){
      const tags = `${state0}${own === true || byType || !show('own') ? '' : tk6Chip('临时任务')}`;
      return `<li><article class="kb-card tk-card jc${done ? ' is-done' : ''}" role="button" tabindex="0" data-action="personal" data-id="${t.id}"${byType ? '' : ` data-drag="p${t.id}"`}><h4 title="${esc(t.title)}">${esc(t.title)}</h4>${tags ? `<p class="kb-chips">${tags}</p>` : ''}<footer><span class="jc-key"></span><span class="kb-facts">${done ? '' : tk6DueLabel(t)}${tk6Face(state.user.id)}</span></footer>${show('tick') ? tick(`p${t.id}`, done, true) : ''}</article></li>`;
    }
    const wbs = tk6IsWbs(t);
    const chips = `${state0}${show('project') && !p ? tk6ProjectChip(t.project_id) : ''}${show('type') && !byType ? tk6Chip(tk6TypeLabel(wbs ? 'wbs' : 'task')) : ''}${show('node') ? tk6NodeTag(t) : ''}${done || !show('files') ? '' : tk6FileTag(t)}${show('receipt') || t.assignee_id === uid ? tk6ReceiptChip(t) : ''}`;
    return `<li><article class="kb-card tk-card jc${done ? ' is-done' : ''}${prefs.tint ? ' is-tint' : ''}" style="--pj:var(--pj-${tk6Hue(t.project_id)})" role="button" tabindex="0" data-action="task" data-id="${t.id}"${t.can_update && !wbs && !byType ? ` data-drag="${t.id}"` : ''}><h4 title="${esc(title)}">${esc(title)}</h4>${chips ? `<p class="kb-chips">${chips}</p>` : ''}<footer>${show('key') ? tk6KeyHtml(t) : '<span class="jc-key"></span>'}<span class="kb-facts">${done ? '' : tk6DueLabel(t)}${tk6Face(t.assignee_id)}</span></footer>${show('tick') ? wbs ? auto(done) : tick(t.id, done, t.can_update) : ''}</article></li>`;
  };
  /* Columns (version 59: equal columns). Every empty column folds to its head in the same way, in every section
     (one rule, no "No tasks" box, no tint); the columns with cards share the width. A task not acknowledged yet
     sits under Not started whatever its stored status: the work has not begun. */
  if(byType){
    // Version 59's columns by type: only the types present here, no status icon, no drop target.
    // Project sections share one set of type columns, so their edges line up down the page.
    const types = own === true ? ['personal'] : TK6_TYPES.map(([key]) => key).filter(key => (fold ? tk6.typeKeys || [] : []).includes(key) || rows.some(r => tk6Type(r) === key));
    const typeColumn = key => {
      const list = rows.filter(r => tk6Type(r) === key);
      return `<section class="kb-col kb-type" aria-label="${tk6TypeLabel(key)}"><header><span class="kb-name">${tk6TypeLabel(key)}</span><b>${list.length}</b></header><ul>${list.map(card).join('')}</ul></section>`;
    };
    return `<div class="kb kb-by-type" data-board="tasks" style="--kb-cols:${types.map(() => 'minmax(0,1fr)').join(' ')}">${types.map(typeColumn).join('')}</div>`;
  }
  const keys = tk6BoardKeys();
  const folds = fold || tk6BoardFolds(rows);
  const column = key => {
    const list = rows.filter(r => tk6ColKey(r.t, r.personal) === key), folded = folds.has(key);
    // Round six (V2): an empty column keeps its width and says so in one quiet line.
    const none = `<li class="kb-none tk6-none">没有任务</li>`;
    return `<section class="kb-col${folded ? ' is-folded' : ''}${list.length ? '' : ' is-empty'}" data-drop="${key}" aria-label="${taskStatus[key][0]}"><header><i class="st-ico ${taskStatus[key][1]}" data-k="${key}" aria-hidden="true"></i><span class="kb-name">${taskStatus[key][0]}</span>${list.length ? `<b>${list.length}</b>` : ''}</header><ul>${list.map(card).join('') || none}</ul></section>`;
  };
  return `<div class="kb" data-board="tasks" style="--kb-cols:${tk6BoardCols(keys, folds)}">${keys.map(column).join('')}</div>`;
}
function tk6BoardKeys(){const f = filters.tasks, done = tk6Prefs().done || f.status === 'done'; return Object.keys(taskStatus).filter(key => (!f.status || key === f.status) && (done || key !== 'done'));}
// The column a card stands in: a task given to someone who has not acknowledged it is not started yet.
function tk6ColKey(t, personal=false){return !personal && t.status === 'progress' && t.assignee_id != null && !t.received_at && !tk6IsWbs(t) ? 'pending' : t.status;}
// A column folds when it holds no card in this section (a single-status filter keeps its column open).
// Round six: no column folds (V2 and version 59 keep three equal columns, empty or not), so every section shares
// the same column edges and an empty Done is as wide as an empty Not started.
function tk6BoardFolds(){return new Set();}
function tk6BoardCols(keys){return keys.map(() => 'minmax(0,1fr)').join(' ');}
// The plan step a task is linked to (v60-taskflow.js), as version 59's step-type tag: the step's state glyph and name.
function tk6NodeTag(t){
  const link = typeof tf !== 'undefined' ? (tf.sum?.links || []).find(l => l.key === `task:${t.id}`) : null;
  if(!link?.step_key) return '';
  const n = typeof tfNode === 'function' ? tfNode(link) : null;
  const name = typeof v6Short === 'function' ? v6Short(link.step_key) : link.step_key;
  return `<span class="chip tk6-node" title="${esc(n?.label || name)}">${n && typeof v6Glyph === 'function' ? v6Glyph(n.state) : ''}<span>${esc(name)}</span></span>`;
}
// What the task's files ask (read by v60-taskflow.js): a file for me to approve or to replace is amber; one with
// the approver or a draft not sent is grey.
function tk6FileTag(t){
  const s = typeof tf !== 'undefined' ? tf.fileState?.[`task:${t.id}`] : null;
  if(!s) return '';
  const mine = t.assignee_id === state.user.id;
  if(s.decide) return `<span class="v6-chip tk6-ftag is-soon" title="${s.decide} 个文件待你审批">${icon('file')}<span>${s.decide} 个文件待你审批</span></span>`;
  if(s.returned) return `<span class="v6-chip tk6-ftag is-soon" title="${mine ? '文件被退回' : '文件已退回'}">${icon('file')}<span>${mine ? '文件被退回' : '文件已退回'}</span></span>`;
  if(s.waiting) return `<span class="v6-chip tk6-ftag" title="文件审批中">${icon('file')}<span>文件审批中</span></span>`;
  if(s.drafts && mine) return `<span class="v6-chip tk6-ftag" title="草稿未提交">${icon('file')}<span>草稿未提交</span></span>`;
  return '';
}
function tk6ParentChip(){return '';}
function tk6ParentChipUnused(t){
  if(t.parent_id == null) return '';
  const up = fromId(state.tasks, String(t.parent_id));
  return `<span class="chip sub" title="${esc(up ? up.title : '')}">${icon('arrow')}<span>${esc(up ? up.title : '子任务')}</span></span>`;
}
// A task nobody has acknowledged: for other people's it says so; on my own the chip is the Acknowledge button.
function tk6ReceiptChip(t){
  if(t.status === 'done' || t.received_at) return '';
  if(t.assignee_id === state.user.id) return tk6StepButton(t, ['receive']);
  // Round six: a quiet shared chip (it is a fact for others; the assignee sees the Acknowledge button instead).
  return '<span class="rc"><span class="wait">未签收</span></span>';
}
/* Sections by project (taskBoard): each section opens with the project (cover, name, code, count, progress) and
   holds the three columns. "我的临时任务" is the last section. A dragged order is kept; otherwise the project with
   the most overdue tasks comes first. */
function tk6Board(rows){
  const prefs = tk6Prefs(), f = filters.tasks, groups = new Map();
  for(const r of rows){if(!groups.has(r.group)) groups.set(r.group, []); groups.get(r.group).push(r);}
  if(!tk6Filtered() && f.scope !== 'assigned' && !groups.has('personal') && Array.isArray(state.personal_tasks)) groups.set('personal', []);
  if(!rows.length && tk6Filtered()) return tk6Quiet('search', '没有匹配的任务', '换一个筛选条件，或清除筛选。', '<button type="button" class="button compact" data-action="task-clear">清除筛选</button>');
  if(!prefs.sections || groups.size < 2){
    const only = groups.size === 1 ? [...groups.keys()][0] : '';
    return tk6BoardOne(rows, only === 'personal' ? true : undefined, only && only !== 'personal' ? project(Number(only)) : null);
  }
  const weight = ([key, list]) => key === 'personal' ? -2 : project(Number(key))?.status === 'closed' ? -1 : list.filter(r => tk6Late(r.t)).length * 1000 + list.filter(r => r.t.status !== 'done').length;
  const rank = key => {if(key === 'personal') return 2e6; const i = prefs.order.indexOf(String(key)); return i < 0 ? 1e6 : i;};
  // While the person stays on the page, a section keeps its place when a card moves (no jump after a drop).
  const kept = tk6.keptOrder || [], held = key => {const i = kept.indexOf(String(key)); return i < 0 ? 1e6 : i;};
  const sorted = [...groups].sort((a, b) => rank(a[0]) - rank(b[0]) || held(a[0]) - held(b[0]) || weight(b) - weight(a));
  tk6.keptOrder = sorted.map(([key]) => String(key));
  const head = (key, list) => {
    const p = key === 'personal' ? null : project(Number(key));
    const grip = key === 'personal' ? '' : `<span class="kb-grip" title="拖动调整顺序" aria-hidden="true">${icon('grip')}</span>`;
    // One creation control per section, in its head: assigning in this project, or a personal task.
    const own = key === 'personal' && list.length && Array.isArray(state.personal_tasks) ? `<button type="button" class="button icon compact kb-pj-add" data-action="new-personal" aria-label="新建临时任务" title="新建临时任务">${icon('plus')}</button>` : '';
    if(!p) return `<h3 class="kb-pj${key === 'personal' ? ' tk6-own' : ''}">${grip}${key === 'personal' ? `<span class="tk6-own-ico" aria-hidden="true">${icon('clock')}</span>` : ''}<strong>${key === 'personal' ? '我的临时任务' : esc(projectName(Number(key)))}</strong>${list.length ? `<b class="v6-pill">${list.length}</b>` : ''}<span class="grow"></span>${own}</h3>`;
    const percent = v6ProjectPct(p);
    const add = tk6CanDispatch(p) ? `<button type="button" class="button icon compact kb-pj-add" data-action="new-task" data-project="${p.id}" aria-label="在这个项目里派发任务" title="在这个项目里派发任务">${icon('plus')}</button>` : '';
    return `<h3 class="kb-pj">${grip}<a class="kb-pjname" href="${boardLink('detail', p.id)}" title="${esc(p.name)}">${tk6Cover(p)}<strong>${esc(p.name)}</strong></a><span class="mono">${esc(p.code)}</span><b class="v6-pill">${list.length}</b>${percent == null ? '<span class="grow"></span>' : `<span class="kb-pjpct" title="项目进度">${tk6PctBar(percent)}<span>${percent}%</span></span>`}${add}</h3>`;
  };
  // One set of columns for the whole board: a column folds only when it is empty in every section, so the sections
  // share their column edges down the page. An empty personal section is one line, not three empty columns.
  const folds = tk6BoardFolds(rows);
  tk6.typeKeys = TK6_TYPES.map(([key]) => key).filter(key => key !== 'personal' && rows.some(r => tk6Type(r) === key));
  const body = (key, list) => key === 'personal' && !list.length
    ? `<p class="tk6-own-none">没有临时任务。临时任务只有你自己看得到。<button type="button" class="text-button" data-action="new-personal">${icon('plus')}<span>新建临时任务</span></button></p>`
    : tk6BoardOne(list, key === 'personal', key === 'personal' ? null : project(Number(key)), folds);
  // Each section folds to its head (message 9: fold toggles on sections), remembered per account.
  const fold = key => v6Fold(`tk6:sec:${key}`, '', {cls:'tk6-secfold'});
  return `<div class="kb-secs">${sorted.map(([key, list]) => {
    const folded = v6Folded(`tk6:sec:${key}`);
    return `<section class="kb-sec${folded ? ' is-folded' : ''}" data-key="${esc(key)}">${head(key, list).replace(/^<h3 class="([^"]*)">/, (m, c) => `<h3 class="${c}">${fold(key)}`)}${folded ? '' : body(key, list)}</section>`;
  }).join('')}</div>`;
}

/* Checklist (checklistView): open tasks in groups, done ones folded at the foot, a quick line for a personal task. */
function tk6NextStep(t){
  if(t.status === 'done') return null;
  if(t.assignee_id === state.user.id && !t.received_at) return ['receive', '签收', '签收任务'];
  // A WBS design task is finished through its plan steps, not in one click.
  if(!t.can_update || tk6IsWbs(t)) return null;
  return t.status === 'pending' ? ['start', '开始', '开始任务'] : ['finish', '完成', '完成任务'];
}
function tk6StepButton(t, only){
  const step = tk6NextStep(t);
  if(!step || only && !only.includes(step[0])) return '';
  return `<button type="button" class="mini-act" data-action="view-tk6-step" data-id="${t.id}" data-step="${step[0]}">${step[1]}</button>`;
}
function tk6CheckGroup(r, mode){
  const t = r.t;
  if(mode === 'project') return r.personal ? ['~', '我的临时任务'] : [`${projectName(t.project_id)}#${t.project_id}`, projectName(t.project_id)];
  if(mode === 'assigner') return r.personal ? ['~', '我的临时任务'] : [`${memberName(t.created_by)}#${t.created_by}`, memberName(t.created_by)];
  const due = tk6Due(t);
  if(!due) return ['4', '未设截止'];
  const left = tk6DaysLeft(String(due).slice(0, 10));
  return left < 0 ? ['0', '已逾期'] : left === 0 ? ['1', '今天'] : left <= 7 ? ['2', '7 天内'] : ['3', '以后'];
}
function tk6CheckRow(r, mode){
  const t = r.t, done = t.status === 'done', ref = r.personal ? `p${t.id}` : t.id, can = r.personal || t.can_update, uid = state.user.id;
  const meta = [];
  if(r.personal){
    if(mode === 'due') meta.push(tk6Chip('临时任务'));
    // A personal task shows its status as version 59's tinted tag.
    if(!done) meta.push(tk6StatusTag(t.status));
  }else{
    if(mode !== 'project') meta.push(tk6ProjectChip(t.project_id));
    // One name: the assignee on other people's tasks, the assigner on my own (not repeated when grouped by assigner).
    if(t.assignee_id !== uid) meta.push(`<span class="ck-who" title="负责人">${tk6Who(t.assignee_id)}</span>`);
    else if(mode !== 'assigner' && t.created_by !== uid) meta.push(`<span class="ck-who" title="派发人">${tk6Who(t.created_by)}</span>`);
    if(t.parent_id != null) meta.push(tk6ParentChip(t));
    if(!done){
      // The step button only for the person who takes it; everyone else reads the state.
      meta.push((t.assignee_id === uid ? tk6StepButton(t, ['receive', 'start']) : '') || tk6ReceiptChip(t) || tk6StatusTag(t.status));
      const kids = tk6Kids(t);
      if(kids.length) meta.push(`<span class="kb-doc">${icon('task')}<span>子任务 ${kids.filter(k => k.status === 'done').length}/${kids.length}</span></span>`);
    }
  }
  const box = !r.personal && tk6IsWbs(t) && !done ? `<button type="button" class="ck-box" data-action="task" data-id="${t.id}" aria-label="打开任务" title="按设计步骤完成，点开查看">${icon('check')}</button>`
    : `<button type="button" class="ck-box" data-action="view-tk6-check" data-id="${ref}" data-done="${done ? 1 : 0}" aria-pressed="${done}" aria-label="${done ? '标为未完成' : '标为已完成'}" title="${can ? (done ? '标为未完成' : '标为已完成') : '仅负责人可以更新'}"${can ? '' : ' disabled'}>${icon('check')}</button>`;
  return `<li class="ck-row${done ? ' is-done' : ''}">${box}<div class="ck-main"><button type="button" class="ck-title" data-action="${r.personal ? 'personal' : 'task'}" data-id="${t.id}" title="${esc(tk6Title(t))}">${esc(tk6Title(t))}</button><span class="ck-meta">${meta.filter(Boolean).join('')}</span></div><span class="ck-due">${done ? '' : tk6DueLabel(t, true)}</span></li>`;
}
function tk6Checklist(rows){
  const prefs = tk6Prefs(), mode = TK6_CHECK_GROUPS.some(([id]) => id === prefs.group) ? prefs.group : 'project';
  const open = rows.filter(r => r.t.status !== 'done'), done = rows.filter(r => r.t.status === 'done');
  const groups = new Map();
  for(const r of open){
    const [key, label] = tk6CheckGroup(r, mode);
    if(!groups.has(key)) groups.set(key, {label, list:[]});
    groups.get(key).list.push(r);
  }
  const sorted = [...groups].sort(([a], [b]) => a.localeCompare(b, 'zh-CN'));
  const lead = key => {const p = mode === 'project' ? project(Number(String(key).split('#').pop())) : null; return p ? tk6Cover(p) : '';};
  const sections = sorted.map(([key, {label, list}]) => `<details class="ck-group tsec${mode === 'due' && key === '0' ? ' is-late' : ''}" data-sec="ck:${mode}:${esc(key)}"${tk6.folded.has(`ck:${mode}:${key}`) ? '' : ' open'}><summary><h3>${icon('chevron')}${lead(key)}<span>${esc(label)}</span><b>${list.length}</b></h3></summary><ul>${list.map(r => tk6CheckRow(r, mode)).join('')}</ul></details>`).join('');
  // A personal task can be added from the top of the list: a name, Enter.
  const quick = Array.isArray(state.personal_tasks) ? `<form class="ck-add" data-tk6-quick="personal"><span aria-hidden="true">${icon('plus')}</span><input name="title" maxlength="120" required aria-label="新建临时任务" placeholder="新建临时任务" autocomplete="off">${tk6DateHtml('name="due_at" aria-label="截止日期"', '', '', '年-月-日')}<button type="submit" class="button compact">添加</button></form>` : '';
  const finished = done.length ? `<details class="ck-done"${tk6.doneOpen ? ' open' : ''}><summary><span>已完成</span><b>${done.length}</b></summary><ul>${done.map(r => tk6CheckRow(r, mode)).join('')}</ul></details>` : '';
  return `<div class="ck">${quick ? `<div class="ck-tools">${quick}</div>` : ''}${sections || (done.length ? '' : `<p class="home-empty">${tk6Filtered() ? '没有匹配的任务' : '暂无任务'}</p>`)}${finished}</div>`;
}

/* Calendar (calendarView, calItem): a task sits in the cell of its due date. Project due dates and weekends are
   choices under Display. A cell from today on has a plus that starts a task due that day. */
function tk6CalItem(e){
  const show = tk6Prefs().cal, t = e.action === 'task' ? fromId(state.tasks, String(e.id)) : null;
  const whoId = t ? t.assignee_id : e.who, pid = t ? t.project_id : e.pid;
  const m = show.who && whoId != null ? member(whoId) : null;
  const proj = show.project && pid != null ? projectName(pid) : '';
  // The type line (version 59 calItem): the task's type, or what the entry is (project due date, personal task).
  const kind = !show.type ? '' : t ? tk6TypeLabel(tk6IsWbs(t) ? 'wbs' : 'task') : e.action === 'personal' ? tk6TypeLabel('personal') : e.href ? '项目截止' : '';
  const tip = `${esc(e.title)}${m ? `｜${esc(m.name)}` : ''}`;
  const attrs = e.href ? `href="${esc(e.href)}"` : `type="button" data-action="${e.action}" data-id="${e.id}"`, el = e.href ? 'a' : 'button';
  if(!proj && !kind) return `<${el} ${attrs} class="cal-item ${e.tone}" title="${tip}">${e.symbol ? icon(e.symbol) : ''}<span class="ci-t">${esc(e.title)}</span>${m ? `<span class="ci-who">${avatar(m)}</span>` : ''}</${el}>`;
  const meta = m || kind ? `<span class="ci-l ci-meta">${m ? `${avatar(m)}<span>${esc(m.name)}</span>` : ''}${kind ? `<span class="ci-kind">${kind}</span>` : ''}</span>` : '';
  return `<${el} ${attrs} class="cal-item is-card ${e.tone}" title="${tip}"><span class="ci-head">${e.symbol ? icon(e.symbol) : '<i class="ci-dot" aria-hidden="true"></i>'}<span class="ci-t">${esc(e.title)}</span></span>${proj ? `<span class="ci-l"><span>${esc(proj)}</span></span>` : ''}${meta}</${el}>`;
}
function tk6Calendar(rows){
  const f = filters.tasks, dispatch = tk6CanDispatch(), personal = !dispatch && Array.isArray(state.personal_tasks);
  const base = tk6.calMonth || new Date();
  const year = base.getFullYear(), month = base.getMonth();
  const first = new Date(year, month, 1), lead = (first.getDay() + 6) % 7;
  const weeks = Math.ceil((lead + new Date(year, month + 1, 0).getDate()) / 7);
  const days = tk6.calDays;
  days.clear();
  const push = (key, entry) => {if(!days.has(key)) days.set(key, []); days.get(key).push(entry);};
  let own = false;
  for(const r of rows){
    const due = tk6Due(r.t);
    if(!due) continue;
    if(r.personal){own = true; push(String(due).slice(0, 10), {action:'personal', id:r.t.id, title:r.t.title, tone:tk6Late(r.t) ? 'late' : 'own', symbol:'clock', who:state.user.id});}
    else push(String(due).slice(0, 10), {action:'task', id:r.t.id, title:tk6Title(r.t), tone:tk6Tone(r.t), symbol:''});
  }
  const opt = tk6Prefs().cal, showMile = opt.deadlines !== false && !f.status && !f.who && !f.type && f.project !== 'personal' && tk6PersonalMode() !== 'only' && !['none', 'late'].includes(f.due), showRest = opt.rest !== false;
  if(showMile) for(const p of state.projects) if(p.due_at && (!/^\d+$/.test(f.project) || String(p.id) === f.project) && matches(f.q, p.code, p.name)) push(String(p.due_at).slice(0, 10), {href:boardLink('detail', p.id), id:p.id, pid:p.id, title:p.name, tone:'mile', symbol:'folder'});
  const today = todayDate(), pid = /^\d+$/.test(f.project) ? ` data-project="${esc(f.project)}"` : '';
  let cells = '';
  for(let i = 0; i < weeks * 7; i++){
    if(!showRest && i % 7 > 4) continue;
    const d = tk6AddDays(first, i - lead), key = tk6DayKey(d), list = days.get(key) || [];
    const shown = list.length > 4 ? list.slice(0, 3) : list;
    const add = key < today || !(dispatch || personal) ? '' : `<button type="button" class="cal-add" data-action="${dispatch ? 'new-task' : 'new-personal'}" data-due="${key}"${dispatch ? pid : ''} aria-label="${dispatch ? '派发任务' : '新建临时任务'} ${key}" title="${dispatch ? '派发任务' : '新建临时任务'}">${icon('plus')}</button>`;
    cells += `<div class="cal-cell${d.getMonth() !== month ? ' out' : ''}${key === today ? ' today' : ''}"><span class="cal-num">${d.getDate()}</span>${add}${shown.map(tk6CalItem).join('')}${list.length > shown.length ? `<button type="button" class="cal-more" data-action="view-tk6-cal-day" data-id="${key}">+${list.length - shown.length}</button>` : ''}</div>`;
  }
  const undated = rows.filter(r => !tk6Due(r.t));
  const legend = `<div class="gt-legend is-dots" aria-label="颜色说明">${[['plan', '待开始'], ['run', '进行中'], ['done', '已完成'], ['late', '已逾期']].map(([tone, label]) => `<span><i class="${tone}"></i>${label}</span>`).join('')}${[...(showMile ? [['folder', '项目截止']] : []), ...(own ? [['clock', '临时任务']] : [])].map(([symbol, label]) => `<span class="lg-kind">${icon(symbol)}${label}</span>`).join('')}</div>`;
  // V2 lists the tasks with no due date under its calendar; here they are one line that opens the list.
  const loose = undated.length ? `<p class="tk6-undated"><button type="button" class="text-button" data-action="view-tk6-cal-day" data-id="">${icon('calendar')}<span>未设截止日期</span><b class="v6-pill">${undated.length}</b></button></p>` : '';
  days.set('', undated.map(r => r.personal ? {action:'personal', id:r.t.id, title:r.t.title, tone:'own', symbol:'clock', who:state.user.id} : {action:'task', id:r.t.id, title:tk6Title(r.t), tone:tk6Tone(r.t), symbol:''}));
  return `<div class="cal tk6-cal"><header class="cal-head"><h2>${year} 年 ${month + 1} 月</h2><button type="button" class="button compact" data-action="view-tk6-cal-month" data-id="0">今天</button><button type="button" class="button icon compact cal-prev" data-action="view-tk6-cal-month" data-id="-1" aria-label="上个月" title="上个月">${icon('chevron')}</button><button type="button" class="button icon compact" data-action="view-tk6-cal-month" data-id="1" aria-label="下个月" title="下个月">${icon('chevron')}</button>${legend}</header><div class="cal-week${showRest ? '' : ' no-rest'}" aria-hidden="true">${[...'一二三四五六日'].slice(0, showRest ? 7 : 5).map(d => `<span>${d}</span>`).join('')}</div><div class="cal-grid${showRest ? '' : ' no-rest'}">${cells}</div>${loose}</div>`;
}

/* Table (taskTableX): subtasks indent under their parent, a column name sorts, the status of a task I may update is
   a button that lists the steps open to me. V2 has no call to rename, re-date or reassign a project task, so those
   cells have no pen; the due date of a personal task can be changed in place. */
function tk6Moves(t, personal){
  if(personal) return [
    t.status === 'pending' ? ['start', '开始', 'progress'] : null,
    t.status === 'progress' ? ['finish', '完成', 'done'] : null,
    t.status === 'progress' ? ['back', '改回待开始', 'pending'] : null,
    t.status === 'done' ? ['reopen', '重新打开', 'progress'] : null
  ].filter(Boolean);
  const open = tk6Kids(t).filter(k => k.status !== 'done').length, done = t.status === 'done', mine = t.assignee_id === state.user.id;
  return [
    mine && !t.received_at && !done ? ['receive', '签收任务', ''] : null,
    t.can_update && t.status === 'pending' ? ['start', '开始', 'progress'] : null,
    t.can_update && t.status === 'progress' ? ['finish', '完成', 'done', Boolean(open)] : null,
    t.can_update && t.status === 'progress' ? ['back', '改回待开始', 'pending'] : null,
    t.can_update && done ? ['reopen', '重新打开', 'progress'] : null
  ].filter(Boolean);
}
function tk6StatusCell(t, personal=false){
  const ref = personal ? `p${t.id}` : t.id;
  if(!tk6Moves(t, personal).length) return `<span class="tt-fixed" title="${esc(`状态由负责人 ${memberName(t.assignee_id)} 或管理员更新`)}">${tk6StatusTag(t.status)}</span>`;
  return `<button type="button" class="tt-st" data-action="view-tk6-status-menu" data-id="${ref}" aria-haspopup="menu" title="更改状态">${tk6StatusTag(t.status)}${icon('down')}</button>`;
}
const TK6_SORT = {
  title:(a, b) => a.t.title.localeCompare(b.t.title, 'zh-CN'),
  project:(a, b) => a.label.localeCompare(b.label, 'zh-CN'),
  assignee:(a, b) => memberName(a.owner).localeCompare(memberName(b.owner), 'zh-CN'),
  creator:(a, b) => memberName(a.personal ? a.owner : a.t.created_by).localeCompare(memberName(b.personal ? b.owner : b.t.created_by), 'zh-CN'),
  due:(a, b) => String(tk6Due(a.t) || '9999').localeCompare(String(tk6Due(b.t) || '9999')),
  status:(a, b) => ['pending', 'progress', 'done'].indexOf(a.t.status) - ['pending', 'progress', 'done'].indexOf(b.t.status),
  progress:(a, b) => tk6Pct(a.t, a.personal) - tk6Pct(b.t, b.personal)
};
const TK6_HEAD_ICONS = {'任务':'task', '项目':'folder', '负责人':'user', '派发人':'user', '截止日期':'calendar', '状态':'status', '进度':'chart'};
const TK6_SECTION_CAP = 20;
// Progress of one row: the designer's figure for a WBS task, otherwise V2's own progress figure.
function tk6Pct(t, personal){
  if(t.status === 'done') return 100;
  // A WBS design task is the designer's whole part of the project: the product's one personal figure (V2's own,
  // v60-model.js v6PersonPct), the same as on Home and the project Overview.
  if(!personal && tk6IsWbs(t) && typeof v6PersonPct === 'function'){
    const pct = v6PersonPct(t.project_id, t.assignee_id);
    if(pct != null) return pct;
  }
  return Math.max(0, Math.min(100, Number(t.progress) || 0));
}
function tk6Folded(){const saved = uiPref('tk6Fold'); return new Set(Array.isArray(saved) ? saved.map(String) : []);}
/* Table (version 59 taskTableX with foldSection): one section per project, made for many tasks. A section head is
   the project (cover, name, code, count, overdue count, progress) and folds the rows under it with a click; the
   choice is kept with the account. Sections with overdue tasks come first, "我的临时任务" last. Rows are one line:
   key, name, status (a button when the viewer may change it), assignee, due date, progress. A column head sorts
   inside every section. A section longer than 20 rows shows 20 and "显示全部 N 条". */
function tk6Table(rows){
  if(!rows.length) return tk6Quiet('task', tk6Filtered() ? '没有匹配的任务' : '暂无任务');
  const order = list => TK6_SORT[tk6.sort] ? [...list].sort((a, b) => tk6.dir * TK6_SORT[tk6.sort](a, b)) : list;
  const groups = new Map();
  for(const r of rows){if(!groups.has(r.group)) groups.set(r.group, []); groups.get(r.group).push(r);}
  const lateOf = list => list.filter(r => tk6Late(r.t)).length, openOf = list => list.filter(r => r.t.status !== 'done').length;
  const sorted = [...groups].sort(([ka, a], [kb, b]) => Number(ka === 'personal') - Number(kb === 'personal') || lateOf(b) - lateOf(a) || openOf(b) - openOf(a) || String(projectName(Number(ka))).localeCompare(String(projectName(Number(kb))), 'zh-CN'));
  const folded = tk6Folded(), cols = 6;
  tk6.allRows = tk6.allRows || new Set();
  const row = r => {
    const t = r.t, action = r.personal ? 'personal' : 'task', pct = tk6Pct(t, r.personal), due = tk6Due(t);
    const key = r.personal ? '<span class="jc-key"><i class="ty own" aria-hidden="true"></i></span>' : tk6KeyHtml(t);
    // Round six: an open task's date is the shared due chip (red overdue, amber within 7 days); a finished one is history.
    const dueCell = due ? (t.status !== 'done' ? tk6DueLabel(t, true) : `<span class="tk6-date tk6-none">${esc(tk6ShortDay(due))}</span>`) : '<span class="tk6-none">未设</span>';
    const pen = r.personal ? `<button type="button" class="cell-edit" data-action="view-tk6-cell-edit" data-field="due" data-id="${t.id}" aria-label="改截止日期" title="改截止日期">${icon('edit')}</button>` : '';
    return `<tr class="row-link${t.status === 'done' ? ' is-done' : ''}" data-action="${action}" data-id="${t.id}"><td class="tt-key">${key}</td><td class="tt-title"><span class="tt-line">${actionText(r.personal ? t.title : tk6Title(t), action, t.id).replace('<button ', `<button title="${esc(r.personal ? t.title : tk6Title(t))}" `)}</span></td><td>${tk6StatusCell(t, r.personal)}</td><td>${tk6Who(r.owner)}</td><td class="nowrap"><span class="tt-line">${dueCell}${pen}</span></td><td>${r.personal ? '' : `<span class="tk6-pct">${tk6PctBar(pct, 'sm')}<span>${pct}%</span></span>`}</td></tr>`;
  };
  const body = sorted.map(([key, list]) => {
    const p = key === 'personal' ? null : project(Number(key)), closed = folded.has(String(key));
    const late = lateOf(list), open = openOf(list), done = list.length - open;
    const lead = p ? tk6Cover(p, 'sm') : `<span class="tk6-own-ico" aria-hidden="true">${icon('clock')}</span>`;
    const name = p ? esc(p.name) : tk6T('我的临时任务');
    const percent = p ? v6ProjectPct(p) : null;   // personal tasks have no progress figure
    const head = `<tr class="tk6-sec-head"><th colspan="${cols}" scope="rowgroup"><button type="button" class="tk6-sec-btn" data-action="view-tk6-fold" data-id="${esc(key)}" aria-expanded="${!closed}" title="${closed ? '展开' : '收起'}">${icon('chevron')}${lead}<strong title="${p ? esc(p.name) : ''}">${name}</strong>${p ? `<span class="mono">${esc(p.code)}</span>` : ''}<b class="v6-pill tk6-sec-n">${list.length}</b>${late ? `<b class="v6-pill is-red tk6-sec-late">逾期任务 ${late} 项</b>` : ''}${percent == null ? '' : `<span class="tk6-sec-pg" title="${p ? '项目进度' : '已完成'}">${tk6PctBar(percent)}<span>${percent}%</span></span>`}</button></th></tr>`;
    if(closed) return `<tbody class="tk6-sec is-closed" data-key="${esc(key)}">${head}</tbody>`;
    const all = order(list), full = tk6.allRows.has(String(key)), shown = full || all.length <= TK6_SECTION_CAP + 5 ? all : all.slice(0, TK6_SECTION_CAP);
    const more = shown.length < all.length ? `<tr class="tk6-more"><td colspan="${cols}"><button type="button" class="text-button" data-action="view-tk6-rows-all" data-id="${esc(key)}">显示全部 ${all.length} 条</button></td></tr>` : '';
    return `<tbody class="tk6-sec" data-key="${esc(key)}">${head}${shown.map(row).join('')}${more}</tbody>`;
  }).join('');
  const heads = [['', 'key', 76], ['任务', 'title', ''], ['状态', 'status', 132], ['负责人', 'assignee', 156], ['截止日期', 'due', 168], ['进度', 'progress', 148]];
  const head = heads.map(([label, key, w]) => `<th scope="col" class="${label ? 'th-sort' : 'tt-key'}" data-rz="${key}"${w ? ` style="width:${w}px"` : ''}${label ? ` aria-sort="${tk6.sort === key ? (tk6.dir > 0 ? 'ascending' : 'descending') : 'none'}"` : ''}>${label ? `<button type="button" data-action="view-tk6-sort" data-id="${key}" title="按这一列排序">${icon(TK6_HEAD_ICONS[label])}<span>${label}</span><i class="th-arrow" aria-hidden="true"></i></button>` : '<span class="tk6-th">编号</span>'}</th>`).join('');
  const anyOpen = sorted.some(([key]) => !folded.has(String(key)));
  const bar = `<div class="tk6-tbar"><span>${sorted.length} 个分组</span><span class="grow"></span><button type="button" class="text-button" data-action="view-tk6-fold-all" data-id="${anyOpen ? 'close' : 'open'}">${anyOpen ? '全部收起' : '全部展开'}</button></div>`;
  return `${bar}<div class="table-scroll tk6-tt-wrap" tabindex="0" role="region" aria-label="任务列表"><table class="table tt tk6-tt tk6-grouped" aria-label="任务列表"><thead><tr>${head}</tr></thead>${body}</table></div>`;
}
function tk6CloseFloat(){document.getElementById('tt-float')?.remove();}
function tk6StatusMenu(button, ref){
  const {personal, row:t} = tk6Ref(ref), existingMenu = document.getElementById('tt-float');
  tk6CloseFloat();
  if(!t || existingMenu?.dataset.for === String(ref)) return;
  const menu = document.createElement('div');
  menu.id = 'tt-float'; menu.className = 'menu-list tt-float'; menu.dataset.for = String(ref); menu.setAttribute('role', 'menu');
  menu.innerHTML = tk6Moves(t, personal).map(([key, label, to, off]) => `<button type="button" class="menu-item" role="menuitem" data-action="view-tk6-step" data-id="${ref}" data-step="${key}"${off ? ' disabled title="还有子任务没完成"' : ''}><span>${label}</span>${to ? `<span class="st-to">${icon('arrow')}${tk6StatusTag(to)}</span>` : ''}</button>`).join('');
  (button.closest('dialog') || document.body).append(menu);
  const r = button.getBoundingClientRect(), w = menu.offsetWidth, h = menu.offsetHeight;
  menu.style.left = `${Math.max(8, Math.min(innerWidth - w - 8, r.left))}px`;
  menu.style.top = `${r.bottom + h + 8 > innerHeight ? Math.max(8, r.top - h - 4) : r.bottom + 4}px`;
  menu.querySelector('button:not(:disabled)')?.focus({preventScroll:true});
}
// The due date of a personal task, changed in its cell: Enter or leaving the field saves, Esc cancels.
function tk6CellEdit(button, id){
  const t = tk6Personal(id), host = button.closest('.tt-line, .ie-host');
  if(!t || !host) return;
  host.classList.add('is-editing');
  host.innerHTML = `<span class="ie-wrap"><input class="ie" type="date" value="${esc(String(t.due_at || '').slice(0, 10))}" aria-label="截止日期"></span>`;
  const input = host.querySelector('input');
  let over = false;
  const finish = async save => {
    if(over) return;
    over = true;
    const value = input.value;
    if(!save || value === String(t.due_at || '').slice(0, 10)) return tk6Refresh();
    try{
      await api(`personal-tasks/${encodeURIComponent(t.id)}`, {method:'PATCH', body:{due_at:value}});
      await tk6Reload();
      showToast('截止日期已修改。');
    }catch(error){tk6Refresh(); showToast(error.message, true);}
  };
  input.addEventListener('keydown', event => {if(event.key === 'Enter'){event.preventDefault(); finish(true);}else if(event.key === 'Escape'){event.preventDefault(); event.stopPropagation(); finish(false);}});
  input.addEventListener('blur', () => finish(true));
  input.addEventListener('click', event => event.stopPropagation());
  input.focus({preventScroll:true});
}

/* Gantt (ganttView): tasks grouped by project, a bar from the day a task was assigned to its due date.
   V2's timeline drew the same span; this is version 59's chart with scale, today line and colour key. */
function tk6Gantt(rows){
  if(!rows.length) return tk6Quiet('gantt', tk6Filtered() ? '没有匹配的任务' : '暂无任务');
  const today = tk6DayOf(todayDate());
  const items = rows.map(r => {
    const due = tk6Due(r.t);
    let start = tk6DayOf(r.t.created_at || r.t.updated_at || due || todayDate());
    const end = due ? tk6DayOf(due) : null;
    if(end && end < start) start = end;
    return {r, start, end};
  });
  let min = new Date(Math.min(today, ...items.map(e => e.start))), max = new Date(Math.max(today, ...items.map(e => e.end || e.start)));
  min = tk6AddDays(min, -7); max = tk6AddDays(max, 14);
  min = tk6AddDays(min, -((min.getDay() + 6) % 7));
  max = tk6AddDays(max, (7 - max.getDay()) % 7);
  const days = Math.min(tk6DayGap(min, max) + 1, 1500), dw = TK6_GANTT_DAY[tk6.scale] || TK6_GANTT_DAY.month, x = date => tk6DayGap(min, date) * dw;
  let months = '', lines = '';
  for(let cursor = new Date(min.getFullYear(), min.getMonth(), 1); cursor <= max; cursor = new Date(cursor.getFullYear(), cursor.getMonth() + 1, 1)){
    const from = cursor < min ? min : cursor, next = new Date(cursor.getFullYear(), cursor.getMonth() + 1, 1);
    const width = tk6DayGap(from, next > max ? tk6AddDays(max, 1) : next) * dw;
    months += `<span style="width:${width}px"><b>${cursor.getFullYear()} 年 ${cursor.getMonth() + 1} 月</b></span>`;
    if(cursor > min) lines += `<i style="left:${x(cursor)}px"></i>`;
  }
  let ticks = '';
  const step = tk6.scale === 'week' ? 1 : 7;
  for(let i = 0; i < days; i += step){
    const d = tk6AddDays(min, i);
    if(step === 1 && tk6DayGap(d, today) === 0) continue;
    ticks += `<span style="left:${i * dw}px;width:${step * dw}px">${d.getDate()}</span>`;
  }
  ticks += `<span class="now" style="left:${x(today)}px" title="今天">${today.getDate()}</span>`;
  const groups = new Map();
  for(const e of items){if(!groups.has(e.r.group)) groups.set(e.r.group, []); groups.get(e.r.group).push(e);}
  const bar = ({r, start, end}) => {
    if(!end) return `<span class="gt-open" style="left:${x(start)}px">未设截止</span>`;
    const length = tk6DayGap(start, end) + 1, left = x(start), width = length * dw, inside = width >= 56;
    const label = `${tk6Title(r.t)} · ${tk6DayKey(start)} 至 ${tk6DayKey(end)}`;
    return `<button type="button" class="gt-bar ${tk6Tone(r.t)}" style="left:${left}px;width:${width}px" data-action="${r.personal ? 'personal' : 'task'}" data-id="${r.t.id}" title="${esc(label)}" aria-label="${esc(label)}">${inside ? `<span>${length} 天</span>` : ''}</button>${inside ? '' : `<span class="gt-len" style="left:${left + width + 6}px">${length} 天</span>`}`;
  };
  let body = '';
  for(const [key, list] of groups){
    const closed = tk6.collapsed.has(String(key)), p = key === 'personal' ? null : project(Number(key));
    body += `<div class="gt-row gt-group"><div class="gt-left"><button type="button" class="gt-toggle" data-action="view-tk6-gantt-toggle" data-id="${esc(key)}" aria-expanded="${!closed}" aria-label="${closed ? '展开' : '收起'}">${icon(closed ? 'chevron' : 'down')}</button>${key === 'personal' ? tk6Chip('我的临时任务') : tk6ProjectChip(Number(key))}<b>${list.length}</b></div><div class="gt-track"></div></div>`;
    if(!closed) body += list.map(e => `<div class="gt-row"><div class="gt-left"><button type="button" class="gt-name" data-action="${e.r.personal ? 'personal' : 'task'}" data-id="${e.r.t.id}" title="${esc(tk6Title(e.r.t))}">${esc(tk6Title(e.r.t))}</button>${tk6Who(e.r.owner)}</div><div class="gt-track">${bar(e)}</div></div>`).join('');
    if(!closed && p && tk6CanDispatch(p)) body += `<div class="gt-row gt-addrow"><div class="gt-left"><button type="button" class="gt-add" data-action="new-task" data-project="${p.id}">${icon('plus')}<span>派发任务</span></button></div><div class="gt-track"></div></div>`;
  }
  const scale = `<div class="seg" role="group" aria-label="时间刻度">${[['week', '周'], ['month', '月'], ['quarter', '季']].map(([id, label]) => `<button type="button" data-action="view-tk6-gantt-scale" data-id="${id}" aria-pressed="${tk6.scale === id}">${label}</button>`).join('')}</div>`;
  const legend = `<div class="gt-legend" aria-label="条形颜色">${[['plan', '待开始'], ['run', '进行中'], ['done', '已完成'], ['late', '已逾期']].map(([tone, label]) => `<span><i class="${tone}"></i>${label}</span>`).join('')}</div>`;
  queueMicrotask(() => {
    const box = document.querySelector('.tk6-work .gt-scroll');
    if(!box) return;
    box.scrollLeft = tk6.ganttLeft ?? Math.max(0, x(today) - Math.max(120, (box.clientWidth - TK6_GANTT_LEFT) / 3));
    box.addEventListener('scroll', () => {tk6.ganttLeft = box.scrollLeft;}, {passive:true});
  });
  return `<div class="gt-tools">${scale}<button type="button" class="button compact" data-action="view-tk6-gantt-today">今天</button>${legend}</div>
    <div class="gt-scroll" tabindex="0" role="region" aria-label="甘特图" data-today="${x(today)}" style="--dw:${dw}px;--tw:${days * dw}px"><div class="gt-inner">
      <div class="gt-row gt-head"><div class="gt-left"><span class="gt-name">任务</span><span class="who">负责人</span></div><div class="gt-track"><div class="gt-months">${months}</div><div class="gt-days${step === 1 ? '' : ' weekly'}">${ticks}</div></div></div>
      ${body}<div class="gt-lines" aria-hidden="true">${lines}</div><i class="gt-today" aria-hidden="true" style="left:${TK6_GANTT_LEFT + x(today) + dw / 2}px"></i>
    </div></div>`;
}

/* Changing a status goes through V2's own function, so V2's rules decide; the open window follows. */
async function tk6Reload(){
  const uid = state.user.id, next = await api('state');
  if(next.user.id !== uid || state?.user.id !== uid) return false;
  state = next;
  todoBaseline = todoMap(state);
  tk6Refresh();
  return true;
}
// Redraws the page and, when one of this module's windows is open, that window in place.
function tk6Refresh(){
  const view = dialog.open ? dialog.dataset.view || '' : '', top = dialog.querySelector('.dialog-body')?.scrollTop || 0;
  render();
  if(!/^(task|personal):/.test(view)) return;
  try{tk6Reopen(view);}catch{closeDialog(); return;}
  const body = dialog.querySelector('.dialog-body');
  if(body) body.scrollTop = top;
}
async function tk6Move(ref, status){
  const {personal, id, row} = tk6Ref(ref);
  // A card under Not started because it waits for acknowledgement: moving my own to In progress acknowledges it.
  if(row && !personal && status === 'progress' && row.status === 'progress' && !row.received_at && row.assignee_id === state.user.id) return tk6Step(ref, 'receive');
  if(!row || row.status === status || !(personal || row.can_update)) return;
  try{
    const was = row.status;
    await deskSetTaskStatus(personal ? 'personal' : 'task', id, status);
    todoBaseline = todoMap(state);
    // Version 59: the move is saved at once; the notice offers Undo (Ctrl+Z or Cmd+Z), which moves the card back.
    if(typeof v6ToastAct === 'function') v6ToastAct({pending:'已移到待开始。', progress:'已移到进行中。', done:'已移到已完成。'}[status], '撤销', () => tk6Move(ref, was).then(() => {showToast('已撤销。'); v6ToastRun = null;}));
    const view = dialog.open ? dialog.dataset.view || '' : '';
    if(/^(task|personal):/.test(view)){const top = dialog.querySelector('.dialog-body')?.scrollTop || 0; tk6Reopen(view); const body = dialog.querySelector('.dialog-body'); if(body) body.scrollTop = top;}
  }catch(error){showToast(error.message, true);}
}
/* One step of a task (taskStep): acknowledge, start, finish, back to not started, reopen. Starting my own task that I
   have not acknowledged acknowledges it first. */
async function tk6Step(ref, step, button){
  const {personal, id, row:t} = tk6Ref(ref);
  if(!t) return;
  if(button) button.disabled = true;
  const path = `${personal ? 'personal-tasks' : 'tasks'}/${encodeURIComponent(id)}`;
  try{
    if(!personal && (step === 'receive' || step === 'start' && !t.received_at && t.assignee_id === state.user.id)) await api(`${path}/receive`, {method:'POST', body:{}});
    if(step === 'start' || step === 'reopen') await api(path, {method:'PATCH', body:{status:'progress'}});
    if(step === 'finish') await api(path, {method:'PATCH', body:{status:'done'}});
    if(step === 'back') await api(path, {method:'PATCH', body:{status:'pending'}});
    await tk6Reload();
    showToast({receive:'已签收。', start:'任务已开始。', finish:'任务已完成。', reopen:'任务已重新打开。', back:'任务已改回待开始。'}[step]);
  }catch(error){
    if(button?.isConnected) button.disabled = false;
    showToast(error.message, true);
  }
}

/* ---------- 4. Lift and drop (custom.js, version 50 "lift") ----------
   Press and hold a card: it follows the pointer, the column under it lights up and opens a slot, and the card
   drops there on release. Less than 5 px of movement is a click; Esc puts it back. Project sections on the board
   are reordered the same way by their head. */
const tk6Lift = {cur:null};
const TK6_SORTS = [
  {item:'.tk6-work .kb-secs>.kb-sec', box:'.kb-secs', handle:'.kb-pj', key:el => el.dataset.key,
    done:keys => {tk6PrefSet({order:keys.filter(key => key !== 'personal')}); tk6Redraw();}}
];
function tk6LiftFind(target){
  const card = target.closest?.('.tk6-work .kb-card[data-drag]');
  if(card) return {card:true, el:card};
  for(const cfg of TK6_SORTS){
    const item = target.closest?.(cfg.item);
    if(item && (!cfg.handle || target.closest(cfg.handle))) return {cfg, el:item, box:item.closest(cfg.box)};
  }
  return null;
}
function tk6LiftItems(d){return [...d.box.querySelectorAll(d.cfg.item)].filter(el => el.closest(d.cfg.box) === d.box);}
document.addEventListener('pointerdown', event => {
  if(event.button !== 0 || tk6Lift.cur || !event.isPrimary) return;
  const hit = tk6LiftFind(event.target);
  if(!hit) return;
  const inner = event.target.closest('button,a,input,select,textarea,label,summary,[contenteditable]');
  if(inner && inner !== hit.el && hit.el.contains(inner) && !(hit.cfg && inner.matches(hit.cfg.grab || '.kb-pjname'))) return;
  tk6Lift.cur = {...hit, x0:event.clientX, y0:event.clientY, x:event.clientX, y:event.clientY, id:event.pointerId, active:false};
});
window.addEventListener('pointermove', event => {
  const d = tk6Lift.cur;
  if(!d || event.pointerId !== d.id) return;
  d.x = event.clientX; d.y = event.clientY;
  if(!d.active){
    if(Math.hypot(d.x - d.x0, d.y - d.y0) < 5) return;
    if(!d.el.isConnected){tk6Lift.cur = null; return;}
    tk6LiftStart(d);
  }
  event.preventDefault();
  if(!d.raf) d.raf = requestAnimationFrame(() => {d.raf = 0; tk6LiftFrame(d);});
}, {passive:false});
window.addEventListener('pointerup', event => {const d = tk6Lift.cur; if(d && event.pointerId === d.id) tk6LiftEnd(d, true);});
window.addEventListener('pointercancel', event => {const d = tk6Lift.cur; if(d && event.pointerId === d.id) tk6LiftEnd(d, false);});
window.addEventListener('blur', () => {if(tk6Lift.cur) tk6LiftEnd(tk6Lift.cur, false);});
document.addEventListener('keydown', event => {
  if(event.key !== 'Escape' || !tk6Lift.cur?.active) return;
  event.preventDefault(); event.stopPropagation();
  tk6LiftEnd(tk6Lift.cur, false);
}, true);
function tk6LiftStart(d){
  d.active = true;
  document.body.classList.add('is-lifting');
  getSelection()?.removeAllRanges();
  const r = d.el.getBoundingClientRect();
  d.gx = d.x0 - r.left; d.gy = d.y0 - r.top; d.h = r.height;
  if(d.card){
    const ghost = d.el.cloneNode(true);
    ghost.classList.add('kb-ghost');
    ghost.removeAttribute('data-drag'); ghost.removeAttribute('data-action'); ghost.removeAttribute('tabindex');
    Object.assign(ghost.style, {position:'fixed', left:`${r.left}px`, top:`${r.top}px`, width:`${r.width}px`, height:`${r.height}px`, margin:'0'});
    document.body.append(ghost);
    Object.assign(d, {ghost, from:d.el.closest('.kb-col'), board:d.el.closest('.kb'), to:null, slot:null});
    d.el.classList.add('is-source');
  }else{
    d.keys0 = tk6LiftItems(d).map(d.cfg.key).join('|');
    d.next0 = d.el.nextElementSibling;
    d.tx = 0; d.ty = 0;
    d.el.classList.add('is-lifted');
    d.box.classList.add('is-sorting');
  }
  d.timer = setInterval(() => tk6LiftScroll(d), 16);
}
function tk6LiftFrame(d){
  if(!d.active) return;
  if(!d.el.isConnected) return tk6LiftEnd(d, false);
  if(d.card){
    d.ghost.style.transform = `translate3d(${d.x - d.x0}px,${d.y - d.y0}px,0)`;
    // Only the columns of the card's own board: a personal task stays personal, a project task in its project.
    const col = document.elementsFromPoint(d.x, d.y).map(el => el.closest?.('.kb-col[data-drop]')).find(c => c && c.closest('.kb') === d.board) || null;
    const to = col && col !== d.from ? col : null;
    if(to === d.to) return;
    d.to?.classList.remove('over');
    d.slot?.remove(); d.slot = null;
    if(to){
      to.classList.add('over');
      const slot = document.createElement('li');
      slot.className = 'kb-slot'; slot.style.height = `${d.h}px`;
      const list = to.querySelector('ul');
      list?.querySelector('.kb-none')?.setAttribute('hidden', '');
      list?.prepend(slot);
      d.slot = slot;
    }
    d.to = to;
    return;
  }
  const el = d.el, cur = el.getBoundingClientRect();
  const slot = {left:cur.left - d.tx, top:cur.top - d.ty, width:cur.width, height:cur.height};
  d.tx = d.x - d.gx - slot.left; d.ty = d.y - d.gy - slot.top;
  el.style.transform = `translate3d(${d.tx}px,${d.ty}px,0)`;
  if(performance.now() < (d.hold || 0)) return;
  for(const it of tk6LiftItems(d)){
    if(it === el) continue;
    const r = it.getBoundingClientRect();
    if(d.x < r.left || d.x > r.right || d.y < r.top || d.y > r.bottom) continue;
    const later = Boolean(el.compareDocumentPosition(it) & Node.DOCUMENT_POSITION_FOLLOWING);
    const depth = later ? d.y - r.top : r.bottom - d.y;
    if(depth < Math.min(r.height / 2, 64)) return;
    if(d.last === it){const back = d.y - d.sy; if(later ? back < 28 : back > -28) return;}
    tk6LiftSwap(d, it, later);
    return;
  }
}
function tk6LiftSwap(d, it, later){
  const el = d.el, others = tk6LiftItems(d).filter(x => x !== el);
  const before = new Map(others.map(x => [x, x.getBoundingClientRect()]));
  if(later) it.after(el); else it.before(el);
  for(const x of others) for(const a of x.getAnimations()) a.cancel();
  el.style.transform = 'none';
  const now = el.getBoundingClientRect();
  d.gx = Math.min(d.gx, now.width - 12); d.gy = Math.min(d.gy, now.height - 12);
  d.tx = d.x - d.gx - now.left; d.ty = d.y - d.gy - now.top;
  el.style.transform = `translate3d(${d.tx}px,${d.ty}px,0)`;
  for(const x of others){
    const a = before.get(x), b = x.getBoundingClientRect(), dx = a.left - b.left, dy = a.top - b.top;
    if(!tk6Reduced() && (Math.abs(dx) > .5 || Math.abs(dy) > .5)) x.animate([{transform:`translate(${dx}px,${dy}px)`}, {transform:'none'}], {duration:260, easing:TK6_EASE});
  }
  Object.assign(d, {hold:performance.now() + 180, sx:d.x, sy:d.y, last:it});
}
function tk6LiftScroll(d){
  if(!d.active) return;
  const scroller = document.querySelector('.main') && document.querySelector('.main').scrollHeight > document.querySelector('.main').clientHeight + 1 ? document.querySelector('.main') : document.scrollingElement;
  const edge = 64, top = 48, bottom = innerHeight;
  const step = d.y < top + edge ? -Math.ceil((top + edge - d.y) / 5) : d.y > bottom - edge ? Math.ceil((d.y - (bottom - edge)) / 5) : 0;
  if(!step) return;
  const at = scroller.scrollTop;
  scroller.scrollTop = at + Math.max(-18, Math.min(18, step));
  if(scroller.scrollTop !== at) tk6LiftFrame(d);
}
function tk6LiftAfter(animation, ms, then){
  let done = false;
  const once = () => {if(done) return; done = true; try{animation.cancel();}catch{/* already over */} then();};
  animation.finished.then(once, once);
  setTimeout(once, ms + 80);
}
function tk6LiftEnd(d, commit){
  tk6Lift.cur = null;
  if(!d.active) return;
  d.active = false;
  clearInterval(d.timer);
  if(d.raf) cancelAnimationFrame(d.raf);
  document.body.classList.remove('is-lifting');
  // The release is not a click.
  const stop = event => {event.stopPropagation(); event.preventDefault();};
  window.addEventListener('click', stop, {capture:true, once:true});
  setTimeout(() => window.removeEventListener('click', stop, true), 60);
  const quick = tk6Reduced() ? 1 : 200;
  if(d.card){
    const to = commit ? d.to : null, ref = d.el.dataset.drag;
    const clean = () => {
      d.ghost.remove(); d.slot?.remove(); d.to?.classList.remove('over');
      d.el.classList.remove('is-source');
      if(to) tk6Move(ref, to.dataset.drop);
    };
    const goal = (to && d.slot ? d.slot : d.el).getBoundingClientRect();
    const end = `translate3d(${goal.left - parseFloat(d.ghost.style.left)}px,${goal.top - parseFloat(d.ghost.style.top)}px,0)`;
    tk6LiftAfter(d.ghost.animate([{transform:d.ghost.style.transform || 'none'}, {transform:end}], {duration:quick, easing:TK6_EASE, fill:'forwards'}), quick, clean);
    return;
  }
  const el = d.el;
  if(!el.isConnected) return;
  const seen = el.getBoundingClientRect();
  if(!commit){if(d.next0 && d.next0.isConnected) d.next0.before(el); else d.box.append(el);}
  el.style.transform = 'none';
  const rest = el.getBoundingClientRect();
  const settle = () => {
    el.style.transform = '';
    el.classList.remove('is-lifted');
    d.box.classList.remove('is-sorting');
    const keys = tk6LiftItems(d).map(d.cfg.key);
    if(commit && keys.join('|') !== d.keys0) d.cfg.done(keys, d.box);
  };
  tk6LiftAfter(el.animate([{transform:`translate3d(${seen.left - rest.left}px,${seen.top - rest.top}px,0)`}, {transform:'none'}], {duration:quick, easing:TK6_EASE}), quick, settle);
}
// Redraws the results only (the toolbar and its open menus stay as they are).
function tk6Redraw(){
  if(navPage() !== 'tasks') return render();
  const box = document.getElementById('results-tasks');
  if(!box) return render();
  box.innerHTML = results('tasks').html;
  box.className = `view-body view-${filters.tasks.scope === 'dispatch' ? 'list' : deskTaskView()}`;
  const count = document.getElementById('tasks-result-count');
  if(count) count.textContent = results('tasks', false).count;
  tk6Resizable();
}

/* ---------- 5. Dialog stack and motion (dash.js dstack, app.js closeDialog, desk.js section 25) ----------
   · A window opened from a task window (a subtask, the dispatch form, a member) remembers the task window under it;
     Close, Cancel and Esc go back to it, and a "返回 …" crumb in the head says where. Code that closes after saving
     still closes everything, as before.
   · Windows close with version 59's short shrink and fade (130 ms); the side panel slides out. Reduced motion: none.
   · The task and personal task windows open as version 59's side panel (dialog.dk-peek) unless the person chose the
     full window (account preference stepView). A click outside the panel closes it and still reaches what was clicked. */
const tk6Stack = {list:[], prev:null, returning:'', closing:0, swap:false};
function tk6Settle(){
  const view = dialog.open ? dialog.dataset.view || '' : '', prev = tk6Stack.prev;
  tk6Stack.prev = null;
  if(view && tk6Stack.list.at(-1)?.view === view) tk6Stack.list.pop();
  else if(prev && prev.view !== view && !tk6Stack.returning) tk6Stack.list.push(prev);
  if(view && view === tk6Stack.returning) tk6Stack.returning = '';
  tk6Crumb();
}
function tk6Crumb(){
  const head = dialog.querySelector('.dialog-head');
  head?.querySelector('.dialog-crumb')?.remove();
  const back = tk6Stack.list.at(-1);
  if(!head || !back || head.querySelector('.dialog-back')) return;
  head.insertAdjacentHTML('afterbegin', `<button type="button" class="dialog-crumb" data-action="close" title="返回上一级" aria-label="返回上一级">${icon('back')}<span>${esc(back.title)}</span></button>`);
  // Opened from its parent: the crumb already names the parent, so the parent link in the window is not repeated.
  const up = dialog.querySelector('.tk-head>.tk-parent[data-action="task"]');
  if(up && back.view === `task:${up.dataset.id}`) up.remove();
}
function tk6StackClear(){tk6Stack.list = []; tk6Stack.prev = null; tk6Stack.returning = ''; delete dialog.dataset.view;}
function tk6CancelClosing(){
  if(tk6Stack.closing){clearTimeout(tk6Stack.closing); tk6Stack.closing = 0;}
  dialog.classList.remove('is-closing');
}
function tk6Reopen(view){
  const at = view.indexOf(':'), kind = view.slice(0, at), id = view.slice(at + 1);
  if(kind === 'task') return tk6ShowTask(existing(state.tasks, id));
  if(kind === 'personal') return tk6ShowPersonal(existing(myPersonalTasks(), id));
  if(kind === 'settings') return showSettings();
  throw new Error('这条记录已不可见，请刷新后重试。');
}
// Back to the window under this one; false when there is none.
function tk6Dismiss(){
  const back = tk6Stack.list.at(-1);
  if(!back || dialog.querySelector('form[aria-busy="true"]')) return false;
  tk6Stack.returning = back.view;
  delete dialog.dataset.view;
  try{tk6Reopen(back.view);}
  catch(error){tk6StackClear(); closeDialog(); showToast(error.message, true);}
  return true;
}
function tk6PeekOn(){return uiPref('stepView') !== 'full' && innerWidth >= 760;}
{
  const openBefore = openDialog;
  openDialog = function(...args){
    const prev = dialog.open && dialog.dataset.view && !dialog.classList.contains('is-closing') ? {view:dialog.dataset.view, title:dialog.querySelector('#dialog-title')?.textContent.trim() || ''} : null;
    tk6CancelClosing();
    dialog.classList.remove('tk6-peek', 'tk-dialog', 'dk-dialog', 'tk6-dialog', 'tk-wait', 'tq-mini');
    delete dialog.dataset.view;
    const out = openBefore(...args);
    tk6Stack.prev = prev;
    queueMicrotask(tk6Settle);
    return out;
  };
  const closeBefore = closeDialog;
  closeDialog = function(){
    tk6StackClear();
    // The project quick look has its own slide-out (v60-projects.js).
    if(!dialog.open || dialog.classList.contains('pj6-peek') || tk6Reduced()) return closeBefore();
    if(tk6Stack.closing) return;
    const content = dialog.firstElementChild;
    dialog.classList.add('is-closing');
    tk6Stack.closing = setTimeout(() => {
      tk6Stack.closing = 0;
      dialog.classList.remove('is-closing');
      // Something else was put in the window meanwhile (a result message): leave it open.
      if(dialog.firstElementChild === content) closeBefore();
    }, 130);
  };
  window.tk6CloseNow = function(){tk6CancelClosing(); tk6StackClear(); closeBefore();};
}
// Close, Cancel and Esc go back one level when there is one.
{
  const clickBefore = clickAction;
  clickAction = async function(button){
    const {action} = button.dataset;
    if(action === 'close' && dialog.contains(button) && tk6Stack.list.length && tk6Dismiss()) return;
    // A personal task opens in the task window; its fields are edited in V2's own form from there.
    if(action === 'personal' && button.dataset.id && !button.closest('form')){
      const t = tk6Personal(button.dataset.id);
      if(t) return tk6ShowPersonal(t);
    }
    return clickBefore(button);
  };
}
dialog.addEventListener('cancel', event => {
  if(event.defaultPrevented || !tk6Stack.list.length) return;
  event.preventDefault();
  tk6Dismiss();
});
dialog.addEventListener('close', () => {
  if(tk6Stack.swap){tk6Stack.swap = false; return;}
  tk6StackClear();
  dialog.classList.remove('tk6-peek', 'is-closing');
});
// A click outside the side panel closes it and reaches what was clicked (another card swaps the panel, no flash).
dialog.addEventListener('click', event => {
  if(event.target !== dialog || !dialog.classList.contains('tk6-peek')) return;
  const r = dialog.getBoundingClientRect();
  if(event.clientX >= r.left && event.clientX <= r.right && event.clientY >= r.top && event.clientY <= r.bottom) return;
  if(dialog.querySelector('form[aria-busy="true"]')) return;
  event.stopImmediatePropagation();
  tk6CloseNow();
  const under = document.elementFromPoint(event.clientX, event.clientY);
  const hit = under?.closest?.('button,a,[data-action],[role=button],label,summary,input,select');
  if(!hit) return;
  dialog.classList.add('dk-peek-swap');
  requestAnimationFrame(() => requestAnimationFrame(() => dialog.classList.remove('dk-peek-swap')));
  if(hit.matches('input:not([type=checkbox]):not([type=radio]),select,textarea')) hit.focus(); else hit.click();
}, true);
// While the panel is open the wheel still scrolls the page behind it.
dialog.addEventListener('wheel', event => {
  if(event.target !== dialog || !dialog.classList.contains('tk6-peek')) return;
  const under = document.elementsFromPoint(event.clientX, event.clientY).find(el => el !== dialog && !dialog.contains(el));
  let box = under;
  while(box && box !== document.body && box !== document.documentElement){
    const s = getComputedStyle(box);
    if(/(auto|scroll)/.test(s.overflowY) && box.scrollHeight > box.clientHeight + 1 && (event.deltaY < 0 ? box.scrollTop > 0 : box.scrollTop + box.clientHeight < box.scrollHeight - 1)) break;
    box = box.parentElement;
  }
  if(box && box !== document.body && box !== document.documentElement) box.scrollBy(event.deltaX, event.deltaY); else window.scrollBy(event.deltaX, event.deltaY);
}, {passive:true});
window.addEventListener('resize', () => {
  if(!dialog.open || !/^(task|personal):/.test(dialog.dataset.view || '')) return;
  const side = !/^personal:/.test(dialog.dataset.view || '') && tk6PeekOn();
  dialog.classList.toggle('dk-peek', side); dialog.classList.toggle('tk6-peek', side);
  if(side) tk6PeekFit();
});
// J and K: next and previous task in the window (task list order).
document.addEventListener('keydown', event => {
  if(!['j', 'k'].includes(event.key.toLowerCase()) || event.ctrlKey || event.metaKey || event.altKey || !dialog.open || event.target.closest?.('input,textarea,select,[contenteditable]')) return;
  const button = dialog.querySelector(`.tk-nav.${event.key.toLowerCase() === 'j' ? 'down' : 'up'}:not(:disabled)`);
  if(button){event.preventDefault(); button.click();}
});
// Page enter (project.js pageEnter): content fades in and bars grow when the page changes, not on a redraw in place.
function tk6PageEnter(event){
  if(tk6Reduced()) return;
  // A change of view inside one page is not a new page: only the changed part moves in (v6SwitchIn).
  if(event?.oldURL && window.v6PageKey && v6PageKey(event.oldURL) && v6PageKey(event.oldURL) === v6PageKey(event.newURL)) return;
  document.body.dataset.enter = '1';
  clearTimeout(tk6PageEnter.timer);
  tk6PageEnter.timer = setTimeout(() => {delete document.body.dataset.enter;}, 700);
}
window.addEventListener('hashchange', tk6PageEnter);
window.addEventListener('hashchange', () => {if(navPage() !== 'tasks') tk6.keptOrder = null;});
tk6PageEnter();

/* ---------- 6. Task window (project.js taskHeader, subtaskSection; app.js showTask; custom.js taskDialogArrange) ----------
   One window for a project task and for a personal task. Left: the next action, the description, the design steps of
   a WBS task, subtasks. Right: the four stages of the task, then the facts. V2's own functions behind each control:
   acknowledge (tasks/:id/receive), status (PATCH tasks/:id), subtasks and cross-team requests (POST tasks, V2's
   dispatch form for several people), the dispatch chain, links to the project and the people. */
const TK6_WBS_NOTE = '具体分工见 WBS 分配矩阵。';
// V2 names every WBS design task "<discipline> · WBS 设计" (description TK6_WBS_NOTE); the name alone decides, so a
// task whose description was edited later is still recognised.
function tk6IsWbs(t){return Boolean(t) && t.parent_id == null && / · WBS 设计$/.test(String(t.title || ''));}
/* The name shown for a task. V2 names every WBS design task "<discipline> · WBS 设计", so a designer's tasks in
   several projects read the same; they are named by their WBS flows instead ("WBS E-101 Main switchgear, 3 more").
   Other parts of the page can use window.tk6TaskTitle(t). */
function tk6Title(t){
  if(t != null && typeof t !== 'object') t = fromId(state?.tasks || [], String(t));
  if(!t || !tk6IsWbs(t) || typeof v6ModelPerson !== 'function') return t?.title || '';
  let m = null;
  try{m = v6ModelPerson(t.project_id, t.assignee_id);}catch{/* no plan yet */}
  const flows = new Map();
  for(const ph of m?.phases || []) for(const s of ph.steps) for(const x of s.people || []) for(const f of x.flows || []) flows.set(f.id, f);
  const list = [...flows.values()].sort((a, b) => String(a.code).localeCompare(String(b.code), 'zh-CN', {numeric:true}));
  // No flow of this person yet (a cross-team request before it is approved, say): the discipline's WBS rows of the
  // project name it; with none, the discipline and that its WBS is still to allocate. Never "电气设计 · WBS 设计".
  if(!list.length){
    const trade = String(t.title).replace(/ · WBS 设计$/, '');
    const rows = (project(t.project_id)?.wbs?.rows || []).filter(r => r.trade === trade);
    const codes = [...new Set(rows.flatMap(r => v6Codes(r.code)))].sort((a, b) => a.localeCompare(b, 'zh-CN', {numeric:true}));
    if(!codes.length) return `${trade}（WBS 待分配）`;
    const head = [codes[0], rows.find(r => v6Codes(r.code).includes(codes[0]))?.product].filter(Boolean).join(' ');
    return codes.length === 1 ? `WBS ${head}` : `WBS ${head}，另 ${codes.length - 1} 项`;
  }
  // Merged codes ("2.2.2^3") are counted one by one, in the product's one wording (v60-model.js v6Codes).
  const codes = list.flatMap(f => v6Codes(f.code));
  const first = [codes[0] || '', list[0].name].filter(Boolean).join(' ');
  return codes.length <= 1 ? `WBS ${first}` : `WBS ${first}，另 ${codes.length - 1} 项`;
}
window.tk6TaskTitle = tk6Title;
/* While the task side panel is open the Tasks page gives back its width (v60-tasks.css: body.tk6-peeking), so cards
   behind it keep their dates and faces in view. Follows the panel's open state, its closing and its dragged width. */
{
  // Only when at least 480 px of page stay beside the panel (1280 px and wider with the sidebar open); on a narrower
  // window the board would be too thin to read, so the panel lies over it as before.
  const sync = () => {
    const width = Math.round(dialog.getBoundingClientRect().width), left = Math.round(document.querySelector('.main')?.getBoundingClientRect().left || 0);
    // Round six: three columns of at least 200 px (cards keep their names on two lines) or the panel lies over the
    // board as in version 59: about 1480 px and wider with the sidebar open.
    const on = dialog.open && dialog.classList.contains('tk6-peek') && !dialog.classList.contains('is-closing') && innerWidth - left - width >= 700;
    if(on) document.documentElement.style.setProperty('--tk6-peek-w', `${width}px`);
    document.body.classList.toggle('tk6-peeking', on);
  };
  new MutationObserver(sync).observe(dialog, {attributes:true, attributeFilter:['open', 'class', 'style']});
  window.addEventListener('resize', sync);
}
function tk6Order(){
  if(navPage() !== 'tasks' || filters.tasks.scope === 'dispatch') return [];
  return tk6Rows().map(r => `${r.personal ? 'personal' : 'task'}:${r.t.id}`);
}
function tk6Dress(t, kind){
  const view = `${kind}:${t.id}`;
  dialog.dataset.view = view;
  dialog.classList.add('wide', 'tk-dialog', 'dk-dialog', 'tk6-dialog');
  // A personal task is a small thing: it opens as version 59 opened it, a compact pop-up in the middle, never as a
  // full-height side panel that stays half empty (the owner, 11 December 2026: "cụt lủn"; bring back version 59's pop-ups).
  const mini = kind === 'personal';
  const side = !mini && tk6PeekOn();
  dialog.classList.toggle('tq-mini', mini); dialog.classList.toggle('wide', !mini);
  dialog.classList.toggle('dk-peek', side); dialog.classList.toggle('tk6-peek', side);
  dialog.classList.toggle('tk-wait', Boolean(dialog.querySelector('.tk-head [data-step="receive"]')));
  const title = dialog.querySelector('#dialog-title'), close = dialog.querySelector('.dialog-head>[data-action="close"]');
  if(!title || !close) return;
  title.insertAdjacentHTML('beforebegin', kind === 'task' ? tk6KeyHtml(t) : `<span class="jc-key"><span>${tk6T('临时任务')}</span></span>`);
  const link = `<button type="button" class="button icon tk-link" data-action="view-tk6-link" data-id="${view}" aria-label="复制链接" title="复制链接">${icon('link')}</button>`;
  const ids = tk6Order(), i = ids.indexOf(view);
  const step = (ref, label, dir) => {const [k, id] = ref ? ref.split(':') : ['task', '']; return `<button type="button" class="button icon tk-nav ${dir}" data-action="${k}" data-id="${id}" aria-label="${label}" title="${label}"${ref ? '' : ' disabled'}>${icon('chevron')}</button>`;};
  const nav = i >= 0 && ids.length > 1 ? `<span class="tk-navs"><span class="tk-pos">${i + 1} / ${ids.length}</span>${step(ids[i - 1], '上一个任务（K）', 'up')}${step(ids[i + 1], '下一个任务（J）', 'down')}</span>` : '';
  const peek = innerWidth >= 760 && !mini ? `<button type="button" class="button icon dk-peek-tog" data-action="view-tk6-peek" data-id="${side ? 'full' : 'side'}" aria-label="${side ? '换成大窗口' : '靠到右边'}" title="${side ? '换成大窗口' : '靠到右边'}">${icon(side ? 'expand' : 'sidebar')}</button>` : '';
  close.insertAdjacentHTML('beforebegin', `${link}${nav}${peek}`);
  tk6PeekFit();
  if(side) dialog.insertAdjacentHTML('beforeend', `<div class="tk6-grip" role="separator" aria-orientation="vertical" tabindex="0" aria-label="调整宽度" title="拖动调整宽度，双击恢复"></div>`);
  tk6Stack.drawn = state;
}
/* The side panel opens under the top bar (as the other side panels) and keeps the width the person dragged it to
   (account preference tk6PeekW); a double click on its edge, or the window getting narrow, gives the default back. */
function tk6PeekMax(){return Math.max(420, Math.min(960, innerWidth - 280));}
function tk6PeekFit(width){
  const top = Math.round(document.querySelector('.lk-top')?.getBoundingClientRect().bottom || 0);
  dialog.style.setProperty('--tk6-top', `${Math.max(0, top)}px`);
  const w = width ?? (Number(uiPref('tk6PeekW')) || 0);
  if(w) dialog.style.setProperty('--tk6-pw', `${Math.round(Math.max(400, Math.min(tk6PeekMax(), w)))}px`); else dialog.style.removeProperty('--tk6-pw');
}
document.addEventListener('pointerdown', event => {
  const grip = event.target.closest?.('dialog.tk6-peek>.tk6-grip');
  if(!grip || event.button !== 0) return;
  event.preventDefault();
  grip.setPointerCapture(event.pointerId);
  dialog.classList.add('is-sizing');
  let w = dialog.getBoundingClientRect().width;
  const move = e => {w = innerWidth - e.clientX; tk6PeekFit(w);};
  const up = () => {
    grip.removeEventListener('pointermove', move); grip.removeEventListener('pointerup', up); grip.removeEventListener('pointercancel', up);
    dialog.classList.remove('is-sizing');
    uiPrefSet('tk6PeekW', Math.round(Math.max(400, Math.min(tk6PeekMax(), w))));
  };
  grip.addEventListener('pointermove', move); grip.addEventListener('pointerup', up); grip.addEventListener('pointercancel', up);
});
document.addEventListener('dblclick', event => {if(event.target.closest?.('dialog.tk6-peek>.tk6-grip')){uiPrefSet('tk6PeekW', null); tk6PeekFit(0);}});
document.addEventListener('keydown', event => {
  const grip = event.target.closest?.('dialog.tk6-peek>.tk6-grip');
  if(!grip || !['ArrowLeft', 'ArrowRight'].includes(event.key)) return;
  event.preventDefault();
  const w = dialog.getBoundingClientRect().width + (event.key === 'ArrowLeft' ? 24 : -24);
  tk6PeekFit(w); uiPrefSet('tk6PeekW', Math.round(Math.max(400, Math.min(tk6PeekMax(), w))));
});
// The status button lists the steps open to me now, each with the status it leads to.
function tk6StatusButton(t, personal){
  const moves = tk6Moves(t, personal), ref = personal ? `p${t.id}` : t.id;
  let text = taskStatus[t.status]?.[0] || '', tone = {pending:'gray', progress:'blue', done:'green'}[t.status] || 'gray';
  if(!personal && !t.received_at && t.status !== 'done') text = '待签收';
  if(!moves.length) return `<span class="st-btn ${tone} is-fixed" title="${esc(`只有负责人 ${memberName(t.assignee_id)} 或管理员可以更改`)}"><span>${text}</span></span>`;
  return `<details class="menu st-menu"><summary class="st-btn ${tone}" title="更改状态"><span>${text}</span>${icon('down')}</summary><div class="menu-list" role="menu">${moves.map(([key, label, to, off]) => `<button type="button" class="menu-item" role="menuitem" data-action="view-tk6-step" data-id="${ref}" data-step="${key}"${off ? ' disabled title="还有子任务没完成"' : ''}><span>${label}</span>${to ? `<span class="st-to">${icon('arrow')}${tk6StatusTag(to)}</span>` : ''}</button>`).join('')}</div></details>`;
}
function tk6TaskHead(t, kids){
  const open = kids.filter(k => k.status !== 'done').length, done = t.status === 'done';
  const step = tk6NextStep(t), blocked = step?.[0] === 'finish' && open;
  const primary = step ? `<button type="button" class="button primary" data-action="view-tk6-step" data-id="${t.id}" data-step="${step[0]}"${blocked ? ' disabled' : ''}>${icon(step[0] === 'finish' ? 'check' : step[0] === 'start' ? 'arrow' : 'edit')}${step[2]}</button>` : '';
  const hint = blocked ? `<span class="tk-hint">还有 ${open} 个子任务未完成</span>` : step?.[0] === 'finish' && kids.length ? '<span class="tk-hint ok">子任务已全部完成</span>' : '';
  // When I cannot act, say who does what next.
  const verb = done ? '' : !t.received_at ? '签收' : t.status === 'pending' ? '开始' : '完成';
  const actor = !step && verb ? `<span class="tk-next"><span>下一步</span>${tk6Who(t.assignee_id)}<b>${verb}</b></span>` : '';
  // A WBS design task is the designer's share of the plan: the step window is where that work is done.
  const model = tk6IsWbs(t) && typeof v6ModelPerson === 'function' ? v6ModelPerson(t.project_id, t.assignee_id) : null;
  const cur = model?.current?.step;
  const stepBtn = cur && typeof window.pp6OpenStep === 'function' ? `<button type="button" class="button${primary ? '' : ' primary'}" data-action="view-tk6-open-step" data-id="${t.project_id}:${t.assignee_id}:${esc(cur.key)}" title="${esc(cur.label)}">${icon('gantt')}<span>打开步骤</span></button>` : '';
  const up = t.parent_id != null ? fromId(state.tasks, String(t.parent_id)) : null;
  const crumb = true ? '' : up ? `<button type="button" class="tk-parent" data-action="task" data-id="${up.id}">${icon('back')}<span>父任务</span><b>${esc(up.title)}</b></button>` : '<p class="tk-parent"><span>父任务不可见</span></p>';
  return `<div class="tk-head" data-id="${t.id}">${crumb}<div class="detail-actions">${tk6StatusButton(t, false)}${primary}${stepBtn}${actor}${hint}</div></div>`;
}
// The four stages of V2's task (已派发, 已签收, 进行中, 已完成), with the person and the date under each.
function tk6Track(t, kids){
  const done = t.status === 'done', open = kids.filter(k => k.status !== 'done').length;
  // Under "进行中": subtasks done, the design steps done of a WBS task, or the progress figure; nothing rather than a dash.
  const model = !kids.length && tk6IsWbs(t) && typeof v6ModelPerson === 'function' ? v6ModelPerson(t.project_id, t.assignee_id) : null;
  const plan = model?.phases?.flatMap(ph => ph.steps) || [];
  // A countable fact only (steps done of a WBS task); no self-rated percentage. The due date is in the head.
  const fact = kids.length ? `<span>子任务 ${kids.length - open}/${kids.length}</span>` : plan.length ? `<span>步骤 ${plan.filter(s => s.state === 'done' || s.state === 'waived').length}/${plan.length}</span>` : '';
  // Short dates (12-05; the year only when it is not this year), as everywhere in the window. A stage not reached
  // yet is named as a stage ("签收确认"), not as a negative state; the head says what is waiting.
  const day = value => `<span>${esc(tk6ShortDay(value))}</span>`;
  const steps = [
    ['已派发', true, `${day(t.created_at)}${tk6PersonName(t.created_by)}`],
    [t.received_at ? '已签收' : '签收确认', Boolean(t.received_at), t.received_at ? `${day(t.received_at)}${tk6PersonName(t.assignee_id)}` : ''],
    ['进行中', done, t.status !== 'pending' ? fact : ''],
    ['已完成', done, done ? day(t.updated_at) : '']
  ];
  const current = i => !done && (i === 1 && !t.received_at || i === 2 && t.status === 'progress' && Boolean(t.received_at));
  return `<ol class="tk-steps is-side" aria-label="任务进度">${steps.map(([label, ok, sub], i) => `<li class="${ok ? 'is-done' : current(i) ? 'is-now' : ''}"><i aria-hidden="true">${ok ? icon('check') : ''}</i><b>${label}</b><small>${sub}</small></li>`).join('')}</ol>`;
}
function tk6Fields(rows){return `<dl class="fr">${rows.filter(Boolean).map(([key, value, attrs = '']) => `<div${attrs}><dt><span>${key}</span></dt><dd>${value}</dd></div>`).join('')}</dl>`;}
function tk6Link(kind, id){
  if(kind === 'project') return project(id) ? actionText(projectName(id), 'project', id) : esc(projectName(id));
  return tk6CanOpen(id) ? actionText(memberName(id), 'member', id) : esc(memberName(id));
}
/* The design steps of a WBS task: the designer's nine steps in two phases, each with its state and due date; a row
   opens the step window. V2 has no other link between a task and drawings or files. */
function tk6StepsSection(t){
  if(!tk6IsWbs(t) || typeof v6ModelPerson !== 'function') return '';
  const m = v6ModelPerson(t.project_id, t.assignee_id);
  if(!m?.phases?.length) return '';
  const can = typeof window.pp6OpenStep === 'function';
  // One date format in the column: month and day when every date is this year, the full date otherwise.
  const all = m.phases.flatMap(ph => ph.steps.map(s => String(s.due || '').slice(0, 10))).filter(Boolean), year = todayDate().slice(0, 4);
  const short = all.every(d => d.slice(0, 4) === year);
  const row = s => {
    const day = String(s.due || '').slice(0, 10), open = !['done', 'waived'].includes(s.state);
    const left = day ? tk6DaysLeft(day) : null;
    const due = day ? `<span class="v6-chip tk6-due${open && left < 0 ? ' is-late' : open && left <= 7 ? ' is-soon' : ''}" title="截止 ${esc(day)}">${icon('calendar')}<span>${esc(short ? day.slice(5) : day)}</span></span>` : '<span class="tk6-none">未排期</span>';
    const name = can ? `<button type="button" class="sub-title" data-action="view-tk6-open-step" data-id="${t.project_id}:${t.assignee_id}:${esc(s.key)}">${esc(s.label)}</button>` : `<span class="sub-title">${esc(s.label)}</span>`;
    return `<li class="tk6-step${s.state === 'done' ? ' is-done' : ''}">${v6Glyph(s.state)}<span class="sub-name">${name}</span><span class="sub-due">${due}</span><span class="tk6-step-st" data-k="${esc(s.state)}">${v6StateName(s.state)}</span></li>`;
  };
  const doneN = m.phases.reduce((n, ph) => n + ph.steps.filter(s => s.state === 'done' || s.state === 'waived').length, 0), total = m.phases.reduce((n, ph) => n + ph.steps.length, 0);
  const meter = `<span class="sub-meter"><b>${doneN}/${total}</b><span class="dv-bar" aria-hidden="true">${doneN ? `<i class="f-stamped" style="flex:${doneN}"></i>` : ''}${total > doneN ? `<i class="f-rest" style="flex:${total - doneN}"></i>` : ''}</span></span>`;
  return `<section class="detail-section sub-section tk6-steps"><h3><span>设计步骤</span>${meter}</h3><div class="sub-list">${m.phases.map(ph => `<h4 class="tk6-phase">${esc(ph.title)}</h4><ul>${ph.steps.map(row).join('')}</ul>`).join('')}</div><p class="sub-note">${icon('help')}<span>分工见项目的 WBS 分配矩阵。点一个步骤，上传文件、提交审签。</span></p></section>`;
}
/* Subtasks (subtaskSection): one row each with the tick, name, assignee, due date and the status or next step. The
   last row adds one: name, assignee, due date, Enter. "更多选项" opens V2's dispatch form (several people, a
   description each, cross-team copy). Cross-team requests waiting for approval are listed with whom they wait for. */
function tk6SubQuickAdd(t){
  const routes = state.dispatch_routes || {};
  const people = state.members.filter(m => m.active !== 0 && routes[m.id] && !routes[m.id].blocked && !(routes[m.id].cross && !routes[m.id].cc_id));
  if(!people.length) return '';
  const limit = tk6Due(t) ? String(tk6Due(t)).slice(0, 10) : '';
  const same = tk6.subDraft.id === String(t.id);
  const due = same && tk6.subDraft.due && (!limit || tk6.subDraft.due <= limit) ? tk6.subDraft.due : limit;
  const picked = same ? tk6.subDraft.assignee : '';
  const group = (label, list) => list.length ? `<optgroup label="${label}">${list.map(m => `<option value="${m.id}"${String(m.id) === picked ? ' selected' : ''}>${esc(m.name)} · ${esc(m.team || roles[m.role][0])}</option>`).join('')}</optgroup>` : '';
  return `<form class="sub-new" data-tk6-sub="${t.id}" data-project="${t.project_id}" novalidate><span class="sub-plus" aria-hidden="true">${icon('plus')}</span><input type="text" name="title" maxlength="160" autocomplete="off" placeholder="子任务名称" aria-label="子任务名称"><select name="assignee" aria-label="负责人"><option value="">负责人</option>${group('直接派发', people.filter(m => !routes[m.id].cross))}${group('跨组，需要对方上级审批', people.filter(m => routes[m.id].cross))}</select><input type="date" name="due" value="${esc(due)}"${limit ? ` max="${esc(limit)}"` : ''} aria-label="截止日期" title="${limit ? `不能晚于父任务的截止日期 ${esc(limit)}` : '截止日期'}"><button type="submit" class="button primary compact">添加</button>${canRootTask() ? `<button type="button" class="button icon compact sub-more" data-action="new-task" data-id="${t.id}" data-project="${t.project_id}" aria-label="更多选项" title="更多选项：写说明、一次派给几个人">${icon('more')}</button>` : '<span></span>'}<p class="sub-error" role="alert" hidden></p></form>`;
}
function tk6SubSection(t, kids){
  const can = Boolean(t.can_delegate) && t.status !== 'done' && project(t.project_id)?.status !== 'closed';
  const waitingRows = (state.dispatch_requests || []).filter(r => r.parent_id === t.id && r.status === 'pending');
  if(!kids.length && !waitingRows.length && (t.status === 'done' || !can)) return '';
  const done = kids.filter(k => k.status === 'done').length;
  const row = k => {
    const finished = k.status === 'done';
    const state_ = tk6StepButton(k, ['receive']) || (!finished && !k.received_at ? '<span class="wait">未签收</span>' : tk6StatusCell(k));
    return `<li class="sub-row${finished ? ' is-done' : ''}" data-sub="${k.id}"><button type="button" class="ck-box" data-action="view-tk6-check" data-id="${k.id}" data-done="${finished ? 1 : 0}" aria-pressed="${finished}" aria-label="${finished ? '标为未完成' : '标为已完成'}" title="${k.can_update ? (finished ? '标为未完成' : '标为已完成') : '仅负责人可以更新'}"${k.can_update ? '' : ' disabled'}>${icon('check')}</button><span class="sub-name"><button type="button" class="sub-title" data-action="task" data-id="${k.id}">${esc(k.title)}</button></span><span class="sub-who">${tk6Who(k.assignee_id)}</span><span class="sub-due">${finished ? '' : tk6DueLabel(k)}</span><span class="sub-state">${state_}</span><span class="sub-acts"><button type="button" class="cell-edit sub-go" data-action="task" data-id="${k.id}" aria-label="打开子任务" title="打开子任务">${icon('expand')}</button></span></li>`;
  };
  const waiting = waitingRows.map(r => `<li class="sub-row is-pending"><span class="sub-clock" aria-hidden="true">${icon('clock')}</span><span class="sub-name"><button type="button" class="sub-title" data-action="dispatch" data-id="${r.id}">${esc(r.title)}</button></span><span class="sub-who">${tk6Who(r.assignee_id)}</span><span class="sub-due">${r.due_at ? tk6DueLabel({due_at:r.due_at, status:'progress'}) : ''}</span><span class="sub-state"><span class="wait" title="跨组派发：对方直属上级同意后，任务才会派给负责人">待 ${esc(memberName(r.approver_id))} 审批</span></span><span class="sub-acts"><button type="button" class="cell-edit sub-go" data-action="dispatch" data-id="${r.id}" aria-label="查看申请" title="查看申请">${icon('expand')}</button></span></li>`).join('');
  const meter = kids.length ? `<span class="sub-meter"><b>${done}/${kids.length}</b><span class="dv-bar" aria-hidden="true">${done ? `<i class="f-stamped" style="flex:${done}"></i>` : ''}${kids.length > done ? `<i class="f-rest" style="flex:${kids.length - done}"></i>` : ''}</span></span>` : '';
  const add = can ? tk6SubQuickAdd(t) : '';
  const open = can && add ? `<button type="button" class="button compact sub-open" data-action="view-tk6-sub-add" data-id="${t.id}">${icon('plus')}添加子任务</button>` : '';
  const none = kids.length || waiting ? '' : '<p class="sub-none">还没有子任务。可以把这件事拆成几块，各有负责人和截止日期。</p>';
  // Who may split this task: V2 lets only the assignee do it, and only when the assignee is a team lead or an administrator.
  const holder = member(t.assignee_id), splits = holder && ['lead', 'admin', 'owner'].includes(holder.role);
  const note = can || t.status === 'done' ? '' : `<p class="sub-note">${icon('help')}<span>${splits ? `子任务由负责人 ${esc(holder.name)} 添加。` : '成员负责的任务不再拆分子任务。'}</span></p>`;
  return `<section class="detail-section sub-section"><h3><span>子任务</span>${meter}${open}</h3><div class="sub-list">${kids.length || waiting ? `<ul>${kids.map(row).join('')}${waiting}</ul>` : none}${add}</div>${note}</section>`;
}
function tk6ShowTask(t){
  if(!t) return;
  const kids = tk6Kids(t).sort((a, b) => String(tk6Due(a) || '9999').localeCompare(String(tk6Due(b) || '9999')));
  const wbs = tk6IsWbs(t);
  const desc = t.description && !wbs ? `<p class="description">${esc(t.description)}</p>` : '';
  const due = tk6Due(t), late = tk6Late(t);
  const dueHtml = `<span class="${late ? 'late' : ''}">${due ? time(due) : '未排期'}${late ? ' · 已逾期' : ''}</span>`;
  const model = wbs && typeof v6ModelPerson === 'function' ? v6ModelPerson(t.project_id, t.assignee_id) : null;
  const cur = model?.current?.step;
  const facts = tk6Fields([
    ['所属项目', tk6Link('project', t.project_id)],
    cur ? ['当前步骤', `<button type="button" class="text-button" data-action="view-tk6-open-step" data-id="${t.project_id}:${t.assignee_id}:${esc(cur.key)}">${esc(cur.label)}</button>`] : null,
    ['负责人', tk6Link('member', t.assignee_id)],
    ['派发人', tk6Link('member', t.created_by)],
    [wbs ? '计划完成' : '截止日期', t.wbs_due_at == null ? dueHtml : `<span data-wbs-task-deadline="${t.id}">${dueHtml}</span>`],
    ['更新时间', time(t.updated_at, true)]
  ]);
  const chain = '';
  const main = `${tk6TaskHead(t, kids)}${desc}${tk6StepsSection(t)}`;
  const side = `${tk6Track(t, kids)}${facts}${chain}`;
  openDialog(t.title, `<div class="dl"><div class="dl-main">${main}</div><aside class="dl-side" aria-label="详情">${side}</aside></div>`, {wide:true});
  tk6Dress(t, 'task');
}
/* A personal task: only its owner sees it. Status and the next action at the top, the progress figure V2 keeps for
   it as a slider, the facts on the right; "编辑" opens V2's own form for the name, description and due date. */
function tk6ShowPersonal(t){
  if(!t) return;
  const done = t.status === 'done', pct = done ? 100 : Number(t.progress) || 0;
  const next = t.status === 'pending' ? ['start', '开始任务', 'arrow'] : t.status === 'progress' ? ['finish', '完成任务', 'check'] : null;
  const primary = next ? `<button type="button" class="button primary" data-action="view-tk6-step" data-id="p${t.id}" data-step="${next[0]}">${icon(next[2])}${next[1]}</button>` : '';
  const edit = `<button type="button" class="button" data-action="view-tk6-edit-personal" data-id="${t.id}">${icon('edit')}<span>编辑</span></button>`;
  const head = `<div class="tk-head" data-id="p${t.id}"><div class="detail-actions">${tk6StatusButton(t, true)}${primary}${edit}</div></div>`;
  const desc = t.description ? `<p class="description">${esc(t.description)}</p>` : '';
  const prog = done ? '' : `<section class="detail-section tk6-prog"><h3><span>进度</span><span class="sub-meter"><b data-tk6-pct>${pct}%</b>${tk6PctBar(pct)}</span></h3><input type="range" min="0" max="100" step="5" value="${pct}" data-tk6-progress="${t.id}" aria-label="任务进度" aria-valuetext="${pct}%"><p class="sub-note">${icon('help')}<span>拖到 100% 即完成。从待开始拖动，任务会变成进行中。</span></p></section>`;
  const steps = [
    ['待开始', true, `<span>${t.status === 'pending' ? '还没有开始' : ''}</span>`],
    ['进行中', t.status !== 'pending', t.status === 'progress' ? `<span>进度 ${pct}%</span>` : ''],
    ['已完成', done, done ? `<span>${time(t.updated_at)}</span>` : t.due_at ? `<span class="${isLate(t) ? 'late' : ''}">截止 ${esc(String(t.due_at).slice(5, 10))}</span>` : '']
  ];
  const track = `<ol class="tk-steps is-side" aria-label="任务进度">${steps.map(([label, ok, sub], i) => `<li class="${ok && !(i === 1 && !done && t.status === 'progress') ? 'is-done' : i === 1 && t.status === 'progress' ? 'is-now' : ''}"><i aria-hidden="true">${ok && !(i === 1 && t.status === 'progress') ? icon('check') : ''}</i><b>${label}</b><small>${sub}</small></li>`).join('')}</ol>`;
  const dueCell = `<span class="ie-host tk6-due"><span class="${isLate(t) ? 'late' : ''}">${t.due_at ? time(t.due_at) : '未排期'}${isLate(t) ? ' · 已逾期' : ''}</span><button type="button" class="cell-edit" data-action="view-tk6-cell-edit" data-field="due" data-id="${t.id}" aria-label="改截止日期" title="改截止日期">${icon('edit')}</button></span>`;
  const facts = tk6Fields([['类型', '<span>临时任务，只有你看得到</span>'], ['负责人', tk6Link('member', state.user.id)], ['截止日期', dueCell], ['更新时间', time(t.updated_at, true)]]);
  openDialog(t.title, `<div class="dl"><div class="dl-main">${head}${desc}${prog}</div><aside class="dl-side" aria-label="详情">${track}${facts}</aside></div>`, {wide:true});
  tk6Dress(t, 'personal');
}
{
  showTask = function(t){return tk6ShowTask(t);};
  // V2 opens a personal task in its edit form from Home, links and the desktop shell: it opens the window instead.
  const formBefore = personalForm;
  personalForm = function(t){
    if(t && !tk6.editing) return tk6ShowPersonal(t);
    tk6.editing = false;
    const out = formBefore(t);
    // No progress slider anywhere: a personal task moves by its status. V2's field stays in the form, hidden, so the
    // value it sends is the one the task already has (100 when Done, as V2 sets it).
    const slider = dialog.querySelector('.personal-progress');
    if(slider) slider.hidden = true;
    return out;
  };
}
// Redraw an open task window when new data arrives in the background (not while someone is typing in it).
{
  const renderBefore = render;
  render = function(){
    renderBefore();
    const view = dialog.open ? dialog.dataset.view || '' : '';
    if(!/^(task|personal):/.test(view) || tk6Stack.drawn === state || dialog.classList.contains('is-closing')) return;
    if(dialog.contains(document.activeElement) && document.activeElement.matches('input,select,textarea')) return;
    const top = dialog.querySelector('.dialog-body')?.scrollTop || 0;
    try{tk6Reopen(view);}catch{tk6CloseNow(); return;}
    const body = dialog.querySelector('.dialog-body');
    if(body) body.scrollTop = top;
  };
}
// Quick subtask: name, assignee, due date, Enter. The parent window stays, the new row flashes.
async function tk6SubSubmit(form){
  const parentId = form.dataset.tk6Sub, error = form.querySelector('.sub-error');
  const title = form.elements.title.value.trim(), assignee = form.elements.assignee.value, due = form.elements.due.value, max = form.elements.due.max;
  const missing = !title ? ['title', '请填写子任务名称。'] : !assignee ? ['assignee', '请选择负责人。'] : !due ? ['due', '请选择截止日期。'] : max && due > max ? ['due', `截止日期不能晚于父任务的 ${max}。`] : null;
  for(const el of form.querySelectorAll('.is-bad')) el.classList.remove('is-bad');
  if(missing){
    error.textContent = tk6T(missing[1]); error.hidden = false;
    form.elements[missing[0]].classList.add('is-bad'); form.elements[missing[0]].focus();
    return;
  }
  error.hidden = true;
  Object.assign(tk6.subDraft, {id:String(parentId), assignee, due});
  const submit = form.querySelector('[type=submit]');
  submit.disabled = true;
  try{
    const out = await api('tasks', {method:'POST', body:{project_id:Number(form.dataset.project), parent_id:Number(parentId), title, description:'', due_at:due, status:'progress', assignee_ids:[Number(assignee)]}});
    await tk6Reload();
    const ids = out.ids || [], waiting = (out.request_ids || []).length;
    for(const id of ids) dialog.querySelector(`[data-sub="${id}"]`)?.classList.add('is-new');
    showToast(ids.length ? `已派发 ${ids.length} 个子任务。` : waiting ? '跨组派发已提交，等对方上级审批。' : '已提交。');
    dialog.querySelector(`.sub-new[data-tk6-sub="${CSS.escape(String(parentId))}"] input[name=title]`)?.focus();
  }catch(problem){
    if(submit.isConnected) submit.disabled = false;
    error.textContent = problem.message; error.hidden = false;
  }
}
document.addEventListener('submit', event => {
  const form = event.target;
  if(form.matches?.('.sub-new[data-tk6-sub]')){event.preventDefault(); event.stopImmediatePropagation(); tk6SubSubmit(form); return;}
  if(!form.matches?.('[data-tk6-quick]')) return;
  event.preventDefault(); event.stopImmediatePropagation();
  const title = form.elements.title.value.trim();
  if(!title || form.dataset.busy) return form.elements.title.focus();
  form.dataset.busy = '1';
  api('personal-tasks', {method:'POST', body:{title, description:'', due_at:form.elements.due_at.value}}).then(async () => {
    await tk6Reload();
    showToast('临时任务已创建。');
    document.querySelector('[data-tk6-quick] input[name=title]')?.focus();
  }).catch(error => {delete form.dataset.busy; showToast(error.message, true);});
}, true);
// The progress slider of a personal task saves when it is let go.
document.addEventListener('input', event => {
  const range = event.target.closest?.('[data-tk6-progress]');
  if(!range) return;
  const out = range.closest('section')?.querySelector('[data-tk6-pct]'), bar = range.closest('section')?.querySelector('.pg i');
  if(out) out.textContent = `${range.value}%`;
  if(bar) bar.style.width = `${range.value}%`;
  range.setAttribute('aria-valuetext', `${range.value}%`);
});
document.addEventListener('change', async event => {
  const range = event.target.closest?.('[data-tk6-progress]');
  if(range){
    try{
      await api(`personal-tasks/${encodeURIComponent(range.dataset.tk6Progress)}`, {method:'PATCH', body:{progress:Number(range.value)}});
      await tk6Reload();
      showToast(Number(range.value) >= 100 ? '任务已完成' : '进度已更新');
    }catch(error){showToast(error.message, true); tk6Refresh();}
    return;
  }
  const nkind = event.target.closest?.('[data-tk6-notif-type]');
  if(nkind){uiPrefSet('tk6NotifType', nkind.value || null); tk6NotifSync(); tk6NotifPanel()?.querySelector('[data-tk6-notif-type]')?.focus({preventScroll:true}); return;}
  const who = event.target.closest?.('[data-tk6-who]');
  if(who){filters.tasks.who = who.value; tk6.filterOpen = true; render();}
});

/* ---------- 7. Shell: bell, help, sidebar (dash.js notif*, project.js showHelp and side*) ---------- */
/* Notifications. V2 keeps no activity feed, so every item is read from the current data:
   · tasks given to me in the last 30 days (need: not acknowledged); my tasks that someone else completed;
   · my tasks due tomorrow, today or already overdue;
   · cross-team requests waiting for my approval or copied to me, and the answers to my own requests;
   · files waiting for me (todoMap), and my files that were returned or completed review in the last 30 days.
   Read state stays in this browser (as in version 59). */
const tk6Notif = {open:false, tab:'all', items:[], known:null, uid:null};
function tk6NotifKey(){return `desk.notif.${state.user.id}`;}
function tk6NotifStore(){
  let saved = null;
  try{saved = JSON.parse(localStorage.getItem(tk6NotifKey()));}catch{/* nothing saved */}
  if(!saved?.seenAt) saved = {seenAt:new Date(Date.now() - 3 * 864e5).toISOString(), read:[]};
  return saved;
}
function tk6NotifSave(saved){try{localStorage.setItem(tk6NotifKey(), JSON.stringify({seenAt:saved.seenAt, read:saved.read.slice(-300)}));}catch{/* this visit only */}}
function tk6LocalIso(d){return `${tk6DayKey(d)}T${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}:00`;}
const TK6_FILE_ASK = {checking:'标准化', reviewing:'审核', approving:'批准', awaiting_stamp:'受控盖章'};
function tk6NotifItems(){
  if(!state?.user) return [];
  const uid = state.user.id, list = [], cutoff = new Date(Date.now() - 30 * 864e5).toISOString().slice(0, 19);
  for(const t of state.tasks){
    if(t.assignee_id === uid && t.created_by !== uid && t.created_at >= cutoff) list.push({id:`t-new-${t.id}`, at:t.created_at, actor:t.created_by, phrase:'给你派发了任务', title:tk6Title(t), pid:t.project_id, open:['task', t.id], symbol:'task', need:t.status !== 'done' && !t.received_at});
    if(t.created_by === uid && t.assignee_id !== uid && t.status === 'done' && t.updated_at >= cutoff) list.push({id:`t-done-${t.id}`, at:t.updated_at, actor:t.assignee_id, phrase:'完成了你派发的任务', title:tk6Title(t), pid:t.project_id, open:['task', t.id], symbol:'check', tone:'good'});
    const due = tk6Due(t);
    if(t.assignee_id === uid && t.status !== 'done' && due){
      const day = tk6DayOf(String(due).slice(0, 10)), left = tk6DaysLeft(String(due).slice(0, 10));
      const lateAt = tk6LocalIso(tk6AddDays(day, 1)), soonAt = tk6LocalIso(new Date(day.getFullYear(), day.getMonth(), day.getDate() - 1, 9));
      if(left < 0 && lateAt >= cutoff) list.push({id:`due-late-${t.id}-${String(due).slice(0, 10)}`, at:lateAt, system:true, phrase:'任务已逾期', days:-left, title:tk6Title(t), pid:t.project_id, open:['task', t.id], symbol:'alert', tone:'bad', need:true});
      else if(left >= 0 && left <= 1 && soonAt <= tk6LocalIso(new Date())) list.push({id:`due-soon-${t.id}-${String(due).slice(0, 10)}`, at:soonAt, system:true, phrase:left ? '任务明天截止' : '任务今天截止', title:tk6Title(t), pid:t.project_id, open:['task', t.id], symbol:'clock', need:true});
    }
  }
  for(const r of state.dispatch_requests || []){
    if(r.status === 'pending' && r.approver_id === uid) list.push({id:`r-ask-${r.id}`, at:r.created_at, actor:r.requester_id, phrase:'申请跨组派发，等你审批', title:tk6Title({...r, parent_id:null}), pid:r.project_id, open:['dispatch', r.id], symbol:'users', need:true});
    else if(r.status === 'pending' && r.cc_id === uid) list.push({id:`r-cc-${r.id}`, at:r.created_at, actor:r.requester_id, phrase:'申请跨组派发，抄送给你', title:tk6Title({...r, parent_id:null}), pid:r.project_id, open:['dispatch', r.id], symbol:'users'});
    if(r.requester_id === uid && r.decided_at && ['approved', 'rejected'].includes(r.status)) list.push({id:`r-${r.status}-${r.id}`, at:r.decided_at, actor:r.approver_id, phrase:r.status === 'approved' ? '同意了你的跨组派发' : '退回了你的跨组派发', note:r.status === 'rejected' ? r.note : '', title:r.title, pid:r.project_id, open:['dispatch', r.id], symbol:'users', tone:r.status === 'approved' ? 'good' : 'bad', need:Boolean(r.needs_ack)});
  }
  for(const [pid, frames] of Object.entries(state.file_boards || {})) for(const area of frames) for(const f of area.files){
    const at = f.activity_at || f.submitted_at || f.uploaded_at || '';
    const base = {at, title:f.name || f.filename, pid:Number(pid), open:['file', f.id, f.version], symbol:'file'};
    if(f.handler_id === uid && !f.drawing_id && TK6_FILE_ASK[f.stage]) list.push({...base, id:`f-ask-${f.id}-${f.version}-${f.stage}`, actor:f.owner_id, phrase:`送来文件，等你${TK6_FILE_ASK[f.stage]}`, need:true});
    if(f.owner_id !== uid || at < cutoff) continue;
    if(f.stage === 'returned') list.push({...base, id:`f-back-${f.id}-${f.version}`, system:true, phrase:'你的文件被退回', note:f.note, tone:'bad', symbol:'alert', need:true});
    else if(f.stage === 'completed' && f.submitted_at) list.push({...base, id:`f-ok-${f.id}-${f.version}`, system:true, phrase:'你的文件已完成审签', tone:'good', symbol:'check'});
  }
  // Comments on tasks (task_extras.py): an @ mention of me, or a comment on a task I assigned or was given.
  const activity = typeof tf !== 'undefined' && Array.isArray(tf.sum?.activity) ? tf.sum.activity : [];
  for(const a of activity){
    const t = fromId(state.tasks, String(a.key.split(':')[1]));
    if(!t || a.at < cutoff) continue;
    const note = a.excerpt || (a.files ? `${a.files} 个附件` : '');
    list.push({id:`c-${a.comment_id}`, at:a.at, actor:a.author_id, phrase:a.mention ? '在评论中提到了你' : '评论了任务', note, title:tk6Title(t), pid:t.project_id, open:['task', t.id], symbol:a.mention ? 'users' : 'comment', need:a.mention});
  }
  // Task files (v60-taskflow.js): submitted for my approval, mine returned or approved.
  if(typeof tf !== 'undefined' && Array.isArray(tf.fileNotes)) for(const n of tf.fileNotes) if(String(n.at) >= cutoff) list.push(n);
  const store = tk6NotifStore(), read = new Set(store.read);
  // An item that waits for my response stays unread (and on the badge) until I read it, however old it is.
  for(const n of list) n.unread = (n.at > store.seenAt.slice(0, 19) || Boolean(n.need)) && !read.has(n.id) || false;
  return list.sort((a, b) => String(b.at).localeCompare(String(a.at))).slice(0, 60);
}
function tk6NotifBell(){
  const count = tk6NotifItems().filter(n => n.unread).length;
  return `<button type="button" class="button icon lk-bell" data-action="view-tk6-notif" aria-label="通知" title="通知" aria-haspopup="dialog" aria-expanded="${tk6Notif.open}">${icon('bell')}${count ? `<b class="lk-badge" aria-label="未读 ${count}">${count > 99 ? '99+' : count}</b>` : ''}</button>`;
}
// Under the "Yesterday" head a row gives its clock time, so the head's word is not repeated on every row.
function tk6NotifWhen(at){
  const text = String(at || ''), yesterday = tk6DayKey(tk6AddDays(tk6DayOf(todayDate()), -1));
  return text.slice(0, 10) === yesterday && text.length > 15 ? `<time datetime="${esc(text)}" title="${esc(time(text, true).replace(/<[^>]+>/g, ''))}">${esc(text.slice(11, 16))}</time>` : tk6Ago(at);
}
function tk6NotifRow(n, i){
  const m = n.system ? null : member(n.actor);
  const face = n.system ? `<span class="nt-sys ${n.tone || ''}">${icon(n.symbol)}</span>` : `${m ? avatar(m) : '<span class="avatar" aria-hidden="true">?</span>'}<i class="nt-kind ${n.tone || ''}">${icon(n.symbol)}</i>`;
  // Round six: version 59's row: the project as its chip, the time, then the blue "to respond" tag at the end.
  const need = n.need ? '<span class="nt-need">待回应</span>' : '';
  const line = n.system ? `<b>${n.phrase}</b>${n.days ? `<span class="wait stall">逾期 ${n.days} 天</span>` : ''}` : `<b>${esc(memberName(n.actor))}</b><span>${n.phrase}</span>`;
  return `<li class="nt-item${n.unread ? ' is-unread' : ''}"><button type="button" class="nt-main" data-action="view-tk6-notif-open" data-id="${i}"><span class="nt-face">${face}</span><span class="nt-text"><span class="nt-line">${line}</span><span class="nt-title">${esc(n.title)}</span>${n.note ? `<q class="nt-note">${esc(n.note)}</q>` : ''}<span class="nt-meta">${n.pid && project(n.pid) ? tk6ProjectChip(n.pid) : ''}${tk6NotifWhen(n.at)}${need}</span></span></button>${n.unread ? `<button type="button" class="nt-dot" data-action="view-tk6-notif-read" data-id="${i}" aria-label="标为已读" title="标为已读"><i></i></button>` : ''}</li>`;
}
// Message 9: a type filter on the list (tasks, files, comments, cross-team requests), remembered per account.
const TK6_NOTIF_KINDS = [['task', '任务'], ['file', '文件'], ['comment', '评论'], ['request', '跨组申请']];
function tk6NotifKind(n){const id = String(n.id); return /^(f|tf)-/.test(id) ? 'file' : id.startsWith('c-') ? 'comment' : id.startsWith('r-') ? 'request' : 'task';}
function tk6NotifType(){const kind = uiPref('tk6NotifType'); return TK6_NOTIF_KINDS.some(([id]) => id === kind) ? kind : '';}
function tk6NotifHtml(){
  const all = tk6Notif.items = tk6NotifItems(), kind = tk6NotifType();
  const items = kind ? all.filter(n => tk6NotifKind(n) === kind) : all;
  const counts = {all:items.length, unread:items.filter(n => n.unread).length, need:items.filter(n => n.need).length};
  const present = new Set(all.map(tk6NotifKind));
  const typeSel = present.size > 1 || kind ? `<select class="filter nt-type" data-tk6-notif-type aria-label="按类型筛选">${option('', '所有类型', kind)}${TK6_NOTIF_KINDS.filter(([id]) => present.has(id) || id === kind).map(([id, label]) => option(id, label, kind)).join('')}</select>` : '';
  if(tk6Notif.tab !== 'all' && !counts[tk6Notif.tab]) tk6Notif.tab = 'all';
  // The bell lists notifications; Home's "需要我处理" is the whole to-do list. The foot says so and leads there.
  const todo = typeof v60TodoCount === 'function' ? v60TodoCount() : 0;
  const tabs = `<div class="nt-tabs"><div class="nt-tablist" role="tablist" aria-label="筛选">${[['all', '全部'], ['unread', '未读'], ['need', '待回应', '要你回应的通知。全部待办在首页的“需要我处理”。']].map(([id, label, tip]) => `<button type="button" role="tab" data-action="view-tk6-notif-tab" data-id="${id}" aria-selected="${tk6Notif.tab === id}"${tip ? ` title="${tip}"` : ''}${id !== 'all' && !counts[id] ? ' disabled' : ''}><span>${label}</span><b>${counts[id]}</b></button>`).join('')}</div>${typeSel}</div>`;
  const today = todayDate(), yesterday = tk6DayKey(tk6AddDays(tk6DayOf(today), -1));
  const groups = [['今天', []], ['昨天', []], ['更早', []]];
  all.forEach((n, i) => {
    if(kind && tk6NotifKind(n) !== kind) return;
    if(tk6Notif.tab === 'unread' && !n.unread || tk6Notif.tab === 'need' && !n.need) return;
    const day = String(n.at).slice(0, 10);
    groups[day >= today ? 0 : day === yesterday ? 1 : 2][1].push(tk6NotifRow(n, i));
  });
  const body = groups.some(([, rows]) => rows.length) ? groups.filter(([, rows]) => rows.length).map(([label, rows]) => `<section class="nt-group"><h3>${label}</h3><ul>${rows.join('')}</ul></section>`).join('') : (kind ? tk6Quiet('bell', '没有这一类通知', '', '<button type="button" class="button compact" data-action="view-tk6-notif-kind" data-id="">显示全部类型</button>') : tk6Quiet('bell', '没有通知', '派给你的任务、等你审签的文件和快到期的任务会出现在这里。'));
  return `<header class="nt-head"><h2 id="nt-title">通知</h2><button type="button" class="text-button" data-action="view-tk6-notif-all"${counts.unread ? '' : ' disabled'}>全部已读</button><button type="button" class="button icon compact" data-action="view-tk6-notif" aria-label="关闭" title="关闭">${icon('close')}</button></header>${tabs}<div class="nt-body">${body}</div><footer class="nt-foot">${todo ? `<button type="button" class="text-button nt-home" data-action="view-tk6-notif-home" title="首页“需要我处理”列出你的全部待办：任务、待审签的文件和申请。这里只列要你回应的通知。">首页“需要我处理” ${todo} 项</button>` : '<span>保留近 30 天</span>'}<span title="通知保留近 30 天；已读状态只存在这台电脑上">${todo ? '保留近 30 天' : '已读状态只存在这台电脑上'}</span></footer>`;
}
function tk6NotifPanel(){return document.getElementById('nt-panel');}
function tk6NotifSync(){
  const panel = tk6NotifPanel();
  if(!state?.user){panel?.remove(); tk6Notif.open = false; return;}
  if(tk6Notif.uid !== state.user.id){tk6Notif.uid = state.user.id; tk6Notif.known = null; tk6Notif.open = false;}
  if(!tk6Notif.open){panel?.remove(); return;}
  const box = panel || Object.assign(document.createElement('div'), {id:'nt-panel', className:'nt'});
  box.setAttribute('role', 'dialog'); box.setAttribute('aria-labelledby', 'nt-title'); box.tabIndex = -1;
  const top = box.querySelector('.nt-body')?.scrollTop || 0;
  box.innerHTML = tk6NotifHtml();
  if(!panel) document.body.append(box);
  box.querySelector('.nt-body').scrollTop = top;
}
function tk6NotifBadge(){const bell = document.querySelector('.lk-bell'); if(bell) bell.outerHTML = tk6NotifBell();}
function tk6NotifToggle(open=!tk6Notif.open){
  tk6Notif.open = open;
  tk6NotifSync(); tk6NotifBadge();
  if(open) tk6NotifPanel()?.focus({preventScroll:true}); else document.querySelector('.lk-bell')?.focus({preventScroll:true});
}
function tk6NotifMark(ids, all=false){
  const store = tk6NotifStore(), kind = tk6NotifType();
  // With a type chosen, "Mark all read" marks the items of that type only.
  if(all && kind) store.read.push(...tk6Notif.items.filter(n => n.unread && tk6NotifKind(n) === kind).map(n => n.id));
  else if(all) Object.assign(store, {seenAt:new Date().toISOString(), read:tk6Notif.items.filter(n => n.need).map(n => n.id)}); else store.read.push(...ids);
  tk6NotifSave(store);
  tk6NotifSync(); tk6NotifBadge();
}
document.addEventListener('tk6-links', () => {try{tk6Notif.open ? tk6NotifSync() : tk6NotifBadge();}catch{/* the shell is not drawn yet */}});
function tk6NotifOpen(n){
  const [kind, ref, version] = n.open;
  try{
    if(kind === 'task') tk6ShowTask(existing(state.tasks, String(ref)));
    else if(kind === 'dispatch') showDispatch(String(ref));
    else if(kind === 'file') openCardFile(n.pid, ref, version).catch(error => showToast(error.message, true));
  }catch(error){showToast(error.message, true);}
}
document.addEventListener('pointerdown', event => {if(tk6Notif.open && !event.target.closest?.('#nt-panel, .lk-bell')) tk6NotifToggle(false);});
document.addEventListener('keydown', event => {if(event.key === 'Escape' && tk6Notif.open && !dialog.open){event.stopPropagation(); tk6NotifToggle(false);}}, true);

/* Help (showHelp), rewritten for version 60's flow. */
function tk6Help(){
  const flow = steps => `<ol class="hp-flow">${steps.map(([name, who]) => `<li><b>${name}</b><small>${who}</small></li>`).join('')}</ol>`;
  const key = (keys, label) => `<li><span>${label}</span><span class="hp-keys">${keys.map(k => `<kbd>${k}</kbd>`).join('')}</span></li>`;
  const scenes = session.demo ? [[1, '超级管理员：看得到全部项目'], [2, '组长：派发任务、审核文件'], [4, '设计人：做自己的设计步骤']].filter(([id]) => session.demoUsers?.some(m => m.id === id)) : [];
  const scene = ([id, label]) => `<li><span>${label}</span><button type="button" class="button compact" data-action="demo-login" data-id="${id}"${id === state.user.id ? ' disabled' : ''}>${esc(session.demoUsers.find(m => m.id === id).name)}</button></li>`;
  openDialog('使用帮助', `<div class="hp">${scenes.length ? `<section><h3>样例人员</h3><ul class="hp-list hp-scenes">${scenes.map(scene).join('')}</ul></section>` : ''}
    <section><h3>项目怎么推进</h3>${flow([['设计准备', '交底到提资五个步骤'], ['设计生产', '预请购到输出四个步骤']])}<p class="hp-note">每位设计人在每个项目里有这九个步骤。WBS 项目按分配矩阵分工。在步骤里上传文件、提交审签。</p></section>
    <section><h3>文件怎么审签</h3>${flow([['提交', '设计人'], ['标准化', '指定的标准化人'], ['审核', '审核人'], ['批准', '批准人'], ['受控盖章', '盖章人']])}<p class="hp-note">退回的文件回到设计人手里，改好后重新提交。闭环的文件计入步骤进度。</p></section>
    <section><h3>任务怎么流转</h3>${flow([['派发', '组长或管理员'], ['签收', '负责人'], ['进行中', '负责人'], ['已完成', '负责人']])}<p class="hp-note">派给别组的人，先经对方直属上级同意。</p></section>
    <section><h3>谁可以做什么</h3><ul class="hp-list hp-who"><li><span>派发任务</span><b>组长、管理员</b></li><li><span>签收、开始、完成任务</span><b>负责人、管理员</b></li><li><span>审批跨组派发</span><b>负责人的直属上级</b></li><li><span>临时任务</span><b>本人，别人看不到</b></li></ul></section>
    <section><h3>快捷键</h3><ul class="hp-list">${key(['/'], '搜索')}${key(['J', 'K'], '任务窗口里的下一个、上一个')}${key(['Esc'], '关闭窗口')}</ul></section></div>`, {footer:btn('关闭', 'close')});
  dialog.classList.add('tk6-help');
}

/* Sidebar: show, hide and reorder the entries (sidePrefs, sideCustomize, sideApply, sideMove). Stored with the
   account. Home cannot be hidden. The project list under 项目 is V2's own switch (sideProjects). */
const TK6_SIDE_NAMES = {overview:['首页', 'home'], tasks:['任务', 'task'], projects:['项目', 'folder'], members:['成员', 'users'], general:['通用图检索', 'search'], toolbox:['工具箱', 'toolbox']};
function tk6SidePrefs(){const saved = uiPref('tk6Side'); return saved && typeof saved === 'object' ? saved : {};}
function tk6SideAvailable(){return ['overview', 'tasks', 'projects', ...(canViewDirectory() ? ['members'] : []), ...(canSearchGeneral() ? ['general'] : []), 'toolbox'];}
function tk6SideOrder(available=tk6SideAvailable()){
  const all = [...available, '-'], prefs = tk6SidePrefs(), saved = (prefs.order || []).filter(key => all.includes(key));
  const main = ['overview', 'tasks', 'projects'];
  const order = saved.length ? [...saved, ...all.filter(key => !saved.includes(key))] : [...main, '-', ...available.filter(key => !main.includes(key))];
  const hidden = new Set((prefs.hidden || []).filter(key => key !== 'overview' && all.includes(key)));
  return {order, hidden};
}
function tk6SideDom(){
  const side = root.querySelector('.lk-side');
  if(!side) return;
  const links = new Map();
  for(const a of side.querySelectorAll('.lk-nav:not(.lk-projects) > a.lk-link[href^="#"]')) links.set(a.getAttribute('href').slice(1), a);
  const projects = side.querySelector('.lk-projects');
  const {order, hidden} = tk6SideOrder();
  // Each entry is its own block with its key (version 59 desk.js section 29), so the entries, the dividers and the
  // project block can be dragged in the sidebar itself.
  const out = [];
  for(const key of order){
    if(hidden.has(key)) continue;
    if(key === '-'){if(out.length && !out.at(-1).matches('hr')){const hr = Object.assign(document.createElement('hr'), {className:'lk-div'}); hr.dataset.sideKey = '-'; out.push(hr);} continue;}
    if(key === 'projects'){if(projects){projects.dataset.sideKey = 'projects'; out.push(projects);} continue;}
    const a = links.get(key);
    if(!a) continue;
    const nav = document.createElement('nav');
    nav.className = 'lk-nav'; nav.setAttribute('aria-label', (a.querySelector('span:not(.lk-count)') || a).textContent.trim().replace(/\d+$/, '')); nav.dataset.sideKey = key;
    nav.append(a);
    out.push(nav);
  }
  while(out.length && out.at(-1).matches('hr')) out.pop();
  while(out.length && out[0].matches('hr')) out.shift();
  const custom = document.createElement('div');
  custom.innerHTML = `<button type="button" class="lk-link lk-act lk-custom" data-action="view-tk6-side" title="自定义侧栏">${icon('settings')}<span>自定义侧栏</span></button>`;
  side.replaceChildren(...out, custom.firstElementChild);
}
function tk6SideHtml(){
  const {order, hidden} = tk6SideOrder();
  const rows = order.map((key, i) => {
    const on = !hidden.has(key), fixed = key === 'overview', line = key === '-';
    return `<li class="sn-row${on ? '' : ' is-off'}${line ? ' is-line' : ''}" data-key="${key}"><span class="sn-grip" aria-hidden="true" title="拖动调整顺序">${icon('grip')}</span>${line ? '<span class="sn-rule" aria-hidden="true"></span><span class="sn-name">分隔线</span>' : `<span class="sn-ico">${icon(TK6_SIDE_NAMES[key][1])}</span><span class="sn-name">${TK6_SIDE_NAMES[key][0]}</span>`}<span class="sn-move"><button type="button" class="button icon compact" data-action="view-tk6-side-move" data-id="${key}" data-dir="-1" aria-label="上移" title="上移"${i ? '' : ' disabled'}>${icon('down')}</button><button type="button" class="button icon compact" data-action="view-tk6-side-move" data-id="${key}" data-dir="1" aria-label="下移" title="下移"${i < order.length - 1 ? '' : ' disabled'}>${icon('down')}</button></span><label class="sn-switch" title="${fixed ? '首页一直显示' : on ? '在侧栏里显示' : '已隐藏'}"><input type="checkbox" data-tk6-side-show="${key}"${on ? ' checked' : ''}${fixed ? ' disabled' : ''}><span>显示</span></label></li>`;
  }).join('');
  return `<div class="sn"><p class="sn-hint">拖动或用箭头调整顺序，用开关隐藏不常用的入口。设置跟着你的账号走。</p><ul class="sn-list">${rows}</ul><label class="sn-opt"><input type="checkbox" data-tk6-side-projects${uiPref('sideProjects') === false ? '' : ' checked'}><span>在「项目」下面列出进行中的项目</span></label></div>`;
}
function tk6SideCustomize(){
  openDialog('自定义侧栏', tk6SideHtml(), {footer:`<button type="button" class="button" data-action="view-tk6-side-reset">恢复默认</button>${btn('关闭', 'close', {primary:true})}`});
  dialog.classList.add('sn-dialog');
}
function tk6SideApply(change, focus=''){
  const {order, hidden} = tk6SideOrder(), prefs = {...tk6SidePrefs(), order, hidden:[...hidden]};
  change(prefs);
  uiPrefSet('tk6Side', prefs);
  render();
  const box = dialog.open && dialog.querySelector('.sn');
  if(box) box.outerHTML = tk6SideHtml();
  if(focus) dialog.querySelector(focus)?.focus({preventScroll:true});
}
function tk6SideMove(key, to){
  tk6SideApply(prefs => {
    const from = prefs.order.indexOf(key);
    if(from < 0) return;
    prefs.order.splice(from, 1);
    prefs.order.splice(Math.max(0, Math.min(prefs.order.length, to)), 0, key);
  });
}
document.addEventListener('change', event => {
  const key = event.target.dataset?.tk6SideShow;
  if(key) return tk6SideApply(prefs => {prefs.hidden = event.target.checked ? prefs.hidden.filter(k => k !== key) : [...new Set([...prefs.hidden, key])];}, `[data-tk6-side-show="${key}"]`);
  if(event.target.matches?.('[data-tk6-side-projects]')){uiPrefSet('sideProjects', event.target.checked ? null : false); render(); dialog.querySelector('[data-tk6-side-projects]')?.focus({preventScroll:true});}
});
// The rows of the customize dialog are dragged too (the same lift as version 59).
TK6_SORTS.push({item:'.sn-list>.sn-row[data-key]', box:'.sn-list', key:el => el.dataset.key, done:keys => tk6SideApply(prefs => {prefs.order = keys;})});
/* The sidebar itself: press and hold an entry, a divider or the 项目 head and drag it (version 59 desk.js section 29).
   Hidden entries keep their places; the shown ones take the new order. A project row and "全部 N 个项目" do not drag. */
TK6_SORTS.push({item:'.lk-side>[data-side-key]', box:'.lk-side', handle:'.lk-link:not(.lk-proj):not(.lk-all),hr.lk-div', grab:'.lk-link', key:el => el.dataset.sideKey,
  done:keys => tk6SideApply(prefs => {
    const left = keys.slice(), want = new Map();
    for(const key of keys) want.set(key, (want.get(key) || 0) + 1);
    prefs.order = prefs.order.map(key => {
      if(!want.get(key)) return key;
      want.set(key, want.get(key) - 1);
      return left.shift();
    });
  })});
// A link's own drag (dragging out an address) would interrupt this one: not in the sidebar.
document.addEventListener('dragstart', event => {if(event.target.closest?.('.lk-side')) event.preventDefault();});

/* The shell after each render: bell and help beside the language switch, the sidebar in the person's order. */
{
  const renderBefore = render;
  render = function(){
    renderBefore();
    if(!state?.user){tk6NotifSync(); return;}
    const tools = root.querySelector('.lk-tools');
    if(tools && !tools.querySelector('.lk-bell')){
      const anchor = tools.querySelector('[data-action="refresh"]');
      anchor?.insertAdjacentHTML('beforebegin', `${tk6NotifBell()}<button type="button" class="button icon" data-action="view-tk6-help" aria-label="使用帮助" title="使用帮助" aria-haspopup="dialog">${icon('help')}</button>`);
    }
    tk6SideDom();
    tk6Resizable();
    tk6NotifSync();
    // New items since the last look are announced by the badge; the first look only records them.
    const ids = tk6NotifItems().map(n => n.id);
    if(!tk6Notif.known) tk6Notif.known = new Set(ids); else for(const id of ids) tk6Notif.known.add(id);
  };
}

/* ---------- 8. Actions ---------- */
// "Clear filters" (V2's task-clear) also clears the type and shows personal tasks with the others again.
{
  const before = deskTaskAction;
  deskTaskAction = function(button){
    if(button.dataset.action === 'task-clear'){filters.tasks.type = ''; uiPrefSet('tk6Personal', null);}
    const out = before(button);
    if(button.dataset.action === 'task-clear' && tk6.filterOpen) document.querySelector('.tk6-work .tk-filter summary')?.focus({preventScroll:true});
    return out;
  };
}
function tk6ReDisplay(){tk6.displayOpen = true; render(); document.querySelector('.tk-display summary')?.focus({preventScroll:true});}
{
  const before = v60Action;
  v60Action = function(button, action, id){
    if(!action.startsWith('tk6-')) return before(button, action, id);
    const name = action.slice(4), prefs = tk6Prefs();
    switch(name){
      case 'view':
        if(!Object.hasOwn(deskTaskViews, id)) return true;
        sessionTaskViews.set(state.user.id, id);
        try{localStorage.setItem(`desk.task-view.${state.user.id}`, id);}catch{/* this visit only */}
        tk6.displayOpen = false; tk6.filterOpen = false;
        render();
        document.querySelector(`[data-action="view-tk6-view"][data-id="${id}"]`)?.focus({preventScroll:true});
        return true;
      case 'who': filters.tasks.who = filters.tasks.who === id ? '' : id; tk6.filterOpen = true; render(); return true;
      // A field chip in the Display menu (version 59's dp-chip), saved in the shared display menu's preference.
      case 'dmchip': {
        const value = !v6Display(TK6_DM)[id];
        v6DisplaySet(TK6_DM, id, value);
        button.setAttribute('aria-pressed', String(value));
        v6DmChanged(TK6_DM, id, value, `[data-id="${CSS.escape(id)}"]`);
        return true;
      }
      case 'personal': uiPrefSet('tk6Personal', id === 'with' ? null : id); tk6.filterOpen = true; render(); document.querySelector(`[data-action="view-tk6-personal"][data-id="${id}"]`)?.focus({preventScroll:true}); return true;
      case 'check': {const {row} = tk6Ref(id); if(row){button.disabled = true; tk6Move(id, row.status === 'done' ? 'progress' : 'done');} return true;}
      case 'step': tk6CloseFloat(); button.closest('details')?.removeAttribute('open'); tk6Step(id, button.dataset.step, button); return true;
      case 'subs': tk6.openSubs.has(id) ? tk6.openSubs.delete(id) : tk6.openSubs.add(id); tk6Redraw(); return true;
      case 'sub-add': {
        const t = fromId(state.tasks, String(id));
        if(!t) return true;
        if(!(dialog.open && dialog.dataset.view === `task:${t.id}`)) tk6ShowTask(t);
        const input = dialog.querySelector(`.sub-new[data-tk6-sub="${CSS.escape(String(t.id))}"] input[name=title]`);
        if(input){input.scrollIntoView({block:'nearest'}); input.focus();} else showToast('子任务由组长或管理员添加。', true);
        return true;
      }
      case 'cal-month': tk6.calMonth = Number(id) ? new Date((tk6.calMonth || new Date()).getFullYear(), (tk6.calMonth || new Date()).getMonth() + Number(id), 1) : null; tk6Redraw(); return true;
      case 'cal-day': {
        const list = tk6.calDays.get(id) || [];
        openDialog(id ? id : '未设截止日期', `<div class="tk6-day">${list.map(tk6CalItem).join('') || '<p class="muted">没有任务</p>'}</div>`, {footer:btn('关闭', 'close')});
        return true;
      }
      case 'status-menu': tk6StatusMenu(button, id); return true;
      case 'sort': if(tk6.sort === id) tk6.dir = -tk6.dir; else {tk6.sort = id; tk6.dir = 1;} tk6Redraw(); return true;
      case 'fold': {
        const set = tk6Folded(), key = String(id);
        set.has(key) ? set.delete(key) : set.add(key);
        uiPrefSet('tk6Fold', set.size ? [...set] : null); tk6Redraw();
        document.querySelector(`[data-action="view-tk6-fold"][data-id="${CSS.escape(key)}"]`)?.focus({preventScroll:true});
        return true;
      }
      case 'fold-all': {
        const keys = [...document.querySelectorAll('.tk6-sec[data-key]')].map(el => el.dataset.key);
        uiPrefSet('tk6Fold', id === 'close' ? keys : null); tk6Redraw();
        document.querySelector('[data-action="view-tk6-fold-all"]')?.focus({preventScroll:true});
        return true;
      }
      case 'rows-all': tk6.allRows.add(String(id)); tk6Redraw(); return true;
      case 'row-toggle': {const key = Number(id); tk6.closed.has(key) ? tk6.closed.delete(key) : tk6.closed.add(key); tk6Redraw(); return true;}
      case 'cell-edit': tk6CellEdit(button, id); return true;
      case 'gantt-toggle': tk6.collapsed.has(id) ? tk6.collapsed.delete(id) : tk6.collapsed.add(id); tk6Redraw(); return true;
      case 'gantt-scale': tk6.scale = id; tk6.ganttLeft = null; tk6Redraw(); return true;
      case 'gantt-today': {const box = document.querySelector('.tk6-work .gt-scroll'); if(box){tk6.ganttLeft = null; box.scrollTo({left:Math.max(0, Number(box.dataset.today) - (box.clientWidth - TK6_GANTT_LEFT) / 3), behavior:tk6Reduced() ? 'auto' : 'smooth'});} return true;}
      case 'peek': {
        uiPrefSet('stepView', id === 'full' ? 'full' : null);
        const view = dialog.open ? dialog.dataset.view || '' : '';
        if(view){try{tk6Reopen(view);}catch(error){showToast(error.message, true);}}
        return true;
      }
      case 'link': {
        const [kind, ref] = String(id).split(':');
        const url = `${location.origin}${location.pathname}#projects/${kind}/${ref}`;
        (navigator.clipboard?.writeText(url) || Promise.reject(new Error('no clipboard'))).then(() => showToast('链接已复制。'), () => showToast(url));
        return true;
      }
      case 'open-step': {
        const [pid, owner, key] = String(id).split(':');
        tk6CloseNow();
        if(typeof window.pp6OpenStep === 'function') window.pp6OpenStep(Number(pid), Number(owner), key);
        return true;
      }
      case 'edit-personal': {const t = tk6Personal(id); if(t){tk6.editing = true; personalForm(t);} return true;}
      case 'notif': tk6NotifToggle(); return true;
      case 'notif-tab': tk6Notif.tab = id; tk6NotifSync(); tk6NotifPanel()?.querySelector(`[data-action="view-tk6-notif-tab"][data-id="${id}"]`)?.focus({preventScroll:true}); return true;
      case 'notif-all': tk6NotifMark([], true); tk6NotifPanel()?.querySelector('.nt-head .button')?.focus({preventScroll:true}); return true;
      case 'notif-kind': uiPrefSet('tk6NotifType', id || null); tk6NotifSync(); tk6NotifPanel()?.querySelector('[data-tk6-notif-type]')?.focus({preventScroll:true}); return true;
      case 'notif-home': tk6NotifToggle(false); location.hash = '#overview'; return true;
      case 'notif-read': {const n = tk6Notif.items[Number(id)]; if(n) tk6NotifMark([n.id]); return true;}
      case 'notif-open': {
        const n = tk6Notif.items[Number(id)];
        if(!n) return true;
        tk6Notif.open = false;
        tk6NotifMark([n.id]);
        tk6NotifOpen(n);
        return true;
      }
      case 'help': tk6Help(); return true;
      case 'side': tk6SideCustomize(); return true;
      case 'side-move': {const {order} = tk6SideOrder(); tk6SideMove(id, order.indexOf(id) + Number(button.dataset.dir)); dialog.querySelector(`[data-action="view-tk6-side-move"][data-id="${id}"][data-dir="${button.dataset.dir}"]:not(:disabled)`)?.focus({preventScroll:true}); return true;}
      case 'side-reset': uiPrefSet('tk6Side', null); uiPrefSet('sideProjects', null); tk6SideApply(() => {}); return true;
    }
    return true;
  };
}
// The Filter and Display menus stay open across a redraw; a click elsewhere closes any open menu of this page.
document.addEventListener('toggle', event => {
  const menu = event.target;
  if(menu.matches?.('.tk6-work .tk-filter')) tk6.filterOpen = menu.open;
  if(menu.matches?.('.tk6-work .tk-display')) tk6.displayOpen = menu.open;
}, true);
document.addEventListener('pointerdown', event => {
  for(const menu of document.querySelectorAll('.tk6-work details.menu[open], dialog details.st-menu[open]')) if(!menu.contains(event.target)) menu.open = false;
  if(!event.target.closest?.('#tt-float, .tt-st')) tk6CloseFloat();
});
document.addEventListener('keydown', event => {
  if(event.key !== 'Escape') return;
  const menu = document.querySelector('.tk6-work details.menu[open], dialog details.st-menu[open]');
  if(menu){event.preventDefault(); event.stopPropagation(); menu.open = false; menu.querySelector('summary')?.focus({preventScroll:true});}
  else if(document.getElementById('tt-float')){event.stopPropagation(); tk6CloseFloat();}
}, true);

/* Cross-team request list (V2's dispatchTable) in version 59's task table: the request and its project, the three
   people of a request with their faces, the due date, the viewer's part in it and the status. A row opens the request.
   V2's four columns stay; requester, approver and due date are V2's own fields that its list did not show. */
const TK6_REQ_TONE = {pending:'amber', approved:'blue', rejected:'red', cancelled:'gray'};
dispatchTable = function(items){
  if(!items.length) return tk6Quiet('users', filters.tasks.q || filters.tasks.status || filters.tasks.project ? '没有匹配的跨组申请' : '暂无跨组申请', '派给别组的人时，申请先经对方直属上级审批，然后列在这里。');
  const uid = state.user.id, order = {pending:0, approved:1, rejected:2, cancelled:3};
  const sorted = [...items].sort((a, b) => Number(b.status === 'pending' && b.approver_id === uid) - Number(a.status === 'pending' && a.approver_id === uid) || (order[a.status] ?? 9) - (order[b.status] ?? 9) || String(b.created_at).localeCompare(String(a.created_at)));
  const part = r => [r.approver_id === uid ? ['由我审批', r.status === 'pending' ? 'blue' : 'gray'] : null, r.requester_id === uid ? ['我发起', 'gray'] : null, r.cc_id === uid ? ['抄送我', 'gray'] : null].filter(Boolean).map(([label, tone]) => tk6Chip(label, tone)).join('');
  const status = r => {
    const [label] = dispatchStatus[r.status] || ['未知'];
    // Round six: the shared soft tags with one meaning each: waiting amber, assigned blue (the work is under way, not
    // done, so never green), returned red, withdrawn grey.
    const tone = TK6_REQ_TONE[r.status] || 'gray';
    return `<span class="tag ${tone}">${label}</span>`;
  };
  // The viewer's part is a column only when it differs between rows; one shared part is said once above the table.
  const parts = new Set(items.map(r => part(r)));
  const sharedText = parts.size !== 1 ? '' : items.every(r => r.cc_id === uid) ? '每一条都抄送给你' : items.every(r => r.requester_id === uid) ? '都是你发起的' : items.every(r => r.approver_id === uid) ? '都由你审批' : '';
  const onePart = sharedText ? [...parts][0] : null;
  // The due date column only when a request has one (requests for WBS design work take their dates from the plan).
  const dated = items.some(r => r.due_at);
  const rows = sorted.map(r => `<tr class="row-link" data-action="dispatch" data-id="${r.id}"><td class="tt-title"><span class="tk6-dt-name">${actionText(tk6Title({...r, parent_id:null}), 'dispatch', r.id).replace('<button ', `<button title="${esc(tk6Title({...r, parent_id:null}))}" `)}<small title="${esc(r.project_name || '')}">${esc(r.project_name || '')}</small></span></td><td class="tk6-c-requester">${tk6Who(r.requester_id)}</td><td>${tk6Who(r.assignee_id)}</td><td class="tk6-c-approver">${tk6Who(r.approver_id)}</td>${dated ? `<td class="nowrap">${r.due_at ? tk6ReqDue(r) : '<span class="tk6-none">未设截止</span>'}</td>` : ''}${onePart == null ? `<td><span class="tk6-parts">${part(r) || '<span class="tk6-none">无</span>'}</span></td>` : ''}<td>${status(r)}</td></tr>`).join('');
  // People columns hold a face and a short name; the task column takes the room that is left (two lines).
  const cols = [['任务', 'title', ''], ['申请人', 'requester', 112], ['负责人', 'assignee', 112], ['审批人', 'approver', 112], ...(dated ? [['截止日期', 'due', 108]] : []), ...(onePart == null ? [['与我相关', 'mine', 112]] : []), ['状态', 'status', 152]];
  const head = cols.map(([label, key, w]) => `<th scope="col" data-rz="${key}"${w ? ` style="width:${w}px"` : ''}><span class="tk6-th">${label}</span></th>`).join('');
  return `<div class="table-scroll" tabindex="0" role="region" aria-label="跨组申请"><table class="table tt tk6-tt tk6-dt" aria-label="跨组申请"><thead><tr>${head}</tr></thead><tbody>${rows}</tbody></table></div>`;
};
// A request's due date in the list's one style: 12-19 (the year only when not this year); red "N 天逾期" when
// the request is still open past it.
function tk6ReqDue(r){
  const day = String(r.due_at).slice(0, 10), left = tk6DaysLeft(day);
  // Still open past its date: waiting for approval, or approved with its task not done yet. A returned or withdrawn
  // request is settled (V2 has no resubmit), so its date is history and is shown muted.
  const task = r.task_id ? fromId(state.tasks || [], String(r.task_id)) : null;
  const open = r.status === 'pending' || r.status === 'approved' && task && task.status !== 'done';
  if(open && left < 0) return `<span class="v6-chip tk6-due is-late" title="${esc(day)}">${icon('calendar')}<span>逾期 ${-left} 天</span></span>`;
  if(!open) return `<span class="tk6-date tk6-none" title="${esc(day)}">${esc(tk6ShortDay(day))}</span>`;
  return `<span class="v6-chip tk6-due${left <= 7 ? ' is-soon' : ''}" title="${esc(day)}">${icon('calendar')}<span>${esc(tk6ShortDay(day))}</span></span>`;
}
// The list's count: the total, as the other views say it.
{
  const before = results;
  results = function(page, includeHtml=true){
    const out = before(page, includeHtml);
    if(page === 'tasks' && filters.tasks.scope === 'dispatch' && out?.count){
      // The Requests tab's badge counts what waits for the viewer; the head gives the total only, as "113 items".
      out.count = String(out.count).replace(/^共 (\d+) 条申请$/, '$1 条申请');
    }
    return out;
  };
}
/* Columns of this page's tables can be widened by dragging (v60-model.js); a wider column makes the table grow and
   scroll inside its own box. The task column takes the rest and never less than 260 px (min-width in the CSS). */
function tk6Resizable(){
  if(typeof v6ResizeColumns !== 'function') return;
  for(const [selector, key] of [['.tk6-work table.tk6-tt:not(.tk6-dt)', 'tk6TableCols'], ['.tk6-work table.tk6-dt', 'tk6DispatchCols']]){
    const table = document.querySelector(selector);
    if(!table) continue;
    // The helper reads each cell's style after setting its width; on a long table every read costs a full style pass.
    // Done on the detached table, the widths are set at once and the page lays out one time when it goes back.
    const mark = document.createComment('');
    table.replaceWith(mark);
    try{v6ResizeColumns(table, key, {min:72});}finally{mark.replaceWith(table);}
  }
}

{
  const before = updateResults;
  updateResults = function(page = navPage()){before(page); if(page === 'tasks') tk6Resizable();};
}

/* Cross-team request window (showDispatch, version 59): V2's facts and decision form, with the three stages of a
   request above them. */
{
  const before = showDispatch;
  showDispatch = function(id){
    const out = before(id);
    const r = fromId(state.dispatch_requests || [], String(id)), body = dialog.open && dialog.querySelector('.dialog-body');
    if(!r || !body || body.querySelector('.dp-steps')) return out;
    const uid = state.user.id, approve = r.status === 'pending' && r.approver_id === uid, cancel = r.status === 'pending' && r.requester_id === uid;
    const at = r.status === 'approved' ? 2 : r.status === 'pending' ? 1 : -1;
    const steps = [['申请', memberName(r.requester_id), true], ['直属上级审批', memberName(r.approver_id), at > 1], ['派给负责人', memberName(r.assignee_id), at > 1]];
    const track = at < 0 ? '' : `<ol class="tk-steps is-side dp-steps" aria-label="跨组派发的步骤">${steps.map(([label, name, ok], i) => `<li class="${ok ? 'is-done' : i === at ? 'is-now' : ''}"><i aria-hidden="true">${ok ? icon('check') : ''}</i><b>${label}</b><small><span>${esc(name)}</span></small></li>`).join('')}</ol>`;
    /* Round six (message 8): no sentence built from the request. The state tag and the task name head the window;
       the stages name who asked, who approves and who gets the task; then the requester's words, the decision note
       and the remaining facts (project, due date, copy, requested at). V2's facts all stay. */
    const [label] = dispatchStatus[r.status] || ['未知'];
    const tone = TK6_REQ_TONE[r.status] || 'gray';
    const title = tk6Title({...r, parent_id:null});
    const head = `<div class="dp-say"><span class="tag ${tone}">${label}</span><p title="${esc(title)}">${esc(title)}</p></div>`;
    const words = r.description ? `<section class="dp-words"><h3>申请说明</h3><p>${esc(r.description)}</p></section>` : '';
    const decision = r.note ? `<section class="dp-words"><h3>处理意见</h3><p>${esc(r.note)}</p></section>` : '';
    // A returned or withdrawn request has no stages: its people are facts.
    const people = at < 0 ? `<div><dt>申请人</dt><dd>${tk6Who(r.requester_id)}</dd></div><div><dt>审批人</dt><dd>${tk6Who(r.approver_id)}</dd></div><div><dt>负责人</dt><dd>${tk6Who(r.assignee_id)}</dd></div>` : '';
    const facts = `<dl class="dp-facts">${people}<div><dt>项目</dt><dd title="${esc(r.project_name || '')}">${esc(r.project_name || '')}</dd></div><div><dt>截止日期</dt><dd>${r.due_at ? esc(tk6ShortDay(r.due_at)) : '<span class="tk6-none">没有截止日期</span>'}</dd></div><div><dt>抄送</dt><dd>${r.cc_id ? tk6Who(r.cc_id) : '<span class="tk6-none">无</span>'}</dd></div><div><dt>申请时间</dt><dd>${esc(String(r.created_at || '').slice(0, 16).replace('T', ' '))}</dd></div></dl>`;
    const field = body.querySelector(':scope>.field'), error = body.querySelector(':scope>.form-error');
    body.innerHTML = '';
    if(error) body.append(error);
    body.insertAdjacentHTML('beforeend', head + track + words + decision + facts);
    if(field){field.classList.add('dp-decide'); body.append(field);}
    body.classList.add('dp-body');
    return out;
  };
}

/* Round six (message 10): one click never approves. "同意派发" and "退回" in the request window open the shared
   confirmation box (v60.js v6ApproveBox) with the request in the preview; the box's comment or required reason goes
   into V2's note field, and V2's own form then sends the decision. */
document.addEventListener('submit', event => {
  const form = event.target, button = event.submitter;
  if(!form.matches?.('form[data-form="dispatch-decision"]') || !['approve', 'reject'].includes(button?.value)) return;
  if(form.dataset.tk6Sure === '1'){delete form.dataset.tk6Sure; return;}
  event.preventDefault(); event.stopImmediatePropagation();
  const r = fromId(state.dispatch_requests || [], String(form.dataset.id));
  if(!r || typeof v6ApproveBox !== 'function') return;
  const title = tk6Title({...r, parent_id:null});
  const render = el => {
    el.innerHTML = `<div class="tk6-abx"><span class="tag amber">${esc((dispatchStatus[r.status] || ['待审批'])[0])}</span><h3 title="${esc(title)}">${esc(title)}</h3><dl>${[
      ['项目', esc(r.project_name || '')], ['申请人', tk6Who(r.requester_id)], ['负责人', tk6Who(r.assignee_id)],
      ['截止日期', r.due_at ? esc(tk6ShortDay(r.due_at)) : '<span class="tk6-none">没有截止日期</span>']].map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join('')}</dl>${r.description ? `<section><h4>申请说明</h4><p>${esc(r.description)}</p></section>` : ''}</div>`;
  };
  v6ApproveBox({mode:button.value === 'reject' ? 'return' : 'approve', sign:false, title:button.value === 'reject' ? '确认退回' : '确认派发',
    files:[{id:r.id, name:title, render, kind:'other', icon:'users'}],
    onConfirm:({note}) => {
      const field = form.querySelector('textarea[name="note"]');
      if(field) field.value = note;
      form.dataset.tk6Sure = '1';
      form.requestSubmit(button);
    }});
}, true);

/* ---------- 9. Standard drawings (通用图检索) ----------
   The search itself is the shared drawing service on the office network, shown through the host's read-only
   forwarding (/tools/drawings/…), as in V2 and version 59: the service draws its own search, preview and list export,
   and its search interface is not documented to this build, so the results are not redrawn here. This page gives it
   a calm frame: a short head with "在新窗口打开" and Reload, a connecting line, and when the service cannot be
   reached one message with what to do, the address that was tried and Retry. The probe gives up after 6 seconds
   (the forwarding itself waits 25), as version 59's generalProbe did. */
const tk6Gl = {token:0};
function tk6GeneralSrc(){return `/tools/drawings/${GENERAL_DRAWINGS}/`;}
function tk6GeneralPage(){
  const src = tk6GeneralSrc();
  const actions = `<a class="button" href="${esc(src)}" target="_blank" rel="noopener">${icon('expand')}<span>在新窗口打开</span></a><button type="button" class="button icon" data-action="view-general-retry" aria-label="重新加载" title="重新加载">${icon('refresh')}</button>`;
  queueMicrotask(tk6GeneralProbe);
  return `<div class="gl6">${pageHead('通用图检索', '按图号、名称或规格查通用图，预览和导出清单也在这里。', actions)}
  <section class="panel general-panel gl6-panel" aria-label="通用图检索" data-state="checking">
    <div class="gl6-wait" role="status"><span class="spinner" aria-hidden="true"></span><span>正在连接通用图检索</span></div>
    <iframe id="generalFrame" title="通用图检索" referrerpolicy="no-referrer" hidden></iframe>
    <div class="gl6-down" hidden><span class="hq-ico">${icon('search')}</span><strong>连不上通用图检索</strong><p>通用图检索服务在办公网络里，这台电脑现在连不上它。</p>
      <ol class="gl6-steps"><li>连上办公网络后，点「重试」。</li><li>服务换了电脑或地址时，请管理员在主机上设置 <code>GENERAL_DRAWINGS_URL</code> 并重启后台。</li></ol>
      <p class="gl6-why"><span>主机的回复</span><code data-gl6-why></code></p>
      <button type="button" class="button primary" data-action="view-general-retry">${icon('refresh')}<span>重试</span></button></div>
  </section></div>`;
}
async function tk6GeneralProbe(){
  const panel = document.querySelector('.gl6-panel');
  if(!panel) return;
  const token = ++tk6Gl.token, frame = panel.querySelector('#generalFrame');
  const show = (name, why = '') => {
    if(token !== tk6Gl.token || !panel.isConnected) return;
    panel.dataset.state = name;
    panel.querySelector('.gl6-wait').hidden = name !== 'checking';
    panel.querySelector('.gl6-down').hidden = name !== 'down';
    frame.hidden = name !== 'ready';
    if(why) panel.querySelector('[data-gl6-why]').textContent = why;
    if(name === 'ready' && frame.getAttribute('src') !== tk6GeneralSrc()) frame.src = tk6GeneralSrc();
  };
  show('checking');
  const slow = setTimeout(() => show('down', tk6T('6 秒内没有回应')), 6000);
  try{
    const reply = await fetch(tk6GeneralSrc(), {credentials:'same-origin', cache:'no-store'});
    clearTimeout(slow);
    if(reply.ok && !(reply.headers.get('content-type') || '').includes('json')) return show('ready');
    const why = (await reply.json().catch(() => null))?.error || `HTTP ${reply.status}`;
    show('down', why);
  }catch(error){clearTimeout(slow); show('down', error.message);}
}
generalPage = tk6GeneralPage;
toolboxTools.get('general').render = tk6GeneralPage;

/* ---------- Keyboard on the board (version 59 views.js): Enter or Space opens a focused card; Shift with the left
   or right arrow moves it to the next column, with the same Undo notice as a drag. ---------- */
document.addEventListener('keydown', event => {
  const card = event.target.matches?.('.kb-card[role=button], .mw-row[role=button], .td-card, .pc[role=button]') ? event.target : null;
  if(!card || event.altKey || event.ctrlKey || event.metaKey) return;
  if(['Enter', ' '].includes(event.key) && !event.shiftKey){event.preventDefault(); card.click(); return;}
  if(!event.shiftKey || !['ArrowLeft', 'ArrowRight'].includes(event.key) || !card.dataset.drag) return;
  const col = card.closest('.kb-col[data-drop]'), cols = [...(card.closest('.kb')?.querySelectorAll(':scope>.kb-col[data-drop]') || [])];
  const to = cols[cols.indexOf(col) + (event.key === 'ArrowRight' ? 1 : -1)];
  if(!to) return;
  event.preventDefault();
  const ref = card.dataset.drag;
  tk6Move(ref, to.dataset.drop).then(() => requestAnimationFrame(() => document.querySelector(`.tk6-work .kb-card[data-drag="${CSS.escape(ref)}"]`)?.focus({preventScroll:false})));
});
