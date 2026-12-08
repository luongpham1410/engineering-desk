/* 第五十六版：把「排计划、派任务、填进度」连成一条线
   这一版之前，计划、任务、图纸各在各的页签里，排完计划还要一条一条派任务，卡点要进到每个步骤里去写。这里做五件事：
   1. 撤销：改任务、改计划、删东西之后，左下角的提示上有「撤销」，按 Ctrl+Z（Mac 上 ⌘Z）也行。做法是在所有请求经过的地方记下改之前的样子。
   2. 新建项目：三步——项目、计划（标准流程或按专业选模板，填了交底日期就排好全部日期）、人。
   3. 项目里的「计划」：计划表（像 Excel 一样直接在格子里改）、看板、流程、甘特图（拖动改期）；每个步骤展开就是它的任务、图纸、文件和卡点。
   4. 「项目」页：进度表按模板分栏、可以按月和按人看；人员一行一个人，点开才展开；工时按部门标准自动汇总。
   5. 派任务：说明可以加粗、列清单，可以带附件；选人按专业筛；任务归到哪个步骤、参考哪些图纸，按所选的人的专业给出建议。 */
const wk = {raw:null,toast:null,toastAct:null,undo:[],fresh:null,replaying:false,
  hidden:{tasks:new Set(),personal:new Set(),cards:new Set(),notes:new Set()},timers:new Map(),
  wiz:null,open:new Set(),sel:new Map(),drag:null,edit:null,month:'',who:''};
const WK_UNDO_MS = 15*60*1000, WK_DEFER_MS = 8000;
function wkT(text){return typeof planT==='function' ? planT(text) : text;}

/* ---------- 撤销 ----------
   能撤销的：任务的状态、名称、说明、日期、负责人、计划里的步骤；新派的任务；删除任务（先藏起来，八秒后才真的删）；个人任务；
   计划步骤的负责人、日期、工时、备注、开始、完成、标为不需要、重新打开；一次排整张计划；按交底日期排期；新加的图纸卡片；卡点的提出和解决；
   从计划生成的任务；新建的项目。不能撤销的：图纸的提交、审签和盖章，上传和删除文件，成员管理——这些已经通知到别人或者不在这台服务器上留底。 */
const WK_CARD_KEYS = ['owner_id','start_at','due_at','actual_start','actual_end','status','hours','revisions','remark','skip_note','changes'];
function wkSnap(c){return Object.fromEntries(WK_CARD_KEYS.map(k=>[k,c[k] ?? (k==='owner_id' ? null : '')]));}
function wkSnapCards(ids){return ids.map(id=>planOf(id)).filter(Boolean).map(c=>({id:c.id,was:wkSnap(c)}));}
async function wkRestoreCards(snaps){
  // 图纸卡片先放回去，上面的步骤跟着算；图纸集自己不用放。
  for(const {id,was} of snaps){
    const c = planOf(id);
    if(!c || planGrouped(c) || WK_CARD_KEYS.every(k=>String(c[k] ?? '')===String(was[k] ?? ''))) continue;
    await wk.raw(`plan/${encodeURIComponent(id)}/restore`,{method:'POST',body:{base:c.updated_at,card:was}});
  }
}
function wkProjectCardIds(pid){return planCards(Number(pid)).map(c=>c.id);}
function wkUndoPlan(path,method,body={}){
  let m;
  const task = id => fromId(state.tasks || [],String(id));
  if(method==='PATCH' && (m = /^tasks\/(\d+)$/.exec(path))){
    const t = task(m[1]);
    if(!t) return null;
    const prev = {};
    if('status' in body){prev.status = t.status;if(t.status==='progress') prev.progress = t.progress || 0;}
    else for(const k of Object.keys(body)) prev[k] = k==='refs' ? wkRefs(t) : k==='plan_card_id' ? (t.plan_card_id ?? null) : (t[k] ?? '');
    return {label:'status' in body ? '任务状态' : '任务修改',after:()=>()=>wk.raw(path,{method:'PATCH',body:prev})};
  }
  // 派发：已经派出去的任务删掉；还在等跨组审批的申请撤回。
  if(method==='POST' && path==='tasks') return {label:'派发任务',after:result=>(result.ids || []).length || (result.request_ids || []).length ? async()=>{
    for(const id of [...(result.ids || [])].reverse()) await wk.raw(`tasks/${id}`,{method:'DELETE',body:{}});
    for(const id of result.request_ids || []) await wk.raw(`dispatch-requests/${id}/decision`,{method:'POST',body:{decision:'cancel',note:''}});
  } : null};
  if(method==='POST' && path==='personal-tasks') return {label:'新建个人任务',after:result=>result?.id ? ()=>wk.raw(`personal-tasks/${result.id}`,{method:'DELETE',body:{}}) : null};
  if(method==='POST' && (m = /^tasks\/(\d+)\/comments$/.exec(path))) return {label:'评论',after:result=>result?.id ? ()=>wk.raw(`tasks/${m[1]}/comments/${result.id}`,{method:'DELETE',body:{}}) : null};
  if(method==='DELETE' && (m = /^tasks\/(\d+)$/.exec(path))) return {label:'删除任务',defer:['tasks',Number(m[1])]};
  if(method==='PATCH' && (m = /^personal-tasks\/(\d+)$/.exec(path))){
    const t = fromId(state.personal_tasks || [],m[1]);
    return t ? {label:'个人任务',after:()=>()=>wk.raw(path,{method:'PATCH',body:{title:t.title,description:t.description || '',due_at:t.due_at || '',status:t.status}})} : null;
  }
  if(method==='DELETE' && (m = /^personal-tasks\/(\d+)$/.exec(path))) return {label:'删除个人任务',defer:['personal',Number(m[1])]};
  if(method==='POST' && (m = /^plan\/(\d+)\/action$/.exec(path)) && ['start','done','skip','reopen'].includes(body.action)){
    const snaps = wkSnapCards([Number(m[1])]), c0 = planOf(m[1]);
    return {label:c0 ? `「${planT(c0.title)}」的状态` : '计划步骤',after:()=>()=>wkRestoreCards(snaps)};
  }
  if(method==='PATCH' && (m = /^plan\/(\d+)$/.exec(path))){
    const c = planOf(m[1]);
    if(!c) return null;
    const snaps = wkSnapCards(body.shift ? wkProjectCardIds(c.project_id) : [c.id]);
    return {label:`「${planT(c.title)}」的计划`,after:()=>()=>wkRestoreCards(snaps)};
  }
  if(method==='POST' && (m = /^projects\/(\d+)\/plan(-layout)?$/.exec(path))){
    const snaps = wkSnapCards(wkProjectCardIds(m[1])), kick = project(Number(m[1]))?.kickoff_at || '';
    return {label:'排计划',after:()=>async()=>{await wkRestoreCards(snaps);if(m[2] && kick!==(project(Number(m[1]))?.kickoff_at || '')) wk.kickBack = [Number(m[1]),kick];}};
  }
  if(method==='POST' && path==='plan') return {label:'添加分支',after:result=>(result.ids || []).length ? async()=>{for(const id of result.ids) await wk.raw(`plan/${id}`,{method:'DELETE',body:{}});} : null};
  if(method==='DELETE' && (m = /^plan\/(\d+)$/.exec(path))) return {label:'删除分支',defer:['cards',Number(m[1])]};
  if(method==='POST' && (m = /^plan\/(\d+)\/notes$/.exec(path))) return {label:'备注',after:result=>result?.id ? ()=>wk.raw(`plan-notes/${result.id}`,{method:'DELETE',body:{}}) : null};
  if(method==='POST' && (m = /^plan-notes\/(\d+)\/close$/.exec(path))) return {label:'解决卡点',after:()=>()=>wk.raw(`plan-notes/${m[1]}/reopen`,{method:'POST',body:{}})};
  if(method==='DELETE' && (m = /^plan-notes\/(\d+)$/.exec(path))) return {label:'删除备注',defer:['notes',Number(m[1])]};
  if(method==='POST' && (m = /^projects\/(\d+)\/plan-tasks$/.exec(path))){
    const was = Boolean(state.plan_flows?.[m[1]]?.auto_tasks);
    return {label:'生成任务',after:result=>async()=>{
      for(const id of [...(result.ids || [])].reverse()) await wk.raw(`tasks/${id}`,{method:'DELETE',body:{}});
      if('auto' in body) await wk.raw(path,{method:'POST',body:{auto:was,make:false}});
    }};
  }
  if(method==='POST' && path==='projects') return {label:'新建项目',after:result=>result?.id ? ()=>wk.raw(`projects/${result.id}`,{method:'DELETE',body:{confirm:body.code}}).then(()=>{if(typeof projectCtx==='function' && projectCtx()===String(result.id)) location.hash = '#projects';}) : null};
  return null;
}
function wkRefs(t){try{return JSON.parse(t.refs || '[]');}catch{return [];}}
function wkFilter(path,data){
  const h = wk.hidden;
  if(path==='state' && data && (h.tasks.size || h.personal.size || h.cards.size || h.notes.size)){
    if(Array.isArray(data.tasks)) data.tasks = data.tasks.filter(t=>!h.tasks.has(t.id));
    if(Array.isArray(data.personal_tasks)) data.personal_tasks = data.personal_tasks.filter(t=>!h.personal.has(t.id));
    if(Array.isArray(data.plan_cards)) data.plan_cards = data.plan_cards.filter(c=>!h.cards.has(c.id) && !h.cards.has(c.parent_id));
    if(Array.isArray(data.plan_blockers)) data.plan_blockers = data.plan_blockers.filter(n=>!h.notes.has(n.id) && !h.cards.has(n.card_id));
  }else if(/^plan\/\d+$/.test(path) && data?.notes && h.notes.size) data.notes = data.notes.filter(n=>!h.notes.has(n.id));
  return data;
}
async function wkReload(){
  state = wkFilter('state',await wk.raw('state'));
  if(typeof todoMap==='function') todoBaseline = todoMap(state);
}
// 删除不马上发给服务器：先从页面上藏起来，八秒里可以撤销，过了才真的删。关页面时没到点的也一并发出去。
function wkDeferCommit(key){
  const item = wk.timers.get(key);
  if(!item) return Promise.resolve();
  clearTimeout(item.timer);
  wk.timers.delete(key);
  return wk.raw(item.path,{method:'DELETE',body:{}}).then(()=>{wk.hidden[item.kind].delete(item.id);},async error=>{
    wk.hidden[item.kind].delete(item.id);
    wk.undo = wk.undo.filter(u=>u.key!==key);
    await wkReload();refreshViews();
    wk.toast.call(null,error.message,true);
  });
}
function wkDefer(plan,path){
  const [kind,id] = plan.defer, key = `${kind}:${id}`;
  wk.hidden[kind].add(id);
  wk.timers.set(key,{kind,id,path,timer:setTimeout(()=>wkDeferCommit(key),WK_DEFER_MS)});
  wkUndoAdd({label:plan.label,key,run:async()=>{
    const item = wk.timers.get(key);
    if(!item) throw new Error(wkT('已经超过可以撤销的时间。'));
    clearTimeout(item.timer);wk.timers.delete(key);wk.hidden[kind].delete(id);
  }});
  return Promise.resolve({ok:true,id,deferred:true});
}
function wkUndoAdd(entry){
  wk.undo.push({...entry,at:Date.now()});
  if(wk.undo.length > 30) wk.undo.shift();
  wk.fresh = {at:Date.now(),shown:false};
  wkUndoSync();
  // 这一步自己没有提示的话，补一条，撤销就有地方点。
  const mark = wk.fresh;
  setTimeout(()=>{if(wk.fresh===mark && !mark.shown) showToast(wkT('已保存'));},900);
}
function wkUndoTop(){
  while(wk.undo.length && Date.now()-wk.undo.at(-1).at > WK_UNDO_MS) wk.undo.pop();
  return wk.undo.at(-1) || null;
}
function wkUndoButton(){
  const top = wkUndoTop();
  return `<button type="button" class="button icon wx-undo" data-action="view-wx-undo" aria-label="撤销上一步" title="${esc(top ? wkT(`撤销：${wkT(top.label)}`) : wkT('没有可以撤销的操作'))}"${top ? '' : ' disabled'}>${icon('undo')}</button>`;
}
function wkUndoSync(){
  const old = document.querySelector('.wx-undo');
  if(old) old.outerHTML = wkUndoButton();
}
async function wkUndoRun(){
  const entry = wkUndoTop();
  if(!entry) return wk.toast.call(null,wkT('没有可以撤销的操作'));
  wk.undo.pop();wk.fresh = null;wk.replaying = true;
  try{
    await entry.run();
    if(wk.kickBack){const [pid,kick] = wk.kickBack;wk.kickBack = null;const p = project(pid);if(p) await wk.raw(`projects/${pid}`,{method:'PATCH',body:{code:p.code,name:p.name,description:p.description || '',status:p.status,due_at:p.due_at || '',kickoff_at:kick,reviewer_id:p.reviewer_id,approver_id:p.approver_id,stamper_id:p.stamper_id,co_reviewers:p.cosigners?.reviewing || [],co_approvers:p.cosigners?.approving || []}});}
    await wkReload();
    if(typeof planUi!=='undefined') planUi.detail.clear();
    refreshViews();
    if(dialog.open && dialog.dataset.view?.startsWith('plan:')) planLoad(dialog.dataset.view.slice(5),true);
    wk.toast.call(null,wkT(`已撤销：${wkT(entry.label)}`));
  }catch(error){
    await wkReload().catch(()=>{});refreshViews();
    wk.toast.call(null,error.message,true);
  }finally{wk.replaying = false;wkUndoSync();}
}
async function wkApi(path,opts={}){
  const method = String(opts.method || 'GET').toUpperCase();
  if(method==='GET') return wkFilter(path,await wk.raw(path,opts));
  if(wk.replaying || !state) return wk.raw(path,opts);
  let plan = null;
  try{plan = wkUndoPlan(path,method,opts.body && !(opts.body instanceof FormData) ? opts.body : {});}catch{plan = null;}
  if(plan?.defer) return wkDefer(plan,path);
  const result = await wk.raw(path,opts);
  if(plan){
    let run = null;
    try{run = plan.after(result);}catch{run = null;}
    if(run) wkUndoAdd({label:plan.label,run});
  }
  return result;
}
function wkToast(message,error=false){
  wk.toast.call(null,message,error);
  const f = wk.fresh;
  if(error || !f || f.shown || Date.now()-f.at > 4000 || !wkUndoTop()) return;
  f.shown = true;
  const button = document.createElement('button');
  button.type = 'button';button.className = 'toast-act wx-toast-undo';button.textContent = wkT('撤销');
  button.onclick = () => {toast.hidden = true;try{toast.hidePopover();}catch{/* 旧内核 */}wkUndoRun();};
  toast.querySelector('.toast-x')?.before(button);
  // 带撤销的提示多留几秒。
  clearTimeout(toastTimer);
  toastTimer = setTimeout(()=>{toast.hidden = true;try{toast.hidePopover();}catch{/* 旧内核 */}},WK_DEFER_MS-500);
  toast.onpointerleave = () => {clearTimeout(toastTimer);toastTimer = setTimeout(()=>{toast.hidden = true;try{toast.hidePopover();}catch{/* 旧内核 */}},3000);};
}
function wkToastAction(message,label,run){
  // 原来有几处自己做了「撤销」：现在统一走这里的撤销，不出现两个按钮。
  if(label==='撤销' && wk.fresh && !wk.fresh.shown) return showToast(message);
  return wk.toastAct.call(null,message,label,run);
}
(function wkInstall(){
  wk.raw = api;wk.toast = showToast;wk.toastAct = toastAction;
  api = wkApi;showToast = wkToast;toastAction = wkToastAction;
  addEventListener('pagehide',()=>{for(const [key,item] of wk.timers){clearTimeout(item.timer);try{fetch(`/api/${item.path}`,{method:'DELETE',headers:{'Content-Type':'application/json',Accept:'application/json'},credentials:'same-origin',body:'{}',keepalive:true});}catch{/* 关页面时尽力而为 */}wk.timers.delete(key);}});
  document.addEventListener('keydown',event=>{
    if(!(event.metaKey || event.ctrlKey) || event.shiftKey || event.altKey || event.key.toLowerCase()!=='z') return;
    const el = document.activeElement;
    // 正在输入框里打字时，Ctrl+Z 是撤销打的字，不抢。
    if(el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName))) return;
    if(!wkUndoTop()) return;
    event.preventDefault();
    wkUndoRun();
  });
})();

/* ---------- 工作日 ---------- */
function wkWorkday(day,n){
  let d = dayOf(day);
  while(d.getDay()===0 || d.getDay()===6) d = addDays(d,1);
  while(n > 0){d = addDays(d,1);if(d.getDay()!==0 && d.getDay()!==6) n--;}
  return dayKey(d);
}
function wkDates(kickoff,offset,days){const start = wkWorkday(kickoff,offset);return [start,wkWorkday(start,Math.max(1,days)-1)];}
// 能选的流程（删除的不算）；按名字找的时候连删除的一起找，老项目还在用它们。
function wkTemplatesAll(){return state.plan_templates || [];}
function wkTemplates(){return wkTemplatesAll().filter(t=>!t.deleted);}
function wkTemplate(key){return wkTemplatesAll().find(t=>t.key===key);}
// 和后台同一套拼法：标准流程原样；按专业时前面加「项目启动」。
function wkCompose(keys){
  const areas = wkTemplates().filter(t=>t.kind==='area' && keys.includes(t.key));
  if(!areas.length) return (wkTemplate('standard')?.phases || []).map(p=>({...p}));
  const each = Math.floor(90/areas.length), extra = 90-each*areas.length;
  return [{...(state.plan_kickoff || {key:'kickoff',title:'项目启动',steps:[]}),share:10},...areas.map((t,i)=>({...t.phases[0],share:each+(i ? 0 : extra)}))];
}
function wkFlowKeys(pid){return state.plan_flows?.[pid]?.templates || ['standard'];}
function wkFlowName(pid){
  const keys = wkFlowKeys(pid);
  return keys.map(k=>wkT(wkTemplate(k)?.title || k)).join(' + ');
}
function planFlowName(pid){return wkFlowName(pid);}
function wkPeople(){return state.members.filter(m=>m.active!==0 && m.role!=='developer');}
function wkDiscOf(m){return m?.discipline || (/(电气)/.test(m?.team || '') ? '电气设计' : /(机械|结构)/.test(m?.team || '') ? '机械设计' : /(暖通)/.test(m?.team || '') ? '暖通设计' : '');}
function wkPeopleOptions(selected,placeholder,discipline='',short=false){
  const all = wkPeople(), first = discipline ? all.filter(m=>wkDiscOf(m)===discipline) : [], rest = all.filter(m=>!first.includes(m));
  const opt = m => option(m.id,short ? m.name : `${m.name} · ${m.team || roles[m.role][0]}`,selected);
  if(first.length) return option('',placeholder,selected)+`<optgroup label="${esc(wkT(discipline))}">${first.map(opt).join('')}</optgroup><optgroup label="${esc(wkT('其他人'))}">${rest.map(opt).join('')}</optgroup>`;
  if(!short) return option('',placeholder,selected)+all.map(opt).join('');
  // 只写名字的时候按专业组分段，不然三十个名字排成一长串找不到人。
  const teams = [...new Set(all.map(m=>m.team || ''))].sort((a,b)=>a.localeCompare(b,'zh-CN'));
  return option('',placeholder,selected)+teams.map(t=>`<optgroup label="${esc(t || wkT('其他人'))}">${all.filter(m=>(m.team || '')===t).map(opt).join('')}</optgroup>`).join('');
}

/* ---------- 新建项目：三步 ----------
   负责人新建项目时脑子里的顺序：这是哪个项目、什么时候交底和交付；这个项目走哪种计划；各专业交给谁。
   填完交底日期和模板，右边立刻排出每个步骤的日期，建好以后直接落在计划表上，改几格就能用。 */
function wkWizSteps(w){
  const phases = wkCompose(w.mode==='area' ? [...w.areas] : []), factor = w.basis==='similar' ? .25 : 1;
  return phases.map(ph=>({...ph,steps:ph.steps.map(s=>{
    const [start,due] = w.kickoff ? wkDates(w.kickoff,s.offset,s.days) : ['',''];
    const kids = s.mode==='group' || s.mode==='plain' ? (s.kids || []) : [];
    return {...s,start,due,total:Math.round((kids.length ? kids.reduce((sum,k)=>sum+(k.hours || 0),0) : (s.hours || 0))*factor*10)/10,kids};
  })}));
}
function wkWizPreview(w){
  if(w.mode==='area' && !w.areas.size) return `<p class="wz-none">${icon('list')}<span>勾上这个项目涉及的专业，这里会排出它们的步骤和日期。</span></p>`;
  const phases = wkWizSteps(w), count = phases.reduce((sum,ph)=>sum+ph.steps.length,0);
  const hours = phases.reduce((sum,ph)=>sum+ph.steps.reduce((x,s)=>x+s.total,0),0);
  const last = phases.flatMap(ph=>ph.steps.map(s=>s.due)).filter(Boolean).sort().at(-1);
  const rows = phases.map(ph=>`<tbody><tr class="wz-ph"><th colspan="4" scope="colgroup"><span>${esc(ph.title)}</span><small>占项目 ${ph.share}%</small></th></tr>${ph.steps.map(s=>`<tr><th scope="row"><span>${esc(s.title)}</span>${s.kids.length ? `<small>${s.kids.length} 张图纸卡片</small>` : ''}${s.optional ? '<small>可免做</small>' : ''}</th><td>${s.start ? shortDay(s.start) : '<span class="fp-none">–</span>'}</td><td>${s.due ? shortDay(s.due) : '<span class="fp-none">–</span>'}</td><td class="num">${s.total ? s.total : ''}</td></tr>`).join('')}</tbody>`).join('');
  const sum = `<p class="wz-sum"><span><b>${count}</b><span>个步骤</span></span>${last ? `<span><span>最后一步计划到</span><b>${shortDay(last)}</b></span>` : `<span class="fp-none">填了交底日期，这里会排出每一步的日期。</span>`}${hours ? `<span><b>${hours}</b><span>标准工时</span></span>` : ''}</p>`;
  return `${sum}<div class="wz-table"><table><thead><tr><th scope="col">步骤</th><th scope="col">开始</th><th scope="col">完成</th><th scope="col" class="num">工时</th></tr></thead>${rows}</table></div>`;
}
function wkWizOwners(w){
  const disc = Object.fromEntries(wkTemplates().filter(t=>t.kind==='area').map(t=>[t.key,t.discipline]));
  return wkWizSteps(w).map(ph=>`<div class="field"><label for="wz-owner-${ph.key}">${esc(ph.title)}</label><select id="wz-owner-${ph.key}" data-wz-owner="${ph.key}">${wkPeopleOptions(w.owners[ph.key] || '','稍后再定',disc[ph.key] || '')}</select></div>`).join('');
}
function wkWizHtml(w){
  const areas = wkTemplates().filter(t=>t.kind==='area'), std = wkTemplate('standard');
  const steps = ['项目','计划','人员'];
  const head = `<ol class="wz-steps">${steps.map((s,i)=>`<li class="${i < w.step ? 'is-done' : i===w.step ? 'is-now' : ''}"><i aria-hidden="true">${i < w.step ? icon('check') : i+1}</i><span>${s}</span></li>`).join('')}</ol>`;
  const one = `<section class="wz-pane" data-wz-pane="0"${w.step===0 ? '' : ' hidden'}><div class="form-grid">${field('code','项目编号',w.code,{required:true,attrs:'maxlength="40" autocomplete="off" placeholder="例如：PC-2027-001"'})}${field('name','项目名称',w.name,{required:true,attrs:'maxlength="120" autocomplete="off"'})}${field('kickoff_at','交底日期',w.kickoff,{type:'date',hint:'每个步骤的计划日期从这一天往后排。'})}${field('due_at','交付日期',w.due,{type:'date'})}</div>${area('description','项目说明',w.description)}</section>`;
  const card = (value,title,note,on) => `<label class="wz-opt${on ? ' is-on' : ''}"><input type="radio" name="wz-mode" value="${value}"${on ? ' checked' : ''}><span><b>${title}</b><small>${note}</small></span></label>`;
  const areaPick = areas.map(t=>`<label class="wz-area${w.areas.has(t.key) ? ' is-on' : ''}"><input type="checkbox" data-wz-area="${t.key}"${w.areas.has(t.key) ? ' checked' : ''}><span><b>${esc(t.title)}</b><small>${esc(t.note)}</small></span><em>${t.phases[0].steps.length} 步</em></label>`).join('');
  const basis = w.mode==='area' && w.areas.has('mechanical') ? `<fieldset class="field pick2 wz-basis"><legend>标准工时按</legend><div class="pick2-row"><label><input type="radio" name="wz-basis" value="first"${w.basis==='first' ? ' checked' : ''}><span>首台套</span></label><label><input type="radio" name="wz-basis" value="similar"${w.basis==='similar' ? ' checked' : ''}><span>类似方案</span></label></div></fieldset>` : '';
  const two = `<section class="wz-pane wz-plan" data-wz-pane="1"${w.step===1 ? '' : ' hidden'}><div class="wz-pick"><div class="wz-opts" role="radiogroup" aria-label="计划模板">${card('standard','标准设计流程',esc(std?.note || ''),w.mode==='standard')}${card('area','按专业','每个专业一条道，各有自己的步骤和标准工期',w.mode==='area')}</div>
    <div class="wz-areas"${w.mode==='area' ? '' : ' hidden'}>${areaPick}</div>${basis}</div><div class="wz-preview" id="wz-preview">${wkWizPreview(w)}</div></section>`;
  const people = wkPeople();
  const pick = (key,label) => `<div class="field"><label for="wz-${key}">${label}</label><select id="wz-${key}" data-wz-route="${key}">${option('','稍后再定',w.route[key] || '')}${peopleOptions(people,w.route[key] || '')}</select></div>`;
  const three = `<section class="wz-pane" data-wz-pane="2"${w.step===2 ? '' : ' hidden'}><h3 class="wz-h">谁负责</h3><p class="wz-note">选了人，这一段的步骤先都交给他；之后可以在计划表里逐步换人。</p><div class="form-grid" id="wz-owners">${wkWizOwners(w)}</div>
    <p class="wz-note wz-auto">排了负责人的步骤会出现在他的任务页上，改期、换人、完成都跟着走。</p>
    <h3 class="wz-h">图纸审签</h3><p class="wz-note">提交图纸前要定好这三个岗位，须是三位不同的人。现在不定也可以，之后在「编辑项目」里设置。</p><div class="form-grid wz-route">${pick('reviewer_id','审核')}${pick('approver_id','批准')}${pick('stamper_id','盖章')}</div></section>`;
  return `${head}${one}${two}${three}`;
}
function wkWizFooter(w){
  const back = w.step ? `<button type="button" class="button" data-wz-go="-1">上一步</button>` : btn('取消','close');
  const next = w.step < 2 ? `<button type="button" class="button primary" data-wz-go="1">下一步</button>` : `<button type="submit" class="button primary">新建项目</button>`;
  return `${back}${next}`;
}
function wkProjectWizard(){
  const w = wk.wiz = {step:0,mode:'standard',areas:new Set(),basis:'first',code:'',name:'',kickoff:todayDate(),due:'',description:'',owners:{},route:{},auto:true};
  openDialog('新建项目',`<div class="wz" id="wz">${wkWizHtml(w)}</div>`,{wide:true,form:'wk-project',footer:wkWizFooter(w)});
  dialog.classList.add('wz-dialog');
  dialog.querySelector('[name=code]')?.focus();
}
function wkWizRead(){
  const w = wk.wiz, form = dialog.querySelector('form[data-form="wk-project"]');
  if(!w || !form) return null;
  const v = name => String(form.elements[name]?.value || '').trim();
  Object.assign(w,{code:v('code'),name:v('name'),kickoff:v('kickoff_at'),due:v('due_at'),description:v('description')});
  for(const el of form.querySelectorAll('[data-wz-owner]')) w.owners[el.dataset.wzOwner] = el.value;
  for(const el of form.querySelectorAll('[data-wz-route]')) w.route[el.dataset.wzRoute] = el.value;
  return w;
}
function wkWizPaint(){
  const w = wk.wiz, box = document.getElementById('wz');
  if(!w || !box) return;
  box.innerHTML = wkWizHtml(w);
  dialog.querySelector('.dialog-actions').innerHTML = wkWizFooter(w);
  dialog.querySelector('.form-error').hidden = true;
}
function wkWizError(text){
  const error = dialog.querySelector('.form-error');
  error.textContent = wkT(text);error.hidden = false;error.scrollIntoView({block:'nearest'});
}
function wkWizCheck(step){
  const w = wk.wiz;
  if(step===0){
    if(!w.code || !w.name) return '请填写项目编号和项目名称。';
    if(state.projects.some(p=>p.code.toLowerCase()===w.code.toLowerCase())) return '项目编号已存在。';
    if(w.kickoff && w.due && w.due < w.kickoff) return '交付日期不能早于交底日期。';
  }
  if(step===1 && w.mode==='area' && !w.areas.size) return '请至少选一个专业。';
  if(step===2){
    const route = ['reviewer_id','approver_id','stamper_id'].map(k=>w.route[k]).filter(Boolean);
    if(route.length && (route.length < 3 || new Set(route).size < 3)) return '审核、批准、盖章须是三位不同的人；也可以三个都先不填。';
  }
  return '';
}
async function wkWizSubmit(form){
  const w = wkWizRead(), submit = form.querySelector('[type=submit]');
  for(const step of [0,1,2]){
    const problem = wkWizCheck(step);
    if(problem){w.step = step;wkWizPaint();return wkWizError(problem);}
  }
  const keys = w.mode==='area' ? wkTemplates().filter(t=>t.kind==='area' && w.areas.has(t.key)).map(t=>t.key) : ['standard'];
  const phases = wkWizSteps(w), owners = {};
  for(const ph of phases) if(Number(w.owners[ph.key])) owners[ph.key] = Number(w.owners[ph.key]);
  const body = {code:w.code,name:w.name,description:w.description,status:'active',due_at:w.due,kickoff_at:w.kickoff,templates:keys,hours_basis:w.basis,owners,plan_dates:w.dates || {},
    reviewer_id:Number(w.route.reviewer_id) || null,approver_id:Number(w.route.approver_id) || null,stamper_id:Number(w.route.stamper_id) || null,co_reviewers:[],co_approvers:[]};
  if(submit) submit.disabled = true;
  try{
    const result = await api('projects',{method:'POST',body});
    await wkReload();
    wk.wiz = null;
    closeDialog();
    viewState.ptabNext = 'plan';viewState.ptab = 'plan';
    location.hash = `#projects/project/${result.id}`;
    const steps = phases.reduce((sum,ph)=>sum+ph.steps.length,0), tasks = state.tasks.filter(t=>t.project_id===result.id && t.auto).length;
    showToast(tasks ? `项目已建好：${steps} 个步骤，${tasks} 条任务` : `项目已建好：${steps} 个步骤`);
  }catch(error){
    if(submit?.isConnected) submit.disabled = false;
    wkWizError(error.message);
  }
}
document.addEventListener('submit',event=>{
  const form = event.target;
  if(!form.matches?.('form[data-form^="wk-"]')) return;
  event.preventDefault();event.stopImmediatePropagation();
  const kind = form.dataset.form.slice(3);
  if(kind==='project') wkWizSubmit(form);
  else if(typeof wkSubmitForm==='function') wkSubmitForm(form,kind);
},true);
document.addEventListener('click',event=>{
  const go = event.target.closest?.('[data-wz-go]');
  if(!go || !wk.wiz) return;
  const w = wkWizRead(), dir = Number(go.dataset.wzGo);
  if(dir > 0){const problem = wkWizCheck(w.step);if(problem) return wkWizError(problem);}
  w.step = Math.max(0,Math.min(2,w.step+dir));
  wkWizPaint();
});
document.addEventListener('change',event=>{
  const t = event.target, w = wk.wiz;
  if(!w || !t.closest?.('#wz')) return;
  if(t.name==='wz-mode'){wkWizRead();w.mode = t.value;if(w.mode==='area' && !w.areas.size){const mine = wkTemplates().find(x=>x.kind==='area' && x.discipline===wkDiscOf(state.user));if(mine) w.areas.add(mine.key);}wkWizPaint();}
  else if(t.dataset.wzArea){wkWizRead();if(t.checked) w.areas.add(t.dataset.wzArea);else w.areas.delete(t.dataset.wzArea);wkWizPaint();}
  else if(t.name==='wz-basis'){wkWizRead();w.basis = t.value;wkWizPaint();}
  else if(t.name==='kickoff_at'){wkWizRead();const box = document.getElementById('wz-preview');if(box) box.innerHTML = wkWizPreview(w);}
});

/* ---------- 这一版的操作入口 ---------- */
function wkAction(button,action,id){
  if(!action.startsWith('wk-') && !action.startsWith('wx-')) return false;
  button.closest('details.menu')?.removeAttribute('open');
  const name = action.slice(3);
  if(name==='undo'){wkUndoRun();return true;}
  return typeof wkViewAction==='function' ? wkViewAction(button,name,id) : false;
}

/* ---------- 项目页的「计划」页签（第五十六版重写） ----------
   四种看法是同一批步骤：
   · 表格（默认）：像原来的 Excel 一样一行一个步骤，负责人、日期、状态、工时、备注直接在格子里改；
     点开一行，下面就是这个步骤的清单、任务、图纸、文件和卡点，不用再一个一个弹窗进去填。
   · 看板：按状态分栏，拖一张卡片就是开始、完成。
   · 流程：步骤的先后；点一个节点，下面展开的是同一块内容。
   · 甘特图：拖动条改日期，拖两头改开始或完成。
   上面一排筛选（负责人、月份、只看没做完的）对四种看法都生效。 */
// 第五十七版：甘特图在前，流程第二，表格最后；看板去掉。
const WK_VIEWS = [['gantt','甘特图','gantt'],['flow','流程','layers'],['sheet','表格','table']];
const WK_PHASE_DISC = {electrical:'电气设计',mechanical:'机械设计',hvac:'暖通设计'};
function wkView(){
  const saved = typeof uiPref==='function' ? uiPref('planView') : '', v = viewState.planView || saved;
  return {list:'sheet',line:'gantt',board:'gantt'}[v] || (WK_VIEWS.some(x=>x[0]===v) ? v : 'gantt');
}
function wkF(pid){
  if(!wk.f || wk.f.pid!==pid) wk.f = {pid,who:'',month:'',open:false};
  return wk.f;
}
function wkCardDisc(c){return c.discipline || WK_PHASE_DISC[c.phase] || wkTemplate(c.phase)?.discipline || '';}
function wkHit(c){
  const f = wk.f || {};
  if(f.who && String(c.owner_id ?? 'none')!==f.who) return false;
  if(f.open && planClosed(c)) return false;
  if(f.month){
    const s = planSpan(c), a = String(s.start || s.due || '').slice(0,7), b = String(s.due || s.start || '').slice(0,7);
    if(!a || a > f.month || b < f.month) return false;
  }
  return true;
}
function wkFiltered(){const f = wk.f || {};return Boolean(f.who || f.month || f.open);}
// 一个步骤和它下面的图纸卡片：筛选以后还剩哪些要显示。图纸集自己不带负责人，下面有一张命中就连它一起显示。
function wkShown(pid){
  const out = [];
  for(const c of planTop(pid)){
    const kids = planBranchy(c) ? planKids(c.id) : [], hits = kids.filter(wkHit);
    if(kids.length ? hits.length || (!wkFiltered()) : wkHit(c)) out.push({c,kids:wkFiltered() ? hits : kids});
  }
  return out;
}
function wkLeafs(pid){return wkShown(pid).flatMap(({c,kids})=>kids.length ? kids : (planGrouped(c) ? [] : [c]));}
function wkTasksOf(c){return state.tasks.filter(t=>t.plan_card_id===c.id);}
function wkAuto(pid){return Boolean(state.plan_flows?.[pid]?.auto_tasks);}
function wkHoursOn(pid){
  const pref = typeof uiPref==='function' ? uiPref('planHours') : null;
  return false && pref;
}
function wkChecks(c){try{return JSON.parse(c.checks || '[]');}catch{return [];}}
function wkManager(pid){return planTop(pid).some(c=>c.can_lead);}

/* ---- 上面一排：四种看法、筛选、卡点、计划菜单 ---- */
function wkMonths(pid){
  const set = new Set();
  for(const c of planCards(pid)) for(const v of [c.start_at,c.due_at]) if(v) set.add(String(v).slice(0,7));
  return [...set].sort();
}
function wkMonthName(key){
  const [y,m] = key.split('-').map(Number);
  return window.I18N && I18N.lang()==='en' ? `${['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'][m-1]} ${y}` : `${y} 年 ${m} 月`;
}
function wkPlanTools(p){
  const f = wkF(p.id), view = wkView(), open = p.status!=='closed', manager = wkManager(p.id);
  const seg = `<div class="seg" role="group" aria-label="显示方式">${WK_VIEWS.map(([key,label,symbol])=>`<button type="button" data-action="view-wx-view" data-id="${key}" aria-pressed="${view===key}">${icon(symbol)}<span>${label}</span></button>`).join('')}</div>`;
  const owners = [...new Set(planCards(p.id).map(c=>c.owner_id).filter(id=>id!=null))].map(member).filter(Boolean).sort((a,b)=>a.name.localeCompare(b.name,'zh-CN'));
  const hasNone = planCards(p.id).some(c=>c.owner_id==null && !planGrouped(c));
  const whoPick = `<select class="xs-f" data-wx-f="who" aria-label="负责人">${option('','全部负责人',f.who)}${owners.map(m=>option(m.id,m.name,f.who)).join('')}${hasNone ? option('none','未指定负责人',f.who) : ''}</select>`;
  const months = wkMonths(p.id);
  const monthPick = months.length > 1 ? `<select class="xs-f" data-wx-f="month" aria-label="月份">${option('','全部月份',f.month)}${months.map(m=>option(m,wkMonthName(m),f.month)).join('')}</select>` : '';
  const openTog = `<label class="xs-tog"><input type="checkbox" data-wx-f="open"${f.open ? ' checked' : ''}><span>只看没做完的</span></label>`;
  const canNote = open && planCards(p.id).some(c=>c.can_update);
  const blocker = canNote || open ? `<button type="button" class="button compact" data-action="view-wx-blocker" data-id="${p.id}" title="哪一步被什么事卡住了，记在这里，项目里的人都看得到">${icon('alert')}<span>报卡点</span></button>` : '';
  const item = (label,action,symbol,extra='') => `<button type="button" class="menu-item" role="menuitem" data-action="view-wx-${action}" data-id="${p.id}"${extra}>${icon(symbol)}<span>${label}</span></button>`;
  const hoursOn = wkHoursOn(p.id);
  const menu = manager && open ? `<details class="menu xs-menu"><summary class="button compact" title="按交底日期排期、编辑流程">${icon('settings')}<span>计划设置</span></summary><div class="menu-list" role="menu">
      ${item('按交底日期排期','layout','calendar')}
      ${item('编辑流程','editflow','layers')}
    </div></details>` : '';
  const custom = planCustom(p.id) ? '<span class="fp-custom" title="这个项目的流程和部门的标准流程不一样">自定义流程</span>' : '';
  return `<div class="fp-tools xs-tools">${seg}${whoPick}${monthPick}${openTog}${custom}<span class="grow"></span>${menu}</div>`;
}
/* 项目里没解决的卡点：集中在计划上面一处，哪一步、谁提的、挂了几天，解决了在这里点一下。 */
function wkBlockerStrip(p){
  const list = (state.plan_blockers || []).filter(n=>n.project_id===p.id && planOf(n.card_id));
  if(!list.length) return '';
  const rows = list.map(n=>{
    const c = planOf(n.card_id), days = Math.max(0,dayGap(dayOf(n.created_at),dayOf(todayDate())));
    return `<li class="xs-blk-row"><span class="xs-blk-ico">${icon('alert')}</span><span class="xs-blk-main"><span class="xs-blk-text">${esc(n.body)}</span><span class="xs-blk-sub"><button type="button" class="text-button" data-action="view-wx-jump" data-id="${c.id}">${esc(planTitle(c))}</button><span>${esc(memberName(n.author_id))} 提出</span></span></span><span class="wait${days >= 3 ? ' stall' : ''}">${days ? `已 ${days} 天` : '今天'}</span>${c.can_update || n.author_id===state.user.id ? `<button type="button" class="button compact" data-action="view-plan-resolve" data-id="${n.id}" data-card="${c.id}">标为已解决</button>` : ''}</li>`;
  }).join('');
  return `<section class="xs-blk" aria-label="卡点"><h3>${icon('alert')}<span>没解决的卡点</span><b>${list.length}</b></h3><ul>${rows}</ul></section>`;
}
function wkPlanBanner(p){
  if(planReady(p.id) || p.status==='closed') return '';
  const manager = wkManager(p.id);
  return `<div class="fp-start">${icon('gantt')}<div><strong>这个项目还没有排计划</strong><p>${manager ? '填上交底日期，所有步骤按标准工期排好日期；再在表格里选负责人。' : '项目负责人排好负责人和日期以后，这里显示每个步骤的进度。'}</p></div>${manager ? `<button type="button" class="button primary" data-action="view-wx-layout" data-id="${p.id}">${icon('calendar')}<span>按交底日期排期</span></button>` : ''}</div>`;
}
function projectPlanTab(p){
  if(!planHas(p.id)) return `<section class="fp" aria-label="设计计划">${quiet('gantt','这个项目没有设计计划','已归档的项目不补计划。重新打开项目后会自动铺上标准流程。')}</section>`;
  wkF(p.id);
  const view = wkView();
  const body = view==='flow' ? wkFlow(p) : view==='gantt' ? wkGantt(p) : wkSheet(p);
  return `<section class="fp xs" aria-label="设计计划">${wkPlanBanner(p)}${wkPlanTools(p)}<div class="xs-body is-${view}">${body}</div></section>`;
}
function wkNoHit(){return quiet('filter','没有符合条件的步骤','换一个条件，或者清空筛选。',`<button type="button" class="button" data-action="view-wx-clear">清空筛选</button>`);}

/* ---- 表格 ---- */
function wkKey(c,name){return `${c.id}:${name}`;}
function wkEditable(c){return planProjectOpen(c) && c.can_update && !planGrouped(c) && !['check','review'].includes(c.status);}
function wkStatusCell(c){
  const grouped = planGrouped(c), approval = c.mode==='approval';
  if(!planProjectOpen(c) || !c.can_update || grouped || planSheetsLeft(c) || ['check','review','skipped'].includes(c.status) || (approval && c.status==='done')){
    const next = grouped || !c.can_decide ? '' : planNext(c);
    return `<span class="xs-stbox">${next || planTag(c)}${next ? '' : planWaiting(c)}</span>`;
  }
  // 一格一个控件：普通步骤直接改状态；要审批的步骤，最后一项是「提交校对」，选了就打开提交的对话框。
  const opts = approval ? [...(c.status==='todo' ? [['todo','待开始']] : [['active','进行中']]),['submit','提交校对…']]
    : c.status==='todo' ? [['todo','待开始'],['active','进行中'],['done','已完成']] : c.status==='active' ? [['active','进行中'],['done','已完成']] : [['done','已完成'],['active','重新打开']];
  const tone = planLate(c) ? 'late' : c.status;
  return `<span class="xs-stbox"><select class="xs-status is-${tone}" data-xs="status" data-id="${c.id}" data-xs-key="${wkKey(c,'status')}" aria-label="状态"${planLate(c) ? ` title="逾期 ${-planLeft(c)} 天"` : ''}>${opts.map(([v,l])=>option(v,l,c.status)).join('')}</select></span>`;
}
function wkMeta(c){
  const out = [];
  if(c.sheets) out.push(`<span class="xs-m" title="名下图纸：已盖章 ${c.sheets_done}，一共 ${c.sheets}">${icon('stamp')}<b>${c.sheets_done}/${c.sheets}</b></span>`);
  if(c.changes) out.push(`<span class="xs-m" title="开始以后调整过 ${c.changes} 次计划日期">${icon('refresh')}<b>${c.changes}</b></span>`);
  return out.join('');
}
function wkSheetRow(c,sub,cols,hours){
  const grouped = planGrouped(c), kids = grouped ? planKids(c.id) : [], span = planSpan(c), can = wkEditable(c), open = wk.open.has(c.id);
  const count = kids.length ? `<span class="fp-count" title="分支完成 ${kids.filter(planClosed).length}/${kids.length}">${kids.filter(planClosed).length}/${kids.length}</span>` : '';
  const m = c.owner_id==null ? null : member(c.owner_id);
  const owner = kids.length ? planFaces(kids)
    : can && c.can_manage ? `<span class="combo xs-who${m ? '' : ' is-none'}" data-keep="1"><button type="button" class="combo-btn xs-who-b" aria-haspopup="listbox" aria-label="负责人" data-xs-key="${wkKey(c,'owner_id')}">${m ? `${avatar(m)}<span>${esc(m.name)}</span>` : `<span class="avatar" aria-hidden="true">?</span><span>未指定</span>`}</button><select class="combo-native" data-combo="1" tabindex="-1" aria-hidden="true" data-xs="owner_id" data-id="${c.id}">${wkPeopleOptions(c.owner_id ?? '','未指定',wkCardDisc(c),true)}</select></span>`
    : planWho(c.owner_id);
  const date = name => kids.length || !can ? `<span class="xs-ro">${span[name==='start_at' ? 'start' : 'due'] ? planDay(span[name==='start_at' ? 'start' : 'due']) : '<span class="fp-none">–</span>'}</span>`
    : `<input type="date" class="xs-date" value="${esc(c[name] || '')}" data-xs="${name}" data-id="${c.id}" data-xs-key="${wkKey(c,name)}" aria-label="${name==='start_at' ? '计划开始' : '计划完成'}">`;
  const num = (name,label,max) => grouped && kids.length ? `<span class="xs-ro xs-num">${name==='hours' ? (kids.reduce((s,k)=>s+(k.hours || 0),0) || '') : (kids.reduce((s,k)=>s+(k.revisions || 0),0) || '')}</span>`
    : can && c.can_manage ? `<input type="number" class="xs-n" min="0" max="${max}" step="${name==='hours' ? '0.5' : '1'}" value="${c[name] || ''}" data-xs="${name}" data-id="${c.id}" data-xs-key="${wkKey(c,name)}" aria-label="${label}" placeholder="–">`
    : `<span class="xs-ro xs-num">${c[name] || ''}</span>`;
  const remark = planProjectOpen(c) && c.can_update ? `<input type="text" class="xs-rmk" maxlength="300" value="${esc(c.remark || '')}" data-xs="remark" data-id="${c.id}" data-xs-key="${wkKey(c,'remark')}" aria-label="备注" placeholder="${sub ? '' : '备注'}" title="${esc(c.remark || '')}">` : `<span class="xs-ro" title="${esc(c.remark || '')}">${esc(c.remark || '')}</span>`;
  const done = c.status==='done' && c.actual_end ? `<span class="xs-real" title="实际完成 ${esc(c.actual_end)}">${planDay(c.actual_end)}</span>` : '';
  return `<tr class="xs-r${sub ? ' is-sub' : ''} is-${c.status}${planLate(c) ? ' is-late' : ''}${open ? ' is-open' : ''}" data-card="${c.id}">
    <td class="xs-name"><span class="xs-nm"><button type="button" class="xs-x" data-action="view-wx-open" data-id="${c.id}" aria-expanded="${open}" aria-label="展开这个步骤" title="展开：图纸和留言">${icon('chevron')}</button>${planGlyph(c)}<button type="button" class="xs-title" data-action="view-wx-open" data-id="${c.id}" title="${esc(planTitle(c))}"><strong>${esc(c.title)}</strong>${c.unit ? `<small>${esc(c.unit)}</small>` : ''}</button>${count}<span class="xs-meta">${wkMeta(c)}</span></span></td>
    <td class="xs-own">${owner}</td><td class="xs-d">${date('start_at')}</td><td class="xs-d">${date('due_at')}${done}</td>
    <td class="xs-st">${wkStatusCell(c)}</td>${hours ? `<td class="xs-h">${num('hours','标准工时',999)}</td><td class="xs-h">${num('revisions','非本人原因修改次数',99)}</td>` : ''}
    <td class="xs-rm">${remark}</td><td class="xs-act">${planMenu(c)}</td></tr>${open ? `<tr class="xd-row"><td colspan="${cols}"><div class="xd" data-xd="${c.id}">${wkPanel(c)}</div></td></tr>` : ''}`;
}
function wkSheet(p){
  const hours = wkHoursOn(p.id), cols = hours ? 9 : 7, shown = wkShown(p.id);
  if(!shown.length) return wkNoHit();
  const head = `<thead><tr><th class="xs-name">步骤</th><th class="xs-own">负责人</th><th class="xs-d">计划开始</th><th class="xs-d">计划完成</th><th class="xs-st">状态</th>${hours ? '<th class="xs-h" title="按部门的工时标准，做完这一步记的工时">工时</th><th class="xs-h" title="非本人原因的修改次数，每次加 3 个工时">修改</th>' : ''}<th class="xs-rm">备注</th><th class="xs-act"></th></tr></thead>`;
  const body = planPhases(p.id).map((ph,i)=>{
    const rows = shown.filter(x=>x.c.phase===ph.key);
    if(!rows.length) return '';
    const html = rows.map(({c,kids})=>{
      let out = wkSheetRow(c,false,cols,hours);
      for(const k of kids) out += wkSheetRow(k,true,cols,hours);
      if(kids.length && planBranchy(c) && c.can_manage && planProjectOpen(c) && c.status!=='skipped' && !wkFiltered()) out += `<tr class="xs-addrow"><td colspan="${cols}"><button type="button" class="tb-add" data-action="view-plan-add" data-id="${c.id}">${icon('plus')}<span>添加分支</span></button></td></tr>`;
      return out;
    }).join('');
    const sum = hours ? planTop(p.id,ph.key).flatMap(c=>planGrouped(c) ? planKids(c.id) : [c]).reduce((s,c)=>s+(c.hours || 0),0) : 0;
    return `<tr class="xs-ph"><th colspan="${cols}"><span class="xs-ph-in"><span class="fp-ph-no">${i+1}</span><strong>${esc(ph.title)}</strong><small>占项目 ${ph.share}%</small>${sum ? `<small>${sum} 工时</small>` : ''}<span class="grow"></span>${pctBar(planPhasePct(p.id,ph.key),'fp-ph-bar')}<b>${planPhasePct(p.id,ph.key)}%</b></span></th></tr>${html}`;
  }).join('');
  return `<div class="xs-scroll" tabindex="0" role="region" aria-label="计划表"><table class="xs-t${hours ? ' has-hours' : ''}"><colgroup><col class="xs-c-name"><col class="xs-c-own"><col class="xs-c-d"><col class="xs-c-d"><col class="xs-c-st">${hours ? '<col class="xs-c-h"><col class="xs-c-h">' : ''}<col class="xs-c-rm"><col class="xs-c-act"></colgroup>${head}<tbody>${body}</tbody></table></div><p class="xs-hint">${icon('edit')}<span>格子可以直接改，改完自动保存。</span></p>`;
}

/* ---- 一个步骤展开以后：清单、任务、图纸、文件、进展和卡点都在这一块 ---- */
function wkPanelTasks(c){
  const tasks = wkTasksOf(c), p = project(c.project_id), can = canRootTask() && p?.status!=='closed';
  const rows = tasks.map(t=>`<li><div class="xd-task" role="button" tabindex="0" data-action="task" data-id="${t.id}"><span class="xd-task-t">${typeof taskTag==='function' ? taskTag(t) : ''}<span>${esc(t.title)}</span>${t.auto ? `<span class="fp-rule" title="这条任务是从计划自动生成的：负责人、日期和完成状态跟着这个步骤走">跟随计划</span>` : ''}</span>${planWho(t.assignee_id,true)}<span class="xd-task-d">${t.due_at ? dueLabel(t) : ''}</span></div></li>`).join('');
  const add = can ? `<button type="button" class="tb-add" data-action="view-wx-newtask" data-id="${c.id}">${icon('plus')}<span>在这个步骤下派任务</span></button>` : '';
  return `<section class="xd-sec"><h4><span>任务</span>${tasks.length ? `<b class="th-n">${tasks.length}</b>` : ''}</h4>${rows ? `<ul class="xd-tasks">${rows}</ul>` : `<p class="th-none">这个步骤下还没有任务。</p>`}${add}</section>`;
}
function wkPanelChecks(c){
  const lines = (c.guide || '').split('\n').filter(Boolean);
  if(!lines.length) return '';
  const ticks = new Set(wkChecks(c)), can = planProjectOpen(c) && c.can_update;
  return `<section class="xd-sec"><h4><span>清单</span><b class="th-n">${lines.filter((_,i)=>ticks.has(i)).length}/${lines.length}</b></h4><ul class="xd-checks">${lines.map((line,i)=>`<li><label><input type="checkbox" data-wx-check="${i}" data-id="${c.id}"${ticks.has(i) ? ' checked' : ''}${can ? '' : ' disabled'}><span>${esc(line)}</span></label></li>`).join('')}</ul></section>`;
}
function wkPanel(c){
  // 第五十七版：一个步骤就是一件任务，展开以后只留两样——交图纸、留言。清单、任务、文件、卡点几块都去掉了。
  const d = planDetail(c.id);
  if(!d && !wk.loading?.has(c.id)){(wk.loading ||= new Set()).add(c.id);planLoad(c.id,true).finally(()=>wk.loading.delete(c.id));}
  const facts = [`<span>${esc(planPhaseTitle(c))}</span>`,c.parent_id==null ? planRuleBadge(c) : '',planDeviation(c) ? '' : planCountdown(c),c.actual_start ? `<span>${c.actual_end ? `实际 ${planDay(c.actual_start)} 至 ${planDay(c.actual_end)}` : `实际 ${planDay(c.actual_start)} 开始`}</span>` : '',planDeviation(c)].filter(Boolean).join('');
  const head = `<header class="xd-head"><span class="xd-facts">${facts}</span><span class="grow"></span>${planNext(c)}<button type="button" class="button compact" data-action="view-plan-card" data-id="${c.id}" title="审批和操作记录">${icon('maximize')}<span>详情</span></button></header>`;
  const none = '<section class="detail-section dx-section"><h3><span>图纸审签</span></h3><p class="dx-none">这个步骤名下还没有图纸。</p></section>';
  const left = planGrouped(c) ? planKidsSection(c).replace('<span>分支</span>','<span>分支</span>')
    : c.mode==='shared' ? planBriefSection(c,d) : c.mode==='approval' ? planFilesSection(c,d) : (planDocsSection(c) || none);
  const right = planNotesSection(c,d) || '<section class="detail-section"><p class="th-none">正在加载…</p></section>';
  return `${head}<div class="xd-grid"><div class="xd-col">${left}</div><div class="xd-col">${right}</div></div>`;
}
function wkPanelPaint(id){
  const c = planOf(id);
  for(const box of document.querySelectorAll(`[data-xd="${CSS.escape(String(id))}"]`)){
    if(!c){box.closest('.xd-row')?.remove();continue;}
    const active = document.activeElement, keep = box.contains(active) && active.name ? {name:active.name,form:active.closest('form')?.dataset.planNote ? 'form[data-plan-note]' : active.closest('form')?.dataset.planBody ? 'form[data-plan-body]' : '',value:active.value,at:active.selectionStart} : null;
    // 正在写的备注先收好，重画以后放回去。
    const note = box.querySelector('form[data-plan-note] textarea');
    if(note) planUi.noteDraft.set(String(id),{text:note.value,blocker:box.querySelector('form[data-plan-note] [name=blocker]')?.checked || false});
    const brief = box.querySelector('form[data-plan-body] textarea');
    if(brief) planUi.draft.set(String(id),brief.value);
    box.innerHTML = wkPanel(c);
    if(keep?.form){
      const again = box.querySelector(`${keep.form} [name="${keep.name}"]`);
      if(again){again.focus({preventScroll:true});if(keep.at != null && again.setSelectionRange) try{again.setSelectionRange(keep.at,keep.at);}catch{/* 复选框没有光标 */}}
    }
  }
}

/* ---- 看板：按状态分栏。拖到「进行中」是开始，拖到「已完成」是完成；审批的步骤拖不动，要在卡片里提交。 ---- */
const WK_COLS = [['todo','待开始'],['active','进行中'],['review','审批中'],['done','已完成']];
function wkCol(c){return c.status==='todo' ? 'todo' : c.status==='active' ? 'active' : c.status==='check' || c.status==='review' ? 'review' : 'done';}
function wkMovable(c){return planProjectOpen(c) && c.can_update && c.mode!=='approval' && c.mode!=='group' && !planSheetsLeft(c) && !['check','review'].includes(c.status);}
function wkBoardCard(c){
  const parent = c.parent_id!=null ? planOf(c.parent_id) : null, due = planDue(c), tasks = wkTasksOf(c);
  const when = c.status==='done' ? (c.actual_end ? `<span class="xb-d">${planDay(c.actual_end)}</span>` : '') : c.status==='skipped' ? `<span class="xb-d">不需要</span>` : due ? `<span class="xb-d${planLate(c) ? ' is-late' : ''}">${planLate(c) ? `逾期 ${-planLeft(c)} 天` : planDay(due)}</span>` : '<span class="xb-d fp-none">未排期</span>';
  return `<li class="xb-card is-${c.status}${planLate(c) ? ' is-late' : ''}${wkMovable(c) ? ' can-move' : ''}" data-xb="${c.id}" role="button" tabindex="0" data-action="view-plan-card" data-id="${c.id}" aria-label="${esc(planTitle(c))}">
    <span class="xb-t">${planGlyph(c)}<strong>${esc(c.title)}</strong></span>
    <span class="xb-sub"><span>${esc(parent ? parent.title : planPhaseTitle(c))}</span>${c.unit ? `<span>${esc(c.unit)}</span>` : ''}${planRuleBadge(c)}</span>
    <span class="xb-foot">${planWho(c.owner_id,true)}<span class="grow"></span>${c.blockers ? `<span class="xs-m is-bad" title="有 ${c.blockers} 个卡点没解决">${icon('alert')}<b>${c.blockers}</b></span>` : ''}${tasks.length ? `<span class="xs-m" title="任务：已完成 ${tasks.filter(t=>t.status==='done').length}，一共 ${tasks.length}">${icon('task')}<b>${tasks.filter(t=>t.status==='done').length}/${tasks.length}</b></span>` : ''}${when}</span></li>`;
}
function wkBoard(p){
  const leafs = wkLeafs(p.id);
  if(!leafs.length) return wkNoHit();
  const order = (a,b) => String(planDue(a) || '9').localeCompare(String(planDue(b) || '9')) || a.seq-b.seq || a.id-b.id;
  return `<div class="xb" role="list">${WK_COLS.map(([key,label])=>{
    const list = leafs.filter(c=>wkCol(c)===key).sort(key==='done' ? (a,b)=>String(b.actual_end || '').localeCompare(String(a.actual_end || '')) : order);
    return `<section class="xb-col" data-xb-col="${key}" role="listitem" aria-label="${label}"><header><span class="xb-dot is-${key}" aria-hidden="true"></span><h3>${label}</h3><b>${list.length}</b></header><ul>${list.map(wkBoardCard).join('') || `<li class="xb-none">${key==='review' ? '提交校对的步骤在这里等审批' : '没有步骤'}</li>`}</ul></section>`;
  }).join('')}</div><p class="xs-hint">${icon('grip')}<span>拖一张卡片到「进行中」或「已完成」就是开始、完成。需要审批的步骤在卡片里提交。</span></p>`;
}
async function wkBoardDrop(id,col){
  const c = planOf(id);
  if(!c || wkCol(c)===col) return;
  if(!wkMovable(c) || col==='review'){showToast(c.mode==='approval' ? '需要审批的步骤请打开卡片提交校对。' : planSheetsLeft(c) ? '这一步由图纸盖章收尾，不能手动改状态。' : '这张卡片现在不能拖动。',true);return;}
  const from = wkCol(c);
  if(col==='todo'){showToast('已经开始的步骤不能退回待开始；做错了请点撤销。',true);return;}
  const action = col==='done' ? 'done' : from==='done' ? 'reopen' : 'start';
  await planAct(id,action,{},'');
}

/* ---- 流程：步骤的先后。点一个节点，下面展开的和表格里是同一块。 ---- */
function wkFlowNode(c,reached){
  // 第五十七版：每个步骤下面都可以分出分支。分支画成从步骤往下伸出去的枝，一枝一件事，各有负责人和日期。
  const span = planSpan(c), kids = planBranchy(c) ? planKids(c.id) : [], sel = wk.flowSel===c.id;
  const owner = kids.length ? planFaces(kids) : planWho(c.owner_id,true);
  const date = c.status==='skipped' ? '<span class="fp-none">本项目不需要</span>' : c.status==='done' && c.actual_end ? `<span class="fp-range"><span>${planDay(c.actual_end)}</span><span>完成</span></span>` : planRange(span.start,span.due);
  const twig = k => {
    const m = k.owner_id!=null ? member(k.owner_id) : null, when = k.status==='done' ? planDay(k.actual_end) : planDay(k.due_at);
    return `<li class="xf-twig"><button type="button" class="xf-kid is-${k.status}${planLate(k) ? ' is-late' : ''}${wk.flowSel===k.id ? ' is-sel' : ''}${wkFiltered() && !wkHit(k) ? ' is-dim' : ''}" data-action="view-wx-pick" data-id="${k.id}" aria-pressed="${wk.flowSel===k.id}" title="${esc(planTitle(k))}"><span class="xf-kid-t">${planGlyph(k)}<strong>${esc(k.title)}</strong></span>${k.unit ? `<small>${esc(k.unit)}</small>` : ''}<span class="xf-kid-m">${m ? `<span class="xf-face" title="${esc(m.name)}">${avatar(m)}</span><span class="xf-who">${esc(m.name)}</span>` : `<span class="xf-who fp-none">${wkT('未指定')}</span>`}<em>${when || ''}</em></span></button></li>`;
  };
  const canAdd = planBranchy(c) && c.can_manage && planProjectOpen(c) && (kids.length ? c.status!=='skipped' : planOpen(c));
  const add = canAdd ? `<li class="xf-twig is-add"><button type="button" class="xf-add" data-action="view-plan-add" data-id="${c.id}" title="把这一步分成几件并行的事，例如几种图纸">${icon('plus')}<span>添加分支</span></button></li>` : '';
  const sub = kids.length || add ? `<ul class="xf-tree" aria-label="${esc(planT(c.title))}：${wkT('分支')}">${kids.map(twig).join('')}${add}</ul>` : '';
  const count = kids.length ? `<span class="fp-count">${kids.filter(planClosed).length}/${kids.length}</span>` : '';
  const quietState = ['todo','done','skipped'].includes(c.status) && !planLate(c);
  const dim = wkFiltered() && !(kids.length ? kids.some(wkHit) : wkHit(c));
  return `<li class="fp-node is-${c.status}${planLate(c) ? ' is-late' : ''}${reached ? ' is-reached' : ''}${kids.length ? ' is-group' : ''}${sel ? ' is-sel' : ''}${dim ? ' is-dim' : ''}">
    <div class="fp-node-card" role="button" tabindex="0" data-action="view-wx-pick" data-id="${c.id}" aria-pressed="${sel}" aria-label="${esc(planTitle(c))}">
      <span class="fp-node-top">${planGlyph(c)}<strong>${esc(c.title)}</strong><span class="fp-node-w" title="占本阶段的比重">${c.weight}%</span></span>
      <span class="fp-node-who">${owner}${count}</span>
      <span class="fp-node-date">${date}</span>
      <span class="fp-node-foot">${quietState ? '' : planTag(c)}${planWaiting(c) || planCountdown(c)}${planRuleBadge(c)}<span class="xs-meta">${wkMeta(c)}</span></span>
    </div>${sub}
  </li>`;
}
function wkFlow(p){
  let before = true, side = 0;
  const lanes = planPhases(p.id).map((ph,i)=>{
    const cards = planTop(p.id,ph.key), pct = planPhasePct(p.id,ph.key), entered = before;
    // 按专业的流程里，各专业是并行的：每条道都从「项目启动」接出来，不互相等。
    const parallel = (state.plan_flows?.[p.id]?.templates || []).length && ph.key!=='kickoff';
    let reach = parallel ? planTop(p.id,'kickoff').every(planClosed) : before;
    const nodes = cards.map(c=>{const html = wkFlowNode(c,reach);reach = reach && planClosed(c);return html;}).join('');
    if(!parallel) before = reach;
    // 第二条起的并行道不画接续箭头：它不是等上一条道做完才开始。
    const par = parallel && side++ > 0;
    const sel = wk.flowSel!=null ? planOf(wk.flowSel) : null, here = sel && sel.project_id===p.id && sel.phase===ph.key;
    const panel = here ? `<div class="xd xd-flow" data-xd="${sel.id}">${wkPanel(sel)}</div>` : '';
    return `<section class="fp-lane${entered || parallel ? ' is-reached' : ''}${par ? ' is-par' : ''}" aria-label="${esc(ph.title)}"><header class="fp-lane-head"><span class="fp-ph-no">${i+1}</span><h3>${esc(ph.title)}</h3><span class="fp-ph-share">占项目 ${ph.share}%</span>${par ? '<span class="fp-ph-share xd-par">和上一阶段同时进行</span>' : ''}<span class="grow"></span>${pctBar(pct,'fp-ph-bar')}<b class="fp-phase-pct">${pct}%</b></header><div class="fp-lane-body"><ol class="fp-nodes">${nodes}</ol></div>${here ? `<div class="xd-flowbox"><p class="xd-flow-of">${planGlyph(sel)}<strong>${esc(planTitle(sel))}</strong><button type="button" class="button icon compact" data-action="view-wx-pick" data-id="${sel.id}" aria-label="收起" title="收起">${icon('close')}</button></p>${panel}</div>` : ''}</section>`;
  }).join('');
  const legend = `<p class="fp-legend"><span><i class="fp-lg-line is-reached"></i>前一步已结束</span><span><i class="fp-lg-line"></i>还没到</span><span><i class="st-ico blue"></i>进行中</span><span><i class="st-ico green"></i>已完成</span><span><i class="st-ico red"></i>逾期</span></p>`;
  return `<section class="fp-flow" aria-label="流程">${lanes}${legend}</section>`;
}

/* ---- 甘特图：一行一个步骤，浅色条是计划，下面细线是实际。拖条改日期，拖两头改开始或完成。 ---- */
function wkZoom(){const z = typeof uiPref==='function' ? uiPref('ganttZoom') : '';return z==='week' ? 'week' : 'day';}
function wkGanttRange(p,rows){
  const today = todayDate(), dates = [today];
  for(const c of rows){const s = planSpan(c);dates.push(s.start,s.due,c.actual_start,c.actual_end);}
  if(p.due_at) dates.push(String(p.due_at).slice(0,10));
  const known = dates.filter(Boolean).sort();
  let min = addDays(dayOf(known[0]),-7), max = addDays(dayOf(known.at(-1)),21);
  min = addDays(min,-((min.getDay()+6)%7));       // 从周一开始
  max = addDays(max,(7-max.getDay())%7);
  return {min,max,days:dayGap(min,max)+1};
}
function wkGantt(p){
  const shown = wkShown(p.id);
  if(!shown.length) return wkNoHit();
  const rows = shown.flatMap(({c,kids})=>[c,...kids]), zoom = wkZoom(), W = zoom==='week' ? 12 : 26;
  const {min,days} = wkGanttRange(p,rows), today = dayOf(todayDate()), width = days*W;
  const x = value => dayGap(min,dayOf(value))*W;
  let months = '', ticks = '';
  for(let i = 0; i < days;){
    const d = addDays(min,i), end = new Date(d.getFullYear(),d.getMonth()+1,1), n = Math.min(days-i,dayGap(d,end));
    months += `<span style="left:${i*W}px;width:${n*W}px"><b>${n*W > 70 ? wkMonthName(dayKey(d).slice(0,7)) : ''}</b></span>`;
    i += n;
  }
  for(let i = 0; i < days; i++){
    const d = addDays(min,i), weekend = d.getDay()===0 || d.getDay()===6;
    if(zoom==='day') ticks += `<i class="${weekend ? 'is-off' : ''}${dayGap(d,today)===0 ? ' is-today' : ''}" style="left:${i*W}px;width:${W}px">${d.getDate()}</i>`;
    else if(d.getDay()===1) ticks += `<i style="left:${i*W}px;width:${7*W}px">${d.getDate()}</i>`;
  }
  const shift = uiPref('ganttShift')!==false;
  const line = (c,sub) => {
    const s = planSpan(c), grouped = planGrouped(c), can = wkEditable(c);
    const tone = c.status==='done' ? 'done' : c.status==='skipped' ? 'skip' : planLate(c) ? 'late' : c.status==='todo' ? 'plan' : 'run';
    const from = s.start || s.due, to = s.due || s.start;
    const tip = from ? `${planTitle(c)} · ${wkT(`计划 ${from} 至 ${to}`)}` : planTitle(c);
    const bar = !from ? (can ? `<button type="button" class="wg-set" style="left:${x(todayDate())+4}px" data-action="view-plan-edit" data-id="${c.id}">${icon('plus')}<span>排日期</span></button>` : '')
      : `<div class="wg-bar ${tone}${grouped ? ' is-sum' : ''}${can ? ' can-drag' : ''}" style="left:${x(from)}px;width:${(dayGap(dayOf(from),dayOf(to))+1)*W}px" data-wg="${c.id}" data-from="${from}" data-to="${to}" title="${esc(tip)}">${can ? '<i class="wg-h l" data-wg-h="l"></i>' : ''}<span class="wg-bar-t">${(dayGap(dayOf(from),dayOf(to))+1)*W > 90 ? esc(c.title) : ''}</span>${can ? '<i class="wg-h r" data-wg-h="r"></i>' : ''}</div>`;
    const realTo = c.actual_end || (c.actual_start && planOpen(c) ? todayDate() : '');
    const real = c.actual_start && realTo && c.status!=='skipped' && !grouped ? `<i class="wg-real ${tone}" style="left:${x(c.actual_start)}px;width:${(dayGap(dayOf(c.actual_start),dayOf(realTo))+1)*W}px" title="实际 ${c.actual_start} 至 ${c.actual_end || todayDate()}"></i>` : '';
    const m = c.owner_id!=null ? member(c.owner_id) : null;
    return `<li class="wg-row${sub ? ' is-sub' : ''} is-${c.status}"><div class="wg-name" role="button" tabindex="0" data-action="view-plan-card" data-id="${c.id}" title="${esc(planTitle(c))}">${planGlyph(c)}<span class="wg-t">${esc(c.title)}</span>${m ? `<span class="wg-face" title="${esc(m.name)}">${avatar(m)}</span>` : ''}</div><div class="wg-track" style="width:${width}px">${bar}${real}</div></li>`;
  };
  const body = planPhases(p.id).map(ph=>{
    const list = shown.filter(v=>v.c.phase===ph.key);
    if(!list.length) return '';
    return `<li class="wg-ph"><div class="wg-name"><strong>${esc(ph.title)}</strong></div><div class="wg-track" style="width:${width}px"></div></li>${list.map(({c,kids})=>line(c,false)+kids.map(k=>line(k,true)).join('')).join('')}`;
  }).join('');
  const due = p.due_at ? `<i class="wg-due" style="left:${x(String(p.due_at).slice(0,10))+W}px" aria-hidden="true"><b>截止日期</b></i>` : '';
  const grid = zoom==='day' ? `background-image:linear-gradient(90deg,var(--wg-off) 0,var(--wg-off) ${2*W}px,transparent ${2*W}px),linear-gradient(90deg,var(--ln-E4E5E7) 1px,transparent 1px);background-size:${7*W}px 100%,${W}px 100%;background-position:${5*W}px 0,0 0`
    : `background-image:linear-gradient(90deg,var(--ln-E4E5E7) 1px,transparent 1px);background-size:${7*W}px 100%`;
  const tools = `<div class="wg-tools"><div class="seg" role="group" aria-label="刻度">${[['day','按天'],['week','按周']].map(([k,l])=>`<button type="button" data-action="view-wx-zoom" data-id="${k}" aria-pressed="${zoom===k}">${l}</button>`).join('')}</div><button type="button" class="button compact" data-action="view-wx-today">${icon('calendar')}<span>回到今天</span></button>${wkManager(p.id) ? `<label class="xs-tog" title="把一个步骤的完成日期往后拖时，后面还没开始的步骤一起顺延同样的天数"><input type="checkbox" data-wx-shift${shift ? ' checked' : ''}><span>后面的步骤一起顺延</span></label>` : ''}<span class="grow"></span><div class="gt-legend is-dots wg-legend" aria-label="图例"><span class="wg-key"><i class="wg-smp is-plan"></i>计划日期</span><span class="wg-key"><i class="wg-smp is-real"></i>实际日期</span><span class="wg-sep" aria-hidden="true"></span>${[['plan','待开始'],['run','进行中'],['done','已完成'],['late','已逾期']].map(([tone,label])=>`<span><i class="${tone}"></i>${label}</span>`).join('')}</div></div>`;
  requestAnimationFrame(wkGanttPlace);
  return `${tools}<div class="wg" data-w="${W}" data-min="${dayKey(min)}"><div class="wg-scroll" tabindex="0" role="region" aria-label="甘特图"><div class="wg-box" style="--wg-w:${width}px">
    <div class="wg-head"><div class="wg-name"><span>步骤</span></div><div class="wg-track" style="width:${width}px"><span class="wg-months">${months}</span><span class="wg-ticks">${ticks}</span></div></div>
    <ul class="wg-list" style="--wg-grid:1">${body}</ul>
    <div class="wg-over" aria-hidden="true"><div class="wg-name"></div><div class="wg-track" style="width:${width}px;${grid}"><i class="wg-now" style="left:${x(todayDate())+W/2}px"><b>今天</b></i>${due}</div></div>
  </div></div></div><p class="xs-hint">${icon('grip')}<span>拖动条改日期，拖两头改开始或完成；已经开始的步骤改期要写原因。</span></p>`;
}
function wkGanttPlace(force){
  const box = document.querySelector('.wg-scroll'), wg = box?.closest('.wg');
  if(!box) return;
  const key = `${viewState.pid}:${wg.dataset.w}`;
  if(force!==true && wk.ganttAt?.key===key){box.scrollLeft = wk.ganttAt.left;return;}
  const W = Number(wg.dataset.w), left = Math.max(0,dayGap(dayOf(wg.dataset.min),dayOf(todayDate()))*W-140);
  box.scrollLeft = left;
  wk.ganttAt = {key,left};
}
function wkShiftKey(day,n){return dayKey(addDays(dayOf(day),n));}
async function wkGanttCommit(id,start,due){
  const c = planOf(id);
  if(!c || (start===c.start_at && due===c.due_at)) return;
  const replan = Boolean(c.due_at) && due!==c.due_at && (c.status!=='todo' || c.due_at < todayDate());
  if(replan){
    // 已经开始或过了原定日期：改期要写原因，打开对话框，把拖出来的日期先填好。
    planEditOpen(id);
    const form = dialog.querySelector('form');
    form.elements.start_at.value = start;form.elements.due_at.value = due;
    form.elements.due_at.dispatchEvent(new Event('input',{bubbles:true}));
    form.querySelector('.fp-reason input')?.focus();
    render();
    return;
  }
  const body = {start_at:start,due_at:due};
  if(c.can_lead && c.due_at && due > c.due_at && uiPref('ganttShift')!==false && planLaterTodo(c).length) body.shift = true;
  try{
    const saved = await api(`plan/${encodeURIComponent(id)}`,{method:'PATCH',body});
    await planReload();
    render();
    if(saved?.shifted) showToast(`计划已更新，后面 ${saved.shifted} 个步骤已顺延`);
  }catch(error){showToast(error.message,true);render();}
}

/* ---- 表格里改一格 ---- */
function wkRepaint(){
  const active = document.activeElement, key = active?.dataset?.xsKey, value = active?.value, typing = active?.matches?.('input.xs-rmk,input.xs-n');
  const box = document.querySelector('.xs-scroll'), left = box?.scrollLeft || 0, top = window.scrollY;
  refreshViews();
  const again = document.querySelector('.xs-scroll');
  if(again) again.scrollLeft = left;
  window.scrollTo({top});
  if(key){
    const el = document.querySelector(`[data-xs-key="${CSS.escape(key)}"]`);
    if(el){el.focus({preventScroll:true});if(typing && value!==el.value) el.value = value;}
  }
}
async function wkCellSave(el){
  const c = planOf(el.dataset.id), name = el.dataset.xs;
  if(!c) return;
  let value = el.value;
  if(name==='status'){
    if(value===c.status) return;
    if(value==='submit'){el.value = c.status;planSubmitOpen(c.id);return;}
    const action = value==='done' ? 'done' : value==='todo' ? '' : c.status==='done' ? 'reopen' : 'start';
    if(!action){wkRepaint();return;}
    try{await api(`plan/${encodeURIComponent(c.id)}/action`,{method:'POST',body:{action}});await planReload();}catch(error){showToast(error.message,true);}
    if(value==='done' && typeof fxCheerHere==='function') try{fxCheerHere();}catch{/* 彩纸只是点缀 */}
    wkRepaint();
    return;
  }
  const body = {};
  if(name==='owner_id'){value = Number(value) || null;if(value===(c.owner_id ?? null)) return;body.owner_id = value;}
  else if(name==='hours'){value = Number(value) || 0;if(value===(c.hours || 0)) return;body.hours = value;}
  else if(name==='revisions'){value = Math.round(Number(value) || 0);if(value===(c.revisions || 0)) return;body.revisions = value;}
  else if(name==='remark'){value = value.trim();if(value===(c.remark || '')) return;body.remark = value;}
  else{
    if(value===(c[name] || '')) return;
    const start = name==='start_at' ? value : c.start_at, due = name==='due_at' ? value : c.due_at;
    if(start && due && start > due){
      // 开始拖到完成后面（或反过来）：另一头跟着走，保住原来的工期。
      const span = c.start_at && c.due_at ? dayGap(dayOf(c.start_at),dayOf(c.due_at)) : 0;
      if(name==='start_at'){body.start_at = value;body.due_at = wkShiftKey(value,span);}
      else{showToast('计划完成日期不能早于计划开始日期。',true);wkRepaint();return;}
    }else body[name] = value;
    const newDue = body.due_at ?? c.due_at;
    if(Boolean(c.due_at) && newDue!==c.due_at && (c.status!=='todo' || c.due_at < todayDate())){wkGanttCommit(c.id,body.start_at ?? c.start_at,newDue);return;}
  }
  try{await api(`plan/${encodeURIComponent(c.id)}`,{method:'PATCH',body});await planReload();}catch(error){showToast(error.message,true);}
  wkRepaint();
}

/* ---- 对话框：报卡点、按交底日期排期 ---- */
function wkBlockerOpen(pid,cardId=''){
  const groups = planPhases(pid).map(ph=>{
    const opts = planTop(pid,ph.key).flatMap(c=>[c,...(planBranchy(c) ? planKids(c.id) : [])]).filter(c=>planOpen(c)).map(c=>option(c.id,c.parent_id!=null ? `${planT(planOf(c.parent_id).title)}：${planTitle(c)}` : planTitle(c),cardId)).join('');
    return opts ? `<optgroup label="${esc(wkT(ph.title))}">${opts}</optgroup>` : '';
  }).join('');
  if(!groups){showToast('所有步骤都已结束，没有可以挂卡点的步骤。',true);return;}
  const content = `<p class="fp-form-tip">卡点会出现在计划上面、项目卡片和「卡点」页，直到有人标为已解决。</p>${selectField('card','卡在哪一步',`${option('','选择步骤',cardId)}${groups}`,true)}<div class="field"><label for="field-body">什么事卡住了 <span class="muted" aria-hidden="true">*</span></label><textarea id="field-body" name="body" rows="3" maxlength="500" required placeholder="例如：客户还没返回保护定值单，二次图收不了口。"></textarea></div>`;
  openDialog('报卡点',content,{form:'wk-blocker',id:pid,footer:`${btn('取消','close')}<button type="submit" class="button primary">记下卡点</button>`});
}
function wkLayoutOpen(pid){
  const p = project(pid), has = planCards(pid).some(c=>c.start_at || c.due_at);
  const content = `<p class="fp-form-tip">每个步骤按流程里的标准工期，从交底日期往后排（只算工作日）。已经开始或做完的步骤不动。</p>${field('kickoff_at','交底日期',p.kickoff_at || todayDate(),{type:'date',required:true})}${has ? `<label class="fp-check"><input type="checkbox" name="only_empty" checked><span>只填还没有日期的步骤，已经排好的不动</span></label>` : ''}`;
  openDialog('按交底日期排期',content,{form:'wk-layout',id:pid,footer:`${btn('取消','close')}<button type="submit" class="button primary">排期</button>`});
}
async function wkSubmitForm(form,kind){
  const id = form.dataset.id, data = new FormData(form), error = form.querySelector('.form-error'), submit = form.querySelector('[type=submit]');
  const value = name => String(data.get(name) || '').trim();
  error.hidden = true;submit.disabled = true;
  try{
    let message = '';
    if(kind==='blocker'){
      if(!value('card')) throw new Error('请选择卡在哪一步。');
      if(!value('body')) throw new Error('请写明什么事卡住了。');
      await api(`plan/${encodeURIComponent(value('card'))}/notes`,{method:'POST',body:{body:value('body'),blocker:true}});
      message = '已记为卡点';
    }else if(kind==='layout'){
      const saved = await api(`projects/${encodeURIComponent(id)}/plan-layout`,{method:'POST',body:{kickoff_at:value('kickoff_at'),only_empty:Boolean(data.get('only_empty'))}});
      message = saved.moved ? `已排好 ${saved.moved} 个步骤的日期` : '没有需要调整的步骤';
    }else if(typeof wkSubmitMore==='function' && await wkSubmitMore(form,kind,value,data)) return;
    await planReload();
    closeDialog();
    render();
    if(message) showToast(message);
  }catch(problem){
    error.textContent = problem.message;error.hidden = false;
  }finally{
    if(submit.isConnected) submit.disabled = false;
  }
}

/* ---- 点击 ---- */
function wkViewAction(button,name,id){
  const pid = viewState.pid;
  switch(name){
    case 'view': viewState.planView = id;if(typeof uiPrefSet==='function') uiPrefSet('planView',id);render();return true;
    case 'open': {const key = Number(id);if(wk.open.has(key)) wk.open.delete(key);else wk.open.add(key);wkRepaint();return true;}
    case 'pick': {const key = Number(id);wk.flowSel = wk.flowSel===key ? null : key;render();if(wk.flowSel!=null) document.querySelector('.xd-flowbox')?.scrollIntoView({block:'nearest',behavior:'smooth'});return true;}
    case 'jump': {
      // 从卡点跳到它挂着的步骤：切到表格，展开那一行。
      const c = planOf(id);
      if(!c) return true;
      Object.assign(wkF(c.project_id),{who:'',month:'',open:false});
      const go = () => {
        viewState.planView = 'sheet';viewState.ptab = 'plan';wk.open.add(c.id);if(c.parent_id!=null) wk.open.delete(c.parent_id);
        render();
        document.querySelector(`tr[data-card="${c.id}"]`)?.scrollIntoView({block:'center',behavior:'smooth'});
      };
      // 从任务弹窗或别的页面点过来：先关弹窗、换到这个项目，再展开那一行。
      if(dialog.open) closeDialog();
      const here = `#projects/project/${c.project_id}`;
      if(location.hash!==here){location.hash = here;setTimeout(go,60);}else go();
      return true;
    }
    case 'clear': Object.assign(wk.f || {},{who:'',month:'',open:false});render();return true;
    case 'blocker': wkBlockerOpen(Number(id) || pid);return true;
    case 'layout': wkLayoutOpen(Number(id));return true;
    case 'editflow': planFlowOpen(id);return true;
    case 'hours': uiPrefSet('planHours',!wkHoursOn(Number(id)));render();return true;
    case 'zoom': uiPrefSet('ganttZoom',id);wk.ganttAt = null;render();return true;
    case 'today': wkGanttPlace(true);return true;
    case 'newtask': {
      const c = planOf(id);
      if(!c) return true;
      wk.taskStep = c.id;
      taskForm(null,c.project_id,{due:planDue(c) || '',type:''});
      return true;
    }
    default: return typeof wkMoreAction==='function' ? wkMoreAction(button,name,id) : false;
  }
}
document.addEventListener('change',event=>{
  const el = event.target;
  // 用键盘输年份时，浏览器在打第一位数字时就报「改了」（0002 年）。年份没打完不保存，等打完再存。
  if(el.matches?.('input[type=date][data-xs]') && el.value && el.value < '2000-01-01') return;
  if(el.matches?.('[data-xs]')){wkCellSave(el);return;}
  if(el.matches?.('[data-wx-f]')){const f = wk.f;if(!f) return;f[el.dataset.wxF] = el.type==='checkbox' ? el.checked : el.value;render();return;}
  if(el.matches?.('[data-wx-shift]')){uiPrefSet('ganttShift',el.checked);return;}
  if(el.matches?.('[data-wx-check]')){
    const c = planOf(el.dataset.id);
    if(!c) return;
    const ticks = new Set(wkChecks(c));
    if(el.checked) ticks.add(Number(el.dataset.wxCheck));else ticks.delete(Number(el.dataset.wxCheck));
    wk.raw(`plan/${encodeURIComponent(c.id)}`,{method:'PATCH',body:{checks:[...ticks]}}).then(async()=>{await planReload();wkPanelPaint(c.id);}).catch(error=>{showToast(error.message,true);wkPanelPaint(c.id);});
  }
});
document.addEventListener('keydown',event=>{
  const el = event.target;
  if(!el.matches?.('input[data-xs]')) return;
  if(event.key==='Enter'){event.preventDefault();el.blur();}
  if(event.key==='Escape'){const c = planOf(el.dataset.id);if(c){el.value = c[el.dataset.xs] || '';el.blur();}}
});

/* ---- 拖动：看板的卡片和甘特图的条用同一套指针事件（不用浏览器自带的拖放，触屏和桌面端一致） ---- */
document.addEventListener('pointerdown',event=>{
  if(event.button!==0) return;
  const bar = event.target.closest?.('.wg-bar.can-drag');
  if(bar){
    const wg = bar.closest('.wg');
    wk.drag = {kind:'bar',id:bar.dataset.wg,el:bar,mode:event.target.dataset.wgH || 'm',x:event.clientX,W:Number(wg.dataset.w),left:parseFloat(bar.style.left),width:parseFloat(bar.style.width),from:bar.dataset.from,to:bar.dataset.to,days:0,on:false};
    event.preventDefault();
    return;
  }
  const card = event.target.closest?.('.xb-card.can-move');
  if(card) wk.drag = {kind:'card',id:card.dataset.xb,el:card,x:event.clientX,y:event.clientY,on:false};
});
document.addEventListener('pointermove',event=>{
  const d = wk.drag;
  if(!d) return;
  if(d.kind==='bar'){
    const dx = event.clientX-d.x;
    if(!d.on && Math.abs(dx) < 4) return;
    d.on = true;d.el.classList.add('is-drag');document.body.classList.add('wg-dragging');
    let days = Math.round(dx/d.W);
    const len = Math.round(d.width/d.W);
    if(d.mode==='l') days = Math.min(days,len-1);
    if(d.mode==='r') days = Math.max(days,1-len);
    d.days = days;
    const start = d.mode==='r' ? d.from : wkShiftKey(d.from,days), due = d.mode==='l' ? d.to : wkShiftKey(d.to,days);
    d.el.style.left = `${d.left+(d.mode==='r' ? 0 : days*d.W)}px`;
    d.el.style.width = `${d.width+(d.mode==='m' ? 0 : d.mode==='l' ? -days*d.W : days*d.W)}px`;
    let tip = d.el.querySelector('.wg-tip');
    if(!tip){tip = document.createElement('b');tip.className = 'wg-tip';d.el.append(tip);}
    tip.textContent = `${start.slice(5)} – ${due.slice(5)}`;
    d.start = start;d.due = due;
    return;
  }
  if(!d.on){
    if(Math.hypot(event.clientX-d.x,event.clientY-d.y) < 6) return;
    const r = d.el.getBoundingClientRect();
    d.on = true;d.dx = d.x-r.left;d.dy = d.y-r.top;
    d.ghost = d.el.cloneNode(true);
    d.ghost.classList.add('xb-ghost');
    d.ghost.style.cssText = `width:${r.width}px;left:${r.left}px;top:${r.top}px`;
    document.body.append(d.ghost);
    d.el.classList.add('is-drag');document.body.classList.add('xb-dragging');
  }
  event.preventDefault();
  d.ghost.style.transform = `translate(${event.clientX-d.x}px,${event.clientY-d.y}px)`;
  // 落在哪一栏只看横向位置：栏有长有短，拖到短的那一栏下面的空白处也算数。
  const col = [...document.querySelectorAll('.xb-col')].find(el=>{const r = el.getBoundingClientRect();return event.clientX >= r.left && event.clientX <= r.right;});
  for(const other of document.querySelectorAll('.xb-col.is-over')) if(other!==col) other.classList.remove('is-over');
  col?.classList.add('is-over');
  d.col = col?.dataset.xbCol || '';
});
function wkDragEnd(cancel){
  const d = wk.drag;
  wk.drag = null;
  if(!d) return;
  document.body.classList.remove('wg-dragging','xb-dragging');
  d.ghost?.remove();
  d.el.classList.remove('is-drag');
  for(const col of document.querySelectorAll('.xb-col.is-over')) col.classList.remove('is-over');
  if(!d.on) return;
  wk.dragged = true;setTimeout(()=>{wk.dragged = false;},60);
  if(d.kind==='bar'){
    const box = document.querySelector('.wg-scroll');
    if(box) wk.ganttAt = {key:`${viewState.pid}:${d.W}`,left:box.scrollLeft};
    if(cancel || !d.days){render();return;}
    wkGanttCommit(d.id,d.start,d.due);
  }else if(!cancel && d.col) wkBoardDrop(d.id,d.col);
}
document.addEventListener('pointerup',()=>wkDragEnd(false));
document.addEventListener('pointercancel',()=>wkDragEnd(true));
document.addEventListener('click',event=>{
  // 拖完松手会带出一次点击：不让它再去打开卡片。
  if(wk.dragged && event.target.closest?.('.xb-card,.wg-bar')){event.preventDefault();event.stopPropagation();}
},true);
document.addEventListener('scroll',event=>{
  const box = event.target;
  if(box.classList?.contains('wg-scroll') && !wk.drag) wk.ganttAt = {key:`${viewState.pid}:${box.closest('.wg').dataset.w}`,left:box.scrollLeft};
},true);

/* 弹窗里的卡片重画时，页面上展开着的同一个步骤也跟着重画。 */
(function wkPaintHook(){
  const paint0 = planCardPaint, load0 = planLoad;
  planCardPaint = function(id){paint0(id);wkPanelPaint(id);};
  planLoad = async function(id,quietly=false){
    await load0(id,quietly);
    wkPanelPaint(id);
  };
})();

/* ---------- 「项目」下面的进度表、人员（第五十六版重写） ----------
   进度表原来只有一张很宽的表，颜色多、格子小，而且按专业排计划的项目对不上标准流程的列。现在两种看法：
   · 时间线（默认）：一行一个项目，一条是一个阶段或一个专业，填色是做完的比例；谁晚了、哪个月扎堆，一眼看出来。
   · 步骤表：按流程分组，每组的列就是这种流程自己的步骤；只有逾期的格子有底色。
   人员原来是每个人一大段清单，要一直往下滚。现在一人一行：手上几件、逾期几件、往后六周每周压几件；点开才看清单。
   筛选多了专业和月份，对时间线、步骤表、人员都生效。 */
Object.assign(planState,{mode:'',month:'',disc:''});
wk.whoOpen = new Set();
function planHit(c){
  const f = planState;
  if(f.owner && String(c.owner_id)!==f.owner) return false;
  if(f.disc && wkCardDisc(c)!==f.disc && wkDiscOf(c.owner_id!=null ? member(c.owner_id) : null)!==f.disc) return false;
  if(f.month){
    const s = planSpan(c), a = String(s.start || s.due || '').slice(0,7), b = String(s.due || s.start || '').slice(0,7);
    if(!a || a > f.month || b < f.month) return false;
  }
  if(f.flag && !planFlagHit(c,f.flag)) return false;
  if(f.q){const p = project(c.project_id);if(!matches(f.q,c.title,planT(c.title),c.unit,p?.name || '',p?.code || '',memberName(c.owner_id),c.discipline)) return false;}
  return true;
}
function wkPortfolioFiltered(){const f = planState;return Boolean(f.owner || f.flag || f.q || f.month || f.disc);}
function wkGridMode(){const m = planState.mode || (typeof uiPref==='function' ? uiPref('planGridMode') : '');return m==='grid' ? 'grid' : 'line';}
function planToolbar(){
  const view = planView(), f = planState;
  const owners = [...new Set(planScope().map(c=>c.owner_id).filter(id=>id!=null))].map(member).filter(Boolean).sort((a,b)=>a.name.localeCompare(b.name,'zh-CN'));
  const pick = (key,label,opts) => `<select class="fp-owner-pick" data-wx-pf="${key}" aria-label="${label}">${opts}</select>`;
  const ownerPick = pick('owner','负责人',option('','全部负责人',f.owner)+owners.map(m=>option(m.id,m.name,f.owner)).join(''));
  const discPick = pick('disc','专业',option('','全部专业',f.disc)+PLAN_DISCIPLINES.map(d=>option(d,d,f.disc)).join(''));
  const months = [...new Set(planScope().flatMap(c=>[c.start_at,c.due_at]).filter(Boolean).map(v=>String(v).slice(0,7)))].sort();
  const monthPick = months.length > 1 ? pick('month','月份',option('','全部月份',f.month)+months.map(m=>option(m,wkMonthName(m),f.month)).join('')) : '';
  const search = `<label class="search fp-search">${icon('search')}<input type="search" data-plan-q value="${esc(f.q)}" placeholder="搜索项目、步骤、负责人" aria-label="搜索项目、步骤、负责人" autocomplete="off"></label>`;
  const seg = view==='grid' ? `<div class="seg" role="group" aria-label="显示方式">${[['line','时间线','gantt'],['grid','步骤表','table']].map(([k,l,s])=>`<button type="button" data-action="view-wx-gridmode" data-id="${k}" aria-pressed="${wkGridMode()===k}">${icon(s)}<span>${l}</span></button>`).join('')}</div>`
    : view==='people' ? `<div class="seg" role="group" aria-label="显示方式">${[[false,'列表','list'],[true,'时间线','gantt']].map(([k,l,s])=>`<button type="button" data-action="view-plan-load" data-id="${k ? 1 : ''}" aria-pressed="${planState.load===k}">${icon(s)}<span>${l}</span></button>`).join('')}</div>` : '';
  if(view==='blockers') return `<div class="fp-bar-top">${search}<span class="grow"></span></div>`;
  if(view==='hours') return typeof wkHoursBar==='function' ? wkHoursBar() : '';
  return `<div class="fp-bar-top xg-bar-top">${seg}${search}${ownerPick}${discPick}${monthPick}<span class="grow"></span></div>${planChips()}`;
}
function planView(){return ['grid','people','blockers','hours'].includes(planState.view) ? planState.view : planDefaultView();}
function planBody(){
  const view = planView();
  if(view==='people') return wkPeopleView();
  if(view==='blockers') return planBlockers();
  if(view==='hours') return typeof wkHours==='function' ? wkHours() : '';
  return wkGridMode()==='grid' ? wkGrid() : wkSchedule();
}
function wkFlowMarks(){
  for(const list of document.querySelectorAll('.fp-flow .fp-nodes')){
    let top = null;
    for(const li of list.children){li.classList.toggle('is-rowstart',top!=null && li.offsetTop > top+4);top = li.offsetTop;}
  }
}
{
  // 流程图换行以后，行首那一步的箭头改成短的，不压到阶段的边框。
  const paint = render;
  render = function(){const out = paint.apply(this,arguments);requestAnimationFrame(wkFlowMarks);return out;};
  let timer = 0;
  window.addEventListener('resize',()=>{cancelAnimationFrame(timer);timer = requestAnimationFrame(wkFlowMarks);});
}
function planPaint(){
  requestAnimationFrame(wkFlowMarks);
  const body = document.getElementById('fp-body');
  if(!body) return render();
  const q = document.activeElement?.matches?.('[data-plan-q]');
  body.className = `fp-body is-${planView()}`;
  body.innerHTML = planBody();
  const chips = document.querySelector('.fp-chips');
  if(chips) chips.outerHTML = planChips();
  if(!q){const bar = document.querySelector('.fp-page');if(bar && body.previousElementSibling){/* 筛选条不重画：输入框里正在打的字不丢 */}}
}
function wkPortfolioProjects(){
  let projects = state.projects.filter(p=>p.status!=='closed' && planHas(p.id));
  if(wkPortfolioFiltered()) projects = projects.filter(p=>planCards(p.id).some(c=>planLeaf(c) && planHit(c)));
  const lateOf = p => planCards(p.id).filter(c=>planLeaf(c) && planLate(c)).length;
  return projects.sort((a,b)=>planReady(b.id)-planReady(a.id) || lateOf(b)-lateOf(a) || String(a.due_at || '9').localeCompare(String(b.due_at || '9')) || a.id-b.id);
}
function wkNoProjects(){
  const filtered = wkPortfolioFiltered();
  return quiet('gantt',filtered ? '没有符合条件的步骤' : '还没有进行中的项目',filtered ? '换一个条件，或者清空筛选。' : '新建项目以后，流程的步骤会自动铺好。',filtered ? `<button type="button" class="button" data-action="view-plan-clear">清空筛选</button>` : '');
}
function wkProjectCell(p){
  const late = planCards(p.id).filter(c=>planLeaf(c) && planLate(c)).length, blockers = planCards(p.id).reduce((sum,c)=>sum+(c.blockers || 0),0), ready = planReady(p.id);
  const meta = late ? `<span class="fp-g-late">逾期 ${late} 项</span>` : p.due_at ? `<span class="fp-g-due">${planDay(p.due_at)} 交付</span>` : '';
  return `<div class="fp-g-p xg-p" role="button" tabindex="0" data-action="view-plan-open" data-id="${p.id}">${projectTile(p)}<span class="fp-g-text"><span class="fp-g-name" title="${esc(p.name)} · ${esc(p.code)}">${esc(p.name)}</span><span class="fp-g-sub">${meta}${blockers ? `<span class="fp-g-flag" title="有 ${blockers} 个卡点没解决">${icon('alert')}<b>${blockers}</b></span>` : ''}</span></span>${ready ? `<span class="fp-g-pct"><b>${planPercent(p.id)}%</b></span>` : ''}</div>`;
}
/* 时间线：一行一个项目，一条一个阶段（或专业）。 */
function wkSchedule(){
  const projects = wkPortfolioProjects();
  if(!projects.length) return wkNoProjects();
  const today = dayOf(todayDate()), W = 8, dates = [todayDate()];
  for(const p of projects){for(const c of planCards(p.id)) dates.push(c.start_at,c.due_at);if(p.due_at) dates.push(String(p.due_at).slice(0,10));}
  const known = dates.filter(Boolean).sort();
  let min = dayOf(known[0]), max = dayOf(known.at(-1));
  if(dayGap(min,today) > 90) min = addDays(today,-90);
  if(dayGap(today,max) > 300) max = addDays(today,300);
  if(planState.month){min = dayOf(`${planState.month}-01`);min = addDays(min,-14);max = addDays(min,120);}
  min = addDays(min,-7-((min.getDay()+6)%7));max = addDays(max,21);
  const days = dayGap(min,max)+1, width = days*W, x = v => Math.max(0,Math.min(days,dayGap(min,dayOf(v))))*W;
  let months = '', weeks = '';
  for(let i = 0; i < days;){
    const d = addDays(min,i), end = new Date(d.getFullYear(),d.getMonth()+1,1), n = Math.min(days-i,dayGap(d,end));
    months += `<span style="left:${i*W}px;width:${n*W}px"><b>${n*W > 64 ? wkMonthName(dayKey(d).slice(0,7)) : ''}</b></span>`;
    i += n;
  }
  const nowX = x(todayDate())+W/2;
  // 「今天」的标签放在表头这一行，压到的那一个周日期不写。
  for(let i = 0; i < days; i += 7) weeks += `<i style="left:${i*W}px;width:${7*W}px">${i*W > nowX-44 && i*W < nowX+26 ? '' : addDays(min,i).getDate()}</i>`;
  const rows = projects.map(p=>{
    const phases = planPhases(p.id), ready = planReady(p.id);
    const bars = !ready ? '' : phases.map((ph,i)=>{
      const leafs = planTop(p.id,ph.key).flatMap(c=>planGrouped(c) ? planKids(c.id) : [c]);
      const ds = leafs.flatMap(c=>[c.start_at,c.due_at]).filter(Boolean).sort();
      if(!ds.length) return '';
      const pct = planPhasePct(p.id,ph.key), late = leafs.filter(planLate).length, hit = !wkPortfolioFiltered() || leafs.some(planHit);
      const tone = pct >= 100 ? 'done' : late ? 'late' : leafs.some(c=>c.status!=='todo') ? 'run' : 'plan';
      const left = x(ds[0]), w = Math.max(W*2,x(ds.at(-1))+W-left);
      const tip = `${planT(ph.title)} · ${ds[0]} – ${ds.at(-1)} · ${pct}%${late ? ` · ${wkT(`逾期 ${late} 项`)}` : ''}`;
      return `<button type="button" class="xg-bar ${tone}${hit ? '' : ' is-dim'}" style="left:${left}px;width:${w}px;top:${9+i*26}px" data-action="view-plan-open" data-id="${p.id}" data-view="gantt" title="${esc(tip)}"><i style="width:${pct}%"${pct >= 100 ? ' class="is-full"' : ''}></i><span>${esc(planT(ph.title))}</span>${late ? `<b>${late}</b>` : ''}</button>`;
    }).join('');
    const due = p.due_at ? `<i class="xg-due" style="left:${x(String(p.due_at).slice(0,10))+W/2}px" title="${esc(`${wkT('截止日期')} ${String(p.due_at).slice(0,10)}`)}"></i>` : '';
    const blank = ready ? '' : `<span class="xg-blank"><span class="fp-none">还没有排计划。</span>${planTop(p.id).some(c=>c.can_lead) ? `<button type="button" class="button compact" data-action="view-wx-layout" data-id="${p.id}">${icon('calendar')}<span>按交底日期排期</span></button>` : ''}</span>`;
    return `<li class="xg-row" style="height:${Math.max(56,14+phases.length*26)}px"><div class="xg-name">${wkProjectCell(p)}</div><div class="xg-track" style="width:${width}px">${bars}${due}${blank}</div></li>`;
  }).join('');
  requestAnimationFrame(()=>{const box = document.querySelector('.xg-scroll');if(box && !box.dataset.set){box.dataset.set = '1';box.scrollLeft = Math.max(0,dayGap(min,planState.month ? dayOf(`${planState.month}-01`) : today)*W-120);}wkScheduleLabels();});
  const legend = `<p class="fp-legend xg-legend"><span><i class="xg-lg plan"></i>待开始</span><span><i class="xg-lg run"></i>进行中，填色是做完的比例</span><span><i class="xg-lg done"></i>已完成</span><span><i class="xg-lg late"></i>有逾期，数字是逾期几项</span><span><i class="xg-due"></i>截止日期</span></p>`;
  return `<div class="xg"><div class="xg-scroll" tabindex="0" role="region" aria-label="时间线"><div class="xg-box" style="width:${250+width}px">
    <div class="xg-head"><div class="xg-name"><span>项目</span></div><div class="xg-track" style="width:${width}px"><span class="wg-months">${months}</span><span class="wg-ticks xg-weeks">${weeks}</span><b class="xg-today" style="left:${x(todayDate())+W/2}px">今天</b></div></div>
    <ul class="xg-list" style="background-size:${7*W}px 100%;background-position:250px 0">${rows}</ul>
    <i class="xg-now" style="left:${250+x(todayDate())+W/2}px" aria-hidden="true"></i>
  </div></div></div>${legend}`;
}
// 条的起点滚到窗口外面时，名称跟到看得见的那一段里；剩下的地方写不下就省略，再窄就不写。
function wkScheduleLabels(){
  const box = document.querySelector('.xg-scroll');
  if(!box) return;
  const left = box.scrollLeft;
  for(const bar of box.querySelectorAll('.xg-bar')){
    const label = bar.querySelector('span'), badge = bar.querySelector('b');
    if(!label) continue;
    const dx = Math.max(0,left-bar.offsetLeft), room = bar.offsetWidth-dx-(badge ? badge.offsetWidth+8 : 0);
    label.style.marginLeft = dx ? `${dx}px` : '';
    label.style.visibility = room < 30 ? 'hidden' : '';
  }
}
document.addEventListener('scroll',event=>{
  if(!event.target.classList?.contains('xg-scroll') || wk.xgTick) return;
  wk.xgTick = requestAnimationFrame(()=>{wk.xgTick = 0;wkScheduleLabels();});
},true);
/* 步骤表：按流程分组，每组的列是这种流程自己的步骤。 */
function wkGrid(){
  const projects = wkPortfolioProjects();
  if(!projects.length) return wkNoProjects();
  const groups = new Map();
  for(const p of projects){const key = wkFlowKeys(p.id).join('+');if(!groups.has(key)) groups.set(key,[]);groups.get(key).push(p);}
  const table = (key,list) => {
    const std = wkCompose(key.split('+')), keys = new Set(std.flatMap(ph=>ph.steps.map(s=>s.key)));
    const extraOf = p => planTop(p.id).filter(c=>!keys.has(c.kind)), extra = list.some(p=>extraOf(p).length);
    const n = std.reduce((sum,ph)=>sum+ph.steps.length,0);
    const head = `<thead><tr class="fp-g-ph"><th class="fp-g-proj" rowspan="2" scope="col">项目</th>${std.map(ph=>`<th scope="colgroup" colspan="${ph.steps.length}"><span>${esc(ph.title)}</span></th>`).join('')}${extra ? '<th class="fp-g-x" rowspan="2" scope="col" title="项目在流程以外自己加的步骤"><span>其他步骤</span></th>' : ''}</tr><tr class="fp-g-k">${std.map(ph=>ph.steps.map((s,i)=>`<th scope="col" class="${i ? '' : 'is-first'}"><span>${esc(s.title)}</span></th>`).join('')).join('')}</tr></thead>`;
    const rows = list.map(p=>{
      const top = planTop(p.id), ready = planReady(p.id), more = extraOf(p);
      const blank = `<td class="fp-cell fp-g-blank is-first" colspan="${n+(extra ? 1 : 0)}"><span class="fp-g-blank-in"><span class="fp-none">还没有排计划。</span>${top.some(c=>c.can_lead) ? `<button type="button" class="button compact" data-action="view-wx-layout" data-id="${p.id}">${icon('calendar')}<span>按交底日期排期</span></button>` : ''}</span></td>`;
      const cells = std.map(ph=>ph.steps.map((s,i)=>planCell(top.find(c=>c.kind===s.key),!i)).join('')).join('');
      const other = !extra ? '' : more.length ? `<td class="fp-cell fp-g-x is-first"><button type="button" class="fp-cell-b" data-action="view-plan-open" data-id="${p.id}" data-view="sheet" title="${esc(more.map(c=>planT(c.title)).join('、'))}"><span class="fp-cell-d">${more.some(planLate) ? '<i class="st-ico red" aria-hidden="true"></i>' : more.every(planClosed) ? '<i class="st-ico green" aria-hidden="true"></i>' : more.some(c=>c.status!=='todo') ? '<i class="st-ico blue" aria-hidden="true"></i>' : '<i class="st-ico" aria-hidden="true"></i>'}<span>${more.filter(planClosed).length}/${more.length}</span></span></button></td>` : '<td class="fp-cell fp-g-x is-first is-none"></td>';
      return `<tr><th scope="row" class="fp-g-proj">${wkProjectCell(p)}</th>${ready ? cells+other : blank}</tr>`;
    }).join('');
    const title = key.split('+').map(k=>wkT(wkTemplate(k)?.title || k)).join(' + ');
    return `<section class="xg-group" aria-label="${esc(title)}"><h3><span>${esc(title)}</span><b>${list.length}</b></h3><div class="table-scroll fp-g-scroll" tabindex="0" role="region" aria-label="${esc(title)}"><table class="fp-g xg-t" style="min-width:${230+n*92+(extra ? 64 : 0)}px"><colgroup><col class="fp-col-p">${'<col>'.repeat(n)}${extra ? '<col class="fp-col-x">' : ''}</colgroup>${head}<tbody>${rows}</tbody></table></div></section>`;
  };
  const legend = `<p class="fp-legend"><span><i class="st-ico"></i>待开始，日期是计划完成日</span><span><i class="st-ico blue"></i>进行中</span><span><i class="st-ico green"></i>已完成，日期是实际完成日</span><span><i class="st-ico red"></i>逾期</span><span><i class="fp-skip">${icon('minus')}</i>本项目不需要</span><span><b>3/5</b>分支做完的个数</span></p>`;
  return `<div class="xg-groups">${[...groups].map(([key,list])=>table(key,list)).join('')}</div>${legend}`;
}
/* 人员：一人一行，点开才是清单。 */
function wkPeopleView(){
  const cards = planScope().filter(c=>planLeaf(c) && (planState.done ? true : planOpen(c)) && planHit(c));
  const groups = new Map();
  for(const c of cards){const key = c.owner_id==null ? 'none' : String(c.owner_id);if(!groups.has(key)) groups.set(key,[]);groups.get(key).push(c);}
  const toggle = `<div class="fp-p-bar"><label class="fp-done-tog"><input type="checkbox" data-plan-done${planState.done ? ' checked' : ''}><span>包含已完成的</span></label></div>`;
  if(!groups.size) return `${toggle}${quiet('users','没有符合条件的步骤','换一个条件，或者清空筛选。',wkPortfolioFiltered() ? `<button type="button" class="button" data-action="view-plan-clear">清空筛选</button>` : '')}`;
  const rank = key => key===String(state.user.id) ? -1e6 : key==='none' ? 1e6 : -groups.get(key).filter(planLate).length;
  const keys = [...groups.keys()].sort((a,b)=>rank(a)-rank(b) || memberName(Number(a)).localeCompare(memberName(Number(b)),'zh-CN'));
  if(planState.load) return `${toggle}${planPeopleLine(groups,keys)}`;
  const today = dayOf(todayDate()), monday = addDays(today,-((today.getDay()+6)%7)), WEEKS = 6;
  const weekHead = Array.from({length:WEEKS},(_,i)=>{const d = addDays(monday,i*7);return `<span class="${i ? '' : 'is-now'}">${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}</span>`;}).join('');
  const order = c => planLate(c) ? 0 : planOpen(c) ? 1 : 2;
  const row = key => {
    const list = groups.get(key).sort((a,b)=>order(a)-order(b) || String(planDue(a) || '9').localeCompare(String(planDue(b) || '9')));
    const m = key==='none' ? null : member(Number(key)), open = list.filter(planOpen), late = open.filter(planLate).length, soon = open.filter(c=>!planLate(c) && planSoon(c)).length, isOpen = wk.whoOpen.has(key);
    const load = Array.from({length:WEEKS},(_,i)=>{
      const from = dayKey(addDays(monday,i*7)), to = dayKey(addDays(monday,i*7+6));
      // 逾期没做完的活还压在手上：算在本周。
      const n = open.filter(c=>{const s = planSpan(c), a = s.start || s.due, b = s.due || s.start;if(!a) return false;return (a <= to && b >= from) || (i===0 && planLate(c));}).length;
      return `<span class="xp-w l${n >= 5 ? 3 : n >= 3 ? 2 : n ? 1 : 0}" title="${esc(wkT(`${from.slice(5)} 这一周 ${n} 项`))}">${n || ''}</span>`;
    }).join('');
    const name = m ? `<span class="xp-who">${avatar(m)}<span><strong>${esc(m.name)}</strong><small>${esc(m.team || '')}</small></span></span>` : `<span class="xp-who"><span class="avatar" aria-hidden="true">?</span><span><strong>未指定负责人</strong></span></span>`;
    const next = open.find(c=>planDue(c)), nextText = next ? `<span class="xp-next" title="${esc(planTitle(next))}"><span>${esc(planT(next.title))}</span><em class="${planLate(next) ? 'is-late' : ''}">${planLate(next) ? `逾期 ${-planLeft(next)} 天` : planDay(planDue(next))}</em></span>` : '<span class="xp-next fp-none">没有排了日期的步骤</span>';
    const detail = !isOpen ? '' : `<ul class="fp-list xp-list">${list.map(c=>{
      const p = project(c.project_id), parent = c.parent_id!=null ? planOf(c.parent_id) : null, span = planSpan(c);
      return `<li class="fp-row fp-prow is-${c.status}${planLate(c) ? ' is-late' : ''}" role="button" tabindex="0" data-action="view-plan-card" data-id="${c.id}">
        <span class="fp-c fp-name">${planGlyph(c)}<span class="fp-text"><span class="fp-title"><strong>${esc(c.title)}</strong>${c.unit ? `<span class="fp-in">${esc(c.unit)}</span>` : ''}${parent ? `<span class="fp-in">${esc(parent.title)}</span>` : ''}${planBadges(c)}</span><span class="fp-note"><span>${esc(p?.name || '')}</span><span class="mono">${esc(p?.code || '')}</span></span></span></span>
        <span class="fp-c fp-plan">${planRange(span.start,span.due)}</span>
        <span class="fp-c fp-state">${planTag(c)}${planWaiting(c) || planCountdown(c)}</span>
        <span class="fp-c fp-act">${planNext(c)}${planMenu(c)}</span></li>`;
    }).join('')}</ul>`;
    return `<li class="xp-row${isOpen ? ' is-open' : ''}"><div class="xp-line" role="button" tabindex="0" data-action="view-wx-who" data-id="${key}" aria-expanded="${isOpen}"><span class="xs-x" aria-hidden="true">${icon('chevron')}</span>${name}<span class="xp-n"><b>${open.length}</b></span><span class="xp-n${late ? ' is-late' : ''}"><b>${late || '–'}</b></span><span class="xp-n"><b>${soon || '–'}</b></span><span class="xp-load">${load}</span>${nextText}</div>${detail}</li>`;
  };
  return `${toggle}<div class="xp"><div class="xp-head" aria-hidden="true"><span></span><span>负责人</span><span class="xp-n">未完成</span><span class="xp-n">逾期</span><span class="xp-n">7 天内</span><span class="xp-load">${weekHead}</span><span>最近要交的</span></div><ul class="xp-rows">${keys.map(row).join('')}</ul></div><p class="xs-hint">${icon('users')}<span>六格是往后六周每周压着几项，颜色越深越满；逾期没做完的算在本周。点一行看清单。</span></p>`;
}
// 「全部项目」只留卡片：一行一个项目的比较在「进度表」里，表格那一种看法和它重复，去掉。
function projectsView(){return 'cards';}
function projectViewSwitch(){return '';}
function wkMoreAction(button,name,id){
  switch(name){
    case 'gridmode': planState.mode = id;if(typeof uiPrefSet==='function') uiPrefSet('planGridMode',id);render();return true;
    case 'who': if(wk.whoOpen.has(id)) wk.whoOpen.delete(id);else wk.whoOpen.add(id);planPaint();return true;
    default: return typeof wkMoreAction2==='function' ? wkMoreAction2(button,name,id) : false;
  }
}
document.addEventListener('change',event=>{
  const el = event.target;
  if(el.matches?.('[data-wx-pf]')){planState[el.dataset.wxPf] = el.value;planPaint();}
});

/* ---------- 项目概览最上面：整个阶段进度 ----------
   原来的概览是从任务和图纸看项目，可它们只是流程里的一部分。现在最上面先是流程本身：
   一个阶段（或一个专业）一条道，一个圆点一个步骤，写明现在做到哪一步、谁负责、哪天到期、下一步是什么；
   再往上一行是项目自己的几件事：哪天交底、哪天交付、计划排到哪天（比交付早几天还是晚几天）、标准工时、卡点。
   各阶段的百分比已经在页头，这里不再写；要改东西，点一个圆点就进到计划表里那一步。 */
function wkOverview(p){
  if(!planHas(p.id)) return '';
  const cards = planCards(p.id), leafs = cards.filter(planLeaf), ready = planReady(p.id);
  const dues = leafs.map(planDue).filter(Boolean).sort(), end = dues.at(-1) || '';
  const fact = (label,value,tone='') => `<div class="wo-f${tone ? ` is-${tone}` : ''}"><dt>${label}</dt><dd>${value}</dd></div>`;
  const facts = [];
  if(p.kickoff_at) facts.push(fact('交底',`<b>${planDay(p.kickoff_at)}</b>`));
  if(end){
    const delivery = p.due_at ? String(p.due_at).slice(0,10) : '', gap = delivery ? dayGap(dayOf(end),dayOf(delivery)) : null;
    facts.push(fact('计划排到',`<b>${planDay(end)}</b>${gap == null ? '' : gap >= 0 ? `<small>比交付早 ${gap} 天</small>` : `<small>比交付晚 ${-gap} 天</small>`}`,gap != null && gap < 0 ? 'bad' : ''));
  }
  if(p.due_at && p.status!=='closed'){const left = dayGap(dayOf(todayDate()),dayOf(p.due_at));facts.push(fact('截止日期',`<b>${planDay(p.due_at)}</b><small>${left >= 0 ? `还有 ${left} 天` : `已过 ${-left} 天`}</small>`,left < 0 ? 'bad' : ''));}
  const late = leafs.filter(planLate).length, blockers = cards.reduce((s,c)=>s+(c.blockers || 0),0), hours = leafs.reduce((s,c)=>s+(c.hours || 0),0);
  facts.push(fact('步骤完成',`<b>${leafs.filter(planClosed).length}/${leafs.length}</b>${late ? `<small>逾期 ${late} 项</small>` : ''}`,late ? 'bad' : ''));
  const lane = ph => {
    const tops = planTop(p.id,ph.key);
    if(!tops.length) return '';
    const dots = tops.map(c=>{
      const tone = planStepTone(c);
      return `<button type="button" class="wo-dot is-${tone}" data-action="view-wx-jump" data-id="${c.id}" title="${esc(`${planTitle(c)}｜${planT(tone==='late' ? '逾期' : PLAN_LABEL[c.status])}${planDue(c) ? `｜${planDue(c)}` : ''}`)}" aria-label="${esc(planTitle(c))}"></button>`;
    }).join('<i class="wo-link" aria-hidden="true"></i>');
    const open = tops.flatMap(c=>planGrouped(c) ? planKids(c.id) : [c]).filter(planOpen);
    const now = open.find(c=>c.status!=='todo') || open[0], next = open.find(c=>c!==now);
    const line = c => {
      const parent = c.parent_id!=null ? planOf(c.parent_id) : null, m = c.owner_id!=null ? member(c.owner_id) : null;
      const when = planLate(c) ? `<em class="is-late">逾期 ${-planLeft(c)} 天</em>` : planDue(c) ? `<em>${planDay(planDue(c))}</em>` : '<em class="fp-none">未排期</em>';
      return `<button type="button" class="wo-step" data-action="view-wx-jump" data-id="${c.id}">${planGlyph(c)}<span class="wo-step-t">${parent ? `<small>${esc(planT(parent.title))}</small>` : ''}<span>${esc(planT(c.title))}</span></span>${m ? `<span class="wo-face" title="${esc(m.name)}">${avatar(m)}</span>` : `<span class="wo-face fp-none">${wkT('未指定')}</span>`}${when}</button>`;
    };
    const body = !open.length ? `<p class="wo-done">${icon('check')}<span>这一段的步骤都已结束。</span></p>` : `<div class="wo-now"><span class="wo-k">现在</span>${line(now)}</div>${next ? `<div class="wo-now is-next"><span class="wo-k">下一步</span>${line(next)}</div>` : ''}`;
    return `<section class="wo-lane" aria-label="${esc(ph.title)}"><header><h4>${esc(ph.title)}</h4><span class="wo-count">${tops.filter(planClosed).length}/${tops.length}</span></header><div class="wo-dots">${dots}</div>${body}</section>`;
  };
  const lanes = planPhases(p.id).map(lane).join('');
  const manager = wkManager(p.id);
  const start = ready ? '' : `<p class="wo-start">${icon('gantt')}<span>${manager ? '这个项目还没有排计划：填上交底日期，步骤的日期会按标准工期排好。' : '项目负责人排好计划以后，这里显示每一段走到哪一步。'}</span>${manager && p.status!=='closed' ? `<button type="button" class="button compact primary" data-action="view-wx-layout" data-id="${p.id}">${icon('calendar')}<span>按交底日期排期</span></button>` : ''}</p>`;
  return `<section class="wo" aria-label="阶段进度"><header class="wo-head"><h3>阶段进度</h3><span class="wo-flow">${esc(wkFlowName(p.id))}</span><span class="grow"></span><button type="button" class="text-button" data-action="view-ptab" data-id="plan">打开计划</button></header><dl class="wo-facts">${facts.join('')}</dl>${start}<div class="wo-lanes" style="--wo-n:${Math.min(3,planPhases(p.id).length)}">${lanes}</div></section>`;
}
(function wkDashHook(){
  const dash0 = projectDash;
  projectDash = function(p){return wkOverview(p)+dash0(p);};
})();

/* ---------- 第五十六版：派发任务 ----------
   派的人脑子里是四件事：做什么、属于计划里的哪一步、给谁、要带什么。原来的表单只有第一件和第三件，
   任务派出去以后看不出它属于哪个阶段、对着哪几张图。现在：
   · 计划步骤：按阶段分组选一个步骤。选了步骤，截止日期空着就跟步骤的计划完成日，名单把这个专业的人排在前面。
   · 负责人：一份平的名单（头像、角色、小组、手上没做完的任务数），上面按小组筛、可以搜。
     先选了人没选步骤，就按这个人的专业建议步骤和图纸。
   · 说明：可以加粗、斜体、下划线、列表、链接。
   · 参考图纸：项目里已有的图纸和图纸包，这件事要对着哪几张就勾上。
   · 附件：图片、PDF、表格都可以；任务派出以后传到每一条任务的附件里。 */
const wkTask = {files:[],armed:false};
const WK_ED = [['bold','粗体','bold'],['italic','斜体','italic'],['underline','下划线','underline'],['insertUnorderedList','项目符号','list'],['insertOrderedList','编号','olist'],['link','链接','link']];
const WK_RICH = {B:'strong',STRONG:'strong',I:'em',EM:'em',U:'u',S:'s',STRIKE:'s',DEL:'s',P:'p',DIV:'p',BR:'br',UL:'ul',OL:'ol',LI:'li',A:'a',CODE:'code',BLOCKQUOTE:'blockquote',H3:'h3',H4:'h3'};
// 服务端已经洗过一遍；这里再按同一张白名单重建一次，页面上不直接塞库里取出来的 HTML。
function wkRich(html){
  const doc = new DOMParser().parseFromString(`<body>${html || ''}</body>`,'text/html');
  const walk = node => [...node.childNodes].map(n=>{
    if(n.nodeType===3) return esc(n.nodeValue);
    if(n.nodeType!==1 || /^(SCRIPT|STYLE|IFRAME|OBJECT|EMBED|TEMPLATE|SVG|MATH)$/i.test(n.tagName)) return '';
    const tag = WK_RICH[n.tagName.toUpperCase()], inner = walk(n);
    if(!tag) return inner;
    if(tag==='br') return '<br>';
    if(tag==='a'){
      const href = n.getAttribute('href') || '';
      return /^(https?:\/\/|mailto:)/i.test(href) ? `<a href="${esc(href)}" target="_blank" rel="noopener noreferrer">${inner}</a>` : inner;
    }
    return `<${tag}>${inner}</${tag}>`;
  }).join('');
  return walk(doc.body);
}
function wkStepOptions(pid,selected){
  let html = `<option value="0">${wkT('不归到步骤')}</option>`;
  for(const ph of planPhases(pid)){
    const tops = planTop(pid,ph.key);
    if(!tops.length) continue;
    html += `<optgroup label="${esc(wkT(ph.title))}">${tops.map(c=>option(c.id,planTitle(c),selected ?? '')+(planGrouped(c) ? planKids(c.id).map(k=>option(k.id,`${planTitle(c)} · ${planTitle(k)}`,selected ?? '')).join('') : '')).join('')}</optgroup>`;
  }
  return html;
}
function wkStepCombo(pid,selected,name='plan_card_id'){
  return `<span class="combo xt-step-c"><button type="button" class="combo-btn" aria-haspopup="listbox" aria-label="计划里的步骤"></button><select class="combo-native" data-combo="1" tabindex="-1" aria-hidden="true" name="${name}">${wkStepOptions(pid,selected)}</select></span>`;
}
// 一张图纸或一个图纸包算哪个专业：归在哪个步骤下就跟步骤，没有归就看设计人。
function wkRefItems(pid){
  const disc = (card,author) => (card!=null && planOf(card) ? wkCardDisc(planOf(card)) : '') || wkDiscOf(author!=null ? member(author) : null);
  const packs = packages().filter(s=>s.project_id===pid);
  return [...packs.map(s=>({key:`s:${s.id}`,pack:true,id:s.id,code:'',title:s.name,status:s.status,card:s.plan_card_id,disc:disc(s.plan_card_id,s.author_id),sub:`${s.count || 0} 张`})),
    ...state.drawings.filter(d=>d.project_id===pid).map(d=>{const s = d.set_id!=null ? packs.find(x=>x.id===d.set_id) : null;return {key:`d:${d.id}`,id:d.id,code:d.code || '',title:d.title || '',status:d.status,card:d.plan_card_id ?? s?.plan_card_id,disc:disc(d.plan_card_id ?? s?.plan_card_id,d.author_id),sub:s ? s.name : ''};})];
}
function wkRefByKey(key){
  const id = Number(String(key).slice(2));
  if(String(key)[0]==='s'){const s = packageOf(id);return s ? {key,pack:true,id,code:'',title:s.name,status:s.status} : null;}
  const d = fromId(state.drawings,String(id));
  return d ? {key,id,code:d.code || '',title:d.title || '',status:d.status} : null;
}
// 图号和名称经常是同一串字（图号写在名称里）：这种只写一遍。
function wkRefName(it){
  const code = String(it.code || '').trim(), title = String(it.title || '').trim();
  return `${code && !title.includes(code) && !code.includes(title) ? `<span class="mono">${esc(code)}</span>` : ''}<span>${esc(title || code)}</span>`;
}
// 可勾选的图纸清单：建议的在前。selected 是已经勾上的 key，hint 说明按什么建议。
function wkRefList(pid,selected,{card=null,disc=''}={}){
  const items = wkRefItems(pid);
  if(!items.length) return '';
  const hit = it => (card!=null && it.card===card) || (disc && it.disc===disc);
  const row = it => `<label class="xt-ref" data-text="${esc(`${it.code} ${it.title} ${it.sub}`)}"><input type="checkbox" name="refs" value="${it.key}"${selected.has(it.key) ? ' checked' : ''}><span class="type file">${icon(it.pack ? 'package' : 'file')}</span><span class="xt-ref-n">${wkRefName(it)}</span>${it.sub ? `<small>${esc(it.sub)}</small>` : ''}</label>`;
  const first = items.filter(hit), rest = items.filter(it=>!hit(it));
  return `${first.length ? `<p class="xt-gh">${wkT('建议')}${disc ? ` · ${esc(wkT(disc))}` : ''}</p>${first.map(row).join('')}${rest.length ? `<p class="xt-gh">${wkT('其他图纸')}</p>` : ''}` : ''}${rest.map(row).join('')}`;
}
function wkRefPicker(pid,selected,ctx){
  return `<label class="search xt-ref-q">${icon('search')}<input type="search" data-xt-refq aria-label="搜索图纸" placeholder="搜索图号或名称" autocomplete="off"></label><div class="xt-ref-list" data-xt-reflist>${wkRefList(pid,selected,ctx)}</div><p class="xt-none" data-xt-refnone hidden>没有符合的图纸。</p>`;
}
function wkTaskPeople(form){
  const uid = state.user.id, mine = member(uid);
  const people = state.members.filter(m=>m.active!==0);
  const load = new Map();
  for(const t of state.tasks) if(t.status!=='done') load.set(t.assignee_id,(load.get(t.assignee_id) || 0)+1);
  const rank = m => m.manager_id===uid ? 0 : m.team===mine?.team ? 1 : 2;
  const sorted = [...people].sort((a,b)=>rank(a)-rank(b) || String(a.team || '').localeCompare(String(b.team || ''),'zh') || (a.role==='member')-(b.role==='member') || a.name.localeCompare(b.name,'zh'));
  const teams = [...new Set(sorted.map(m=>m.team || roles[m.role][0]))];
  const row = (m,i) => {
    const route = state.dispatch_routes?.[m.id] || {}, n = load.get(m.id) || 0;
    const routing = route.blocked || (route.cross ? `审批 ${memberName(route.approver_id)} · 抄送 ${route.cc_id ? memberName(route.cc_id) : '待选择'}` : '');
    return `<label class="xt-p${route.blocked ? ' is-off' : ''}" data-xt-p="${m.id}" data-ord="${i}" data-fn="${esc(m.team || roles[m.role][0])}" data-disc="${esc(wkDiscOf(m))}" data-load="${n}" data-text="${esc(`${m.name} ${m.team || ''} ${roles[m.role][0]}`)}"><input type="checkbox" name="assignee_ids" value="${m.id}"${route.blocked ? ' disabled' : ''}>${avatar(m)}<span class="xt-p-n"><strong>${esc(m.name)}</strong><small><span>${esc(roles[m.role][0])}</span> · <span>${esc(m.team || '')}</span></small>${routing ? `<small class="xt-p-r">${esc(routing)}</small>` : ''}</span>${n ? `<span class="xt-p-load" title="${esc(wkT('手上没做完的任务'))}"><b>${n}</b><span>件在办</span></span>` : ''}</label>`;
  };
  const chips = teams.length > 1 ? `<div class="xt-fn" role="group" aria-label="按小组筛选"><button type="button" data-xt-fn="" aria-pressed="true">全部</button>${teams.map(team=>`<button type="button" data-xt-fn="${esc(team)}" aria-pressed="false">${esc(team)}</button>`).join('')}</div>` : '';
  return `<fieldset class="field dispatch-roster xt-roster"><legend>负责人</legend><label class="search roster-search">${icon('search')}<input type="search" data-xt-search aria-label="搜索成员" placeholder="搜索姓名、分组或角色" autocomplete="off"></label>${chips}<div class="xt-list" data-xt-list><p class="xt-gh" data-xt-gh="sug" hidden></p>${sorted.map(row).join('')}</div><p class="xt-none" data-xt-pnone hidden>没有符合的人。</p></fieldset>`;
}
function wkTaskBuild(form){
  const main = form.querySelector('.tf-main'), side = form.querySelector('.tf-side'), grid = form.querySelector('.form-grid'), area = form.elements.description;
  if(!main || !side || !grid || !area || form.dataset.xt) return;
  form.dataset.xt = '1';
  wkTask.files = [];wkTask.armed = false;
  const parent = form.dataset.id ? fromId(state.tasks,String(form.dataset.id)) : null;
  const pid = () => Number(form.elements.project_id?.value || form.dataset.project || parent?.project_id || 0);
  const preset = wk.taskStep ?? parent?.plan_card_id ?? null;
  wk.taskStep = null;
  // 计划步骤
  grid.insertAdjacentHTML('afterend',`<div class="field xt-step" data-xt-step hidden><label>计划里的步骤</label>${wkStepCombo(pid(),preset)}<div class="xt-sug" data-xt-stepsug hidden></div><p class="xt-hint" data-xt-stephint hidden></p></div>`);
  // 说明：带格式的编辑框；原来的文本框留着（藏起来），里面是纯文字版，老的联动和搜索照旧。
  const desc = area.closest('.field');
  desc.classList.add('xt-desc');
  area.hidden = true;
  area.removeAttribute('maxlength');
  area.insertAdjacentHTML('beforebegin',`<div class="xt-ed" data-xt-ed><div class="xt-ed-bar" role="toolbar" aria-label="格式">${WK_ED.map(([cmd,label,ic])=>`<button type="button" data-xt-cmd="${cmd}" aria-label="${label}" title="${label}" aria-pressed="false">${icon(ic)}</button>`).join('')}</div><div class="xt-ed-link" data-xt-linkbox hidden><input type="text" inputmode="url" data-xt-link aria-label="链接地址" placeholder="https://" autocomplete="off"><button type="button" class="button compact primary" data-xt-linkok>插入</button><button type="button" class="button compact" data-xt-linkno>取消</button></div><div class="xt-ed-body" contenteditable="true" role="textbox" aria-multiline="true" aria-label="任务说明" data-ph="${esc(wkT('写清楚要交什么、按什么做、参考什么。'))}"></div></div><input type="hidden" name="description_html">`);
  desc.insertAdjacentHTML('afterend',`<fieldset class="field xt-refs" data-xt-refs hidden><legend>参考图纸</legend><div class="xt-ref-top"><div class="xt-chips" data-xt-refchips></div><button type="button" class="button compact" data-xt-refopen aria-expanded="false">${icon('plus')}<span>选图纸</span></button></div><div class="xt-ref-pick" data-xt-refpick hidden></div></fieldset>
    <fieldset class="field xt-files" data-xt-files><legend>附件</legend><label class="xt-drop">${icon('upload')}<span class="xt-drop-t"><b>把文件拖到这里，或点击选择</b><small>图片、PDF、表格都可以，单个不超过 50 MB。</small></span><input type="file" multiple data-xt-file aria-label="选择附件"></label><ul class="xt-file-list" data-xt-filelist hidden></ul><p class="xt-hint" data-xt-filenote hidden></p></fieldset>`);
  // 名单
  form.querySelector('.dispatch-roster')?.insertAdjacentHTML('afterend',wkTaskPeople(form));
  form.querySelector('.dispatch-roster:not(.xt-roster)')?.remove();
  wkTaskWire(form,pid);
}
function wkTaskWire(form,pid){
  const $ = sel => form.querySelector(sel);
  const stepSel = form.elements.plan_card_id, body = $('.xt-ed-body'), area = form.elements.description, list = $('[data-xt-list]');
  const picked = () => [...form.querySelectorAll('[name=assignee_ids]:checked')].map(box=>Number(box.value));
  const stepCard = () => planOf(Number(stepSel.value)) || null;
  const pickedDisc = () => picked().map(id=>wkDiscOf(member(id))).find(Boolean) || '';
  const refs = () => new Set([...form.querySelectorAll('[name=refs]:checked')].map(box=>box.value));
  let fn = '', refSel = new Set();
  const paintStep = () => {
    const c = stepCard(), box = $('[data-xt-step]'), hint = $('[data-xt-stephint]'), sug = $('[data-xt-stepsug]');
    box.hidden = !planHas(pid());
    if(box.hidden) return;
    comboLabel(box.querySelector('.combo'));
    // 没选步骤：按已选的人给建议（他负责的步骤在前，再是同专业还没做完的）。
    const ids = new Set(picked()), discs = new Set(picked().map(id=>wkDiscOf(member(id))).filter(Boolean));
    const cands = c || !ids.size ? [] : planCards(pid()).filter(x=>!planGrouped(x) && planOpen(x) && (ids.has(x.owner_id) || discs.has(wkCardDisc(x))))
      .sort((a,b)=>ids.has(b.owner_id)-ids.has(a.owner_id) || String(planDue(a) || '9999').localeCompare(String(planDue(b) || '9999'))).slice(0,3);
    sug.hidden = !cands.length;
    sug.innerHTML = cands.length ? `<span class="xt-sug-k">建议</span>${cands.map(x=>`<button type="button" class="xt-sug-b" data-xt-pickstep="${x.id}"><span>${esc(planTitle(x))}</span>${planDue(x) ? `<small>${planDay(planDue(x))}</small>` : ''}</button>`).join('')}` : '';
    const due = c ? planDue(c) : '', mine = form.elements.due_at?.value || '';
    const late = Boolean(due && mine && mine > String(due).slice(0,10));
    hint.hidden = !c || !(due || c.owner_id!=null);
    hint.classList.toggle('is-warn',late);
    hint.innerHTML = c ? [due ? `<span><span>计划完成</span> <b>${planDay(due)}</b></span>` : '',c.owner_id!=null ? `<span><span>步骤负责人</span> <b>${esc(memberName(c.owner_id))}</b></span>` : '',late ? '<span class="xt-warn">任务的截止日期晚于这个步骤的计划完成日。</span>' : ''].filter(Boolean).join('') : '';
  };
  const paintPeople = () => {
    const c = stepCard(), disc = c ? wkCardDisc(c) : '', owner = c?.owner_id ?? null, query = $('[data-xt-search]').value.trim();
    const rows = [...list.querySelectorAll('.xt-p')], head = list.querySelector('[data-xt-gh="sug"]');
    const good = row => Boolean(c) && (Number(row.dataset.xtP)===owner || (disc && row.dataset.disc===disc));
    rows.sort((a,b)=>good(b)-good(a) || (good(a) ? (Number(b.dataset.xtP)===owner)-(Number(a.dataset.xtP)===owner) || a.dataset.load-b.dataset.load : 0) || a.dataset.ord-b.dataset.ord);
    let shown = 0, sug = 0, rest = list.querySelector('[data-xt-gh="rest"]');
    for(const row of rows){
      row.hidden = (fn && row.dataset.fn!==fn) || (query && !matches(query,row.dataset.text));
      row.classList.toggle('is-sug',good(row));
      if(!row.hidden){shown++;if(good(row)) sug++;}
      list.append(row);
    }
    head.hidden = !sug;
    head.textContent = sug ? `${wkT('建议')}${disc ? ` · ${wkT(disc)}` : ''}` : '';
    if(!rest){rest = document.createElement('p');rest.className = 'xt-gh';rest.dataset.xtGh = 'rest';rest.textContent = wkT('其他人');}
    const firstRest = rows.find(row=>!row.hidden && !good(row));
    rest.hidden = !sug || !firstRest;
    if(firstRest) firstRest.before(rest);else list.append(rest);
    list.prepend(head);
    $('[data-xt-pnone]').hidden = shown > 0;
  };
  const paintRefs = (rebuild=false) => {
    const box = $('[data-xt-refs]'), pick = $('[data-xt-refpick]'), c = stepCard();
    const items = wkRefItems(pid());
    box.hidden = !items.length;
    if(box.hidden){pick.innerHTML = '';refSel = new Set();return;}
    if(!rebuild && pick.innerHTML) refSel = refs();
    const q = pick.querySelector('[data-xt-refq]')?.value || '', top = pick.querySelector('[data-xt-reflist]')?.scrollTop || 0;
    pick.innerHTML = wkRefPicker(pid(),refSel,{card:c?.id ?? null,disc:c ? wkCardDisc(c) : pickedDisc()});
    if(q){pick.querySelector('[data-xt-refq]').value = q;filterRefs();}
    pick.querySelector('[data-xt-reflist]').scrollTop = top;
    $('[data-xt-refchips]').innerHTML = refSel.size ? [...refSel].map(key=>wkRefByKey(key)).filter(Boolean).map(it=>`<span class="xt-chip"><span class="type file">${icon(it.pack ? 'package' : 'file')}</span><span class="xt-chip-t">${wkRefName(it)}</span><button type="button" data-xt-unref="${it.key}" aria-label="移除" title="移除">${icon('close')}</button></span>`).join('') : '<span class="xt-quiet">还没有选。</span>';
  };
  const filterRefs = () => {
    const pick = $('[data-xt-refpick]'), q = pick.querySelector('[data-xt-refq]')?.value.trim() || '';
    let shown = 0;
    for(const row of pick.querySelectorAll('.xt-ref')){row.hidden = Boolean(q) && !matches(q,row.dataset.text);if(!row.hidden) shown++;}
    for(const head of pick.querySelectorAll('.xt-gh')) head.hidden = Boolean(q);
    pick.querySelector('[data-xt-refnone]').hidden = shown > 0;
  };
  const paintFiles = () => {
    const ul = $('[data-xt-filelist]'), note = $('[data-xt-filenote]');
    ul.hidden = !wkTask.files.length;
    ul.innerHTML = wkTask.files.map((f,i)=>{
      // 图片给一张小图（页面只许 data: 的图片地址，所以读成 data:；太大的不读）。
      const thumb = f.xtThumb ? `<img class="xt-thumb" src="${f.xtThumb}" alt="">` : `<span class="type file">${icon(fileSymbol(f.name))}</span>`;
      if(!f.xtThumb && !f.xtRead && /^image\/(png|jpeg|webp|gif|bmp)$/.test(f.type) && f.size <= 6*1048576){
        f.xtRead = true;
        const reader = new FileReader();
        reader.onload = () => {f.xtThumb = String(reader.result);if(form.isConnected) paintFiles();};
        reader.readAsDataURL(f);
      }
      return `<li>${thumb}<span class="xt-f-n" title="${esc(f.name)}">${esc(f.name)}</span><small>${size(f.size)}</small><button type="button" data-xt-unfile="${i}" aria-label="移除" title="移除">${icon('close')}</button></li>`;
    }).join('');
    const ids = picked(), cross = ids.filter(id=>state.dispatch_routes?.[id]?.cross).length;
    const text = !wkTask.files.length ? '' : cross && cross===ids.length ? '跨组的任务要等对方上级同意才生成，这次附件传不上去；同意以后在任务里补传。' : cross ? '跨组的那几条要等审批，附件只传到马上派出的任务。' : ids.length > 1 ? '每位负责人的任务里都会有这些附件。' : '';
    note.hidden = !text;note.textContent = wkT(text);
  };
  const addFiles = files => {
    let skipped = '';
    for(const f of files){
      if(wkTask.files.length >= 10){skipped = '一次最多带 10 个附件。';break;}
      if(f.size > 50*1048576){skipped = '有文件超过 50 MB，没有加上。';continue;}
      if(!f.size || wkTask.files.some(x=>x.name===f.name && x.size===f.size)) continue;
      wkTask.files.push(f);
    }
    paintFiles();
    if(skipped) showToast(skipped,true);
  };
  const syncText = () => {
    const text = body.innerText.replace(/ /g,' ').trim();
    area.value = text.slice(0,4000);
    form.elements.description_html.value = text ? body.innerHTML : '';
    body.classList.toggle('is-empty',!text && !body.querySelector('li'));
  };
  const marks = () => {
    if(document.activeElement!==body) return;
    for(const b of form.querySelectorAll('[data-xt-cmd]')){
      const cmd = b.dataset.xtCmd;
      let on = false;
      try{on = cmd==='link' ? Boolean(getSelection().anchorNode?.parentElement?.closest('a')) : document.queryCommandState(cmd);}catch{/* 不支持就不标 */}
      b.setAttribute('aria-pressed',String(on));
    }
  };
  let range = null;
  const keep = () => {const s = getSelection();if(s.rangeCount && body.contains(s.anchorNode)) range = s.getRangeAt(0).cloneRange();};
  const back = () => {body.focus();if(range){const s = getSelection();s.removeAllRanges();s.addRange(range);}};
  const linkBox = $('[data-xt-linkbox]'), linkIn = $('[data-xt-link]');
  const linkDone = ok => {
    const url = linkIn.value.trim();
    linkBox.hidden = true;
    back();
    if(!ok || !url) return;
    const href = /^(https?:\/\/|mailto:)/i.test(url) ? url : `https://${url}`;
    if(range && !range.collapsed) document.execCommand('createLink',false,href);
    else document.execCommand('insertHTML',false,`<a href="${esc(href)}">${esc(url)}</a>&nbsp;`);
    syncText();
  };
  body.addEventListener('input',()=>{syncText();marks();});
  body.addEventListener('keyup',()=>{keep();marks();});
  body.addEventListener('mouseup',()=>{keep();marks();});
  body.addEventListener('blur',keep);
  body.addEventListener('paste',event=>{
    // 贴进来的只留文字：别处带来的字号、颜色、表格不进任务说明。
    const text = event.clipboardData?.getData('text/plain');
    if(text==null) return;
    event.preventDefault();
    document.execCommand('insertText',false,text);
  });
  linkIn.addEventListener('keydown',event=>{
    if(event.key==='Enter'){event.preventDefault();event.stopPropagation();linkDone(true);}
    if(event.key==='Escape'){event.preventDefault();event.stopPropagation();linkDone(false);}
  });
  form.addEventListener('mousedown',event=>{if(event.target.closest('[data-xt-cmd]')) event.preventDefault();});
  form.addEventListener('click',event=>{
    const t = event.target;
    const cmd = t.closest('[data-xt-cmd]');
    if(cmd){
      if(cmd.dataset.xtCmd==='link'){
        keep();
        const a = getSelection().anchorNode?.parentElement?.closest('.xt-ed-body a');
        if(a){back();document.execCommand('unlink');syncText();marks();return;}
        linkBox.hidden = false;linkIn.value = '';linkIn.focus();
        return;
      }
      body.focus();
      document.execCommand(cmd.dataset.xtCmd);
      syncText();marks();
      return;
    }
    if(t.closest('[data-xt-linkok]')) return linkDone(true);
    if(t.closest('[data-xt-linkno]')) return linkDone(false);
    const f = t.closest('[data-xt-fn]');
    if(f){fn = f.dataset.xtFn;for(const b of form.querySelectorAll('[data-xt-fn]')) b.setAttribute('aria-pressed',String(b===f));paintPeople();return;}
    const ps = t.closest('[data-xt-pickstep]');
    if(ps){stepSel.value = ps.dataset.xtPickstep;stepSel.dispatchEvent(new Event('change',{bubbles:true}));return;}
    const open = t.closest('[data-xt-refopen]');
    if(open){const pick = $('[data-xt-refpick]');pick.hidden = !pick.hidden;open.setAttribute('aria-expanded',String(!pick.hidden));open.querySelector('span').textContent = wkT(pick.hidden ? '选图纸' : '收起');if(!pick.hidden) pick.querySelector('[data-xt-refq]')?.focus({preventScroll:true});return;}
    const un = t.closest('[data-xt-unref]');
    if(un){const box = form.querySelector(`[name=refs][value="${un.dataset.xtUnref}"]`);if(box) box.checked = false;paintRefs();return;}
    const uf = t.closest('[data-xt-unfile]');
    if(uf){wkTask.files.splice(Number(uf.dataset.xtUnfile),1);paintFiles();return;}
  });
  form.addEventListener('input',event=>{
    if(event.target.matches('[data-xt-search]')) paintPeople();
    if(event.target.matches('[data-xt-refq]')) filterRefs();
    if(event.target.name==='due_at') paintStep();
  });
  form.addEventListener('change',event=>{
    const t = event.target;
    if(t.matches('[data-xt-file]')){addFiles([...t.files]);t.value = '';return;}
    if(t.name==='project_id'){
      stepSel.innerHTML = wkStepOptions(pid(),null);
      paintStep();paintPeople();paintRefs(true);
      return;
    }
    if(t.name==='plan_card_id'){
      const c = stepCard(), due = c ? planDue(c) : '';
      // 截止日期还空着：跟步骤的计划完成日（不早于今天）。
      if(due && form.elements.due_at && !form.elements.due_at.value && !form.elements.due_at.disabled){form.elements.due_at.value = String(due).slice(0,10) < todayDate() ? todayDate() : String(due).slice(0,10);form.elements.due_at.dispatchEvent(new Event('input',{bubbles:true}));}
      paintStep();paintPeople();paintRefs();
      return;
    }
    if(t.name==='assignee_ids'){paintStep();paintRefs();paintFiles();return;}
    if(t.name==='refs'){
      if(refs().size > 20){t.checked = false;showToast('参考图纸最多 20 项。',true);return;}
      paintRefs();
    }
  });
  const drop = $('[data-xt-files]');
  drop.addEventListener('dragover',event=>{if(event.dataTransfer?.types?.includes('Files')){event.preventDefault();drop.classList.add('is-over');}});
  drop.addEventListener('dragleave',event=>{if(!drop.contains(event.relatedTarget)) drop.classList.remove('is-over');});
  drop.addEventListener('drop',event=>{if(!event.dataTransfer?.files?.length) return;event.preventDefault();drop.classList.remove('is-over');addFiles([...event.dataTransfer.files]);});
  form.addEventListener('submit',()=>{syncText();wkTask.armed = true;wkTask.form = form;},true);
  syncText();paintStep();paintPeople();paintRefs(true);paintFiles();
}
function wkTaskBody(data){
  const body = {description_html:String(data.get('description_html') || '')};
  if(data.has('plan_card_id')) body.plan_card_id = Number(data.get('plan_card_id')) || null;
  const refs = data.getAll('refs').map(String);
  if(refs.length) body.refs = refs;
  return body;
}
// 任务派出以后，把带的附件传到每一条任务里。
async function wkTaskSend(ids,files){
  const total = ids.length*files.length, failed = [];
  let done = 0;
  showToast(wkT('正在上传附件…'));
  for(const id of ids) for(const f of files){
    try{await uploadRaw(`tasks/${encodeURIComponent(id)}/files`,f,{});done++;}
    catch(error){failed.push(`${f.name}：${error.message}`);}
  }
  try{state = await wk.raw('state');if(typeof refreshViews==='function') refreshViews();else render();}catch{/* 下次刷新再取 */}
  if(failed.length) showToast(`${failed.length} 个附件没传上去：${failed[0]}`,true);
  else toastAction(ids.length > 1 ? `${files.length} 个附件已传到 ${ids.length} 条任务` : `${files.length} 个附件已传到任务`,'查看',()=>{const t = fromId(state.tasks,String(ids[0]));if(t) showTask(t);});
  return done===total;
}
(function wkTaskHook(){
  const enhance = typeof taskFormEnhance==='function' ? taskFormEnhance : null;
  taskFormEnhance = function(form){
    try{wkTaskBuild(form);}catch(error){console.error(error);}
    enhance?.(form);
  };
  const assigned = taskAssigned;
  taskAssigned = function(ids,requestIds,parentId){
    const files = wkTask.armed && wkTask.form?.isConnected ? wkTask.files.splice(0) : [];
    wkTask.armed = false;
    assigned(ids,requestIds,parentId);
    if(files.length && ids.length) wkTaskSend(ids,files);
    else if(files.length) showToast('跨组申请同意以后才生成任务，附件没有上传。',true);
  };
  // 派发成功时附件已经在上面取走了；到这里还剩下的，是没派出去就关掉的表单留下的，清掉。
  dialog.addEventListener('close',()=>{wkTask.files = [];wkTask.armed = false;});
})();

/* 任务弹窗：说明带格式；右边资料栏多一行「计划步骤」（点了跳到计划里那一行）；说明下面是「参考图纸」。
   派发人和管理员可以就地改这两样，改完可以撤销。 */
function wkTaskRefsHtml(t,editing=false){
  const keys = wkRefs(t), items = keys.map(wkRefByKey).filter(Boolean);
  const can = t.can_edit && wkRefItems(t.project_id).length > 0;
  if(editing){
    const c = t.plan_card_id!=null ? planOf(t.plan_card_id) : null;
    return `<section class="detail-section th-sec xt-refsec" data-xt-taskrefs="${t.id}"><h3><span>参考图纸</span></h3><div class="xt-ref-pick">${wkRefPicker(t.project_id,new Set(keys),{card:c?.id ?? null,disc:c ? wkCardDisc(c) : wkDiscOf(member(t.assignee_id))})}</div><div class="xt-ref-acts"><button type="button" class="button compact" data-xt-refcancel="${t.id}">取消</button><button type="button" class="button compact primary" data-xt-refsave="${t.id}">保存</button></div></section>`;
  }
  if(!items.length) return can ? `<p class="xt-refadd" data-xt-taskrefs="${t.id}"><button type="button" class="text-button" data-xt-refedit="${t.id}">${icon('plus')}<span>添加参考图纸</span></button></p>` : '';
  const row = it => `<li><button type="button" class="xt-refrow" data-action="${it.pack ? 'package' : 'drawing'}" data-id="${it.id}"><span class="type file">${icon(it.pack ? 'package' : 'file')}</span><span class="xt-ref-n">${wkRefName(it)}</span>${tag(drawingStatus,it.status)}</button></li>`;
  return `<section class="detail-section th-sec xt-refsec" data-xt-taskrefs="${t.id}"><h3><span>参考图纸</span><b class="th-n">${items.length}</b>${can ? `<button type="button" class="cell-edit" data-xt-refedit="${t.id}" aria-label="修改参考图纸" title="修改">${icon('edit')}</button>` : ''}</h3><ul class="xt-reflist">${items.map(row).join('')}</ul></section>`;
}
function wkTaskStepHtml(t,editing=false){
  const c = t.plan_card_id!=null ? planOf(t.plan_card_id) : null;
  const can = t.can_edit && planHas(t.project_id);
  if(!c && !can) return '';
  let value;
  if(editing) value = wkStepCombo(t.project_id,t.plan_card_id,'xt_task_step').replace('<select ',`<select data-xt-stepsave="${t.id}" `);
  else if(c){
    const parent = c.parent_id!=null ? planOf(c.parent_id) : null;
    value = `<button type="button" class="text-button xt-steplink" data-action="view-wx-jump" data-id="${c.id}" title="${esc(wkT('在计划里打开这个步骤'))}">${esc(parent ? `${planTitle(parent)} · ${planTitle(c)}` : planTitle(c))}</button>${can ? `<button type="button" class="cell-edit" data-xt-stepedit="${t.id}" aria-label="修改计划里的步骤" title="修改">${icon('edit')}</button>` : ''}`;
  }else value = `<button type="button" class="text-button" data-xt-stepedit="${t.id}">归到一个步骤</button>`;
  return `<div class="xt-steprow" data-xt-taskstep="${t.id}"><dt>${icon('gantt')}<span>计划里的步骤</span></dt><dd>${value}</dd></div>`;
}
function wkTaskDetail(t){
  const main = dialog.querySelector('.dl-main'), side = dialog.querySelector('.dl-side');
  if(!main || !side || dialog.dataset.view!==`task:${t.id}`) return;
  let desc = main.querySelector(':scope > .description');
  if(t.description_html && desc){
    const box = document.createElement('div');
    box.className = 'description xt-rich';
    box.innerHTML = wkRich(t.description_html);
    desc.replaceWith(box);
    desc = box;
  }
  const refs = wkTaskRefsHtml(t);
  if(refs) (desc || main.querySelector('.tk-head') || main.firstElementChild)?.insertAdjacentHTML('afterend',refs);
  const step = wkTaskStepHtml(t), first = side.querySelector('.fr > div');
  if(step && first) first.insertAdjacentHTML('afterend',step);
  const combo = side.querySelector('.xt-steprow .combo');
  if(combo) comboLabel(combo);
}
async function wkTaskPatch(t,body,done){
  try{
    await api(`tasks/${encodeURIComponent(t.id)}`,{method:'PATCH',body});
    state = await api('state');
    if(typeof refreshViews==='function') refreshViews();else render();
    showToast(done);
  }catch(error){showToast(error.message,true);}
}
(function wkTaskDetailHook(){
  const show = showTask;
  showTask = function(t){show(t);try{wkTaskDetail(t);}catch(error){console.error(error);}};
  dialog.addEventListener('click',event=>{
    const el = event.target.closest('[data-xt-stepedit],[data-xt-refedit],[data-xt-refcancel],[data-xt-refsave]');
    if(!el) return;
    const id = el.dataset.xtStepedit || el.dataset.xtRefedit || el.dataset.xtRefcancel || el.dataset.xtRefsave, t = fromId(state.tasks,String(id));
    if(!t) return;
    if(el.dataset.xtStepedit){
      const row = dialog.querySelector(`[data-xt-taskstep="${t.id}"]`);
      row.outerHTML = wkTaskStepHtml(t,true);
      const combo = dialog.querySelector(`[data-xt-taskstep="${t.id}"] .combo`);
      comboLabel(combo);
      combo.querySelector('.combo-btn').click();
      return;
    }
    const box = dialog.querySelector(`[data-xt-taskrefs="${t.id}"]`);
    if(el.dataset.xtRefedit){box.outerHTML = wkTaskRefsHtml(t,true);dialog.querySelector(`[data-xt-taskrefs="${t.id}"] [data-xt-refq]`)?.focus({preventScroll:true});return;}
    if(el.dataset.xtRefcancel){box.outerHTML = wkTaskRefsHtml(t) || `<span data-xt-taskrefs="${t.id}" hidden></span>`;return;}
    const refs = [...box.querySelectorAll('[name=refs]:checked')].map(b=>b.value);
    if(refs.length > 20) return showToast('参考图纸最多 20 项。',true);
    wkTaskPatch(t,{refs},'参考图纸已修改');
  });
  dialog.addEventListener('change',event=>{
    const sel = event.target.closest?.('[data-xt-stepsave]');
    if(!sel) return;
    const t = fromId(state.tasks,String(sel.dataset.xtStepsave));
    if(t) wkTaskPatch(t,{plan_card_id:Number(sel.value) || null},'计划里的步骤已修改');
  });
  dialog.addEventListener('input',event=>{
    const q = event.target.closest?.('.xt-refsec [data-xt-refq]');
    if(!q) return;
    const box = q.closest('.xt-ref-pick'), text = q.value.trim();
    let shown = 0;
    for(const row of box.querySelectorAll('.xt-ref')){row.hidden = Boolean(text) && !matches(text,row.dataset.text);if(!row.hidden) shown++;}
    for(const head of box.querySelectorAll('.xt-gh')) head.hidden = Boolean(text);
    box.querySelector('[data-xt-refnone]').hidden = shown > 0;
  });
})();

/* ---------- 第五十六版：工时（项目页的第五个页签） ----------
   原来每个月要打开每个项目的 Excel，把各人做完的图纸工时一张一张加起来。这里跨所有项目按人按月汇总：
   · 步骤做完的那个月，把它的标准工时记给负责人；
   · 比计划完成日早一天加 2，晚一天减 2（只对有标准工时的步骤算）；
   · 不是设计人原因的改版，每次加 3；一个步骤最少记 0，不记负数。
   「本月在办」是计划在这个月完成、还没做完的步骤的标准工时，用来看这个月还压着多少。
   Excel 里的另外几条（同时跟三个以上项目加 15、每个项目 8 小时沟通、分段舱体系数）没有做：谁能拿、怎么认定，表里没写清楚。 */
Object.assign(planState,{hmonth:todayDate().slice(0,7),hdisc:''});
wk.hOpen = new Set();
function wkHoursCredit(c){
  const base = Number(c.hours) || 0, due = planDue(c), end = c.actual_end;
  const late = base && due && end ? dayGap(dayOf(String(due).slice(0,10)),dayOf(String(end).slice(0,10))) : 0;
  const timing = -2*late, rev = 3*(Number(c.revisions) || 0);
  return {base,late,timing,rev,total:Math.max(0,base+timing+rev)};
}
function wkHoursCards(){return planScope().filter(c=>planLeaf(c) && c.owner_id!=null && ((Number(c.hours) || 0) > 0 || (Number(c.revisions) || 0) > 0));}
function wkHoursMonths(){
  const set = new Set([todayDate().slice(0,7)]);
  for(const c of wkHoursCards()){
    if(c.status==='done' && c.actual_end) set.add(String(c.actual_end).slice(0,7));
    else if(planOpen(c) && planDue(c)) set.add(String(planDue(c)).slice(0,7));
  }
  return [...set].sort();
}
// 按人汇总。month 为空串是全部月份。
function wkHoursRows(month,disc=''){
  const by = new Map();
  const box = id => {if(!by.has(id)) by.set(id,{id,done:[],open:[],base:0,timing:0,rev:0,total:0,openHours:0,projects:new Set()});return by.get(id);};
  for(const c of wkHoursCards()){
    const m = member(c.owner_id);
    if(!m || (disc && wkDiscOf(m)!==disc)) continue;
    if(c.status==='done' && c.actual_end && (!month || String(c.actual_end).slice(0,7)===month)){
      const b = box(c.owner_id), k = wkHoursCredit(c);
      b.done.push({c,k});b.base += k.base;b.timing += k.total-k.base-k.rev;b.rev += k.rev;b.total += k.total;b.projects.add(c.project_id);
    }else if(planOpen(c) && (Number(c.hours) || 0) > 0 && (!month || (planDue(c) && String(planDue(c)).slice(0,7)===month))){
      const b = box(c.owner_id);
      b.open.push(c);b.openHours += Number(c.hours) || 0;b.projects.add(c.project_id);
    }
  }
  return [...by.values()].sort((a,b)=>b.total-a.total || b.openHours-a.openHours || memberName(a.id).localeCompare(memberName(b.id),'zh-CN'));
}
function wkNum(n){return Number.isInteger(n) ? String(n) : n.toFixed(1);}
function wkSigned(n){return n > 0 ? `+${wkNum(n)}` : n < 0 ? `−${wkNum(-n)}` : '–';}
function wkHoursBar(){
  const f = planState, months = wkHoursMonths();
  if(f.hmonth && !months.includes(f.hmonth)) months.push(f.hmonth);
  const pick = (key,label,opts) => `<select class="fp-owner-pick" data-wx-pf="${key}" aria-label="${label}">${opts}</select>`;
  return `<div class="fp-bar-top xg-bar-top">${pick('hmonth','月份',option('','全部月份',f.hmonth)+months.sort().map(m=>option(m,wkMonthName(m),f.hmonth)).join(''))}${pick('hdisc','专业',option('','全部专业',f.hdisc)+PLAN_DISCIPLINES.map(d=>option(d,d,f.hdisc)).join(''))}<span class="grow"></span></div>`;
}
function wkHours(){
  const f = planState, rows = wkHoursRows(f.hmonth,f.hdisc);
  if(!wkHoursCards().length) return quiet('clock','还没有带标准工时的步骤','在项目计划的表格里填「工时」一列，这里就会按人按月汇总。');
  if(!rows.length) return quiet('clock','这个范围里没有工时','换一个月份或专业。');
  const sum = key => rows.reduce((s,r)=>s+r[key],0), max = Math.max(1,...rows.map(r=>r.total));
  const steps = rows.reduce((s,r)=>s+r.done.length,0);
  const fact = (label,value,note='') => `<div class="wh-fact"><span>${label}</span><b>${value}</b>${note ? `<small>${note}</small>` : ''}</div>`;
  const facts = `<div class="wh-facts">${fact('合计工时',wkNum(sum('total')),`<span>${steps} 个步骤完成</span>`)}${fact('标准工时',wkNum(sum('base')))}${fact('提前和延期',wkSigned(sum('timing')))}${fact('改版',wkSigned(sum('rev')))}${fact(f.hmonth ? '本月在办' : '在办',wkNum(sum('openHours')),'<span>还没做完的标准工时</span>')}</div>`;
  const head = `<div class="wh-head" role="row"><span></span><span>人员</span><span class="wh-n">项目数</span><span class="wh-n">完成步骤</span><span class="wh-n">标准工时</span><span class="wh-n">提前和延期</span><span class="wh-n">改版</span><span class="wh-n">合计</span><span class="wh-n">${f.hmonth ? '本月在办' : '在办'}</span></div>`;
  const line = r => {
    const m = member(r.id), open = wk.hOpen.has(String(r.id));
    const stepRow = ({c,k}) => {
      const p = project(c.project_id), parent = c.parent_id!=null ? planOf(c.parent_id) : null;
      const when = k.late > 0 ? `<em class="is-late">晚 ${k.late} 天</em>` : k.late < 0 ? `<em class="is-early">提前 ${-k.late} 天</em>` : '';
      return `<li class="wh-step" role="button" tabindex="0" data-action="view-plan-card" data-id="${c.id}"><span class="wh-step-t"><strong>${esc(planTitle(c))}</strong><small>${parent ? `<span>${esc(planT(parent.title))}</span> · ` : ''}<span>${esc(p?.name || '')}</span></small></span><span class="wh-step-d"><span>${planDay(c.actual_end)}</span>${when}</span><span class="wh-n">${wkNum(k.base)}</span><span class="wh-n">${wkSigned(k.total-k.base-k.rev)}</span><span class="wh-n">${wkSigned(k.rev)}</span><span class="wh-n"><b>${wkNum(k.total)}</b></span><span></span></li>`;
    };
    const openRow = c => {
      const p = project(c.project_id), parent = c.parent_id!=null ? planOf(c.parent_id) : null;
      return `<li class="wh-step is-open" role="button" tabindex="0" data-action="view-plan-card" data-id="${c.id}"><span class="wh-step-t"><strong>${esc(planTitle(c))}</strong><small>${parent ? `<span>${esc(planT(parent.title))}</span> · ` : ''}<span>${esc(p?.name || '')}</span></small></span><span class="wh-step-d">${planLate(c) ? `<em class="is-late">逾期 ${-planLeft(c)} 天</em>` : planDue(c) ? `<span>计划 ${planDay(planDue(c))}</span>` : ''}</span><span class="wh-n"></span><span class="wh-n"></span><span class="wh-n"></span><span class="wh-n"></span><span class="wh-n">${wkNum(Number(c.hours) || 0)}</span></li>`;
    };
    const detail = !open ? '' : `<ul class="wh-steps">${r.done.sort((a,b)=>String(a.c.actual_end).localeCompare(String(b.c.actual_end))).map(stepRow).join('')}${r.open.sort((a,b)=>String(planDue(a) || '9').localeCompare(String(planDue(b) || '9'))).map(openRow).join('')}</ul>`;
    return `<li class="wh-row${open ? ' is-open' : ''}"><div class="wh-line" role="button" tabindex="0" data-action="view-wx-hwho" data-id="${r.id}" aria-expanded="${open}"><span class="xs-x" aria-hidden="true">${icon('chevron')}</span><span class="xp-who">${avatar(m)}<span><strong>${esc(m.name)}</strong><small>${esc(m.team || '')}</small></span></span><span class="wh-n">${r.projects.size}</span><span class="wh-n">${r.done.length || '–'}</span><span class="wh-n">${r.base ? wkNum(r.base) : '–'}</span><span class="wh-n${r.timing < 0 ? ' is-neg' : r.timing > 0 ? ' is-pos' : ''}">${wkSigned(r.timing)}</span><span class="wh-n">${wkSigned(r.rev)}</span><span class="wh-n wh-total"><i aria-hidden="true" style="width:${Math.round(r.total/max*100)}%"></i><b>${wkNum(r.total)}</b></span><span class="wh-n wh-open">${r.openHours ? wkNum(r.openHours) : '–'}</span></div>${detail}</li>`;
  };
  return `${facts}<div class="wh" role="table" aria-label="工时">${head}<ul class="wh-rows">${rows.map(line).join('')}</ul></div><p class="wh-rule">步骤完成当月记标准工时：早一天加 2，晚一天减 2，改版一次加 3，单个步骤不记负数。</p>`;
}
// 导出的工作簿里多两张：按人按月的汇总，和一条一条的明细。
function wkHoursSheets(){
  const months = wkHoursMonths(), total = [['月份','负责人','专业组','项目数','完成步骤','标准工时','提前和延期','改版','合计','在办标准工时'].map(planT)];
  const detail = [['月份','负责人','项目编号','项目','步骤','计划完成','实际完成','偏差天数','标准工时','提前和延期','改版次数','改版工时','合计'].map(planT)];
  for(const month of months) for(const r of wkHoursRows(month)){
    const m = member(r.id);
    total.push([month,m.name,m.team ? planT(m.team) : '',r.projects.size,r.done.length,r.base,r.timing,r.rev,r.total,r.openHours]);
    for(const {c,k} of r.done){const p = project(c.project_id), parent = c.parent_id!=null ? planOf(c.parent_id) : null;detail.push([month,m.name,p?.code || '',p?.name || '',parent ? `${planT(parent.title)} / ${planTitle(c)}` : planTitle(c),String(planDue(c) || '').slice(0,10),String(c.actual_end).slice(0,10),k.late || '',k.base,k.total-k.base-k.rev,Number(c.revisions) || '',k.rev || '',k.total]);}
  }
  return total.length > 1 ? [{name:planT('工时'),cols:[10,16,14,8,10,10,12,8,10,14],rows:total},{name:planT('工时明细'),cols:[10,16,18,34,34,12,12,10,10,12,10,10,10],rows:detail}] : [];
}
function wkMoreAction2(button,name,id){
  if(name==='hwho'){if(wk.hOpen.has(id)) wk.hOpen.delete(id);else wk.hOpen.add(id);planPaint();return true;}
  return typeof wkFlowsAction==='function' ? wkFlowsAction(button,name,id) : false;
}

/* ---------- 流程库（第五十六版补充） ----------
   侧栏「项目」下面多一项「流程库」，只有超级管理员看得到：部门所有的流程摆在一处——标准设计流程和各专业的流程。
   每份写明多少步、标准工期、标准工时、几个项目在用、哪天改过，下面一行是它的步骤。
   在这里新建流程，改步骤（比重、类型、标准日期、标准工时、默认的图纸卡片），改名称、专业和说明，删除，恢复。
   删除的流程新建项目时不再出现；已经在用它的项目不受影响，所以收在「已删除的流程」里，随时可以恢复。
   超级管理员的「标准流程」按钮并进了这一页；其他人还是原来的按钮（管理员能改，其余只读）。 */
function wkSuper(){return ['owner','developer'].includes(state?.user?.role);}
/* 侧栏里「项目」下面的一项，只有超级管理员有。页面就是流程的清单：标题右边新建，下面一份流程一张卡片。 */
nav.flows = ['流程库','layers'];
function planPage(){
  // 超级管理员从侧栏的「流程库」管流程，这里不再放「标准流程」按钮（自己把侧栏那一项隐藏了的，这里留一个入口）；其他人还是原来的按钮（管理员能改，其余只读）。
  const flowBtn = wkSuper() ? (sideOrder().hidden.has('flows') ? `<a class="button" href="#flows" title="你把侧栏里的「流程库」隐藏了，从这里也能进">${icon('layers')}<span>流程库</span></a>` : '') : `<button type="button" class="button" data-action="view-plan-flow" data-id="0" title="${state.plan_standard?.can_edit ? '查看和修改部门的标准流程' : '查看部门的标准流程'}">${icon('layers')}<span>标准流程</span></button>`;
  const exportBtn = planScope().length ? `<button type="button" class="button" data-action="view-plan-export" title="导出成表格文件，可以用 Excel 打开">${icon('download')}<span>导出表格</span></button>` : '';
  return `${pageHead('项目','',flowBtn+exportBtn)}${localTabs()}<section class="fp fp-page" aria-label="计划">${planToolbar()}<div id="fp-body" class="fp-body is-${planView()}">${planBody()}</div></section>`;
}
function wkFlowsPage(){
  const add = `<button type="button" class="button primary" data-action="view-wx-flownew">${icon('plus')}<span>新建流程</span></button>`;
  return `${pageHead('流程库','新建项目从这里选流程。修改不影响已经排好计划的项目。',add)}<section class="xw-page" aria-label="流程库">${wkFlowsView()}</section>`;
}
{
  // 侧栏：「流程库」紧跟在「项目」下面；自己在「自定义侧栏」里挪过以后，按自己排的来。
  const available = sideAvailable, order = sideOrder, sideNav = sideNavHtml, page = extension, route = navRoute;
  const withFlows = list => {
    if(!wkSuper() || list.includes('flows')) return list;
    const at = list.indexOf('projects'), out = [...list];
    out.splice(at >= 0 ? at+1 : out.length,0,'flows');
    return out;
  };
  sideAvailable = function(){return withFlows(available());};
  sideOrder = function(list=sideAvailable()){
    const out = order(list);
    if(list.includes('flows') && !(sidePrefs().order || []).includes('flows')){
      out.order = out.order.filter(key=>key!=='flows');
      const at = out.order.indexOf('projects');
      out.order.splice(at >= 0 ? at+1 : out.order.length,0,'flows');
    }
    return out;
  };
  sideNavHtml = function(link,list){return sideNav(link,withFlows(list));};
  extension = function(name){return name==='flows' ? wkFlowsPage() : page(name);};
  navRoute = function(){
    const out = route();
    if(out.page!=='flows' || wkSuper() || !state?.user) return out;
    history.replaceState(null,'',`${location.pathname}${location.search}#overview`);
    return {page:'overview',rest:[]};
  };
}
function wkTplStats(t){
  const steps = t.phases.flatMap(p=>p.steps);
  const days = steps.reduce((m,s)=>Math.max(m,(Number(s.offset) || 0)+(Number(s.days) || 0)),0);
  const hours = steps.reduce((sum,s)=>sum+(s.mode==='group' && (s.kids || []).length ? s.kids.reduce((a,k)=>a+(Number(k.hours) || 0),0) : Number(s.hours) || 0),0);
  return {steps:steps.length,days,hours:Math.round(hours*10)/10};
}
function wkTplSteps(t){
  const many = t.phases.length > 1;
  return t.phases.map(ph=>`<div class="xw-lane${many ? ' has-ph' : ''}">${many ? `<span class="xw-ph"><b>${esc(wkT(ph.title))}</b><small>${Number(ph.share) || 0}%</small></span>` : ''}<ol class="xw-steps">${ph.steps.map((s,i)=>`<li><i aria-hidden="true">${i+1}</i><span>${esc(wkT(s.title))}</span>${Number(s.days) ? `<em>${wkT(`${s.days} 天`)}</em>` : ''}</li>`).join('')}</ol></div>`).join('');
}
function wkTplUsed(t){return t.used ? `${t.used} 个项目在用` : '没有项目在用';}
function wkTplCard(t){
  const s = wkTplStats(t), std = t.key==='standard';
  const tag = std ? '<span class="xw-tag" title="新建项目默认用这份流程，不能删除">默认流程</span>' : t.discipline===t.title ? '' : `<span class="xw-tag">${t.discipline ? esc(wkT(t.discipline)) : '不分专业'}</span>`;
  const facts = [`<span>${s.steps} 个步骤</span>`,`<span>标准工期 ${s.days} 个工作日</span>`,`<span>${wkTplUsed(t)}</span>`,t.updated_at ? `<span>${planDay(t.updated_at)} 修改</span>` : ''].join('');
  const del = std ? '' : `<button type="button" class="button compact" data-action="view-wx-flowdel" data-id="${esc(t.key)}" title="新建项目时不再出现；可以在下面恢复">${icon('trash')}<span>删除</span></button>`;
  return `<li class="xw-card" data-xw="${esc(t.key)}"><div class="xw-head"><div class="xw-name"><h3>${esc(wkT(t.title))}</h3>${tag}</div><div class="xw-acts"><button type="button" class="button compact" data-action="view-wx-flowedit" data-id="${esc(t.key)}">${icon('edit')}<span>编辑</span></button>${del}</div></div>${t.note ? `<p class="xw-note">${esc(wkT(t.note))}</p>` : ''}<div class="xw-facts">${facts}</div>${wkTplSteps(t)}</li>`;
}
function wkFlowsView(){
  const all = wkTemplatesAll(), gone = all.filter(t=>t.deleted);
  const goneHtml = gone.length ? `<section class="xw-gone" aria-label="已删除的流程"><h3>已删除的流程</h3><p>新建项目时不再出现。已经在用的项目不受影响。</p><ul>${gone.map(t=>`<li><b>${esc(wkT(t.title))}</b><span>${wkTplUsed(t)}</span><button type="button" class="button compact" data-action="view-wx-flowback" data-id="${esc(t.key)}">${icon('undo')}<span>恢复</span></button></li>`).join('')}</ul></section>` : '';
  return `<ul class="xw-list">${wkTemplates().map(wkTplCard).join('')}</ul>${goneHtml}`;
}
function wkTplNew(){
  const content = `<p class="fp-form-tip">先定名称和专业，建好以后接着添加步骤。</p>${field('title','流程名称','',{required:true,attrs:'maxlength="20" autocomplete="off" placeholder="例如：消防设计"'})}${selectField('discipline','专业',option('','不分专业','')+PLAN_DISCIPLINES.map(d=>option(d,d,'')).join(''))}${field('note','说明','',{attrs:'maxlength="80" autocomplete="off"',hint:'新建项目选流程时，显示在名称下面。'})}`;
  openDialog('新建流程',content,{form:'wk-flownew',footer:`${btn('取消','close')}<button type="submit" class="button primary">新建并添加步骤</button>`});
  dialog.querySelector('[name=title]')?.focus();
}
async function wkSubmitMore(form,kind,value){
  if(kind!=='flownew') return false;
  if(!value('title')) throw new Error('请填写流程名称。');
  const made = await api('plan-templates',{method:'POST',body:{title:value('title'),discipline:value('discipline'),note:value('note')}});
  await planReload();
  render();
  wkTplOpen(made.key);
  return true;
}
function wkFlowsAction(button,name,id){
  const done = message => async()=>{await planReload();render();showToast(message);};
  const fail = problem => showToast(problem.message,true);
  switch(name){
    case 'flownew': wkTplNew();return true;
    case 'flowedit': wkTplOpen(id);return true;
    case 'flowdel': {
      const t = wkTemplate(id);
      if(t) api(`plan-templates/${encodeURIComponent(id)}`,{method:'DELETE',body:{}}).then(done(t.used ? `流程已删除，在用的 ${t.used} 个项目不受影响` : '流程已删除'),fail);
      return true;
    }
    case 'flowback': api(`plan-templates/${encodeURIComponent(id)}/restore`,{method:'POST',body:{}}).then(done('流程已恢复'),fail);return true;
  }
  return false;
}
/* 编辑一份流程：还是原来那张流程图，多了三样——
   专业流程只有一条道，右边没选步骤时是这份流程自己的名称、专业和说明；
   每个步骤多了标准日期（交底后第几个工作日开始、做几个工作日）和标准工时；图纸集步骤可以列出默认的图纸卡片。
   这些原来只写在程序里，谁也改不了。 */
function wkTplStep(s){
  return {uid:planUid(),id:null,key:s.key || '',title:s.title,weight:s.weight,mode:s.mode,optional:Boolean(s.optional),guide:s.guide || '',used:false,kids:0,
    offset:Number(s.offset) || 0,days:Number(s.days) || 1,hours:Number(s.hours) || 0,cards:(s.kids || []).map(k=>({title:k.title,hours:Number(k.hours) || 0}))};
}
function wkTplOpen(key){
  const t = wkTemplate(key);
  if(!t || t.deleted) return;
  const area = t.kind==='area';
  const flow = planUi.flow = {pid:0,tpl:t.key,area,base:t.updated_at || '',readonly:false,sel:null,note:'',undo:null,ask:false,saving:false,
    meta:area ? {title:t.title,discipline:t.discipline || '',note:t.note || ''} : null,
    phases:t.phases.map(ph=>({uid:planUid(),key:ph.key,title:ph.title,share:ph.share,steps:ph.steps.map(wkTplStep)}))};
  flow.metaOrigin = JSON.stringify(flow.meta);
  flow.origin = JSON.stringify(planFlowPayload(flow));
  openDialog(area ? '编辑流程' : '编辑标准流程',`<div class="fp-ed xw-ed${area ? ' is-area' : ''}"><div class="fp-ed-main"><div id="fp-ed-tools">${planFlowTools(flow)}</div><div class="fp-ed-canvas" id="fp-ed-canvas">${planFlowCanvas(flow)}</div></div><aside class="fp-ed-side" id="fp-ed-side" aria-label="属性">${planFlowSide(flow)}</aside></div>`,{wide:true,footer:planFlowFooter(flow)});
  dialog.classList.add('fp-dialog','fp-flow-dialog');
}
function wkTplMeta(flow){
  const m = flow.meta;
  const undo = flow.undo ? `<p class="fp-eundo"><span>已移除「${esc(flow.undo.step.title || '未命名步骤')}」。</span><button type="button" class="text-button" data-flow-act="undo">撤销</button></p>` : '';
  const discs = [...new Set([...PLAN_DISCIPLINES,m.discipline].filter(Boolean))];
  return `${undo}<div class="field"><label for="xw-m-title">流程名称</label><input id="xw-m-title" data-xw-meta="title" maxlength="20" autocomplete="off" value="${esc(planFlowShown(m.title))}"></div>
    <div class="field"><label for="xw-m-disc">专业</label><select id="xw-m-disc" data-xw-meta="discipline">${option('','不分专业',m.discipline)}${discs.map(d=>option(d,d,m.discipline)).join('')}</select><small>分配负责人时，这个专业的人排在前面。</small></div>
    <div class="field"><label for="xw-m-note">说明</label><textarea id="xw-m-note" data-xw-meta="note" rows="3" maxlength="80">${esc(planFlowShown(m.note))}</textarea><small>新建项目选流程时，显示在名称下面。</small></div>
    <p class="xw-hint">${icon('layers')}<span>点一个步骤来修改它。点连线上的加号插入步骤。</span></p>`;
}
function wkTplFields(s){
  // 第五十七版：一个步骤只填做几个工作日；它从哪一天开始，由前面的步骤推出来。工时不再填。每个步骤都可以分出分支。
  const branchy = s.mode==='plain' || s.mode==='group';
  const cards = !branchy ? '' : `<div class="field xw-cards"><span class="xw-label">分支</span>${s.cards.map((k,i)=>`<div class="xw-kid"><input data-xw-kid="${i}:title" maxlength="60" autocomplete="off" value="${esc(planFlowShown(k.title))}" title="${esc(planFlowShown(k.title))}" aria-label="分支名称" placeholder="分支名称"><button type="button" class="button icon compact" data-xw-kiddel="${i}" aria-label="移除这个分支" title="移除这个分支">${icon('close')}</button></div>`).join('')}<button type="button" class="button compact" data-xw-kidadd${s.cards.length >= 20 ? ' disabled' : ''}>${icon('plus')}<span>添加分支</span></button><small>这一步要分成几件并行的事时用，例如几种图纸。</small></div>`;
  return `<div class="field"><label for="xw-f-days">工期（工作日）</label><input id="xw-f-days" data-xw-field="days" type="number" min="1" max="200" step="1" inputmode="numeric" value="${Number.isFinite(s.days) ? s.days : ''}"><small><span id="xw-f-range">${wkTplRange(s)}</span> <span>新建项目时还可以改日期。</span></small></div>${cards}`;
}
{
  const payload = planFlowPayload, dirty = planFlowDirty, problems = planFlowProblems, side = planFlowSide, tools = planFlowTools, insert = planFlowInsert, save = planFlowSave, open = planFlowOpen;
  const kids = s => s.mode==='group' || s.mode==='plain' ? s.cards.filter(k=>k.title.trim()).map(k=>({title:k.title.trim(),hours:Number(k.hours) || 0})) : [];
  planFlowPayload = function(flow){
    const out = payload(flow);
    if(flow.tpl) flow.phases.forEach((ph,i)=>ph.steps.forEach((s,j)=>Object.assign(out[i].steps[j],{offset:s.offset,days:s.days,hours:s.hours,kids:kids(s)})));
    return out;
  };
  planFlowDirty = function(flow){return dirty(flow) || Boolean(flow.tpl && flow.meta && JSON.stringify(flow.meta)!==flow.metaOrigin);};
  planFlowProblems = function(flow){
    const out = problems(flow);
    if(!flow.tpl) return out;
    const whole = (n,lo,hi) => Number.isInteger(n) && n >= lo && n <= hi;
    for(const ph of flow.phases) for(const s of ph.steps){
      const name = s.title.trim() || '未命名步骤';
      if(!whole(s.days,1,200)) out.push({uid:s.uid,text:`「${name}」的工期要填 1 到 200 个工作日。`});
      else if(!whole(s.offset,0,400)) out.push({uid:s.uid,text:`「${name}」排得太靠后了：整份流程最长 400 个工作日。`});
      const titles = kids(s).map(k=>k.title);
      if(new Set(titles).size!==titles.length) out.push({uid:s.uid,text:`「${name}」下面有重名的分支。`});
    }
    if(!flow.area) return out;
    const ph = flow.phases[0], title = flow.meta.title.trim(), taken = new Map((state.plan_kickoff?.steps || []).map(s=>[s.title,state.plan_kickoff.title]));
    for(const x of out) if(x.uid===ph.uid && x.text==='有一个阶段还没有名称。') x.text = '流程还没有名称。';
    for(const t of wkTemplates()){
      if(t.kind!=='area' || t.key===flow.tpl) continue;
      if(title && t.title===title) out.push({uid:ph.uid,text:`已经有一份流程叫「${title}」，请换一个名称。`});
      for(const s of t.phases[0].steps) taken.set(s.title,t.title);
    }
    for(const s of ph.steps){
      const other = taken.get(s.title.trim());
      if(other) out.push({uid:s.uid,text:`「${s.title.trim()}」在「${wkT(other)}」里已经有了，请换一个名称。`});
    }
    return out;
  };
  planFlowSide = function(flow){
    if(!flow.tpl) return side(flow);
    const found = flow.sel ? planFlowFind(flow,flow.sel) : null;
    if(flow.area && !found?.step) return wkTplMeta(flow);
    const html = side(flow), mark = '<div class="field"><label for="fp-f-guide">';
    if(!found?.step) return html;
    const extra = wkTplFields(found.step);
    return html.includes(mark) ? html.replace(mark,()=>extra+mark) : html+extra;
  };
  planFlowTools = function(flow){
    if(!flow.tpl || !flow.area) return tools(flow);
    return `<p class="fp-etip">${icon('book')}<span>新建项目选了这份流程，就按这里的步骤和工期铺好计划。已有的项目不受影响。</span></p>`;
  };
  planFlowInsert = function(phaseUid,index){
    const flow = planUi.flow;
    if(!flow?.tpl) return insert(phaseUid,index);
    const ph = flow.phases.find(x=>x.uid===phaseUid);
    if(!ph) return;
    if(ph.steps.length >= 12) return showToast('一个阶段最多 12 个步骤。',true);
    const before = ph.steps[index-1];
    const step = {uid:planUid(),id:null,key:'',title:'',weight:10,mode:'plain',optional:false,guide:'',used:false,kids:0,offset:before && Number.isFinite(before.offset+before.days) ? Math.min(400,before.offset+before.days) : 0,days:5,hours:0,cards:[]};
    // 新步骤接在前一步后面，再后面的步骤顺延。
    for(const lane of flow.phases) for(const o of lane.steps) if(Number.isInteger(o.offset) && o.offset >= step.offset) o.offset = Math.min(400,o.offset+step.days);
    ph.steps.splice(index,0,step);
    flow.note = '';
    planFlowSelect(step.uid,true);
  };
  planFlowSave = async function(){
    const flow = planUi.flow;
    if(!flow?.tpl) return save();
    if(flow.saving || planFlowProblems(flow).length) return;
    flow.saving = true;
    planFlowPaint('canvas');
    try{
      const body = {template:flow.tpl,phases:planFlowPayload(flow),base:flow.base};
      if(flow.area && JSON.stringify(flow.meta)!==flow.metaOrigin) body.meta = {title:flow.meta.title.trim(),discipline:flow.meta.discipline,note:flow.meta.note.trim()};
      const result = await api('plan-standard',{method:'POST',body});
      planUi.flow = null;
      await planReload();
      closeDialog();
      render();
      showToast(flow.area ? '流程已保存' : result.moved ? `标准流程已保存，${result.moved} 个还没排计划的项目已换成新流程` : '标准流程已保存');
    }catch(problem){
      flow.saving = false;
      flow.note = problem.message;
      planFlowPaint('canvas');
    }
  };
  // 能改标准流程的人，从「标准流程」按钮进来也用带标准日期和工时的这一张，免得存的时候把它们丢了。
  planFlowOpen = function(pid){return !Number(pid) && state.plan_standard?.can_edit && wkTemplate('standard') ? wkTplOpen('standard') : open(pid);};
  const undoPlan = wkUndoPlan;
  wkUndoPlan = function(path,method,body={}){
    let m;
    if(method==='POST' && path==='plan-standard'){
      const key = body.template || 'standard', t = wkTemplate(key);
      if(!t) return null;
      const was = JSON.parse(JSON.stringify({phases:t.phases,meta:{title:t.title,discipline:t.discipline || '',note:t.note || ''}}));
      return {label:'流程修改',after:()=>()=>wk.raw('plan-standard',{method:'POST',body:{template:key,phases:was.phases,...(t.kind==='area' ? {meta:was.meta} : {}),base:wkTemplate(key)?.updated_at || ''}})};
    }
    if(method==='POST' && path==='plan-templates') return {label:'新建流程',after:result=>result?.key ? ()=>wk.raw(`plan-templates/${result.key}`,{method:'DELETE',body:{purge:true}}) : null};
    if(method==='DELETE' && (m = /^plan-templates\/([a-z0-9]+)$/.exec(path))) return {label:'删除流程',after:()=>()=>wk.raw(`plan-templates/${m[1]}/restore`,{method:'POST',body:{}})};
    if(method==='POST' && (m = /^plan-templates\/([a-z0-9]+)\/restore$/.exec(path))) return {label:'恢复流程',after:()=>()=>wk.raw(`plan-templates/${m[1]}`,{method:'DELETE',body:{}})};
    return undoPlan(path,method,body);
  };
}
document.addEventListener('input',event=>{
  const el = event.target, flow = typeof planUi!=='undefined' ? planUi.flow : null;
  if(!flow?.tpl || !el.matches?.('[data-xw-field],[data-xw-meta],[data-xw-kid]')) return;
  const num = () => {const n = Number(el.value);return el.value.trim()!=='' && Number.isFinite(n) ? n : NaN;};
  if(el.dataset.xwMeta){
    flow.meta[el.dataset.xwMeta] = el.value;
    if(el.dataset.xwMeta==='title') flow.phases[0].title = el.value;
  }else{
    const found = flow.sel ? planFlowFind(flow,flow.sel) : null;
    if(!found?.step) return;
    if(el.dataset.xwField){
      const key = el.dataset.xwField, n = num(), s = found.step;
      if(key==='days'){
        // 工期变了，排在它后面的步骤跟着前后挪；和它同时进行的不动。
        const was = Number.isInteger(s.days) ? s.days : s.daysLast;
        if(Number.isInteger(n) && Number.isInteger(was) && Number.isInteger(s.offset)){
          const end = s.offset+was;
          for(const ph of flow.phases) for(const o of ph.steps) if(o!==s && Number.isInteger(o.offset) && o.offset >= end) o.offset = Math.max(0,o.offset+n-was);
        }
        if(Number.isInteger(n)) s.daysLast = n;
      }
      s[key] = key==='hours' ? (Number.isNaN(n) ? 0 : n) : n;
      if(key==='days'){const tip = document.getElementById('xw-f-range');if(tip) tip.textContent = wkTplRange(s);}
    }
    else{
      const [i,key] = el.dataset.xwKid.split(':'), card = found.step.cards[Number(i)];
      if(!card) return;
      card[key] = key==='hours' ? Number(el.value) || 0 : el.value;
    }
  }
  flow.note = '';
  planFlowPaint('canvas');
});
document.addEventListener('click',event=>{
  const flow = typeof planUi!=='undefined' ? planUi.flow : null, add = event.target.closest?.('[data-xw-kidadd]'), del = event.target.closest?.('[data-xw-kiddel]');
  if(!flow?.tpl || (!add && !del)) return;
  const found = flow.sel ? planFlowFind(flow,flow.sel) : null;
  if(!found?.step) return;
  if(add){if(found.step.cards.length < 20) found.step.cards.push({title:'',hours:0});}
  else found.step.cards.splice(Number(del.dataset.xwKiddel),1);
  planFlowPaint();
  if(add) [...dialog.querySelectorAll('.xw-kid input[data-xw-kid$=":title"]')].at(-1)?.focus();
});

/* ---------- 第五十七版：收拢 ----------
   用户的意见：页签太多，一件事分在好几处。这一版去掉进度表、工时、卡点、本地项目流程四个页签和项目弹窗；
   「人员」讲每个人手上有哪些项目；侧栏里最近打开的项目排在最前面。 */
function localTabs(){
  if(typeof localDesk!=='undefined') localDesk.tab = 'dispatch';
  const current = navPage()==='plan' ? 'people' : 'dispatch';
  return `<div class="tabs project-lines" aria-label="项目的看法">${[['dispatch','全部项目','local-tab'],['people','人员','view-plan-view']].map(([id,name,action])=>`<button type="button" data-action="${action}" data-id="${id}" aria-pressed="${current===id}"><span>${name}</span></button>`).join('')}</div>`;
}
function planView(){return 'people';}
function planToolbar(){
  const f = planState;
  const search = `<label class="search fp-search">${icon('search')}<input type="search" data-plan-q value="${esc(f.q)}" placeholder="搜索姓名、分组、项目" aria-label="搜索姓名、分组、项目" autocomplete="off"></label>`;
  const discPick = `<select class="fp-owner-pick" data-wx-pf="disc" aria-label="专业">${option('','全部专业',f.disc)}${PLAN_DISCIPLINES.map(d=>option(d,d,f.disc)).join('')}</select>`;
  return `<div class="fp-bar-top xg-bar-top">${search}${discPick}<span class="grow"></span></div>`;
}
function planBody(){return wkPeopleView();}
function planPage(){
  const flowBtn = wkSuper() ? (sideOrder().hidden.has('flows') ? `<a class="button" href="#flows" title="你把侧栏里的「流程库」隐藏了，从这里也能进">${icon('layers')}<span>流程库</span></a>` : '') : `<button type="button" class="button" data-action="view-plan-flow" data-id="0" title="${state.plan_standard?.can_edit ? '查看和修改部门的标准流程' : '查看部门的标准流程'}">${icon('layers')}<span>标准流程</span></button>`;
  return `${pageHead('项目','',flowBtn)}${localTabs()}<section class="fp fp-page" aria-label="人员">${planToolbar()}<div id="fp-body" class="fp-body is-people">${planBody()}</div></section>`;
}
/* 「人员」：一个人一行，右边是他手上还没结束的项目。项目里他名下的步骤和任务各数一个数，逾期的单独标出来。
   没有项目的人排在最后，一眼看得出谁手上是空的。 */
function wkPeopleProjects(){
  const open = new Map(state.projects.filter(p=>p.status!=='closed').map(p=>[p.id,p])), people = new Map();
  const at = (mid,pid) => {
    if(mid==null || !open.has(pid)) return null;
    if(!people.has(mid)) people.set(mid,new Map());
    const mine = people.get(mid);
    if(!mine.has(pid)) mine.set(pid,{p:open.get(pid),steps:0,tasks:0,late:0,next:'',start:'',end:'',run:false});
    return mine.get(pid);
  };
  const due = (r,day) => {if(day && (!r.next || day < r.next)) r.next = String(day).slice(0,10);};
  const span = (r,from,to) => {
    const a = String(from || to || '').slice(0,10), b = String(to || from || '').slice(0,10);
    if(a && (!r.start || a < r.start)) r.start = a;
    if(b && (!r.end || b > r.end)) r.end = b;
  };
  for(const c of state.plan_cards || []){
    if(!planLeaf(c) || !planOpen(c)) continue;
    const r = at(c.owner_id,c.project_id);
    if(!r) continue;
    r.steps += 1;if(planLate(c)) r.late += 1;due(r,planDue(c));
    const sp = planSpan(c);span(r,c.actual_start || sp.start,sp.due);if(c.status!=='todo') r.run = true;
  }
  for(const t of state.tasks){
    if(t.status==='done' || t.auto) continue;
    const r = at(t.assignee_id,t.project_id);
    if(!r) continue;
    r.tasks += 1;if(isLate(t)) r.late += 1;due(r,t.due_at);
    span(r,t.status==='pending' ? t.due_at : t.received_at || t.created_at,t.due_at);if(t.status!=='pending') r.run = true;
  }
  return people;
}
function wkPeopleView(){
  // 和原来的人员时间线同一种图，只是一条是一个项目：从他在这个项目里最早开始的一件事，到最晚到期的一件。
  const map = wkPeopleProjects(), f = planState, q = String(f.q || '').trim().toLowerCase();
  const rows = [];
  for(const m of wkPeople()){
    if(f.disc && wkDiscOf(m)!==f.disc) continue;
    let list = [...(map.get(m.id)?.values() || [])];
    if(q && !`${m.name} ${m.team || ''} ${m.account || ''}`.toLowerCase().includes(q)){
      list = list.filter(r=>`${r.p.name} ${r.p.code}`.toLowerCase().includes(q));
      if(!list.length) continue;
    }
    rows.push({m,list});
  }
  if(!rows.length) return quiet('users','没有符合条件的人','换一个条件，或者清空搜索。',`<button type="button" class="button" data-action="view-plan-clear">清空筛选</button>`);
  rows.sort((a,b)=>Number(b.m.id===state.user.id)-Number(a.m.id===state.user.id) || Number(Boolean(b.list.length))-Number(Boolean(a.list.length)) || b.list.length-a.list.length || a.m.name.localeCompare(b.m.name,'zh-CN'));
  const WEEKS = 12, DAYS = WEEKS*7, LANE = 26, today = dayOf(todayDate());
  const min = addDays(today,-((today.getDay()+6)%7)-7), last = addDays(min,DAYS-1);
  const pos = d => dayGap(min,d)*100/DAYS;
  let weeks = '';
  for(let i = 0; i < WEEKS; i++){
    const d = addDays(min,i*7);
    weeks += `<span class="${i===1 ? 'is-now' : ''}" style="left:${i*100/WEEKS}%;width:${100/WEEKS}%">${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}</span>`;
  }
  const marks = `<i class="fp-ld-week" style="left:${100/WEEKS}%;width:${100/WEEKS}%" aria-hidden="true"></i><i class="fp-ld-today" style="left:${pos(today)+50/DAYS}%" aria-hidden="true"></i>`;
  const row = ({m,list}) => {
    const bars = [];let undated = 0, later = 0, late = 0;
    for(const r of list){
      if(r.late) late += 1;
      const from = r.start || r.next, to = r.end || r.next;
      if(!from){undated++;continue;}
      const tone = r.late ? 'late' : r.run ? 'run' : 'plan';
      const a = dayOf(from), b = tone==='late' && dayOf(to) < today ? today : dayOf(to);
      if(a > last){later++;continue;}
      if(b < min) continue;
      bars.push({r,tone,from,to,a:a < min ? min : a,b:b > last ? last : b});
    }
    bars.sort((x,y)=>x.a-y.a || x.b-y.b);
    const lanes = [];
    for(const bar of bars){
      let i = lanes.findIndex(end=>end < bar.a);
      if(i < 0){i = lanes.length;lanes.push(bar.b);}else lanes[i] = bar.b;
      bar.lane = i;
    }
    const html = bars.map(({r,tone,from,to,a,b,lane})=>{
      const work = [r.steps ? wkT(`${r.steps} 个步骤`) : '',r.tasks ? wkT(`${r.tasks} 个任务`) : '',r.late ? wkT(`逾期 ${r.late} 项`) : ''].filter(Boolean).join(' · ');
      const thin = dayGap(a,b)+1 < 9, tip = `${r.p.name} · ${work} · ${shortDay(from)} – ${shortDay(to)}`;
      return `<button type="button" class="fp-ld-bar ${tone}${thin ? ' is-thin' : ''}" style="left:${pos(a)}%;width:${(dayGap(a,b)+1)*100/DAYS}%;top:${6+lane*LANE}px" data-action="project" data-id="${r.p.id}" title="${esc(tip)}"${thin ? ` aria-label="${esc(tip)}"` : ''}>${thin ? '' : `<span>${esc(r.p.name)}</span><small>${esc(work)}</small>`}</button>`;
    }).join('');
    const facts = [m.team ? `<span class="fp-ld-team">${esc(m.team)}</span>` : '',list.length ? `<span class="fp-p-n"><b>${list.length}</b><span>${wkT('个项目')}</span></span>` : `<span class="fp-ld-more">没有进行中的项目</span>`,late ? `<span class="fp-g-late">${wkT(`${late} 个项目有逾期`)}</span>` : '',later ? `<span class="fp-ld-more">${wkT(`${later} 个在十周以后`)}</span>` : '',undated ? `<span class="fp-ld-more">${wkT(`${undated} 个没排日期`)}</span>` : ''].join('');
    return `<li class="fp-ld-row"><div class="fp-ld-name"><span class="fp-p-who">${who(m.id)}</span><span class="fp-ld-facts">${facts}</span></div><div class="fp-ld-track" style="height:${Math.max(1,lanes.length)*LANE+10}px">${marks}${html}</div></li>`;
  };
  const legend = `<div class="gt-legend is-dots" aria-label="颜色说明">${[['plan','待开始'],['run','进行中'],['late','有逾期']].map(([tone,label])=>`<span><i class="${tone}"></i>${label}</span>`).join('')}</div>`;
  return `<section class="fp-ld xq-ld" aria-label="按人员的时间线"><div class="table-scroll fp-ld-scroll" tabindex="0"><div class="fp-ld-box">
    <div class="fp-ld-head"><div class="fp-ld-name"><span>人员</span></div><div class="fp-ld-track fp-ld-weeks">${weeks}<b class="fp-ld-flag" style="left:${pos(today)+50/DAYS}%">今天</b></div></div>
    <ul class="fp-ld-list">${rows.map(row).join('')}</ul></div></div><footer class="fp-ld-foot">${legend}<span class="fp-ld-hint">一条是一个项目：从这个人在项目里最早的一件事到最晚到期的一件。点一条进项目。</span></footer></section>`;
}
/* 点项目直接进项目页，不再先弹一个窗。 */
function showProject(p){
  const target = `#projects/project/${p.id}`;
  closeDialog();
  if(location.hash!==target) location.hash = target;
}
/* 菜单贴着页面左边的时候，原来会伸到侧栏下面被盖住：左边界按主内容区算。 */
function menuFit(menu){
  const list = menu.querySelector(':scope>.menu-list');
  if(!list) return;
  list.style.translate = '';
  if(!menu.open) return;
  const r = list.getBoundingClientRect(), pad = 8, host = menu.closest('.main,dialog')?.getBoundingClientRect();
  const left = Math.max(0,host?.left || 0)+pad, right = Math.min(document.documentElement.clientWidth,host?.right || Infinity)-pad;
  const dx = r.left < left ? left-r.left : r.right > right ? Math.max(left-r.left,right-r.right) : 0;
  if(dx) list.style.translate = `${Math.round(dx)}px 0`;
}
/* 侧栏「项目」下面：最近打开的排在最前面，没打开过的还按原来的急缓排。 */
function wkRecent(){const list = typeof uiPref==='function' ? uiPref('recent') : null;return Array.isArray(list) ? list.map(String) : [];}
function wkRecentTouch(pid){
  const id = String(pid), list = wkRecent();
  if(list[0]===id || typeof uiPrefSet!=='function') return;
  uiPrefSet('recent',[id,...list.filter(x=>x!==id)].slice(0,12));
}
function sideProjects(){
  const open = state.projects.filter(p=>p.status!=='closed');
  const here = projectCtx(), onList = (navPage()==='projects' && !here) || navPage()==='plan';
  const recent = wkRecent(), at = p => {const i = recent.indexOf(String(p.id));return i < 0 ? 99 : i;};
  const rank = p => typeof projectUrgency==='function' ? projectUrgency(p) : 0;
  const shown = sideProjectsOpen();
  let list = shown ? [...open].sort((x,y)=>at(x)-at(y) || rank(y)-rank(x) || String(x.due_at || '9999').localeCompare(String(y.due_at || '9999'))).slice(0,6) : [];
  const current = here && !list.some(p=>String(p.id)===here) ? fromId(state.projects,here) : null;
  if(current) list.push(current);
  const row = p => `<div class="lk-row"><a class="lk-link lk-proj" href="#projects/project/${p.id}" data-project="${p.id}" aria-label="${esc(p.name)}"${String(p.id)===here ? ' aria-current="page"' : ''}>${projectTile(p,'sm')}<span>${esc(p.name)}</span></a>${canRootTask() ? `<button type="button" class="lk-add" data-action="new-task" data-project="${p.id}" title="派发任务" aria-label="在 ${esc(p.name)} 派发任务">${icon('plus')}</button>` : ''}</div>`;
  return `<nav class="lk-nav lk-projects${shown ? '' : ' is-folded'}" aria-label="项目"><div class="lk-sec"><a class="lk-link" href="#projects" title="项目"${onList ? ' aria-current="page"' : here ? ' data-within="1"' : ''}>${icon('folder')}<span>项目</span><b class="lk-count">${open.length}</b></a>${canProject() ? `<button type="button" class="lk-secbtn" data-action="new-project" aria-label="新建项目" title="新建项目">${icon('plus')}</button>` : ''}</div>${list.map(row).join('')}${shown && open.length > list.length ? `<a class="lk-link lk-all" href="#projects"><span>全部 ${open.length} 个项目</span></a>` : ''}${shown && !open.length ? '<p class="lk-none">暂无项目</p>' : ''}</nav>`;
}
{
  const page0 = projectPage;
  projectPage = function(){
    const pid = projectCtx();
    if(pid && fromId(state.projects,pid)) wkRecentTouch(pid);
    return page0();
  };
}

/* ---- 流程库的编辑：只填工期；步骤只有一种类型；每一步、整份流程各是多少个工作日都写在图上 ---- */
function wkTplRange(s){return Number.isInteger(s.offset) && Number.isInteger(s.days) ? wkT(`交底后第 ${s.offset+1} 到 ${s.offset+s.days} 个工作日。`) : '';}
function wkTplTotal(flow){return flow.phases.flatMap(ph=>ph.steps).reduce((m,s)=>Math.max(m,(Number(s.offset) || 0)+(Number(s.days) || 0)),0);}
function planModeBadge(s){
  const days = planUi.flow?.tpl && Number.isInteger(s.days) ? `<span class="xw-d">${wkT(`${s.days} 天`)}</span>` : '';
  const kids = (s.cards || []).filter(k=>k.title.trim()).length || (planUi.flow?.tpl ? 0 : s.kids || 0);
  return `${days}${kids ? `<span class="fp-rule">${wkT(`${kids} 个分支`)}</span>` : ''}${s.mode==='approval' ? '<span class="fp-rule">需审批</span>' : s.mode==='shared' ? '<span class="fp-rule">共用草稿</span>' : ''}${s.optional ? '<span class="fp-rule">可免做</span>' : ''}`;
}
{
  const canvas = planFlowCanvas, side = planFlowSide, act = planFlowAct;
  planFlowCanvas = function(flow){
    const html = canvas(flow);
    return flow.tpl ? `<p class="xw-total">${icon('calendar')}<span>${wkT(`整份流程 ${wkTplTotal(flow)} 个工作日`)}</span><small>每个步骤上写着它自己的工期。</small></p>${html}` : html;
  };
  // 步骤只有一种：类型那一栏不再出现（原来标准流程里要审批的和共用草稿的两步照旧）。
  planFlowSide = function(flow){return side(flow).replace(/<div class="field fp-emodes">[\s\S]*?<\/div>/,'');};
  planFlowAct = function(action){
    const flow = planUi.flow;
    if(flow?.tpl && action==='delete'){
      const s = (flow.sel ? planFlowFind(flow,flow.sel) : null)?.step;
      act(action);
      if(s && !s.used && Number.isInteger(s.offset) && Number.isInteger(s.days)){
        // 删掉的步骤后面空出来的那几天收回去；有别的步骤和它同时进行时不收。
        const end = s.offset+s.days, all = flow.phases.flatMap(ph=>ph.steps);
        s.pulled = all.some(o=>o.offset < end && o.offset+o.days > s.offset) ? 0 : s.days;
        if(s.pulled){for(const o of all) if(o.offset >= end) o.offset -= s.pulled;planFlowPaint();}
      }
      return;
    }
    if(flow?.tpl && action==='undo'){
      const s = flow.undo?.step;
      if(s?.pulled){for(const o of flow.phases.flatMap(ph=>ph.steps)) if(o.offset >= s.offset) o.offset += s.pulled;s.pulled = 0;}
    }
    return act(action);
  };
}

/* ---- 步骤的留言：卡点功能去掉了，原来的「进展和卡点」就是留言；图纸以外的文件在这里附上 ---- */
function planNotesSection(c,d){
  if(!d) return '';
  const draft = planUi.noteDraft.get(String(c.id)) || {text:'',blocker:false};
  const list = d.notes.length ? `<ol class="fp-notes">${d.notes.map(n=>{
    const m = member(n.author_id);
    return `<li class="fp-n"><span class="th-face">${m ? avatar(m) : '<span class="avatar" aria-hidden="true">?</span>'}</span><div class="fp-n-main"><p class="th-head"><strong>${esc(memberName(n.author_id))}</strong>${ago(n.created_at)}${n.can_delete ? `<button type="button" class="cell-edit" data-action="view-plan-notedel" data-id="${n.id}" data-card="${c.id}" aria-label="删除留言" title="删除留言">${icon('trash')}</button>` : ''}</p><p class="th-text">${esc(n.body).replace(/\n/g,'<br>')}</p></div></li>`;
  }).join('')}</ol>` : '<p class="th-none">还没有留言。进展、要等的东西，写在这里，项目里的人都看得到。</p>';
  const plain = c.mode!=='approval';
  const files = plain && (d.files.length || (planUi.busy.get(String(c.id)) || []).length) ? `<div class="xd-files" data-plan-files="${c.id}"><div class="th-files-body">${planFilesHtml(c,d)}</div></div>` : '';
  const attach = plain && d.can_upload ? `<label class="button compact th-add" title="图纸以外的文件附在这里">${icon('clip')}<span>附件</span><input type="file" multiple data-plan-upload="${c.id}"></label>` : '';
  const form = d.can_write ? `<form class="fp-note-form" data-plan-note="${c.id}" novalidate><textarea name="body" rows="2" maxlength="500" placeholder="写一条留言" aria-label="留言">${esc(draft.text)}</textarea><div class="fp-note-bar">${attach}<span class="grow"></span><button type="submit" class="button primary compact">发送</button></div><p class="sub-error" role="alert" hidden></p></form>` : attach;
  return `<section class="detail-section fp-notes-sec"><h3><span>留言</span>${d.notes.length ? `<b class="th-n">${d.notes.length}</b>` : ''}</h3>${list}${files}${form}</section>`;
}

/* 添加分支：原来只有图纸步骤能加「图纸卡片」，现在每个步骤都能分。 */
function planAddOpen(id){
  const c = planOf(id), types = PLAN_TYPES[c.kind] || [], have = new Set(planKids(c.id).filter(k=>!k.unit).map(k=>k.title));
  const mine = state.user.discipline || '';
  const chips = types.length ? `<div class="fp-types" role="group" aria-label="常用图纸类型">${types.map(t=>`<label class="fp-type"><input type="checkbox" name="pick" value="${esc(t)}"><span>${t}</span></label>`).join('')}</div>` : '';
  const first = !planKids(c.id).length && (c.owner_id!=null || c.start_at || c.due_at);
  const content = `${planFormOf(c)}<div class="field"><label for="field-custom">分支名称 <span class="muted" aria-hidden="true">*</span></label>${chips}<input id="field-custom" name="custom" maxlength="120" autocomplete="off" placeholder="${types.length ? '其他名称，多个用顿号或逗号隔开' : '多个用顿号或逗号隔开'}"><small>一个名称建一个分支，负责人和日期先填成一样的，之后可以逐个改。${first ? '分了分支以后，这一步的负责人、日期和进度由分支决定。' : ''}</small></div>
    <div class="fp-form-2">${field('unit','单元（可不填）','',{attrs:'maxlength="60" placeholder="WBS 号或批次"',hint:'一个项目有几台、几批不同日期时，用它分开。'})}${selectField('discipline','专业',option('','不分专业',mine)+PLAN_DISCIPLINES.map(x=>option(x,x,mine)).join(''))}</div>
    ${selectField('owner_id','负责人',planPeopleOptions(c.owner_id ?? '','未指定'))}<div class="fp-form-2">${field('start_at','计划开始',c.start_at || '',{type:'date'})}${field('due_at','计划完成',c.due_at || '',{type:'date'})}</div>`;
  openDialog('添加分支',content,{form:'plan-add',id:c.id,footer:`${btn('取消','close')}<button type="submit" class="button primary">添加</button>`});
  for(const box of dialog.querySelectorAll('.fp-type input')) if(have.has(box.value)){box.disabled = true;box.closest('.fp-type').title = '已经有这个分支了';}
}

/* ---------- 第五十七版（二）：步骤弹窗、概览、里程碑、新建项目时改日期 ---------- */
/* 概览里点一个圆点或一行步骤：不跳到计划页，就在当前页弹出这个步骤（和计划里展开的是同一块：交图纸、留言）。 */
function wkStepPop(id){
  const c = planOf(id);
  if(!c) return;
  openDialog(planTitle(c),`<div class="xd xd-pop" data-xd="${c.id}">${wkPopSum(c)}${wkPanel(c)}</div>`,{wide:true});
  planLoad(c.id,true);
}
// 弹窗里没有表格那一行，所以最上面补一行：状态、负责人、计划日期。
function wkPopSum(c){
  const span = planSpan(c), kids = planGrouped(c) ? planKids(c.id) : [];
  const who = kids.length ? planFaces(kids) : c.owner_id==null ? `<span class="fp-none">未指定</span>` : planWho(c.owner_id,true);
  return `<div class="xd-sum">${planTag(c)}<span class="xd-sum-i"><small>负责人</small>${who}</span><span class="xd-sum-i"><small>计划</small>${planRange(span.start,span.due)}</span></div>`;
}
{
  const paint0 = wkPanelPaint;
  wkPanelPaint = function(id){
    paint0(id);
    const c = planOf(id);
    if(c) for(const box of document.querySelectorAll(`.xd-pop[data-xd="${CSS.escape(String(id))}"]`)) box.insertAdjacentHTML('afterbegin',wkPopSum(c));
  };
}

/* 里程碑：项目里不是任务的日子（到货、发运、客户评审）。甘特图上是一行菱形加一条竖线，流程和表格上面是一排，概览里也有。 */
function wkMiles(pid){return (state.plan_milestones || []).filter(m=>m.project_id===Number(pid)).sort((a,b)=>String(a.due_at).localeCompare(String(b.due_at)) || a.id-b.id);}
function wkMileTone(m){return m.done_at ? 'done' : m.due_at < todayDate() ? 'late' : 'plan';}
function wkMileWhen(m){
  if(m.done_at) return '已到';
  const left = dayGap(dayOf(todayDate()),dayOf(m.due_at));
  return left===0 ? '今天' : left > 0 ? `还有 ${left} 天` : `已过 ${-left} 天`;
}
function wkMileCan(p){return Boolean(p) && p.status!=='closed' && wkManager(p.id);}
function wkMileChip(m){
  const tone = wkMileTone(m), tip = m.note ? ` title="${esc(m.note)}"` : '';
  const inner = `<i class="xm-d is-${tone}" aria-hidden="true"></i><span class="xm-t">${esc(m.title)}</span><em>${planDay(m.due_at)}</em><small>${wkMileWhen(m)}</small>`;
  return m.can_edit ? `<button type="button" class="xm-chip is-${tone}" data-action="view-wx-mile" data-id="${m.id}" data-project="${m.project_id}"${tip}>${inner}</button>` : `<span class="xm-chip is-${tone}"${tip}>${inner}</span>`;
}
function wkMileStrip(p){
  const list = wkMiles(p.id), can = wkMileCan(p);
  if(!list.length && !can) return '';
  const add = can ? `<button type="button" class="xm-add" data-action="view-wx-mile" data-id="" data-project="${p.id}" title="到货、发运这类不是任务的日子">${icon('plus')}<span>添加里程碑</span></button>` : '';
  return `<div class="xm" role="group" aria-label="里程碑"><span class="xm-k"><span>里程碑</span></span>${list.length ? list.map(wkMileChip).join('') : '<span class="xm-none">到货、发运这类不是任务的日子记在这里，甘特图上会标出来。</span>'}${add}</div>`;
}
function wkMileOpen(pid,id){
  const m = id ? (state.plan_milestones || []).find(x=>x.id===Number(id)) : null, p = project(Number(m ? m.project_id : pid));
  if(!p) return;
  const done = m ? `<label class="fp-check"><input type="checkbox" name="done"${m.done_at ? ' checked' : ''}><span>已经到了</span></label>` : '';
  const content = `<p class="fp-form-of"><span>${esc(p.name)}</span></p>${field('title','名称',m?.title || '',{required:true,attrs:'maxlength="60" autocomplete="off" placeholder="例如：设备到货"'})}${field('due_at','日期',m?.due_at || '',{type:'date',required:true})}${field('note','说明（可不填）',m?.note || '',{attrs:'maxlength="200" autocomplete="off"'})}${done}`;
  const drop = m ? `<button type="button" class="button danger xm-del" data-action="view-wx-miledel" data-id="${m.id}">删除</button>` : '';
  openDialog(m ? '编辑里程碑' : '添加里程碑',content,{form:'wk-mile',id:m ? m.id : '',projectId:p.id,footer:`${drop}${btn('取消','close')}<button type="submit" class="button primary">保存</button>`});
}
{
  const more0 = wkSubmitMore;
  wkSubmitMore = async function(form,kind,value,data){
    if(kind!=='mile') return more0(form,kind,value,data);
    const id = form.dataset.id, body = {title:value('title'),due_at:value('due_at'),note:value('note')};
    if(!body.title) throw new Error('请填写里程碑的名称。');
    if(!body.due_at) throw new Error('请填写里程碑的日期。');
    if(id){body.done = Boolean(data.get('done'));await api(`milestones/${encodeURIComponent(id)}`,{method:'PATCH',body});}
    else await api(`projects/${encodeURIComponent(form.dataset.project)}/milestones`,{method:'POST',body});
    return false;
  };
  const act0 = wkViewAction;
  wkViewAction = function(button,name,id){
    if(name==='pop'){wkStepPop(id);return true;}
    if(name==='mile'){wkMileOpen(Number(button.dataset.project) || viewState.pid,Number(id) || null);return true;}
    if(name==='miledel'){
      api(`milestones/${encodeURIComponent(id)}`,{method:'DELETE',body:{}}).then(async()=>{await planReload();closeDialog();render();showToast('里程碑已删除');}).catch(error=>showToast(error.message,true));
      return true;
    }
    return act0(button,name,id);
  };
  const undo0 = wkUndoPlan;
  wkUndoPlan = function(path,method,body={}){
    let m;
    const mile = id => (state.plan_milestones || []).find(x=>x.id===Number(id));
    if(method==='POST' && /^projects\/\d+\/milestones$/.test(path)) return {label:'添加里程碑',after:result=>result?.id ? ()=>wk.raw(`milestones/${result.id}`,{method:'DELETE',body:{}}) : null};
    if((m = /^milestones\/(\d+)$/.exec(path))){
      const was = mile(m[1]);
      if(!was) return null;
      const prev = {title:was.title,due_at:was.due_at,note:was.note || '',done:Boolean(was.done_at)};
      if(method==='PATCH') return {label:'里程碑修改',after:()=>()=>wk.raw(path,{method:'PATCH',body:prev})};
      if(method==='DELETE') return {label:'删除里程碑',after:()=>()=>wk.raw(`projects/${was.project_id}/milestones`,{method:'POST',body:prev})};
    }
    return undo0(path,method,body);
  };
  // 甘特图的时间范围把里程碑也算进去；最上面加一行里程碑，每个里程碑一条竖线一直画到底。
  wkGanttRange = function(p,rows){
    const today = todayDate(), dates = [today,...wkMiles(p.id).map(m=>m.due_at)];
    for(const c of rows){const s = planSpan(c);dates.push(s.start,s.due,c.actual_start,c.actual_end);}
    if(p.due_at) dates.push(String(p.due_at).slice(0,10));
    const known = dates.filter(Boolean).sort();
    let min = addDays(dayOf(known[0]),-7), max = addDays(dayOf(known.at(-1)),21);
    min = addDays(min,-((min.getDay()+6)%7));
    max = addDays(max,(7-max.getDay())%7);
    return {min,max,days:dayGap(min,max)+1};
  };
  const gantt0 = wkGantt;
  wkGantt = function(p){
    const html = gantt0(p), list = wkMiles(p.id), can = wkMileCan(p), shown = wkShown(p.id);
    if(!shown.length || (!list.length && !can)) return html;
    const rows = shown.flatMap(({c,kids})=>[c,...kids]), W = wkZoom()==='week' ? 12 : 26, {min,days} = wkGanttRange(p,rows), width = days*W;
    const x = value => dayGap(min,dayOf(value))*W+W/2;
    // 同一天有几个里程碑时一个一行往下排（这一行跟着变高），不叠在一起；名称的宽度量到下一个有里程碑的日子。
    const days_ = [...new Set(list.map(m=>m.due_at))].sort(), seen = new Map();
    const lineH = 24, tall = 36+lineH*(Math.max(1,...days_.map(d=>list.filter(m=>m.due_at===d).length))-1);
    const marks = list.map(m=>{
      const nth = seen.get(m.due_at) || 0, next = days_[days_.indexOf(m.due_at)+1];
      seen.set(m.due_at,nth+1);
      const tone = wkMileTone(m), room = next ? x(next)-x(m.due_at)-24 : 260;
      const label = room >= 56 ? `<span class="wg-m-t" style="max-width:${Math.min(room,260)}px">${esc(m.title)}</span>` : '';
      const tip = esc(`${m.title} · ${m.due_at}${m.note ? ` · ${m.note}` : ''}`);
      const place = `left:${x(m.due_at)}px;top:${18+lineH*nth}px`;
      return m.can_edit ? `<button type="button" class="wg-m is-${tone}" style="${place}" data-action="view-wx-mile" data-id="${m.id}" data-project="${p.id}" title="${tip}"><i aria-hidden="true"></i>${label}</button>` : `<span class="wg-m is-${tone}" style="${place}" title="${tip}"><i aria-hidden="true"></i>${label}</span>`;
    }).join('');
    const add = can ? `<button type="button" class="wg-m-add" data-action="view-wx-mile" data-id="" data-project="${p.id}" aria-label="添加里程碑" title="添加里程碑">${icon('plus')}</button>` : '';
    const row = `<li class="wg-ph wg-ms"${tall > 36 ? ` style="height:${tall}px"` : ''}><div class="wg-name"><strong>里程碑</strong>${add}</div><div class="wg-track" style="width:${width}px">${marks}</div></li>`;
    // 一天只画一条竖线；这一天有逾期的画红色，全部完成画绿色。
    const dayTone = d => {const ms = list.filter(m=>m.due_at===d);return ms.some(m=>wkMileTone(m)==='late') ? 'late' : ms.every(m=>wkMileTone(m)==='done') ? 'done' : wkMileTone(ms[0]);};
    const lines = days_.map(d=>`<i class="wg-mline is-${dayTone(d)}" style="left:${x(d)}px"></i>`).join('');
    return html.replace('<ul class="wg-list" style="--wg-grid:1">',found=>found+row).replace('<i class="wg-now"',found=>lines+found);
  };
  const sheet0 = wkSheet, flow0 = wkFlow;
  wkSheet = function(p){return wkMileStrip(p)+sheet0(p);};
  wkFlow = function(p){return wkMileStrip(p)+flow0(p);};
}

/* 概览最上面的「阶段进度」：正在做的那个阶段放大，占一整行，每个步骤写出名称、负责人和日期；其余阶段缩成小块。
   点任何一个步骤都在当前页弹出，不离开概览。里程碑排在阶段上面。 */
function wkOverview(p){
  if(!planHas(p.id)) return '';
  const cards = planCards(p.id), leafs = cards.filter(planLeaf), ready = planReady(p.id);
  const dues = leafs.map(planDue).filter(Boolean).sort(), end = dues.at(-1) || '';
  const fact = (label,value,tone='') => `<div class="wo-f${tone ? ` is-${tone}` : ''}"><dt>${label}</dt><dd>${value}</dd></div>`;
  const facts = [];
  if(p.kickoff_at) facts.push(fact('交底',`<b>${planDay(p.kickoff_at)}</b>`));
  if(end){
    const delivery = p.due_at ? String(p.due_at).slice(0,10) : '', gap = delivery ? dayGap(dayOf(end),dayOf(delivery)) : null;
    facts.push(fact('计划排到',`<b>${planDay(end)}</b>${gap == null ? '' : gap >= 0 ? `<small>比交付早 ${gap} 天</small>` : `<small>比交付晚 ${-gap} 天</small>`}`,gap != null && gap < 0 ? 'bad' : ''));
  }
  if(p.due_at && p.status!=='closed'){const left = dayGap(dayOf(todayDate()),dayOf(p.due_at));facts.push(fact('截止日期',`<b>${planDay(p.due_at)}</b><small>${left >= 0 ? `还有 ${left} 天` : `已过 ${-left} 天`}</small>`,left < 0 ? 'bad' : ''));}
  const late = leafs.filter(planLate).length;
  facts.push(fact('步骤完成',`<b>${leafs.filter(planClosed).length}/${leafs.length}</b>${late ? `<small>逾期 ${late} 项</small>` : ''}`,late ? 'bad' : ''));
  const lanes = planPhases(p.id).map(ph=>({ph,tops:planTop(p.id,ph.key)})).filter(x=>x.tops.length);
  const openOf = tops => tops.flatMap(c=>planGrouped(c) ? planKids(c.id) : [c]).filter(planOpen);
  const focus = p.status==='closed' ? null : lanes.find(x=>openOf(x.tops).some(c=>c.status!=='todo')) || lanes.find(x=>openOf(x.tops).length) || null;
  const when = c => planLate(c) ? `<em class="is-late">逾期 ${-planLeft(c)} 天</em>` : planDue(c) ? `<em>${planDay(planDue(c))}</em>` : '<em class="fp-none">未排期</em>';
  const line = c => {
    const parent = c.parent_id!=null ? planOf(c.parent_id) : null, m = c.owner_id!=null ? member(c.owner_id) : null;
    return `<button type="button" class="wo-step" data-action="view-wx-pop" data-id="${c.id}">${planGlyph(c)}<span class="wo-step-t">${parent ? `<small>${esc(planT(parent.title))}</small>` : ''}<span>${esc(planT(c.title))}</span></span>${m ? `<span class="wo-face" title="${esc(m.name)}">${avatar(m)}</span>` : `<span class="wo-face fp-none">${wkT('未指定')}</span>`}${when(c)}</button>`;
  };
  const nowNext = tops => {
    const open = openOf(tops), now = open.find(c=>c.status!=='todo') || open[0], next = open.find(c=>c!==now);
    return {open,now,next};
  };
  const dotTip = c => {const tone = planStepTone(c);return esc(`${planTitle(c)}｜${planT(tone==='late' ? '逾期' : PLAN_LABEL[c.status])}${planDue(c) ? `｜${planDue(c)}` : ''}`);};
  const small = ({ph,tops}) => {
    const dots = tops.map(c=>`<button type="button" class="wo-dot is-${planStepTone(c)}" data-action="view-wx-pop" data-id="${c.id}" title="${dotTip(c)}" aria-label="${esc(planTitle(c))}"></button>`).join('<i class="wo-link" aria-hidden="true"></i>');
    const {open,now} = nowNext(tops);
    const body = !open.length ? `<p class="wo-done">${icon('check')}<span>这一段的步骤都已结束。</span></p>` : `<div class="wo-now"><span class="wo-k">${now.status==='todo' ? '下一步' : '现在'}</span>${line(now)}</div>`;
    return `<section class="wo-lane" aria-label="${esc(ph.title)}"><header><h4>${esc(ph.title)}</h4><span class="wo-count">${tops.filter(planClosed).length}/${tops.length}</span></header><div class="wo-dots">${dots}</div>${body}</section>`;
  };
  const big = ({ph,tops}) => {
    const node = c => {
      const tone = planStepTone(c), kids = planGrouped(c) ? planKids(c.id) : [], m = !kids.length && c.owner_id!=null ? member(c.owner_id) : null;
      const lateKids = kids.filter(planLate).length;
      const sub = c.status==='skipped' ? '<em>不需要</em>' : c.status==='done' ? `<em>${c.actual_end ? planDay(c.actual_end) : '已完成'}</em>` : lateKids ? `<em class="is-late">逾期 ${lateKids} 项</em>` : when(c);
      return `<li class="is-${tone}"><button type="button" class="wo-node" data-action="view-wx-pop" data-id="${c.id}" title="${dotTip(c)}"><span class="wo-dot is-${tone}" aria-hidden="true"></span><span class="wo-node-t">${esc(planT(c.title))}</span><span class="wo-node-s">${m ? `<span class="wo-face" title="${esc(m.name)}">${avatar(m)}</span>` : ''}${kids.length ? `<b>${kids.filter(planClosed).length}/${kids.length}</b>` : ''}${sub}</span></button></li>`;
    };
    const {now,next} = nowNext(tops), pct = planPhasePct(p.id,ph.key);
    return `<section class="wo-lane is-focus" aria-label="${esc(ph.title)}"><header><span class="wo-cur">当前阶段</span><h4>${esc(ph.title)}</h4><span class="wo-count">${tops.filter(planClosed).length}/${tops.length}</span>${pctBar(pct,'wo-bar')}<b class="wo-pct">${pct}%</b></header><ol class="wo-track" style="--wo-k:${tops.length}">${tops.map(node).join('')}</ol><div class="wo-nows">${now ? `<div class="wo-now"><span class="wo-k">现在</span>${line(now)}</div>` : ''}${next ? `<div class="wo-now is-next"><span class="wo-k">下一步</span>${line(next)}</div>` : ''}</div></section>`;
  };
  const rest = lanes.filter(x=>x!==focus);
  const manager = wkManager(p.id);
  const start = ready ? '' : `<p class="wo-start">${icon('gantt')}<span>${manager ? '这个项目还没有排计划：填上交底日期，步骤的日期会按标准工期排好。' : '项目负责人排好计划以后，这里显示每一段走到哪一步。'}</span>${manager && p.status!=='closed' ? `<button type="button" class="button compact primary" data-action="view-wx-layout" data-id="${p.id}">${icon('calendar')}<span>按交底日期排期</span></button>` : ''}</p>`;
  return `<section class="wo" aria-label="阶段进度"><header class="wo-head"><h3>阶段进度</h3><span class="wo-flow">${esc(wkFlowName(p.id))}</span><span class="grow"></span><button type="button" class="text-button" data-action="view-ptab" data-id="plan">打开计划</button></header><dl class="wo-facts">${facts.join('')}</dl>${wkMileStrip(p)}${start}<div class="wo-lanes" style="--wo-n:${Math.max(1,Math.min(3,rest.length))}">${focus ? big(focus) : ''}${rest.map(small).join('')}</div></section>`;
}
/* 「自定义概览」：编辑条原来排在「阶段进度」下面，点了按钮屏幕上看不出变化。现在编辑条和可添加的内容排在最上面。 */
{
  const dash1 = projectDash;
  projectDash = function(p){
    const html = dash1(p);
    if(!(viewState.plEdit && String(plEdit.pid)===String(p.id))) return html;
    const at = html.indexOf('<section class="dash-edit"');
    if(at <= 0) return html;
    const head = html.slice(0,at), rest = html.slice(at), cut = rest.indexOf('<div class="dash is-editing">');
    return cut < 0 ? rest+head : rest.slice(0,cut)+head+rest.slice(cut);
  };
}

/* 新建项目第二步：每个步骤和每个阶段的日期都可以直接改。改阶段的开始，这一段的步骤整体平移；改阶段的完成，最后的步骤跟着收或放。 */
function wkWorkdays(a,b){
  let n = 0;
  for(let d = dayOf(a), last = dayOf(b); d <= last; d = addDays(d,1)) if(d.getDay()!==0 && d.getDay()!==6) n++;
  return Math.max(1,n);
}
function wkWizSteps(w){
  const phases = wkCompose(w.mode==='area' ? [...w.areas] : []);
  return phases.map(ph=>({...ph,steps:ph.steps.map(s=>{
    const own = w.dates?.[`${ph.key}:${s.key}`], [start,due] = own || (w.kickoff ? wkDates(w.kickoff,s.offset,s.days) : ['','']);
    const kids = s.mode==='group' || s.mode==='plain' ? (s.kids || []) : [];
    return {...s,start,due,own:Boolean(own),total:0,kids};
  })}));
}
function wkWizSpan(ph){
  const a = ph.steps.map(s=>s.start).filter(Boolean).sort()[0] || '', b = ph.steps.map(s=>s.due).filter(Boolean).sort().at(-1) || '';
  return [a,b];
}
function wkWizSum(w,phases){
  const count = phases.reduce((sum,ph)=>sum+ph.steps.length,0), all = phases.flatMap(ph=>ph.steps);
  const first = all.map(s=>s.start).filter(Boolean).sort()[0], last = all.map(s=>s.due).filter(Boolean).sort().at(-1);
  const own = Object.keys(w.dates || {}).length;
  return `<span><b>${count}</b><span>个步骤</span></span>${last ? `<span><span>最后一步计划到</span><b>${shortDay(last)}</b></span><span><b>${wkWorkdays(first,last)}</b><span>个工作日</span></span>` : '<span class="fp-none">填了交底日期，这里会排出每一步的日期。</span>'}${own ? '<button type="button" class="text-button" data-wz-reset>恢复标准日期</button>' : ''}`;
}
function wkWizPreview(w){
  if(w.mode==='area' && !w.areas.size) return `<p class="wz-none">${icon('list')}<span>勾上这个项目涉及的专业，这里会排出它们的步骤和日期。</span></p>`;
  const phases = wkWizSteps(w);
  const input = (attr,key,end,value,label,off) => `<input type="date" class="wz-d" ${attr}="${esc(key)}" data-wz-end="${end}" value="${value}" aria-label="${esc(label)}"${off ? ' disabled' : ''}>`;
  const rows = phases.map(ph=>{
    const [a,b] = wkWizSpan(ph);
    return `<tbody><tr class="wz-ph"><th scope="rowgroup"><span>${esc(ph.title)}</span><small>占项目 ${ph.share}%</small></th><td>${input('data-wz-phase',ph.key,0,a,'计划开始',!a)}</td><td>${input('data-wz-phase',ph.key,1,b,'计划完成',!b)}</td><td class="num" data-wz-n="p:${esc(ph.key)}">${a ? wkWorkdays(a,b) : ''}</td></tr>${ph.steps.map(s=>{
      const key = `${ph.key}:${s.key}`;
      return `<tr data-wz-row="${esc(key)}"${s.own ? ' class="is-own"' : ''}><th scope="row"><span>${esc(s.title)}</span>${s.kids.length ? `<small>${s.kids.length} 个分支</small>` : ''}${s.optional ? '<small>可免做</small>' : ''}</th><td>${input('data-wz-date',key,0,s.start,'计划开始')}</td><td>${input('data-wz-date',key,1,s.due,'计划完成')}</td><td class="num" data-wz-n="${esc(key)}">${s.start ? wkWorkdays(s.start,s.due) : s.days}</td></tr>`;
    }).join('')}</tbody>`;
  }).join('');
  return `<p class="wz-edit">${icon('edit')}<span>每个步骤和阶段的日期都可以直接在这里改。建好以后也能随时在计划里调整。</span></p><p class="wz-sum" id="wz-sum">${wkWizSum(w,phases)}</p><div class="wz-table"><table><thead><tr><th scope="col">步骤</th><th scope="col">计划开始</th><th scope="col">计划完成</th><th scope="col" class="num">工作日</th></tr></thead>${rows}</table></div>`;
}
// 改了一格以后只把别的格子和合计对上，不整块重画：正在输入的那一格不能丢焦点。
function wkWizSync(){
  const w = wk.wiz, box = document.getElementById('wz-preview');
  if(!w || !box) return;
  const phases = wkWizSteps(w), active = document.activeElement;
  const put = (el,value) => {if(el && el!==active && el.value!==value) el.value = value;};
  for(const ph of phases){
    const [a,b] = wkWizSpan(ph), pk = CSS.escape(ph.key);
    put(box.querySelector(`[data-wz-phase="${pk}"][data-wz-end="0"]`),a);
    put(box.querySelector(`[data-wz-phase="${pk}"][data-wz-end="1"]`),b);
    const pn = box.querySelector(`[data-wz-n="p:${pk}"]`);
    if(pn) pn.textContent = a ? wkWorkdays(a,b) : '';
    for(const s of ph.steps){
      const key = CSS.escape(`${ph.key}:${s.key}`);
      put(box.querySelector(`[data-wz-date="${key}"][data-wz-end="0"]`),s.start);
      put(box.querySelector(`[data-wz-date="${key}"][data-wz-end="1"]`),s.due);
      const n = box.querySelector(`[data-wz-n="${key}"]`);
      if(n) n.textContent = s.start ? wkWorkdays(s.start,s.due) : s.days;
      box.querySelector(`[data-wz-row="${key}"]`)?.classList.toggle('is-own',s.own);
    }
  }
  const sum = document.getElementById('wz-sum');
  if(sum) sum.innerHTML = wkWizSum(w,phases);
}
function wkWizDate(w,key,isEnd,value){
  const s = wkWizSteps(w).flatMap(ph=>ph.steps.map(x=>({...x,id:`${ph.key}:${x.key}`}))).find(x=>x.id===key);
  if(!s) return;
  w.dates ||= {};
  if(!value){delete w.dates[key];return;}
  let start = s.start || value, due = s.due || value;
  if(isEnd){due = value;if(start > due) start = due;}
  else{const n = s.start && s.due ? wkWorkdays(s.start,s.due) : Math.max(1,s.days || 1);start = value;due = wkWorkday(start,n-1);}
  w.dates[key] = [start,due];w.kick0 = w.kickoff;
}
function wkWizPhase(w,phase,isEnd,value){
  const ph = wkWizSteps(w).find(x=>x.key===phase), dated = ph ? ph.steps.filter(s=>s.start && s.due) : [];
  if(!value || !dated.length) return;
  const [a,b] = wkWizSpan(ph);
  w.dates ||= {};
  for(const s of dated){
    let start = s.start, due = s.due;
    if(isEnd){
      if(due===b || due > value) due = value;
      if(start > due) start = due;
    }else{
      const gap = wkWorkdays(a,s.start)-1, n = wkWorkdays(s.start,s.due);
      start = wkWorkday(value,gap);due = wkWorkday(start,n-1);
    }
    if(start!==s.start || due!==s.due) w.dates[`${ph.key}:${s.key}`] = [start,due];
  }
  w.kick0 = w.kickoff;
}
document.addEventListener('change',event=>{
  const t = event.target, w = wk.wiz;
  if(!w || !t.closest?.('#wz')) return;
  if((t.dataset.wzDate || t.dataset.wzPhase) && t.value && t.value < '2000-01-01') return;
  if(t.dataset.wzDate){wkWizDate(w,t.dataset.wzDate,t.dataset.wzEnd==='1',t.value);wkWizSync();}
  else if(t.dataset.wzPhase){wkWizPhase(w,t.dataset.wzPhase,t.dataset.wzEnd==='1',t.value);wkWizSync();}
  else if(t.name==='kickoff_at' && w.dates && Object.keys(w.dates).length && w.kick0 && w.kickoff && w.kick0!==w.kickoff){
    // 换了交底日期：自己改过的日期跟着平移同样的天数。
    const delta = dayGap(dayOf(w.kick0),dayOf(w.kickoff));
    for(const key of Object.keys(w.dates)) w.dates[key] = w.dates[key].map(d=>dayKey(addDays(dayOf(d),delta)));
    w.kick0 = w.kickoff;
    const box = document.getElementById('wz-preview');
    if(box) box.innerHTML = wkWizPreview(w);
  }
});
document.addEventListener('click',event=>{
  const reset = event.target.closest?.('[data-wz-reset]');
  if(!reset || !wk.wiz) return;
  wk.wiz.dates = {};
  const box = document.getElementById('wz-preview');
  if(box) box.innerHTML = wkWizPreview(wk.wiz);
});

/* 任务页的视图：从「显示选项」加上来的视图（表格、甘特图）一直留在上面一排，直到自己点 × 移除；移除以后回到「显示选项」里。记在账号上。 */
function wkMainViews(page){return page==='tasks' ? TASK_MAIN_VIEWS : page==='ptasks' ? TASK_PROJECT_VIEWS : (VIEWS[page] || []).map(([key])=>key);}
function wkKeptViews(page){
  const saved = uiPref('taskViews') || {}, main = wkMainViews(page);
  return (Array.isArray(saved[page]) ? saved[page] : []).filter(id=>!main.includes(id) && VIEWS[page]?.some(([key])=>key===id));
}
function wkKeepView(page,id,on){
  const saved = {...(uiPref('taskViews') || {})}, list = new Set(wkKeptViews(page));
  if(on) list.add(id); else list.delete(id);
  saved[page] = [...list];
  uiPrefSet('taskViews',saved);
}
function viewSeg(page){
  const view = viewOf(page), main = wkMainViews(page), kept = wkKeptViews(page);
  const list = [...main.map(id=>VIEWS[page].find(([key])=>key===id)),...VIEWS[page].filter(([key])=>!main.includes(key) && (kept.includes(key) || key===view))].filter(Boolean);
  return `<div class="seg vw" role="group" aria-label="视图">${list.map(([id,label,symbol])=>`<button type="button" data-action="view-tab" data-page="${page}" data-id="${id}" aria-pressed="${view===id}" title="${label}"${main.includes(id) ? '' : ' class="has-rm"'}>${icon(symbol)}<span>${label}</span></button>${main.includes(id) ? '' : `<button type="button" class="vw-rm" data-action="view-wx-viewrm" data-page="${page}" data-id="${id}" aria-label="移除这个视图" title="移除这个视图，之后可以在「显示选项」里再加上">${icon('close')}</button>`}`).join('')}</div>`;
}
{
  const act1 = wkViewAction;
  wkViewAction = function(button,name,id){
    if(name!=='viewadd' && name!=='viewrm') return act1(button,name,id);
    const page = button.dataset.page || 'tasks';
    if(!VIEWS[page]?.some(([key])=>key===id)) return true;
    if(name==='viewadd'){
      wkKeepView(page,id,true);
      viewState[page] = id;
      if(page==='tasks') tasksPrefSet({view:id});
    }else{
      wkKeepView(page,id,false);
      if(viewOf(page)===id){
        viewState[page] = wkMainViews(page)[0];
        if(page==='tasks') tasksPrefSet({view:viewState[page]});
      }
    }
    viewState.ganttLeft = null;viewState.displayOpen = false;
    render();
    return true;
  };
}

/* 项目页页头的进度：一个数、一条，不再分阶段（各阶段走到哪在概览的「阶段进度」里）。 */
function planFacts(p){
  const pct = planPercent(p.id);
  return `<div class="pp-prog fp-prog" title="设计进度按各步骤的比重计算。"><span class="pp-pct"><b>${pct}</b><i>%</i></span>${pctBar(pct,'pp-bar')}</div>`;
}

// 第五十七版：计划表里的日期，年份没打完就离开格子时，放回原来的日期，不留一个没保存的半截日期。
document.addEventListener('focusout',event=>{
  const el = event.target;
  if(!el.matches?.('input[type=date][data-xs]') || !el.value || el.value >= '2000-01-01') return;
  const c = typeof planOf==='function' ? planOf(el.dataset.id) : null;
  el.value = c ? c[el.dataset.xs] || '' : '';
});
