/* Engineering Desk, version 60: v60-plan.js. Loaded after v60-project.js.
   The Gantt view and the Workflow view of the project page's Plan tab, both for the whole project.
   Ported from version 59: wkPlanTools, wkGantt, wkGanttRange, wkGanttPlace, wkZoom, the bar drag code, wkGanttCommit
   and dkGanttLabels (work.js, desk.js); wkFlow, dkFlowCols, dkFlowCard, dkFlowNote, dkFlowWho, dkKidCard, dkFlowWire,
   dkFlowAfter and dkRound (desk.js). Markup and class names are version 59's, so work.css and desk.css style them.
   The rows come from v6Model (Phase, Step, Designer, WBS flow); dates are saved through V2's own functions. */
'use strict';

const pl6 = {f:null, open:new Map(), phase:new Map(), at:null, drag:null, dragged:false, ro:null, flowW:0, tick:0, cache:null};
const pl6Roles = {checking:'标准化', reviewing:'审核', approving:'批准', awaiting_stamp:'盖章'};
if(!icons.flag) icons.flag = '<path d="M5 21V4"/><path d="M5 4.5h12l-2.5 4 2.5 4H5"/>';

/* ---------- 1. Small pieces ---------- */
function pl6Zoom(){return uiPref('pl6Zoom') === 'week' ? 'week' : 'day';}
function pl6Closed(kind){return kind === 'done' || kind === 'waived';}
// V2's rule: the super administrator sets plan dates, in a project that is open.
function pl6CanDate(p){return isOwner() && Boolean(p.can_edit_schedule) && p.status !== 'closed';}
function pl6Day(value){const day = String(value).slice(0, 10); return day.slice(0, 4) === todayDate().slice(0, 4) ? day.slice(5) : day;}
function pl6MonthName(key){
  const [y, m] = key.split('-').map(Number);
  return window.I18N && I18N.lang() === 'en' ? `${['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'][m - 1]} ${y}` : `${y} 年 ${m} 月`;
}
function pl6Range(start, due){
  if(!start && !due) return '<span class="fp-none">未排期</span>';
  if(start && due && start === due) return `<span class="fp-range"><span>${pl6Day(start)}</span></span>`;
  if(start && due) return `<span class="fp-range"><span>${pl6Day(start)}</span><i aria-hidden="true">–</i><span>${start.slice(0, 4) === due.slice(0, 4) ? due.slice(5, 10) : pl6Day(due)}</span></span>`;
  return `<span class="fp-range">${start ? `<span>${pl6Day(start)}</span><i aria-hidden="true">–</i><span class="fp-none">未定</span>` : `<span>${pl6Day(due)} 前</span>`}</span>`;
}
function pl6Quiet(symbol, title, text, extra=''){
  return `<div class="hq"><span class="hq-ico">${icon(symbol)}</span><strong>${title}</strong>${text ? `<p>${text}</p>` : ''}${extra}</div>`;
}
function pl6Name(id){return id ? memberName(id) : '待分配';}
/* V2 sends a team lead only the WBS flows of their own team (and the unassigned ones). A designer of another team then
   reaches the lead with no flow and no dates, which read as "No WBS" and "Not dated" while the super administrator
   sees their flows and dates. This tells the two apart, so the plan says why the dates are not shown. */
function pl6Hidden(p, id){
  if(!id || id === state.user.id || !p?.wbs?.rows?.length) return false;
  const s = p.wbs_summary;
  if(!s || !(Number(s.project?.flows) > Number(s.visible?.flows))) return false;
  if(p.wbs.rows.some(r => r.owner_id === id || r.phases?.preparation?.owner_id === id || r.phases?.production?.owner_id === id)) return false;
  if(Object.keys(p.step_schedules?.[id] || {}).length) return false;
  let m = member(id);
  for(let depth = 0; m && depth < 8; depth++){if(m.manager_id === state.user.id) return false; m = m.manager_id ? member(m.manager_id) : null;}
  return true;
}
const pl6HiddenTip = '这位设计人的 WBS 属于其他团队，日期只对该团队的组长和超级管理员显示';
function pl6Bar(percent){
  const n = Math.max(0, Math.min(100, Number(percent) || 0));
  return `<span class="pg fp-ph-bar${n >= 100 ? ' is-full' : ''}" role="img" aria-label="进度 ${n}%"><i style="width:${n}%"></i></span>`;
}

// The toolbar's choices, kept while the same person stays on the same project.
function pl6F(pid){
  // "Hide completed steps" is the account's choice for every plan view (the Display menu, section 8); who and month
  // hold while the page is open, as in version 59.
  if(!pl6.f || pl6.f.pid !== pid || pl6.f.user !== state.user.id) pl6.f = {pid, user:state.user.id, who:'', month:'', get open(){return pl6Opt('done');}, set open(v){pl6OptSet('done', Boolean(v));}};
  return pl6.f;
}
function pl6Filtered(pid){const f = pl6F(pid); return Boolean(f.who || f.month || f.open);}
// Steps that are expanded. The step in progress starts expanded when it has several designers.
function pl6Open(m){
  const id = `${state.user.id}:${m.project.id}`;
  if(!pl6.open.has(id)){
    const step = m.current?.step;
    pl6.open.set(id, new Set(step && (step.people.length > 1 || step.people[0]?.flows.length > 1) ? [`s:${step.key}`] : []));
  }
  return pl6.open.get(id);
}
function pl6Hit(f, x){
  if(f.open && pl6Closed(x.state)) return false;
  if(f.month){
    const a = (x.start || x.due || '').slice(0, 7), b = (x.due || x.start || '').slice(0, 7);
    if(!a || a > f.month || b < f.month) return false;
  }
  return true;
}
// The model's phases after the toolbar's filters. A step keeps the designers who match; its state and dates follow them.
function pl6Shown(m){
  const f = pl6F(m.project.id);
  return m.phases.map(ph => ({ph, steps:ph.steps.map(step => {
    if(!step.people.length) return f.who || f.month ? null : {step, people:[], all:true, state:step.state, start:'', due:'', lateDue:''};
    const people = step.people.filter(x => (!f.who || String(x.id) === f.who) && pl6Hit(f, x));
    if(!people.length) return null;
    const all = people.length === step.people.length, late = people.filter(x => x.state === 'late');
    return all ? {step, people, all, state:step.state, start:step.start, due:step.due, lateDue:step.lateDue}
      : {step, people, all, state:v6Merge(people.map(x => x.state)), start:v6Min(people.map(x => x.start)), due:v6Max(people.map(x => x.due)), lateDue:v6Min(late.map(x => x.lateDue))};
  }).filter(Boolean)})).filter(v => v.steps.length);
}
function pl6Flows(p, x){const f = pl6F(p.id); return x.flows.filter(flow => pl6Hit(f, flow));}
/* Second fix round. In a project run by WBS flows, a person who holds no flow and has nothing on the project record
   (no dates, no files, no progress: a team lead or a member who is only listed on the project) is not a designer of
   its steps. Every plan view leaves them out, so a step is not "in progress" or "ready to start" because of them.
   The scheme briefing is read once for the whole project (V2 credits everyone with its one file), so it does not
   count as work of their own. */
function pl6Blank(x){return !x.flows.length && x.state === 'idle' && !x.start && !x.due && !x.files && !x.value;}
function pl6Extra(m){
  if(!m?.wbs || !m.people.some(x => x.flows > 0)) return new Set();
  const all = m.phases.flatMap(ph => ph.steps.flatMap(step => step.people));
  const ids = new Set(all.filter(x => x.id && !x.flows.length).map(x => x.id));
  for(const ph of m.phases) for(const step of ph.steps) if(step.key !== 'brief') for(const x of step.people) if(ids.has(x.id) && !pl6Blank(x)) ids.delete(x.id);
  return ids;
}
const pl6TrimMemo = new WeakMap();
function pl6Trim(m){
  if(!m) return m;
  if(pl6TrimMemo.has(m)) return pl6TrimMemo.get(m);
  const out = pl6Extra(m);
  let res = m;
  if(out.size){
    // The phase figures are counted again over the designers who remain (v60-model.js's own v6Phase).
    const phases = m.phases.map(ph => v6Phase(ph.key, ph.title, ph.steps.map(step => {
      const people = step.people.filter(x => !out.has(x.id));
      if(people.length === step.people.length) return step;
      const late = people.filter(x => x.state === 'late');
      return {...step, people, state:v6Merge(people.map(x => x.state)), start:v6Min(people.map(x => x.start)), due:v6Max(people.map(x => x.due)),
        done:people.filter(x => pl6Closed(x.state)).length, total:people.length, late:late.length, lateDue:v6Min(late.map(x => x.lateDue))};
    })));
    res = v6Totals({...m, phases, people:m.people.filter(x => !out.has(x.id))});
  }
  pl6TrimMemo.set(m, res);
  return res;
}
// V2 writes a run of merged WBS codes as "9.2.1^3"; the plan shows the first code and how many more ("9.2.1 +2"),
// and the whole run ("9.2.1–9.2.3") in titles.
// One formatter for the product (v60-model.js v6Code): "9.2.1 另 2 项" ("9.2.1 and 2 more"), every code in titles.
function pl6Code(code, whole=false){return v6Code(code, whole);}

// Every version of the files of one designer's step (of one WBS flow when given): the source of the actual dates.
function pl6Files(p, x, key, flow){
  const c = pl6.cache ??= {};
  if(!flow || !x.flows.length) return x.node?.files || [];
  c.all ??= fileFrames(p.id).flatMap(frame => frame.files);
  c.tracks ??= p.wbs && !p.review_only ? wbsDesignerTracks(p) : new Map();
  const flows = c.tracks.get(x.id)?.flows || [], ids = new Set();
  for(const row of flows) if(!flow || row.flow_id === flow.id) for(const id of row.files || []) ids.add(id);
  return c.all.filter(file => file.category === key && (key === 'brief' || ids.has(file.id)));
}
// From the first submission to completion (V2's deskFileDate), or to today while the step is open.
function pl6Actual(p, x, key, flow){
  const kind = flow ? flow.state : x.state;
  if(kind === 'waived') return null;
  const files = pl6Files(p, x, key, flow);
  const first = files.map(file => String((uploadOnly(key) ? file.uploaded_at : file.submitted_at) || '').slice(0, 10)).filter(day => /^\d{4}-\d{2}-\d{2}$/.test(day)).sort()[0];
  if(!first) return null;
  const end = kind === 'done' ? deskFileDate(files, key) || first : todayDate();
  return {start:first, end:end < first ? first : end, open:kind !== 'done'};
}
// What one bar stands for when its dates can be saved in one call: a designer's step in the project record, or one WBS flow.
function pl6Unit(p, x, key, flow){
  if(flow) return `f:${x.id}:${key}:${flow.id}`;
  if(x.flows.length === 1) return `f:${x.id}:${key}:${x.flows[0].id}`;
  if(x.flows.length) return '';
  return x.id && Object.hasOwn(p.assignee_progress_parts || {}, x.id) ? `p:${x.id}:${key}` : '';
}

/* ---------- 2. The toolbar above both views (version 59: wkPlanTools) ---------- */
function pl6Months(m){
  const set = new Set();
  for(const ph of m.phases) for(const step of ph.steps) for(const x of step.people) for(const v of [x.start, x.due]) if(v) set.add(v.slice(0, 7));
  return [...set].sort();
}
function pl6Tools(p, m, kind='gantt'){
  const f = pl6F(p.id);
  const owners = m.people.filter(x => x.id).map(x => member(x.id)).filter(Boolean).sort((a, b) => a.name.localeCompare(b.name, 'zh-CN'));
  const hasNone = m.people.some(x => x.id === 0);
  if(f.who && !m.people.some(x => String(x.id) === f.who)) f.who = '';
  const months = pl6Months(m);
  if(f.month && !months.includes(f.month)) f.month = '';
  const who = owners.length + (hasNone ? 1 : 0) > 1 ? `<select class="xs-f" data-pl6-f="who" aria-label="负责人">${option('', '全部负责人', f.who)}${owners.map(one => option(one.id, one.name, f.who)).join('')}${hasNone ? option('0', '待分配', f.who) : ''}</select>` : '';
  const month = months.length > 1 ? `<select class="xs-f" data-pl6-f="month" aria-label="月份">${option('', '全部月份', f.month)}${months.map(key => option(key, pl6MonthName(key), f.month)).join('')}</select>` : '';
  // Version 59's row: the filters, then at the right the shift switch (managers, not in Workflow) and the Display menu.
  const shift = kind === 'gantt' ? pl6ShiftTog(p) : '';
  return `<div class="fp-tools xs-tools dk-tools">${who}${month}<span class="grow"></span>${shift}${pl6DmMenu(kind, p, m)}</div>`;
}
function pl6NoHit(){return pl6Quiet('filter', '没有符合条件的步骤', '换一个条件，或者清空筛选。', '<button type="button" class="button" data-pl6-clear>清空筛选</button>');}
function pl6NoPeople(p){
  const can = canAssignWbs(p);
  return pl6Quiet('users', '还没有设计人', can ? '分配设计人以后，这里显示每个步骤的计划。' : '项目负责人分配设计人以后，这里显示每个步骤的计划。',
    can ? `<a class="button" href="#projects/matrix/${p.id}">分配设计人</a>` : '');
}

/* ---------- 3. Gantt (version 59: wkGantt) ---------- */
function pl6Tone(kind){return {done:'done', waived:'skip', late:'late', idle:'plan', progress:'run', review:'pl6-wait', returned:'pl6-back'}[kind] || 'plan';}
function pl6RowState(kind){return {done:'is-done', waived:'is-skipped', idle:'is-todo'}[kind] || 'is-active';}
// One list for the chart: phase rows, step rows, and under an expanded step its designers and their WBS flows.
function pl6GanttRows(p, m, shown){
  const open = pl6Open(m), rows = [];
  // Flows nobody holds yet come from every trade, so the same WBS code can stand twice: the trade tells them apart.
  const flowRow = (step, x, flow, depth) => ({kind:'flow', depth, state:flow.state, start:flow.start, due:flow.due, name:`${pl6Code(flow.code)} · ${flow.name}`, trade:!x.id ? String(flow.trade || '').replace(/设计$/, '') : '', label:pl6Code(flow.code), title:`${step.label} · ${pl6Name(x.id)} · ${pl6Code(flow.code, true)} ${flow.name}`,
    faces:'', tw:'', expand:null, open:`${x.id}:${step.key}:${flow.id}`, unit:pl6Unit(p, x, step.key, flow), actual:pl6Actual(p, x, step.key, flow)});
  for(const {ph, steps} of shown){
    rows.push({kind:'ph', ph});
    if(pl6PhFolded(p, ph)) continue;
    for(const v of steps){
      const {step, people} = v, one = people.length === 1 ? people[0] : null, tw = `s:${step.key}`;
      const flows = one ? pl6Flows(p, one) : [];
      const expand = one ? (one.flows.length > 1 ? open.has(tw) : null) : people.length > 1 ? open.has(tw) : null;
      rows.push({kind:'step', depth:0, state:v.state, start:v.start, due:v.due, name:step.label, label:step.label, title:step.label,
        faces:pl6StepFaces(people, one), tw, expand,
        open:`${one ? one.id : ''}:${step.key}::${one ? '' : pl6Rep(people, v.state)}`, unit:one ? pl6Unit(p, one, step.key) : '', many:expand !== null, sum:expand === true, kids:one ? 'flows' : 'people',
        actual:one && expand !== true ? pl6Actual(p, one, step.key) : null});
      if(!expand) continue;
      if(one){for(const flow of flows) rows.push(flowRow(step, one, flow, 1)); continue;}
      for(const x of people){
        const who = x.id ? member(x.id) : null, key = `p:${step.key}:${x.id}`, more = x.flows.length > 1 ? open.has(key) : null;
        rows.push({kind:'person', depth:1, state:x.state, start:x.start, due:x.due, name:pl6Name(x.id), label:pl6Name(x.id), title:`${step.label} · ${pl6Name(x.id)}`,
          faces:who ? `<span class="wg-face" title="${esc(who.name)}">${avatar(who)}</span>` : '', tw:key, expand:more, hidden:!x.flows.length && pl6Hidden(p, x.id),
          open:`${x.id}:${step.key}:`, unit:pl6Unit(p, x, step.key), many:more !== null, sum:more === true, kids:'flows',
          actual:more === true ? null : pl6Actual(p, x, step.key)});
        if(more) for(const flow of pl6Flows(p, x)) rows.push(flowRow(step, x, flow, 2));
      }
    }
  }
  return rows;
}
// A step row's faces: the designers who still have work on it (all of them before anyone finishes), none once all are through.
function pl6StepFaces(people, one){
  if(!people.length || (one && !one.id)) return '';
  const still = people.filter(x => !pl6Closed(x.state));
  return still.length ? `<span class="wg-face" title="${esc(`未完成：${still.map(x => pl6Name(x.id)).join(window.I18N?.lang?.() === 'en' ? ', ' : '、')}`)}">${v6Faces(still.map(x => x.id), 2)}</span>` : '';
}
function pl6GanttRange(p, rows){
  const dates = [todayDate()];
  for(const r of rows){
    if(r.kind === 'ph') dates.push(r.ph.start, r.ph.due);
    else dates.push(r.start, r.due, r.actual?.start, r.actual?.end);
  }
  if(p.due_at) dates.push(String(p.due_at).slice(0, 10));
  for(const ms of pl6Miles(p.id).items) dates.push(ms.due_at);
  const known = dates.filter(Boolean).sort();
  let min = deskGanttShift(known[0], -7), max = deskGanttShift(known.at(-1), 21);
  min = deskGanttShift(min, -((min.getUTCDay() + 6) % 7));       // the chart starts on a Monday
  max = deskGanttShift(max, (7 - max.getUTCDay()) % 7);
  return {min:deskGanttDateKey(min), days:deskGanttDayGap(min, max) + 1};
}
// The day the chart opens on: today when it falls between the first and the last bar, else the first bar of the
// work still open, else the first bar.
function pl6Anchor(rows, today){
  const bars = rows.filter(r => r.kind !== 'ph' && (r.start || r.due));
  if(!bars.length) return today;
  const from = r => r.start || r.due, to = r => r.due || r.start;
  const first = bars.map(from).sort()[0], last = bars.map(to).sort().at(-1);
  if(today >= first && today <= last) return today;
  return bars.filter(r => !pl6Closed(r.state)).map(from).sort()[0] || first;
}
function pl6Gantt(p, m){
  if(!m.total) return pl6NoPeople(p);
  const shown = pl6Shown(m);
  if(!shown.length) return pl6NoHit();
  const rows = pl6GanttRows(p, m, shown), zoom = pl6Zoom(), W = zoom === 'week' ? 12 : 26, can = pl6CanDate(p);
  // Display menu (section 8): milestones, actual dates and weekend bands can be left out.
  const rest = pl6Opt('rest'), showMiles = pl6Opt('miles'), showReal = pl6Opt('real');
  const miles = showMiles ? pl6Miles(p.id) : {items:[], ready:false, can:false};
  const {min, days} = pl6GanttRange(p, rows), today = todayDate(), width = days * W;
  const x = value => deskGanttDayGap(min, value) * W;
  const anchor = pl6Anchor(rows, today);
  const dueDay = p.due_at ? String(p.due_at).slice(0, 10) : '';
  /* One background for the whole chart height, behind every row: weekend bands, a hairline per day (per week when
     zoomed out) and a darker one where a month starts. The rows above it are transparent. */
  let months = '', ticks = '', ground = '';
  for(let i = 0; i < days;){
    const d = deskGanttShift(min, i), end = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1)), n = Math.min(days - i, deskGanttDayGap(d, end));
    months += `<span style="left:${i * W}px;width:${n * W}px"><b>${n * W > 64 ? pl6MonthName(deskGanttDateKey(d).slice(0, 7)) : ''}</b></span>`;
    i += n;
  }
  // In the week scale a Monday number that the today or due date mark would cover is left out.
  const marks = zoom === 'week' ? [today, dueDay].filter(Boolean).map(day => x(day) + W / 2) : [];
  for(let i = 0; i < days; i++){
    const d = deskGanttShift(min, i), dow = d.getUTCDay(), key = deskGanttDateKey(d), first = d.getUTCDate() === 1;
    if(zoom === 'day'){
      ticks += `<i class="${rest && (dow === 0 || dow === 6) ? 'is-off' : ''}${key === today ? ' is-today' : ''}${key === dueDay ? ' pl6-due-d' : ''}" style="left:${i * W}px;width:${W}px"${key === dueDay ? ` title="截止日期 ${dueDay}"` : key === today ? ' title="今天"' : ''}>${d.getUTCDate()}</i>`;
      if(dow === 6 && rest) ground += `<i class="pl6-off" style="left:${i * W}px;width:${Math.min(2, days - i) * W}px"></i>`;
      if(i) ground += `<i class="pl6-dl${first ? ' is-m' : ''}" style="left:${i * W}px"></i>`;
    }else{
      if(dow === 1) ticks += `<i style="left:${i * W}px;width:${7 * W}px"${marks.some(m => m > i * W - 14 && m < i * W + 34) ? ' class="pl6-hide"' : ''}>${d.getUTCDate()}</i>`;
      if(i && (dow === 1 || first)) ground += `<i class="pl6-dl${first ? ' is-m' : ''}" style="left:${i * W}px"></i>`;
    }
  }
  // The marks of today and of the project due date stand in the date row; their lines run the full height.
  if(zoom === 'week'){
    const pin = (day, cls, tip) => `<b class="pl6-pin ${cls}" style="left:${x(day) + W / 2}px" title="${tip}">${Number(day.slice(8, 10))}</b>`;
    ticks += `${dueDay && dueDay !== today ? pin(dueDay, 'is-due', `截止日期 ${dueDay}`) : ''}${pin(today, 'is-today', '今天')}`;
  }
  const line = r => {
    if(r.kind === 'ph'){
      const ph = r.ph, from = ph.start || ph.due, to = ph.due || ph.start;
      // Phase dates of a WBS project are set on V2's allocation page (its 调整排期 link), so the bar leads there.
      const place = from ? `left:${x(from)}px;width:${(deskGanttDayGap(from, to) + 1) * W}px` : '', tip = from ? `${ph.title} · 计划 ${from} 至 ${to}` : '';
      const bar = !from ? '' : can && p.wbs?.rows?.length
        ? `<a class="wg-bar is-sum pl6-phbar is-link" href="#projects/matrix/${p.id}" style="${place}" title="${esc(`${tip} · 调整排期`)}"></a>`
        : `<div class="wg-bar is-sum pl6-phbar" style="${place}" title="${esc(tip)}"></div>`;
      return `<li class="wg-ph"><div class="wg-name">${pl6PhFold(p, ph)}<small class="pl6-sub pl6-wt">权重 ${ph.share}%</small>${pl6DateCells({start:ph.start, due:ph.due}, false)}</div><div class="wg-track" style="width:${width}px">${bar}</div></li>`;
    }
    const tone = pl6Tone(r.state), from = r.start || r.due, to = r.due || r.start, drag = can && Boolean(r.unit) && Boolean(from);
    let bar = '';
    if(from){
      const size = (deskGanttDayGap(from, to) + 1) * W;
      const more = !can || !r.many ? '' : r.kids === 'people' ? '。展开后可拖动各设计人的时间条' : '。展开后可拖动各 WBS 的时间条';
      const tip = `${r.title} · 计划 ${from} 至 ${to}${more}`;
      bar = `<div class="wg-bar ${tone}${r.sum ? ' is-sum' : ''}${drag ? ' can-drag' : ''}" style="left:${x(from)}px;width:${size}px" data-pl6-open="${r.open}"${drag ? ` data-pl6-unit="${r.unit}"` : ''} data-from="${from}" data-to="${to}" title="${esc(tip)}">${drag ? '<i class="wg-h l" data-wg-h="l"></i>' : ''}<span class="wg-bar-t">${esc(r.label)}</span>${drag ? '<i class="wg-h r" data-wg-h="r"></i>' : ''}</div>`;
    }else if(can && r.unit){
      bar = `<button type="button" class="wg-set" style="left:${x(anchor) + 4}px" data-pl6-set="${r.unit}">${icon('plus')}<span>排日期</span></button>`;
    }else if(can && r.expand === false){
      bar = `<button type="button" class="wg-set" style="left:${x(anchor) + 4}px" data-pl6-tw="${r.tw}" title="展开后逐行排日期">${icon('plus')}<span>排日期</span></button>`;
    }
    // Work still open runs up to today's line (the middle of today), not past it.
    const a = showReal ? r.actual : null, realW = a ? (deskGanttDayGap(a.start, a.end) + (a.open && a.end === today ? .5 : 1)) * W : 0;
    const real = a ? `<i class="wg-real ${tone}" style="left:${x(a.start)}px;width:${Math.max(W / 2, realW)}px" title="${esc(a.open ? `实际 ${a.start} 开始，进行中` : `实际 ${a.start} 至 ${a.end}`)}"></i>` : '';
    const twist = r.expand === null ? '<span class="pl6-tw" aria-hidden="true"></span>'
      : `<button type="button" class="pl6-tw" data-pl6-tw="${r.tw}" aria-expanded="${r.expand}" aria-label="${r.expand ? '收起' : '展开'}" title="${r.expand ? '收起' : '展开'}">${icon('chevron')}</button>`;
    return `<li class="wg-row${r.depth ? ' is-sub' : ''}${r.depth > 1 ? ' pl6-l3' : ''} ${pl6RowState(r.state)}${real ? ' pl6-real' : ''}"><div class="wg-name" role="button" tabindex="0" data-pl6-open="${r.open}" title="${esc(r.title)}">${twist}${v6Glyph(r.state)}<span class="wg-t">${esc(r.name)}</span>${r.trade ? `<small class="pl6-sub">${esc(r.trade)}</small>` : ''}${r.faces}${pl6DateCells(r, can)}</div><div class="wg-track" style="width:${width}px">${bar}${real}</div></li>`;
  };
  const due = dueDay ? `<i class="wg-due" style="left:${x(dueDay) + W}px"></i>` : '';
  const dots = [['plan','idle'],['run','progress'],['pl6-wait','review'],['pl6-back','returned'],['done','done'],['late','late']];
  const legend = `<div class="gt-legend is-dots wg-legend" aria-label="图例"><span class="wg-key"><i class="wg-smp is-plan"></i>计划</span>${showReal ? '<span class="wg-key"><i class="wg-smp is-real"></i>实际</span>' : ''}${dueDay ? '<span class="wg-key"><i class="wg-smp pl6-smp-due"></i>项目截止</span>' : ''}${miles.items.length ? '<span class="wg-key"><i class="pl6-smp-ms" aria-hidden="true"></i>里程碑</span>' : ''}<span class="wg-sep" aria-hidden="true"></span>${dots.map(([tone, kind]) => `<span><i class="${tone}"></i>${v6StateName(kind)}</span>`).join('')}</div>`;
  const hintText = can ? '拖动一位设计人的时间条改日期，拖两头只改开始或完成。点时间条打开步骤。' : '点时间条打开步骤。计划日期由超级管理员安排。';
  const hint = `<span class="v6-help pl6-hint" title="${esc(hintText)}" aria-label="${esc(hintText)}" tabindex="0">${icon('help')}</span>`;
  const tools = `<div class="wg-tools"><div class="seg" role="group" aria-label="刻度">${[['day','按天'],['week','按周']].map(([key, label]) => `<button type="button" data-pl6-zoom="${key}" aria-pressed="${zoom === key}">${label}</button>`).join('')}</div><button type="button" class="button compact" data-pl6-today>${icon('calendar')}<span>回到今天</span></button>${miles.can && pl6.mileForm !== p.id ? `<button type="button" class="button compact dk-mile-btn" data-pl6-mile-add>${icon('flag')}<span>添加里程碑</span></button>` : ''}<span class="grow"></span>${hint}</div><div class="pl6-keys">${legend}</div>${pl6.mileForm === p.id && miles.can ? pl6MileForm(p) : ''}`;
  const paneW = Number(uiPref('pl6Pane')) || 0;
  return `${tools}<div class="wg" data-w="${W}" data-min="${min}" data-anchor="${anchor}"${paneW ? ` style="--pl6-name:${paneW}px"` : ''}><div class="wg-scroll" tabindex="0" role="region" aria-label="甘特图"><div class="wg-box" style="--wg-w:${width}px">
    <div class="wg-head"><div class="wg-name"><span>步骤</span><span class="grow"></span><span class="pl6-dh">开始</span><span class="pl6-dh">完成日</span><span class="pl6-pane-grip" role="separator" aria-orientation="vertical" title="拖动调整左栏宽度，双击恢复"></span></div><div class="wg-track" style="width:${width}px"><span class="wg-months">${months}</span><span class="wg-ticks">${ticks}</span></div></div>
    <div class="wg-over pl6-ground" aria-hidden="true"><div class="wg-name"></div><div class="wg-track" style="width:${width}px">${ground}</div></div>
    <ul class="wg-list">${pl6MileRow(p, miles, x, W, width)}${rows.map(line).join('')}</ul>
    <div class="wg-over pl6-lines" aria-hidden="true"><div class="wg-name"></div><div class="wg-track" style="width:${width}px">${pl6MileLines(miles, x, W)}<i class="wg-now" style="left:${x(today) + W / 2}px"></i>${due}</div></div>
  </div></div></div>`;
}
// Where the chart stands: the place the person left it, else today a little in from the left (version 59: wkGanttPlace).
function pl6GanttPlace(el, force){
  const box = el.querySelector('.wg-scroll'), wg = box?.closest('.wg');
  if(!box) return;
  const key = `${state.user.id}:${el.dataset.project}:${wg.dataset.w}`;
  if(force !== true && pl6.at?.key === key){box.scrollLeft = pl6.at.left; box.scrollTop = pl6.at.top; return;}
  // Round six: opening (and "Back to today"), today stands about a third of the way into the visible chart, so the
  // work just done and the work ahead are both in view. A chart that today does not reach (a plan that has not
  // begun, or one long finished) opens at the first bar of the work still open. A chart not laid out yet waits for
  // the call one frame later, so no wrong place is remembered.
  const W = Number(wg.dataset.w), today = todayDate();
  const name = wg.querySelector('.wg-head .wg-name')?.getBoundingClientRect().width || 0, room = box.clientWidth - name;
  if(room <= 0) return;
  const max = deskGanttDateKey(deskGanttShift(wg.dataset.min, Math.round((box.scrollWidth - name) / W)));
  const inside = today >= wg.dataset.min && today <= max;
  const day = force === true || inside ? today : wg.dataset.anchor || today;
  const at = deskGanttDayGap(wg.dataset.min, day) * W;
  const left = Math.max(0, Math.round(day === today ? at - room / 3 : at - 32));
  if(force === true && !matchMedia('(prefers-reduced-motion: reduce)').matches) box.scrollTo({left, behavior:'smooth'}); else box.scrollLeft = left;
  pl6.at = {key, left, top:box.scrollTop};
}
// A name that does not fit inside its bar is written to the right of it.
function pl6GanttFit(el){
  const bars = [...el.querySelectorAll('.wg-bar:not(.is-sum)')];
  for(const bar of bars){bar.classList.remove('pl6-out'); const label = bar.querySelector('.wg-bar-t'); if(label){label.style.maxWidth = ''; label.style.visibility = '';}}
  const out = bars.map(bar => {const label = bar.querySelector('.wg-bar-t'); return Boolean(label) && label.scrollWidth > label.clientWidth + 1;});
  bars.forEach((bar, i) => {bar.classList.toggle('pl6-out', out[i]); bar.classList.remove('pl6-out-l');});
  // Where the chart ends before the name does, the name stands to the left of the bar.
  bars.forEach((bar, i) => {
    if(!out[i]) return;
    const label = bar.querySelector('.wg-bar-t'), track = bar.parentElement;
    const right = parseFloat(bar.style.left) + parseFloat(bar.style.width), need = label.offsetWidth + 6;
    if(right + need > track.clientWidth && parseFloat(bar.style.left) > need) bar.classList.add('pl6-out-l');
  });
  pl6GanttLabels();
}
// A bar that slides under the name column keeps the visible part of its name (version 59: dkGanttLabels).
function pl6GanttLabels(){
  for(const box of document.querySelectorAll('pl6-view .wg-scroll')){
    const name = box.querySelector('.wg-head .wg-name');
    if(!name) continue;
    const edge = name.getBoundingClientRect().right;
    // A month whose name no longer fits beside the name column leaves its name out rather than show a part of it.
    for(const b of box.querySelectorAll('.wg-months b')){
      const span = b.parentElement.getBoundingClientRect();
      b.style.visibility = span.right - Math.max(span.left, edge) < b.scrollWidth + 4 ? 'hidden' : '';
    }
    for(const label of box.querySelectorAll('.wg-bar:not(.pl6-out) > .wg-bar-t')){
      const bar = label.parentElement.getBoundingClientRect(), cut = bar.left < edge, room = bar.right - Math.max(bar.left, edge) - 12;
      label.style.maxWidth = cut ? `${Math.max(0, room)}px` : '';
      label.style.visibility = cut && room < 36 ? 'hidden' : '';
    }
    const right = box.getBoundingClientRect().right - 6;
    // A milestone's name stands to the right of its diamond, or to the left where the visible chart ends first.
    for(const mark of box.querySelectorAll('.wg-m')){
      const label = mark.querySelector('.wg-m-t'), dot = mark.querySelector('i')?.getBoundingClientRect();
      if(!label || !dot) continue;
      const w = Math.min(label.scrollWidth, parseFloat(label.style.maxWidth) || label.scrollWidth) + 10, at = dot.left + dot.width / 2;
      const fitsRight = at + w <= right, fitsLeft = at - w >= edge;
      mark.classList.toggle('pl6-m-l', !fitsRight && fitsLeft);
      mark.classList.toggle('pl6-m-off', at < edge || at > right);
    }
    // Milestones beyond either edge of the visible days: the nearest one is named at that edge.
    const msTrack = box.querySelector('.wg-ms .wg-track');
    if(msTrack){
      const marks = [...msTrack.querySelectorAll('.wg-m')].map(mark => ({mark, at:(mark.querySelector('i')?.getBoundingClientRect().left || 0) + 6}));
      const before = marks.filter(m => m.at < edge), after = marks.filter(m => m.at > right);
      const view = box.clientWidth - (edge - box.getBoundingClientRect().left);
      // The room an edge note may take: up to the nearest milestone still in view (its diamond and its name).
      const seen = marks.filter(m => m.at >= edge && m.at <= right).map(m => m.mark.getBoundingClientRect());
      const room = {l:(seen.length ? Math.min(...seen.map(r => r.left)) : right) - edge - 12, r:right - (seen.length ? Math.max(...seen.map(r => r.right)) : edge) - 12};
      for(const [side, list] of [['l', before], ['r', after]]){
        let cue = msTrack.querySelector(`.pl6-cue.is-${side}`);
        const hit = side === 'l' ? list.at(-1) : list[0], free = Math.min(260, room[side], view / 2);
        if(!hit || free < 44){cue?.remove(); continue;}
        if(!cue){cue = document.createElement('span'); cue.className = `pl6-cue pl6-mcue is-${side}`; cue.setAttribute('aria-hidden', 'true'); msTrack.append(cue);}
        const label = hit.mark.querySelector('.wg-m-t')?.textContent || '', tip = list.map(m => m.mark.title).join('\n');
        // Too little room for a name: how many milestones lie that way.
        const text = free >= 96 ? label : String(list.length);
        cue.innerHTML = `${side === 'l' ? icon('chevron') : ''}<span>${esc(text)}</span>${side === 'r' ? icon('chevron') : ''}`;
        cue.title = tip;
        cue.style.maxWidth = `${free}px`;
        if(side === 'l'){cue.style.left = `${box.scrollLeft + 4}px`; cue.style.right = '';}
        else{cue.style.left = `${box.scrollLeft + view - 4}px`; cue.style.transform = 'translate(-100%,-50%)';}
      }
    }
    // Work that lies wholly to the left of the visible days keeps a small mark at the left edge: its finish date.
    const shown = box.scrollLeft;
    for(const row of box.querySelectorAll('.wg-list > .wg-row')){
      const track = row.querySelector('.wg-track'), bars = [...row.querySelectorAll('.wg-bar, .wg-real')];
      let cue = track?.querySelector('.pl6-cue');
      if(!track || !bars.length){cue?.remove(); continue;}
      const end = Math.max(...bars.map(b => b.getBoundingClientRect().right));
      if(end > edge + 2){cue?.remove(); continue;}
      const to = bars.map(b => b.dataset.to || '').filter(Boolean).sort().at(-1) || '';
      if(!cue){cue = document.createElement('span'); cue.className = 'pl6-cue'; cue.setAttribute('aria-hidden', 'true'); track.append(cue);}
      const text = to ? pl6Day(to) : '';
      cue.innerHTML = `${icon('chevron')}${text ? `<span>${esc(text)}</span>` : ''}`;
      cue.title = to ? pl6T(`在左边，计划 ${to} 完成`) : pl6T('在左边');
      cue.style.left = `${shown + 4}px`;
    }
  }
}

/* ---------- 3a. Milestones (round three; version 59: wkMiles, wkMileChip, wkMileOpen, dkMileForm) ----------
   Key dates of the project that are not design steps (factory test, shipment). V2 has none: plan_miles.py keeps them.
   Everyone who sees the project reads them; the people V2 lets set plan dates (the super administrator) change them.
   On the Gantt: a row under the header with a diamond at each date (several on one day stack, the row grows), a
   full-height line per day, green when reached, red when past and not reached. */
function pl6Miles(pid){
  const hit = pl6.miles?.get(pid);
  if(!hit){pl6MilesLoad(pid); return {items:[], can:false, ready:false};}
  return hit;
}
function pl6MilesLoad(pid, force = false){
  pl6.miles ??= new Map();
  pl6.mload ??= new Set();
  if(pl6.mload.has(pid) && !force) return;
  pl6.mload.add(pid);
  api(`projects/${pid}/milestones`).then(out => pl6MilesSet(pid, out)).catch(() => {pl6.miles.set(pid, {items:[], can:false, ready:true});});
}
function pl6MilesSet(pid, out){
  pl6.miles.set(pid, {items:out.items || [], can:Boolean(out.can_edit), ready:true});
  for(const view of document.querySelectorAll(`pl6-view.is-on[data-project="${pid}"]`)) pl6Paint(view);
}
function pl6MileTone(ms){return ms.done_at ? 'done' : ms.due_at < todayDate() ? 'late' : 'plan';}
function pl6MileWhen(ms){
  if(ms.done_at) return '已达成';
  const left = deskGanttDayGap(todayDate(), ms.due_at);
  return left === 0 ? '今天' : left > 0 ? `还有 ${left} 天` : `已过 ${-left} 天`;
}
function pl6MileNext(pid){return pl6Miles(pid).items.find(ms => !ms.done_at) || null;}
function pl6MileRow(p, miles, x, W, width){
  const list = miles.items;
  // The row stands for everyone, so a person who cannot add one learns that milestones exist and who sets them.
  if(!miles.ready) return '';
  const at = day => x(day) + W / 2, days = [...new Set(list.map(ms => ms.due_at))].sort(), seen = new Map(), lineH = 24;
  const tall = 36 + lineH * (Math.max(1, ...days.map(d => list.filter(ms => ms.due_at === d).length)) - 1);
  const marks = list.map(ms => {
    const nth = seen.get(ms.due_at) || 0, next = days[days.indexOf(ms.due_at) + 1];
    seen.set(ms.due_at, nth + 1);
    const tone = pl6MileTone(ms), prev = days[days.indexOf(ms.due_at) - 1];
    // The name stands to the right of its diamond; where the chart ends first it stands to the left, so it is never cut.
    const right = Math.min(next ? at(next) - at(ms.due_at) - 24 : width - at(ms.due_at) - 18, 260);
    const left = Math.min(prev ? at(ms.due_at) - at(prev) - 24 : at(ms.due_at) - 18, 260);
    const flip = right < 120 && left > right;
    const room = flip ? left : right;
    const label = room >= 40 ? `<span class="wg-m-t" style="max-width:${room}px">${esc(ms.title)}</span>` : '';
    const tip = esc(`${ms.title} · ${ms.due_at} · ${pl6T(pl6MileWhen(ms))}${ms.note ? ` · ${ms.note}` : ''}`);
    const place = `left:${at(ms.due_at)}px;top:${18 + lineH * nth}px`;
    return `<button type="button" class="wg-m is-${tone}${flip ? ' pl6-m-l' : ''}" style="${place}" data-pl6-mile="${ms.id}" title="${tip}" aria-haspopup="${miles.can ? 'dialog' : 'true'}"><i aria-hidden="true"></i>${label}</button>`;
  }).join('');
  const none = list.length ? `<small class="pl6-sub">${list.length}</small>` : miles.can ? `<small class="pl6-sub pl6-ms-none">还没有</small>`
    : `<small class="pl6-sub pl6-ms-none" title="里程碑由超级管理员设置">由超级管理员设置</small>`;
  return `<li class="wg-ph wg-ms pl6-ms"${tall > 36 ? ` style="height:${tall}px"` : ''}><div class="wg-name"><strong>里程碑</strong>${none}</div><div class="wg-track" style="width:${width}px">${marks}</div></li>`;
}
function pl6T(text){return window.I18N ? I18N.t(text) : text;}
function pl6MileLines(miles, x, W){
  const list = miles.items, days = [...new Set(list.map(ms => ms.due_at))].sort();
  const tone = d => {const ms = list.filter(one => one.due_at === d); return ms.some(one => pl6MileTone(one) === 'late') ? 'late' : ms.every(one => pl6MileTone(one) === 'done') ? 'done' : 'plan';};
  return days.map(d => `<i class="wg-mline is-${tone(d)}" style="left:${x(d) + W / 2}px"></i>`).join('');
}
// A milestone for a person who cannot change it: what it is, when, and who sets it, in a small pop-over at the diamond.
function pl6MilePeek(p, mark){
  const ms = pl6Miles(p.id).items.find(one => one.id === Number(mark.dataset.pl6Mile));
  document.querySelector('.pl6-mpop')?.remove();
  if(!ms) return;
  const tone = pl6MileTone(ms), pop = document.createElement('div');
  pop.className = 'pl6-mpop'; pop.setAttribute('role', 'dialog'); pop.setAttribute('aria-label', ms.title);
  pop.innerHTML = `<div class="pl6-mpop-h"><i class="pl6-smp-ms is-${tone}" aria-hidden="true"></i><strong>${esc(ms.title)}</strong></div>
    <p class="pl6-mpop-d"><span>${esc(pl6Day(ms.due_at))}</span><b class="is-${tone}">${esc(pl6MileWhen(ms))}</b></p>${ms.note ? `<p class="pl6-mpop-n">${esc(ms.note)}</p>` : ''}
    <p class="pl6-mpop-w">里程碑由超级管理员设置</p>`;
  document.body.append(pop);
  const r = mark.querySelector('i')?.getBoundingClientRect() || mark.getBoundingClientRect(), w = pop.offsetWidth, h = pop.offsetHeight;
  const left = Math.max(8, Math.min(innerWidth - w - 8, r.left + r.width / 2 - 24)), below = r.bottom + 8 + h < innerHeight - 8;
  pop.style.left = `${left}px`; pop.style.top = `${below ? r.bottom + 8 : Math.max(8, r.top - 8 - h)}px`;
  pl6.peek = mark;
  requestAnimationFrame(() => pop.classList.add('is-on'));
}
function pl6MilePeekClose(refocus){
  const pop = document.querySelector('.pl6-mpop');
  if(!pop) return;
  pop.remove();
  if(refocus && pl6.peek?.isConnected) pl6.peek.focus({preventScroll:true});
  pl6.peek = null;
}
document.addEventListener('pointerdown', event => {if(!event.target.closest?.('.pl6-mpop, [data-pl6-mile]')) pl6MilePeekClose(false);}, true);
document.addEventListener('keydown', event => {if(event.key === 'Escape' && document.querySelector('.pl6-mpop')){event.stopPropagation(); pl6MilePeekClose(true);}}, true);
document.addEventListener('scroll', () => pl6MilePeekClose(false), true);
// Version 59's date field of the Plan bulk fill (v60-sheet.js): the date typed as 2026-12-18, or picked from the
// calendar behind its button. The sheet's own listeners drive the button and the picker.
function pl6DateField(name, value='', label='日期'){
  return `<span class="sh6-fill-dw pl6-dw"><input type="text" name="${name}" value="${esc(value)}" inputmode="numeric" maxlength="10" autocomplete="off" placeholder="例如 ${esc(todayDate())}" aria-label="${esc(label)}，年-月-日" required><button type="button" class="sh6-cal-btn" data-sh6-fill-cal aria-label="选择日期" title="选择日期">${icon('calendar')}</button><input type="date" class="sh6-cal-pick" tabindex="-1" aria-hidden="true" data-sh6-fill-date></span>`;
}
function pl6ParseDay(text){
  const m = /^(\d{4})[-/.年](\d{1,2})[-/.月](\d{1,2})日?$/.exec(String(text || '').trim());
  if(!m) return '';
  const iso = `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`, d = new Date(`${iso}T00:00:00Z`);
  return Number.isFinite(d.getTime()) && d.toISOString().slice(0, 10) === iso ? iso : '';
}
// The inline form under the Gantt toolbar (version 59: dkMileForm), with its one explanation line.
function pl6MileForm(p){
  return `<form class="dk-mileform pl6-mileform" data-pl6-mileform="${p.id}" novalidate><p class="dk-mf-tip">项目必须赶上的关键日子，例如出厂试验、发货。不派给谁做，只用来对照计划。</p><label class="dk-mf"><span>名称</span><input name="title" maxlength="60" autocomplete="off" placeholder="例如：客户确认图纸" required></label><div class="dk-mf dk-mf-d"><span>日期</span>${pl6DateField('due_at')}</div><button type="submit" class="button primary compact">添加</button><button type="button" class="button compact" data-pl6-mile-cancel>取消</button><p class="sub-error" role="alert" hidden></p></form>`;
}
// Editing one milestone: name, date, note, reached, and delete (version 59: wkMileOpen).
function pl6MileOpen(p, id){
  const ms = pl6Miles(p.id).items.find(one => one.id === Number(id));
  if(!ms) return;
  openDialog('编辑里程碑', `<form data-pl6-miledit="${ms.id}" data-project="${p.id}" novalidate><p class="form-error" role="alert" hidden></p><p class="fp-form-tip">项目必须赶上的关键日子。到了就勾上“已经达成”。</p>${field('title', '名称', ms.title, {required:true, attrs:'maxlength="60" autocomplete="off"'})}<div class="field pl6-mf-date"><label>日期 <span class="muted" aria-hidden="true">*</span></label>${pl6DateField('due_at', ms.due_at)}</div>${field('note', '说明（可不填）', ms.note || '', {attrs:'maxlength="200" autocomplete="off" placeholder="例如：客户在现场验收"'})}<label class="fp-check"><input type="checkbox" name="done"${ms.done_at ? ' checked' : ''}><span>已经达成</span></label><div class="detail-actions pl6-mile-acts"><button type="button" class="button danger" data-pl6-mile-del="${ms.id}">删除</button><span class="grow"></span><button type="button" class="button" data-action="close">取消</button><button type="submit" class="button primary">保存</button></div></form>`);
  dialog.querySelector('[name=title]')?.focus();
}
async function pl6MileSend(pid, method, sub, body){
  const out = await api(`projects/${pid}/milestones${sub}`, {method, body});
  pl6MilesSet(pid, out);
  return out;
}
document.addEventListener('submit', event => {
  const add = event.target.closest?.('form[data-pl6-mileform]'), edit = event.target.closest?.('form[data-pl6-miledit]');
  if(!add && !edit) return;
  event.preventDefault();
  const form = add || edit, pid = Number(add ? add.dataset.pl6Mileform : edit.dataset.project);
  const error = form.querySelector('.sub-error, .form-error'), title = form.elements.title.value.trim(), due = pl6ParseDay(form.elements.due_at.value);
  const fail = text => {error.textContent = pl6T(text); error.hidden = false;};
  if(!title){fail('请填写里程碑的名称。'); form.elements.title.focus(); return;}
  if(!due || due < '2000-01-01'){fail(form.elements.due_at.value.trim() ? '日期要写成 年-月-日，例如 2026-12-18。' : '请填写里程碑的日期。'); form.elements.due_at.focus(); return;}
  const submit = form.querySelector('[type=submit]'); submit.disabled = true;
  const body = add ? {title, due_at:due, note:''} : {title, due_at:due, note:form.elements.note.value.trim(), done:form.elements.done.checked};
  pl6.mileForm = add ? null : pl6.mileForm;
  pl6MileSend(pid, add ? 'POST' : 'PATCH', add ? '' : `/${edit.dataset.pl6Miledit}`, body).then(() => {
    if(edit) closeDialog();
    showToast(add ? '里程碑已添加，甘特图上也标出来了' : '已保存');
  }).catch(problem => {if(add) pl6.mileForm = pid; fail(problem.message); submit.disabled = false;});
});
document.addEventListener('click', event => {
  const del = event.target.closest?.('[data-pl6-mile-del]');
  if(!del) return;
  const form = del.closest('form'), pid = Number(form.dataset.project);
  del.disabled = true;
  pl6MileSend(pid, 'DELETE', `/${del.dataset.pl6MileDel}`, {}).then(() => {closeDialog(); showToast('里程碑已删除');})
    .catch(problem => {del.disabled = false; showToast(problem.message, true);});
});

/* ---------- 3b. Dates typed in the left pane (round three; V2 let a planner fill dates directly) ----------
   Two narrow columns, 开始 and 完成, on every row that stands for one set of dates (a designer's step, one WBS flow,
   a step with one designer). For the people V2 lets set plan dates each cell is a date field drawn with version
   59's overlay (.dk-dwrap/.dk-dshow): the short date, or 未排期, until it has the focus. Enter or leaving the field
   saves through the same V2 calls as dragging; Esc puts the old date back; Tab moves to the next date. Other rows
   show their dates as text. */
function pl6DateCells(r, can){
  if(r.hidden && !r.start && !r.due) return `<span class="pl6-dc pl6-dc2 is-text is-none" title="${esc(pl6HiddenTip)}">不显示</span>`;
  const late = name => name === 'start' && r.state === 'idle' && r.start && r.start < todayDate() ? ` pl6-ls" data-ls="${esc(r.start)}` : '';
  const cell = (value, name) => {
    const label = name === 'start' ? '计划开始' : '计划完成';
    if(can && r.unit) return `<span class="pl6-dc dk-dwrap${late(name)}"><span class="dk-dshow${value ? '' : ' is-none'}" aria-hidden="true">${value ? value.slice(5) : '未排期'}</span><input type="date" class="pl6-date" value="${esc(value || '')}" data-was="${esc(value || '')}" data-pl6-date="${name}" data-unit="${esc(r.unit)}" aria-label="${label}" title="${value ? esc(late(name) ? `应于 ${value} 开始，还没有开始` : value) : ''}"></span>`;
    // A row with dates of its own says when it has none; a step that sums several rows leaves the cell to its rows.
    const none = r.unit || r.kind === 'person' ? '未排期' : '';
    return `<span class="pl6-dc is-text${value ? '' : ' is-none'}${late(name)}" title="${value ? esc(late(name) ? `应于 ${value} 开始，还没有开始` : value) : ''}">${value ? value.slice(5) : none}</span>`;
  };
  return `${cell(r.start, 'start')}${cell(r.due, 'due')}`;
}
function pl6DateCommit(input){
  const cell = input.closest('.wg-name'), view = input.closest('pl6-view'), p = view && project(Number(view.dataset.project));
  if(!p || !cell || input.value === input.dataset.was) return;
  const other = cell.querySelector(`.pl6-date[data-pl6-date="${input.dataset.pl6Date === 'start' ? 'due' : 'start'}"]`);
  let start = input.dataset.pl6Date === 'start' ? input.value : other?.dataset.was || '', due = input.dataset.pl6Date === 'due' ? input.value : other?.dataset.was || '';
  if(!input.value || input.value < '2000-01-01'){input.value = input.dataset.was; return;}
  // A step needs both dates: the first one typed stands for both until the other is set.
  if(!start) start = due;
  if(!due) due = start;
  if(start > due){input.value = input.dataset.was; showToast('计划开始不能晚于计划完成。', true); return;}
  input.dataset.was = input.value;
  const show = input.previousElementSibling;
  if(show){show.textContent = input.value.slice(5); show.classList.remove('is-none');}
  const box = view.querySelector('.wg-scroll');
  if(box) pl6.at = {key:`${state.user.id}:${p.id}:${box.closest('.wg').dataset.w}`, left:box.scrollLeft, top:box.scrollTop};
  pl6SaveDates(p, input.dataset.unit, start, due);
}
document.addEventListener('keydown', event => {
  const input = event.target.closest?.('pl6-view .pl6-date');
  if(!input) return;
  if(event.key === 'Escape'){event.preventDefault(); event.stopPropagation(); input.value = input.dataset.was; input.blur(); return;}
  if(event.key === 'Enter'){event.preventDefault(); event.stopPropagation(); input.blur();}
}, true);
document.addEventListener('focusout', event => {
  const input = event.target.closest?.('pl6-view .pl6-date');
  if(input) pl6DateCommit(input);
});
// Widening the left pane: drag the edge of its header; a double click goes back to the standard width.
document.addEventListener('pointerdown', event => {
  const grip = event.target.closest?.('pl6-view .pl6-pane-grip');
  if(!grip || event.button !== 0) return;
  event.preventDefault(); event.stopPropagation();
  const wg = grip.closest('.wg'), name = grip.closest('.wg-name'), x0 = event.clientX;
  const dates = name.querySelectorAll('.pl6-dh'), extra = [...dates].reduce((sum, el) => sum + el.getBoundingClientRect().width, 0);
  const w0 = name.getBoundingClientRect().width - extra;
  let w = w0;
  grip.setPointerCapture(event.pointerId);
  document.body.classList.add('v6-rz-dragging');
  const move = e => {w = Math.round(Math.max(160, Math.min(520, w0 + e.clientX - x0))); wg.style.setProperty('--pl6-name', `${w}px`); pl6GanttLabels();};
  const up = () => {
    grip.removeEventListener('pointermove', move); grip.removeEventListener('pointerup', up);
    document.body.classList.remove('v6-rz-dragging');
    if(w !== w0){uiPrefSet('pl6Pane', w); const view = wg.closest('pl6-view'); if(view) pl6GanttFit(view);}
  };
  grip.addEventListener('pointermove', move); grip.addEventListener('pointerup', up);
}, true);
document.addEventListener('dblclick', event => {
  const grip = event.target.closest?.('pl6-view .pl6-pane-grip');
  if(!grip) return;
  uiPrefSet('pl6Pane', null);
  grip.closest('.wg').style.removeProperty('--pl6-name');
  const view = grip.closest('pl6-view'); if(view) pl6GanttFit(view);
});

/* ---------- 4. Saving dates through V2 (version 59: wkGanttCommit) ---------- */
function pl6UnitParts(unit){const [kind, owner, key, flow] = String(unit).split(':'); return {kind, owner:Number(owner), key, flow:flow ? Number(flow) : null};}
function pl6FlowRows(p, u){
  const track = p.wbs && wbsDesignerTracks(p).get(u.owner);
  return track?.flows.find(flow => flow.flow_id === u.flow) || null;
}
async function pl6SaveDates(p, unit, start, due){
  const view = document.querySelector(`pl6-view[data-project="${p.id}"].is-on`);
  if(!pl6CanDate(p)) return;
  // One call for this step and, with the shift switch on, the later steps of its flow (section 8: pl6Move).
  await pl6Move(p, unit, start, due);
  if(view?.isConnected) pl6Paint(view);
}
// The 排日期 button: V2's date dialog for a WBS flow, two date fields for a step in the project record.
function pl6SetDates(p, unit){
  const u = pl6UnitParts(unit);
  if(!pl6CanDate(p)) return;
  if(u.kind === 'f'){
    const flow = pl6FlowRows(p, u);
    if(flow) wbsEdit(p, 'date', flow.group.map(row => row.id), u.key, flow.trade);
    return;
  }
  const dates = p.step_schedules?.[u.owner]?.[u.key] || {};
  openDialog(`${fileCategoryName(u.key)} · ${pl6Name(u.owner)}`, `<form data-pl6-dates="${esc(unit)}" data-project="${p.id}"><p class="form-error" role="alert" hidden></p><div class="form-grid">${field('start_at', '计划开始', dates.start_at || '', {type:'date', required:true})}${field('due_at', '计划完成', dates.due_at || '', {type:'date', required:true})}</div><div class="detail-actions"><button type="button" class="button" data-action="close">取消</button><button type="submit" class="button primary">保存</button></div></form>`);
  dialog.querySelector('[name=start_at]')?.focus();
}
document.addEventListener('submit', event => {
  const form = event.target.closest?.('form[data-pl6-dates]');
  if(!form) return;
  event.preventDefault();
  const start = form.elements.start_at.value, due = form.elements.due_at.value, error = form.querySelector('.form-error');
  if(start > due){error.textContent = '计划开始不能晚于计划完成。'; error.hidden = false; return;}
  const p = project(Number(form.dataset.project)), unit = form.dataset.pl6Dates;
  closeDialog();
  if(p) pl6SaveDates(p, unit, start, due);
});

/* ---------- 5. Workflow: version 59's own (desk.js section 23: wkFlow, dkFlowCols, dkFlowCard, dkFlowNote, dkFlowWho,
   dkFlowWire, dkFlowAfter, dkRound; desk.js section 11: the milestones strip; dkBranchForm: adding a branch) ----------
   Round six, second pass (the owner: "the ver 59 design of workflow and allowing adding branch, etc is so good why r we
   not keeping them"). Version 59's markup and classes, so desk.css draws it: one lane per phase, a grid of equal cards
   that wraps with connectors, finished steps as quiet grey cards, a step's branches in a row under it with a stem and a
   tree, "Branches n/m" on the step, a dashed "Add branch" card, the legend, the milestones strip and the due-date end.
   V2's data fills it: a step's designers are its branches (their own share of the step, opened in the step window),
   and a manager can add branches of their own under any step (plan_branches.py), open them and mark them done. */

// Branches added by hand (plan_branches.py), loaded once per project like the milestones.
function pl6Br(pid){
  const hit = pl6.br?.get(pid);
  if(!hit){pl6BrLoad(pid); return {items:[], can:false, ready:false};}
  return hit;
}
function pl6BrLoad(pid, force = false){
  pl6.br ??= new Map();
  pl6.bload ??= new Set();
  if(pl6.bload.has(pid) && !force) return;
  pl6.bload.add(pid);
  api(`projects/${pid}/branches`).then(out => pl6BrSet(pid, out)).catch(() => {pl6.br.set(pid, {items:[], can:false, ready:true});});
}
function pl6BrSet(pid, out){
  pl6.br.set(pid, {items:out.items || [], can:Boolean(out.can_edit), ready:true});
  for(const view of document.querySelectorAll(`pl6-view.is-on[data-project="${pid}"]`)) pl6Paint(view);
}
function pl6BrState(b){
  if(b.done_at) return 'done';
  if(b.due_at && b.due_at < todayDate()) return 'late';
  return 'idle';
}
// Version 59's rule: 172 px the narrowest card, 28 px between cards, 30 px inside each side of a lane.
function pl6FlowCols(el){
  const W = el.clientWidth || pl6.flowW || Math.max(560, window.innerWidth - 300);
  pl6.flowW = W;
  return Math.max(2, Math.min(6, Math.floor((W - 2 - 60 + 28) / (172 + 28))));
}
// One treatment per state, as the legend: done grey fill, in progress blue edge, to sign off and returned amber edge,
// overdue red edge, not started a hairline (version 59's classes; V2's two waiting states added).
function pl6CardState(kind){return {idle:'is-todo', progress:'is-active', review:'pl6-wait', returned:'pl6-back', late:'is-active is-late', done:'is-done', waived:'is-skipped'}[kind] || 'is-todo';}
function pl6When(kind, start, due, end){
  if(kind === 'waived') return '已免做';
  if(kind === 'done') return end ? `${pl6Day(end)} 完成` : '已完成';
  return pl6Range(start, due);
}
// Who a designer's step waits for, in V2's words for the sign-off stage (version 59: "等王总审核").
function pl6Waits(x){
  const pending = x.node?.pending, id = pending && pending.stage !== 'returned' && pending.handler_id ? pending.handler_id : x.handler;
  if(!id) return '待审签';
  return `${pl6Roles[pending?.stage] || '审签'}：${esc(memberName(id))}`;
}
// The one line that matters (version 59: dkFlowNote): overdue days, days left, who it waits for, ready to start.
function pl6Note(kind, v, ready){
  const today = todayDate();
  if(kind === 'late'){const from = v.lateDue || v.due; return from ? `<span class="wf-note is-late">逾期 ${deskGanttDayGap(from, today)} 天</span>` : '<span class="wf-note is-late">已逾期</span>';}
  if(kind === 'returned') return `<span class="wf-note pl6-n-wait">${v.back || '已退回'}</span>`;
  if(kind === 'review') return `<span class="wf-note pl6-n-wait" title="${esc(String(v.wait || '待审签').replace(/<[^>]*>/g, ''))}">${v.wait || '待审签'}</span>`;
  if(kind === 'progress'){
    const left = v.due ? deskGanttDayGap(today, v.due) : null;
    return left != null && left >= 0 && left <= 7 ? `<span class="wf-note pl6-n-soon">${left === 0 ? '今天到期' : `剩 ${left} 天`}</span>` : '';
  }
  if(kind === 'idle') return v.locked ? '<span class="wf-note pl6-n-lock" title="设计准备完成后才能开始">待准备就绪</span>' : ready ? '<span class="wf-note is-ready">可以开始</span>' : '';
  return '';
}
function pl6Who(id){
  const one = id ? member(id) : null;
  return one ? `<span class="wf-who">${avatar(one)}<span>${esc(one.name)}</span></span>` : '<span class="wf-who is-none">待分配</span>';
}
// Version 59's card (dkFlowCard): the glyph and the name; the person, or the branches' faces and "Branches n/m"; the
// date and the one note.
function pl6Card(c){
  return `<button type="button" class="wf-card ${pl6CardState(c.state)}${c.kid ? ' is-kid' : ''}" ${c.hit} title="${esc(c.title)}"><span class="wf-t">${v6Glyph(c.state)}<strong>${esc(c.name)}</strong></span><span class="wf-mid">${c.who}</span><span class="wf-foot"><span class="wf-date">${c.when}</span>${pl6Closed(c.state) ? '' : c.note}</span></button>`;
}
// The latest completion date among the designers of a finished step.
function pl6DoneDay(p, people, key){
  return people.map(x => x.state === 'done' ? pl6Actual(p, x, key)?.end || '' : '').sort().at(-1) || '';
}
// A step's branches: its designers when it has several (V2's own split of the step), then the branches added by hand.
// A step of one designer with branches of its own keeps that designer as its first branch.
function pl6Kids(p, step, own){
  const people = step.people.length > 1 || own.length ? step.people : [];
  return [...people.map(x => ({kind:'person', x, state:x.state, who:x.id})), ...own.map(b => ({kind:'own', b, state:pl6BrState(b), who:b.owner_id}))];
}
function pl6StepCard(p, v, kids, ready){
  const {step, people} = v, one = people.length === 1 ? people[0] : null;
  let who;
  if(kids.length){
    const done = kids.filter(k => pl6Closed(k.state)).length;
    who = `<span class="wf-who" title="${esc(`${done}/${kids.length} 个分支完成`)}">${v6Faces(kids.map(k => k.who), 3)}<span>分支 ${done}/${kids.length}</span></span>`;
  }else who = pl6Who(one ? one.id : 0);
  const review = people.filter(x => x.state === 'review'), back = people.filter(x => x.state === 'returned');
  const handlers = [...new Set(review.map(pl6Waits))];
  const note = pl6Note(v.state, {lateDue:v.lateDue, due:v.due, start:v.start,
    wait:handlers.length === 1 ? handlers[0] : `${review.length} 待审签`,
    back:one ? '已退回' : back.length === 1 ? `已退回：${esc(pl6Name(back[0].id))}` : `${back.length} 人已退回`,
    locked:people.length > 0 && people.every(x => x.node?.locked)}, ready);
  return pl6Card({state:v.state, hit:`data-pl6-open="${one ? one.id : ''}:${step.key}::${one ? '' : pl6Rep(people, v.state)}"`, title:step.label, name:step.label, who,
    when:pl6When(v.state, v.start, v.due, v.state === 'done' ? pl6DoneDay(p, people, step.key) : ''), note});
}
// One branch card (version 59: dkFlowCard of a branch). A designer's share opens in the step window; a branch added
// by hand opens its own small window.
function pl6KidCard(p, step, k, ready){
  if(k.kind === 'own'){
    const b = k.b, left = b.due_at && !b.done_at ? deskGanttDayGap(todayDate(), b.due_at) : null;
    const note = k.state === 'late' ? `<span class="wf-note is-late">逾期 ${-left} 天</span>` : left != null && left <= 7 ? `<span class="wf-note pl6-n-soon">${left === 0 ? '今天到期' : `剩 ${left} 天`}</span>` : '';
    return pl6Card({kid:true, state:k.state, hit:`data-pl6-br="${b.id}"`, title:b.title, name:b.title, who:pl6Who(b.owner_id),
      when:b.done_at ? `${pl6Day(b.done_at)} 完成` : b.due_at ? pl6Range('', b.due_at) : '<span class="fp-none">未排期</span>', note});
  }
  const x = k.x, one = x.id ? member(x.id) : null, flows = x.flows.length, closed = x.flows.filter(flow => pl6Closed(flow.state)).length;
  // The person is named once: the name is the card's title; the line under it their face and their WBS flows done.
  const trade = one?.team || String(x.flows[0]?.trade || '').replace(/设计$/, '');
  const sub = flows ? `WBS 流程 ${closed}/${flows}` : pl6Hidden(p, x.id) ? '其他团队' : trade;
  const who = one ? `<span class="wf-who">${avatar(one)}${sub ? `<span>${esc(sub)}</span>` : ''}</span>` : pl6Who(0);
  const note = pl6Note(x.state, {lateDue:x.lateDue, due:x.due, start:x.start, wait:pl6Waits(x), back:'已退回', locked:Boolean(x.node?.locked)}, ready && Boolean(x.start || x.due));
  return pl6Card({kid:true, state:x.state, hit:`data-pl6-open="${x.id}:${step.key}:"`, title:`${step.label} · ${pl6Name(x.id)}`, name:pl6Name(x.id), who,
    when:pl6When(x.state, x.start, x.due, x.state === 'done' ? pl6Actual(p, x, step.key)?.end || '' : ''), note});
}
// Version 59's form under a step (dkBranchForm): a name and who does it.
function pl6BrForm(p, m, key){
  const people = m.people.filter(x => x.id).map(x => member(x.id)).filter(Boolean).sort((a, b) => a.name.localeCompare(b.name, 'zh-CN'));
  return `<form class="dk-addkid" data-pl6-brform="${p.id}:${key}" novalidate><input name="title" maxlength="60" autocomplete="off" placeholder="分支名称" aria-label="分支名称"><select name="owner_id" aria-label="负责人">${option('', '不指定负责人', '')}${people.map(one => option(one.id, one.name, '')).join('')}</select><button type="submit" class="button compact primary">添加</button><button type="button" class="button compact" data-pl6-brcancel>取消</button><p class="sub-error" role="alert" hidden></p></form>`;
}
// The branches of the step that is due next show; every other step folds them (its card still says "Branches n/m"),
// and the control under the card unfolds them. A step with branches added by hand that are still open shows them too.
// The choice is remembered for the account.
function pl6BrShown(p, step, current, own){
  const saved = (uiPref('v6Fold') || {})[`pl6:br:${p.id}:${step.key}`];
  if(saved != null) return !saved;
  return step.key === current || own.some(b => !b.done_at);
}
/* Round six, message 10 (the owner kept version 60's count badges): a phase head says how many of its steps are
   done in one pill; the bar beside it carries the weighted progress (the figure in its title, no second percentage).
   A phase that is through is quiet: a check, the count and the day its last step finished, no bar. The same in
   Workflow, Table and Gantt; pass a phase of the plan model (v6Model). */
function pl6PhSteps(ph){const steps = ph?.steps || []; return {n:steps.length, done:steps.filter(step => pl6Closed(step.state)).length};}
function pl6PhCount(p, ph, bar=true){
  const {n, done} = pl6PhSteps(ph);
  if(!n) return '';
  if(done >= n){
    const end = ph.steps.map(step => pl6DoneDay(p, step.people || [], step.key)).sort().at(-1) || '';
    return `<span class="pl6-phc is-through">${icon('check')}<span>${done}/${n} 步完成</span>${end ? `<span class="pl6-phend">${pl6Day(end)} 完成</span>` : ''}</span>`;
  }
  const pct = Math.max(0, Math.min(99, Math.floor(Number(ph.percent) || 0))), tip = esc(`按权重 ${pct}%`);
  return `<span class="pl6-phc"><b class="v6-pill" title="${tip}">${done}/${n} 步完成</b>${bar ? `<span class="pg fp-ph-bar" role="img" aria-label="进度 ${pct}%" title="${tip}"><i style="width:${pct}%"></i></span>` : ''}</span>`;
}
function pl6Flow(p, m, el){
  if(!m.total) return pl6NoPeople(p);
  const N = pl6FlowCols(el), filtered = pl6Filtered(p.id), f = pl6F(p.id), br = pl6Br(p.id);
  const hits = new Map(pl6Shown(m).flatMap(v => v.steps).map(v => [v.step.key, v]));
  const ready = m.current?.step?.key, closedProject = p.status === 'closed';
  const ownHit = b => (!f.who || String(b.owner_id || 0) === f.who) && !(f.open && b.done_at);
  const hideDone = pl6Opt('done');
  const lanes = m.phases.map((ph, i) => {
    // Display menu (section 8): a folded phase keeps its head; "Hide completed steps" leaves finished steps out.
    const folded = pl6PhFolded(p, ph), steps = hideDone ? ph.steps.filter(step => !pl6Closed(step.state)) : ph.steps;
    const cells = folded ? '' : steps.map((step, j) => {
      const hit = hits.get(step.key), dim = filtered && !hit;
      // A step that the filters leave out stays on the map, dimmed, with all its branches.
      const v = hit || {step, people:step.people, state:step.state, start:step.start, due:step.due, lateDue:step.lateDue};
      const own = br.items.filter(b => b.step_key === step.key), kids = pl6Kids(p, step, own).filter(k => !hideDone || !pl6Closed(k.state));
      const can = br.can && !closedProject, formOpen = pl6.brForm === `${p.id}:${step.key}`;
      const shown = formOpen || (kids.length > 0 && pl6BrShown(p, step, ready, own));
      // Under the card, on hover and focus (version 59's wf-sprout): add the first branch, or fold and unfold them.
      const sprout = kids.length ? `<button type="button" class="wf-sprout pl6-twig" data-pl6-twig="${step.key}" aria-expanded="${shown}">${icon('down')}<span>${shown ? '收起分支' : `展开 ${kids.length} 个分支`}</span></button>`
        : can && !formOpen ? `<button type="button" class="wf-sprout" data-pl6-sprout="${step.key}" title="把这一步分成几件可以同时做的事">${icon('plus')}<span>添加分支</span></button>` : '';
      let html = `<li class="wf-cell${dim ? ' is-dim' : ''}${sprout ? ' can-sprout' : ''}${shown ? ' pl6-forked' : ''}" data-step="${step.key}">${pl6StepCard(p, v, kids, step.key === ready)}${sprout}</li>`;
      if(shown){
        // The branches use the grid of the steps above them: from the step's own column to the right where they fit,
        // moved left where they do not, from the first column (and wrapping) when there are more than a row.
        const total = kids.length + (formOpen ? 2 : can ? 1 : 0), start = total >= N ? 0 : Math.min(j % N, N - total);
        const first = n => n === 0 ? ` style="grid-column-start:${start + 1}"` : '';
        const hitIds = new Set((hit?.people || []).map(x => x.id));
        const items = kids.map((k, n) => {
          const off = filtered && (k.kind === 'own' ? !ownHit(k.b) : !hitIds.has(k.x.id));
          return `<li class="wf-kid${off ? ' is-dim' : ''}" data-kid="${k.kind === 'own' ? `b${k.b.id}` : `d${k.x.id}`}"${first(n)}>${pl6KidCard(p, step, k, step.key === ready)}</li>`;
        });
        if(formOpen) items.push(`<li class="wf-kid is-form" data-kid="add"${first(kids.length)}>${pl6BrForm(p, m, step.key)}</li>`);
        else if(can) items.push(`<li class="wf-kid is-add" data-kid="add"${first(kids.length)}><button type="button" class="wf-add" data-pl6-sprout="${step.key}">${icon('plus')}<span>添加分支</span></button></li>`);
        html += `<li class="wf-fork" data-of="${step.key}"><ul class="wf-kids" style="--wf-n:${N}">${items.join('')}</ul></li>`;
      }
      return html;
    }).join('');
    const body = cells ? `<div class="wf-body"><svg class="wf-wires" aria-hidden="true" focusable="false"></svg><ol class="wf-grid" style="--wf-n:${N}">${cells}</ol></div>` : '';
    return `<section class="wf-lane is-reached${i ? ' is-next' : ''}${body ? '' : ' pl6-shut'}" aria-label="${ph.title}"><header class="wf-head"><span class="fp-ph-no">${i + 1}</span><h3>${pl6PhFold(p, ph)}</h3><span class="wf-sub">权重 ${ph.share}%</span><span class="grow"></span>${pl6PhCount(p, ph)}</header>${body}</section>`;
  }).join('');
  // The legend speaks of the cards only; the connectors have one colour and mean "comes before".
  const sample = (cls, kind) => `<span><i class="wf-sw${cls}" aria-hidden="true"></i>${v6StateName(kind)}</span>`;
  const assign = canAssignWbs(p) && !canRootTask() ? `<a class="text-button pl6-assign" href="#projects/matrix/${p.id}">分配设计人</a>` : '';
  const nobody = !m.people.some(x => x.id) ? `<span class="pl6-nobody">${icon('users')}<span>${canAssignWbs(p) ? '还没有分配设计人' : '还没有分配设计人，由项目负责人在 WBS 分配里派工'}</span></span>` : '';
  const legend = `<div class="dk-legend wf-legend" aria-label="图例">${sample(' is-done', 'done')}${sample(' is-run', 'progress')}${sample(' pl6-wait', 'review')}${sample(' pl6-back', 'returned')}${sample(' is-late', 'late')}${sample('', 'idle')}${nobody || assign ? `<span class="grow"></span>${nobody}${assign}` : ''}</div>`;
  // Last, the delivery: where the flow ends and how many days are left (version 59: wf-end).
  const left = m.dueAt && !m.closed ? m.daysLeft : null;
  const end = m.dueAt ? `<div class="wf-end${left != null && left < 0 ? ' is-late' : ''}">${icon('flag')}<span>交付日期</span><b>${m.dueAt}</b>${left == null ? '' : `<span class="wf-end-n">${left >= 0 ? `离交付还有 ${left} 天` : `交付已过 ${-left} 天`}</span>`}</div>` : '';
  return `${pl6Opt('miles') ? pl6MileStrip(p) : ''}<section class="fp-flow wf" aria-label="流程" data-n="${N}">${legend}${lanes}${end}</section>`;
}
// Version 59's milestones strip above the flow (desk.js wkMileStrip, dkMileForm, wkMileChip).
function pl6MileStrip(p){
  const miles = pl6Miles(p.id), list = miles.items, can = miles.can && p.status !== 'closed', open = pl6.mileForm === p.id;
  // The flow chart only shows the milestones that exist; they are added on the Gantt, where dates are set.
  if(!miles.ready || !list.length) return '';
  const add = '';
  const chip = ms => {
    const tone = pl6MileTone(ms), tip = esc(`${ms.title} · ${ms.due_at}${ms.note ? ` · ${ms.note}` : ''}`);
    return `<button type="button" class="xm-chip dk-chip is-${tone}" data-pl6-mile="${ms.id}" title="${tip}"><i class="xm-d is-${tone}" aria-hidden="true"></i><span class="xm-t">${esc(ms.title)}</span><em>${pl6Day(ms.due_at)}</em><small class="is-${tone}">${pl6MileWhen(ms)}</small></button>`;
  };
  return `<section class="dk-ms pl6-ms-strip" aria-label="里程碑"><header><h4>${icon('flag')}<span>里程碑</span>${list.length ? `<b class="th-n">${list.length}</b>` : '<small class="pl6-ms-none">还没有</small>'}</h4><span class="grow"></span>${add}</header>${list.length ? `<div class="dk-ms-list">${list.map(chip).join('')}</div>` : ''}${open ? pl6MileForm(p) : ''}</section>`;
}
// A bent line with small arcs at its corners; half-pixel coordinates keep a 1.5 px line sharp (version 59: dkRound).
function pl6Round(pts, r){
  const f = v => Math.round(v) + .5;
  pts = pts.map(([x, y]) => [f(x), f(y)]).filter((p, i, all) => !i || Math.abs(p[0] - all[i - 1][0]) > .5 || Math.abs(p[1] - all[i - 1][1]) > .5);
  if(pts.length < 2) return '';
  let d = `M${pts[0][0]} ${pts[0][1]}`;
  for(let i = 1; i < pts.length; i++){
    const [x, y] = pts[i], next = pts[i + 1];
    if(!next){d += `L${x} ${y}`; break;}
    const [px, py] = pts[i - 1], [nx, ny] = next;
    const d1 = Math.hypot(x - px, y - py), d2 = Math.hypot(nx - x, ny - y), k = Math.min(r, d1 / 2, d2 / 2);
    d += `L${x - (x - px) / d1 * k} ${y - (y - py) / d1 * k}Q${x} ${y} ${x + (nx - x) / d2 * k} ${y + (ny - y) / d2 * k}`;
  }
  return d;
}
// The connectors, measured from the cards (version 59: dkFlowWire). In a row: a straight line and an arrow. Where a
// row wraps: from the end of the row round the right gutter, back along the gap above the next row, into its first
// card. A step's branches: one stem down from the middle of the step, then across to each branch (dotted to "Add").
function pl6FlowWire(root){
  for(const body of root.querySelectorAll('.wf-body')){
    const svg = body.querySelector('.wf-wires'), B = body.getBoundingClientRect();
    if(!svg || !B.width) continue;
    const R = el => {const r = el.getBoundingClientRect(); return {l:r.left - B.left, r:r.right - B.left, t:r.top - B.top, b:r.bottom - B.top, x:(r.left + r.right) / 2 - B.left, y:(r.top + r.bottom) / 2 - B.top};};
    const cells = [...body.querySelectorAll('.wf-cell')].map(el => ({el, dim:el.classList.contains('is-dim'), ...R(el.querySelector('.wf-card'))}));
    if(!cells.length){svg.innerHTML = ''; continue;}
    const out = [], G = 17;
    const path = (pts, cls) => {const d = pl6Round(pts, 7); if(d) out.push(`<path class="${cls}" d="${d}"/>`);};
    const left = Math.min(...cells.map(c => c.l)), right = Math.max(...cells.map(c => c.r));
    cells.forEach((b, i) => {
      if(!i) return;
      const a = cells[i - 1], cls = `wf-w${a.dim && b.dim ? ' is-dim' : ''}`;
      if(Math.abs(a.t - b.t) < 6) path([[a.r + 1, a.y], [b.l - 7, a.y]], cls);
      else path([[a.r + 1, a.y], [right + 15, a.y], [right + 15, b.t - G], [left - 15, b.t - G], [left - 15, b.y], [b.l - 7, b.y]], cls);
      const hx = Math.round(b.l) - 2, hy = Math.round(Math.abs(a.t - b.t) < 6 ? a.y : b.y) + .5;
      out.push(`<path class="${cls} is-head" d="M${hx - 7} ${hy - 4}L${hx} ${hy}L${hx - 7} ${hy + 4}Z"/>`);
    });
    for(const fork of body.querySelectorAll('.wf-fork')){
      const p = cells.find(c => c.el.dataset.step === fork.dataset.of);
      const kids = [...fork.querySelectorAll('.wf-kid')].map(el => ({add:el.dataset.kid === 'add', ...R(el.firstElementChild)}));
      if(!p || !kids.length) continue;
      const rows = [];
      for(const k of kids){const row = rows.find(r => Math.abs(r[0].t - k.t) < 6); if(row) row.push(k); else rows.push([k]);}
      const y1 = rows[0][0].t - G, near = y1 - p.b < 40;
      // Right under the step: the stem goes straight down. With other branches between: down the gap at the card's left.
      const stem = near ? [[p.x, p.b + 1], [p.x, y1]] : [[p.x, p.b + 1], [p.x, p.b + G], [p.l - 14, p.b + G], [p.l - 14, y1]];
      rows.forEach((row, n) => {
        const y = row[0].t - G;
        for(const k of row){
          const lead = n === 0 ? stem : [...stem, [left - 15, y1], [left - 15, y]];
          const tree = `wf-w is-tree${p.dim ? ' is-dim' : ''}`;
          // A wrapped row: the gutter is the tree's own line (solid); only the last turn into "Add" is dotted, so the
          // dotted line never draws a frame round the branch above it.
          if(k.add && n > 0){path(lead, tree); path([[left - 15, y], [k.x, y], [k.x, k.t - 1]], `${tree} is-add`);}
          else path([...lead, [k.x, y], [k.x, k.t - 1]], `${tree}${k.add ? ' is-add' : ''}`);
        }
      });
    }
    svg.innerHTML = out.join('');
  }
}
// After painting: draw the wires, and follow the width (version 59: dkFlowAfter). The work waits for the next frame, so
// a redraw never changes the size of what is being observed inside the observer's own turn.
function pl6FlowAfter(el){
  pl6.ro?.disconnect();
  const root = el.querySelector('.wf');
  if(!root) return;
  pl6FlowWire(root);
  let queued = false;
  const ro = pl6.ro = new ResizeObserver(() => {
    if(queued) return;
    queued = true;
    requestAnimationFrame(() => {
      queued = false;
      if(!root.isConnected || pl6.ro !== ro) return ro.disconnect();
      if(String(pl6FlowCols(el)) !== root.dataset.n){ro.disconnect(); pl6Paint(el); return;}
      pl6FlowWire(root);
    });
  });
  pl6.ro.observe(root);
  for(const body of root.querySelectorAll('.wf-body')) pl6.ro.observe(body);
}
document.fonts?.ready?.then(() => {
  for(const el of document.querySelectorAll('pl6-view.is-on')){const root = el.querySelector('.wf'); if(root) pl6FlowWire(root); else pl6GanttFit(el);}
});

/* 5a. Branches: add, open, mark done (version 59: dkBranchForm, the branch's own panel). */
function pl6BrSend(pid, method, sub, body){
  return api(`projects/${pid}/branches${sub}`, {method, body}).then(out => {pl6BrSet(pid, out); return out;});
}
// A branch added by hand: what it is, who does it, by when; a manager changes it, the person it is given to marks it done.
function pl6BrOpen(p, id){
  const br = pl6Br(p.id), b = br.items.find(one => one.id === Number(id));
  if(!b) return;
  const step = v6Model(p.id)?.phases.flatMap(ph => ph.steps).find(s => s.key === b.step_key);
  const can = br.can && p.status !== 'closed', mine = !can && b.owner_id === state.user.id && p.status !== 'closed';
  const kind = pl6BrState(b), status = `<span class="tag ${kind === 'done' ? 'green' : kind === 'late' ? 'red' : 'gray'}">${v6StateName(kind)}</span>`;
  const of = `<p class="fp-form-of pl6-br-of"><span>${esc(step?.label || '')}</span>${status}</p>`;
  let content, footer;
  if(can){
    const m = pl6Trim(v6Model(p.id));
    const ids = [...new Set([...(m?.people || []).filter(x => x.id).map(x => x.id), ...(b.owner_id ? [b.owner_id] : [])])].map(member).filter(Boolean);
    content = `${of}${field('title', '分支名称', b.title, {required:true, attrs:'maxlength="60" autocomplete="off"'})}${selectField('owner_id', '负责人', `${option('', '不指定负责人', b.owner_id || '')}${ids.map(one => option(one.id, one.name, b.owner_id || '')).join('')}`)}<div class="field pl6-mf-date"><label>计划完成</label>${pl6DateField('due_at', b.due_at || '', '计划完成').replace(' required', '')}</div><label class="fp-check"><input type="checkbox" name="done"${b.done_at ? ' checked' : ''}><span>已完成</span></label>`;
    footer = `<button type="button" class="button danger" data-pl6-br-del="${b.id}">删除</button><span class="grow"></span><button type="button" class="button" data-action="close">取消</button><button type="submit" class="button primary">保存</button>`;
  }else{
    const fact = (k, v) => `<div><dt>${k}</dt><dd>${v}</dd></div>`;
    content = `${of}<dl class="pl6-br-facts">${fact('负责人', b.owner_id ? pl6Who(b.owner_id) : '<span class="fp-none">未指定</span>')}${fact('计划完成', b.due_at ? esc(b.due_at) : '<span class="fp-none">未排期</span>')}${b.done_at ? fact('完成', esc(String(b.done_at).slice(0, 10))) : ''}</dl>`;
    footer = mine ? `<span class="grow"></span><button type="button" class="button" data-action="close">关闭</button><button type="button" class="button primary" data-pl6-br-done="${b.id}" data-done="${b.done_at ? 0 : 1}">${b.done_at ? '重新打开' : '标为完成'}</button>`
      : `<span class="grow"></span><button type="button" class="button" data-action="close">关闭</button>`;
  }
  openDialog(b.title, `<form data-pl6-bredit="${b.id}" data-project="${p.id}" novalidate><p class="form-error" role="alert" hidden></p>${content}<div class="detail-actions pl6-mile-acts">${footer}</div></form>`);
  dialog.querySelector(can ? '[name=title]' : '[data-pl6-br-done], [data-action=close]')?.focus();
}
document.addEventListener('submit', event => {
  const add = event.target.closest?.('form[data-pl6-brform]'), edit = event.target.closest?.('form[data-pl6-bredit]');
  if(!add && !edit) return;
  event.preventDefault();
  const form = add || edit, error = form.querySelector('.sub-error, .form-error');
  const fail = text => {error.textContent = pl6T(text); error.hidden = false;};
  const title = form.elements.title.value.trim();
  if(!title){fail('请填写分支名称。'); form.elements.title.focus(); return;}
  const submit = form.querySelector('[type=submit]'); submit.disabled = true;
  if(add){
    const [pid, key] = form.dataset.pl6Brform.split(':');
    pl6BrSend(Number(pid), 'POST', '', {step_key:key, title, owner_id:form.elements.owner_id.value || null}).then(() => {
      pl6.brForm = null;
      v6FoldAll([`pl6:br:${pid}:${key}`], false, true);   // the new branch's row stays open
      for(const view of document.querySelectorAll(`pl6-view.is-on[data-project="${pid}"]`)) pl6Paint(view, `.wf-fork[data-of="${key}"] [data-pl6-sprout]`);
      showToast('分支已添加');
    }).catch(problem => {fail(problem.message); submit.disabled = false;});
    return;
  }
  const raw = form.elements.due_at.value.trim(), due = raw ? pl6ParseDay(raw) : '';
  if(raw && !due){fail('日期要写成 年-月-日，例如 2026-12-18。'); form.elements.due_at.focus(); submit.disabled = false; return;}
  pl6BrSend(Number(form.dataset.project), 'PATCH', `/${form.dataset.pl6Bredit}`, {title, owner_id:form.elements.owner_id.value || null, due_at:due || null, done:form.elements.done.checked})
    .then(() => {closeDialog(); showToast('已保存');}).catch(problem => {fail(problem.message); submit.disabled = false;});
});
document.addEventListener('click', event => {
  const del = event.target.closest?.('[data-pl6-br-del]'), done = event.target.closest?.('[data-pl6-br-done]');
  if(!del && !done) return;
  const form = (del || done).closest('form'), pid = Number(form.dataset.project), button = del || done;
  button.disabled = true;
  const call = del ? pl6BrSend(pid, 'DELETE', `/${del.dataset.pl6BrDel}`, {}) : pl6BrSend(pid, 'PATCH', `/${done.dataset.pl6BrDone}`, {done:done.dataset.done === '1'});
  call.then(() => {closeDialog(); showToast(del ? '分支已删除' : done.dataset.done === '1' ? '分支已完成' : '分支已重新打开');})
    .catch(problem => {button.disabled = false; showToast(problem.message, true);});
});
document.addEventListener('keydown', event => {
  if(event.key !== 'Escape' || !event.target.closest?.('form[data-pl6-brform]')) return;
  event.preventDefault(); event.stopPropagation();
  const view = event.target.closest('pl6-view'), key = pl6.brForm?.split(':')[1];
  pl6.brForm = null;
  if(view) pl6Paint(view, `.wf-cell[data-step="${key}"] .wf-card`);
}, true);

/* ---------- 6. Painting and mounting ---------- */
// The place for the filters in the plan bar of the project page, made on first use and removed with the view.
function pl6Slot(el){
  const plan = el.closest('.design-plan'), who = plan?.querySelector('.pp6-plan-who') || plan?.querySelector('.pp6-plan-bar');
  if(!who) return null;
  let slot = who.querySelector(':scope > .pl6-slot');
  if(!slot){slot = document.createElement('div'); slot.className = 'pl6-slot'; who.append(slot);}
  slot.dataset.project = el.dataset.project; slot.dataset.view = el.dataset.kind;
  return slot;
}
// The view a control belongs to: its own, or for a filter in the plan bar the view under that bar.
function pl6ViewOf(target){
  const own = target.closest?.('pl6-view.is-on');
  if(own) return own;
  return target.closest?.('.pl6-slot')?.closest('.design-plan')?.querySelector('pl6-view.is-on') || null;
}
function pl6Paint(el, focus=''){
  const p = project(Number(el.dataset.project)), m = p && pl6Trim(v6Model(p.id)), kind = el.dataset.kind === 'flow' ? 'flow' : 'gantt';
  if(!m){el.innerHTML = ''; return;}
  pl6.cache = null;
  // A date field that has the focus (the person tabbed on while the last one saved) keeps it through the repaint.
  const active = document.activeElement?.closest?.('.pl6-date');
  if(!focus && active && el.contains(active)) focus = `.pl6-date[data-unit="${active.dataset.unit}"][data-pl6-date="${active.dataset.pl6Date}"]`;
  // The filters stand in the plan's own bar, on the row of the view switch, as in version 59.
  const slot = pl6Slot(el), tools = pl6Tools(p, m, kind);
  if(slot) slot.innerHTML = tools;
  el.innerHTML = `<section class="fp xs pl6" aria-label="设计计划">${slot ? '' : tools}<div class="xs-body is-${kind}">${kind === 'gantt' ? pl6Gantt(p, m) : pl6Flow(p, m, el)}</div></section>`;
  pl6.cache = null;
  if(focus) (el.querySelector(focus) || slot?.querySelector(focus))?.focus({preventScroll:true});
  if(kind === 'flow'){
    pl6FlowAfter(el);
    return;
  }
  pl6.ro?.disconnect();
  pl6GanttPlace(el);
  pl6GanttFit(el);
  // V2 places its own chart one frame after it paints the plan; this runs after that and keeps the place.
  queueMicrotask(() => requestAnimationFrame(() => {if(el.isConnected){pl6GanttPlace(el); pl6GanttFit(el);}}));
}
// The element paints itself where V2 or the project page puts a plan view. V2's own content stays when the element
// stands outside the page's Plan tab (the flow cards of the Overview, the project dialog).
customElements.define('pl6-view', class extends HTMLElement {
  connectedCallback(){
    if(!this.closest('[data-plan-body]') || this.closest('dialog') || !project(Number(this.dataset.project)) || typeof v6Model !== 'function') return;
    this.classList.add('is-on');
    pl6Paint(this);
  }
  disconnectedCallback(){
    if(!document.querySelector('pl6-view.is-on .wf')) pl6.ro?.disconnect();
    // Another view took the plan body: its filters go with it.
    for(const slot of document.querySelectorAll('.pl6-slot')) if(!slot.closest('.design-plan')?.querySelector('pl6-view.is-on, sh6-sheet')) slot.remove();
  }
});
function pl6Mount(kind, p, inner=''){return `<pl6-view data-kind="${kind}" data-project="${p.id}">${inner}</pl6-view>`;}
{
  const before = deskPlanGantt;
  deskPlanGantt = function(row, zoom){
    const p = row && project(row.projectId);
    return p ? pl6Mount('gantt', p, before(row, zoom)) : before(row, zoom);
  };
}
{
  const before = deskFlowCards;
  deskFlowCards = function(row){
    const p = row && project(row.projectId);
    return p ? pl6Mount('flow', p, before(row)) : before(row);
  };
}
// The project page lists its plan views here.
if(Array.isArray(window.pp6PlanViews)){
  for(const [key, label, symbol] of [['flow','流程','layers'],['gantt','甘特图','gantt']]){
    const view = window.pp6PlanViews.find(v => v.key === key);
    const mine = {render:(row, p) => pl6Mount(key, p || project(row.projectId)), mount(){}};
    if(view) Object.assign(view, mine); else window.pp6PlanViews.push({key, label, icon:symbol, ...mine});
  }
}

/* ---------- 7. Events ---------- */
// A step of several designers opens for the whole step when the project page can show that, else for the designer
// who sets its state (the late one first), the fourth part of the value.
function pl6Rep(people, kind){return (people.find(x => x.id && x.state === kind) || people.find(x => x.id && !pl6Closed(x.state)) || people.find(x => x.id) || people[0])?.id ?? '';}
function pl6OpenStep(p, value){
  const [owner, key, flow, rep] = String(value).split(':');
  if(typeof window.pp6OpenStep !== 'function') return;
  const shown = window.pp6OpenStep(p.id, owner === '' ? null : Number(owner), key, flow ? Number(flow) : null);
  if(!shown && owner === '' && rep) window.pp6OpenStep(p.id, Number(rep), key, null);
}
document.addEventListener('click', event => {
  // Letting go after a drag also makes a click; it must not open the step.
  if(pl6.dragged && event.target.closest?.('pl6-view .wg-bar')){event.preventDefault(); event.stopPropagation();}
}, true);
document.addEventListener('click', event => {
  const target = event.target, view = pl6ViewOf(target);
  if(!view) return;
  const p = project(Number(view.dataset.project));
  if(!p) return;
  const twist = target.closest('[data-pl6-tw]');
  if(twist){
    const m = pl6Trim(v6Model(p.id)), set = m && pl6Open(m), key = twist.dataset.pl6Tw;
    if(!set) return;
    if(set.has(key)) set.delete(key); else set.add(key);
    const box = view.querySelector('.wg-scroll');
    if(box) pl6.at = {key:`${state.user.id}:${p.id}:${box.closest('.wg').dataset.w}`, left:box.scrollLeft, top:box.scrollTop};
    pl6Paint(view, `.pl6-tw[data-pl6-tw="${key}"],.pl6-hit[data-pl6-tw="${key}"]`);
    return;
  }
  // A phase that is through unfolds and folds again; the choice holds while the page is open.
  // Workflow branches: fold and unfold, open the form to add one, cancel it, open one added by hand.
  const twig = target.closest('[data-pl6-twig]');
  if(twig){
    // Remembered for the account with the other folds (v6Fold), stored either way since the default depends on the step.
    const folded = twig.getAttribute('aria-expanded') === 'true';
    v6FoldAll([`pl6:br:${p.id}:${twig.dataset.pl6Twig}`], folded, !folded);
    pl6Paint(view, `[data-pl6-twig="${twig.dataset.pl6Twig}"]`); return;
  }
  const sprout = target.closest('[data-pl6-sprout]');
  if(sprout){pl6.brForm = `${p.id}:${sprout.dataset.pl6Sprout}`; pl6Paint(view, `form[data-pl6-brform="${pl6.brForm}"] [name=title]`); return;}
  if(target.closest('[data-pl6-brcancel]')){const key = pl6.brForm?.split(':')[1]; pl6.brForm = null; pl6Paint(view, `.wf-cell[data-step="${key}"] .wf-card`); return;}
  const own = target.closest('[data-pl6-br]');
  if(own){pl6BrOpen(p, own.dataset.pl6Br); return;}
  const zoom = target.closest('[data-pl6-zoom]');
  if(zoom){uiPrefSet('pl6Zoom', zoom.dataset.pl6Zoom === 'week' ? 'week' : null); pl6Paint(view, `[data-pl6-zoom="${zoom.dataset.pl6Zoom}"]`); return;}
  if(target.closest('[data-pl6-today]')){pl6GanttPlace(view, true); return;}
  if(target.closest('[data-pl6-mile-add]')){pl6.mileForm = p.id; pl6Paint(view, '[data-pl6-mileform] [name=title]'); return;}
  if(target.closest('[data-pl6-mile-cancel]')){pl6.mileForm = null; pl6Paint(view, '[data-pl6-mile-add]'); return;}
  const mile = target.closest('[data-pl6-mile]');
  if(mile){if(pl6Miles(p.id).can) pl6MileOpen(p, mile.dataset.pl6Mile); else pl6MilePeek(p, mile); return;}
  if(target.closest('[data-pl6-clear]')){Object.assign(pl6F(p.id), {who:'', month:'', open:false}); pl6Paint(view, '[data-pl6-f]'); return;}
  const set = target.closest('[data-pl6-set]');
  if(set){pl6SetDates(p, set.dataset.pl6Set); return;}
  const open = target.closest('[data-pl6-open]');
  if(open && !target.closest('.wg-h, .pl6-dc')) pl6OpenStep(p, open.dataset.pl6Open);
});
document.addEventListener('keydown', event => {
  if(event.key !== 'Enter' && event.key !== ' ') return;
  const name = event.target.matches?.('pl6-view .wg-name[data-pl6-open]') ? event.target : null;
  if(!name) return;
  event.preventDefault();
  const p = project(Number(name.closest('pl6-view').dataset.project));
  if(p) pl6OpenStep(p, name.dataset.pl6Open);
});
document.addEventListener('change', event => {
  const input = event.target, view = pl6ViewOf(input);
  if(!view || !input.matches('[data-pl6-f]')) return;
  const f = pl6F(Number(view.dataset.project));
  f[input.dataset.pl6F] = input.type === 'checkbox' ? input.checked : input.value;
  pl6Paint(view, `[data-pl6-f="${input.dataset.pl6F}"]`);
});
// Dragging a bar moves both dates; dragging an end changes one (version 59: the bar drag of work.js).
document.addEventListener('pointerdown', event => {
  if(event.button !== 0) return;
  const bar = event.target.closest?.('pl6-view .wg-bar.can-drag');
  if(!bar) return;
  const wg = bar.closest('.wg');
  pl6.drag = {unit:bar.dataset.pl6Unit, el:bar, view:bar.closest('pl6-view'), mode:event.target.dataset.wgH || 'm', x:event.clientX, W:Number(wg.dataset.w),
    left:parseFloat(bar.style.left), width:parseFloat(bar.style.width), from:bar.dataset.from, to:bar.dataset.to, days:0, on:false};
  event.preventDefault();
});
document.addEventListener('pointermove', event => {
  const d = pl6.drag;
  if(!d) return;
  const dx = event.clientX - d.x;
  if(!d.on && Math.abs(dx) < 4) return;
  d.on = true; d.el.classList.add('is-drag'); document.body.classList.add('wg-dragging');
  let days = Math.round(dx / d.W);
  const len = Math.round(d.width / d.W);
  if(d.mode === 'l') days = Math.min(days, len - 1);
  if(d.mode === 'r') days = Math.max(days, 1 - len);
  d.days = days;
  const shift = (day, n) => deskGanttDateKey(deskGanttShift(day, n));
  const start = d.mode === 'r' ? d.from : shift(d.from, days), due = d.mode === 'l' ? d.to : shift(d.to, days);
  d.el.style.left = `${d.left + (d.mode === 'r' ? 0 : days * d.W)}px`;
  d.el.style.width = `${d.width + (d.mode === 'm' ? 0 : d.mode === 'l' ? -days * d.W : days * d.W)}px`;
  let tip = d.el.querySelector('.wg-tip');
  if(!tip){tip = document.createElement('b'); tip.className = 'wg-tip'; d.el.append(tip);}
  tip.textContent = `${start.slice(5)} – ${due.slice(5)}`;
  d.start = start; d.due = due;
});
function pl6DragEnd(cancel){
  const d = pl6.drag;
  pl6.drag = null;
  if(!d) return;
  document.body.classList.remove('wg-dragging');
  d.el.classList.remove('is-drag');
  if(!d.on) return;
  pl6.dragged = true; setTimeout(() => {pl6.dragged = false;}, 60);
  const box = d.view.querySelector('.wg-scroll'), p = project(Number(d.view.dataset.project));
  if(box) pl6.at = {key:`${state.user.id}:${d.view.dataset.project}:${d.W}`, left:box.scrollLeft, top:box.scrollTop};
  if(cancel || !d.days || !p){if(d.view.isConnected) pl6Paint(d.view); return;}
  d.el.querySelector('.wg-tip')?.remove();
  pl6SaveDates(p, d.unit, d.start, d.due);
}
document.addEventListener('pointerup', () => pl6DragEnd(false));
document.addEventListener('pointercancel', () => pl6DragEnd(true));
document.addEventListener('scroll', event => {
  const box = event.target;
  if(!box.classList?.contains('wg-scroll') || !box.closest('pl6-view')) return;
  if(!pl6.drag) pl6.at = {key:`${state?.user?.id}:${box.closest('pl6-view').dataset.project}:${box.closest('.wg').dataset.w}`, left:box.scrollLeft, top:box.scrollTop};
  if(pl6.tick) return;
  pl6.tick = requestAnimationFrame(() => {pl6.tick = 0; pl6GanttLabels();});
}, true);

/* ---------- 8. Round six, message 9: the person decides what the plan shows, and later steps move with a date ----------
   The owner: "when there's too much on the screen have toggles that allow hiding certain stuff, or in the old version
   we have that option to shift all steps after when u move something on a gantt chart". Version 59's own controls:
   - the Display menu (v6DisplayMenu, v60.js): "Hide completed steps" (version 59: 只看没做完的) for all three plan
     views, and per view the milestones, the actual dates and the weekend bands; Unfold all and Fold all for phases;
   - a fold on every phase head (v6Fold), shared by Table, Workflow and Gantt; a finished phase starts folded;
   - "Shift later steps with a date change" (version 59: desk.js dkShiftOn, dk-shift, preference ganttShift) in the
     plan bar of the Gantt and of the Table, for the people V2 lets set plan dates. With it on, a finish date moved
     later (drag, resize, a typed date) moves every later step of the same flow that has not started by the same
     number of working days, in one call (plan_dates.py), and one Undo puts every date back.
   Every choice is remembered for the account (uiPref) and the menu's Reset returns it to the default. */
const pl6DmDefaults = {done:false, miles:true, real:true, rest:true};
function pl6Opt(pref){const saved = uiPref('pl6Display') || {}; return Object.hasOwn(saved, pref) ? Boolean(saved[pref]) : pl6DmDefaults[pref];}
function pl6OptSet(pref, value){
  const next = {...(uiPref('pl6Display') || {})};
  if(value === pl6DmDefaults[pref]) delete next[pref]; else next[pref] = value;
  uiPrefSet('pl6Display', Object.keys(next).length ? next : null);
}
// Phase folds: one key per project and phase, the same in every plan view.
function pl6PhKey(pid, ph){return `pl6:${pid}:${ph.key}`;}
function pl6PhDone(ph){return ph.total > 0 && ph.done >= ph.total;}
function pl6PhFolded(p, ph){return v6Folded(pl6PhKey(p.id, ph), pl6PhDone(ph));}
function pl6PhFold(p, ph){return v6Fold(pl6PhKey(p.id, ph), esc(ph.title), {def:pl6PhDone(ph), cls:'pl6-fold'});}
function pl6DmMenu(kind, p, m){
  const sw = (pref, label) => ({type:'switch', pref, label, default:pl6DmDefaults[pref]});
  const sections = [{rows:[sw('done', '隐藏已完成的步骤')]}];
  if(kind === 'gantt') sections.push({title:'还显示', rows:[sw('miles', '里程碑'), sw('real', '实际时间'), sw('rest', '周末')]});
  if(kind === 'flow') sections.push({title:'还显示', rows:[sw('miles', '里程碑')]});
  const phases = m?.phases || [];
  if(phases.length > 1){
    const folded = phases.filter(ph => pl6PhFolded(p, ph)).length;
    sections.push({rows:[{type:'html', html:`<div class="dp-row"><span>阶段</span><div class="seg" role="group" aria-label="阶段"><button type="button" data-action="view-pl6-folds" data-id="0" data-project="${p.id}" aria-pressed="${!folded}">全部展开</button><button type="button" data-action="view-pl6-folds" data-id="1" data-project="${p.id}" aria-pressed="${folded === phases.length}">全部收起</button></div></div>`}]});
  }
  // Reset also returns this project's phase and branch folds to their defaults.
  const onChange = pref => {
    if(pref === null){
      const all = {...(uiPref('v6Fold') || {})};
      for(const key of Object.keys(all)) if(key.startsWith(`pl6:${p.id}:`) || key.startsWith(`pl6:br:${p.id}:`)) delete all[key];
      uiPrefSet('v6Fold', Object.keys(all).length ? all : null);
    }
    pl6Repaint();
  };
  return v6DisplayMenu({key:'pl6Display', cls:'pl6-dm', sections, onChange});
}
// Redraws whichever plan view is open, keeping the Gantt where it was scrolled.
function pl6Repaint(){
  for(const view of document.querySelectorAll('pl6-view.is-on')){
    const box = view.querySelector('.wg-scroll');
    if(box) pl6.at = {key:`${state.user.id}:${view.dataset.project}:${box.closest('.wg').dataset.w}`, left:box.scrollLeft, top:box.scrollTop};
    pl6Paint(view);
  }
  if(typeof sh6Paint === 'function') for(const sheet of document.querySelectorAll('sh6-sheet')) sh6Paint(sheet);
  const menu = document.querySelector('details.v6-dm[data-v6dm="pl6Display"]');
  if(menu && v6Dm.get('pl6Display')?.open) menu.open = true;
}
document.addEventListener('v6-fold', event => {
  if(!event.detail.key.startsWith('pl6:')) return;
  event.preventDefault();
  pl6Repaint();
});
{
  const before = v60Action;
  v60Action = function(button, action, id){
    if(action === 'pl6-folds'){
      const p = project(Number(button.dataset.project)), m = p && v6Model(p.id);
      if(m) for(const ph of m.phases) v6FoldAll([pl6PhKey(p.id, ph)], id === '1', pl6PhDone(ph));
      pl6Repaint();
      document.querySelector(`[data-action="view-pl6-folds"][data-id="${id}"]`)?.focus({preventScroll:true});
      return true;
    }
    return before(button, action, id);
  };
}

// The shift switch (version 59's dk-shift label). On by default, as in version 59.
function pl6ShiftOn(){return uiPref('pl6Shift') !== false;}
function pl6ShiftTog(p){
  if(!pl6CanDate(p)) return '';
  return `<label class="xs-tog dk-shift pl6-shift" title="把一个步骤的完成日期往后改时，同一流程里后面还没开始的步骤一起往后挪同样的工作日"><input type="checkbox" data-pl6-shift${pl6ShiftOn() ? ' checked' : ''}><span>改期时后面的步骤一起顺延</span></label>`;
}
document.addEventListener('change', event => {
  const box = event.target;
  if(!box.matches?.('input[data-pl6-shift]')) return;
  uiPrefSet('pl6Shift', box.checked ? null : false);
  for(const other of document.querySelectorAll('input[data-pl6-shift]')) other.checked = box.checked;
});
// Not started: nothing submitted and no progress, whether or not it is already late.
function pl6NotStarted(x){return x.state === 'idle' || (x.state === 'late' && !x.value && !x.files);}
// The units after this one in the same flow that have not started and have dates: the later steps of the same
// designer in the project record, or the later steps of the same WBS flow (whoever holds them).
function pl6Later(p, unit){
  const m = v6Model(p.id), u = pl6UnitParts(unit);
  if(!m) return [];
  const keys = m.phases.flatMap(ph => ph.steps.map(step => step.key)), at = keys.indexOf(u.key), out = new Set();
  if(at < 0) return [];
  for(const ph of m.phases) for(const step of ph.steps){
    if(keys.indexOf(step.key) <= at) continue;
    for(const x of step.people){
      if(u.kind === 'f'){
        for(const flow of x.flows) if(flow.id === u.flow && pl6NotStarted(flow) && (flow.start || flow.due)) out.add(`f:${x.id}:${step.key}:${flow.id}`);
      }else if(x.id === u.owner && !x.flows.length && pl6NotStarted(x) && (x.start || x.due)) out.add(`p:${x.id}:${step.key}`);
    }
  }
  return [...out];
}
// A unit's dates as the page holds them.
function pl6UnitDates(p, unit){
  const u = pl6UnitParts(unit);
  if(u.kind === 'f'){const row = (p.wbs?.rows || []).filter(r => r.flow_id === u.flow).sort((a, b) => a.plan_id - b.plan_id)[0], d = row ? p.wbs.plans?.[row.plan_id]?.[u.key] : null; return {start:d?.start_at || '', due:d?.due_at || ''};}
  const d = p.step_schedules?.[u.owner]?.[u.key]; return {start:d?.start_at || '', due:d?.due_at || ''};
}
/* Saves one unit's dates, and with the shift switch on the later steps too, in one call. The notice offers Undo
   (Ctrl+Z or Cmd+Z), which sends back every date the call replaced. */
// V2's refresh draws the whole page again; the page keeps its scroll position through it.
async function pl6Sync(){
  const main = document.querySelector('.main'), top = main?.scrollTop ?? 0, y = scrollY;
  await wbsSync();
  if(main && main.isConnected) main.scrollTop = top;
  if(scrollY !== y) scrollTo(scrollX, y);
}
async function pl6Move(p, unit, start, due){
  const was = pl6UnitDates(p, unit), uid = state.user.id;
  const later = pl6ShiftOn() && was.due && due > was.due ? pl6Later(p, unit) : [];
  try{
    const out = await api(`projects/${p.id}/plan-dates`, {method:'POST', body:{moves:[{unit, start_at:start, due_at:due}], later}});
    await pl6Sync();
    if(state?.user.id !== uid || !out.before.length) return true;
    const undo = async () => {
      try{await api(`projects/${p.id}/plan-dates`, {method:'POST', body:{moves:out.before.map(b => ({unit:b.unit, start_at:b.start_at, due_at:b.due_at}))}}); await pl6Sync(); showToast('已撤销。');}
      catch(error){showToast(error.message, true);}
    };
    const text = out.shifted ? `已保存，后面 ${out.shifted} 个步骤一起顺延了 ${out.days} 个工作日` : '已保存';
    if(typeof v6ToastAct === 'function') v6ToastAct(text, '撤销', undo); else showToast(text);
    return true;
  }catch(error){
    showToast(error.message, true);
    if(state?.user.id === uid) await pl6Sync();
    return false;
  }
}
