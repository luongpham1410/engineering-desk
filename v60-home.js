/* Engineering Desk, version 60: v60-home.js. Loaded after v60.js, v60-model.js and v60-projects.js.

   Home (#overview) is V2's Home, section for section and in V2's order, drawn with version 59's components.
   For a person who assigns work (V2's canRootTask): the banner, "流程状态分析" (four project groups, then the
   design steps by date state beside the steps where overdue work collects, then on-time delivery by designer and
   how it is counted), then "待我处理" beside "等别人处理", then "截止日历". For everyone else: the banner, the two
   work lists, "项目进度" (V2's project tiles), then the calendar. V2's "编辑首页" chooses, orders and sizes the
   sections; its key "projects" is the analysis for managers and the tiles for everyone else, as in V2.

   V2's data, rules and commands stay behind every control (`home-…`, `task`, `personal`, `dispatch`, `drawing`,
   `inbox-set`, `new-personal`, file cards). New actions start with `view-hm6-`.

   Sections
     1. Shared pieces
     2. 待我处理 and 等别人处理
     3. 项目进度 (people who do not assign work)
     4. 截止日历
     5. 流程状态分析 (people who assign work)
     6. Page, editor and saved layout
     7. Actions */

/* ---------- 1. Shared pieces ---------- */
function hm6Date(value){const [y, m, d] = String(value).slice(0, 10).split('-').map(Number); return new Date(y, m - 1, d);}
function hm6DaysTo(day){return Math.round((hm6Date(day) - hm6Date(todayDate())) / 864e5);}
function hm6ShortDay(value){const day = String(value).slice(0, 10); return day.slice(0, 4) === todayDate().slice(0, 4) ? day.slice(5) : day;}
/* The due date as version 59's chip, one style for the whole list (round five, S8): the date (12-26, the year only
   when it is not this year), or "逾期 N 天" in red once it has passed. Today and tomorrow are amber. */
function hm6Due(item){
  if(!item.due_at) return '';
  const full = String(item.due_at).slice(0, 10), left = hm6DaysTo(full);
  if(isLate(item)) return `<span class="due late" title="截止 ${esc(full)}">${icon('calendar')}<span>逾期 ${-left} 天</span></span>`;
  return `<span class="due${left >= 0 && left <= 1 ? ' soon' : ''}" title="截止 ${esc(full)}">${icon('calendar')}<span>${esc(hm6ShortDay(full))}</span></span>`;
}
/* A task as the Tasks page shows it (area 5): a WBS design task is named by its WBS flows, and its date is the
   planned finish of its flows (wbs_due_at, sent by the server), not the empty due date of the task itself. */
function hm6Title(t){return typeof window.tk6TaskTitle === 'function' ? window.tk6TaskTitle(t) || t?.title || '' : t?.title || '';}
function hm6IsWbs(t){return typeof tk6IsWbs === 'function' && tk6IsWbs(t);}
function hm6Dated(t){return t && t.wbs_due_at != null && t.wbs_due_at !== t.due_at ? {...t, due_at:t.wbs_due_at} : t;}
function hm6Icon(name, fallback){return icon(Object.hasOwn(icons, name) ? name : fallback);}
function hm6Cover(p, cls = ''){return `<span class="cv hm6-cv ${cls} ${deskCover(p)}" aria-hidden="true"></span>`;}
function hm6Face(id){const m = member(id); return m ? `<span class="hm6-face" title="${esc(m.name)}">${avatar(m)}</span>` : '';}
/* The grey line under a title: plain parts are escaped; {html} parts are markup written by this file. */
function hm6Subs(parts){return parts.filter(Boolean).map(part => typeof part === 'object' ? part.html : `<span title="${esc(part)}">${esc(part)}</span>`).join('');}
/* quiet() of dash.js: a line icon, one sentence, at most one more. */
function hm6Hq(symbol, title, text = ''){return `<div class="hq hm6-hq"><span class="hq-ico">${icon(symbol)}</span><strong>${title}</strong>${text ? `<p>${text}</p>` : ''}</div>`;}
/* A 4 px bar on a quiet track; its colour is the status of the figure it belongs to. */
function hm6Bar(percent, tone){
  const value = Math.max(0, Math.min(100, Number(percent) || 0));
  return `<span class="hm6-bar is-${tone}" aria-hidden="true"><i style="width:${value}%"></i></span>`;
}
// The day's list of the calendar folds with Escape or a click outside it.
function hm6CloseDay(focus){
  if(!hm6Home.day || !document.getElementById('home-calendar')) return;
  const key = hm6Home.day; hm6Home.day = '';
  hm6Repaint('home-calendar', hm6Calendar(), focus ? `.hm6-cal-n[data-id="${key}"]:not([hidden]), .cal-more[data-id="${key}"]` : '');
}
document.addEventListener('keydown', event => {if(event.key === 'Escape' && hm6Home.day && !dialog.open){event.preventDefault(); hm6CloseDay(true);}});
document.addEventListener('click', event => {if(hm6Home.day && !event.target.closest?.('.hm6-pop, [data-action="view-hm6-day"]')) setTimeout(() => hm6CloseDay(false));}, true);
// Rows that act as buttons answer Enter and Space.
document.addEventListener('keydown', event => {
  if((event.key === 'Enter' || event.key === ' ') && event.target.matches?.('.hm6-press')){event.preventDefault(); event.target.click();}
});
const hm6Home = {more:new Set(), risk:'', day:''};
/* Any Home panel folds to its head, so a person keeps only what they use in view; the choice follows the account. */
function hm6Folds(){const v = typeof uiPref === 'function' ? uiPref('hm6Fold') : null; return Array.isArray(v) ? v : [];}
// 11 December 2026: the fold arrow on every panel is gone (the owner: "dropdown all not intentional"); which
// sections show is chosen in Edit Home. A panel folded before shows again.
function hm6Folded(key){return false;}
function hm6Fold(key){return `${hm6Folded(key) ? ' is-folded' : ''}" data-hm6-fold="${key}`;}
function hm6FoldBtn(key){return '';}
/* The calendar's own options, as version 59's Home calendar: weeks shown, whose tasks, what else it shows. */
function hm6CalPrefs(){
  const c = (typeof uiPref === 'function' ? uiPref('hm6Cal') : null) || {};
  return {weeks:[2, 4, 6].includes(c.weeks) ? c.weeks : 2, scope:c.scope === 'mine' ? 'mine' : 'all', deadlines:c.deadlines !== false, personal:c.personal !== false, rest:c.rest !== false};
}
function hm6Switch(key, label, on){return `<button type="button" class="dp-sw" role="switch" aria-checked="${Boolean(on)}" data-action="view-hm6-cal" data-id="${key}"><span>${label}</span><i aria-hidden="true"></i></button>`;}
// V2's reminders (work alarms, kept in the account's overview preferences): the button opens V2's own form.
// Home had lost its way in (the owner, 11 December 2026: "all the small details like remind functions, etc, bring them back").
function hm6AlarmBtn(){
  const n = (state.overview_prefs?.alarms || []).filter(a => new Date(a.at).getTime() > Date.now()).length;
  return `<button type="button" class="button compact hm6-alarm" data-action="board-alarm">${icon('bell')}<span>提醒事项</span>${n ? `<b class="hm6-alarm-n">${n}</b>` : ''}</button>`;
}
function hm6CalMenu(){
  const o = hm6CalPrefs();
  const seg = (key, label, list, now) => `<div class="dp-row"><span>${label}</span><div class="seg" role="group" aria-label="${label}">${list.map(([value, text]) => `<button type="button" data-action="view-hm6-cal" data-id="${key}" data-v="${value}" aria-pressed="${String(now) === String(value)}">${text}</button>`).join('')}</div></div>`;
  return `<details class="menu hw-display hm6-cal-menu"${hm6Home.calMenu ? ' open' : ''}><summary class="button compact" title="显示选项">${icon('settings')}<span>显示选项</span></summary><div class="menu-list dp dp-rows" role="group" aria-label="日历显示选项"><section>${seg('weeks', '显示几周', [[2, '2 周'], [4, '4 周'], [6, '6 周']], o.weeks)}${seg('scope', '谁的任务', [['all', '全部'], ['mine', '我负责']], o.scope)}</section><section><h4>还显示</h4><div class="dp-swlist">${hm6Switch('deadlines', '项目截止日期', o.deadlines)}${hm6Switch('personal', '我的个人任务', o.personal)}${hm6Switch('rest', '周末', o.rest)}</div></section><footer><button type="button" class="text-button" data-action="view-hm6-cal-reset">恢复默认</button></footer></div></details>`;
}
document.addEventListener('toggle', event => {if(event.target.matches?.('.hm6-cal-menu')) hm6Home.calMenu = event.target.open;}, true);
const HM6_CAP = 5, HM6_STALL = 3;

/* ---------- 2. 待我处理 and 等别人处理 ----------
   V2's two lists (homeWork, homeWaiting) with V2's groups, tabs and rows, drawn as version 59's work rows: a mark,
   the title over one grey line, the date or the wait, and on a row of "待我处理" the one step that moves it. */
function hm6Mark(kind){
  const [cls, symbol] = {dispatch:['dispatch', 'users'], set:['set', 'folder'], drawing:['drawing', 'file'], file:['drawing', 'file'], taskfile:['drawing', 'file'], returned:['drawing', 'file'], returnedOut:['drawing', 'file'], personal:['personal', 'clock'], task:['task', 'task']}[kind];
  return `<span class="type ${cls}" aria-hidden="true">${symbol === 'task' ? hm6Icon('task', 'check') : icon(symbol)}</span>`;
}
function hm6Since(kind, item){return kind === 'file' || kind === 'returnedFile' ?item.activity_at || item.submitted_at || item.uploaded_at : item.stage_since || item.updated_at;}
function hm6WaitDays(kind, item){const since = hm6Since(kind, item); return since ? Math.max(0, -hm6DaysTo(since)) : 0;}
/* waitChip() of views.js: how long an item has been at its present sign-off stage. A wait of a day or more is amber
   on every screen (Project files too); red means overdue only. */
function hm6Wait(kind, item){
  if(!hm6Since(kind, item)) return '';
  const days = hm6WaitDays(kind, item);
  return `<span class="wait hm6-wait${days >= 1 ? ' is-long' : ''}" title="在当前环节的等待时间">${days ? `等待 ${days} 天` : '今天'}</span>`;
}
function hm6WkRow(open, mark, title, sub, when, act){
  return `<li><div class="wk-row hm6-wk hm6-press" role="button" tabindex="0" ${open}>${mark}<span class="ht-text"><span class="ht-title" title="${esc(title)}">${esc(title)}</span><span class="ht-sub">${sub}</span></span><span class="wk-when">${when}</span><span class="wk-act">${act}</span></div></li>`;
}
/* A row of the narrow "等别人处理" column (version 59's waiting rows): the title has two lines, the project a line of
   its own (the column's full text width, so a long name keeps 30 characters and more), the state under it when there
   is one; the date or the wait sits in its own right-aligned column, the person who holds the item at the far right. */
function hm6WtRow(open, mark, title, where, status, when, face, low = false){
  const line = (text, cls) => text ? `<span class="${cls}" title="${esc(text)}">${esc(text)}</span>` : '';
  let state = typeof status === 'object' && status ? status.html : line(status, 'hm6-wt-state');
  // In sign-off the wait ends the state's line, so in the narrow column the project keeps the text's full width; a
  // wide panel shows it in the right-hand column instead, as the dates of tasks (v60-home.css, section 16).
  if(low) state = `<span class="hm6-wt-line">${state || '<span></span>'}<span class="hm6-wt-wait">${when}</span></span>`;
  return `<li><div class="wk-row hm6-wk hm6-wt hm6-press" role="button" tabindex="0" ${open}>${mark}<span class="ht-text"><span class="ht-title" title="${esc(title)}">${esc(title)}</span>${line(where, 'hm6-wt-where')}${state}</span>${low ? `<span class="hm6-wt-when hm6-wt-wide">${when}</span>` : `<span class="hm6-wt-when">${when}</span>`}<span class="wk-act">${face}</span></div></li>`;
}
function hm6Open(kind, item){
  return kind === 'file' ? `data-file-open="${item.id}" data-pid="${item.project_id}" data-version="${item.version}"` : `data-action="${kind === 'set' ? 'inbox-set' : kind}" data-id="${item.id}"`;
}
/* One item that waits for this person. The button is the step that moves it; V2's own command is behind it. */
function hm6WorkRow(kind, item){
  const uid = state.user.id, open = hm6Open(kind, item), title = kind === 'dispatch' ? hm6Title({...item, parent_id:null}) : item.title || item.name || item.filename;
  const where = kind === 'personal' ? '临时任务' : item.project_name || projectName(item.project_id);
  // Files on a task (v60-taskflow.js): submitted to this person for approval, or returned to the person who uploaded them.
  if(kind === 'taskfile' || kind === 'returned'){
    const t = item.task, n = item.files;
    const sub = kind === 'taskfile' ? `${memberName(t.assignee_id)} 提交了 ${n} 个文件` : `${item.by ? `${memberName(item.by)} ` : ''}退回了 ${n} 个文件`;
    const go = `data-action="task" data-id="${t.id}"`;
    // "传新版本" opens the task window and its file chooser in one click (hm6NewVersion below).
    return hm6WkRow(go, hm6Mark(kind), hm6Title(t), hm6Subs([sub, where]), kind === 'taskfile' ? '' : hm6Due(hm6Dated(t)), `<button type="button" class="mini-act" ${go}${kind === 'taskfile' ? '' : ' data-hm6-newver="1"'}>${kind === 'taskfile' ? '审批' : '传新版本'}</button>`);
  }
  if(kind === 'file' || kind === 'drawing' || kind === 'set'){
    const stage = kind === 'file' ? stageLabel(item) : drawingStatus[item.status]?.[0], status = kind === 'file' ? item.stage : item.status;
    const label = status === 'awaiting_stamp' ? '盖章' : status === 'returned' ? '修改' : status === 'draft' ? '提交' : '审签';
    return hm6WkRow(open, hm6Mark(kind), title, hm6Subs([stage, where]), hm6Wait(kind, item), `<button type="button" class="mini-act" ${open}>${label}</button>`);
  }
  if(kind === 'dispatch'){
    const sub = item.needs_ack ? `${memberName(item.approver_id)} 退回了你的跨组派发` : `${memberName(item.requester_id)} 派发给 ${memberName(item.assignee_id)}`;
    const act = item.needs_ack ? '<span class="tag red">已退回</span>' : `<button type="button" class="mini-act" ${open}>审批</button>`;
    return hm6WkRow(open, hm6Mark(kind), title, hm6Subs([sub, where]), hm6Due(item), act);
  }
  const personal = kind === 'personal', waiting = !personal && !item.received_at && item.status !== 'done';
  let act = '';
  if(waiting && item.assignee_id === uid) act = `<button type="button" class="mini-act" data-action="view-hm6-ack" data-id="${item.id}">签收</button>`;
  // A WBS design task finishes with its flows in the plan, not with one click: its step opens the task window.
  else if(!personal && hm6IsWbs(item)) act = `<button type="button" class="mini-act" ${open}>打开</button>`;
  else if(item.status !== 'done' && (personal || item.can_update)){
    const [status, label] = item.status === 'pending' ? ['progress', '开始'] : ['done', '完成'];
    act = `<button type="button" class="mini-act" data-action="view-hm6-move" data-kind="${kind}" data-id="${item.id}" data-status="${status}">${label}</button>`;
  }
  const sub = personal ? [where, taskStatus[item.status]?.[0] || ''] : [`T-${item.id}`, where];
  return hm6WkRow(open, hm6Mark(personal ? 'personal' : 'task'), personal ? title : hm6Title(item), hm6Subs(sub), hm6Due(item), act);
}
function hm6More(id, left, label){
  return `<button type="button" class="hm6-more" data-action="view-hm6-more" data-id="${esc(id)}" aria-expanded="false">${icon('down')}<span>${label || `其余 ${left} 条`}</span></button>`;
}
/* V2's groups (homeInboxGroups) with the files on tasks that V2 does not know: a file submitted to this person for
   approval joins "待审批"; a task whose file came back to this person moves into "已退回", right after the sign-offs,
   with "传新版本" as its step. The counts come from v60-taskflow.js (tf.sum); returned files from each own task's detail. */
const hm6Files = {sig:'', at:0, busy:false, back:new Map()};
function hm6FileCounts(){return typeof tf !== 'undefined' && tf.sum?.counts ? tf.sum.counts : {};}
function hm6Groups(){
  const counts = hm6FileCounts(), uid = state.user.id;
  /* Tasks are grouped again by the date the Tasks page shows (a WBS task's planned finish), dated first, earliest
     first. A personal task counts once it is in progress, V2's rule (a personal task not started waits on nobody). */
  const order = ['待审批', '待审签', '待签收', '已逾期', '7 天内截止', '之后'], by = new Map(order.map(k => [k, []])), soon = hm6SoonEnd();
  for(const [label, rows] of homeInboxGroups()) for(const [kind, item] of rows){
    if(kind !== 'task' && kind !== 'personal'){(by.get(label) || by.set(label, []).get(label)).push([kind, item]); continue;}
    if(kind === 'personal' && item.status !== 'progress') continue;
    const t = hm6Dated(item), day = String(t.due_at || '').slice(0, 10);
    by.get(kind === 'task' && !t.received_at ? '待签收' : isLate(t) ? '已逾期' : day && day <= soon ? '7 天内截止' : '之后').push([kind, t]);
  }
  const dueOrder = ([, a], [, b]) => Number(!a.due_at) - Number(!b.due_at) || String(a.due_at || '').localeCompare(String(b.due_at || ''));
  for(const key of ['待签收', '已逾期', '7 天内截止', '之后']) by.get(key).sort(dueOrder);
  const out = [...by].filter(([, rows]) => rows.length);
  const open = t => t && project(t.project_id)?.status !== 'closed';
  const asks = Object.entries(counts).filter(([key, c]) => key.startsWith('task:') && c.waiting > 0)
    .map(([key, c]) => [fromId(state.tasks, key.slice(5)), c.waiting]).filter(([t]) => open(t))
    .map(([t, n]) => ['taskfile', {id:`f${t.id}`, task:t, files:n, project_id:t.project_id}]);
  const back = [...hm6Files.back].map(([id, x]) => [fromId(state.tasks, String(id)), x]).filter(([t]) => open(t) && t.assignee_id === uid && t.status !== 'done')
    .map(([t, x]) => ['returned', {id:`r${t.id}`, task:t, files:x.n, by:x.by, project_id:t.project_id, due_at:t.due_at}]);
  if(back.length){
    const moved = new Set(back.map(([, x]) => String(x.task.id)));
    for(const group of out) group[1] = group[1].filter(([kind, item]) => !(kind === 'task' && moved.has(String(item.id))));
  }
  if(asks.length){
    const at = out.find(([label]) => label === '待审批');
    if(at) at[1].push(...asks); else out.unshift(['待审批', asks]);
  }
  if(back.length){
    const i = out.findIndex(([label]) => !['待审批', '待审签'].includes(label));
    out.splice(i < 0 ? out.length : i, 0, ['已退回', back]);
  }
  return out.filter(([, rows]) => rows.length);
}
function hm6WorkCount(groups){return groups.reduce((n, [, rows]) => n + rows.length, 0);}
function hm6LateCount(groups){return groups.reduce((n, [, rows]) => n + rows.filter(([kind, t]) => (kind === 'task' || kind === 'personal') && isLate(t)).length, 0);}
// Which of this person's open tasks have a returned file. Read again when the file counts change, or after 20 seconds.
async function hm6LoadBack(){
  if(!state?.user || hm6Files.busy) return;
  const counts = hm6FileCounts(), uid = state.user.id;
  const mine = Object.entries(counts).filter(([key, c]) => key.startsWith('task:') && c.files > 0).map(([key]) => fromId(state.tasks, key.slice(5))).filter(t => t && t.assignee_id === uid && t.status !== 'done');
  const sig = JSON.stringify([uid, mine.map(t => [t.id, counts[`task:${t.id}`]])]);
  if(sig === hm6Files.sig && Date.now() - hm6Files.at < 20e3) return;
  Object.assign(hm6Files, {sig, at:Date.now(), busy:true});
  const back = new Map();
  try{
    await Promise.all(mine.map(async t => {
      try{
        const files = ((await api(`taskx/task/${encodeURIComponent(t.id)}`)).files || []).filter(f => f.state === 'returned');
        if(files.length) back.set(t.id, {n:files.length, by:files[0].decided_by || null});
      }catch{/* A task that cannot be read adds nothing. */}
    }));
  }finally{hm6Files.busy = false;}
  if(state?.user?.id !== uid) return;
  const changed = JSON.stringify([...back]) !== JSON.stringify([...hm6Files.back]);
  hm6Files.back = back;
  if(changed) hm6RepaintWork();
}
/* "传新版本" on a returned row: the task window opens (V2's `task` action behind the button), then its new-version
   file input is pressed while the click still counts as the person's own, so the file chooser opens at once. When
   the window has no such input (the file was replaced meanwhile), the window simply stays open. */
document.addEventListener('click', event => {
  const button = event.target.closest?.('[data-hm6-newver]');
  if(!button) return;
  const started = Date.now();
  const look = () => {
    const input = dialog.open && dialog.querySelector('.tq-up-v input[data-tf-upload]');
    if(input){input.click(); return;}
    if(Date.now() - started < 3000) setTimeout(look, 80);
  };
  setTimeout(look, 0);
});
document.addEventListener('tk6-links', () => {
  if(!state?.user || navPage() !== 'overview' || homeView.editing || !document.getElementById('overview-tasks')) return;
  hm6RepaintWork(); hm6LoadBack();
  // Files returned on tasks this person assigned move into "在审图纸".
  if(document.getElementById('hm6-waiting')) hm6Repaint('hm6-waiting', hm6Waiting() || '<span id="hm6-waiting" hidden></span>');
});

/* homeWork(): V2's groups (待审批, 待审签, 待签收, 已逾期, 7 天内截止, 之后), five rows a group, the rest in place. */
function hm6Work(groups, count){
  const add = Array.isArray(state.personal_tasks) ? `<button type="button" class="button icon compact" data-action="new-personal" aria-label="新建个人任务" title="新建个人任务">${icon('plus')}</button>` : '';
  const body = groups.length ? groups.map(([label, rows]) => {
    // Sign-offs that have waited longest come first, as in version 59.
    const list = label === '待审签' ? [...rows].sort((a, b) => hm6WaitDays(b[0], b[1]) - hm6WaitDays(a[0], a[1])) : rows;
    const all = hm6Home.more.has(label) || list.length <= 4, shown = all ? list : list.slice(0, 3);
    const kindOf = {'待审批':'approve', '待审签':'sign', '待签收':'ack', '已逾期':'late', '7 天内截止':'soon'}[label] || 'later';
    return `<section class="wk-group hm6-group is-${kindOf}" aria-label="${label}"><h3><span>${label}</span><b>${list.length}</b></h3><ul class="wk-list">${shown.map(([kind, item]) => hm6WorkRow(kind, item)).join('')}</ul>${list.length > shown.length ? hm6More(label, list.length - shown.length) : ''}</section>`;
  }).join('') : hm6Hq('check', '没有等你处理的事项', '派给你的任务和等你审签、审批的事项会排在这里。');
  return `<section class="home-panel hm6-panel${hm6Fold('work')}" id="overview-tasks" aria-label="待我处理"><header class="home-head"><h2>待我处理</h2><b class="hm6-count" title="你的全部待办：任务、审签、审批和退回的文件。通知铃只列要你回应的通知">${count}</b><span class="hm6-grow"></span><button type="button" class="text-button" data-action="home-tasks">全部任务</button>${add}${hm6FoldBtn('work')}</header><div class="hm6-panel-body">${body}</div></section>`;
}
/* A due date in a narrow list: the date alone, red once it has passed; the countdown is its tooltip. */
function hm6DueShort(item){
  if(!item.due_at) return '';
  const full = String(item.due_at).slice(0, 10), left = hm6DaysTo(full);
  const tip = isLate(item) ? `逾期 ${-left} 天` : left === 0 ? '今天' : left > 0 ? `${left} 天后` : '';
  return `<span class="hm6-date${isLate(item) ? ' is-late' : ''}" title="${tip}">${esc(hm6ShortDay(full))}</span>`;
}
/* Files on tasks this person assigned that came back to the designer: the item now waits on the designer's new
   version. Read from v60-taskflow.js (tf.fileState and the task detail it keeps). */
function hm6ReturnedOut(uid, active){
  if(typeof tf === 'undefined' || !tf.fileState) return [];
  return Object.entries(tf.fileState).filter(([key, c]) => key.startsWith('task:') && c.returned > 0).map(([key]) => {
    const t = fromId(state.tasks, key.slice(5));
    if(!t || t.created_by !== uid || t.assignee_id === uid || t.status === 'done' || !active(t)) return null;
    const files = (tf.detail.get(key)?.files || []).filter(f => f.state === 'returned');
    const at = files.map(f => f.decided_at || f.updated_at).filter(Boolean).sort().at(-1) || null;
    return {id:t.id, task:t, project_id:t.project_id, stage_since:at, files:files.length};
  }).filter(Boolean);
}
/* File cards of the project boards (V2's file route: pre-requisition lists, BOMs, drawings) that came back to their
   designer from a sign-off this person takes part in, or returned by this person: V2's Home loses them once the
   decision is taken, so the person who must see the next version would not find them. The latest version of each
   card only: once the designer uploads a new one it leaves this list. */
function hm6ReturnedCards(uid, active){
  const latest = new Map();
  for(const frames of Object.values(state.file_boards || {})) for(const frame of frames || []) for(const f of frame.files || []){
    const was = latest.get(f.id);
    if(!was || Number(f.version) > Number(was.version)) latest.set(f.id, f);
  }
  return [...latest.values()].filter(f => {
    // A card that carries a drawing is listed once, as the drawing (V2's drawing route).
    if(f.stage !== 'returned' || f.owner_id === uid || f.legacy || f.drawing_id || !active(f)) return false;
    const notes = Array.isArray(f.stage_notes) ? f.stage_notes : [];
    return [f.checker_id, f.reviewer_id, f.approver_id].includes(uid) || notes.some(n => n.decision === 'return' && n.member_id === uid);
  });
}
/* Rows past the first seven wait hidden; hm6Fit shows as many as the row beside "待我处理" has room for. */
function hm6Spare(html){return html.replace(/^<li>/, '<li hidden data-hm6-fill>');}
/* The narrow column fills to the height of the wide one with its own rows, so neither ends in empty room while the
   other still has items to show. The rest stays behind "其余 N 条". */
function hm6Fit(){
  const w = document.getElementById('hm6-waiting'), k = document.getElementById('overview-tasks');
  const pair = w?.closest('.hm6-pair');
  if(!w || !k || !pair || pair !== k.closest('.hm6-pair') || getComputedStyle(pair).gridTemplateColumns.split(' ').length < 2) return;
  const spare = [...w.querySelectorAll('li[data-hm6-fill]')];
  if(!spare.length) return;
  spare.forEach(li => {li.hidden = true;});
  const button = w.querySelector('.hm6-more'), room = () => k.getBoundingClientRect().height - w.getBoundingClientRect().height;
  let shown = 0;
  for(const li of spare){
    li.hidden = false;
    if(room() < 0){li.hidden = true; break;}
    shown++;
  }
  // Without the "其余" line the last rows may fit too.
  if(shown === spare.length - 1 && button){
    const last = spare.at(-1), h = button.getBoundingClientRect().height;
    last.hidden = false;
    if(room() + h >= 0){button.remove(); return;}
    last.hidden = true;
  }
  if(!button) return;
  if(shown === spare.length) button.remove();
  else button.outerHTML = hm6More(button.dataset.id, spare.length - shown);
}
{
  /* After the rows are balanced, both panels take the taller height, so their bottoms meet on one line. The
     heights are cleared first, because the balancing measures what each list needs. */
  const fitRows = hm6Fit;
  hm6Fit = function(){
    const w = document.getElementById('hm6-waiting'), k = document.getElementById('overview-tasks');
    for(const box of [w, k]) if(box) box.style.minHeight = '';
    fitRows();
    const pair = w?.closest('.hm6-pair');
    if(!w || !k || !pair || pair !== k.closest('.hm6-pair') || getComputedStyle(pair).gridTemplateColumns.split(' ').length < 2) return;
    if(w.classList.contains('is-folded') || k.classList.contains('is-folded')) return;
    const tall = Math.ceil(Math.max(w.getBoundingClientRect().height, k.getBoundingClientRect().height));
    for(const box of [w, k]) box.style.minHeight = `${tall}px`;
  };
}
let hm6FitTimer = 0;
window.addEventListener('resize', () => {clearTimeout(hm6FitTimer); hm6FitTimer = setTimeout(() => {if(navPage() === 'overview') hm6Fit();}, 120);});
/* homeWaiting(): what this person sent and someone else holds; a tab for each kind that has items. */
function hm6Waiting(){
  const uid = state.user.id, active = t => project(t.project_id)?.status !== 'closed';
  const rank = t => isLate(t) ? 0 : !t.received_at ? 1 : 2;
  const dueOrder = (a, b) => Number(!a.due_at) - Number(!b.due_at) || String(a.due_at || '').localeCompare(String(b.due_at || ''));
  const given = state.tasks.filter(t => t.created_by === uid && t.assignee_id !== uid && t.status !== 'done' && active(t)).map(hm6Dated).sort((a, b) => rank(a) - rank(b) || dueOrder(a, b));
  const asked = (state.dispatch_requests || []).filter(r => r.requester_id === uid && r.status === 'pending' && r.approver_id !== uid && active(r));
  const back = [...hm6ReturnedOut(uid, active).map(x => ['returnedOut', x]), ...hm6ReturnedCards(uid, active).map(f => ['returnedFile', f])];
  const isBack = ([kind, d]) => kind === 'returnedOut' || kind === 'returnedFile' || kind === 'drawing' && d.status === 'returned';
  // "在审图纸" is V2's list and V2's count (file sets and loose drawings in sign-off, returned drawings included).
  // Task files and file cards returned to their designer are not in V2's list: they get a tab of their own, "已退回",
  // counted apart, so the two V2 figures stay V2's.
  const flow = [...packages().map(p => ['set', p]), ...state.drawings.filter(d => !d.set_id).map(d => ['drawing', d])]
    .filter(([, d]) => active(d) && !['stamped', 'draft'].includes(d.status) && d.current_assignee_id !== uid && (canRootTask() || d.author_id === uid))
    // Returned drawings lead: the last decision, now with the designer. Then the longest waits.
    .sort((a, b) => Number(isBack(b)) - Number(isBack(a)) || hm6WaitDays(b[0], b[1]) - hm6WaitDays(a[0], a[1]));
  back.sort((a, b) => hm6WaitDays(b[0], b[1]) - hm6WaitDays(a[0], a[1]));
  const counts = {tasks:given.length + asked.length, drawings:flow.length, back:back.length};
  if(!counts.tasks && !counts.drawings && !counts.back) return '';
  const tab = counts[homeView.waiting] ? homeView.waiting : counts.tasks ? 'tasks' : counts.drawings ? 'drawings' : 'back';
  const kinds = [['tasks', '我派出的任务'], ['drawings', '在审图纸'], ['back', '已退回']].filter(([id]) => counts[id]);
  const tabs = `<div class="home-tabs hm6-tabs" role="tablist" aria-label="等别人处理的分类">${kinds.map(([id, label]) => `<button type="button" role="tab" data-action="home-wait" data-id="${id}" aria-selected="${tab === id}"${id === 'back' ? ' title="退回给设计人员修改的文件，另计"' : ''}><span>${label}</span><b>${counts[id]}</b></button>`).join('')}</div>`;
  // One list per tab and one count: the tab's figure, the rows and "其余 N 条" (which opens the rest in place) agree.
  let rows, more = '';
  if(tab === 'tasks'){
    const ask = r => hm6WtRow(hm6Open('dispatch', r), hm6Mark('dispatch'), hm6Title({...r, parent_id:null}), r.project_name || projectName(r.project_id), `待 ${memberName(r.approver_id)} 审批`, '', hm6Face(r.approver_id));
    // Every row says where the task stands, as V2's rows do: not yet acknowledged (amber), else its status.
    const task = t => hm6WtRow(hm6Open('task', t), hm6Mark('task'), hm6Title(t), projectName(t.project_id), t.received_at ? taskStatus[t.status]?.[0] || '' : {html:'<span class="hm6-wt-state is-wait">未签收</span>'}, hm6DueShort(t), hm6Face(t.assignee_id));
    const list = [...asked.map(ask), ...given.map(task)];
    const all = hm6Home.more.has('given') || list.length <= 6, shown = all ? list : list.slice(0, 5);
    rows = [...shown, ...list.slice(shown.length).map(hm6Spare)];
    if(list.length > shown.length) more = hm6More('given', list.length - shown.length);
  }else{
    const list = tab === 'back' ? back : flow, key = tab === 'back' ? 'back' : 'drawings';
    const all = hm6Home.more.has(key) || list.length <= 6, shown = all ? list : list.slice(0, 5);
    // A returned item reads the same whatever its kind: who must revise it now.
    const backTo = who => ({html:`<span class="hm6-wt-state is-wait" title="${esc(`已退回，等 ${memberName(who)} 修改`)}">已退回给 ${esc(memberName(who))}</span>`});
    const row = ([kind, d]) => kind === 'returnedOut'
      ? hm6WtRow(`data-action="task" data-id="${d.task.id}"`, hm6Mark('returned'), hm6Title(d.task), projectName(d.project_id), backTo(d.task.assignee_id), hm6Wait(kind, d), hm6Face(d.task.assignee_id), true)
      : kind === 'returnedFile'
        ? hm6WtRow(hm6Open('file', d), hm6Mark('file'), d.filename || d.name, projectName(d.project_id), backTo(d.owner_id), hm6Wait(kind, d), hm6Face(d.owner_id), true)
        : hm6WtRow(hm6Open(kind, d), hm6Mark(kind), d.title || d.name, projectName(d.project_id), d.status === 'returned' && d.current_assignee_id ? backTo(d.current_assignee_id) : drawingStatus[d.status]?.[0] || '', hm6Wait(kind, d), hm6Face(d.current_assignee_id), true);
    rows = [...shown.map(row), ...list.slice(shown.length).map(x => hm6Spare(row(x)))];
    if(list.length > shown.length) more = hm6More(key, list.length - shown.length);
  }
  // The head counts what V2 counts (tasks sent and drawings in sign-off); returned files are said apart in the tip.
  const tip = counts.back ? ` title="${esc(`我派出的任务与在审图纸；另有 ${counts.back} 个已退回的文件`)}"` : '';
  return `<section class="home-panel hm6-panel hm6-waiting${hm6Fold('waiting')}" id="hm6-waiting" aria-label="等别人处理"><header class="home-head"><h2>等别人处理</h2><b class="hm6-count"${tip}>${counts.tasks + counts.drawings}</b><span class="hm6-grow"></span>${hm6FoldBtn('waiting')}</header>${tabs}<div class="hm6-panel-body"><ul class="wk-list hm6-wt-list is-${tab}">${rows.join('')}</ul>${more}</div></section>`;
}

/* ---------- 3. 项目进度 ----------
   V2's project strip (deskProjectStrip) for people who do not assign work: cover, name and the phase, the whole
   project's progress and the viewer's own, which file waits for whom, overdue tasks and the due date. A tile opens
   the project's quick look in place; Ctrl or Cmd and a click opens the project page. */
/* A progress figure is a whole percent: the server's average of several designers carries decimals that mean nothing. */
function hm6Meter(label, value){
  const text = value == null ? '未分配' : `${v6Pct(value)}%`;
  return `<span class="hm6-meter" title="${label} ${text}"><span class="hm6-meter-k">${label}</span><span class="pg${Number(value) >= 100 ? ' is-full' : ''}" aria-hidden="true"><i style="width:${Math.max(0, Math.min(100, Number(value) || 0))}%"></i></span><b${value == null ? ' class="is-none"' : ''}>${text}</b></span>`;
}
/* V2's note under the meters (deskFlowNote), the same facts said as one plain sentence: which file waits for whom
   and for what, else what is still to deliver, else how many designers are in production. */
const HM6_VERB = {checking:'标准化', reviewing:'审核', approving:'批准', awaiting_stamp:'盖章'};
function hm6Note(p, info){
  if(p.status === 'closed') return '';
  const f = info.waiting[0], more = info.waiting.length - 1;
  const tail = more > 0 ? `另有 ${more} 个文件在审签` : '';
  if(f){
    const name = fileCategoryName(f.category);
    const head = f.stage === 'returned' ? `${name}已退回，等你修改` : f.handler_id != null && HM6_VERB[f.stage] ? `${name}等 ${memberName(f.handler_id)} ${HM6_VERB[f.stage]}` : `${name}：${stageLabel(f)}`;
    return [head, tail];
  }
  if(!info.assigned) return ['等待分配设计人员'];
  const parts = p.progress_parts, mine = p.progress_basis === 'designer';
  const cards = (mine ? p.production_ready?.[state.user.id] : info.ready === info.assigned) ? productionCards : prepCards;
  const remaining = parts && cards.filter(([key]) => parts[key] < (assignmentProgressCategories.find(([k]) => k === key)?.[2] ?? 0));
  if(remaining?.length) return [`下一项交付：${remaining[0][1]}`, remaining.length > 1 ? `之后还有 ${remaining.length - 1} 项` : ''];
  return [info.ready === info.assigned ? `${info.assigned} 位设计人员都已进入生产` : `${info.assigned} 位设计人员中 ${info.ready} 位已进入生产`];
}
// The phase as a tag: V2's long "准备与生产并行" is said in two words.
const HM6_PHASE = {'准备与生产并行':'准备与生产'};
function hm6Tile(p, late){
  const info = deskDesignProgress(p), note = hm6Note(p, info).filter(Boolean), mine = v6PersonPct(p, state.user.id);
  const tip = [p.name, p.code].filter(Boolean).join(' · ');
  // The project's own due date: red "逾期 N 天" once it has passed and the project is not finished, the date otherwise.
  const due = String(p.due_at || '').slice(0, 10), gone = due && due < todayDate() && v6ProjectPct(p) < 100;
  const dueText = !due ? '<span class="hm6-tile-due">未设截止</span>' : gone ? `<span class="hm6-tile-due is-late" title="截止 ${esc(due)}">交付逾期 ${-hm6DaysTo(due)} 天</span>` : `<span class="hm6-tile-due" title="截止 ${esc(due)}">截止 ${esc(hm6ShortDay(due))}</span>`;
  // What waits on others is listed in "等别人处理"; the tile keeps the figures and the date.
  const noteHtml = '';
  return `<li><a class="hm6-tile" href="#projects/detail/${p.id}" data-hm6-peek="${p.id}" title="${esc(tip)}">${hm6Cover(p, 'hm6-tile-cv')}<span class="hm6-tile-body"><span class="hm6-tile-head"><strong>${esc(p.name)}</strong><span class="tag gray">${esc(HM6_PHASE[info.phase] || info.phase)}</span></span><span class="hm6-meters">${hm6Meter('项目整体', v6ProjectPct(p))}${hm6Meter('我的进度', mine)}</span>${noteHtml}<span class="hm6-tile-foot">${late ? `<span class="hm6-tile-late">${late} 条任务逾期</span>` : ''}${dueText}</span></span></a></li>`;
}
function hm6Tiles(limit = 6){
  const late = new Map();
  for(const t of state.tasks) if(isLate(t)) late.set(t.project_id, (late.get(t.project_id) || 0) + 1);
  // V2's order: past the due date first, then projects with overdue tasks, then by due date and recent activity.
  const today = todayDate(), priority = p => Number(Boolean(p.due_at) && p.due_at < today) * 2 + Number(late.has(p.id));
  const items = deckProjects().filter(p => p.status !== 'closed').sort((a, b) => priority(b) - priority(a) || String(a.due_at || '9999').localeCompare(String(b.due_at || '9999')) || byRecent(a, b));
  const head = `<header class="hm6-h"><h2 title="设计准备 40% · 设计生产 60%">项目进度</h2><b class="hm6-count">${items.length}</b><span class="hm6-grow"></span><a class="hm6-link" href="#projects">${items.length > limit ? `全部 ${items.length} 个项目` : '全部项目'}${icon('chevron')}</a>${hm6FoldBtn('tiles')}</header>`;
  // Rows stay full: three or six tiles sit three to a row, other counts two to a row with an odd last tile widened.
  const n = Math.min(items.length, limit), cols = n % 3 === 0 ? ' is-3' : n % 2 ? ' is-odd' : '';
  const body = items.length ? `<ul class="hm6-tiles${cols}">${items.slice(0, limit).map(p => hm6Tile(p, late.get(p.id) || 0)).join('')}</ul>` : `<div class="hm6-plain">${hm6Hq('folder', '暂无进行中的项目', '有人给你派发任务，或者把你设为审签人之后，项目会出现在这里。')}</div>`;
  return `<section class="hm6-sec${hm6Fold('tiles')}" aria-label="项目进度">${head}${body}</section>`;
}

/* ---------- 4. 截止日历 ----------
   V2's two weeks (homeCalendar): tasks, project due dates and personal tasks by day, two a day and "+N", previous,
   today and next. Entries are version 59's quiet calendar entries: a task is a dot in its state colour, a project
   due date has the folder mark and a personal task the clock. */
function hm6Tone(t){return t.status === 'done' ? 'done' : isLate(t) ? 'late' : t.status === 'progress' ? 'run' : 'plan';}
/* Every entry knows its project and state, for the day's list. An overdue entry is red whatever it is: a task, a
   personal task or a project due date that has passed. */
function hm6CalDays(){
  const days = new Map(), today = todayDate(), o = hm6CalPrefs(), me = state.user.id;
  const push = (due, entry) => {const key = String(due).slice(0, 10); if(!days.has(key)) days.set(key, []); days.get(key).push(entry);};
  const lateBy = due => `逾期 ${-hm6DaysTo(String(due).slice(0, 10))} 天`;
  for(const t of state.tasks.map(hm6Dated)) if(t.due_at && t.status !== 'done' && (o.scope === 'all' || t.assignee_id === me)){
    const tone = hm6Tone(t), status = tone === 'late' ? lateBy(t.due_at) : !t.received_at ? '未签收' : taskStatus[t.status]?.[0] || '';
    push(t.due_at, {action:'task', id:t.id, title:hm6Title(t), tone, symbol:'', kind:'项目任务', where:projectName(t.project_id), status});
  }
  if(o.deadlines) for(const p of state.projects) if(p.due_at && p.status !== 'closed'){
    const late = String(p.due_at).slice(0, 10) < today && v6ProjectPct(p) < 100;
    push(p.due_at, {action:'view-hm6-project', id:p.id, title:p.name, tone:late ? 'late' : 'mile', symbol:'folder', kind:'项目截止', where:p.code || '', status:late ? lateBy(p.due_at) : `${v6ProjectPct(p)}%`});
  }
  if(o.personal) for(const t of myPersonalTasks()) if(t.due_at && t.status !== 'done'){
    const late = isLate(t);
    push(t.due_at, {action:'personal', id:t.id, title:t.title, tone:late ? 'late' : 'own', symbol:'clock', kind:'个人任务', where:'', status:late ? lateBy(t.due_at) : taskStatus[t.status]?.[0] || ''});
  }
  // Overdue entries first in a day: a cell holds two, and those are the ones to see.
  for(const list of days.values()) list.sort((a, b) => Number(b.tone === 'late') - Number(a.tone === 'late'));
  return days;
}
function hm6CalItem(e){
  return `<button type="button" class="cal-item ${e.tone}" data-action="${e.action}" data-id="${e.id}" title="${esc(e.title)} · ${e.kind}">${e.symbol ? icon(e.symbol) : ''}<span class="ci-t">${esc(e.title)}</span></button>`;
}
/* The day's list, in place under the day (V2 opens a dialog): each entry with its kind, project and state. */
function hm6CalPop(key, list, col){
  const day = new Date(hm6Date(key)), head = `${hm6ShortDay(key)} 周${'日一二三四五六'[day.getDay()]}`;
  const row = e => `<li><button type="button" class="hm6-pop-row" data-action="${e.action}" data-id="${e.id}"><i class="hm6-pop-mark is-${e.tone}" aria-hidden="true">${e.symbol ? icon(e.symbol) : ''}</i><span class="hm6-pop-t"><span class="hm6-pop-title">${esc(e.title)}</span><span class="hm6-pop-sub">${hm6Subs([e.kind, e.where, e.status ? {html:`<span class="${e.tone === 'late' ? 'is-late' : ''}">${esc(e.status)}</span>`} : ''])}</span></span></button></li>`;
  return `<div class="hm6-pop${col > 3 ? ' is-left' : ''}" role="dialog" aria-label="${esc(key)} 截止事项"><div class="hm6-pop-head"><strong>${head}</strong><span class="hm6-n">${list.length} 项截止</span><span class="hm6-grow"></span><button type="button" class="button icon compact" data-action="view-hm6-day" data-id="" aria-label="关闭" title="关闭">${icon('close')}</button></div><ul class="hm6-pop-list">${list.map(row).join('')}</ul></div>`;
}
function hm6CalBody(){
  const o = hm6CalPrefs(), span = 7 * o.weeks;
  const now = new Date(), start = new Date(now.getFullYear(), now.getMonth(), now.getDate() - (now.getDay() + 6) % 7 + span * homeView.weeks);
  const days = hm6CalDays(), todayKey = todayDate();
  let cells = '';
  for(let i = 0; i < span; i++){
    if(!o.rest && i % 7 > 4) continue;
    const d = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i), key = boardKey(d), list = days.get(key) || [];
    const shown = list.slice(0, 2), open = hm6Home.day === key && list.length;
    // The first cell of a week and the first of a month carry the month (12-07, the product's date format); the others the day only.
    const label = i % 7 === 0 || d.getDate() === 1 ? key.slice(5) : `${d.getDate()}`;
    const more = list.length > shown.length ? `<button type="button" class="cal-more" data-action="view-hm6-day" data-id="${key}" aria-expanded="${Boolean(open)}" aria-label="${key}，${list.length} 项截止">+${list.length - shown.length}</button>` : '';
    // In a narrow calendar a day shows a dot per kind and its count; the count opens the day's list.
    const tones = [...new Set(list.map(e => e.tone))].slice(0, 3).map(t => `<i class="hm6-cd is-${t}"></i>`).join('');
    const compact = list.length ? `<button type="button" class="hm6-cal-n" data-action="view-hm6-day" data-id="${key}" aria-expanded="${Boolean(open)}" aria-label="${key}，${list.length} 项截止">${tones}<b>${list.length}</b></button>` : '';
    cells += `<div class="hw-cell${key === todayKey ? ' today' : ''}${key < todayKey ? ' past' : ''}${i % 7 > 4 ? ' rest' : ''}${open ? ' is-open' : ''}"><span class="cal-num">${label}</span>${shown.map(hm6CalItem).join('')}${more}${compact}${open ? hm6CalPop(key, list, i % 7) : ''}</div>`;
  }
  const move = (n, label, cls = '') => `<button type="button" class="button icon compact${cls}" data-action="view-hm6-weeks" data-id="${n}" aria-label="${label}" title="${label}">${icon('chevron')}</button>`;
  const back = o.weeks === 2 ? '前两周' : `前 ${o.weeks} 周`, ahead = o.weeks === 2 ? '后两周' : `后 ${o.weeks} 周`;
  return `<header class="home-head"><h2>截止日历</h2><span class="hm6-grow"></span>${hm6AlarmBtn()}${hm6CalMenu()}<span class="hm6-nav">${move(-1, back, ' is-prev')}<button type="button" class="button compact" data-action="view-hm6-weeks" data-id="0">今天</button>${move(1, ahead)}</span>${hm6FoldBtn('cal')}</header><div class="hw-week" aria-hidden="true">${[...(o.rest ? '一二三四五六日' : '一二三四五')].map(d => `<span>周${d}</span>`).join('')}</div><div class="hw-grid">${cells}</div>`;
}
function hm6Calendar(){const o = hm6CalPrefs(); return `<section class="home-panel hw hm6-cal${o.rest ? '' : ' no-rest'}${hm6Fold('cal')}" id="home-calendar" aria-label="截止日历">${hm6CalBody()}</section>`;}

/* ---------- 5. 流程状态分析 ----------
   V2's analysis (deskProjectAnalytics) for people who assign work, in V2's order: the four project groups; the open
   design steps of the two phases by date state beside the steps where overdue work collects; on-time delivery by
   designer; how it is counted. The figures are V2's own (deskWorkflowAnalysis in overview.js, unchanged): one node
   per WBS row and step (per designer and step without a WBS), active projects only for the groups and the phases,
   every designer with a step for the table, closed projects too for the on-time rate. A project's group is its most
   urgent state, so the four groups add up to the active projects. This file only reshapes them for drawing. */
const hm6Memo = {state:null, day:'', value:null};
function hm6SoonEnd(){const end = new Date(); end.setDate(end.getDate() + 7); return boardKey(end);}
function hm6Analysis(){
  if(hm6Memo.state === state && hm6Memo.day === todayDate() && hm6Memo.value) return hm6Memo.value;
  // The shared figures (v60-model.js v6Flow: V2's deskWorkflowAnalysis with each designer's open, due-soon and
  // undated nodes), so the Projects page, Team schedule, project page and Members count exactly what Home counts.
  const a = v6Flow(), today = a.today;
  const byDue = (x, y) => String(x.due).localeCompare(String(y.due));
  const phases = {};
  for(const [key, ph] of Object.entries(a.phaseStatus)) phases[key] = {label:ph.label, open:ph.total, ...ph.counts};
  const rows = a.active.map(row => {
    const step = node => node.key !== 'delivery', delivery = row.late.some(n => !step(n)) ? 'late' : row.soon.some(n => !step(n)) ? 'soon' : '';
    const next = row.nodes.filter(n => !n.complete && n.due && n.due >= today).sort(byDue)[0] || null;
    return {project:row.project, risk:row.risk, steps:row.assigned, delivery, next,
      lateNodes:row.late.filter(step).sort(byDue), soonNodes:row.soon.filter(step).sort(byDue), missingNodes:row.missing.filter(step)};
  });
  const value = {today, rows, phases, people:a.people, eligible:a.eligible, onTime:a.onTime, rate:a.rate};
  Object.assign(hm6Memo, {state, day:today, value});
  return value;
}
/* A step as a manager names it: the step, then its WBS row when there is one. */
// The step's name is put into English here when English is shown: inside a longer sentence the page's translation does not reach it.
// V2 shortens one step's name ("预请购"); Home writes every step in full.
const HM6_FULL = {'预请购':'预请购文件'};
function hm6Label(label){return HM6_FULL[label] || label;}
// A merged WBS code ("9.2.1^3") is said with v6Codes as "9.2.1 and 2 more" (round five, S5), in the shown language.
function hm6StepName(node){
  const full = hm6Label(node.label), label = window.I18N?.t ? I18N.t(full) : full;
  if(!node.code) return label;
  const codes = v6Codes(node.code), en = window.I18N?.lang?.() === 'en';
  const code = codes.length > 1 ? (en ? `${codes[0]} and ${codes.length - 1} more` : `${codes[0]} 另 ${codes.length - 1} 项`) : codes[0] || node.code;
  return `${label} (WBS ${code})`;
}
/* What a row or link opens: the step window where a step is named, else the project's quick look. */
function hm6StepAttrs(pid, key, owner){
  return key && key !== 'delivery' ? `data-action="view-hm6-step" data-id="${pid}" data-key="${esc(key)}"${owner ? ` data-who="${owner}"` : ''}` : `data-action="view-hm6-project" data-id="${pid}"`;
}
// V2's groups. V2 calls the third "已逾期", but a project is in it when any step is overdue or its delivery date has
// passed, not only when the project is late: the label says that (round five, S4).
const hm6Kinds = [['good', '流程良好'], ['soon', '7 天内到期'], ['late', '有逾期'], ['unplanned', '待分配 / 缺少排期']];
// The unit after a lone count: the same Chinese words with an invisible joiner, so that English can say "project".
const HM6_ONE = '个项目‍';
function hm6Cards(a, open){
  // 11 December 2026 (night), "Homepage need more style. this is so cliche": the four boxed figure cards are gone.
  // One sheet now: a single bar split by state (the proportion at a glance), and under it the four groups as
  // columns of one row, each with its figure, its name and the covers of its projects. A column still opens its list.
  const total = a.rows.length, of = k => a.rows.filter(row => row.risk === k);
  const order = ['late', 'soon', 'unplanned', 'good'], label = k => hm6Kinds.find(([key]) => key === k)[1];
  const bar = total ? `<div class="hm6-st-bar" aria-hidden="true">${order.map(k => of(k).length ? `<i class="is-${k}" style="flex:${of(k).length}"></i>` : '').join('')}</div>` : '';
  const col = k => {
    const rows = of(k), c = rows.length, on = open === k, shown = rows.slice(0, c > 7 ? 6 : 7);
    const covers = c ? `<span class="hm6-sg-cv" aria-hidden="true">${shown.map(row => `<i class="pj-cv sm desk-thumb ${deskCover(row.project)}"></i>`).join('')}${c > shown.length ? `<em>+${c - shown.length}</em>` : ''}</span>` : '';
    return `<button type="button" class="hm6-sg is-${k}${c ? '' : ' is-zero'}${on ? ' is-on' : ''}" data-action="view-hm6-risk" data-id="${k}" aria-pressed="${on}" aria-controls="hm6-risk" title="${total ? Math.round(c * 100 / total) : 0}% 的进行中项目"><span class="hm6-sg-k"><i aria-hidden="true"></i><span>${label(k)}</span></span><span class="hm6-sg-n"><b>${c}</b><small>${c === 1 ? HM6_ONE : '个项目'}</small></span>${covers}</button>`;
  };
  return `<div class="hm6-st" role="group" aria-label="进行中项目的流程状态">${bar}<div class="hm6-st-cols">${order.map(col).join('')}</div></div>`;
}
/* The projects of the chosen group, in place under the four cards (V2 lists them in a dialog). Each row says in one
   line why the project is in the group: how many steps, and the earliest of them with its date. */
function hm6RiskList(a, key){
  if(!key) return '';
  const label = hm6Kinds.find(([k]) => k === key)[1];
  const rows = a.rows.filter(row => row.risk === key).sort((x, y) => y.lateNodes.length - x.lateNodes.length || y.soonNodes.length - x.soonNodes.length || x.project.name.localeCompare(y.project.name, 'zh-CN'));
  const row = item => {
    const p = item.project, due = String(p.due_at || '').slice(0, 10);
    const list = {late:item.lateNodes, soon:item.soonNodes, unplanned:item.missingNodes, good:item.next ? [item.next] : []}[key], first = list[0], n = list.length;
    let fig, note;
    if(key === 'late'){
      fig = n ? `<b class="is-late">${v6LateText(n)}</b>` : '<b class="is-late">交付已逾期</b>';
      note = first ? `最早一项：${hm6StepName(first)}，截止 ${hm6ShortDay(first.due)}` : `项目交付，截止 ${hm6ShortDay(due)}`;
    }else if(key === 'soon'){
      fig = n ? `<b class="is-soon">${n} 个节点临期</b>` : '<b class="is-soon">交付临期</b>';
      note = first ? `最近一项：${hm6StepName(first)}，截止 ${hm6ShortDay(first.due)}` : `项目交付，截止 ${hm6ShortDay(due)}`;
    }else if(key === 'unplanned'){
      fig = n ? `<b>${n} 个节点未排期</b>` : '<b>未分配</b>';
      note = first ? `首个未排期：${hm6StepName(first)}` : '尚未分配设计人员';
    }else{
      fig = '<b class="is-quiet">流程正常</b>';
      note = first ? `下一个截止：${hm6StepName(first)}，${hm6ShortDay(first.due)}` : '未完成节点均已排期';
    }
    const open = first ? hm6StepAttrs(p.id, first.key, first.owner) : hm6StepAttrs(p.id, '', null);
    // A delivery date that has passed is a mark of its own, so a project late as a whole is told from one with late steps.
    const gone = due && !item.lateNodes.length ? '' : due && due < a.today && key === 'late' ? {html:`<span class="is-late">交付已过 ${-hm6DaysTo(due)} 天</span>`} : '';
    const faces = typeof v6Faces === 'function' ? v6Faces(list.map(node => node.owner), 3) : '';
    // A table row: the project, the step that put it in this group, that step's date, who holds it, the count.
    const day = first?.due ? hm6ShortDay(first.due) : due ? hm6ShortDay(due) : '';
    const step = first ? hm6StepName(first) : key === 'unplanned' ? '未分配' : '项目交付';
    return `<li><button type="button" class="hm6-rr" ${open}><span class="hm6-rr-p"><span class="cv hm6-pc-cv ${deskCover(p)}" aria-hidden="true"></span><span class="hm6-rr-nm"><span class="hm6-rr-name">${esc(p.name)}</span><small>${esc(p.code || '')}</small></span></span><span class="hm6-rr-step">${esc(step)}</span><span class="hm6-rr-d${key === 'late' ? ' is-late' : ''}">${day ? esc(day) : '<span class="tk6-none">-</span>'}</span><span class="hm6-rr-who">${faces}</span><span class="hm6-rr-fig">${fig}</span></button></li>`;
  };
  const stepHead = {late:'最早逾期节点', soon:'最近到期节点', unplanned:'首个未排期节点', good:'下一个节点'}[key];
  const thead = `<div class="hm6-rr hm6-rr-h" aria-hidden="true"><span>项目</span><span>${stepHead}</span><span>截止</span><span>设计人员</span><span></span></div>`;
  // Six cards fill two rows of three; the rest stay behind "其余 N 个项目".
  const cap = 5, all = hm6Home.more.has('risk') || rows.length <= cap, shown = all ? rows : rows.slice(0, cap);
  const body = rows.length ? `${thead}<ul class="hm6-rrs">${shown.map(row).join('')}</ul>${rows.length > shown.length ? hm6More('risk', 0, `其余 ${rows.length - shown.length} 个项目`) : ''}` : `<div class="hm6-plain">${hm6Hq('check', '当前没有此类项目')}</div>`;
  return `<div class="hm6-risk is-${key}" id="hm6-risk" role="region" aria-label="${label}">${body}</div>`;
}
/* 设计节点状态: V2's matrix, the two phases as rows, the four date states as columns, each a figure over its share;
   the column head carries the state's total, as V2's does. Only overdue (red) and due soon (amber) carry a colour:
   a dated step is neutral, a step with no date grey. */
const hm6States = [['late', '已逾期'], ['soon', '7 天内到期'], ['planned', '已排期'], ['missing', '缺少排期']];
function hm6Steps(a){
  const phases = Object.values(a.phases), total = phases.reduce((sum, x) => sum + x.open, 0);
  const sum = k => phases.reduce((n, x) => n + x[k], 0);
  // V2 always shows the four states; a state with no step reads as a muted zero.
  const states = hm6States;
  // The head names the states on one line; each state's total, which V2's head carries, closes its column in a
  // "合计" row, so every figure of a column stands on one right edge.
  const head = `<div class="hm6-mx-row is-head" role="row"><span role="columnheader">阶段</span>${states.map(([k, label]) => `<span role="columnheader" class="hm6-mx-col"><i class="hm6-dot is-${k}" aria-hidden="true"></i><span>${label}</span></span>`).join('')}</div>`;
  const rows = phases.map(x => `<div class="hm6-mx-row" role="row"><span role="rowheader" class="hm6-mx-ph"><strong>${x.label}</strong><small>${x.open} 个未完成节点</small></span>${states.map(([k, label]) => {
    const n = x[k], share = x.open ? n * 100 / x.open : 0;
    return `<span role="cell" class="hm6-mx-c${n ? ` is-${k}` : ' is-zero'}" aria-label="${label} ${n}"><b>${n}</b>${n ? hm6Bar(share, k) : '<span class="hm6-bar is-none" aria-hidden="true"></span>'}</span>`;
  }).join('')}</div>`).join('');
  const foot = `<div class="hm6-mx-row is-sum" role="row"><span role="rowheader" class="hm6-mx-ph"><strong>合计</strong></span>${states.map(([k, label]) => `<span role="cell" class="hm6-mx-c${sum(k) ? '' : ' is-zero'}" aria-label="${label} ${sum(k)}"><b>${sum(k)}</b><span></span></span>`).join('')}</div>`;
  return `<section class="hm6-part${hm6Fold('steps')}" aria-label="设计节点状态"><header class="hm6-h"><h2>设计节点状态</h2><b class="hm6-count" title="${total} 个未完成节点">${total}</b><span class="hm6-grow"></span>${hm6FoldBtn('steps')}</header><div class="hm6-mx is-${states.length}" role="table" aria-label="设计准备与设计生产的未完成节点">${head}${rows}${foot}</div></section>`;
}
/* 逾期集中环节: the steps ranked by overdue count; a row unfolds the projects behind it, a project opens the step. */
function hm6Ranking(a){
  const stages = new Map();
  for(const row of a.rows) for(const node of row.lateNodes){
    if(!stages.has(node.key)) stages.set(node.key, {key:node.key, label:hm6Label(node.label), count:0, projects:new Map()});
    const stage = stages.get(node.key);
    stage.count++; stage.projects.set(row.project, (stage.projects.get(row.project) || 0) + 1);
  }
  const sorted = [...stages.values()].sort((x, y) => y.count - x.count || x.label.localeCompare(y.label, 'zh-CN'));
  const total = sorted.reduce((sum, stage) => sum + stage.count, 0);
  const head = `<header class="hm6-h"><h2>逾期集中环节</h2><b class="hm6-count" title="${total} 个逾期节点">${total}</b><span class="hm6-grow"></span>${hm6FoldBtn('ranks')}</header>`;
  if(!sorted.length) return `<section class="hm6-part${hm6Fold('ranks')}" aria-label="逾期集中环节">${head}<div class="hm6-plain">${hm6Hq('check', '当前没有逾期的设计节点')}</div></section>`;
  // A project under its step uses the step's columns: its count sits under the step's count, with the same unit.
  const item = stage => {
    const links = [...stage.projects].sort((x, y) => y[1] - x[1]).map(([p, count]) => `<li><button type="button" class="hm6-rank-p" ${hm6StepAttrs(p.id, stage.key, null)}>${hm6Cover(p, 'is-sm')}<span class="hm6-rank-pn" title="${esc(p.name)}">${esc(p.name)}</span><b>${count} 个节点</b><i aria-hidden="true"></i></button></li>`).join('');
    return `<li><details class="hm6-rank"><summary><span class="hm6-rank-k" title="${esc(stage.label)}">${esc(stage.label)}</span>${hm6Bar(100 * stage.count / sorted[0].count, 'late')}<b>${stage.count} 个节点</b>${icon('chevron')}</summary><ul>${links}</ul></details></li>`;
  };
  // Every step, as V2 lists them (nine at most).
  const cap = 5, shownSteps = hm6Home.more.has('ranks') || sorted.length <= cap + 1 ? sorted : sorted.slice(0, cap);
  return `<section class="hm6-part${hm6Fold('ranks')}" aria-label="逾期集中环节">${head}<ol class="hm6-ranks">${shownSteps.map(item).join('')}</ol>${sorted.length > shownSteps.length ? hm6More('ranks', 0, `其余 ${sorted.length - shownSteps.length} 个环节`) : ''}</section>`;
}
/* 人员流程表现: V2's summary band, then every designer: on-time rate with its sample, overdue steps now. */
function hm6People(a){
  const head = `<header class="hm6-h"><h2>人员流程表现</h2><b class="hm6-count" title="${a.people.length} 位设计人员">${a.people.length}</b><span class="hm6-grow"></span>${hm6FoldBtn('people')}</header>`;
  if(!a.people.length) return `<section class="hm6-sec hm6-box${hm6Fold('people')}" aria-label="人员流程表现">${head}<div class="hm6-plain">${hm6Hq('users', '暂无设计人员流程', '完成任务分配后，此处将显示人员按期率与当前逾期节点。')}</div></section>`;
  const lateDone = a.rate == null ? 0 : a.eligible - a.onTime;
  const arc = 'M12 64A52 52 0 0 1 116 64';
  // Round ends reach 3 units past a dash on this 100-unit arc, so each part stops 4 units short of the join.
  const okLen = a.rate == null ? 0 : lateDone ? Math.max(0, a.rate - 4) : a.rate, lateFrom = a.rate + 4, lateLen = lateDone ? Math.max(0.5, 100 - a.rate - 4) : 0;
  const band = a.rate == null
    ? `<div class="hm6-gauge is-none"><div class="hm6-g-dial"><svg viewBox="0 0 128 72" aria-hidden="true"><path class="hm6-g-track" d="${arc}" pathLength="100"/></svg><div class="hm6-g-c"><b class="is-zero">暂无样本</b><span>整体按期率</span></div></div></div>`
    : `<div class="hm6-gauge"><div class="hm6-g-dial"><svg viewBox="0 0 128 72" aria-hidden="true"><path class="hm6-g-track" d="${arc}" pathLength="100"/>${okLen > 0 ? `<path class="hm6-g-ok" d="${arc}" pathLength="100" stroke-dasharray="${okLen} 200" style="--hm6-len:${okLen}"/>` : ''}${lateLen > 0 ? `<path class="hm6-g-late" d="${arc}" pathLength="100" stroke-dasharray="${lateLen} 200" stroke-dashoffset="-${lateFrom}"/>` : ''}</svg><div class="hm6-g-c"><b>${a.rate}%</b><span>整体按期率</span></div></div><ul class="hm6-g-legend"><li><i class="hm6-dot is-good" aria-hidden="true"></i><span>按期完成</span><b>${a.onTime}</b></li><li><i class="hm6-dot is-late" aria-hidden="true"></i><span>延时完成</span><b${lateDone ? ' class="is-late"' : ''}>${lateDone}</b></li></ul></div>`;
  const rated = a.people.filter(who => who.rate != null), high = rated.length ? Math.max(...rated.map(who => who.rate)) : null, low = rated.length ? Math.min(...rated.map(who => who.rate)) : null;
  const maxLate = Math.max(1, ...a.people.map(who => who.late.length));
  const people = [...a.people].sort((x, y) => y.late.length - x.late.length || (x.rate ?? 101) - (y.rate ?? 101) || x.name.localeCompare(y.name, 'zh-CN'));
  // Seven columns: who; the rate's bar and figure; the sample; the overdue bar and figure; the follow-up mark. A bar
  // stands before its figure, so each head ends where its figure ends. Nothing is drawn for a zero or a missing rate.
  const row = who => {
    const m = member(who.id), n = who.late.length;
    const mark = who.rate == null || rated.length < 2 ? '' : high === low ? '<span class="hm6-tag">同率</span>' : who.rate === high ? '<span class="hm6-tag is-high">最高</span>' : who.rate === low ? '<span class="hm6-tag is-low">最低</span>' : '';
    const rate = who.rate == null ? '<span class="hm6-td-none">暂无样本</span>'
      : `<span class="hm6-td-bar">${hm6Bar(who.rate, 'good')}</span><b class="hm6-td-n">${who.rate}%</b><span class="hm6-td-s">${who.onTime}/${who.eligible}</span>`;
    // No overdue step: one quiet word across the bar and the figure, not a grey zero.
    const late = n ? `<span class="hm6-td-bar hm6-td-lb">${hm6Bar(n * 100 / maxLate, 'late')}</span><b class="hm6-td-n is-late">${n}</b>` : '<span class="hm6-td-ok">无逾期</span>';
    return `<li><button type="button" class="hm6-tr" data-action="home-person" data-id="${who.id}" title="查看 ${esc(who.name)} 的节点明细"><span class="hm6-td-who">${m ? avatar(m) : ''}<span class="hm6-td-nm"><span class="hm6-td-name">${esc(who.name)}</span>${mark}</span></span>${rate}${late}<span class="hm6-td-tag">${n >= 3 ? '<span class="hm6-tag is-pri">优先跟进</span>' : ''}</span></button></li>`;
  };
  // Every designer, as V2 lists them: the table is the record a manager reads through, not a preview.
  const cap = 5, shown = hm6Home.more.has('people') || people.length <= cap + 1 ? people : people.slice(0, cap);
  const table = `<div class="hm6-table" role="table" aria-label="设计人员按期率与当前逾期节点"><div class="hm6-th" role="row"><span role="columnheader">设计人员</span><span role="columnheader" class="hm6-th-rate">按期完成率</span><span role="columnheader" class="hm6-th-s">按期 / 完成</span><span role="columnheader" class="hm6-th-late">当前逾期节点</span><span role="columnheader" class="hm6-th-tag">跟进</span></div><ul class="hm6-tbody">${shown.map(row).join('')}</ul>${people.length > shown.length ? hm6More('people', 0, `其余 ${people.length - shown.length} 位设计人员`) : ''}</div>`;
  return `<section class="hm6-sec hm6-box${hm6Fold('people')}" aria-label="人员流程表现">${head}<div class="hm6-pp">${band}${table}</div>${hm6Method()}</section>`;
}
function hm6Method(){
  // 11 December 2026: the counting notes were paragraphs under a disclosure; the owner wants no such writing on Home.
  return '';
  return `<details class="hm6-method"><summary>${icon('chevron')}<span>统计口径</span></summary><div class="hm6-method-text"><p>节点：建有 WBS 的项目，每个 WBS 行的每个步骤算一个节点；其他项目，每位设计人员的每个步骤算一个。</p><p>四组项目：每个进行中项目只算一次，归入它最要紧的一组，依次为已逾期、7 天内到期、待分配或缺少排期、流程良好。</p><p>按期率：已完成且有计划截止日和完成日期的节点中，按期完成的比例。完成日期取文件的提交日期，没有时取文件最后一次流转的日期。</p><p>已关闭的项目只计入人员按期率。</p></div></details>`;
}
function hm6Proj(a = hm6Analysis()){
  const n = k => a.rows.filter(row => row.risk === k).length;
  // One group is always shown: the one the person chose, else the most urgent group that has projects.
  // 11 December 2026: no group opens by itself; the four figures are the summary, a click lists the projects.
  const open = hm6Kinds.some(([k]) => k === hm6Home.risk) ? hm6Home.risk : '';
  const head = `<header class="hm6-h"><h2>流程状态分析</h2><b class="hm6-count" title="${a.rows.length} 个进行中项目">${a.rows.length}</b><span class="hm6-grow"></span><a class="hm6-link" href="#projects">项目总表${icon('chevron')}</a>${hm6FoldBtn('proj')}</header>`;
  return `<section class="hm6-sec hm6-box hm6-projects${hm6Fold('proj')}" id="hm6-proj" aria-label="流程状态分析">${head}${hm6Cards(a, open)}${hm6RiskList(a, open)}</section>`;
}
function hm6Flow(){
  return `<div class="hm6-flow" id="hm6-flow">${hm6Proj()}${hm6Team()}</div>`;
}
/* V2's second and third blocks: the steps of both phases beside the steps with the most overdue, then the designers. */
function hm6Team(){
  const a = hm6Analysis();
  return `<div class="hm6-flow" id="hm6-team"><section class="hm6-box hm6-team" aria-label="设计节点状态"><div class="hm6-split">${hm6Steps(a)}${hm6Ranking(a)}</div></section>${hm6People(a)}</div>`;
}
/* One designer, in version 59's side panel. Top to bottom: who; one sentence of where they stand; the steps that
   need follow-up (overdue, then due in 7 days), by project; the finished steps by project, on time and late, quiet;
   one action, their schedule. A step row opens the step window. */
function hm6PersonBody(who){
  const recent = (x, y) => String(y.completedAt || '').localeCompare(String(x.completedAt || ''));
  const byDue = (x, y) => String(x.due).localeCompare(String(y.due));
  const late = [...who.late].sort(byDue), soon = [...who.soon].sort(byDue);
  const projectsOf = list => new Set(list.map(n => n.project.id)).size;
  // Three values; the lists below carry the detail.
  const story = `<div class="hm6-pn-stats"><span><b class="${late.length ? 'is-late' : 'is-zero'}">${late.length}</b><small>已逾期</small></span><span><b class="${soon.length ? '' : 'is-zero'}">${soon.length}</b><small>7 天内到期</small></span><span><b class="${who.rate == null ? 'is-zero' : ''}">${who.rate == null ? '-' : `${who.rate}%`}</b><small>按期完成率</small></span></div>`;
  // Steps grouped by project: the project once, then its steps. Five steps show, the rest in place.
  const group = (nodes, line) => {
    const by = new Map();
    for(const n of nodes){if(!by.has(n.project.id)) by.set(n.project.id, []); by.get(n.project.id).push(n);}
    let shown = 0;
    return [...by.values()].map(list => {
      const p = list[0].project, gone = shown >= HM6_CAP ? ' hidden data-hm6-rest' : '';
 // Every step carries its own date (a row without one read as undated).
      const rows = list.map(n => {
        const hide = shown++ >= HM6_CAP ? ' hidden data-hm6-rest' : '';
        const html = line(n);
        return `<li${hide}><button type="button" class="hm6-pn-row" ${hm6StepAttrs(p.id, n.key, n.owner)}><span class="hm6-pn-t" title="${esc(hm6StepName(n))}">${esc(hm6StepName(n))}</span>${html}</button></li>`;
      }).join('');
      return `<li class="hm6-pn-proj"${gone}><div class="hm6-pn-ph">${hm6Cover(p, 'is-sm')}<span title="${esc(p.name)}">${esc(p.name)}</span><b>${list.length} 个节点</b></div><ul>${rows}</ul></li>`;
    }).join('');
  };
  const block = (title, n, nodes, line, id) => {
    if(!nodes.length) return '';
    const more = n > HM6_CAP ? `<button type="button" class="hm6-more hm6-pn-more" data-action="view-hm6-pn-all" data-id="${id}">${icon('down')}<span>全部 ${n} 个</span></button>` : '';
    return `<section class="pk-block hm6-pn-block" data-hm6-block="${id}"><h3><span>${title}</span></h3><ul class="pk-list hm6-pn-list">${group(nodes, line)}</ul>${more}</section>`;
  };
  const dueLine = cls => n => `<span class="hm6-pn-d${cls}">${n.due ? `截止 ${esc(hm6ShortDay(n.due))}` : '未排期'}</span>`;
  const watch = block('逾期节点', late.length, late, dueLine(' is-late'), 'late') + block('7 天内到期', soon.length, soon, dueLine(' is-soon'), 'soon');
  const none = !late.length && !soon.length ? `<p class="hm6-pn-none">${who.open ? '没有逾期或 7 天内到期的节点。' : '这位设计人员现在没有未完成的节点。'}</p>` : '';
  // Finished steps: one list, latest first; a late finish is said in grey words, not in red.
  const done = [...who.completed].sort(recent);
  const doneLine = n => `<span class="hm6-pn-d">${n.onTime ? '' : '<span class="hm6-pn-lag">延时</span>'}${esc(hm6ShortDay(n.completedAt))}</span>`;
  const finished = block('已完成节点', done.length, done, doneLine, 'done');
  return `${story}${watch}${none}${finished}`;
}
function hm6Person(id){
  const who = hm6Analysis().people.find(row => row.id === Number(id)), m = member(Number(id));
  if(!who || !m) return showToast('人员数据已更新，请刷新页面。', true);
  const role = [roles[m.role]?.[0] || '', m.team || ''].filter(Boolean).map(esc).join(' · ');
  const footer = `<button type="button" class="button primary" data-action="view-hm6-schedule" data-id="${who.id}">${icon('calendar')}<span>查看人员排期</span></button>`;
  const body = hm6PersonBody(who);
  if(typeof pj6Panel === 'function') pj6Panel(m.name, body, {footer, key:`hm6:${who.id}`, before:avatar(m), after:`<span class="pj6-key"><span class="pk-code">${role}</span></span>`});
  else{openDialog(m.name, body, {footer}); dialog.classList.add('dk-peek');}
  dialog.classList.add('hm6-pn');
  hm6Grip();
}
/* The designer panel resizes like the step panel (v60-project.js): its left edge drags, arrow keys on the edge move
   it, and the width is the same account preference (pp6PanelW), so every side panel opened from Home has one width. */
function hm6PanelMax(){return Math.max(400, Math.min(880, window.innerWidth - 320));}
function hm6PanelSet(width, save){
  const w = Math.round(Math.min(hm6PanelMax(), Math.max(400, width)));
  dialog.style.width = `${w}px`;
  if(save) uiPrefSet('pp6PanelW', w);
}
function hm6Grip(){
  if(!dialog.classList.contains('dk-peek') || window.innerWidth < 760) return;
  const saved = Number(uiPref('pp6PanelW')) || 0;
  if(saved) hm6PanelSet(saved, false);
  dialog.insertAdjacentHTML('beforeend', '<div class="hm6-grip" role="separator" aria-orientation="vertical" tabindex="0" aria-label="拖动调整宽度" title="拖动调整宽度"></div>');
}
function hm6GripOff(){
  const grip = dialog?.querySelector(':scope > .hm6-grip');
  if(!grip) return;
  grip.remove(); dialog.style.width = ''; dialog.classList.remove('hm6-sizing');
}
{
  // Another window or panel in the same <dialog> starts without the grip and the width.
  const before = openDialog;
  openDialog = function(){hm6GripOff(); return before.apply(this, arguments);};
  dialog.addEventListener('close', hm6GripOff);
}
document.addEventListener('pointerdown', event => {
  const grip = event.target.closest?.('dialog > .hm6-grip');
  if(!grip || event.button !== 0) return;
  event.preventDefault();
  grip.setPointerCapture(event.pointerId);
  dialog.classList.add('hm6-sizing');
  const move = e => hm6PanelSet(window.innerWidth - e.clientX, false);
  const up = e => {grip.removeEventListener('pointermove', move); grip.removeEventListener('pointerup', up); grip.removeEventListener('pointercancel', up); dialog.classList.remove('hm6-sizing'); hm6PanelSet(window.innerWidth - e.clientX, true);};
  grip.addEventListener('pointermove', move); grip.addEventListener('pointerup', up); grip.addEventListener('pointercancel', up);
});
document.addEventListener('keydown', event => {
  if(!event.target.matches?.('dialog > .hm6-grip') || !['ArrowLeft', 'ArrowRight'].includes(event.key)) return;
  event.preventDefault();
  hm6PanelSet(dialog.getBoundingClientRect().width + (event.key === 'ArrowLeft' ? 24 : -24), true);
});

/* ---------- 6. Page, editor and saved layout ---------- */
// V2's section names stay; for a manager the key "projects" is the analysis and is named so in the editor.
function hm6SectionName(key){return key === 'projects' && canRootTask() ? '流程状态分析' : homeSections[key];}
function hm6Greeting(prefs, count, late){
  const now = new Date(), hour = now.getHours(), hello = hour < 5 ? '晚上好' : hour < 11 ? '上午好' : hour < 13 ? '中午好' : hour < 18 ? '下午好' : '晚上好';
  const cover = prefs.cover === 'auto' ? (hour >= 5 && hour < 11 ? 'wind' : hour >= 5 && hour < 16 ? 'coast' : hour >= 5 && hour < 19 ? 'solar' : 'city') : prefs.cover;
  // No sentence: the two figures a person opens Home for, large, on the cover. They lead to the list itself.
  const say = !prefs.say || !count ? '' : `<div class="hm6-hero" aria-label="待我处理"><a class="hm6-hf" href="#overview" data-hm6-jump="work"><b>${count}</b><span>待我处理</span></a>${late ? `<a class="hm6-hf is-late" href="#overview" data-hm6-jump="work"><b>${Math.min(late, count)}</b><span>已逾期</span></a>` : ''}</div>`;
  return `<header class="home-hello home-cover cv cv-${cover}"><div class="home-cover-text"><h1>${hello}，${esc(state.user.name)}</h1><p><span>${todayDate()}</span><span class="home-wk">周${'日一二三四五六'[now.getDay()]}</span></p></div>${say}<span class="cv-tools"><button type="button" class="cv-btn" data-action="home-settings">${icon('settings')}<span>编辑首页</span></button></span></header>`;
}
/* homeSpans() of custom.js: columns of the six-column edit grid. Two half-row blocks side by side share a row;
   "待我处理" and "等别人处理" are the wide and the narrow column. */
const hm6Wide = ['work'], hm6Narrow = ['waiting'];
function hm6Classic(a, b){return hm6Wide.includes(a) && hm6Narrow.includes(b) || hm6Narrow.includes(a) && hm6Wide.includes(b);}
function hm6Spans(keys, prefs){
  const out = [], half = key => prefs.width[key] === 'half';
  for(let i = 0; i < keys.length; i++){
    const key = keys[i], next = keys[i + 1];
    if(half(key) && next && half(next)){
      const classic = hm6Classic(key, next);
      out.push(classic ? (hm6Wide.includes(key) ? 4 : 2) : 3, classic ? (hm6Wide.includes(next) ? 4 : 2) : 3);
      i++;
    }else out.push(6);
  }
  return out;
}
/* A layout saved by an earlier round gave the analysis its own key "flow": it takes the place of "projects". */
function hm6Migrate(saved){
  if(!saved || !Array.isArray(saved.order) || !Array.isArray(saved.hidden)) return saved;
  let order = saved.order.filter(k => k !== 'team'), hidden = saved.hidden.filter(k => k !== 'team');
  if(order.includes('flow')){const swap = list => list.filter(k => k !== 'projects').map(k => k === 'flow' ? 'projects' : k); order = swap(order); hidden = swap(hidden);}
  return {...saved, order, hidden};
}
{
  const layoutBefore = homeLayout, saveBefore = saveHome;
  /* The layout V2 keeps in this browser also follows the account, so another device shows the same Home. */
  homeLayout = function(){
    const key = homeStorageKey(), remote = uiPref('hm6Home');
    let saved = remote && Array.isArray(remote.order) && Array.isArray(remote.hidden) ? remote : homeMemory.get(key);
    if(!saved) try{saved = JSON.parse(localStorage.getItem(key));}catch{/* The defaults then apply. */}
    if(saved) homeMemory.set(key, hm6Migrate(saved));
    return layoutBefore();
  };
  saveHome = function(layout){
    saveBefore(layout);
    uiPrefSet('hm6Home', layout);
  };

  homeSection = function(key, prefs, groups, count){
    switch(key){
      case 'projects': return canRootTask() ? hm6Flow() : hm6Tiles(prefs.tiles);
      case 'work': return hm6Work(groups, count);
      case 'waiting': return hm6Waiting();
      case 'calendar': return hm6Calendar();
      case 'oldInbox': return boardInbox();
      case 'month': return `<section id="op-calendar">${calendarContents()}</section>`;
      case 'deck': return `<section id="op-deck" tabindex="0" aria-label="项目卡片">${deckContents()}</section>`;
      case 'share': return shareCard();
      case 'clock': return clockCard();
      case 'shortcuts': return shortcutBar();
      default: return hm6Extra(key);
    }
  };

  /* homeSettingsHtml() of custom.js with V2's controls: order (drag or arrows), width, shown or hidden, tiles, cover, greeting line. */
  homeSettingsBody = function(prefs){
    const rows = prefs.order.map((key, i) => {
      const on = !prefs.hidden.includes(key), width = prefs.width[key] || 'full', name = hm6SectionName(key);
      const move = (dir, label, off) => `<button type="button" class="button icon compact" data-action="home-${dir}" data-id="${key}" aria-label="${label}：${name}" title="${label}"${off ? ' disabled' : ''}>${icon('down')}</button>`;
      return `<li class="sn-row hs-row hm6-set-row${on ? '' : ' is-off'}" data-home-key="${key}"><span class="sn-grip" data-home-grip="${key}" aria-hidden="true" title="拖动调整顺序">${icon('grip')}</span><span class="sn-name">${name}</span><span class="seg hs-w" role="group" aria-label="宽度：${name}">${[['full', '整行'], ['half', '半行']].map(([value, text]) => `<button type="button" data-action="home-${value}" data-id="${key}" aria-pressed="${width === value}">${text}</button>`).join('')}</span><span class="sn-move">${move('up', '上移', i === 0)}${move('down', '下移', i === prefs.order.length - 1)}</span><label class="sn-switch"><input type="checkbox" data-home-visible="${key}" aria-label="在首页显示：${name}"${on ? ' checked' : ''}><span>显示</span></label></li>`;
    }).join('');
    const tiles = canRootTask() ? '' : `<div class="hs-opt"><span>项目卡片</span><div class="seg" role="group" aria-label="项目卡片数量">${[3, 6, 9].map(n => `<button type="button" data-action="home-tiles" data-id="${n}" aria-pressed="${n === prefs.tiles}">${n} 张</button>`).join('')}</div></div>`;
    const covers = Object.entries(homeGallery).map(([k, v]) => option(k, v, prefs.cover)).join('');
    return `<div class="home-editor sn hs-set"><p class="sn-hint">相邻的两个半行栏目并排显示。设置跟随你的账号。</p><ul class="sn-list home-settings-list">${rows}</ul><div class="hs-opts">${tiles}<label class="hs-opt"><span>首页封面</span><select data-home-cover>${covers}</select></label><label class="hs-opt"><span>问候下面的一句话</span><input type="checkbox" data-home-say${prefs.say ? ' checked' : ''}></label></div></div>`;
  };

  /* overview(): the banner, then the sections in the person's order, 32 px apart. Two half-row sections share a row:
     "待我处理" and "等别人处理" as the wide and the narrow column, on the same two-to-one grid as the analysis. */
  overview = function(){
    const prefs = homeLayout(), groups = hm6Groups(), count = hm6WorkCount(groups), editing = homeView.editing;
    const late = hm6LateCount(groups);
    if(!editing){queueMicrotask(hm6LoadBack); requestAnimationFrame(hm6Fit);}
    const shown = prefs.order.filter(key => !prefs.hidden.includes(key)).map(key => [key, homeSection(key, prefs, groups, count)]).filter(([, html]) => html || editing);
    const wrap = (key, html) => legacyHomeKeys.includes(key) ? `<div class="home-legacy op-grid">${html}</div>` : html;
    const half = key => prefs.width[key] === 'half';
    let body = '';
    if(editing){
      // Editing: every section is a card of limited height on a six-column grid, with Remove at one corner and the width at the other.
      const spans = hm6Spans(shown.map(([key]) => key), prefs);
      body = shown.map(([key, html], i) => `<div class="hs hs-${key}" data-home-key="${key}" style="grid-column:span ${spans[i]}" aria-label="${hm6SectionName(key)}"><button type="button" class="hs-x" data-action="home-hide" data-id="${key}" aria-label="移除：${hm6SectionName(key)}" title="移除">${icon('minus')}</button><span class="hm6-hs-grip" data-home-grip="${key}" title="拖动调整顺序" aria-hidden="true">${icon('grip')}<span>拖动</span></span><button type="button" class="hs-size" data-action="home-${half(key) ? 'full' : 'half'}" data-id="${key}" title="${half(key) ? '改成占一整行' : '改成占半行'}">${half(key) ? '半行' : '整行'}</button><div class="hs-body" inert>${html ? wrap(key, html) : `<div class="hs-empty">${icon('check')}<span><b>${hm6SectionName(key)}</b>：现在没有内容</span></div>`}</div></div>`).join('');
      requestAnimationFrame(() => {for(const box of document.querySelectorAll('.home-flow.is-editing .hs-body')) box.classList.toggle('is-clipped', box.scrollHeight > box.clientHeight + 2);});
    }else{
      const block = ([key, html]) => `<div class="hm6-blk hm6-blk-${key}" data-home-key="${key}">${wrap(key, html)}</div>`;
      for(let i = 0; i < shown.length; i++){
        const key = shown[i][0], next = shown[i + 1]?.[0];
        if(half(key) && next && half(next)){
          body += `<div class="hm6-pair${hm6Classic(key, next) ? (hm6Wide.includes(key) ? ' is-wide' : ' is-narrow') : ''}">${block(shown[i])}${block(shown[i + 1])}</div>`;
          i++;
        }else body += block(shown[i]);
      }
    }
    const off = prefs.order.filter(key => prefs.hidden.includes(key));
    const bar = editing ? `<div class="he-bar" role="region" aria-label="编辑首页"><span class="he-tip">${icon('grip')}<span>拖动手柄调整顺序。改动自动保存。</span></span><span class="he-acts">${btn('更多选项', 'home-settings')}${btn('恢复默认', 'home-reset')}${btn('完成编辑', 'home-done', {primary:true})}</span></div>` : '';
    const tray = editing && off.length ? `<div class="he-tray"><span class="he-k">可添加</span>${off.map(key => `<button type="button" class="he-add" data-action="home-add" data-id="${key}">${icon('plus')}<span>${hm6SectionName(key)}</span></button>`).join('')}</div>` : '';
    const none = !shown.length && !editing ? `<div class="hs-empty is-all">${icon('settings')}<span>首页上的栏目都已隐藏。</span><button type="button" class="button" data-action="home-settings">编辑首页</button></div>` : '';
    const entry = editing ? '' : `<div class="hm6-edit">${btn('编辑首页', 'home-settings', {icon:'settings', compact:true})}</div>`;
    return `<div id="ops-board" class="home hm6-home">${hm6Greeting(prefs, count, late)}${bar}${tray}<div class="home-flow${editing ? ' is-editing' : ' hm6-flowing'}">${body}${none}</div>${entry}</div>`;
  };

  /* V2's Home actions stay. A person opens in the side panel, a day's list as V2's dialog; finishing the edit returns to the foot button. */
  const actionBefore = homeAction;
  homeAction = function(button){
    const {action, id} = button.dataset;
    if(action === 'home-person') return hm6Person(id);
    if(action === 'home-date'){
      const list = hm6CalDays().get(id) || [];
      return openDialog(`${id} · 截止事项`, list.length ? `<ul class="cal-daylist">${list.map(e => `<li>${hm6CalItem(e)}</li>`).join('')}</ul>` : empty('当天没有截止事项'), {footer:btn('关闭', 'close')});
    }
    if(action === 'home-done'){
      homeView.editing = false; render();
      return root.querySelector('.hm6-edit .button')?.focus({preventScroll:true});
    }
    return actionBefore(button);
  };
}
/* V2's optional sections (overdue, due in 7 days, assigned by me, personal, links) as version 59's panels. */
function hm6Extra(key){
  const panel = (title, rows, tools = '') => `<section class="home-panel hm6-panel" aria-label="${title}"><header class="home-head"><h2>${title}</h2><b class="hm6-count">${rows.length}</b><span class="hm6-grow"></span>${tools || '<button type="button" class="text-button" data-action="home-tasks">全部任务</button>'}</header><div class="hm6-panel-body">${rows.length ? `<ul class="wk-list">${rows.slice(0, 6).join('')}</ul>` : hm6Hq('check', '现在没有内容')}</div></section>`;
  if(key === 'personal'){
    if(!Array.isArray(state.personal_tasks)) return '';
    const tasks = [...myPersonalTasks()].filter(t => t.status !== 'done').sort(byDue);
    return panel(homeSections.personal, tasks.map(t => hm6WorkRow('personal', t)), `<button type="button" class="button icon compact" data-action="new-personal" aria-label="新建个人任务" title="新建个人任务">${icon('plus')}</button>`);
  }
  if(key === 'links') return `<section class="home-panel hm6-panel" aria-label="快捷链接"><header class="home-head"><h2>快捷链接</h2></header><div class="hm6-links"><button type="button" class="button" data-action="home-tasks">任务</button><a class="button" href="#projects">项目</a>${[...toolboxTools].filter(([, t]) => !t.allowed || t.allowed()).map(([k, t]) => `<a class="button" href="#${k}">${esc(t.label)}</a>`).join('')}</div></section>`;
  const end = new Date(); end.setDate(end.getDate() + 7);
  const list = key === 'sent' ? state.tasks.filter(t => t.created_by === state.user.id && t.status !== 'done').map(hm6Dated).sort(byDue) : myOpenTasks().map(hm6Dated).filter(t => key === 'late' ? isLate(t) : t.due_at && !isLate(t) && t.due_at.slice(0, 10) <= boardKey(end));
  if(!list.length) return '';
  const row = key === 'sent' ? t => hm6WkRow(hm6Open('task', t), hm6Mark('task'), hm6Title(t), hm6Subs([t.received_at ? '' : {html:'<span class="wait">未签收</span>'}, projectName(t.project_id)]), hm6Due(t), hm6Face(t.assignee_id)) : t => hm6WorkRow('task', t);
  return panel(homeSections[key], list.map(row));
}

/* ---------- 7. Actions ---------- */
/* Panels that open in place over Home: the step window of the project page (v60-project.js) and the project's
   quick look of the Projects page (v60-projects.js). Without them the link goes to the page itself. */
function hm6OpenStep(pid, key, who){
  if(dialog.open) closeDialog();
  if(key && typeof window.pp6OpenStep === 'function' && window.pp6OpenStep(pid, who ? Number(who) : null, key) !== false) return;
  location.hash = `#projects/detail/${pid}/plan`;
}
function hm6Peek(pid){
  const p = project(pid);
  if(dialog.open && !dialog.classList.contains('dk-peek')) closeDialog();
  if(p && typeof pj6Peek === 'function'){
    try{pj6Peek(p); return;}catch(error){console.error(error);}
  }
  location.hash = `#projects/detail/${pid}`;
}
// A project tile is a link (it opens in a new tab with Ctrl or Cmd); a plain click opens the quick look instead.
document.addEventListener('click', event => {
  const tile = event.target.closest?.('a[data-hm6-peek]');
  if(!tile || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  event.preventDefault();
  event.stopPropagation();
  hm6Peek(Number(tile.dataset.hm6Peek));
}, true);
async function hm6Acknowledge(button, id){
  const uid = state.user.id;
  button.disabled = true;
  try{
    // The same call as the button in V2's task window.
    await api(`tasks/${encodeURIComponent(id)}/receive`, {method:'POST', body:{}});
    const next = await api('state');
    if(next.user.id !== uid || state?.user.id !== uid) return;
    state = next; render(); showToast('任务已签收');
  }catch(error){button.disabled = false; showToast(error.message, true);}
}
/* Redraws one part of Home in place and puts the focus back on the control that was used. */
function hm6Repaint(id, html, focus){
  const box = document.getElementById(id);
  if(!box) return render();
  box.outerHTML = html;
  if(id === 'hm6-waiting' || id === 'overview-tasks') hm6Fit();
  if(focus) document.getElementById(id)?.querySelector(focus)?.focus({preventScroll:true});
}
function hm6RepaintWork(focus){
  if(!state?.user || navPage() !== 'overview' || homeView.editing || !document.getElementById('overview-tasks')) return;
  const groups = hm6Groups(), count = hm6WorkCount(groups);
  hm6Repaint('overview-tasks', hm6Work(groups, count), focus);
  // The greeting counts the same list.
  const hello = document.querySelector('.hm6-home > .home-hello');
  if(hello) hello.outerHTML = hm6Greeting(homeLayout(), count, hm6LateCount(groups));
}
{
  const before = v60Action;
  v60Action = function(button, action, id){
    switch(action){
      case 'hm6-ack': hm6Acknowledge(button, id); return true;
      case 'hm6-move': {
        button.disabled = true;
        deskSetTaskStatus(button.dataset.kind, id, button.dataset.status).catch(error => showToast(error.message, true)).finally(() => {button.disabled = false;});
        return true;
      }
      case 'hm6-more': {
        // "其余 N 条": the rest of a list stays open for this visit; focus moves to the first row that was hidden.
        hm6Home.more.add(id);
        if(['risk', 'ranks', 'people'].includes(id)){
          const n = {risk:7, ranks:6, people:7}[id], sel = {risk:'.hm6-rows', ranks:'.hm6-ranks', people:'.hm6-tbody'}[id];
          const team = id !== 'risk';
          hm6Repaint(team ? 'hm6-team' : 'hm6-proj', team ? hm6Team() : hm6Proj(), `${sel}>li:nth-child(${n}) :is(button,summary)`);
        }else if(id === 'drawings' || id === 'given') hm6Repaint('hm6-waiting', hm6Waiting(), `.wk-list>li:nth-child(6) .wk-row`);
        else hm6RepaintWork(`.hm6-group[aria-label="${CSS.escape(id)}"] .wk-list>li:nth-child(4) .wk-row`);
        return true;
      }
      case 'hm6-risk': {
        // A tile shows its projects under the four tiles; one group is always shown.
        hm6Home.risk = hm6Home.risk === id ? '' : id;
        hm6Home.more.delete('risk');
        hm6Repaint('hm6-proj', hm6Proj(), `.hm6-gt[data-id="${id}"]`);
        return true;
      }
      case 'hm6-fold': {
        // In place, without a redraw: the head stays where it is and nothing else on Home moves or replays.
        const folds = new Set(hm6Folds()), folded = !folds.has(id);
        folded ? folds.add(id) : folds.delete(id);
        uiPrefSet('hm6Fold', [...folds]);
        button.closest(`[data-hm6-fold="${CSS.escape(id)}"]`)?.classList.toggle('is-folded', folded);
        button.outerHTML = hm6FoldBtn(id);
        document.querySelector(`.hm6-fold[data-id="${CSS.escape(id)}"]`)?.focus({preventScroll:true});
        if(id === 'work' || id === 'waiting') hm6Fit();
        return true;
      }
      case 'hm6-cal': {
        const o = hm6CalPrefs(), v = button.dataset.v;
        const next = {...o, [id]:id === 'weeks' ? Number(v) : id === 'scope' ? v : !o[id]};
        uiPrefSet('hm6Cal', next);
        if(id === 'weeks') homeView.weeks = 0;
        hm6Home.day = ''; hm6Home.calMenu = true;
        hm6Repaint('home-calendar', hm6Calendar(), `[data-action="view-hm6-cal"][data-id="${id}"]${v ? `[data-v="${CSS.escape(v)}"]` : ''}`);
        return true;
      }
      case 'hm6-cal-reset': {
        uiPrefSet('hm6Cal', null);
        homeView.weeks = 0; hm6Home.day = ''; hm6Home.calMenu = true;
        hm6Repaint('home-calendar', hm6Calendar(), '.hm6-cal-menu>summary');
        return true;
      }
      case 'hm6-weeks': {
        hm6Home.day = '';
        homeView.weeks = Number(id) ? homeView.weeks + Number(id) : 0;
        hm6Repaint('home-calendar', hm6Calendar(), `[data-action="view-hm6-weeks"][data-id="${id}"]`);
        return true;
      }
      case 'hm6-day': {
        // "+N" or the narrow count opens the day's list under the day; the same control or the close button folds it.
        hm6Home.day = id && hm6Home.day !== id ? id : '';
        hm6Repaint('home-calendar', hm6Calendar(), hm6Home.day ? '.hm6-pop .hm6-pop-row' : id ? `[data-action="view-hm6-day"][data-id="${id}"]` : '');
        return true;
      }
      case 'hm6-pn-all': {
        // "全部 N 个" in the designer panel shows the rest of that list in place.
        const box = button.closest('[data-hm6-block]');
        box?.querySelectorAll('[data-hm6-rest]').forEach(li => {li.hidden = false;});
        box?.querySelector('[data-hm6-rest] button')?.focus({preventScroll:true});
        button.remove();
        return true;
      }
      case 'hm6-schedule': {
        if(dialog.open) closeDialog();
        location.hash = `#projects/team/person/${Number(id)}`;
        return true;
      }
      case 'hm6-step': hm6OpenStep(Number(id), button.dataset.key, button.dataset.who); return true;
      case 'hm6-project': hm6Peek(Number(id)); return true;
    }
    return before(button, action, id);
  };
}
// V2 answers "等别人处理" tabs by drawing the whole page; here only that panel is drawn again.
{
  const before = homeAction;
  homeAction = function(button){
    if(button.dataset.action === 'home-wait' && document.getElementById('hm6-waiting')){
      homeView.waiting = button.dataset.id;
      hm6Repaint('hm6-waiting', hm6Waiting(), `[data-action="home-wait"][data-id="${button.dataset.id}"]`);
      return;
    }
    return before(button);
  };
}

// The cover's figures scroll to the list they count.
document.addEventListener('click', event => {
  const jump = event.target.closest?.('[data-hm6-jump]');
  if(!jump) return;
  event.preventDefault();
  document.getElementById('overview-tasks')?.scrollIntoView({behavior:'smooth', block:'start'});
});

// The reminder form's wheels: V2 labels them "时" and "分"; the shared dictionary reads "分" as a score ("points").
// Give the two wheels their own labels so English shows Hour and Minute.
if(typeof alarmWheel === 'function'){
  const hm6Wheel = alarmWheel;
  alarmWheel = (name, label, count, initial) => hm6Wheel(name, name === 'alarm_minute' ? '分钟数' : name === 'alarm_hour' ? '小时数' : label, count, initial);
}
