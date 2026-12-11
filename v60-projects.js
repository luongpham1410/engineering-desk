/* ============================================================================
   Engineering Desk, version 60: v60-projects.js. Loaded after v60-model.js.

   The Projects page (#projects), ported from version 59. V2 drew it with
   wbsPortfolio() for people who can assign root tasks and with
   listPage('projects') for everyone else. Both now give version 59's page:

     全部项目   one panel: search, status and total; the delivery chips and the
                view switch; then 表格 (the default: rows on the left, the
                selected project's summary docked on the right) or 甘特图.
     人员排期   one row per person, one bar per project.
     本地项目   V2's local project folders, for the people who had that tab.

   What V2's project list kept in a permanent detail card (the alert lists of a
   project, its design flows by designer) stands docked beside the table for the
   selected row (round three), and in the overlay side panel under 1000 px. What V2's "按设计人" list held opens in the same kind of panel
   from a person's name in 人员排期.

   Ported from version 59 (markup and class names kept, data from V2):
     projectListTable, dkProjGantt/dkProjTable switch   pj6Results
     planStrip (the "now" line)                         pj6Now
     dkProjTable                                         pj6Table
     dkProjGantt, dkProjSpan                             pj6Gantt
     dkTimeline, dkRange, dkScale, dkLanes, dkTextW      pj6Timeline, pj6Range, pj6Scale, pj6Lanes, pj6TextW
     wkPeopleProjects, wkPeopleView                      pj6PeopleProjects, pj6Team
     projectPeek, dkPeekDress and the side panel events  pj6Panel, pj6Peek, pj6Person
     coverBox, projectTile, pctBar, dueFact, quiet, who, dkFaces, dayOf ...

   wbsUI (V2's state object) stays the source of truth for query, status and
   the chosen chip, so V2's own listeners keep working:
     input  [data-wbs-query]       sets wbsUI.query and redraws #wb-results
     change [data-wb-filter]       sets wbsUI.status and renders
     click  [data-wbs="import"]    opens the plan sheet import
     click  [data-wbs="signal"]    (Home) sets wbsUI.filter and opens this page
   The chosen tab and view are saved for the person (pj6Tab, pj6View).

   Sections
     1. State, dates and small components
     2. Project facts: delivery signals, current step, people
     3. The page, tabs and the All projects panel
     4. The current step line
     5. Table
     6. Timeline (shared by the Gantt and the team schedule)
     7. Gantt
     8. Team schedule
     9. Side panel: project quick look and a person's work
    10. Actions and listeners
   ============================================================================ */

/* ---------- 1. State, dates and small components ---------- */
const pj6 = {user:null, tab:'all', view:'table', sel:0, tq:'', team:'', focus:'', mark:false, memo:null, closing:0, track:700,
  dock:true, dockW:320, tkey:''};
// The summary panel beside the table and the charts: open or closed and its width belong to the account.
const PJ6_DOCK_MIN = 320, PJ6_DOCK_MAX = 520;
// Round three: the Table (master and detail) is the default, then the Gantt. The cards moved to Home.
const pj6Views = [['table','表格','table'],['gantt','甘特图','gantt']];
const pj6Months = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
function pj6T(text){return window.I18N ? I18N.t(text) : text;}
function pj6En(){return Boolean(window.I18N && I18N.lang() === 'en');}
// English lists use a comma, Chinese ones 、.
function pj6Sep(){return pj6En() ? ', ' : '、';}
function pj6DayOf(value){
  const text = String(value);
  if(text.length <= 10){const [y, m, d] = text.split('-').map(Number); return new Date(y, m - 1, d);}
  const d = new Date(text);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate());
}
function pj6AddDays(date, n){return new Date(date.getFullYear(), date.getMonth(), date.getDate() + n);}
function pj6DayGap(a, b){return Math.round((b - a) / 864e5);}
function pj6DayKey(d){return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;}
function pj6ShortDay(value){const day = String(value).slice(0, 10); return day.slice(0, 4) === todayDate().slice(0, 4) ? day.slice(5) : day;}
function pj6DaysLeft(due){return pj6DayGap(pj6DayOf(todayDate()), pj6DayOf(String(due).slice(0, 10)));}
function pj6MonthName(key){
  const [y, m] = key.split('-').map(Number);
  return pj6En() ? `${pj6Months[m - 1]} ${y}` : `${y} 年 ${m} 月`;
}
// A project is shown by its cover: cls gives the size (pc-cover on a card, pj-cv as a small tile).
function pj6CoverBox(p, cls, inner = ''){return `<span class="cv ${cls} ${deskCover(p)}"${inner ? '' : ' aria-hidden="true"'}>${inner}</span>`;}
function pj6Tile(p){return pj6CoverBox(p, 'pj-cv');}
// Rounded as the project header rounds it (v60-project.js), so one project never shows 10% there and 9% here; an
// unfinished project never reads 100%.
// One rounding rule for every percent (v60-model.js v6Pct): rounded down, 100 only when done.
function pj6Pct(value){return v6Pct(value);}
// A person's figure in a project is V2's own (v60-model.js v6PersonPct), the one Home and the project page show.
function pj6PersonPctOf(p, id, local){const n = id ? v6PersonPct(p, id) : null; return n == null ? pj6Pct(local) : n;}
function pj6PctBar(percent, cls = ''){return `<span class="pg ${cls}${percent >= 100 ? ' is-full' : ''}" role="img" aria-label="进度 ${percent}%"><i style="width:${Math.max(0, Math.min(100, percent))}%"></i></span>`;}
function pj6DueFact(due, closed = false){
  if(!due) return '<span class="due">未设截止</span>';
  const left = pj6DaysLeft(due), day = esc(String(due).slice(0, 10));
  if(closed) return `<span class="due">${day}</span>`;
  if(left < 0) return `<span class="due late">逾期 ${-left} 天</span>`;
  return `<span class="due">${day}</span>${left <= 14 ? `<span class="due soon">${left ? `剩 ${left} 天` : '今天'}</span>` : ''}`;
}
// The delivery date with its label, and the days left or overdue after it (round five, third fix, 2B2).
function pj6DueSay(due, closed = false){
  if(!due) return '<span class="due">未设交付日期</span>';
  const left = pj6DaysLeft(due), day = pj6ShortDay(due);
  if(closed || left > 14) return `<span class="due">${esc(pj6T(`${day} 交付`))}</span>`;
  return `<span class="due${left < 0 ? ' late' : ' soon'}">${esc(pj6T(left < 0 ? `${day} 交付，已过 ${-left} 天` : left ? `${day} 交付，还有 ${left} 天` : `${day} 交付，就是今天`))}</span>`;
}
function pj6Quiet(symbol, title, text = '', extra = ''){return `<div class="hq"><span class="hq-ico">${icon(symbol)}</span><strong>${title}</strong>${text ? `<p>${text}</p>` : ''}${extra}</div>`;}
// A person's face and name; the name opens that person's work in the side panel.
function pj6Who(id){
  const m = member(id);
  if(!m) return `<span class="who"><span class="avatar" aria-hidden="true">?</span><span>${esc(memberName(id))}</span></span>`;
  return `<span class="who is-link" role="button" tabindex="0" data-action="view-pj6-person" data-id="${m.id}" title="查看 ${esc(m.name)} 的工作">${avatar(m)}<span>${esc(m.name)}</span></span>`;
}
// An 18 px face holds one Chinese character: the first one of the initials (two Latin letters still fit).
function pj6Mini(m){return avatar(m).replace(/>([^<]*)<\/span>$/, (all, text) => `>${/[\u2e80-\u9fff]/.test(text) ? Array.from(text)[0] : text}</span>`);}
function pj6Faces(list, max = 4){
  if(!list.length) return '<span class="muted">还没有人</span>';
  return `<span class="pc-faces dk-faces">${list.slice(0, max).map(m => `<span class="pc-face is-link" role="button" tabindex="-1" data-action="view-pj6-person" data-id="${m.id}" title="${esc(m.name)}">${avatar(m)}</span>`).join('')}${list.length > max ? `<span class="pc-more" title="${esc(list.slice(max).map(m => m.name).join(pj6Sep()))}">+${list.length - max}</span>` : ''}</span>`;
}
// A project whose figures cover only this person's own flows and tasks: one short mark, the reason in its title.
function pj6ShareMark(){return `<span class="dk-pt-state pj6-mine" title="${esc(pj6T('只统计你负责的流程和任务'))}">部分可见</span>`;}
// The saved choices belong to the account: read them again when another person signs in.
function pj6Sync(){
  const uid = state.user.id;
  if(pj6.user !== uid){
    const view = uiPref('pj6View');
    const width = Number(uiPref('pj6DockW')) || 320;
    Object.assign(pj6, {user:uid, tab:uiPref('pj6Tab') === 'team' ? 'team' : 'all', view:pj6Views.some(([key]) => key === view) ? view : 'table', tq:'', tkey:'',
      // A team lead's schedule opens on their own team; the other teams are one choice away.
      team:state.user.role === 'lead' && state.user.team ? state.user.team : '',
      dock:uiPref('pj6Dock') !== 'off', dockW:Math.min(PJ6_DOCK_MAX, Math.max(PJ6_DOCK_MIN, width)), last:''});
    // Closed projects shown or not is kept for the account (the Display menu and V2's status select).
    wbsUI.status = pj6Opt('pj6Display', 'closed', false) ? '' : 'active';
  }
  wbsUI.mode = 'projects';
  pj6FromRoute();
}

/* ---------- 1b. Routes ----------
   Every place on this page has its own address, so a reload or a shared link returns to it and the browser's Back
   walks through the places in the order visited:
     #projects/table            the table          #projects/table/12   with project 12's summary open
     #projects/gantt            the Gantt          #projects/gantt/12   the same, beside the Gantt
     #projects/team             team schedule      #projects/team/person/4, #projects/team/pp/4/12  with a panel open
   A tab, a view or a panel opened by the person adds a step to the history (Back closes the panel first); moving
   the selection from one project to the next replaces the step. Plain #projects (the sidebar) returns to the place
   the person left the page from, else to their saved tab and view. Leaving for a project remembers the scroll of
   the page and of the table, given back when the person returns. */
function pj6Route(){
  const {page, rest} = navRoute();
  return page === 'projects' && !['detail', 'matrix'].includes(rest[0]) ? rest : null;
}
function pj6FromRoute(){
  const rest = pj6Route();
  if(!rest) return;
  if(!rest.length){
    const tab = uiPref('pj6Tab') === 'team' ? 'team' : 'all';
    const back = pj6.last && pj6.last !== '#projects' ? pj6.last : pj6Hash({tab, dock:false, tkey:''});
    // The summary opens on the first project when the person keeps it open (the table picks that project).
    pj6.auto = !pj6.last && tab === 'all' && uiPref('pj6Dock') !== 'off' && pj6Wide();
    history.replaceState(history.state, '', `${location.pathname}${location.search}${back}`);
    return pj6FromRoute();
  }
  const [kind, a, b, c] = rest;
  if(kind === 'team'){
    pj6.tab = 'team';
    pj6.tkey = a === 'person' && /^\d+$/.test(b || '') ? `person:${b}` : a === 'pp' && /^\d+$/.test(b || '') && /^\d+$/.test(c || '') ? `pp:${b}:${c}` : '';
    return;
  }
  pj6.tab = 'all';
  if(pj6Views.some(([key]) => key === kind)) pj6.view = kind;
  pj6.dock = /^\d+$/.test(a || '');
  if(pj6.dock) pj6.sel = Number(a);
}
// The address of a place; the current one when nothing is given.
function pj6Hash({tab = pj6.tab, view = pj6.view, dock = pj6.dock, sel = pj6.sel, tkey = pj6.tkey} = {}){
  if(tab === 'team') return `#projects/team${tkey ? '/' + tkey.split(':').join('/') : ''}`;
  return `#projects/${view}${dock && sel ? '/' + sel : ''}`;
}
// The scroll of the page and of the table belong to the history step they were seen in.
function pj6Remember(){
  const box = document.querySelector('.pj6-page .pj6-pt>.table-scroll, .pj6-page .fp-ld-scroll');
  history.replaceState({...(history.state || {}), pj6Y:window.scrollY, pj6T:box?.scrollTop || 0}, '');
}
function pj6Go(push, panel = false){
  const url = `${location.pathname}${location.search}${pj6Hash()}`;
  if(`${location.pathname}${location.search}${location.hash}` === url) return;
  // The shell keeps a list of the addresses visited (v60.js, v6Hist) for its back links: keep it in step.
  const hist = typeof v6Hist === 'object' ? v6Hist : null;
  if(push){
    pj6Remember();
    if(hist){hist.at += 1; hist.list.length = hist.at;}
    history.pushState({...(hist ? {v6i:hist.at, v6s:0} : {}), pj6Panel:panel}, '', url);
  }
  else history.replaceState(history.state, '', url);
  if(hist){hist.list[hist.at] = location.hash; v6HistSave();}
  pj6.last = location.hash;
}
// After V2's own hashchange handler drew the page (and scrolled to the top), give back the scroll of this step.
window.addEventListener('hashchange', () => {
  if(!pj6Route() || typeof state === 'undefined' || !state?.user) return;
  pj6.last = location.hash;
  pj6.stale = true;
  const y = history.state?.pj6Y, t = history.state?.pj6T;
  if(y == null && t == null) return;
  requestAnimationFrame(() => {
    const box = document.querySelector('.pj6-page .pj6-pt>.table-scroll, .pj6-page .fp-ld-scroll');
    if(box && t) box.scrollTop = t;
    if(y) window.scrollTo({top:y, behavior:'instant'});
  });
});

/* ---------- 2. Project facts: delivery signals, current step, people ----------
   V2's wbsAlerts(p) lists what this person is sent, so an owner and a team lead
   saw different counts for one project. The server sends wbs_summary: the open
   steps of every flow, split into late, soon and missing. For a manager the
   count comes from there (one flow is the unit); the list still holds the items
   this person can see. People who are sent only their own rows get their own
   share, and the page says so. */
function pj6Alerts(p){return v6Signals(p);}
/* Round five, second pass: the chips and the overdue figures use Home's definitions (V2's deskWorkflowAnalysis in
   overview.js), so a project counted "Overdue" on Home is the one counted here, with the same number. Home's unit is
   one step of one WBS row (a designer's step in a project without WBS); a project's group is its most urgent state:
   overdue, due in 7 days, unassigned or not dated, on track. Closed and sign-off only projects have no group. */
// Round five, third pass: the one shared source (v60-model.js v6Flow, v6Late), as Home reads it.
function pj6RiskRow(p){return v6Flow().projects.get(p.id)?.row || null;}
// Overdue steps of a project, said in both units once: the steps (one designer's step, as the project header counts
// them) and the WBS flows behind them (one step of one WBS row, Home's unit).
function pj6LateFacts(row){
  if(!row) return {nodes:[], n:0, people:0, delivery:false};
  return v6Late(row.project);
}
// The project's overdue figure in the product's one wording (v6LateText), with the designers behind it.
function pj6LateText(e){return v6LateSay(e.p);}
function pj6Model(p){
  try{return typeof v6Model === 'function' ? v6Model(p) : null;}catch(error){console.error(error); return null;}
}
// Everything a card, a Gantt row and a table row say about one project. Kept until the data changes.
function pj6Info(p){
  const stamp = `${typeof scheduleChangeSequence === 'undefined' ? 0 : scheduleChangeSequence}|${todayDate()}`;
  if(!pj6.memo || pj6.memo.state !== state || pj6.memo.stamp !== stamp) pj6.memo = {state, stamp, map:new Map()};
  const hit = pj6.memo.map.get(p.id);
  if(hit && hit.p === p) return hit;
  const closed = p.status === 'closed', a = pj6Alerts(p), model = pj6Model(p), me = state.user.id;
  // The current step is the first open one; its person is the one who makes it late, else the first still working on it.
  let now = null;
  /* Round five, second pass: in a WBS project the current step is the first one with open WBS work. A team lead on the
     project record with no flow held "DFMEA" as current for weeks while every flow was further on. */
  const cur = closed || !model ? null : pj6Current(p, model);
  if(cur){
    const {step, open, kind} = cur, today = todayDate();
    // A step past its planned finish is overdue even while someone works on it (round five: it read "Due 11-18").
    const days = open.map(x => x.state === 'late' ? x.lateDue || x.due : x.due).filter(d => d && String(d).slice(0, 10) < today).map(d => String(d).slice(0, 10)).sort();
    const due = open.map(x => x.due).filter(Boolean).map(d => String(d).slice(0, 10)).sort()[0] || step.due;
    now = {step, kind, who:open.map(x => x.id).filter(Boolean), late:days.length ? -pj6DaysLeft(days[0]) : 0, due, lateDue:days[0] || ''};
  }
  // Round five, third fix: in a WBS project only people with a flow are designers (leads on the record are left out).
  const wbsRows = Boolean(p.wbs?.rows?.length);
  const people = closed || !model ? [] : model.people.filter(x => x.id && x.current && (!wbsRows || x.flows > 0))
    .sort((x, y) => v6Late(p, y.id).n - v6Late(p, x.id).n).map(x => member(x.id)).filter(Boolean);
  const mine = closed ? 0 : state.tasks.filter(t => t.project_id === p.id && taskMine(t) && t.status !== 'done').length + (model?.people.find(x => x.id === me)?.steps.filter(s => s.state !== 'done' && s.state !== 'waived').length || 0);
  const starts = [...(model ? model.phases.map(ph => ph.start) : []), p.kickoff_at].filter(Boolean).map(d => String(d).slice(0, 10)).sort();
  const ends = [p.due_at, ...(p.due_at || !model ? [] : model.phases.map(ph => ph.due))].filter(Boolean).map(d => String(d).slice(0, 10)).sort();
  const row = closed || p.review_only ? null : pj6RiskRow(p), lf = pj6LateFacts(row);
  const info = {p, a, model, closed, now, people, mine, pct:v6ProjectPct(p), late:lf.n, lf, risk:row?.risk || '', row,
    span:{start:starts[0] || String(p.created_at || '').slice(0, 10), end:ends.at(-1) || ''}};
  pj6.memo.map.set(p.id, info);
  return info;
}
// Which chips a project belongs to: V2's four delivery signals and version 59's "has my work".
// The people of a step who count: in a WBS project those with a flow (and the unassigned flows), else everyone.
function pj6Units(p, step){
  const wbs = Boolean(p.wbs?.rows?.length);
  return step.people.filter(x => !wbs || !x.id || x.flows?.length);
}
const pj6KindOrder = ['late', 'returned', 'review', 'progress', 'idle'];
function pj6OpenUnits(p, step){return pj6Units(p, step).filter(x => x.state !== 'done' && x.state !== 'waived').sort((x, y) => pj6KindOrder.indexOf(x.state) - pj6KindOrder.indexOf(y.state));}
function pj6Current(p, model){
  for(const ph of model.phases) for(const step of ph.steps){
    const open = pj6OpenUnits(p, step);
    if(open.length) return {step, open, kind:open[0].state};
  }
  return null;
}
// Overdue, due in 7 days and unassigned or not dated are Home's groups (one per project, its most urgent state).
const pj6Groups = {late:'late', soon:'soon', missing:'unplanned'};
function pj6Flag(e, key){return key === 'mine' ? e.mine > 0 : pj6Groups[key] ? e.risk === pj6Groups[key] : e.a.n[key] > 0;}
// Most urgent first: delivery date passed, then overdue steps, due soon, not dated, on track; closed last. Then by due date.
const pj6RiskOrder = ['late', 'soon', 'unplanned', 'good', ''];
function pj6Rank(e){return e.closed ? 9 : e.lf.delivery ? 0 : 1 + pj6RiskOrder.indexOf(e.risk);}
// V2's filter: status, then the query against name, code, WBS codes and people. People without the WBS list also match the description, as their old list did.
function pj6Entries(){
  const extra = canRootTask() ? () => [] : p => [p.description || ''];
  return state.projects.filter(p => !wbsUI.status || p.status === wbsUI.status).map(pj6Info)
    .filter(({p, model}) => matches(wbsUI.query, p.name, pj6T(p.name), p.code, ...(p.wbs?.rows || []).map(r => r.code), ...(model?.people || []).map(x => x.name), ...extra(p)));
}

/* ---------- 2b. Display menus (round six, message 9) ----------
   Version 59's display menu (v60.js v6DisplayDefine). All projects: the table's columns (Table), weekends on the
   time axis (Gantt) and closed projects (both). Team schedule: people with no open work, weekends and the number of
   weeks. Every choice is kept for the account; Reset to default clears it. "Closed projects" is the same choice as
   V2's status select (In progress or All statuses), so the two never disagree and the choice is remembered. */
const pj6Cols = [['now', '当前步骤'], ['who', '设计人'], ['pct', '进度'], ['ph', '阶段进度'], ['sig', '其他关注'], ['late', '逾期'], ['due', '交付日期']];
const pj6WeekOpts = [[4, '4'], [8, '8'], [12, '12'], [16, '16']];
function pj6Opt(key, pref, def){const saved = uiPref(key) || {}; return Object.hasOwn(saved, pref) ? saved[pref] : def;}
function pj6ColOn(key){return pj6Opt('pj6Display', `c_${key}`, true) !== false;}
function pj6AllMenu(){
  const sections = pj6.view === 'table'
    ? [{title:'显示的列', rows:pj6Cols.map(([key, label]) => ({type:'switch', pref:`c_${key}`, label, default:true}))}]
    : [{title:'时间轴', rows:[{type:'switch', pref:'rest', label:'周末', default:true}]}];
  sections.push({title:'还显示', rows:[{type:'switch', pref:'closed', label:'已关闭的项目', default:false}]});
  return v6DisplayMenu({key:'pj6Display', cls:'pj6-dm', sections, onChange(pref){
    if(pref === 'closed' || pref == null) wbsUI.status = pj6Opt('pj6Display', 'closed', false) ? '' : 'active';
    if(pref === 'closed' || pref == null){render(); return;}
    pj6.stale = true;
    pj6Redraw();
  }});
}
function pj6TeamMenu(){
  return v6DisplayMenu({key:'pj6TeamDisplay', cls:'pj6-dm', sections:[
    {rows:[{type:'seg', pref:'weeks', label:'显示几周', options:pj6WeekOpts, default:12}]},
    {title:'还显示', rows:[{type:'switch', pref:'idle', label:'没有未完成工作的人', default:true}, {type:'switch', pref:'rest', label:'周末', default:true}]}],
    onChange(){pj6.stale = true; pj6TeamRedraw();}});
}
function pj6Weeks(){const n = Number(pj6Opt('pj6TeamDisplay', 'weeks', 12)); return pj6WeekOpts.some(([w]) => w === n) ? n : 12;}
// V2's status select and the "Closed projects" switch are one choice: In progress hides them, All statuses shows them.
document.addEventListener('change', event => {
  const select = event.target;
  if(!select.matches?.('.pj6-page select[data-wb-filter="status"]') || select.value === 'closed') return;
  const next = {...(uiPref('pj6Display') || {})};
  if(select.value === '') next.closed = true; else delete next.closed;
  uiPrefSet('pj6Display', Object.keys(next).length ? next : null);
}, true);
/* Columns that wait for room (designers, phases, other signals; overdue beside the summary) are hidden by the
   table's width. Where the person has hidden other columns the room is theirs: a waiting column the person keeps on
   is shown again when it fits. A column that still has no room is marked in the menu. */
function pj6FitCols(){
  const table = document.querySelector('.pj6-page table.pj6-table');
  if(!table) return;
  const keys = pj6Cols.map(([key]) => key);
  table.classList.remove(...keys.map(key => `pj6-fit-${key}`));
  const box = table.closest('.pj6-pt'), th = key => table.querySelector(`th.pj6-h-${key}`);
  const shown = keys.filter(key => th(key) && getComputedStyle(th(key)).display !== 'none');
  const used = shown.reduce((sum, key) => sum + th(key).getBoundingClientRect().width, 0);
  let room = (box?.clientWidth || 0) - used - (table.closest('.pj6-md.is-open') ? 260 : 300);
  const wait = [], freed = keys.some(key => !pj6ColOn(key));
  for(const key of ['late', 'who', 'ph', 'sig']){
    const cell = th(key);
    if(!cell || shown.includes(key)) continue;
    const w = parseFloat(getComputedStyle(cell).width) || 120;
    if(freed && w <= room){table.classList.add(`pj6-fit-${key}`); room -= w;}
    else wait.push(key);
  }
  for(const sw of document.querySelectorAll('.pj6-page .pj6-dm .dp-sw[data-id^="c_"]')){
    const key = sw.dataset.id.slice(2), off = wait.includes(key);
    sw.classList.toggle('pj6-nofit', off);
    // No note beside the name (it read as an error): the row is dimmed and its tooltip says why.
    sw.querySelector('span').dataset.note = '';
    sw.title = off ? pj6T('表格不够宽，收起摘要或隐藏别的列后显示') : '';
  }
}

/* ---------- 3. The page, tabs and the All projects panel ---------- */
function pj6Page(){
  pj6Sync();
  const root = canRootTask(), local = !root && localDesk.tab === 'local';
  const tab = local ? 'local' : pj6.tab;
  const tabs = [['all','全部项目','view-pj6-tab'], ['team','人员排期','view-pj6-tab'], ...(root ? [] : [['local','本地项目','local-tab']])];
  const tabBar = `<div class="tabs project-lines pj6-tabs" aria-label="项目的看法">${tabs.map(([id, label, action]) => `<button type="button" data-action="${action}" data-id="${id}" aria-pressed="${tab === id}"><span>${label}</span></button>`).join('')}</div>`;
  let actions;
  if(local) actions = btn('储存位置', 'local-storage', {icon:'settings'});
  else if(isAdmin()) actions = `<button type="button" class="button" data-wbs="import" data-value="">${icon('upload')}导入计划表</button>${btn('新建项目', 'new-project', {icon:'plus', primary:true})}`;
  else actions = `<span class="pj6-note">项目由管理员新建</span>${!root && state.dispatch_requests?.length ? btn('跨组派工', 'board-dispatch', {icon:'task'}) : ''}`;
  const body = local ? localProjectsPage() : tab === 'team' ? pj6Team() : pj6All();
  return `<div class="pj6-page" data-pj6-tab="${tab}">${pageHead('项目', '', actions)}${tabBar}${body}${!root && tab === 'all' ? personalSection() : ''}</div>`;
}
function pj6All(){
  const hint = canRootTask() ? '搜索项目、WBS 或设计人' : '搜索项目编号、名称';
  const statuses = option('active', '进行中', wbsUI.status) + option('closed', '已关闭', wbsUI.status) + option('', '全部状态', wbsUI.status);
  // Round five, fourth fix (B28): the view switch and the summary switch stand in the search row, so the filter chips
  // have a row of their own and stay on one line. The results are drawn first: they settle the view and the panel.
  const results = wbsResults();
  return `<section class="panel" aria-label="项目列表"><div class="bar pj6-topbar"><div class="bar-left"><label class="search">${icon('search')}<input type="search" data-wbs-query value="${esc(wbsUI.query)}" aria-label="${hint}" placeholder="${hint}" autocomplete="off"></label><select class="filter" data-wb-filter="status" aria-label="按状态筛选">${statuses}</select></div><span class="bar-end" id="pj6-count" role="status" aria-live="polite"></span><div class="pj6-bar-end" id="pj6-vend">${pj6ViewEnd()}</div></div><div id="results-projects"><div id="wb-results">${results}</div></div></section>`;
}
function pj6ViewEnd(){
  const seg = `<div class="seg dk-pv" role="group" aria-label="显示方式">${pj6Views.map(([key, label, symbol]) => `<button type="button" data-action="view-pj6-view" data-id="${key}" aria-pressed="${pj6.view === key}" title="${label}">${icon(symbol)}<span>${label}</span></button>`).join('')}</div>`;
  // The summary panel can be closed and opened again from here; the table then takes the whole width.
  const toggle = `<button type="button" class="button icon pj6-dock-tg" data-action="view-pj6-dock" aria-pressed="${pj6.dock}" title="${pj6.dock ? '收起项目摘要' : '显示项目摘要'}" aria-label="项目摘要">${icon('sidebar')}</button>`;
  // As on Tasks and the plan: the view switch, then Display, then the panel switch at the end.
  return seg + pj6AllMenu() + toggle;
}
// The switches outside the results follow the view and the panel after every draw of the results.
function pj6VendSync(){
  const box = document.querySelector('.pj6-page #pj6-vend');
  if(!box) return;
  const html = pj6ViewEnd();
  if(box.dataset.html !== html){box.innerHTML = html; box.dataset.html = html;}
}
// Round six: the filter pills wrap (a scrolling row clipped focus rings); nothing to fade any more.
function pj6ChipsFade(){}
// The shared filter pill of v60.css (area 6), added beside ours once it exists.
const PJ6_PILL = ' v6-fpill';
// Replaces V2's wbsResults(): its input listener calls this by name while the person types.
function pj6Results(){
  const base = pj6Entries();
  // Home's names for its groups: the same words, the same counts.
  const names = {late:'有逾期', soon:'7 天内到期', missing:'待分配 / 缺少排期'};
  const options = [['', '全部'], ...Object.entries(wbsSignals).map(([key, [label]]) => [key, names[key] || label]), ['mine', '有我的工作']];
  const counts = Object.fromEntries(options.map(([key]) => [key, key ? base.filter(e => pj6Flag(e, key)).length : base.length]));
  if(wbsUI.filter && !Object.hasOwn(counts, wbsUI.filter)) wbsUI.filter = '';
  const usable = options.filter(([key]) => !key || counts[key] || wbsUI.filter === key);
  // Each project is in one group only, its most urgent one, exactly as on Home.
  const tips = {late:'有逾期步骤或交付日期已过的项目', soon:'7 天内有步骤或交付到期、且没有逾期的项目', returned:'有文件被退回的项目', missing:'还没有设计人或有步骤没排日期、且没有逾期或临期的项目', mine:'有你的步骤或任务的项目'};
  // Round six (owner, alignment item 6): "All" carries no count; the count of what is listed stands once, in the toolbar.
  const chips = `<div class="pj6-pills v6-fpills" role="group" aria-label="筛选项目">${usable.map(([key, label]) => `<button type="button" class="pj6-pill${PJ6_PILL}${key === 'late' ? ' is-late' : ''}" data-action="view-pj6-filter" data-id="${key}" aria-pressed="${wbsUI.filter === key}"${tips[key] ? ` title="${tips[key]}"` : ''}><span>${label}</span>${key ? `<b>${counts[key]}</b>` : ''}</button>`).join('')}</div>`;
  // Closed projects come last: the page opens on the ones still being worked on.
  // Most urgent first (Home's order of groups; a passed delivery date before everything), then the nearest due date.
  const list = base.filter(e => !wbsUI.filter || pj6Flag(e, wbsUI.filter))
    .sort((x, y) => pj6Rank(x) - pj6Rank(y) || String(x.p.due_at || '9999').localeCompare(String(y.p.due_at || '9999')));
  // Where only this person's own rows are known, the project carries a mark with the explanation in its title; where
  // that holds for every project listed, the explanation sits on the count instead (no sentence about the screen).
  const own = list.filter(e => e.a.share).length;
  pj6.mark = own > 0 && own < list.length;
  const share = '';
  const reviewOnly = list.filter(e => e.p.review_only).length;
  queueMicrotask(() => {
    const count = document.querySelector('#pj6-count');
    if(count){
      // Round five, third fix (2B5): the count says which projects it counts; its title relates it to Home and the sidebar.
      const scope = wbsUI.status === 'active' ? '进行中' : wbsUI.status === 'closed' ? '已关闭' : '项目';
      count.textContent = pj6T(reviewOnly ? `${scope} ${list.length} 个，其中 ${reviewOnly} 个只需审签` : `${scope} ${list.length} 个`);
      const all = state.projects.length, home = v6Flow().active.length;
      count.title = own && !pj6.mark ? pj6T('交付状态只统计你负责的流程和任务') : pj6T(`侧栏列出全部 ${all} 个项目；首页的流程状态只算 ${home} 个由本部门设计的进行中项目`);
    }
    // Every column but the quick look one can be widened by dragging its header edge; widths follow the account.
    const table = document.querySelector('.pj6-page table.pj6-table');
    if(table && typeof v6ResizeColumns === 'function') v6ResizeColumns(table, 'pj6Cols2', {min:56});
    pj6DockWire();
    // The address follows the selection (replaced, not added); in a narrow window an open summary is the overlay.
    if(pj6Route()){
      // In a narrow window the summary is the overlay, closed until the person chooses a row (round five: it opened
      // by itself over half the list); the address drops the project.
      if(pj6.dock && !pj6Wide()) pj6.dock = false;
      pj6Go(false);
    }
    pj6VendSync();
    pj6FitCols();
    pj6ChipsFade();
    // The selected project is in view when the page opens on it (a shared address, Back, a reload).
    const row = pj6.dock && document.querySelector(`.pj6-table tr.pj6-row.is-sel`);
    if(row){const r = row.getBoundingClientRect(); if(r.bottom > window.innerHeight || r.top < 56) row.scrollIntoView({block:'nearest'});}
  });
  const bar = `<div class="dk-pbar"><div class="pj6-chips">${chips}</div></div>${share}`;
  if(!list.length){pj6.dock = false; return bar + pj6Quiet('folder', '没有符合条件的项目', '换一个筛选条件。');}
  if(pj6.view === 'gantt') return bar + pj6Gantt(list);
  return bar + pj6Table(list);
}

/* ---------- 4. The current step line ----------
   Version 59's card line: the step a project is at, with the person responsible
   and the day it is due. Used by the summary beside the table. */
function pj6Now(e){
  const {p, model, closed, now} = e;
  if(closed) return `<span class="pc-none">${model?.total ? `步骤 ${model.done}/${model.total}` : '项目已关闭'}</span>`;
  if(p.review_only) return '<span class="pc-none">仅参与审签</span>';
  if(!model?.total) return '<span class="pc-none">尚未分配设计人</span>';
  if(!now) return '<span class="pcs-now is-done"><i class="st-ico green" aria-hidden="true"></i><span class="pcs-t">所有步骤都已完成。</span></span>';
  const m = member(now.who[0]), names = now.who.map(memberName).join(pj6Sep());
  const when = now.late > 0 ? `逾期 ${now.late} 天` : now.due ? pj6ShortDay(now.due) : '未排期';
  return `<span class="pcs-now${now.late > 0 ? ' is-late' : ''}">${v6Glyph(now.late > 0 ? 'late' : now.kind)}<span class="pcs-t" title="${esc(now.step.label)}">${esc(now.step.label)}</span>${m ? `<span class="pcs-who" title="${esc(names)}">${pj6Mini(m)}</span>` : ''}<span class="pcs-d">${when}</span></span>`;
}
/* ---------- 5. Table (round four) ----------
   One row of 56 px per project: cover, name on one line with the code and the
   client beneath, the current step with the person and the date, progress,
   overdue items and the delivery date. Where the table has the room (the
   summary closed, a wide window) it also shows the designers as faces, the
   other delivery signals and the progress of the two phases. A click selects a
   row and shows its summary beside the table; the open button, a double click
   or Enter opens the project; the arrow keys move the selection. */
const pj6Tones = {late:'is-late', soon:'is-soon', returned:'is-soon', missing:'is-idle'};
function pj6Sub(p){
  const wbs = p.wbs?.rows?.length ? pj6T(`${new Set(p.wbs.rows.map(r => r.item_id)).size} 项 WBS`) : '';
  return [p.code, p.client, wbs].filter(Boolean);
}
function pj6When(now, closed, full){
  if(!now) return '';
  // Round five, third fix (S8): overdue in words ("5 days overdue"), a date as 12-26 with the year only when it is not this year.
  if(now.late > 0) return `<span class="late" title="${esc(String(now.lateDue || '').slice(0, 10))}">${esc(pj6T(`逾期 ${now.late} 天`))}</span>`;
  // A step whose planned start has passed and nobody has started: amber, said in words (shared rule, late starts).
  const start = now.step?.start ? String(now.step.start).slice(0, 10) : '';
  if(now.kind === 'idle' && start && start < todayDate() && !closed) return `<span class="soon" title="${esc(start)}">${esc(pj6T(`应于 ${pj6ShortDay(start)} 开始`)).replace(/(\d)-(\d)/g, '$1\u2011$2')}</span>`;
  return now.due && !closed ? `<span title="${esc(String(now.due).slice(0, 10))}">${esc(pj6ShortDay(now.due))}</span>` : '';
}
// One date form per column: month and day when every date in the column is this year, else the full date in every row.
function pj6YearClear(days){const y = todayDate().slice(0, 4); return days.filter(Boolean).every(d => String(d).slice(0, 4) === y);}
function pj6PhaseCell(model){
  if(!model?.total) return '<span class="muted">–</span>';
  return `<span class="pj6-phs">${model.phases.map(ph => {const n = pj6Pct(ph.percent); return `<span class="pj6-ph" title="${esc(`${pj6T(ph.title)} ${n}%`)}"><small>${pj6En() ? (ph.key === 'preparation' ? 'Prep' : 'Prod') : ph.key === 'preparation' ? '准备' : '生产'}</small>${pj6PctBar(n, 'pj6-ph-bar')}<b>${n}%</b></span>`;}).join('')}</span>`;
}
function pj6SigCell(a){
  const tags = ['soon', 'returned', 'missing'].filter(key => a.n[key] > 0)
    .map(key => `<span class="pj6-sig ${pj6Tones[key]}" title="${esc(`${pj6T(wbsSignals[key][0])} ${a.n[key]}`)}"><i class="pj6-dot ${pj6Tones[key]}" aria-hidden="true"></i>${wbsSignals[key][0]}<b>${a.n[key]}</b></span>`);
  return tags.length ? `<span class="pj6-sigs">${tags.join('')}</span>` : '';
}
function pj6AutoDock(items){
  if(!items.some(e => e.p.id === pj6.sel)) pj6.sel = items[0]?.p.id || 0;
  if(pj6.auto){pj6.auto = false; if(pj6.sel) pj6.dock = true;}
  if(!pj6.sel) pj6.dock = false;
}
function pj6Table(items){
  // One header for every table (plan Table, Tasks list, this one): an icon for the field's type, then its name.
  const headIco = {name:'folder', now:'layers', who:'user', pct:'chart', ph:'gantt', sig:'alert', late:'clock', due:'calendar'};
  const head = (key, label, cls = '') => `<th scope="col" data-rz="${key}" class="pj6-h-${key}${cls ? ' ' + cls : ''}"><span class="pj6-th">${headIco[key] ? icon(headIco[key]) : ''}<span>${label}</span></span></th>`;
  pj6AutoDock(items);
  const on = Object.fromEntries(pj6Cols.map(([key]) => [key, pj6ColOn(key)]));
  const wait = {who:'pj6-w1', ph:'pj6-w3', sig:'pj6-w2', late:'num'};
  const cols = pj6Cols.filter(([key]) => on[key]).map(([key, label]) => head(key, label, wait[key] || '')).join('');
  const fullNow = !pj6YearClear(items.map(e => !e.closed && !(e.now?.late > 0) && e.now?.due)), fullDue = !pj6YearClear(items.map(e => e.p.due_at));
  const rows = items.map(e => {
    const {p, closed, now, late, pct, a, model, people} = e, sel = p.id === pj6.sel;
    const names = now ? now.who.map(memberName).join(pj6Sep()) : '';
    const when = pj6When(now, closed, fullNow);
    const step = now ? `<span class="pj6-step" title="${esc(now.step.label)}">${v6Glyph(now.late > 0 ? 'late' : now.kind)}<span>${esc(now.step.label)}</span></span><small class="subline pj6-now-sub">${names ? `<span class="pj6-now-who" title="${esc(names)}">${esc(memberName(now.who[0]))}${now.who.length > 1 ? ` +${now.who.length - 1}` : ''}</span>` : ''}${when}</small>`
      : `<span class="muted">${closed ? '项目已关闭' : p.review_only ? '仅参与审签' : model?.total ? '全部完成' : '尚未分配设计人'}</span>`;
    const left = p.due_at && !closed ? pj6DaysLeft(p.due_at) : null;
    const due = p.due_at ? `<span class="pj6-d" title="${esc(String(p.due_at).slice(0, 10))}">${esc(pj6ShortDay(p.due_at))}</span>${left != null ? `<small class="subline${left < 0 ? ' late' : ''}">${left > 0 ? `还有 ${left} 天` : left === 0 ? '今天' : `已过 ${-left} 天`}</small>` : ''}` : '<span class="muted">未排期</span>';
    const sub = pj6Sub(p).map(esc).join(' · ');
    return `<tr class="pj6-row${closed ? ' is-closed' : ''}${sel ? ' is-sel' : ''}" data-action="view-pj6-pick" data-id="${p.id}" tabindex="${sel ? 0 : -1}" aria-selected="${sel}">`
      + `<td class="pj6-c-name"><span class="pjt-name">${pj6Tile(p)}<span class="pjt-text"><b class="pj6-tname" title="${esc(p.name)}">${esc(p.name)}</b><span class="subline pj6-csub" title="${esc(sub)}"><span class="pj6-code">${esc(p.code || '')}</span>${pj6Sub(p).slice(p.code ? 1 : 0).length ? `<span class="pj6-cl">${pj6Sub(p).slice(p.code ? 1 : 0).map(esc).join(' · ')}</span>` : ''}${closed ? '<span class="dk-pt-state">已关闭</span>' : ''}${pj6.mark && a.share ? pj6ShareMark() : ''}</span></span><button type="button" class="button icon compact pj6-go" data-action="view-pj6-open" data-id="${p.id}" title="打开项目" aria-label="打开项目 ${esc(p.name)}">${icon('expand')}</button></span></td>`
      + (on.now ? `<td class="pj6-c-now">${step}</td>` : '')
      + (!on.who ? '' : `<td class="pj6-c-who pj6-w1">${people.length ? pj6Faces(people, 3) : `<span class="muted">${closed ? '' : '待分配'}</span>`}</td>`)
      // The "your share" mark stands beside the code (phase 3): the code never shrinks, the client part gives way.
      + (on.pct ? `<td class="pj6-c-pct"><span class="dk-pt-pct">${pj6PctBar(pct)}<b>${pct}%</b></span></td>` : '')
      + (on.ph ? `<td class="pj6-c-ph pj6-w3">${pj6PhaseCell(closed ? null : model)}</td>` : '')
      + (on.sig ? `<td class="pj6-c-sig pj6-w2">${closed ? '' : pj6SigCell(a)}</td>` : '')
      + (on.late ? `<td class="pj6-c-late num">${late ? `<b class="v6-pill is-red pj6-lc" title="${esc(pj6T(pj6LateText(e)))}">${late}</b>` : ''}</td>` : '')
      + (on.due ? `<td class="pj6-c-due">${due}</td>` : '') + '</tr>';
  });
  const chosen = pj6.dock ? items.find(e => e.p.id === pj6.sel) : null;
  const table = `<div class="pj6-pt"><div class="table-scroll" role="region" aria-label="项目列表" tabindex="-1"><table class="table pjt pj6-table" aria-label="项目列表"><thead><tr>${head('name', '项目')}${cols}</tr></thead><tbody>${rows.join('')}</tbody></table></div></div>`;
  return `<div class="pj6-md${chosen ? ' is-open' : ''}" style="--pj6-dock:${pj6.dockW}px">${table}${chosen ? pj6DockBox(chosen.p) : ''}</div>`;
}
// The summary is docked where the page is wide enough; in a narrow window it is the overlay side panel.
function pj6Wide(){
  const box = document.querySelector('.pj6-page #results-projects, .pj6-page #fp-body');
  const w = box?.clientWidth || (document.querySelector('.main')?.clientWidth || window.innerWidth) - 64;
  return w > 900;
}
function pj6Docked(){const dock = document.querySelector('.pj6-dock'); return Boolean(dock) && getComputedStyle(dock).display !== 'none';}
function pj6Pick(id, {focus = false, peek = true} = {}){
  pj6.sel = id;
  // Selecting a project while the summary is closed opens it again (in a wide window).
  if(peek && !pj6.dock && pj6Wide()){
    pj6SetDock(true);
    pj6.stale = true;   // the chart beside it is drawn for the narrower width
    pj6Go(true, true);
    pj6Redraw();
    document.querySelector(`.pj6-table tr.pj6-row[data-id="${id}"]`)?.focus({preventScroll:true});
    return;
  }
  for(const li of document.querySelectorAll('.pj6-md [data-pj6-row]')) li.classList.toggle('is-sel', Number(li.dataset.pj6Row) === id);
  for(const tr of document.querySelectorAll('.pj6-table tr.pj6-row')){
    const on = Number(tr.dataset.id) === id;
    tr.classList.toggle('is-sel', on); tr.setAttribute('aria-selected', on); tr.tabIndex = on ? 0 : -1;
    if(on && focus){tr.focus({preventScroll:true}); tr.scrollIntoView({block:'nearest'});}
  }
  const p = project(id);
  if(!p) return;
  const dock = document.querySelector('.pj6-dock');
  if(dock && pj6Docked()){
    const scroll = dock.querySelector('.pj6-dock-body');
    dock.outerHTML = pj6DockBox(p);
    pj6DockWire();
    if(scroll) document.querySelector('.pj6-dock .pj6-dock-body').scrollTop = 0;
    pj6Go(false);
  }
  else if(peek && !pj6Wide()) pj6Peek(p);
}
function pj6SetDock(on){
  pj6.dock = on;
  uiPrefSet('pj6Dock', on ? null : 'off');
}

/* ---------- 6. Timeline (shared by the Gantt and the team schedule) ----------
   Version 59's dkTimeline: one row each, bars laid out by date, overlapping
   bars move to the next lane. Two header lines (months, then the date of every
   Monday; months only when the span is long). A bar too short for its text has
   the text beside it, and the lanes count that room. The legend sits above. */
// The width of the chart's track, computed (open: with the docked panel beside it, or as if it were closed).
function pj6TrackCalc(wide, open){
  const main = document.querySelector('.main'), W = (main?.clientWidth || window.innerWidth - 260) - 52;
  // The chart shares the width with the docked summary where the page is wide enough for it.
  const dock = open && W > 900 ? Math.min(pj6.dockW, Math.max(PJ6_DOCK_MIN, W - 580)) : 0;
  // Beside a panel the name column keeps 232 px (CSS: .pj6-md.is-open), so the dates do not move when it opens.
  return Math.max(320, W - dock - (dock ? 232 : W <= 860 ? (wide ? 232 : 196) : (wide ? 312 : 232)));
}
function pj6TrackW(wide){
  const el = document.querySelector(`.dk-tl[data-pj6-wide="${wide ? 1 : 0}"] .fp-ld-row .fp-ld-track`);
  // After the summary opened, closed or changed width the chart on screen has the old width: compute it instead.
  if(el?.clientWidth && !pj6.stale) return el.clientWidth;
  pj6.stale = false;
  return pj6TrackCalc(wide, pj6.tab === 'team' ? Boolean(pj6.tkey) : pj6.dock);
}
/* The time axis (round six, message 9): with weekends shown every day has the same width and Saturdays and Sundays
   are shaded, as version 59's plan Gantt shades them; with weekends hidden the axis counts working days only, so
   the bars, the week and month lines and Today all stand on Monday to Friday. */
function pj6Weekend(d){const n = d.getDay(); return n === 0 || n === 6;}
function pj6WorkDays(a, b){
  const n = pj6DayGap(a, b);
  if(n <= 0) return 0;
  let count = Math.floor(n / 7) * 5;
  for(let i = 0, d = pj6AddDays(a, Math.floor(n / 7) * 7); i < n % 7; i++, d = pj6AddDays(d, 1)) if(!pj6Weekend(d)) count++;
  return count;
}
function pj6Axis(r, off = false){
  r.span = pj6DayGap(r.min, r.max) + 1;
  r.off = Boolean(off);
  r.x = r.off ? d => d < r.min ? -pj6WorkDays(d, r.min) : pj6WorkDays(r.min, d) : d => pj6DayGap(r.min, d);
  r.days = r.off ? Math.max(1, pj6WorkDays(r.min, pj6AddDays(r.max, 1))) : r.span;
  return r;
}
function pj6Range(dates, pad = 7){
  const known = dates.filter(Boolean).map(d => String(d).slice(0, 10)).sort();
  const today = todayDate();
  let min = pj6DayOf(known[0] && known[0] < today ? known[0] : today), max = pj6DayOf(known.at(-1) && known.at(-1) > today ? known.at(-1) : today);
  min = pj6AddDays(min, -pad); min = pj6AddDays(min, -((min.getDay() + 6) % 7));
  max = pj6AddDays(max, pad * 2);
  // A long span is read by months: it starts on the first of a month and ends on the last day of one, so every month
  // column has its own length (28 to 31 days) and none is cut at the edges.
  if(pj6DayGap(min, max) + 1 > 150){min = new Date(min.getFullYear(), min.getMonth(), 1); max = new Date(max.getFullYear(), max.getMonth() + 1, 0);}
  return {min, max, days:pj6DayGap(min, max) + 1};
}
function pj6TextW(text){let w = 0; for(const ch of String(text || '')) w += ch.charCodeAt(0) > 0x2e7f ? 12.5 : 6.7; return w;}
function pj6Scale(r){
  if(!r.x) pj6Axis(r);
  const pos = d => r.x(d) * 100 / r.days, weekly = r.span <= 150, months = [], lines = [], weeks = [];
  for(let d = new Date(r.min.getFullYear(), r.min.getMonth(), 1); d <= r.max; d = new Date(d.getFullYear(), d.getMonth() + 1, 1)){
    const next = new Date(d.getFullYear(), d.getMonth() + 1, 1), from = Math.max(0, pos(d)), to = Math.min(100, pos(next));
    months.push({left:from, width:to - from, label:pj6MonthName(pj6DayKey(d).slice(0, 7)), m:d.getMonth() + 1, whole:d >= r.min && next <= pj6AddDays(r.max, 1)});
    if(d > r.min) lines.push({left:pos(d), month:true});
  }
  if(weekly) for(let d = r.min; d <= r.max; d = pj6AddDays(d, 7)){
    weeks.push({left:pos(d), label:d.getDate()});
    if(d > r.min && d.getDate() !== 1) lines.push({left:pos(d), month:false});
  }
  // Month names: year and month where every whole month has room; otherwise the month alone, with the year on the first that fits and on every January.
  const fits = (m, text) => m.width * pj6.track / 100 >= pj6TextW(text) + 11, en = pj6En();
  const full = months.filter(m => m.whole).every(m => fits(m, m.label));
  let year = false;
  for(const m of months){
    const short = en ? m.label.split(' ')[0] : `${m.m} 月`;
    if(full) m.text = fits(m, m.label) ? m.label : fits(m, short) ? short : '';
    else if((!year || m.m === 1) && fits(m, m.label)){m.text = m.label; year = true;}
    else m.text = fits(m, short) ? short : '';
  }
  // When the months carry no year (short names), the years stand in a row of their own above them.
  const years = [];
  if(!weekly && !full) for(const m of months){
    const y = m.label.match(/\d{4}/)?.[0] || '';
    if(years.length && years.at(-1).y === y) years.at(-1).width += m.width; else years.push({y, left:m.left, width:m.width});
    m.text = fits(m, en ? m.label.split(' ')[0] : `${m.m} 月`) ? (en ? m.label.split(' ')[0] : `${m.m} 月`) : '';
  }
  const yearRow = years.length ? `<div class="dk-tl-years" translate="no" aria-hidden="true">${years.map(y => `<span style="left:${y.left}%;width:${y.width}%"><b>${y.y}</b></span>`).join('')}</div>` : '';
  const head = `${yearRow}<div class="dk-tl-months${years.length ? ' has-years' : ''}" translate="no">${months.map(m => `<span style="left:${m.left}%;width:${m.width}%">${m.text ? `<b>${m.text}</b>` : ''}</span>`).join('')}</div>${weekly ? `<div class="dk-tl-weeks" aria-hidden="true">${weeks.map(w => `<span style="left:${w.left}%">${w.label}</span>`).join('')}</div>` : ''}`;
  // Weekends shaded where a day is wide enough to read (week scale, 4 px a day or more).
  let rest = '';
  if(!r.off && weekly && pj6.track / r.days >= 4) for(let d = r.min; d <= r.max; d = pj6AddDays(d, 1)){
    if(d.getDay() !== 6 && !(d.getDay() === 0 && d.getTime() === r.min.getTime())) continue;
    const end = pj6AddDays(d, d.getDay() === 6 ? 2 : 1), to = end > pj6AddDays(r.max, 1) ? pj6AddDays(r.max, 1) : end;
    rest += `<i class="pj6-we" style="left:${pos(d)}%;width:${pos(to) - pos(d)}%" aria-hidden="true"></i>`;
  }
  return {head, weekly, grid:rest + lines.map(l => `<i class="dk-tl-line${l.month ? ' is-month' : ''}" style="left:${l.left}%" aria-hidden="true"></i>`).join('')};
}
function pj6Lanes(bars){
  bars.sort((x, y) => (x.from || x.a) - (y.from || y.a) || x.b - y.b);
  const lanes = [];
  for(const bar of bars){
    const from = bar.from || bar.a, end = bar.end || bar.b;
    let i = lanes.findIndex(last => last < from);
    if(i < 0){i = lanes.length; lanes.push(end);} else lanes[i] = end;
    bar.lane = i;
  }
  return Math.max(1, lanes.length);
}
function pj6Timeline({label, rows, range, legend, hint, empty, wide = false}){
  if(!rows.length) return empty;
  pj6.track = pj6TrackW(wide);
  if(!range.x) pj6Axis(range);
  const pos = d => range.x(d) * 100 / range.days, today = pj6DayOf(todayDate()), LANE = 30;
  // A day in units of the axis (a weekend day has none when weekends are hidden), and back to calendar days.
  const units = (a, b) => range.x(pj6AddDays(b, 1)) - range.x(a), toDays = n => range.off ? Math.ceil(n * 7 / 5) + 1 : n;
  const scale = pj6Scale(range), now = pos(today) + (range.off && pj6Weekend(today) ? 0 : 50 / range.days);
  const marks = `${scale.grid}<i class="fp-ld-today" style="left:${now}%" aria-hidden="true"></i>`;
  const body = rows.map(r => {
    for(const b of r.bars){
      const len = units(b.a, b.b), need = Math.min(b.over ? 380 : b.fit ? 270 : 200, pj6TextW(pj6T(b.text)) + (b.flag ? pj6TextW(b.flag) + 10 : 0) + 10);
      b.w = len * 100 / range.days;
      // A bar shorter than its name has the name beside it (team schedule: unless the bar is long enough for a useful part).
      // Team schedule: a bar too short for its whole name (and overdue figure) has the label run on past its end.
      /* Team schedule (round five, third fix, 2A1): the label is the name and its figure. A bar long enough for both (or
         for a useful part of the name beside the whole figure) holds them; a shorter bar has them beside it, on an
         opaque backing so the Today line and the grid pass behind, in a lane of its own so no other bar runs under. */
      const fig = b.over ? (b.flag ? pj6TextW(pj6T(b.flag)) * 1.12 + 8 : b.note ? pj6TextW(pj6T(b.note)) * .95 + 8 : 0) : 0;
      const lab = b.over ? pj6TextW(pj6T(b.text)) * 1.14 + fig + (b.alert ? 14 : 0) + 18 : 0, barPx = len * pj6.track / range.days;
      const px0 = 100 / pj6.track, sideR = (100 - pos(pj6AddDays(b.b, 1))) / px0 - 18, sideL = pos(b.a) / px0 - 18;
      // Beside the bar only where one side has room for the figure and part of the name; else inside, the name cut.
      b.out = b.label === 'out' || (b.over ? barPx < lab && (barPx < fig + 150 || Math.max(sideR, sideL) >= lab) && (Math.max(sideR, sideL) >= fig + 90 || barPx < fig + 40) : barPx < Math.min(pj6TextW(pj6T(b.text)) + 16, b.fit ? 170 : 76));
      if(!b.out) continue;
      if(b.over){
        const px = px0, right = sideR, left = sideL;
        b.left = right < lab && left > right;
        const room = Math.floor(b.left ? left : right), w = Math.min(lab, Math.max(fig + 90, room));
        b.max = room < lab ? Math.max(fig + 90, room) : 0;
        const days = toDays(Math.ceil((w + 10) * range.days / pj6.track));
        if(b.left) b.from = pj6AddDays(b.a, -days); else b.end = pj6AddDays(b.b, days);
        continue;
      }
      // The text goes on the side with room for it: the right, else the left; where neither side has the whole of it,
      // the side with more room, cut to that room (never under the name column or past the chart's end).
      const px = 100 / pj6.track, right = 100 - pos(pj6AddDays(b.b, 1)), left = pos(b.a), want = (need + 14) * px;
      b.left = right < want && left > right;
      const fit = Math.max(48, Math.floor(Math.min(need, ((b.left ? left : right) / px) - 16)));
      b.max = fit < need ? fit : 0;
      const days = toDays(Math.ceil((Math.min(need, fit) + 14) * range.days / pj6.track));
      if(b.left) b.from = pj6AddDays(b.a, -days); else b.end = pj6AddDays(b.b, days);
    }
    const n = pj6Lanes(r.bars);
    const bars = r.bars.map(b => {
      const top = 12 + b.lane * LANE, attrs = `data-action="${b.action}" data-id="${b.id}" title="${esc(b.tip)}"`;
      const inner = `${b.fill != null ? `<i class="dk-fill" style="width:${b.fill}%"></i>` : ''}${b.out ? '' : `<span>${b.alert ? '<i class="dk-alert" aria-hidden="true"></i>' : ''}${esc(b.text)}</span>${b.over && b.flag ? `<em class="pj6-bflag">${esc(b.flag)}</em>` : ''}${b.note ? `<small>${esc(b.note)}</small>` : ''}`}`;
      const out = b.out ? `<button type="button" class="dk-out${b.left ? ' is-left' : ''}${b.over ? ' pj6-over' : ''}${b.due ? ' has-due' : ''}" tabindex="-1" aria-hidden="true" style="${b.left ? `right:${100 - pos(b.a)}%` : `left:${pos(pj6AddDays(b.b, 1))}%`};top:${top}px${b.max ? `;max-width:${b.max}px` : ''}" ${attrs}>${b.alert ? '<i class="dk-alert" aria-hidden="true"></i>' : ''}<span>${esc(b.text)}</span>${b.flag ? `<em>${esc(b.flag)}</em>` : b.over && b.note ? `<small>${esc(b.note)}</small>` : ''}</button>` : '';
      // The delivery date: a diamond at the end of its day, red when it has passed with the work unfinished.
      const due = b.due ? `<i class="pj6-due${b.dueLate ? ' is-late' : ''}" style="left:${pos(pj6AddDays(b.due, 1))}%;top:${top + 11}px" aria-hidden="true"></i>` : '';
      // A bar that began before the visible weeks, or goes on after them, has a square, faded end (2B4).
      // Round five, fourth fix (B27): work on a single day narrower than a usable bar is a point on that day (a stub
      // of a bar read as a broken element); its label stands beside it as before.
      const point = !b.cutA && !b.cutB && b.w * pj6.track / 100 < 14;
      const place = point ? `left:${pos(b.a) + b.w / 2}%;top:${top}px` : `left:${pos(b.a)}%;width:${b.w}%;top:${top}px`;
      return `<button type="button" class="fp-ld-bar dk-bar ${b.tone}${b.cls ? ' ' + b.cls : ''}${b.out ? ' is-short' : ''}${point ? ' pj6-oneday' : ''}${b.cutA ? ' pj6-cut-a' : ''}${b.cutB ? ' pj6-cut-b' : ''}" style="${place}" ${attrs}${b.out ? ` aria-label="${esc(b.tip)}"` : ''}>${point ? '' : inner}</button>${due}${out}`;
    }).join('');
    return `<li class="fp-ld-row${r.key && r.key === pj6.sel ? ' is-sel' : ''}"${r.key ? ` data-pj6-row="${r.key}"` : ''}><div class="fp-ld-name">${r.head}</div><div class="fp-ld-track" style="min-height:${n * LANE + 16}px">${marks}${bars}${!r.bars.length && r.none ? `<span class="dk-tl-none">${r.none}</span>` : ''}</div></li>`;
  }).join('');
  return `<section class="fp-ld xq-ld dk-tl" data-pj6-wide="${wide ? 1 : 0}" aria-label="${esc(label)}">${legend ? `<div class="dk-legend dk-tl-legend">${legend}<span><i class="dk-sw-now" aria-hidden="true"></i>今天</span>${hint ? `<span class="v6-help pj6-hint" title="${esc(hint)}" aria-label="${esc(hint)}" tabindex="0">${icon('help')}</span>` : ''}</div>` : ''}<div class="table-scroll fp-ld-scroll" tabindex="0"><div class="fp-ld-box">
    <div class="fp-ld-head"><div class="fp-ld-name"><span>${esc(label)}</span></div><div class="fp-ld-track dk-tl-scale${scale.weekly ? '' : ' is-months'}">${scale.head}<i class="dk-tl-now" style="left:${now}%" aria-hidden="true"></i></div></div>
    <ul class="fp-ld-list">${body}</ul></div></div></section>`;
}

/* ---------- 7. Gantt ----------
   Version 59's project Gantt: one row per project, one bar from the first
   planned start to the delivery date, the darker part is the share done. */
function pj6Gantt(items){
  const dates = [], rows = [];
  for(const {span} of items){
    if(span.end && (!span.start || span.start > span.end)) span.start = span.end;
    if(span.start) dates.push(span.start);
    if(span.end) dates.push(span.end);
  }
  const range = pj6Axis(pj6Range(dates, 10), pj6Opt('pj6Display', 'rest', true) === false);
  pj6AutoDock(items);
  for(const e of items){
    const {p, span, closed, pct, late} = e;
    const over = p.due_at && !closed && String(p.due_at).slice(0, 10) < todayDate();
    const flag = late ? pj6T(v6LateText(late)) : over ? pj6T('已过交付日期') : '';
    const due = p.due_at && !closed ? pj6DayOf(String(p.due_at).slice(0, 10)) : null;
    const bars = span.start && span.end ? [{a:pj6DayOf(span.start), b:pj6DayOf(span.end), tone:closed ? 'done' : 'run', due, dueLate:Boolean(over), id:p.id, action:'view-pj6-pick', fill:closed ? null : pct, label:'out', text:closed ? pj6T('已关闭') : `${pct}%`, flag,
      tip:`${pj6T(p.name)} · ${pj6ShortDay(span.start)} – ${pj6ShortDay(span.end)} · ${closed ? pj6T('已关闭') : `${pct}%`}${flag ? ` · ${flag}` : ''}`}] : [];
    rows.push({bars, none:'还没有排日期', key:p.id,
      head:`<span class="dk-pg-name">${pj6Tile(p)}<span><button type="button" class="text-button" data-action="view-pj6-pick" data-id="${p.id}" title="${esc(p.name)}">${esc(p.name)}</button><small class="mono">${esc(p.code)}</small></span></span>`});
  }
  // Round three: a click selects the project and shows its summary beside the chart, as in the Table; a double
  // click or Enter opens it.
  const chosen = pj6.dock ? items.find(e => e.p.id === pj6.sel) : null;
  const chart = pj6Timeline({label:'项目', rows, range, wide:true, legend:`<span><i class="dk-sw run pj6-sw-done" aria-hidden="true"></i>已完成部分</span><span><i class="dk-sw run pj6-sw-plan" aria-hidden="true"></i>计划时段</span><span><i class="pj6-due is-key" aria-hidden="true"></i>交付日期</span><span><i class="dk-sw done" aria-hidden="true"></i>已关闭</span>`, hint:'点一条看摘要，双击打开项目。', empty:''});
  return `<div class="pj6-md is-gantt${chosen ? ' is-open' : ''}" style="--pj6-dock:${pj6.dockW}px">${chart}${chosen ? pj6DockBox(chosen.p) : ''}</div>`;
}

/* ---------- 8. Team schedule ----------
   Version 59's team schedule: one row per person, one bar per project, from the
   earliest of that person's open steps and tasks in the project to the latest
   one due, over the next twelve weeks. A project with overdue work is not
   painted red (the late items are one or two of this person's, not the whole
   project): a red dot stands before its name. A hollow bar has not started.
   Flows with no designer yet keep a row of their own, 待分配. */
function pj6PeopleProjects(){
  const people = new Map(), manager = canRootTask(), me = state.user.id;
  const at = (id, p) => {
    if(id == null || (!manager && id !== me)) return null;
    if(!people.has(id)) people.set(id, new Map());
    const mine = people.get(id);
    if(!mine.has(p.id)) mine.set(p.id, {p, steps:0, tasks:0, late:0, flows:0, next:'', start:'', end:'', run:false});
    return mine.get(p.id);
  };
  const due = (r, day) => {if(day && (!r.next || day < r.next)) r.next = String(day).slice(0, 10);};
  const span = (r, from, to) => {
    const a = String(from || to || '').slice(0, 10), b = String(to || from || '').slice(0, 10);
    if(a && (!r.start || a < r.start)) r.start = a;
    if(b && (!r.end || b > r.end)) r.end = b;
  };
  const open = new Map(state.projects.filter(p => p.status !== 'closed' && !p.review_only).map(p => [p.id, p]));
  for(const p of open.values()){
    const model = pj6Model(p);
    if(!model) continue;
    for(const ph of model.phases) for(const step of ph.steps) for(const x of step.people){
      if(x.state === 'done' || x.state === 'waived') continue;
      const r = at(x.id, p);
      if(!r) continue;
      r.steps += 1; if(x.state === 'late') r.late += 1; if(x.state !== 'idle') r.run = true;
      due(r, x.lateDue || x.due); span(r, x.start, x.due);
    }
    for(const who of model.people){
      const r = people.get(who.id)?.get(p.id);
      if(!r) continue;
      r.flows = who.flows;
      if(who.steps.some(s => s.state !== 'idle' && s.state !== 'waived')) r.run = true;
    }
  }
  // Tasks count too, as in version 59. V2's placeholder task of a WBS trade is the flows themselves, so it is left out, as V2's own alert list does.
  for(const t of state.tasks){
    const p = open.get(t.project_id);
    if(!p || t.status === 'done' || (p.wbs && t.description === '具体分工见 WBS 分配矩阵。' && wbsTrades.some(trade => t.title === `${trade} · WBS 设计`))) continue;
    const r = at(t.assignee_id, p);
    if(!r) continue;
    r.tasks += 1; if(isLate(t)) r.late += 1; due(r, t.due_at);
    span(r, t.status === 'pending' ? t.due_at : t.received_at || t.created_at, t.due_at); if(t.status !== 'pending') r.run = true;
  }
  return people;
}
/* Home's unit for a person's load (round five, second pass): one step of one WBS row (a designer's own step in a
   project without WBS), open and overdue, in active projects. The figures beside a name and on a bar are these, so
   the 26 overdue steps Home names for a designer are the 26 named here. */
// Round five, third pass: read from the one shared source (v60-model.js v6Flow), the figures Home shows.
function pj6Load(){
  const map = new Map();
  for(const who of v6Flow().people) map.set(who.id, {open:who.open, late:who.late.length, by:who.by});
  return map;
}
function pj6TeamRows(){
  const map = pj6PeopleProjects(), rows = [], manager = canRootTask();
  for(const [id, mine] of map) if(id && member(id)) rows.push({id, m:member(id), list:[...mine.values()]});
  // Everyone who designs is listed, with "No current work" when that is so (round five: people without work were left
  // out, so the schedule could not show who is free). A team lead sees the projects they take part in, and is told so.
  if(manager) for(const m of state.members) if(m.active && wbsTrades.includes(m.discipline) && !map.has(m.id)) rows.push({id:m.id, m, list:[]});
  if(map.has(0)) rows.push({id:0, m:null, list:[...map.get(0).values()]});
  return rows;
}
function pj6TeamNav(){
  const move = (n, label, cls) => `<button type="button" class="button compact icon pj6-tnav-b${cls}" data-action="view-pj6-tshift" data-id="${n}" aria-label="${label}" title="${label}">${icon('chevron')}</button>`;
  return `<span class="pj6-tnav" role="group" aria-label="时间范围">${move(-4, '更早', ' is-prev')}<button type="button" class="button compact pj6-tnav-now" data-action="view-pj6-tshift" data-id="0"${pj6.tshift ? '' : ' disabled'}>今天</button>${move(4, '更晚', '')}</span>`;
}
function pj6TeamNavSync(){const b = document.querySelector('.pj6-tnav-now'); if(b) b.disabled = !pj6.tshift;}
function pj6Team(){
  const teams = [...new Set(pj6TeamRows().map(r => r.m?.team).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'zh-CN'));
  if(pj6.team && !teams.includes(pj6.team)) pj6.team = '';
  const search = `<label class="search fp-search">${icon('search')}<input type="search" data-pj6-tq value="${esc(pj6.tq)}" placeholder="搜索姓名、分组、项目" aria-label="搜索姓名、分组、项目" autocomplete="off"></label>`;
  const pick = `<select class="fp-owner-pick" data-pj6-team aria-label="分组">${option('', '全部分组', pj6.team)}${teams.map(team => option(team, team, pj6.team)).join('')}</select>`;
  return `<section class="fp fp-page" aria-label="人员排期"><div class="fp-bar-top xg-bar-top">${search}${pick}<span class="grow"></span>${pj6TeamNav()}${pj6TeamMenu()}</div><div id="fp-body" class="fp-body is-people">${pj6TeamBody()}</div></section>`;
}
function pj6TeamBody(){
  const q = pj6.tq.trim(), rows = [];
  for(const row of pj6TeamRows()){
    const {m} = row, name = m ? m.name : '待分配';
    if(pj6.team && m?.team !== pj6.team) continue;
    let list = row.list;
    if(q && !matches(q, name, pj6T(name), m?.team || '', pj6T(m?.team || ''), m?.account || '')){
      list = list.filter(r => matches(q, r.p.name, r.p.code, pj6T(r.p.name)));
      if(!list.length) continue;
    }
    rows.push({...row, name, list});
  }
  // Display menu: people with no open work can be left out (they are listed by default, so the schedule shows who is free).
  const opts = {idle:pj6Opt('pj6TeamDisplay', 'idle', true) !== false, rest:pj6Opt('pj6TeamDisplay', 'rest', true) !== false, weeks:pj6Weeks()};
  if(!opts.idle) for(let i = rows.length - 1; i >= 0; i--) if(rows[i].id && !rows[i].list.length) rows.splice(i, 1);
  if(!rows.length) return pj6Quiet('users', '没有符合条件的人', '换一个条件，或者清空搜索。', '<button type="button" class="button" data-action="view-pj6-clear">清空筛选</button>');
  // Load in Home's unit: open steps and overdue steps. The most overdue first, then the most loaded, free people last.
  const load = pj6Load();
  for(const row of rows){const l = load.get(row.id); row.open = l?.open || 0; row.lates = l?.late || 0; row.tasks = row.list.reduce((sum, r) => sum + r.tasks, 0);}
  rows.sort((a, b) => Number(!a.id) - Number(!b.id) || b.lates - a.lates || b.open - a.open || b.list.length - a.list.length || a.name.localeCompare(b.name, 'zh-CN'));
  // Twelve weeks from the week before this one. With a panel open the chart keeps the same days per pixel and shows
  // fewer weeks, so today, the bars and their labels stay where they were.
  const span = opts.weeks * 7;
  const days = pj6.tkey && pj6Wide() ? Math.max(Math.min(28, span), Math.min(span, Math.round(span * pj6TrackCalc(false, true) / pj6TrackCalc(false, false)))) : span;
  // The window can be moved four weeks at a time (pj6.tshift, in weeks), so earlier and later work can be seen
  // (the owner, 11 December 2026: "sao ko scroll về trước được").
  const today = pj6DayOf(todayDate()), min = pj6AddDays(today, -((today.getDay() + 6) % 7) - 14 + (pj6.tshift || 0) * 7), max = pj6AddDays(min, days - 1), range = pj6Axis({min, max}, !opts.rest);
  const far = pj6AddDays(min, span - 1);
  const canDate = p => typeof pl6CanDate === 'function' && pl6CanDate(p);
  const out = rows.map(({id, m, list, open, lates, tasks}) => {
    const bars = [], undated = []; let later = 0;
    const mine = load.get(id)?.by || new Map();
    for(const r of list){
      // A bar's overdue figure is this person's overdue steps in the project (Home's unit), else their overdue tasks.
      const lateN = mine.get(r.p.id)?.late || 0, lateT = r.tasks ? state.tasks.filter(t => t.project_id === r.p.id && t.assignee_id === id && t.status !== 'done' && isLate(t)).length : 0;
      r.flagText = lateN ? pj6T(v6LateText(lateN)) : lateT ? pj6T(`${lateT} 个任务逾期`) : '';
      const from = r.start || r.next, to = r.end || r.next;
      if(!from){undated.push(r.p); continue;}
      const a = pj6DayOf(from), b = r.late && pj6DayOf(to) < today ? today : pj6DayOf(to);
      if(a > far){later++; continue;}
      if(b < min || a > max) continue;
      const opened = mine.get(r.p.id)?.open || 0;
      const work = [opened ? pj6T(`${opened} 个未完成节点`) : r.steps ? pj6T(`${r.steps} 个步骤`) : '', r.tasks ? pj6T(`${r.tasks} 个任务`) : ''].filter(Boolean).join(' · ');
      bars.push({a:a < min ? min : a, b:b > max ? max : b, cutA:a < min, cutB:b > max, tone:r.run ? 'run' : 'plan', cls:'pj6-tbar', fit:true, over:true, alert:false, id:`${id}:${r.p.id}`, action:'view-pj6-pp', text:r.p.name, note:r.flagText ? '' : work, flag:r.flagText, tip:`${pj6T(r.p.name)} · ${[work, r.flagText].filter(Boolean).join(' · ')} · ${pj6ShortDay(from)} – ${pj6ShortDay(to)}`});
    }
    // Who is loaded and who is free: open steps (Home's unit) and overdue steps, never a bare project count alone.
    const free = canRootTask() && !isAdmin() ? '你的项目里没有进行中的工作' : '没有进行中的工作';
    const count = id ? (list.length ? `<span>${list.length} 个项目</span>${open ? `<span class="pj6-load" title="${esc(pj6T('还没完成的设计步骤，按 WBS 流程计'))}">${pj6T(`${open} 个未完成节点`)}</span>` : tasks ? `<span class="pj6-load">${pj6T(`${tasks} 个任务`)}</span>` : ''}` : `<span class="fp-ld-more">${free}</span>`) : `<span>${list.reduce((sum, r) => sum + r.flows, 0)} 条流程</span>`;
    // Projects with no dates for this person: who may plan them gets the way to do it (one project: its plan; several:
    // the person's panel with the undated steps open, each with a link to its plan); anyone else is told who does it.
    let none = '';
    if(undated.length){
      const text = `${undated.length} 个没排日期`, own = undated.filter(canDate);
      const act = !own.length ? '' : own.length === 1 && undated.length === 1 ? `<a class="text-button pj6-setd" href="${boardLink('detail', own[0].id)}/plan">排日期</a>` : id ? `<button type="button" class="text-button pj6-setd" data-action="view-pj6-undated" data-id="${id}">排日期</button>` : '';
      none = `<span class="fp-ld-more pj6-undated"${own.length ? '' : ` title="${esc(pj6T('计划日期由超级管理员在项目计划里排定'))}"`}><span>${text}</span>${act}</span>`;
    }
    const facts = [m?.team ? `<span class="fp-ld-team">${esc(m.team)}</span>` : '', count, lates ? `<span class="fp-g-late">${pj6T(v6LateText(lates))}</span>` : '', later ? `<span class="fp-ld-more">${pj6T(`${later} 个在 ${opts.weeks} 周以后`)}</span>` : '', none].join('');
    const who = id ? pj6Who(id) : `<span class="who"><span class="avatar pj6-nobody" aria-hidden="true">${icon('user')}</span><span>待分配</span></span>`;
    return {bars, head:`<span class="fp-p-who">${who}</span><span class="fp-ld-facts">${facts}</span>`};
  });
  const spec = pj6.tkey ? pj6SpecOf(pj6.tkey) : null;
  if(!spec) pj6.tkey = '';
  const chart = pj6Timeline({label:'人员', rows:out, range, legend:`<span><i class="dk-sw plan" aria-hidden="true"></i>待开始</span><span><i class="dk-sw run pj6-sw-solid" aria-hidden="true"></i>进行中</span><span><i class="dk-alert pj6-sw-late" aria-hidden="true"></i>有逾期</span>`, hint:'点姓名看这个人的全部工作，点一条看他在这个项目里的工作。', empty:''});
  queueMicrotask(() => {
    pj6DockWire(); pj6MarkBar();
    if(!pj6Route()) return;
    // In a narrow window a panel named by the address opens once as the overlay; the address drops it.
    const narrow = spec && !pj6Wide();
    if(narrow) pj6.tkey = '';
    pj6Go(false);
    if(narrow && !(dialog.open && dialog.dataset.pj6 === spec.key)){pj6Panel(spec.title, spec.body, {footer:spec.footer || '', key:spec.key, before:spec.before, after:spec.after}); pj6MarkBar(spec.key);}
  });
  return spec ? `<div class="pj6-md is-team is-open" style="--pj6-dock:${pj6.dockW}px">${chart}${pj6Aside(spec)}</div>` : chart;
}

/* ---------- 9. Side panel: project quick look and a person's work ----------
   Version 59's side panel (dialog.dk-peek): it slides in from the right, the
   page behind stays visible, and a click outside closes it and still reaches
   what was clicked. One level per list: a project's panel lists its signals and
   its designers, a person's panel lists their signals and projects. A row opens
   the next level in place: flows, then steps, then V2's file list. */
function pj6Panel(title, body, {before = '', after = '', footer = '', key = ''} = {}){
  openDialog(title, body, {footer});
  dialog.classList.add('dk-peek', 'pj6-peek');
  // On the Projects page in a narrow window the panel covers the list: a light scrim says so, and a click on it closes
  // the panel only (in a wide window the panel stands beside the list and a click outside still reaches the list).
  dialog.classList.toggle('pj6-scrim', Boolean(document.querySelector('.pj6-page')) && !pj6Wide());
  dialog.dataset.pj6 = key;
  const head = dialog.querySelector('#dialog-title');
  if(before) head.insertAdjacentHTML('beforebegin', before);
  if(after) head.insertAdjacentHTML('afterend', after);
}
// Lists longer than five rows show five and "全部 N 项".
function pj6Cap(rows, max = 5){
  if(rows.length <= max) return rows.join('');
  return `${rows.slice(0, max).join('')}${rows.slice(max).map(row => row.replace(/^<li/, '<li class="pj6-rest" hidden')).join('')}<li class="pj6-all"><button type="button" class="text-button" data-action="view-pj6-all">全部 ${rows.length} 项</button></li>`;
}
function pj6Block(title, count, body, none = ''){
  return `<section class="pk-block pj6-blk"><h3><span>${title}</span>${count ? `<span class="pj6-blk-n">${count}</span>` : ''}</h3>${body || `<p class="pk-none">${none}</p>`}</section>`;
}
// One row per delivery signal; it opens the list of items behind the count.
function pj6SignalRows(lists, counts = {}, openKey = '', bodies = {}){
  const rows = Object.entries(wbsSignals).filter(([key]) => lists[key] && (counts[key] ?? lists[key].length) > 0).map(([key, [label]]) => {
    const items = lists[key], n = counts[key] ?? items.length;
    const note = !bodies[key] && items.length < n ? `<p class="pj6-quiet">${pj6T(`部分可见 ${items.length}/${n}`)}</p>` : '';
    const body = bodies[key] || (items.length ? `<ul class="pj6-items">${pj6Cap(items.map(x => `<li>${x}</li>`))}</ul>` : '');
    return `<li><details class="pj6-fold"${key === openKey ? ' open' : ''}><summary><i class="pj6-dot ${pj6Tones[key]}" aria-hidden="true"></i><span class="pj6-fold-t">${label}</span><b class="pj6-n${key === 'late' ? ' is-late' : ''}">${n}</b>${icon('chevron')}</summary>${note}${body}</details></li>`;
  });
  return rows.length ? `<ul class="pk-list pj6-list">${rows.join('')}</ul>` : '';
}
// V2 writes an alert as "A01 · 机械 · 方案交底 · 2026-12-01": the date goes to the end of the row, the parts are translated one by one.
function pj6Item(text, late = false){
  const parts = String(text).split(' · '), date = /^\d{4}-\d{2}-\d{2}$/.test(parts.at(-1)) ? parts.pop() : '';
  return `<span class="pj6-item-t" title="${esc(parts.map(pj6T).join(' · '))}">${esc(parts.map(pj6T).join(' · '))}</span>${date ? `<span class="due${late ? ' late' : ''}">${esc(pj6ShortDay(date))}</span>` : ''}`;
}
// The nine steps as a row of status marks, with the two phases set apart.
function pj6Line(steps){
  const names = new Map(assignmentProgressCategories.map(([key, label]) => [key, label]));
  const marks = steps.map(({key, state: kind}) => `<span class="pj6-mark${key === 'purchase' ? ' is-phase' : ''}" title="${esc(`${pj6T(names.get(key) || key)} · ${pj6T(v6StateName(kind))}`)}">${v6Glyph(kind)}</span>`).join('');
  return `<span class="pj6-line" role="img" aria-label="${esc(steps.map(({key, state: kind}) => `${pj6T(names.get(key) || key)} ${pj6T(v6StateName(kind))}`).join('，'))}">${marks}</span>`;
}
// One designer's flows in one project: a row per flow with its step marks; a flow opens its steps, a step V2's file list.
function pj6Flows(p, owner, model, tracks){
  const glyph = (html, kind) => html.replace('<summary><span>', `<summary>${v6Glyph(kind)}<span>`).replace('</small></summary>', `</small>${icon('chevron')}</summary>`);
  const stepOf = key => model?.phases.flatMap(ph => ph.steps).find(s => s.key === key)?.people.find(x => x.id === owner);
  const track = tracks?.get(owner);
  if(track){
    const rows = track.flows.map(f => {
      const keys = assignmentProgressCategories.filter(([key]) => f.keys.has(key));
      const kind = key => stepOf(key)?.flows.find(x => x.id === f.flow_id)?.state || 'idle';
      const r = f.group[0], nodes = keys.map(category => glyph(wbsFlowNode(p, r, track.files, category), kind(category[0]))).join('');
      const shared = f.group.length > 1 ? `<details class="wb-node"><summary><span>共用此流程的 ${f.group.length} 个 WBS</span>${icon('chevron')}</summary>${f.group.map(x => `<p>${esc(x.code)} · ${esc(x.product)} · ${x.progress}%</p>`).join('')}</details>` : '';
      const mine = wbsPhases.some(([phase]) => wbsPhaseAssignment(r, phase).owner_id === state.user.id);
      const link = mine && p.status !== 'closed' ? `<p class="pj6-flow-act">${wbsButton('关联节点文件', 'own-files', p.id + ':' + f.group.map(x => x.id).join(','), 'file')}</p>` : '';
      return `<li><details class="pj6-fold pj6-flow"><summary><span class="pj6-fold-t"><b title="${esc(v6Code(wbsCodes(f.group), true))}">${esc(v6Code(wbsCodes(f.group)))}</b><small title="${esc(r.product || '')}">${esc(r.product || r.trade || '')}</small></span>${pj6Line(keys.map(([key]) => ({key, state:kind(key)})))}<b class="pj6-n">${pj6Pct(f.progress)}%</b>${icon('chevron')}</summary><div class="pj6-steps">${shared}${nodes}${link}</div></details></li>`;
    });
    return `${wbsReleaseState(p, owner, track.flows).replace('<p>', '<p class="pj6-quiet">')}<ul class="pj6-sub">${pj6Cap(rows)}</ul>`;
  }
  // A project planned as a whole: the designer's nine steps directly.
  const row = designerRows(p).find(r => r.owner === owner);
  if(!row) return '<p class="pj6-quiet">尚无可见的设计流程</p>';
  return `<div class="pj6-steps">${row.nodes.map(n => `<details class="wb-node"><summary>${v6Glyph(stepOf(n.key)?.state || 'idle')}<span>${esc(n.label)}</span><small>${esc(n.status)}${n.pending?.handler_id ? ' · ' + esc(memberName(n.pending.handler_id)) : ''}</small>${icon('chevron')}</summary>${fileList(n.files) || '<p>暂无可见文件</p>'}</details>`).join('')}</div>`;
}
function pj6Tracks(p){
  if(!p.wbs || p.review_only) return null;
  try{return wbsDesignerTracks(p);}catch(error){console.error(error); return null;}
}
/* Project summary (round four), most useful first: key figures; what is happening now; the designers with their
   nine steps; the delivery signals. Docked beside the table and the Gantt, and the overlay side panel in a narrow
   window; the same parts in both. Everything V2's detail card held is here: code, name, the links to the project
   and to WBS allocation, the signal lists, the designer by step matrix with dates, and each designer's flows. */
const pj6CellTone = {idle:'todo', progress:'run', review:'wait', returned:'back', late:'late', done:'done', waived:'skip'};
/* Round five, phase 3: where the project stands is one status line built from the data, not a row of tiles. The
   countable figure comes first (steps done of all steps); the percentage beside it says it is weighted, so the two
   never seem to contradict. Then the delivery date with the days left, the overdue items (only when there are any)
   and the next milestone. A bar only when something is done; a phase that has not begun says so in words. */
function pj6Figures(e){
  const {p, model, closed, pct} = e;
  const left = p.due_at && !closed ? pj6DaysLeft(p.due_at) : null;
  const total = model?.total || 0, done = model?.done || 0;
  let head, sub = '';
  if(closed) head = '项目已关闭';
  else if(p.review_only) head = '仅参与审签';
  else if(!total) head = '尚未分配设计人';
  else if(done >= total) head = '所有步骤都已完成';
  else if(!done && !pct){head = '尚未开始'; sub = `共 ${total} 个步骤`;}
  else{head = `${total} 个步骤中已完成 ${done} 个`; sub = `按权重 ${pct}%`;}
  const basis = p.progress_basis === 'team' ? '进度按各设计人的平均进度计算' : '进度按各步骤的权重计算';
  // The phases join the status line as one quiet line once work has begun (not a second level of bars).
  const phases = total && !closed && model.phases.some(ph => pj6Pct(ph.percent) > 0)
    ? `<p class="pj6-st-ph">${model.phases.map(ph => {const n = pj6Pct(ph.percent); return `<span title="${esc(pj6T(`${pj6T(ph.title)}占项目的 ${ph.share}%`))}">${esc(ph.title)} <b>${n >= 100 ? '已完成' : n ? `${n}%` : '未开始'}</b></span>`;}).join('')}</p>` : '';
  // 11 December 2026: two large figures lead (progress, due date), so the panel has a place to look first
  // (the owner: "so many info small text no highlight ... dont know what to look at").
  const hero = total && !closed && !p.review_only;
  const dueChip = left == null ? '' : `<em class="${left < 0 ? 'is-late' : left <= 7 ? 'is-soon' : ''}">${left > 0 ? `还有 ${left} 天` : left === 0 ? '今天' : `已过 ${-left} 天`}</em>`;
  const lead = hero
    ? `<div class="pj6-hero"><div class="pj6-hs"><small>进度</small><b>${pct}%</b>${pj6PctBar(pct, 'pj6-st-bar')}<span title="${esc(pj6T(basis))}"><i>${done} / ${total}</i> <i>步骤</i></span></div><div class="pj6-hs${left != null && left < 0 ? ' is-late' : ''}"><small>交付日期</small><b>${p.due_at ? esc(pj6ShortDay(p.due_at)) : '-'}</b>${dueChip}</div></div>${phases}`
    : `<p class="pj6-st-head"><b>${head}</b>${sub ? `<span title="${esc(pj6T(basis))}">${sub}</span>` : ''}</p>${pct > 0 && !closed ? pj6PctBar(pct, 'pj6-st-bar') : ''}${phases}`;
  const facts = [];
  if(hero){/* the due date is one of the two large figures */}
  else if(p.due_at){
    const day = esc(pj6ShortDay(p.due_at));
    facts.push(`<li><span class="pj6-st-k">交付日期</span><b class="pj6-st-v">${day}</b>${left == null ? '' : `<span class="pj6-st-n${left < 0 ? ' is-late' : left <= 7 ? ' is-soon' : ''}">${left > 0 ? `还有 ${left} 天` : left === 0 ? '今天' : `已过 ${-left} 天`}</span>`}</li>`);
  }else if(!closed) facts.push(`<li><span class="pj6-st-k">交付日期</span><span class="pj6-st-n is-none">未设</span></li>`);
  // Overdue is said once, here, in both units; the line opens the steps behind it (each opens its step window).
  const late = pj6LateText(e);
  if(late) facts.push(`<li class="pj6-st-late"><details class="pj6-fold pj6-st-fold"${pj6.lateOpen ? ' open' : ''}><summary><b class="pj6-st-v pj6-st-wide is-late">${esc(late)}</b>${icon('chevron')}</summary>${pj6LateSteps(e)}</details></li>`);
  const ms = closed ? null : pj6NextMile(p.id);
  if(ms){
    const mleft = pj6DaysLeft(ms.due_at);
    facts.push(`<li title="${esc(`${ms.title} · ${ms.due_at}${ms.note ? ` · ${ms.note}` : ''}`)}"><span class="pj6-st-k">下一个里程碑</span><b class="pj6-st-v pj6-st-ms">${esc(ms.title)}</b><span class="pj6-st-n${mleft < 0 ? ' is-late' : ''}">${esc(pj6ShortDay(ms.due_at))}</span></li>`);
  }
  return `<div class="pj6-st">${lead}${facts.length ? `<ul class="pj6-st-facts">${facts.join('')}</ul>` : ''}</div>`;
}
// The overdue steps of a project, one row per step: how many WBS flows, the earliest date, who holds most of them.
function pj6LateSteps(e){
  const by = new Map();
  for(const n of e.lf.nodes){
    if(!by.has(n.key)) by.set(n.key, {key:n.key, label:n.label, n:0, due:n.due, owners:new Map()});
    const s = by.get(n.key);
    s.n++; if(n.due < s.due) s.due = n.due;
    if(n.owner) s.owners.set(n.owner, (s.owners.get(n.owner) || 0) + 1);
  }
  const order = assignmentProgressCategories.map(([key]) => key);
  const rows = [...by.values()].sort((x, y) => String(x.due).localeCompare(String(y.due)) || order.indexOf(x.key) - order.indexOf(y.key)).map(s => {
    const who = [...s.owners].sort((x, y) => y[1] - x[1])[0]?.[0];
    const flows = e.p.wbs?.rows?.length ? pj6T(`${s.n} 项 WBS`) : '';
    return `<li><button type="button" class="pj6-row-btn" data-pj6-step="${e.p.id}:${s.owners.size === 1 ? who : ''}:${s.key}"><span class="pj6-item-t">${esc(pj6T(s.label))}${flows ? `<small>${flows}</small>` : ''}</span><span class="due late">${esc(pj6T(`${pj6ShortDay(s.due)} 起`))}</span></button></li>`;
  });
  return `<ul class="pj6-items pj6-rows pj6-late-steps">${pj6Cap(rows)}</ul>`;
}
/* The next milestone not yet reached (plan_miles.py). Read once per project; the summary is drawn again when it arrives. */
function pj6NextMile(pid){
  pj6.miles ??= new Map();
  const hit = pj6.miles.get(pid);
  if(hit) return hit.items.find(ms => !ms.done_at) || null;
  pj6.miles.set(pid, {items:[]});
  api(`projects/${pid}/milestones`).then(out => {
    const items = (out.items || []).slice().sort((x, y) => String(x.due_at).localeCompare(String(y.due_at)));
    pj6.miles.set(pid, {items});
    if(!items.some(ms => !ms.done_at)) return;
    const dock = document.querySelector(`.pj6-page .pj6-dock[data-pj6-key="project:${pid}"]`);
    if(dock){const body = dock.querySelector('.pj6-dock-body'), y = body?.scrollTop || 0; dock.outerHTML = pj6DockBox(project(pid)); pj6DockWire(); const b = document.querySelector('.pj6-page .pj6-dock .pj6-dock-body'); if(b) b.scrollTop = y;}
    else if(dialog.open && dialog.dataset.pj6 === `project:${pid}`){const box = dialog.querySelector('.pj6-figs'); if(box) box.innerHTML = pj6Figures(pj6Info(project(pid)));}
  }).catch(() => {});
  return null;
}
// Who holds files for sign-off now: one row per person, with the number of files waiting for them.
function pj6Holds(p){
  const latest = new Map();
  for(const frame of fileFrames(p.id)) for(const f of frame.files || []){
    const before = latest.get(f.id);
    if(!before || Number(f.version) > Number(before.version)) latest.set(f.id, f);
  }
  const by = new Map();
  for(const f of latest.values()) if(f.handler_id && f.stage !== 'returned' && f.stage !== 'completed'){
    if(!by.has(f.handler_id)) by.set(f.handler_id, []);
    by.get(f.handler_id).push(f);
  }
  return [...by].sort((x, y) => y[1].length - x[1].length);
}
function pj6NowBlock(e){
  const {p, model, closed, now} = e;
  if(closed || p.review_only || !model?.total) return '';
  const rows = [];
  /* Round five: the step name has the whole first line (never cut); who works on it and the date stand beneath. */
  const people = ids => {
    const list = ids.map(member).filter(Boolean);
    if(!list.length) return '<span class="pj6-nw-who">待分配</span>';
    const names = list.map(m => m.name);
    // Round five, third fix (2B1): the names once, not faces and then the same names again.
    return `<span class="pj6-nw-who" title="${esc(names.join(pj6Sep()))}"><span>${esc(names.slice(0, 3).join(pj6Sep()))}${names.length > 3 ? ` +${names.length - 3}` : ''}</span></span>`;
  };
  // A step whose planned start has passed and that nobody has started is a late start: amber, said in words.
  const today = todayDate();
  const lateStart = step => step?.start && (step === now?.step ? now.kind : pj6OpenUnits(p, step)[0]?.state) === 'idle' && String(step.start).slice(0, 10) < today;
  const startNote = step => lateStart(step) ? `<span class="due soon pj6-late-start">${esc(pj6T(`应于 ${pj6ShortDay(step.start)} 开始`))}</span>` : '';
  if(now){
    const when = now.late > 0 ? `<span class="due late" title="${esc(pj6T(`逾期 ${now.late} 天`))}">${esc(pj6T(`${pj6ShortDay(now.lateDue)} 起逾期`))}</span>` : now.due ? `<span class="due">${esc(pj6ShortDay(now.due))} 到期</span>` : '<span class="pk-sub">未排期</span>';
    rows.push(`<li><span class="pj6-now-k">当前</span><span class="pj6-now-v">${v6Glyph(now.late > 0 ? 'late' : now.kind)}<b>${esc(now.step.label)}</b></span><span class="pj6-now-m">${people(now.who)}${now.late > 0 ? '' : startNote(now.step)}${when}</span></li>`);
  }else rows.push(`<li><span class="pj6-now-k">当前</span><span class="pj6-now-v"><i class="st-ico green" aria-hidden="true"></i><b>所有步骤都已完成</b></span></li>`);
  /* Round five, second pass: "Next" is the next step nobody has started; steps already under way beside the current
     one are named as such ("Next: Project cost analysis, In progress" read as a contradiction). */
  const steps = model.phases.flatMap(ph => ph.steps), at = now ? steps.indexOf(now.step) : -1;
  const kindOf = s => pj6OpenUnits(p, s)[0]?.state || 'done';
  const also = steps.filter((s, i) => i !== at && !['idle', 'done', 'waived'].includes(kindOf(s)));
  const next = steps.find((s, i) => i > at && kindOf(s) === 'idle');
  const holds = pj6Holds(p);
  if(holds.length){
    const list = holds.slice(0, 3).map(([id, files]) => {const m = member(id); return `<span class="pj6-hold" title="${esc(files.map(f => f.filename).join('\n'))}">${m ? pj6Mini(m) : ''}<span>${esc(memberName(id))}</span><b>${pj6T(`${files.length} 个文件`)}</b></span>`;}).join('');
    rows.push(`<li class="pj6-holds"><span class="pj6-now-k">待审签</span><span class="pj6-now-v">${list}${holds.length > 3 ? `<span class="pk-sub">+${holds.length - 3}</span>` : ''}</span></li>`);
  }
  return `<section class="pk-block pj6-nowb" aria-label="项目现状"><h3><span>项目现状</span></h3><ul class="pj6-now-list">${rows.join('')}</ul></section>`;
}
// The designers by the nine steps, in the look of the project Overview matrix: done quiet grey, in progress blue,
// waiting for sign-off amber, returned amber outline, overdue red. A cell opens the step; a row opens the designer's flows.
/* Round five, phase 3: a cell of about 30 px holds no step name, so the heads are the step numbers 1 to 9 under
   the two phase names, with a key of the nine short names above them (legends stand above what they explain).
   A cell holds a mark (done, waiting for sign-off) or the days overdue, never a date: the date of the current
   step is said once, in the status above. */
function pj6MxSteps(model){return model.phases.flatMap(ph => ph.steps.map(step => ({...step, phase:ph.key})));}
function pj6MxHead(model){
  const steps = pj6MxSteps(model), [prep, prod] = model.phases;
  const ph = (x, col) => `<span class="pj6-mx-ph" style="grid-column:${col}" title="${esc(pj6T(`${pj6T(x?.title || '')}占项目的 ${x?.share ?? ''}%`))}">${esc(x?.title || '')}</span>`;
  const key = `<ol class="pj6-mx-key" aria-label="步骤">${steps.map((s, i) => `<li title="${esc(pj6T(s.label))}"><b>${i + 1}</b><span>${esc(s.short || s.label)}</span></li>`).join('')}</ol>`;
  const head = `<div class="pj6-mx-h" aria-hidden="true">${ph(prep, '1/6')}${ph(prod, '7/11')}${steps.map((s, i) => `<span class="pj6-mx-s" style="grid-column:${i < 5 ? i + 1 : i + 2}" title="${esc(pj6T(s.label))}">${i + 1}</span>`).join('')}</div>`;
  return {key, head};
}
function pj6MxCells(p, model, x, seen = new Set()){
  const today = todayDate(), closed = p.status === 'closed', cur = x.current?.key;
  return pj6MxSteps(model).map((s, i) => {
    const unit = s.people.find(one => one.id === x.id), col = i < 5 ? i + 1 : i + 2;
    if(!unit) return `<span class="pj6-c v6-cell is-none" style="grid-column:${col}" aria-hidden="true"></span>`;
    const kind = unit.state, tone = pj6CellTone[kind] || 'todo';
    seen.add(kind);
    const days = kind === 'late' ? Math.max(1, -pj6DaysLeft(unit.lateDue || unit.due || today)) : 0;
    const now = s.key === cur && !closed;
    if(now && kind !== 'late') seen.add('now');
    const mark = kind === 'done' || kind === 'waived' ? icon('check') : kind === 'review' ? icon('clock') : '';
    const hold = unit.handler ? `｜${pj6T('待')} ${memberName(unit.handler)}` : '';
    const tip = `${i + 1} ${pj6T(s.label)}｜${pj6T(v6StateName(kind))}${unit.due ? `｜${pj6T('计划完成')} ${unit.due}` : ''}${hold}`;
    return `<button type="button" class="pj6-c v6-cell is-${tone}${now ? ' is-now' : ''}" style="grid-column:${col}" data-pj6-step="${p.id}:${x.id || 0}:${s.key}" title="${esc(tip)}" aria-label="${esc(`${x.name} ${tip}`)}">${mark}${days ? `<span>${days}天</span>` : ''}</button>`;
  }).join('');
}
const pj6CellNames = {done:'已完成', progress:'进行中', review:'待审签', returned:'已退回', late:'已逾期', idle:'未开始', waived:'已免做'};
function pj6MxLegend(seen){
  const now = seen.has('now') ? '<span><i class="pj6-c v6-cell is-todo is-now" aria-hidden="true"></i>当前步骤</span>' : '';
  return Object.keys(pj6CellNames).filter(k => seen.has(k)).map(k => `<span><i class="pj6-c v6-cell is-${pj6CellTone[k]}" aria-hidden="true"></i>${pj6CellNames[k]}</span>`).join('') + now;
}
function pj6Matrix(p, model, tracks){
  if(!model?.total) return '';
  const seen = new Set(), {key, head} = pj6MxHead(model);
  // In a WBS project the people with no flow (a team lead on the project record) have nothing to show: they are left
  // out of the grid and counted in one quiet line beneath it.
  const wbs = Boolean(p.wbs?.rows?.length), shown = model.people.filter(x => !wbs || !x.id || x.flows > 0), idle = model.people.length - shown.length;
  const rows = shown.map(x => {
    const m = x.id ? member(x.id) : null;
    const cells = pj6MxCells(p, model, x, seen);
    const sub = [x.flows ? pj6T(`${x.flows} 条流程`) : '', v6Late(p, x.id).n ? `<em>${pj6T(v6LateText(v6Late(p, x.id).n))}</em>` : x.current ? esc(pj6T(x.current.label)) : pj6T('全部完成')].filter(Boolean).join(' · ');
    const face = m ? avatar(m) : `<span class="avatar pj6-nobody" aria-hidden="true">${icon('user')}</span>`;
    return `<li><details class="pj6-mx-r" data-pj6-who="${x.id || 0}"><summary><span class="pj6-mx-who">${face}<span class="pj6-fold-t"><b title="${esc(x.name)}">${esc(x.name)}</b><small>${sub}</small></span><b class="pj6-n">${pj6PersonPctOf(p, x.id, x.percent)}%</b>${icon('chevron')}</span></summary>${pj6Flows(p, x.id, model, tracks)}</details></li>`;
  });
  const n = shown.filter(x => x.id).length, late = shown.filter(x => x.id && v6Late(p, x.id).n).length;
  const note = idle ? `<p class="pj6-quiet pj6-after">${pj6T(`另有 ${idle} 人没有 WBS 流程`)}</p>` : '';
  // Folded by default (round five, second pass): the status and what happens now are read first; the grid is one click away.
  return `<section class="pk-block pj6-mx" aria-label="设计人员"><details class="pj6-mx-fold"${pj6.mxOpen !== false ? ' open' : ''}><summary><span class="pj6-mx-t">各设计人</span>${n ? `<b class="pj6-mx-n">${n}</b>` : ''}${late ? `<span class="pj6-mx-late">${pj6T(`${late} 人有逾期`)}</span>` : ''}${icon('chevron')}</summary><ul class="pj6-mx-rows">${pj6Cap(rows, 6)}</ul>${note}</details></section>`;
}
function pj6Summary(p){
  const e = pj6Info(p), {a, model, closed} = e, tracks = pj6Tracks(p);
  const lists = Object.fromEntries(Object.keys(wbsSignals).map(key => [key, a[key].map(x => pj6Item(x, key === 'late'))]));
  // Overdue is said once, in the status above; the other signals follow here. A plain line when there is nothing.
  const rest = Object.fromEntries(Object.entries(lists).filter(([key]) => key !== 'late')), restN = Object.fromEntries(Object.entries(a.n).filter(([key]) => key !== 'late'));
  const signals = closed || p.review_only ? '' : pj6Block('其他关注', Object.keys(rest).filter(key => restN[key]).length, pj6SignalRows(rest, restN, wbsUI.filter === 'late' ? '' : wbsUI.filter), '没有临期、退回或未排期的事项。');
  // A project nobody designs yet: the person who can allocate gets WBS allocation as the one primary action; anyone
  // else is told who acts next (V2: the project's creator, a lead who manages it, or the super administrator).
  const can = !p.review_only && canAssignWbs(p), nobody = !p.review_only && !closed && !model?.people?.some(x => x.id);
  const by = member(p.created_by)?.name;
  const none = can ? '还没有设计人。用 WBS 分配指定。'
    : by ? `还没有设计人，由 ${by} 在 WBS 分配里指定。` : '还没有设计人，由项目负责人在 WBS 分配里指定。';
  const people = p.review_only || (closed && !model?.total) ? '' : model?.total && !nobody ? pj6Matrix(p, model, tracks) : pj6Block('各设计人', 0, '', none);
  const wbs = can ? `<button type="button" class="button${nobody ? ' primary' : ''}" data-action="view-pj6-wbs" data-id="${p.id}">${icon('layers')}WBS 分配</button>` : '';
  const footer = `${wbs}${!canRootTask() && !p.review_only ? `<button type="button" class="button" data-action="local-flow" data-id="${p.id}">分配流程</button>` : ''}<button type="button" class="button${can && nobody ? '' : ' primary'}" data-action="view-pj6-open" data-id="${p.id}">${icon('expand')}打开项目</button>`;
  // The code with the marks that change how the figures read; an active project's state is the status line itself.
  const key = `<span class="pj6-key"><span class="mono pk-code">${esc(p.code)}</span>${closed ? tag(projectStatus, p.status) : ''}${e.a.share ? pj6ShareMark() : ''}</span>`;
  return {body:`<section class="pj6-figs" aria-label="关键数字">${pj6Figures(e)}</section>${pj6NowBlock(e)}${people}${signals}`, footer, key};
}
function pj6Peek(p){
  const s = pj6Summary(p);
  pj6Panel(p.name, s.body, {footer:s.footer, key:`project:${p.id}`, before:pj6CoverBox(p, 'pj6-banner'), after:s.key});
}
// The docked panel: a grip on its left edge sets the width, the close button in its head closes it.
function pj6Aside({title, before = '', after = '', body, footer = '', key = ''}){
  return `<aside class="pj6-dock" aria-label="${esc(pj6T(title))}" data-pj6-key="${esc(key)}"><span class="pj6-grip" role="separator" aria-orientation="vertical" aria-label="拖动调整摘要宽度" aria-valuemin="${PJ6_DOCK_MIN}" aria-valuemax="${PJ6_DOCK_MAX}" aria-valuenow="${pj6.dockW}" tabindex="0" title="拖动调整宽度"></span><header class="pj6-dock-head">${before}<h2 title="${esc(title)}">${esc(title)}</h2>${after}<button type="button" class="button icon compact pj6-x" data-action="view-pj6-close" title="关闭 (Esc)" aria-label="关闭">${icon('close')}</button></header><div class="pj6-dock-body">${body}</div>${footer ? `<footer class="pj6-dock-foot">${footer}</footer>` : ''}</aside>`;
}
function pj6DockBox(p){
  const s = pj6Summary(p);
  return pj6Aside({title:p.name, before:pj6CoverBox(p, 'pj6-banner'), after:s.key, body:s.body, footer:s.footer, key:`project:${p.id}`});
}
/* A person's work, in the shared unit (v60-model.js v6Nodes: one step of one WBS row, a designer's own step in a
   project without WBS). On-time rate: finished nodes with a due date and a dated file, finished on or before it. */
function pj6PersonData(id){
  const today = todayDate(), end = pj6DayKey(pj6AddDays(pj6DayOf(today), 7));
  const who = {eligible:0, onTime:0, open:0, late:[], soon:[], missing:[], returned:[], projects:[]};
  for(const p of state.projects){
    if(p.review_only) continue;
    const active = p.status !== 'closed';
    for(const node of v6Nodes(p)){
      if(Number(node.owner) !== id) continue;
      if(node.complete && node.due && node.completedAt){who.eligible++; if(node.completedAt <= node.due) who.onTime++;}
      if(!active || node.complete) continue;
      who.open++;
      (!node.due ? who.missing : node.due < today ? who.late : node.due <= end ? who.soon : []).push(node);
    }
    if(!active) continue;
    const model = pj6Model(p), mine = model?.people.find(x => x.id === id);
    if(!mine) continue;
    who.projects.push({p, model, mine});
    for(const ph of model.phases) for(const step of ph.steps){
      const x = step.people.find(one => one.id === id);
      if(!x) continue;
      const back = x.flows.filter(f => f.state === 'returned');
      if(back.length) for(const f of back) who.returned.push({project:p, label:step.label, code:f.code, due:''});
      else if(x.state === 'returned') who.returned.push({project:p, label:step.label, code:'', due:''});
    }
  }
  who.rate = who.eligible ? Math.round(who.onTime * 100 / who.eligible) : null;
  return who;
}
function pj6Person(id, openKey = ''){pj6Show(pj6PersonSpec(id, openKey));}
function pj6PersonSpec(id, openKey = ''){
  const m = member(id);
  if(!m) return null;
  /* Round five, second pass: the same designer panel as Home's (v60-home.js, hm6PersonBody): one status sentence,
     the overdue and due-soon steps by project with red and amber dates, the finished steps quiet. Then one row per
     project, which opens this person's work in it, and the steps without a date for whoever may plan them. */
  const home = typeof hm6PersonBody === 'function' && typeof hm6Analysis === 'function' ? hm6Analysis().people.find(row => row.id === id) : null;
  if(home || typeof hm6PersonBody === 'function'){
    const who = pj6PersonData(id), byLoad = pj6Load().get(id)?.by || new Map();
    const story = home ? hm6PersonBody(home) : `<p class="pj6-quiet">${esc(pj6T(canRootTask() && !isAdmin() ? '你的项目里没有进行中的工作' : '没有进行中的工作'))}</p>`;
    const projects = who.projects.sort((x, y) => (byLoad.get(y.p.id)?.late || 0) - (byLoad.get(x.p.id)?.late || 0) || String(x.p.due_at || '9').localeCompare(String(y.p.due_at || '9'))).map(({p, mine}) => {
      const l = byLoad.get(p.id), sub = l?.late ? `<small class="is-late">${pj6T(v6LateText(l.late))}</small>` : `<small>${mine.current ? esc(mine.current.label) : '全部完成'}</small>`;
      return `<li><button type="button" class="pj6-row-btn pj6-proj-btn" data-action="view-pj6-pp" data-id="${id}:${p.id}">${pj6Tile(p)}<span class="pj6-fold-t"><b title="${esc(p.name)}">${esc(p.name)}</b>${sub}</span><b class="pj6-n">${pj6PersonPctOf(p, id, mine.percent)}%</b>${icon('chevron')}</button></li>`;
    });
    const list = projects.length ? pj6Block('各项目', projects.length, `<ul class="pk-list pj6-list pj6-rows">${pj6Cap(projects)}</ul>`) : '';
    const plan = node => typeof pl6CanDate === 'function' && pl6CanDate(node.project) ? `<a class="text-button pj6-setd" href="${boardLink('detail', node.project.id)}/plan">排日期</a>` : '';
    const undated = openKey === 'missing' && who.missing.length ? pj6Block('没排日期的步骤', who.missing.length, `<ul class="pj6-items">${pj6Cap(who.missing.map(node => `<li><span class="pj6-item-t" title="${esc(pj6T(node.project.name))}">${esc([pj6T(node.project.name), node.code, pj6T(node.label)].filter(Boolean).join(' · '))}</span>${plan(node)}</li>`))}</ul>`) : '';
    const role = [roles[m.role]?.[0] || '', m.team || ''].filter(Boolean).map(esc).join(' · ');
    return {title:m.name, body:`<div class="pj6-hm6">${undated}${story}</div>${list}`, key:`person:${id}${openKey ? ':' + openKey : ''}`, before:avatar(m), after:`<span class="pj6-key"><span class="pk-code">${role}</span></span>`};
  }
  const who = pj6PersonData(id);
  // Round five: a zero is quiet (not drawn as large as a real figure), a rate with nothing behind it says so.
  const stat = (label, value, tone = '', tip = '') => `<div${tip ? ` title="${esc(tip)}"` : ''}><dd class="${tone || (!value ? 'is-zero' : '')}">${value}</dd><dt>${label}</dt></div>`;
  const rate = who.rate == null ? '<span class="pj6-none">暂无记录</span>' : `${who.rate}%`;
  const stats = `<dl class="dkm-stats pj6-stats">${stat('逾期步骤', who.late.length, who.late.length ? 'late' : '')}${stat('未完成步骤', who.open)}${stat('按期完成率', rate, '', who.rate == null ? pj6T('还没有可核算的已完成步骤。') : `${who.onTime}/${who.eligible} ${pj6T('个已完成步骤按期')}`)}</dl>`;
  const by = (a, b) => String(a.due).localeCompare(String(b.due));
  const row = late => node => `<span class="pj6-item-t" title="${esc(pj6T(node.project.name))}">${esc([pj6T(node.project.name), node.code, pj6T(node.label)].filter(Boolean).join(' · '))}</span>${node.due ? `<span class="due${late ? ' late' : ''}">${esc(pj6ShortDay(node.due))}</span>` : ''}`;
  // A step without a date links to its project's plan for the person who may set plan dates there.
  const plan = node => typeof pl6CanDate === 'function' && pl6CanDate(node.project) ? `<a class="text-button pj6-setd" href="${boardLink('detail', node.project.id)}/plan">排日期</a>` : '';
  const lists = {late:who.late.sort(by).map(row(true)), soon:who.soon.sort(by).map(row(false)), returned:who.returned.map(row(false)), missing:who.missing.map(node => row(false)(node) + plan(node))};
  const signals = pj6Block('交付关注', Object.values(lists).filter(list => list.length).length, pj6SignalRows(lists, {}, openKey), '没有逾期、临期、退回或未排期的步骤。');
  const flows = who.projects.reduce((sum, x) => sum + x.mine.flows, 0);
  const average = who.projects.length ? Number((who.projects.reduce((sum, x) => sum + (pj6PersonPctOf(x.p, id, x.mine.percent) || 0), 0) / who.projects.length).toFixed(1)) : 0;
  const projects = who.projects.sort((x, y) => y.mine.late - x.mine.late || String(x.mine.nextDue || '9').localeCompare(String(y.mine.nextDue || '9'))).map(({p, model, mine}) => {
    const sub = v6Late(p, id).n ? `<small class="is-late">${v6LateText(v6Late(p, id).n)}</small>` : `<small>${mine.current ? esc(mine.current.label) : '全部完成'}${mine.flows ? `<span>${mine.flows} 条流程</span>` : ''}</small>`;
    return `<li><details class="pj6-fold pj6-who"><summary>${pj6Tile(p)}<span class="pj6-fold-t"><b title="${esc(p.name)}">${esc(p.name)}</b>${sub}</span>${pj6Line(mine.steps)}<b class="pj6-n">${pj6PersonPctOf(p, id, mine.percent)}%</b>${icon('chevron')}</summary><p class="pj6-flow-act"><button type="button" class="text-button" data-action="view-pj6-open" data-id="${p.id}">打开项目页</button></p>${pj6Flows(p, id, model, pj6Tracks(p))}</details></li>`;
  });
  const work = pj6Block('各项目的设计流程', projects.length, projects.length ? `<ul class="pk-list pj6-list">${pj6Cap(projects)}</ul>` : '', '没有进行中的项目');
  const role = [roles[m.role]?.[0] || '', m.team || ''].filter(Boolean).map(esc).join(' · ');
  const sum = who.projects.length ? `<p class="pj6-quiet pj6-sum"><span>${who.projects.length} 个项目</span>${flows ? `<span>${flows} 条流程</span>` : ''}<span>个人平均进度 ${average}%</span></p>` : '';
  return {title:m.name, body:`${stats}${sum}${signals}${work}`, key:`person:${id}${openKey ? ':' + openKey : ''}`, before:avatar(m), after:`<span class="pj6-key"><span class="pk-code">${role}</span></span>`};
}

/* One person's work in one project (round three): what a bar of the team schedule stands for. Opened in place;
   a step row opens the step window on top, a task row V2's task window. */
function pj6PersonProject(who, pid){pj6Show(pj6PersonProjectSpec(who, pid));}
function pj6PersonProjectSpec(who, pid){
  const p = project(pid), m = who ? member(who) : null;
  if(!p) return null;
  const model = pj6Model(p), x = model?.people.find(one => one.id === who);
  const today = todayDate();
  const steps = [];
  for(const ph of model?.phases || []) for(const step of ph.steps){
    const mine = step.people.find(one => one.id === who);
    if(mine && mine.state !== 'done' && mine.state !== 'waived') steps.push({step, mine});
  }
  const tasks = state.tasks.filter(t => t.project_id === pid && t.assignee_id === who && t.status !== 'done');
  const when = (due, late) => due ? `<span class="due${late ? ' late' : ''}">${esc(pj6ShortDay(due))}</span>` : '<span class="pk-sub">未排期</span>';
  // Round five: a row names its state only when it is not simply "not started" (the empty circle says that), and its
  // date only when there is one; a list with no dates at all says so once beneath it.
  // Overdue first, then by date; undated last.
  const dueOf = v => String(v.mine.lateDue || v.mine.due || '9999');
  steps.sort((x, y) => Number(y.mine.state === 'late') - Number(x.mine.state === 'late') || dueOf(x).localeCompare(dueOf(y)));
  tasks.sort((x, y) => Number(isLate(y)) - Number(isLate(x)) || String(x.due_at || '9999').localeCompare(String(y.due_at || '9999')));
  const stepRows = steps.map(({step, mine}) => `<li><button type="button" class="pj6-row-btn" data-pj6-step="${pid}:${who}:${step.key}">${v6Glyph(mine.state)}<span class="pj6-item-t">${esc(step.label)}${mine.flows?.length > 1 ? `<small>${pj6T(`${mine.flows.length} 条 WBS 流程`)}</small>` : ''}</span>${mine.state === 'idle' || mine.state === 'late' ? '' : `<span class="pj6-state">${v6StateName(mine.state)}</span>`}${mine.lateDue || mine.due ? when(mine.lateDue || mine.due, mine.state === 'late') : ''}</button></li>`);
  const taskRows = tasks.map(t => `<li><button type="button" class="pj6-row-btn" data-action="open-task" data-id="${t.id}">${icon('task')}<span class="pj6-item-t" title="${esc((typeof window.tk6TaskTitle === 'function' && window.tk6TaskTitle(t) || t.title))}">${esc((typeof window.tk6TaskTitle === 'function' && window.tk6TaskTitle(t) || t.title))}</span>${t.due_at ? when(t.due_at, isLate(t)) : ''}</button></li>`);
  // Overdue in Home's unit (steps of WBS flows), as on the bar that opened this panel; overdue tasks apart.
  const lateSteps = pj6Load().get(who)?.by.get(pid)?.late || 0, lateTasks = tasks.filter(isLate).length, late = lateSteps + lateTasks;
  const next = [...steps.map(v => v.mine.due), ...tasks.map(t => t.due_at)].filter(d => d && String(d).slice(0, 10) >= today).sort()[0];
  // The person and their nine steps in this project, with the same numbered heads and key as the project summary.
  /* Round six, second fix (owner, message 7): the bar's panel is simple info and the action. The nine-step grid with
     its key and legend is gone (the open steps below name the same steps in words); the person, the sentence, the
     open steps and tasks that need action, then the two actions. */
  const head = `<div class="pj6-pp-who">${m ? avatar(m) : `<span class="avatar pj6-nobody" aria-hidden="true">${icon('user')}</span>`}<span class="pj6-fold-t"><b>${esc(m ? m.name : '待分配')}</b><small>${esc(m?.team || '')}</small></span>${x ? `<b class="pj6-n">${pj6PersonPctOf(p, who, x.percent)}%</b>` : ''}</div>`;
  // One sentence of where this person stands in the project, in place of three tiles that repeated the list's count.
  /* Round six, message 8: no sentences built from the data. Facts as values: the overdue count a red pill, the next
     due date as a label and value; how many items are open is the count in the list's head. */
  const facts = [late ? `<span class="v6-pill is-red">${esc(pj6T(`${late} 项逾期`))}</span>` : '', next ? `<span class="pj6-pp-kv"><span>${pj6T('下一个到期')}</span><b>${esc(pj6ShortDay(next))}</b></span>` : ''].filter(Boolean);
  const stats = facts.length ? `<p class="pj6-pp-facts">${facts.join('')}</p>` : '';
  // One list in one order: overdue first (steps and tasks alike), then by date, undated last.
  const order = [...steps.map((v, i) => ({late:v.mine.state === 'late', due:dueOf(v), html:stepRows[i]})), ...tasks.map((t, i) => ({late:isLate(t), due:String(t.due_at || '9999'), html:taskRows[i]}))]
    .sort((x, y) => Number(y.late) - Number(x.late) || x.due.localeCompare(y.due)).map(x => x.html);
  const list = steps.length || tasks.length ? `<ul class="pk-list pj6-list pj6-rows">${pj6Cap(order)}</ul>` : '';
  const body = `${head}${stats}${pj6Block('未完成的步骤和任务', steps.length + tasks.length, list, '这个项目里没有未完成的步骤或任务。')}`;
  const footer = `${who ? `<button type="button" class="button" data-action="view-pj6-person" data-id="${who}">${icon('users')}查看此人全部工作</button>` : ''}<button type="button" class="button primary" data-action="view-pj6-open" data-id="${pid}">${icon('expand')}打开项目</button>`;
  return {title:p.name, body, footer, key:`pp:${who}:${pid}`, before:pj6CoverBox(p, 'pj6-banner'), after:`<span class="pj6-key"><span class="mono pk-code">${esc(p.code)}</span></span>`};
}
function pj6SpecOf(key){
  const [kind, x, y] = String(key || '').split(':');
  if(kind === 'person') return pj6PersonSpec(Number(x), y === 'missing' ? 'missing' : '');
  if(kind === 'pp') return pj6PersonProjectSpec(Number(x), Number(y));
  return null;
}
/* The team schedule's panels: docked beside the timeline in a wide window, so they never cover the bar that was
   clicked; the overlay side panel in a narrow one. */
function pj6Show(spec){
  if(!spec) return;
  const team = pj6.tab === 'team' && Boolean(document.querySelector('.pj6-page #fp-body'));
  if(team && pj6Wide()){
    const was = pj6.tkey;
    pj6.tkey = spec.key;
    pj6Go(!was, true);
    if(dialog.open && dialog.classList.contains('pj6-peek')) closeDialog();
    const old = document.querySelector('.pj6-page .pj6-dock');
    if(old){old.outerHTML = pj6Aside(spec); pj6DockWire(); pj6MarkBar(); return;}
    pj6.stale = true;
    pj6TeamRedraw();
    return;
  }
  pj6Panel(spec.title, spec.body, {footer:spec.footer || '', key:spec.key, before:spec.before, after:spec.after});
  pj6MarkBar(spec.key);
}
// The bar or name whose panel is open stays marked.
function pj6MarkBar(key = pj6.tkey){
  document.querySelectorAll('.dk-tl .is-pj6-on').forEach(el => el.classList.remove('is-pj6-on'));
  const [kind, x, y] = String(key || '').split(':');
  const sel = kind === 'pp' ? `.dk-tl .dk-bar[data-action="view-pj6-pp"][data-id="${x}:${y}"]` : kind === 'person' ? `.dk-tl .fp-ld-name [data-action="view-pj6-person"][data-id="${x}"]` : '';
  if(sel) document.querySelectorAll(sel).forEach(el => el.classList.add('is-pj6-on'));
}
// The folded designer grid and the overdue steps stay open or closed from one project to the next.
document.addEventListener('toggle', event => {
  const el = event.target;
  if(el.matches?.('.pj6-mx-fold')) pj6.mxOpen = el.open;
  else if(el.matches?.('.pj6-st-fold')) pj6.lateOpen = el.open;
}, true);
document.addEventListener('click', event => {
  const row = event.target.closest?.('[data-pj6-step]');
  if(!row) return;
  const [pid, who, key] = row.dataset.pj6Step.split(':');
  if(typeof window.pp6OpenStep === 'function') window.pp6OpenStep(Number(pid), who === '' ? null : Number(who), key);
});

/* ---------- 10. Actions and listeners ---------- */
function pj6Open(id){
  const target = boardLink('detail', id);
  // The place is kept as it is (with its summary): the panel closing on the way out must not change it.
  if(pj6Route()){pj6Remember(); pj6.last = location.hash;}
  if(dialog.open) closeDialog();
  if(location.hash !== target) location.hash = target;
}
{
  // Both V2 entry points draw the same page. wbsResults is V2's name for the part its search listener redraws.
  wbsPortfolio = function(){return pj6Page();};
  wbsResults = function(){return pj6Results();};
  const listBefore = listPage;
  listPage = function(page){return page === 'projects' ? pj6Page() : listBefore(page);};

  const actionBefore = v60Action;
  v60Action = function(button, action, id){
    switch(action){
      case 'pj6-tab':
        pj6.tab = id === 'team' ? 'team' : 'all';
        uiPrefSet('pj6Tab', pj6.tab === 'team' ? 'team' : null);
        pj6.focus = `.pj6-tabs [data-id="${pj6.tab}"]`;
        if(localDesk.tab !== 'local') pj6Go(true);
        // Leaving V2's local projects tab goes through its own handler, which also clears what it loaded.
        if(localDesk.tab === 'local') localAction(button, 'tab', 'dispatch').catch(error => showToast(error.message, true));
        else render();
        return true;
      case 'pj6-view':
        if(!pj6Views.some(([key]) => key === id)) return true;
        pj6.view = id;
        uiPrefSet('pj6View', id === 'table' ? null : id);
        pj6Go(true);
        pj6Redraw(`.dk-pv [data-id="${id}"]`);
        return true;
      case 'pj6-filter':
        wbsUI.filter = id || '';
        pj6Redraw(`.pj-chips [data-id="${wbsUI.filter}"]`);
        return true;
      case 'pj6-clear':
        pj6.tq = ''; pj6.team = '';
        render();
        return true;
      case 'pj6-open': pj6Open(Number(id)); return true;
      case 'pj6-dock':
        if(pj6.dock){pj6CloseDock(); document.querySelector('.pj6-dock-tg')?.focus(); return true;}
        pj6SetDock(true);
        pj6.stale = true;
        pj6Go(true, true);
        pj6Redraw('.pj6-dock-tg');
        return true;
      case 'pj6-close': pj6CloseDock(); return true;
      case 'pj6-pick':
        // A click on a button inside the row (a face) does its own thing; a click on the row selects it.
        pj6Pick(Number(id), {focus:true});
        return true;
      case 'pj6-wbs':
        if(dialog.open) closeDialog();
        location.hash = boardLink('matrix', Number(id));
        return true;
      case 'pj6-peek': {
        const p = project(Number(id));
        if(p) pj6Peek(p);
        return true;
      }
      case 'pj6-person': pj6Person(Number(id)); return true;
      // Team schedule: move the window four weeks back or forward, or back to today (0).
      case 'pj6-tshift': pj6.tshift = Number(id) ? (pj6.tshift || 0) + Number(id) : 0; pj6TeamRedraw(); pj6TeamNavSync(); return true;
      case 'pj6-undated': pj6Person(Number(id), 'missing'); return true;
      case 'pj6-pp': {
        const [who, pid] = String(id).split(':').map(Number);
        pj6PersonProject(who, pid);
        return true;
      }
      case 'pj6-menu': return true;   // the menu opens by itself; the card behind it must not
      case 'pj6-all': {
        const list = button.closest('ul');
        list?.querySelectorAll(':scope>.pj6-rest').forEach(li => {li.hidden = false;});
        button.closest('li')?.remove();
        list?.querySelector(':scope>.pj6-rest :is(summary,button,a)')?.focus({preventScroll:true});
        return true;
      }
      default: return actionBefore(button, action, id);
    }
  };

  // After every draw: return focus to the control that caused it.
  const renderBefore = render;
  render = function(){
    renderBefore();
    pj6After();
  };

  /* The side panel is the shared <dialog>. Another window that opens next must not inherit its place, and the panel
     slides out when it closes, as in version 59 (130 ms; a window opened meanwhile cancels the closing). */
  const openBefore = openDialog;
  openDialog = function(...args){
    if(pj6.closing){clearTimeout(pj6.closing); pj6.closing = 0;}
    dialog.classList.remove('pj6-peek', 'dk-peek', 'is-closing', 'pj6-scrim');
    delete dialog.dataset.pj6;
    return openBefore(...args);
  };
  const closeBefore = closeDialog;
  closeDialog = function(){
    if(!dialog.open || !dialog.classList.contains('pj6-peek') || dialog.classList.contains('is-closing') || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return closeBefore();
    dialog.classList.add('is-closing');
    pj6.closing = setTimeout(() => {pj6.closing = 0; dialog.classList.remove('is-closing'); closeBefore();}, 130);
  };
}
function pj6Redraw(focus = ''){
  const box = document.querySelector('#wb-results');
  if(!box) return render();
  box.innerHTML = wbsResults();
  pj6VendSync();
  if(focus) (box.querySelector(focus) || document.querySelector(`.pj6-page ${focus}`))?.focus({preventScroll:true});
}
// Closing the summary gives its width back to the table or chart; the focus goes to the row it described.
function pj6CloseDock(){
  pj6.stale = true;
  // A panel the person opened is a step of the history: closing it is going back one step.
  const pushed = Boolean(history.state?.pj6Panel);
  if(pj6.tab === 'team'){
    const key = pj6.tkey;
    pj6.tkey = '';
    if(pushed){history.back(); return;}
    pj6Go(false);
    pj6TeamRedraw();
    const [kind, x, y] = key.split(':');
    document.querySelector(kind === 'pp' ? `.dk-tl .dk-bar[data-id="${x}:${y}"]` : `.dk-tl .fp-ld-name [data-action="view-pj6-person"][data-id="${x}"]`)?.focus({preventScroll:true});
    return;
  }
  pj6SetDock(false);
  if(pushed){history.back(); return;}
  pj6Go(false);
  pj6Redraw();
  document.querySelector(`.pj6-table tr.pj6-row[data-id="${pj6.sel}"], .dk-tl .fp-ld-name [data-action="view-pj6-pick"][data-id="${pj6.sel}"]`)?.focus({preventScroll:true});
}
/* The left edge of the docked panel sets its width (320 to 520 px), by pointer or by the arrow keys; the width is
   kept for the account. A chart beside it is drawn again for the new width when the drag ends. */
// The panel ends at the bottom of the window wherever the page is scrolled, so its actions are always in view.
function pj6FitDock(){
  const dock = document.querySelector('.pj6-page .pj6-dock');
  if(!dock) return;
  // Round five: and never past the bottom of the table or chart beside it (a sticky box cannot leave its container,
  // so a taller panel was pushed up under the top bar when the page was scrolled).
  const box = dock.parentElement.getBoundingClientRect(), top = Math.max(56, box.top);
  dock.style.maxHeight = `${Math.max(240, Math.min(window.innerHeight - 8, box.bottom) - top)}px`;
}
{
  let frame = 0;
  const fit = () => {if(!frame) frame = requestAnimationFrame(() => {frame = 0; pj6FitDock();});};
  window.addEventListener('scroll', fit, {passive:true});
  window.addEventListener('resize', fit);
  /* 2A3: a look with another font (Paper, Sketch, Terminal) changes the height of the rows above the panel after it
     was fitted, which pushed its footer below the window. Fit again when the fonts arrive and when the page grows. */
  document.fonts?.ready?.then(fit);
  document.fonts?.addEventListener?.('loadingdone', fit);
  if(typeof ResizeObserver === 'function') new ResizeObserver(fit).observe(document.body);
}
function pj6DockWire(){
  pj6FitDock();
  for(const grip of document.querySelectorAll('.pj6-page .pj6-grip:not([data-wired])')){
    grip.dataset.wired = '1';
    const md = () => grip.closest('.pj6-md');
    const set = w => {
      // A chart beside it keeps at least 580 px, the table 460 px (the same limits as the CSS grid): the table gives
      // way by hiding its lower columns (progress, then the due date), so the panel follows the pointer (B29).
      const keep = md()?.querySelector('.dk-tl') ? 580 : 460;
      const cap = Math.max(PJ6_DOCK_MIN, Math.min(PJ6_DOCK_MAX, (md()?.clientWidth || 1200) - keep));
      const n = Math.round(Math.min(cap, Math.max(PJ6_DOCK_MIN, w)));
      md()?.style.setProperty('--pj6-dock', `${n}px`);
      grip.setAttribute('aria-valuenow', n);
      return n;
    };
    const save = n => {
      pj6.dockW = n;
      uiPrefSet('pj6DockW', n === 320 ? null : n);
      if(md()?.querySelector('.dk-tl')){pj6.stale = true; pj6.tab === 'team' ? pj6TeamRedraw() : pj6Redraw();}
    };
    grip.addEventListener('pointerdown', event => {
      if(event.button !== 0) return;
      event.preventDefault();
      const startX = event.clientX, startW = grip.closest('.pj6-dock').getBoundingClientRect().width;
      let w = startW;
      grip.setPointerCapture(event.pointerId);
      grip.classList.add('is-on');
      document.body.classList.add('pj6-resizing');
      const move = ev => {w = set(startW + startX - ev.clientX);};
      const up = ev => {
        grip.removeEventListener('pointermove', move); grip.removeEventListener('pointerup', up); grip.removeEventListener('pointercancel', up);
        try{grip.releasePointerCapture(ev.pointerId);}catch{/* released already */}
        grip.classList.remove('is-on');
        document.body.classList.remove('pj6-resizing');
        if(Math.round(w) !== Math.round(startW)) save(Math.round(w));
      };
      grip.addEventListener('pointermove', move); grip.addEventListener('pointerup', up); grip.addEventListener('pointercancel', up);
    });
    grip.addEventListener('dblclick', () => save(set(320)));
    grip.addEventListener('keydown', event => {
      if(event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
      event.preventDefault();
      save(set(pj6.dockW + (event.key === 'ArrowLeft' ? 20 : -20)));
      document.querySelector('.pj6-page .pj6-grip')?.focus();
    });
  }
}
function pj6After(){
  pj6DockWire();
  if(!pj6.focus) return;
  document.querySelector(pj6.focus)?.focus({preventScroll:true});
  pj6.focus = '';
}
function pj6TeamRedraw(){
  const box = document.querySelector('.pj6-page #fp-body');
  if(box){box.innerHTML = pj6TeamBody(); pj6DockWire(); pj6MarkBar();}
}
dialog.addEventListener('close', () => {
  dialog.classList.remove('pj6-peek', 'is-closing', 'pj6-scrim'); delete dialog.dataset.pj6;
  document.querySelectorAll('.dk-tl .is-pj6-on').forEach(el => el.classList.remove('is-pj6-on'));
}, true);   // before V2's own listener, which may draw the page again (that draw must see the panel closed)
// A click outside the panel closes it and then reaches what was clicked (another row swaps the panel without a flash).
dialog.addEventListener('click', event => {
  if(event.target !== dialog || !dialog.classList.contains('pj6-peek')) return;
  const r = dialog.getBoundingClientRect();
  if(event.clientX >= r.left && event.clientX <= r.right && event.clientY >= r.top && event.clientY <= r.bottom) return;
  event.stopImmediatePropagation();
  if(dialog.classList.contains('pj6-scrim')){closeDialog(); return;}
  if(pj6.closing){clearTimeout(pj6.closing); pj6.closing = 0;}
  dialog.classList.remove('is-closing');
  dialog.close();
  const under = document.elementFromPoint(event.clientX, event.clientY);
  const hit = under?.closest?.('button,a,[data-action],[role=button],label,summary,input,select');
  if(!hit) return;
  dialog.classList.add('dk-peek-swap');
  requestAnimationFrame(() => requestAnimationFrame(() => dialog.classList.remove('dk-peek-swap')));
  if(hit.matches('input:not([type=checkbox]):not([type=radio]),select,textarea')) hit.focus(); else hit.click();
}, true);
// While the panel is open the wheel still scrolls the page behind it.
dialog.addEventListener('wheel', event => {
  if(event.target !== dialog || !dialog.classList.contains('pj6-peek')) return;
  event.stopImmediatePropagation();
  const under = document.elementsFromPoint(event.clientX, event.clientY).find(el => el !== dialog && !dialog.contains(el));
  let box = under;
  while(box && box !== document.body && box !== document.documentElement){
    const s = getComputedStyle(box);
    if(/(auto|scroll)/.test(s.overflowY) && box.scrollHeight > box.clientHeight + 1 && (event.deltaY < 0 ? box.scrollTop > 0 : box.scrollTop + box.clientHeight < box.scrollHeight - 1)) break;
    box = box.parentElement;
  }
  if(box && box !== document.body && box !== document.documentElement) box.scrollBy(event.deltaX, event.deltaY); else window.scrollBy(event.deltaX, event.deltaY);
}, {passive:true, capture:true});
// Runs before V2's own listener: a Home delivery button asks for the project list with that chip.
document.addEventListener('click', event => {
  if(event.target.closest?.('[data-wbs="signal"]')) pj6.tab = 'all';
  // A card menu closes on a click anywhere else, and after one of its items is chosen.
  for(const menu of document.querySelectorAll('.pj6-page details.menu[open]')) if(!menu.contains(event.target) || event.target.closest('.menu-item')) menu.open = false;
}, true);
// The table and the project Gantt: a double click or Enter opens the project, the arrow keys move the selection.
document.addEventListener('dblclick', event => {
  const tr = event.target.closest?.('.pj6-table tr.pj6-row');
  if(tr && !event.target.closest('button,a,[role=button]')){pj6Open(Number(tr.dataset.id)); return;}
  const row = event.target.closest?.('.pj6-md [data-pj6-row]');
  if(row && event.target.closest('[data-action="view-pj6-pick"]')) pj6Open(Number(row.dataset.pj6Row));
});
document.addEventListener('keydown', event => {
  const hit = event.target.closest?.('.dk-tl [data-action="view-pj6-pick"], .dk-tl [data-action="view-pj6-pp"]');
  if(!hit) return;
  if(event.key === 'Enter' && hit.dataset.action === 'view-pj6-pick'){event.preventDefault(); pj6Open(Number(hit.dataset.id)); return;}
  if(event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
  event.preventDefault();
  // The next bar (or project name) in reading order, and its summary.
  const sel = hit.dataset.action === 'view-pj6-pick' ? '.dk-tl .fp-ld-name [data-action="view-pj6-pick"]' : '.dk-tl .dk-bar[data-action="view-pj6-pp"]';
  const all = [...document.querySelectorAll(sel)];
  const i = all.includes(hit) ? all.indexOf(hit) : all.indexOf(hit.closest('.fp-ld-row')?.querySelector('.fp-ld-name [data-action="view-pj6-pick"]'));
  const next = all[i + (event.key === 'ArrowDown' ? 1 : -1)];
  if(!next) return;
  next.focus({preventScroll:false});
  if(next.dataset.action === 'view-pj6-pick') pj6Pick(Number(next.dataset.id), {peek:!pj6Docked()});
  else{const [who, pid] = next.dataset.id.split(':').map(Number); pj6PersonProject(who, pid); next.focus();}
});
document.addEventListener('keydown', event => {
  const tr = event.target.closest?.('.pj6-table tr.pj6-row');
  if(!tr || event.target !== tr) return;
  if(event.key === 'Enter'){event.preventDefault(); pj6Open(Number(tr.dataset.id)); return;}
  if(event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
  event.preventDefault();
  const next = event.key === 'ArrowDown' ? tr.nextElementSibling : tr.previousElementSibling;
  if(next) pj6Pick(Number(next.dataset.id), {focus:true, peek:false});
});
// Cards, names and faces are buttons for the keyboard too.
document.addEventListener('keydown', event => {
  if(event.key === 'Escape'){
    const menu = document.querySelector('.pj6-page details.menu[open]');
    if(menu){menu.open = false; menu.querySelector('summary')?.focus(); return;}
    // Esc closes the docked summary, unless a window, a menu or a field has the focus.
    if(dialog.open || document.querySelector('dialog[open]') || event.defaultPrevented || event.target.matches?.('input,select,textarea')) return;
    if(document.querySelector('.pj6-page .pj6-dock') && pj6Docked()){event.preventDefault(); pj6CloseDock();}
    return;
  }
  if(!['Enter', ' '].includes(event.key) || event.defaultPrevented) return;
  if(!event.target.matches?.('.pj6-page [role=button][data-action], .pj6-peek [role=button][data-action]')) return;
  event.preventDefault();
  event.target.click();
});
document.addEventListener('input', event => {
  if(event.target.matches?.('[data-pj6-tq]')){pj6.tq = event.target.value; pj6TeamRedraw();}
});
document.addEventListener('change', event => {
  if(event.target.matches?.('[data-pj6-team]')){pj6.team = event.target.value; pj6TeamRedraw();}
});
// The timelines size their labels by the width of the track: draw again when the window width changes that much.
{
  let timer = 0;
  window.addEventListener('resize', () => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      const el = document.querySelector('.pj6-page .dk-tl .fp-ld-row .fp-ld-track');
      // (the timeline measures its own kind: the project Gantt and the team schedule differ in width)
      if(el && Math.abs(el.clientWidth - pj6.track) > 60 && !document.querySelector('dialog[open]')) render();
      else pj6FitCols();
    }, 200);
  });
}
// Names of steps and projects are translated while the page is drawn: draw again when the language changes.
document.addEventListener('i18n:change', () => {
  if(typeof state === 'undefined' || !state?.user || !document.querySelector('.pj6-page')) return;
  try{pj6.memo = null; render();}catch(error){/* The page stays as it was; the next refresh redraws it. */}
});

/* ---------- 11. Import plan sheet (round five) ----------
   V2's import dialog opened on the browser's bare file field. The field is now a drop area that says what to give
   and what happens next; once a workbook is chosen it shrinks to one line with the file name and a way to change it.
   The input itself (data-wb-book) is V2's, so V2's reading, mapping and preview are unchanged. */
{
  const before = wbsImportDialog;
  wbsImportDialog = function(...args){
    const out = before(...args);
    const field = dialog.querySelector('.wb-import input[data-wb-book]');
    const label = field?.closest('label');
    if(!label) return out;
    dialog.classList.add('pj6-import');
    label.className = 'pj6-drop';
    label.replaceChildren(field);
    field.classList.add('pj6-file');
    label.insertAdjacentHTML('beforeend', `<span class="pj6-drop-ico" aria-hidden="true">${icon('upload')}</span><span class="pj6-drop-t"><b>选择 Excel 计划表</b><span class="pj6-drop-or">或把文件拖到这里</span></span><small class="pj6-drop-h">支持 .xlsx、.xlsm 和 .xls，最大 40 MB。下一步核对各列对应的字段并预览，确认后才导入。</small><span class="pj6-drop-name" hidden></span><span class="button compact pj6-drop-again" hidden>更换文件</span>`);
    const show = file => {
      if(!file) return;
      label.classList.add('has-file');
      const name = label.querySelector('.pj6-drop-name');
      name.hidden = false; name.textContent = file.name; name.title = file.name;
      label.querySelector('.pj6-drop-again').hidden = false;
    };
    field.addEventListener('change', () => show(field.files[0]));
    /* V2 redraws the mapping and the preview as the person works. After each draw: counts of zero are left out (the
       first, new assignments, always stays), and "Filter and preview" is the primary action until a preview exists,
       when "Import selected" takes that place. */
    const config = dialog.querySelector('.wb-import [data-wb-config]');
    const tidy = () => {
      for(const span of config.querySelectorAll('.wb-import-count>span')) span.hidden = /^0\D|\D0$/.test(span.textContent.trim());   // "补录分工 0" or, translated, "0 assignments ..."
      const shown = Boolean(config.querySelector('[data-wb-preview] [data-commit]'));
      config.querySelector('[data-preview]')?.classList.toggle('primary', !shown);
    };
    const watch = new MutationObserver(tidy);
    watch.observe(config, {childList:true, subtree:true});
    dialog.addEventListener('close', () => watch.disconnect(), {once:true});
    label.addEventListener('dragover', event => {event.preventDefault(); label.classList.add('is-over');});
    label.addEventListener('dragleave', () => label.classList.remove('is-over'));
    label.addEventListener('drop', event => {
      event.preventDefault();
      label.classList.remove('is-over');
      const files = event.dataTransfer?.files;
      if(!files?.length) return;
      field.files = files;
      field.dispatchEvent(new Event('change', {bubbles:true}));
    });
    return out;
  };
}

/* Team schedule: a sideways scroll (trackpad, or Shift with the wheel) moves the window a week at a time. */
(() => {
  let acc = 0, at = 0;
  document.addEventListener('wheel', event => {
    const box = event.target.closest && event.target.closest('.pj6-page .fp-body.is-people .fp-ld-scroll');
    if(!box) return;
    const dx = event.shiftKey && !event.deltaX ? event.deltaY : event.deltaX;
    if(!dx || Math.abs(dx) < Math.abs(event.shiftKey ? 0 : event.deltaY)) return;
    event.preventDefault();
    acc += dx;
    const now = Date.now();
    if(Math.abs(acc) < 90 || now - at < 140) return;
    pj6.tshift = (pj6.tshift || 0) + (acc > 0 ? 1 : -1); acc = 0; at = now;
    pj6TeamRedraw(); pj6TeamNavSync();
  }, {passive:false});
})();
