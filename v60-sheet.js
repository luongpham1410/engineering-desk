/* Engineering Desk, version 60: v60-sheet.js. Loaded after v60-project.js.
   The Table view of a project's Plan tab, in two arrangements of the same plan:
     "按步骤"  version 59's plan table (wkSheet, wkSheetRow, wkStatusCell, wkMeta of work.js and their later
               overrides in desk.js): phase bands, the nine steps, under a step its designers, under a designer
               the WBS flows. Markup and class names are version 59's (xs-, fp-, dk-).
     "按 WBS"  the department's Excel format: one row per WBS flow (or designer), nine one-line step cells,
               then the columns of the chosen set. Every field of a row is also in the row panel on the right.
   States, glyphs and faces come from v60-model.js (v6Model, v6Glyph, v6Faces, v6StateName, v6Short).
   Steps, dates, files and their permissions are V2's own and go through V2's own calls. The extra fields, own
   checklist items and their change history are kept by plan_sheet.py (/api/projects/{id}/sheet), which also
   decides who may read and write them. */
'use strict';

const sh6 = {data:new Map(), ui:new Map(), up:new Map(), failed:0, index:null, panel:null};

// key, type, label (the workbook's own header), column width
const sh6Fields = [
  ['remarks','text','备注',168], ['solution_engineer','person','方案师',108], ['project_manager','person','项目经理',108],
  ['sales_manager','person','营销经理',108], ['pie_owner','person','PIE负责人',108], ['hours','number','工时',76],
  ['enclosure','text','箱体信息',150], ['units','text','台数/分段数',112], ['scheme_count','integer','方案数量',84],
  ['equipment','text','请购设备内容',168], ['client_materials','text','甲供物料明细',168], ['makers','text','主设备厂家明细',168],
  ['issues','text','项目异常情况',168], ['progress_today','text','本日项目进展',168], ['contract_amount','number','合同金额',112],
  ['gross_margin','percent','毛利率',84], ['pie_packing','bool','是否需要PIE整理报关箱单',112], ['on_schedule','bool','能否按计划下图',132],
  ['bom_first','date','BOM时间初次（MRP物料）',112], ['drawing_review','date','图纸校对审核时间',112], ['hvac_calc','date','暖通计算',104],
  ['material_purchase','date','物料采购时间',104], ['packing_handover','date','装箱单传递时间',104], ['production_start','date','生产开工时间',104],
  ['iom_date','date','IOM时间',104], ['shipping_date','date','发货时间',104]];
const sh6Money = new Set(['contract_amount','gross_margin']);
// The row's designer writes these; note_<step> is the remark of one step of the row (the step table's Remarks column).
const sh6OwnFields = new Set(['remarks','progress_today','issues', ...['brief','dfmea','cost','longlead','interface','purchase','drawings','bom','output'].map(key => `note_${key}`)]);
const sh6Long = new Set(['remarks','enclosure','equipment','client_materials','makers','issues','progress_today']);
// The row panel shows every field in these groups.
const sh6Groups = [
  ['合同与范围', ['contract_amount','gross_margin','sales_manager','project_manager','solution_engineer','enclosure','units','scheme_count','equipment','client_materials','makers']],
  ['计划', ['hours','bom_first','drawing_review','hvac_calc','material_purchase','packing_handover','pie_packing','pie_owner','production_start','iom_date','shipping_date']],
  ['执行', ['on_schedule','progress_today','issues']],
  ['备注', ['remarks']]];
// Workbook columns that are a step here; shown in the step header's tooltip.
const sh6Excel = {brief:'交底时间', longlead:'物料请购时间', interface:'提资时间、提图时间', purchase:'预请购时间', drawings:'图纸下发时间、下图时间', bom:'BOM时间、BOM搭建时间', output:'下发箱单时间'};
// Column sets. The second entry is the workbook's own column order (steps and fields mixed), used as is by the
// export; on the page the nine steps always come first and the set adds its fields after them.
const sh6Sets = {
  base:['默认', [], {}],
  elec:['电气计划', ['remarks','solution_engineer','project_manager','brief','longlead','bom_first','bom','drawing_review','drawings','packing_handover','pie_packing','pie_owner','production_start','iom_date','shipping_date','hours'],
    {brief:'交底时间', longlead:'物料请购时间', bom:'BOM时间最终（生产物料版）', drawings:'图纸下发时间'}],
  hvac:['暖通计划', ['solution_engineer','project_manager','brief','longlead','equipment','interface','hvac_calc','material_purchase'],
    {brief:'交底时间', longlead:'物料请购时间', interface:'提资时间'}],
  mech:['机械计划', ['hours','enclosure','contract_amount','gross_margin','sales_manager','project_manager','interface','drawings','purchase','bom','output','remarks'],
    {interface:'提图时间', drawings:'下图时间', purchase:'预请购时间', bom:'BOM搭建时间', output:'下发箱单时间'}],
  exec:['执行进度', ['brief','units','scheme_count','client_materials','makers','interface','issues','on_schedule','progress_today'],
    {brief:'交底布置图', interface:'图纸提资进度'}],
  all:['全部', null, {}]};
const sh6States = ['idle','progress','review','returned','late','done','waived'];
const sh6Tone = {idle:['gray','pending'], progress:['blue','progress'], review:['amber','review'], returned:['amber','returned'], late:['red','late'], done:['green','done'], waived:['gray','skipped']};
const sh6CheckPresets = {interface:['提图',['GA图','结构详图','辅控详图','接地图','基础载荷图','竣工文件']], drawings:['下图',['底座','铺板','框架','门板','装修','顶盖','附件']]};
const SH6_DAY = 18, SH6_STEP = 62, SH6_K = [84, 160, 96], SH6_ACT = 36, SH6_PICK = 32;

/* ---------- 1. Rows: one per designer flow ---------- */
function sh6Ui(pid){
  if(!sh6.ui.has(pid)) sh6.ui.set(pid, {q:'', who:'', trade:'', st:'', mine:false, sel:null, selKeys:[], picked:new Set(), anchor:null, pop:null, sx:0, sy:0, paste:null, focus:false, open:null, map:new Map()});
  return sh6.ui.get(pid);
}
// By WBS is the default view of the plan table (the owner, 11 December 2026); By step is kept as the choice.
function sh6Mode(){return uiPref('sh6mode') === 'steps' ? 'steps' : 'wbs';}
// Version 59's short date: month and day inside this year, the whole date otherwise.
function sh6Day(value){const day = String(value || '').slice(0,10); return !day ? '' : day.slice(0,4) === todayDate().slice(0,4) ? day.slice(5) : day;}
function sh6Latest(files){
  const latest = new Map();
  for(const f of files) if(!latest.has(f.id) || latest.get(f.id).version < f.version) latest.set(f.id, f);
  return [...latest.values()];
}
// The team lead above a designer; a lead is their own lead.
function sh6Lead(id){
  let m = member(id);
  for(let depth = 0; m && depth < 8; depth++){
    if(m.role === 'lead') return m.id;
    m = m.manager_id ? member(m.manager_id) : null;
  }
  const self = member(id);
  return self ? state.members.find(x => x.role === 'lead' && x.active && x.team === self.team)?.id || 0 : 0;
}
function sh6Model(p){
  const rows = [], today = todayDate(), closed = p.status === 'closed';
  if(!p.review_only){
    const names = new Map(fileCategories.map(([key,label]) => [key,label]));
    const types = (owner, key) => (p.drawing_groups?.[owner] || []).filter(g => (g.category || 'drawings') === key);
    const people = designerRows(p), inFlow = new Set();
    if(p.wbs){
      const cards = wbsUnique(fileFrames(p.id).flatMap(a => a.files).sort((a,b) => a.version - b.version), 'id');
      const flows = new Map();
      for(const r of p.wbs.rows){if(!flows.has(r.flow_id)) flows.set(r.flow_id, []); flows.get(r.flow_id).push(r);}
      for(const group of flows.values()){
        group.sort((a,b) => a.code.localeCompare(b.code) || a.id - b.id);
        const r = group[0], plan = p.wbs.plans?.[r.plan_id] || {}, nodes = {};
        // The same reading of a flow's step as V2's deskWbsPlanRow and wbsDesignerTracks.
        for(const [key,,weight] of assignmentProgressCategories){
          const owner = wbsNodeOwner(r, key);
          const files = cards.filter(f => f.category === key && (key === 'brief' || r.files.includes(f.id)));
          const value = r.parts?.[key] ?? 0, credited = value >= weight;
          const pending = files.find(f => f.stage === 'returned') || files.find(f => f.handler_id);
          const released = (r.releases || []).filter(f => f.category === key && !files.some(x => x.id === f.id && x.version === f.version));
          const waived = key === 'dfmea' && Boolean(owner) && (p.dfmea_skipped || []).includes(owner);
          const locked = productionCards.some(([k]) => k === key) && Boolean(owner) && !p.production_ready?.[owner];
          const status = pending ? stageLabel(pending) : waived ? '已免做' : credited ? '已计入进度' : value > 0 ? '部分计入' : locked ? '待准备就绪' : '待交付';
          nodes[key] = {key, label:names.get(key), weight, value, credited, owner, files, released, pending, returned:files.some(f => f.stage === 'returned'), waived, locked, status,
            dates:plan[key] || {}, late:!closed && !credited && !waived && wbsDateIsLate(plan[key]?.due_at, today), count:files.length + released.length, types:types(owner, key)};
        }
        const prep = wbsPhaseAssignment(r,'preparation').owner_id || 0, prod = wbsPhaseAssignment(r,'production').owner_id || 0;
        for(const id of [prep, prod]) if(id) inFlow.add(id);
        rows.push({key:`w${r.id}`, wbs:true, ids:group.map(x => x.id), flow:r.flow_id, plan, code:wbsCodes(group), codes:group.map(x => x.code), product:r.product || '', trade:r.trade,
          owners:[...new Set([prep, prod].filter(Boolean))], prep, prod, nodes, progress:Number(Number(r.progress || 0).toFixed(1)), merged:group.length});
      }
    }
    // A person with no WBS flow and nothing on the project record is not a designer here (v60-plan.js: pl6Extra).
    // v6Model already leaves such people out (round five, third pass), so the model's own list decides.
    const vm = v6Model(p), extra = typeof pl6Extra === 'function' ? pl6Extra(vm) : new Set();
    const known = vm && p.wbs?.rows?.length ? new Set(vm.people.map(x => x.id)) : null;
    for(const d of people){
      if(inFlow.has(d.owner) || extra.has(d.owner) || (known && !known.has(d.owner))) continue;
      const m = member(d.owner), plan = p.step_schedules?.[d.owner] || {}, nodes = {};
      for(const n of d.nodes) nodes[n.key] = {...n, label:names.get(n.key), owner:d.owner, files:sh6Latest(n.files), released:[], dates:plan[n.key] || {}, late:n.overdue && !n.waived, types:types(d.owner, n.key)};
      rows.push({key:`d${d.owner}`, wbs:false, owner:d.owner, ids:[], code:'', codes:[], product:'', trade:m?.discipline || m?.team || '', owners:[d.owner], prep:d.owner, prod:d.owner, nodes, plan, progress:d.total, merged:1});
    }
  }
  // Groups: by trade, then by team lead.
  const trades = [...wbsTrades], groups = new Map();
  for(const row of rows){
    row.lead = row.owners.length ? sh6Lead(row.owners[0]) : 0;
    if(!trades.includes(row.trade)) trades.push(row.trade);
    const id = `${trades.indexOf(row.trade)}-${row.owners.length ? row.lead : 'x'}`;
    if(!groups.has(id)) groups.set(id, {id, trade:row.trade, lead:row.lead, open:row.owners.length === 0, rows:[]});
    groups.get(id).rows.push(row);
  }
  const list = [...groups.values()].sort((a,b) => trades.indexOf(a.trade) - trades.indexOf(b.trade) || a.open - b.open || memberName(a.lead).localeCompare(memberName(b.lead), 'zh'));
  for(const g of list) g.rows.sort((a,b) => a.code.localeCompare(b.code) || memberName(a.owners[0]).localeCompare(memberName(b.owners[0]), 'zh'));
  return {rows, groups:list, wbs:rows.some(r => r.wbs)};
}
/* States are the shared model's. A row is found there by its flow (WBS) or its designer; a row the model does
   not hold (it should not happen) is read by the model's own rule for one node. */
function sh6Index(p){
  const m = v6Model(p);
  if(sh6.index && sh6.index.m === m) return sh6.index;
  const at = new Map();
  if(m) for(const ph of m.phases) for(const step of ph.steps) for(const who of step.people){
    if(who.flows.length) for(const f of who.flows) at.set(`${step.key}|f${f.id}`, f.state);
    else at.set(`${step.key}|d${who.id}`, who.state);
  }
  return sh6.index = {m, at};
}
function sh6State(p, row, key){
  const n = row.nodes[key];
  if(!n) return 'idle';
  const hit = sh6Index(p).at.get(row.wbs ? `${key}|f${row.flow}` : `${key}|d${row.owner}`);
  if(hit) return hit;
  return n.waived ? 'waived' : n.late && !n.credited ? 'late' : n.pending ? (n.pending.stage === 'returned' ? 'returned' : 'review') : n.returned ? 'returned' : n.credited ? 'done' : n.value > 0 || n.count ? 'progress' : 'idle';
}
// The filter asks this, so an overdue step that waits for sign-off or was returned is still found under those two.
function sh6Is(p, row, key, st){
  const s = sh6State(p, row, key), n = row.nodes[key];
  if(st === 'review') return s === 'review' || (s === 'late' && Boolean(n.pending?.handler_id) && n.pending.stage !== 'returned');
  if(st === 'returned') return s === 'returned' || (s === 'late' && Boolean(n.returned || n.pending?.stage === 'returned'));
  return s === st;
}
// The shared model's rule for one state over several.
function sh6Merge(states){
  if(!states.length) return 'idle';
  for(const kind of ['late','returned','review']) if(states.includes(kind)) return kind;
  if(states.every(s => s === 'done' || s === 'waived')) return states.includes('done') ? 'done' : 'waived';
  return states.some(s => s !== 'idle') ? 'progress' : 'idle';
}
function sh6Filter(p, model, ui){
  const q = ui.q.trim().toLowerCase(), d = sh6.data.get(p.id), mine = ui.mine && sh6Mode() === 'wbs', hideDone = pl6Opt('done');
  return model.groups.map(g => ({...g, rows:g.rows.filter(r => {
    // "To fill": the rows that still wait for the viewer, and (until the view is turned off) the rows already shown
    // in it, so a row the person has just filled stays in view with its new value.
    if(mine){
      ui.keep ??= new Set();
      if(sh6Owed(p, d, r).length) ui.keep.add(r.key);
      else if(!ui.keep.has(r.key)) return false;
    }
    if(ui.who && (ui.who === '0' ? r.owners.length : !r.owners.includes(Number(ui.who)))) return false;
    if(ui.trade && r.trade !== ui.trade) return false;
    if(hideDone && Object.keys(r.nodes).every(key => ['done','waived'].includes(sh6State(p, r, key)))) return false;
    if(ui.st && !Object.keys(r.nodes).some(key => sh6Is(p, r, key, ui.st))) return false;
    return !q || [r.code, ...r.codes, r.product, ...r.owners.map(memberName), g.lead ? memberName(g.lead) : ''].join(' ').toLowerCase().includes(q);
  })})).filter(g => g.rows.length);
}
function sh6FilterCount(ui){return [ui.who, ui.trade, ui.st].filter(Boolean).length;}
function sh6Folded(pid){return new Set((uiPref('sh6fold') || []).filter(k => k.startsWith(`${pid}:`)).map(k => k.slice(String(pid).length + 1)));}
// V2's drawing types or, without types, the step's own file card; then the items a lead added.
function sh6Checks(p, row, key, data){
  const n = row.nodes[key], own = (data?.checks || []).filter(c => c.step === key);
  const v2 = n.types.length ? n.types.map(g => {
    const files = n.files.filter(f => f.group_id === g.id);
    const done = files.length > 0 && (key === 'interface' ? files.every(f => f.stage === 'completed') : files.some(f => f.stage !== 'draft'));
    return {id:g.id, label:g.name, done, files:files.length, dates:row.wbs ? n.dates : p.step_schedules?.[row.owner]?.[`drawing_group_${g.id}`] || {}};
  }) : [{id:0, label:'交付文件', done:n.credited || n.waived, files:n.count, dates:n.dates}];
  const today = todayDate(), late = own.filter(i => !i.done && i.due_at && i.due_at < today).length + (n.types.length ? v2.filter(i => !i.done && i.dates?.due_at && i.dates.due_at < today).length : 0);
  return {v2, own, typed:n.types.length > 0, done:v2.filter(i => i.done).length + own.filter(i => i.done).length, total:v2.length + own.length, late};
}
// What needs attention in a step and does not show in its state: a returned file, an open checklist item past its date.
function sh6Flag(p, row, key, data, st){
  const n = row.nodes[key], notes = [];
  if((n.returned || n.pending?.stage === 'returned') && st !== 'returned') notes.push('有退回的文件');
  const late = sh6Checks(p, row, key, data).late;
  if(late && st !== 'done' && st !== 'waived') notes.push(`${late} 个检查项已过计划日期`);
  return notes;
}

/* ---------- 2. Who may do what (the server and V2 decide; this only hides controls) ---------- */
function sh6CanDate(p){return isOwner() && Boolean(p.can_edit_schedule) && p.status !== 'closed';}
function sh6CanUpload(p, n){
  if(p.status === 'closed' || p.review_only) return false;
  const uid = state.user.id;
  if(n.key === 'brief') return Boolean(p.can_share_brief);
  if(n.owner !== uid || (productionCards.some(([k]) => k === n.key) && !p.production_ready?.[uid])) return false;
  return Boolean(fileFrames(p.id).find(a => a.owner === uid)?.editable);
}
function sh6CanWaive(p, n){return n.key === 'dfmea' && n.owner === state.user.id && p.status !== 'closed' && Boolean(fileFrames(p.id).find(a => a.owner === n.owner)?.editable);}
// The server lists the fields this viewer may write on each row (plan_sheet.Scope.may); older data falls back to the edit level.
function sh6CanField(data, key){
  if(Array.isArray(data?.can)) return data.can.includes(key);
  return data?.edit === 'all' || (data?.edit === 'own' && sh6OwnFields.has(key));
}

/* ---------- 2b. The four facts of a field: level, source, who fills it, when (plan_sheet.META) ---------- */
const SH6_PROJECT_ROW = 'p0';
// The project information panel groups its fields by the role that fills them.
const sh6InfoGroups = [['项目经理', ['contract_amount','gross_margin','sales_manager','project_manager','solution_engineer','makers','pie_packing','pie_owner']],
  ['计划员', ['production_start','iom_date','shipping_date']]];
function sh6F(d, key){
  if(!d) return null;
  if(!d.meta) d.meta = new Map((d.fields || []).map(f => [f.key, f]));
  return d.meta.get(key) || (key.startsWith('note_') ? {key, level:'row', source:'manual', who:'设计人', when:'随时', need:false, trades:null} : null);
}
function sh6IsInfo(d, key){return sh6F(d, key)?.level === 'project';}
function sh6IsAuto(d, key){return sh6F(d, key)?.source === 'auto';}
function sh6Applies(d, row, key){const m = sh6F(d, key); return Boolean(m) && (!m.trades || m.trades.includes(row.trade));}
// "能否按计划下图", worked out from the steps up to and including the drawing release: no, when one of them is
// overdue; yes, when the drawings are released or nothing before them is late; unknown while nothing is dated.
function sh6OnSchedule(p, row){
  const keys = [...prepCards.map(([k]) => k), 'purchase', 'drawings'].filter(k => row.nodes[k]);
  if(!keys.some(k => row.nodes[k].dates.due_at)) return null;
  if(sh6State(p, row, 'drawings') === 'done') return true;
  return !keys.some(k => sh6State(p, row, k) === 'late');
}
// The value a cell or a panel line shows: the project's own for project information, the worked-out one for an
// automatic field, else the row's.
function sh6Val(p, d, row, key){
  if(sh6IsInfo(d, key)) return d?.project?.values?.[key];
  if(key === 'on_schedule') return row ? sh6OnSchedule(p, row) : null;
  return d?.rows[row?.key]?.values?.[key];
}
function sh6Empty(value){return value == null || value === '';}
// The person behind a role on a row, as a name; the role itself when nobody holds it.
function sh6WhoName(p, d, row, who){
  if(who === '设计人'){const ids = row?.owners || []; return ids.length ? ids.map(memberName).join(v6Sep()) : '待分配';}
  if(who === '专业组长') return row?.lead ? memberName(row.lead) : '未设组长';
  if(who === '项目经理'){const ref = /^@(\d+)$/.exec(d?.project?.values?.project_manager || ''); return ref ? memberName(Number(ref[1])) : d?.project?.values?.project_manager || '';}
  return '';
}
// Whether the viewer is the one a field waits for on a row (not merely someone allowed to write it).
function sh6Mine(p, d, row, who){
  const uid = state.user.id;
  if(who === '设计人') return row.owners.includes(uid);
  if(who === '专业组长') return row.lead === uid;
  if(who === '项目经理' || who === '计划员') return Boolean(d?.project?.can?.length);
  return false;
}
// The row fields the viewer owes: required, of the row's trade, empty, theirs, and writable by them.
function sh6Owed(p, d, row){
  const data = d?.rows[row.key];
  if(!data || d.closed) return [];
  return (d.fields || []).filter(f => f.level === 'row' && f.source === 'manual' && f.need && sh6Applies(d, row, f.key)
    && sh6Empty(data.values?.[f.key]) && sh6CanField(data, f.key) && sh6Mine(p, d, row, f.who)).map(f => f.key);
}
function sh6OwedRows(p, d, model){return d ? model.rows.filter(r => sh6Owed(p, d, r).length) : [];}
// "由设计人填写 · 方案交底后" and the like, for tooltips and hints.
function sh6WhoWhen(f){return f.source === 'auto' ? `自动 · ${f.from || '由系统计算'}` : `填写人：${f.who} · ${f.when}`;}

/* ---------- 3. Columns of the WBS arrangement ---------- */
function sh6StepCols(){
  const step = group => ([key,label]) => ({key, kind:'step', label, short:v6Short(key), group});
  return [...prepCards.map(step('prep')), ...productionCards.map(step('prod'))];
}
// Everything a set can add after the steps.
function sh6ExtraCols(d){
  return [
    {key:'progress', kind:'progress', label:'进度', w:104},
    {key:'prep', kind:'total', node:'preparation_total', label:'设计准备主时间', w:136},
    {key:'prod', kind:'total', node:'production_total', label:'设计生产主时间', w:136},
    ...sh6Fields.filter(([key]) => d?.money || !sh6Money.has(key)).map(([key,type,label,w]) => ({key, kind:'field', type, label, w})),
    ...sh6OwnCols(d)];
}
// The project's own fields (11 December 2026: people add the fields they need, as in Notion). Their names are typed
// by people, so they are escaped here once and never go through the dictionary as markup.
const SH6_OWN = [['text','文本','edit',150],['number','数字','list',96],['date','日期','calendar',104],['bool','是否','check',84],['person','人名','users',116]];
function sh6OwnCols(d){
  // Wide enough for the name on one line (about 7 px a Latin letter, 13 px a Chinese character), within limits.
  const fit = label => Math.min(240, 64 + [...label].reduce((n, ch) => n + (ch.charCodeAt(0) > 255 ? 13 : 7), 0));
  return (d?.fields || []).filter(f => f.own).map(f => ({key:f.key, kind:'field', type:f.type, label:esc(f.label), w:Math.max(SH6_OWN.find(k => k[0] === f.type)?.[3] || 120, fit(window.I18N?.t ? I18N.t(f.label) : f.label)), own:true, manage:Boolean(f.manage)}));
}
function sh6AllCols(d){return [...sh6StepCols(), ...sh6ExtraCols(d)];}
function sh6Pref(){const v = uiPref('sh6cols'); return v && typeof v === 'object' && ((sh6Sets[v.p] && v.p !== 'base') || v.p === 'own') ? v : {p:'base'};}
function sh6ShownExtras(d){
  const all = sh6ExtraCols(d), by = new Map(all.map(c => [c.key, c])), pref = sh6Pref();
  if(pref.p === 'all') return all;
  const list = pref.p === 'own' && Array.isArray(pref.c) ? pref.c : sh6Sets[pref.p][1];
  // A project's own fields always show, after the columns of the chosen set.
  return [...[...new Set(list)].map(key => by.get(key)).filter(c => c && !c.own), ...all.filter(c => c.own)];
}
function sh6ShownCols(d){return [...sh6StepCols(), ...sh6ShownExtras(d)];}

/* ---------- 4. Small pieces, version 59's ---------- */
function sh6Who(id, tip=''){
  const m = id ? member(id) : null;
  if(!m) return '<span class="fp-none">待分配</span>';
  return `<span class="fp-who" title="${esc(tip || m.name)}">${avatar(m)}<span>${esc(m.name)}</span></span>`;
}
// Under a step, a designer's row is named by the person; the assignee cell then shows only the face.
function sh6Face(id){const m = id ? member(id) : null; return m ? `<span class="fp-who sh6-face" title="${esc(m.name)}">${avatar(m)}</span>` : '<span class="fp-none">待分配</span>';}
function sh6RowWho(row){
  if(!row.owners.length) return '<span class="fp-none">待分配</span>';
  if(row.prep === row.prod || !row.prep || !row.prod) return sh6Who(row.prep || row.prod);
  // Two designers in the narrow column: the first face and name, then "+1"; both names are in the title.
  const first = member(row.prep);
  return `<span class="sh6-two sh6-two-s" title="${esc(`设计准备 ${memberName(row.prep)}，设计生产 ${memberName(row.prod)}`)}">${first ? avatar(first) : ''}<span class="sh6-nm">${esc(memberName(row.prep))}</span><small class="sh6-plus">+1</small></span>`;
}
// Round six: every state is version 59's status tag in its soft colour (green done, blue in progress, amber waiting,
// red overdue, grey not started), as version 59's plan table shows it.
function sh6Tag(st, text=''){
  const [tone,k] = sh6Tone[st] || sh6Tone.idle;
  // Returned shares amber with To sign off; its own glyph (a ring with a dot) tells the two apart.
  return `<span class="tag st ${tone}" data-k="${k}">${st === 'returned' ? v6Glyph(st) : ''}${text || v6StateName(st)}</span>`;
}
// A list of names in the reader's language.
function sh6Sep(){return window.I18N?.lang?.() === 'en' ? ', ' : '、';}
// A merged flow's codes: the first, then how many more ("41.2.1 另 1 项").
function sh6CodeMore(row){return row.codes.length > 1 ? `另 ${row.codes.length - 1} 项` : '';}
// The phase weight, said once and muted; the full sentence in its title.
function sh6WeightTag(title, share){return `<small class="sh6-wt" title="${esc(`${title}占项目进度的 ${share}%`)}">权重 ${share}%</small>`;}
function sh6LateDays(due){return due ? Math.max(1, deskGanttDayGap(due, todayDate())) : 0;}
function sh6UpKey(pid, row, key){return `${pid}:${row.key}:${key}`;}
// A phase's figure, as on the Workflow and the Projects page: whole percent rounded down, said to be weighted; a
// phase that is through is quiet grey text with a check.
function sh6Bar(percent, through=false){
  // v60-model.js gives 100 only when every step is closed, so a full phase is through (round five, one rule for all).
  const v = v6Pct(percent);
  // Version 59's phase figure: a 110 px bar and the percentage in bold beside it; weighting is said in the title.
  // A phase whose steps are all closed is through, whatever the weighted figure says (V2's figure can stop short).
  const w = v >= 100 || through ? 100 : v;
  return `<span class="pg fp-ph-bar${w >= 100 ? ' is-done' : ''}" role="img" aria-label="进度 ${w}%"><i style="width:${w}%"></i></span><b class="sh6-pct" title="${esc('进度按各步骤的权重计算')}">${w}%</b>`;
}
// Round six, message 10: the phase row carries the same count badge and bar as the Workflow's phase head
// (v60-plan.js pl6PhCount), counted on the whole plan, not on the rows the filters leave.
function sh6PhFig(p, ph){
  const m = typeof pl6Trim === 'function' ? pl6Trim(sh6Index(p).m) : sh6Index(p).m, whole = m?.phases.find(x => x.key === ph.key);
  return whole && typeof pl6PhCount === 'function' ? pl6PhCount(p, whole) : sh6Bar(ph.percent, ph.steps.every(step => step.state === 'done' || step.state === 'waived'));
}
function sh6Range(start, due){
  if(!start && !due) return '<span class="fp-none">未排期</span>';
  return `<span class="fp-range"><span>${start ? sh6Day(start) : '<span class="fp-none">未定</span>'}</span><i aria-hidden="true">–</i><span>${due ? sh6Day(due) : '<span class="fp-none">未定</span>'}</span></span>`;
}

/* ---------- 5. "按步骤": version 59's plan table ---------- */
// Phase, step, designer, WBS flow. Every leaf is one row's share of one step.
function sh6Tree(p, rows, ui){
  const hideDone = pl6Opt('done'), m = typeof pl6Trim === 'function' ? pl6Trim(sh6Index(p).m) : sh6Index(p).m;
  return [['preparation','设计准备',prepCards], ['production','设计生产',productionCards]].map(([phase, title, cards], index) => {
    const steps = cards.map(([key,label]) => {
      const people = new Map();
      for(const row of rows){
        const n = row.nodes[key];
        if(!n || (ui.st && !sh6Is(p, row, key, ui.st))) continue;
        if(hideDone && ['done','waived'].includes(sh6State(p, row, key))) continue;
        const id = n.owner || 0;
        if(!people.has(id)) people.set(id, {id, leaves:[]});
        people.get(id).leaves.push({row, key, n, state:sh6State(p, row, key), start:n.dates.start_at || '', due:n.dates.due_at || '', files:sh6FileIds(n).size, ids:sh6FileIds(n)});
      }
      const list = [...people.values()].map(who => ({...who, trade:who.leaves[0].row.trade || member(who.id)?.team || '其他', ...sh6Sum(key, who.leaves)}))
        .sort((a,b) => (a.id === 0) - (b.id === 0) || a.trade.localeCompare(b.trade, 'zh') || memberName(a.id).localeCompare(memberName(b.id), 'zh'));
      // Designers only: WBS flows with nobody on them are a row of their own, not a designer (the step window counts the same way).
      const named = list.filter(who => who.id);
      return {key, label, people:list, ...sh6Sum(key, list.flatMap(who => who.leaves)), done:named.filter(who => who.state === 'done' || who.state === 'waived').length, total:named.length};
    }).filter(step => step.people.length);
    const ph = m?.phases.find(x => x.key === phase);
    return {key:phase, no:index + 1, title, total:ph?.total ?? 0, done:ph?.done ?? 0, share:ph?.share ?? cards.reduce((sum,[key]) => sum + assignmentProgressCategories.find(([k]) => k === key)[2], 0), percent:ph?.percent ?? 0, steps};
  }).filter(ph => ph.steps.length);
}
// A step of one row that should have started by its plan and has not (the amber "Should have started" of every plan view).
function sh6LateStart(p, row, key){
  const n = row.nodes[key], start = n?.dates?.start_at || '';
  return Boolean(n) && p.status !== 'closed' && !n.locked && Boolean(start) && start < todayDate() && sh6State(p, row, key) === 'idle';
}
// The files of one step of one row, by card: a card linked to several WBS items of a merged flow, or to several
// rows, is one file. A released edition of a card already listed is not another file.
function sh6FileIds(n){
  return new Set([...(n.files || []).map(f => `c${f.id}`), ...(n.released || []).map(f => f.id != null ? `c${f.id}` : `r${f.filename || ''}`)]);
}
function sh6Sum(key, leaves){
  const starts = leaves.map(x => x.start).filter(Boolean).sort(), dues = leaves.map(x => x.due).filter(Boolean).sort();
  // One file is counted once, however many WBS items it serves (as Project files counts it).
  const ids = new Set(leaves.flatMap(x => x.ids ? [...x.ids] : [])), files = ids.size;
  return {ids, state:sh6Merge(leaves.map(x => x.state)), start:starts[0] || '', due:dues.at(-1) || '', files, late:leaves.filter(x => x.state === 'late').length};
}
// wkStatusCell: one control per cell. The viewer's own action when the step waits for them, a status control
// where V2 lets the person set the state (DFMEA can be waived by its designer), else the state.
function sh6StatusCell(p, o){
  const s = o.sum, leaf = o.leaf, n = leaf?.n;
  if(n && n.pending?.handler_id === state.user.id && n.pending.stage !== 'returned' && p.status !== 'closed')
    return `<span class="xs-stbox"><button type="button" class="button compact primary" data-action="view-sh6-step" data-id="${esc(o.rid)}" title="${esc(stageLabel(n.pending))}">审签</button></span>`;
  if(n && sh6CanWaive(p, n) && ['idle','progress','waived'].includes(s.state)){
    const opts = s.state === 'waived' ? [['waived','已免做'],['need','改为需要做']] : [[s.state, v6StateName(s.state)],['waived','免做（非必要流程）']];
    return `<span class="xs-stbox"><select class="xs-status is-${s.state === 'progress' ? 'active' : 'todo'}" data-sh6-dfmea="${p.id}" data-fk="st:${esc(o.rid)}" aria-label="状态">${opts.map(([v,l]) => option(v, l, s.state)).join('')}</select></span>`;
  }
  if(s.state === 'idle' && s.start && s.start < todayDate() && p.status !== 'closed' && !(n && n.locked))
    return `<span class="xs-stbox"><span class="v6-chip is-soon sh6-ls" title="${esc(`计划开始 ${s.start}`)}">延迟开始 ${sh6Day(s.start).replace(/-/g, '\u2011')}</span></span>`;
  const text = s.state === 'late' && leaf ? `逾期 ${sh6LateDays(leaf.due)} 天` : '';
  const holder = n && s.state === 'review' && n.pending?.handler_id ? member(n.pending.handler_id) : null;
  if(holder) return `<span class="xs-stbox is-stack">${sh6Tag(s.state)}<span class="fp-wait" title="${esc(`等${holder.name}审签`)}">在 ${esc(holder.name)} 手上</span></span>`;
  // Round six: a finished step steps back, its status quiet text beside the check the row already shows.
  if(s.state === 'done' && !text) return `<span class="xs-stbox"><span class="tag st green">${v6StateName('done')}</span></span>`;
  return `<span class="xs-stbox">${sh6Tag(s.state, text)}</span>`;
}
// wkMeta: what the row carries besides its files. Here the checklist, when the step has one of its own.
function sh6Meta(p, o, data){
  if(!o.leaf) return '';
  const checks = sh6Checks(p, o.leaf.row, o.leaf.key, data);
  if(!checks.typed && !checks.own.length) return '';
  const bad = checks.late && !['done','waived'].includes(o.sum.state);
  return `<span class="xs-m${bad ? ' is-bad' : ''}" title="${esc(`检查项：已完成 ${checks.done}，一共 ${checks.total}${bad ? `；${checks.late} 个已过计划日期` : ''}`)}">${icon('list')}<b>${checks.done}/${checks.total}</b></span>`;
}
// wkSheetRow, with desk.js's short dates over the date inputs.
function sh6StepRow(p, d, ui, o){
  ui.map.set(o.rid, o);
  const s = o.sum, leaf = o.leaf, row = leaf?.row, n = leaf?.n, data = row ? d.rows[row.key] : null, late = s.state === 'late';
  const cls = s.state === 'done' ? 'done' : s.state === 'waived' ? 'skipped' : s.state === 'idle' ? 'todo' : 'active';
  const twist = o.expandable ? `<button type="button" class="xs-x sh6-x" data-action="view-sh6-twist" data-id="${esc(o.rid)}" aria-expanded="${o.open}" aria-label="${o.open ? '收起' : '展开'}" title="${o.open ? '收起' : '展开'}">${icon('chevron')}</button>` : '<span class="sh6-x" aria-hidden="true"></span>';
  // The line under a name: one or more short facts, each its own text (so each is translated), joined by a dot.
  const smalls = (Array.isArray(o.small) ? o.small : [o.small]).filter(Boolean);
  const full = [o.step.label, o.title !== o.step.label ? o.title : '', ...smalls].filter(Boolean).join(' · ');
  const title = `<button type="button" class="xs-title${o.same ? ' sh6-same' : ''}" data-action="view-sh6-step" data-id="${esc(o.rid)}" title="${esc(full)}"><strong${o.same ? ' class="sh6-sr"' : ''}>${esc(o.title)}</strong>${smalls.length ? `<small class="sh6-sm">${smalls.map(x => `<span>${esc(x)}</span>`).join('')}</small>` : ''}</button>`;
  const count = o.count ? `<span class="fp-count" title="${esc(o.countTip)}">${o.count}</span>` : '';
  // A step over several designers names only those who still have work on it; when all are through, how many.
  const still = o.people ? o.people.filter(who => who.id && !['done','waived'].includes(who.state)) : [];
  const owner = o.flow ? '' : o.ids
    ? (!o.ids.length ? '<span class="fp-none">待分配</span>' : still.length
      ? `<span class="sh6-still" title="${esc(`未完成：${still.map(who => memberName(who.id)).join(sh6Sep())}`)}">${v6Faces(still.map(who => who.id), 3)}</span>`
      : `<span class="sh6-still is-done" title="${esc(`已完成：${o.ids.filter(Boolean).map(memberName).join(sh6Sep())}`)}">${v6Faces(o.ids.filter(Boolean), 3)}</span>`)
    : o.level ? sh6Face(o.owner) : sh6Who(o.owner);
  const canDate = Boolean(row) && sh6CanDate(p);
  const date = name => {
    const v = leaf ? n.dates[name] || '' : s[name === 'start_at' ? 'start' : 'due'];
    if(!v && row && !row.wbs && pl6Hidden(p, row.owner)) return `<span class="xs-ro fp-none" title="${esc(pl6HiddenTip)}">不显示</span>`;
    if(!canDate) return `<span class="xs-ro" title="${esc(v)}">${v ? sh6Day(v) : '<span class="fp-none">未排期</span>'}</span>`;
    return `<span class="dk-dwrap"><span class="dk-dshow${v ? '' : ' is-none'}" aria-hidden="true">${v ? sh6Day(v) : '未排期'}</span><input type="date" class="xs-date" value="${esc(v)}" data-xs="${name}" data-sh6-date="${esc(`${row.key}:${leaf.key}`)}" data-fk="${esc(`d:${o.rid}:${name}`)}" aria-label="${name === 'start_at' ? '计划开始' : '计划完成'}"></span>`;
  };
  const up = row && sh6.up.get(sh6UpKey(p.id, row, leaf.key));
  const filesTip = leaf ? `文件 ${s.files} 个，点开看文件和检查项` : `文件 ${s.files} 个`;
  const files = up ? `<span class="sh6-prog" role="status" title="${esc(up.name)}"><span class="pg"><i style="width:${up.pct}%"></i></span></span>`
    : `<button type="button" class="sh6-n${s.files ? '' : ' is-none'}" data-action="${leaf && row ? 'view-sh6-pop' : 'view-sh6-twist'}" data-id="${esc(o.rid)}" title="${esc(filesTip)}" aria-label="${esc(filesTip)}"><span class="xs-m">${icon('file')}${s.files ? `<b>${s.files}</b>` : ''}</span></button>`;
  // The remark of this step of this row; a row that sums several designers or flows has none of its own.
  const field = leaf && row ? `note_${leaf.key}` : '', text = field ? data?.values?.[field] ?? '' : '';
  const remark = !ui.remarks ? null : !data || !field ? '' : sh6CanField(data, field) && !d.closed
    ? `<input type="text" class="xs-rmk" maxlength="300" value="${esc(text)}" data-sh6-rmk="${esc(row.key)}" data-field="${field}" data-fk="${esc(`r:${o.rid}`)}" aria-label="备注" placeholder="备注" title="${esc(text)}">`
    : `<span class="xs-ro" title="${esc(text)}">${esc(text)}</span>`;
  const more = `<button type="button" class="button icon compact" data-action="view-sh6-menu" data-id="${esc(o.rid)}" data-menu-at="${esc(o.rid)}" aria-haspopup="menu" aria-label="更多操作" title="更多操作">${icon('more')}</button>`;
  const at = leaf && row ? ` data-at="${esc(`${row.key}:${leaf.key}`)}"` : '';
  const on = row && sh6.panel?.row === row.key && sh6.panel.pid === p.id ? ' is-open' : '';
  return `<tr class="xs-r${o.level ? ' is-sub' : ''}${o.level > 1 ? ' sh6-l3' : ''} is-${cls}${late ? ' is-late' : ''}${on}" data-rid="${esc(o.rid)}"${row ? ` data-leaf="${esc(row.key)}"` : ''}>
    <td class="xs-name"><span class="xs-nm">${twist}${v6Glyph(s.state)}${title}${count}<span class="xs-meta">${sh6Meta(p, o, data)}</span></span></td>
    <td class="xs-own">${owner}</td><td class="xs-d">${date('start_at')}</td><td class="xs-d">${date('due_at')}</td>
    <td class="xs-st">${sh6StatusCell(p, o)}</td><td class="sh6-fl"${at}>${files}</td>
    ${remark === null ? '' : `<td class="xs-rm">${remark}</td>`}<td class="xs-act">${more}</td></tr>`;
}
// A designer's row under a step is named by their trade; the next designers of the same trade leave it to the first.
function sh6PersonRows(p, d, ui, step, who, level, all, same=false){
  const rid = `p:${step.key}:${who.id}`, many = who.leaves.length > 1, open = many && (all || ui.open.has(rid));
  const done = who.leaves.filter(x => x.state === 'done' || x.state === 'waived').length, one = who.leaves[0];
  const wbs = who.leaves.filter(x => x.row.wbs).length;
  const head = sh6StepRow(p, d, ui, {rid, level, step, sum:many ? who : one, owner:who.id, expandable:many, open, leaf:many ? null : one,
    title:level ? pl6Name(who.id) : step.label, small:!level ? '' : [String(who.trade || '').replace(/设计$/, ''), wbs ? `${wbs} 条 WBS 流程` : pl6Hidden(p, who.id) ? '其他团队' : p.wbs?.rows?.length ? '无 WBS' : ''].filter(Boolean),
    count:many && !level && done < who.leaves.length ? `${done}/${who.leaves.length}` : '', countTip:`已完成 ${done} 条 WBS 流程，一共 ${who.leaves.length} 条`});
  if(!open) return head;
  return head + who.leaves.map(leaf => sh6StepRow(p, d, ui, {rid:`f:${step.key}:${leaf.row.key}`, level:level + 1, step, sum:leaf, leaf, flow:true, owner:who.id,
    title:leaf.row.codes[0] || leaf.row.code || '无 WBS', small:[sh6CodeMore(leaf.row), leaf.row.product].filter(Boolean)})).join('');
}
// wkSheet
function sh6StepSheet(p, d, ui, rows, filtered){
  const tree = sh6Tree(p, rows, ui);
  ui.map = new Map();
  // The remarks column shows once a step has a remark; until then a remark is added in the step's pop-over.
  ui.remarks = Object.values(d.rows).some(r => Object.entries(r.values || {}).some(([k, v]) => k.startsWith('note_') && !sh6Empty(v)));
  if(ui.open == null){
    // The step the project is on starts opened, so the people working now are in view.
    const now = (typeof pl6Trim === 'function' ? pl6Trim(sh6Index(p).m) : sh6Index(p).m)?.current?.step;
    ui.open = new Set(now ? [`s:${now.key}`] : []);
  }
  // Lark Base and Notion name every field with an icon for its type: the header reads faster and looks deliberate.
  const th = (cls, rz, ico, label, tip = '') => `<th class="${cls}" data-rz="${rz}"${tip ? ` title="${tip}"` : ''}><span class="sh6-th">${icon(ico)}<span>${label}</span></span></th>`;
  const head = `<thead><tr>${th('xs-name', 'name', 'list', '步骤')}${th('xs-own', 'own', 'user', '负责人')}${th('xs-d', 'start', 'calendar', '开始', '计划开始')}${th('xs-d', 'due', 'calendar', '完成日', '计划完成')}${th('xs-st', 'st', 'status', '状态')}${th('sh6-fl', 'files', 'clip', '文件')}${ui.remarks ? th('xs-rm', 'rm', 'comment', '备注') : ''}<th class="xs-act" aria-label="更多操作"></th></tr></thead>`;
  const body = tree.map(ph => {
    // The phase head folds its steps (the same fold as Workflow and Gantt, v60-plan.js pl6PhFold).
    const html = pl6PhFolded(p, ph) ? '' : ph.steps.map(step => {
      if(step.people.length === 1) return sh6PersonRows(p, d, ui, step, step.people[0], 0, filtered);
      const rid = `s:${step.key}`, open = filtered || ui.open.has(rid);
      return sh6StepRow(p, d, ui, {rid, level:0, step, sum:step, ids:step.people.map(who => who.id), people:step.people, expandable:true, open, title:step.label, count:step.done < step.total ? `${step.done}/${step.total}` : '', countTip:`已完成 ${step.done} 人，一共 ${step.total} 人`})
        + (open ? step.people.map(who => sh6PersonRows(p, d, ui, step, who, 1, filtered)).join('') : '');
    }).join('');
    // The phase's figure stands in the Status column, so every phase says where it stands in the same place.
    return `<tr class="xs-ph"><th colspan="4"><span class="xs-ph-in"><span class="fp-ph-no">${ph.no}</span>${pl6PhFold(p, ph)}${sh6WeightTag(ph.title, ph.share)}</span></th><th colspan="${ui.remarks ? 4 : 3}" class="sh6-phfig"><span class="xs-ph-in">${sh6PhFig(p, ph)}</span></th></tr>${html}`;
  }).join('');
  return `<div class="xs-scroll sh6-box" tabindex="0" role="region" aria-label="计划表"><table class="xs-t sh6-st${ui.remarks ? '' : ' sh6-normk'}" data-rz-key="${ui.remarks ? 'sh6RzSteps' : 'sh6RzSteps7'}"><colgroup><col class="xs-c-name"><col class="xs-c-own"><col class="xs-c-d"><col class="xs-c-d"><col class="xs-c-st"><col class="sh6-c-fl">${ui.remarks ? '<col class="xs-c-rm">' : ''}<col class="xs-c-act"></colgroup>${head}<tbody>${body}</tbody></table></div>`;
}

/* ---------- 6. "按 WBS": the Excel format ---------- */
function sh6StepCell(p, row, col, data, attrs){
  const n = row.nodes[col.key];
  if(!n) return `<td ${attrs}></td>`;
  const st = sh6State(p, row, col.key), due = n.dates.due_at || '', notes = sh6Flag(p, row, col.key, data, st);
  const ls = sh6LateStart(p, row, col.key), lsTip = ls ? ` · 应于 ${n.dates.start_at} 开始，还没有开始` : '';
  const tip = `${col.label} · ${v6StateName(st)} · 计划完成 ${due || '未排期'}${lsTip} · 文件 ${n.count} 个${notes.length ? ` · ${notes.join('；')}` : ''}`;
  const up = sh6.up.get(sh6UpKey(p.id, row, col.key));
  const inner = up ? `<span class="sh6-prog" role="status" title="${esc(up.name)}"><span class="pg"><i style="width:${up.pct}%"></i></span></span>`
    : due ? `<span class="sh6-d${st === 'late' ? ' is-late' : st === 'returned' ? ' is-back' : ls ? ' is-ls' : ''}">${due.slice(5)}</span>` : '';
  return `<td ${attrs} title="${esc(tip)}"><span class="sh6-cell v6-cell is-${ls ? 'idle sh6-is-ls' : st}">${ls ? '<i class="st-ico sh6-lsi" aria-hidden="true"></i>' : v6Glyph(st)}${inner}</span>${notes.length ? '<i class="sh6-flag" aria-hidden="true"></i>' : ''}</td>`;
}
function sh6TotalCell(p, row, col, attrs){
  const d = row.plan[col.node] || {};
  const tip = `${col.label} · 计划开始 ${d.start_at || '未排期'} · 计划完成 ${d.due_at || '未排期'}`;
  return `<td ${attrs} title="${esc(tip)}"><span class="xs-ro">${d.start_at || d.due_at ? sh6Range(d.start_at, d.due_at) : `<span class="fp-none">未排期</span>`}</span></td>`;
}
function sh6FieldText(type, value){
  if(value == null || value === '') return '';
  if(type === 'bool') return value ? '是' : '否';
  if(type === 'percent') return `${value}%`;
  if(type === 'number' || type === 'integer') return Number(value).toLocaleString('en-US', {maximumFractionDigits:2});
  if(type === 'person'){const ref = /^@(\d+)$/.exec(value); return ref ? memberName(Number(ref[1])) : value;}
  if(type === 'date') return sh6Day(value);
  return String(value);
}
function sh6FieldInner(col, value, mixed=false){
  const text = sh6FieldText(col.type, value), tip = col.type === 'date' ? value || '' : text;
  const mark = mixed ? '<i class="sh6-mix" role="img" title="合并的 WBS 在这一列的内容不同，这里显示第一个 WBS 的内容。" aria-label="合并的 WBS 在这一列的内容不同，这里显示第一个 WBS 的内容。"></i>' : '';
  return `${text ? `<span class="xs-ro" title="${esc(tip)}">${esc(text)}</span>` : ''}${mark}`;
}
// One field cell of the WBS arrangement. Project information shows the project's value and is edited in its own
// panel; an automatic field is worked out; a field of another trade is not filled on this row.
function sh6FieldCell(p, d, row, col, base){
  const data = d.rows[row.key], m = sh6F(d, col.key);
  if(m && !sh6Applies(d, row, col.key)) return `<td ${base} is-na" title="${esc(`${row.trade || '这一专业'}不填这一项`)}"></td>`;
  const value = sh6Val(p, d, row, col.key), can = !d.closed && !sh6IsInfo(d, col.key) && !sh6IsAuto(d, col.key) && sh6CanField(data, col.key);
  // In "待我填写" a cell the viewer owes is marked by its frame, not by the same words on every row.
  const owe = sh6Ui(p.id).mine && sh6Empty(value) && sh6Owed(p, d, row).includes(col.key) ? '<span class="sh6-sr">待填写</span>' : '';
  return `<td ${base}${can ? ' can-edit' : ''}${owe ? ' is-owe' : ''}${sh6IsInfo(d, col.key) ? ' is-info' : ''}${sh6IsAuto(d, col.key) ? ' is-auto' : ''}">${owe || sh6FieldInner(col, value, Boolean(data?.mixed?.includes(col.key)))}</td>`;
}
const sh6HistButton = () => `<button type="button" class="sh6-hist-btn" data-action="view-sh6-hist" tabindex="-1" aria-label="修改记录" title="修改记录">${icon('clock')}</button>`;
// The corner of a selected cell: drag it down the column to copy the value, as in Excel.
const sh6FillHandle = () => '<i class="sh6-fill" aria-hidden="true" title="向下拖动，把这一格的内容填到下面的行"></i>';
// Redraws one field wherever it shows (the WBS cells, the remarks of the step rows, the row panel), so a save
// never rebuilds the table under the pointer.
function sh6FieldRefresh(root, rowKey, field){
  const p = project(Number(root.dataset.project)), d = sh6.data.get(p?.id), col = sh6ExtraCols(d).find(c => c.key === field);
  if(!d) return;
  if(field.startsWith('note_')){
    const data = d.rows[rowKey];
    for(const input of root.querySelectorAll(`input[data-sh6-rmk][data-field="${field}"]`)) if(d.rows[input.dataset.sh6Rmk] === data && input !== document.activeElement){input.value = data.values[field] ?? ''; input.title = input.value; input.dataset.was = input.value;}
    return;
  }
  if(col){
    // Project information is one value for every row.
    const keys = rowKey === SH6_PROJECT_ROW ? [...root.querySelectorAll(`tr[data-row] > [data-col="${field}"]`)].map(td => td.parentElement.dataset.row) : [rowKey];
    const model = sh6Model(p);
    for(const key of keys){
      const cell = sh6Cell(root, key, field), row = model.rows.find(r => r.key === key);
      if(!cell || !row || cell.querySelector('.sh6-ed')) continue;
      cell.innerHTML = sh6FieldInner(col, sh6Val(p, d, row, field), Boolean(d.rows[key]?.mixed?.includes(field))) + (cell.classList.contains('is-sel') ? sh6CellTools(cell) : '');
    }
  }
  sh6PanelField(rowKey, field);
  sh6SyncTools(root);
}
function sh6CellTools(cell){return (cell.classList.contains('is-field') ? sh6HistButton() : '') + (cell.classList.contains('can-edit') ? sh6FillHandle() : '');}
function sh6CalRange(rows){
  const dates = rows.flatMap(r => [...Object.values(r.nodes).flatMap(n => [n.dates.start_at, n.dates.due_at]), ...['preparation_total','production_total'].flatMap(k => [r.plan[k]?.start_at, r.plan[k]?.due_at])]).filter(Boolean).sort();
  if(!dates.length) return null;
  const first = deskGanttShift(dates[0], 0), start = deskGanttShift(first, -((first.getUTCDay() + 6) % 7));
  const days = Math.ceil((deskGanttDayGap(start, dates.at(-1)) + 1) / 7) * 7;
  return {min:deskGanttDateKey(start), days:Math.min(days, 420), cut:days > 420};
}
function sh6CalHead(range){
  const today = todayDate();
  let weeks = '', days = '';
  for(let i = 0; i < range.days; i++){
    const date = deskGanttShift(range.min, i), key = deskGanttDateKey(date), off = date.getUTCDay() === 0 || date.getUTCDay() === 6;
    if(i % 7 === 0) weeks += `<span style="width:${7 * SH6_DAY}px" title="${key}">${key.slice(5)}</span>`;
    days += `<i class="${off ? 'is-off' : ''}${key === today ? ' is-today' : ''}" title="${key}">${date.getUTCDate()}</i>`;
  }
  return `<div class="sh6-cal-head" style="width:${range.days * SH6_DAY}px"><div class="sh6-cal-weeks">${weeks}</div><div class="sh6-cal-days">${days}</div></div>`;
}
function sh6CalCell(p, row, range){
  const x = date => deskGanttDayGap(range.min, date) * SH6_DAY, inside = date => date && x(date) >= 0 && x(date) < range.days * SH6_DAY;
  const bar = (node, label, keys) => {
    const d = row.plan[node] || {}, from = d.start_at || d.due_at, to = d.due_at || d.start_at;
    if(!from || !inside(from)) return '';
    const kind = sh6Merge(keys.map(([key]) => row.nodes[key] ? sh6State(p, row, key) : null).filter(Boolean));
    const width = Math.min((deskGanttDayGap(from, to) + 1) * SH6_DAY, range.days * SH6_DAY - x(from));
    return `<span class="sh6-bar is-${kind}" style="left:${x(from)}px;width:${width}px" title="${label}，${from} 至 ${to}"><b>${label}</b></span>`;
  };
  const marks = Object.values(row.nodes).filter(n => inside(n.dates.due_at)).map(n => {
    const st = sh6State(p, row, n.key);
    return `<i class="sh6-mark is-${st}" style="left:${x(n.dates.due_at) + SH6_DAY / 2 - 4}px" title="${esc(n.label)} · 计划完成 ${n.dates.due_at} · ${v6StateName(st)}"></i>`;
  }).join('');
  const today = inside(todayDate()) ? `<i class="sh6-now" style="left:${x(todayDate())}px"></i>` : '';
  return `<td class="sh6-cal"><div class="sh6-cal-row" style="width:${range.days * SH6_DAY}px">${today}${bar('preparation_total','设计准备',prepCards)}${bar('production_total','设计生产',productionCards)}${marks}</div></td>`;
}
// The columns the WBS arrangement shows after the identity: the nine steps and the chosen set, or, while "待我填写"
// is on, only the fields the viewer owes on the rows shown.
function sh6WbsCols(p, d, ui, rows){
  if(!ui.mine) return {steps:sh6StepCols(), extras:sh6ShownExtras(d)};
  // The same for the columns: a field the person has just filled stays as a column, showing its value.
  ui.keepCols ??= new Set();
  for(const key of rows.flatMap(r => sh6Owed(p, d, r))) ui.keepCols.add(key);
  return {steps:[], extras:sh6ExtraCols(d).filter(c => ui.keepCols.has(c.key))};
}
function sh6HeadTip(d, c){
  const m = sh6F(d, c.key);
  if(!m) return c.label;
  if(m.source === 'auto') return `${c.label} · 自动：${m.from || '由系统计算'}`;
  return m.level === 'project' ? `${c.label} · 项目信息，全项目一个值 · 填写人：${m.who} · ${m.when}` : `${c.label} · 填写人：${m.who} · ${m.when}`;
}
function sh6WbsSheet(p, d, ui, model, groups){
  const shownRows = groups.flatMap(g => g.rows), {steps, extras} = sh6WbsCols(p, d, ui, shownRows), cols = [...steps, ...extras], folded = sh6Folded(p.id);
  const calendar = Boolean(uiPref('sh6cal')) && !ui.mine, range = calendar ? sh6CalRange(shownRows) : null;
  const share = cards => cards.reduce((n,[key]) => n + assignmentProgressCategories.find(([k]) => k === key)[2], 0);
  const frozen = model.wbs ? SH6_K : [SH6_K[2]], calWidth = calendar ? (range ? range.days * SH6_DAY : 120) : 0;
  const wide = extras.length > 0 || calendar || !steps.length;
  const fixed = SH6_PICK + frozen.reduce((a,b) => a + b, 0) + SH6_ACT, width = fixed + steps.length * SH6_STEP + extras.reduce((n,c) => n + c.w, 0) + calWidth;
  const ids = model.wbs ? ['code','product','who'] : ['who'], kinds = model.wbs ? ['sh6-k1','sh6-k2','sh6-k3'] : ['sh6-k3'];
  // Two header rows. The second holds one cell per column (the column widths, the resize grips, the labels); the
  // first holds the two phase groups over the steps and is blank elsewhere.
  const colgroup = `<col>${frozen.map(() => '<col>').join('')}${cols.map(() => '<col>').join('')}${calendar ? '<col>' : ''}<col>`;
  const blank = cls => `<th class="sh6-h0 ${cls}" aria-hidden="true"></th>`;
  const group = (title, cards) => `<th colspan="${cards.length}" scope="colgroup" class="sh6-hg" title="${esc(`${title}占项目进度的 ${share(cards)}%`)}"><span class="sh6-hg-in"><strong>${title}</strong></span></th>`;
  const top = blank('sh6-k0') + kinds.map(blank).join('') + (steps.length ? group('设计准备', prepCards) + group('设计生产', productionCards) : '')
    + extras.map(() => blank('is-x')).join('') + (calendar ? blank('sh6-calh0') : '') + blank('sh6-ka');
  const visibleKeys = groups.filter(g => !folded.has(g.id)).flatMap(g => g.rows.map(r => r.key));
  const picked = visibleKeys.filter(k => ui.picked.has(k)).length;
  const all = `<th scope="col" class="sh6-k0" data-rz="pick" style="width:${SH6_PICK}px"><label class="sh6-pick" title="选择显示的全部行"><input type="checkbox" data-sh6-pickall${picked && picked === visibleKeys.length ? ' checked' : ''}${picked && picked < visibleKeys.length ? ' data-mixed' : ''} aria-label="选择显示的全部行"></label></th>`;
  const label = {code:'WBS 编号', product:'品名', who:'设计人'};
  const low = all + ids.map((id, i) => `<th scope="col" class="${kinds[i]}" data-rz="${id}" style="width:${frozen[i]}px"><span>${label[id]}</span></th>`).join('')
    + steps.map(c => `<th scope="col" class="sh6-hs" data-rz="${c.key}" title="${esc(c.label + (sh6Excel[c.key] ? ` · Excel：${sh6Excel[c.key]}` : ''))}"${wide ? ` style="width:${SH6_STEP}px"` : ''}><span>${c.short}</span></th>`).join('')
    + extras.map(c => {
      const m = sh6F(d, c.key), mark = m?.source === 'auto' ? '<small class="sh6-hm">自动</small>' : m?.level === 'project' ? '<small class="sh6-hm">项目</small>' : '';
      if(c.own) return `<th scope="col" class="sh6-h is-field is-${c.type} is-own" data-rz="${c.key}" style="width:${c.w}px"><span class="sh6-hl"><span title="${c.label}">${c.label}</span>${c.manage && !d.closed ? `<button type="button" class="sh6-ofx" data-action="view-sh6-ofmenu" data-id="${c.key}" aria-label="字段设置" title="字段设置">${icon('more')}</button>` : ''}</span></th>`;
      return `<th scope="col" class="sh6-h is-${c.kind}${c.type ? ' is-' + c.type : ''}" data-rz="${c.key}" style="width:${c.w}px" title="${esc(c.kind === 'field' ? sh6HeadTip(d, c) : c.label)}"><span class="sh6-hl"><span>${c.label}</span>${mark}</span></th>`;
    }).join('')
    + (calendar ? `<th class="sh6-calh" data-rz="cal" style="width:${calWidth}px">${range ? sh6CalHead(range) : '<span>未排期</span>'}</th>` : '') + (d.add && !d.closed && !ui.mine ? `<th class="xs-act sh6-ka" style="width:${SH6_ACT}px"><button type="button" class="sh6-ofadd" data-action="view-sh6-ofadd" aria-label="添加字段" title="添加字段">${icon('plus')}</button></th>` : `<th class="xs-act sh6-ka" style="width:${SH6_ACT}px" aria-label="更多操作"></th>`);
  const span = 1 + frozen.length + cols.length + (calendar ? 1 : 0) + 1;
  // Overdue steps counted as everywhere else (v6Late: one step of one WBS item, so a merged flow counts each of its
  // items), so the groups add up to the figure on the header, Home and the Gantt.
  const lateNodes = v6Late(p).nodes;
  const body = groups.map(g => {
    const shut = folded.has(g.id), late = lateNodes.filter(nd => g.rows.some(r => (r.codes.length ? r.codes.includes(nd.code) : !nd.code) && Number(r.nodes[nd.key]?.owner || 0) === Number(nd.owner || 0))).length;
    const head = `<tr class="xs-ph sh6-g"><th colspan="${span}" scope="rowgroup"><span class="xs-ph-in"><button type="button" class="xs-x sh6-x" data-action="view-sh6-fold" data-id="${g.id}" aria-expanded="${!shut}" aria-label="${shut ? '展开' : '收起'}" title="${shut ? '展开' : '收起'}">${icon('chevron')}</button><strong>${esc(g.trade || '其他')}</strong>${g.open ? '<small>待分配</small>' : g.lead ? sh6Who(g.lead, `组长 ${memberName(g.lead)}`) : '<small>未设组长</small>'}<small>${g.rows.length} 行</small>${late ? `<b class="v6-pill is-red sh6-late" title="每个 WBS 的每一步算一个；合并的流程按其中的 WBS 个数计">${late} 逾期</b>` : ''}</span></th></tr>`;
    if(shut) return head;
    return head + g.rows.map(row => {
      const cells = cols.map(c => {
        const sel = ui.sel && ui.sel.c === c.key && sh6InSel(ui, row.key) ? ' is-sel' : '';
        const base = `data-col="${c.key}" data-at="${esc(`${row.key}:${c.key}`)}" class="sh6-c is-${c.kind}${c.type ? ' is-' + c.type : ''}${sel}`;
        if(c.kind === 'step') return sh6StepCell(p, row, c, d.rows[row.key], `${base}"`);
        if(c.kind === 'total') return sh6TotalCell(p, row, c, `${base}"`);
        if(c.kind === 'progress') return `<td ${base}">${row.progress == null ? '' : `<span class="sh6-pg"><span class="pg"><i style="width:${Math.min(100, row.progress)}%"></i></span><b>${row.progress}%</b></span>`}</td>`;
        return sh6FieldCell(p, d, row, c, base);
      }).join('');
      const open = `data-action="view-sh6-row" data-id="${esc(row.key)}"`, tip = '打开这一行';
      const merged = row.merged > 1 ? `<small class="sh6-more" title="${esc(`${row.merged} 个 WBS 合并为一条流程：${row.codes.join(sh6Sep())}`)}">${sh6CodeMore(row)}</small>` : '';
      const who = model.wbs ? sh6RowWho(row) : `<button type="button" class="xs-title sh6-open" ${open} title="${esc(`${memberName(row.owner)} · ${tip}`)}">${sh6RowWho(row)}</button>`;
      // A designer of the project who holds no WBS item there has a row of their own, without a code.
      const code = row.codes.length ? `<strong>${esc(row.codes[0])}</strong>` : !row.wbs && pl6Hidden(p, row.owner) ? `<span class="fp-none" title="${esc(pl6HiddenTip)}">其他团队</span>` : '<span class="fp-none">无 WBS</span>';
      const on = ui.picked.has(row.key);
      const pick = `<td class="sh6-k0"><label class="sh6-pick"><input type="checkbox" data-sh6-pick="${esc(row.key)}"${on ? ' checked' : ''} aria-label="${esc(`选择 ${row.code || memberName(row.owner)}`)}"></label></td>`;
      const fixedCells = pick + (model.wbs ? `<th scope="row" class="sh6-k1"><span class="sh6-code"><button type="button" class="xs-title sh6-open" ${open} title="${esc(row.codes.length ? `${row.codes.join(sh6Sep())} · ${tip}` : tip)}">${code}</button>${merged}</span></th><td class="sh6-k2"><span class="xs-ro" title="${esc(row.product)}">${esc(row.product)}</span></td>` : '') + `<td class="sh6-k3">${who}</td>`;
      const more = `<td class="xs-act sh6-ka"><button type="button" class="button icon compact" data-action="view-sh6-menu" data-id="${esc(`w:${row.key}`)}" data-menu-at="${esc(`w:${row.key}`)}" aria-haspopup="menu" aria-label="更多操作" title="更多操作">${icon('more')}</button></td>`;
      const open2 = sh6.panel?.row === row.key && sh6.panel.pid === p.id ? ' is-open' : '';
      return `<tr class="xs-r${open2}${on ? ' is-picked' : ''}" data-row="${row.key}">${fixedCells}${cells}${calendar ? (range ? sh6CalCell(p, row, range) : '<td class="sh6-cal"></td>') : ''}${more}</tr>`;
    }).join('');
  }).join('');
  const style = `--k0:${SH6_PICK}px;--k1:${model.wbs ? SH6_K[0] : 0}px;--k2:${model.wbs ? SH6_K[1] : 0}px;${wide ? `width:max(100%,${width}px)` : `min-width:${fixed + steps.length * SH6_STEP}px`}`;
  return `<div class="xs-scroll sh6-box" tabindex="0" role="region" aria-label="计划表"><table class="xs-t sh6-wt${model.wbs ? '' : ' no-wbs'}${ui.mine ? ' is-mine' : ''}" style="${style}" data-rz-key="${ui.mine ? 'sh6RzMine' : 'sh6RzWbs'}"><colgroup>${colgroup}</colgroup><thead>${steps.length ? `<tr class="sh6-h1">${top}</tr>` : ''}<tr class="sh6-h2">${low}</tr></thead><tbody>${body}</tbody></table></div>`;
}
// Whether a row is inside the selected cell range of one column (the range a fill down or Ctrl+D covers).
function sh6InSel(ui, key){
  if(!ui.sel) return false;
  if(!ui.sel.to || ui.sel.to === ui.sel.r) return ui.sel.r === key;
  const keys = ui.selKeys || [];
  const a = keys.indexOf(ui.sel.r), b = keys.indexOf(ui.sel.to), at = keys.indexOf(key);
  return at >= Math.min(a, b) && at <= Math.max(a, b);
}

/* ---------- 7. The frame: one toolbar row, the table in its box, one line at the foot ---------- */
function sh6FilterMenu(p, model, ui){
  const people = [...new Set(model.rows.flatMap(r => r.owners))].sort((a,b) => memberName(a).localeCompare(memberName(b), 'zh'));
  const trades = [...new Set(model.rows.map(r => r.trade))];
  const who = `<select class="filter" data-sh6-f="who" aria-label="按设计人筛选"><option value="">全部设计人</option>${people.map(id => option(id, memberName(id), ui.who)).join('')}${model.rows.some(r => !r.owners.length) ? option('0', '待分配', ui.who) : ''}</select>`;
  const trade = `<select class="filter" data-sh6-f="trade" aria-label="按专业筛选"><option value="">全部专业</option>${trades.map(t => option(t, t || '其他', ui.trade)).join('')}</select>`;
  const st = `<select class="filter" data-sh6-f="st" aria-label="按步骤状态筛选"><option value="">全部状态</option>${sh6States.map(key => option(key, v6StateName(key), ui.st)).join('')}</select>`;
  return `<section><h4>设计人</h4>${who}</section><section class="dp-two"><div><h4>专业</h4>${trade}</div><div><h4>步骤状态</h4>${st}</div></section><footer><button type="button" class="text-button" data-action="view-sh6-clear">清除筛选</button></footer>`;
}
function sh6ColsMenu(d){
  const pref = sh6Pref(), all = sh6ExtraCols(d).filter(c => !c.own), shown = sh6ShownExtras(d).filter(c => !c.own), on = new Set(shown.map(c => c.key));
  const sets = Object.entries(sh6Sets).map(([key,[label]]) => `<button type="button" class="dp-chip" data-action="view-sh6-set" data-id="${key}" aria-pressed="${pref.p === key}">${label}</button>`).join('')
    + (pref.p === 'own' ? '<span class="dp-chip" aria-pressed="true">自定</span>' : '');
  const line = (c, index, last) => `<li><label><input type="checkbox" data-sh6-col="${c.key}"${on.has(c.key) ? ' checked' : ''}><span title="${esc(c.label)}">${c.label}</span></label>${on.has(c.key) ? `<button type="button" class="cell-edit sh6-up-btn" data-action="view-sh6-col-up" data-id="${c.key}" aria-label="上移" title="上移"${index ? '' : ' disabled'}>${icon('down')}</button><button type="button" class="cell-edit" data-action="view-sh6-col-down" data-id="${c.key}" aria-label="下移" title="下移"${last ? ' disabled' : ''}>${icon('down')}</button>` : ''}</li>`;
  const hidden = all.filter(c => !on.has(c.key));
  return `<section><h4>列方案</h4><div class="dp-chips" role="group" aria-label="列方案">${sets}</div><p class="dp-note">九个步骤始终显示，方案在后面加上它的列。</p></section>
    <section><h4>步骤后面的列</h4><ul class="sh6-cols-all" aria-label="步骤后面的列">${shown.map((c, i) => line(c, i, i === shown.length - 1)).join('')}${hidden.map(c => line(c)).join('')}</ul></section>
    <section><div class="dp-swlist"><button type="button" class="dp-sw" role="switch" aria-checked="${Boolean(uiPref('sh6cal'))}" data-action="view-sh6-cal" title="按天显示各行的阶段和步骤日期"><span>日历列</span><i aria-hidden="true"></i></button></div></section>`;
}
function sh6Tools(p, d, ui, model){
  const mode = sh6Mode(), n = sh6FilterCount(ui);
  const seg = `<div class="seg" role="group" aria-label="表格的行">${[['wbs', model.wbs ? '按 WBS' : '按设计人'],['steps','按步骤']].map(([key,label]) => `<button type="button" data-action="view-sh6-mode" data-id="${key}" aria-pressed="${mode === key}">${label}</button>`).join('')}</div>`;
  const search = `<label class="search sh6-search">${icon('search')}<input type="search" data-sh6-f="q" value="${esc(ui.q)}" placeholder="搜索" title="搜索 WBS、品名或设计人" aria-label="搜索 WBS、品名或设计人"></label>`;
  const filter = `<details class="menu tk-filter sh6-filter"><summary class="button" title="按设计人、专业、步骤状态筛选">${icon('filter')}<span>筛选</span><b class="tk-n"${n ? '' : ' hidden'}>${n}</b></summary><div class="menu-list dp" role="group" aria-label="筛选">${sh6FilterMenu(p, model, ui)}</div></details>`;
  const owed = d ? sh6OwedRows(p, d, model).length : 0;
  // 11 December 2026 (night): "những trường thông tin như là to fill, nếu ko cần thì bỏ đi". The "To fill" switch is gone.
  const mine = '';
  const info = `<button type="button" class="button sh6-info-btn" data-action="view-sh6-info" aria-pressed="false" title="合同、项目经理、发货日期等全项目一个值的信息">${icon('contract')}<span>项目信息</span></button>`;
  const assign = canAssignWbs(p) && model.wbs && !canRootTask() ? `<a class="button sh6-assign" href="${esc(boardLink('matrix', p.id))}" title="按 WBS 分配设计人、排期和合并流程">${icon('layers')}<span>WBS 分配</span></a>` : '';
  const cols = `<details class="menu tk-display sh6-colsm"${mode === 'wbs' && !ui.mine ? '' : ' hidden'}><summary class="button" title="选择步骤后面显示的列">${icon('table')}<span>列</span><b class="tk-n"${d && sh6ShownExtras(d).filter(c => !c.own).length ? '' : ' hidden'}>${d ? sh6ShownExtras(d).filter(c => !c.own).length : 0}</b></summary><div class="menu-list dp" role="group" aria-label="列">${d ? sh6ColsMenu(d) : ''}</div></details>`;
  // V2's own import, for the people V2 lets import (administrators); everyone may export what they see.
  const out = `<details class="menu sh6-xl"><summary class="button icon" title="导入或导出 Excel 计划表" aria-label="导入或导出 Excel 计划表">${icon('more')}</summary><div class="menu-list" role="menu">${isAdmin() && model.wbs ? `<button type="button" class="menu-item" role="menuitem" data-action="view-sh6-import" title="用 Excel 计划表新增或补录 WBS">${icon('upload')}<span>导入计划表</span></button>` : ''}<button type="button" class="menu-item" role="menuitem" data-action="view-sh6-export" title="把当前的行和列导出为 Excel 文件">${icon('download')}<span>导出 Excel</span></button></div></details>`;
  return `${seg}${search}${filter}${mine}<span class="grow"></span>${info}${assign}${cols}${out}`;
}
/* Round six (message 9): version 59's shift switch and the plan's Display menu stand at the right of the plan's view
   switch, where Workflow and Gantt put theirs (v60-plan.js pl6Slot and section 8), so the three views share one place. */
function sh6Dm(root, p){
  const bar = root.closest('.design-plan')?.querySelector('.pp6-plan-bar');
  if(!bar) return;
  let slot = bar.querySelector(':scope > .pl6-slot');
  if(!slot){slot = document.createElement('div'); slot.className = 'pl6-slot'; bar.append(slot);}
  if(slot.dataset.view === 'sheet' && slot.querySelector('details[open]')) return;
  slot.dataset.project = p.id; slot.dataset.view = 'sheet';
  slot.innerHTML = `<div class="fp-tools xs-tools dk-tools"><span class="grow"></span>${pl6ShiftTog(p)}${pl6DmMenu('sheet', p, sh6Mode() === 'steps' ? v6Model(p.id) : null)}</div>`;
}
// The bar over the table while rows are selected: V2's own assignment and date calls, and one field for every row.
function sh6Bulk(p, d, ui, model){
  const rows = model.rows.filter(r => ui.picked.has(r.key));
  if(sh6Mode() !== 'wbs' || !rows.length) return '';
  const wbsOnly = rows.every(r => r.wbs), trades = new Set(rows.map(r => r.trade)), closed = p.status === 'closed';
  const why = !wbsOnly ? '所选行中有不属于 WBS 的设计人行，分配和排期只对 WBS 行。' : trades.size > 1 ? '所选行属于不同专业，请按专业分别操作。' : '';
  const short = !wbsOnly ? '只能选 WBS 行' : trades.size > 1 ? '只能选同一专业的行' : '';
  const assign = canAssignWbs(p) ? `<button type="button" class="button compact" data-action="view-sh6-bulk-assign"${why ? ` disabled title="${esc(why)}"` : ' title="用 WBS 分配的派工：选择设计人，一次分配所选行"'}>${icon('users')}<span>分配设计人</span></button>` : '';
  const nodes = [['preparation_total','设计准备主时间'],['production_total','设计生产主时间'], ...fileCategories.filter(([k]) => assignmentProgressCategories.some(([x]) => x === k))];
  const canDate = isOwner() && p.can_edit_schedule && !closed;
  const dates = canDate ? (why ? `<button type="button" class="button compact" disabled title="${esc(why)}">${icon('calendar')}<span>设置日期</span></button>`
    : `<details class="menu sh6-bulk-dates"><summary class="button compact" title="选择节点，再在日历里选开始和结束日期">${icon('calendar')}<span>设置日期</span>${icon('down')}</summary><div class="menu-list sh6-bdm" role="menu"><div class="dp-swlist sh6-only">${dpSwitch('view-sh6-only-empty', 'only', '只填还没有日期的步骤，已经排好的不动', sh6OnlyEmpty())}</div><hr>${nodes.map(([k, label], i) => `${i === 2 ? '<hr>' : ''}<button type="button" class="menu-item" role="menuitem" data-action="view-sh6-bulk-date" data-id="${k}"><span>${esc(wbsNames()[k] || label)}</span></button>`).join('')}</div></details>`) : '';
  const fillable = sh6BulkFields(p, d, rows);
  const fill = fillable.length ? `<button type="button" class="button compact" data-action="view-sh6-bulk-fill" aria-haspopup="dialog" data-menu-at="bulk-fill">${icon('edit')}<span>填写字段</span></button>` : '';
  const none = !assign && !dates && !fill ? '<span class="sh6-bulk-none">没有可填写的字段</span>' : '';
  const reason = why && (assign || dates) ? `<span class="sh6-bulk-why" title="${esc(why)}">${short}</span>` : '';
  return `<div class="sh6-bulk" role="toolbar" aria-label="所选的行"><b class="sh6-bulk-n">已选 ${rows.length} 行</b>${assign}${dates}${reason}${fill}${none}<span class="grow"></span><button type="button" class="text-button" data-action="view-sh6-unpick">清除选择</button></div>`;
}
// Version 59's choice for filling dates in bulk (work.js wkLayoutOpen, only_empty): on by default, remembered.
function sh6OnlyEmpty(){return uiPref('sh6OnlyEmpty') !== false;}
function sh6HasDates(r, node){const d = node.endsWith('_total') ? r.plan?.[node] : r.nodes[node]?.dates; return Boolean(d?.start_at || d?.due_at);}
// The row fields the viewer may write on at least one selected row.
function sh6BulkFields(p, d, rows){
  if(!d || d.closed) return [];
  return (d.fields || []).filter(f => f.level === 'row' && f.source === 'manual' && rows.some(r => sh6Applies(d, r, f.key) && sh6CanField(d.rows[r.key], f.key)));
}
function sh6Body(p){
  const d = sh6.data.get(p.id), ui = sh6Ui(p.id), model = sh6Model(p);
  if(!model.rows.length) return empty(p.review_only ? '当前账号仅参与审签' : '还没有设计计划', p.review_only ? '' : isAdmin() || p.phase_manager ? '给设计人派发任务或在 WBS 分配里分配设计人后，这里按流程列出计划。' : '计划由管理员和组长分配，分配后会出现在这里。');
  if(!d) return `<p class="sh6-wait" role="status">${sh6.failed === p.id ? `计划表没有读出来。<button type="button" class="text-button" data-action="view-sh6-retry">重试</button>` : '正在读取计划表…'}</p>`;
  // "To fill" with nothing left to fill (and nothing filled in this visit) gives way to the whole table.
  if(ui.mine && !ui.keep?.size && !sh6OwedRows(p, d, model).length){ui.mine = false; ui.keepCols = new Set();}
  const groups = sh6Filter(p, model, ui), rows = groups.flatMap(g => g.rows), mode = sh6Mode();
  // Selected rows that a filter or a change took away are no longer selected.
  for(const key of [...ui.picked]) if(!rows.some(r => r.key === key)) ui.picked.delete(key);
  const filtered = Boolean(ui.q.trim() || ui.who || ui.trade || ui.st || ui.mine);
  if(!rows.length) return ui.mine ? empty('没有待你填写的字段', '你负责的字段都已填写。', '<button type="button" class="button compact" data-action="view-sh6-mine">显示全部行</button>')
    : empty('没有符合条件的行', '换一个条件，或者清除筛选。', '<button type="button" class="button compact" data-action="view-sh6-clear">清除筛选</button>');
  const canEdit = !d.closed && Object.values(d.rows).some(r => r.can?.length);
  const hint = mode === 'steps'
    ? (sh6CanDate(p) || canEdit ? '日期和备注可以直接改，改完自动保存。点步骤名称打开步骤。' : '点步骤名称打开步骤；点文件数看文件和检查项。')
    : (canEdit ? '选中格子后直接输入；拖动右下角或按 Ctrl+D 向下填充；可从 Excel 粘贴。点 WBS 编号打开整行。' : '点步骤格看文件和检查项；点 WBS 编号打开整行。');
  const count = mode === 'wbs' ? `<span class="sh6-count">共 ${rows.length} 行${filtered ? '，已筛选' : ''}</span>` : '';
  // The small amber dot over a step cell has its line in the key whenever a shown row carries one.
  const flagged = mode === 'wbs' && !ui.mine && rows.some(r => Object.keys(r.nodes).some(k => sh6Flag(p, r, k, d.rows[r.key], sh6State(p, r, k)).length));
  // The key sits above the table it explains (legends above charts), in both arrangements; the help mark ends the line.
  const late = rows.some(r => Object.keys(r.nodes).some(k => sh6LateStart(p, r, k)));
  const key = !ui.mine ? `<span class="sh6-key" aria-label="图例">${['idle','progress','review','returned','late','done','waived'].map(k => `<span>${v6Glyph(k)}${v6StateName(k)}</span>`).join('')}${late ? '<span><i class="st-ico sh6-lsi" aria-hidden="true"></i>应已开始</span>' : ''}${flagged ? '<span><i class="sh6-flag is-key" aria-hidden="true"></i>有退回的文件或过期的检查项</span>' : ''}</span>` : '';
  const calendar = mode === 'wbs' && uiPref('sh6cal') && !ui.mine ? `<span class="sh6-legend"><span><i class="sh6-bar is-idle"></i>阶段起止</span><span><i class="sh6-mark is-idle"></i>步骤计划完成</span><span><i class="sh6-now"></i>今天</span></span>` : '';
  const line = `<p class="xs-hint sh6-foot">${key}<span class="grow"></span>${count}<span class="v6-help" title="${esc(hint)}" aria-label="${esc(hint)}" tabindex="0">${icon('help')}</span></p>`;
  return `${sh6Bulk(p, d, ui, model)}${line}${calendar}${mode === 'steps' ? sh6StepSheet(p, d, ui, rows, filtered) : sh6WbsSheet(p, d, ui, model, groups)}`;
}
function sh6Frame(p){
  if(!p) return '';
  const d = sh6.data.get(p.id), ui = sh6Ui(p.id), model = sh6Model(p);
  // Coming back to the table: "To fill" stays on only while something still waits for the viewer.
  if(ui.mine && d && !sh6OwedRows(p, d, model).length){ui.mine = false; ui.keep = new Set(); ui.keepCols = new Set();}
  else if(ui.mine){ui.keep = new Set(); ui.keepCols = new Set();}
  const tools = model.rows.length ? `<div class="fp-tools xs-tools sh6-tools">${sh6Tools(p, d, ui, model)}</div>` : '';
  return `<div class="sh6 fp xs" data-sh6-project="${p.id}">${tools}<div class="sh6-confirm" role="alertdialog" aria-label="确认粘贴" hidden></div><div class="xs-body sh6-body">${sh6Body(p)}</div><div class="sh6-layer"></div></div>`;
}
// The table box takes the rest of the window: with the page scrolled to its end, the toolbar sits under the top
// bar and the box and the line at its foot end at the bottom of the window. Never under 360 px.
function sh6Fit(root){
  const box = root.querySelector('.sh6-box'), frame = root.querySelector('.sh6');
  if(!box || !frame) return;
  const top = document.querySelector('header.lk-top')?.getBoundingClientRect().bottom || 0, at = frame.getBoundingClientRect();
  const above = box.getBoundingClientRect().top - at.top, below = at.bottom - box.getBoundingClientRect().bottom;
  // What the page keeps under the sheet (its own bottom padding), which does not change with the box.
  const page = Math.max(0, document.documentElement.scrollHeight - (at.bottom + window.scrollY));
  const height = `${Math.max(360, Math.round(window.innerHeight - top - 12 - above - below - page))}px`;
  if(box.style.maxHeight !== height) box.style.maxHeight = height;
}

/* ---------- 8. Pop-overs: a step's files and checklist, a phase's dates, a cell's history, a row's menu ---------- */
function sh6Ctx(root){
  const p = project(Number(root.dataset.project)), ui = sh6Ui(p.id), d = sh6.data.get(p.id), model = sh6Model(p);
  return {p, ui, d, model, row:key => model.rows.find(r => r.key === key)};
}
function sh6FileTag(f){return f.stage === 'completed' ? `<span class="tag green">已完成</span>` : `<span class="tag ${f.stage === 'returned' ? 'amber' : f.handler_id ? 'amber' : 'gray'}">${esc(stageLabel(f))}</span>`;}
// Version 59's step pop-over (xd-pop): a summary line, then one framed block per subject.
// What one step of one row adds to the project's progress, said in words rather than as a pair of percentages.
function sh6Weight(n){
  const value = Number(n.value) || 0, weight = Number(n.weight) || 0;
  if(n.waived) return `已免做，不计 ${weight}%`;
  if(n.credited || value >= weight) return `已计入 ${weight}%`;
  return value > 0 ? `已计入 ${value}%，共 ${weight}%` : `完成后计入 ${weight}%`;
}
function sh6StepPop(c, pop){
  const {p, d} = c, row = c.row(pop.r), n = row?.nodes[pop.c];
  if(!n) return '';
  const data = d.rows[row.key], checks = sh6Checks(p, row, n.key, data), full = data?.edit === 'all', can = sh6CanUpload(p, n), st = sh6State(p, row, n.key);
  const accept = `accept="${esc(state.file_extensions.join(','))}"`;
  const files = n.files.map(f => `<li class="th-file"><span class="type file">${icon('file')}</span><button type="button" class="th-name sh6-file" data-action="view-sh6-file" data-id="${f.id}:${f.version}" title="预览 ${esc(f.filename)}">${esc(f.filename)}</button><span class="th-meta"><span>${esc(f.edition || '')}</span>${sh6FileTag(f)}</span><span class="th-acts"></span></li>`).join('')
    + n.released.map(f => `<li class="th-file"><span class="type file">${icon('stamp')}</span><a class="th-name" href="/api/${fileBase(p.id)}/${f.id}/versions/${f.version}/controlled.pdf" download title="下载受控 PDF">${esc(f.filename)}</a><span class="th-meta"><span>${esc(f.edition || '')}</span><span class="tag gray">受控 PDF</span></span><span class="th-acts"></span></li>`).join('');
  const pick = (label, group='') => `<label class="button compact dk-up sh6-pick">${icon('upload')}<span>${label}</span><input type="file" multiple data-sh6-file data-group="${group}" ${accept}></label>`;
  const who = n.key === 'brief' ? '全项目共用' : n.owner ? `由 ${memberName(n.owner)} 上传` : '还没有设计人';
  // 11 December 2026 (night): no "Uploaded by" line under the files (the assignee stands in the summary).
  const note = can ? (n.key === 'brief' ? '全项目共用' : '') : n.locked && n.owner === state.user.id ? '待准备就绪' : '';
  const v2 = checks.v2.map(item => {
    const typeDate = checks.typed && !row.wbs && sh6CanDate(p)
      ? `<input type="date" class="sh6-ck-date" value="${esc(item.dates.due_at || '')}" data-sh6-type-date="${item.id}" aria-label="${esc(item.label)} · 计划完成">`
      : item.dates.due_at && checks.typed && !row.wbs ? `<time class="sh6-ck-date" datetime="${esc(item.dates.due_at)}">${sh6Day(item.dates.due_at)}</time>` : '';
    return `<li class="sh6-ck is-v2"><i class="st-ico${item.done ? ' green' : ''}" role="img" aria-label="${item.done ? '已完成' : '未完成'}"></i><span class="sh6-ck-name" title="${esc(item.label)}">${esc(item.label)}</span>${item.files ? `<small>${item.files} 个文件</small>` : ''}${typeDate}${checks.typed && can ? pick('上传', item.id) : ''}</li>`;
  }).join('');
  const own = checks.own.map(item => `<li class="sh6-ck"><label><input type="checkbox" data-sh6-check="${item.id}"${item.done ? ' checked' : ''}${data?.edit ? '' : ' disabled'}><span class="sh6-ck-name" title="${esc(item.label)}">${esc(item.label)}</span></label>${full ? `<input type="date" class="sh6-ck-date" value="${esc(item.due_at || '')}" data-sh6-check-date="${item.id}" aria-label="${esc(item.label)} · 计划日期"><button type="button" class="cell-edit" data-action="view-sh6-check-del" data-id="${item.id}" aria-label="删除检查项" title="删除检查项">${icon('trash')}</button>` : item.due_at ? `<time class="sh6-ck-date${!item.done && item.due_at < todayDate() ? ' is-late' : ''}" datetime="${esc(item.due_at)}">${sh6Day(item.due_at)}</time>` : ''}</li>`).join('');
  const preset = sh6CheckPresets[n.key];
  const held = new Set([...checks.own.map(i => i.label), ...(checks.typed ? checks.v2.map(i => i.label) : [])]);
  const missing = preset ? preset[1].filter(label => !held.has(label)) : [];
  const add = full ? `<form class="sh6-add" data-sh6-add><input name="label" maxlength="80" required placeholder="新检查项" aria-label="新检查项"><input type="date" name="due_at" aria-label="计划日期"><button class="button compact">添加</button></form>${missing.length ? `<button type="button" class="tb-add" data-action="view-sh6-check-preset" title="${esc(missing.join(v6Sep()))}">${icon('plus')}<span>添加${preset[0]}标准项</span><b class="th-n">${missing.length}</b></button>` : ''}`
    : `<p class="th-none">${d.closed ? '项目已归档，检查项只读。' : '检查项由管理员、项目创建人或本组组长添加。'}</p>`;
  const history = pop.hist ? `<ol class="fp-events sh6-events">${pop.hist.length ? pop.hist.map(sh6HistLine).join('') : '<li><span class="fp-ev-t">还没有修改记录</span></li>'}</ol>` : '';
  const dateBox = (name, label) => sh6DateBox(`data-sh6-pdate="${name}" aria-label="${label}"`, n.dates[name]);
  const plan = sh6CanDate(p) ? `<span class="sh6-pdates">${dateBox('start_at','计划开始')}<i aria-hidden="true">–</i>${dateBox('due_at','计划完成')}</span>` : sh6Range(n.dates.start_at, n.dates.due_at);
  const ident = row.wbs ? [row.code, row.product].filter(Boolean).join(' · ') : memberName(row.owner);
  const nf = `note_${n.key}`, said = data?.values?.[nf] ?? '';
  const remark = data && sh6CanField(data, nf) && !d.closed
    ? `<input type="text" class="sh6-pnote-in" maxlength="300" value="${esc(said)}" data-sh6-rmk="${esc(row.key)}" data-field="${nf}" aria-label="备注" placeholder="添加备注" title="${esc(said)}">`
    : `<span title="${esc(said)}">${said ? esc(said) : '<span class="fp-none">无</span>'}</span>`;
  return `<section class="sh6-pop sh6-pop-step xd xd-pop" role="dialog" aria-label="${esc(n.label)}">
    <header class="sh6-pop-head"><span class="sh6-pop-t"><strong>${esc(n.label)}</strong><small title="${esc(ident)}">${esc(ident)}</small></span>${n.owner ? `<button type="button" class="button compact" data-action="view-sh6-open">打开步骤</button>` : ''}<button type="button" class="button icon compact" data-action="view-sh6-pop-close" aria-label="关闭" title="关闭">${icon('close')}</button></header>
    <div class="xd-sum">${sh6Tag(st, st === 'late' ? `逾期 ${sh6LateDays(n.dates.due_at)} 天` : '')}<span class="xd-sum-i"><small>负责人</small>${sh6Who(n.owner)}</span><span class="xd-sum-i"><small>计划</small>${plan}</span><span class="xd-sum-i sh6-pnote"><small>备注</small>${remark}</span></div>
    <section class="xd-sec"><h4><span>步骤文件</span><b class="th-n">${n.count}</b><span class="grow"></span>${can ? pick('上传文件') : ''}</h4>${files ? `<ul class="th-files">${files}</ul>` : '<p class="th-none">暂无文件</p>'}${note ? `<p class="dp-note">${note}</p>` : ''}</section>
    <section class="xd-sec"><h4><span>检查项</span><b class="th-n">${checks.done}/${checks.total}</b><span class="grow"></span><button type="button" class="text-button" data-action="view-sh6-check-hist" aria-expanded="${Boolean(pop.hist)}">修改记录</button></h4><ul class="xd-checks sh6-cks">${v2}${own}</ul>${add}${history}</section></section>`;
}
function sh6DatePop(c, pop){
  const row = c.row(pop.r), col = sh6ExtraCols(c.d).find(x => x.key === pop.c);
  if(!row || !col) return '';
  const d = row.plan[col.node] || {};
  return `<form class="sh6-pop sh6-pop-date" data-sh6-dates role="dialog" aria-label="${esc(col.label)}"><strong>${esc(col.label)}</strong>
    <label><span>计划开始</span><input type="date" name="start_at" value="${esc(d.start_at || '')}"></label><label><span>计划完成</span><input type="date" name="due_at" value="${esc(d.due_at || '')}"></label>
    <p class="dp-note">改主时间会按标准工期重排本阶段各步骤。</p>
    <div class="sh6-pop-act"><button class="button compact primary">保存</button><button type="button" class="button compact" data-action="view-sh6-pop-close">取消</button></div></form>`;
}
function sh6HistValue(value){
  if(value == null || value === '') return '空';
  return value === true ? '是' : value === false ? '否' : typeof value === 'string' && /^@\d+$/.test(value) ? memberName(Number(value.slice(1))) : String(value);
}
// One line of version 59's record list (fp-events): when, who, what.
function sh6HistLine(entry){
  const label = entry.label ? `<b>${esc(entry.label)}</b>` : '';
  return `<li><span class="fp-ev-d">${time(entry.at, true)}</span><span class="fp-ev-w">${entry.actor_id ? esc(memberName(entry.actor_id)) : '已删除的成员'}</span><span class="fp-ev-t">${label}<span class="sh6-was">${esc(sh6HistValue(entry.old))}</span><i>改为</i><span>${esc(sh6HistValue(entry.new))}</span></span></li>`;
}
function sh6HistPop(c, pop){
  const col = sh6ExtraCols(c.d).find(x => x.key === pop.c);
  return `<section class="sh6-pop sh6-pop-hist" role="dialog" aria-label="修改记录"><header class="sh6-pop-head"><span class="sh6-pop-t"><strong>${esc(col?.label || '')}</strong><small>修改记录</small></span><button type="button" class="button icon compact" data-action="view-sh6-pop-close" aria-label="关闭" title="关闭">${icon('close')}</button></header>
    ${pop.error ? `<p class="th-none">${esc(pop.error)}</p>` : !pop.list ? '<p class="th-none" role="status">正在读取…</p>' : pop.list.length ? `<ol class="fp-events sh6-events">${pop.list.map(sh6HistLine).join('')}</ol>` : '<p class="th-none">这个单元格还没有修改记录。</p>'}</section>`;
}
// The "…" of a row: version 59's menu list, drawn in the layer so the table box does not cut it.
function sh6MenuPop(c, pop){
  const {p, d} = c, item = (label, act, symbol) => `<button type="button" class="menu-item" role="menuitem" data-action="view-sh6-do" data-id="${act}">${icon(symbol)}<span>${label}</span></button>`;
  const items = [];
  if(pop.r.startsWith('w:')){
    const row = c.row(pop.r.slice(2));
    if(!row) return '';
    items.push(item('打开这一行','row','sidebar'), item('修改记录','row-hist','clock'));
    if(row.wbs && isOwner() && p.can_edit_schedule && p.status !== 'closed') items.push(`<a class="menu-item" role="menuitem" href="#projects/matrix/${p.id}">${icon('calendar')}<span>在 WBS 分配中调整排期</span></a>`);
  }else{
    const o = c.ui.map.get(pop.r);
    if(!o) return '';
    const leaf = o.leaf, n = leaf?.n;
    if(sh6StepTarget(o)) items.push(item('打开步骤','step','maximize'));
    if(leaf){
      items.push(item('文件和检查项','pop','file'));
      if(sh6CanUpload(p, n)) items.push(`<label class="menu-item file-picker sh6-pick" role="menuitem">${icon('upload')}<span>上传文件</span><input type="file" multiple data-sh6-file data-sh6-menu-file accept="${esc(state.file_extensions.join(','))}"></label>`);
      if(d.rows[leaf.row.key]) items.push(item('打开这一行','row','sidebar'));
    }
    if(o.expandable) items.push(item(o.open ? '收起' : '展开','twist','list'));
  }
  return items.length ? `<div class="menu-list sh6-pop sh6-menu" role="menu">${items.join('')}</div>` : '';
}
// "填写字段": one value for one field on every selected row the viewer may write.
function sh6FillPop(c, pop){
  const rows = c.model.rows.filter(r => c.ui.picked.has(r.key)), fields = sh6BulkFields(c.p, c.d, rows);
  if(!fields.length) return '';
  const f = fields.find(x => x.key === pop.field) || fields[0];
  pop.field = f.key;
  const ok = rows.filter(r => sh6Applies(c.d, r, f.key) && sh6CanField(c.d.rows[r.key], f.key)), skip = rows.length - ok.length;
  const input = f.type === 'bool' ? `<select name="value" class="sh6-in">${option('', '请选择')}${option('1','是')}${option('0','否')}</select>`
    : f.type === 'date' ? `<span class="sh6-fill-dw"><input type="text" name="value" class="sh6-in sh6-num" inputmode="numeric" maxlength="10" autocomplete="off" placeholder="例如 ${esc(todayDate())}" aria-label="日期，年-月-日"><button type="button" class="sh6-cal-btn" data-sh6-fill-cal aria-label="选择日期" title="选择日期">${icon('calendar')}</button><input type="date" class="sh6-cal-pick" tabindex="-1" aria-hidden="true" data-sh6-fill-date></span>`
    : sh6Long.has(f.key) ? `<textarea name="value" class="sh6-in" rows="2" maxlength="2000"></textarea>`
    : `<input type="text" name="value" class="sh6-in" autocomplete="off"${f.type === 'person' ? ' list="sh6-people-fill" maxlength="80"' : f.type === 'text' ? ' maxlength="200"' : ' inputmode="decimal"'}>`;
  const people = f.type === 'person' ? `<datalist id="sh6-people-fill">${state.members.filter(m => m.active !== 0).map(m => `<option value="${esc(m.name)}">`).join('')}</datalist>` : '';
  return `<form class="sh6-pop sh6-pop-fill" data-sh6-fill role="dialog" aria-label="填写字段">
    <header class="sh6-pop-head"><span class="sh6-pop-t"><strong>填写字段</strong><small>已选 ${rows.length} 行</small></span><button type="button" class="button icon compact" data-action="view-sh6-pop-close" aria-label="关闭" title="关闭">${icon('close')}</button></header>
    <div class="sh6-fill-body"><label class="sh6-ln"><span class="sh6-lk">字段</span><span class="sh6-lv"><select name="field" class="sh6-in" data-sh6-fill-field>${fields.map(x => option(x.key, x.label, f.key)).join('')}</select></span></label>
    <label class="sh6-ln"><span class="sh6-lk">内容</span><span class="sh6-lv">${input}${people}</span></label>
    <p class="sh6-note sh6-fill-note"><span>${esc(sh6WhoWhen(f))}</span><span>留空则清除</span>${skip ? `<span>跳过 ${skip} 行</span>` : ''}</p></div>
    <footer class="sh6-pop-act"><button type="button" class="button compact" data-action="view-sh6-pop-close">取消</button><button class="button compact primary"${ok.length ? '' : ' disabled'}>填写 ${ok.length} 行</button></footer></form>`;
}
async function sh6FillGo(root, form){
  const c = sh6Ctx(root), pop = c.ui.pop, f = sh6F(c.d, form.elements.field.value);
  if(!pop || !f) return;
  const raw = form.elements.value.value, value = f.type === 'bool' ? (raw === '' ? '' : raw === '1') : sh6Parse(f.type, raw);
  if(value === undefined){showToast(f.type === 'date' ? `${f.label}需要有效日期（年-月-日）。` : `${f.label}需要填写${f.type === 'integer' ? '整数' : '数字'}。`, true); form.elements.value.focus(); return;}
  const seen = new Set(), cells = [];
  for(const r of c.model.rows.filter(x => c.ui.picked.has(x.key))){
    const data = c.d.rows[r.key];
    if(!data || seen.has(data) || !sh6Applies(c.d, r, f.key) || !sh6CanField(data, f.key)) continue;
    seen.add(data);
    if(!sh6Same(data.values[f.key], value)) cells.push({row:r.key, field:f.key, value});
  }
  sh6ClosePop(root, false);
  // Rows the field does not apply to (another discipline) or the person may not write are named in the message.
  const picked = c.model.rows.filter(x => c.ui.picked.has(x.key));
  const other = picked.filter(r => !sh6Applies(c.d, r, f.key)).length, locked = picked.filter(r => sh6Applies(c.d, r, f.key) && !sh6CanField(c.d.rows[r.key], f.key)).length;
  const skip = [other ? `跳过 ${other} 行：不属于这一专业` : '', locked ? `跳过 ${locked} 行：你不能填写` : ''].filter(Boolean).join('；');
  if(!cells.length){showToast(skip ? `没有可填写的行。${skip}` : '所选行已经是这个值。'); return;}
  await sh6Batch(root, cells, `已填写 ${cells.length} 行的${f.label}${skip ? `。${skip}` : ''}`);
  // The filled column joins the columns shown, and the first filled cell comes into view. In "To fill" the column
  // stays for this visit, beside the fields still to fill.
  if(c.ui.mine){
    c.ui.keepCols ??= new Set();
    if(!c.ui.keepCols.has(f.key)){c.ui.keepCols.add(f.key); sh6Paint(root);}
  }else if(!sh6ShownExtras(c.d).some(col => col.key === f.key)){
    uiPrefSet('sh6cols', {p:'own', c:[...sh6ShownExtras(c.d).map(col => col.key), f.key]});
    sh6Paint(root);
  }
  const first = sh6Cell(root, cells[0].row, f.key);
  if(first && sh6Mode() === 'wbs'){sh6Select(root, cells[0].row, f.key, true); first.classList.add('sh6-flash'); setTimeout(() => first.classList.remove('sh6-flash'), 1600);}
}
function sh6Cell(root, r, c){return root.querySelector(`tr[data-row="${r}"] > [data-col="${c}"]`);}
function sh6Anchor(root, pop){
  if(!pop) return null;
  if(pop.kind === 'menu' || pop.kind === 'fill') return root.querySelector(`[data-menu-at="${CSS.escape(pop.r)}"]`);
  return root.querySelector(`[data-at="${CSS.escape(`${pop.r}:${pop.c}`)}"]`);
}
// Draws the open pop-over beside its cell; a pop-over whose cell is gone closes.
function sh6PaintPop(root){
  const layer = root.querySelector('.sh6-layer');
  if(!layer) return;
  const c = sh6Ctx(root), pop = c.ui.pop, at = sh6Anchor(root, pop);
  if(!pop || !at || !c.d){layer.innerHTML = ''; if(pop && !at) c.ui.pop = null; return;}
  const scroll = layer.querySelector('.sh6-pop')?.scrollTop || 0;
  layer.innerHTML = pop.kind === 'step' ? sh6StepPop(c, pop) : pop.kind === 'date' ? sh6DatePop(c, pop) : pop.kind === 'menu' ? sh6MenuPop(c, pop) : pop.kind === 'fill' ? sh6FillPop(c, pop) : sh6HistPop(c, pop);
  const el = layer.firstElementChild;
  if(!el){c.ui.pop = null; return;}
  el.scrollTop = scroll;
  sh6PlacePop(root);
}
function sh6PlacePop(root){
  const el = root.querySelector('.sh6-layer > .sh6-pop'), pop = sh6Ui(Number(root.dataset.project)).pop, cell = sh6Anchor(root, pop);
  if(!el || !cell) return;
  // The pop-over stays clear of the top bar, which is painted over everything else.
  const bar = document.querySelector('header.lk-top')?.getBoundingClientRect().bottom || 0, min = Math.max(8, bar + 8);
  const vw = document.documentElement.clientWidth, vh = window.innerHeight;
  el.style.maxHeight = `${Math.max(200, vh - min - 8)}px`;
  const at = cell.getBoundingClientRect(), w = el.offsetWidth, h = el.offsetHeight;
  const left = Math.max(8, Math.min(pop.kind === 'menu' ? at.right - w : at.left, vw - w - 8));
  // Never over the sheet's own tools: when the pop-over fits neither under nor over the cell it stands from the
  // sheet's top edge down (or as low as the window allows).
  const boxTop = Math.max(min, root.querySelector('.sh6-box')?.getBoundingClientRect().top || min);
  const top = at.bottom + 4 + h <= vh - 8 ? at.bottom + 4 : at.top - 4 - h >= boxTop ? at.top - 4 - h : Math.max(min, Math.min(boxTop, vh - h - 8));
  el.style.left = `${left}px`; el.style.top = `${top}px`;
}
function sh6OpenPop(root, pop){
  const ui = sh6Ui(Number(root.dataset.project));
  ui.pop = pop;
  sh6PaintPop(root);
  const el = root.querySelector('.sh6-layer > .sh6-pop');
  // A step's pop-over takes the focus itself: nothing in it is ringed until the person tabs into it.
  if(pop && el && pop.kind === 'step'){el.tabIndex = -1; el.focus({preventScroll:true}); return;}
  if(pop && el) (el.querySelector(pop.kind === 'menu' ? '.menu-item' : pop.kind === 'fill' ? '[name=value]' : '.sh6-pop-head .button, input:not([type=file]), button') || el).focus?.({preventScroll:true});
}
function sh6ClosePop(root, refocus=true){
  const ui = sh6Ui(Number(root.dataset.project)), pop = ui.pop;
  if(!pop) return;
  const at = refocus && pop.kind === 'menu' ? sh6Anchor(root, pop) : null;
  ui.pop = null;
  sh6PaintPop(root);
  if(at) at.focus({preventScroll:true});
  else if(refocus && sh6Mode() === 'wbs') root.querySelector('.sh6-box')?.focus({preventScroll:true});
}

/* ---------- 9. The row panel and the project information panel: version 59's side panel (dialog.dk-peek) ----------
   The row panel answers "what is left to fill on this row, and who fills it": the viewer's own fields first as
   inputs, then what is filled, what the system works out, and one line per person for what others still owe.
   Project information (one value for the whole project) is a form of its own in the same panel. */
function sh6PanelEl(){
  let el = document.getElementById('sh6-panel');
  if(el) return el;
  el = document.createElement('dialog');
  el.id = 'sh6-panel'; el.className = 'dk-dialog fp-dialog dk-peek sh6-panel';
  document.body.append(el);
  el.addEventListener('click', event => {
    const b = event.target.closest('[data-sh6-rp]');
    if(!b) return;
    const s = sh6.panel, root = sh6PanelRoot(), act = b.dataset.sh6Rp;
    if(act === 'close') sh6PanelClose();
    else if(act === 'step'){if(root) sh6OpenStep(root, s.row, b.dataset.id);}
    else if(act === 'ofadd'){if(root) sh6FieldPop(root, b, '');}
    else if(act === 'info'){if(root) sh6InfoOpen(root, b.dataset.id || '', s.mode === 'row' ? s.row : null);}
    else if(act === 'back'){if(root && s.back) sh6PanelOpen(root, s.back);}
    else if(act === 'other'){
      const key = b.dataset.id;
      if(s.other.has(key)) s.other.delete(key); else s.other.add(key);
      sh6PanelPaint();
      el.querySelector(`[data-sh6-rp="other"][data-id="${CSS.escape(key)}"]`)?.focus({preventScroll:true});
    }
  });
  el.addEventListener('keydown', event => {
    if(event.key === 'Escape' && !event.defaultPrevented){
      event.preventDefault(); event.stopPropagation();
      if(event.target.matches('input,textarea,select') && event.target.dataset.sh6Pf){event.target.value = event.target.dataset.was ?? ''; event.target.blur(); return;}
      sh6PanelClose();
    }else if(event.key === 'Enter' && event.target.matches('input[data-sh6-pf]') && !event.isComposing){event.preventDefault(); event.target.blur();}
  });
  el.addEventListener('change', event => sh6PanelChange(event.target));
  el.addEventListener('toggle', event => {
    if(!sh6.panel) return;
    if(event.target.matches?.('[data-sh6-rp-hist]')){sh6.panel.hist = event.target.open; if(event.target.open) sh6PanelHistory();}
    if(event.target.matches?.('[data-sh6-rp-info]')) sh6.panel.info = event.target.open;
  }, true);
  return el;
}
// The panel's width: dragged at its left edge (400 px up to the window less 320 px), kept per account; a double
// click on the edge goes back to the standard width. Under 760 px the panel takes the whole window.
const SH6_PW = [400, 860];
function sh6Grip(){return `<span class="sh6-grip" role="separator" aria-orientation="vertical" aria-label="拖动调整宽度" title="拖动调整宽度，双击恢复" tabindex="0"></span>`;}
function sh6PanelWidth(el, w = Number(uiPref('sh6PanelW')) || 0){
  const max = Math.max(SH6_PW[0], Math.min(SH6_PW[1], innerWidth - 320));
  el.style.width = w && innerWidth >= 760 ? `${Math.max(SH6_PW[0], Math.min(max, w))}px` : '';
}
document.addEventListener('pointerdown', event => {
  const grip = event.target.closest?.('#sh6-panel .sh6-grip');
  if(!grip || event.button !== 0) return;
  event.preventDefault();
  const el = grip.closest('dialog'), x0 = event.clientX, w0 = el.getBoundingClientRect().width;
  let w = w0;
  grip.setPointerCapture(event.pointerId); grip.classList.add('is-on'); document.body.classList.add('v6-rz-dragging');
  const move = e => {w = Math.round(w0 + x0 - e.clientX); sh6PanelWidth(el, w);};
  const up = () => {
    grip.removeEventListener('pointermove', move); grip.removeEventListener('pointerup', up); grip.removeEventListener('pointercancel', up);
    grip.classList.remove('is-on'); document.body.classList.remove('v6-rz-dragging');
    if(Math.abs(w - w0) > 2) uiPrefSet('sh6PanelW', Math.round(el.getBoundingClientRect().width));
  };
  grip.addEventListener('pointermove', move); grip.addEventListener('pointerup', up); grip.addEventListener('pointercancel', up);
});
document.addEventListener('dblclick', event => {
  const grip = event.target.closest?.('#sh6-panel .sh6-grip');
  if(!grip) return;
  uiPrefSet('sh6PanelW', null); sh6PanelWidth(grip.closest('dialog'), 0);
});
document.addEventListener('keydown', event => {
  const grip = event.target.closest?.('#sh6-panel .sh6-grip');
  if(!grip || !['ArrowLeft','ArrowRight'].includes(event.key)) return;
  event.preventDefault();
  const el = grip.closest('dialog'), w = el.getBoundingClientRect().width + (event.key === 'ArrowLeft' ? 24 : -24);
  sh6PanelWidth(el, w); uiPrefSet('sh6PanelW', Math.round(el.getBoundingClientRect().width));
});
function sh6PanelRoot(){return sh6.panel ? document.querySelector(`sh6-sheet[data-project="${sh6.panel.pid}"]`) : null;}
// Version 59's date in a panel (desk.js dk-dshow over a date box): the short date reads as text, a click opens the picker.
function sh6DateBox(attrs, value, none='未排期'){
  return `<span class="dk-dwrap sh6-dw"><span class="dk-dshow${value ? '' : ' is-none'}" aria-hidden="true" data-none="${esc(none)}">${value ? sh6Day(value) : esc(none)}</span><input type="date" class="dk-date" ${attrs} value="${esc(value || '')}"></span>`;
}
// A field as an input with a visible quiet border, or as text for a person who may not write it.
function sh6PanelInput(f, value, can, rowKey){
  if(!can){
    const text = f.type === 'date' ? sh6Day(value || '') : sh6FieldText(f.type, value);
    return text ? `<span class="sh6-ro" title="${esc(f.type === 'date' ? value : text)}">${esc(text)}</span>` : '<span class="fp-none" aria-hidden="true">–</span>';
  }
  const key = `data-sh6-pf="${f.key}" data-r="${esc(rowKey)}" aria-label="${esc(f.label)}"`;
  if(f.type === 'bool') return `<select class="sh6-in" ${key} data-was="${value == null ? '' : value ? '1' : '0'}">${option('', '请选择', value == null ? '' : 'x')}${option('1','是', value === true ? '1' : '')}${option('0','否', value === false ? '0' : '')}</select>`;
  if(f.type === 'date') return sh6DateBox(`${key} data-was="${esc(value || '')}"`, value, '未排期');
  if(sh6Long.has(f.key)) return `<textarea class="sh6-in" rows="1" maxlength="2000" ${key} data-was="${esc(value ?? '')}">${esc(value ?? '')}</textarea>`;
  const text = f.type === 'person' ? sh6FieldText('person', value) : value ?? '';
  const kind = f.type === 'person' ? ' list="sh6-people" maxlength="80"' : f.type === 'text' ? ' maxlength="200"' : ' inputmode="decimal"';
  const box = `<input type="text" class="sh6-in${f.type === 'text' || f.type === 'person' ? '' : ' sh6-num'}" ${key} value="${esc(text)}" data-was="${esc(text)}" autocomplete="off"${kind}>`;
  return f.type === 'percent' ? `<span class="sh6-unit">${box}<i aria-hidden="true">%</i></span>` : box;
}
// One line: label (168 px, one line), value, and on the right the when hint or a tag.
function sh6Line(f, value, rowKey, {can=false, hint='', tag='', from='', mixed=false, role=false}={}){
  const mark = mixed ? '<i class="sh6-mix" role="img" title="合并的 WBS 在这一项的内容不同，这里显示第一个 WBS 的内容。" aria-label="合并的 WBS 在这一项的内容不同"></i>' : '';
  return `<div class="sh6-ln${f.key && sh6Long.has(f.key) && can ? ' is-long' : ''}" data-sh6-pl="${f.key}" data-r="${esc(rowKey)}"><span class="sh6-lk" title="${esc(f.label)}">${esc(f.label)}${mark}</span><span class="sh6-lv">${sh6PanelInput(f, value, can, rowKey)}${from ? `<small class="sh6-from">${esc(from)}</small>` : ''}</span>${tag || hint ? `<span class="sh6-lh${role ? ' is-role' : ''}">${tag || esc(hint)}</span>` : ''}</div>`;
}
// A worked-out value: label, value and the "自动" tag on one line, what it is worked out from under the value.
function sh6AutoLine(key, label, value, from){
  return `<div class="sh6-ln is-auto" data-sh6-pl="${key}"><span class="sh6-lk" title="${esc(from)}">${label}</span><span class="sh6-lv">${value}</span></div>`;
}
function sh6Sec(title, count, lines, cls=''){
  return lines ? `<section class="sh6-sec${cls}"><h3><span>${title}</span>${count != null ? `<b class="th-n">${count}</b>` : ''}</h3>${lines}</section>` : '';
}
function sh6PanelHead(p, row){
  const people = row.owners.length ? (row.prep === row.prod || !row.prep || !row.prod ? sh6Who(row.prep || row.prod)
    : `<span class="sh6-two" title="${esc(`设计准备 ${memberName(row.prep)}，设计生产 ${memberName(row.prod)}`)}">${v6Faces([row.prep, row.prod], 2)}<span>${esc(memberName(row.prep))}${sh6Sep()}${esc(memberName(row.prod))}</span></span>`) : '<span class="fp-none">待分配</span>';
  const facts = [esc(row.trade || '其他'), row.lead ? `组长 ${esc(memberName(row.lead))}` : ''].filter(Boolean).map(x => `<span>${x}</span>`).join('');
  const steps = Object.values(row.nodes).map(n => {
    const st = sh6State(p, row, n.key);
    return `<button type="button" class="sh6-step" data-sh6-rp="step" data-id="${n.key}" title="${esc(`${n.label} · ${v6StateName(st)}${n.dates.due_at ? ` · 计划完成 ${n.dates.due_at}` : ''}`)}"${n.owner ? '' : ' disabled'}>${v6Glyph(st)}<small>${esc(v6Short(n.key))}</small></button>`;
  }).join('');
  const pct = row.progress == null ? '' : `<span class="sh6-pg sh6-rh-pg" title="${esc(`进度 ${row.progress}%`)}"><span class="pg"><i style="width:${Math.min(100, row.progress)}%"></i></span><b>${row.progress}%</b></span>`;
  return `<div class="sh6-rh"><div class="sh6-rh-who">${people}</div><div class="sh6-rh-sub"><span class="sh6-rh-facts">${facts}</span>${pct}</div><div class="sh6-steps" role="group" aria-label="九个步骤">${steps}</div></div>`;
}
function sh6PanelHtml(p, d, row){
  const s = sh6.panel, data = d.rows[row.key], mixed = new Set(data.mixed || []);
  const fields = (d.fields || []).filter(f => f.level === 'row' && sh6Applies(d, row, f.key));
  const owed = new Set(sh6Owed(p, d, row)), can = key => !d.closed && sh6CanField(data, key), val = f => sh6Val(p, d, row, f.key);
  const manual = fields.filter(f => f.source === 'manual');
  const mine = manual.filter(f => owed.has(f.key));
  const filled = manual.filter(f => !sh6Empty(val(f)));
  const optional = manual.filter(f => !f.need && sh6Empty(val(f)) && can(f.key));
  const auto = fields.filter(f => f.source === 'auto');
  // What others still owe, one line per person (or role, where nobody holds it).
  const waiting = new Map();
  for(const f of manual) if(f.need && !owed.has(f.key) && sh6Empty(val(f))){
    const name = sh6WhoName(p, d, row, f.who), key = `${f.who}|${name}`;
    if(!waiting.has(key)) waiting.set(key, {who:f.who, name, list:[]});
    waiting.get(key).list.push(f);
  }
  const ask = sec => sec.map(f => sh6Line(f, val(f), row.key, {can:true, hint:f.when})).join('');
  const done = filled.map(f => sh6Line(f, val(f), row.key, {can:can(f.key), mixed:mixed.has(f.key), hint:f.who, role:true})).join('');
  const total = (node, label) => {
    const v = row.plan[node] || {};
    return sh6AutoLine(node, label, v.start_at || v.due_at ? sh6Range(v.start_at, v.due_at) : '<span class="fp-none">未排期</span>', '来自 WBS 分配的排期');
  };
  const autoLines = [
    sh6AutoLine('progress', '进度', row.progress == null ? '<span class="fp-none">未开始</span>' : `<span class="sh6-num">${row.progress}%</span>`, '按九个步骤的完成情况计算'),
    ...(row.wbs ? [total('preparation_total', '设计准备'), total('production_total', '设计生产')] : []),
    ...auto.map(f => {
      const v = val(f), text = f.type === 'bool' ? (v == null ? '<span class="fp-none">未排期，无法判断</span>' : `<span class="${v ? '' : 'sh6-no'}">${v ? '是' : '否'}</span>`) : esc(sh6FieldText(f.type, v));
      return sh6AutoLine(f.key, esc(f.label), text, f.from || '由系统计算');
    })].join('');
  const others = [...waiting.entries()].map(([key, w]) => {
    // Joined names are one text node, which the dictionary cannot split: translate each name before joining.
    const names = w.list.map(f => window.I18N?.t ? I18N.t(f.label) : f.label), open = s.other.has(key), may = w.list.some(f => can(f.key));
    const who = `<b>${esc(w.who)}</b>${w.name ? ` <span>${esc(w.name)}</span>` : ''}`;
    const list = `${names.slice(0, 3).join(v6Sep())}${names.length > 3 ? '…' : ''}`;
    const line = `<div class="sh6-wait-ln"><span class="sh6-wait-who" title="${esc(`${w.who} ${w.name}`)}">${who}</span><span class="sh6-wait-list" title="${esc(names.join(v6Sep()))}">${esc(list)}</span><span class="sh6-lh"><span class="sh6-wait-n">共 ${names.length} 项</span>${may ? `<button type="button" class="text-button" data-sh6-rp="other" data-id="${esc(key)}" aria-expanded="${open}">${open ? '收起' : '代填'}</button>` : ''}</span></div>`;
    return line + (open ? `<div class="sh6-wait-in">${w.list.map(f => sh6Line(f, val(f), row.key, {can:can(f.key), hint:f.when})).join('')}</div>` : '');
  }).join('');
  // Project information: read here, written in its own form.
  const info = (d.fields || []).filter(f => f.level === 'project'), infoFilled = info.filter(f => !sh6Empty(d.project?.values?.[f.key])).length;
  const infoLines = info.map(f => sh6Line(f, d.project?.values?.[f.key], SH6_PROJECT_ROW, {hint:sh6Empty(d.project?.values?.[f.key]) ? `${f.who} · ${f.when}` : ''})).join('');
  const infoBox = `<details class="sh6-sec sh6-info" data-sh6-rp-info${s.info ? ' open' : ''}><summary><span>项目信息 · ${info.length} 项</span><small>已填 ${infoFilled} 项</small>${icon('chevron')}</summary>${infoLines}<p class="sh6-sec-act"><button type="button" class="button compact" data-sh6-rp="info">${icon('edit')}<span>${d.project?.can?.length ? '编辑项目信息' : '查看项目信息'}</span></button></p></details>`;
  const note = d.closed ? `<p class="sh6-note">${icon('edit')}<span>项目已归档，只读。</span></p>` : '';
  const hist = s.hist, list = s.list;
  const history = `<details class="sh6-sec sh6-hist" data-sh6-rp-hist${hist ? ' open' : ''}><summary><span>修改记录</span>${list ? `<b class="th-n">${list.length}</b>` : ''}${icon('chevron')}</summary>${!hist ? '' : !list ? '<p class="th-none" role="status">正在读取…</p>' : list.length ? `<ol class="fp-events sh6-events">${list.map(sh6HistLine).join('')}</ol>` : '<p class="th-none">这一行还没有修改记录。</p>'}</details>`;
  const key = `<span class="dk-key">${row.codes.length ? `<span class="jc-key"><span>${esc(row.codes[0])}</span></span>${row.codes.length > 1 ? `<span title="${esc(row.codes.join(sh6Sep()))}">${sh6CodeMore(row)}</span>` : ''}` : ''}<span>${esc(p.code)}</span></span>`;
  const name = row.wbs ? row.product || row.code : memberName(row.owner);
  // One list of the row's fields, in the sheet's own order: a field shows when it holds a value or the viewer may fill it.
  const shownFields = manual.filter(f => !sh6Empty(val(f)) || can(f.key));
  const fieldLines = shownFields.map(f => sh6Line(f, val(f), row.key, {can:can(f.key), mixed:mixed.has(f.key)})).join('')
    + (d.add && !d.closed ? `<p class="sh6-sec-act"><button type="button" class="text-button sh6-ofnew" data-sh6-rp="ofadd">${icon('plus')}<span>添加字段</span></button></p>` : '');
  const empty = '';
  return `<header class="dialog-head">${key}<h2 id="sh6-panel-title" tabindex="-1" title="${esc(name)}">${esc(name)}</h2><button type="button" class="button icon" data-sh6-rp="close" aria-label="关闭" title="关闭">${icon('close')}</button></header>
    <div class="dialog-body sh6-pb">${sh6PanelHead(p, row)}${note}${empty}
      ${sh6Sec('全部字段', shownFields.length, fieldLines)}
      ${sh6Sec('自动', null, autoLines)}${infoBox}${history}
    <datalist id="sh6-people">${state.members.filter(m => m.active !== 0).map(m => `<option value="${esc(m.name)}">`).join('')}</datalist></div>`;
}
// The project information form: one value per field for the whole project, grouped by the role that fills it.
function sh6InfoHtml(p, d){
  const s = sh6.panel, values = d.project?.values || {}, can = key => !d.closed && Boolean(d.project?.can?.includes(key));
  const info = new Map((d.fields || []).filter(f => f.level === 'project').map(f => [f.key, f]));
  const groups = sh6InfoGroups.map(([who, keys]) => {
    const lines = keys.map(key => info.get(key)).filter(Boolean).map(f => sh6Line(f, values[f.key], SH6_PROJECT_ROW, {can:can(f.key), hint:f.when}));
    return lines.length ? sh6Sec(`${who}填写`, null, lines.join('')) : '';
  }).join('');
  const intro = d.closed ? `<p class="sh6-note">${icon('edit')}<span>项目已归档，只读。</span></p>` : '';
  const hist = s.hist, list = s.list;
  const history = `<details class="sh6-sec sh6-hist" data-sh6-rp-hist${hist ? ' open' : ''}><summary><span>修改记录</span>${list ? `<b class="th-n">${list.length}</b>` : ''}${icon('chevron')}</summary>${!hist ? '' : !list ? '<p class="th-none" role="status">正在读取…</p>' : list.length ? `<ol class="fp-events sh6-events">${list.map(sh6HistLine).join('')}</ol>` : '<p class="th-none">项目信息还没有修改记录。</p>'}</details>`;
  const back = s.back ? `<button type="button" class="text-button sh6-back" data-sh6-rp="back">${icon('back')}<span>${esc(sh6Model(p).rows.find(r => r.key === s.back)?.code || '返回这一行')}</span></button>` : '';
  return `<header class="dialog-head"><span class="dk-key"><span>${esc(p.code)}</span></span><h2 id="sh6-panel-title" tabindex="-1">项目信息</h2><button type="button" class="button icon" data-sh6-rp="close" aria-label="关闭" title="关闭">${icon('close')}</button></header>
    <div class="dialog-body sh6-pb">${back}${intro}${groups}${history}<datalist id="sh6-people">${state.members.filter(m => m.active !== 0).map(m => `<option value="${esc(m.name)}">`).join('')}</datalist></div>`;
}
function sh6PanelPaint(focus=false){
  const el = sh6PanelEl(), s = sh6.panel, p = s && project(s.pid), d = p && sh6.data.get(p.id);
  const row = d && s.mode === 'row' && sh6Model(p).rows.find(r => r.key === s.row);
  if(!d || (s.mode === 'row' && (!row || !d.rows[row.key]))){sh6PanelClose(false); return;}
  const top = el.querySelector('.dialog-body')?.scrollTop || 0, active = el.contains(document.activeElement) ? document.activeElement : null;
  const keep = active?.dataset.sh6Pf ? {key:active.dataset.sh6Pf, value:active.value, at:active.selectionStart} : null;
  el.setAttribute('aria-labelledby', 'sh6-panel-title');
  el.innerHTML = (s.mode === 'info' ? sh6InfoHtml(p, d) : sh6PanelHtml(p, d, row)) + sh6Grip();
  sh6PanelWidth(el);
  if(!el.open) el.show();
  el.querySelector('.dialog-body').scrollTop = focus ? 0 : top;
  if(focus){
    const field = s.focus && el.querySelector(`[data-sh6-pf="${s.focus}"]`);
    if(field){field.focus({preventScroll:true}); field.closest('.sh6-ln')?.scrollIntoView({block:'center'});}
    else el.querySelector('h2').focus({preventScroll:true});
    s.focus = '';
  }else if(keep){
    const again = el.querySelector(`[data-sh6-pf="${keep.key}"]`);
    if(again){again.value = keep.value; again.focus({preventScroll:true}); try{again.setSelectionRange(keep.at, keep.at);}catch{/* A date or a select has no caret. */}}
  }
  if(s.toHist){s.toHist = false; el.querySelector('[data-sh6-rp-hist]')?.scrollIntoView({block:'start'});}
}
// One field of the open panel, after a save or another person's change; a field being typed in is left alone.
function sh6PanelField(rowKey, field){
  const s = sh6.panel, el = document.getElementById('sh6-panel');
  if(!s || !el?.open) return;
  const p = project(s.pid), d = p && sh6.data.get(p.id), f = sh6F(d, field);
  if(!d || !f) return;
  const row = rowKey === SH6_PROJECT_ROW ? null : sh6Model(p).rows.find(r => r.key === rowKey);
  if(rowKey !== SH6_PROJECT_ROW && (!row || d.rows[rowKey] !== d.rows[s.row])) return;
  for(const line of el.querySelectorAll(`.sh6-ln[data-sh6-pl="${field}"]`)){
    const box = line.querySelector('.sh6-lv');
    if(box.contains(document.activeElement)) continue;
    const info = line.dataset.r === SH6_PROJECT_ROW, data = info ? null : d.rows[s.row];
    const can = !d.closed && (info ? Boolean(d.project?.can?.includes(field)) && s.mode === 'info' : sh6CanField(data, field));
    const value = info ? d.project?.values?.[field] : data?.values?.[field];
    box.innerHTML = sh6PanelInput(f, value, can, line.dataset.r);
  }
}
function sh6PanelOpen(root, rowKey, history=false){
  const pid = Number(root.dataset.project);
  sh6ClosePop(root, false);
  sh6.panel = {pid, mode:'row', row:rowKey, hist:history, list:null, toHist:history, other:new Set(), info:false, focus:''};
  sh6PanelPaint(true);
  sh6MarkOpen(root);
  if(history) sh6PanelHistory();
}
function sh6InfoOpen(root, focus='', back=null){
  const pid = Number(root.dataset.project);
  sh6ClosePop(root, false);
  sh6.panel = {pid, mode:'info', row:'', back, hist:false, list:null, other:new Set(), focus};
  sh6PanelPaint(true);
  sh6MarkOpen(root);
}
function sh6PanelClose(refocus=true){
  const el = document.getElementById('sh6-panel'), s = sh6.panel, root = sh6PanelRoot();
  sh6.panel = null;
  if(el){if(el.open) el.close(); el.innerHTML = '';}
  if(root){
    sh6MarkOpen(root);
    if(refocus && s) (s.mode === 'info' ? root.querySelector('[data-action="view-sh6-info"]') : root.querySelector(`tr[data-row="${s.row}"] .sh6-open`) || root.querySelector(`tr[data-leaf="${s.row}"] .xs-title`) || root.querySelector('.sh6-box'))?.focus({preventScroll:true});
  }
}
function sh6MarkOpen(root){
  for(const tr of root.querySelectorAll('tr.is-open')) tr.classList.remove('is-open');
  const s = sh6.panel;
  if(s && s.mode === 'row' && s.pid === Number(root.dataset.project)) for(const tr of root.querySelectorAll(`tr[data-row="${s.row}"],tr[data-leaf="${s.row}"]`)) tr.classList.add('is-open');
  root.querySelector('[data-action="view-sh6-info"]')?.setAttribute('aria-pressed', String(Boolean(s && s.mode === 'info')));
}
// The history of every field of the row (or of the project information), newest first. The server keeps it per field.
async function sh6PanelHistory(){
  const s = sh6.panel, d = s && sh6.data.get(s.pid);
  if(!s || !d) return;
  try{
    const info = s.mode === 'info', rowKey = info ? SH6_PROJECT_ROW : s.row;
    const cols = (d.fields || []).filter(f => f.source === 'manual' && (f.level === 'project') === info);
    const lists = await Promise.all(cols.map(c => api(`projects/${s.pid}/sheet/history?row=${rowKey}&field=${c.key}`).then(r => r.history.map(e => ({...e, label:c.label})))));
    if(sh6.panel !== s) return;
    s.list = lists.flat().sort((a,b) => a.at < b.at ? 1 : a.at > b.at ? -1 : 0).slice(0, 100);
  }catch(error){if(sh6.panel === s){s.list = []; sh6Fail(error);}}
  if(sh6.panel === s) sh6PanelPaint();
}
function sh6PanelChange(input){
  const s = sh6.panel, root = sh6PanelRoot();
  if(!s || !root || !input.dataset.sh6Pf) return;
  const shown = input.matches('input.dk-date') && input.previousElementSibling;
  if(shown?.classList.contains('dk-dshow')){shown.textContent = input.value ? sh6Day(input.value) : shown.dataset.none || ''; shown.classList.toggle('is-none', !input.value);}
  const d = sh6.data.get(s.pid), f = sh6F(d, input.dataset.sh6Pf);
  if(!f || input.value === input.dataset.was) return;
  if(f.type === 'date' && input.value && !/^(20|21)\d\d-/.test(input.value)) return;
  const value = f.type === 'bool' ? (input.value === '' ? '' : input.value === '1') : sh6Parse(f.type, input.value);
  if(value === undefined){
    showToast(f.type === 'date' ? `${f.label}需要有效日期（年-月-日）。` : `${f.label}需要填写${f.type === 'integer' ? '整数' : '数字'}。`, true);
    input.value = input.dataset.was ?? '';
    return;
  }
  input.dataset.was = input.value;
  sh6SaveField(root, input.dataset.r || s.row, f.key, value).then(() => {if(sh6.panel === s && s.hist) sh6PanelHistory();});
}

/* ---------- 10. Reading and saving ---------- */
function sh6Take(pid, result){
  const d = sh6.data.get(pid);
  if(!d || !result?.rows) return;
  d.revision = result.revision;
  for(const payload of Object.values(result.rows)) for(const key of payload.keys) d.rows[key] = payload;
  if(result.project) d.project = result.project;
  if(result.fields){d.fields = result.fields; d.meta = null; d.add = Boolean(result.add);}
}
async function sh6Load(pid, quiet=false){
  const have = sh6.data.get(pid), uid = state.user.id;
  try{
    const next = await api(`projects/${pid}/sheet${quiet && have ? `?since=${have.revision}` : ''}`);
    if(state?.user.id !== uid) return false;
    sh6.failed = 0;
    if(next.unchanged) return false;
    const same = have && JSON.stringify(have.rows) === JSON.stringify(next.rows) && JSON.stringify(have.project) === JSON.stringify(next.project) && have.money === next.money && have.closed === next.closed;
    sh6.data.set(pid, {...next, uid, stamp:state.revision});
    return !same;
  }catch(error){
    if(!have){sh6.failed = pid; return true;}
    return false;
  }
}
function sh6Busy(root){
  const active = document.activeElement, panel = document.getElementById('sh6-panel');
  return Boolean(root.querySelector('.sh6-ed')) || (root.contains(active) || Boolean(panel?.contains(active))) && active.matches('input,textarea,select');
}
// Redraws the table and the foot line. The toolbar stays as it is, so an open menu and the search box are not replaced.
function sh6Paint(root){
  const p = project(Number(root.dataset.project));
  if(!p){root.innerHTML = ''; return;}
  const body = root.querySelector('.sh6-body');
  if(!body || Boolean(root.querySelector('.sh6-tools')) !== sh6Model(p).rows.length > 0){root.innerHTML = sh6Frame(p); sh6After(root, p); return;}
  const ui = sh6Ui(p.id), box = root.querySelector('.sh6-box');
  if(box){ui.sx = box.scrollLeft; ui.sy = box.scrollTop;}
  const active = body.contains(document.activeElement) ? document.activeElement : null;
  const keep = active?.dataset.fk ? {key:active.dataset.fk, value:active.value, was:active.dataset.was, at:active.matches('input[type=text]') ? active.selectionStart : null} : null;
  const inBox = Boolean(active?.closest('.sh6-box')) || ui.focus;
  body.innerHTML = sh6Body(p);
  sh6After(root, p);
  const fresh = root.querySelector('.sh6-box');
  if(keep){
    const again = body.querySelector(`[data-fk="${CSS.escape(keep.key)}"]`);
    if(again){
      if(again.matches('input[type=text]')){again.value = keep.value; if(keep.was != null) again.dataset.was = keep.was;}
      again.focus({preventScroll:true});
      if(keep.at != null) again.setSelectionRange(keep.at, keep.at);
    }else if(fresh && inBox) fresh.focus({preventScroll:true});
  }else if(fresh && inBox) fresh.focus({preventScroll:true});
  ui.focus = false;
}
// Column widths a person drags (v6ResizeColumns, kept per arrangement). The helper sizes the header cells; the
// table lays out by its <col> elements (table-layout: fixed), so their widths follow the header cells, and the
// frozen columns of the WBS arrangement move their left edges with them.
function sh6Resize(root){
  const table = root.querySelector('.sh6-box > table');
  if(!table) return;
  const head = table.tHead.rows[table.tHead.rows.length - 1], cols = table.querySelectorAll(':scope > colgroup > col');
  const wbs = table.classList.contains('sh6-wt');
  const mirror = () => {
    [...head.cells].forEach((th, i) => {if(cols[i] && cols[i].style.width !== th.style.width) cols[i].style.width = th.style.width;});
    if(!wbs) return;
    const w = cls => head.querySelector(`.${cls}`)?.getBoundingClientRect().width || 0;
    table.style.setProperty('--k0', `${Math.round(w('sh6-k0'))}px`);
    if(head.querySelector('.sh6-k1')){table.style.setProperty('--k1', `${Math.round(w('sh6-k1'))}px`); table.style.setProperty('--k2', `${Math.round(w('sh6-k2'))}px`);}
  };
  if(!table.sh6Obs){
    table.sh6Obs = new MutationObserver(mirror);
    table.sh6Obs.observe(table.tHead, {attributes:true, attributeFilter:['style'], subtree:true});
  }
  if(typeof v6ResizeColumns === 'function'){
    const last = head.cells.length - 1;
    try{v6ResizeColumns(table, table.dataset.rzKey, {min:56, fixed:wbs ? [0, last] : [last], onResize:mirror});}catch(error){console.error(error);}
  }
  mirror();
}
// Whether columns lie beyond the right edge of the box: the frozen action column then shows a soft edge.
function sh6Edge(box){if(box) box.classList.toggle('sh6-more-r', box.scrollLeft + box.clientWidth < box.scrollWidth - 1);}
// A head of an added column keeps one line, like the step heads beside it: a column narrower than its head (in the
// language shown) widens to fit it. Run again after the page language has been applied to the new text.
function sh6HeadFit(root){
  for(const th of root.querySelectorAll('.xs-t.sh6-wt thead th.sh6-h')){
    const text = th.querySelector('.sh6-hl>span'), mark = th.querySelector('.sh6-hm');
    if(!text) continue;
    const cs = getComputedStyle(text), ctx = (sh6.canvas ??= document.createElement('canvas')).getContext('2d');
    ctx.font = `${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
    const pad = parseFloat(getComputedStyle(th).paddingLeft) + parseFloat(getComputedStyle(th).paddingRight);
    const need = Math.ceil(ctx.measureText(text.textContent).width + (mark ? mark.getBoundingClientRect().width + 6 : 0) + (th.querySelector('.sh6-ofx') ? 26 : 0) + pad + 4);
    if(need > th.getBoundingClientRect().width + 1) th.style.width = `${need}px`;
  }
}
function sh6After(root, p){
  const ui = sh6Ui(p.id), box = root.querySelector('.sh6-box');
  sh6HeadFit(root);
  requestAnimationFrame(() => requestAnimationFrame(() => {if(root.isConnected){sh6HeadFit(root); sh6Edge(root.querySelector('.sh6-box'));}}));
  sh6Resize(root);
  sh6Fit(root);
  if(box){box.scrollLeft = ui.sx; box.scrollTop = ui.sy; sh6Edge(box); box.addEventListener('scroll', () => sh6Edge(box), {passive:true});}
  if(ui.sel && sh6Mode() === 'wbs') sh6Select(root, ui.sel.r, ui.sel.c, false);
  sh6SyncTools(root);
  sh6PaintConfirm(root);
  sh6PaintPop(root);
  if(sh6.panel?.pid === p.id && !document.getElementById('sh6-panel')?.contains(document.activeElement)) sh6PanelPaint();
}
// Brings the toolbar in line with the state without replacing a control the person is using.
function sh6SyncTools(root){
  const tools = root.querySelector('.sh6-tools');
  if(!tools) return;
  const p = project(Number(root.dataset.project)), ui = sh6Ui(p.id), d = sh6.data.get(p.id), mode = sh6Mode(), n = sh6FilterCount(ui);
  for(const b of tools.querySelectorAll('[data-action="view-sh6-mode"]')) b.setAttribute('aria-pressed', String(b.dataset.id === mode));
  const badge = tools.querySelector('.sh6-filter .tk-n');
  badge.textContent = n; badge.hidden = !n;
  const filter = tools.querySelector('.sh6-filter'), cols = tools.querySelector('.sh6-colsm');
  if(!filter.open) filter.querySelector('.menu-list').innerHTML = sh6FilterMenu(p, sh6Model(p), ui);
  cols.hidden = mode !== 'wbs' || ui.mine;
  // "待我填写": how many rows still wait for the viewer; shown while there are any or while it is on.
  const mine = tools.querySelector('.sh6-mine'), owed = d ? sh6OwedRows(p, d, sh6Model(p)).length : 0;
  if(mine){mine.hidden = !owed && !ui.mine; mine.setAttribute('aria-pressed', String(ui.mine)); mine.querySelector('.tk-n').textContent = owed; mine.querySelector('.tk-n').hidden = !owed;}
  if(cols.hidden) cols.open = false;
  if(!cols.open && d) cols.querySelector('.menu-list').innerHTML = sh6ColsMenu(d);
  // The number of columns the chosen set adds after the steps, as the Filter button counts its conditions.
  const added = d ? sh6ShownExtras(d).filter(c => !c.own).length : 0, mark = cols.querySelector('summary .tk-n');
  mark.textContent = added; mark.hidden = !added;
  sh6Dm(root, p);
  const q = tools.querySelector('[data-sh6-f="q"]');
  if(q !== document.activeElement && q.value !== ui.q) q.value = ui.q;
}
// The list in the open column menu, redrawn after the click that changed it has finished its way through the page.
function sh6ColsRefresh(root, focus){
  setTimeout(() => {
    const cols = root.querySelector('.sh6-colsm'), d = sh6.data.get(Number(root.dataset.project));
    if(!cols || !d) return;
    cols.querySelector('.menu-list').innerHTML = sh6ColsMenu(d);
    if(focus) cols.querySelector(focus)?.focus({preventScroll:true});
  }, 0);
}
function sh6PaintConfirm(root){
  const box = root.querySelector('.sh6-confirm'), paste = sh6Ui(Number(root.dataset.project)).paste;
  if(!box) return;
  box.hidden = !paste;
  box.innerHTML = paste ? `<span>${paste.cells.length ? `将更改 ${paste.cells.length} 个单元格。` : '没有可更改的单元格。'}</span>${paste.skipped ? `<span>${paste.skipped} 个不可填写或格式不符，已跳过。</span>` : ''}<span class="grow"></span>${paste.cells.length ? '<button type="button" class="button compact primary" data-action="view-sh6-paste-go">粘贴</button>' : ''}<button type="button" class="button compact" data-action="view-sh6-paste-no">取消</button>` : '';
}
function sh6Fail(error){showToast(error.message || '保存失败', true);}
// A typed value from what the person typed or pasted; undefined when it cannot be read as the column's type.
function sh6Parse(type, text){
  const raw = String(text ?? '').trim();
  if(raw === '') return '';
  if(type === 'text') return String(text).replace(/\r\n?/g, '\n').trim();
  if(type === 'person'){
    if(raw.startsWith('@')) return undefined;
    const hits = state.members.filter(m => m.name === raw && m.active !== 0);
    return hits.length === 1 ? `@${hits[0].id}` : raw;
  }
  if(type === 'bool') return /^(是|y|yes|true|1|√|能|需要)$/i.test(raw) ? true : /^(否|n|no|false|0|×|不能|不需要)$/i.test(raw) ? false : undefined;
  if(type === 'date'){
    const m = /^(\d{4})[-/.年](\d{1,2})[-/.月](\d{1,2})日?$/.exec(raw);
    if(!m) return undefined;
    const iso = `${m[1]}-${m[2].padStart(2,'0')}-${m[3].padStart(2,'0')}`, date = new Date(`${iso}T00:00:00Z`);
    return Number.isFinite(date.getTime()) && date.toISOString().slice(0,10) === iso ? iso : undefined;
  }
  const number = Number(raw.replace(/[,，\s]/g, '').replace(/%$/, ''));
  if(!Number.isFinite(number) || (type === 'integer' && !Number.isInteger(number))) return undefined;
  return Math.round(number * 100) / 100;
}
function sh6Same(a, b){return (a ?? '') === (b ?? '');}
async function sh6SaveField(root, rowKey, field, value){
  const pid = Number(root.dataset.project), d = sh6.data.get(pid), data = rowKey === SH6_PROJECT_ROW ? d?.project : d?.rows[rowKey];
  if(!data) return;
  const old = data.values[field], was = old ?? '';
  if(sh6Same(old, value)) return;
  // Show the new value at once; a refused save puts the old value back and says why.
  if(value === '') delete data.values[field]; else data.values[field] = value;
  sh6FieldRefresh(root, rowKey, field);
  try{
    sh6Take(pid, await api(`projects/${pid}/sheet`, {method:'PATCH', body:{row:rowKey, field, value, was}}));
  }catch(error){
    const now = rowKey === SH6_PROJECT_ROW ? sh6.data.get(pid)?.project : sh6.data.get(pid)?.rows[rowKey];
    if(now){if(old == null) delete now.values[field]; else now.values[field] = old;}
    sh6Fail(error);
    if(error.status === 409 && await sh6Load(pid) && root.isConnected && !sh6Busy(root)){sh6Paint(root); return;}
    if(root.isConnected) for(const input of root.querySelectorAll(`input[data-sh6-rmk="${rowKey}"][data-field="${field}"]`)){input.value = now?.values[field] ?? ''; input.dataset.was = input.value;}
  }
  if(root.isConnected) sh6FieldRefresh(root, rowKey, field);
}
async function sh6CheckCall(root, method, path, body){
  const pid = Number(root.dataset.project);
  try{
    sh6Take(pid, await api(`projects/${pid}/sheet/checks${path}`, {method, body}));
    const pop = sh6Ui(pid).pop;
    if(pop?.hist) await sh6CheckHistory(root, true);
    return true;
  }catch(error){sh6Fail(error); if(error.status === 404 || error.status === 409) await sh6Load(pid); return false;}
  finally{if(root.isConnected) sh6Paint(root);}
}
async function sh6CheckHistory(root, keep=false){
  const pid = Number(root.dataset.project), pop = sh6Ui(pid).pop;
  if(!pop || pop.kind !== 'step') return;
  if(pop.hist && !keep){pop.hist = null; sh6PaintPop(root); return;}
  try{pop.hist = (await api(`projects/${pid}/sheet/history?row=${pop.r}&field=${encodeURIComponent('check:' + pop.c)}`)).history;}
  catch(error){sh6Fail(error); return;}
  if(sh6Ui(pid).pop === pop) sh6PaintPop(root);
}
// Dates go through V2's own calls: the designer schedule for a row without WBS, the WBS plan for a flow.
// node is a step key, or preparation_total / production_total. Resolves to whether the dates were saved.
async function sh6SaveDates(root, rowKey, node, start, due){
  const c = sh6Ctx(root), {p} = c, row = c.row(rowKey), uid = state.user.id;
  if(!row) return false;
  const old = (node.endsWith('_total') ? row.plan[node] : row.nodes[node]?.dates) || {};
  if((old.start_at || '') === start && (old.due_at || '') === due) return true;
  if(start && due && start > due){showToast('计划完成日期不能早于计划开始日期。', true); return false;}
  // A step's own dates go through the plan's one call (v60-plan.js pl6Move): with the shift switch on, the later
  // steps of the same flow move too, and the notice offers one Undo. Phase totals keep V2's own calls.
  if(!node.endsWith('_total') && !node.startsWith('drawing_group_') && typeof pl6Move === 'function'){
    const unit = row.wbs ? `f:${row.nodes[node]?.owner || 0}:${node}:${row.flow}` : `p:${row.owner}:${node}`;
    if(sh6Ui(p.id).pop?.kind === 'date') sh6Ui(p.id).pop = null;
    const ok = await pl6Move(p, unit, start, due);
    const live = document.querySelector(`sh6-sheet[data-project="${p.id}"]`);
    if(live) sh6Paint(live);
    return ok;
  }
  try{
    if(row.wbs){
      await api('wbs/update', {method:'POST', body:{project:p.id, revision:p.wbs.revision, action:'date', ids:row.ids, trade:row.trade, node, start_at:start, due_at:due}});
      if(sh6Ui(p.id).pop?.kind === 'date') sh6Ui(p.id).pop = null;
      await wbsSync();
    }else{
      // The finish date first when the range moves later, so the server never sees a start after the finish.
      const order = (old.due_at || '') < due ? [['due_at', due], ['start_at', start]] : [['start_at', start], ['due_at', due]];
      for(const [field, value] of order){
        const schedules = project(p.id).step_schedules[row.owner] ??= {};
        if((schedules[node]?.[field] || '') === value) continue;
        const updated = await api(`projects/${p.id}/designers/${row.owner}/schedule/${node}`, {method:'PATCH', body:{field, value, revision:schedules[node]?.revision ?? 0}});
        if(state?.user.id !== uid) return false;
        scheduleChangeSequence++;
        const live = project(p.id).step_schedules[row.owner] ??= {};
        for(const [step, values] of Object.entries(updated.steps || {})) if((live[step]?.revision ?? 0) <= values.revision) live[step] = values;
        delete updated.steps;
        live[node] = updated;
      }
      if(sh6Ui(p.id).pop?.kind === 'date') sh6Ui(p.id).pop = null;
      syncPlanDates();
      const live = document.querySelector(`sh6-sheet[data-project="${p.id}"]`);
      if(live) sh6Paint(live);
    }
    showToast('计划日期已保存');
    return true;
  }catch(error){
    sh6Fail(error);
    if(state?.user.id === uid){
      scheduleChangeSequence++;
      await refreshData(true, true);
      const live = document.querySelector(`sh6-sheet[data-project="${p.id}"]`);
      if(live) sh6Paint(live);
    }
    return false;
  }
}
// A date box in a step row or in the pop-over. A year still being typed is not a date yet.
function sh6DateInput(root, input, rowKey, node){
  if(input.value && !/^(20|21)\d\d-/.test(input.value)) return;
  const row = sh6Ctx(root).row(rowKey), old = row?.nodes[node]?.dates || {}, name = input.dataset.xs || input.dataset.sh6Pdate;
  if(!row || (old[name] || '') === input.value) return;
  const start = name === 'start_at' ? input.value : old.start_at || '', due = name === 'due_at' ? input.value : old.due_at || '';
  sh6SaveDates(root, rowKey, node, start, due).then(ok => {if(!ok && input.isConnected) input.value = old[name] || '';});
}
async function sh6SaveTypeDate(root, input){
  const c = sh6Ctx(root), pop = c.ui.pop, row = pop && c.row(pop.r);
  if(!row || row.wbs) return;
  const step = `drawing_group_${input.dataset.sh6TypeDate}`, schedules = c.p.step_schedules[row.owner] ??= {};
  try{
    schedules[step] = await api(`projects/${c.p.id}/designers/${row.owner}/schedule/${step}`, {method:'PATCH', body:{field:'due_at', value:input.value, revision:schedules[step]?.revision ?? 0}});
    scheduleChangeSequence++;
    showToast('计划日期已保存');
  }catch(error){sh6Fail(error); input.value = schedules[step]?.due_at || '';}
}
// V2's own switch for a DFMEA that the project does not need; only its designer has it.
async function sh6Waive(root, select){
  const pid = Number(select.dataset.sh6Dfmea), uid = state.user.id;
  select.disabled = true;
  try{
    await api(`${fileBase(pid)}/dfmea`, {method:'POST', body:{skip:select.value === 'waived'}});
    await refreshFileBoard(uid);
    showToast(select.value === 'waived' ? 'DFMEA 已免做' : 'DFMEA 已改为需要做');
  }catch(error){sh6Fail(error);}
  const live = document.querySelector(`sh6-sheet[data-project="${pid}"]`);
  if(live) sh6Paint(live);
}
// Files go through V2's own upload; a file of a WBS flow is then linked to the flow with V2's own call.
async function sh6Upload(root, rowKey, key, files, group=''){
  const c = sh6Ctx(root), {p} = c, row = c.row(rowKey), n = row?.nodes[key], uid = state.user.id;
  if(!n || !files.length || !sh6CanUpload(p, n)) return;
  const id = sh6UpKey(p.id, row, key);
  if(sh6.up.has(id)){showToast('这一步正在上传，请稍候。'); return;}
  const query = new URLSearchParams({owner:String(uid), category:key});
  if(group) query.set('group', group);
  const errors = [], saved = [];
  const show = () => {const live = document.querySelector(`sh6-sheet[data-project="${p.id}"]`); if(live && !sh6Busy(live)) sh6Paint(live);};
  for(const [index, file] of files.entries()){
    sh6.up.set(id, {name:`${index + 1}/${files.length} · ${file.name}`, pct:0});
    show();
    try{
      if(!file.size || file.size > LIMITS.file) throw new Error(`文件须大于 0 字节且不超过 ${size(LIMITS.file)}`);
      let shown = 0;
      const done = await uploadRaw(`${fileBase(p.id)}/upload`, file, {query:query.toString(), onProgress:(loaded, total) => {
        const pct = Math.round(loaded * 100 / total), up = sh6.up.get(id);
        if(!up || pct - shown < 4) return;
        shown = up.pct = pct;
        const bar = document.querySelector(`sh6-sheet[data-project="${p.id}"] [data-at="${CSS.escape(`${row.key}:${key}`)}"] .sh6-prog i`);
        if(bar) bar.style.width = `${pct}%`;
      }});
      saved.push(done.id);
    }catch(error){errors.push(`${file.name}：${error.message}`);}
  }
  try{
    if(row.wbs && key !== 'brief'){
      let revision = project(p.id)?.wbs?.revision;
      for(const file of saved){
        await api('wbs/update', {method:'POST', body:{project:p.id, revision, action:'files', ids:row.ids, trade:row.trade, file}});
        revision = (await api('state')).projects.find(x => x.id === p.id)?.wbs?.revision;
      }
    }
  }catch(error){errors.push(`已上传，但没有关联到这条流程：${error.message}`);}
  sh6.up.delete(id);
  if(state?.user.id !== uid) return;
  await refreshFileBoard(uid);
  show();
  showToast([`已保存 ${saved.length}/${files.length} 份文件`, ...errors].join('；'), errors.length > 0);
}

/* ---------- 11. Selection, editing in place, paste (the WBS arrangement) ---------- */
function sh6Grid(root){
  const c = sh6Ctx(root), folded = sh6Folded(c.p.id);
  const rows = sh6Filter(c.p, c.model, c.ui).filter(g => !folded.has(g.id)).flatMap(g => g.rows);
  const {steps, extras} = sh6WbsCols(c.p, c.d, c.ui, rows);
  return {c, rows, cols:[...steps, ...extras]};
}
function sh6Reveal(root, cell){
  const box = root.querySelector('.sh6-box');
  if(!box || !cell) return;
  const head = box.querySelector('thead').offsetHeight, left = box.querySelector('tbody tr[data-row] > .sh6-k3'), right = box.querySelector('tbody tr[data-row] > .sh6-ka');
  const frame = box.getBoundingClientRect(), at = cell.getBoundingClientRect();
  const edge = left ? left.getBoundingClientRect().right - frame.left : 0, end = right ? frame.left + box.clientWidth - right.offsetWidth : frame.left + box.clientWidth;
  if(at.top < frame.top + head) box.scrollTop -= frame.top + head - at.top;
  else if(at.bottom > frame.top + box.clientHeight) box.scrollTop += at.bottom - frame.top - box.clientHeight;
  if(at.left < frame.left + edge) box.scrollLeft -= frame.left + edge - at.left;
  else if(at.right > end) box.scrollLeft += at.right - end;
}
// The keys of the selected cells, top to bottom: one cell, or a range down one column (shift, or the fill handle).
function sh6SelKeys(ui){
  if(!ui.sel) return [];
  if(!ui.sel.to) return [ui.sel.r];
  const keys = ui.selKeys, a = keys.indexOf(ui.sel.r), b = keys.indexOf(ui.sel.to);
  return a < 0 || b < 0 ? [ui.sel.r] : keys.slice(Math.min(a, b), Math.max(a, b) + 1);
}
function sh6Select(root, r, c, reveal=true, to=null){
  const ui = sh6Ui(Number(root.dataset.project));
  for(const x of root.querySelectorAll('.sh6-c.is-sel')) x.classList.remove('is-sel', 'is-a', 'is-z');
  for(const x of root.querySelectorAll('.sh6-c > :is(.sh6-hist-btn,.sh6-fill)')) x.remove();
  ui.sel = r ? {r, c, to:to && to !== r ? to : null} : null;
  if(!r) return null;
  ui.selKeys = sh6Grid(root).rows.map(x => x.key);
  const keys = sh6SelKeys(ui), cells = keys.map(key => sh6Cell(root, key, c)).filter(Boolean);
  if(!cells.length) return null;
  for(const cell of cells) cell.classList.add('is-sel');
  cells[0].classList.add('is-a'); cells.at(-1).classList.add('is-z');
  // The tools sit on the cell the selection ends in: the history of a single field, the fill handle.
  const end = cells.at(-1);
  if(!ui.sel.to) end.insertAdjacentHTML('beforeend', sh6CellTools(end));
  else if(end.classList.contains('can-edit') || cells[0].classList.contains('can-edit')) end.insertAdjacentHTML('beforeend', sh6FillHandle());
  if(reveal) sh6Reveal(root, sh6Cell(root, ui.sel.to || r, c));
  return sh6Cell(root, r, c);
}
function sh6Move(root, dr, dc, extend=false){
  const {c, rows, cols} = sh6Grid(root), sel = c.ui.sel;
  if(!rows.length || !cols.length) return;
  if(extend && sel && dr){
    const at = rows.findIndex(x => x.key === (sel.to || sel.r)), next = rows[Math.max(0, Math.min(rows.length - 1, at + dr))];
    if(next) sh6Select(root, sel.r, sel.c, true, next.key);
    return;
  }
  let r = sel ? rows.findIndex(x => x.key === (dr > 0 && sel.to ? sh6SelKeys(c.ui).at(-1) : sel.r)) : 0, k = sel ? cols.findIndex(x => x.key === sel.c) : 0;
  if(r < 0) r = 0;
  if(k < 0) k = 0;
  if(sel){r = Math.max(0, Math.min(rows.length - 1, r + dr)); k = Math.max(0, Math.min(cols.length - 1, k + dc));}
  sh6Select(root, rows[r].key, cols[k].key);
}
// Fill down, as in Excel: the value of the first cell goes to the other cells of the range that the viewer may
// write. Ctrl+D (⌘D) on one cell takes the value of the cell above it.
async function sh6FillDown(root){
  const {c, rows} = sh6Grid(root), sel = c.ui.sel, col = sel && sh6ExtraCols(c.d).find(x => x.key === sel.c);
  if(!sel || col?.kind !== 'field' || c.d.closed) return false;
  let keys = sh6SelKeys(c.ui);
  if(keys.length === 1){
    const at = rows.findIndex(x => x.key === sel.r);
    if(at < 1) return false;
    keys = [rows[at - 1].key, sel.r];
  }
  const source = rows.find(x => x.key === keys[0]), value = sh6Val(c.p, c.d, source, col.key) ?? '';
  const cells = [];
  let skipped = 0;
  for(const key of keys.slice(1)){
    const row = rows.find(x => x.key === key), data = c.d.rows[key];
    if(!row || !data || !sh6Applies(c.d, row, col.key) || !sh6CanField(data, col.key) || sh6IsInfo(c.d, col.key) || sh6IsAuto(c.d, col.key)){skipped++; continue;}
    // A merged flow appears once; its keys all point at the same row data.
    if(cells.some(x => c.d.rows[x.row] === data)) continue;
    if(!sh6Same(data.values[col.key], value)) cells.push({row:key, field:col.key, value});
  }
  if(!cells.length){showToast(skipped ? `${skipped} 格你不能填写，没有改动。` : '下面的格子已经是这个值。'); return true;}
  await sh6Batch(root, cells, skipped ? `已向下填充 ${cells.length} 格，${skipped} 格你不能填写，已跳过` : `已向下填充 ${cells.length} 格`);
  return true;
}
// Saves a block of cells through the sheet's batch call: all of them or none.
async function sh6Batch(root, cells, done){
  const pid = Number(root.dataset.project), ui = sh6Ui(pid);
  try{
    sh6Take(pid, await api(`projects/${pid}/sheet/batch`, {method:'POST', body:{cells}}));
    showToast(done);
  }catch(error){sh6Fail(error); if(error.status === 409 || error.status === 404) await sh6Load(pid);}
  ui.focus = true;
  if(root.isConnected) sh6Paint(root);
}
// The fill handle: dragging it down the column marks the range; letting go fills it.
function sh6FillDrag(root, event){
  const ui = sh6Ui(Number(root.dataset.project)), sel = ui.sel, box = root.querySelector('.sh6-box');
  if(!sel || !box) return;
  event.preventDefault(); event.stopPropagation();
  const start = sel.r, col = sel.c;
  let last = sel.to || start, timer = 0, y = event.clientY;
  // The handle is redrawn as the range grows, so the drag is followed on the window, not on the handle.
  document.body.classList.add('sh6-filling');
  const pick = () => {
    const frame = box.getBoundingClientRect();
    const tr = document.elementsFromPoint(frame.left + 8 + (root.querySelector(`tr[data-row] > [data-col="${CSS.escape(col)}"]`)?.getBoundingClientRect().left - frame.left || 0), Math.max(frame.top + 1, Math.min(frame.bottom - 2, y)))
      .map(el => el.closest?.('tr[data-row]')).find(Boolean);
    const keys = ui.selKeys, a = keys.indexOf(start), b = tr ? keys.indexOf(tr.dataset.row) : -1;
    const next = b >= a ? keys[b] : start;
    if(next && next !== last){last = next; sh6Select(root, start, col, false, next);}
  };
  // Near the bottom of the box the table scrolls on, so a long column can be filled in one drag.
  const scroll = () => {
    const frame = box.getBoundingClientRect(), edge = frame.bottom - 28;
    if(y > edge){box.scrollTop += Math.min(24, (y - edge) / 2 + 4); pick();}
    timer = requestAnimationFrame(scroll);
  };
  const move = ev => {y = ev.clientY; pick();};
  const up = () => {
    cancelAnimationFrame(timer);
    window.removeEventListener('pointermove', move, true); window.removeEventListener('pointerup', up, true); window.removeEventListener('pointercancel', up, true);
    document.body.classList.remove('sh6-filling');
    if(last !== start) sh6FillDown(root);
  };
  window.addEventListener('pointermove', move, true); window.addEventListener('pointerup', up, true); window.addEventListener('pointercancel', up, true);
  timer = requestAnimationFrame(scroll);
}
function sh6Edit(root, typed){
  const c = sh6Ctx(root), sel = c.ui.sel, cell = sel && sh6Cell(root, sel.r, sel.c), col = sel && sh6ExtraCols(c.d).find(x => x.key === sel.c);
  if(!cell || col?.kind !== 'field' || !cell.classList.contains('can-edit') || c.d.closed || cell.querySelector('.sh6-ed')) return false;
  sh6ClosePop(root, false);
  const value = c.d.rows[sel.r]?.values[col.key], label = `${col.label}`;
  let html;
  if(col.type === 'text') html = `<textarea class="sh6-ed" rows="4" maxlength="2000" aria-label="${esc(label)}"></textarea>`;
  else if(col.type === 'bool') html = `<select class="sh6-ed" aria-label="${esc(label)}"><option value=""></option><option value="1">是</option><option value="0">否</option></select>`;
  else if(col.type === 'date') html = `<input class="sh6-ed" type="date" aria-label="${esc(label)}">`;
  else if(col.type === 'person') html = `<input class="sh6-ed" type="text" maxlength="80" list="sh6-people-cell" autocomplete="off" aria-label="${esc(label)}"><datalist id="sh6-people-cell">${state.members.filter(m => m.active !== 0).map(m => `<option value="${esc(m.name)}">`).join('')}</datalist>`;
  else html = `<input class="sh6-ed" type="text" inputmode="decimal" autocomplete="off" aria-label="${esc(label)}">`;
  cell.insertAdjacentHTML('beforeend', html);
  cell.classList.add('is-edit');
  const ed = cell.querySelector('.sh6-ed');
  ed.value = typed != null && col.type !== 'bool' && col.type !== 'date' ? typed : col.type === 'bool' ? (value == null ? '' : value ? '1' : '0') : col.type === 'person' ? sh6FieldText('person', value) : value ?? '';
  ed.dataset.was = ed.value;
  ed.focus({preventScroll:true});
  if(typed == null) ed.select?.(); else ed.setSelectionRange?.(ed.value.length, ed.value.length);
  sh6Reveal(root, cell);
  return true;
}
// Ends the edit. Returns false when the text cannot be read as the column's type; the editor then stays open.
function sh6Commit(root, save=true){
  const ed = root.querySelector('.sh6-ed');
  if(!ed || ed.dataset.done) return true;
  const c = sh6Ctx(root), cell = ed.closest('td'), rowKey = cell.parentElement.dataset.row, col = sh6ExtraCols(c.d).find(x => x.key === cell.dataset.col);
  const finish = () => {ed.dataset.done = '1'; cell.classList.remove('is-edit'); cell.querySelector('datalist')?.remove(); ed.remove();};
  if(!save || ed.value === ed.dataset.was){finish(); return true;}
  const value = col.type === 'bool' ? (ed.value === '' ? '' : ed.value === '1') : sh6Parse(col.type, ed.value);
  if(value === undefined){
    showToast(col.type === 'date' ? `${col.label}需要有效日期（年-月-日）。` : `${col.label}需要填写${col.type === 'integer' ? '整数' : '数字'}。`, true);
    return false;
  }
  finish();
  sh6SaveField(root, rowKey, col.key, value);
  return true;
}
function sh6Table(text){
  const rows = text.replace(/\r\n?/g, '\n').replace(/\n$/, '').split('\n').map(line => line.split('\t').map(cell => /^".*"$/s.test(cell) ? cell.slice(1, -1).replace(/""/g, '"') : cell));
  return rows.length === 1 && rows[0].length === 1 && rows[0][0] === '' ? [] : rows;
}
// A block copied in Excel fills right and down from the selected cell. Nothing is saved before the person confirms.
function sh6Paste(root, text){
  const {c, rows, cols} = sh6Grid(root), sel = c.ui.sel;
  let block = sh6Table(text);
  if(!sel || !block.length) return false;
  const keys = sh6SelKeys(c.ui), r0 = rows.findIndex(x => x.key === keys[0]), k0 = cols.findIndex(x => x.key === sel.c);
  if(r0 < 0 || k0 < 0 || cols[k0].kind !== 'field') return false;
  // One copied cell pasted over a selected range fills the range, as in Excel.
  if(block.length === 1 && block[0].length === 1 && keys.length > 1) block = keys.map(() => [block[0][0]]);
  const cells = [];
  let skipped = 0;
  block.forEach((line, i) => line.forEach((raw, j) => {
    const row = rows[r0 + i], col = cols[k0 + j], data = row && c.d.rows[row.key];
    if(!row || !col || col.kind !== 'field' || !sh6Applies(c.d, row, col.key) || !sh6CanField(data, col.key)){skipped++; return;}
    const value = sh6Parse(col.type, raw);
    if(value === undefined){skipped++; return;}
    if(!sh6Same(data.values[col.key], value)) cells.push({row:row.key, field:col.key, value});
  }));
  c.ui.paste = {cells, skipped};
  sh6PaintConfirm(root);
  root.querySelector('.sh6-confirm button')?.focus();
  return true;
}
async function sh6PasteGo(root){
  const pid = Number(root.dataset.project), ui = sh6Ui(pid), cells = ui.paste?.cells || [];
  ui.paste = null; ui.focus = true;
  if(!cells.length){sh6Paint(root); return;}
  try{
    const result = await api(`projects/${pid}/sheet/batch`, {method:'POST', body:{cells}});
    sh6Take(pid, result);
    showToast(`已更改 ${cells.length} 个单元格`);
  }catch(error){sh6Fail(error);}
  if(root.isConnected) sh6Paint(root);
}
// The step window is the project page's. A step of nobody has no window; its files and checklist are in the pop-over.
function sh6OpenStep(root, rowKey, key){
  const c = sh6Ctx(root), row = c.row(rowKey), n = row?.nodes[key];
  if(!n) return;
  if(!n.owner){sh6OpenPop(root, {kind:'step', r:rowKey, c:key}); return;}
  sh6ClosePop(root, false);
  if(sh6.panel) sh6PanelClose(false);
  if(typeof window.pp6OpenStep === 'function' && window.pp6OpenStep(c.p.id, n.owner, key, row.wbs ? row.flow : null)) return;
  showProject(c.p, n.owner, 'files');
}
// Which designer's window a row of the step table opens: the row's own, or for a step of several people the
// viewer's share, else the first share still open.
function sh6StepTarget(o){
  if(o.leaf) return o.leaf.n.owner ? o.leaf : null;
  const leaves = o.sum.people ? o.sum.people.flatMap(who => who.leaves) : o.sum.leaves || [];
  const mine = leaves.filter(x => x.n.owner === state.user.id), pool = (mine.length ? mine : leaves).filter(x => x.n.owner);
  return pool.find(x => x.state !== 'done' && x.state !== 'waived') || pool[0] || null;
}

/* ---------- 12. Events ---------- */
function sh6Bind(root, p){
  root.dataset.project = p.id;
  if(!root.sh6Bound){
    root.sh6Bound = true;
    root.addEventListener('click', event => sh6Click(root, event));
    root.addEventListener('dblclick', event => {if(event.target.closest('td.is-field') && !event.target.closest('.sh6-ed')) sh6Edit(root);});
    root.addEventListener('keydown', event => sh6Key(root, event));
    root.addEventListener('input', event => {
      const f = event.target.closest('[data-sh6-f="q"]');
      if(f){sh6Ui(Number(root.dataset.project)).q = f.value; sh6Paint(root);}
    });
    root.addEventListener('change', event => sh6Change(root, event));
    root.addEventListener('submit', event => sh6Submit(root, event));
    root.addEventListener('focusin', event => {if(event.target.matches?.('input[data-sh6-rmk]') && event.target.dataset.was == null) event.target.dataset.was = event.target.value;});
    root.addEventListener('focusout', event => {
      const t = event.target;
      if(t.matches?.('.sh6-ed') && !t.dataset.done) setTimeout(() => {if(t.isConnected && document.activeElement !== t && !sh6Commit(root)) t.focus();}, 0);
      if(t.matches?.('input[type=date][data-typing]')){delete t.dataset.typing; sh6DateChange(root, t);}
    });
    root.addEventListener('scroll', event => {
      if(!event.target.matches?.('.sh6-box')) return;
      const ui = sh6Ui(Number(root.dataset.project));
      ui.sx = event.target.scrollLeft; ui.sy = event.target.scrollTop;
      if(ui.pop){
        const at = sh6Anchor(root, ui.pop)?.getBoundingClientRect(), frame = event.target.getBoundingClientRect();
        if(ui.pop.kind === 'fill') sh6PlacePop(root);
        else if(!at || ui.pop.kind === 'menu' || at.bottom < frame.top || at.top > frame.bottom || at.right < frame.left || at.left > frame.right) sh6ClosePop(root, false); else sh6PlacePop(root);
      }
    }, true);
    root.addEventListener('paste', event => {
      if(event.target.closest('input,textarea,select') || !event.target.closest('.sh6-box')) return;
      if(sh6Paste(root, event.clipboardData?.getData('text/plain') || '')) event.preventDefault();
    });
    root.addEventListener('copy', event => {
      const pid = Number(root.dataset.project), ui = sh6Ui(pid);
      if(event.target.closest('input,textarea,select') || !ui.sel || String(getSelection())) return;
      const c = sh6Ctx(root), col = sh6ExtraCols(c.d).find(x => x.key === ui.sel.c);
      if(col?.kind !== 'field') return;
      // A range copies as one column of lines, so it pastes into Excel as it was.
      const text = sh6SelKeys(ui).map(key => {const row = c.row(key), value = row ? sh6Val(c.p, c.d, row, col.key) : ''; return col.type === 'date' ? value || '' : sh6FieldText(col.type, value);});
      event.clipboardData.setData('text/plain', text.join('\n'));
      event.preventDefault();
    });
    root.addEventListener('pointerdown', event => {if(event.button === 0 && event.target.matches?.('.sh6-fill')) sh6FillDrag(root, event);});
    // A file dropped on a step cell (or on the files cell of a step row) goes to that step.
    const drop = target => {
      const cell = target.closest?.('td.is-step, td.sh6-fl[data-at]');
      if(!cell) return null;
      const [rowKey, key] = cell.dataset.at.split(':'), c = sh6Ctx(root), n = c.row(rowKey)?.nodes[key];
      return n && sh6CanUpload(c.p, n) ? cell : null;
    };
    root.addEventListener('dragover', event => {
      if(![...event.dataTransfer?.types || []].includes('Files')) return;
      const cell = drop(event.target);
      root.querySelector('.is-drop')?.classList.remove('is-drop');
      if(!cell) return;
      event.preventDefault();
      cell.classList.add('is-drop');
    });
    root.addEventListener('dragleave', event => {if(!event.relatedTarget || !event.target.closest('td')?.contains(event.relatedTarget)) root.querySelector('.is-drop')?.classList.remove('is-drop');});
    root.addEventListener('drop', event => {
      const cell = root.querySelector('.is-drop');
      if(!cell) return;
      event.preventDefault();
      cell.classList.remove('is-drop');
      const [rowKey, key] = cell.dataset.at.split(':');
      sh6Upload(root, rowKey, key, [...event.dataTransfer.files]);
    });
  }
  sh6After(root, p);
  const d = sh6.data.get(p.id);
  // Read on demand: the first time, for another person, or after the project's state moved on.
  if(!p.review_only && (!d || d.uid !== state.user.id || d.stamp !== state.revision)){
    if(d && d.uid !== state.user.id) sh6.data.delete(p.id);
    sh6Load(p.id).then(changed => {if(changed && root.isConnected && !sh6Busy(root)) sh6Paint(root);});
  }
}
function sh6Click(root, event){
  const target = event.target, ui = sh6Ui(Number(root.dataset.project));
  if(ui.pop && !target.closest('.sh6-layer') && !target.closest('[data-action]')) sh6ClosePop(root, false);
  for(const menu of root.querySelectorAll(':is(.sh6-tools,.sh6-bulk) details[open]')) if(!menu.contains(target)) menu.open = false;
  if(target.matches('input[data-sh6-pick], input[data-sh6-pickall]')) return sh6Pick(root, target, event.shiftKey);
  const cell = target.closest('td.sh6-c');
  if(!cell || target.closest('.sh6-ed') || target.closest('.sh6-hist-btn') || target.closest('.sh6-fill')) return;
  if(root.querySelector('.sh6-ed') && !sh6Commit(root)) return;
  const rowKey = cell.parentElement?.dataset.row, key = cell.dataset.col;
  if(!rowKey) return;
  event.preventDefault();
  // Shift and a click in the same column marks a range, for a fill down or a paste of one value.
  if(event.shiftKey && ui.sel && ui.sel.c === key && cell.classList.contains('is-field')){sh6Select(root, ui.sel.r, key, false, rowKey); root.querySelector('.sh6-box')?.focus({preventScroll:true}); return;}
  // A click selects; a click on the selected cell edits it (typing, Enter, F2 or a double click edit too).
  const again = ui.sel && !ui.sel.to && ui.sel.r === rowKey && ui.sel.c === key;
  sh6Select(root, rowKey, key, false);
  root.querySelector('.sh6-box')?.focus({preventScroll:true});
  if(cell.classList.contains('is-step')) return sh6OpenPop(root, {kind:'step', r:rowKey, c:key});
  if(cell.classList.contains('is-total')) return sh6CanDate(project(Number(root.dataset.project))) ? sh6OpenPop(root, {kind:'date', r:rowKey, c:key}) : undefined;
  if(cell.classList.contains('is-info')) return sh6InfoOpen(root, key);
  if(again && cell.classList.contains('is-field')) sh6Edit(root);
}
// Row checkboxes: one row, a range with shift (from the last row clicked), or every row shown.
function sh6Pick(root, box, shift){
  const pid = Number(root.dataset.project), ui = sh6Ui(pid), {rows} = sh6Grid(root), keys = rows.map(r => r.key);
  if(box.matches('[data-sh6-pickall]')){
    const all = keys.every(k => ui.picked.has(k));
    for(const k of keys) if(all) ui.picked.delete(k); else ui.picked.add(k);
  }else{
    const key = box.dataset.sh6Pick, on = box.checked;
    const a = keys.indexOf(ui.anchor), b = keys.indexOf(key);
    const span = shift && a >= 0 && b >= 0 ? keys.slice(Math.min(a, b), Math.max(a, b) + 1) : [key];
    for(const k of span) if(on) ui.picked.add(k); else ui.picked.delete(k);
    ui.anchor = key;
  }
  sh6Paint(root);
  root.querySelector(box.matches('[data-sh6-pickall]') ? '[data-sh6-pickall]' : `[data-sh6-pick="${CSS.escape(box.dataset.sh6Pick)}"]`)?.focus({preventScroll:true});
}
function sh6DateChange(root, input){
  if(input.dataset.sh6Date){const [rowKey, key] = input.dataset.sh6Date.split(':'); sh6DateInput(root, input, rowKey, key);}
  else if(input.dataset.sh6Pdate){const pop = sh6Ui(Number(root.dataset.project)).pop; if(pop?.kind === 'step') sh6DateInput(root, input, pop.r, pop.c);}
}
function sh6Key(root, event){
  const target = event.target, ui = sh6Ui(Number(root.dataset.project));
  if(target.matches('.sh6-ed')){
    if(event.key === 'Escape'){event.preventDefault(); event.stopPropagation(); sh6Commit(root, false); root.querySelector('.sh6-box')?.focus({preventScroll:true}); return;}
    const enter = event.key === 'Enter' && !event.shiftKey && !event.altKey && !event.isComposing;
    if(enter || event.key === 'Tab'){
      event.preventDefault(); event.stopPropagation();
      if(!sh6Commit(root)) return;
      // The save repaints the cell; the selection is kept by key, so move it first.
      if(enter) sh6Move(root, 1, 0); else sh6Move(root, 0, event.shiftKey ? -1 : 1);
      root.querySelector('.sh6-box')?.focus({preventScroll:true});
    }
    return;
  }
  // A date typed with the keyboard is saved when the box is left or Enter is pressed, not at every digit.
  if(target.matches('input[type=date][data-sh6-date], input[type=date][data-sh6-pdate]')){
    if(/^\d$/.test(event.key)) target.dataset.typing = '1';
    if(event.key === 'Enter' && target.dataset.typing){delete target.dataset.typing; sh6DateChange(root, target);}
    if(event.key !== 'Escape') return;
  }
  if(target.matches('input[data-sh6-rmk]')){
    if(event.key === 'Enter' && !event.isComposing){event.preventDefault(); target.blur(); return;}
    if(event.key === 'Escape'){event.preventDefault(); event.stopPropagation(); target.value = target.dataset.was ?? target.value; target.blur(); return;}
    return;
  }
  const menu = root.querySelector(':is(.sh6-tools,.sh6-bulk) details[open]');
  if(event.key === 'Escape' && (ui.pop || ui.paste || menu)){
    event.preventDefault(); event.stopPropagation();
    if(menu){menu.open = false; menu.querySelector('summary').focus();}
    else if(ui.paste){ui.paste = null; ui.focus = true; sh6Paint(root);} else sh6ClosePop(root);
    return;
  }
  if(ui.pop?.kind === 'menu' && (event.key === 'ArrowDown' || event.key === 'ArrowUp') && target.closest('.sh6-menu')){
    event.preventDefault();
    const items = [...root.querySelectorAll('.sh6-menu .menu-item')], at = items.indexOf(target.closest('.menu-item'));
    items[(at + (event.key === 'ArrowDown' ? 1 : items.length - 1)) % items.length]?.focus();
    return;
  }
  if(!target.matches('.sh6-box') || sh6Mode() !== 'wbs') return;
  if((event.ctrlKey || event.metaKey) && !event.altKey && (event.key === 'd' || event.key === 'D') && ui.sel){event.preventDefault(); sh6FillDown(root); return;}
  if(event.ctrlKey || event.metaKey || event.altKey) return;
  const moves = {ArrowUp:[-1,0], ArrowDown:[1,0], ArrowLeft:[0,-1], ArrowRight:[0,1]};
  if(moves[event.key]){event.preventDefault(); sh6Move(root, ...moves[event.key], event.shiftKey); return;}
  if(!ui.sel) return;
  if(event.key === 'Tab'){event.preventDefault(); sh6Move(root, 0, event.shiftKey ? -1 : 1); return;}
  if(event.key === 'Escape'){sh6Select(root, null); return;}
  const cell = sh6Cell(root, ui.sel.r, ui.sel.c);
  if(!cell) return;
  if(event.key === 'Enter' || event.key === 'F2'){
    event.preventDefault(); event.stopPropagation();
    if(cell.classList.contains('is-info')) sh6InfoOpen(root, ui.sel.c);
    else if(cell.classList.contains('is-field')) sh6Edit(root);
    else if(cell.classList.contains('is-step')) sh6OpenPop(root, {kind:'step', r:ui.sel.r, c:ui.sel.c});
    else if(cell.classList.contains('is-total') && sh6CanDate(project(Number(root.dataset.project)))) sh6OpenPop(root, {kind:'date', r:ui.sel.r, c:ui.sel.c});
    return;
  }
  if(!cell.classList.contains('can-edit')) return;
  if(event.key === 'Delete' || event.key === 'Backspace'){
    event.preventDefault();
    const keys = sh6SelKeys(ui);
    if(keys.length === 1) sh6SaveField(root, ui.sel.r, ui.sel.c, '');
    else{
      const c = sh6Ctx(root), cells = keys.filter(k => {const row = c.row(k); return row && sh6Applies(c.d, row, ui.sel.c) && sh6CanField(c.d.rows[k], ui.sel.c) && !sh6Empty(c.d.rows[k].values[ui.sel.c]);}).map(row => ({row, field:ui.sel.c, value:''}));
      if(cells.length) sh6Batch(root, cells, `已清除 ${cells.length} 格`);
    }
    return;
  }
  if(event.key.length === 1 && !event.isComposing){
    event.stopPropagation();
    if(sh6Edit(root, cell.matches('.is-bool,.is-date') ? null : '') && cell.matches('.is-bool,.is-date')) event.preventDefault();
  }
}
function sh6Change(root, event){
  const target = event.target, pid = Number(root.dataset.project), ui = sh6Ui(pid);
  if(target.matches('[data-sh6-f]') && target.dataset.sh6F !== 'q'){ui[target.dataset.sh6F] = target.value; sh6Paint(root); return;}
  if(target.matches('[data-sh6-fill-field]') && ui.pop?.kind === 'fill'){ui.pop.field = target.value; sh6PaintPop(root); root.querySelector('.sh6-pop-fill [name=value]')?.focus(); return;}
  if(target.matches('input[data-sh6-pick], input[data-sh6-pickall]')) return;
  if(target.matches('[data-sh6-file]')){
    const files = [...target.files], pop = ui.pop;
    target.value = '';
    if(target.matches('[data-sh6-menu-file]')){
      const leaf = ui.map.get(pop?.r)?.leaf;
      sh6ClosePop(root, false);
      if(leaf) sh6Upload(root, leaf.row.key, leaf.key, files);
    }else if(pop) sh6Upload(root, pop.r, pop.c, files, target.dataset.group || '');
    return;
  }
  if(target.matches('[data-sh6-col]')){
    const d = sh6.data.get(pid), keys = sh6ShownExtras(d).filter(c => !c.own).map(c => c.key), key = target.dataset.sh6Col;
    uiPrefSet('sh6cols', {p:'own', c:target.checked ? [...keys, key] : keys.filter(k => k !== key)});
    sh6Paint(root);
    sh6ColsRefresh(root, `[data-sh6-col="${key}"]`);
    return;
  }
  if(target.matches('input[type=date][data-sh6-date], input[type=date][data-sh6-pdate]')){if(!target.dataset.typing) sh6DateChange(root, target); return;}
  if(target.matches('input[data-sh6-rmk]')){
    if(target.value === (target.dataset.was ?? '')) return;
    const value = sh6Parse('text', target.value);
    target.dataset.was = target.value; target.title = target.value;
    sh6SaveField(root, target.dataset.sh6Rmk, target.dataset.field, value);
    return;
  }
  if(target.matches('[data-sh6-dfmea]')){sh6Waive(root, target); return;}
  if(target.matches('.sh6-ed') && target.tagName === 'SELECT'){sh6Commit(root); root.querySelector('.sh6-box')?.focus({preventScroll:true}); return;}
  if(target.matches('[data-sh6-check]')) return void sh6CheckCall(root, 'PATCH', `/${target.dataset.sh6Check}`, {done:target.checked});
  if(target.matches('[data-sh6-check-date]')) return void sh6CheckCall(root, 'PATCH', `/${target.dataset.sh6CheckDate}`, {due_at:target.value});
  if(target.matches('[data-sh6-type-date]')) sh6SaveTypeDate(root, target);
}
function sh6Submit(root, event){
  const form = event.target, pid = Number(root.dataset.project), pop = sh6Ui(pid).pop;
  if(form.matches('[data-sh6-add]') && pop){
    event.preventDefault();
    const data = new FormData(form);
    sh6CheckCall(root, 'POST', '', {row:pop.r, step:pop.c, label:String(data.get('label') || '').trim(), due_at:String(data.get('due_at') || '')}).then(() => root.querySelector('[data-sh6-add] [name=label]')?.focus());
  }else if(form.matches('[data-sh6-fill]') && pop){
    event.preventDefault();
    sh6FillGo(root, form);
  }else if(form.matches('[data-sh6-dates]') && pop){
    event.preventDefault();
    const col = sh6ExtraCols(sh6.data.get(pid)).find(x => x.key === pop.c);
    if(col) sh6SaveDates(root, pop.r, col.node, form.elements.start_at.value, form.elements.due_at.value).then(ok => {if(ok && root.isConnected) sh6ClosePop(root);});
  }
}
{
  const before = v60Action;
  v60Action = function(button, action, id){
    if(!action.startsWith('sh6-')) return before(button, action, id);
    const root = button.closest('sh6-sheet');
    if(!root) return true;
    const pid = Number(root.dataset.project), ui = sh6Ui(pid), d = sh6.data.get(pid), pop = ui.pop;
    const reorder = step => {
      const keys = sh6ShownExtras(d).filter(c => !c.own).map(c => c.key), at = keys.indexOf(id), to = at + step;
      if(at < 0 || to < 0 || to >= keys.length) return;
      [keys[at], keys[to]] = [keys[to], keys[at]];
      uiPrefSet('sh6cols', {p:'own', c:keys});
      sh6Paint(root);
      sh6ColsRefresh(root, `[data-action="view-sh6-col-${step < 0 ? 'up' : 'down'}"][data-id="${id}"]:not(:disabled), [data-sh6-col="${id}"]`);
    };
    const twist = rid => {
      const o = ui.map.get(rid);
      if(!o?.expandable) return;
      if(o.open) ui.open.delete(rid); else ui.open.add(rid);
      // A search or filter shows every hit opened; leaving that state keeps what was opened by hand.
      sh6Paint(root);
      root.querySelector(`tr[data-rid="${CSS.escape(rid)}"] .sh6-x`)?.focus({preventScroll:true});
    };
    const step = rid => {
      // A row that sums several designers (a step) or several WBS flows (one designer) opens the step at that
      // level: the whole step for all its designers, or that designer's share, never one person picked for it.
      const o = ui.map.get(rid);
      if(o && !o.leaf && o.step && typeof window.pp6OpenStep === 'function' && (o.ids ? o.ids.length : o.owner)){
        sh6ClosePop(root, false);
        if(sh6.panel) sh6PanelClose(false);
        if(window.pp6OpenStep(Number(pid), o.ids ? null : o.owner, o.step.key, null) !== false) return;
      }
      const leaf = o && sh6StepTarget(o);
      if(leaf) sh6OpenStep(root, leaf.row.key, leaf.key);
      else if(ui.map.get(rid)?.leaf) sh6OpenPop(root, {kind:'step', r:ui.map.get(rid).leaf.row.key, c:ui.map.get(rid).leaf.key});
      else twist(rid);
    };
    switch(action.slice(4)){
      case 'ofadd': sh6FieldPop(root, button, ''); break;
      case 'ofmenu': sh6FieldPop(root, button, id); break;
      case 'retry': sh6.failed = 0; sh6Paint(root); sh6Load(pid).then(() => root.isConnected && sh6Paint(root)); break;
      case 'mode': uiPrefSet('sh6mode', id === 'steps' ? 'steps' : null); ui.pop = null; ui.sx = ui.sy = 0; sh6Paint(root); break;
      case 'cal': uiPrefSet('sh6cal', uiPref('sh6cal') ? null : true); button.setAttribute('aria-checked', String(Boolean(uiPref('sh6cal')))); sh6Paint(root); break;
      // The mechanical workbook ends in day columns, so its set turns the calendar columns on.
      case 'set': uiPrefSet('sh6cols', id === 'base' ? null : {p:id}); if(id === 'mech') uiPrefSet('sh6cal', true); sh6Paint(root); sh6ColsRefresh(root, `[data-action="view-sh6-set"][data-id="${id}"]`); break;
      case 'col-up': reorder(-1); break;
      case 'col-down': reorder(1); break;
      case 'fold': {
        const key = `${pid}:${id}`, list = (uiPref('sh6fold') || []).filter(k => k !== key);
        if(button.getAttribute('aria-expanded') === 'true') list.push(key);
        uiPrefSet('sh6fold', list.length ? list.slice(-40) : null);
        sh6Paint(root);
        root.querySelector(`[data-action="view-sh6-fold"][data-id="${id}"]`)?.focus({preventScroll:true});
        break;
      }
      case 'twist': sh6ClosePop(root, false); twist(id); break;
      case 'step': step(id); break;
      case 'pop': {const leaf = ui.map.get(id)?.leaf; if(leaf) sh6OpenPop(root, pop?.kind === 'step' && pop.r === leaf.row.key && pop.c === leaf.key ? null : {kind:'step', r:leaf.row.key, c:leaf.key}); break;}
      case 'row': sh6PanelOpen(root, id); break;
      case 'menu': if(pop?.kind === 'menu' && pop.r === id) sh6ClosePop(root); else sh6OpenPop(root, {kind:'menu', r:id, c:''}); break;
      case 'do': if(pop?.kind === 'menu'){
        const rid = pop.r, wbs = rid.startsWith('w:'), leaf = wbs ? null : ui.map.get(rid)?.leaf, rowKey = wbs ? rid.slice(2) : leaf?.row.key;
        sh6ClosePop(root, false);
        if(id === 'row' && rowKey) sh6PanelOpen(root, rowKey);
        else if(id === 'row-hist' && rowKey) sh6PanelOpen(root, rowKey, true);
        else if(id === 'step') step(rid);
        else if(id === 'pop' && leaf) sh6OpenPop(root, {kind:'step', r:leaf.row.key, c:leaf.key});
        else if(id === 'twist') twist(rid);
      } break;
      case 'clear': Object.assign(ui, {q:'', who:'', trade:'', st:''}); for(const menu of root.querySelectorAll(':is(.sh6-tools,.sh6-bulk) details[open]')) menu.open = false; sh6Paint(root); break;
      case 'export': sh6Export(root, button); break;
      case 'paste-go': sh6PasteGo(root); break;
      case 'paste-no': ui.paste = null; ui.focus = true; sh6Paint(root); break;
      // "待我填写": the rows the viewer owes a field on, with those fields as the columns. It belongs to the WBS arrangement.
      case 'mine': ui.mine = !ui.mine; ui.sel = null; ui.sx = 0; ui.keep = new Set(); ui.keepCols = new Set(); if(ui.mine && sh6Mode() !== 'wbs') uiPrefSet('sh6mode', null); sh6Paint(root); break;
      case 'info': if(sh6.panel?.mode === 'info' && sh6.panel.pid === pid) sh6PanelClose(); else sh6InfoOpen(root); break;
      case 'import': for(const menu of root.querySelectorAll('details[open]')) menu.open = false; wbsImportDialog(); break;
      case 'unpick': ui.picked.clear(); ui.anchor = null; sh6Paint(root); break;
      case 'bulk-fill': sh6OpenPop(root, pop?.kind === 'fill' ? null : {kind:'fill', r:'bulk-fill', c:'', field:''}); break;
      case 'bulk-assign': case 'bulk-date': {
        const c = sh6Ctx(root), rows = c.model.rows.filter(r => ui.picked.has(r.key) && r.wbs);
        for(const menu of root.querySelectorAll('details[open]')) menu.open = false;
        if(!rows.length) break;
        const ids = rows.flatMap(r => r.ids);
        // V2's own dialogs: the designer picker with its rules, and the two-month range calendar.
        if(action === 'sh6-bulk-assign'){wbsUI.phases.clear(); wbsEdit(c.p, 'assign', ids, undefined, rows[0].trade); break;}
        // "Only schedule steps without dates": the rows that already have this step's dates keep them.
        const empty = sh6OnlyEmpty() ? rows.filter(r => !sh6HasDates(r, id)) : rows;
        if(!empty.length){v6ToastAct('所选的行都已排期', '仍然修改', () => wbsEdit(c.p, 'date', ids, id, rows[0].trade)); break;}
        wbsEdit(c.p, 'date', empty.flatMap(r => r.ids), id, rows[0].trade);
        if(empty.length < rows.length) showToast(`跳过 ${rows.length - empty.length} 行已排期的`);
        break;
      }
      case 'only-empty': {
        const on = !sh6OnlyEmpty();
        uiPrefSet('sh6OnlyEmpty', on ? null : false);
        button.setAttribute('aria-checked', String(on));
        break;
      }
      case 'pop-close': sh6ClosePop(root); break;
      case 'open': if(pop) sh6OpenStep(root, pop.r, pop.c); break;
      case 'file': {const [file, version] = id.split(':').map(Number); openCardFile(pid, file, version); break;}
      case 'check-del': sh6CheckCall(root, 'DELETE', `/${id}`); break;
      case 'check-preset': if(pop){
        const row = sh6Ctx(root).row(pop.r), types = row?.nodes[pop.c]?.types.map(g => g.name) || [];
        sh6CheckCall(root, 'POST', '', {row:pop.r, step:pop.c, preset:true, skip:types});
      } break;
      case 'check-hist': sh6CheckHistory(root); break;
      case 'hist': if(ui.sel){
        const next = {kind:'hist', r:ui.sel.r, c:ui.sel.c};
        sh6OpenPop(root, next);
        api(`projects/${pid}/sheet/history?row=${next.r}&field=${next.c}`).then(result => {next.list = result.history;}, error => {next.error = error.message;}).then(() => {if(sh6Ui(pid).pop === next) sh6PaintPop(root);});
      } break;
    }
    return true;
  };
}
// Clicks elsewhere on the page close what floats: the pop-over, the toolbar menus. The row panel stays, as
// version 59's side panel does while the page behind it is used; a click on another row swaps it.
document.addEventListener('pointerdown', event => {
  for(const root of document.querySelectorAll('sh6-sheet')){
    if(root.contains(event.target)) continue;
    const ui = sh6Ui(Number(root.dataset.project));
    if(ui.pop && !event.target.closest('dialog,#pp6-panel')) sh6ClosePop(root, false);
    for(const menu of root.querySelectorAll(':is(.sh6-tools,.sh6-bulk) details[open]')) menu.open = false;
  }
});
document.addEventListener('keydown', event => {
  if(event.key !== 'Escape' || event.defaultPrevented) return;
  for(const root of document.querySelectorAll('sh6-sheet')){
    if(root.contains(event.target)) continue;
    const ui = sh6Ui(Number(root.dataset.project));
    if(ui.pop) sh6ClosePop(root, false);
  }
  if(sh6.panel && !dialog.open && !event.target.closest?.('#pp6-panel')) sh6PanelClose();
});
window.addEventListener('resize', () => {for(const root of document.querySelectorAll('sh6-sheet')){sh6Fit(root); sh6PlacePop(root);}});
// The page around the sheet can still change height after the sheet is drawn (a cover picture, the project's
// summary); the box follows it.
new ResizeObserver(() => requestAnimationFrame(() => {for(const root of document.querySelectorAll('sh6-sheet')) sh6Fit(root);})).observe(document.body);
// A pop-over follows its cell when the page scrolls under it.
document.addEventListener('scroll', event => {
  if(event.target.closest?.('.sh6-pop,.sh6-box,#sh6-panel')) return;
  for(const root of document.querySelectorAll('sh6-sheet')) sh6PlacePop(root);
}, true);

/* ---------- 13. Export to Excel ---------- */
function sh6Serial(iso){const [y,m,d] = iso.split('-').map(Number); return Date.UTC(y, m - 1, d) / 86400000 + 25569;}
function sh6DateCell(iso){return iso ? {t:'n', v:sh6Serial(iso), z:'yyyy-mm-dd'} : null;}
// The columns of the workbook: a workbook set keeps its own order of steps and fields, any other choice is what the page shows.
function sh6BookCols(d){
  const pref = sh6Pref(), order = ['elec','hvac','mech','exec'].includes(pref.p) ? sh6Sets[pref.p][1] : null;
  if(!order) return sh6ShownCols(d);
  const by = new Map(sh6AllCols(d).map(c => [c.key, c]));
  return order.map(key => by.get(key)).filter(Boolean);
}
// The workbook of what the sheet shows: the chosen columns and the rows that pass the filters.
function sh6Book(XLSX, p){
  const d = sh6.data.get(p.id), ui = sh6Ui(p.id), model = sh6Model(p), groups = sh6Filter(p, model, ui), cols = sh6BookCols(d);
  const preset = sh6Pref().p, names = sh6Sets[preset]?.[2] || {}, calendar = Boolean(uiPref('sh6cal')), rows = groups.flatMap(g => g.rows.map(row => ({g, row})));
  const range = calendar ? sh6CalRange(rows.map(x => x.row)) : null;
  const who = row => row.owners.length ? row.owners.map(memberName).join(v6Sep()) : '待分配', lead = g => g.lead ? memberName(g.lead) : '';
  const identity = {
    elec:[['组长', x => lead(x.g)], ['姓名', x => who(x.row)], ['WBS编号', x => x.row.code], ['项目名称', () => p.name], ['品名', x => x.row.product]],
    hvac:[['姓名', x => who(x.row)], ['WBS编号', x => x.row.code], ['项目名称', () => p.name], ['品名', x => x.row.product]],
    mech:[['姓名', x => who(x.row)], ['WBS号', x => x.row.code], ['项目名称', () => p.name], ['产品名称', x => x.row.product]],
    exec:[['序号', (x, i) => i + 1], ['负责人', x => who(x.row)], ['WBS', x => x.row.code], ['项目名称', () => p.name]],
  }[preset] || [['专业', x => x.row.trade], ['组长', x => lead(x.g)], ['设计人', x => who(x.row)], ['WBS编号', x => x.row.code], ['项目名称', () => p.name], ['品名', x => x.row.product]];
  const checksOf = (row, key) => sh6Checks(p, row, key, d.rows[row.key]);
  const stateOf = (row, key) => v6StateName(sh6State(p, row, key));
  // One list of {top, low, value}: a step with checklist items gets one sub-column per item, as the mechanical workbook has.
  const out = identity.map(([label, value]) => ({top:label, value}));
  for(const c of cols){
    if(c.kind === 'total'){out.push({top:`${c.label}开始`, value:x => sh6DateCell(x.row.plan[c.node]?.start_at)}, {top:`${c.label}完成`, value:x => sh6DateCell(x.row.plan[c.node]?.due_at)}); continue;}
    if(c.kind === 'progress'){out.push({top:'进度', value:x => x.row.progress == null ? null : {t:'n', v:x.row.progress / 100, z:'0.0%'}}); continue;}
    if(c.kind === 'field'){
      out.push({top:c.label, value:x => {
        const v = d.rows[x.row.key]?.values[c.key];
        if(v == null || v === '') return null;
        return c.type === 'date' ? sh6DateCell(v) : c.type === 'percent' ? {t:'n', v:v / 100, z:'0.00%'} : c.type === 'number' || c.type === 'integer' ? {t:'n', v} : c.type === 'bool' ? (v ? '是' : '否') : c.type === 'person' ? sh6FieldText('person', v) : String(v);
      }});
      continue;
    }
    const top = names[c.key] || c.label, text = preset === 'exec';
    const labels = [...new Set(rows.flatMap(x => {const list = checksOf(x.row, c.key); return [...(list.typed ? list.v2 : []), ...list.own].map(i => i.label);}))];
    out.push({top, low:labels.length ? '计划完成' : '', value:x => {
      const n = x.row.nodes[c.key];
      if(!n) return null;
      if(!text) return sh6DateCell(n.dates.due_at);
      const list = checksOf(x.row, c.key);
      return `${stateOf(x.row, c.key)} · ${list.done}/${list.total}${n.dates.due_at ? ` · ${n.dates.due_at}` : ''}`;
    }});
    if(!['elec','hvac','mech','exec'].includes(preset)) out.push({top, low:'状态', sub:true, value:x => x.row.nodes[c.key] ? stateOf(x.row, c.key) : null});
    for(const label of labels) out.push({top, low:label, sub:true, value:x => {
      const list = checksOf(x.row, c.key), item = [...(list.typed ? list.v2 : []), ...list.own].find(i => i.label === label);
      if(!item) return null;
      const due = item.due_at ?? item.dates?.due_at;
      return item.done ? '√' : due ? sh6DateCell(due) : '未完成';
    }});
  }
  if(range) for(let i = 0; i < range.days; i++){
    const day = deskGanttDateKey(deskGanttShift(range.min, i));
    out.push({top:{t:'n', v:sh6Serial(day), z:'m/d'}, day:true, value:x => {
      const within = node => {const s = x.row.plan[node] || {}; const from = s.start_at || s.due_at, to = s.due_at || s.start_at; return from && from <= day && day <= to;};
      const due = Object.values(x.row.nodes).filter(n => n.dates.due_at === day).map(n => n.label);
      return due.length ? due.join('、') : within('preparation_total') ? '准' : within('production_total') ? '产' : null;
    }});
  }
  const two = out.some(c => c.low);
  // A header that only continues the one before it stays empty, so the merged cell reads once.
  const head = [out.map((c, i) => c.sub || (two && c.low && i && out[i - 1].top === c.top && out[i - 1].low) ? null : c.top)];
  if(two) head.push(out.map(c => c.low || null));
  const sheet = XLSX.utils.aoa_to_sheet([...head, ...rows.map((x, i) => out.map(c => c.value(x, i)))]);
  if(two){
    sheet['!merges'] = [];
    for(let i = 0; i < out.length; i++){
      if(!out[i].low){sheet['!merges'].push({s:{r:0,c:i}, e:{r:1,c:i}}); continue;}
      let j = i;
      while(j + 1 < out.length && out[j + 1].sub && out[j + 1].top === out[i].top) j++;
      if(j > i) sheet['!merges'].push({s:{r:0,c:i}, e:{r:0,c:j}});
      i = j;
    }
  }
  sheet['!cols'] = out.map(c => ({wch:c.day ? 5 : Math.max(10, Math.min(40, String(typeof c.top === 'string' ? c.top : '').length * 2 + 2))}));
  const list = [['专业','设计人','WBS编号','品名','步骤','检查项','来源','计划日期','是否完成','文件数']];
  for(const {row} of rows) for(const [key] of fileCategories){
    if(!row.nodes[key]) continue;
    const items = checksOf(row, key);
    for(const item of items.v2) list.push([row.trade, who(row), row.code, row.product, row.nodes[key].label, item.label, items.typed ? '图纸类型' : '流程规则', sh6DateCell(item.dates?.due_at), item.done ? '是' : '否', {t:'n', v:item.files}]);
    for(const item of items.own) list.push([row.trade, who(row), row.code, row.product, row.nodes[key].label, item.label, '自定检查项', sh6DateCell(item.due_at), item.done ? '是' : '否', null]);
  }
  const second = XLSX.utils.aoa_to_sheet(list);
  second['!cols'] = [12,14,16,24,18,22,12,12,10,8].map(wch => ({wch}));
  const book = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(book, sheet, '计划表');
  XLSX.utils.book_append_sheet(book, second, '检查项');
  return {book, name:`${p.code}-计划表-${todayDate()}.xlsx`};
}
async function sh6Export(root, button){
  const p = project(Number(root.dataset.project));
  if(!p || !sh6.data.get(p.id)) return;
  button.disabled = true;
  try{
    const XLSX = await wbsExcel(), {book, name} = sh6Book(XLSX, p);
    XLSX.writeFile(book, name, {compression:true});
    showToast(`已导出 ${name}`);
  }catch(error){sh6Fail(error);}
  finally{button.disabled = false;}
}

/* ---------- 14. Mounting ---------- */
// The element paints itself wherever V2 or the project page puts the table view.
customElements.define('sh6-sheet', class extends HTMLElement {
  connectedCallback(){
    const p = project(Number(this.dataset.project));
    if(!p) return;
    this.innerHTML = sh6Frame(p);
    sh6Bind(this, p);
    if(sh6.panel && sh6.panel.pid !== p.id) sh6PanelClose(false);
    // Another person's changes arrive with the page's own 15-second refresh; this asks only whether anything is new.
    this.poll = setInterval(() => {
      if(document.hidden || dialog.open || sh6Busy(this) || sh6.up.size || !sh6.data.get(p.id)) return;
      sh6Load(p.id, true).then(changed => {if(changed && this.isConnected && !sh6Busy(this)) sh6Paint(this);});
    }, 15000);
  }
  disconnectedCallback(){
    clearInterval(this.poll);
    // The row panel belongs to this table: it goes when the table has left the page for good (not when the page redraws it).
    setTimeout(() => {if(sh6.panel && !sh6PanelRoot()) sh6PanelClose(false);}, 0);
  }
});
function sh6Mount(p){return `<sh6-sheet data-project="${p.id}"></sh6-sheet>`;}
{
  // The table view of the Plan tab: V2's deskPlanSheet, and the project page's own wrapper of it, now give the sheet.
  const before = deskPlanSheet;
  deskPlanSheet = function(row){
    const p = row && project(row.projectId);
    return p ? sh6Mount(p) : before(row);
  };
}
// The project page lists its plan views here; the table view is the sheet.
if(Array.isArray(window.pp6PlanViews)){
  const view = window.pp6PlanViews.find(v => v.key === 'sheet');
  const mine = {render:(row, p) => sh6Mount(p || project(row.projectId)), mount(){}};
  if(view) Object.assign(view, mine); else window.pp6PlanViews.unshift({key:'sheet', label:'表格', icon:'table', ...mine});
}
// "填写字段" with a date: typed as 2026-12-18, or picked from the calendar behind the button.
document.addEventListener('click', event => {
  const button = event.target.closest?.('[data-sh6-fill-cal]'), pick = button?.parentElement.querySelector('input[data-sh6-fill-date]');
  if(!pick) return;
  const typed = button.previousElementSibling.value.trim();
  if(/^\d{4}-\d{2}-\d{2}$/.test(typed)) pick.value = typed;
  try{pick.showPicker();}catch{pick.focus();}
});
document.addEventListener('change', event => {
  const pick = event.target.closest?.('input[data-sh6-fill-date]');
  if(!pick) return;
  const text = pick.closest('.sh6-fill-dw').querySelector('input[type=text]');
  text.value = pick.value; text.focus();
}, true);


/* ---------- Own fields: the small form under "Add field" and under a field's menu (11 December 2026, night) ---------- */
function sh6FieldPopClose(){
  document.getElementById('sh6-ofpop')?.remove();
  document.removeEventListener('pointerdown', sh6FieldPopOut, true);
  window.removeEventListener('scroll', sh6FieldPopScroll, true);
}
function sh6FieldPopOut(event){
  const pop = document.getElementById('sh6-ofpop');
  if(pop && !pop.contains(event.target)) sh6FieldPopClose();
}
function sh6FieldPopScroll(event){if(!document.getElementById('sh6-ofpop')?.contains(event.target)) sh6FieldPopClose();}
function sh6FieldPop(root, anchor, key){
  const openFor = document.getElementById('sh6-ofpop')?.dataset.key;
  sh6FieldPopClose();
  if(openFor === (key || '+')) return;
  const pid = Number(root.dataset.project), d = sh6.data.get(pid), f = key ? sh6F(d, key) : null;
  if(!d || d.closed || (key && !f)) return;
  const say = text => window.I18N?.t ? I18N.t(text) : text;
  const pop = document.createElement('form');
  pop.id = 'sh6-ofpop'; pop.className = 'sh6-ofpop'; pop.dataset.key = key || '+'; pop.noValidate = true;
  pop.setAttribute('role', 'dialog'); pop.setAttribute('aria-label', key ? '字段设置' : '添加字段');
  const kinds = SH6_OWN.map(([kind, label, ico], i) => `<button type="button" class="sh6-ofk" data-kind="${kind}" aria-pressed="${!i}">${icon(ico)}<span>${label}</span></button>`).join('');
  pop.innerHTML = `<label class="sh6-ofl"><span>字段名称</span><input type="text" name="label" maxlength="40" autocomplete="off" value="${esc(f?.label || '')}"></label>`
    + (key ? '' : `<div class="sh6-ofl"><span>类型</span><div class="sh6-ofks" role="group" aria-label="类型">${kinds}</div></div>`)
    + `<p class="sh6-oferr" role="alert" hidden></p><div class="sh6-off">${key ? `<button type="button" class="sh6-ofdel" data-of="del">${icon('trash')}<span>删除字段</span></button>` : ''}<span class="grow"></span><button type="button" class="button compact" data-of="cancel">取消</button><button type="submit" class="button primary compact">${key ? '保存' : '添加'}</button></div>`;
  document.body.append(pop);
  const r = anchor.getBoundingClientRect(), w = pop.offsetWidth, h = pop.offsetHeight;
  // From the row panel the form opens over the panel, in line with its button; from the header it hangs from the
  // column's right edge.
  pop.style.left = `${Math.round(Math.max(8, Math.min(innerWidth - w - 8, anchor.closest('.sh6-panel') ? r.left : r.right - w)))}px`;
  pop.style.top = `${Math.round(r.bottom + 6 + h > innerHeight - 8 ? Math.max(8, r.top - h - 6) : r.bottom + 6)}px`;
  const input = pop.elements.label, err = pop.querySelector('.sh6-oferr');
  input.focus(); input.select();
  const fail = error => {err.textContent = say(error.message || String(error)); err.hidden = false; for(const b of pop.querySelectorAll('button')) b.disabled = false;};
  const send = async (method, body) => {
    for(const b of pop.querySelectorAll('button')) b.disabled = true;
    try{
      const result = await api(`projects/${pid}/sheet/fields${key ? `/${key}` : ''}`, {method, body});
      sh6Take(pid, result);
      sh6FieldPopClose();
      if(!root.isConnected) return;
      sh6Paint(root);
      if(sh6.panel) sh6PanelPaint?.();
      const th = root.querySelector(`th[data-rz="${result.field || key}"]`);
      if(th && result.field){const box = th.closest('.sh6-scroll, .xs-scroll, [data-sh6-scroll]') || th.offsetParent; if(box && box.scrollWidth > box.clientWidth) box.scrollLeft = box.scrollWidth;}
    }catch(error){fail(error);}
  };
  pop.addEventListener('click', event => {
    const kind = event.target.closest('.sh6-ofk');
    if(kind){for(const b of pop.querySelectorAll('.sh6-ofk')) b.setAttribute('aria-pressed', String(b === kind)); return;}
    const act = event.target.closest('[data-of]')?.dataset.of;
    if(act === 'cancel'){sh6FieldPopClose(); anchor.isConnected && anchor.focus({preventScroll:true});}
    if(act === 'del'){
      const b = event.target.closest('[data-of]');
      // Deleting removes what people filled in, so the button asks once more in place.
      if(b.dataset.armed) send('DELETE', {});
      else{b.dataset.armed = '1'; b.classList.add('is-armed'); b.querySelector('span').textContent = say('确认删除');}
    }
  });
  pop.addEventListener('submit', event => {
    event.preventDefault();
    const label = input.value.trim();
    if(!label){input.focus(); return;}
    if(key && label === f.label){sh6FieldPopClose(); return;}
    send(key ? 'PATCH' : 'POST', key ? {label} : {label, type:pop.querySelector('.sh6-ofk[aria-pressed="true"]')?.dataset.kind || 'text'});
  });
  pop.addEventListener('keydown', event => {if(event.key === 'Escape'){event.stopPropagation(); sh6FieldPopClose(); anchor.isConnected && anchor.focus({preventScroll:true});}});
  setTimeout(() => {document.addEventListener('pointerdown', sh6FieldPopOut, true); window.addEventListener('scroll', sh6FieldPopScroll, true);}, 0);
}
