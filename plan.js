'use strict';
/* 设计计划（2026-12-03，第五十四版）。
   公司要求每个项目都按同一个流程走。默认的标准流程是两个阶段、九个步骤，各占固定比重，项目进度按比重算出来：
     设计准备（占项目 40%）：方案交底 15、DFMEA 分析 15、项目物料成本分析 15、长周期物料请购 15、设计提资图 40
     设计生产（占项目 60%）：物料请购 15、项目图纸 60、物料清单 15、输出资料 10
   流程是数据，不是写死的：管理员可以改部门的标准流程，项目负责人可以给自己的项目增删步骤、调比重、换顺序。
   以前这些日期和负责人记在几张很宽的 Excel 表里（按人一张、按专业一张、每月再抄一份），项目负责人想看
   「每个日期、每件事是谁在管」要翻好几张表。这里把同一份数据放在三个地方：
   · 项目页的「计划」页签：清单（每张卡片的负责人、计划、实际、下一步）、流程（步骤的先后和走到哪了）、时间线（计划对实际）。
   · 侧栏的「计划」页：全部门的进度表（一行一个项目、一列一个标准步骤），还可以换成按人员看、只看卡点。
   · 首页「待我处理」：我名下快到期的卡片和等我校对、审核的清单。
   规则在 workflow.py（plan_ 开头的函数）；这里的类名都以 fp- 开头。 */

/* 步骤的四种类型。类型决定卡片里有什么、怎么算完成。 */
const PLAN_MODES = {
  plain:{name:'普通步骤',tip:'点「开始」和「完成」，记下实际日期。'},
  shared:{name:'共用草稿',tip:'一份项目里的人都能改的草稿，不走审批。'},
  approval:{name:'需要审批',tip:'上传清单，再经自审、组长校对、审核三步。'},
  group:{name:'图纸集',tip:'按图纸类型拆成卡片，各有负责人和日期，全部完成才算完成。'}
};
/* 标准流程里两个图纸步骤常用的图纸类型，添加图纸卡片时可以直接勾。 */
const PLAN_TYPES = {
  input:['GA 图','结构详图','辅控详图','接地图','基础载荷图','一次系统图','二次原理图','暖通计算书'],
  drawings:['底座','铺板','框架','门板','装修','顶盖','附件','一次图','二次图','电缆清册','暖通图']
};
const PLAN_LABEL = {todo:'待开始',active:'进行中',check:'待校对',review:'待审核',done:'已完成',skipped:'不需要'};
const planState = {view:'',q:'',owner:'',flag:'',done:false,load:false};
const planUi = {detail:new Map(),draft:new Map(),ask:'',busy:new Map(),noteDraft:new Map(),flow:null};

/* ---------- 数据 ---------- */
const planCache = {src:null,byId:new Map(),top:new Map(),kids:new Map()};
function planIx(){
  const list = state?.plan_cards || [];
  if(planCache.src===list) return planCache;
  planCache.src = list;
  planCache.byId.clear();planCache.top.clear();planCache.kids.clear();
  for(const c of list){
    planCache.byId.set(String(c.id),c);
    const map = c.parent_id==null ? planCache.top : planCache.kids, key = c.parent_id==null ? c.project_id : c.parent_id;
    if(!map.has(key)) map.set(key,[]);
    map.get(key).push(c);
  }
  for(const cards of planCache.top.values()) cards.sort((a,b)=>a.seq-b.seq || a.id-b.id);
  for(const cards of planCache.kids.values()) cards.sort((a,b)=>String(a.unit).localeCompare(String(b.unit),'zh-CN',{numeric:true}) || a.seq-b.seq);
  return planCache;
}
function planAll(){return state?.plan_cards || [];}
function planOf(id){return planIx().byId.get(String(id));}
function planTop(pid,phase){const cards = planIx().top.get(Number(pid)) || [];return phase ? cards.filter(c=>c.phase===phase) : cards;}
function planKids(id){return planIx().kids.get(Number(id)) || [];}
function planCards(pid){return planTop(pid).flatMap(c=>[c,...planKids(c.id)]);}
function planPhases(pid){
  const flow = state?.plan_flows?.[pid];
  return flow?.phases?.length ? flow.phases : (state?.plan_standard?.phases || []).map(({key,title,share})=>({key,title,share}));
}
function planPhaseTitle(c){return planPhases(c.project_id).find(ph=>ph.key===c.phase)?.title || '';}
function planCustom(pid){return Boolean(state?.plan_flows?.[pid]?.custom);}
function planOpen(c){return ['todo','active','check','review'].includes(c.status);}
function planClosed(c){return c.status==='done' || c.status==='skipped';}
function planGrouped(c){return c.mode==='group' && planKids(c.id).length > 0;}
// 一张卡片完成了多少（0 到 1）：做完和标为不需要都算完成；有图纸卡片的按张数算。只数能数出来的，不让人自己估百分比。
function planValue(c){
  const kids = c.mode==='group' ? planKids(c.id) : [];
  if(kids.length) return kids.filter(planClosed).length / kids.length;
  return planClosed(c) ? 1 : 0;
}
function planRatio(pid,phase){
  const cards = planTop(pid,phase), total = cards.reduce((sum,c)=>sum+c.weight,0);
  return total ? cards.reduce((sum,c)=>sum+c.weight*planValue(c),0)/total : 0;
}
function planPhasePct(pid,phase){return Math.round(planRatio(pid,phase)*100);}
function planHas(pid){return planTop(pid).length > 0;}
// 这个项目有没有排过计划：有人、有日期或者已经动过，才算排过。没排过的项目先不拿它算进度。
function planReady(pid){return planCards(pid).some(c=>c.owner_id!=null || c.due_at || c.status!=='todo');}
function planPercent(pid){
  if(!planHas(pid)) return null;
  return Math.round(planPhases(pid).reduce((sum,ph)=>sum+ph.share*planRatio(pid,ph.key),0));
}
// 给项目卡片和项目页顶部用：排过计划的项目，进度就是按比重算出来的设计进度。
function planPercentOf(pid){return planReady(pid) ? planPercent(pid) : null;}
// 有图纸卡片的步骤，日期取下面各张的最早开始和最晚完成。
function planSpan(c){
  const kids = c.mode==='group' ? planKids(c.id) : [];
  if(!kids.length) return {start:c.start_at,due:c.due_at};
  const starts = kids.map(k=>k.start_at).filter(Boolean).sort(), dues = kids.map(k=>k.due_at).filter(Boolean).sort();
  return {start:starts[0] || '',due:dues.at(-1) || ''};
}
function planDue(c){return planSpan(c).due;}
function planLate(c){const due = planDue(c);return planOpen(c) && Boolean(due) && due < todayDate();}
function planLeft(c){const due = planDue(c);return due ? dayGap(dayOf(todayDate()),dayOf(due)) : null;}
function planSoon(c){const left = planLeft(c);return planOpen(c) && left != null && left >= 0 && left <= 7;}
function planMine(c){return c.owner_id===state.user.id;}
function planProjectOpen(c){return project(c.project_id)?.status!=='closed';}
// 步骤和阶段的名称是数据。标准流程的名称在词典里有英文，英文界面下先换好再拼到句子里。
function planT(text){return window.I18N && I18N.lang()==='en' ? I18N.t(text) : text;}
function planTitle(c){return c.unit ? `${planT(c.title)} · ${c.unit}` : planT(c.title);}
function planDay(value){return value ? shortDay(value) : '';}
// 这个步骤是不是已经有内容了（开始了、有文件或备注）：有内容的步骤不能从流程里删掉，也不能换类型。
function planUsed(c){
  const mark = x => x.status!=='todo' || x.files > 0 || Boolean(x.last_note);
  return mark(c) || planKids(c.id).some(mark);
}

/* ---------- 小件 ---------- */
// 状态标签沿用任务的那一套（灰、蓝、绿），配色方案换了，这里跟着换。
function planTag(c){
  if(planLate(c) && c.status!=='check' && c.status!=='review') return `<span class="tag st red" data-k="late">逾期 ${-planLeft(c)} 天</span>`;
  const [tone,key] = {todo:['gray','pending'],active:['blue','progress'],check:['blue','progress'],review:['blue','progress'],done:['green','done'],skipped:['gray','skipped']}[c.status];
  return `<span class="tag st ${tone}" data-k="${key}">${PLAN_LABEL[c.status]}</span>`;
}
function planGlyph(c){
  if(c.status==='done') return '<i class="st-ico green" aria-hidden="true"></i>';
  if(c.status==='skipped') return `<i class="fp-skip" aria-hidden="true">${icon('minus')}</i>`;
  if(planLate(c)) return '<i class="st-ico red" aria-hidden="true"></i>';
  if(c.status==='todo') return '<i class="st-ico" aria-hidden="true"></i>';
  return '<i class="st-ico blue" aria-hidden="true"></i>';
}
function planWho(id,short=false){
  const m = id == null ? null : member(id);
  if(!m) return '<span class="fp-none">未指定</span>';
  return short ? `<span class="fp-who" title="${esc(m.name)}">${avatar(m)}<span>${esc(m.name)}</span></span>` : who(id);
}
function planRange(start,due){
  if(!start && !due) return '<span class="fp-none">未排期</span>';
  if(start && due && start===due) return `<span class="fp-range"><span>${planDay(start)}</span></span>`;
  if(start && due) return `<span class="fp-range"><span>${planDay(start)}</span><i aria-hidden="true">–</i><span>${String(start).slice(0,4)===String(due).slice(0,4) ? String(due).slice(5,10) : planDay(due)}</span></span>`;
  return `<span class="fp-range">${start ? `<span>${planDay(start)}</span><i aria-hidden="true">–</i><span class="fp-none">未定</span>` : `<span>${planDay(due)} 前</span>`}</span>`;
}
// 完成得早还是晚：以前要靠备注里写「延期 2 次」，这里直接算出天数。
function planDeviation(c){
  const due = planDue(c);
  if(c.status!=='done' || !due || !c.actual_end) return '';
  const gap = dayGap(dayOf(due),dayOf(c.actual_end));
  return gap > 0 ? `<span class="fp-dev late">晚 ${gap} 天</span>` : gap < 0 ? `<span class="fp-dev early">提前 ${-gap} 天</span>` : '<span class="fp-dev">按期</span>';
}
function planCountdown(c){
  if(!planOpen(c)) return planDeviation(c);
  const left = planLeft(c);
  if(left == null || left < 0) return '';
  if(left===0) return '<span class="fp-dev soon">今天到期</span>';
  return left <= 7 ? `<span class="fp-dev${left <= 3 ? ' soon' : ''}">剩 ${left} 天</span>` : '';
}
function planBadges(c){
  const out = [];
  if(c.blockers) out.push(`<span class="fp-flag" title="有 ${c.blockers} 个卡点没解决">${icon('alert')}<span>卡点 ${c.blockers}</span></span>`);
  if(c.changes) out.push(`<span class="fp-chg" title="开始以后调整过 ${c.changes} 次计划日期">改期 ${c.changes} 次</span>`);
  if(c.sheets) out.push(`<span class="fp-sheets" title="名下图纸：已盖章 ${c.sheets_done}，一共 ${c.sheets}">${icon('file')}<span>${c.sheets_done}/${c.sheets}</span></span>`);
  return out.join('');
}
function planRuleBadge(c){
  return `${c.mode==='approval' ? '<span class="fp-rule">需审批</span>' : c.mode==='shared' ? '<span class="fp-rule">共用草稿</span>' : ''}${c.optional ? '<span class="fp-rule">可免做</span>' : ''}`;
}
// 分段的进度条：一段一个阶段，宽度是它占项目的比重，各自填到自己完成的比例。
function planBar(pid,cls=''){
  return `<span class="fp-bar ${cls}" role="img" aria-label="设计进度 ${planPercent(pid)}%">${planPhases(pid).map(ph=>{
    const pct = planPhasePct(pid,ph.key);
    return `<span class="fp-seg${pct >= 100 ? ' is-full' : ''}" style="flex:${ph.share}" title="${esc(planT(ph.title))} ${pct}%"><i style="width:${pct}%"></i></span>`;
  }).join('')}</span>`;
}
function planFaces(kids){
  const people = [...new Set(kids.map(k=>k.owner_id).filter(id=>id!=null))].map(member).filter(Boolean);
  if(!people.length) return '<span class="fp-none">未指定</span>';
  return `<span class="pc-faces">${people.slice(0,4).map(m=>`<span class="pc-face" title="${esc(m.name)}">${avatar(m)}</span>`).join('')}${people.length > 4 ? `<span class="pc-more">+${people.length-4}</span>` : ''}</span>`;
}

/* ---------- 每张卡片的下一步 ----------
   一行只放一个最该点的按钮：轮到我校对或审核就是「校对」「审核」；我负责的卡片是「开始」「完成」「提交校对」；
   其余的操作（调整计划、补记日期、标为不需要、删除）收在后面的菜单里。看得到但不归我管的卡片不放按钮。 */
function planNext(c){
  if(!planProjectOpen(c)) return '';
  if(c.can_decide) return `<button type="button" class="button compact primary" data-action="view-plan-card" data-id="${c.id}">${c.status==='check' ? '校对' : '审核'}</button>`;
  if(!c.can_update) return '';
  if(c.mode==='group'){
    if(planKids(c.id).length) return '';
    return c.can_manage && planOpen(c) ? `<button type="button" class="button compact" data-action="view-plan-add" data-id="${c.id}">${icon('plus')}<span>图纸卡片</span></button>` : '';
  }
  // 还没人负责的卡片，排计划的人最该做的是先指定负责人，而不是替别人点「开始」。
  if(c.status==='todo' && c.owner_id==null && c.can_manage) return `<button type="button" class="button compact" data-action="view-plan-edit" data-id="${c.id}" title="指定负责人和日期">指定负责人</button>`;
  if(c.mode==='approval') return ['todo','active'].includes(c.status) ? `<button type="button" class="button compact" data-action="view-plan-submit" data-id="${c.id}" title="提交校对">提交</button>` : '';
  if(c.status==='todo') return `<button type="button" class="button compact" data-action="view-plan-start" data-id="${c.id}">开始</button>`;
  // 名下有图纸还没盖章：这一步由盖章收尾，不给手动「完成」，行上的图纸数已经说明进度。
  if(c.status==='active') return planSheetsLeft(c) ? '' : `<button type="button" class="button compact primary" data-action="view-plan-done" data-id="${c.id}">完成</button>`;
  return '';
}
function planSheetsLeft(c){return Math.max(0,(c.sheets || 0) - (c.sheets_done || 0));}
function planMenu(c){
  if(!planProjectOpen(c) || !c.can_update) return '';
  const item = (label,action,symbol,tone='') => `<button type="button" class="menu-item" role="menuitem" data-action="view-plan-${action}" data-id="${c.id}"${tone ? ` data-tone="${tone}"` : ''}>${icon(symbol)}<span>${label}</span></button>`;
  const grouped = planGrouped(c), approval = c.mode==='approval', items = [];
  // 没人负责的卡片，「指定负责人」已经是行上的按钮，菜单里不再重复。
  const unowned = c.status==='todo' && c.owner_id==null && c.can_manage && c.mode!=='group';
  if(!grouped && !unowned) items.push(item(planEditLabel(c),'edit','edit'));
  if(!grouped && !approval && c.mode!=='group' && planOpen(c)) items.push(item('补记实际日期','actual','calendar'));
  if(c.mode==='group' && c.can_manage && c.status!=='skipped') items.push(item('添加图纸卡片','add','plus'));
  if(!grouped && ['todo','active'].includes(c.status) && (c.can_manage || c.optional)) items.push(item('本项目不需要','skip','minus'));
  if(!grouped && planClosed(c) && !(approval && c.status==='done' && !c.can_lead)) items.push(item('重新打开','reopen','refresh'));
  if(c.parent_id!=null && c.can_manage && c.status!=='done') items.push(item('删除这张卡片','delete','trash','danger'));
  return items.length ? `<details class="menu fp-menu"><summary class="button icon compact" aria-label="更多操作" title="更多操作">${icon('more')}</summary><div class="menu-list" role="menu">${items.join('')}</div></details>` : '';
}
// 不归我操作的卡片，在按钮的位置写一句现在等谁。
function planWaiting(c){
  if(c.status==='check' || c.status==='review'){
    const m = member(c.holder_id);
    return m && !c.can_decide ? `<span class="fp-wait">等 ${esc(m.name)}${c.status==='check' ? '校对' : '审核'}</span>` : '';
  }
  return '';
}

/* ---------- 项目页的「计划」页签：清单 ---------- */
function planRow(c,sub=false){
  const span = planSpan(c), kids = c.mode==='group' ? planKids(c.id) : [];
  const count = kids.length ? `<span class="fp-count" title="图纸卡片完成 ${kids.filter(planClosed).length}/${kids.length}">${kids.filter(planClosed).length}/${kids.length}</span>` : '';
  // 还没做完的只写开始日期和一条开口的短线：「进行中」已经写在状态那一栏了。
  const actual = c.status==='skipped' || !(c.actual_start || c.actual_end) ? '' : c.actual_end ? planRange(c.actual_start,c.actual_end).replace(' 前</span>','</span>') : `<span class="fp-range" title="${esc(planT('实际开始'))} ${esc(c.actual_start)}"><span>${planDay(c.actual_start)}</span><i aria-hidden="true">–</i></span>`;
  const owner = kids.length ? planFaces(kids) : planWho(c.owner_id);
  const badges = planBadges(c);
  const note = badges || c.last_note ? `<span class="fp-note">${badges}${c.last_note ? `<span class="fp-note-t" title="${esc(c.last_note)}">${esc(c.last_note)}</span>` : ''}</span>` : '';
  return `<li class="fp-row${sub ? ' is-sub' : ''} is-${c.status}${planLate(c) ? ' is-late' : ''}" role="button" tabindex="0" data-action="view-plan-card" data-id="${c.id}" aria-label="${esc(planTitle(c))}">
    <span class="fp-c fp-name">${planGlyph(c)}<span class="fp-text"><span class="fp-title"><strong>${esc(c.title)}</strong>${sub && c.discipline ? `<span class="fp-in">${esc(c.discipline.replace(/设计$/,''))}</span>` : ''}${sub ? '' : planRuleBadge(c)}${count}</span>${note}</span></span>
    <span class="fp-c fp-w">${sub ? '' : `<span title="占本阶段的比重">${c.weight}%</span>`}</span>
    <span class="fp-c fp-owner">${owner}</span>
    <span class="fp-c fp-plan">${planRange(span.start,span.due)}</span>
    <span class="fp-c fp-real">${actual}</span>
    <span class="fp-c fp-state">${c.status==='done' ? '<span class="fp-quiet">已完成</span>' : planTag(c)}${planWaiting(c) || planCountdown(c)}</span>
    <span class="fp-c fp-act">${planNext(c)}${planMenu(c)}</span>
  </li>`;
}
function planRows(c){
  const kids = c.mode==='group' ? planKids(c.id) : [];
  let html = planRow(c), unit = null;
  for(const k of kids){
    if(k.unit!==unit && kids.some(x=>x.unit)){unit = k.unit;html += `<li class="fp-unit" aria-hidden="true"><span>${esc(unit || '未分单元')}</span></li>`;}
    html += planRow(k,true);
  }
  if(c.mode==='group' && c.can_manage && planProjectOpen(c) && c.status!=='skipped') html += `<li class="fp-addrow"><button type="button" class="tb-add" data-action="view-plan-add" data-id="${c.id}">${icon('plus')}<span>添加图纸卡片</span></button></li>`;
  return html;
}
function planHead(){
  return `<li class="fp-row fp-head" aria-hidden="true"><span class="fp-c fp-name">步骤</span><span class="fp-c fp-w">比重</span><span class="fp-c fp-owner">负责人</span><span class="fp-c fp-plan">计划</span><span class="fp-c fp-real">实际</span><span class="fp-c fp-state">状态</span><span class="fp-c fp-act"></span></li>`;
}
// 项目的进度和各阶段的百分比已经在项目页头上，这里只留要人注意的两件事：逾期几张、几个卡点。
function planAlerts(p){
  const all = planCards(p.id), leafs = all.filter(c=>planOpen(c) && !planGrouped(c));
  const late = leafs.filter(planLate).length, blockers = all.reduce((sum,c)=>sum+(c.blockers || 0),0);
  const parts = [];
  if(late) parts.push(`<span class="fp-al is-late">${icon('clock')}<span>逾期 ${late} 项</span></span>`);
  if(blockers) parts.push(`<span class="fp-al is-late">${icon('alert')}<span>卡点 ${blockers}</span></span>`);
  return parts.length ? `<div class="fp-alerts">${parts.join('')}</div>` : '';
}
function planTabView(){
  const saved = typeof uiPref==='function' ? uiPref('planView') : '';
  const view = viewState.planView || saved;
  return ['list','flow','line'].includes(view) ? view : 'list';
}
function projectPlanTab(p){
  if(!planHas(p.id)) return `<section class="fp" aria-label="设计计划">${quiet('gantt','这个项目没有设计计划','已归档的项目不补计划。重新打开项目后会自动铺上标准流程。')}</section>`;
  const manager = planTop(p.id).some(c=>c.can_lead), open = p.status!=='closed', view = planTabView();
  const ready = planReady(p.id), steps = planTop(p.id).length;
  const banner = ready || !open ? '' : `<div class="fp-start">${icon('gantt')}<div><strong>这个项目还没有排计划</strong><p>${manager ? `先给这 ${steps} 个步骤指定负责人和日期，进度就会按比重算出来。` : '项目负责人排好负责人和日期以后，这里显示每个步骤的进度。'}</p></div>${manager ? `<button type="button" class="button primary" data-action="view-plan-setup" data-id="${p.id}">${icon('edit')}<span>排计划</span></button>` : ''}</div>`;
  const seg = `<div class="seg" role="group" aria-label="显示方式">${[['list','列表','list'],['flow','流程','layers'],['line','时间线','gantt']].map(([key,label,symbol])=>`<button type="button" data-action="view-plan-tabview" data-id="${key}" aria-pressed="${view===key}">${icon(symbol)}<span>${label}</span></button>`).join('')}</div>`;
  const custom = planCustom(p.id) ? '<span class="fp-custom" title="这个项目的流程和部门的标准流程不一样">自定义流程</span>' : '';
  const editFlow = manager && open ? `<button type="button" class="button compact" data-action="view-plan-flow" data-id="${p.id}" title="增删步骤、调整比重和顺序">${icon('layers')}<span>编辑流程</span></button>` : '';
  const setup = manager && open && ready ? `<button type="button" class="button compact" data-action="view-plan-setup" data-id="${p.id}" title="一张表排好负责人和日期">${icon('edit')}<span>排计划</span></button>` : '';
  const tools = `<div class="fp-tools">${seg}${custom}${ready ? planAlerts(p) : ''}<span class="grow"></span>${editFlow}${setup}</div>`;
  const body = view==='line' ? planTimeline(p) : view==='flow' ? planFlowView(p) : planPhases(p.id).map((ph,i)=>`<section class="fp-phase" aria-label="${esc(ph.title)}"><header class="fp-phase-head"><span class="fp-ph-no">${i+1}</span><h3>${esc(ph.title)}</h3><span class="fp-ph-share">占项目 ${ph.share}%</span><span class="grow"></span><b class="fp-phase-pct">${planPhasePct(p.id,ph.key)}%</b></header><ul class="fp-list">${planHead()}${planTop(p.id,ph.key).map(planRows).join('')}</ul></section>`).join('');
  return `<section class="fp" aria-label="设计计划">${banner}${tools}${body}</section>`;
}

/* ---------- 流程：步骤的先后，和项目走到哪了 ----------
   一个阶段一条道，步骤从左到右排，连线表示先后；图纸集下面挂着它的图纸卡片（它们是并行做的）。
   前一步做完，通向下一步的连线变实；每个节点上是负责人、日期和早晚了几天。 */
function planNode(c,reached){
  const span = planSpan(c), kids = c.mode==='group' ? planKids(c.id) : [];
  const owner = kids.length ? planFaces(kids) : planWho(c.owner_id,true);
  const date = c.status==='skipped' ? '<span class="fp-none">本项目不需要</span>' : c.status==='done' && c.actual_end ? `<span class="fp-range"><span>${planDay(c.actual_end)}</span><span>完成</span></span>` : planRange(span.start,span.due);
  const shown = kids.slice(0,6);
  const sub = c.mode!=='group' ? '' : kids.length ? `<ul class="fp-node-kids">${shown.map(k=>`<li><button type="button" class="fp-kid is-${k.status}${planLate(k) ? ' is-late' : ''}" data-action="view-plan-card" data-id="${k.id}" title="${esc(planTitle(k))}">${planGlyph(k)}<span>${esc(k.title)}</span>${k.unit ? `<small>${esc(k.unit)}</small>` : ''}<em>${k.status==='done' ? planDay(k.actual_end) : planDay(k.due_at)}</em></button></li>`).join('')}${kids.length > shown.length ? `<li><button type="button" class="fp-kid fp-kid-more" data-action="view-plan-card" data-id="${c.id}"><span>还有 ${kids.length-shown.length} 张</span></button></li>` : ''}</ul>` : `<p class="fp-node-empty">${c.can_manage && planProjectOpen(c) && c.status!=='skipped' ? `<button type="button" class="tb-add" data-action="view-plan-add" data-id="${c.id}">${icon('plus')}<span>添加图纸卡片</span></button>` : '<span class="fp-none">还没有图纸卡片</span>'}</p>`;
  const count = kids.length ? `<span class="fp-count">${kids.filter(planClosed).length}/${kids.length}</span>` : '';
  // 图标和边框已经说明了「待开始、已完成、不需要」，下面只在需要多说一句时才写状态：逾期、进行中、在谁手里审批。
  const quietState = ['todo','done','skipped'].includes(c.status) && !planLate(c);
  return `<li class="fp-node is-${c.status}${planLate(c) ? ' is-late' : ''}${reached ? ' is-reached' : ''}${c.mode==='group' ? ' is-group' : ''}">
    <div class="fp-node-card" role="button" tabindex="0" data-action="view-plan-card" data-id="${c.id}" aria-label="${esc(planTitle(c))}">
      <span class="fp-node-top">${planGlyph(c)}<strong>${esc(c.title)}</strong><span class="fp-node-w" title="占本阶段的比重">${c.weight}%</span></span>
      <span class="fp-node-who">${owner}${count}</span>
      <span class="fp-node-date">${date}</span>
      <span class="fp-node-foot">${quietState ? '' : planTag(c)}${planWaiting(c) || planCountdown(c)}${planRuleBadge(c)}${planBadges(c)}</span>
    </div>${sub}
  </li>`;
}
function planFlowView(p){
  let before = true;      // 前面的步骤是不是都结束了
  const lanes = planPhases(p.id).map((ph,i)=>{
    const cards = planTop(p.id,ph.key), pct = planPhasePct(p.id,ph.key), entered = before;
    const nodes = cards.map(c=>{const html = planNode(c,before);before = before && planClosed(c);return html;}).join('');
    return `<section class="fp-lane${entered ? ' is-reached' : ''}" aria-label="${esc(ph.title)}"><header class="fp-lane-head"><span class="fp-ph-no">${i+1}</span><h3>${esc(ph.title)}</h3><span class="fp-ph-share">占项目 ${ph.share}%</span><span class="grow"></span>${pctBar(pct,'fp-ph-bar')}<b class="fp-phase-pct">${pct}%</b></header><div class="fp-lane-body"><ol class="fp-nodes">${nodes}</ol></div></section>`;
  }).join('');
  const legend = `<p class="fp-legend"><span><i class="fp-lg-line is-reached"></i>前一步已结束</span><span><i class="fp-lg-line"></i>还没到</span><span><i class="st-ico blue"></i>进行中</span><span><i class="st-ico green"></i>已完成</span><span><i class="st-ico red"></i>逾期</span></p>`;
  return `<section class="fp-flow" aria-label="流程">${lanes}${legend}</section>`;
}

/* ---------- 时间线：每个步骤两条——上面浅色的是计划，下面实色的是实际 ---------- */
function planTimeline(p){
  const rows = planTop(p.id).flatMap(c=>[{c,sub:false},...(c.mode==='group' ? planKids(c.id) : []).map(k=>({c:k,sub:true}))]);
  const today = todayDate(), dates = [];
  for(const {c} of rows){const s = planSpan(c);dates.push(s.start,s.due,c.actual_start,c.actual_end);}
  const known = dates.filter(Boolean).sort();
  if(!known.length) return quiet('gantt','还没有可以画的日期','给步骤排上计划日期以后，这里显示计划和实际的对比。');
  let min = dayOf(known[0] < today ? known[0] : today), max = dayOf(known.at(-1) > today ? known.at(-1) : today);
  min = addDays(min,-3);max = addDays(max,4);
  const total = Math.max(1,dayGap(min,max)), x = value => Math.max(0,Math.min(100,dayGap(min,dayOf(value))*100/total));
  let months = '';
  for(let cur = new Date(min.getFullYear(),min.getMonth(),1); cur <= max; cur = new Date(cur.getFullYear(),cur.getMonth()+1,1)){
    const from = cur < min ? min : cur, next = new Date(cur.getFullYear(),cur.getMonth()+1,1), to = next > max ? max : next;
    // 两头露出来不到十来天的月份不写月份名，免得和旁边的挤在一起。
    if(dayGap(from,to)*100/total < 14) continue;
    months += `<span style="left:${dayGap(min,from)*100/total}%;width:${dayGap(from,to)*100/total}%"><b>${cur.getFullYear()} 年 ${cur.getMonth()+1} 月</b></span>`;
  }
  let ticks = '';
  const step = total > 120 ? 14 : 7, first = addDays(min,(8-min.getDay())%7);
  for(let d = first; d <= max; d = addDays(d,step)) ticks += `<i style="left:${dayGap(min,d)*100/total}%"><span>${d.getDate()}</span></i>`;
  const width = (from,to) => Math.max(.8,x(dayKey(addDays(dayOf(to),1)))-x(from));
  const line = ({c,sub}) => {
    const s = planSpan(c), tone = c.status==='done' ? 'done' : c.status==='skipped' ? 'skip' : planLate(c) ? 'late' : c.status==='todo' ? 'plan' : 'run';
    const from = s.start || s.due, to = s.due || s.start;
    const planned = from ? `<span class="fp-tl-plan ${tone}" style="left:${x(from)}%;width:${width(from,to)}%" title="计划 ${from} 至 ${to}"></span>` : '';
    const realTo = c.actual_end || (c.actual_start && planOpen(c) ? today : '');
    const real = c.actual_start && realTo && c.status!=='skipped' ? `<span class="fp-tl-real ${tone}" style="left:${x(c.actual_start)}%;width:${width(c.actual_start,realTo)}%" title="实际 ${c.actual_start} 至 ${c.actual_end || today}"></span>` : '';
    return `<li class="fp-tl-row${sub ? ' is-sub' : ''}" role="button" tabindex="0" data-action="view-plan-card" data-id="${c.id}"><span class="fp-tl-name">${planGlyph(c)}<span>${esc(c.title)}</span>${c.unit ? `<small>${esc(c.unit)}</small>` : ''}</span><span class="fp-tl-track">${planned}${real}</span></li>`;
  };
  const section = ph => `<li class="fp-tl-phase"><span>${esc(ph.title)}</span></li>${rows.filter(r=>r.c.phase===ph.key).map(line).join('')}`;
  return `<section class="fp-tl" aria-label="时间线"><div class="fp-tl-legend"><span><i class="fp-tl-plan plan"></i>计划</span><span><i class="fp-tl-real run"></i>实际</span><span><i class="fp-tl-plan late"></i>逾期</span><span><i class="fp-tl-real done"></i>已完成</span></div>
    <div class="table-scroll fp-tl-scroll" tabindex="0"><div class="fp-tl-box"><div class="fp-tl-head"><span class="fp-tl-name"></span><span class="fp-tl-track"><span class="fp-tl-months">${months}</span><span class="fp-tl-ticks">${ticks}</span></span></div>
    <ul class="fp-tl-list">${planPhases(p.id).map(section).join('')}</ul>
    <div class="fp-tl-now" aria-hidden="true"><span class="fp-tl-name"></span><span class="fp-tl-track"><i style="left:${x(today)}%"><b>今天</b></i></span></div></div></div></section>`;
}

/* ---------- 项目概览里的一块，和项目页顶部的进度 ---------- */
function planDash(p){
  // 概览上的这张卡只回答「接下来该交什么、谁负责、哪些已经逾期」。总进度和各阶段的百分比在页头，这里不再重复。
  if(!planHas(p.id)) return '';
  const manager = planTop(p.id).some(c=>c.can_lead), active = p.status!=='closed';
  const more = `<button type="button" class="text-button dc-more" data-action="view-ptab" data-id="plan">打开计划</button>`;
  if(!planReady(p.id)) return dashCard('fp-dc','设计计划','',`<p class="fp-dc-none">${manager ? '指定负责人和日期以后，这里列出接下来到期的步骤。' : '项目负责人排好计划以后，这里列出接下来到期的步骤。'}</p>`,manager && active ? `<button type="button" class="button compact dc-more" data-action="view-plan-setup" data-id="${p.id}">${icon('edit')}<span>排计划</span></button>` : more);
  const open = planCards(p.id).filter(c=>planOpen(c) && !planGrouped(c));
  const upcoming = open.filter(c=>planDue(c)).sort((a,b)=>planDue(a).localeCompare(planDue(b))).slice(0,5);
  const row = c => `<li><div class="fp-dc-row" role="button" tabindex="0" data-action="view-plan-card" data-id="${c.id}">${planGlyph(c)}<span class="fp-dc-t"><span>${esc(planTitle(c))}</span>${c.blockers ? `<span class="fp-flag" title="有 ${c.blockers} 个卡点没解决">${icon('alert')}<span>卡点 ${c.blockers}</span></span>` : ''}</span>${planWho(c.owner_id,true)}<span class="fp-dc-d${planLate(c) ? ' late' : ''}">${planLate(c) ? `逾期 ${-planLeft(c)} 天` : planDay(planDue(c))}</span></div></li>`;
  const rows = upcoming.length ? `<ul class="fp-dc-list">${upcoming.map(row).join('')}</ul>` : `<p class="fp-dc-none">${open.length ? '没有排了日期的未完成步骤。' : '所有步骤都已完成。'}</p>`;
  return dashCard('fp-dc','设计计划',upcoming.length ? '接下来到期的步骤' : '',rows,more);
}
/* ---------- 项目卡片上的步骤条 ----------
   每个步骤一小段，两个阶段之间留一道缝；下面一句写现在走到哪一步、谁负责、哪天到期。
   原来这里是按任务类型数的五格（输入、采购、图纸、物料、输出），说的和计划的步骤是同一件事，所以换成计划本身。 */
function planStepTone(c){
  if(c.status==='done') return 'done';
  if(c.status==='skipped') return 'skip';
  if(planLate(c) || (planGrouped(c) && planKids(c.id).some(planLate))) return 'late';
  return c.status==='todo' ? 'todo' : 'run';
}
// 卡片上只点一个步骤：有逾期的，点逾期最久的；没有就点正在做的里最早到期的；都没开始就点第一步。
function planFocus(pid){
  const leaves = planCards(pid).filter(c=>planOpen(c) && planLeaf(c));
  const byDue = (a,b) => String(planDue(a) || '9999').localeCompare(String(planDue(b) || '9999'));
  const late = leaves.filter(planLate).sort(byDue);
  if(late.length) return late[0];
  const running = leaves.filter(c=>c.status!=='todo').sort(byDue);
  return running[0] || leaves[0] || null;
}
function planStrip(p){
  const tops = planTop(p.id), late = planCards(p.id).filter(c=>planLate(c) && planLeaf(c)).length;
  const groups = planPhases(p.id).map(ph=>tops.filter(c=>c.phase===ph.key)).filter(g=>g.length);
  const seg = c => {
    const tone = planStepTone(c), part = planGrouped(c) && tone!=='done' ? Math.round(planValue(c)*100) : 0;
    return `<i class="pcs-seg is-${tone}" title="${esc(`${planTitle(c)}｜${planT(tone==='late' ? '逾期' : PLAN_LABEL[c.status])}`)}">${part ? `<b style="width:${part}%"></b>` : ''}</i>`;
  };
  const f = planFocus(p.id), m = f && f.owner_id!=null ? member(f.owner_id) : null;
  const when = !f ? '' : planLate(f) ? `逾期 ${-planLeft(f)} 天` : planDue(f) ? planDay(planDue(f)) : '未排期';
  const now = f ? `<span class="pcs-now${planLate(f) ? ' is-late' : ''}">${planGlyph(f)}<span class="pcs-t" title="${esc(planTitle(f))}">${esc(planTitle(f))}</span>${m ? `<span class="pcs-who" title="${esc(m.name)}">${avatar(m)}</span>` : ''}<span class="pcs-d">${when}</span></span>`
    : `<span class="pcs-now is-done"><i class="st-ico green" aria-hidden="true"></i><span class="pcs-t">所有步骤都已完成。</span></span>`;
  const done = tops.filter(planClosed).length;
  return {bar:`<span class="pcs-bar" role="img" aria-label="${esc(planT('设计计划'))} ${done}/${tops.length}">${groups.map(g=>`<span class="pcs-g" style="flex:${g.length}">${g.map(seg).join('')}</span>`).join('')}</span>`,now};
}
function planLateCount(pid){return planCards(pid).filter(c=>planLate(c) && planLeaf(c)).length;}
function planFacts(p){
  const pct = planPercent(p.id);
  return `<div class="pp-prog fp-prog" title="设计进度按各步骤的比重计算。"><span class="pp-pct"><b>${pct}</b><i>%</i></span>${planBar(p.id,'pp-bar')}<span class="fp-prog-k">${planPhases(p.id).map(ph=>`<span><span>${esc(ph.title)}</span> <b>${planPhasePct(p.id,ph.key)}%</b></span>`).join('')}</span></div>`;
}

/* ---------- 侧栏的「计划」页 ---------- */
// 只看进行中的项目；已归档的项目不再排期。
function planScope(){return planAll().filter(c=>planProjectOpen(c) && project(c.project_id));}
function planLeaf(c){return !planGrouped(c);}
function planFlagHit(c,flag){
  switch(flag){
    case 'late': return planLate(c) && planLeaf(c);
    case 'soon': return planSoon(c) && planLeaf(c);
    case 'undated': return planOpen(c) && planLeaf(c) && !c.due_at && planReady(c.project_id);
    case 'unowned': return planOpen(c) && planLeaf(c) && c.owner_id==null && planReady(c.project_id);
    case 'unplanned': return !planReady(c.project_id);
    case 'blocked': return c.blockers > 0;
    case 'decide': return Boolean(c.can_decide);
    default: return true;
  }
}
function planHit(c){
  const f = planState;
  if(f.owner && String(c.owner_id)!==f.owner) return false;
  if(f.flag && !planFlagHit(c,f.flag)) return false;
  if(f.q){const p = project(c.project_id);if(!matches(f.q,c.title,planT(c.title),c.unit,p?.name || '',p?.code || '',memberName(c.owner_id),c.discipline)) return false;}
  return true;
}
function planDefaultView(){return isAdmin() || state.user.role==='lead' ? 'grid' : 'people';}
function planView(){return ['grid','people','blockers'].includes(planState.view) ? planState.view : planDefaultView();}
function planChips(){
  const all = planScope();
  const chip = (key,label,tone='') => {
    const hits = all.filter(c=>planFlagHit(c,key)), n = key==='unplanned' ? new Set(hits.map(c=>c.project_id)).size : hits.length;
    return `<button type="button" class="fp-chip${tone && n ? ` ${tone}` : ''}" data-action="view-plan-flag" data-id="${key}" aria-pressed="${planState.flag===key}"${n || planState.flag===key ? '' : ' disabled'}><b>${n}</b><span>${label}</span></button>`;
  };
  return `<div class="fp-chips" role="group" aria-label="只看需要关注的">${chip('late','逾期','is-late')}${chip('soon','7 天内到期')}${chip('unplanned','项目未排计划')}${chip('undated','未排期')}${chip('unowned','未指定负责人')}${chip('blocked','有卡点','is-late')}${chip('decide','等我审批')}</div>`;
}
function planPeopleOptions(selected,placeholder){
  const people = state.members.filter(m=>m.active!==0 && m.role!=='developer');
  return option('',placeholder,selected)+people.map(m=>option(m.id,`${m.name} · ${m.team || roles[m.role][0]}`,selected)).join('');
}
function planToolbar(){
  const view = planView();
  const owners = [...new Set(planScope().map(c=>c.owner_id).filter(id=>id!=null))].map(member).filter(Boolean).sort((a,b)=>a.name.localeCompare(b.name,'zh-CN'));
  const ownerPick = `<select class="fp-owner-pick" data-plan-owner aria-label="负责人">${option('','全部负责人',planState.owner)}${owners.map(m=>option(m.id,m.name,planState.owner)).join('')}</select>`;
  const search = `<label class="search fp-search">${icon('search')}<input type="search" data-plan-q value="${esc(planState.q)}" placeholder="搜索项目、步骤、负责人" aria-label="搜索项目、步骤、负责人" autocomplete="off"></label>`;
  return `<div class="fp-bar-top">${search}${view==='blockers' ? '' : ownerPick}<span class="grow"></span></div>${view==='blockers' ? '' : planChips()}`;
}
/* 进度表：一行一个项目，一列一个标准步骤；每格是计划完成日期（做完了就是实际完成日期）和负责人。
   这就是原来那张很宽的 Excel 计划表，只是日期、负责人和状态都是活的，逾期的自己会变红。
   列跟着部门的标准流程走；项目自己加的步骤收在最后一列，标准里有、项目里删掉的步骤那一格是空的。 */
function planCell(c,first){
  const lead = first ? ' is-first' : '';
  if(!c) return `<td class="fp-cell is-none${lead}" title="这个项目的流程里没有这一步"><span class="fp-cell-off" role="img" aria-label="这个项目的流程里没有这一步"></span></td>`;
  const kids = c.mode==='group' ? planKids(c.id) : [], due = planDue(c), skipped = c.status==='skipped';
  const hit = planHit(c) || kids.some(planHit);
  const date = skipped ? '' : String((c.status==='done' ? c.actual_end : due) || '').slice(5);
  const people = kids.length ? [...new Set(kids.map(k=>k.owner_id).filter(id=>id!=null))].map(member).filter(Boolean) : [member(c.owner_id)].filter(Boolean);
  const nobody = `<span class="fp-cell-who"><i class="fp-nobody" role="img" aria-label="${esc(planT('未指定负责人'))}"></i></span>`;
  // 第二行写负责人（图纸集写第一位，后面是还有几位）；图纸集多一行「做完几张 / 一共几张」。头像在这么小的格子里看不清，不放。
  const names = people.length ? `<span class="fp-cell-who"><span>${esc(people[0].name)}</span>${people.length > 1 ? `<small>+${people.length-1}</small>` : ''}</span>` : nobody;
  const closed = kids.filter(planClosed).length;
  const who = skipped ? `<span class="fp-cell-who fp-none"><span>${esc(planT('不需要'))}</span></span>`
    : kids.length ? `${names}<span class="fp-cell-n"><small>${closed}/${kids.length}</small><i aria-hidden="true"><b style="width:${Math.round(closed/kids.length*100)}%"></b></i></span>` : names;
  const span = planSpan(c);
  const tip = `${planTitle(c)}｜${people.map(m=>m.name).join('、') || planT('未指定负责人')}｜${span.start || span.due ? `${planT('计划日期')} ${span.start || planT('未定')} – ${span.due || planT('未定')}` : planT('未排期')}${c.actual_end ? `｜${planT('实际完成')} ${c.actual_end}` : ''}`;
  return `<td class="fp-cell is-${c.status}${planLate(c) ? ' is-late' : ''}${hit ? '' : ' is-dim'}${lead}"><button type="button" class="fp-cell-b" data-action="view-plan-card" data-id="${c.id}" title="${esc(tip)}" translate="no"><span class="fp-cell-d">${planGlyph(c)}${date ? `<span>${date}</span>` : skipped ? '' : `<span class="fp-none">${window.I18N && I18N.lang()==='en' ? 'No date' : '未排期'}</span>`}${c.blockers ? `<i class="fp-cell-flag">${icon('alert')}</i>` : ''}</span>${who}</button></td>`;
}
function planGrid(){
  const std = state.plan_standard?.phases || [], keys = new Set(std.flatMap(ph=>ph.steps.map(s=>s.key)));
  const filtered = Boolean(planState.owner || planState.flag || planState.q);
  let projects = state.projects.filter(p=>p.status!=='closed' && planHas(p.id));
  if(filtered) projects = projects.filter(p=>planCards(p.id).some(planHit));
  if(!projects.length) return quiet('gantt',filtered ? '没有符合条件的步骤' : '还没有进行中的项目',filtered ? '换一个条件，或者清空筛选。' : '新建项目以后，标准流程的步骤会自动铺好。',filtered ? `<button type="button" class="button" data-action="view-plan-clear">清空筛选</button>` : '');
  const lateOf = p => planCards(p.id).filter(c=>planLeaf(c) && planLate(c)).length;
  // 排了计划的在前（逾期多的最前，再按交付日期），还没排的收在最后。
  projects.sort((a,b)=>planReady(b.id)-planReady(a.id) || lateOf(b)-lateOf(a) || String(a.due_at || '9').localeCompare(String(b.due_at || '9')) || a.id-b.id);
  const extraOf = p => planTop(p.id).filter(c=>!keys.has(c.kind));
  const extra = projects.some(p=>extraOf(p).length);
  const head = `<thead><tr class="fp-g-ph"><th class="fp-g-proj" rowspan="2" scope="col">项目</th>${std.map(ph=>`<th scope="colgroup" colspan="${ph.steps.length}"><span>${esc(ph.title)}</span><small>占项目 ${ph.share}%</small></th>`).join('')}${extra ? '<th class="fp-g-x" rowspan="2" scope="col" title="项目在标准流程以外自己加的步骤"><span>其他步骤</span></th>' : ''}</tr><tr class="fp-g-k">${std.map(ph=>ph.steps.map((s,i)=>`<th scope="col" class="${i ? '' : 'is-first'}"><span>${esc(s.title)}</span><small>${s.weight}%</small></th>`).join('')).join('')}</tr></thead>`;
  const rows = projects.map(p=>{
    const top = planTop(p.id), late = lateOf(p), blockers = planCards(p.id).reduce((sum,c)=>sum+(c.blockers || 0),0), ready = planReady(p.id), more = extraOf(p);
    const meta = late ? `<span class="fp-g-late">逾期 ${late} 张</span>` : p.due_at ? `<span class="fp-g-due">${planDay(p.due_at)} 交付</span>` : '';
    const cols = std.reduce((sum,ph)=>sum+ph.steps.length,0)+(extra ? 1 : 0);
    const blank = `<td class="fp-cell fp-g-blank is-first${filtered && !top.some(planHit) ? ' is-dim' : ''}" colspan="${cols}"><span class="fp-g-blank-in"><span class="fp-none">还没有排计划。</span>${top.some(c=>c.can_lead) ? `<button type="button" class="button compact" data-action="view-plan-setup" data-id="${p.id}">${icon('edit')}<span>排计划</span></button>` : ''}</span></td>`;
    const cells = std.map(ph=>ph.steps.map((s,i)=>planCell(top.find(c=>c.kind===s.key),!i)).join('')).join('');
    const other = !extra ? '' : more.length ? `<td class="fp-cell fp-g-x is-first"><button type="button" class="fp-cell-b" data-action="view-plan-open" data-id="${p.id}" data-view="flow" title="${esc(more.map(c=>planT(c.title)).join('、'))}"><span class="fp-cell-d">${more.some(planLate) ? '<i class="st-ico red" aria-hidden="true"></i>' : more.every(planClosed) ? '<i class="st-ico green" aria-hidden="true"></i>' : more.some(c=>c.status!=='todo') ? '<i class="st-ico blue" aria-hidden="true"></i>' : '<i class="st-ico" aria-hidden="true"></i>'}<span>${more.filter(planClosed).length}/${more.length}</span></span></button></td>` : '<td class="fp-cell fp-g-x is-first is-none"></td>';
    return `<tr><th scope="row" class="fp-g-proj"><div class="fp-g-p" role="button" tabindex="0" data-action="view-plan-open" data-id="${p.id}">${projectTile(p)}<span class="fp-g-text"><span class="fp-g-name" title="${esc(p.name)} · ${esc(p.code)}">${esc(p.name)}</span><span class="fp-g-sub">${meta}${blockers ? `<span class="fp-g-flag" title="有 ${blockers} 个卡点没解决">${icon('alert')}<b>${blockers}</b></span>` : ''}${planCustom(p.id) ? `<span class="fp-g-custom" role="img" aria-label="自定义流程" title="这个项目的流程和部门的标准流程不一样">${icon('layers')}</span>` : ''}</span></span>${ready ? `<span class="fp-g-pct"><b>${planPercent(p.id)}%</b>${planBar(p.id)}</span>` : ''}</div></th>${ready ? cells+other : blank}</tr>`;
  }).join('');
  const legend = `<p class="fp-legend"><span><i class="st-ico"></i>待开始，日期是计划完成日</span><span><i class="st-ico blue"></i>进行中</span><span><i class="st-ico green"></i>已完成，日期是实际完成日</span><span><i class="st-ico red"></i>逾期</span><span><i class="fp-skip">${icon('minus')}</i>本项目不需要</span><span><b>3/5</b>图纸卡片做完的张数</span></p>`;
  return `<div class="table-scroll fp-g-scroll" tabindex="0" role="region" aria-label="进度表"><table class="fp-g" aria-label="进度表" style="min-width:${220+std.reduce((sum,ph)=>sum+ph.steps.length,0)*74+(extra ? 64 : 0)}px"><colgroup><col class="fp-col-p">${std.map(ph=>ph.steps.map(()=>'<col>').join('')).join('')}${extra ? '<col class="fp-col-x">' : ''}</colgroup>${head}<tbody>${rows}</tbody></table></div>${legend}`;
}
/* 按人员：一个人名下的卡片排在一起，先看逾期的。原来的表是按人分行的，组长排活、看谁手上压得多就看这里。 */
function planPeople(){
  const cards = planScope().filter(c=>planLeaf(c) && (planState.done ? true : planOpen(c)) && planHit(c));
  const groups = new Map();
  for(const c of cards){const key = c.owner_id==null ? 'none' : String(c.owner_id);if(!groups.has(key)) groups.set(key,[]);groups.get(key).push(c);}
  // 同一批步骤两种看法：清单回答「他手上有哪几件」，时间线回答「他哪一周压得最满」（表格里每人每天那一页）。
  const seg = `<div class="seg" role="group" aria-label="显示方式">${[[false,'列表','list'],[true,'时间线','gantt']].map(([key,label,symbol])=>`<button type="button" data-action="view-plan-load" data-id="${key ? 1 : ''}" aria-pressed="${planState.load===key}">${icon(symbol)}<span>${label}</span></button>`).join('')}</div>`;
  const toggle = `<div class="fp-p-bar">${seg}<label class="fp-done-tog"><input type="checkbox" data-plan-done${planState.done ? ' checked' : ''}><span>包含已完成的</span></label></div>`;
  if(!groups.size) return `${toggle}${quiet('users','没有符合条件的步骤','换一个条件，或者清空筛选。',planState.owner || planState.flag || planState.q ? `<button type="button" class="button" data-action="view-plan-clear">清空筛选</button>` : '')}`;
  const rank = key => key===String(state.user.id) ? -1e6 : key==='none' ? 1e6 : -groups.get(key).filter(planLate).length;
  const keys = [...groups.keys()].sort((a,b)=>rank(a)-rank(b) || memberName(Number(a)).localeCompare(memberName(Number(b)),'zh-CN'));
  if(planState.load) return `${toggle}${planPeopleLine(groups,keys)}`;
  const order = c => planLate(c) ? 0 : planOpen(c) ? 1 : 2;
  const section = key => {
    const list = groups.get(key).sort((a,b)=>order(a)-order(b) || String(planDue(a) || '9').localeCompare(String(planDue(b) || '9')));
    const m = key==='none' ? null : member(Number(key)), open = list.filter(planOpen), late = open.filter(planLate).length;
    const headName = m ? `<span class="fp-p-who">${who(m.id)}<small>${esc(m.team || '')}</small></span>` : `<span class="fp-p-who"><span class="who"><span class="avatar" aria-hidden="true">?</span><span>未指定负责人</span></span></span>`;
    const rows = list.map(c=>{
      const p = project(c.project_id), parent = c.parent_id!=null ? planOf(c.parent_id) : null, span = planSpan(c);
      return `<li class="fp-row fp-prow is-${c.status}${planLate(c) ? ' is-late' : ''}" role="button" tabindex="0" data-action="view-plan-card" data-id="${c.id}">
        <span class="fp-c fp-name">${planGlyph(c)}<span class="fp-text"><span class="fp-title"><strong>${esc(c.title)}</strong>${c.unit ? `<span class="fp-in">${esc(c.unit)}</span>` : ''}${parent ? `<span class="fp-in">${esc(parent.title)}</span>` : ''}${planBadges(c)}</span><span class="fp-note"><span>${esc(p?.name || '')}</span><span class="mono">${esc(p?.code || '')}</span></span></span></span>
        <span class="fp-c fp-plan">${planRange(span.start,span.due)}</span>
        <span class="fp-c fp-state">${planTag(c)}${planWaiting(c) || planCountdown(c)}</span>
        <span class="fp-c fp-act">${planNext(c)}${planMenu(c)}</span></li>`;
    }).join('');
    return `<section class="fp-person" aria-label="${esc(m?.name || '未指定负责人')}"><header class="fp-p-head">${headName}<span class="grow"></span><span class="fp-p-n"><b>${open.length}</b><span>张未完成</span></span>${late ? `<span class="fp-g-late">逾期 ${late} 张</span>` : ''}</header><ul class="fp-list">${rows}</ul></section>`;
  };
  return `${toggle}<div class="fp-people">${keys.map(section).join('')}</div>`;
}
/* 按人员 · 时间线：一人一行，八周一屏（上周到往后六周）。同一段时间有几件事，条就叠几层，谁压得满一眼看得出。
   逾期还没做完的步骤，条一直画到今天：活还压在他手上。点一条打开这个步骤。 */
function planPeopleLine(groups,keys){
  const WEEKS = 8, DAYS = WEEKS*7, LANE = 26, today = dayOf(todayDate());
  const min = addDays(today,-((today.getDay()+6)%7)-7), last = addDays(min,DAYS-1);
  const pos = d => dayGap(min,d)*100/DAYS;
  let weeks = '';
  for(let i = 0; i < WEEKS; i++){
    const d = addDays(min,i*7);
    weeks += `<span class="${i===1 ? 'is-now' : ''}" style="left:${i*100/WEEKS}%;width:${100/WEEKS}%">${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}</span>`;
  }
  const marks = `<i class="fp-ld-week" style="left:${100/WEEKS}%;width:${100/WEEKS}%" aria-hidden="true"></i><i class="fp-ld-today" style="left:${pos(today)+50/DAYS}%" aria-hidden="true"></i>`;
  const row = key => {
    const list = groups.get(key), m = key==='none' ? null : member(Number(key)), open = list.filter(planOpen), late = open.filter(planLate).length;
    const bars = [];let undated = 0, later = 0;
    for(const c of list){
      const s = planSpan(c), from = s.start || s.due, to = s.due || s.start;
      if(!from){undated++;continue;}
      const tone = c.status==='done' ? 'done' : planLate(c) ? 'late' : c.status==='todo' ? 'plan' : 'run';
      const a = dayOf(c.status==='done' && c.actual_start ? c.actual_start : from), b = tone==='late' ? today : dayOf(c.status==='done' && c.actual_end ? c.actual_end : to);
      if(a > last){later++;continue;}
      if(b < min) continue;
      bars.push({c,tone,from,to,a:a < min ? min : a,b:b > last ? last : b});
    }
    bars.sort((x,y)=>x.a-y.a || x.b-y.b);
    const lanes = [];
    for(const bar of bars){
      let i = lanes.findIndex(end=>end < bar.a);
      if(i < 0){i = lanes.length;lanes.push(bar.b);}else lanes[i] = bar.b;
      bar.lane = i;
    }
    const html = bars.map(({c,tone,from,to,a,b,lane})=>{
      const p = project(c.project_id), tip = `${planTitle(c)} · ${p?.name || ''} · ${shortDay(from)} – ${shortDay(to)}`;
      return `<button type="button" class="fp-ld-bar ${tone}" style="left:${pos(a)}%;width:${(dayGap(a,b)+1)*100/DAYS}%;top:${6+lane*LANE}px" data-action="view-plan-card" data-id="${c.id}" title="${esc(tip)}"><span>${esc(c.title)}</span><small>${esc(p?.name || '')}</small></button>`;
    }).join('');
    // 名字一栏窄，专业组写到下一行，名字不被挤成省略号。
    const name = m ? `<span class="fp-p-who">${who(m.id)}</span>` : `<span class="fp-p-who"><span class="who"><span class="avatar" aria-hidden="true">?</span><span>未指定负责人</span></span></span>`;
    const facts = [m?.team ? `<span class="fp-ld-team">${esc(m.team)}</span>` : '',`<span class="fp-p-n"><b>${open.length}</b><span>张未完成</span></span>`,late ? `<span class="fp-g-late">逾期 ${late} 张</span>` : '',later ? `<span class="fp-ld-more">${later} 张在六周以后</span>` : '',undated ? `<span class="fp-ld-more">${undated} 张没排日期</span>` : ''].join('');
    return `<li class="fp-ld-row"><div class="fp-ld-name">${name}<span class="fp-ld-facts">${facts}</span></div><div class="fp-ld-track" style="height:${Math.max(1,lanes.length)*LANE+10}px">${marks}${html}</div></li>`;
  };
  const legend = `<div class="gt-legend is-dots" aria-label="颜色说明">${[['plan','待开始'],['run','进行中'],...(planState.done ? [['done','已完成']] : []),['late','已逾期']].map(([tone,label])=>`<span><i class="${tone}"></i>${label}</span>`).join('')}</div>`;
  return `<section class="fp-ld" aria-label="按人员的时间线"><div class="table-scroll fp-ld-scroll" tabindex="0"><div class="fp-ld-box">
    <div class="fp-ld-head"><div class="fp-ld-name"><span>负责人</span></div><div class="fp-ld-track fp-ld-weeks">${weeks}<b class="fp-ld-flag" style="left:${pos(today)+50/DAYS}%">今天</b></div></div>
    <ul class="fp-ld-list">${keys.map(row).join('')}</ul></div></div><footer class="fp-ld-foot">${legend}<span class="fp-ld-hint">每格一周，从周一开始。逾期的步骤一直画到今天。</span></footer></section>`;
}
/* 卡点：原来写在备注栏里的「异常：等客户返资」「消防未确定」。这里每条有提出人、挂了几天，解决了要点一下。 */
function planBlockers(){
  const list = (state.plan_blockers || []).filter(n=>{
    const c = planOf(n.card_id);
    if(!c || !planProjectOpen(c)) return false;
    return !planState.q || matches(planState.q,n.body,c.title,project(c.project_id)?.name || '',memberName(n.author_id),memberName(c.owner_id));
  });
  if(!list.length) return quiet('check',planState.q ? '没有符合条件的卡点' : '现在没有卡点','有事情卡住一个步骤时，在卡片里写一条备注并标为卡点，它会出现在这里。');
  return `<ul class="fp-blk">${list.map(n=>{
    const c = planOf(n.card_id), p = project(c.project_id), days = Math.max(0,dayGap(dayOf(n.created_at),dayOf(todayDate())));
    return `<li><div class="fp-blk-row" role="button" tabindex="0" data-action="view-plan-card" data-id="${c.id}"><span class="fp-blk-ico">${icon('alert')}</span><span class="fp-blk-main"><span class="fp-blk-text">${esc(n.body)}</span><span class="fp-blk-sub"><span>${esc(planTitle(c))}</span><span>${esc(p?.name || '')}</span><span>${esc(memberName(n.author_id))} 提出</span></span></span><span class="fp-blk-who">${planWho(c.owner_id,true)}</span><span class="wait${days >= 3 ? ' stall' : ''}">${days ? `已 ${days} 天` : '今天'}</span>${c.can_update || n.author_id===state.user.id ? `<button type="button" class="button compact" data-action="view-plan-resolve" data-id="${n.id}" data-card="${c.id}">标为已解决</button>` : ''}</div></li>`;
  }).join('')}</ul>`;
}
function planBody(){
  const view = planView();
  return view==='people' ? planPeople() : view==='blockers' ? planBlockers() : planGrid();
}
function planPage(){
  const flowBtn = `<button type="button" class="button" data-action="view-plan-flow" data-id="0" title="${state.plan_standard?.can_edit ? '查看和修改部门的标准流程' : '查看部门的标准流程'}">${icon('layers')}<span>标准流程</span></button>`;
  const exportBtn = planScope().length ? `<button type="button" class="button" data-action="view-plan-export" title="导出成表格文件，可以用 Excel 打开">${icon('download')}<span>导出表格</span></button>` : '';
  return `${pageHead('项目','',flowBtn+exportBtn)}${typeof localTabs==='function' ? localTabs() : ''}<section class="fp fp-page" aria-label="计划">${planToolbar()}<div id="fp-body" class="fp-body is-${planView()}">${planBody()}</div></section>`;
}
function planPaint(){
  const body = document.getElementById('fp-body');
  if(!body) return render();
  body.className = `fp-body is-${planView()}`;
  body.innerHTML = planBody();
  const chips = document.querySelector('.fp-chips');
  if(chips) chips.outerHTML = planChips();
}
/* ---------- 导出成真正的 Excel 文件（.xlsx） ----------
   原来导出的是逗号分隔的文本：有的电脑上 Excel 按分号分列，打开以后所有内容挤在第一列，行列全乱。
   现在直接写出 Excel 自己的文件格式：有列宽、表头冻结、可以筛选，日期是真正的日期，能在 Excel 里按月筛。 */
const XL = {
  table:null,
  crc(bytes){
    if(!XL.table){XL.table = new Uint32Array(256);for(let n = 0; n < 256; n++){let c = n;for(let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1;XL.table[n] = c >>> 0;}}
    let crc = 0xFFFFFFFF;
    for(let i = 0; i < bytes.length; i++) crc = XL.table[(crc ^ bytes[i]) & 0xFF] ^ (crc >>> 8);
    return (crc ^ 0xFFFFFFFF) >>> 0;
  },
  esc(value){return String(value).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g,'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');},
  col(n){let s = '';for(n += 1; n > 0; n = Math.floor((n-1)/26)) s = String.fromCharCode(65+(n-1)%26)+s;return s;},
  serial(day){const [y,m,d] = day.split('-').map(Number);return Math.round(Date.UTC(y,m-1,d)/864e5)+25569;},
  // 一张表：cols 是列宽（字符数），rows 第一行是表头。单元格是字符串、数字，或者 YYYY-MM-DD（写成日期）。
  sheet({cols,rows},first){
    const cell = (value,r,c) => {
      const ref = `${XL.col(c)}${r+1}`;
      if(r===0) return `<c r="${ref}" t="inlineStr" s="1"><is><t xml:space="preserve">${XL.esc(value ?? '')}</t></is></c>`;
      if(value==null || value==='') return '';
      if(typeof value==='number' && Number.isFinite(value)) return `<c r="${ref}"><v>${value}</v></c>`;
      if(/^\d{4}-\d{2}-\d{2}$/.test(value)) return `<c r="${ref}" s="2"><v>${XL.serial(value)}</v></c>`;
      return `<c r="${ref}" t="inlineStr" s="3"><is><t xml:space="preserve">${XL.esc(value)}</t></is></c>`;
    };
    const width = rows[0].length, last = `${XL.col(width-1)}${Math.max(rows.length,1)}`;
    return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetViews><sheetView workbookViewId="0"${first ? ' tabSelected="1"' : ''}><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><sheetFormatPr defaultRowHeight="18"/><cols>${rows[0].map((_,i)=>`<col min="${i+1}" max="${i+1}" width="${cols[i] || 14}" customWidth="1"/>`).join('')}</cols><sheetData>${rows.map((row,r)=>`<row r="${r+1}"${r===0 ? ' ht="30" customHeight="1"' : ''}>${row.map((value,c)=>cell(value,r,c)).join('')}</row>`).join('')}</sheetData><autoFilter ref="A1:${last}"/></worksheet>`;
  },
  styles:`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><numFmts count="1"><numFmt numFmtId="164" formatCode="yyyy-mm-dd"/></numFmts><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFE9F2FE"/><bgColor indexed="64"/></patternFill></fill></fills><borders count="2"><border><left/><right/><top/><bottom/><diagonal/></border><border><left/><right/><top/><bottom style="thin"><color rgb="FF8C8F97"/></bottom><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="4"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment vertical="center" wrapText="1"/></xf><xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1" applyAlignment="1"><alignment horizontal="left"/></xf><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0" applyAlignment="1"><alignment vertical="top"/></xf></cellXfs></styleSheet>`,
  name(text,used){
    let name = String(text).replace(/[\[\]:*?\/\\]/g,' ').trim().slice(0,28) || 'Sheet';
    for(let base = name, n = 2; used.has(name.toLowerCase()); n++) name = `${base} ${n}`;
    used.add(name.toLowerCase());
    return name;
  },
  book(sheets){
    const used = new Set(), names = sheets.map(s=>XL.name(s.name,used));
    const files = [
      ['[Content_Types].xml',`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${sheets.map((_,i)=>`<Override PartName="/xl/worksheets/sheet${i+1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')}</Types>`],
      ['_rels/.rels',`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`],
      ['xl/workbook.xml',`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${names.map((name,i)=>`<sheet name="${XL.esc(name)}" sheetId="${i+1}" r:id="rId${i+1}"/>`).join('')}</sheets></workbook>`],
      ['xl/_rels/workbook.xml.rels',`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${sheets.map((_,i)=>`<Relationship Id="rId${i+1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i+1}.xml"/>`).join('')}<Relationship Id="rId${sheets.length+1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`],
      ['xl/styles.xml',XL.styles],
      ...sheets.map((s,i)=>[`xl/worksheets/sheet${i+1}.xml`,XL.sheet(s,i===0)]),
    ];
    return XL.zip(files);
  },
  // 不压缩的 zip：Excel、WPS、Numbers 都认。
  zip(files){
    const enc = new TextEncoder(), parts = [], central = [];
    let offset = 0;
    const u16 = n => [n & 255,(n >>> 8) & 255], u32 = n => [n & 255,(n >>> 8) & 255,(n >>> 16) & 255,(n >>> 24) & 255];
    const now = new Date(), time = (now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1), date = ((now.getFullYear()-1980) << 9) | ((now.getMonth()+1) << 5) | now.getDate();
    for(const [path,text] of files){
      const name = enc.encode(path), data = enc.encode(text), crc = XL.crc(data);
      const head = [...u16(20),...u16(0x0800),...u16(0),...u16(time),...u16(date),...u32(crc),...u32(data.length),...u32(data.length),...u16(name.length),...u16(0)];
      parts.push(new Uint8Array([0x50,0x4B,0x03,0x04,...head]),name,data);
      central.push(new Uint8Array([0x50,0x4B,0x01,0x02,...u16(20),...head,...u16(0),...u16(0),...u16(0),...u32(0),...u32(offset)]),name);
      offset += 30+name.length+data.length;
    }
    const size = central.reduce((sum,part)=>sum+part.length,0);
    parts.push(...central,new Uint8Array([0x50,0x4B,0x05,0x06,...u16(0),...u16(0),...u16(files.length),...u16(files.length),...u32(size),...u32(offset),...u16(0)]));
    return new Blob(parts,{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'});
  },
  save(filename,sheets){
    const link = document.createElement('a');
    link.href = URL.createObjectURL(XL.book(sheets));
    link.download = filename;
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(()=>URL.revokeObjectURL(link.href),4000);
  },
};
/* 导出的内容照着部门原来的表格排：
   一、每种流程一张「进度表」，一个项目一行，每个步骤一列，写计划完成日期（和原来的计划表一个样子）；
   二、「步骤明细」一个步骤一行，负责人、计划和实际日期、状态、工时、卡点都在；
   三、「人员」每人手上几件、逾期几件。 */
function planExportSheets(){
  const projects = state.projects.filter(p=>p.status!=='closed' && planReady(p.id));
  const sheets = [], groups = new Map();
  for(const p of projects){
    const tops = planTop(p.id), key = tops.map(c=>c.title).join('|');
    if(!groups.has(key)) groups.set(key,{tops,list:[]});
    groups.get(key).list.push(p);
  }
  let n = 0;
  for(const {tops,list} of groups.values()){
    n += 1;
    const head = [planT('项目编号'),planT('项目'),planT('进度'),planT('逾期步骤'),planT('未解决卡点'),...tops.map(c=>planT(c.title))];
    const rows = list.map(p=>{
      const mine = planTop(p.id), all = planCards(p.id);
      return [p.code,p.name,`${planPercent(p.id)}%`,planLateCount(p.id) || '',all.reduce((sum,c)=>sum+(c.blockers || 0),0) || '',...mine.map(c=>c.status==='skipped' ? planT('本项目不需要') : c.status==='done' ? (c.actual_end || planSpan(c).due || planT('已完成')) : planSpan(c).due || '')];
    });
    const flow = typeof planFlowName==='function' ? planFlowName(list[0].id) : '';
    sheets.push({name:`${planT('进度表')}${flow ? ` ${planT(flow)}` : groups.size > 1 ? ` ${n}` : ''}`,cols:[18,36,9,10,12,...tops.map(()=>16)],rows:[head,...rows]});
  }
  const detail = [['项目编号','项目','阶段','步骤','图纸卡片','单元','专业','比重','负责人','计划开始','计划完成','实际开始','实际完成','状态','偏差天数','改期次数','图纸已盖章','图纸总数','未解决卡点'].map(planT)];
  for(const p of projects) for(const c of planTop(p.id)) for(const row of [c,...(c.mode==='group' ? planKids(c.id) : [])]){
    const span = planSpan(row), late = row.actual_end && span.due ? dayGap(dayOf(span.due),dayOf(row.actual_end)) : planLate(row) && span.due ? dayGap(dayOf(span.due),dayOf(todayDate())) : '';
    detail.push([p.code,p.name,planT(planPhaseTitle(row)),planT(c.title),row.parent_id==null ? '' : planT(row.title),row.unit,planT(row.discipline),row.parent_id==null ? `${row.weight}%` : '',row.owner_id==null ? '' : memberName(row.owner_id),span.start,span.due,row.actual_start,row.actual_end,planT(planLate(row) ? '逾期' : PLAN_LABEL[row.status]),late===0 ? '' : late,row.changes || '',row.sheets ? row.sheets_done : '',row.sheets || '',row.blockers || '']);
  }
  sheets.push({name:planT('步骤明细'),cols:[18,34,18,26,22,12,14,8,14,13,13,13,13,14,10,10,12,10,12],rows:detail});
  const people = [['负责人','专业组','未完成','逾期','7 天内到期','没排日期'].map(planT)], by = new Map();
  for(const p of projects) for(const c of planCards(p.id)) if(planLeaf(c) && planOpen(c)){
    const key = c.owner_id==null ? 0 : c.owner_id;
    if(!by.has(key)) by.set(key,{open:0,late:0,soon:0,none:0});
    const box = by.get(key);
    box.open += 1;
    if(planLate(c)) box.late += 1;else if(planSoon(c)) box.soon += 1;
    if(!planDue(c)) box.none += 1;
  }
  for(const [id,box] of [...by.entries()].sort((a,b)=>b[1].open-a[1].open)){const m = id ? member(id) : null;people.push([m ? m.name : planT('未指定负责人'),m?.team ? planT(m.team) : '',box.open,box.late || '',box.soon || '',box.none || '']);}
  sheets.push({name:planT('人员'),cols:[18,16,10,10,12,12],rows:people});
  if(typeof wkHoursSheets==='function') sheets.push(...wkHoursSheets());
  return sheets;
}
function planExport(){
  const sheets = planExportSheets();
  if(sheets[0].rows.length < 2 && sheets.length < 4 && !state.projects.some(p=>planReady(p.id))){showToast('还没有可以导出的计划',true);return;}
  XL.save(`design-plan-${todayDate()}.xlsx`,sheets);
  showToast('已导出 Excel 文件');
}

/* ---------- 首页「待我处理」里的计划事项 ---------- */
function planHome(row,type,soon){
  // 第五十六版：步骤已经派了任务给我、任务还没做完的，首页只列任务那一行，不把同一件事列两遍。
  const tasked = new Set(state.tasks.filter(t=>t.plan_card_id!=null && t.assignee_id===state.user.id && t.status!=='done').map(t=>t.plan_card_id));
  const mine = planScope().filter(c=>planMine(c) && planOpen(c) && planLeaf(c) && c.status!=='check' && c.status!=='review' && !tasked.has(c.id));
  const sub = c => `<span>设计计划</span><span>${esc(projectName(c.project_id))}</span>`;
  const when = c => {const due = planDue(c);return due ? dueLabel({due_at:due,status:'progress'}) : '';};
  const make = c => row('view-plan-card',c.id,type('plan','gantt'),planTitle(c),sub(c),when(c),planNext(c) || planTag(c));
  const decide = planScope().filter(c=>c.can_decide).map(c=>row('view-plan-card',c.id,type('plan','gantt'),planTitle(c),`<span>${c.status==='check' ? '等你校对' : '等你审核'}</span><span>${esc(projectName(c.project_id))}</span>`,'',`<button type="button" class="mini-act is-go" data-action="view-plan-card" data-id="${c.id}">${c.status==='check' ? '校对' : '审核'}</button>`));
  const late = mine.filter(planLate), week = mine.filter(c=>!planLate(c) && planDue(c) && planDue(c) <= soon), later = mine.filter(c=>!planLate(c) && !(planDue(c) && planDue(c) <= soon));
  return {approve:decide,late:late.map(make),week:week.map(make),later:later.map(make),count:decide.length+mine.length};
}

/* ---------- 卡片弹窗 ---------- */
function planDetail(id){return planUi.detail.get(String(id));}
async function planLoad(id,quietly=false){
  try{
    const data = await api(`plan/${encodeURIComponent(id)}`);
    planUi.detail.set(String(id),data);
    if(dialog.open && dialog.dataset.view===`plan:${id}`) planCardPaint(id);
  }catch(error){
    if(!quietly) showToast(error.message,true);
  }
}
async function planReload(){
  state = await api('state');
  todoBaseline = todoMap(state);
}
// 做完一步以后：重新取数据，页面和开着的卡片都重画。
async function planDone(message,cardId){
  await planReload();
  if(cardId && planOf(cardId)) await planLoad(cardId,true);
  refreshViews();
  if(cardId && dialog.open && dialog.dataset.view===`plan:${cardId}`) planCardPaint(cardId);
  if(message) showToast(message);
}
function planStepper(c){
  const approval = c.mode==='approval';
  const steps = approval ? [['上传清单并自审',c.owner_id],['组长校对',c.checker_id],['审核',c.reviewer_id],['完成',null]] : [['待开始',null],['进行中',null],['已完成',null]];
  const at = c.status==='skipped' ? -1 : approval ? {todo:0,active:0,check:1,review:2,done:4}[c.status] : {todo:0,active:1,done:3}[c.status];
  return `<ol class="fp-stepper${c.status==='skipped' ? ' is-skip' : ''}">${steps.map(([label,person],i)=>`<li class="${i < at ? 'is-done' : i===at ? 'is-now' : ''}"><i aria-hidden="true">${i < at ? icon('check') : i+1}</i><span><b>${label}</b>${approval && person!=null && member(person) ? `<small>${esc(member(person).name)}</small>` : ''}</span></li>`).join('')}</ol>`;
}
function planCardActions(c){
  if(!planProjectOpen(c)) return `<p class="fp-hint">${icon('folder')}<span>项目已归档，计划只能查看。</span></p>`;
  const buttons = [];
  if(c.can_decide){
    buttons.push(`<button type="button" class="button primary" data-action="view-plan-pass" data-id="${c.id}">${icon('check')}<span>${c.status==='check' ? '校对通过' : '审核通过'}</span></button>`);
    buttons.push(`<button type="button" class="button" data-action="view-plan-return" data-id="${c.id}">退回修改</button>`);
  }
  // 还没人负责：先把人和日期定下来，这是这张卡片上最要紧的一步。
  const unowned = c.status==='todo' && c.owner_id==null && c.can_manage && !planGrouped(c) && c.mode!=='group';
  if(unowned) buttons.push(`<button type="button" class="button primary" data-action="view-plan-edit" data-id="${c.id}">${icon('edit')}<span>指定负责人和日期</span></button>`);
  if(c.can_update && !planGrouped(c)){
    if(c.mode==='approval'){
      if(['todo','active'].includes(c.status)) buttons.push(`<button type="button" class="button${unowned ? '' : ' primary'}" data-action="view-plan-submit" data-id="${c.id}">${icon('upload')}<span>提交校对</span></button>`);
    }else if(c.mode!=='group'){
      if(c.status==='todo') buttons.push(`<button type="button" class="button${unowned ? '' : ' primary'}" data-action="view-plan-start" data-id="${c.id}">${icon('clock')}<span>开始</span></button>`);
      if((c.status==='active' || c.status==='todo') && !planSheetsLeft(c)) buttons.push(`<button type="button" class="button${c.status==='active' ? ' primary' : ''}" data-action="view-plan-done" data-id="${c.id}">${icon('check')}<span>完成</span></button>`);
    }
    if(['todo','active'].includes(c.status) && c.optional) buttons.push(`<button type="button" class="button" data-action="view-plan-skip" data-id="${c.id}">本项目不需要</button>`);
  }
  if(c.mode==='group' && c.can_manage && c.status!=='skipped') buttons.push(`<button type="button" class="button${planKids(c.id).length ? '' : ' primary'}" data-action="view-plan-add" data-id="${c.id}">${icon('plus')}<span>添加图纸卡片</span></button>`);
  const left = ['todo','active'].includes(c.status) ? planSheetsLeft(c) : 0;
  const waiting = left ? `<span class="fp-wait">${icon('stamp')}<span>还有 ${left} 张图纸没盖章，全部盖章后自动完成</span></span>` : planWaiting(c), menu = planMenu(c);
  return buttons.length || waiting || menu ? `<div class="detail-actions fp-acts">${buttons.join('')}${waiting}${menu}</div>` : '';
}
function planFilesHtml(c,d){
  if(!d) return '<p class="th-none">正在加载…</p>';
  const busy = planUi.busy.get(String(c.id)) || [];
  const rows = d.files.map(f=>{
    const href = `/api/plan/${encodeURIComponent(c.id)}/files/${encodeURIComponent(f.id)}`;
    if(planUi.ask===`file:${f.id}`) return `<li class="th-file is-confirm"><span class="sub-ask">${icon('alert')}<span>删除这个文件？删除后不能恢复。</span></span><button type="button" class="button compact danger" data-action="view-plan-filedel" data-id="${f.id}" data-card="${c.id}">删除</button><button type="button" class="button compact" data-action="view-plan-ask" data-id="" data-card="${c.id}">取消</button></li>`;
    return `<li class="th-file"><span class="type file">${icon(fileSymbol(f.filename))}</span><a class="th-name" href="${href}" download="${esc(f.filename)}" title="下载">${esc(f.filename)}</a><span class="th-meta"><span>${size(f.size)}</span><span>${esc(memberName(f.uploader_id))}</span>${ago(f.created_at)}</span><span class="th-acts"><a class="cell-edit" href="${href}" download="${esc(f.filename)}" aria-label="下载" title="下载">${icon('download')}</a>${f.can_delete ? `<button type="button" class="cell-edit" data-action="view-plan-ask" data-id="file:${f.id}" data-card="${c.id}" aria-label="删除文件" title="删除文件">${icon('trash')}</button>` : ''}</span></li>`;
  }).join('');
  const sending = busy.map(b=>`<li class="th-file is-busy"><span class="type file">${icon(fileSymbol(b.name))}</span><span class="th-name">${esc(b.name)}</span><span class="th-meta">${b.error ? `<span class="late">${esc(b.error)}</span>` : `<span>上传中 ${b.done}%</span>`}</span><span class="th-acts"></span></li>`).join('');
  if(!rows && !sending) return `<p class="th-none">${d.can_upload ? (c.mode==='approval' ? '先把要审批的清单传上来，才能提交校对。可以把文件拖到这里。' : '还没有文件。可以把文件拖到这里。') : '没有文件。'}</p>`;
  return `<ul class="th-files">${rows}${sending}</ul>`;
}
function planFilesSection(c,d){
  const add = d?.can_upload ? `<label class="button compact th-add">${icon('upload')}<span>上传文件</span><input type="file" multiple data-plan-upload="${c.id}"></label>` : '';
  return `<section class="detail-section th-sec th-files-sec fp-files" data-plan-files="${c.id}"><h3><span>${c.mode==='approval' ? '审批清单' : '附件'}</span>${d?.files.length ? `<b class="th-n">${d.files.length}</b>` : ''}${add}</h3><div class="th-files-body">${planFilesHtml(c,d)}</div></section>`;
}
function planNotesSection(c,d){
  if(!d) return '';
  const draft = planUi.noteDraft.get(String(c.id)) || {text:'',blocker:false};
  const list = d.notes.length ? `<ol class="fp-notes">${d.notes.map(n=>{
    const m = member(n.author_id), open = n.blocker && !n.closed_at;
    if(planUi.ask===`resolve:${n.id}`) return `<li class="fp-n is-blocker"><form class="fp-resolve" data-plan-resolve="${n.id}" data-card="${c.id}" novalidate><p class="th-text">${esc(n.body).replace(/\n/g,'<br>')}</p><label for="fp-resolve-${n.id}">怎么解决的（可不填）</label><input id="fp-resolve-${n.id}" name="note" maxlength="300" autocomplete="off"><span class="fp-resolve-acts"><button type="submit" class="button compact primary">标为已解决</button><button type="button" class="button compact" data-action="view-plan-ask" data-id="" data-card="${c.id}">取消</button></span></form></li>`;
    return `<li class="fp-n${open ? ' is-blocker' : ''}"><span class="th-face">${m ? avatar(m) : '<span class="avatar" aria-hidden="true">?</span>'}</span><div class="fp-n-main"><p class="th-head"><strong>${esc(memberName(n.author_id))}</strong>${ago(n.created_at)}${n.blocker ? `<span class="tag st ${open ? 'red' : 'green'}" data-k="${open ? 'late' : 'done'}">${open ? '未解决' : '已解决'}</span>` : ''}${n.can_delete ? `<button type="button" class="cell-edit" data-action="view-plan-notedel" data-id="${n.id}" data-card="${c.id}" aria-label="删除备注" title="删除备注">${icon('trash')}</button>` : ''}</p><p class="th-text">${esc(n.body).replace(/\n/g,'<br>')}</p>${n.closed_at ? `<p class="fp-n-closed"><span>${esc(memberName(n.closed_by))} 标为已解决</span>${n.close_note ? `<span>${esc(n.close_note)}</span>` : ''}</p>` : ''}${n.can_close ? `<button type="button" class="button compact fp-n-close" data-action="view-plan-ask" data-id="resolve:${n.id}" data-card="${c.id}">标为已解决</button>` : ''}</div></li>`;
  }).join('')}</ol>` : '<p class="th-none">还没有备注。进展、要等的东西、卡住的事，写在这里，项目里的人都看得到。</p>';
  const form = d.can_write ? `<form class="fp-note-form" data-plan-note="${c.id}" novalidate><textarea name="body" rows="2" maxlength="500" placeholder="写一条进展或备注" aria-label="备注">${esc(draft.text)}</textarea><div class="fp-note-bar"><label class="fp-block-tog"><input type="checkbox" name="blocker"${draft.blocker ? ' checked' : ''}><span>这件事卡住了这个步骤</span></label><button type="submit" class="button primary compact">添加</button></div><p class="sub-error" role="alert" hidden></p></form>` : '';
  return `<section class="detail-section fp-notes-sec"><h3><span>进展和卡点</span>${d.notes.length ? `<b class="th-n">${d.notes.length}</b>` : ''}</h3>${list}${form}</section>`;
}
function planBriefSection(c,d){
  if(!d) return '<section class="detail-section fp-brief"><h3><span>共用草稿</span></h3><p class="th-none">正在加载…</p></section>';
  const key = String(c.id), saved = d.card.body || '';
  const draft = planUi.draft.has(key) ? planUi.draft.get(key) : saved;
  const by = d.card.body_at ? `<span class="fp-brief-by"><span>${esc(memberName(d.card.body_by))} 最后修改</span>${ago(d.card.body_at)}</span>` : '<span class="fp-brief-by">还没有人写</span>';
  if(!d.can_write) return `<section class="detail-section fp-brief"><h3><span>共用草稿</span>${by}</h3>${saved ? `<p class="description">${esc(saved)}</p>` : '<p class="th-none">没有内容。</p>'}</section>`;
  return `<section class="detail-section fp-brief"><h3><span>共用草稿</span>${by}</h3><form data-plan-body="${c.id}" novalidate><textarea name="body" maxlength="20000" rows="9" placeholder="范围、标准、交付物、特殊要求、待澄清的问题……项目里的人都可以补充。" aria-label="共用草稿">${esc(draft)}</textarea><div class="fp-brief-bar"><span class="fp-brief-tip">项目里的人都能改，随时保存，不需要提交审批。</span><button type="submit" class="button primary compact"${draft===saved ? ' disabled' : ''}>保存</button></div><p class="sub-error" role="alert" hidden></p></form></section>`;
}
/* ---------- 步骤名下的图纸（第五十五版） ----------
   图纸步骤的状态不再手填：图纸传到步骤名下，步骤开始；全部盖章，步骤完成，实际日期跟着记下。
   能挂图纸的是图纸卡片，或者还没有分出图纸卡片的图纸步骤本身。 */
function planSheetCard(c){return c.parent_id != null || (c.mode==='group' && !planKids(c.id).length);}
function planLinkable(pid,keep=''){
  return planCards(pid).filter(c=>planSheetCard(c) && (`s:${c.id}`===keep || (['todo','active'].includes(c.status) && c.can_update)));
}
function planDocs(c){
  return [...packages().filter(s=>s.plan_card_id===c.id).map(s=>({...s,pack:true,title:s.name})),...state.drawings.filter(d=>!d.set_id && d.plan_card_id===c.id)];
}
function planDocsSection(c){
  if(typeof docBlock!=='function') return '';
  const docs = planDocs(c).sort(byWait), p = project(c.project_id);
  const can = canDraw() && p?.status!=='closed' && ['todo','active'].includes(c.status) && c.can_update;
  if(!docs.length && !can) return '';
  const loose = can ? flowUnits().filter(e=>e.project_id===c.project_id && docLoose(e)).sort((a,b)=>String(a.title).localeCompare(String(b.title),'zh-CN')) : [];
  const attach = loose.length ? `<details class="menu tl-menu"><summary class="button compact" title="把项目里已有的图纸归到这个步骤">${icon('link')}<span>关联已有图纸</span></summary><div class="menu-list" role="menu">${loose.slice(0,40).map(e=>`<button type="button" class="menu-item" role="menuitem" data-action="view-doc-link" data-kind="${e.pack ? 'sets' : 'drawings'}" data-id="${e.id}" data-task="s:${c.id}"><i class="ty ${e.pack ? 'pack' : 'sheet'}" aria-hidden="true"></i><span>${esc(e.title)}</span><span class="mono tl-code">${e.pack ? `${e.count} 张` : esc(e.code)}</span></button>`).join('')}</div></details>` : '';
  const add = can ? `<div class="doc-add"><button type="button" class="button compact" data-action="drawing-batch" data-project="${c.project_id}" data-task="s:${c.id}">${icon('upload')}上传图纸包</button><button type="button" class="button compact" data-action="new-drawing" data-project="${c.project_id}" data-task="s:${c.id}">${icon('file')}新建单张图纸</button>${attach}</div>` : '';
  const lead = docs.length ? '' : '<p class="dx-none">传到这个步骤名下的图纸，审签进度记在这里。全部盖章后步骤自动完成。</p>';
  return `<section class="detail-section dx-section"><h3><span>图纸审签</span>${docMeter(docs)}</h3>${lead}${docs.length ? `<ul class="dx-list">${docs.map(docBlock).join('')}</ul>` : ''}${add}</section>`;
}
function planKidsSection(c){
  const kids = planKids(c.id), types = PLAN_TYPES[c.kind] || [];
  if(!kids.length) return `<section class="detail-section fp-kids"><h3><span>图纸卡片</span></h3><p class="th-none">${c.can_manage ? '还没有图纸卡片。按图纸类型拆开，每张指定负责人和日期。' : '还没有图纸卡片。项目负责人或组长可以按图纸类型添加。'}</p>${c.can_manage && types.length ? `<p class="fp-eg">${types.slice(0,6).map(t=>`<span class="chip">${t}</span>`).join('')}</p>` : ''}</section>`;
  return `<section class="detail-section fp-kids"><h3><span>图纸卡片</span><b class="th-n">${kids.filter(planClosed).length}/${kids.length}</b></h3><ul class="fp-list fp-kidlist">${kids.map(k=>{
    const span = planSpan(k);
    return `<li class="fp-row fp-krow is-${k.status}${planLate(k) ? ' is-late' : ''}" role="button" tabindex="0" data-action="view-plan-card" data-id="${k.id}"><span class="fp-c fp-name">${planGlyph(k)}<span class="fp-text"><span class="fp-title"><strong>${esc(k.title)}</strong>${k.unit ? `<span class="fp-in">${esc(k.unit)}</span>` : ''}${planBadges(k)}</span></span></span><span class="fp-c fp-owner">${planWho(k.owner_id,true)}</span><span class="fp-c fp-plan">${planRange(span.start,span.due)}</span><span class="fp-c fp-state">${planTag(k)}</span><span class="fp-c fp-act">${planNext(k)}</span></li>`;
  }).join('')}</ul></section>`;
}
function planHistory(d){
  if(!d || !d.events.length) return '';
  return `<section class="detail-section fp-hist"><h3><span>记录</span></h3><ol class="fp-events">${d.events.map(e=>`<li><span class="fp-ev-d">${time(e.created_at)}</span><span class="fp-ev-w">${esc(memberName(e.actor_id))}</span><span class="fp-ev-t">${esc(e.detail)}</span></li>`).join('')}</ol></section>`;
}
function planCardHtml(c){
  const d = planDetail(c.id), parent = c.parent_id!=null ? planOf(c.parent_id) : null;
  const span = planSpan(c), grouped = planGrouped(c);
  const tips = c.parent_id!=null ? [] : [c.mode!=='plain' ? PLAN_MODES[c.mode].tip : '',c.optional ? '本项目不需要时，负责人可以直接标为不需要。' : ''].filter(Boolean);
  const rule = parent ? `<p class="fp-rule-line">${icon('layers')}<span>这张图纸卡片完成后，上面那个步骤的进度会跟着增加。</span></p>` : tips.length ? `<p class="fp-rule-line">${icon('book')}<span>${tips.map(t=>`<span>${t}</span>`).join(' ')}</span></p>` : '';
  const returned = c.flow_note && c.status==='active' ? `<p class="fp-returned">${icon('alert')}<span><span>审批人退回：</span><span>${esc(c.flow_note)}</span></span></p>` : '';
  const skipped = c.status==='skipped' ? `<p class="fp-hint">${icon('minus')}<span><span>已标为本项目不需要，按完成计入进度。</span>${c.skip_note ? `<span>${esc(c.skip_note)}</span>` : ''}</span></p>` : '';
  const guide = (c.guide || '').split('\n').filter(Boolean);
  const steps = guide.length ? `<section class="detail-section fp-std"><h3><span>这一步要做的事</span></h3><ol>${guide.map(s=>`<li>${esc(s)}</li>`).join('')}</ol></section>` : '';
  const main = `${planStepper(c)}${rule}${returned}${skipped}${planCardActions(c)}${c.mode==='shared' ? planBriefSection(c,d) : ''}${c.mode==='group' ? planKidsSection(c) : ''}${planSheetCard(c) ? planDocsSection(c) : ''}${planNotesSection(c,d)}${planHistory(d)}`;
  const actual = c.actual_start || c.actual_end ? `<span class="fp-range"><span>${planDay(c.actual_start)}</span><i aria-hidden="true">–</i>${c.actual_end ? `<span>${planDay(c.actual_end)}</span>` : '<span class="fp-none">进行中</span>'}</span>` : `<span class="fp-none">${c.status==='skipped' ? '不需要' : '还没开始'}</span>`;
  const rows = [['所属项目',recordLink('project',c.project_id)],['阶段',`<span>${esc(planPhaseTitle(c))}</span>`],
    ...(c.parent_id==null ? [['比重',`<span>占本阶段 ${c.weight}%</span>`]] : [['所属步骤',`<button type="button" class="text-button" data-action="view-plan-card" data-id="${parent.id}">${esc(parent.title)}</button>`],...(c.unit ? [['单元',esc(c.unit)]] : []),...(c.discipline ? [['专业',esc(c.discipline)]] : [])]),
    ['负责人',grouped ? planFaces(planKids(c.id)) : c.owner_id==null ? '<span class="fp-none">未指定</span>' : recordLink('member',c.owner_id)],
    ['计划',`<span class="fp-side-d">${planRange(span.start,span.due)}${planCountdown(c)}</span>`],['实际',actual],
    ...(c.changes ? [['改期',`<span>${c.changes} 次</span>`]] : [])];
  const side = `${sideStatus(planTag(c))}${fieldRows(rows)}${planFilesSection(c,d)}${steps}`;
  return detailLayout(main,side);
}
function planCardOpen(id){
  const c = planOf(id);
  if(!c) throw new Error('这张卡片已不可见，请刷新后重试。');
  planUi.ask = '';
  openDialog(planTitle(c),planCardHtml(c),{wide:true});
  dialog.classList.add('fp-dialog');
  if(typeof markDialog==='function') markDialog('plan',c.id);
  planLoad(c.id,true);
}
// 只重画弹窗里的内容：正在写的草稿和备注先记下来，画完放回去，光标位置也留着。
function planCardPaint(id){
  const c = planOf(id), body = dialog.querySelector('.dialog-body');
  if(!c || !body || dialog.dataset.view!==`plan:${id}`) return;
  planKeep(id);
  const top = body.scrollTop, active = document.activeElement, name = active?.name, form = active?.closest?.('form');
  const formSel = form?.dataset.planBody ? 'form[data-plan-body]' : form?.dataset.planNote ? 'form[data-plan-note]' : '';
  const at = active?.selectionStart;
  body.innerHTML = planCardHtml(c);
  body.scrollTop = top;
  if(formSel && name){
    const again = body.querySelector(`${formSel} [name="${name}"]`);
    if(again){again.focus({preventScroll:true});if(at != null && again.setSelectionRange) try{again.setSelectionRange(at,at);}catch{/* 复选框没有光标 */}}
  }
}
function planKeep(id){
  const key = String(id);
  if(!key) return;
  const brief = dialog.querySelector(`form[data-plan-body="${CSS.escape(key)}"] textarea`);
  if(brief) planUi.draft.set(key,brief.value);
  const note = dialog.querySelector(`form[data-plan-note="${CSS.escape(key)}"]`);
  if(note) planUi.noteDraft.set(key,{text:note.elements.body.value,blocker:note.elements.blocker.checked});
}

/* ---------- 表单 ---------- */
const PLAN_DISCIPLINES = ['机械设计','电气设计','暖通设计'];
function planFormOf(c){return `<p class="fp-form-of"><span>${esc(planTitle(c))}</span><span>${esc(projectName(c.project_id))}</span></p>`;}
// 负责人自己只能改日期，换人要找组长或项目负责人：菜单和对话框的名字照实写。
function planEditLabel(c){return !c.can_manage ? '调整计划日期' : c.owner_id==null && !c.due_at ? '指定负责人和日期' : '调整负责人和日期';}
function planEditOpen(id){
  const c = planOf(id), sub = c.parent_id!=null;
  const needsReason = Boolean(c.due_at) && (c.status!=='todo' || c.due_at < todayDate());
  const naming = sub && c.can_manage ? `${field('title','图纸类型',planT(c.title),{required:true,attrs:'maxlength="60"'})}<div class="fp-form-2">${field('unit','单元（可不填）',c.unit,{attrs:'maxlength="60" placeholder="WBS 号或批次"'})}${selectField('discipline','专业',option('','不分专业',c.discipline)+PLAN_DISCIPLINES.map(x=>option(x,x,c.discipline)).join(''))}</div>` : '';
  const owner = c.can_manage ? selectField('owner_id','负责人',planPeopleOptions(c.owner_id ?? '','未指定')) : `<div class="field"><label>负责人</label><p class="fp-static"><span>${esc(memberName(c.owner_id))}</span><small>更换负责人请找组长或项目负责人。</small></p></div>`;
  const reason = `<div class="field fp-reason" hidden><label for="field-reason">改期原因 <span class="muted" aria-hidden="true">*</span></label><input id="field-reason" name="reason" maxlength="200" autocomplete="off" placeholder="例如：客户返资晚到 3 天"><small>这个步骤已经开始或已过原定日期。改完成日期要写原因，会记一次改期。</small></div>`;
  // 完成日期往后改的时候，项目负责人可以让后面还没开始的步骤一起顺延同样的天数：表格里要一格一格手改的事。
  const later = c.can_lead && c.due_at ? planLaterTodo(c).length : 0;
  const shift = later ? `<label class="fp-check fp-shift" hidden><input type="checkbox" name="shift"><span>后面 ${later} 个还没开始的步骤一起顺延</span></label>` : '';
  const content = `${planFormOf(c)}${naming}${owner}<div class="fp-form-2">${field('start_at','计划开始',c.start_at || '',{type:'date'})}${field('due_at','计划完成',c.due_at || '',{type:'date'})}</div>${reason}${shift}`;
  openDialog(planEditLabel(c),content,{form:'plan-edit',id:c.id,footer:`${btn('取消','close')}<button type="submit" class="button primary">保存</button>`});
  const form = dialog.querySelector('form'), box = form.querySelector('.fp-reason');
  if(needsReason) form.elements.due_at.addEventListener('input',()=>{box.hidden = form.elements.due_at.value===c.due_at;});
  const push = form.querySelector('.fp-shift');
  if(push) form.elements.due_at.addEventListener('input',()=>{
    const to = form.elements.due_at.value, on = to > c.due_at;
    push.hidden = !on;
    if(!on){form.elements.shift.checked = false;return;}
    // 写明顺延几天：勾之前就知道后面的日期会变多少。
    const days = Math.round((new Date(`${to}T00:00:00`) - new Date(`${c.due_at}T00:00:00`)) / 86400000);
    push.querySelector('span').textContent = planT(`后面 ${later} 个还没开始的步骤一起顺延 ${days} 天`);
  });
}
// 排在这个步骤后面、排了日期、还没开始的步骤（图纸卡片也算）。
function planLaterTodo(c){
  const top = c.parent_id != null ? planOf(c.parent_id) : c, phases = planPhases(c.project_id).map(ph=>ph.key);
  const rank = x => [phases.indexOf(x.phase) < 0 ? 99 : phases.indexOf(x.phase),x.seq,x.id];
  const after = (a,b) => {const x = rank(a), y = rank(b);return x[0]-y[0] || x[1]-y[1] || x[2]-y[2];};
  // 按专业的计划里各专业并行：只顺延同一个专业后面的步骤；项目启动往后拖时所有专业一起顺延。
  const parallel = (state.plan_flows?.[c.project_id]?.templates || []).length > 0 && top.phase!=='kickoff';
  return planTop(c.project_id).filter(x=>after(x,top) > 0 && (!parallel || x.phase===top.phase)).flatMap(x=>[x,...planKids(x.id)]).filter(x=>x.status==='todo' && (x.start_at || x.due_at));
}
function planActualOpen(id){
  const c = planOf(id), today = todayDate();
  openDialog('补记实际日期',`${planFormOf(c)}<p class="fp-form-tip">事情已经做了、只是当时没来得及点，在这里把日期补上。日期不能晚于今天。</p><div class="fp-form-2">${field('actual_start','实际开始',c.actual_start || '',{type:'date',attrs:`max="${today}"`})}${field('actual_end','实际完成（没做完就留空）','',{type:'date',attrs:`max="${today}"`})}</div>`,{form:'plan-actual',id:c.id,footer:`${btn('取消','close')}<button type="submit" class="button primary">保存</button>`});
}
function planSkipOpen(id){
  const c = planOf(id);
  openDialog('本项目不需要',`${planFormOf(c)}<p class="fp-form-tip">标为不需要以后，这个步骤按完成计入进度，之后可以重新打开。</p>${area('note','为什么不需要','',{required:true,max:300})}`,{form:'plan-skip',id:c.id,footer:`${btn('取消','close')}<button type="submit" class="button primary">标为不需要</button>`});
}
function planReturnOpen(id){
  const c = planOf(id);
  openDialog('退回给负责人',`${planFormOf(c)}${area('note','退回原因','',{required:true,max:300})}<p class="fp-form-tip">负责人改好以后要重新提交，再从组长校对开始走一遍。</p>`,{form:'plan-return',id:c.id,footer:`${btn('取消','close')}<button type="submit" class="button primary">退回</button>`});
}
function planSubmitOpen(id){
  const c = planOf(id), p = project(c.project_id), d = planDetail(id);
  if(!c.files && !(d && d.files.length)){
    // 清单还没传：直接打开卡片，文件那一块就在右边。
    if(dialog.dataset.view!==`plan:${id}`) planCardOpen(id);
    return showToast('请先上传要审批的清单，再提交校对。',true);
  }
  const owner = member(c.owner_id) || state.user, lead = member(owner.manager_id), me = state.user.id;
  const checker = lead && lead.id!==me ? lead.id : '', reviewer = p.reviewer_id && p.reviewer_id!==me && p.reviewer_id!==checker ? p.reviewer_id : '';
  openDialog('提交校对',`${planFormOf(c)}<ol class="fp-flowsteps"><li class="is-now"><b>自审</b><span>${esc(state.user.name)}</span><small>提交即表示你已经核对过清单。</small></li><li><b>组长校对</b>${selectField('checker_id','校对人',planPeopleOptions(checker,'请选择'),true)}</li><li><b>审核</b>${selectField('reviewer_id','审核人',planPeopleOptions(reviewer,'请选择'),true)}</li></ol><p class="fp-form-tip">提交以后清单会锁定，不能再换文件。三步须由三位不同的人完成。</p>`,{form:'plan-submit',id:c.id,footer:`${btn('取消','close')}<button type="submit" class="button primary">提交</button>`});
}
function planAddOpen(id){
  const c = planOf(id), types = PLAN_TYPES[c.kind] || [], have = new Set(planKids(c.id).filter(k=>!k.unit).map(k=>k.title));
  const mine = state.user.discipline || '';
  const chips = types.length ? `<div class="fp-types" role="group" aria-label="常用图纸类型">${types.map(t=>`<label class="fp-type"><input type="checkbox" name="pick" value="${esc(t)}"><span>${t}</span></label>`).join('')}</div>` : '';
  const content = `${planFormOf(c)}<div class="field"><label for="field-custom">图纸类型 <span class="muted" aria-hidden="true">*</span></label>${chips}<input id="field-custom" name="custom" maxlength="120" autocomplete="off" placeholder="${types.length ? '其他类型，多个用顿号或逗号隔开' : '多个用顿号或逗号隔开'}"><small>每一种各建一张卡片，负责人和日期先填成一样的，之后可以逐张改。</small></div>
    <div class="fp-form-2">${field('unit','单元（可不填）','',{attrs:'maxlength="60" placeholder="WBS 号或批次"',hint:'一个项目有几台、几批不同日期时，用它分开。'})}${selectField('discipline','专业',option('','不分专业',mine)+PLAN_DISCIPLINES.map(x=>option(x,x,mine)).join(''))}</div>
    ${selectField('owner_id','负责人',planPeopleOptions('','未指定'))}<div class="fp-form-2">${field('start_at','计划开始','',{type:'date'})}${field('due_at','计划完成','',{type:'date'})}</div>`;
  openDialog('添加图纸卡片',content,{form:'plan-add',id:c.id,footer:`${btn('取消','close')}<button type="submit" class="button primary">添加</button>`});
  for(const box of dialog.querySelectorAll('.fp-type input')) if(have.has(box.value)){box.disabled = true;box.closest('.fp-type').title = '已经有这张卡片了';}
}
/* 排计划：一张表把整个项目排完——每个步骤一行，负责人、计划开始、计划完成。和原来在 Excel 里填一行日期一样快。 */
function planSetupOpen(pid){
  const p = project(Number(pid));
  const line = (c,sub=false) => {
    const status = c.status!=='todo' ? `<small>${PLAN_LABEL[c.status]}</small>` : '';
    if(planGrouped(c)) return `<tr class="fp-s-group"><th scope="row"><span>${esc(c.title)}</span><small>${c.weight}%</small></th><td colspan="3"><span class="fp-s-hint">日期取下面各张图纸卡片的最早开始和最晚完成</span></td></tr>`;
    return `<tr class="${sub ? 'is-sub' : ''}" data-card="${c.id}"><th scope="row"><span>${esc(c.title)}</span>${sub ? (c.unit ? `<small>${esc(c.unit)}</small>` : '') : `<small>${c.weight}%</small>`}${status}</th><td><select name="owner_${c.id}" aria-label="负责人"${c.can_manage ? '' : ' disabled'}>${planPeopleOptions(c.owner_id ?? '','未指定')}</select></td><td><input type="date" name="start_${c.id}" value="${esc(c.start_at)}" aria-label="计划开始"></td><td><input type="date" name="due_${c.id}" value="${esc(c.due_at)}" aria-label="计划完成"></td></tr>`;
  };
  const body = planPhases(p.id).map(ph=>`<tr class="fp-s-phase"><th colspan="4" scope="colgroup"><span>${esc(ph.title)}</span><small>占项目 ${ph.share}%</small></th></tr>${planTop(p.id,ph.key).map(c=>line(c)+(c.mode==='group' ? planKids(c.id).map(k=>line(k,true)).join('') : '')).join('')}`).join('');
  const fill = `<div class="fp-s-fill"><label for="fp-fill">把空着的负责人都填成</label><select id="fp-fill" data-plan-fill>${planPeopleOptions('','选一个人')}</select></div>`;
  const content = `<p class="fp-form-tip">每个步骤一行。先排负责人和计划完成日期，开始日期可以以后补。要增删步骤或调整比重，请用「编辑流程」。</p>${fill}<div class="table-scroll fp-s-scroll"><table class="fp-s"><thead><tr><th scope="col">步骤</th><th scope="col">负责人</th><th scope="col">计划开始</th><th scope="col">计划完成</th></tr></thead><tbody>${body}</tbody></table></div>
    <div class="field fp-reason"><label for="field-reason">改期原因</label><input id="field-reason" name="reason" maxlength="200" autocomplete="off" placeholder="只在调整已经开始或已过原定日期的步骤时必填"></div>`;
  openDialog('排计划',`<p class="fp-form-of"><span>${esc(p.name)}</span><span class="mono">${esc(p.code)}</span>${p.due_at ? `<span class="fp-form-due">${planDay(p.due_at)} 交付</span>` : ''}</p>${content}`,{wide:true,form:'plan-setup',id:p.id,footer:`${btn('取消','close')}<button type="submit" class="button primary">保存计划</button>`});
  dialog.classList.add('fp-dialog');
}

/* ---------- 编辑流程 ----------
   一张可以直接改的流程图：左边是画布（一个阶段一条道，步骤是节点），右边是选中那一项的属性。
   点连线上的加号插入步骤，拖动节点调整顺序或换到另一个阶段；每条道上方实时显示比重合计，不等于 100% 存不了。
   pid 是 0 时编辑的是部门的标准流程（管理员才能改，其他人只能看）。 */
let planUidSeq = 0;
const planUid = () => `n${++planUidSeq}`;
function planFlowStep(source,card){
  return {uid:planUid(),id:card?.id || null,key:source.key || '',title:source.title,weight:source.weight,mode:source.mode,optional:Boolean(source.optional),guide:source.guide || '',used:card ? planUsed(card) : false,kids:card ? planKids(card.id).length : 0};
}
function planFlowDraft(pid){
  const std = state.plan_standard || {phases:[]};
  const phases = pid
    ? planPhases(pid).map(ph=>({uid:planUid(),key:ph.key,title:ph.title,share:ph.share,steps:planTop(pid,ph.key).map(c=>planFlowStep({...c,key:c.kind},c))}))
    : std.phases.map(ph=>({uid:planUid(),key:ph.key,title:ph.title,share:ph.share,steps:ph.steps.map(s=>planFlowStep(s,null))}));
  const flow = {pid:Number(pid),base:pid ? (state.plan_flows?.[pid]?.updated_at || '') : (std.updated_at || ''),readonly:pid ? false : !std.can_edit,phases,sel:null,note:'',undo:null,ask:false,saving:false};
  flow.origin = JSON.stringify(planFlowPayload(flow));
  return flow;
}
function planFlowPayload(flow){
  return flow.phases.map(ph=>({key:ph.key,title:ph.title.trim(),share:ph.share,steps:ph.steps.map(s=>({...(s.id ? {id:s.id} : {}),key:s.key,title:s.title.trim(),weight:s.weight,mode:s.mode,optional:s.optional,guide:s.guide.trim()}))}));
}
function planFlowDirty(flow){return !flow.readonly && JSON.stringify(planFlowPayload(flow))!==flow.origin;}
function planFlowFind(flow,uid){
  for(const ph of flow.phases){
    if(ph.uid===uid) return {phase:ph};
    const index = ph.steps.findIndex(s=>s.uid===uid);
    if(index >= 0) return {phase:ph,step:ph.steps[index],index};
  }
  return null;
}
function planFlowProblems(flow){
  const out = [], names = new Set(), phaseNames = new Set(), whole = n => Number.isInteger(n) && n >= 1 && n <= 100;
  for(const ph of flow.phases){
    const name = ph.title.trim() || '未命名阶段';
    if(!ph.title.trim()) out.push({uid:ph.uid,text:'有一个阶段还没有名称。'});
    else if(phaseNames.has(name)) out.push({uid:ph.uid,text:`有两个阶段都叫「${name}」，请改一个名称。`});
    phaseNames.add(name);
    if(!whole(ph.share)) out.push({uid:ph.uid,text:`「${name}」占项目的比重要在 1 到 100 之间。`});
    if(!ph.steps.length) out.push({uid:ph.uid,text:`「${name}」里还没有步骤。`});
    for(const s of ph.steps){
      const title = s.title.trim();
      if(!title) out.push({uid:s.uid,text:'有一个步骤还没有名称。'});
      else if(names.has(title)) out.push({uid:s.uid,text:`有两个步骤都叫「${title}」，请改一个名称。`});
      names.add(title);
      if(!whole(s.weight)) out.push({uid:s.uid,text:`「${title || '未命名步骤'}」的比重要在 1 到 100 之间。`});
    }
    const total = ph.steps.reduce((sum,s)=>sum+(Number(s.weight) || 0),0);
    if(ph.steps.length && total!==100) out.push({uid:ph.uid,text:`「${name}」各步骤的比重合计是 ${total}%，要等于 100%。`});
  }
  const shares = flow.phases.reduce((sum,ph)=>sum+(Number(ph.share) || 0),0);
  if(shares!==100) out.push({uid:'',text:`各阶段占项目的比重合计是 ${shares}%，要等于 100%。`});
  return out;
}
// 按比例把一组比重调到合计 100：四舍五入以后差的那一点补在最大的一项上。
function planFit(items,key){
  const total = items.reduce((sum,x)=>sum+(Number(x[key]) || 0),0);
  if(!items.length) return;
  for(const x of items) x[key] = total ? Math.max(1,Math.round((Number(x[key]) || 0)*100/total)) : Math.floor(100/items.length);
  let gap = 100-items.reduce((sum,x)=>sum+x[key],0);
  for(const x of [...items].sort((a,b)=>b[key]-a[key])){
    if(!gap) break;
    const next = Math.max(1,x[key]+gap);
    gap -= next-x[key];
    x[key] = next;
  }
}
function planModeBadge(s){
  return `${s.mode!=='plain' ? `<span class="fp-rule">${s.mode==='approval' ? '需审批' : PLAN_MODES[s.mode].name}</span>` : ''}${s.optional ? '<span class="fp-rule">可免做</span>' : ''}`;
}
function planFlowCanvas(flow){
  const bad = new Set(planFlowProblems(flow).map(x=>x.uid)), ro = flow.readonly;
  const shares = flow.phases.reduce((sum,ph)=>sum+(Number(ph.share) || 0),0);
  const lanes = flow.phases.map((ph,i)=>{
    const total = ph.steps.reduce((sum,s)=>sum+(Number(s.weight) || 0),0), ok = total===100;
    const sel = flow.sel===ph.uid;
    const pick = `<button type="button" class="fp-elane-pick" data-flow-sel="${ph.uid}" aria-pressed="${sel}" title="${ro ? '查看这个阶段' : '修改这个阶段'}"><span class="fp-ph-no">${i+1}</span><strong>${ph.title.trim() ? esc(ph.title) : '<span class="fp-none">未命名阶段</span>'}</strong><span class="fp-ph-share">占项目 ${Number(ph.share) || 0}%</span>${ro ? '' : icon('edit')}</button>`;
    const sum = `<span class="fp-etotal ${ok ? 'is-ok' : 'is-off'}">${ok ? icon('check') : icon('alert')}<span>步骤比重合计 ${total}%</span></span>${!ok && !ro && ph.steps.length ? `<button type="button" class="button compact" data-flow-fit="${ph.uid}">调到 100%</button>` : ''}`;
    const nodes = ph.steps.map((s,j)=>{
      const plus = ro ? (j ? '<i class="fp-ejoin" aria-hidden="true"></i>' : '') : `<button type="button" class="fp-eplus${j ? '' : ' is-lead'}" data-flow-insert="${ph.uid}:${j}" aria-label="在这里插入步骤" title="在这里插入步骤">${icon('plus')}</button>`;
      return `${plus}<div class="fp-enode${flow.sel===s.uid ? ' is-sel' : ''}${bad.has(s.uid) ? ' is-off' : ''}" data-flow-node="${s.uid}" role="button" tabindex="0" aria-pressed="${flow.sel===s.uid}"><span class="fp-enode-main"><strong>${s.title.trim() ? esc(s.title) : '<span class="fp-none">未命名步骤</span>'}</strong><span class="fp-enode-meta"><b>${Number(s.weight) || 0}%</b>${planModeBadge(s)}</span></span></div>`;
    }).join('');
    const add = ro ? '' : `<button type="button" class="fp-eadd" data-flow-insert="${ph.uid}:${ph.steps.length}" title="添加步骤" aria-label="添加步骤">${icon('plus')}<span>添加步骤</span></button>`;
    return `<section class="fp-elane${sel ? ' is-sel' : ''}${bad.has(ph.uid) ? ' is-off' : ''}" data-flow-lane="${ph.uid}" aria-label="${esc(ph.title)}"><header class="fp-elane-head">${pick}<span class="grow"></span>${sum}</header><div class="fp-enodes">${nodes}${add}</div></section>`;
  }).join('<i class="fp-elink" aria-hidden="true"></i>');
  const tail = ro ? '' : `<div class="fp-etail"><button type="button" class="fp-eadd is-phase" data-flow-act="addphase"${flow.phases.length >= 6 ? ' disabled title="最多 6 个阶段"' : ''}>${icon('plus')}<span>添加阶段</span></button><span class="grow"></span><span class="fp-etotal ${shares===100 ? 'is-ok' : 'is-off'}">${shares===100 ? icon('check') : icon('alert')}<span>各阶段占项目合计 ${shares}%</span></span>${shares!==100 ? '<button type="button" class="button compact" data-flow-act="fitshare">调到 100%</button>' : ''}</div>`;
  return `${flow.note ? `<p class="fp-enote" role="status">${icon('alert')}<span>${esc(flow.note)}</span></p>` : ''}${lanes}${tail}`;
}
function planFlowSide(flow){
  const found = flow.sel ? planFlowFind(flow,flow.sel) : null, ro = flow.readonly, dis = ro ? ' disabled' : '';
  if(!found){
    const undo = flow.undo ? `<p class="fp-eundo"><span>已移除「${esc(flow.undo.step.title || '未命名步骤')}」。</span><button type="button" class="text-button" data-flow-act="undo">撤销</button></p>` : '';
    return `<div class="fp-eside-empty">${undo}${icon('layers')}<strong>${ro ? '点一个步骤，查看它的类型和说明' : '点一个步骤或阶段来修改'}</strong>${ro ? '<p>标准流程由部门管理员维护。</p>' : '<p>点连线上的加号插入步骤。拖动步骤可以调整顺序，也可以拖到另一个阶段。</p><p>每个阶段里，各步骤的比重合计要等于 100%。</p>'}</div>`;
  }
  // 只读（看标准流程的人）：写成一段说明，不摆一排灰掉的输入框。
  if(ro){
    if(!found.step) return `<div class="fp-eread"><strong>${esc(planT(found.phase.title))}</strong><p><b>${Number(found.phase.share) || 0}%</b><span>占整个项目</span></p><p><span>${found.phase.steps.length} 个步骤</span></p></div>`;
    const s = found.step, mode = PLAN_MODES[s.mode] || PLAN_MODES.plain, lines = String(s.guide || '').split('\n').map(x=>x.trim()).filter(Boolean);
    return `<div class="fp-eread"><strong>${esc(planT(s.title))}</strong><p><b>${Number(s.weight) || 0}%</b><span>占「${esc(planT(found.phase.title))}」</span></p>
      <div><b>${mode.name}</b><small>${mode.tip}</small></div>${s.optional ? '<div><b>可免做</b><small>负责人可以把它标为不需要。</small></div>' : ''}
      ${lines.length ? `<div><b>这一步要做的事</b><ol>${lines.map(x=>`<li>${esc(x)}</li>`).join('')}</ol></div>` : ''}</div>`;
  }
  if(!found.step){
    const ph = found.phase, at = flow.phases.indexOf(ph), locked = ph.steps.some(s=>s.used);
    const remove = ro ? '' : `<div class="fp-eside-foot"><button type="button" class="button compact danger" data-flow-act="phase-delete"${locked || flow.phases.length < 2 ? ' disabled' : ''}>${icon('trash')}<span>删除阶段</span></button>${locked ? '<small>这个阶段里有已经开始的步骤，不能删除。</small>' : flow.phases.length < 2 ? '<small>流程至少要有一个阶段。</small>' : ph.steps.length ? '<small>阶段里的步骤会一起移除。</small>' : ''}</div>`;
    return `<div class="field"><label for="fp-f-title">名称</label><input id="fp-f-title" data-flow-field="title" maxlength="20" autocomplete="off" value="${esc(planFlowShown(ph.title))}"${dis}></div>
      <div class="fp-pct-in"><label for="fp-f-share">比重</label><input id="fp-f-share" data-flow-field="share" type="number" min="1" max="100" step="1" inputmode="numeric" value="${Number(ph.share) || ''}"${dis}><span>% 占整个项目</span></div>
      ${ro ? '' : `<div class="fp-emove"><button type="button" class="button compact" data-flow-act="phase-up"${at ? '' : ' disabled'}>上移</button><button type="button" class="button compact" data-flow-act="phase-down"${at < flow.phases.length-1 ? '' : ' disabled'}>下移</button></div>`}${remove}`;
  }
  const s = found.step, ph = found.phase, lockType = s.used || s.kids > 0;
  const first = flow.phases[0]===ph && found.index===0, last = flow.phases.at(-1)===ph && found.index===ph.steps.length-1;
  // 类型不能换的时候（只读，或步骤已经在用），只显示它现在的类型，不摆一排点不了的选项。
  const fixed = ro || lockType, now = PLAN_MODES[s.mode] || PLAN_MODES.plain;
  const modes = `<select id="fp-f-mode" data-flow-field="mode"${fixed ? ' disabled' : ''}>${Object.entries(PLAN_MODES).map(([key,m])=>option(key,m.name,s.mode)).join('')}</select><small>${now.tip}</small>`;
  const remove = ro ? '' : `<div class="fp-eside-foot"><button type="button" class="button compact danger" data-flow-act="delete"${s.used ? ' disabled' : ''}>${icon('trash')}<span>删除步骤</span></button>${s.used ? '<small>步骤已经在用，不能删除。本项目不需要它时，在卡片上标为不需要。</small>' : s.kids ? '<small>它下面还没开始的图纸卡片会一起删除。</small>' : ''}</div>`;
  return `<div class="field"><label for="fp-f-title">名称</label><input id="fp-f-title" data-flow-field="title" maxlength="30" autocomplete="off" value="${esc(planFlowShown(s.title))}" placeholder="例如：客户技术澄清"${dis}></div>
    <div class="fp-pct-in"><label for="fp-f-weight">比重</label><input id="fp-f-weight" data-flow-field="weight" type="number" min="1" max="100" step="1" inputmode="numeric" value="${Number(s.weight) || ''}"${dis}><span>% 占「${esc(planT(ph.title) || '这个阶段')}」</span></div>
    <div class="field fp-emodes"><label for="fp-f-mode">类型</label>${modes}${lockType && !ro ? '<small>步骤已经在用，类型不能再换。</small>' : ''}</div>
    <label class="fp-eopt"><input type="checkbox" data-flow-field="optional"${s.optional ? ' checked' : ''}${dis}><span><b>可免做</b><small>负责人可以把它标为不需要。</small></span></label>
    <div class="field"><label for="fp-f-guide">这一步要做的事（每行一条，可不填）</label><textarea id="fp-f-guide" data-flow-field="guide" rows="3" maxlength="400"${dis}>${esc(String(s.guide || '').split('\n').map(planFlowShown).join('\n'))}</textarea></div>
    ${ro ? '' : `<div class="fp-emove"><button type="button" class="button compact" data-flow-act="left"${first ? ' disabled' : ''}>前移</button><button type="button" class="button compact" data-flow-act="right"${last ? ' disabled' : ''}>后移</button></div>`}${remove}`;
}
// 英文界面下，标准流程里的名称在输入框里先显示成英文；不去改它，存的还是原来的名称。
function planFlowShown(title){return planT(title);}
function planFlowTools(flow){
  if(flow.readonly) return `<p class="fp-etip">${icon('book')}<span>这是部门的标准流程，新建的项目会按它铺好步骤。项目负责人可以在自己的项目里调整。</span></p>`;
  if(!flow.pid) return `<p class="fp-etip">${icon('book')}<span>这是部门的标准流程。保存以后，新建的项目和还没排计划的项目用新流程；已经排过计划的项目不受影响。</span></p>`;
  const others = state.projects.filter(p=>p.id!==flow.pid && planCustom(p.id) && planHas(p.id));
  const copy = others.length ? `<select class="fp-ecopy" data-flow-copy aria-label="从其他项目复制流程">${option('','从其他项目复制…','')}${others.map(p=>option(p.id,p.name,'')).join('')}</select>` : '';
  return `<div class="fp-etools"><p class="fp-etip">${icon('book')}<span>只调整这个项目的流程，部门的标准流程不受影响。</span></p>${copy}<button type="button" class="button compact" data-flow-act="standard" title="换回部门的标准流程，已经开始的步骤会保留">${icon('refresh')}<span>用标准流程</span></button></div>`;
}
function planFlowFooter(flow){
  if(flow.readonly) return btn('关闭','close');
  if(flow.ask) return `<span class="fp-eproblem is-ask">${icon('alert')}<span>有没保存的修改。</span></span><button type="button" class="button" data-flow-act="keep">继续编辑</button><button type="button" class="button danger" data-flow-act="discard">放弃修改</button>`;
  const problems = planFlowProblems(flow), dirty = planFlowDirty(flow);
  const text = problems.length ? `<span class="fp-eproblem">${icon('alert')}<span>${esc(problems[0].text)}</span>${problems.length > 1 ? `<small>还有 ${problems.length-1} 处</small>` : ''}</span>` : `<span class="fp-eproblem is-ok">${dirty ? '<span>可以保存了。</span>' : ''}</span>`;
  return `${text}${btn('取消','close')}<button type="button" class="button primary" data-action="view-plan-flowsave"${problems.length || !dirty || flow.saving ? ' disabled' : ''}>保存流程</button>`;
}
function planFlowOpen(pid){
  const flow = planUi.flow = planFlowDraft(Number(pid) || 0);
  const p = flow.pid ? project(flow.pid) : null;
  const title = flow.pid ? '编辑流程' : flow.readonly ? '标准流程' : '编辑标准流程';
  const of = p ? `<p class="fp-form-of"><span>${esc(p.name)}</span><span class="mono">${esc(p.code)}</span></p>` : '';
  openDialog(title,`${of}<div class="fp-ed${flow.readonly ? ' is-readonly' : ''}"><div class="fp-ed-main"><div id="fp-ed-tools">${planFlowTools(flow)}</div><div class="fp-ed-canvas" id="fp-ed-canvas">${planFlowCanvas(flow)}</div></div><aside class="fp-ed-side" id="fp-ed-side" aria-label="属性">${planFlowSide(flow)}</aside></div>`,{wide:true,footer:planFlowFooter(flow)});
  dialog.classList.add('fp-dialog','fp-flow-dialog');
}
// part：canvas 只重画画布和底栏（正在右边输入时用，光标不丢）；all 连右边的属性一起重画。
function planFlowPaint(part='all'){
  const flow = planUi.flow, canvas = document.getElementById('fp-ed-canvas');
  if(!flow || !canvas) return;
  canvas.innerHTML = planFlowCanvas(flow);
  const foot = dialog.querySelector('.dialog-actions');
  if(foot) foot.innerHTML = planFlowFooter(flow);
  if(part==='all'){
    document.getElementById('fp-ed-side').innerHTML = planFlowSide(flow);
    const tools = document.getElementById('fp-ed-tools');
    if(tools) tools.innerHTML = planFlowTools(flow);
  }
}
function planFlowSelect(uid,focus=false){
  const flow = planUi.flow;
  flow.sel = uid;flow.undo = null;
  planFlowPaint();
  if(focus) document.getElementById('fp-f-title')?.focus();
}
function planFlowInsert(phaseUid,index){
  const flow = planUi.flow, ph = flow.phases.find(x=>x.uid===phaseUid);
  if(!ph) return;
  if(ph.steps.length >= 12) return showToast('一个阶段最多 12 个步骤。',true);
  const step = {uid:planUid(),id:null,key:'',title:'',weight:10,mode:'plain',optional:false,guide:'',used:false,kids:0};
  ph.steps.splice(index,0,step);
  flow.note = '';
  planFlowSelect(step.uid,true);
}
function planFlowMove(uid,toPhaseUid,toIndex){
  const flow = planUi.flow, found = planFlowFind(flow,uid), target = flow.phases.find(ph=>ph.uid===toPhaseUid);
  if(!found?.step || !target) return;
  if(target!==found.phase && target.steps.length >= 12) return showToast('一个阶段最多 12 个步骤。',true);
  found.phase.steps.splice(found.index,1);
  target.steps.splice(Math.max(0,Math.min(toIndex,target.steps.length)),0,found.step);
  flow.sel = uid;
  planFlowPaint();
}
// 用另一份流程换掉现在的草稿：同一个标准步骤、或者同名的步骤沿用原来的卡片；已经开始的步骤不会丢。
function planFlowAdopt(source,label){
  const flow = planUi.flow, old = flow.phases.flatMap(ph=>ph.steps.map(s=>({...s,phaseKey:ph.key}))), taken = new Set();
  const match = s => old.find(o=>o.id && !taken.has(o) && ((s.key && o.key===s.key) || o.title===s.title));
  const phases = source.map(ph=>({uid:planUid(),key:ph.key,title:ph.title,share:ph.share,steps:ph.steps.map(s=>{
    const o = match(s);
    if(o) taken.add(o);
    return {uid:planUid(),id:o?.id || null,key:s.key || '',title:s.title,weight:s.weight,mode:o && (o.used || o.kids) ? o.mode : s.mode,optional:Boolean(s.optional),guide:s.guide || '',used:Boolean(o?.used),kids:o?.kids || 0};
  })}));
  const stranded = old.filter(o=>o.id && !taken.has(o) && o.used);
  for(const o of stranded){
    const {phaseKey,...step} = o;
    (phases.find(ph=>ph.key===phaseKey) || phases.at(-1)).steps.push({...step,uid:planUid()});
  }
  flow.phases = phases;flow.sel = null;flow.undo = null;
  flow.note = stranded.length ? `已载入${label}。「${stranded.map(o=>o.title).join('、')}」已经开始，保留在流程里，请调整比重。` : `已载入${label}，保存后生效。`;
  planFlowPaint();
}
function planFlowAct(action){
  const flow = planUi.flow, found = flow.sel ? planFlowFind(flow,flow.sel) : null;
  switch(action){
    case 'keep': flow.ask = false;planFlowPaint('canvas');return;
    case 'discard': planUi.flow = null;closeDialog();return;
    case 'addphase': {
      if(flow.phases.length >= 6) return;
      const ph = {uid:planUid(),key:'',title:'',share:10,steps:[]};
      flow.phases.push(ph);
      return planFlowSelect(ph.uid,true);
    }
    case 'fitshare': planFit(flow.phases,'share');return planFlowPaint();
    case 'undo': {
      const u = flow.undo, ph = u && flow.phases.find(x=>x.uid===u.phase);
      if(ph){ph.steps.splice(Math.min(u.index,ph.steps.length),0,u.step);flow.sel = u.step.uid;}
      flow.undo = null;
      return planFlowPaint();
    }
    case 'standard': return planFlowAdopt(state.plan_standard.phases,'标准流程');
  }
  if(!found) return;
  const at = flow.phases.indexOf(found.phase);
  switch(action){
    case 'delete':
      if(found.step.used) return;
      found.phase.steps.splice(found.index,1);
      flow.sel = null;flow.undo = {phase:found.phase.uid,index:found.index,step:found.step};
      return planFlowPaint();
    case 'left':
      if(found.index > 0) return planFlowMove(found.step.uid,found.phase.uid,found.index-1);
      if(at > 0) return planFlowMove(found.step.uid,flow.phases[at-1].uid,flow.phases[at-1].steps.length);
      return;
    case 'right':
      if(found.index < found.phase.steps.length-1) return planFlowMove(found.step.uid,found.phase.uid,found.index+1);
      if(at < flow.phases.length-1) return planFlowMove(found.step.uid,flow.phases[at+1].uid,0);
      return;
    case 'phase-up': case 'phase-down': {
      const to = at+(action==='phase-up' ? -1 : 1);
      if(to < 0 || to >= flow.phases.length) return;
      flow.phases.splice(at,1);flow.phases.splice(to,0,found.phase);
      return planFlowPaint();
    }
    case 'phase-delete':
      if(flow.phases.length < 2 || found.phase.steps.some(s=>s.used)) return;
      flow.phases.splice(at,1);flow.sel = null;
      return planFlowPaint();
  }
}
function planFlowField(target){
  const flow = planUi.flow, found = flow?.sel ? planFlowFind(flow,flow.sel) : null, name = target.dataset.flowField;
  if(!found || flow.readonly) return;
  const item = found.step || found.phase;
  if(name==='title') item.title = target.value;
  else if(name==='weight' || name==='share'){const n = Number(target.value);item[name] = target.value.trim()!=='' && Number.isFinite(n) ? Math.round(n) : 0;}
  else if(name==='mode'){item.mode = target.value;return planFlowPaint();}
  else if(name==='optional') item.optional = target.checked;
  else if(name==='guide') item.guide = target.value;
  flow.note = '';
  planFlowPaint('canvas');
}
async function planFlowSave(){
  const flow = planUi.flow;
  if(!flow || flow.readonly || flow.saving || planFlowProblems(flow).length) return;
  flow.saving = true;
  planFlowPaint('canvas');
  try{
    const body = {phases:planFlowPayload(flow),base:flow.base};
    const result = await api(flow.pid ? `projects/${encodeURIComponent(flow.pid)}/flow` : 'plan-standard',{method:'POST',body});
    planUi.flow = null;
    await planReload();
    closeDialog();
    render();
    showToast(flow.pid ? '流程已保存' : result.moved ? `标准流程已保存，${result.moved} 个还没排计划的项目已换成新流程` : '标准流程已保存');
  }catch(problem){
    flow.saving = false;
    flow.note = problem.message;
    planFlowPaint('canvas');
  }
}
// 有没保存的修改时，关闭前先问一句（点关闭、点取消、按 Esc 都一样）。
function planFlowGuard(event){
  const flow = planUi.flow;
  if(!flow || !dialog.classList.contains('fp-flow-dialog') || !planFlowDirty(flow)) return false;
  event.preventDefault();
  event.stopImmediatePropagation();
  flow.ask = true;
  planFlowPaint('canvas');
  dialog.querySelector('[data-flow-act="keep"]')?.focus();
  return true;
}
/* 拖动步骤：按住节点拖过 6 像素才算拖（否则是点选）；松手的位置前面显示一条竖线。触屏上从左边的把手拖。 */
let planDrag = null;
function planDragTarget(x,y){
  const lane = document.elementFromPoint(x,y)?.closest?.('.fp-elane');
  if(!lane) return null;
  const nodes = [...lane.querySelectorAll('.fp-enode')].filter(n=>n!==planDrag.node);
  let index = nodes.length;
  for(let i = 0; i < nodes.length; i++){
    const r = nodes[i].getBoundingClientRect();
    if(y < r.top || (y <= r.bottom && x < r.left+r.width/2)){index = i;break;}
  }
  return {lane,index,before:nodes[index] || null};
}
function planDragEnd(commit){
  const drag = planDrag;
  if(!drag) return;
  planDrag = null;
  drag.ghost?.remove();
  document.querySelector('.fp-emark')?.remove();
  drag.node.classList.remove('is-drag');
  document.body.classList.remove('fp-dragging');
  if(commit && drag.to) planFlowMove(drag.uid,drag.to.lane.dataset.flowLane,drag.to.index);
}

/* ---------- 动作 ---------- */
async function planAct(id,action,extra={},message=''){
  try{
    await api(`plan/${encodeURIComponent(id)}/action`,{method:'POST',body:{action,...extra}});
    await planDone(message,dialog.open && dialog.dataset.view===`plan:${id}` ? id : null);
    return true;
  }catch(error){
    showToast(error.message,true);
    return false;
  }
}
function planAction(button,action,id){
  if(!action.startsWith('plan-')) return false;
  const cardId = button.dataset.card || id;
  button.closest('details.menu')?.removeAttribute('open');
  switch(action.slice(5)){
    case 'card': planKeep(dialog.dataset.view?.startsWith('plan:') ? dialog.dataset.view.slice(5) : '');planCardOpen(id);return true;
    case 'open': {
      // 从进度表进项目：直接落在「计划」页签上。
      if(button.dataset.view) viewState.planView = button.dataset.view;
      const target = `#projects/project/${encodeURIComponent(id)}`;
      viewState.ptabNext = 'plan';viewState.ptab = 'plan';
      if(location.hash===target) render();else location.hash = target;
      return true;
    }
    case 'tabview': viewState.planView = id;if(typeof uiPrefSet==='function') uiPrefSet('planView',id);render();return true;
    case 'view': planState.view = id;if(typeof localDesk!=='undefined') localDesk.tab = 'dispatch';if(navPage()==='plan') render(); else location.hash = '#plan';return true;
    case 'flag': planState.flag = planState.flag===id ? '' : id;planPaint();return true;
    case 'load': planState.load = Boolean(id);planPaint();return true;
    case 'clear': Object.assign(planState,{q:'',owner:'',flag:''});render();return true;
    case 'export': planExport();return true;
    case 'setup': planSetupOpen(id);return true;
    case 'flow': planFlowOpen(id);return true;
    case 'flowsave': planFlowSave();return true;
    case 'edit': planEditOpen(id);return true;
    case 'actual': planActualOpen(id);return true;
    case 'add': planAddOpen(id);return true;
    case 'submit': planSubmitOpen(id);return true;
    case 'return': planReturnOpen(id);return true;
    case 'start': planAct(id,'start',{},'已开始');return true;
    case 'done': {
      const c = planOf(id);
      planAct(id,'done',{}).then(ok=>{
        if(!ok) return;
        if(typeof fxCheerHere==='function') try{fxCheerHere();}catch{/* 彩纸只是点缀 */}
        toastAction(`「${planT(c.title)}」已完成`,'撤销',()=>planAct(id,'reopen',{},'已撤销'));
      });
      return true;
    }
    case 'skip': {
      const c = planOf(id);
      if(!c.optional){planSkipOpen(id);return true;}
      planAct(id,'skip',{}).then(ok=>{if(ok) toastAction(`「${planT(c.title)}」已标为本项目不需要`,'撤销',()=>planAct(id,'reopen',{},'已撤销'));});
      return true;
    }
    case 'reopen': planAct(id,'reopen',{},'已重新打开');return true;
    case 'pass': {const c = planOf(id);planAct(id,c.status==='check' ? 'check' : 'approve',{},c.status==='check' ? '校对通过，已交审核人' : '审核通过，这个步骤已完成');return true;}
    case 'delete': planDeleteAsk(id);return true;
    case 'delete-yes': api(`plan/${encodeURIComponent(id)}`,{method:'DELETE',body:{}}).then(async()=>{await planReload();closeDialog();render();showToast('图纸卡片已删除');}).catch(error=>showToast(error.message,true));return true;
    case 'ask': planUi.ask = id || '';planCardPaint(cardId);if(String(id).startsWith('resolve:')) dialog.querySelector('.fp-resolve input')?.focus();return true;
    case 'filedel': api(`plan/${encodeURIComponent(cardId)}/files/${encodeURIComponent(id)}`,{method:'DELETE',body:{}}).then(()=>{planUi.ask = '';return planDone('文件已删除',cardId);}).catch(error=>{planUi.ask = '';planCardPaint(cardId);showToast(error.message,true);});return true;
    case 'notedel': api(`plan-notes/${encodeURIComponent(id)}`,{method:'DELETE',body:{}}).then(()=>planDone('备注已删除',cardId)).catch(error=>showToast(error.message,true));return true;
    case 'resolve': api(`plan-notes/${encodeURIComponent(id)}/close`,{method:'POST',body:{note:''}}).then(()=>planDone('卡点已解决',null)).catch(error=>showToast(error.message,true));return true;
    default: return false;
  }
}
function planDeleteAsk(id){
  const c = planOf(id);
  openDialog('删除图纸卡片',`${planFormOf(c)}<p class="fp-form-tip">删除以后，这张卡片的备注和文件一起删除，不能恢复。上面那个步骤的进度会重新计算。</p>`,{footer:`${btn('取消','close')}<button type="button" class="button danger" data-action="view-plan-delete-yes" data-id="${c.id}">删除</button>`});
}
async function planSubmitForm(form){
  const kind = form.dataset.form.slice(5), id = form.dataset.id, data = new FormData(form), error = form.querySelector('.form-error');
  const value = name => String(data.get(name) || '').trim();
  const submit = form.querySelector('[type=submit]');
  error.hidden = true;
  submit.disabled = true;
  try{
    let message = '';
    if(kind==='edit'){
      const body = {start_at:value('start_at'),due_at:value('due_at'),reason:value('reason')};
      if(form.elements.owner_id) body.owner_id = Number(value('owner_id')) || null;
      // 英文界面下输入框里显示的是译名：没改就按原来的名称存。
      if(form.elements.title){const was = planOf(id)?.title || '';body.title = value('title')===planT(was) ? was : value('title');body.unit = value('unit');body.discipline = value('discipline');}
      if(body.start_at && body.due_at && body.start_at > body.due_at) throw new Error('计划完成日期不能早于计划开始日期。');
      if(form.elements.shift?.checked) body.shift = true;
      const saved = await api(`plan/${encodeURIComponent(id)}`,{method:'PATCH',body});
      message = saved?.shifted ? `计划已更新，后面 ${saved.shifted} 个步骤已顺延` : '计划已更新';
    }else if(kind==='actual'){
      const start = value('actual_start'), end = value('actual_end'), c = planOf(id);
      if(!start && !end) throw new Error('请至少填一个日期。');
      if(start && end && start > end) throw new Error('实际完成日期不能早于实际开始日期。');
      if(c.status==='todo' && start) await api(`plan/${encodeURIComponent(id)}/action`,{method:'POST',body:{action:'start',on:start}});
      if(end) await api(`plan/${encodeURIComponent(id)}/action`,{method:'POST',body:{action:'done',on:end}});
      message = end ? '已记为完成' : '已记下开始日期';
    }else if(kind==='skip'){
      if(!value('note')) throw new Error('请写明为什么本项目不需要这个步骤。');
      await api(`plan/${encodeURIComponent(id)}/action`,{method:'POST',body:{action:'skip',note:value('note')}});
      message = '已标为本项目不需要';
    }else if(kind==='return'){
      if(!value('note')) throw new Error('请写明退回的原因。');
      await api(`plan/${encodeURIComponent(id)}/action`,{method:'POST',body:{action:'return',note:value('note')}});
      message = '已退回给负责人';
    }else if(kind==='submit'){
      if(!value('checker_id') || !value('reviewer_id')) throw new Error('请选择校对的组长和审核人。');
      await api(`plan/${encodeURIComponent(id)}/action`,{method:'POST',body:{action:'submit',checker_id:Number(value('checker_id')),reviewer_id:Number(value('reviewer_id'))}});
      message = '已提交校对';
    }else if(kind==='add'){
      const titles = [...new Set([...data.getAll('pick').map(String),...value('custom').split(/[、,，;；\n]/)].map(text=>text.trim()).filter(Boolean))];
      if(!titles.length) throw new Error('请至少填一种图纸类型。');
      if(value('start_at') && value('due_at') && value('start_at') > value('due_at')) throw new Error('计划完成日期不能早于计划开始日期。');
      await api('plan',{method:'POST',body:{parent_id:Number(id),titles,unit:value('unit'),discipline:value('discipline'),owner_id:Number(value('owner_id')) || null,start_at:value('start_at'),due_at:value('due_at')}});
      message = titles.length > 1 ? `已添加 ${titles.length} 张图纸卡片` : '图纸卡片已添加';
    }else if(kind==='setup'){
      const items = [];
      for(const row of form.querySelectorAll('tr[data-card]')){
        const c = planOf(row.dataset.card), item = {id:c.id};
        const owner = form.elements[`owner_${c.id}`], start = form.elements[`start_${c.id}`].value, due = form.elements[`due_${c.id}`].value;
        if(start && due && start > due) throw new Error(`「${planTitle(c)}」的计划完成日期早于计划开始日期。`);
        if(!owner.disabled && (Number(owner.value) || null)!==(c.owner_id ?? null)) item.owner_id = Number(owner.value) || null;
        if(start!==c.start_at) item.start_at = start;
        if(due!==c.due_at) item.due_at = due;
        if(Object.keys(item).length > 1) items.push(item);
      }
      if(items.length){
        await api(`projects/${encodeURIComponent(id)}/plan`,{method:'POST',body:{items,reason:value('reason')}});
        message = `计划已保存，更新了 ${items.length} 项`;
      }
    }
    await planReload();
    const back = typeof dialogDepth==='function' && dialogDepth() ? dialog : null;
    // 表单是从卡片里打开的就回到卡片，否则直接关掉。
    if(typeof dismissDialog==='function') dismissDialog();else closeDialog();
    render();
    if(back && dialog.open && dialog.dataset.view?.startsWith('plan:')) planLoad(dialog.dataset.view.slice(5),true);
    if(message) showToast(message);
  }catch(problem){
    error.textContent = problem.message;
    error.hidden = false;
    error.scrollIntoView({block:'nearest'});
  }finally{
    if(submit.isConnected) submit.disabled = false;
  }
}
async function planUpload(id,list){
  const key = String(id), limit = planDetail(id)?.file_limit || 50*1024*1024;
  const queue = [...list].map(file=>({file,name:file.name,done:0,error:file.size > limit ? `超过 ${Math.round(limit/1048576)} MB` : file.size ? '' : '空文件'}));
  if(!queue.length) return;
  planUi.busy.set(key,queue);
  planCardPaint(id);
  let sent = 0;
  for(const item of queue){
    if(item.error) continue;
    try{
      await uploadRaw(`plan/${encodeURIComponent(key)}/files`,item.file,{onProgress:(loaded,total)=>{item.done = Math.round(loaded/total*100);planCardPaint(id);}});
      item.done = 100;sent += 1;
    }catch(problem){item.error = problem.message;}
  }
  const failed = queue.filter(item=>item.error);
  if(failed.length) planUi.busy.set(key,failed);else planUi.busy.delete(key);
  await planReload();
  await planLoad(id,true);
  refreshViews();
  planCardPaint(id);
  if(failed.length) setTimeout(()=>{planUi.busy.delete(key);planCardPaint(id);},6000);
  if(sent) showToast(failed.length ? `已上传 ${sent} 个文件，${failed.length} 个没有传上去` : `已上传 ${sent} 个文件`,Boolean(failed.length));
  else if(failed.length) showToast(`${failed[0].name}：${failed[0].error}`,true);
}

/* ---------- 监听 ---------- */
document.addEventListener('submit',event=>{
  const form = event.target;
  if(form.matches?.('form[data-form^="plan-"]')){event.preventDefault();event.stopImmediatePropagation();planSubmitForm(form);return;}
  const stop = () => {event.preventDefault();event.stopImmediatePropagation();};
  if(form.dataset?.planBody){
    stop();
    const id = form.dataset.planBody, d = planDetail(id), error = form.querySelector('.sub-error'), body = form.elements.body.value;
    error.hidden = true;
    api(`plan/${encodeURIComponent(id)}/body`,{method:'POST',body:{body,base:d?.card.body_at || ''}}).then(async()=>{
      planUi.draft.delete(String(id));
      await planLoad(id,true);
      planCardPaint(id);
      showToast('草稿已保存');
    }).catch(problem=>{
      error.innerHTML = problem.status===409 ? `<span>${esc(problem.message)}</span> <button type="button" class="text-button" data-plan-latest="${esc(id)}">看最新内容</button>` : esc(problem.message);
      error.hidden = false;
    });
  }else if(form.dataset?.planNote){
    stop();
    const id = form.dataset.planNote, error = form.querySelector('.sub-error'), body = form.elements.body.value.trim();
    if(!body){error.textContent = '请先写点内容。';error.hidden = false;form.elements.body.focus();return;}
    error.hidden = true;
    const blocker = form.elements.blocker.checked;
    api(`plan/${encodeURIComponent(id)}/notes`,{method:'POST',body:{body,blocker}}).then(()=>{planUi.noteDraft.delete(String(id));form.elements.body.value = '';form.elements.blocker.checked = false;return planDone(blocker ? '已记为卡点' : '备注已添加',id);}).catch(problem=>{error.textContent = problem.message;error.hidden = false;});
  }else if(form.dataset?.planResolve){
    stop();
    const id = form.dataset.planResolve, card = form.dataset.card;
    api(`plan-notes/${encodeURIComponent(id)}/close`,{method:'POST',body:{note:form.elements.note.value.trim()}}).then(()=>{planUi.ask = '';return planDone('卡点已解决',card);}).catch(problem=>showToast(problem.message,true));
  }
},true);
document.addEventListener('click',event=>{
  const target = event.target;
  // 行本身点了会打开卡片。点行里的「更多」按钮时只开菜单，不顺带把卡片也打开。
  const more = target.closest?.('.fp-menu > summary');
  if(more && more.closest('.fp-row')){
    event.stopPropagation();
    for(const other of document.querySelectorAll('details.menu[open]')) if(other!==more.parentElement) other.open = false;
    return;
  }
  if(planUi.flow && target.closest?.('.fp-flow-dialog')){
    if(target.closest('[data-action="close"]') && planFlowGuard(event)) return;
    if(planUi.dragged){planUi.dragged = false;event.preventDefault();event.stopPropagation();return;}
    const act = target.closest('[data-flow-act]');
    if(act){if(!act.disabled) planFlowAct(act.dataset.flowAct);return;}
    const fit = target.closest('[data-flow-fit]');
    if(fit){const ph = planUi.flow.phases.find(x=>x.uid===fit.dataset.flowFit);if(ph){planFit(ph.steps,'weight');planFlowPaint();}return;}
    const insert = target.closest('[data-flow-insert]');
    if(insert){const [uid,index] = insert.dataset.flowInsert.split(':');planFlowInsert(uid,Number(index));return;}
    const pick = target.closest('[data-flow-node],[data-flow-sel]');
    if(pick){const uid = pick.dataset.flowNode || pick.dataset.flowSel;planFlowSelect(planUi.flow.sel===uid ? null : uid);return;}
    return;
  }
  const latest = target.closest?.('[data-plan-latest]');
  if(!latest) return;
  // 别人先改了：把自己写的留在剪贴板，再换成最新内容。
  const id = latest.dataset.planLatest, mine = dialog.querySelector(`form[data-plan-body="${CSS.escape(id)}"] textarea`)?.value || '';
  try{navigator.clipboard?.writeText(mine);}catch{/* 没有剪贴板权限就算了 */}
  planUi.draft.delete(String(id));
  planLoad(id).then(()=>showToast('已换成最新内容。你刚才写的已复制到剪贴板。'));
},true);
document.addEventListener('keydown',event=>{
  if(!planUi.flow || !dialog.classList.contains('fp-flow-dialog')) return;
  if(event.key==='Escape'){planFlowGuard(event);return;}
  const node = event.target.closest?.('[data-flow-node]');
  if(node && (event.key==='Enter' || event.key===' ')){event.preventDefault();planFlowSelect(node.dataset.flowNode,true);}
},true);
document.addEventListener('input',event=>{
  const target = event.target;
  if(target.matches?.('[data-plan-q]')){planState.q = target.value;planPaint();return;}
  if(target.matches?.('[data-flow-field]') && target.type!=='radio' && target.type!=='checkbox'){planFlowField(target);return;}
  const brief = target.closest?.('form[data-plan-body]');
  if(brief){const d = planDetail(brief.dataset.planBody);brief.querySelector('[type=submit]').disabled = target.value===(d?.card.body || '');}
});
document.addEventListener('change',event=>{
  const target = event.target;
  if(target.matches?.('[data-plan-owner]')){planState.owner = target.value;planPaint();return;}
  if(target.matches?.('[data-plan-done]')){planState.done = target.checked;planPaint();return;}
  if(target.matches?.('[data-flow-field]') && (target.type==='radio' || target.type==='checkbox')){planFlowField(target);return;}
  if(target.matches?.('[data-flow-copy]')){
    const pid = Number(target.value);
    if(pid) planFlowAdopt(planPhases(pid).map(ph=>({...ph,steps:planTop(pid,ph.key).map(c=>({key:c.kind,title:c.title,weight:c.weight,mode:c.mode,optional:c.optional,guide:c.guide}))})),`「${project(pid).name}」的流程`);
    return;
  }
  if(target.matches?.('[data-plan-fill]')){
    if(!target.value) return;
    for(const pick of target.closest('form').querySelectorAll('select[name^="owner_"]')) if(!pick.value && !pick.disabled){pick.value = target.value;if(typeof comboLabel==='function' && pick.parentElement.classList.contains('combo')) comboLabel(pick.parentElement);}
    return;
  }
  const upload = target.closest?.('[data-plan-upload]');
  if(upload){const files = [...upload.files];upload.value = '';planUpload(upload.dataset.planUpload,files);}
});
document.addEventListener('pointerdown',event=>{
  const flow = planUi.flow, node = event.target.closest?.('.fp-enode');
  if(!flow || flow.readonly || !node || event.button!==0) return;
  if(event.pointerType!=='mouse' && !event.target.closest('.fp-enode-grip')) return;
  planDrag = {uid:node.dataset.flowNode,node,x:event.clientX,y:event.clientY,on:false,ghost:null,to:null};
});
document.addEventListener('pointermove',event=>{
  const drag = planDrag;
  if(!drag) return;
  if(!drag.on){
    if(Math.hypot(event.clientX-drag.x,event.clientY-drag.y) < 6) return;
    const r = drag.node.getBoundingClientRect();
    drag.on = true;drag.dx = drag.x-r.left;drag.dy = drag.y-r.top;
    drag.ghost = drag.node.cloneNode(true);
    drag.ghost.classList.add('fp-eghost');
    drag.ghost.style.width = `${r.width}px`;
    dialog.append(drag.ghost);
    // 弹窗带着动画的变换时，固定定位是相对弹窗算的：先量一下它实际落在哪，再按差值移动。
    const g = drag.ghost.getBoundingClientRect();
    drag.ox = g.left;drag.oy = g.top;
    drag.node.classList.add('is-drag');
    document.body.classList.add('fp-dragging');
  }
  event.preventDefault();
  drag.ghost.style.transform = `translate(${event.clientX-drag.dx-drag.ox}px,${event.clientY-drag.dy-drag.oy}px)`;
  const to = planDragTarget(event.clientX,event.clientY);
  document.querySelector('.fp-emark')?.remove();
  drag.to = to;
  if(to){
    const mark = document.createElement('i');
    mark.className = 'fp-emark';
    const row = to.lane.querySelector('.fp-enodes');
    if(to.before) row.insertBefore(mark,to.before.previousElementSibling?.matches('.fp-eplus') ? to.before.previousElementSibling : to.before);
    else row.insertBefore(mark,row.querySelector('.fp-eadd'));
  }
});
document.addEventListener('pointerup',()=>{if(planDrag?.on) planUi.dragged = true;planDragEnd(true);setTimeout(()=>{planUi.dragged = false;},0);});
document.addEventListener('pointercancel',()=>planDragEnd(false));
const planDrop = box => box?.closest?.('[data-plan-files]');
document.addEventListener('dragover',event=>{
  const box = planDrop(event.target);
  if(!box || !event.dataTransfer?.types?.includes('Files') || !box.querySelector('[data-plan-upload]')) return;
  event.preventDefault();
  box.classList.add('is-drop');
});
document.addEventListener('dragleave',event=>{
  const box = planDrop(event.target);
  if(box && !box.contains(event.relatedTarget)) box.classList.remove('is-drop');
});
document.addEventListener('drop',event=>{
  const box = planDrop(event.target);
  if(!box || !event.dataTransfer?.files?.length || !box.querySelector('[data-plan-upload]')) return;
  event.preventDefault();
  box.classList.remove('is-drop');
  planUpload(box.dataset.planFiles,event.dataTransfer.files);
});
// 流程编辑器关掉以后，草稿不再留着。
document.addEventListener('DOMContentLoaded',()=>{
  dialog.addEventListener('close',()=>{planUi.flow = null;});
  dialog.addEventListener('cancel',event=>{planFlowGuard(event);},true);
});
// 卡片开着的时候，每 20 秒看一次有没有别人新写的备注、新传的文件（和任务弹窗里的评论一样）。
window.setInterval(()=>{
  const view = dialog.open ? dialog.dataset.view : '';
  if(view?.startsWith('plan:') && document.visibilityState==='visible' && !planUi.ask && !document.activeElement?.matches('textarea,input')) planLoad(view.slice(5),true);
},20000);
