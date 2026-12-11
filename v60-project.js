/* Engineering Desk, version 60: v60-project.js. Loaded after v60.js and v60-model.js.
   The project page (#projects/detail/N), ported from version 59's own functions and drawn with their markup:
     header         project header of project.js (crumb, cover, pp-head, pp-info, pp-prog, pp-tabrow)
     Overview       wkOverview (desk.js): phase panel with the wide current phase and the narrow other one;
                    a person filter and a designer list on V2's people; dashAttention rows (dash.js) and the
                    Upcoming list (overview.js)
     step window    planCardOpen, planCardHtml, dkStepHead, dkStepActions, dkTrack, dkSideRows, dkFilesSection,
                    docBlock, dkHistory and the side panel switch (dkPeekDress, preference stepView)
     Project files  the plan table of work.js (xs-t, xs-ph, xs-r, xs-x) with fold rows: step, designer, file
   V2's data, rules, save functions, file commands and API calls are used as they are; states come from v6Model. */
'use strict';

const pp6 = {user:null, node:null, filter:null, xopen:new Set(), more:new Set(), open:new Map(), f:{q:'', who:'', st:''},
  step:null, top:0, histOpen:false, flowsOpen:false, planView:null, up:new Map(), hist:new Map(), closing:0, nodes:{state:null, map:new Map()}};

// Plan views. v60-plan.js and v60-sheet.js add a render function to each; the Plan tab lists them here.
window.pp6PlanViews = [{key:'sheet',label:'表格',icon:'table'},{key:'flow',label:'流程',icon:'layers'},{key:'gantt',label:'甘特图',icon:'gantt'}];

const pp6StageNames = {draft:'草稿',checking:'待标准化',reviewing:'待审核',approving:'待批准',awaiting_stamp:'待盖章',completed:'已完成',returned:'已退回'};
const pp6StageRoles = {checking:'标准化',reviewing:'审核',approving:'批准',awaiting_stamp:'盖章'};
const pp6Tones = {idle:'todo',progress:'run',review:'wait',returned:'back',late:'late',done:'done',waived:'skip'};
const pp6Signing = ['checking','reviewing','approving','awaiting_stamp'];
if(!icons.send) icons.send = '<path d="M20.5 3.5 10 14"/><path d="M20.5 3.5 14 20.5l-4-6.5-6.5-4z"/>';

/* ---------- 1. Small pieces (version 59's helpers on V2's data) ---------- */
function pp6Sep(){return window.I18N?.lang?.() === 'en' ? ', ' : '、';}
function pp6Rows(p){const rows = designerRows(p); for(const row of rows) row.pp6 = true; return rows;}
function pp6Closed(kind){return kind === 'done' || kind === 'waived';}
function pp6Bar(percent, cls=''){
  const n = Math.max(0, Math.min(100, Number(percent) || 0));
  return `<span class="pg ${cls}${n >= 100 ? ' is-full' : ''}" role="img" aria-label="进度 ${n}%"><i style="width:${n}%"></i></span>`;
}
// Empty plan: who adds designers, and the button for the person who can.
function pp6NoDesigners(p){
  if(p.review_only) return pp6Quiet('gantt', '仅参与审签');
  if(!p.phase_manager && !isAdmin()) return pp6Quiet('gantt', '没有你的设计计划');
  const can = canAssignWbs(p);
  return `<div class="hq"><span class="hq-ico">${icon('gantt')}</span><strong>还没有设计人</strong>${can ? '' : '<p>由管理员或项目组长分配</p>'}${can ? `<button type="button" class="button primary compact" data-action="view-pp6-assign" data-project="${p.id}">${icon('users')}<span>分配设计人</span></button>` : ''}</div>`;
}
function pp6TaskName(t){return t.kind !== 'personal' && typeof window.tk6TaskTitle === 'function' && window.tk6TaskTitle(t) || t.title;}
function pp6Quiet(symbol, title, text=''){return `<div class="hq"><span class="hq-ico">${icon(symbol)}</span><strong>${title}</strong>${text ? `<p>${text}</p>` : ''}</div>`;}
function pp6Gap(from, to){return deskGanttDayGap(String(from).slice(0,10), String(to).slice(0,10));}
function pp6Day(value){
  const day = String(value || '').slice(0,10);
  return !day ? '' : day.slice(0,4) === todayDate().slice(0,4) ? day.slice(5) : day;
}
// Version 59's dueLabel: overdue in red, today and tomorrow marked amber.
function pp6Due(date, open=true){
  if(!date) return '';
  const full = String(date).slice(0,10), left = pp6Gap(todayDate(), full);
  if(open && left < 0) return `<span class="due late" title="截止 ${esc(full)}">${icon('calendar')}<span>逾期 ${-left} 天</span></span>`;
  // One date style per list (round five, S8): a due date as 12-26 (the year only when it is not this year), overdue as
  // "5 days overdue"; no relative words mixed in. Due today or tomorrow keeps the amber mark.
  const text = pp6Day(full);
  return `<span class="due${open && left <= 1 ? ' soon' : ''}" title="截止 ${esc(full)}">${icon('calendar')}<span>${text}</span></span>`;
}
// A due date of work that is not overdue (in sign-off, for one): a date that has passed reads as a plain date.
function pp6DueQuiet(date){return String(date).slice(0,10) < todayDate() ? `<span class="due" title="截止 ${esc(String(date).slice(0,10))}">${icon('calendar')}<span>${pp6Day(date)}</span></span>` : pp6Due(date);}
function pp6Face(id, cls='pc-face'){
  const m = id ? member(id) : null;
  return m ? `<span class="${cls}" title="${esc(m.name)}">${avatar(m)}</span>` : '';
}
function pp6Who(id){
  const m = id ? member(id) : null;
  return `<span class="who">${m ? avatar(m) : ''}<span>${esc(id ? memberName(id) : '待分配')}</span></span>`;
}
function pp6Stage(f){return f.stage === 'draft' && uploadOnly(f.category) ? '已完成' : pp6StageNames[f.stage] || f.stage;}
// A finished file is quiet (grey text and a small check); a file that waits for someone carries its tone.
function pp6Finished(f){return f.stage === 'completed' || (f.stage === 'draft' && uploadOnly(f.category));}
function pp6StageTag(f){
  if(pp6Finished(f)) return `<span class="pp6-done">${icon('check')}<span>已完成</span></span>`;
  return `<span class="tag ${pp6StageTone[f.stage] || 'gray'}">${pp6Stage(f)}</span>`;
}
// One version format everywhere: v1, v2; V2's edition label (V0.01, V1.0) stays in the tooltip.
function pp6Ver(f){return `<span class="pp6-ver" title="${esc(f.edition || '')}">v${Number(f.version) || 1}</span>`;}
// Version 59's planTag for one of the seven states.
function pp6StateTag(kind, days=0, text=''){
  if(kind === 'late') return `<span class="tag st red" data-k="late">${days > 0 ? `逾期 ${days} 天` : '已逾期'}</span>`;
  const [tone, key] = {idle:['gray','pending'],progress:['blue','progress'],review:['yellow','reviewing'],returned:['yellow','returned'],done:['green','done'],waived:['gray','skipped']}[kind] || ['gray','pending'];
  return `<span class="tag st ${tone}" data-k="${key}">${text || v6StateName(kind)}</span>`;
}
function pp6Waits(f){
  if(f.stage === 'returned') return `等待 ${memberName(f.owner_id)} 修改`;
  const role = pp6StageRoles[f.stage];
  return f.handler_id && role ? `等待 ${memberName(f.handler_id)} ${role}` : '';
}
// One entry per file: V2's board lists a file's earlier versions beside the current one (a returned v1 beside the v2
// that replaced it); only the newest version tells where the file stands, the others are its history.
function pp6Latest(files){
  const top = new Map();
  for(const f of files){const was = top.get(f.id); if(!was || Number(f.version) > Number(was.version)) top.set(f.id, f);}
  return files.filter(f => top.get(f.id) === f);
}
// The files of one step: one designer's, everyone's (owner null), or the shared briefing.
function pp6StepFiles(p, owner, key){
  const frames = fileFrames(p.id);
  if(key === 'brief') return pp6Latest(frames.flatMap(a => a.files.filter(f => f.category === 'brief')));
  return pp6Latest(frames.filter(a => owner == null || a.owner === owner).flatMap(a => a.files.filter(f => f.category === key)));
}
function pp6Linked(f){return Boolean(f.drawing_id) && state.drawings.some(d => d.id === f.drawing_id);}
function pp6Locked(p, owner, key){return key !== 'brief' && productionCards.some(([k]) => k === key) && !p.production_ready?.[owner];}
function pp6InReview(p, f){return fileFrames(p.id).some(a => a.files.some(v => v.id === f.id && v.handler_id));}
// What the viewer must do with a file: sign it off, revise it after a return, or submit a draft.
function pp6Need(p, f){
  const uid = state.user.id;
  if(f.legacy || p.status === 'closed') return '';
  if(f.handler_id === uid && f.stage !== 'returned' && f.stage !== 'draft') return 'sign';
  if(f.owner_id === uid && f.stage === 'returned' && f.can_revise) return 'redo';
  if(f.owner_id === uid && f.stage === 'draft' && f.can_revise && !uploadOnly(f.category) && !pp6Locked(p, f.owner_id, f.category) && !pp6InReview(p, f)) return 'submit';
  return '';
}
function pp6NeedCount(p){return pp6Latest(fileFrames(p.id).flatMap(a => a.files)).filter(f => pp6Need(p, f)).length;}
// Version 59's waitChip: how long a file has waited at its stage.
function pp6Wait(f){
  if(!pp6Signing.includes(f.stage) || !f.activity_at) return '';
  const days = Math.max(0, pp6Gap(f.activity_at, todayDate()));
  // Waiting is amber at every length (red is kept for overdue).
  return `<span class="wait stall" title="在当前环节的等待时间">${days ? `等待 ${days} 天` : '今天提交'}</span>`;
}
// Who may upload to one designer's share of a step, and if nobody here can, who can.
function pp6Upload(p, owner, key){
  const closed = p.status === 'closed';
  if(key === 'brief') return {can:!closed && Boolean(p.can_share_brief), owner:state.user.id, why:closed ? '项目已关闭' : '项目参与人可上传'};
  const area = fileFrames(p.id).find(a => a.owner === owner), locked = pp6Locked(p, owner, key);
  const can = !closed && Boolean(area?.editable) && !locked;
  const why = closed ? '项目已关闭' : locked && area?.editable ? '待设计准备' : owner ? `仅 ${memberName(owner)} 可上传` : '派工后上传';
  return {can, owner, why, area, locked};
}
function pp6Picker(label, attrs='', cls='button compact'){
  return `<label class="${cls} dk-up file-picker" title="${esc(label)}">${icon('upload')}<span>上传</span><input type="file" multiple aria-label="${esc(label)}" data-card-upload accept="${esc(state.file_extensions.join(','))}"${attrs}></label>`;
}

/* The project page reads the shared model through pp6Model. A designer's step whose own file waits in sign-off (or
   was returned) is "to sign off" (or "returned") here even when no WBS flow carries the file yet, so the cell, the
   tag and the legend agree with the file. A designer's percent counts a step only once its files are approved: an
   uploaded file that waits for sign-off adds nothing until it passes. */
const pp6Fixed = new WeakMap();
function pp6Model(projectOrId){
  const m = v6Model(projectOrId);
  if(!m) return m;
  if(pp6Fixed.has(m)) return pp6Fixed.get(m);
  const p = m.project;
  const credit = x => {
    if(v6Closed(x.state)) return x.weight;
    if(x.state === 'review' || x.state === 'returned' || x.pp6Held) return x.flows?.length ? x.weight * x.flows.filter(f => v6Closed(f.state)).length / x.flows.length : 0;
    return Math.min(x.weight, Number(x.value) || 0);
  };
  const phases = m.phases.map(ph => {
    const steps = ph.steps.map(step => {
      const people = step.people.map(x => {
        if(!x.id || step.key === 'brief' || v6Closed(x.state) || x.state === 'review' || x.state === 'returned') return x;
        const files = pp6StepFiles(p, x.id, step.key).filter(f => !f.legacy);
        const back = files.find(f => f.stage === 'returned'), wait = files.find(f => f.handler_id != null && pp6Signing.includes(f.stage));
        if(!back && !wait) return x;
        // Overdue stays overdue (red means overdue); its held file is still not counted as progress.
        if(x.state === 'late') return {...x, pp6Held:true, handler:x.handler ?? wait?.handler_id ?? null};
        return {...x, state:back ? 'returned' : 'review', handler:x.handler ?? wait?.handler_id ?? null};
      });
      const late = people.filter(x => x.state === 'late');
      return {...step, people, state:v6Merge(people.map(x => x.state)), done:people.filter(x => v6Closed(x.state)).length, late:late.reduce((sum, x) => sum + (Number(x.late) || 0), 0)};
    });
    return {...v6Phase(ph.key, ph.title, steps), share:ph.share};
  });
  const all = phases.flatMap(ph => ph.steps);
  const people = m.people.map(who => {
    const mine = all.map(step => [step, step.people.find(x => x.id === who.id)]).filter(([, x]) => x);
    const open = mine.filter(([, x]) => !v6Closed(x.state));
    // The designer's percent is the shared one (v60-model.js), the figure every other screen shows for them.
    const percent = who.percent;
    const current = open[0] ? {key:open[0][0].key, label:open[0][0].label, state:open[0][1].state} : null;
    return {...who, percent, current, steps:mine.map(([step, x]) => ({key:step.key, state:x.state}))};
  });
  const fixed = v6Totals({...m, phases, people});
  pp6Fixed.set(m, fixed);
  return fixed;
}

/* ---------- 2. Header (version 59's project header) ---------- */
function pp6Header(p, m, need){
  const ready = projectStampTargets(p.id);
  const converting = ready.filter(d => d.pdf_state === 'pending' || d.pdf_state === 'running').length;
  const all = state.drawings.filter(d => d.project_id === p.id && d.version > 0);
  const closed = p.status === 'closed', design = deskDesignProgress(p);
  const canProduce = !closed && canDraw() && p.production_ready?.[state.user.id];
  const item = (text, action, symbol, attrs, disabled=false) => `<button type="button" class="menu-item" role="menuitem" data-action="${action}" ${attrs}${disabled ? ' disabled' : ''}>${icon(symbol)}<span>${text}</span></button>`;
  // WBS allocation sits beside Assign task for the people who may allocate (V2 routes the matrix to them only).
  const wbs = canAssignWbs(p) && canRootTask() ? `<button type="button" class="button" data-action="view-pp6-wbs" data-project="${p.id}" title="按 WBS 给设计人分配设计流程">${icon('layers')}<span>WBS 分配</span></button>` : '';
  // Assign task opens the task form with this project chosen; WBS allocation, beside it, opens the allocation page.
  const assign = !closed && canRootTask() ? btn('派发任务','new-task',{icon:'plus',project:p.id,primary:true}) : '';
  const actions = p.review_only ? '' : `${canProduce ? btn('文件夹上传','drawing-batch',{icon:'upload',project:p.id}) : ''}${wbs}${assign}`;
  const more = p.review_only ? '' : [
    canProduce ? item('新建图纸','new-drawing','plus',`data-project="${p.id}"`) : '',
    all.length ? item(`连续翻图（${all.length} 张）`,'viewer-project','layers',`data-id="${p.id}"`) : '',
    ready.length ? item(`项目批量盖章（${ready.length} 份）${converting ? ' · 转换中' : ''}`,'project-stamp','stamp',`data-id="${p.id}"`,Boolean(converting)) : '',
    canProject() ? item('编辑项目','edit-project','edit',`data-id="${p.id}"`) + item('删除项目','delete-project','trash',`data-id="${p.id}"`) : ''].join('');
  const menu = more ? `<details class="menu"><summary class="button icon" aria-label="更多项目操作" title="更多项目操作">${icon('more')}</summary><div class="menu-list" role="menu">${more}</div></details>` : '';

  const people = [...new Set((p.assignments || []).map(a => a.assignee_id))].map(member).filter(Boolean);
  const teams = [...new Set(people.map(x => x.team).filter(Boolean))];
  // V2's header, in V2's order: due date, teams, members, signers. The signers are V2's three (审核 is the project's
  // reviewer_id, then 批准 and 盖章), each a face and a name.
  const signers = [['审核',p.reviewer_id],['批准',p.approver_id],['盖章',p.stamper_id]].filter(([,id]) => id != null);
  const fact = (label, value, cls='') => value ? `<div class="pi${cls}"><dt>${label}</dt><dd>${value}</dd></div>` : '';
  let due = '<span class="pp-due"><span class="due">未设截止</span></span>';
  if(p.due_at){
    const left = closed ? null : m?.daysLeft;
    due = `<span class="pp-due"><span class="due${left == null ? '' : left < 0 ? ' late' : left <= 7 ? ' soon' : ''}">${esc(String(p.due_at).slice(0,10))}</span>${left != null && left < 0 ? `<span class="pp6-due-late">逾期 ${-left} 天</span>` : ''}</span>`;
  }
  const faces = people.length ? `<details class="menu pp6-people"><summary title="查看项目成员" aria-label="查看项目成员"><span class="pc-faces">${people.slice(0,5).map(x => `<span class="pc-face" title="${esc(x.name)}">${avatar(x)}</span>`).join('')}${people.length > 5 ? `<span class="pc-more">+${people.length-5}</span>` : ''}</span></summary><div class="menu-list">${people.map(x => `<span class="pp6-people-row">${avatar(x)}<span>${esc(x.name)}</span><small>${esc(x.team || '')}</small></span>`).join('')}</div></details>` : '';
  const signer = ([role,id]) => `<span class="pp-signer" title="${role}"><span class="pp-role">${role}</span>${member(id) ? avatar(member(id)) : ''}<span>${esc(memberName(id))}</span></span>`;
  const sign = signers.length ? `<span class="pp-sign">${signers.map(signer).join('')}</span>` : '';

  // Progress is one figure, V2's (v6ProjectPct, the figure the Projects page shows), on one rounded bar. The count
  // of steps done and the weighting are in its tooltip. "My progress" (V2's 我的进度) follows for a person who holds
  // design steps here, then V2's phase word for the project.
  const weighted = v6ProjectPct(p);
  const shares = (m?.phases || []).map(ph => `${ph.title}占 ${ph.share}%`).join('，');
  const pairs = m ? m.phases.flatMap(ph => ph.steps.flatMap(step => step.people)) : [];
  const doneN = pairs.filter(x => pp6Closed(x.state)).length;
  const tip = `${doneN}/${pairs.length} 步完成。加权进度 ${weighted}%：每个步骤按比重计入${shares ? `，${shares}` : ''}。`;
  const holds = Boolean(m?.people.some(x => x.id === state.user.id && x.steps?.length));
  const minePct = holds ? v6PersonPct(p, state.user.id) : null;
  const meter = (label, value, title, cls='') => `<span class="pp6-meter${cls}" title="${esc(title)}"><span class="pp6-meter-k">${label}</span>${pp6Bar(value,'pp6-meter-bar')}<b>${value}%</b></span>`;
  const phaseWord = closed || !design?.phase ? '' : `<span class="pp6-phase" title="项目所处阶段">${esc(design.phase)}</span>`;
  const progress = pairs.length ? `<div class="pp6-meters">${meter('项目整体', weighted, tip)}${minePct == null ? '' : meter('我的进度', minePct, `我的进度 ${minePct}%`, ' is-mine')}${phaseWord}</div>` : '';
  return `${pp6BackLink()}
    <span class="cv pp-cover ${deskCover(p)}" aria-hidden="true"></span>
    <header class="page-head pp-head"><div><h1 title="${esc([p.name, p.description].filter(Boolean).join('\n'))}"><span>${esc(p.name)}</span></h1>${tag(projectStatus,p.status)}<span class="mono pp6-code">${esc(p.code)}</span></div><div class="page-actions">${actions}${menu}</div></header>
    <section class="pp-sum" aria-label="项目信息"><dl class="pp-info">${fact('截止日期',due)}${p.review_only ? '' : fact('参与小组',teams.length ? `<span class="pp6-teams">${teams.map(x => `<span>${esc(x)}</span>`).join(pp6Sep())}</span>` : '') + fact('项目成员',faces) + fact('审签人',sign,' is-sign')}</dl>${p.review_only ? '' : progress}</section>`;
}
// The project's state as values, not a sentence (the owner, 11 December): red pills for what is overdue, amber for
// what is due within seven days or waits for sign-off. Each pill is a label and a figure.
function pp6HeadStatus(p, m){
  if(p.status === 'closed' || !m) return '';
  const pills = [], today = todayDate();
  if(p.due_at){
    const left = pp6Gap(today, String(p.due_at).slice(0,10));
    if(left < 0) pills.push(['red', `交付已过 ${-left} 天`]);
    else if(left === 0) pills.push(['amber', '今天交付']);
    else if(left <= 7) pills.push(['amber', `${left} 天后交付`]);
  }
  const late = v6Late(p).n;
  if(late) pills.push(['red', v6LateText(late)]);
  const tasks = pp6LateTasks(p).length;
  if(tasks) pills.push(['red', `${tasks} 个任务逾期`]);
  const waiting = deskDesignProgress(p).waiting.length;
  if(waiting) pills.push(['amber', `${waiting} 份文件在审签`]);
  if(!pills.length) return '';
  return `<p class="pp6-head-st" aria-label="项目状态">${pills.map(([tone, t]) => `<span class="v6-pill is-${tone}">${esc(t)}</span>`).join('')}</p>`;
}

// The overdue tasks of the project the viewer may see on this page (as in 需要关注).
function pp6LateTasks(p){
  if(p.review_only) return [];
  const uid = state.user.id;
  return state.tasks.filter(t => t.project_id === p.id && t.status !== 'done' && (p.phase_manager || t.assignee_id === uid) && isLate(t));
}

/* ---------- 3. Overview ----------
   V2's "阶段进度": one block per designer, so that every designer's progress by phase is read directly and compared
   down the page. Each block has a head line (face, name, current step and its state, three facts, percent) and the
   nine steps on one line as version 59's plan strip (planStrip: one segment per step, a gap between the phases),
   with the short name and date under each segment. The nine columns are the same in every block. The chevron opens
   V2's detail for that designer in place (each step's state, who holds it, dates and files; the WBS flows).
   Under it: 需要关注 (V2's simple list), then 项目分析 and 项目记录 as closed disclosure lines. */
function pp6FileAttrs(f){return `data-pp6-file="${f.id}" data-pp6-ver="${f.version}"`;}
function pp6StepAttrs(p, key, owner){return `data-pp6-step="${key}" data-pp6-pid="${p.id}" data-pp6-owner="${owner ?? ''}"`;}
// The shared nodes (v60-model.js v6Nodes, V2's deskWorkflowNodes): one step of one WBS row, the unit Home counts.
function pp6Nodes(p){return v6Nodes(p).map(n => Number(n.owner) === n.owner ? n : {...n, owner:Number(n.owner) || 0});}
function pp6Rate(p, id){
  const list = pp6Nodes(p).filter(n => n.owner === id && n.complete && n.due && n.completedAt);
  const onTime = list.filter(n => n.completedAt <= n.due).length;
  return {eligible:list.length, onTime, rate:list.length ? Math.round(onTime * 100 / list.length) : null};
}
/* 阶段进度 as one aligned matrix. The nine step names appear once, in a header row that stays in view; each
   designer is one row (face, name, nine cells, one status phrase, percent); a click on the row shows that designer's
   segments (WBS flows) as indented sub-rows in the same nine columns; a click on a cell opens the step's detail under
   its row. Colour follows the need for attention: red overdue, amber waiting, blue in progress, quiet grey done. */
const pp6Counted = [['late','已逾期'],['review','待审签'],['returned','已退回'],['progress','进行中'],['done','已完成'],['idle','未开始']];
function pp6Kind(state){return state === 'waived' ? 'done' : state;}
// The grid column of step i: nine steps in two phases with a spacer between them, or the columns left after
// "Hide finished steps" (pp6.cols, set while one matrix is drawn).
function pp6Col(i){const c = pp6.cols; return c ? c.pos[i] : i < 5 ? i + 1 : i + 2;}
function pp6Still(){return matchMedia('(prefers-reduced-motion: reduce)').matches;}
function pp6Segments(p, full, id){
  const today = todayDate(), all = full.phases.flatMap(ph => ph.steps);
  const mine = new Map(all.map(step => [step.key, step.people.find(one => one.id === id)]));
  const note = (kind, due, pending) => {
    if(kind === 'waived') return ['', '已免做'];
    if(kind === 'done') return ['', ''];
    if(pending?.stage === 'returned') return ['is-wait', '已退回，待修改'];
    if(pending) return ['is-wait', pp6Waits(pending) || pp6Stage(pending)];
    if(kind === 'late') return ['is-late', `已逾期 ${Math.max(1, pp6Gap(due, today))} 天`];
    return ['', ''];
  };
  let track = null;
  if(full.wbs){try{track = wbsDesignerTracks(p).get(id) || null;}catch(error){console.error(error);}}
  if(track?.flows.length){
    return track.flows.map(f => {
      const steps = all.map(step => {
        const fl = mine.get(step.key)?.flows.find(one => one.id === f.flow_id);
        if(!fl) return null;
        const linked = track.files.filter(x => x.category === step.key && (step.key === 'brief' || f.files.includes(x.id)));
        const pending = linked.find(x => x.stage === 'returned') || linked.find(x => x.handler_id && pp6Signing.includes(x.stage));
        return {key:step.key, label:step.label, phase:step.phase, state:fl.state, start:fl.start, due:fl.due, note:note(fl.state, fl.due, pending), files:linked.length, list:linked, pending, value:v6Closed(fl.state) ? step.weight : Math.min(step.weight, Number(fl.value) || 0)};
      }).filter(Boolean);
      return {flow:f.flow_id, code:wbsCodes(f.group), product:f.group[0]?.product || '', trade:f.trade || '', name:[f.group[0]?.product, f.trade].filter(Boolean).join(' · '), merged:f.group.length, percent:Number(steps.reduce((sum, st) => sum + st.value, 0).toFixed(2)), steps};
    });
  }
  const who = full.people.find(x => x.id === id);
  const steps = all.map(step => {
    const x = mine.get(step.key);
    if(!x) return null;
    return {key:step.key, label:step.label, phase:step.phase, state:x.state, start:x.start, due:x.lateDue || x.due, note:note(x.state, x.lateDue || x.due, x.node?.pending), files:x.files, list:null, pending:x.node?.pending || null};
  }).filter(Boolean);
  return steps.length ? [{flow:null, code:'', name:'项目设计流程', merged:0, percent:Number(who?.percent) || 0, steps}] : [];
}
/* The detail of one cell, opened under its row. It belongs to the matrix: left edge on the label column, right edge on
   the percent column, a pointer under the centre of the selected cell (placed by pp6PlaceNodes). */
function pp6CtxFor(s){
  const p = project(s.pid);
  if(!p || p.review_only) return null;
  const m = pp6Model(p), step = m?.phases.flatMap(ph => ph.steps).find(x => x.key === s.key);
  if(!step || !step.total) return null;
  const phase = m.phases.find(ph => ph.key === step.phase);
  const people = step.people.filter(x => x.id || step.people.length === 1);
  const focus = s.owner != null ? step.people.find(x => x.id === s.owner) || null : people.length === 1 ? people[0] : null;
  if(!focus) return null;
  let files = s.key === 'brief' ? pp6StepFiles(p, null, 'brief') : pp6StepFiles(p, focus.id, s.key), unit = focus, seg = null;
  if(s.flow){
    seg = pp6Segments(p, m, focus.id).find(one => one.flow === s.flow) || null;
    const st = seg?.steps.find(one => one.key === s.key);
    if(!st) return null;
    unit = {state:st.state, start:st.start, due:st.due, lateDue:st.state === 'late' ? st.due : ''};
    if(st.list) files = pp6Latest(st.list);
  }
  return {s, p, m, step, phase, people, focus, files, unit, seg, flowOnly:s.flow || null, label:step.label, weight:step.weight};
}
function pp6RouteGuess(p, owner, key){
  const before = pp6Latest(fileFrames(p.id).flatMap(a => a.files)).filter(x => x.owner_id === owner && x.stage !== 'draft' && x.reviewer_id).sort((a, b) => String(b.activity_at || '').localeCompare(String(a.activity_at || '')));
  const same = before.find(x => x.category === key) || before[0] || null;
  return {reviewer_id:same?.reviewer_id || p.reviewer_id || null, checker_id:same?.checker_id || null, approver_id:same?.approver_id || null, drawing_id:null};
}
/* The node detail is simple info and the action (the owner, 11 December): a head (glyph, step, state tag, Open step,
   close); one line of facts (designer, due date, one short state tag) with the viewer's one action at its end;
   the files that need the viewer, one row each; the rest as one link to the step window. As V2's node panel. */
function pp6NodeSay(c, own){
  // A short state tag, not a sentence (the owner, 11 December): whose move it is, in two or three words.
  const {p, s, focus, unit, files} = c, live = files.filter(f => !f.legacy);
  if(p.status === 'closed') return ['gray', '已归档'];
  if(!focus.id) return ['gray', '未分配'];
  if(unit.state === 'waived' || pp6Closed(unit.state)) return null;
  const back = live.find(f => f.stage === 'returned');
  if(back) return back.owner_id === state.user.id ? ['amber', '待你修改'] : ['gray', `待 ${memberName(back.owner_id)}`];
  const holds = pp6Holds(live), mine = holds.find(g => g.id === state.user.id), g = mine || holds[0];
  if(g) return g.id === state.user.id ? ['amber', `待你${pp6StageRoles[g.stage] || '审签'}`] : ['gray', `待 ${memberName(g.id)}`];
  if(pp6Locked(p, focus.id, s.key) && !live.length) return ['gray', '待设计准备'];
  const drafts = live.filter(f => f.stage === 'draft' && !uploadOnly(f.category)).length;
  if(drafts && own) return ['gray', `草稿 ${drafts}`];
  if(unit.state === 'idle') return unit.start && unit.start > todayDate() ? ['gray', `${pp6Nb(unit.start)} 开始`] : null;
  return live.length ? null : ['gray', '无文件'];
}
function pp6NodeDue(c){
  const {unit} = c, today = todayDate();
  if(unit.state === 'waived') return '';
  if(pp6Closed(unit.state)){const fin = c.focus.id ? pp6Finish(c) : null; return fin?.at ? `<span class="v6-chip is-done"><span>完成 ${pp6Nb(fin.at)}</span></span>` : '';}
  const due = unit.lateDue || unit.due;
  if(!due) return '<span class="v6-chip"><span>未排期</span></span>';
  if(unit.state === 'late') return `<span class="v6-chip is-late" title="${esc(`截止 ${due}`)}">${icon('calendar')}<span>截止 ${pp6Nb(due)}</span><span>逾期 ${Math.max(1, pp6Gap(due, today))} 天</span></span>`;
  const left = pp6Gap(today, due);
  return `<span class="v6-chip${left >= 0 && left <= 7 ? ' is-soon' : ''}">${icon('calendar')}<span>截止 ${pp6Nb(due)}</span></span>`;
}
function pp6NodeRow(p, f){
  const need = pp6Need(p, f), linked = pp6Linked(f), locked = pp6Locked(p, f.owner_id, f.category);
  const act = need === 'sign' ? (linked ? `<button type="button" class="button primary compact" data-file-open="${f.id}" data-pid="${f.project_id}" data-version="${f.version}">审签</button>` : `<button type="button" class="button primary compact" ${pp6StepAttrs(p, f.category, f.category === 'brief' ? null : f.owner_id)} ${pp6FileAttrs(f)}>审签</button>`)
    : need === 'submit' ? `<button type="button" class="button compact" data-action="view-pp6-submit" data-id="${f.id}:${f.version}" data-project="${p.id}">提交审签</button>`
    : need === 'redo' && !locked ? `<span class="pp6-loc" ${fileLocation(p.id, f.owner_id, f.category, f.group_id)}><label class="button compact file-picker">${icon('upload')}<span>上传新版本</span><input type="file" data-card-upload data-revise="${f.id}" data-version="${f.version}" accept="${esc(state.file_extensions.join(','))}" aria-label="${esc(f.filename)} 上传新版本"></label></span>` : '';
  return `<li><button type="button" class="pp6-nd-f" data-file-open="${f.id}" data-pid="${f.project_id}" data-version="${f.version}" title="${esc(`预览 ${f.filename}`)}">${icon('file')}<span>${esc(f.filename)}</span></button><span class="pp6-nd-a">${act}</span></li>`;
}
function pp6NodeDetail(p, full, id, flow=null){
  const n = pp6.node;
  if(!n || n.pid !== p.id || n.owner !== id || (n.flow ?? null) !== flow) return '';
  const c = pp6CtxFor({pid:p.id, owner:id, key:n.key, flow:flow || null});
  if(!c){pp6.node = null; return '';}
  const {s, unit, files} = c, uid = state.user.id, closed = p.status === 'closed';
  const up = s.key === 'brief' ? pp6Upload(p, null, 'brief') : pp6Upload(p, id, s.key);
  const can = up.can && (s.key === 'brief' || id === uid) && !closed && Boolean(id);
  const m = id ? member(id) : null;
  const who = id ? `<span class="pp6-nd-who">${m ? avatar(m) : ''}<span>${esc(memberName(id))}</span></span>` : '<span class="pp6-nd-who is-none">未分配</span>';
  const say = pp6NodeSay(c, id === uid);
  // Only the files that wait on the viewer get a row; the rest are one link to the step window.
  const act = files.filter(f => pp6Need(p, f)), rest = files.length - act.length;
  const more = rest ? `<button type="button" class="text-button pp6-nd-more" ${pp6StepAttrs(p, s.key, id)} data-pp6-flow="${flow || ''}">${act.length ? `另外 ${rest} 份文件` : `${rest} 份文件`}</button>` : '';
  let main = '';
  if(can) main = `<span class="pp6-loc" ${fileLocation(p.id, up.owner ?? uid, s.key, null)}><label class="button primary compact file-picker pp6-nd-upb">${icon('upload')}<span>上传文件</span><input type="file" multiple ${flow && s.key !== 'brief' ? `data-pp6-flowup="${flow}"` : 'data-card-upload'} accept="${esc(state.file_extensions.join(','))}" aria-label="上传文件"></label></span>`;
  else if(!id && !closed && canAssignWbs(p) && canRootTask()) main = `<button type="button" class="button primary compact" data-action="view-pp6-assign" data-project="${p.id}" data-flow="${flow || ''}">${icon('users')}<span>分配设计人</span></button>`;
  const upKey = pp6UpKey(p.id, up.owner ?? uid, s.key, null);
  const order = c.m.phases.flatMap(ph => ph.steps.map(one => one.key)).indexOf(s.key);
  return `<div class="pp6-nd is-lean" id="pp6-nd-${p.id}-${id}" role="region" aria-label="${esc(c.label)}" style="--i:${order}" ${can ? `${fileLocation(p.id, up.owner ?? uid, s.key, null)} data-pp6-drop` : ''}>
    <div class="pp6-nd-h">${v6Glyph(unit.state)}<strong>${esc(c.label)}</strong>${pp6StateTag(unit.state, 0)}<span class="grow"></span><button type="button" class="text-button pp6-nd-open" ${pp6StepAttrs(p, s.key, id)} data-pp6-flow="${flow || ''}">打开步骤</button><button type="button" class="button compact icon pp6-nd-x" data-action="view-pp6-node" data-id="${s.key}" data-owner="${id}" data-flow="${flow ?? ''}" data-project="${p.id}" aria-label="关闭" title="关闭">${icon('close')}</button></div>
    <div class="pp6-nd-line">${who}${pp6NodeDue(c)}${say && say[0] !== 'amber' ? `<span class="tag ${say[0]} pp6-nd-say">${esc(say[1])}</span>` : ''}<span class="grow"></span>${more}${main}</div>
    <div data-pp6-up="${upKey}">${pp6Busy(upKey)}</div>${act.length ? `<ul class="pp6-nd-fs">${act.map(f => pp6NodeRow(p, f)).join('')}</ul>` : ''}</div>`;
}
// The pointer of an open node detail sits under the centre of its selected cell, measured at every width.
function pp6PlaceNodes(root=document){
  for(const box of root.querySelectorAll('.pp6 .pp6-nd')){
    const cell = box.parentElement?.querySelector(':scope > .pp6-row .pp6-c.is-on, :scope > .pp6-cells .pp6-c.is-on') || box.closest('li')?.querySelector('.pp6-c.is-on');
    if(!cell) continue;
    const a = cell.getBoundingClientRect(), b = box.getBoundingClientRect();
    box.style.setProperty('--x', `${Math.round(a.left + a.width / 2 - b.left)}px`);
  }
}
// One cell: a pill whose fill and glyph give the state. Text only where it matters: overdue days, the current
// step's due date. Everything else is in the tooltip.
function pp6Cell(p, key, i, unit, {owner, flow=null, current=false, small=false, label=''}){
  if(pp6.cols && !pp6.cols.pos[i]) return '';
  if(!unit) return `<span class="pp6-c v6-cell is-none${pp6Col(i + 1) !== pp6Col(i) + 1 ? ' is-end' : ''}" style="--c:${pp6Col(i)}" aria-hidden="true"></span>`;
  const kind = unit.state, today = todayDate(), closed = p.status === 'closed';
  const days = kind === 'late' ? Math.max(1, pp6Gap(unit.due, today)) : 0;
  const n = pp6.node, on = n && n.pid === p.id && n.owner === owner && n.key === key && (n.flow ?? null) === flow;
  // As V2 shows a date under every node, an open cell carries its due date (V2's 截止); the late days replace it.
  const text = small ? '' : kind === 'late' ? `${days}天` : unit.due && !closed && (kind === 'idle' || kind === 'progress') ? pp6Day(unit.due).slice(-5) : '';
  const isDate = text && kind !== 'late';
  // Every open cell keeps a mark when its date leaves it at a narrow width: a clock for sign-off (also on an overdue
  // step whose file waits for sign-off), a return arrow for a returned file.
  const mark = kind === 'done' || kind === 'waived' ? icon('check') : kind === 'review' || (kind === 'late' && unit.held) ? icon('clock') : kind === 'returned' ? `<span class="pp6-c-back">${icon('back')}</span>` : '';
  const hold = unit.holder ? `｜${unit.holder}` : '';
  const tip = `${label}｜${v6StateName(kind)}${unit.due ? `｜计划完成 ${unit.due}` : ''}${hold}${unit.files ? `｜${unit.files} 份文件` : ''}`;
  // The step track: a node is joined to the next one of its phase; the last node of a phase ends the line.
  const end = pp6Col(i + 1) !== pp6Col(i) + 1;
  return `<button type="button" class="pp6-c v6-cell is-${pp6Tones[kind]}${current ? ' is-now' : ''}${on ? ' is-on' : ''}${end ? ' is-end' : ''}" style="--c:${pp6Col(i)}" data-action="view-pp6-node" data-id="${key}" data-owner="${owner}" data-flow="${flow ?? ''}" data-project="${p.id}" aria-expanded="${Boolean(on)}" aria-controls="pp6-nd-${p.id}-${owner}" title="${esc(tip)}" aria-label="${esc(tip)}"${current ? ' aria-current="step"' : ''}>${mark}${text ? `<span${isDate ? ' class="pp6-c-date"' : ''}>${text}</span>` : ''}</button>`;
}
// The designer's segments as indented sub-rows in the same nine columns, joined by a thin line.
function pp6SubRows(p, full, id){
  const segs = pp6Segments(p, full, id), order = full.phases.flatMap(ph => ph.steps.map(step => step.key));
  if(!segs.length) return '';
  // The row shows V2's own figure (v6PersonPct). The sub-rows show theirs only when the row's figure follows from them
  // (their mean, plain or by merged WBS rows); otherwise they show their states without a percent that would contradict it.
  const parent = v6PersonPct(p, id), mean = list => list.length ? list.reduce((a, b) => a + b, 0) / list.length : 0;
  const plain = mean(segs.map(x => x.percent)), merged = segs.reduce((a, x) => a + Math.max(1, x.merged || 1), 0);
  const byRows = merged ? segs.reduce((a, x) => a + x.percent * Math.max(1, x.merged || 1), 0) / merged : 0;
  const pcs = parent == null || segs.length === 1 && !segs[0].flow ? false : [plain, byRows].some(v => Math.abs(v6Pct(v) - parent) <= 1);
  // "Hide finished steps" also leaves out the WBS flows whose every step is finished; "Only my rows" the flows that
  // are not the viewer's to handle (pp6MineSeg).
  const dm = pp6OvMenu.get();
  const live = segs.filter(seg => (!dm.done || !seg.steps.length || seg.steps.some(st => !pp6Closed(st.state))) && (!dm.mine || pp6MineSeg(p, id, seg)));
  if(!live.length) return '';
  const key = `seg:${p.id}:${id}`, open = pp6.more.has(key), shown = open ? live : live.slice(0, 4);
  // Two flows with the same code are told apart by trade, then by their order.
  const seen = new Map(), twin = new Map();
  // A trade shared by every flow is the designer's discipline, already under the name: said once, not on each row.
  const oneTrade = new Set(segs.map(seg => seg.trade)).size <= 1;
  for(const seg of segs){const k = `${seg.code}|${seg.trade}`; seen.set(k, (seen.get(k) || 0) + 1); twin.set(seg, seen.get(k));}
  const row = seg => {
    const cells = order.map((k, i) => {
      const st = seg.steps.find(one => one.key === k);
      return pp6Cell(p, k, i, st && {state:st.state, due:st.due, files:st.files, holder:st.pending ? (st.pending.stage === 'returned' ? '已退回，待修改' : pp6Waits(st.pending)) : '', held:Boolean(st.pending && st.pending.stage !== 'returned')}, {owner:id, flow:seg.flow ?? 0, small:true, label:st?.label || ''});
    }).join('') + pp6FoldCells(id, true);
    // Counted in the unit of the row above and of every other screen (one step of one WBS row): a flow that merges
    // three WBS rows holds three overdue steps for each overdue step of the flow, so the sub-rows add up to the row.
    const late = seg.steps.filter(st => st.state === 'late').length * Math.max(1, seg.merged || 1);
    const name = seg.code ? `${v6Code(seg.code)} · ${seg.name}` : seg.name;
    const many = seen.get(`${seg.code}|${seg.trade}`) > 1;
    const quiet = seg.steps.every(st => st.state === 'idle') && !seg.percent;
    // The merge is in the code itself (a range such as 18.1.3^5); its count stays in the tooltip.
    const sub = [oneTrade ? '' : seg.trade, many ? `第 ${twin.get(seg)} 段` : ''].filter(Boolean).join(' · ');
    const tip = [v6Code(seg.code, true), seg.product || seg.name, seg.trade, seg.merged > 1 ? `${seg.merged} 个 WBS 合并` : ''].filter(Boolean).join('｜');
    return `<li class="pp6-sr${quiet ? ' is-quiet' : ''}"><span class="pp6-sr-n is-r5" title="${esc(tip)}"><span class="pp6-sr-1">${seg.code ? `<b class="mono">${esc(v6Code(seg.code))}</b>` : ''}<span class="pp6-sr-p">${esc(seg.code ? seg.product || seg.name : seg.name)}</span></span>${sub ? `<small class="pp6-sr-2">${esc(sub)}</small>` : ''}</span><span class="pp6-cells is-small">${cells}</span><span class="pp6-end">${late ? `<span class="pp6-st is-late">${esc(v6LateText(late))}</span>` : ''}${pcs ? `<span class="pp6-pc">${pp6Bar(seg.percent)}<b>${v6Pct(seg.percent)}%</b></span>` : ''}</span>${pp6NodeDetail(p, full, id, seg.flow ?? 0)}</li>`;
  };
  const more = live.length > 4 ? `<li class="pp6-sr-more"><button type="button" class="text-button" data-action="view-pp6-segs" data-id="${key}" data-project="${p.id}">${open ? '收起' : `全部 ${live.length} 段`}</button></li>` : '';
  return `<ul class="pp6-srs">${shown.map(row).join('')}${more}</ul>`;
}
function pp6Status(p, full, x){
  if(p.status === 'closed') return '<span class="pp6-st">项目已关闭</span>';
  const all = full.phases.flatMap(ph => ph.steps), mine = all.map(step => [step, step.people.find(one => one.id === x.id)]).filter(([, one]) => one);
  const late = mine.filter(([, one]) => one.state === 'late'), nodes = v6Late(p, x.id).n;
  if(late.length || nodes){
    const max = Math.max(1, ...late.map(([, one]) => Math.max(1, pp6Gap(one.lateDue || one.due, todayDate()))));
    // One line in the row ("10 overdue"); the full figure with its unit and the longest delay in the tooltip.
    return `<span class="pp6-st is-late" title="${esc(`${v6LateText(nodes || late.length)}，最长逾期 ${max} 天`)}">${esc(v6LateText(nodes || late.length))}</span>`;
  }
  const wait = mine.find(([, one]) => one.state === 'review' || one.state === 'returned');
  if(wait) return `<span class="pp6-st is-wait" title="${esc(wait[0].label || v6Short(wait[0].key))}">${wait[1].state === 'returned' ? '已退回' : '待审签'}</span>`;
  // The current step's date is already in its cell; the status names the step only.
  if(x.current){const one = mine.find(([step]) => step.key === x.current.key)?.[1]; return `<span class="pp6-st" title="${esc(`${x.current.label}${one?.due ? ` · ${one.due}` : ''}`)}">${esc(v6Short(x.current.key))}</span>`;}
  return mine.length ? '<span class="pp6-st">已完成</span>' : '<span class="pp6-st">暂无步骤</span>';
}
function pp6Designers(p, full, head=''){
  const uid = state.user.id, all = full.phases.flatMap(ph => ph.steps), filter = pp6.filter?.pid === p.id ? pp6.filter.kind : '';
  let people = pp6OvPeople(p, full).sort((a, b) => (b.id === uid) - (a.id === uid) || (a.id === 0) - (b.id === 0));
  if(filter) people = people.filter(x => all.some(step => pp6Kind(step.people.find(one => one.id === x.id)?.state) === filter));
  // In a project planned by WBS, people on the project with no WBS flow (discipline leads, mostly) hold no design
  // work: they fold into one line at the end that names them and opens their rows on demand.
  const idleKey = `idle:${p.id}`, idleOpen = pp6.more.has(idleKey) || Boolean(filter);
  const idle = new Set([...pp6NoFlow(p, full)].filter(id => full.people.some(x => x.id === id)));
  const work = idleOpen ? people : people.filter(x => !idle.has(x.id));
  const key = `people:${p.id}`, open = pp6.more.has(key), shown = open ? work : work.slice(0, 6);
  const row = x => {
    const m = x.id ? member(x.id) : null, me = x.id === uid, expanded = !v6Folded(`pp6:x:${p.id}:${x.id}`, true);
    const rate = x.id ? pp6Rate(p, x.id) : null;
    const tip = [x.id ? x.name : '待分配', m?.team, x.flows ? `${x.flows} 条 WBS 流程` : '', rate?.rate != null ? `按期率 ${rate.rate}%` : '', x.nextDue && !x.late ? `下一个到期 ${x.nextDue}` : ''].filter(Boolean).join('｜');
    const cells = all.map((step, i) => {
      const one = step.people.find(y => y.id === x.id);
      return pp6Cell(p, step.key, i, one && {state:one.state, due:one.lateDue || one.due, files:one.files, holder:one.handler ? `待 ${memberName(one.handler)} 处理` : '', held:Boolean(one.pp6Held)}, {owner:x.id, current:x.current?.key === step.key, label:step.label});
    }).join('') + pp6FoldCells(x.id);
    const face = m ? avatar(m) : '<span class="avatar pp6-d-none" aria-hidden="true">?</span>';
    const pct = x.id ? v6PersonPct(p, x.id) ?? v6Pct(x.percent) : v6Pct(x.percent);
    // Unassigned flows have no progress of their own: the end of the row holds the one action, allocation.
    const assign = !x.id && canAssignWbs(p) && canRootTask() ? `<button type="button" class="text-button" data-action="view-pp6-wbs" data-project="${p.id}">WBS 分配</button>` : '';
    return `<li class="pp6-r${expanded ? ' is-open' : ''}">
      <div class="pp6-row" role="button" tabindex="0" data-action="view-pp6-x" data-mode="head" data-id="${x.id}" data-project="${p.id}" aria-expanded="${expanded}">
        <span class="pp6-who" title="${esc(tip)}"><button type="button" class="pp6-d-x" data-action="view-pp6-x" data-id="${x.id}" data-project="${p.id}" aria-expanded="${expanded}" aria-label="${expanded ? '收起分段' : '展开分段'}" title="${expanded ? '收起分段' : '展开分段'}">${icon('chevron')}</button>${face}<span class="pp6-who-t"><span class="pp6-who-n">${x.id ? `<strong class="pp6-who-link" role="button" tabindex="0" data-action="view-pj6-person" data-id="${x.id}" title="查看 ${esc(x.name)} 的工作">${esc(x.name)}</strong>` : '<strong>待分配</strong>'}${me ? '<span class="tag blue pp6-me">我</span>' : ''}</span><small title="${esc([m?.team, x.summary].filter(Boolean).join('｜'))}">${x.id ? [m?.team ? `<span class="pp6-who-team">${esc(m.team)}</span>` : '', x.flows ? `<span>${x.flows} 条流程</span>` : ''].filter(Boolean).join('<span class="pp6-who-sep"> · </span>') : `${x.flows} 条 WBS 流程`}</small></span></span>
        <span class="pp6-cells">${cells}</span>
        <span class="pp6-end">${assign || pp6Status(p, full, x)}${!x.id ? '' : `<span class="pp6-pc" title="${esc([x.record != null ? `项目记录 ${x.record}%` : '', x.wbsPercent != null ? `WBS 均值 ${x.wbsPercent}%` : ''].filter(Boolean).join(' · '))}">${pp6Bar(pct)}<b>${pct}%</b></span>`}</span></div>
      ${pp6NodeDetail(p, full, x.id, null)}${expanded ? pp6SubRows(p, full, x.id) : ''}</li>`;
  };
  const more = work.length > 6 ? `<button type="button" class="text-button pp6-more" data-action="view-pp6-more" data-id="${key}" data-project="${p.id}">${open ? '收起' : `显示全部 ${work.length} 位设计人`}</button>` : '';
  const quiet = idle.size && !filter && !pp6OvMenu.get().mine ? `<p class="pp6-idle"><span class="pp6-idle-k">无 WBS 流程</span><b class="v6-pill">${idle.size}</b><span title="${esc([...idle].map(memberName).join(pp6Sep()))}">${esc([...idle].map(memberName).join(pp6Sep()))}</span><button type="button" class="text-button" data-action="view-pp6-more" data-id="${idleKey}" data-project="${p.id}">${idleOpen ? '收起' : '列出'}</button></p>` : '';
  // The sticky step head and the rows share one box (.pp6-mx), so the head leaves with the last row and never stays
  // behind as an empty band over Needs attention.
  const c = pp6.cols, grid = c ? ` is-cut" style="--pp6-a:${c.a};--pp6-b:${c.b};--pp6-n:${c.a + c.b}` : '';
  return `<div class="pp6-mx${grid}">${head}<ul class="pp6-rows">${shown.map(row).join('') || `<li class="pp6-r-none">${pp6Quiet('check', '没有符合的设计人')}</li>`}</ul></div>${more}${quiet}`;
}
// People on a WBS-planned project who hold no WBS flow (and so no design work), by id.
function pp6NoFlow(p, full){
  if(!full?.wbs) return new Set();
  // The shared model already leaves out people with no WBS flow and no work of their own; their file areas (V2 gives
  // every project member one) count as idle here too.
  const ids = new Set([...full.people.map(x => x.id), ...fileFrames(p.id).map(a => a.owner)]);
  const work = id => pp6Latest(fileFrames(p.id).filter(a => a.owner === id).flatMap(a => a.files)).some(f => f.category !== 'brief' && f.category !== 'input');
  return new Set([...ids].filter(id => id && !full.people.find(x => x.id === id)?.flows && !work(id)));
}
function pp6PhasePanel(p, full){
  const all = full.phases.flatMap(ph => ph.steps), steps = all.filter(step => step.total);
  const pairs = all.flatMap(step => step.people), filter = pp6.filter?.pid === p.id ? pp6.filter.kind : '';
  // The key names the states the cells show, as filters; the figures are said once, in the header and Needs attention
  // (a count of cells here read as a second overdue figure beside the header's).
  const legend = pp6Counted.map(([k, label]) => [k, label, pairs.filter(x => pp6Kind(x.state) === k).length]).filter(([, , n]) => n)
    // A plain key (round five): a key that filtered the rows with no visible change read as a broken control.
    .map(([k, label]) => `<span class="pp6-lgk"><i class="pp6-c v6-cell is-${pp6Tones[k]}" aria-hidden="true">${k === 'review' ? icon('clock') : k === 'returned' ? icon('back') : k === 'done' ? icon('check') : ''}</i><span>${label}</span></span>`).join('');
  // Keys that are not filters: the not-required step (dashed) and the current step (a dot), when the matrix shows them.
  const keys = `${pairs.some(x => x.state === 'waived') ? '<span class="pp6-lgk"><i class="pp6-c v6-cell is-skip" aria-hidden="true"></i><span>非必要</span></span>' : ''}${full.people.some(x => x.current) ? '<span class="pp6-lgk"><i class="pp6-c v6-cell is-todo is-now" aria-hidden="true"></i><span>当前步骤</span></span>' : ''}`;
  const shut = v6Folded('pp6:ov:flow');
  // "Hide finished steps": the columns every shown designer has finished leave the grid; a phase left with none
  // becomes one "All done" column under its short name.
  const c = pp6.cols = !shut && steps.length ? pp6ColPlan(full, pp6OvPeople(p, full)) : null;
  try{
    const span = i => !c ? (i ? '7 / span 4' : '1 / span 5') : i ? `${c.a + 2} / span ${c.b}` : `1 / span ${c.a}`;
    const nowPh = full.phases.findIndex(ph => ph.steps.some(step => !pp6Closed(step.state)));
    const phs = full.phases.map((ph, i) => {
      const fold = c?.fold.some(f => f.k === i), hid = c ? ph.steps.filter((step, j) => !c.pos[full.phases.slice(0, i).reduce((a, x) => a + x.steps.length, 0) + j]).map(step => step.label) : [];
      // 11 December 2026 (night), "improve the phase progress section, this is too bland and boring": each phase heads
      // its columns as a band with its own count, bar and figure; the phase being worked on is the blue one.
      const doneN = ph.steps.filter(step => pp6Closed(step.state)).length, pc = Math.floor(Number(ph.percent) || 0);
      const now = i === nowPh, tone = doneN === ph.steps.length ? ' is-done' : now ? ' is-now' : '';
      return `<span class="pp6-mh-ph${tone}" style="grid-column:${span(i)}" title="${esc([`权重 ${ph.share}%`, hid.length && !fold ? hid.join(pp6Sep()) : ''].filter(Boolean).join('｜'))}"><span class="pp6-ph-t">${esc(fold ? `${ph.title}\u2060` : ph.title)}</span><em class="pp6-ph-n">${doneN}/${ph.steps.length}</em><i class="pp6-ph-bar" style="--p:${pc}"><i></i></i><b class="pp6-ph-v">${pc}%</b></span>`;
    }).join('');
    const folds = (c?.fold || []).map(f => `<span class="pp6-mh-s is-fold" style="--c:${f.col}" title="${esc(f.ph.steps.map(step => step.label).join(pp6Sep()))}"><span class="pp6-mh-t">全部完成\u2060</span><span class="pp6-mh-k">已完成</span><span class="pp6-mh-n">${icon('check')}</span></span>`).join('');
    const head = `<div class="pp6-mh" aria-hidden="true"><span class="pp6-who"></span><span class="pp6-cells pp6-mh-c">${phs}${all.map((step, i) => pp6Col(i) ? `<span class="pp6-mh-s" style="--c:${pp6Col(i)}" title="${esc(step.label)}"><span class="pp6-mh-t">${esc(v6Short(step.key))}</span><span class="pp6-mh-k">${esc(pp6Tiny[step.key] || v6Short(step.key))}</span><span class="pp6-mh-n">${i + 1}</span></span>` : '').join('')}${folds}</span><span class="pp6-end"><span class="pp6-mh-own" title="每位设计人自己的进度，与项目整体进度分开计算">个人进度</span></span></div>`;
    const body = shut ? '' : steps.length ? pp6Designers(p, full, head) : pp6NoDesigners(p);
    const tools = !shut && steps.length ? `<span class="pp6-lg2" role="group" aria-label="状态">${legend}${keys}</span>${pp6OvMenuHtml(p, full)}` : '';
    return `<section class="dc pp6-flow${shut ? ' is-shut' : ''}" aria-label="阶段进度"><header class="dc-head"><h3>${v6Fold('pp6:ov:flow', '阶段进度')}</h3><span class="grow"></span>${tools}<button type="button" class="text-button" data-open-plan>打开计划</button></header>${shut ? '' : `<div class="dc-body">${body}</div>`}</section>`;
  }finally{pp6.cols = null;}
}
/* ---------- Round six (message 9): the matrix's Display menu and folds ----------
   Version 59's display menu (v60.js v6DisplayDefine): "Hide finished steps", "Only my rows" and, when designers have
   WBS sub-rows, Expand all and Collapse all. Section heads fold (v6Fold). All of it is kept per account; Reset to
   default also opens the folded sections and closes the sub-rows again. */
const pp6OvMenu = v6DisplayDefine(pp6OvSpec());
function pp6OvSpec(extra=''){
  return {key:'pp6Overview', cls:'pp6-dm', sections:[{rows:[
    {type:'switch', pref:'done', label:'隐藏已完成的步骤', default:false},
    {type:'switch', pref:'mine', label:'只看我的行', default:false}]}, ...(extra ? [{rows:[{type:'html', html:extra}]}] : [])],
    onChange(pref){if(pref == null) pp6FoldReset(['pp6:x:', 'pp6:ov:'], ['pp6AnOpen', 'pp6RecOpen']); pp6Here('overview');}};
}
function pp6OvMenuHtml(p, full){
  const ids = pp6OvPeople(p, full).filter(x => x.id && pp6Segments(p, full, x.id).length).map(x => x.id);
  const open = ids.filter(id => !v6Folded(`pp6:x:${p.id}:${id}`, true)).length;
  const rows = ids.length ? `<div class="dp-row"><span>WBS 分段</span><div class="seg" role="group" aria-label="WBS 分段"><button type="button" data-action="view-pp6-xall" data-id="0" data-project="${p.id}" aria-pressed="${open === ids.length}">展开全部</button><button type="button" data-action="view-pp6-xall" data-id="1" data-project="${p.id}" aria-pressed="${!open}">收起全部</button></div></div>` : '';
  return v6DisplayMenu(pp6OvSpec(rows));
}
// A row is the viewer's own when it is their row, a designer of the team they lead, a designer with a file waiting
// for their sign-off, or (for those who allocate WBS) the unassigned flows.
function pp6MineRow(p, x){
  const uid = state.user.id;
  if(x.id === uid) return true;
  if(!x.id) return canAssignWbs(p) && canRootTask();
  const me = member(uid);
  if(state.user.role === 'lead' && me?.team && member(x.id)?.team === me.team) return true;
  return fileFrames(p.id).some(a => a.owner === x.id && a.files.some(f => f.handler_id === uid && pp6Signing.includes(f.stage)));
}
// A WBS flow under a row: the designer's own flows where the next move is theirs (an open step that is not waiting
// for sign-off), every flow of a designer in the lead's team, otherwise the flows with a file waiting for the viewer.
function pp6MineSeg(p, id, seg){
  const uid = state.user.id;
  if(id === uid) return seg.steps.some(st => !pp6Closed(st.state) && st.state !== 'review');
  if(!id || state.user.role === 'lead' && member(uid)?.team && member(id)?.team === member(uid).team) return true;
  return seg.steps.some(st => st.pending?.handler_id === uid);
}
function pp6RowDone(full, x){
  const xs = full.phases.flatMap(ph => ph.steps).map(step => step.people.find(y => y.id === x.id)).filter(Boolean);
  return xs.length > 0 && xs.every(one => pp6Closed(one.state));
}
function pp6OvPeople(p, full){
  const d = pp6OvMenu.get();
  return full.people.filter(x => (!d.mine || pp6MineRow(p, x)) && (!d.done || !pp6RowDone(full, x)));
}
function pp6ColPlan(full, people){
  if(!pp6OvMenu.get().done || full.phases.length !== 2) return null;
  const pos = [], fold = [], counts = [];
  let col = 1;
  full.phases.forEach((ph, k) => {
    if(k) col++;
    const keep = ph.steps.map(step => people.some(x => {const one = step.people.find(y => y.id === x.id); return one && !pp6Closed(one.state);}));
    if(!keep.some(Boolean)){fold.push({k, col, ph}); for(const step of ph.steps) pos.push(0); counts.push(1); col++; return;}
    for(const on of keep) pos.push(on ? col++ : 0);
    counts.push(keep.filter(Boolean).length);
  });
  return {pos, fold, a:counts[0], b:counts[1]};
}
// The one "All done" cell of a folded phase in a designer's row (or sub-row).
function pp6FoldCells(id){
  return (pp6.cols?.fold || []).map(f => f.ph.steps.some(step => step.people.some(y => y.id === id))
    ? `<span class="pp6-c v6-cell is-done is-fold" style="--c:${f.col}" title="${esc(`${f.ph.title}｜${v6StateName('done')}`)}">${icon('check')}</span>`
    : `<span class="pp6-c v6-cell is-none" style="--c:${f.col}" aria-hidden="true"></span>`).join('');
}
// Clears this page's remembered folds (keys by prefix) and the named open-state preferences.
function pp6FoldReset(prefixes, prefs=[]){
  const all = {...(uiPref('v6Fold') || {})};
  for(const k of Object.keys(all)) if(prefixes.some(x => k.startsWith(x))) delete all[k];
  uiPrefSet('v6Fold', Object.keys(all).length ? all : null);
  for(const k of prefs) uiPrefSet(k, null);
}
// Redraws one part of the open project page in place.
function pp6Here(what){
  const view = document.querySelector('.pp6[data-desk-project]'), pid = Number(view?.dataset.deskProject);
  if(!pid) return;
  if(what === 'overview') return pp6Redraw(pid, 'overview');
  const box = view.querySelector('#workspace-section-files'), p = project(pid);
  if(box && p){const q = box.querySelector('[data-pp6-fq]')?.value; if(q != null) pp6.f.q = q; box.innerHTML = pp6Files(p); pp6MarkStep();}
}
document.addEventListener('v6-fold', event => {
  const key = event.detail.key;
  if(!key.startsWith('pp6:')) return;
  event.preventDefault();
  pp6Here(key.startsWith('pp6:ov:') ? 'overview' : 'files');
});
/* Project analytics: one compact panel, three tabs, each answering one question.
     卡在哪一步  the nine steps as bars of designers: done, in progress, to sign off, overdue, not started
     审签等待    files waiting for sign-off now, by the person holding them, longest wait first
     进度走势    steps planned to be finished by each day against steps actually finished (file dates) */
const pp6AnTabs = [['steps','卡在哪一步'],['wait','审签等待'],['trend','进度走势']];
const pp6Bands = [['done','已完成','green'],['progress','进行中','blue'],['review','待审签','amber'],['late','已逾期','red'],['idle','未开始','grey']];
function pp6Band(kind){return kind === 'waived' ? 'done' : kind === 'returned' ? 'progress' : kind;}
function pp6AnSteps(p, full){
  const steps = full.phases.flatMap(ph => ph.steps).filter(step => step.total);
  if(!steps.length) return pp6Quiet('gantt', '还没有分配设计人');
  const dot = {green:'is-done', blue:'is-run', amber:'is-wait', red:'is-late', grey:''};
  const legend = `<div class="pp6-lg v6-legend" aria-hidden="true">${pp6Bands.map(([, label, tone]) => `<span><i class="v6-dot ${dot[tone]}"></i>${label}</span>`).join('')}</div>`;
  const max = Math.max(...steps.map(step => step.total));
  const rows = steps.map(step => {
    const n = Object.fromEntries(pp6Bands.map(([k]) => [k, 0]));
    for(const x of step.people) n[pp6Band(x.state)]++;
    const back = step.people.filter(x => x.state === 'returned').length;
    const tip = `${step.label}：已完成 ${n.done}，进行中 ${n.progress}，待审签 ${n.review}，已逾期 ${n.late}，未开始 ${n.idle}${back ? `（含已退回 ${back}）` : ''}`;
    const segs = pp6Bands.filter(([k]) => n[k]).map(([k, , tone]) => `<i class="is-${tone}" style="flex:${n[k]}"></i>`).join('');
    return `<li><button type="button" class="pp6-sb" ${pp6StepAttrs(p, step.key, null)} title="${esc(tip)}" aria-label="${esc(tip)}"><span class="pp6-sb-n">${esc(step.label)}</span><span class="pp6-sb-t"><span class="pp6-sb-bar" style="width:${Math.max(8, 100 * step.total / max)}%">${segs}</span></span><span class="pp6-sb-c">${n.late ? `<b class="is-late">${n.late} 逾期</b>` : ''}<span>${step.done}/${step.total}</span></span></button></li>`;
  }).join('');
  return `${legend}<ol class="pp6-sbs">${rows}</ol>`;
}
function pp6AnWait(p){
  const files = pp6Latest(fileFrames(p.id).flatMap(a => a.files)).filter(f => !f.legacy && f.handler_id != null && pp6Signing.includes(f.stage));
  if(!files.length) return pp6Quiet('check', '没有等待审签的文件');
  const days = f => f.activity_at ? Math.max(0, pp6Gap(f.activity_at, todayDate())) : 0;
  const by = new Map();
  for(const f of files){if(!by.has(f.handler_id)) by.set(f.handler_id, []); by.get(f.handler_id).push(f);}
  const groups = [...by].map(([id, list]) => ({id, list:list.sort((a, b) => days(b) - days(a)), max:Math.max(...list.map(days))})).sort((a, b) => b.max - a.max || b.list.length - a.list.length);
  const fileRow = f => `<li><button type="button" class="pp6-wf" ${pp6StepAttrs(p, f.category, f.category === 'brief' ? null : f.owner_id)} title="${esc(`${f.filename}｜${pp6Stage(f)}`)}"><span class="pp6-wf-n">${esc(f.filename)}</span><span class="pp6-wf-s">${esc(v6Short(f.category))} · ${esc(memberName(f.owner_id))}</span><span class="pp6-wf-d${days(f) >= 3 ? ' is-stall' : ''}">${days(f) ? `${days(f)} 天` : '今天'}</span></button></li>`;
  const group = g => {
    const m = member(g.id);
    return `<li class="pp6-wg"><div class="pp6-wg-h">${m ? avatar(m) : ''}<strong>${esc(memberName(g.id))}</strong><span>${g.list.length} 份</span><span class="grow"></span><span class="pp6-wg-max${g.max >= 3 ? ' is-stall' : ''}">${g.max ? `最长 ${g.max} 天` : '今天提交'}</span></div><ul>${g.list.map(fileRow).join('')}</ul></li>`;
  };
  return `<ul class="pp6-wgs">${groups.map(group).join('')}</ul>`;
}
// Cumulative steps planned to be finished by each day against steps finished. Null when the dates are missing.
function pp6TrendData(p){
  const nodes = pp6Nodes(p).filter(n => n.due);
  const done = pp6Nodes(p).filter(n => n.complete && n.completedAt);
  if(nodes.length < 2) return null;
  const today = todayDate(), dates = [...nodes.map(n => n.due), ...done.map(n => n.completedAt)].sort();
  let from = dates[0], to = dates.at(-1);
  if(today > to) to = today;
  if(today < from) from = today;
  const span = Math.max(1, pp6Gap(from, to));
  return {nodes, done, from, to, span, today, total:pp6Nodes(p).length};
}
function pp6Shift(day, n){const d = new Date(`${day}T00:00:00`); d.setDate(d.getDate() + n); return boardKey(d);}
function pp6AnTrend(p){
  const t = pp6TrendData(p);
  if(!t) return pp6Quiet('gantt', '计划日期不足');
  const W = 600, H = 168, L = 32, R = 12, T = 8, B = 22, iw = W - L - R, ih = H - T - B;
  const ymax = Math.max(1, t.nodes.length, t.done.length);
  const x = day => L + iw * pp6Gap(t.from, day) / t.span, y = n => T + ih - ih * n / ymax;
  const planned = day => t.nodes.filter(n => n.due <= day).length, actual = day => t.done.filter(n => n.completedAt <= day).length;
  const step = Math.max(1, Math.ceil(t.span / 120)), days = [];
  for(let i = 0; i <= t.span; i += step) days.push(pp6Shift(t.from, i));
  if(days.at(-1) !== t.to) days.push(t.to);
  const line = (fn, list) => list.map((d, i) => `${i ? 'L' : 'M'}${x(d).toFixed(1)},${y(fn(d)).toFixed(1)}`).join('');
  const past = days.filter(d => d <= t.today);
  if(past.at(-1) !== t.today && t.today >= t.from) past.push(t.today);
  const ticks = [0, Math.round(ymax / 2), ymax].filter((v, i, a) => a.indexOf(v) === i);
  const months = [];
  for(let d = t.from.slice(0, 7) + '-01'; d <= t.to; d = pp6Shift(d, 32).slice(0, 7) + '-01') if(d >= t.from) months.push(d);
  const every = Math.max(1, Math.ceil(months.length / 6));
  const svg = `<svg class="pp6-tr-svg" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" role="img" aria-label="计划完成与实际完成的步骤数">
    ${ticks.map(v => `<line class="pp6-tr-grid" x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}"/>`).join('')}
    <path class="pp6-tr-plan" d="${line(planned, days)}"/>${past.length > 1 ? `<path class="pp6-tr-act" d="${line(actual, past)}"/>` : ''}
    ${t.today >= t.from && t.today <= t.to ? `<line class="pp6-tr-now" x1="${x(t.today)}" x2="${x(t.today)}" y1="${T}" y2="${T + ih}"/>` : ''}
    <line class="pp6-tr-hover" x1="0" x2="0" y1="${T}" y2="${T + ih}"/></svg>`;
  const yl = ticks.map(v => `<span style="top:${(y(v) / H * 100).toFixed(2)}%">${v}</span>`).join('');
  // Month names come from the browser in the chosen language (Jan, Feb or 1月, 2月).
  const mon = new Intl.DateTimeFormat(window.I18N?.lang?.() === 'en' ? 'en' : 'zh-CN', {month:'short'});
  const xl = months.filter((d, i) => i % every === 0).map(d => `<span style="left:${(x(d) / W * 100).toFixed(2)}%">${esc(mon.format(new Date(`${d}T00:00:00`)))}</span>`).join('');
  const legend = `<div class="pp6-lg" aria-hidden="true"><span><i class="pp6-ln is-plan"></i>计划完成数</span><span><i class="pp6-ln is-act"></i>实际完成数</span><span><i class="dk-sw-now"></i>今天</span></div>`;
  const nowP = planned(t.today), nowA = actual(t.today);
  // Today's figures as labels and values; the gap as a red pill when the project is behind.
  const sum = `<p class="pp6-tr-sum"><span><span>计划完成数</span><b>${nowP}</b></span><span><span>实际完成数</span><b>${nowA}</b></span>${nowA < nowP ? `<span class="v6-pill is-red">落后 ${nowP - nowA}</span>` : ''}</p>`;
  return `${legend}<div class="pp6-tr" data-pp6-trend="${p.id}" data-from="${t.from}" data-span="${t.span}" data-l="${L}" data-iw="${iw}" data-w="${W}">${svg}<div class="pp6-tr-y" aria-hidden="true">${yl}</div><div class="pp6-tr-x" aria-hidden="true">${xl}</div><div class="pp6-tr-tip" role="status" hidden></div></div>${sum}`;
}
function pp6Analytics(p, full){
  if(!full || !full.phases.some(ph => ph.steps.some(step => step.total))) return '';
  const tab = pp6AnTabs.some(([k]) => k === uiPref('pp6AnTab')) ? uiPref('pp6AnTab') : 'steps';
  const notes = {steps:full.wbs ? '每一步按设计人计，一位设计人有多条 WBS 流程时按其中最落后的一条。' : '每一步按设计人计，一位设计人算一份。',
    wait:'现在处于标准化、审核、批准或盖章环节的文件，按审签人分组。',
    trend:full.wbs ? '每个 WBS 行的每一步算一个；实际完成日期取文件的提交日期。' : '每位设计人的每一步算一个；实际完成日期取文件的提交日期。'};
  const body = {steps:() => pp6AnSteps(p, full), wait:() => pp6AnWait(p), trend:() => pp6AnTrend(p)};
  const open = Boolean(uiPref('pp6AnOpen'));
  const seg = `<div class="seg pp6-an-seg" role="tablist" aria-label="项目分析">${pp6AnTabs.map(([k, label]) => `<button type="button" role="tab" data-action="view-pp6-an" data-id="${k}" data-project="${p.id}" aria-pressed="${k === tab}" aria-selected="${k === tab}">${label}</button>`).join('')}</div>`;
  return `<details class="pp6-disc pp6-an" data-pp6-disc="pp6AnOpen"${open ? ' open' : ''}><summary><span class="pp6-disc-t">项目分析</span>${icon('chevron')}</summary><div class="pp6-disc-b"><div class="pp6-an-top">${seg}<span class="pp6-an-help" title="${esc(notes[tab])}" aria-label="${esc(notes[tab])}">${icon('help')}</span></div><div class="pp6-an-b" role="tabpanel">${open ? body[tab]() : ''}</div></div></details>`;
}
// V2's "需要关注": a small head per group with its count, one line per item (icon, title, person and date).
function pp6Attention(p, full){
  const head = `<header class="dc-head"><h3>${v6Fold('pp6:ov:attn', '需要关注')}</h3></header>`;
  if(v6Folded('pp6:ov:attn')) return `<section class="dc dc-attn pp6-at is-shut">${head}</section>`;
  if(p.status === 'closed') return `<section class="dc pp6-at">${head}<div class="dc-body">${pp6Quiet('check','项目已归档')}</div></section>`;
  const uid = state.user.id;
  // Overdue: the shared nodes (v60-model.js v6Late), one line per designer and step with how many WBS rows it holds.
  const lateAll = full ? v6Late(p) : {n:0, nodes:[]}, byStep = new Map();
  for(const n of lateAll.nodes){
    const k = `${Number(n.owner) || 0}:${n.key}`;
    if(!byStep.has(k)) byStep.set(k, {key:n.key, label:n.label, owner:Number(n.owner) || 0, n:0, due:n.due});
    const one = byStep.get(k); one.n++; if(n.due && n.due < one.due) one.due = n.due;
  }
  const late = [...byStep.values()].sort((a, b) => String(a.due).localeCompare(String(b.due)));
  const waiting = deskDesignProgress(p).waiting.slice().sort((a, b) => (b.handler_id === uid) - (a.handler_id === uid) || String(a.activity_at || '').localeCompare(String(b.activity_at || '')));
  const tasks = p.review_only ? [] : state.tasks.filter(t => t.project_id === p.id && t.status !== 'done' && (p.phase_manager || t.assignee_id === uid));
  const lateTasks = tasks.filter(isLate).sort(byDue), unack = tasks.filter(t => !isLate(t) && !t.received_at).sort(byDue);
  // Version 59's attention rows (.wk-row): glyph, title with a quiet second line, the date or wait as a chip, the face.
  const line = (attrs, glyph, title, sub, who, when, bad) => `<li><button type="button" class="wk-row pp6-wk" ${attrs}>${glyph}<span class="ht-text"><span class="ht-title" title="${esc(title)}">${esc(title)}</span>${[sub].flat().filter(Boolean).length ? `<span class="ht-sub">${[sub].flat().filter(Boolean).map(x => `<span>${esc(x)}</span>`).join('')}</span>` : ''}</span><span class="wk-when">${when ? `<span class="due${bad === 'wait' ? ' pp6-due-wait' : bad ? ' late' : ''}">${icon(bad === 'wait' ? 'clock' : 'calendar')}<span>${when}</span></span>` : ''}</span><span class="wk-act">${who ? pp6Face(who) || `<span class="pp6-wk-n">${esc(memberName(who))}</span>` : '<span class="pp6-wk-n">待分配</span>'}</span></button></li>`;
  const stepRow = s => line(pp6StepAttrs(p, s.key, s.owner), `<span class="pp6-wk-i">${v6Glyph('late')}</span>`, typeof hm6Label === 'function' ? hm6Label(s.label) : s.label, [s.owner ? memberName(s.owner) : '待分配', p.wbs?.rows?.length && s.n > 1 ? `${s.n} 项 WBS` : ''], s.owner, `逾期 ${Math.max(1, pp6Gap(s.due, todayDate()))} 天`, true);
  const fileRow = f => {
    const holder = f.stage === 'returned' ? f.owner_id : f.handler_id, days = f.activity_at ? Math.max(0, pp6Gap(f.activity_at, todayDate())) : 0;
    return line(pp6StepAttrs(p, f.category, f.category === 'brief' ? null : f.owner_id), `<span class="pp6-wk-i">${icon('file')}</span>`, f.filename, [pp6Stage(f), f.handler_id === uid ? '待我审签' : memberName(holder)], holder, f.stage === 'returned' ? '待修改' : days ? `等待 ${days} 天` : '今天提交', 'wait');
  };
  const taskRow = t => line(`data-action="task" data-id="${t.id}"`, `<span class="pp6-wk-i">${icon('checklist')}</span>`, t.title, memberName(t.assignee_id), t.assignee_id, t.due_at ? (isLate(t) ? `逾期 ${Math.max(1, pp6Gap(t.due_at, todayDate()))} 天` : pp6Day(t.due_at)) : '', isLate(t));
  const groups = [['逾期节点', late, stepRow], ['审签中的文件', waiting, fileRow], ['逾期任务', lateTasks, taskRow], ['待签收', unack, taskRow]].filter(g => g[1].length);
  const total = groups.reduce((sum, g) => sum + g[1].length, 0);
  if(!total) return `<section class="dc pp6-at">${head}<div class="dc-body">${pp6Quiet('check','没有需要关注的事项')}</div></section>`;
  // Five lines in all: one per group first, then the rest in the order of the groups.
  const key = `attn:${p.id}`, open = pp6.more.has(key), take = groups.map(() => 0);
  let left = open ? Infinity : 5;
  for(const i of groups.keys()) if(left > 0){take[i] = 1; left--;}
  for(const [i, g] of groups.entries()){const add = Math.min(left, g[1].length - take[i]); take[i] += add; left -= add;}
  // Each group says how many of its own lines are hidden, under its last line; one click shows them all.
  const rest = (n, label) => `<button type="button" class="text-button pp6-at-more" data-action="view-pp6-more" data-id="${key}" data-project="${p.id}" aria-label="${esc(`${label}：另外 ${n} 项`)}">另外 ${n} 项</button>`;
  // A group's figure: overdue nodes for the overdue group (the figure of the header and every other screen), else its lines.
  const count = (label, items) => label === '逾期节点' ? lateAll.n : items.length;
  const body = groups.map(([label, items, row], i) => `<section class="wk-group pp6-at-g${label === '逾期节点' || label === '逾期任务' ? ' is-late' : ''}"><h3><span>${label}</span><b class="v6-pill${label === '逾期节点' || label === '逾期任务' ? ' is-red' : label === '审签中的文件' ? ' is-amber' : ''}">${count(label, items)}</b></h3><ul class="wk-list">${items.slice(0, take[i]).map(row).join('')}</ul>${items.length > take[i] ? rest(items.length - take[i], label) : ''}</section>`).join('');
  const more = open && total > 5 ? `<button type="button" class="text-button dc-more" data-action="view-pp6-more" data-id="${key}" data-project="${p.id}">收起</button>` : '';
  return `<section class="dc dc-attn pp6-at">${head}<div class="dc-body">${body}${more}</div></section>`;
}
function pp6Overview(p){
  const full = p.review_only ? null : pp6Model(p);
  const phases = full ? pp6PhasePanel(p, full) : `<section class="dc pp6-flow" aria-label="阶段进度"><header class="dc-head"><h3>阶段进度</h3></header><div class="dc-body">${pp6Quiet('file','仅参与审签')}</div></section>`;
  const open = Boolean(uiPref('pp6RecOpen'));
  const record = `<details class="pp6-disc pp6-rec" data-pp6-disc="pp6RecOpen"${open ? ' open' : ''}><summary><span class="pp6-disc-t">项目记录</span><span class="pp6-disc-s">${[p.created_by ? esc(memberName(p.created_by)) : '', p.created_at ? time(p.created_at, true) : ''].filter(Boolean).join(' · ')}</span>${icon('chevron')}</summary><div class="pp6-disc-b"><dl class="pp6-record" aria-label="项目记录"><div><dt>创建人</dt><dd>${recordLink('member',p.created_by)}</dd></div><div><dt>创建时间</dt><dd>${time(p.created_at,true)}</dd></div><div><dt>更新时间</dt><dd>${time(p.updated_at,true)}</dd></div></dl></div></details>`;
  // Analytics and the record are two closed lines of one soft container, not two identical boxes.
  return `<div class="pp6-ov">${phases}${pp6Attention(p, full)}<div class="pp6-more2">${pp6Analytics(p, full)}${record}</div></div>`;
}

/* ---------- 4. Plan ----------
   The tab, the view switch built from window.pp6PlanViews and the saved view. The views themselves come from
   v60-sheet.js (table) and v60-plan.js (flow, Gantt), which wrap V2's deskPlanSheet, deskFlowCards and deskPlanGantt;
   V2's deskBindProject paints the chosen one and keeps its date editing. */
function pp6Plan(p, people){
  if(!people.length) return `<section class="wo dk-wo">${pp6NoDesigners(p)}</section>`;
  const views = window.pp6PlanViews.filter(view => view && view.key && view.label);
  return `<section class="design-plan pp6-plan"><div class="fp-tools pp6-plan-bar"><div class="seg" role="group" aria-label="计划视图">${views.map(view => `<button type="button" data-plan-view="${esc(view.key)}" aria-pressed="${view.key === pp6.planView}">${view.icon ? icon(view.icon) : ''}<span>${view.label}</span></button>`).join('')}</div></div>
    <p class="flow-date-status pp6-plan-status" data-date-status role="status"></p><div data-plan-body data-node-scope></div></section>`;
}
{
  // V2 saves a plan date without drawing the page again. The Overview and the open step follow here.
  const before = savePlanDate;
  savePlanDate = async function(input){
    // The step window's finish date: with the plan's shift switch on (v60-plan.js), a later finish moves the later
    // steps of the same designer that have not started by the same working days, in the plan's one call (one Undo).
    const box = input?.closest?.('.pp6-dates'), row = input?.closest?.('[data-step]'), field = input?.closest?.('[data-date-field]')?.dataset.dateField;
    if(box && row && field === 'due_at' && typeof pl6Move === 'function' && typeof pl6ShiftOn === 'function' && pl6ShiftOn()
      && !input.validity.badInput && input.value && input.value !== input.defaultValue){
      const p = project(Number(box.dataset.planProject)), owner = Number(box.dataset.designer), key = row.dataset.step;
      const unit = `p:${owner}:${key}`, was = p ? pl6UnitDates(p, unit) : null;
      if(p && was?.due && input.value > was.due && (!was.start || was.start <= input.value) && pl6Later(p, unit).length){
        const saved = await pl6Move(p, unit, was.start, input.value);
        if(saved !== false) pp6DatesSaved();
        return saved;
      }
    }
    const saved = await before.apply(this, arguments);
    if(saved !== false) pp6DatesSaved();
    return saved;
  };
  const gantt = saveGanttDates;
  saveGanttDates = async function(){
    const saved = await gantt.apply(this, arguments);
    pp6DatesSaved();
    return saved;
  };
}
// The step names for a narrow matrix head (a distinct key per name, so the dictionary can give a shorter word).
const pp6Tiny = {brief:'交底\u2060', dfmea:'DFMEA', cost:'成本', longlead:'长周期\u2060', interface:'提资\u2060', purchase:'预请购\u2060', drawings:'图纸\u2060', bom:'BOM', output:'输出\u2060'};
// After the Overview is painted (kept as one place for later wiring).
// The head is measured again a moment later: the English text replaces the Chinese after the first frame.
function pp6AfterOverview(root){if(root){requestAnimationFrame(() => {pp6PlaceNodes(root); pp6FitHead(root);}); setTimeout(() => pp6FitHead(root), 160);}}
// The step names of the matrix head stay on one line in every width, look and language: first a smaller face for all
// of them (down to 10 px, fitted to the widest), then shorter names, then the step numbers (the name in the tooltip).
// The head never mixes sizes or lines.
function pp6FitHead(root=document){
  for(const head of root.querySelectorAll('.pp6 .pp6-mh')){
    head.classList.remove('is-tight', 'is-snug', 'is-tiny', 'is-num');
    head.style.removeProperty('--pp6-mh-fs');
    const range = document.createRange(), names = [...head.querySelectorAll('.pp6-mh-s')];
    const over = () => names.some(e => {range.selectNodeContents(e); return range.getBoundingClientRect().width > e.clientWidth - 2;});
    if(!over()) continue;
    head.classList.add('is-snug');
    if(!over()) continue;
    const ratio = Math.min(...names.map(e => {range.selectNodeContents(e); const w = range.getBoundingClientRect().width; return w ? (e.clientWidth - 4) / w : 1;}));
    const size = Math.floor(10.5 * ratio * 10) / 10;
    if(size >= 10){head.style.setProperty('--pp6-mh-fs', `${size}px`); if(!over()) continue; head.style.removeProperty('--pp6-mh-fs');}
    head.classList.remove('is-snug'); head.classList.add('is-tiny');
    if(!over()) continue;
    head.classList.remove('is-tiny'); head.classList.add('is-num');
  }
}
addEventListener('resize', () => {clearTimeout(pp6FitHead.t); pp6FitHead.t = setTimeout(() => pp6FitHead(), 120);});
// A look or theme changes the face and so the width of the step names: measure again when it changes.
new MutationObserver(() => {clearTimeout(pp6FitHead.t); pp6FitHead.t = setTimeout(() => pp6FitHead(), 60);}).observe(document.documentElement, {attributes:true});
document.fonts?.ready?.then(() => pp6FitHead());
function pp6DatesSaved(){
  const view = document.querySelector('.pp6[data-desk-project]');
  if(view){
    const p = project(Number(view.dataset.deskProject)), box = view.querySelector('#workspace-section-overview');
    if(p && box){box.innerHTML = pp6Overview(p); pp6AfterOverview(box);}
  }
  if(pp6.step) pp6Paint();
}

/* ---------- 5. File rows (version 59's docBlock on V2's file cards) ----------
   One row per file: name and version, its stage and who holds it, how long it has waited, the one action the viewer
   has on it and a menu with V2's other commands. In the step window the row also shows the file's own route (docSteps)
   and the sign-off notes as a thread (docLatest); the decision form is under the file. */
function pp6Route(p, f){
  const steps = [['draft','设计',f.owner_id]];
  if(f.checker_id) steps.push(['checking','标准化',f.checker_id]);
  steps.push(['reviewing','审核',f.reviewer_id]);
  if(f.approver_id || approvalCategory(f.category) || f.drawing_id) steps.push(['approving','批准',f.approver_id || p.approver_id]);
  if(f.drawing_id) steps.push(['awaiting_stamp','盖章',p.stamper_id]);
  const at = f.stage === 'completed' ? steps.length : f.stage === 'returned' ? 0 : steps.findIndex(s => s[0] === f.stage);
  return `<ol class="ds-flow" aria-label="审签环节">${steps.map(([key,label,id],i) => `<li class="${i < at ? 'is-done' : i === at ? (f.stage === 'returned' ? 'is-back' : 'is-now') : ''}"${i === at ? ' aria-current="step"' : ''}><i aria-hidden="true">${i < at ? icon('check') : ''}</i><b>${label}</b><small>${esc(id ? memberName(id) : '提交时选择')}</small></li>`).join('')}</ol>`;
}
function pp6Notes(f, all=true){
  const notes = (f.stage_notes || []).slice().sort((a, b) => String(a.at || '').localeCompare(String(b.at || '')));
  const list = all ? notes : notes.filter(n => n.decision === 'return').slice(-1);
  if(!list.length) return f.stage === 'returned' && f.note && !all ? `<p class="dx-last"><q class="fd-note">${esc(f.note)}</q></p>` : '';
  // A note that only repeats the decision ("Review passed.") is not quoted again under it, as in the file window.
  const bare = text => String(text || '').replace(/[。.！!\s]/g, '');
  return list.map(n => {
    const said = `${pp6StageRoles[n.stage] || ''}${n.decision === 'return' ? '退回' : '通过'}`;
    const quote = n.note && !['审核通过', '标准化通过', '批准通过', '审签通过', '通过', said].includes(bare(n.note));
    return `<p class="dx-last${n.decision === 'return' ? ' is-back' : ''}"><b>${esc(memberName(n.member_id))}</b><span>${said}</span>${n.at ? `<time datetime="${esc(n.at)}">${time(n.at,true)}</time>` : ''}${quote ? `<q class="fd-note">${esc(n.note)}</q>` : ''}</p>`;
  }).join('');
}
function pp6DecideLabel(f){return f.stage === 'checking' ? '标准化通过' : f.stage === 'approving' ? '批准通过' : '审核通过';}
function pp6DecideId(f){return `pp6-d-${f.id}-${f.version}`;}
function pp6FileMenu(p, f, {need, linked, locked, draft, redo, revise, path}){
  const key = `${f.id}:${f.version}`;
  const item = (text, symbol, attrs) => `<button type="button" class="menu-item" role="menuitem" ${attrs}>${icon(symbol)}<span>${text}</span></button>`;
  const pick = (text, attrs) => `<label class="menu-item file-picker">${icon('upload')}<span>${text}</span><input type="file" ${attrs}></label>`;
  const menu = [item('预览','file',`data-file-open="${f.id}" data-pid="${f.project_id}" data-version="${f.version}"`),
    `<a class="menu-item" role="menuitem" href="${path}" download>${icon('download')}<span>下载原文件</span></a>`,
    f.stage === 'completed' && f.drawing_id ? `<a class="menu-item" role="menuitem" href="${path}/controlled.pdf" download>${icon('download')}<span>下载受控 PDF</span></a>` : '',
    linked && need !== 'sign' ? item('打开图纸审签','file',`data-card-drawing="${f.drawing_id}" data-version="${f.drawing_version}"`) : '',
    f.can_revise && !locked && !redo ? pick('上传新版本', revise) : '',
    f.can_revise && f.can_patch && !locked ? `<form data-pid="${p.id}" data-file="${f.id}" data-version="${f.version}">${pick('上传变更页','aria-label="上传变更页" accept=".pdf,.dwg" data-page-patch')}</form>` : '',
    draft && f.owner_id === state.user.id && !f.drawing_id ? item('删除草稿','trash',`data-action="view-pp6-draft-del" data-id="${key}" data-project="${p.id}"`) : ''].join('');
  return menu;
}
function pp6Doc(p, f, {full=false, who=false, type='', topDecide='', topAct=''}={}){
  if(f.legacy) return `<li class="dx"><div class="dx-head"><button type="button" class="dx-open" data-card-drawing="${f.drawing_id}" data-version="${f.drawing_version}" title="${esc(f.filename)}"><span class="type sheet">${icon('file')}</span><span class="doc-title">${esc(f.filename)}</span><span class="mono doc-key">${esc(f.edition)}</span></button><span class="doc-state"><span>已闭环</span></span></div></li>`;
  const key = `${f.id}:${f.version}`, need = pp6Need(p, f), linked = pp6Linked(f), locked = pp6Locked(p, f.owner_id, f.category);
  const loc = fileLocation(p.id, f.owner_id, f.category, f.group_id);
  const path = `/api/${fileBase(p.id)}/${f.id}/versions/${f.version}`;
  const draft = f.can_revise && f.stage === 'draft', redo = f.stage === 'returned' && f.can_revise && !locked;
  const revise = `data-card-upload data-revise="${f.id}" data-version="${f.version}" accept="${esc(state.file_extensions.join(','))}" aria-label="${esc(f.filename)} 上传新版本"`;
  let act = '';
  if(topAct === key) act = '';
  else if(need === 'sign') act = linked ? `<button type="button" class="button compact" data-file-open="${f.id}" data-pid="${f.project_id}" data-version="${f.version}">审签</button>`
    : full ? '' : `<button type="button" class="button compact" ${pp6StepAttrs(p, f.category, f.category === 'brief' ? null : f.owner_id)} ${pp6FileAttrs(f)}>审签</button>`;
  else if(redo) act = `<label class="button compact file-picker">${icon('upload')}<span>上传新版本</span><input type="file" ${revise}></label>`;
  else if(need === 'submit') act = `<button type="button" class="button compact" data-action="view-pp6-submit" data-id="${key}" data-project="${p.id}">提交审签</button>`;
  const menu = pp6FileMenu(p, f, {need, linked, locked, draft, redo, revise, path});
  const meta = [pp6Ver(f), who ? esc(memberName(f.owner_id)) : '', type ? esc(type) : ''].filter(Boolean).join(' · ');
  const holder = f.stage === 'returned' ? f.owner_id : pp6Signing.includes(f.stage) ? f.handler_id : null;
  // A file that waits for the viewer carries an amber tag; for anyone else the stage and its holder are plain text.
  // One tag style for a file's stage everywhere (board, node detail, rows): finished is quiet text, the rest a tag.
  const stage = pp6Finished(f) ? `<span>${pp6Stage(f)}</span>` : pp6StageTag(f);
  const withWho = holder && holder !== state.user.id ? `<span class="doc-with">待 ${esc(memberName(holder))}</span>` : '';
  const stateLine = `<span class="doc-state${pp6Finished(f) ? ' is-done' : ''}">${pp6Finished(f) ? icon('check') : ''}${stage}${withWho}${f.reviewed_by_me && !holder ? '<span class="doc-with">我已审核</span>' : ''}</span>`;
  const head = `<div class="dx-head"><button type="button" class="dx-open" data-file-open="${f.id}" data-pid="${f.project_id}" data-version="${f.version}" title="预览 ${esc(f.filename)}"><span class="type sheet">${icon('file')}</span><span class="doc-title">${esc(f.filename)}</span><span class="mono doc-key">${meta}</span></button><span class="pp6-dx-st">${stateLine}${pp6Wait(f)}</span>${act}<details class="menu pp6-dx-menu"><summary class="button compact icon" aria-label="更多文件操作" title="更多文件操作">${icon('more')}</summary><div class="menu-list" role="menu">${menu}</div></details></div>`;
  const hold = draft && pp6InReview(p, f) ? '<p class="dx-last">在审版本处理结束后，可提交此版本。</p>' : '';
  // Sign-off through the drawing route keeps its notes with the drawing, so the row points there.
  const where = f.stage === 'returned' && linked && !f.note && !(f.stage_notes || []).length ? `<p class="dx-last"><span>退回意见记在图纸审签记录中。</span><button type="button" class="text-button" data-card-drawing="${f.drawing_id}" data-version="${f.drawing_version}">打开记录</button></p>` : '';
  const route = full && !uploadOnly(f.category) && f.stage !== 'draft' ? pp6Route(p, f) : '';
  const form = full && need === 'sign' && !linked ? `<form class="pp6-decide" id="${pp6DecideId(f)}" data-card-form="file" ${loc} data-file="${f.id}" data-version="${f.version}"><input type="hidden" name="note" value="">${topDecide === key ? '' : `<div class="pp6-decide-b"><button type="submit" class="button compact" name="operation" value="return">退回修改</button><button type="submit" class="button compact primary" name="operation" value="approve">${pp6DecideLabel(f)}</button></div>`}</form>` : '';
  return `<li class="dx${f.stage === 'returned' ? ' is-back' : ''}${need ? ' is-mine' : ''}" ${loc}>${head}${route}${pp6Notes(f, full)}${where}${hold}${form}</li>`;
}
// The toast after an upload: what was saved, in a few words.
function pp6SavedText(ok, total, category){
  if(!ok) return '没有文件上传成功。';
  if(ok < total) return `已上传 ${ok}/${total} 份文件。`;
  if(uploadOnly(category)) return ok === 1 ? '已上传' : `已上传 ${ok} 份文件`;
  return ok === 1 ? '已存为草稿' : `${ok} 份文件已存为草稿`;
}
// Upload progress, version 59's dkBusyHtml, one block per place a file goes.
function pp6UpKey(pid, owner, category, group){return `${pid}:${owner}:${category}:${group || ''}`;}
function pp6Busy(key){
  const list = pp6.up.get(key) || [];
  if(!list.length) return '';
  const done = list.filter(u => u.pct >= 100 || u.error).length, now = list.find(u => u.pct < 100 && !u.error) || list.at(-1);
  const pct = Math.round(list.reduce((sum, u) => sum + (u.error ? 100 : u.pct), 0) / list.length);
  return `<div class="dk-busy" role="status" aria-live="polite"><span class="spinner" aria-hidden="true"></span><span><b>正在上传 ${Math.min(done + 1, list.length)}/${list.length}</b><small>${esc(now.name)}</small></span><span class="progress-track"><span class="progress-fill" style="width:${pct}%"></span></span></div>`;
}
{
  // Uploads started from this page or the step window show their progress in place.
  const before = uploadCardFiles;
  uploadCardFiles = async function(target, files, input){
    if(!target?.closest('.pp6,#pp6-panel')) return before(target, files, input);
    const {pid, owner, category, group} = target.dataset, uid = state.user.id;
    if((Number(owner) !== uid && category !== 'brief') || !files.length) return;
    const query = new URLSearchParams({owner, category});
    if(group) query.set('group', group);
    if(input?.dataset.revise){query.set('file', input.dataset.revise); query.set('version', input.dataset.version);}
    const key = pp6UpKey(pid, owner, category, group);
    const lines = files.map(file => ({name:file.name, pct:0, error:''}));
    const paint = () => {for(const box of document.querySelectorAll(`[data-pp6-up="${key}"]`)) box.innerHTML = pp6Busy(key);};
    pp6.up.set(key, [...(pp6.up.get(key) || []), ...lines]);
    paint();
    const errors = [];
    for(const [index, file] of files.entries()){
      if(state?.user.id !== uid) break;
      try{
        if(!file.size || file.size > LIMITS.file) throw new Error(`文件须大于 0 字节且不超过 ${size(LIMITS.file)}`);
        await uploadRaw(`${fileBase(pid)}/upload`, file, {query:query.toString(), onProgress:(loaded, total) => {lines[index].pct = Math.round(loaded * 100 / total); paint();}});
        lines[index].pct = 100;
      }catch(error){lines[index].error = error.message; errors.push(`${file.name}：${error.message}`);}
      paint();
    }
    pp6.up.set(key, (pp6.up.get(key) || []).filter(line => !lines.includes(line)));
    if(!pp6.up.get(key).length) pp6.up.delete(key);
    if(state?.user.id !== uid) return;
    await refreshFileBoard(uid);
    showToast([pp6SavedText(files.length - errors.length, files.length, category), ...errors].join('；'), Boolean(errors.length));
  };
}
for(const kind of ['dragover','dragleave','drop']) document.addEventListener(kind, event => {
  if(!event.target.closest?.('.pp6,#pp6-panel') || !Array.from(event.dataTransfer?.types || []).includes('Files')) return;
  event.preventDefault();
  const zone = event.target.closest('[data-pp6-drop]');
  if(!zone){event.dataTransfer.dropEffect = 'none'; return;}
  if(kind === 'dragover'){event.dataTransfer.dropEffect = 'copy'; zone.classList.add('is-over'); return;}
  if(kind === 'dragleave' && zone.contains(event.relatedTarget)) return;
  zone.classList.remove('is-over');
  if(kind === 'drop') uploadCardFiles(zone, Array.from(event.dataTransfer.files)).catch(error => showToast(error.message, true));
});

/* ---------- 6. Project files: nine steps in two phase groups (the plan table of version 59) ----------
   A step row gives counts and faces; it opens to its designers, and a designer to the file rows. Upload starts from
   the step row for the people V2 allows, also by dropping files on it. By default only the steps holding something
   the viewer must act on are open. */
/* Round six (message 9): the Display menu of Project files (Hide empty steps, Only my files, Hide finished files),
   kept per account; Reset to default also opens every folded section and step of the page again. */
const pp6FMenu = v6DisplayDefine(pp6FSpec());
function pp6FSpec(){
  return {key:'pp6Files', cls:'pp6-dm', sections:[{rows:[
    {type:'switch', pref:'empty', label:'隐藏空步骤', default:false},
    {type:'switch', pref:'mine', label:'只看我的文件', default:false},
    {type:'switch', pref:'done', label:'隐藏已完成的文件', default:false}]}],
    onChange(pref){if(pref == null) pp6FoldReset(['pp6:f:']); pp6Here('files');}};
}
// The viewer's own file: one they uploaded, one waiting for their sign-off, or one they must act on.
function pp6MyFile(p, f){const uid = state.user.id; return f.owner_id === uid || f.uploaded_by === uid || f.handler_id === uid || Boolean(pp6Need(p, f));}
function pp6DmKeep(p, f){const d = pp6FMenu.get(); return (!d.mine || pp6MyFile(p, f)) && (!d.done || !pp6Finished(f));}
function pp6Match(p, f){
  if(!pp6DmKeep(p, f)) return false;
  const q = pp6.f.q.trim().toLowerCase(), st = pp6.f.st;
  if(q && !String(f.filename).toLowerCase().includes(q)) return false;
  if(pp6.f.who && f.category !== 'brief' && String(f.owner_id) !== pp6.f.who) return false;
  if(st === 'mine') return Boolean(pp6Need(p, f));
  if(st === 'wait') return pp6Signing.includes(f.stage);
  if(st === 'returned') return f.stage === 'returned';
  if(st === 'draft') return f.stage === 'draft' && !uploadOnly(f.category);
  if(st === 'done') return f.stage === 'completed' || (f.stage === 'draft' && uploadOnly(f.category));
  return true;
}
function pp6Filtered(){return Boolean(pp6.f.q.trim() || pp6.f.who || pp6.f.st);}
function pp6Counts(files, p){
  const n = files.length, wait = files.filter(f => pp6Signing.includes(f.stage)).length, back = files.filter(f => f.stage === 'returned').length, mine = files.filter(f => pp6Need(p, f)).length;
  if(!n) return '<span class="fp-none">还没有上传文件</span>';
  return `<span class="pp6-fc"><span>${n} 份</span>${wait ? `<span class="is-wait">${wait} 待审签</span>` : ''}${back ? `<span class="is-back">${back} 已退回</span>` : ''}${mine ? `<b>${mine} 待我处理</b>` : ''}</span>`;
}
// The Due cell of a step whose file waits in sign-off (or came back): the wait, in amber, as the Overview cell shows it.
function pp6DueWait(kind, due, n=1){
  const word = kind === 'review' ? '待审签' : '已退回，待修改';
  return `<span class="pp6-dw-due"${due ? ` title="${esc(`计划完成 ${String(due).slice(0,10)}`)}"` : ''}>${kind === 'review' ? icon('clock') : `<span class="pp6-c-back">${icon('back')}</span>`}<span>${n > 1 ? `${n} 位${word}` : word}</span></span>`;
}
// A step or designer row of the files table: open or closed as the viewer left it (kept per account), else the default.
function pp6Fold(pid, key, fallback){return !v6Folded(`pp6:f:${pid}:${key}`, !fallback);}
/* All files (11 December 2026, night). The owner: "Tab project file sao lại copy nguyên lại cái bảng plan thế kia, ver
   59 làm thế nào". Version 59 never drew the plan again for files: files were rows under the step they belong to. So
   this is a file list: one folder per step that holds files, in the plan's order, and under it the files as rows
   (name, version, designer, drawing type, state, the action). No phases, no designers' sub-rows, no progress, no
   dates: those are the plan's. Uploading, drawing types, batch submit and the DFMEA waiver stay where they already
   are for the person who uploads: the upload board above and the step window (the folder's name opens it). */
function pp6FilesBody(p){
  const frames = fileFrames(p.id), full = p.review_only ? null : pp6Model(p), filtered = pp6Filtered(), uid = state.user.id;
  const dm = pp6FMenu.get(), narrow = filtered || dm.mine || dm.done, idle = pp6NoFlow(p, full);
  const boardAbove = !p.review_only && frames.some(a => a.owner === uid) && !idle.has(uid);
  const typeName = f => {
    if(!f.group_id) return '';
    const a = frames.find(x => x.owner === f.owner_id);
    return [...(p.drawing_groups?.[f.owner_id] || []), ...(a?.groups || [])].find(g => g.id === f.group_id)?.name || '';
  };
  const all = pp6Latest(frames.flatMap(a => a.files));
  // What needs the viewer first, then returned, in sign-off, drafts, finished; inside that by designer and name.
  const rank = f => pp6Need(p, f) ? 0 : f.stage === 'returned' ? 1 : pp6Signing.includes(f.stage) ? 2 : pp6Finished(f) ? 4 : 3;
  const order = (a, b) => rank(a) - rank(b) || memberName(a.owner_id).localeCompare(memberName(b.owner_id), 'zh-CN') || String(a.filename).localeCompare(String(b.filename), 'zh-CN');
  const stepOf = key => full?.phases.flatMap(ph => ph.steps).find(x => x.key === key);
  const folder = (key, label, list, {canUp=false, up=null, stepLink=true}={}) => {
    const need = list.filter(f => pp6Need(p, f)).length;
    const open = filtered || pp6Fold(p.id, key, true);
    const loc = canUp ? `${fileLocation(p.id, up.owner, key, null)} data-pp6-drop` : '';
    const upKey = canUp ? pp6UpKey(p.id, up.owner, key, null) : '';
    const name = stepLink && stepOf(key) ? `<button type="button" class="pp6-lf-n" ${pp6StepAttrs(p, key, null)} title="打开步骤">${esc(label)}</button>` : `<span class="pp6-lf-n">${esc(label)}</span>`;
    const rows = list.length ? `<ul class="dx-list">${list.map(f => pp6Doc(p, f, {who:true, type:typeName(f)})).join('')}</ul>` : '<p class="dx-none pp6-lf-none">无文件</p>';
    return `<section class="pp6-lf${open ? '' : ' is-shut'}${need ? ' is-need' : ''}" data-pp6-frow="${key}" ${loc}><header class="pp6-lf-h"><button type="button" class="xs-x" data-action="view-pp6-fold" data-id="${key}" data-project="${p.id}" aria-expanded="${open}" aria-label="${open ? '收起' : '展开'}">${icon('chevron')}</button><span class="pp6-lf-i" aria-hidden="true">${icon('folder')}</span>${name}<b class="th-n">${list.length}</b>${need ? `<span class="tag blue pp6-lf-need">${need} 待我处理</span>` : ''}<span class="grow"></span>${canUp ? pp6Picker(`向${label}上传文件`, '', 'button compact pp6-fup') : ''}</header>${upKey ? `<div data-pp6-up="${upKey}">${pp6Busy(upKey)}</div>` : ''}${open ? rows : ''}</section>`;
  };
  let html = '', visible = 0;
  for(const [key, label] of [...prepCards, ...productionCards]){
    const list = all.filter(f => f.category === key && (!pp6.f.who || key === 'brief' || String(f.owner_id) === pp6.f.who));
    const match = list.filter(f => pp6Match(p, f)).sort(order);
    const up = key === 'brief' ? pp6Upload(p, null, key) : pp6Upload(p, uid, key);
    const canUp = Boolean(up.can) && !boardAbove && (key === 'brief' || frames.some(a => a.owner === uid && a.editable));
    if(!match.length && (narrow || dm.empty || !canUp)) continue;
    visible++;
    html += folder(key, label, match, {canUp, up});
  }
  // Earlier project records (category input).
  const old = all.filter(f => f.category === 'input' && pp6Match(p, f)).sort(order);
  if(old.length){visible++; html += folder('input', '已有项目资料', old, {stepLink:false});}
  if(!visible) return `<div data-pp6-fbody>${pp6Quiet('file', narrow ? '没有符合筛选的文件' : '暂无可见的项目文件', '')}</div>`;
  return `<div class="pp6-lib" data-pp6-fbody>${html}</div>`;
}
/* V2's upload board for the viewer's own share (我的项目文件): per phase a row of equal cards, one per step, each a
   drop target with its "+" upload, its files with their state, and V2's tools (DFMEA waiver, new drawing type,
   batch submit). Production stays locked until the five preparation steps are done, as V2 rules. */
const pp6StageTone = {draft:'gray', checking:'yellow', reviewing:'yellow', approving:'yellow', awaiting_stamp:'yellow', completed:'green', returned:'yellow'};
function pp6CardFile(p, f){
  if(f.legacy) return `<li class="pp6-bf"><button type="button" class="pp6-bf-o" data-card-drawing="${f.drawing_id}" data-version="${f.drawing_version}" title="${esc(f.filename)}"><span class="pp6-bf-n">${esc(f.filename)}</span><span class="pp6-bf-m"><span class="tag gray">已闭环</span></span></button></li>`;
  const need = pp6Need(p, f), linked = pp6Linked(f), locked = pp6Locked(p, f.owner_id, f.category);
  const draft = f.can_revise && f.stage === 'draft', redo = f.stage === 'returned' && f.can_revise && !locked;
  const revise = `data-card-upload data-revise="${f.id}" data-version="${f.version}" accept="${esc(state.file_extensions.join(','))}" aria-label="${esc(f.filename)} 上传新版本"`;
  const path = `/api/${fileBase(p.id)}/${f.id}/versions/${f.version}`;
  const menu = pp6FileMenu(p, f, {need, linked, locked, draft, redo, revise, path});
  const act = need === 'submit' ? `<button type="button" class="text-button" data-action="view-pp6-submit" data-id="${f.id}:${f.version}" data-project="${p.id}">提交审签</button>`
    : redo ? `<label class="text-button file-picker">上传新版本<input type="file" ${revise}></label>`
    : need === 'sign' ? (linked ? `<button type="button" class="text-button" data-file-open="${f.id}" data-pid="${f.project_id}" data-version="${f.version}">审签</button>` : `<button type="button" class="text-button" ${pp6StepAttrs(p, f.category, f.owner_id)} ${pp6FileAttrs(f)}>审签</button>`) : '';
  return `<li class="pp6-bf${need ? ' is-mine' : ''}"><button type="button" class="pp6-bf-o" data-file-open="${f.id}" data-pid="${f.project_id}" data-version="${f.version}" title="${esc(`预览 ${f.filename}`)}"><span class="pp6-bf-n">${esc(f.filename)}${Number(f.version) > 1 ? ` <small class="pp6-bf-v">${pp6Ver(f)}</small>` : ''}</span><span class="pp6-bf-m">${pp6StageTag(f)}</span></button>${act ? `<span class="pp6-bf-a">${act}</span>` : ''}<details class="menu pp6-dx-menu pp6-bf-menu"><summary class="button compact icon" aria-label="更多文件操作" title="更多文件操作">${icon('more')}</summary><div class="menu-list" role="menu">${menu}</div></details></li>`;
}
function pp6BoardCard(p, mine, key, label, files, {group=null, title='', sub='', types=''}={}){
  const up = pp6Upload(p, mine?.id ?? state.user.id, key), uid = state.user.id;
  const can = key === 'brief' ? up.can : up.can && !pp6Locked(p, uid, key);
  const glyph = group ? `<span class="pp6-bc-i">${icon('folder')}</span>` : mine ? v6Glyph(mine.state) : '<i class="st-ico" aria-hidden="true"></i>';
  const drafts = files.filter(f => f.stage === 'draft' && f.can_revise).length;
  const batch = can && drafts > 1 && !uploadOnly(key) ? `<button type="button" class="button compact" data-batch-submit data-pid="${p.id}" data-owner="${uid}" data-category="${key}" data-group="${group?.id || ''}" data-count="${drafts}">${icon('send')}<span>批量提交 · ${drafts}</span></button>` : '';
  // The waiver is offered while the step is open, or to undo it; a DFMEA that is done needs no waiver.
  const waiver = key === 'dfmea' && !group && can && (mine?.state !== 'done' || (p.dfmea_skipped || []).includes(uid)) ? `<label class="xs-tog pp6-bc-tog" title="勾选后此步骤按完成计入进度"><input type="checkbox" data-dfmea="${p.id}"${(p.dfmea_skipped || []).includes(uid) ? ' checked' : ''}><span>非必要流程</span></label>` : '';
  const addType = drawingCategory(key) && key !== 'brief' && !group && can ? `<button type="button" class="text-button pp6-bc-add" data-file-group>${icon('plus')}<span>新建图纸类型</span></button>` : '';
  const remove = group && can && !files.length ? `<button type="button" class="button compact icon pp6-bc-del" data-action="view-pp6-type-del" data-id="${group.id}" data-project="${p.id}" data-owner="${uid}" data-name="${esc(group.name)}" aria-label="删除图纸类型 ${esc(group.name)}" title="删除图纸类型">${icon('trash')}</button>` : '';
  const waivedOnly = key === 'dfmea' && !group && (p.dfmea_skipped || []).includes(uid) && !files.length;
  const plus = can && waivedOnly ? `<label class="button compact icon file-picker pp6-bc-plus" title="${esc(`向${title || label}上传文件`)}">${icon('plus')}<input type="file" multiple data-card-upload accept="${esc(state.file_extensions.join(','))}" aria-label="${esc(`向${title || label}上传文件`)}"></label>` : '';
  const upKey = pp6UpKey(p.id, key === 'brief' ? uid : uid, key, group?.id);
  // A DFMEA marked not required needs no drop zone; the "+" in the head still takes a file.
  const waived = key === 'dfmea' && !group && (p.dfmea_skipped || []).includes(uid);
  const zone = waived && !files.length ? '<p class="pp6-bc-none">不需要，按完成计入进度</p>' : can ? `<label class="pp6-bz"><input type="file" multiple data-card-upload accept="${esc(state.file_extensions.join(','))}" aria-label="${esc(`向${title || label}上传文件`)}">${icon('upload')}<span>拖入或点击上传</span></label>` : files.length ? '' : `<p class="pp6-bc-none">还没有上传文件</p>`;
  // The step's short name (as in the Overview head) keeps every card head on one line; the full name is the tooltip.
  const name = group ? title : v6Short(key) || label;
  const tools = waiver || addType || batch ? `<div class="pp6-bc-tools">${waiver}${addType}${batch}</div>` : '';
  // The card's ground follows the step's state, as version 59's board columns (neutral, blue in progress, green done).
  const st = group || !mine ? '' : ` data-st="${{waived:'done'}[mine.state] || mine.state}"`;
  return `<section class="pp6-bc${group ? ' is-type' : ''}${types && !files.length ? ' is-types' : ''}"${st} ${fileLocation(p.id, key === 'brief' ? uid : uid, key, group?.id)}${can ? ' data-pp6-drop' : ''} aria-label="${esc(title || label)}"><header>${glyph}<h5 title="${esc(title || label)}"><span>${esc(name)}</span>${sub ? `<small>${esc(group ? v6Short(key) || sub : sub)}</small>` : ''}</h5>${files.length ? `<b class="th-n">${files.length}</b>` : ''}${remove}${plus}</header>${files.length ? `<ul class="pp6-bfs">${files.map(f => pp6CardFile(p, f)).join('')}</ul>` : ''}<div data-pp6-up="${upKey}">${pp6Busy(upKey)}</div>${types}${types && zone ? `<div class="pp6-bt-own"><h6><span class="pp6-bc-i">${icon('folder')}</span><span class="pp6-bt-n">其他图纸</span></h6>${zone}</div>` : zone}${tools}</section>`;
}
// A drawing type inside its step's card: the folder name and count, its files, and the same upload control as the step.
function pp6BoardType(p, key, g, files){
  const uid = state.user.id, up = pp6Upload(p, uid, key), can = up.can && !pp6Locked(p, uid, key);
  const upKey = pp6UpKey(p.id, uid, key, g.id);
  const remove = can && !files.length ? `<button type="button" class="button compact icon pp6-bc-del" data-action="view-pp6-type-del" data-id="${g.id}" data-project="${p.id}" data-owner="${uid}" data-name="${esc(g.name)}" aria-label="删除图纸类型 ${esc(g.name)}" title="删除图纸类型">${icon('trash')}</button>` : '';
  const zone = can ? `<label class="pp6-bz"><input type="file" multiple data-card-upload accept="${esc(state.file_extensions.join(','))}" aria-label="${esc(`向${g.name}上传文件`)}">${icon('upload')}<span>拖入或点击上传</span></label>` : files.length ? '' : '<p class="pp6-bc-none">还没有上传文件</p>';
  return `<div class="pp6-bt" ${fileLocation(p.id, uid, key, g.id)}${can ? ' data-pp6-drop' : ''} aria-label="${esc(g.name)}"><h6><span class="pp6-bc-i">${icon('folder')}</span><span class="pp6-bt-n" title="${esc(g.name)}">${esc(g.name)}</span>${files.length ? `<b class="th-n">${files.length}</b>` : ''}${remove}</h6>${files.length ? `<ul class="pp6-bfs">${files.map(f => pp6CardFile(p, f)).join('')}</ul>` : ''}<div data-pp6-up="${upKey}">${pp6Busy(upKey)}</div>${zone}</div>`;
}
function pp6Board(p, menu=''){
  const uid = state.user.id, frames = fileFrames(p.id), area = frames.find(a => a.owner === uid);
  if(!area || p.review_only) return '';
  const full = pp6Model(p);
  // A project member with no WBS flow and no design file of their own (a discipline lead, mostly) has no upload board.
  if(pp6NoFlow(p, full).has(uid)) return '';
  // The viewer's own share of each phase, from the same model as the Overview (a file in sign-off is not done).
  const me = full ? {phases:full.phases.map(ph => {
    const xs = ph.steps.map(step => step.people.find(x => x.id === uid)).filter(Boolean);
    return {key:ph.key, done:xs.filter(x => v6Closed(x.state)).length, total:xs.length, steps:ph.steps.map(step => ({key:step.key, people:step.people.filter(x => x.id === uid)}))};
  })} : null;
  const stepOf = key => me?.phases.flatMap(ph => ph.steps).find(step => step.key === key)?.people[0] || null;
  const groups = [...new Map([...(p.drawing_groups?.[uid] || []), ...(area.groups || [])].map(g => [g.id, g])).values()];
  const shared = pp6Latest(frames.flatMap(a => a.files.filter(f => f.category === 'brief')));
  const dm = pp6FMenu.get();
  const filesOf = key => (key === 'brief' ? shared : pp6Latest(area.files.filter(f => f.category === key))).filter(f => pp6DmKeep(p, f));
  const locked = !p.production_ready?.[uid];
  const phase = (title, cards, phKey) => {
    const ph = me?.phases.find(x => x.key === phKey), fold = `pp6:f:${p.id}:bp:${phKey}`, shut = v6Folded(fold);
    const count = ph ? `<span class="pp6-bp-n">${ph.done}/${ph.total} 步完成</span>` : '';
    const h4 = `<h4>${v6Fold(fold, `<span title="${esc(`权重 ${phKey === 'preparation' ? full?.phases[0].share ?? 40 : full?.phases[1].share ?? 60}%`)}">${title}</span>`)}${count}</h4>`;
    if(shut) return `<section class="pp6-bp is-shut">${h4}</section>`;
    const list = cards.flatMap(([key, label]) => {
      const all = filesOf(key), own = groups.filter(g => (g.category || 'drawings') === key);
      // "Hide empty steps": a step with no file (in any of its drawing types) leaves the row.
      if(dm.empty && !all.length) return [];
      const direct = all.filter(f => !f.group_id || !own.some(g => g.id === f.group_id));
      // One card per step: a drawing step holds its drawing types inside it, so the row keeps one column per step.
      let types = own.map(g => pp6BoardType(p, key, g, all.filter(f => f.group_id === g.id))).join('');
      if(!direct.length) types = types.replace('class="pp6-bt"', 'class="pp6-bt is-first"');
      return [pp6BoardCard(p, stepOf(key), key, label, direct, {types})];
    }).join('');
    return `<section class="pp6-bp">${h4}${list ? `<div class="pp6-bg">${list}</div>` : `<p class="pp6-bc-none pp6-bp-none">${dm.mine || dm.done ? '没有符合筛选的文件' : '无文件'}</p>`}</section>`;
  };
  let production;
  if(locked && p.status !== 'closed'){
    const missing = prepCards.filter(([key]) => {const x = stepOf(key); return x && !pp6Closed(x.state);}).map(([, label]) => label);
    production = `<section class="pp6-bp"><h4><span title="${esc(`权重 ${full?.phases[1].share ?? 60}%`)}">设计生产</span></h4><p class="pp6-lock">${icon('alert')}<span>待设计准备</span>${missing.map(x => `<span class="v6-pill">${esc(x)}</span>`).join('')}</p></section>`;
  }else production = phase('设计生产', productionCards, 'production');
  const history = pp6Latest(area.files.filter(f => f.category === 'input' || (locked && productionCards.some(([k]) => k === f.category)))).filter(f => pp6DmKeep(p, f));
  const old = history.length ? `<details class="pp6-disc pp6-bh"><summary><span class="pp6-disc-t">已有项目资料</span><span class="pp6-disc-s">${history.length} 份</span>${icon('chevron')}</summary><div class="pp6-disc-b"><ul class="pp6-bfs">${history.map(f => pp6CardFile(p, f)).join('')}</ul></div></details>` : '';
  const m = member(uid);
  const shut = v6Folded('pp6:f:board');
  return `<section class="dc pp6-board${shut ? ' is-shut' : ''}" aria-label="我的项目文件"><header class="dc-head"><h3 title="把文件拖到对应步骤；草稿提交审签后才送给审签人。">${v6Fold('pp6:f:board', '我的项目文件')}</h3><span class="dc-sub">${esc(m?.name || '')}${m?.team ? ` · ${esc(m.team)}` : ''}</span>${menu && !shut ? `<span class="grow"></span>${menu}` : ''}</header>${shut ? '' : `<div class="dc-body">${phase('设计准备', prepCards, 'preparation')}${production}${old}</div>`}</section>`;
}
function pp6Files(p){
  const uid = state.user.id, frames = fileFrames(p.id), owners = [...new Set(frames.map(a => a.owner))].map(id => ({id, name:memberName(id)})).sort((a, b) => a.name.localeCompare(b.name, 'zh-CN'));
  const states = [['','全部状态'],['mine','待我处理'],['wait','审签中'],['returned','已退回'],['draft','草稿'],['done','已完成']];
  const total = pp6Latest(frames.flatMap(a => a.files)).length;
  // The whole table is for people who see other designers' files (managers, leads, sign-off people). The one Display
  // menu of the tab sits in the head of the viewer's own board when there is one (it is first), else in the table's bar.
  const board = pp6Board(p, pp6FMenu.menu());
  const others = frames.some(a => a.owner !== uid) || (p.phase_manager && !board);
  if(board && !others) return `<div class="pp6-files">${board}</div>`;
  const tools = `<div class="fp-tools xs-tools pp6-ftools"><label class="search pp6-fsearch">${icon('search')}<input type="search" data-pp6-fq value="${esc(pp6.f.q)}" placeholder="搜索文件名" aria-label="搜索文件名"></label>${owners.length > 1 ? `<select class="xs-f" data-pp6-f="who" aria-label="设计人">${option('','全部设计人',pp6.f.who)}${owners.map(m => option(m.id, m.name, pp6.f.who)).join('')}</select>` : ''}<select class="xs-f" data-pp6-f="st" aria-label="状态">${states.map(([key, label]) => option(key, label, pp6.f.st)).join('')}</select><span class="grow"></span><span class="pp6-fsum">${total} 份文件</span>${board ? '' : pp6FMenu.menu()}</div>`;
  // Without an upload board of their own (a lead, the owner), the page starts with the team's files in sign-off:
  // the ones waiting for the viewer first, then the longest waits. The table below holds every file.
  let waiting = '';
  if(!board && !p.review_only && p.status !== 'closed'){
    const list = pp6Latest(frames.flatMap(a => a.files)).filter(f => !f.legacy && f.handler_id != null && pp6Signing.includes(f.stage) && pp6DmKeep(p, f))
      .sort((a, b) => (b.handler_id === uid) - (a.handler_id === uid) || String(a.activity_at || '').localeCompare(String(b.activity_at || '')));
    if(list.length){
      const key = `fwait:${p.id}`, all = pp6.more.has(key), shown = all ? list : list.slice(0, 5);
      const more = list.length > 5 ? `<button type="button" class="text-button dc-more" data-action="view-pp6-fwmore" data-id="${key}" data-project="${p.id}">${all ? '收起' : `另外 ${list.length - 5} 项`}</button>` : '';
      const shut = v6Folded('pp6:f:wait');
      waiting = `<section class="dc pp6-fwait${shut ? ' is-shut' : ''}" aria-label="审签中的文件"><header class="dc-head"><h3>${v6Fold('pp6:f:wait', '审签中的文件')}</h3><span class="dc-sub">${list.length} 份</span></header>${shut ? '' : `<div class="dc-body"><ul class="dx-list">${shown.map(f => pp6Doc(p, f, {who:true})).join('')}</ul>${more}</div>`}</section>`;
    }
  }
  const head = board || waiting ? '<h3 class="pp6-fh">全部文件</h3>' : '';
  const note = p.status === 'closed' ? '<p class="pp6-fnote">项目已关闭，文件只能查看和下载。</p>' : '';
  return `<div class="pp6-files">${board}${waiting}<section class="pp6-all" aria-label="全部文件">${head}${tools}${note}${pp6FilesBody(p)}</section></div>`;
}

/* ---------- 7. Step window (planCardOpen and its parts) ----------
   One step of the project, for one designer or all of them, on its own <dialog>: beside the page as a side panel
   (dk-peek) or as a window, switched in the header and kept in the preference stepView, as in version 59. */
function pp6Ctx(){
  const s = pp6.step, p = s && project(s.pid);
  if(!p || p.review_only) return null;
  const m = pp6Model(p), step = m?.phases.flatMap(ph => ph.steps).find(x => x.key === s.key);
  if(!step || !step.total) return null;
  const phase = m.phases.find(ph => ph.key === step.phase);
  const people = step.people.filter(x => x.id || step.people.length === 1);
  const focus = s.owner != null ? step.people.find(x => x.id === s.owner) || null : people.length === 1 ? people[0] : null;
  if(s.owner != null && !focus) s.owner = null;
  const files = s.key === 'brief' ? pp6StepFiles(p, null, 'brief') : pp6StepFiles(p, focus ? focus.id : null, s.key);
  const unit = focus || step;
  return {s, p, m, step, phase, people, focus, files, unit, label:step.label, weight:step.weight};
}
/* The story of a step, read top to bottom: where it stands (one status sentence built from the data), what the viewer
   does now (one primary action, or who acts next), the files, the WBS flows as far as they differ, then the facts.
   Each clause of the sentence is its own text node, so the dictionary translates it whole. */
// A short date that never breaks at its hyphen (a non-breaking hyphen).
function pp6Nb(value){return pp6Day(value).replace(/-/g, '\u2011');}
function pp6Name(id){return id === state.user.id ? '你' : memberName(id);}
// One fact as a value (round six, message 8): a date chip, or a pill with an optional count. Tones follow the one
// meaning per colour: red overdue, amber waits on the viewer or due within seven days, green done.
function pp6Fact(t){
  if(t.date) return `<span class="v6-chip${t.tone ? ` is-${t.tone}` : ''}"${t.title ? ` title="${esc(t.title)}"` : ''}>${icon('calendar')}<span>${esc(t.text)}</span></span>`;
  return `<span class="v6-pill${t.tone ? ` is-${t.tone}` : ''}"${t.title ? ` title="${esc(t.title)}"` : ''}><span>${esc(t.text)}</span>${t.n ? `<b>${t.n}</b>` : ''}</span>`;
}
// When a designer (or every designer) finished the step and whether that met the plan, from V2's node dates.
function pp6Finish(c){
  const ids = c.focus ? [c.focus.id] : c.people.map(x => x.id);
  const list = pp6Nodes(c.p).filter(n => n.key === c.s.key && ids.includes(n.owner) && n.complete);
  const at = list.map(n => n.completedAt).filter(Boolean).sort().at(-1) || '';
  const dated = list.filter(n => n.due && n.completedAt);
  return {at, known:dated.length > 0, lateBy:Math.max(0, ...dated.map(n => pp6Gap(n.due, n.completedAt)))};
}
// Files that wait at a sign-off stage, grouped by the person holding them and the stage, oldest first.
function pp6Holds(files){
  const by = new Map();
  for(const f of files){
    if(f.legacy || f.handler_id == null || !pp6Signing.includes(f.stage)) continue;
    const key = `${f.handler_id}:${f.stage}`;
    if(!by.has(key)) by.set(key, {id:f.handler_id, stage:f.stage, n:0, since:''});
    const g = by.get(key), at = String(f.activity_at || '').slice(0, 10);
    g.n++;
    if(at && (!g.since || at < g.since)) g.since = at;
  }
  return [...by.values()].sort((a, b) => String(a.since).localeCompare(String(b.since)));
}
// The WBS flows of the focused designer with their own files and the file that holds each one up.
function pp6FlowInfo(c){
  const {p, s, focus} = c;
  if(!focus?.flows.length) return [];
  let track = null;
  try{track = wbsDesignerTracks(p).get(focus.id) || null;}catch(error){console.error(error);}
  return focus.flows.filter(fl => !c.flowOnly || fl.id === c.flowOnly).map(fl => {
    const f = track?.flows.find(x => x.flow_id === fl.id) || null;
    const linked = f ? pp6Latest(track.files.filter(x => x.category === s.key && (s.key === 'brief' || (f.files || []).includes(x.id)))) : [];
    const pending = linked.find(x => x.stage === 'returned') || linked.find(x => x.handler_id && pp6Signing.includes(x.stage)) || null;
    return {fl, f, linked, pending};
  });
}
// The preparation steps a designer still has open (production unlocks when all five are closed).
function pp6PrepLeft(c, owner){
  const prep = c.m.phases.find(ph => ph.key === 'preparation');
  return (prep?.steps || []).filter(step => {const x = step.people.find(one => one.id === owner); return x && !pp6Closed(x.state);});
}
function pp6Story(c){
  // The state of the step as values (the owner, 11 December: no generated prose): a red chip for the days overdue, a
  // short tag for whose move it is, a date chip for the due or finish date, a count where a count says it. Nothing
  // that the designers list, the files or the tag above already shows.
  const {p, s, focus, step, unit, files} = c, today = todayDate();
  const out = [];
  let quote = '', by = null;
  const pill = (tone, text, title='', n=0) => out.push({tone, text, title, n});
  const date = (tone, text, title='') => out.push({tone, text, title, date:true});
  const dueTone = due => {const left = pp6Gap(today, due); return left >= 0 && left <= 7 ? 'soon' : '';};
  if(p.status === 'closed') pill('', '已归档');
  if(!focus){
    const late = c.people.some(x => x.id && x.state === 'late');
    if(step.people.some(x => !x.id)) pill('', '有未分配的流程');
    if(step.done < step.total && step.due && p.status !== 'closed') late ? date('late', `逾期 ${Math.max(1, pp6Gap(step.due, today))} 天`, `截止 ${step.due}`) : date(dueTone(step.due), `截止 ${pp6Nb(step.due)}`);
    return {out, quote};
  }
  if(!focus.id){pill('', '未分配'); return {out, quote};}
  const kind = unit.state, live = files.filter(f => !f.legacy);
  if(kind === 'waived') return {out, quote};
  if(kind === 'done'){
    const fin = pp6Finish(c);
    if(fin.at) date('done', `完成 ${pp6Nb(fin.at)}`);
    else if(unit.due) date('', `计划 ${pp6Nb(unit.due)}`);
    if(fin.at && fin.known) pill('', fin.lateBy ? `晚 ${fin.lateBy} 天` : '按期');
    return {out, quote};
  }
  const flows = pp6FlowInfo(c), own = focus.id === state.user.id;
  if(kind === 'late') date('late', `逾期 ${Math.max(1, pp6Gap(unit.lateDue || unit.due, today))} 天`, `截止 ${unit.lateDue || unit.due}`);
  const back = live.filter(f => f.stage === 'returned');
  if(back.length){
    pill(own ? 'amber' : '', own ? '待你修改' : `待 ${memberName(focus.id)}`);
    if(back.length > 1) pill('', `已退回 ${back.length}`);
    // The return note is not quoted here: the returned file's row below shows it with who and when.
  }
  // The viewer's own sign-offs come first; a count only when one person holds more than one file.
  for(const g of pp6Holds(live).sort((x, y) => (y.id === state.user.id) - (x.id === state.user.id))){
    const mine = g.id === state.user.id;
    pill(mine ? 'amber' : '', mine ? `待你${pp6StageRoles[g.stage] || '审签'}` : `待 ${memberName(g.id)}`, g.since ? `自 ${g.since}` : '', g.n > 1 ? g.n : 0);
  }
  if(pp6Locked(p, focus.id, s.key) && p.status !== 'closed' && (kind === 'idle' || kind === 'late' || kind === 'progress') && !live.length){
    const left = pp6PrepLeft(c, focus.id);
    pill('', '待设计准备', left.map(x => x.label).join(v6Sep()));
    return {out, quote};
  }
  if(kind !== 'idle' && flows.length > 1){
    const none = flows.filter(x => !x.linked.length && !pp6Closed(x.fl.state)).length;
    if(none && !live.length) pill('', `无文件的流程 ${none}/${flows.length}`);
  }
  const drafts = live.filter(f => f.stage === 'draft' && !uploadOnly(f.category)).length;
  if(drafts) pill('', `草稿 ${drafts}`);
  if((kind === 'progress' || kind === 'idle') && p.status !== 'closed'){
    if(kind === 'idle' && unit.start && unit.start > today) date('', `${pp6Nb(unit.start)} 开始`);
    if(unit.due) date(dueTone(unit.due), `截止 ${pp6Nb(unit.due)}`);
    else pill('', '未排期');
  }
  return {out, quote, by};
}
// What the viewer does now: the one action that fits their role and the step's state, or who acts next.
function pp6StepActions(c){
  const {p, s, focus, step, files, unit} = c, uid = state.user.id;
  const button = (label, attrs, symbol, primary) => `<button type="button" class="button${primary ? ' primary' : ''}" ${attrs}>${symbol ? icon(symbol) : ''}<span>${label}</span></button>`;
  if(p.status === 'closed') return {buttons:'', line:'', top:''};
  const sign = files.filter(f => pp6Need(p, f) === 'sign'), redo = files.filter(f => pp6Need(p, f) === 'redo'), drafts = files.filter(f => pp6Need(p, f) === 'submit');
  const mineShare = s.key === 'brief' ? true : step.people.some(x => x.id === uid);
  const up = pp6Upload(p, uid, s.key), canUp = up.can && mineShare && (!focus || focus.id === uid || s.key === 'brief');
  const upButton = primary => canUp ? `<span class="pp6-loc" ${fileLocation(p.id, up.owner, s.key, null)}><label class="button${primary ? ' primary' : ''} dk-up file-picker">${icon('upload')}<span>上传文件</span><input type="file" multiple data-card-upload accept="${esc(state.file_extensions.join(','))}" aria-label="上传文件"></label></span>` : '';
  if(sign.length === 1){
    const f = sign[0];
    if(pp6Linked(f)) return {buttons:`<button type="button" class="button primary" data-file-open="${f.id}" data-pid="${f.project_id}" data-version="${f.version}">${icon('file')}<span>审签</span></button>`, line:'', top:'', act:`${f.id}:${f.version}`};
    return {buttons:`<button type="submit" class="button primary" form="${pp6DecideId(f)}" name="operation" value="approve">${icon('check')}<span>${pp6DecideLabel(f)}</span></button><button type="submit" class="button" form="${pp6DecideId(f)}" name="operation" value="return">退回修改</button>`,
      line:'', top:`${f.id}:${f.version}`, act:`${f.id}:${f.version}`};
  }
  if(sign.length > 1) return {buttons:'', line:'', top:''};
  if(redo.length === 1){
    const f = redo[0];
    return {buttons:`<span class="pp6-loc" ${fileLocation(p.id, f.owner_id, f.category, f.group_id)}><label class="button primary file-picker">${icon('upload')}<span>上传新版本</span><input type="file" data-card-upload data-revise="${f.id}" data-version="${f.version}" accept="${esc(state.file_extensions.join(','))}" aria-label="${esc(f.filename)} 上传新版本"></label></span>`, line:'', top:'', act:`${f.id}:${f.version}`};
  }
  if(redo.length > 1) return {buttons:upButton(false), line:'', top:''};
  if(drafts.length === 1){
    const f = drafts[0];
    return {buttons:button('提交审签',`data-action="view-pp6-submit" data-id="${f.id}:${f.version}" data-project="${p.id}"`,'send',true) + upButton(false), line:'', top:'', act:`${f.id}:${f.version}`};
  }
  if(drafts.length > 1){
    const groups = [...new Set(drafts.map(f => f.group_id || ''))];
    const batch = groups.length === 1 ? `<button type="button" class="button primary" data-batch-submit data-pid="${p.id}" data-owner="${uid}" data-category="${s.key}" data-group="${groups[0]}" data-count="${drafts.length}">${icon('send')}<span>批量提交 · ${drafts.length}</span></button>` : '';
    return {buttons:batch + upButton(false), line:'', top:''};
  }
  // Nobody holds the step yet: the people who allocate WBS get that action here.
  if(focus && !focus.id) return {buttons:canAssignWbs(p) && canRootTask() ? button('WBS 分配',`data-action="view-pp6-wbs" data-project="${p.id}"`,'layers',true) : '', line:canAssignWbs(p) && canRootTask() ? '' : `<span class="pp6-next-k">分配</span><span>项目负责人</span>`, top:''};
  if(unit.state === 'waived') return {buttons:'', line:'', top:''};
  if(pp6Closed(unit.state)) return {buttons:upButton(false), line:'', top:''};
  const pending = files.some(f => f.stage === 'returned' || (pp6Signing.includes(f.stage) && f.handler_id));
  if(up.locked && mineShare) return {buttons:'', line:'', top:''};
  if(canUp) return {buttons:upButton(!pending), line:uploadOnly(s.key) ? '<span class="pp6-next-k">审签</span><span>不需要</span>' : '', top:''};
  if(pending || !focus) return {buttons:'', line:'', top:''};
  if(pp6Locked(p, focus.id, s.key)) return {buttons:'', line:'', top:''};
  return {buttons:'', line:`<span class="pp6-next-k">下一步</span>${pp6Who(focus.id)}`, top:''};
}
// The fields on the right (dkSideRows): project, phase, designers, planned dates, share of progress.
function pp6SideRows(c){
  const {p, s, focus, step, phase, unit, weight} = c;
  const rows = [['阶段', `<span>${esc(phase.title)}</span>`]];
  // The focused designer is named in the window head; the facts name the designers only for the whole step.
  if(!focus) rows.push(['各设计人', `<span class="pp6-faces" title="${esc(c.people.map(x => x.id ? memberName(x.id) : '待分配').join(pp6Sep()))}">${v6Faces(c.people.map(x => x.id), 4)}</span>`]);
  const countdown = () => {
    if(pp6Closed(unit.state) || !unit.due || p.status === 'closed') return '';
    const left = pp6Gap(todayDate(), unit.due);
    return left < 0 ? '' : left === 0 ? '<span class="fp-dev soon">今天到期</span>' : left <= 7 ? `<span class="fp-dev${left <= 3 ? ' soon' : ''}">剩 ${left} 天</span>` : '';
  };
  const text = value => value ? `<span>${pp6Day(value)}</span>` : '<span class="fp-none">未排期</span>';
  const editable = focus && focus.id && !focus.flows.length && isOwner() && p.can_edit_schedule && p.status !== 'closed';
  if(editable){
    const cell = (field, label) => `<span class="dk-dwrap dk-dside flow-date" data-date-field="${field}"><span class="dk-dshow" aria-hidden="true"></span><span data-date-value></span></span>`;
    rows.push(['计划开始', cell('start_at')], ['计划完成', `<span class="dk-due">${cell('due_at')}${countdown()}</span>`]);
  }else{
    rows.push(['计划开始', text(unit.start)], ['计划完成', `<span class="dk-due">${text(unit.due)}${countdown()}</span>`]);
  }
  // 11 December 2026: where the dates come from, the weight and the project fold under "More details".
  const extra = [];
  if(focus?.flows.length) extra.push(['日期来源', `<span class="pp6-note"><span>${focus.flows.length} 条 WBS 流程</span>${isOwner() && p.can_edit_schedule && p.status !== 'closed' ? ` <a class="text-button" href="#projects/matrix/${p.id}" data-pp6-matrix="${focus.flows[0].id}">调整排期</a>` : ''}</span>`]);
  else if(!editable && p.status !== 'closed' && focus) extra.push(['日期来源', '<span class="pp6-note">由超级管理员安排</span>']);
  if(focus?.id && pp6Closed(unit.state) && unit.state !== 'waived'){const fin = pp6Finish(c); if(fin.at) rows.push(['实际完成', `<span>${pp6Day(fin.at)}</span>`]);}
  // The step's weight as one plain statement; what is counted so far only while it is part done.
  const value = focus ? Math.min(weight, Number(focus.value) || 0) : 0;
  const part = focus && value > 0 && value < weight - .01 ? `已计入 ${Number(value.toFixed(1))}%` : '';
  extra.push(['比重', `<span class="pp6-share"><span>占项目进度 ${weight}%</span>${part ? `<small>${part}</small>` : ''}</span>`]);
  extra.push(['所属项目', `<span class="pp6-proj" title="${esc(p.name)}">${esc(p.name)}</span>`]);
  const list = set => `<dl class="fr">${set.map(([key, value]) => `<div><dt><span>${esc(key)}</span></dt><dd>${value}</dd></div>`).join('')}</dl>`;
  const fields = `${list(rows)}<details class="tq-more"><summary>${icon('chevron')}<span>更多信息</span></summary>${list(extra)}</details>`;
  return editable ? `<div class="pp6-dates" data-plan-project="${p.id}" data-designer="${focus.id}"><div data-step="${s.key}" data-step-label="${esc(c.label)}">${fields}</div><p class="flow-date-status" data-date-status role="status"></p></div>` : fields;
}
// Several designers: one row each; a click focuses the window on that designer, "全部" goes back.
function pp6PeopleSec(c){
  if(c.people.length < 2 || c.s.key === 'brief') return '';
  const {p, s, focus} = c;
  // The list stays whole whichever designer is chosen: the chosen row is marked and a second click on it goes back
  // to all designers. The name opens that person's profile (the owner, 11 December 2026: "click on designer should
  // be their profile not close").
  const link = id => { const m = id ? member(id) : null; return m ? `<span class="who is-link pp6-who-link" role="button" tabindex="0" data-action="view-pj6-person" data-id="${m.id}" title="查看 ${esc(m.name)} 的工作">${avatar(m)}<span>${esc(m.name)}</span></span>` : pp6Who(id); };
  const row = x => `<li><div role="button" tabindex="0" class="pp6-dr" ${pp6StepAttrs(p, s.key, focus?.id === x.id ? null : x.id)} aria-pressed="${focus?.id === x.id}">${v6Glyph(x.state)}${link(x.id)}<span class="grow"></span>${x.files ? `<span class="xs-m">${icon('file')}<b>${x.files}</b></span>` : ''}${pp6Closed(x.state) ? '' : x.due ? pp6Due(x.lateDue || x.due) : '<span class="fp-none">未排期</span>'}</div></li>`;
  const all = `<li><button type="button" class="pp6-dr is-all" ${pp6StepAttrs(p, s.key, null)} aria-pressed="${!focus}"><span class="pp6-dr-all">${v6Faces(c.people.map(x => x.id), 3)}</span><span>全部设计人</span><span class="grow"></span><span class="xs-m">${c.people.filter(x => pp6Closed(x.state)).length}/${c.people.length} 完成</span></button></li>`;
  const key = `drs:${p.id}:${s.key}`, open = pp6.more.has(key), list = open || c.people.length <= 5 || (focus && c.people.findIndex(x => x.id === focus.id) >= 5) ? c.people : c.people.slice(0, 5);
  const more = c.people.length > 5 && list.length < c.people.length || open && c.people.length > 5 ? `<button type="button" class="text-button dc-more" data-action="view-pp6-drs" data-id="${key}">${open ? '收起' : `显示全部 ${c.people.length} 位设计人`}</button>` : '';
  return `<section class="detail-section pp6-sec"><h3><span>各设计人</span><b class="th-n">${c.people.length}</b></h3><ul class="pp6-drs">${all}${list.map(row).join('')}</ul>${more}</section>`;
}
// WBS flows of the focused designer, only as far as they differ. All flows in one state: one line that unfolds.
// Otherwise the exceptions first (overdue, returned, in sign-off, in progress, not started) with why and how late,
// and the closed ones folded into a count. A date range shared by every flow is said once, in the head.
function pp6FlowWhy(c, x, today){
  const {fl, linked, pending} = x;
  const parts = [];
  if(fl.state === 'late') parts.push(`逾期 ${Math.max(1, pp6Gap(fl.due, today))} 天`);
  if(pending){
    const who = pending.stage === 'returned' ? pending.owner_id : pending.handler_id;
    if(who != null) parts.push(who === state.user.id ? (pending.stage === 'returned' ? '待你修改' : `待你${pp6StageRoles[pending.stage] || '审签'}`) : `待 ${memberName(who)}`);
  }
  else if(!pp6Closed(fl.state) && !linked.length) parts.push('无文件');
  else if(!pp6Closed(fl.state) && linked.some(f => f.stage === 'draft' && !uploadOnly(f.category))) parts.push('草稿未提交');
  if(fl.state === 'idle' && fl.start && fl.start > today) parts.push(`${pp6Nb(fl.start)} 开始`);
  if(fl.state === 'waived') parts.push('非必要流程');
  return parts;
}
function pp6FlowsSec(c){
  const {p, s, focus} = c;
  const info = pp6FlowInfo(c);
  if(!info.length) return '';
  const today = todayDate(), n = info.length;
  const ranges = new Set(info.map(x => `${x.fl.start}|${x.fl.due}`));
  const range = fl => fl.start && fl.due ? `${pp6Nb(fl.start)} 至 ${pp6Nb(fl.due)}` : fl.due ? `${pp6Nb(fl.due)} 截止` : fl.start ? `${pp6Nb(fl.start)} 开始` : '未排期';
  const shared = ranges.size === 1 ? range(info[0].fl) : '';
  const row = x => {
    const {fl, f} = x;
    const released = (f?.releases || []).filter(r => r.category === s.key).map(r => `<a class="text-button" href="/api/${fileBase(p.id)}/${r.id}/versions/${r.version}/controlled.pdf" download>${icon('download')}<span>${esc(r.filename)} · ${esc(r.edition)}</span></a>`).join('');
    const mine = f && wbsPhases.some(([phase]) => wbsPhaseAssignment(f, phase).owner_id === state.user.id);
    const why = pp6FlowWhy(c, x, today);
    const group = f && f.group.length > 1 ? `<small class="pp6-fl-sub" title="${esc(f.group.map(r => r.code).join(', '))}">共用此流程的 ${f.group.length} 个 WBS</small>` : '';
    const picked = s.flow === fl.id;
    const files = x.linked.length ? `<span class="pp6-fl-c" title="此流程关联的文件">${icon('file')}<b>${x.linked.length}</b></span>` : '';
    return `<li class="pp6-fl${picked ? ' is-picked' : ''}">${v6Glyph(fl.state)}<span class="pp6-fl-n"><span class="pp6-fl-t"><strong class="mono" title="${esc(v6Code(fl.code, true))}">${esc(v6Code(fl.code))}</strong><small title="${esc([fl.name, fl.trade].filter(Boolean).join(' · '))}">${esc([fl.name, fl.trade].filter(Boolean).join(' · '))}</small>${picked ? '<span class="tag blue pp6-fl-here">从这里打开</span>' : ''}</span>${why.length || (!shared && !pp6Closed(fl.state)) ? `<span class="pp6-fl-why${fl.state === 'late' ? ' is-late' : ''}">${why.map(t => `<span>${esc(t)}</span>`).join('')}${!shared ? `<span>${esc(range(fl))}</span>` : ''}</span>` : !shared ? `<span class="pp6-fl-why"><span>${esc(range(fl))}</span></span>` : ''}${group}${released ? `<span class="pp6-fl-rel">${released}</span>` : ''}</span>${files}${mine && p.status !== 'closed' && f ? `<button type="button" class="button compact icon pp6-fl-link" data-wbs="own-files" data-value="${esc(p.id + ':' + f.group.map(r => r.id).join(','))}" aria-label="给此流程关联文件" title="给此流程关联文件">${icon('file')}</button>` : ''}</li>`;
  };
  const kinds = [...new Set(info.map(x => pp6Kind(x.fl.state)))];
  const head = `<span class="pp6-flows-h">${n} 条 WBS 流程</span>`;
  // All in one state: one line, folded.
  if(kinds.length === 1){
    const word = {done:'全部已完成',late:'全部逾期',review:'全部在审签',returned:'全部已退回',progress:'全部进行中',idle:'全部未开始'}[kinds[0]] || v6StateName(kinds[0]);
    const open = pp6.flowsOpen || s.flow != null;
    return `<details class="detail-section dk-hist pp6-flows"${open ? ' open' : ''}><summary>${head}<span class="pp6-flows-sum"><span>${word}</span>${shared ? `<span>${esc(shared)}</span>` : ''}</span>${icon('chevron')}</summary><ul class="pp6-fls">${info.map(row).join('')}</ul></details>`;
  }
  const order = ['late','returned','review','progress','idle'];
  const open = info.filter(x => !pp6Closed(x.fl.state)).sort((a, b) => order.indexOf(a.fl.state) - order.indexOf(b.fl.state) || String(a.fl.due).localeCompare(String(b.fl.due)));
  const closed = info.filter(x => pp6Closed(x.fl.state));
  const counts = order.map(k => [k, open.filter(x => x.fl.state === k).length]).filter(([, m]) => m).map(([k, m]) => `<span class="${k === 'late' ? 'is-bad' : ''}">${m} 条${v6StateName(k)}</span>`).join('');
  const done = closed.length ? `<details class="pp6-fl-done"${pp6.flowsOpen || closed.some(x => x.fl.id === s.flow) ? ' open' : ''}><summary><span>${closed.length} 条已完成</span>${icon('chevron')}</summary><ul class="pp6-fls">${closed.map(row).join('')}</ul></details>` : '';
  return `<section class="detail-section pp6-flows is-split"><h3>${head}<span class="pp6-flows-sum">${counts}${shared ? `<span>${esc(shared)}</span>` : ''}</span></h3><ul class="pp6-fls">${open.map(row).join('')}</ul>${done}</section>`;
}
// The files of the step (dkFilesSection): upload, drop, the file rows, drawing types and V2's tools.
const pp6FileGroups = [['mine','待你处理'],['back','已退回'],['wait','审签中'],['draft','未提交的草稿'],['done','已完成']];
function pp6Bucket(p, f){
  if(f.legacy) return 'done';
  if(pp6Need(p, f)) return 'mine';
  if(f.stage === 'returned') return 'back';
  if(pp6Signing.includes(f.stage)) return 'wait';
  return f.stage === 'draft' && !uploadOnly(f.category) ? 'draft' : 'done';
}
function pp6FilesSec(c, top, topAct=''){
  const {p, s, focus} = c, uid = state.user.id;
  // A step seen for all its designers is a summary (version 59's step panel: state, dates, the branches). It lists
  // only the files that wait for the viewer; every other file is one click away under its designer's row. The owner,
  // 11 December 2026: "bấm vào từng step ra cả cái pop sidebar cồng kềnh quá. Xem ver 59 làm thế nào."
  const lean = !focus && s.key !== 'brief' && c.people.length > 1;
  const files = lean ? c.files.filter(f => pp6Need(p, f)) : c.files;
  if(lean && !files.length) return '';
  const byOwner = s.key === 'brief' || focus ? [[s.key === 'brief' ? null : focus.id, files]] : c.people.map(x => [x.id, files.filter(f => f.owner_id === x.id)]).filter(([, list]) => list.length);
  const upOwner = s.key === 'brief' ? uid : focus ? focus.id : c.people.some(x => x.id === uid) ? uid : null;
  const up = upOwner == null ? {can:false} : pp6Upload(p, upOwner, s.key);
  const can = up.can && (s.key === 'brief' || upOwner === uid);
  const area = upOwner != null ? fileFrames(p.id).find(a => a.owner === upOwner) : null;
  const upKey = upOwner == null ? '' : pp6UpKey(p.id, up.owner, s.key, null);
  const groupsOf = owner => {
    const a = fileFrames(p.id).find(x => x.owner === owner);
    return [...new Map([...(p.drawing_groups?.[owner] || []), ...(a?.groups || [])].map(g => [g.id, g])).values()].filter(g => (g.category || 'drawings') === s.key);
  };
  const list = (owner, items) => {
    const groups = owner != null && drawingCategory(s.key) && s.key !== 'brief' ? groupsOf(owner) : [];
    const direct = items.filter(f => !f.group_id || !groups.some(g => g.id === f.group_id));
    const mine = owner === uid && area?.editable && p.status !== 'closed';
    const drafts = xs => xs.filter(f => f.stage === 'draft' && f.can_revise).length;
    const batch = (xs, group) => mine && drafts(xs) > 1 && !uploadOnly(s.key) ? `<button type="button" class="button compact" data-batch-submit data-pid="${p.id}" data-owner="${owner}" data-category="${s.key}" data-group="${group || ''}" data-count="${drafts(xs)}">${icon('send')}<span>批量提交 · ${drafts(xs)}</span></button>` : '';
    // Files grouped by what they wait for; the group heads show only when there is more than one group.
    const rows = xs => {
      if(!xs.length) return '';
      const doc = f => pp6Doc(p, f, {full:true, who:s.key === 'brief', topDecide:top, topAct});
      const by = pp6FileGroups.map(([k, label]) => [k, label, xs.filter(f => pp6Bucket(p, f) === k)]).filter(g => g[2].length);
      if(by.length < 2) return `<ul class="dx-list">${xs.map(doc).join('')}</ul>`;
      return by.map(([k, label, list]) => `<div class="pp6-fg"><h4 class="pp6-fg-h"><span>${label}</span><b class="th-n">${list.length}</b></h4><ul class="dx-list">${list.map(doc).join('')}</ul></div>`).join('');
    };
    // Drawing types: those holding something for the viewer first, then the ones with files, the empty ones last.
    const rank = g => {const own = items.filter(f => f.group_id === g.id); return own.some(f => pp6Need(p, f)) ? 0 : own.length ? 1 : 2;};
    const types = groups.slice().sort((a, b) => rank(a) - rank(b)).map(g => {
      const own = items.filter(f => f.group_id === g.id);
      const remove = mine ? `<button type="button" class="button compact icon" data-action="view-pp6-type-del" data-id="${g.id}" data-project="${p.id}" data-owner="${owner}" data-name="${esc(g.name)}" aria-label="删除图纸类型 ${esc(g.name)}" title="删除图纸类型">${icon('trash')}</button>` : '';
      const k = pp6UpKey(p.id, owner, s.key, g.id);
      return `<div class="dk-other pp6-type" ${fileLocation(p.id, owner, s.key, g.id)}${mine && can ? ' data-pp6-drop' : ''}><h4>${icon('folder')}<span title="${esc(g.name)}">${esc(g.name)}</span><b class="th-n">${own.length}</b><span class="grow"></span>${batch(own, g.id)}${mine && can ? pp6Picker(`向${g.name}上传文件`) : ''}${remove}</h4><div data-pp6-up="${k}">${pp6Busy(k)}</div>${rows(own)}</div>`;
    }).join('');
    const directBatch = batch(direct, null);
    return `${directBatch ? `<div class="pp6-fbox-tools"><span class="grow"></span>${directBatch}</div>` : ''}${rows(direct)}${types}`;
  };
  const many = byOwner.length > 1;
  const body = lean ? `<ul class="dx-list">${files.map(f => pp6Doc(p, f, {full:true, who:true, topDecide:top, topAct})).join('')}</ul>` : byOwner.map(([owner, items]) => many ? `<div class="pp6-own"><h4>${owner ? pp6Who(owner) : ''}<b class="th-n">${items.length}</b></h4>${list(owner, items)}</div>` : list(owner, items)).join('');
  const waiver = s.key === 'dfmea' && area?.editable && p.status !== 'closed' && (!focus || focus.id === uid) ? `<label class="xs-tog" title="勾选后此步骤按完成计入进度"><input type="checkbox" data-dfmea="${p.id}"${(p.dfmea_skipped || []).includes(uid) ? ' checked' : ''}><span>非必要流程</span></label>` : '';
  const addType = drawingCategory(s.key) && s.key !== 'brief' && area?.editable && upOwner === uid && p.status !== 'closed' ? `<button type="button" class="button compact" data-file-group>${icon('plus')}<span>新建图纸类型</span></button>` : '';
  const empty = !files.length && !(pp6.up.get(upKey) || []).length;
  const drop = empty ? (can ? `<label class="dk-drop"><input type="file" multiple data-card-upload accept="${esc(state.file_extensions.join(','))}"><span class="dk-drop-i">${icon('upload')}</span><span class="dk-drop-t"><b>拖入文件</b><small>${uploadOnly(s.key) ? '上传即完成，无需审签。' : '先存为草稿'}</small></span><span class="button dk-drop-b">${icon('upload')}<span>选择文件</span></span></label>` : `<p class="dx-none pp6-none"><span>无文件</span>${up.why && p.status !== 'closed' ? `<span>${esc(up.why)}</span>` : ''}</p>`) : '';
  const head = lean ? `<h3><span>待你处理</span><b class="th-n">${files.length}</b></h3>`
    : `<h3><span>文件</span>${files.length ? `<b class="th-n">${files.length}</b>` : ''}${waiver}${addType}${can && !empty ? pp6Picker('上传文件') : ''}</h3>`;
  const loc = upOwner != null ? `${fileLocation(p.id, up.owner || upOwner, s.key, null)}${can ? ' data-pp6-drop' : ''}` : '';
  return `<section class="detail-section dx-section dk-files${lean ? ' pp6-lean' : ''}" ${loc}>${head}${upKey ? `<div data-pp6-up="${upKey}">${pp6Busy(upKey)}</div>` : ''}${drop}${body}</section>`;
}
// Version records of the step's files, read when opened (dkHistory).
function pp6HistSec(c){
  if(!c.files.some(f => !f.legacy)) return '';
  return `<details class="detail-section dk-hist pp6-hist"${pp6.histOpen ? ' open' : ''}><summary><span>版本记录</span>${icon('chevron')}</summary><div data-pp6-hist></div></details>`;
}
async function pp6LoadHistory(){
  const c = pp6Ctx(), box = document.querySelector('#pp6-panel [data-pp6-hist]');
  if(!c || !box || !pp6.histOpen) return;
  const files = c.files.filter(f => !f.legacy);
  const key = `${c.p.id}/${c.s.owner}/${c.s.key}`, stamp = files.map(f => `${f.id}:${f.version}:${f.stage}:${(f.stage_notes || []).length}`).join('|');
  const cached = pp6.hist.get(key);
  if(cached){box.innerHTML = cached.html; if(cached.stamp === stamp) return;}
  else box.innerHTML = '<p class="dx-none" role="status">正在读取…</p>';
  try{
    const ids = [...new Set(files.map(f => f.id))];
    const results = await Promise.all(ids.map(id => api(`${fileBase(c.p.id)}/${id}`).then(result => [id, result.versions || []])));
    const events = results.flatMap(([id, versions]) => versions.map(v => ({id, v}))).sort((a, b) => String(b.v.uploaded_at).localeCompare(String(a.v.uploaded_at)));
    const html = `<ol class="fp-events">${events.map(({id, v}) => {
      const path = `/api/${fileBase(c.p.id)}/${id}/versions/${v.version}`;
      const changes = v.changes ? ` · ${v.changes.map(change => `${change.action === 'append' ? '新增' : '替换'}第 ${change.page} 页 ${esc(change.code)}`).join('，')}` : '';
      return `<li><span class="fp-ev-d">${time(v.uploaded_at)}</span><span class="fp-ev-w">${esc(v.uploader || '')}</span><span class="fp-ev-t"><a class="text-button" href="${path}" download title="下载 ${esc(v.filename)}">${esc(v.filename)}</a> · <span title="${esc(v.edition)}">v${Number(v.version) || 1}</span> · ${pp6Stage({...v, category:v.category ?? files.find(f => f.id === id)?.category})}${changes}</span></li>`;
    }).join('')}</ol>`;
    pp6.hist.set(key, {stamp, html});
    const live = document.querySelector('#pp6-panel [data-pp6-hist]');
    if(live && pp6.step && `${pp6.step.pid}/${pp6.step.owner}/${pp6.step.key}` === key) live.innerHTML = html;
  }catch(error){if(box.isConnected) box.textContent = error.message;}
}
function pp6StepHtml(c){
  const act = pp6StepActions(c), story = pp6Story(c), {unit} = c;
  const lateDays = unit.state === 'late' ? Math.max(1, pp6Gap(unit.lateDue || unit.due, todayDate())) : 0;
  const menu = [`<button type="button" class="menu-item" role="menuitem" data-action="view-pp6-tofiles" data-id="${c.s.key}" data-project="${c.p.id}">${icon('folder')}<span>在项目文件中查看</span></button>`,
    `<button type="button" class="menu-item" role="menuitem" data-action="view-pp6-toplan" data-project="${c.p.id}">${icon('gantt')}<span>打开计划</span></button>`].join('');
  const more = `<details class="menu fp-menu"><summary class="button icon compact" aria-label="更多操作" title="更多操作">${icon('more')}</summary><div class="menu-list" role="menu">${menu}</div></details>`;
  // The state tag, then the facts as chips and tags (no sentence), the return note, the action, who acts next.
  const quoteBy = story.by ? `<cite>${member(story.by.member_id) ? avatar(member(story.by.member_id)) : ''}<span>${esc(memberName(story.by.member_id))}</span>${story.by.at ? `<time datetime="${esc(story.by.at)}">${esc(pp6Day(story.by.at))}</time>` : ''}</cite>` : '';
  const quote = story.quote ? `<blockquote class="pp6-quote" title="退回意见">${quoteBy}<span>${esc(story.quote)}</span></blockquote>` : '';
  const actions = act.buttons ? `<div class="dk-top-a pp6-acts">${act.buttons}</div>` : '';
  const next = act.line ? `<p class="pp6-next">${act.line}</p>` : '';
  // Version 59's status block: the state as a tinted tag with the menu on its row, then the sentence, the action, who is next.
  const tone = {late:'red', review:'amber', returned:'amber', progress:'blue', done:'green', waived:'gray', idle:'gray'}[unit.state] || 'gray';
  const facts = story.out.map(pp6Fact).join('');
  // One tag says the state: when the step waits for the viewer, "待你…" already says it is in sign-off.
  const own = (unit.state === 'review' || unit.state === 'returned') && story.out.some(t => t.tone === 'amber' && !t.date)
    || unit.state === 'late' && story.out.some(t => t.date && /late|red|danger/.test(t.tone || ''));
  const top = `<div class="dk-top pp6-top is-${unit.state}"><div class="pp6-top-h"><span class="pp6-facts">${own ? '' : `<span class="tag ${tone} pp6-top-tag">${esc(v6StateName(unit.state))}</span>`}${facts}</span><span class="grow"></span>${more}</div>${quote}${actions}${next}</div>`;
  // Each file row draws its own sign-off route (stage and person), so the step adds no second route.
  const main = `${top}${pp6PeopleSec(c)}${pp6FilesSec(c, act.top, act.act || '')}${pp6FlowsSec(c)}${pp6TasksSec()}${pp6HistSec(c)}`;
  return `<div class="dl"><div class="dl-main">${main}</div><aside class="dl-side" aria-label="详情">${pp6SideRows(c)}</aside></div>`;
}
// The step's linked tasks (v60-taskflow.js keeps the links): drawn here, so the task module adds no list of its own.
function pp6TasksSec(){
  const s = pp6.step;
  if(!s || typeof tfStepTasksHtml !== 'function') return '<div hidden data-step-tasks></div>';
  let html = '';
  try{html = tfStepTasksHtml(s.pid, s.owner ?? null, s.key, s.flow || null);}catch(error){console.error(error);}
  return html ? html.replace('data-tf-steptasks', 'data-step-tasks') : '<div hidden data-step-tasks></div>';
}
// A linked task in the node detail opens the task window in place.
document.addEventListener('click', event => {
  const b = event.target.closest?.('[data-pp6-task]');
  if(!b || typeof window.tk6OpenTask !== 'function') return;
  event.preventDefault(); event.stopPropagation();
  window.tk6OpenTask(b.dataset.pp6Task);
}, true);
function pp6PeekWide(){return window.innerWidth >= 760;}
function pp6PeekOn(){return uiPref('stepView') !== 'full' && pp6PeekWide();}
function pp6PanelEl(){
  let el = document.getElementById('pp6-panel');
  if(el) return el;
  el = document.createElement('dialog');
  el.id = 'pp6-panel';
  el.setAttribute('aria-labelledby', 'pp6-title');
  document.body.append(el);
  // Date fields save through V2's savePlanDate, with V2's guard against half-typed years.
  const dateInput = target => target.matches?.('.flow-date input') ? target : null;
  el.addEventListener('keydown', event => {
    const input = dateInput(event.target); if(!input) return;
    if(/^\d$/.test(event.key)) input.dataset.typing = '1';
    if(event.key === 'Enter' && input.dataset.typing){delete input.dataset.typing; savePlanDate(input);}
  });
  el.addEventListener('change', event => {const input = dateInput(event.target); if(input && !input.dataset.typing) savePlanDate(input);});
  el.addEventListener('input', event => {const input = dateInput(event.target); if(input) pp6DateShow(input);});
  el.addEventListener('focusout', event => {
    const input = dateInput(event.target); if(!input) return;
    if(input.dataset.typing){delete input.dataset.typing; savePlanDate(input);}
    requestAnimationFrame(() => pp6SyncDates(el));
  });
  el.addEventListener('toggle', event => {
    if(event.target.matches?.('.pp6-hist')){pp6.histOpen = event.target.open; pp6LoadHistory();}
    if(event.target.matches?.('.pp6-flows,.pp6-fl-done')) pp6.flowsOpen = event.target.open;
  }, true);
  el.addEventListener('cancel', event => {event.preventDefault(); pp6CloseStep();});
  return el;
}
// V2 fills the date fields; the short date shown over them is version 59's (11-19, not the browser's long form).
function pp6DateShow(input){
  const show = input.closest('.dk-dwrap')?.querySelector('.dk-dshow');
  if(!show) return;
  show.textContent = input.value ? pp6Day(input.value) : '未排期';
  show.classList.toggle('is-none', !input.value);
}
function pp6SyncDates(el){
  syncPlanDates(el);
  for(const input of el.querySelectorAll('.flow-date input')){input.classList.add('xs-date','dk-date'); pp6DateShow(input);}
}
function pp6MarkStep(){
  for(const node of document.querySelectorAll('.pp6 [data-pp6-on]')) node.removeAttribute('data-pp6-on');
  const s = pp6.step; if(!s) return;
  for(const node of document.querySelectorAll(`.pp6 .pp6-flow [data-pp6-step="${s.key}"][data-pp6-owner="${s.owner ?? ''}"]`)) node.setAttribute('data-pp6-on', '');
}
function pp6Paint(focusTitle=false){
  const el = pp6PanelEl(), c = pp6Ctx();
  if(!c){if(pp6.step) pp6CloseStep(false, 'leave'); return;}
  const side = pp6PeekOn(), body0 = el.querySelector('.dialog-body');
  const top = focusTitle ? 0 : body0 ? body0.scrollTop : pp6.top;
  const notes = new Map([...el.querySelectorAll('[data-pp6-note]')].map(area => [area.dataset.pp6Note, area.value]));
  const active = document.activeElement && el.contains(document.activeElement) ? document.activeElement.getAttribute('data-pp6-note') : null;
  const owner = c.focus ? (c.focus.id ? memberName(c.focus.id) : '待分配') : `${c.people.length} 位设计人`;
  el.className = `dk-dialog fp-dialog tk-dialog pp6-step${side ? ' dk-peek' : ' wide'}`;
  el.innerHTML = `<header class="dialog-head">${side ? '' : `<button type="button" class="text-button pp6-wback" data-action="view-pp6-step-close">${icon('chevron')}<span>${esc(pp6Under())}</span></button>`}<span class="dk-key"><span class="jc-key"><span>${esc(c.p.code)}</span></span><span class="pp6-of">${esc(owner)}</span></span><h2 id="pp6-title" tabindex="-1">${esc(c.label)}</h2>${pp6PeekWide() ? `<button type="button" class="button icon dk-peek-tog" data-action="view-pp6-step-view" aria-label="${side ? '换成大窗口' : '靠到右边'}" title="${side ? '换成大窗口' : '靠到右边'}">${icon(side ? 'expand' : 'sidebar')}</button>` : ''}<button type="button" class="button icon" data-action="view-pp6-step-close" aria-label="关闭" title="关闭">${icon('close')}</button></header><div class="dialog-body">${pp6StepHtml(c)}</div>`;
  for(const area of el.querySelectorAll('[data-pp6-note]')) if(notes.has(area.dataset.pp6Note)) area.value = notes.get(area.dataset.pp6Note);
  pp6PanelSize(el, side);
  if(!el.open){
    if(side) el.show(); else el.showModal();
  }else if(side === el.matches(':modal')){el.close(); if(side) el.show(); else el.showModal();}
  pp6SyncDates(el);
  const body = el.querySelector('.dialog-body');
  body.scrollTop = top;
  body.onscroll = () => {pp6.top = body.scrollTop;};
  pp6MarkStep();
  pp6LoadHistory();
  if(focusTitle) el.querySelector('#pp6-title').focus({preventScroll:true});
  else if(active) el.querySelector(`[data-pp6-note="${active}"]`)?.focus({preventScroll:true});
}
/* The side panel opens under the top bar, as in version 59, and its left edge drags to resize; the width follows
   the account (preference pp6PanelW). Arrow keys on the edge resize it too. */
function pp6PanelMax(){return Math.max(400, Math.min(880, window.innerWidth - 320));}
function pp6PanelSize(el, side){
  const bar = document.querySelector('.lk-top');
  el.style.setProperty('--pp6-top', `${bar ? Math.max(0, Math.round(bar.getBoundingClientRect().bottom)) : 0}px`);
  if(!side){el.style.width = ''; return;}
  const saved = Number(uiPref('pp6PanelW')) || 0;
  el.style.width = saved ? `${Math.min(pp6PanelMax(), Math.max(400, saved))}px` : '';
  el.insertAdjacentHTML('beforeend', '<div class="pp6-grip" role="separator" aria-orientation="vertical" tabindex="0" aria-label="拖动调整宽度" title="拖动调整宽度"></div>');
}
function pp6PanelSet(el, width, save){
  const w = Math.round(Math.min(pp6PanelMax(), Math.max(400, width)));
  el.style.width = `${w}px`;
  if(save) uiPrefSet('pp6PanelW', w);
}
document.addEventListener('pointerdown', event => {
  const grip = event.target.closest?.('#pp6-panel .pp6-grip');
  if(!grip || event.button !== 0) return;
  event.preventDefault();
  const el = grip.closest('#pp6-panel');
  grip.setPointerCapture(event.pointerId);
  el.classList.add('is-sizing');
  const move = e => pp6PanelSet(el, window.innerWidth - e.clientX, false);
  const up = e => {grip.removeEventListener('pointermove', move); grip.removeEventListener('pointerup', up); grip.removeEventListener('pointercancel', up); el.classList.remove('is-sizing'); pp6PanelSet(el, window.innerWidth - e.clientX, true);};
  grip.addEventListener('pointermove', move); grip.addEventListener('pointerup', up); grip.addEventListener('pointercancel', up);
});
document.addEventListener('keydown', event => {
  const grip = event.target.closest?.('#pp6-panel .pp6-grip');
  if(!grip || !['ArrowLeft','ArrowRight'].includes(event.key)) return;
  event.preventDefault();
  const el = grip.closest('#pp6-panel');
  pp6PanelSet(el, el.getBoundingClientRect().width + (event.key === 'ArrowLeft' ? 24 : -24), true);
});
function pp6CloseStep(refocus=true, how='user'){
  const s = pp6.step, el = document.getElementById('pp6-panel');
  // The shell (v60.js) gives every open <dialog>, this one included, a history entry of its own: Back closes it.
  pp6.step = null; pp6.top = 0;
  if(el?.open){
    const done = () => {el.classList.remove('is-closing'); if(!pp6.step && el.open){el.close(); el.innerHTML = '';}};
    if(el.classList.contains('dk-peek') && !matchMedia('(prefers-reduced-motion: reduce)').matches){el.classList.add('is-closing'); clearTimeout(pp6.closing); pp6.closing = setTimeout(done, 130);}
    else done();
  }
  pp6MarkStep();
  if(refocus && s) document.querySelector(`.pp6 [data-pp6-step="${s.key}"]`)?.focus({preventScroll:true});
}
// Opens one step of a project. designerId null or omitted: the step for all its designers. flowId puts that WBS flow first.
window.pp6OpenStep = function(projectId, designerId, stepKey, flowId){
  const same = pp6.step && pp6.step.pid === Number(projectId) && pp6.step.key === String(stepKey);
  const el = document.getElementById('pp6-panel');
  clearTimeout(pp6.closing); el?.classList.remove('is-closing');
  // The step window replaces the short detail under the matrix row: both never stay open together.
  if(pp6.node && pp6.node.pid === Number(projectId)){const pid = pp6.node.pid; pp6.node = null; pp6Redraw(pid, 'overview');}
  pp6.step = {pid:Number(projectId), owner:designerId == null || designerId === '' ? null : Number(designerId), key:String(stepKey), flow:flowId == null || flowId === '' ? null : Number(flowId)};
  if(!same) pp6.histOpen = false;
  if(el?.open && !same){el.classList.add('dk-peek-swap'); requestAnimationFrame(() => requestAnimationFrame(() => el.classList.remove('dk-peek-swap')));}
  pp6Paint(!same);
  return Boolean(pp6.step);
};

/* ---------- 8. The page ---------- */
function pp6Render(p, {section, workspace}){
  if(pp6.user !== state.user.id){
    Object.assign(pp6, {user:state.user.id, planView:null, f:{q:'', who:'', st:''}});
    pp6.xopen.clear(); pp6.node = null; pp6.filter = null; pp6.more.clear(); pp6.open.clear(); pp6.hist.clear();
    if(pp6.step) pp6CloseStep(false, 'leave');
  }
  const ownDesign = state.user.role === 'member' && !p.review_only && Object.hasOwn(p.assignee_progress_parts || {}, state.user.id);
  if(!['overview','plan','files'].includes(section)) section = p.review_only ? 'files' : 'overview';
  const rows = pp6Rows(p), m = p.review_only ? null : pp6Model(p), need = pp6NeedCount(p);
  // The plan views draw the whole project; V2's binding needs one row to start from even when nobody has a share yet.
  const people = rows.length ? rows : !p.review_only && m?.people.length ? [{projectId:p.id, owner:0, name:'', phases:[], nodes:[], pp6:true}] : [];
  const keys = window.pp6PlanViews.map(view => view.key);
  const hashView = navRoute().rest[3];
  if(section === 'plan' && keys.includes(hashView)) pp6.planView = hashView;
  if(!keys.includes(pp6.planView)){const saved = uiPref('pp6PlanView'); pp6.planView = keys.includes(saved) ? saved : ownDesign ? 'flow' : 'sheet';}
  const sections = [['overview','概览',() => pp6Overview(p)], ['plan','计划',() => pp6Plan(p, people)], ['files','项目文件',() => pp6Files(p)]];
  workspace.innerHTML = `<div class="desk-project-view pp pp6" data-sec="${section}" data-desk-project="${p.id}" data-workspace-project="${p.id}">${pp6Header(p, m, need)}
    <div class="pp-tabrow"><div class="pp-tabs" role="tablist" aria-label="项目内容">${sections.map(([key,label]) => `<button type="button" role="tab" data-section="${key}" aria-controls="workspace-section-${key}" aria-selected="${key === section}"><span>${label}</span>${key === 'files' ? `<b class="pp6-tab-n"${need ? '' : ' hidden'} title="待我处理的文件">${need} 待我处理</b>` : ''}</button>`).join('')}</div></div>
    ${sections.map(([key,,body]) => `<section class="pp6-section" id="workspace-section-${key}" role="tabpanel"${key === section ? '' : ' hidden'}>${body()}</section>`).join('')}</div>`;
  const view = workspace.querySelector('.pp6');
  pp6AfterOverview(view.querySelector('#workspace-section-overview'));
  if(people.length) deskBindProject(view, people, {tracks:null, initialView:pp6.planView});
  view.querySelector('.pp-tabs').onclick = event => {
    const tab = event.target.closest('button[data-section]'); if(!tab) return;
    pp6Tab(view, p, tab.dataset.section);
  };
  if(pp6.step) pp6Paint(); else pp6MarkStep();
}
function pp6Tab(view, p, section){
  for(const button of view.querySelectorAll('.pp-tabs button[data-section]')){
    button.setAttribute('aria-selected', String(button.dataset.section === section));
    document.getElementById(button.getAttribute('aria-controls')).hidden = button.dataset.section !== section;
  }
  view.dataset.sec = section;
  const hash = pp6Hash(p.id, section);
  // Through location.hash, so the shell numbers the entry; the hashchange listener below switches the tab in place.
  if(location.hash !== hash) location.hash = hash;
  if(section === 'plan') syncPlanDates(view);
}
// Redraws the Overview and the Project files in place (filters, folds, the person filter), keeping the search field.
function pp6Redraw(pid, what='all'){
  const view = document.querySelector(`.pp6[data-desk-project="${pid}"]`), p = view && project(Number(pid));
  if(!p) return;
  if(what !== 'files'){const box = view.querySelector('#workspace-section-overview'); if(box){box.innerHTML = pp6Overview(p); pp6AfterOverview(box);}}
  if(what !== 'overview'){
    const box = view.querySelector('#workspace-section-files'), body = box?.querySelector('[data-pp6-fbody]');
    if(body) body.outerHTML = pp6FilesBody(p);
    const sum = box?.querySelector('.pp6-fsum');
    if(sum) sum.textContent = `${pp6Latest(fileFrames(p.id).flatMap(a => a.files)).length} 份文件`;
  }
  pp6MarkStep();
}
// A project address the viewer cannot open (not a member, or gone): V2 draws a bare "项目不可见" line. In its place,
// one designed state: what happened, what to do about it, and the way back.
function pp6NoAccess(){
  const r = navRoute();
  if(r.page !== 'projects' || r.rest[0] !== 'detail' || project(Number(r.rest[1]))) return;
  const box = [...document.querySelectorAll('.empty')].find(e => !e.closest('dialog') && /项目不可见|This project is not available/.test(e.textContent));
  if(!box || box.classList.contains('pp6-noaccess')) return;
  box.outerHTML = `<div class="pp6-noaccess-wrap"><div class="empty pp6-noaccess" role="status"><span class="pp6-noaccess-i">${icon('lock') || icon('inbox')}</span><strong>你无法打开这个项目</strong><span>这个项目不存在，或你不是它的成员。需要查看时，请项目负责人把你加入项目。</span><a class="button" href="#projects">返回项目</a></div></div>`;
}
{
  // The dialog form of the project (showProject) stays V2's; the page form is ours.
  const before = renderProjectDetail;
  renderProjectDetail = function(p, options={}){return options.workspace ? pp6Render(p, options) : before(p, options);};
}
{
  // After a data refresh the open step is drawn again with the same step and scroll position.
  const before = render;
  render = function(){
    const result = before.apply(this, arguments);
    if(pp6.step && !document.querySelector(`.pp6[data-desk-project="${pp6.step.pid}"]`)) pp6Paint();
    pp6NoAccess();
    return result;
  };
}
{
  const before = v60Action;
  v60Action = function(button, action, id){
    if(!action.startsWith('pp6-')) return before(button, action, id);
    const pid = Number(button.dataset.project);
    if(action === 'pp6-step-close'){pp6CloseStep(); return true;}
    if(action === 'pp6-step-view'){uiPrefSet('stepView', pp6PeekOn() ? 'full' : null); pp6Paint(); document.querySelector('#pp6-panel .dk-peek-tog')?.focus(); return true;}
    if(action === 'pp6-x'){
      // The row or its chevron opens or closes that designer's WBS sub-rows; the choice is kept per account
      // (v6Fold), so Expand all and Collapse all in the Display menu and a single row agree.
      const key = `pp6:x:${pid}:${id}`, was = !v6Folded(key, true);
      const body = button.closest('.pp6-r')?.querySelector(':scope > .pp6-srs');
      const paint = () => {
        v6FoldAll([key], was, true);
        pp6Redraw(pid, 'overview');
        const now = document.querySelector(`.pp6[data-desk-project="${pid}"] .pp6-row[data-id="${id}"]`);
        now?.focus({preventScroll:true});
        const box = !was && now?.closest('.pp6-r')?.querySelector(':scope > .pp6-srs');
        if(box && !pp6Still()) box.animate([{height:'0px', opacity:0}, {height:`${box.offsetHeight}px`, opacity:1}], {duration:180, easing:'cubic-bezier(.2,0,0,1)'});
      };
      if(was && body && !pp6Still()){
        body.style.overflow = 'hidden';
        body.animate([{height:`${body.offsetHeight}px`, opacity:1}, {height:'0px', opacity:0}], {duration:140, easing:'cubic-bezier(.4,0,1,1)'}).onfinish = paint;
      }else paint();
      return true;
    }
    if(action === 'pp6-xall'){
      const p = project(pid), full = p && !p.review_only ? pp6Model(p) : null;
      if(!full) return true;
      const keys = pp6OvPeople(p, full).filter(x => x.id && pp6Segments(p, full, x.id).length).map(x => `pp6:x:${pid}:${x.id}`);
      v6FoldAll(keys, id === '1', true);
      pp6Redraw(pid, 'overview');
      document.querySelector(`.pp6-dm [data-action="view-pp6-xall"][data-id="${id}"]`)?.focus({preventScroll:true});
      return true;
    }
    if(action === 'pp6-filter'){
      pp6.filter = pp6.filter?.pid === pid && pp6.filter.kind === id ? null : {pid, kind:id};
      pp6Redraw(pid, 'overview');
      document.querySelector(`.pp6[data-desk-project="${pid}"] .pp6-lgb[data-id="${id}"]`)?.focus({preventScroll:true});
      return true;
    }
    if(action === 'pp6-node'){
      const owner = Number(button.dataset.owner), flow = button.dataset.flow ? Number(button.dataset.flow) : null;
      const same = pp6.node && pp6.node.pid === pid && pp6.node.owner === owner && pp6.node.key === id && (pp6.node.flow ?? null) === flow;
      const moved = Boolean(pp6.node && pp6.node.pid === pid && pp6.node.owner === owner && (pp6.node.flow ?? null) === flow);
      pp6.node = same ? null : {pid, owner, key:id, flow};
      if(pp6.node && !same) pp6NodeEntry(); else if(!pp6.node) pp6NodeLeave();
      pp6Redraw(pid, 'overview');
      const cell = document.querySelector(`.pp6[data-desk-project="${pid}"] .pp6-c[data-owner="${owner}"][data-id="${id}"][data-flow="${flow ?? ''}"]`);
      cell?.focus({preventScroll:true});
      const box = !same && !moved && cell?.closest('li')?.querySelector(':scope > .pp6-nd');
      if(box && !pp6Still()) box.animate([{height:'0px', opacity:0}, {height:`${box.offsetHeight}px`, opacity:1}], {duration:160, easing:'cubic-bezier(.2,0,0,1)'});
      return true;
    }
    if(action === 'pp6-segs'){if(pp6.more.has(id)) pp6.more.delete(id); else pp6.more.add(id); pp6Redraw(pid, 'overview'); return true;}
    if(action === 'pp6-an'){
      uiPrefSet('pp6AnTab', id);
      const card = document.querySelector(`.pp6[data-desk-project="${pid}"] .pp6-an`), p = project(pid);
      if(card && p){card.outerHTML = pp6Analytics(p, pp6Model(p)); document.querySelector(`.pp6[data-desk-project="${pid}"] [data-action="view-pp6-an"][data-id="${id}"]`)?.focus({preventScroll:true});}
      return true;
    }
    if(action === 'pp6-assign'){
      // V2's WBS assignment, opened on this flow when one is known.
      const p = project(pid), flowId = Number(button.dataset.flow) || null;
      let f = null;
      try{if(flowId && p?.wbs) for(const track of wbsDesignerTracks(p).values()){f = track.flows.find(x => x.flow_id === flowId) || f;}}catch(error){console.error(error);}
      if(f){wbsUI.matrix = pid; wbsUI.trade = f.trade; wbsUI.ids = new Set(f.group.map(r => r.id)); wbsUI.phases.clear(); wbsUI.onlyNew = false;}
      if(dialog.open) closeDialog(); pp6CloseStep(false, 'leave'); location.hash = boardLink('matrix', pid); return true;
    }
    if(action === 'pp6-tasknode'){
      // V2's assign form (with the task module's plan node field) opened on this project, step and designer.
      const owner = Number(button.dataset.owner) || 0;
      taskForm(null, String(pid));
      const form = dialog.querySelector('form[data-form="task"]');
      if(!form) return true;
      const pick = (sel, value) => {const el = form.querySelector(sel); if(el && [...el.options].some(o => o.value === String(value))){el.value = String(value); el.dispatchEvent(new Event('change', {bubbles:true}));}};
      pick('[data-tff="step"]', id);
      pick('[data-tff="who"]', owner);
      const person = form.querySelector(`input[name="assignee_ids"][value="${owner}"]`);
      if(person && !person.disabled && !person.checked){person.checked = true; person.dispatchEvent(new Event('change', {bubbles:true}));}
      form.querySelector('[data-tff-title]')?.focus();
      return true;
    }
    if(action === 'pp6-wbs'){if(dialog.open) closeDialog(); pp6CloseStep(false, 'leave'); location.hash = boardLink('matrix', pid); return true;}
    if(action === 'pp6-drs'){if(pp6.more.has(id)) pp6.more.delete(id); else pp6.more.add(id); pp6Paint(); return true;}
    if(action === 'pp6-more'){if(pp6.more.has(id)) pp6.more.delete(id); else pp6.more.add(id); pp6Redraw(pid, 'overview'); return true;}
    if(action === 'pp6-fwmore'){
      if(pp6.more.has(id)) pp6.more.delete(id); else pp6.more.add(id);
      const box = document.querySelector(`.pp6[data-desk-project="${pid}"] #workspace-section-files`), p = project(pid);
      const q = box?.querySelector('[data-pp6-fq]')?.value;
      if(box && p){box.innerHTML = pp6Files(p); if(q != null) pp6.f.q = q;}
      return true;
    }
    if(action === 'pp6-fold'){
      const now = button.closest('tr,.pp6-lf')?.querySelector('.xs-x')?.getAttribute('aria-expanded') === 'true';
      v6FoldAll([`pp6:f:${pid}:${id}`], now, !now);
      pp6Redraw(pid, 'files');
      document.querySelector(`.pp6 [data-action="view-pp6-fold"][data-id="${CSS.escape(id)}"].xs-x`)?.focus({preventScroll:true});
      return true;
    }
    if(action === 'pp6-tofiles' || action === 'pp6-toplan'){
      const view = document.querySelector(`.pp6[data-desk-project="${pid}"]`), p = project(pid);
      if(!view || !p){pp6CloseStep(false, 'leave'); location.hash = boardLink('detail', pid) + (action === 'pp6-tofiles' ? '/files' : '/plan'); return true;}
      if(action === 'pp6-tofiles'){v6FoldAll([`pp6:f:${pid}:${id}`], false, true); pp6Redraw(pid, 'files');}
      pp6CloseStep(false, 'leave');
      pp6Tab(view, p, action === 'pp6-tofiles' ? 'files' : 'plan');
      if(action === 'pp6-tofiles') view.querySelector(`[data-pp6-frow="${CSS.escape(id)}"]`)?.scrollIntoView({block:'center'});
      return true;
    }
    if(action === 'pp6-submit' || action === 'pp6-draft-del'){
      const [fileId, version] = id.split(':'), f = cardFile(pid, fileId, version), p = project(pid);
      if(action === 'pp6-submit'){
        // The route is filled in from the designer's earlier files (or the project lead), so sending is one step:
        // check the people, then Send. V2's name filter and its second "check before sending" box are not used here.
        const route = reviewRouteFields(p, drawingCategory(f.category) && /\.(dwg|pdf)$/i.test(f.filename), approvalCategory(f.category));
        // The same guess the node detail and step window show before sending, so the dialog never names someone else.
        const guess = pp6RouteGuess(p, f.owner_id, f.category);
        const pick = {reviewer_id:guess.reviewer_id || '', checker_id:guess.checker_id || ''};
        openDialog('提交审签', `<p class="pp6-sub-file">${icon('file')}<span><b>${esc(f.filename)}</b><small>${esc(fileCategoryName(f.category))} · v${Number(f.version) || 1}</small></span></p><form data-card-form="file" class="pp6-sub-form" ${fileLocation(pid, f.owner_id, f.category, f.group_id)} data-file="${f.id}" data-version="${f.version}">${route}<p class="pp6-sub-route" data-pp6-route aria-live="polite"></p><div class="detail-actions"><button type="button" class="button" data-action="close">取消</button><button type="button" class="button primary" data-pp6-send>${icon('send')}<span>发送</span></button></div></form>`);
        dialog.classList.add('pp6-sub');
        const form = dialog.querySelector('form.pp6-sub-form'), box = form.querySelector('[data-review-route]');
        for(const [name, value] of Object.entries(pick)){
          const select = form.elements[name];
          if(select && value && [...select.options].some(o => o.value === String(value))) select.value = String(value);
        }
        if(pick.checker_id && form.elements.standardize && [...form.elements.checker_id.options].some(o => o.value === String(pick.checker_id))) form.elements.standardize.checked = true;
        updateReviewRoute(box);
        pp6RouteLine(form, p, f);
      }else openDialog('删除草稿', `<form data-card-form="delete" data-pid="${pid}" data-file="${f.id}" data-version="${f.version}"><p>确定删除「${esc(f.filename)}」的 ${esc(f.edition)} 草稿吗？删除后无法恢复该版本。</p><div class="detail-actions"><button type="button" class="button" data-action="close">取消</button><button type="submit" class="button" name="operation" value="delete">确认删除</button></div></form>`);
      return true;
    }
    if(action === 'pp6-type-del'){
      openDialog('删除图纸类型', `<form data-card-form="group-delete" data-pid="${pid}" data-owner="${esc(button.dataset.owner)}" data-group="${esc(id)}" data-placement="workspace"><p>删除「${esc(button.dataset.name)}」后，该类型的排期也会移除。已有文件的类型不能删除。</p><div class="detail-actions"><button type="button" class="button" data-action="close">取消</button><button type="submit" class="button" name="operation" value="delete-group">删除类型</button></div></form>`);
      return true;
    }
    return true;
  };
}
// Before V2's own handlers: a step anywhere on the page opens the step window instead of an inline list.
document.addEventListener('click', event => {
  const target = event.target;
  if(!target.closest) return;
  const panel = target.closest('#pp6-panel'), page = target.closest('.pp6');
  if(!panel && !page) return;
  const pid = page ? Number(page.dataset.deskProject) : pp6.step?.pid;
  // A person's name inside a step row opens the profile; the row itself is not opened.
  if(target.closest('.pp6-who-link')){if(panel && pp6.step) pp6CloseStep(false, 'pop'); return;}
  const step = target.closest('[data-pp6-step]');
  if(step){
    event.stopPropagation();
    const owner = step.dataset.pp6Owner;
    window.pp6OpenStep(Number(step.dataset.pp6Pid), owner === '' ? null : Number(owner), step.dataset.pp6Step, step.dataset.pp6Flow || null);
    // A signer outside the plan (a reviewer of a project without designers' steps) has no step window: the file opens.
    if(!pp6.step && step.dataset.pp6File) openCardFile(step.dataset.pp6Pid, step.dataset.pp6File, step.dataset.pp6Ver).catch(error => showToast(error.message, true));
    return;
  }
  if(target.closest('[data-open-plan]') && page){pp6Tab(page, project(pid), 'plan'); return;}
  const node = page && target.closest('[data-flow-node],[data-wb-stage-step]');
  if(node && !node.closest('pl6-view.is-on,.sh6')){
    event.stopPropagation();
    if(node.disabled) return;
    const staged = node.dataset.wbStageStep;
    const owner = staged ? Number(node.closest('[data-wb-stage-owner]').dataset.wbStageOwner) : Number(node.dataset.flowOwner);
    window.pp6OpenStep(pid, owner, staged || node.dataset.flowNode, null);
    return;
  }
  const viewButton = page && target.closest('[data-plan-view]');
  if(viewButton){
    pp6.planView = viewButton.dataset.planView; uiPrefSet('pp6PlanView', pp6.planView);
    const hash = pp6Hash(pid, 'plan');
    if(location.hash !== hash) setTimeout(() => {if(location.hash !== hash) location.hash = hash;});
  }
  const matrix = target.closest('[data-pp6-matrix]');
  if(matrix && !event.ctrlKey && !event.metaKey && !event.shiftKey && !event.altKey){
    const p = project(pid), id = Number(matrix.dataset.pp6Matrix);
    let flow = null;
    if(p?.wbs) for(const track of wbsDesignerTracks(p).values()) flow = flow || track.flows.find(f => f.flow_id === id) || null;
    if(flow){wbsUI.matrix = p.id; wbsUI.trade = flow.trade; wbsUI.ids = new Set(flow.group.map(r => r.id)); wbsUI.phases.clear(); wbsUI.onlyNew = false;}
    pp6CloseStep(false, 'leave');
  }
}, true);
// The side panel closes on a click outside it, and the click still reaches the page (version 59's dk-peek).
document.addEventListener('pointerdown', event => {
  const el = document.getElementById('pp6-panel');
  if(!pp6.step || !el?.open || !el.classList.contains('dk-peek') || el.contains(event.target)) return;
  if(dialog.open || event.target.closest?.('dialog,.toast,.menu-list,[data-pp6-step],[data-flow-node],[data-wb-stage-step],pl6-view,.sh6,[data-plan-view]')) return;
  if(el.querySelector('form[aria-busy="true"]')) return;
  // A click on a link leaves the page: strip the step's history mark instead of going back, so the two cannot race.
  pp6CloseStep(false, event.target.closest?.('a[href]') ? 'leave' : 'user');
}, true);
document.addEventListener('click', event => {
  // Menus on this page and in the step window close after a choice or a click elsewhere.
  // The Display menus (v6-dm) stay open across a choice; v60.js closes them from outside.
  for(const menu of document.querySelectorAll('.pp6 details.menu[open]:not(.v6-dm),#pp6-panel details.menu[open]:not(.v6-dm)')){
    if(!menu.contains(event.target) || event.target.closest('.menu-item:not(.file-picker)')) menu.open = false;
  }
});
document.addEventListener('keydown', event => {
  if(['Enter',' '].includes(event.key) && event.target.matches?.('.pp6 .dk-pick,.pp6 .wk-row,.pp6 tr.row-link,.pp6 .pp6-row,#pp6-panel div.pp6-dr,.pp6-who-link')){event.preventDefault(); event.target.click(); return;}
  const node = event.target.closest?.('.pp6 .pp6-c');
  if(node && ['ArrowLeft','ArrowRight','Home','End'].includes(event.key)){
    const list = [...node.closest('.pp6-cells').querySelectorAll('button.pp6-c')], i = list.indexOf(node);
    const next = event.key === 'Home' ? list[0] : event.key === 'End' ? list.at(-1) : list[i + (event.key === 'ArrowRight' ? 1 : -1)];
    if(next){event.preventDefault(); next.focus();}
    return;
  }
  if(event.key === 'Escape' && pp6.node && !pp6.step && !dialog.open && !document.querySelector('.pp6 details.menu[open]')){
    const {pid, owner, key, flow} = pp6.node; pp6.node = null; pp6Redraw(pid, 'overview');
    pp6NodeLeave();
    document.querySelector(`.pp6[data-desk-project="${pid}"] .pp6-c[data-owner="${owner}"][data-id="${key}"][data-flow="${flow ?? ''}"]`)?.focus({preventScroll:true});
    return;
  }
  if(event.key !== 'Escape' || !pp6.step || dialog.open) return;
  const menu = document.querySelector('#pp6-panel details.menu[open]');
  if(menu){menu.open = false; return;}
  if(event.target.matches?.('input,textarea,select') && event.target.closest('#pp6-panel')){event.target.blur(); return;}
  pp6CloseStep();
});
// Project files toolbar: the search filters as you type, the two selects on change.
document.addEventListener('input', event => {
  const field = event.target.closest?.('.pp6 [data-pp6-fq]');
  if(!field) return;
  pp6.f.q = field.value;
  pp6Redraw(Number(field.closest('.pp6').dataset.deskProject), 'files');
});
document.addEventListener('change', event => {
  const pick = event.target.closest?.('.pp6 [data-pp6-f]');
  if(!pick) return;
  pp6.f[pick.dataset.pp6F] = pick.value;
  pp6Redraw(Number(pick.closest('.pp6').dataset.deskProject), 'files');
});
window.addEventListener('resize', () => {
  pp6PlaceNodes();
  const el = document.getElementById('pp6-panel');
  if(pp6.step && el?.open && el.classList.contains('dk-peek') !== pp6PeekOn()) pp6Paint();
});
document.addEventListener('i18n:change', () => {if(pp6.step) pp6Paint();});
// The progress trend: the exact counts of the day under the pointer.
document.addEventListener('pointermove', event => {
  const box = event.target.closest?.('.pp6 [data-pp6-trend]');
  for(const other of document.querySelectorAll('.pp6 [data-pp6-trend].is-hover')) if(other !== box) pp6TrendOut(other);
  if(!box) return;
  const p = project(Number(box.dataset.pp6Trend)); if(!p) return;
  const svg = box.querySelector('svg'), r = svg.getBoundingClientRect(), W = Number(box.dataset.w), L = Number(box.dataset.l), iw = Number(box.dataset.iw), span = Number(box.dataset.span);
  const px = (event.clientX - r.left) * W / r.width, at = Math.round((px - L) / iw * span);
  if(at < 0 || at > span){pp6TrendOut(box); return;}
  const day = pp6Shift(box.dataset.from, at), nodes = pp6Nodes(p);
  const planned = nodes.filter(n => n.due && n.due <= day).length, actual = day <= todayDate() ? nodes.filter(n => n.complete && n.completedAt && n.completedAt <= day).length : null;
  const line = box.querySelector('.pp6-tr-hover'), x = L + iw * at / span;
  line.setAttribute('x1', x); line.setAttribute('x2', x);
  const tip = box.querySelector('.pp6-tr-tip');
  tip.innerHTML = `<b>${esc(pp6Day(day))}</b><span><i class="pp6-ln is-plan"></i><span>计划完成数</span><b>${planned}</b></span>${actual == null ? '' : `<span><i class="pp6-ln is-act"></i><span>实际完成数</span><b>${actual}</b></span>`}`;
  tip.hidden = false;
  const left = x / W * box.clientWidth;
  tip.style.left = `${Math.min(Math.max(left + 12, 0), box.clientWidth - tip.offsetWidth - 4)}px`;
  if(left + 12 + tip.offsetWidth > box.clientWidth - 4) tip.style.left = `${Math.max(0, left - tip.offsetWidth - 12)}px`;
  box.classList.add('is-hover');
});
function pp6TrendOut(box){box.classList.remove('is-hover'); const tip = box.querySelector('.pp6-tr-tip'); if(tip) tip.hidden = true;}
document.addEventListener('pointerleave', event => {if(event.target.matches?.('.pp6 [data-pp6-trend]')) pp6TrendOut(event.target);}, true);
// The closed lines under the Overview (项目分析, 项目记录) remember whether they are open; analytics draw when opened.
document.addEventListener('toggle', event => {
  const box = event.target;
  if(!box.matches?.('.pp6 details[data-pp6-disc]')) return;
  if(Boolean(uiPref(box.dataset.pp6Disc)) !== box.open) uiPrefSet(box.dataset.pp6Disc, box.open || null);
  if(box.matches('.pp6-an') && box.open && !box.querySelector('.pp6-an-b').childElementCount){
    const view = box.closest('.pp6'), p = view && project(Number(view.dataset.deskProject));
    if(p) box.outerHTML = pp6Analytics(p, pp6Model(p));
  }
}, true);

/* Review round. A file uploaded from the node of one WBS flow goes through V2's upload and is then linked to that
   flow with V2's own call (as the plan table's row panel does), so it shows under the flow it was uploaded for. */
async function pp6FlowUpload(pid, owner, key, flowId, files){
  const p = project(pid), uid = state.user.id;
  if(!p || owner !== uid || !files.length) return;
  let f = null;
  try{f = wbsDesignerTracks(p).get(owner)?.flows.find(one => one.flow_id === flowId) || null;}catch(error){console.error(error);}
  const query = new URLSearchParams({owner:String(uid), category:key});
  const errors = [], saved = [];
  for(const file of files){
    try{
      if(!file.size || file.size > LIMITS.file) throw new Error(`文件须大于 0 字节且不超过 ${size(LIMITS.file)}`);
      const done = await uploadRaw(`${fileBase(pid)}/upload`, file, {query:query.toString()});
      saved.push(done.id);
    }catch(error){errors.push(`${file.name}：${error.message}`);}
  }
  try{
    if(f && saved.length){
      let revision = p.wbs?.revision;
      for(const file of saved){
        await api('wbs/update', {method:'POST', body:{project:pid, revision, action:'files', ids:f.group.map(r => r.id), trade:f.trade || f.group[0]?.trade, file}});
        revision = (await api('state')).projects.find(x => x.id === pid)?.wbs?.revision;
      }
    }
  }catch(error){errors.push(`已上传，但没有关联到这条流程：${error.message}`);}
  if(state?.user.id !== uid) return;
  await refreshFileBoard(uid);
  showToast([pp6SavedText(saved.length, files.length, key), ...errors].join('；'), errors.length > 0);
}
document.addEventListener('change', event => {
  const input = event.target.closest?.('input[data-pp6-flowup]');
  const box = input?.closest('.pp6-nd');
  if(!box) return;
  const files = [...input.files]; input.value = '';
  pp6FlowUpload(Number(box.dataset.pid), Number(box.dataset.owner), box.dataset.category, Number(input.dataset.pp6Flowup), files);
});
// A repaint after an upload or a sign-off keeps the page where the person was reading.
{
  const before = refreshFileBoard;
  refreshFileBoard = async function(uid){
    const y = window.scrollY;
    await before(uid);
    if(Math.abs(window.scrollY - y) > 1) window.scrollTo(0, y);
  };
}

/* Routes. Every tab and plan view has its own address (#projects/detail/N/overview, /plan/sheet|flow|gantt, /files),
   so a reload or a shared link returns to it, and Back walks through them in the order visited. The step window and
   the node detail add an entry of their own, so Back closes them before it leaves the page. */
function pp6Hash(pid, section){
  const view = section === 'plan' && pp6.planView ? `/${pp6.planView}` : '';
  return `${boardLink('detail', pid)}/${section}${view}`;
}
const pp6Places = {overview:'首页', tasks:'任务', members:'成员', projects:'项目管理', flows:'流程', general:'通用图检索', toolbox:'工具箱'};
// Where the page was opened from: the back link names it; a project's own pages and direct loads fall back to Projects.
pp6.from = null;
function pp6Place(hash){
  const raw = String(hash || '').replace(/^#/, '').split('/');
  const page = raw[0] || 'overview';
  if(page === 'projects' && raw[1] === 'detail') return null;
  if(page === 'projects' && raw[1] === 'matrix') return {label:'WBS 分配', hash:`#${raw.slice(0, 3).join('/')}`};
  return {label:pp6Places[page] || '项目管理', hash:`#${raw.join('/')}`};
}
// The project page always returns to its parent, Projects. When the person came from a Projects view, Back walks
// to that entry (keeping its view and scroll); otherwise the link opens Projects.
function pp6BackLink(){
  let steps = '', hash = '#projects';
  if(typeof v6Hist !== 'undefined'){
    for(let i = v6Hist.at - 1; i >= 0; i--){
      const h = v6Hist.list[i] || '';
      if(/^#projects\/detail\//.test(h)) continue;
      if(/^#projects(\/|$)/.test(h) && !/^#projects\/matrix/.test(h)){hash = h; steps = ` data-v6-steps="${i - v6Hist.at}"`;}
      break;
    }
  }
  return `<nav class="crumb v6-crumb" aria-label="返回"><a class="v6-back" href="${esc(hash)}"${steps} title="返回项目列表">${icon('back')}<span>项目</span></a></nav>`;
}
// The page under the full step window, named on its back control.
function pp6Under(){
  const {page, rest} = navRoute();
  if(page === 'projects' && rest[0] === 'detail') return '返回项目';
  return `返回${{overview:'首页',tasks:'任务',members:'成员',flows:'流程',toolbox:'工具箱'}[page] || '项目'}`;
}
function pp6DetailOf(hash){const m = /^#projects\/detail\/(\d+)(?:\/([a-z]+))?(?:\/([a-z]+))?/.exec(String(hash || '')); return m ? {pid:Number(m[1]), section:m[2] || '', view:m[3] || ''} : null;}
// Registered in the capture phase on window, so it runs before V2's own hashchange handler: a move between the tabs
// of the page already drawn switches the tab in place instead of drawing the whole page again.
window.addEventListener('hashchange', event => {
  // A step panel belongs to the page it was opened on: a move to another page closes it (it used to stay over Tasks
  // or Home when a profile had been opened from it).
  {const seg = h => String(h || '').replace(/^#/, '').split('/')[0]; if(pp6.step && seg(new URL(event.oldURL).hash) !== seg(location.hash)) pp6CloseStep(false, 'pop');}
  const from = pp6DetailOf(new URL(event.oldURL).hash), to = pp6DetailOf(location.hash);
  if(to && !(from && from.pid === to.pid)){const place = pp6Place(new URL(event.oldURL).hash); if(place) pp6.from = place; else if(!from) pp6.from = null;}
  if(!from || !to || from.pid !== to.pid || !state) return;
  const view = document.querySelector(`.pp6[data-desk-project="${to.pid}"]`), p = project(to.pid);
  if(!view || !p || dialog.open) return;
  event.stopImmediatePropagation();
  if(pp6.step) pp6CloseStep(false, 'pop');
  const section = ['overview','plan','files'].includes(to.section) ? to.section : p.review_only ? 'files' : 'overview';
  view.dataset.sec = section;
  for(const button of view.querySelectorAll('.pp-tabs button[data-section]')){
    button.setAttribute('aria-selected', String(button.dataset.section === section));
    document.getElementById(button.getAttribute('aria-controls')).hidden = button.dataset.section !== section;
  }
  if(section === 'plan'){
    if(to.view && to.view !== pp6.planView) view.querySelector(`[data-plan-view="${CSS.escape(to.view)}"]`)?.click();
    syncPlanDates(view);
  }
}, true);
// The node detail under a designer row is part of the page, not a <dialog>: it takes its own history entry the way the
// shell numbers them, so Back folds it before it leaves the page.
function pp6NodeEntry(){
  if(typeof v6Hist === 'undefined' || history.state?.pp6 === 'node') return;
  v6Hist.at += 1; v6Hist.list.length = v6Hist.at; v6Hist.list[v6Hist.at] = location.hash || '#overview';
  history.pushState({v6i:v6Hist.at, pp6:'node', v6s:Math.round(scrollY)}, '');
}
function pp6NodeLeave(){
  if(typeof v6Hist === 'undefined' || history.state?.pp6 !== 'node') return;
  v6Hist.ignore++; history.back();
}
window.addEventListener('popstate', event => {
  if(pp6.node && event.state?.pp6 !== 'node' && !pp6.step){const pid = pp6.node.pid; pp6.node = null; pp6Redraw(pid, 'overview');}
});
/* ---------- 9. File preview that cannot be drawn ----------
   V2 shows the server's message as it comes (on a Mac: the missing PDF library, in Chinese). A preview that cannot be
   drawn here gets a designed state instead: what happened in one line, why, and the two ways on: download the
   original, or try again when the cause may pass. */
{
  const before = loadCardPreview;
  loadCardPreview = async function(container, path, file){
    await before.apply(this, arguments);
    // One version format: the page captions name the version as v1, v2 (V2 writes its edition, V0.01).
    if(container?.isConnected) for(const cap of container.querySelectorAll('figcaption')) cap.textContent = pp6V(cap.textContent);
    if(!container?.isConnected || container.querySelector('figure, img')) return;
    const status = container.querySelector(':scope > p[role="status"]');
    if(!status) return;
    const message = status.textContent || '';
    let missing = /PyMuPDF|PDF 处理库|Windows 主机/.test(message);
    if(missing) try{localStorage.setItem('pp6.nopdf', '1');}catch{/* private mode: the platform check still applies */}
    let known = [/权限|无权/, /不存在|找不到/, /不支持/].findIndex(re => re.test(message));
    // A list or document (CSV, text, Office) has no drawing to show: say so, rather than blame a missing PDF component.
    const ext = String(file?.filename || '').split('.').pop().toLowerCase();
    if(missing && !['pdf','dwg','dxf','dwf','dwfx','png','jpg','jpeg','gif','bmp','tif','tiff','webp'].includes(ext)){missing = false; known = 2;}
    const title = missing ? '这台电脑无法预览这个文件' : known === 0 ? '你没有查看这个文件的权限' : known === 1 ? '找不到这个版本的文件' : known === 2 ? '这种文件不能在线预览' : '预览暂时无法生成';
    const why = missing ? '预览要用 PDF 组件，这台电脑上没有安装；在 Windows 主机上可以预览。' : known === 2 ? '下载后用本机的程序打开。' : known === -1 ? '可以重试，或先下载原文件查看。' : '';
    const src = `/api/${String(path).replace(/\/preview$/, '')}`;
    const retry = !missing && known === -1;
    container.classList.add('pp6-pv-host');
    container.innerHTML = `<div class="pp6-pv" role="status"><span class="pp6-pv-i">${icon('file')}</span><strong>${title}</strong>${why ? `<p>${why}</p>` : ''}<div class="pp6-pv-a">${known === 0 || known === 1 ? '' : `<a class="button" href="${esc(src)}" download>${icon('download')}<span>下载原文件</span></a>`}${retry ? '<button type="button" class="button" data-pp6-pv-retry>重新生成预览</button>' : ''}</div>${file?.filename ? `<small title="${esc(message)}">${esc(file.filename)} · v${Number(file.version) || 1}</small>` : ''}</div>`;
    container.querySelector('[data-pp6-pv-retry]')?.addEventListener('click', () => {container.classList.remove('pp6-pv-host'); loadCardPreview(container, path, file);});
  };
}

/* ---------- 10. Submit for approval and the file window (round five) ----------
   The submit dialog states the route it will send the file on, in one sentence that follows the fields, and sends
   with one click. The file window (V2's openCardFile) opens with one status sentence (who sent it, how long it has
   waited, what the viewer must do), the file's route as version 59's route line, one download, and the action bar
   held under the scrolling preview. */
{
  const before = openDialog;
  openDialog = function(){
    dialog.classList.remove('pp6-sub', 'pp6-fv');
    return before.apply(this, arguments);
  };
}
function pp6RouteLine(form, p, f){
  const line = form.querySelector('[data-pp6-route]');
  if(!line) return;
  const el = form.elements, pick = name => el[name] && !el[name].disabled && el[name].value ? memberName(Number(el[name].value)) : '';
  const steps = [];
  if(el.standardize?.checked) steps.push(pick('checker_id') ? `${pick('checker_id')} 标准化` : '标准化（待选人）');
  steps.push(pick('reviewer_id') ? `${pick('reviewer_id')} 审核` : '审核（待选人）');
  if(approvalCategory(f.category) || (drawingCategory(f.category) && /\.(dwg|pdf)$/i.test(f.filename))) steps.push(`${memberName(p.approver_id)} 批准`);
  line.innerHTML = `<span>审签路线</span>${steps.map(t => `<span class="pp6-sub-step">${esc(t)}</span>`).join('')}`;
}
document.addEventListener('change', event => {
  const form = event.target.closest?.('dialog.pp6-sub form.pp6-sub-form');
  if(!form) return;
  const f = cardFile(form.dataset.pid, form.dataset.file, form.dataset.version);
  pp6RouteLine(form, project(Number(form.dataset.pid)), f);
});
document.addEventListener('click', event => {
  const send = event.target.closest?.('dialog.pp6-sub [data-pp6-send]');
  if(!send) return;
  const form = send.form;
  if(!form.reportValidity() || form.getAttribute('aria-busy') === 'true') return;
  saveCardForm(form, 'submit', reviewRouteData(new FormData(form))).catch(error => showToast(error.message, true));
});
/* After a sign-off decision on a file, V2's toast ("Pass recorded") says who holds the file next: the next person and
   their role, or that the file is done; after a return, whose turn it is to revise. */
function pp6AfterDecide(f, op){
  if(op === 'return') return `已退回给${pp6Name(f.owner_id)}修改`;
  const role = pp6StageRoles[f.stage];
  if(role && f.handler_id != null) return f.handler_id === state.user.id ? `已通过，下一步由你${role}` : `已通过，转给 ${memberName(f.handler_id)} ${role}`;
  return pp6Finished(f) ? '已通过，文件已完成' : '已通过';
}
{
  const save = saveCardForm;
  saveCardForm = async function(form, op){
    const ds = form?.dataset || {};
    pp6.decided = (op === 'approve' || op === 'return') && ds.file ? {pid:ds.pid, file:ds.file, op} : null;
    try{return await save.apply(this, arguments);}finally{pp6.decided = null;}
  };
  const toast = showToast;
  showToast = function(message, ...rest){
    const d = pp6.decided;
    if(d && !rest[0] && (message === '已记录通过意见' || message === '已退回设计人员修改')){
      const f = pp6Latest(fileFrames(Number(d.pid)).flatMap(a => a.files)).find(x => String(x.id) === String(d.file));
      if(f) message = pp6AfterDecide(f, d.op);
    }
    return toast.call(this, message, ...rest);
  };
}
// The sign-off notes of a file as lines: person, role and decision, date, and the note when it says more than the decision.
function pp6FileThread(f){
  const notes = (f.stage_notes || []).slice().sort((a, b) => String(a.at || '').localeCompare(String(b.at || '')));
  if(!notes.length) return '';
  const bare = text => String(text || '').replace(/[。.！!\s]/g, '');
  const line = n => {
    const said = `${pp6StageRoles[n.stage] || ''}${n.decision === 'return' ? '退回' : '通过'}`;
    const quote = n.note && !['审核通过', '标准化通过', '批准通过', '审签通过', '通过', said].includes(bare(n.note)) ? `<q class="fd-note">${esc(n.note)}</q>` : '';
    return `<li class="${n.decision === 'return' ? 'is-back' : ''}"><span class="pp6-fn-w">${member(n.member_id) ? avatar(member(n.member_id)) : ''}<b>${esc(n.member_id === state.user.id ? '你' : memberName(n.member_id))}</b></span><span class="pp6-fn-d">${said}</span>${n.at ? `<time datetime="${esc(n.at)}">${esc(pp6Day(n.at))}</time>` : ''}${quote}</li>`;
  };
  return `<ul class="pp6-fn" aria-label="审签意见">${notes.map(line).join('')}</ul>`;
}
// The status of one file as short clauses (each its own text node, joined by the style sheet): who sent it and when,
// who holds it now, how long it has waited; or that it is returned, done or a draft.
// Names and dates never sit side by side in one clause: a name may hold spaces (Nguyen Van An), so the date is tied
// to its clause with 于 ("on"), and the viewer's own clauses are written for "you" (你) in full.
function pp6FileStory(p, f){
  // The file's state as values: whose move it is (amber when it is the viewer's), when it was sent, how long it waits.
  const uid = state.user.id, days = f.activity_at ? Math.max(0, pp6Gap(f.activity_at, todayDate())) : 0;
  const role = pp6StageRoles[f.stage], parts = [];
  if(f.legacy) return {parts:[{tone:'', text:'已闭环'}], tone:''};
  if(f.stage === 'returned'){
    const note = (f.stage_notes || []).filter(n => n.decision === 'return').sort((a, b) => String(a.at || '').localeCompare(String(b.at || ''))).at(-1);
    parts.push(f.owner_id === uid ? {tone:'amber', text:'待你修改'} : {tone:'', text:`待 ${memberName(f.owner_id)}`});
    if(note?.at) parts.push({tone:'', text:`退回 ${pp6Nb(note.at)}`, title:memberName(note.member_id), date:true});
    return {parts, tone:'wait'};
  }
  if(role && f.handler_id){
    parts.push(f.handler_id === uid ? {tone:'amber', text:`待你${role}`} : {tone:'', text:`待 ${memberName(f.handler_id)}`, title:role});
    if(f.activity_at) parts.push({tone:'', text:`提交 ${pp6Nb(f.activity_at)}`, title:memberName(f.owner_id), date:true});
    if(days) parts.push({tone:days >= 3 ? 'amber' : '', text:`等待 ${days} 天`});
    return {parts, tone:f.handler_id === uid ? 'mine' : 'wait'};
  }
  if(pp6Finished(f)) return {parts:[{tone:'green', text:'已完成'}], tone:'done'};
  if(f.stage === 'draft') return {parts:[{tone:'', text:f.owner_id === uid ? '草稿' : '未提交'}], tone:''};
  return {parts:[{tone:'', text:pp6Stage(f)}], tone:''};
}
{
  const before = openCardFile;
  openCardFile = function(pid, id, version){
    const result = before.apply(this, arguments);
    try{
      const f = cardFile(pid, id, version), p = project(Number(pid));
      const body = dialog.open && dialog.querySelector('.dialog-body');
      if(!p || !body || !body.querySelector(':scope > .file-history') || dialog.querySelector('#dialog-title')?.textContent !== f.filename) return result;
      dialog.classList.add('pp6-fv');
      const path = `/api/${fileBase(p.id)}/${f.id}/versions/${f.version}`;
      const story = pp6FileStory(p, f);
      // V2's two field lines and its download line give way to one head; the return note stays under it.
      for(const line of body.querySelectorAll(':scope > p.subline')) line.remove();
      [...body.querySelectorAll(':scope > p')].find(x => x.querySelector('a[download]'))?.remove();
      // Each fact its own text node, so the project name is translated whole.
      const meta = [fileCategoryName(f.category), memberName(f.owner_id), `v${Number(f.version) || 1}`, projectName(f.project_id)].map(x => `<span>${esc(x)}</span>`).join(' · ');
      const downloads = `<a class="button compact" href="${path}" download>${icon('download')}<span>下载</span></a>${f.stage === 'completed' && f.drawing_id ? `<a class="button compact" href="${path}/controlled.pdf" download>${icon('download')}<span>受控 PDF</span></a>` : ''}`;
      const route = !uploadOnly(f.category) && f.stage !== 'draft' ? pp6Route(p, f) : '';
      body.insertAdjacentHTML('afterbegin', `<div class="pp6-fv-head"><div class="pp6-fv-top"><p class="pp6-fv-st pp6-facts${story.tone ? ` is-${story.tone}` : ''}">${story.parts.map(pp6Fact).join('')}</p><span class="pp6-fv-dl">${downloads}</span></div><p class="pp6-fv-meta" title="${esc(f.edition || '')}">${meta}</p>${route}</div>`);
      // V2's note box ("Review passed." alone, no author) gives way to the sign-off notes, each with who, what and when;
      // a note that only repeats the decision is not quoted again.
      const note = body.querySelector(':scope > .description');
      const thread = pp6FileThread(f);
      if(thread){note?.remove(); body.querySelector('.pp6-fv-head').insertAdjacentHTML('beforeend', thread);}
      else if(note){note.classList.add('pp6-fv-note'); body.querySelector('.pp6-fv-head').append(note);}
      // Version history above the action bar, the bar held at the foot of the window.
      const hist = body.querySelector(':scope > .file-history'), form = body.querySelector(':scope > form[data-card-form="file"]');
      if(hist){
        hist.classList.add('pp6-disc', 'pp6-fv-hist');
        const sum = hist.querySelector('summary');
        if(sum && !sum.querySelector('svg')){sum.innerHTML = `<span class="pp6-disc-t">${esc(sum.textContent)}</span>${icon('chevron')}`;}
        hist.querySelector(':scope > div')?.classList.add('pp6-disc-b');
        if(form) form.before(hist);
      }
      // The drawing sign-off record is for the people on the file's route (and administrators), not for the designer.
      const onRoute = [f.checker_id, f.reviewer_id, f.approver_id || p.approver_id, f.drawing_id ? p.stamper_id : null, f.handler_id].filter(Boolean);
      if(!onRoute.includes(state.user.id) && !isAdmin()) for(const b of body.querySelectorAll('form [data-card-drawing]')) b.remove();
      if(form && form.querySelector('.detail-actions')?.children.length) form.classList.add('pp6-fv-bar');
      else if(form && !form.querySelector('textarea,select,input')) form.hidden = true;
    }catch(error){console.error(error);}
    return result;
  };
}

/* ---------- 11. One version format, the drawing window, signing where the PDF component is missing ----------
   V2 names versions by edition (V0.01); the product says v1, v2 everywhere. The drawing window opens with one status
   sentence (where the drawing stands, who acts, since when) instead of a second copy of its title, and its viewer frame
   (V2's review page, which has no dictionary of its own) is shown in the chosen language without repeating the title.
   Signing on a computer without the PDF component says so when the window opens, keeps the drawing visible, and
   offers the original for download instead of a box that can never be confirmed. */
function pp6V(text){return String(text).replace(/\bV0\.(\d+)\b/g, (m, n) => `v${Number(n)}`);}
new MutationObserver(() => {
  if(!dialog.classList.contains('pp6-fv')) return;
  for(const el of dialog.querySelectorAll('.file-history b, .file-history .mono')) if(/^V0\.\d+$/.test(el.textContent.trim())) el.textContent = pp6V(el.textContent.trim());
  // V2 writes a version line as one text run (" · 待批准 · "): each part is translated on its own.
  if(window.I18N?.lang?.() !== 'en') return;
  const walk = document.createTreeWalker(dialog.querySelector('.file-history') || document.createElement('i'), NodeFilter.SHOW_TEXT);
  for(let n = walk.nextNode(); n; n = walk.nextNode()){
    if(!/[\u3400-\u9fff]/.test(n.nodeValue) || !n.nodeValue.includes(' · ')) continue;
    const next = n.nodeValue.split(' · ').map(part => {const core = part.trim(); return core && /[\u3400-\u9fff]/.test(core) ? part.replace(core, I18N.t(core)) : part;}).join(' · ');
    if(next !== n.nodeValue) n.nodeValue = next;
  }
}).observe(dialog, {subtree:true, childList:true});
const pp6DrawRoles = {checking:'标准化', reviewing:'审核', approving:'批准', awaiting_stamp:'盖章'};
function pp6DrawStory(d){
  // As the file window: whose move it is, when it was sent, how long it waits; values, no sentence.
  const uid = state.user.id, role = pp6DrawRoles[d.status];
  const days = d.updated_at ? Math.max(0, pp6Gap(d.updated_at, todayDate())) : 0, parts = [];
  if(role && d.current_assignee_id != null){
    parts.push(d.current_assignee_id === uid ? {tone:'amber', text:`待你${role}`} : {tone:'', text:`待 ${memberName(d.current_assignee_id)}`, title:role});
    if(d.updated_at) parts.push({tone:'', text:`提交 ${pp6Nb(d.updated_at)}`, title:memberName(d.author_id), date:true});
    if(days) parts.push({tone:days >= 3 ? 'amber' : '', text:`等待 ${days} 天`});
    return {parts, tone:d.current_assignee_id === uid ? 'mine' : 'wait'};
  }
  if(d.status === 'returned') return {parts:[d.author_id === uid ? {tone:'amber', text:'待你修改'} : {tone:'', text:`待 ${memberName(d.author_id)}`}], tone:'wait'};
  if(d.status === 'stamped') return {parts:[{tone:'green', text:'已盖章'}], tone:'done'};
  if(d.status === 'draft') return {parts:[{tone:'', text:d.author_id === uid ? '草稿' : '未提交'}], tone:''};
  return {parts:[{tone:'', text:drawingStatus[d.status]?.[0] || d.status}], tone:''};
}
function pp6DrawingHead(payload){
  const d = payload?.drawing, head = dialog.open && dialog.querySelector('.dialog-body > .review-summary');
  if(!d || !head || head.dataset.pp6) return;
  head.dataset.pp6 = '1';
  dialog.classList.add('pp6-dw');
  const actions = head.querySelector('.detail-actions');
  const story = pp6DrawStory(d);
  head.replaceChildren();
  head.insertAdjacentHTML('afterbegin', `<div class="pp6-dw-h"><p class="pp6-fv-st pp6-dw-st pp6-facts${story.tone ? ` is-${story.tone}` : ''}">${story.parts.map(pp6Fact).join('')}</p><p class="pp6-fv-meta">${[d.code && !String(d.title || '').includes(d.code) ? `<span class="mono">${esc(d.code)}</span>` : '', `<span>${esc(typeof fileCategoryName === 'function' ? fileCategoryName('drawings') : '图纸')}</span>`, d.author_id ? `<span>${esc(memberName(d.author_id))}</span>` : '', d.version ? `<span>v${Number(d.version)}</span>` : '', d.project_id ? `<span>${esc(projectName(d.project_id))}</span>` : ''].filter(Boolean).join(' · ')}</p></div>`);
  // One layout with the file window: the facts and the route at the top, the decisions in a bar held at the foot of the
  // window; a tool that is not a decision (edit number or title) stays at the top right, where the file window keeps download.
  if(actions){
    const tools = [...actions.querySelectorAll('[data-action="edit-drawing"]')];
    if(tools.length){const top = document.createElement('span'); top.className = 'pp6-fv-dl'; for(const t of tools){t.classList.add('compact'); top.append(t);} head.append(top);}
    if(actions.children.length){
      const bar = document.createElement('div');
      bar.className = 'pp6-fv-bar pp6-dw-bar';
      bar.append(actions);
      head.parentElement.append(bar);
    }
  }
  // The drawing's route, the same line as in the file window: design, (standardization), review, approval, sealing.
  const steps = [['draft','设计',d.author_id]];
  if(d.checker_id) steps.push(['checking','标准化',d.checker_id]);
  steps.push(['reviewing','审核',d.reviewer_id], ['approving','批准',d.approver_id || project(d.project_id)?.approver_id], ['awaiting_stamp','盖章',d.stamper_id || project(d.project_id)?.stamper_id]);
  const at = d.status === 'stamped' ? steps.length : d.status === 'returned' || d.status === 'draft' ? 0 : steps.findIndex(s => s[0] === d.status);
  if(d.status !== 'draft') head.insertAdjacentHTML('afterend', `<ol class="ds-flow pp6-dw-flow" aria-label="审签环节">${steps.map(([, label, id], i) => `<li class="${i < at ? 'is-done' : i === at ? (d.status === 'returned' ? 'is-back' : 'is-now') : ''}"${i === at ? ' aria-current="step"' : ''}><i aria-hidden="true">${i < at ? icon('check') : ''}</i><b>${label}</b><small>${esc(id ? memberName(id) : '未设置')}</small></li>`).join('')}</ol>`);
  const frame = dialog.querySelector('iframe.markup-frame');
  if(frame){
    frame.addEventListener('load', () => pp6FrameDress(frame));
    if(frame.contentDocument?.readyState === 'complete' && frame.contentDocument.location.href !== 'about:blank') pp6FrameDress(frame);
  }
}
{
  const before = renderDrawing;
  renderDrawing = function(){
    const out = before.apply(this, arguments);
    try{pp6DrawingHead(arguments[0]);}catch(error){console.error(error);}
    return out;
  };
}
// V2's review page inside the drawing window: its title row repeats the window title, so it is hidden there, and its
// interface text follows the language of the page around it (same origin, so the dictionary is shared).
function pp6FrameDress(frame){
  const doc = frame.contentDocument;
  if(!doc?.body || doc.body.dataset.pp6) return;
  doc.body.dataset.pp6 = '1';
  const style = doc.createElement('style');
  style.textContent = 'header>.identity,#workflow-stage{display:none!important}';
  doc.head.append(style);
  // The drawing opens to look at it: the hand (pan) tool is chosen, not the pen, so a first drag moves the sheet
  // instead of drawing on it. The page builds its tool bar after loading, so this waits for the button.
  let tries = 0;
  const hand = () => {
    const b = doc.getElementById('r-hand');
    if(b && !b.hidden){if(b.getAttribute('aria-pressed') !== 'true') b.click(); return;}
    if(++tries < 30) setTimeout(hand, 100);
  };
  hand();
  if(window.I18N?.lang?.() !== 'en') return;
  doc.documentElement.lang = 'en';
  const CJK = /[㐀-鿿]/;
  const tr = value => {
    const text = String(value), core = text.trim();
    const v = pp6V(core);
    if(!CJK.test(v)) return v === core ? null : text.replace(core, v);
    const out = I18N.t(v);
    return out && out !== v ? text.replace(core, out) : v === core ? null : text.replace(core, v);
  };
  const walk = root => {
    const w = doc.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    for(let n = w.nextNode(); n; n = w.nextNode()){const r = tr(n.nodeValue); if(r != null) n.nodeValue = r;}
    if(root.querySelectorAll) for(const el of [root, ...root.querySelectorAll('[title],[aria-label]')]) for(const a of ['title', 'aria-label']){
      const v = el.getAttribute?.(a); if(!v) continue; const r = tr(v); if(r != null) el.setAttribute(a, r);
    }
  };
  walk(doc.body);
  new frame.contentWindow.MutationObserver(list => {
    for(const m of list){
      if(m.type === 'characterData'){const r = tr(m.target.nodeValue); if(r != null) m.target.nodeValue = r;}
      else if(m.type === 'attributes'){const v = m.target.getAttribute(m.attributeName); const r = v && tr(v); if(r != null) m.target.setAttribute(m.attributeName, r);}
      else for(const node of m.addedNodes){if(node.nodeType === 3){const r = tr(node.nodeValue); if(r != null) node.nodeValue = r;} else if(node.nodeType === 1) walk(node);}
    }
  }).observe(doc.body, {subtree:true, childList:true, characterData:true, attributes:true, attributeFilter:['title', 'aria-label']});
}
// The PDF component (PyMuPDF) is only in the Windows package: a server on a Mac (this computer serving itself) has
// none, and a failed PDF action anywhere is remembered on this computer.
function pp6NoPdf(){
  try{if(localStorage.getItem('pp6.nopdf') === '1') return true;}catch{/* no storage: fall back to the platform */}
  return ['local-host', 'lan-host'].includes(window.session?.workstation ?? (typeof session !== 'undefined' ? session?.workstation : '')) && /Mac/i.test(navigator.platform || navigator.userAgent || '');
}
{
  const before = openSigning;
  openSigning = function(item, pack, mode='approval'){
    const out = before.apply(this, arguments);
    if(mode !== 'design' && pp6NoPdf()) Promise.resolve(out).then(() => pp6SignBlocked(item, pack), () => {});
    return out;
  };
}
function pp6SignBlocked(item, pack){
  const body = dialog.open && dialog.querySelector('.dialog-body'), scroll = body?.querySelector('.sign-scroll');
  if(!scroll || body.querySelector('.v6-nopdf')) return;
  body.insertAdjacentHTML('afterbegin', `<div class="v6-nopdf" role="alert"><span class="v6-nopdf-i" aria-hidden="true">${icon('alert')}</span><div><strong>这台电脑不能签名</strong><p>签名要用 PDF 组件，只装在 Windows 主机上。图纸可以在这里查看，请在主机上签字。</p></div></div>`);
  dialog.classList.add('pp6-signoff');
  // The pages stay visible and scroll; the signature box cannot be drawn.
  for(const kind of ['pointerdown', 'mousedown', 'touchstart']) scroll.addEventListener(kind, event => {event.stopPropagation(); event.preventDefault();}, true);
  for(const b of body.querySelectorAll('.sign-controls [data-batch]')) b.disabled = true;
  body.querySelector(':scope > .subline, .v6-sign-hint')?.setAttribute('hidden', '');
  const submit = dialog.querySelector('form [type=submit]');
  if(submit){
    submit.disabled = true;
    if(!pack && item?.id && item?.version) submit.insertAdjacentHTML('beforebegin', `<a class="button" href="/api/drawings/${encodeURIComponent(item.id)}/versions/${encodeURIComponent(item.version)}/file" download>${icon('download')}<span>下载原图</span></a>`);
  }
}

/* Round six (message 10): one click never approves. Approve and Return on a project file (the step window's buttons,
   the decision row under a file, V2's file window) open the shared confirmation box (v60.js v6ApproveBox) first.
   The box shows the file large with its name and version, takes an optional comment or a required reason, and lists
   every file of the same window that waits for the viewer, each with a tick. On confirm each ticked file goes through
   V2's own saveCardForm, so the toast, the refresh and the next-holder message stay as they were. A project file is
   not signed (only drawings are, through V2's signing window), so the box shows no signature. */
function pp6BoxFile(form){
  const {pid, file, version} = form.dataset, f = cardFile(Number(pid), file, version);
  if(!f) return null;
  const base = `${fileBase(pid)}/${f.id}/versions/${f.version}`, pdf = /\.pdf$/i.test(f.filename), sheet = /\.(xlsx?|xlsm|csv|docx?|zip|rar|7z|dwg)$/i.test(f.filename);
  return {id:`${f.id}:${f.version}`, name:f.filename, version:f.version, url:`/api/${base}`,
    kind:pdf ? 'pdf' : /\.(png|jpe?g|gif|webp|bmp)$/i.test(f.filename) ? 'image' : 'other',
    meta:[`${memberName(f.owner_id)} 提交`, fileCategoryName(f.category)],
    // V2 draws its own page images for other files; a PDF on this Mac and a sheet or archive get the box's own state.
    render:pdf && typeof v6PdfMissingHere === 'function' && v6PdfMissingHere() || sheet || /\.(png|jpe?g|gif|webp|bmp)$/i.test(f.filename) ? undefined : el => loadCardPreview(el, `${base}/preview`, f),
    pp6Form:form};
}
document.addEventListener('submit', event => {
  const form = event.target, button = event.submitter, op = button?.value;
  if(!form.matches?.('form[data-card-form="file"]') || !['approve', 'return'].includes(op) || typeof v6ApproveBox !== 'function') return;
  if(form.dataset.pp6Sure === '1'){delete form.dataset.pp6Sure; return;}
  event.preventDefault(); event.stopImmediatePropagation();
  const here = form.closest('#pp6-panel, dialog, .pp6') || document;
  const forms = [form, ...[...here.querySelectorAll('form.pp6-decide[data-card-form="file"]')].filter(x => x !== form)];
  const files = forms.map(pp6BoxFile).filter(Boolean);
  if(!files.length) return;
  v6ApproveBox({mode:op, sign:false, files, onConfirm:async ({ids, note}) => {
    for(const f of files.filter(x => ids.map(String).includes(String(x.id)))){
      const field = f.pp6Form.elements.note;
      if(field) field.value = note || '';
      await saveCardForm(f.pp6Form, op);
    }
  }});
}, true);

/* 11 December 2026: the step dropdown points at the tile it belongs to. After each redraw the card's pointer is set
   to the centre of the chosen tile (designer row above the card, or the WBS flow that holds it). */
function pp6NdAim(){
  document.querySelectorAll('.pp6 .pp6-nd').forEach(nd => {
    const host = nd.closest('.pp6-sr') || nd.previousElementSibling;
    const on = host && host.querySelector('.pp6-c:is(.is-on,[aria-expanded="true"])');
    if(!on) return;
    const a = on.getBoundingClientRect(), b = nd.getBoundingClientRect();
    if(!b.width) return;
    const x = Math.round(Math.max(18, Math.min(b.width - 18, a.left + a.width / 2 - b.left)));
    if(nd.style.getPropertyValue('--nd-x') !== `${x}px`) nd.style.setProperty('--nd-x', `${x}px`);
  });
}
(() => {
  let queued = false;
  const aim = () => {if(queued) return; queued = true; requestAnimationFrame(() => {queued = false; pp6NdAim();});};
  new MutationObserver(aim).observe(document.documentElement, {childList:true, subtree:true});
  window.addEventListener('resize', aim);
})();
