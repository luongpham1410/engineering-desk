'use strict';

const boardColors = ['#3370FF','#2EA121','#DE7802','#7F3BF5','#078372','#D83931','#4954E6','#D99904'];
const boardShortcuts = ['attendance','bom'];
const board = {project:null, month:null, day:'', wheelAt:0, filter:'all', flow:'', tab:'tasks', more:new Set(), tfilter:'all', pfilter:'all', allOpen:false, week:0, weekMonth:null, days:new Map(), counts:{all:0,late:0,week:0}};
function resetOverview(){Object.assign(board,{project:null,month:null,day:'',wheelAt:0,filter:'all',flow:'',tab:'todo',tfilter:'all',pfilter:'all',allOpen:false,week:0,weekMonth:null});}
function boardKey(d){return [d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-');}
function boardLink(kind,id){return `#projects/${kind}/${encodeURIComponent(id)}`;}
function openProjectRoute(){
  const [kind,id] = navRoute().rest;
  // 项目有自己的页面（project.js 的 projectPage），这里只处理要用弹窗打开的几种记录。
  if(!['task','dispatch','personal'].includes(kind) || !/^\d+$/.test(id || '')) return;
  history.replaceState(null,'',`${location.pathname}${location.search}#projects`);
  const item = fromId(({task:state.tasks,dispatch:state.dispatch_requests,personal:myPersonalTasks()})[kind] || [],id);
  if(!item) return showToast('记录已不可见，请刷新项目页。',true);
  if(kind==='personal') personalForm(item);
  else if(kind==='dispatch') showDispatch(id);
  else showTask(item);
}
function boardButton(action,id,label,symbol,extra=''){
  return `<button type="button" class="op-btn ${extra}" data-action="board-${action}" data-id="${esc(id)}" title="${esc(label)}" aria-label="${esc(label)}">${icon(symbol)}</button>`;
}
function boardHeading(label,title,controls=''){
  return `<header class="op-head"><div><small>${label}</small><h2>${title}</h2></div>${controls}</header>`;
}
// 行本身可以点开；行里还可以带一个直接办事的按钮（签收、开始、完成），所以行不能是 <button>。
function homeRow(e){
  const symbol = {task:'task',personal:'clock',dispatch:'users',set:'folder',drawing:'file'}[e.type];
  const action = {task:'task',personal:'personal',dispatch:'dispatch',set:'inbox-set',drawing:'drawing'}[e.type];
  return `<li><div class="mw-row" role="button" tabindex="0" data-action="${action}" data-id="${e.id}"><span class="type ${e.type}">${icon(symbol)}</span><span class="mw-title">${esc(e.title)}</span><span class="mw-proj">${e.project ? chip(e.project) : ''}</span><span class="mw-state">${e.state}</span><span class="mw-when">${e.when}</span></div></li>`;
}
// 「待我处理」的唯一口径：导航上的数字、这一栏的数字都从这里来。
function actionItems(){
  const uid = state.user.id;
  const open = item => project(item.project_id)?.status!=='closed';
  const soon = boardKey(new Date(Date.now()+7*864e5));
  const dueOf = t => {
    const due = t.due_at ? String(t.due_at).slice(0,10) : '';
    return {late:Boolean(due) && isLate(t), week:Boolean(due) && !isLate(t) && due<=soon, when:dueLabel(t)};
  };
  const drawings = [...todoMap(state).values()].filter(({kind,item})=>['drawing','set'].includes(kind) && open(item))
    .map(({kind,item})=>({type:kind,id:item.id,title:item.title || item.name,project:projectName(item.project_id),pid:item.project_id,state:tag(drawingStatus,item.status),when:waitChip(item),stall:isStalled(item),days:waitDays(item)}))
    .sort((x,y)=>y.days-x.days);
  const requests = (state.dispatch_requests || []).filter(r=>r.needs_ack || r.status==='pending' && r.approver_id===uid)
    .map(r=>({type:'dispatch',id:r.id,title:r.title,project:r.project_name,state:`<span class="tag ${r.needs_ack ? 'red' : 'blue'}">${r.needs_ack ? '已退回' : '待审批'}</span>`,when:''}));
  const order = t => (isLate(t) ? 0 : t.status==='progress' ? 1 : 2);
  // 任务这一栏的「状态」位置放下一步的动作：签收、开始或完成，点一下就办了。
  const tasks = [...state.tasks.filter(t=>taskMine(t) && t.status!=='done').sort((x,y)=>order(x)-order(y) || byDue(x,y)).map(t=>({type:'task',id:t.id,title:t.title,project:projectName(t.project_id),pid:t.project_id,state:stepButton(t) || taskTag(t),...dueOf(t)})),
    ...myPersonalTasks().filter(t=>t.status==='progress').map(t=>({type:'personal',id:t.id,title:t.title,project:'个人任务',state:`<button type="button" class="mini-act" data-action="view-check" data-id="p${t.id}" data-done="0">完成</button>`,...dueOf(t)}))];
  // 设计计划里归我的步骤也算在侧栏首页的数字里（和「待我处理」里列出来的一致）。
  const plans = typeof planScope==='function' && Array.isArray(state.plan_cards) ? planScope().filter(c=>c.can_decide || (planMine(c) && planOpen(c) && planLeaf(c) && c.status!=='check' && c.status!=='review')).map(c=>({type:'plan',id:c.id,title:c.title})) : [];
  return {drawings,requests,tasks,plans,all:[...drawings,...requests,...tasks,...plans]};
}
function actionCount(){return state?.user ? actionItems().all.length : 0;}
// 在审图纸：不在我手里、但我看得到的，按等待时间从长到短。
function flowItems(){
  const uid = state.user.id;
  const units = flowUnits().filter(e=>inFlight(e) && project(e.project_id)?.status!=='closed' && !holdersOf(e).includes(uid));
  return {units,sent:units.filter(e=>e.author_id===uid)};
}
/* ---------- 首页中间两块：按「下一步在谁」分，两块不重叠 ----------
   · 待我处理（左，宽）：下一步在我。按要做的动作分组——待审批（跨组派发等我同意）、待审签（图纸到了我这一步）、
     待签收、已逾期、7 天内截止、之后。每行右边就是能直接点的那一步，多数不用打开详情。
   · 等别人处理（右，窄）：下一步在别人，但事情是我发起的。两个页签——我派出的任务（含等对方上级审批的跨组申请）、
     在审图纸（组长和管理员看全部，成员看自己提交的）。可以直接提醒。
   以前这里是「任务概览」和「待我处理」两个框，自己的任务在两边都出现，分不清各管什么。 */
const WORK_CAP = 5;
function workGroups(){
  const uid = state.user.id;
  const open = item => project(item.project_id)?.status!=='closed';
  const soon = boardKey(new Date(Date.now()+7*864e5));
  const row = (action,id,mark,title,sub,when,act) => `<li><div class="wk-row" role="button" tabindex="0" data-action="${action}" data-id="${id}">${mark}<span class="ht-text"><span class="ht-title">${esc(title)}</span><span class="ht-sub">${sub}</span></span><span class="wk-when">${when}</span><span class="wk-act">${act}</span></div></li>`;
  const type = (kind,symbol) => `<span class="type ${kind}">${icon(symbol)}</span>`;
  const approve = (state.dispatch_requests || []).filter(r=>r.status==='pending' && r.approver_id===uid).map(r=>row('dispatch',r.id,type('dispatch','users'),r.title,
    `<span>${esc(memberName(r.requester_id))} 派发给 ${esc(memberName(r.assignee_id))}</span><span>${esc(r.project_name)}</span>`,dueText(r.due_at),
    `<button type="button" class="mini-act is-go" data-action="view-dispatch-ok" data-id="${r.id}">同意</button><button type="button" class="mini-act" data-action="dispatch" data-id="${r.id}">退回</button>`));
  const returned = (state.dispatch_requests || []).filter(r=>r.needs_ack).map(r=>row('dispatch',r.id,type('dispatch','users'),r.title,
    `<span>${esc(memberName(r.approver_id))} 退回了你的跨组派发</span><span>${esc(r.project_name)}</span>`,'',`<span class="tag red">已退回</span>`));
  // 自己的草稿和被退回的图纸是「等我提交」，不是「等我审签」：单独一组，按钮写的就是要做的那一步。
  const mineDoc = item => ['draft','returned'].includes(item.status);
  const docs = [...todoMap(state).values()].filter(({kind,item})=>['drawing','set'].includes(kind) && open(item)).sort((x,y)=>waitDays(y.item)-waitDays(x.item));
  const docRow = ({kind,item})=>row(kind==='set' ? 'inbox-set' : 'drawing',item.id,type(kind,kind==='set' ? 'folder' : 'file'),item.title || item.name,
      `<span>${item.status==='draft' ? '草稿' : item.status==='returned' ? '已退回' : FLOW_LABEL[item.status] || ''}</span><span>${esc(projectName(item.project_id))}</span>`,waitChip(item),`<button type="button" class="mini-act" data-action="${kind==='set' ? 'inbox-set' : 'drawing'}" data-id="${item.id}">${item.status==='awaiting_stamp' ? '盖章' : item.status==='returned' ? '修改' : item.status==='draft' ? '提交' : '审签'}</button>`);
  const sign = docs.filter(e=>!mineDoc(e.item)).map(docRow), submit = docs.filter(e=>mineDoc(e.item)).map(docRow);
  const mine = state.tasks.filter(t=>taskMine(t) && t.status!=='done' && open(t)).sort(byDue);
  const taskRow = t => row('task',t.id,`<i class="ty${t.parent_id != null ? ' sub' : ''}" aria-hidden="true"></i>`,t.title,`<span>${taskKey(t)}</span><span>${esc(projectName(t.project_id))}</span>`,dueLabel(t),stepButton(t) || taskTag(t));
  const personal = myPersonalTasks().filter(t=>t.status==='progress').map(t=>({t,late:Boolean(t.due_at) && isLate(t),week:Boolean(t.due_at) && !isLate(t) && String(t.due_at).slice(0,10) <= soon,
    html:row('personal',t.id,type('personal','clock'),t.title,'<span>个人任务</span>',t.due_at ? dueLabel(t) : '',`<button type="button" class="mini-act" data-action="view-check" data-id="p${t.id}" data-done="0">完成</button>`)}));
  const got = mine.filter(t=>t.received_at), week = t => t.due_at && !isLate(t) && String(t.due_at).slice(0,10) <= soon;
  // 设计计划里归我的：等我校对、审核的清单，和我负责的步骤。
  const plan = typeof planHome==='function' && Array.isArray(state.plan_cards) ? planHome(row,type,soon) : {approve:[],late:[],week:[],later:[]};
  return [
    ['approve','待审批',[...approve,...returned,...plan.approve]],
    ['sign','待审签',sign],
    ['submit','待提交',submit],
    ['ack','待签收',mine.filter(t=>!t.received_at).map(taskRow)],
    ['late','已逾期',[...got.filter(isLate).map(taskRow),...plan.late,...personal.filter(e=>e.late).map(e=>e.html)]],
    ['week','7 天内截止',[...got.filter(week).map(taskRow),...plan.week,...personal.filter(e=>e.week).map(e=>e.html)]],
    ['later','之后',[...got.filter(t=>!isLate(t) && !week(t)).map(taskRow),...plan.later,...personal.filter(e=>!e.late && !e.week).map(e=>e.html)]],
  ].filter(([,,rows])=>rows.length);
}
function dueText(due){return due ? `<span class="due">${esc(String(due).slice(5,10))}</span>` : '';}
function homeWork(){
  const groups = workGroups(), total = groups.reduce((n,[,,rows])=>n+rows.length,0);
  const add = Array.isArray(state.personal_tasks) ? `<button type="button" class="button icon compact home-add" data-action="new-personal" aria-label="新建个人任务" title="新建个人任务">${icon('plus')}</button>` : '';
  const body = groups.length ? groups.map(([key,label,rows])=>{
    const all = board.more.has(key) || rows.length <= WORK_CAP+1, shown = all ? rows : rows.slice(0,WORK_CAP);
    return `<section class="wk-group${key==='late' ? ' is-late' : ''}" aria-label="${label}"><h3><span>${label}</span><b>${rows.length}</b></h3><ul class="wk-list">${shown.join('')}</ul>${rows.length > shown.length ? `<button type="button" class="wk-more" data-action="board-more" data-id="${key}" aria-expanded="false">${icon('down')}<span>其余 ${rows.length-shown.length} 条</span></button>` : ''}</section>`;
  }).join('') : quiet('check','没有等你处理的事项','派给你的任务和等你审签、审批的事项会排在这里。');
  return `<section class="home-panel home-work" id="overview-tasks" aria-label="待我处理"><header class="home-head"><h2 title="下一步在我这里的事">待我处理</h2><b class="home-n">${total}</b><a class="text-button home-all" href="#tasks">全部任务</a>${add}</header><div class="home-body">${body}</div></section>`;
}
function homeWaiting(){
  const uid = state.user.id;
  const open = item => project(item.project_id)?.status!=='closed';
  const rank = t => isLate(t) ? 0 : !t.received_at ? 1 : 2;
  const given = state.tasks.filter(t=>t.created_by===uid && t.assignee_id!==uid && t.status!=='done' && open(t)).sort((x,y)=>rank(x)-rank(y) || byDue(x,y));
  const asked = (state.dispatch_requests || []).filter(r=>r.status==='pending' && r.requester_id===uid);
  const {units,sent} = flowItems();
  const flow = (canRootTask() ? units : sent).sort(byWait);
  const counts = {tasks:given.length+asked.length, flow:flow.length};
  if(!counts.tasks && !counts.flow) return '';
  const tab = counts[board.tab] ? board.tab : counts.tasks ? 'tasks' : 'flow';
  const kinds = [['tasks','我派出的任务'],['flow','在审图纸']].filter(([id])=>counts[id]);
  // 两种都有才出页签；只有一种时就是一个小标题，不摆一个没得选的页签。
  const tabs = kinds.length > 1 ? `<div class="home-tabs wt-tabs" role="tablist" aria-label="等别人处理">${kinds.map(([id,label])=>`<button type="button" role="tab" data-action="board-tab" data-id="${id}" aria-selected="${tab===id}"><span>${label}</span><b>${counts[id]}</b></button>`).join('')}</div>` : `<div class="wk-group"><h3><span>${kinds[0][1]}</span><b>${counts[kinds[0][0]]}</b></h3></div>`;
  const face = id => member(id) ? `<span class="pc-face is-link" role="button" tabindex="-1" data-action="view-person" data-id="${id}">${avatar(member(id))}</span>` : '';
  let rows, more = '';
  if(tab==='tasks'){
    const ask = r => `<li><div class="wk-row wt-row" role="button" tabindex="0" data-action="dispatch" data-id="${r.id}"><span class="type dispatch">${icon('users')}</span><span class="ht-text"><span class="ht-title">${esc(r.title)}</span><span class="ht-sub"><span>待 ${esc(memberName(r.approver_id))} 审批</span><span>${esc(r.project_name)}</span></span></span><span class="wk-when"></span><span class="wk-act">${face(r.approver_id)}</span></div></li>`;
    const task = t => `<li><div class="wk-row wt-row" role="button" tabindex="0" data-action="task" data-id="${t.id}"><i class="ty${t.parent_id != null ? ' sub' : ''}" aria-hidden="true"></i><span class="ht-text"><span class="ht-title">${esc(t.title)}</span><span class="ht-sub">${t.received_at ? '' : '<span class="wait">未签收</span>'}<span>${esc(projectName(t.project_id))}</span></span></span><span class="wk-when">${dueLabel(t)}</span><span class="wk-act">${canNudgeTask(t) ? nudgeButton('tasks',t.id,t.received_at ? '提醒处理' : '提醒签收','mini-act is-icon') : ''}${face(t.assignee_id)}</span></div></li>`;
    rows = [...asked.map(ask),...given.slice(0,7).map(task)];
    if(given.length > 7) more = `<a class="mw-more" href="#tasks" data-action="board-open-given">全部 ${given.length} 条</a>`;
  }else{
    const unit = e => `<li><div class="wk-row wt-row" role="button" tabindex="0" data-action="${e.pack ? 'inbox-set' : 'drawing'}" data-id="${e.id}"><span class="type ${e.pack ? 'set' : 'drawing'}">${icon(e.pack ? 'folder' : 'file')}</span><span class="ht-text"><span class="ht-title">${esc(e.title)}</span><span class="ht-sub"><span>${FLOW_LABEL[e.status] || ''}</span><span>${esc(projectName(e.project_id))}</span></span></span><span class="wk-when">${waitChip(e)}</span><span class="wk-act">${face(holdersOf(e).find(id=>id != null))}</span></div></li>`;
    rows = flow.slice(0,8).map(unit);
    if(flow.length > 8) more = `<a class="mw-more" href="#drawings" data-action="board-open-flow">全部 ${flow.length} 件</a>`;
  }
  return `<section class="home-panel home-tasks" aria-label="等别人处理"><header class="home-head"><h2 title="我发起、下一步在别人那里的事">等别人处理</h2><b class="home-n is-quiet">${counts.tasks+counts.flow}</b></header>${tabs}<div class="home-body"><ul class="wk-list">${rows.join('')}</ul>${more}</div></section>`;
}
async function dispatchApprove(id,button){
  const r = fromId(state.dispatch_requests || [],String(id));
  if(!r) return;
  button.disabled = true;
  try{
    await api(`dispatch-requests/${encodeURIComponent(id)}/decision`,{method:'POST',body:{decision:'approve',note:''}});
    state = await api('state');
    todoBaseline = todoMap(state);
    render();
    showToast(`已同意，任务已派给 ${memberName(r.assignee_id)}，${memberName(r.requester_id)} 会收到通知`);
  }catch(error){
    if(button.isConnected) button.disabled = false;
    showToast(error.message,true);
  }
}
/* ---------- 首页顶部：进行中的项目，一个项目一张卡片，最需要处理的排在最前，可以左右滚动 ----------
   卡片上放的是打开项目之前就要知道的几件事：什么时候截止、任务完成了几个、图纸盖了几张、
   哪里卡住了（逾期的任务数、等得最久的审签环节和天数）、谁在做。 */
function projectStuck(p){
  const st = p.stats || {};
  return st.waiting_since ? Math.max(0,dayGap(dayOf(st.waiting_since),dayOf(todayDate()))) : 0;
}
// 紧急程度：先看有没有要处理的问题（项目已过截止日期、有逾期任务、有图纸等了 3 天以上），再按截止日期从近到远。
function projectUrgency(p){
  const st = p.stats || {}, late = p.due_at && daysLeft(p.due_at) < 0;
  return (late ? 4 : 0)+(st.tasks_late ? 2 : 0)+(projectStuck(p) >= STALL_DAYS ? 1 : 0);
}
// 卡片最下面一行写「现在卡在哪」：有在审图纸就写等得最久的那一件（环节、处理人、天数），没有就写下一个要到期的任务。
function projectNow(p){
  const unit = flowUnits().filter(e=>e.project_id===p.id && inFlight(e)).sort(byWait)[0];
  if(unit){
    const names = holdersOf(unit).filter(id=>id != null).map(memberName);
    return `<span class="pc-now">${icon('clock')}<span class="pc-now-text"><span>${FLOW_LABEL[unit.status]}</span>${names.length ? `<span class="doc-with">${esc(names[0])}</span>` : ''}</span>${waitChip(unit)}</span>`;
  }
  const next = state.tasks.filter(t=>t.project_id===p.id && t.status!=='done' && t.due_at).sort(byDue)[0];
  if(next) return `<span class="pc-now">${icon('task')}<span class="pc-now-text"><span>${esc(next.title)}</span></span>${dueLabel(next)}</span>`;
  return `<span class="pc-now is-quiet">${icon('clock')}<span class="pc-now-text"><span>无在审图纸</span></span></span>`;
}
/* 首页的项目卡片：一张卡片回答「这个项目现在怎么样」。
   · 头部：方块标、名称、编号；右边是截止（逾期写天数）。
   · 两个数：任务完成数（带逾期数）、图纸盖章数（带在审数），各配一条进度——图纸那条按审签环节分段。
   · 一行「现在卡在哪」：等得最久的在审图纸在哪个环节、谁手里、几天；没有在审图纸就写下一个要到期的任务。
   · 底部：成员头像；我自己在这个项目里还有没做完的任务，就写出「我的任务 n」。
   点卡片出项目弹窗，不直接跳页。 */
// 卡片封面上的快捷入口：平时不显示，鼠标移到卡片上或者键盘走到卡片里才出来，直接进这个项目的任务页、图纸页，或者派发任务。
function projectQuick(p){
  const jump = (tab,label,symbol) => `<button type="button" class="cv-btn" data-action="view-project-jump" data-id="${p.id}" data-tab="${tab}" title="${label}" aria-label="${label}">${icon(symbol)}</button>`;
  return `<span class="cv-tools">${jump('tasks','打开任务页','task')}${jump('drawings','打开图纸页','file')}${p.status!=='closed' && canRootTask() ? `<button type="button" class="cv-btn" data-action="new-task" data-project="${p.id}" title="派发任务" aria-label="派发任务">${icon('plus')}</button>` : ''}</span>`;
}
function projectCard(p){
  const st = p.stats || {}, counts = sheetCounts(p), total = SHEET_ORDER.reduce((sum,key)=>sum+counts[key],0);
  const flight = counts.checking+counts.reviewing+counts.approving+counts.awaiting_stamp;
  const people = [...new Set((p.assignments || []).map(a=>a.assignee_id))].map(member).filter(Boolean);
  const faces = people.slice(0,4).map(m=>`<span class="pc-face is-link" role="button" tabindex="-1" data-action="view-person" data-id="${m.id}">${avatar(m)}</span>`).join('')+(people.length > 4 ? `<span class="pc-more">+${people.length-4}</span>` : '');
  const mine = state.tasks.filter(t=>t.project_id===p.id && taskMine(t) && t.status!=='done').length;
  const sheetBar = `${sheetBarHtml(counts)}`;
  const taskBar = `${taskBarHtml(st.tasks_done || 0,st.tasks || 0)}`;
  const stat = (label,done,all,bar,extra='') => `<span class="pc-stat" title="${label==='图纸' ? '已盖章 / 全部图纸' : '已完成 / 全部任务'}"><span class="pc-k">${label}</span><span class="pc-v"><b>${done}</b><i>/${all}</i>${extra}</span>${bar}</span>`;
  const closed = p.status==='closed';
  return `<li><div class="pc has-cover${closed ? ' is-closed' : ''}" role="button" tabindex="0" data-action="project" data-id="${p.id}">${coverBox(p,'pc-cover',`${closed ? '<span class="cp-tag">已关闭</span>' : ''}${projectQuick(p)}`)}<span class="pc-head"><span class="pc-titles"><strong class="pc-name">${esc(p.name)}</strong><span class="mono pc-code">${esc(p.code)}</span></span></span>
    <span class="pc-stats">${stat('任务',st.tasks_done || 0,st.tasks || 0,taskBar,st.tasks_late ? `<span class="wait stall">逾期 ${st.tasks_late}</span>` : '')}${stat('图纸',counts.stamped,total,sheetBar,flight ? `<span class="pc-flight">在审 ${flight}</span>` : '')}</span>
    ${projectNow(p)}
    <span class="pc-foot"><span class="pc-faces">${faces || '<span class="pc-none">尚未派发</span>'}</span>${mine ? `<span class="pc-mine">我的任务 <b>${mine}</b></span>` : ''}<span class="pc-due">${dueFact(p.due_at,closed)}</span></span></div></li>`;
}
/* 首页的项目区按项目个数换排法，哪一种都要把这一行排满、排整齐：
   · 0 个：一句话说明项目从哪里来；能建项目的人给一个「新建项目」。
   · 1–2 个：大卡片（projectFeature），一张卡片里有任务的环形进度、图纸各环节的张数和「现在卡在哪」。
   · 3 个：三张普通卡片平分一行。
   · 4 个以上：一行可以左右滚动的卡片，最需要处理的排在最前。
   · 5 个以上：再加一排筛选（有逾期、审签滞留、14 天内截止、有我的任务），带数量。
   · 超过 8 个：卡片只放最要紧的 8 个，其余的收在下面的紧凑列表里，点一下展开。 */
const HOME_CARDS = 8;
function projectFlags(p){
  const st = p.stats || {}, left = p.due_at ? daysLeft(p.due_at) : null;
  return {late:Boolean(st.tasks_late) || left != null && left < 0, stall:projectStuck(p) >= STALL_DAYS, soon:left != null && left >= 0 && left <= 14,
    mine:state.tasks.some(t=>t.project_id===p.id && taskMine(t) && t.status!=='done')};
}
function projectFeature(p){
  const st = p.stats || {}, counts = sheetCounts(p), total = SHEET_ORDER.reduce((sum,key)=>sum+counts[key],0);
  const by = st.by_status || {pending:(st.tasks || 0)-(st.tasks_done || 0),progress:0,done:st.tasks_done || 0};
  const flight = counts.checking+counts.reviewing+counts.approving;
  const people = [...new Set((p.assignments || []).map(a=>a.assignee_id))].map(member).filter(Boolean);
  const faces = people.slice(0,6).map(m=>`<span class="pc-face is-link" role="button" tabindex="-1" data-action="view-person" data-id="${m.id}">${avatar(m)}</span>`).join('')+(people.length > 6 ? `<span class="pc-more">+${people.length-6}</span>` : '');
  const mine = state.tasks.filter(t=>t.project_id===p.id && taskMine(t) && t.status!=='done').length;
  const sheetBar = `${sheetBarHtml(counts)}`;
  const split = [['待开始','plan',by.pending],['进行中','run',by.progress],['已完成','done',by.done]].map(([label,tone,n])=>`<li><i class="sw ${tone}"></i><span>${label}</span><b>${n}</b></li>`).join('');
  const stages = [['设计','s-draft',counts.draft+counts.returned],['在审','s-flight',flight],['待盖章','s-wait',counts.awaiting_stamp],['已盖章','s-stamped',counts.stamped]].map(([label,tone,n])=>`<li><i class="sw ${tone}"></i><span>${label}</span><b>${n}</b></li>`).join('');
  return `<li><div class="pc pf" role="button" tabindex="0" data-action="project" data-id="${p.id}">
    <div class="pf-id">${coverBox(p,'pf-cover',projectQuick(p))}<span class="pc-head"><span class="pc-titles"><strong class="pc-name">${esc(p.name)}</strong><span class="mono pc-code">${esc(p.code)}</span></span></span>${p.description ? `<p class="pf-desc">${esc(p.description)}</p>` : ''}<span class="pf-meta"><span class="pc-faces">${faces || '<span class="pc-none">尚未派发</span>'}</span>${mine ? `<span class="pc-mine">我的任务 <b>${mine}</b></span>` : ''}<span class="pc-due">${dueFact(p.due_at)}</span></span></div>
    <div class="pf-zone pf-tasks"><span class="pc-k">任务</span><div class="pf-ring">${st.tasks ? `${ringMeter(st.tasks_done || 0,st.tasks,'已完成')}<ul class="pf-legend">${split}${st.tasks_late ? `<li class="is-late"><i class="sw late"></i><span>其中逾期</span><b>${st.tasks_late}</b></li>` : ''}</ul>` : '<span class="pc-none">尚未派发</span>'}</div></div>
    <div class="pf-zone pf-sheets"><span class="pc-k">图纸</span>${total ? `<span class="pc-v"><b>${counts.stamped}</b><i>/${total}</i><span class="pf-unit">已盖章</span></span>${sheetBar}<ul class="pf-legend">${stages}</ul>` : '<span class="pc-none">还没有图纸</span>'}${projectNow(p)}</div></div></li>`;
}
// 紧凑的一行一个项目：用在首页「其余项目」里。
function projectLine(p){
  const st = p.stats || {}, counts = sheetCounts(p), total = SHEET_ORDER.reduce((sum,key)=>sum+counts[key],0), flags = projectFlags(p);
  const taskBar = `${taskBarHtml(st.tasks_done || 0,st.tasks || 0)}`;
  const sheetBar = `${sheetBarHtml(counts)}`;
  const meter = (label,done,all,bar) => `<span class="pl-meter" title="${label==='图纸' ? '已盖章 / 全部图纸' : '已完成 / 全部任务'}"><span class="pl-num"><span class="pc-k">${label}</span><b>${done}</b>/${all}</span>${bar}</span>`;
  const flag = st.tasks_late ? `<span class="wait stall">逾期 ${st.tasks_late}</span>` : flags.stall ? `<span class="wait stall">等待 ${projectStuck(p)} 天</span>` : '';
  return `<li><div class="pl-row" role="button" tabindex="0" data-action="project" data-id="${p.id}" data-hc-project="${p.id}">${projectTile(p,'sm')}<span class="pl-name"><strong>${esc(p.name)}</strong><span class="mono">${esc(p.code)}</span></span>${meter('任务',st.tasks_done || 0,st.tasks || 0,taskBar)}${meter('图纸',counts.stamped,total,sheetBar)}<span class="pl-flag">${flag}</span><span class="pl-due">${dueFact(p.due_at)}</span></div></li>`;
}
function homeProjects(){
  const items = state.projects.filter(p=>p.status!=='closed').sort((x,y)=>projectUrgency(y)-projectUrgency(x) || String(x.due_at||'9999').localeCompare(String(y.due_at||'9999')) || byRecent(x,y));
  const n = items.length;
  const closed = state.projects.length-n;
  const wrap = (cls,head,body) => `<section class="home-projects ${cls}" id="home-projects" aria-label="项目"><header class="home-bar"><h2>项目</h2><span class="home-count">${n}</span>${head}</header>${body}</section>`;
  const all = `<a class="text-button" href="#projects">全部</a>`;
  if(!n) return wrap('is-none',closed ? all : '',quiet('folder',closed ? '没有进行中的项目' : '还没有项目',canProject() ? '新建一个项目，就可以开始派发任务和上传图纸。' : '有人给你派发任务，或者把你设为审签人之后，项目会出现在这里。',canProject() ? `<button type="button" class="button primary" data-action="new-project">${icon('plus')}新建项目</button>` : ''));
  if(n <= 2) return wrap(`is-few n${n}`,all,`<ul class="pf-row">${items.map(projectFeature).join('')}</ul>`);
  if(n===3) return wrap('is-three',all,`<ul class="pc-row pc-grid">${items.map(projectCard).join('')}</ul>`);
  const flags = new Map(items.map(p=>[p.id,projectFlags(p)]));
  const options = [['all','全部'],['late','有逾期'],['stall','审签滞留'],['soon','14 天内截止'],['mine','有我的任务']];
  const counts = Object.fromEntries(options.map(([id])=>[id,id==='all' ? n : items.filter(p=>flags.get(p.id)[id]).length]));
  if(!counts[board.pfilter]) board.pfilter = 'all';
  const usable = options.filter(([id])=>id==='all' || counts[id]);
  const chips = n >= 5 && usable.length > 1 ? `<div class="chips pc-filter" role="group" aria-label="筛选项目">${usable.map(([id,label])=>`<button type="button" class="${id==='late' ? 'is-late' : ''}" data-action="view-home-pfilter" data-id="${id}" aria-pressed="${board.pfilter===id}"><span>${label}</span><b>${counts[id]}</b></button>`).join('')}</div>` : '';
  const match = items.filter(p=>board.pfilter==='all' || flags.get(p.id)[board.pfilter]);
  const cards = board.pfilter==='all' ? match.slice(0,HOME_CARDS) : match, rest = board.pfilter==='all' ? match.slice(HOME_CARDS) : [];
  const arrows = cards.length > 3 ? `<span class="pc-nav"><button type="button" class="button icon compact cal-prev" data-action="view-cards-scroll" data-id="-1" aria-label="向左" title="向左">${icon('chevron')}</button><button type="button" class="button icon compact" data-action="view-cards-scroll" data-id="1" aria-label="向右" title="向右">${icon('chevron')}</button></span>` : '';
  queueMicrotask(()=>{if(typeof syncCardNav==='function') syncCardNav();});
  const more = rest.length ? `<div class="pl-more"><button type="button" class="pl-toggle" data-action="view-home-all" aria-expanded="${board.allOpen}">${icon('chevron')}<span>其余 ${rest.length} 个项目</span></button>${board.allOpen ? `<ul class="pl-list">${rest.map(projectLine).join('')}</ul>` : ''}</div>` : '';
  return wrap('is-many',`${all}${arrows}`,`${chips}<ul class="pc-row${cards.length <= 3 ? ' pc-grid' : ''}" tabindex="0">${cards.map(projectCard).join('')}</ul>${more}`);
}
// 什么都还没有的人（刚加进来的成员、刚装好的主机）：不摆一排空栏，说清楚内容从哪里来。
function homeFresh(){
  const row = (symbol,title,text) => `<li><span class="hq-ico">${icon(symbol)}</span><strong>${title}</strong><span>${text}</span></li>`;
  const lead = canProject() ? '先新建一个项目，再把任务派发给各组负责人。' : '有人给你派发任务，或者把你设为图纸的审签人之后，下面三处会开始有内容。';
  return `<section class="home-fresh" aria-label="开始"><div class="hf-lead"><h2>这里还没有你的工作</h2><p>${lead}</p></div><ul class="hf-list">
    ${row('folder','项目','你参与的项目出现在首页顶部和左侧栏。')}${row('task','任务','派给你的任务排在「待我处理」，签收后开始。')}${row('file','图纸','等你标准化、审核、批准或盖章的图纸也排在「待我处理」。')}</ul>
    <div class="hf-acts">${canProject() ? `<button type="button" class="button primary" data-action="new-project">${icon('plus')}新建项目</button>` : ''}${Array.isArray(state.personal_tasks) ? `<button type="button" class="button" data-action="new-personal">${icon('plus')}新建个人任务</button>` : ''}<button type="button" class="button" data-action="view-tour">${icon('arrow')}看一遍引导</button><button type="button" class="button" data-action="view-help">${icon('help')}使用帮助</button></div></section>`;
}
/* ---------- 快捷入口：最常用的几个动作和页面，一排圆形图标 ---------- */
/* ---------- 任务概览：看得到的全部任务。上面一排筛选（带数量），下面是任务，一行一条：状态圆点、名称、项目、负责人、截止 ---------- */
/* ---------- 截止日历：横向铺满一整行的两周（本周和下周），每天一格，格子里是当天到期的任务、项目和个人任务 ---------- */
function homeWeeksContents(){
  // 第五十二版：显示几周、看谁的任务、要不要项目截止和个人任务、要不要周末，都可以在这一栏右上角的「显示选项」里定（记在账号上）。默认还是两周、全部任务。
  const opt = typeof homeCalPrefs==='function' ? homeCalPrefs() : {weeks:2,scope:'all',personal:true,deadlines:true,rest:true,steps:true};
  const span = opt.weeks*7;
  const today = dayOf(todayDate()), monday = addDays(today,-((today.getDay()+6)%7)), start = addDays(monday,(board.week || 0)*span);
  const dispatch = canRootTask() && state.projects.some(p=>p.status!=='closed'), personal = !dispatch && Array.isArray(state.personal_tasks);
  const days = board.days;
  days.clear();
  const push = (due,entry)=>{const key = String(due).slice(0,10);if(!days.has(key)) days.set(key,[]);days.get(key).push(entry);};
  // 第五十五版：计划里排了日期、还没做完的步骤也是截止日期，和任务放在同一张日历上（显示选项里可以关）。
  const steps = opt.steps && typeof planScope==='function' && Array.isArray(state.plan_cards);
  // 步骤自己带出来的那条任务和步骤是同一件事：日历上已经画了步骤，就不再画一遍任务。
  const drawn = new Set();
  if(steps) for(const c of planScope()) if(planLeaf(c) && planOpen(c) && planDue(c) && (opt.scope!=='mine' || planMine(c))) drawn.add(c.id);
  for(const t of state.tasks) if(t.due_at && t.status!=='done' && !(t.auto && drawn.has(t.plan_card_id)) && (opt.scope!=='mine' || taskMine(t))) push(t.due_at,{action:'task',id:t.id,title:t.title,tone:taskTone(t),symbol:''});
  if(steps) for(const c of planScope()) if(drawn.has(c.id)) push(planDue(c),{action:'view-plan-card',id:c.id,title:planTitle(c),tail:projectName(c.project_id),tone:planLate(c) ? 'late' : c.status==='todo' ? 'plan' : 'run',symbol:'gantt',who:c.owner_id,pid:c.project_id});
  if(opt.deadlines) for(const p of state.projects) if(p.due_at && p.status!=='closed') push(p.due_at,{action:'project',id:p.id,title:p.name,tone:'mile',symbol:'folder'});
  if(opt.personal) for(const t of myPersonalTasks()) if(t.due_at && t.status==='progress') push(t.due_at,{action:'personal',id:t.id,title:t.title,tone:'own',symbol:'clock'});
  // 一天里逾期的排在最前面：格子只放得下两三条，先让人看到要紧的。
  for(const list of days.values()) list.sort((a,b)=>Number(b.tone==='late')-Number(a.tone==='late'));
  board.weekMonth = new Date(start.getFullYear(),start.getMonth(),1);
  const todayKey = todayDate();
  const item = e => calItem(e);
  let cells = '';
  for(let i = 0; i < span; i++){
    if(!opt.rest && i % 7 > 4) continue;
    const d = addDays(start,i), key = dayKey(d), list = days.get(key) || [];
    const shown = list.length > 3 ? list.slice(0,2) : list;
    // 每周第一格和每月 1 日写上月份，其余只写日。
    const label = i % 7===0 || d.getDate()===1 ? `${d.getMonth()+1}/${d.getDate()}` : `${d.getDate()}`;
    const add = key < todayKey || !(dispatch || personal) ? '' : `<button type="button" class="cal-add" data-action="${dispatch ? 'new-task' : 'new-personal'}" data-due="${key}" aria-label="${dispatch ? '派发任务' : '新建个人任务'} ${key}" title="${dispatch ? '派发任务' : '新建个人任务'}">${icon('plus')}</button>`;
    cells += `<div class="hw-cell${key===todayKey ? ' today' : ''}${key < todayKey ? ' past' : ''}${i % 7 > 4 ? ' rest' : ''}"><span class="cal-num">${label}</span>${add}${shown.map(item).join('')}${list.length > shown.length ? `<button type="button" class="cal-more" data-action="view-home-day" data-id="${key}">+${list.length-shown.length}</button>` : ''}</div>`;
  }
  const tones = [['plan','待开始'],['run','进行中'],['late','已逾期']];
  const kinds = [...(steps ? [['gantt','计划步骤']] : []),...(opt.deadlines ? [['folder','项目截止']] : []),...(opt.personal ? [['clock','个人任务']] : [])];
  const legend = `<div class="gt-legend is-dots" aria-label="颜色说明">${tones.map(([tone,label])=>`<span><i class="${tone}"></i>${label}</span>`).join('')}${kinds.map(([symbol,label])=>`<span class="lg-kind">${icon(symbol)}${label}</span>`).join('')}</div>`;
  const two = opt.weeks===2, week = [...'一二三四五六日'].slice(0,opt.rest ? 7 : 5);
  return `<header class="home-head"><h2>截止日历</h2><span class="mc-nav"><button type="button" class="button icon compact cal-prev" data-action="view-home-weeks" data-id="-1" aria-label="${two ? '前两周' : '往前'}" title="${two ? '前两周' : '往前'}">${icon('chevron')}</button><button type="button" class="button compact" data-action="view-home-weeks" data-id="0">今天</button><button type="button" class="button icon compact" data-action="view-home-weeks" data-id="1" aria-label="${two ? '后两周' : '往后'}" title="${two ? '后两周' : '往后'}">${icon('chevron')}</button></span><span class="grow"></span>${typeof homeCalMenu==='function' ? homeCalMenu() : ''}<button type="button" class="text-button" data-action="view-open-cal">日历</button></header>
    <div class="hw-week${opt.rest ? '' : ' no-rest'}" aria-hidden="true">${week.map(d=>`<span>${d}</span>`).join('')}</div><div class="hw-grid${opt.rest ? '' : ' no-rest'}">${cells}</div><footer class="hw-foot">${legend}</footer>`;
}
function homeCalendar(){return `<section class="home-panel hw" id="home-calendar" aria-label="截止日历">${homeWeeksContents()}</section>`;}
function renderHomeWeeks(){const box = document.getElementById('home-calendar');if(box) box.innerHTML = homeWeeksContents();}
function deckProjects(){return [...state.projects].sort((a,b)=>Number(a.status==='closed')-Number(b.status==='closed') || byRecent(a,b) || b.id-a.id);}
function deckContents(){
  const projects=deckProjects(), n=projects.length;
  const i=Math.max(0,projects.findIndex(p=>p.id===board.project)), p=projects[i];
  if(!p) return boardHeading('03 / PORTFOLIO','项目卡片')+`<div class="deck-empty"><div class="empty-wallet" aria-hidden="true"><i></i><i></i><i>${icon('folder')}</i></div><p>暂无派发给你的项目</p></div>`;
  board.project=p.id;
  const tasks=state.tasks.filter(t=>t.project_id===p.id);
  const counter=`<div class="op-controls"><span>${i+1} / ${n}</span>${n>1 ? boardButton('flip',-1,'上一项目','chevron','op-prev')+boardButton('flip',1,'下一项目','chevron') : ''}</div>`;
  const count=Math.min(2,n-1);
  const peek=Array.from({length:count},(_,k)=>{const offset=count-k, other=projects[(i+offset)%n]; return `<button type="button" class="op-peek layer-${offset}" data-action="board-project" data-id="${other.id}" title="${esc(other.name)}">${icon('folder')}<span>${esc(other.name)}</span></button>`;}).join('');
  const row=(label,value)=>`<div><dt>${label}</dt><dd>${esc(value)}</dd></div>`;
  const senders=[...new Set(tasks.filter(t=>t.parent_id==null).map(t=>memberName(t.created_by)))];
  const cover=`<div class="deck-cover"><div class="op-card-meta"><span>${icon('folder')} ${esc(p.code)}</span><span>${esc(projectStatus[p.status][0])}</span></div><h3>${esc(p.name)}</h3>${p.description ? `<p class="op-project-desc">${esc(p.description)}</p>` : ''}<div class="op-meter"><label>项目进度 <b>${p.progress || 0}%</b></label><progress max="100" value="${p.progress || 0}"></progress></div></div>`;
  const details=`<div class="deck-pocket"><dl class="op-facts">${row('项目创建人',memberName(p.created_by))}${row('派发人',senders.join('、') || '尚未派发')}${row('截止日期',p.due_at || '未设置')}</dl><h4>模块负责人</h4><dl class="op-facts op-modules">${assignmentGroups(p).map(([title,people])=>row(title,people)).join('') || row('设计任务','待派发')}${row('审核人',memberName(p.reviewer_id))}</dl><a class="op-detail" href="${boardLink('project',p.id)}">项目详情 ${icon('arrow')}</a></div>`;
  return `${boardHeading('03 / PORTFOLIO','项目卡片',counter)}<div class="op-stack" style="--layers:${count}">${peek}<article class="op-front">${cover}${details}</article></div>`;
}
function animateDeck(stack,previous,oldHeight,forward){
  if(!previous || !stack.animate || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const front=stack.querySelector('.op-front'), height=stack.offsetHeight;
  const back='translateY(-30px) scale(.93) rotate(-1deg)', lifted='translate(8px,48px) rotate(3deg) scale(.985)';
  const easing='cubic-bezier(.22,.72,.16,1)', duration=370;
  previous.className='deck-leaving';previous.inert=true;previous.setAttribute('aria-hidden','true');stack.append(previous);
  front.animate([{transform:forward?back:lifted,opacity:.25},{transform:'none',opacity:1}],{duration,easing});
  const exit=previous.animate([{transform:'none',opacity:1},{transform:forward?lifted:back,opacity:0}],{duration:245,easing,fill:'forwards'});
  exit.finished.then(()=>previous.remove(),()=>previous.remove());
  for(const peek of stack.querySelectorAll('.op-peek')) peek.animate([{transform:`translateY(${forward?-8:8}px)`},{transform:'none'}],{duration,easing});
  if(oldHeight!==height) stack.animate([{height:`${oldHeight}px`},{height:`${height}px`}],{duration,easing});
}
function flipProject(delta,id){
  const projects=deckProjects(); if(projects.length<2) return;
  const i=Math.max(0,projects.findIndex(p=>p.id===board.project));
  const deck=document.getElementById('op-deck'); if(!deck) return;
  const next=id || projects[(i+delta+projects.length)%projects.length].id;
  if(next===board.project) return;
  const stack=deck.querySelector('.op-stack'), front=stack?.querySelector('.op-front'), height=stack?.offsetHeight;
  const focus=deck.contains(document.activeElement), control=document.activeElement?.closest('#op-deck button')?.dataset;
  board.project=next;
  deck.innerHTML=deckContents();
  animateDeck(deck.querySelector('.op-stack'),front,height,Boolean(id)||delta>0);
  if(focus) ((control && deck.querySelector(`[data-action="${control.action}"][data-id="${control.id}"]`)) || deck).focus({preventScroll:true});
}
document.addEventListener('wheel',event=>{
  if(!event.target.closest?.('#op-deck') || event.ctrlKey || !event.deltaY || state.projects.length<2) return;
  event.preventDefault(); const now=performance.now();
  if(board.wheelAt && now-board.wheelAt<420) return;
  board.wheelAt=now; flipProject(Math.sign(event.deltaY));
},{passive:false});
document.addEventListener('keydown',event=>{
  if(!event.target.closest?.('#op-deck') || state.projects.length<2 || !['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(event.key)) return;
  event.preventDefault(); if(!event.repeat) flipProject(['ArrowRight','ArrowDown'].includes(event.key)?1:-1);
});
function calendarContents(){
  const today=new Date(), date=board.month || today, year=date.getFullYear(), month=date.getMonth();
  const prefix=boardKey(new Date(year,month,1)).slice(0,7);
  const events=[...state.projects.map(p=>({kind:'project',id:p.id,name:p.name,due:p.due_at})),...state.tasks.map(t=>({kind:'task',id:t.id,name:t.title,due:t.due_at})),...myPersonalTasks().filter(t=>t.status==='progress').map(t=>({kind:'personal',id:t.id,name:`临时 · ${t.title}`,due:t.due_at}))].filter(e=>e.due?.startsWith(prefix)).sort((a,b)=>a.due.localeCompare(b.due));
  const marks=new Map(); for(const e of events){if(!marks.has(e.due)) marks.set(e.due,new Set()); marks.get(e.due).add(e.kind);}
  let cells=Array.from({length:(new Date(year,month,1).getDay()+6)%7},()=>'<span></span>').join('');
  for(let d=1;d<=new Date(year,month+1,0).getDate();d++){
    const key=`${prefix}-${String(d).padStart(2,'0')}`, dots=[...(marks.get(key)||[])];
    cells+=`<button type="button" class="op-day${key===boardKey(today)?' today':''}" data-action="board-day" data-id="${key}" aria-pressed="${key===board.day}" aria-label="${key}${dots.map(k=>k==='project'?' 项目截止':k==='personal'?' 个人任务截止':' 任务截止').join('')}">${d}<i>${dots.map(k=>`<b class="dot-${k}"></b>`).join('')}</i></button>`;
  }
  const agenda=events.filter(e=>!board.day || e.due===board.day);
  return `${boardHeading('04 / SCHEDULE','截止日历',`<div class="op-controls">${boardButton('month',-1,'上个月','chevron','op-prev')}${boardButton('month',0,'返回本月','clock')}${boardButton('month',1,'下个月','chevron')}</div>`)}<div class="op-cal-title"><b>${year} 年 ${month+1} 月</b><small><i class="dot-project"></i>项目 <i class="dot-task"></i>任务 <i class="dot-personal"></i>临时</small></div><div class="op-days">${[...'一二三四五六日'].map(d=>`<small>${d}</small>`).join('')}${cells}</div><div class="op-agenda-title">${board.day || '本月截止事项'}<span>${agenda.length} 项</span></div><ul class="op-agenda">${agenda.map(e=>`<li><a href="${boardLink(e.kind,e.id)}"><i class="dot-${e.kind}"></i><time>${e.due.slice(5)}</time><span>${esc(e.name)}</span></a></li>`).join('') || '<li class="op-quiet">没有截止事项</li>'}</ul>`;
}
function renderCalendar(){const box=document.getElementById('op-calendar'); if(box) box.innerHTML=calendarContents();}
function clockCard(){
  const ticks=Array.from({length:60},(_,i)=>`<path d="M60 8v${i%5?1.3:4.7}" stroke-width="${i%5?.55:1.45}" opacity="${i%5?.45:1}" transform="rotate(${i*6} 60 60)"/>`).join('');
  return `<section class="op-clock" aria-label="时钟"><svg class="op-dial" viewBox="0 0 120 120" aria-hidden="true"><circle class="dial-face" cx="60" cy="60" r="57"/><g stroke="currentColor">${ticks}</g><g stroke="currentColor" stroke-linecap="round"><path data-hand="hour" d="M60 60V35" stroke-width="3.1"/><path data-hand="minute" d="M60 60V20" stroke-width="1.9"/><path class="dial-second" data-hand="second" d="M60 67V16" stroke-width=".85"/></g><circle class="dial-pin" cx="60" cy="60" r="1.9"/></svg><time id="op-time"></time></section>`;
}
function tickOverviewClock(){const time=document.getElementById('op-time'); if(!time) return; const d=new Date(),s=d.getSeconds(),m=d.getMinutes()+s/60,h=d.getHours()%12+m/60;
  for(const [hand,deg] of [['hour',30*h],['minute',6*m],['second',6*s]]) document.querySelector(`[data-hand="${hand}"]`).setAttribute('transform',`rotate(${deg} 60 60)`);
  time.textContent=d.toLocaleTimeString('zh-CN',{hour12:false,hourCycle:'h23'});
}
window.setInterval(()=>{if(!document.hidden) tickOverviewClock();},1000);

function boardWork(){
  const left=new Map(); for(const t of state.tasks) left.set(t.project_id,(left.get(t.project_id)||0)+(t.status==='done'?0:1-(t.progress || 0)/100));
  const weights=state.overview_prefs?.weights || {};
  const rows=deckProjects().filter(p=>p.status!=='closed').map(p=>{const base=left.get(p.id) ?? (1-(p.progress || 0)/100); return {p,base,color:boardColors[(p.id-1)%boardColors.length],score:base*(weights[p.id] ?? 1)};});
  if(!rows.some(r=>r.score>0)) for(const r of rows) r.score=r.base;
  const sum=rows.reduce((a,r)=>a+r.score,0); for(const r of rows) r.share=sum?r.score/sum:0;
  return rows;
}
function shareCard(){
  const rows=boardWork(); let offset=0;
  const slices=rows.filter(r=>r.share>0).map(r=>{const size=r.share*100, start=offset; offset+=size;
    return `<circle cx="60" cy="60" r="45" pathLength="100" fill="none" stroke="${r.color}" stroke-width="16" stroke-dasharray="${size} ${100-size}" stroke-dashoffset="${-start}" transform="rotate(-90 60 60)" data-action="board-share" data-id="${r.p.id}"><title>${esc(r.p.name)} ${size.toFixed(1)}%</title></circle>`;}).join('');
  const editable=rows.some(r=>r.base>0);
  return `<section class="op-share">${boardHeading('05 / WORKLOAD','项目工作占比',editable?boardButton('share','','调整工作占比','edit'):'')}<div class="op-chart"><svg viewBox="0 0 120 120" aria-label="项目剩余工作量占比"><circle cx="60" cy="60" r="45" fill="none" stroke="#393d42" stroke-width="16"/>${slices}</svg><span><b>${rows.filter(r=>r.base>0).length}</b><small>在做项目</small></span></div><ul class="op-legend">${rows.map(r=>`<li><button type="button" data-action="board-share" data-id="${r.p.id}" ${r.base?'':'disabled'}><i style="background:${r.color}"></i><span>${esc(r.p.name)}</span><b>${(r.share*100).toFixed(1)}%</b></button></li>`).join('') || '<li class="op-quiet">暂无进行中的项目</li>'}</ul></section>`;
}
function shareForm(id){
  const rows=boardWork().filter(r=>r.base>0); if(!rows.length) return;
  const selected=rows.find(r=>String(r.p.id)===id) || rows[0];
  dialogForm('调整个人工作占比',selectField('project','项目',rows.map(r=>option(r.p.id,r.p.name,selected.p.id)).join(''))+field('share','当前目标占比（%）',(selected.share*100).toFixed(1),{type:'number',required:true,attrs:`min="${rows.length===1?100:0}" max="100" step="0.1"`})+'<label class="op-option"><input type="checkbox" name="auto"> 所有项目恢复自动占比</label>',{form:'board-share',commit:'保存占比'});
  const f=dialog.querySelector('form').elements;
  f.project.onchange=()=>{f.share.value=(rows.find(r=>String(r.p.id)===f.project.value).share*100).toFixed(1);};
  f.auto.onchange=()=>{f.share.disabled=f.project.disabled=f.auto.checked;};
}
async function saveBoardForm(kind,data){
  let payload;
  if(kind==='board-shortcuts') payload={shortcuts:data.getAll('shortcut')};
  else {
    const weights={};
    if(!data.has('auto')){
      const rows=boardWork().filter(r=>r.base>0), sel=rows.find(r=>String(r.p.id)===data.get('project'));
      if(!sel) throw new Error('项目工作量已变化，请重新打开。');
      const target=Number(data.get('share'))/100, others=rows.filter(r=>r!==sel);
      if(!Number.isFinite(target)||target<0||target>1||(!others.length && target!==1)) throw new Error('请填写有效的占比。');
      const subtotal=others.reduce((n,r)=>n+r.score,0), total=rows.reduce((n,r)=>n+r.base,0);
      for(const r of rows){const fraction=r===sel?target:(1-target)*(subtotal?r.score/subtotal:r.base/(total-sel.base)); weights[r.p.id]=fraction*total/r.base;}
    }
    payload={weights};
  }
  const prefs=await api('overview/preferences',{method:'PATCH',body:payload}); state.overview_prefs=prefs;
}
function shortcutBar(){const keys=state.overview_prefs?.shortcuts || [];
  return `<section class="op-shortcuts">${boardHeading('06 / LAUNCHER','快捷指令')}<div>${keys.filter(k=>boardShortcuts.includes(k)).map(k=>`<a href="#${k}">${icon(nav[k][1])}${esc(nav[k][0])}</a>`).join('')}${boardButton('shortcuts','','设置快捷指令','plus')}</div></section>`;
}
function boardAction(action,id){
  if(action==='board-filter'){board.filter=id;return render();}
  if(action==='board-flow'){board.flow=id;return render();}
  if(action==='board-tfilter'){board.tfilter=id;return render();}
  if(action==='board-more'){board.more.add(id);return render();}
  if(action==='board-open-given'){viewState.tasks='list';filters.tasks.scope='assigned';return go('tasks');}
  if(action==='board-tab'){board.tab=id;render();document.querySelector(`.home-tabs [data-id="${id}"]`)?.focus({preventScroll:true});return;}
  if(action==='board-open-flow'){viewState.drawings='board';filters.drawings.scope='all';return go('drawings');}
  if(action==='board-flip') return flipProject(Number(id));
  if(action==='board-project') return flipProject(0,Number(id));
  if(action==='board-month'){const date=board.month || new Date(); board.month=Number(id)?new Date(date.getFullYear(),date.getMonth()+Number(id),1):null; board.day=''; return renderCalendar();}
  if(action==='board-day'){board.day=board.day===id?'':id;return renderCalendar();}
  if(action==='board-share') return shareForm(id);
  if(action==='board-shortcuts') return dialogForm('设置快捷指令',boardShortcuts.map(k=>`<label class="op-option"><input type="checkbox" name="shortcut" value="${k}" ${(state.overview_prefs?.shortcuts || []).includes(k)?'checked':''}>${icon(nav[k][1])}${esc(nav[k][0])}<small>预留模块</small></label>`).join(''),{form:'board-shortcuts',commit:'保存'});
  if(action==='board-dispatch') return openDialog('跨组派发',dispatchTable(state.dispatch_requests),{wide:true});
}
function overview(){
  const now = new Date(), hour = now.getHours();
  const hello = hour < 5 ? '晚上好' : hour < 11 ? '上午好' : hour < 13 ? '中午好' : hour < 18 ? '下午好' : '晚上好';
  // 版式照手绘稿：项目卡片一行；快捷入口一行；任务概览（宽）和待办（窄）并排；日历铺满一行。
  const nothing = !state.projects.length && !state.tasks.length && !actionItems().all.length;
  const body = nothing ? `${homeFresh()}${homeCalendar()}` : (()=>{
    // 第三十七版：四块内容的顺序和去留由自己定（custom.js 的 homeFlow）；默认顺序仍然跟着角色走。
    return homeFlow();
  })();
  // 问候语和日期写在首页封面上（cover.js）；封面隐藏了就是原来那一行字，鼠标移上去有「添加封面」。
  const helloText = `<h1>${hello}，${esc(state.user.name)}</h1><p><span>${todayDate()}</span><span class="home-wk">周${'日一二三四五六'[now.getDay()]}</span></p>${typeof homeSay==='function' ? homeSay() : ''}`;
  const cover = typeof homeCover==='function' ? homeCover(helloText) : '';
  return `<div id="ops-board" class="home${nothing ? ' is-fresh' : ''}">${cover || `<header class="home-hello">${helloText}${typeof homeCoverAdd==='function' ? homeCoverAdd() : ''}</header>`}${body}</div>`;
}
