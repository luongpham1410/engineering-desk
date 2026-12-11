/* Engineering Desk, version 60: shared plan model (v6Model) and small shared helpers. Written by the project page worker.
   Loaded after v60.js and before every page module. It reads V2's data only (designerRows, wbsDesignerTracks,
   fileFrames, step_schedules, wbs.plans) and changes nothing.

   v6Model(projectId)            memoised per `state` object; null when the project is not visible
   => {
     project, scope:'project'|'mine',           'mine' when the server sends the viewer only their own share
     wbs,                                        true when the project has WBS flows
     percent, done, total, late,                 percent of the scope; person-steps done of total; overdue WBS items
     projectPercent, minePercent, averaged,      V2's own figures (averaged: mean of rounded designer totals)
     dueAt, daysLeft, unassigned,                project due date, days to it (negative when past), person-steps of nobody
     phases:[{key:'preparation'|'production', title, share, start, due, percent, done, total, late,
       steps:[{key, label, short, phase, weight, state, start, due, done, total, late, lateDue, files,
         people:[{id, state, start, due, value, weight, files, late, lateDue, credited, handler,
           flows:[{id, code, name, trade, planId, state, start, due, value}]}]}]}],
     people:[{id, name, current:{key,label,state}|null, late, nextDue, percent, flows, wbsPercent, record}],
     current:{phase, step}, next:{phase, step}   the first open step and the one after it (phase and step are the
   }                                             objects above; both null when every step is done)
   state: 'idle' | 'progress' | 'review' | 'returned' | 'late' | 'done' | 'waived'
   A step over several designers (and a designer's step over several WBS flows): late if any is late, else returned,
   else review, else progress, else idle; done only when every one is done or waived. start is the earliest start,
   due the latest due, lateDue the earliest due that is already past.
   The person with id 0 stands for WBS flows that have no designer yet (name 待分配); v6Faces leaves it out.

   v6ModelPerson(projectId, personId)   the same shape with only that person's steps (their own nine or fewer)
   v6Glyph(state)                       version 59's status glyph (planGlyph) for the seven states
   v6Faces(memberIds, max=3)            version 59's overlapping faces with "+N"
   v6StateName(state)                   the Chinese state name
   v6Short(stepKey)                     the short step name (交底, DFMEA, 成本 ...) */
'use strict';

const v6StateNames = {idle:'未开始',progress:'进行中',review:'待审签',returned:'已退回',late:'已逾期',done:'已完成',waived:'已免做'};
// The short name of a narrow column head. 预请购 is V2's full name too; the joiner gives the short one its own English.
const v6ShortNames = {brief:'交底',dfmea:'DFMEA',cost:'成本',longlead:'长周期',interface:'提资',purchase:'预请购\u200d',drawings:'图纸',bom:'BOM',output:'输出'};
function v6StateName(state){return v6StateNames[state] || v6StateNames.idle;}
function v6Short(key){return v6ShortNames[key] || key;}
function v6Glyph(state){
  if(state === 'done') return '<i class="st-ico green" aria-hidden="true"></i>';
  if(state === 'waived') return `<i class="fp-skip" aria-hidden="true">${icon('minus')}</i>`;
  if(state === 'late') return '<i class="st-ico red" aria-hidden="true"></i>';
  if(state === 'progress') return '<i class="st-ico blue v6-run" aria-hidden="true"></i>';
  if(state === 'review') return '<i class="st-ico v6-wait" aria-hidden="true"></i>';
  if(state === 'returned') return '<i class="st-ico v6-back" aria-hidden="true"></i>';
  return '<i class="st-ico" aria-hidden="true"></i>';
}
function v6Faces(ids, max=3){
  const people = [...new Set((ids || []).filter(id => id != null && id !== 0))].map(id => member(id)).filter(Boolean);
  if(!people.length) return '';
  return `<span class="pc-faces">${people.slice(0, max).map(m => `<span class="pc-face" title="${esc(m.name)}">${avatar(m)}</span>`).join('')}${people.length > max ? `<span class="pc-more">+${people.length - max}</span>` : ''}</span>`;
}

// One of seven states for a step of one designer in V2's project record (a node of designerRows).
function v6NodeState(n){
  if(n.waived) return 'waived';
  if(n.overdue && !n.credited) return 'late';
  if(n.pending) return n.pending.stage === 'returned' ? 'returned' : 'review';
  if(n.returned) return 'returned';
  if(n.credited) return 'done';
  return n.value > 0 || n.count ? 'progress' : 'idle';
}
function v6Merge(states){
  if(!states.length) return 'idle';
  for(const kind of ['late','returned','review']) if(states.includes(kind)) return kind;
  if(states.every(s => s === 'done' || s === 'waived')) return states.includes('done') ? 'done' : 'waived';
  return states.some(s => s !== 'idle') ? 'progress' : 'idle';
}
function v6Min(values){const list = values.filter(Boolean).sort(); return list[0] || '';}
function v6Max(values){const list = values.filter(Boolean).sort(); return list.at(-1) || '';}
function v6Closed(state){return state === 'done' || state === 'waived';}

/* A project's delivery signals, one definition for every page (V2's wbsAlerts of the Projects page):
   open tasks and the open steps of every WBS flow, split into late (planned date passed), soon (due from
   today to today plus 7 days), missing (no date) and returned files; the project's delivery date counts as
   one more item while progress is under 100 %. A late project is still counted under soon when it also has
   an item due in the next seven days. For a manager the step counts come from the server's whole-project
   wbs_summary (one flow is the unit); the lists hold the items this person can see.
   Returns {late, soon, returned, missing, next, n:{late, soon, returned, missing}, share}. */
// One term for an empty date across the product: 未排期 (V2's signal said 缺少排期).
if(typeof wbsSignals === 'object' && wbsSignals.missing) wbsSignals.missing[0] = '未排期';
const v6SigMemo = {state:null, day:'', map:new Map()};
function v6Signals(p){
  const today = todayDate();
  if(v6SigMemo.state !== state || v6SigMemo.day !== today) Object.assign(v6SigMemo, {state, day:today, map:new Map()});
  const hit = v6SigMemo.map.get(p.id);
  if(hit && hit.p === p) return hit.value;
  const hits = wbsAlerts(p);
  const n = Object.fromEntries(Object.keys(wbsSignals).map(key => [key, hits[key].length]));
  const whole = p.wbs_summary?.project?.phases, seen = p.wbs_summary?.visible?.phases;
  const open = p.status !== 'closed' && !p.review_only;
  if(whole && open) for(const key of ['late', 'soon', 'missing']){
    const all = (Number(whole.preparation?.[key]) || 0) + (Number(whole.production?.[key]) || 0);
    const mine = p.wbs && seen ? (Number(seen.preparation?.[key]) || 0) + (Number(seen.production?.[key]) || 0) : 0;
    n[key] = Math.max(0, n[key] - mine) + all;
  }
  if(open && p.due_at && Number(p.progress) < 100){
    const day = String(p.due_at).slice(0, 10), end = deskGanttDateKey(deskGanttShift(today, 7));
    const kind = day < today ? 'late' : day <= end ? 'soon' : '';
    if(kind){hits[kind] = [...hits[kind], `项目交付 · ${day}`]; n[kind]++;}
  }
  // The overdue count is v6Late's (V2's nodes, one step of one WBS row), the figure every screen shows (integration).
  if(open && v6Flow().projects.has(p.id)) n.late = v6Late(p).n;
  // Without the whole-project figures the counts cover this person's own flows and tasks only.
  const value = {...hits, n, share:open && (p.wbs_summary ? !whole : !p.phase_manager && !isAdmin())};
  v6SigMemo.map.set(p.id, {p, value});
  return value;
}
function v6LateCount(p){return v6Signals(p).n.late;}

const v6Memo = {state:null, map:new Map()};
function v6Model(projectId){
  const p = projectId && typeof projectId === 'object' ? projectId : project(Number(projectId));
  if(!p || !state?.user) return null;
  if(v6Memo.state !== state){v6Memo.state = state; v6Memo.map = new Map();}
  const today = todayDate(), stamp = `${scheduleChangeSequence}|${today}|${p.wbs?.revision ?? ''}|${p.updated_at || ''}`;
  const hit = v6Memo.map.get(p.id);
  if(hit && hit.stamp === stamp && hit.model.project === p) return hit.model;
  const model = v6Build(p, today);
  v6Memo.map.set(p.id, {stamp, model});
  return model;
}
function v6Build(p, today){
  const closed = p.status === 'closed';
  const rows = designerRows(p);
  let tracks = new Map();
  if(p.wbs && !p.review_only){try{tracks = wbsDesignerTracks(p);}catch(error){console.error(error);}}
  const byOwner = new Map(rows.map(row => [row.owner, row]));
  const owners = [...new Set([...byOwner.keys(), ...tracks.keys()])].sort((a, b) => (a === 0) - (b === 0));
  const skipped = new Set(p.dfmea_skipped || []);
  const phaseDefs = [['preparation','设计准备',prepCards],['production','设计生产',productionCards]];
  const weights = new Map(assignmentProgressCategories.map(([key,,weight]) => [key, weight]));

  // V2 credits a production step's file type as soon as it is submitted. The figures stay V2's (round five, final
  // decision: one percentage, V2's own); only the state waits for approval: a step is "done" when its credit, scaled
  // by the share of submitted types whose latest files are all approved, is full.
  const approvedOnly = (key, value, files) => {
    if(!['purchase','drawings','bom','output'].includes(key) || !(value > 0)) return value;
    const types = new Map();
    for(const x of files || []){
      if(!x || x.legacy || x.stage === 'draft') continue;
      const g = x.group_id ?? 'all';
      types.set(g, (types.get(g) ?? true) && x.stage === 'completed');
    }
    if(!types.size) return value;
    return Number((value * [...types.values()].filter(Boolean).length / types.size).toFixed(2));
  };
  // One designer's share of one step, from the WBS flows when the designer has any, else from the project record.
  function personStep(owner, key){
    const weight = weights.get(key), track = tracks.get(owner), row = byOwner.get(owner);
    if(track){
      const list = track.flows.filter(f => f.keys.has(key));
      if(!list.length) return null;
      const seen = new Set(), waived = key === 'dfmea' && skipped.has(owner);
      let handler = null;
      const flows = list.map(f => {
        const plan = p.wbs.plans?.[f.plan_id]?.[key];
        const linked = track.files.filter(x => x.category === key && (key === 'brief' || f.files.includes(x.id)));
        const value = Math.min(weight, Number(f.parts[key]) || 0), credit = approvedOnly(key, value, linked);
        for(const x of linked) seen.add(x.id);
        const pending = linked.find(x => x.stage === 'returned') || linked.find(x => x.handler_id);
        if(pending?.handler_id && handler == null) handler = pending.handler_id;
        const kind = waived ? 'waived' : f.overdueKeys.has(key) ? 'late' : pending ? (pending.stage === 'returned' ? 'returned' : 'review')
          : credit >= weight ? 'done' : value > 0 || linked.length ? 'progress' : 'idle';
        return {id:f.flow_id, code:wbsCodes(f.group), name:f.group[0]?.product || '', trade:f.trade, planId:f.plan_id, state:kind,
          start:plan?.start_at || '', due:plan?.due_at || '', value};
      });
      const lateFlows = flows.filter(f => f.state === 'late');
      const value = Number((flows.reduce((sum, f) => sum + f.value, 0) / flows.length).toFixed(2));
      return {id:owner, state:v6Merge(flows.map(f => f.state)), start:v6Min(flows.map(f => f.start)), due:v6Max(flows.map(f => f.due)),
        value, weight, files:seen.size, late:lateFlows.length, lateDue:v6Min(lateFlows.map(f => f.due)), credited:value >= weight, handler, flows,
        node:row?.nodes.find(n => n.key === key) || null};
    }
    const n = row?.nodes.find(node => node.key === key);
    if(!n) return null;
    const dates = p.step_schedules?.[owner]?.[key], value = n.value ?? 0;
    // A credited step whose submitted files are not all approved yet is still in progress (state only; the value is V2's).
    let kind = v6NodeState(n);
    if(kind === 'done' && approvedOnly(key, value, n.files) < n.weight) kind = 'progress';
    return {id:owner, state:kind, start:dates?.start_at || '', due:dates?.due_at || '', value, weight, files:n.count,
      late:kind === 'late' ? 1 : 0, lateDue:kind === 'late' ? dates?.due_at || '' : '', credited:Boolean(n.credited), handler:n.pending?.handler_id ?? null, flows:[], node:n};
  }

  // Overdue counts use V2's unit, one step of one WBS row (deskWorkflowNodes, as Home and V2 count): "key/owner" => n.
  // Projects outside the active analysis keep the count of overdue flows.
  let lateBy = null;
  if(!closed && !p.review_only){
    const at = v6Flow().projects.get(p.id);
    if(at){lateBy = new Map(); for(const n of at.late) lateBy.set(`${n.key}/${Number(n.owner) || 0}`, (lateBy.get(`${n.key}/${Number(n.owner) || 0}`) || 0) + 1);}
  }
  const lateOf = (x, key) => x.state !== 'late' ? 0 : lateBy ? lateBy.get(`${key}/${x.id}`) || 0 : x.late;
  // V2's credited share of each step for the figure the viewer is sent (the team's average, or their own).
  const parts = p.progress_parts || null;

  // In a project planned by WBS, a person on the project record with no WBS flow and no work of their own (a team
  // lead, mostly) is not a designer of its steps: every figure leaves them out (round five, one source per figure).
  const extra = new Set();
  if(p.wbs?.rows?.length && tracks.size){
    for(const owner of owners){
      if(!owner || tracks.has(owner)) continue;
      const blank = phaseDefs.every(([, , cards]) => cards.every(([key]) => {
        if(key === 'brief') return true;
        const x = personStep(owner, key);
        return !x || (x.state === 'idle' && !x.start && !x.due && !x.files && !x.value);
      }));
      if(blank) extra.add(owner);
    }
  }
  const phases = phaseDefs.map(([key, title, cards]) => {
    const steps = cards.map(([stepKey, label]) => {
      const people = owners.filter(owner => !extra.has(owner)).map(owner => personStep(owner, stepKey)).filter(Boolean);
      // A step V2's node count does not hold as overdue (another owner on the WBS row, or already credited) is not
      // red here either, so every overdue figure is v6Late's (integration, round five).
      for(const x of people){x.late = lateOf(x, stepKey); if(x.state === 'late' && !x.late) x.state = x.value > 0 || x.files ? 'progress' : 'idle';}
      const late = people.filter(x => x.state === 'late');
      return {key:stepKey, label, short:v6Short(stepKey), phase:key, weight:weights.get(stepKey), state:v6Merge(people.map(x => x.state)),
        start:v6Min(people.map(x => x.start)), due:v6Max(people.map(x => x.due)), done:people.filter(x => v6Closed(x.state)).length, total:people.length,
        v2:parts && parts[stepKey] != null ? Number(parts[stepKey]) || 0 : undefined,
        late:late.reduce((sum, x) => sum + x.late, 0), lateDue:v6Min(late.map(x => x.lateDue)), files:stepKey === 'brief' ? Math.max(0, ...people.map(x => x.files)) : people.reduce((sum, x) => sum + x.files, 0), people};
    });
    return v6Phase(key, title, steps);
  });
  const all = phases.flatMap(ph => ph.steps);
  const people = owners.filter(owner => !extra.has(owner)).map(owner => {
    const mine = all.map(step => [step, step.people.find(x => x.id === owner)]).filter(([, x]) => x);
    const open = mine.filter(([, x]) => !v6Closed(x.state));
    const track = tracks.get(owner), row = byOwner.get(owner);
    const wbsPercent = track ? wbsAvg(track.flows) : null;
    const current = open[0] ? {key:open[0][0].key, label:open[0][0].label, state:open[0][1].state} : null;
    // A designer's percent is V2's own figure (assignee_progress, the "我的进度" V2 shows them); the weighted sum of
    // their steps only when V2 sends none (round five, final decision).
    const own = v6PairPercent(mine.map(([, x]) => x)), v2 = p.assignee_progress?.[owner];
    return {id:owner, name:owner ? memberName(owner) : '待分配', current, late:mine.reduce((sum, [, x]) => sum + (x.state === 'late' ? x.late : 0), 0),
      nextDue:closed ? '' : v6Min(open.map(([, x]) => x.lateDue || x.due)), percent:v2 != null ? Number(v2) || 0 : own ?? 0, flows:track ? track.flows.length : 0,
      wbsPercent, record:row?.total ?? null, summary:track?.summary || '', steps:mine.map(([step, x]) => ({key:step.key, state:x.state}))};
  });

  const design = deskDesignProgress(p), scope = p.phase_manager ? 'project' : 'mine';
  // The project's percent is V2's own figure ("项目整体": the server's progress, or for a designer the mean of the
  // designers' figures), and a designer's is V2's "我的进度" (round five, final decision: one figure, V2's).
  const projectPercent = Number(design.team) || 0;
  const self = people.find(x => x.id === state.user.id);
  const minePercent = design.mine ?? self?.percent ?? null;
  const dueAt = p.due_at ? String(p.due_at).slice(0, 10) : '';
  const model = {project:p, scope, wbs:Boolean(p.wbs), closed, projectPercent, minePercent, averaged:design.averaged,
    percent:scope === 'mine' && minePercent != null ? minePercent : projectPercent,
    dueAt, daysLeft:dueAt ? deskGanttDayGap(today, dueAt) : null, phases, people};
  return v6Totals(model);
}
function v6Phase(key, title, steps){
  const pairs = steps.flatMap(step => step.people);
  const weight = pairs.reduce((sum, x) => sum + x.weight, 0), value = pairs.reduce((sum, x) => sum + Math.min(x.weight, x.value), 0);
  const share = steps.reduce((sum, step) => sum + step.weight, 0);
  // V2's phase figure (its credited parts over the phase's share) when every step carries it, so the phases add up to
  // the project's or the designer's V2 figure.
  const v2 = steps.length && share && steps.every(step => typeof step.v2 === 'number') ? Number((100 * steps.reduce((sum, step) => sum + step.v2, 0) / share).toFixed(2)) : null;
  // A phase whose every step is closed reads as done (100 %) on every screen, as the Plan shows it, even where V2's
  // credited parts stop short (integration, round five).
  const closedAll = pairs.length > 0 && pairs.every(x => v6Closed(x.state));
  return {key, title, share, start:v6Min(steps.map(step => step.start)), due:v6Max(steps.map(step => step.due)),
    percent:closedAll ? 100 : v2 ?? (weight ? v6PairPercent(pairs.filter(x => x.id)) ?? Number((100 * value / weight).toFixed(1)) : 0), done:pairs.filter(x => v6Closed(x.state)).length, total:pairs.length,
    late:steps.reduce((sum, step) => sum + (Number(step.late) || 0), 0), steps};
}
function v6Totals(model){
  const all = model.phases.flatMap(ph => ph.steps), pairs = all.flatMap(step => step.people);
  model.done = pairs.filter(x => v6Closed(x.state)).length;
  model.total = pairs.length;
  model.late = all.reduce((sum, step) => sum + (Number(step.late) || 0), 0);
  model.unassigned = pairs.filter(x => x.id === 0).length;
  const open = all.filter(step => step.total && !v6Closed(step.state));
  const at = step => step ? {phase:model.phases.find(ph => ph.key === step.phase), step} : {phase:null, step:null};
  model.current = at(open[0]);
  model.next = at(open[1]);
  return model;
}
// The same model with one designer's steps only. Phase and project figures are that designer's.
function v6ModelPerson(projectId, personId){
  const model = v6Model(projectId), id = Number(personId);
  if(!model) return null;
  const who = model.people.find(x => x.id === id);
  if(!who) return null;
  const phases = model.phases.map(ph => v6Phase(ph.key, ph.title, ph.steps.map(step => {
    const x = step.people.find(one => one.id === id);
    if(!x) return null;
    const own = model.project.assignee_progress_parts?.[id]?.[step.key];
    return {...step, state:x.state, start:x.start, due:x.due, done:v6Closed(x.state) ? 1 : 0, total:1, late:x.state === 'late' ? x.late || 1 : 0, lateDue:x.lateDue, files:x.files, people:[x],
      v2:own != null ? Number(own) || 0 : undefined};
  }).filter(Boolean)));
  // The phase keeps its share of the project even when the designer holds only part of its steps.
  for(const ph of phases) ph.share = model.phases.find(one => one.key === ph.key).share;
  return v6Totals({...model, person:id, percent:who.percent, phases, people:[who]});
}

/* ---------- One function per figure (round five, third pass) ----------
   Three critic passes found one fact shown with different numbers on different screens. Every screen now reads
   these, and nothing else, for the figures below. The unit of an overdue or open count is V2's node, the one Home
   uses and V2 itself counts (deskWorkflowNodes): one step of one WBS row; in a project without WBS, one designer's
   step. In Chinese the unit is 节点, in English "step"; the wording comes from v6LateText.

   v6Pct(value)            a whole percent, rounded down: 100 only when the work is done
   v6PairPercent(pairs)    weighted percent of designer steps (null when there are none)
   v6ProjectPct(p)         the project's percent: V2's own figure ("项目整体"), rounded down
   v6PersonPct(p, id)      a designer's percent in a project: V2's own figure ("我的进度"), rounded down; the same in
                           every row, tile and panel. Phase figures in v6Model add up to these (V2's credited parts).
   v6Nodes(p)              V2's nodes of a project (deskWorkflowNodes), kept until the data changes
   v6Flow()                V2's deskWorkflowAnalysis, once per data change, with per-project and per-person figures
   v6Late(p, id?)          {n, people, delivery, nodes}: overdue nodes of an active project (of one designer)
   v6Person(id)            {late, open, soon, missing, projects, by:Map(pid => {open, late, soon, next}), rate, ...}
   v6LateText(n)           "35 个逾期节点" ("35 overdue steps"); v6LateSay(p) the same for a project
   v6Risk(p)               the project's group on Home: late, soon, unplanned, good ('' when closed or sign-off only) */
// The list separator of the page's language ("、" in Chinese, ", " in English).
function v6Sep(){return window.I18N?.lang?.() === 'en' ? ', ' : '、';}
function v6Pct(value){const n = Number(value) || 0; return n >= 100 ? 100 : Math.max(0, Math.floor(n));}
function v6PairPercent(pairs){
  const list = (pairs || []).filter(x => x.state !== 'waived');
  const weight = list.reduce((sum, x) => sum + (Number(x.weight) || 0), 0);
  if(!weight) return pairs?.length ? 100 * Number(pairs.every(x => v6Closed(x.state))) : null;
  const value = Number((100 * list.reduce((sum, x) => sum + (v6Closed(x.state) ? x.weight : Math.min(x.weight, Number(x.value) || 0)), 0) / weight).toFixed(2));
  // 100 only when every step is closed: a full share with a file still in sign-off or overdue is not done.
  return value >= 100 && !pairs.every(x => v6Closed(x.state)) ? 99.99 : value;
}
function v6ProjectPct(p){
  const pr = p && typeof p === 'object' ? p : project(Number(p));
  if(!pr) return 0;
  let m = null;
  try{m = pr.review_only ? null : v6Model(pr);}catch(error){console.error(error);}
  return v6Pct(m ? m.projectPercent : deskDesignProgress(pr).team);
}
function v6PersonPct(p, id){
  const pr = p && typeof p === 'object' ? p : project(Number(p));
  if(!pr) return null;
  let m = null;
  try{m = pr.review_only ? null : v6Model(pr);}catch(error){console.error(error);}
  const who = m?.people.find(x => x.id === Number(id));
  if(who) return v6Pct(who.percent);
  const server = pr.assignee_progress?.[id];
  return server == null ? null : v6Pct(server);
}
const v6FlowMemo = {state:null, stamp:'', value:null, nodes:new Map()};
function v6FlowStamp(){return `${typeof scheduleChangeSequence === 'undefined' ? 0 : scheduleChangeSequence}|${todayDate()}`;}
function v6FlowFresh(){
  const stamp = v6FlowStamp();
  if(v6FlowMemo.state !== state || v6FlowMemo.stamp !== stamp) Object.assign(v6FlowMemo, {state, stamp, value:null, nodes:new Map()});
}
function v6Nodes(p){
  v6FlowFresh();
  const hit = v6FlowMemo.nodes.get(p.id);
  if(hit && hit.p === p) return hit.nodes;
  let nodes = [];
  try{nodes = deskWorkflowNodes(p);}catch(error){console.error(error);}
  v6FlowMemo.nodes.set(p.id, {p, nodes});
  return nodes;
}
function v6Flow(){
  v6FlowFresh();
  if(v6FlowMemo.value) return v6FlowMemo.value;
  let a;
  try{a = deskWorkflowAnalysis();}catch(error){console.error(error); a = {today:todayDate(), active:[], people:[], eligible:0, onTime:0, rate:null, phaseStatus:{}, riskCounts:{}};}
  const today = a.today, end = new Date(); end.setDate(end.getDate() + 7);
  const soonThrough = boardKey(end);
  const projects = new Map(), people = new Map(a.people.map(who => [who.id, {...who, open:0, soon:[], missing:0, projects:new Set(), by:new Map()}]));
  for(const row of a.active){
    const steps = list => list.filter(n => n.key !== 'delivery');
    const late = steps(row.late);
    projects.set(row.project.id, {row, risk:row.risk, late, delivery:row.late.some(n => n.key === 'delivery'), soon:steps(row.soon), missing:steps(row.missing)});
    for(const node of row.nodes){
      if(node.complete || !node.owner) continue;
      const who = people.get(Number(node.owner));
      if(!who) continue;
      const kind = !node.due ? 'missing' : node.due < today ? 'late' : node.due <= soonThrough ? 'soon' : 'planned';
      who.open++; who.projects.add(row.project.id);
      if(kind === 'soon') who.soon.push(node); else if(kind === 'missing') who.missing++;
      if(!who.by.has(row.project.id)) who.by.set(row.project.id, {open:0, late:0, soon:0, next:''});
      const at = who.by.get(row.project.id);
      at.open++;
      if(kind === 'late') at.late++;
      if(kind === 'soon') at.soon++;
      if(node.due && (!at.next || node.due < at.next)) at.next = String(node.due).slice(0, 10);
    }
  }
  v6FlowMemo.value = {...a, projects, people:[...people.values()], byPerson:people};
  return v6FlowMemo.value;
}
function v6Late(p, id){
  const pr = p && typeof p === 'object' ? p : project(Number(p));
  const at = pr ? v6Flow().projects.get(pr.id) : null;
  if(!at) return {n:0, people:0, delivery:false, nodes:[]};
  const nodes = id == null ? at.late : at.late.filter(n => Number(n.owner || 0) === Number(id));
  return {n:nodes.length, people:new Set(nodes.map(n => Number(n.owner) || 0).filter(Boolean)).size, delivery:id == null && at.delivery, nodes};
}
function v6Risk(p){return v6Flow().projects.get(p.id)?.risk || '';}
function v6Person(id){
  const who = v6Flow().byPerson.get(Number(id));
  return who || {id:Number(id), late:[], open:0, soon:[], missing:0, projects:new Set(), by:new Map(), rate:null, onTime:0, eligible:0, completed:[]};
}
/* One version format across the product, "v1", "v2" (round five, S9). V2 names a drawing's edition "V0.01" before
   sealing and "V1.0" after; an edition someone typed in is kept as written. Display only: V2 compares versions by number. */
if(typeof editionName === 'function'){
  const before = editionName;
  editionName = function(d){
    const name = before(d);
    return /^V\d+\.\d+$/.test(String(name)) ? `v${Math.max(1, Number(d?.version) || 1)}` : name;
  };
}
/* V2 writes merged WBS codes as "9.2.1^3" (a run) or "A、B" (a list). One formatter for every screen:
   v6Codes(code) the codes one by one; v6Code(code) "9.2.1 另 2 项" ("9.2.1 and 2 more"); v6Code(code, true) all of them. */
function v6Codes(code){
  const text = String(code || ''), run = /^(.*?)(\d+)\^(\d+)$/.exec(text);
  if(run){
    const from = Number(run[2]), to = Number(run[3]), width = run[2].length;
    if(to >= from && to - from < 200) return Array.from({length:to - from + 1}, (_, i) => run[1] + String(from + i).padStart(width, '0'));
  }
  return text.split(/、|, /).map(x => x.trim()).filter(Boolean);
}
function v6Code(code, whole = false){
  const list = v6Codes(code);
  if(list.length <= 1) return list[0] || '';
  return whole ? list.join(window.I18N?.lang?.() === 'en' ? ', ' : '、') : `${list[0]} 另 ${list.length - 1} 项`;
}
// One wording for an overdue count: Chinese 节点, English "step" (the dictionaries say "{} overdue step{s}").
function v6LateText(n){return `${n} 个逾期节点`;}
// A project's overdue figure as a value ("35 overdue steps"), '' when none. Round six (message 8): no phrase built from
// data, so the designers behind it are no longer appended; v6Late(p).people still gives that count as a number.
function v6LateSay(p){
  const n = v6Late(p).n;
  return n ? v6LateText(n) : '';
}

/* ---------- v6ResizeColumns: columns a person can widen by dragging (round three, shared) ----------
   v6ResizeColumns(table, prefKey, {min:64, fixed:[indexes], onResize(widths)})
   Call after every paint of the table. Each header cell of the last header row gets a 9 px grab zone on its
   right edge (col-resize cursor, a hairline on hover and while dragging). Dragging sets that column's width in
   pixels; the other columns keep their own widths, and a table that grows past its box scrolls inside that box.
   Widths are kept in the account preference prefKey as {key: px}; the key is the header cell's data-rz attribute
   or its index. Double click resets one column. Works with table-layout:fixed, sticky headers and frozen columns
   (the table receives a "v6-resize" event, and options.onResize is called, so frozen offsets can be recomputed). */
function v6RzStyle(){
  if(document.getElementById('v6-rz-style')) return;
  const css = document.createElement('style');
  css.id = 'v6-rz-style';
  css.textContent = `
.v6-rz-grip{position:absolute;top:0;bottom:0;right:0;width:9px;cursor:col-resize;z-index:3;touch-action:none;user-select:none}
.v6-rz-grip::after{content:"";position:absolute;top:6px;bottom:6px;right:0;width:1px;background:transparent;transition:background .12s}
.v6-rz-grip:hover::after,.v6-rz-grip.v6-rz-on::after{top:0;bottom:0;width:2px;background:var(--blue)}
th.v6-rz-cell:last-child .v6-rz-grip{right:0}
body.v6-rz-dragging,body.v6-rz-dragging *{cursor:col-resize!important;user-select:none!important;-webkit-user-select:none!important}`;
  document.head.appendChild(css);
}
function v6ResizeColumns(table, prefKey, options = {}){
  if(!table || !prefKey) return;
  v6RzStyle();
  const min = options.min ?? 64, fixed = new Set(options.fixed || []);
  const rows = table.tHead?.rows?.length ? table.tHead.rows : (table.rows.length ? [table.rows[0]] : []);
  const head = rows[rows.length - 1];
  if(!head) return;
  const cells = [...head.cells];
  const keyOf = (th, i) => th.dataset.rz || String(i);
  const read = () => {const v = typeof uiPref === 'function' ? uiPref(prefKey) : null; return v && typeof v === 'object' ? {...v} : {};};
  const widths = () => Object.fromEntries(cells.map((th, i) => [keyOf(th, i), Math.round(th.getBoundingClientRect().width)]));
  const tell = () => {
    table.dispatchEvent(new CustomEvent('v6-resize', {bubbles:true, detail:widths()}));
    if(typeof options.onResize === 'function') options.onResize(widths());
  };
  const apply = (th, w) => {
    if(th.dataset.v6RzOrig === undefined) th.dataset.v6RzOrig = th.style.width || '';
    if(w == null){th.style.width = th.dataset.v6RzOrig; th.style.minWidth = ''; th.style.maxWidth = ''; return;}
    th.style.width = w + 'px'; th.style.minWidth = w + 'px'; th.style.maxWidth = w + 'px';
  };
  const saved = read();
  // Widening a column never squeezes the others: the table grows and scrolls inside its own box. The width it
  // needs is kept with the column widths (_min) and given back on every repaint.
  if(table.dataset.v6RzBase === undefined) table.dataset.v6RzBase = table.style.minWidth || '';
  table.style.minWidth = saved._min ? `${Number(saved._min)}px` : table.dataset.v6RzBase;
  const visible = () => cells.filter(th => th.getClientRects().length);
  cells.forEach((th, i) => {
    const key = keyOf(th, i);
    if(fixed.has(i) || th.colSpan > 1){th.querySelector(':scope > .v6-rz-grip')?.remove(); return;}
    if(saved[key] != null) apply(th, Math.max(min, Number(saved[key]) || min));
    th.classList.add('v6-rz-cell');
    if(getComputedStyle(th).position === 'static') th.style.position = 'relative';
    if(th.querySelector(':scope > .v6-rz-grip')) return;
    const grip = document.createElement('span');
    grip.className = 'v6-rz-grip';
    grip.setAttribute('role', 'separator');
    grip.setAttribute('aria-orientation', 'vertical');
    grip.title = typeof t === 'function' ? t('拖动调整列宽，双击恢复') : '拖动调整列宽，双击恢复';
    th.appendChild(grip);
    const stop = e => {e.stopPropagation();};
    grip.addEventListener('click', e => {e.preventDefault(); stop(e);});
    grip.addEventListener('mousedown', stop);
    grip.addEventListener('dblclick', e => {
      e.preventDefault(); stop(e);
      const all = read(), before = th.getBoundingClientRect().width;
      delete all[key];
      apply(th, null);
      if(all._min){
        const left = all._min - (before - th.getBoundingClientRect().width);
        if(left > (parseFloat(table.dataset.v6RzBase) || 0) && Object.keys(all).some(k => k !== '_min')) all._min = Math.round(left); else delete all._min;
        table.style.minWidth = all._min ? `${all._min}px` : table.dataset.v6RzBase;
      }
      uiPrefSet(prefKey, Object.keys(all).length ? all : null);
      tell();
    });
    grip.addEventListener('pointerdown', e => {
      if(e.button !== 0) return;
      e.preventDefault(); stop(e);
      const startX = e.clientX, startW = th.getBoundingClientRect().width;
      const others = visible().filter(x => x !== th).reduce((sum, x) => sum + x.getBoundingClientRect().width, 0);
      const was = table.style.minWidth;
      table.style.minWidth = table.dataset.v6RzBase;
      const base = parseFloat(getComputedStyle(table).minWidth) || 0;
      let need = 0;
      let w = startW, moved = false;
      grip.setPointerCapture(e.pointerId);
      grip.classList.add('v6-rz-on');
      document.body.classList.add('v6-rz-dragging');
      const move = ev => {
        const dx = ev.clientX - startX;
        if(Math.abs(dx) > 1) moved = true;
        w = Math.max(min, Math.round(startW + dx));
        apply(th, w);
        need = Math.ceil(others + w);
        table.style.minWidth = need > base ? `${need}px` : table.dataset.v6RzBase;
      };
      const up = ev => {
        grip.removeEventListener('pointermove', move);
        grip.removeEventListener('pointerup', up);
        grip.removeEventListener('pointercancel', up);
        try{grip.releasePointerCapture(ev.pointerId);}catch{/* already released */}
        grip.classList.remove('v6-rz-on');
        document.body.classList.remove('v6-rz-dragging');
        if(!moved) table.style.minWidth = was;
        if(moved){
          const all = read(); all[key] = w;
          if(need > base) all._min = need; else delete all._min;
          uiPrefSet(prefKey, all);
          // The click that ends a drag must not sort the column or open a row.
          const eat = c => {c.stopPropagation(); c.preventDefault();};
          window.addEventListener('click', eat, {capture:true, once:true});
          setTimeout(() => window.removeEventListener('click', eat, {capture:true}), 0);
        }
        tell();
      };
      grip.addEventListener('pointermove', move);
      grip.addEventListener('pointerup', up);
      grip.addEventListener('pointercancel', up);
    });
  });
}
