'use strict';

const boardColors = ['#bca8fa','#86dec3','#ffc37d','#f99ca8','#94c9ff','#def18a','#faadce','#88deed'];
const boardShortcuts = ['attendance','bom'];
const board = {project:null, month:null, day:'', wheelAt:0};
function resetOverview(){Object.assign(board,{project:null,month:null,day:'',wheelAt:0});}
function boardKey(d){return [d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-');}
function boardLink(kind,id){return `#projects/${kind}/${encodeURIComponent(id)}`;}
function openProjectRoute(){
  const [kind,id] = navRoute().rest;
  if(!['project','task','dispatch','personal'].includes(kind) || !/^\d+$/.test(id || '')) return;
  history.replaceState(null,'',`${location.pathname}${location.search}#projects`);
  const item = fromId(({project:state.projects,task:state.tasks,dispatch:state.dispatch_requests,personal:myPersonalTasks()})[kind] || [],id);
  if(!item) return showToast('记录已不可见，请刷新项目管理。',true);
  if(kind==='personal') personalForm(item);
  else if(kind==='dispatch') showDispatch(id);
  else if(kind==='task') showTask(item);
  else showProject(item);
}
function boardButton(action,id,label,symbol,extra=''){
  return `<button type="button" class="op-btn ${extra}" data-action="board-${action}" data-id="${esc(id)}" title="${esc(label)}" aria-label="${esc(label)}">${icon(symbol)}</button>`;
}
function boardHeading(label,title,controls=''){
  return `<header class="op-head"><div><small>${label}</small><h2>${title}</h2></div>${controls}</header>`;
}
function boardInbox(){
  const tasks = state.tasks.filter(t=>taskMine(t) && t.status==='progress').sort(byDue);
  const reqs = (state.dispatch_requests || []).filter(r=>r.needs_ack || r.status==='pending' && r.approver_id===state.user.id);
  const workflow=[...todoMap(state).values()].filter(({kind,item})=>['drawing','set'].includes(kind)&&project(item.project_id)?.status!=='closed').map(({kind,item})=>({type:kind,id:item.id,title:item.title||item.name,project:projectName(item.project_id),note:drawingStatus[item.status]?.[0]||'待处理'}));
  const entries = [...workflow,...reqs.map(r=>({type:'dispatch',id:r.id,title:r.title,project:r.project_name,note:r.needs_ack?'派工退回':'待审批'})),
    ...myPersonalTasks().filter(t=>t.status==='progress').map(t=>({type:'personal',id:t.id,title:t.title,project:'个人临时任务',note:t.due_at?`${isLate(t)?'逾期':'截止'} ${t.due_at.slice(5)}`:'进行中'})),
    ...tasks.map(t=>({type:'task',id:t.id,title:t.title,project:projectName(t.project_id),note:`${isLate(t)?'逾期':'截止'} ${t.due_at.slice(5)} · ${t.progress || 0}%`}))];
  const controls=`<div class="op-controls">${canDraw()&&state.projects.some(p=>p.status!=='closed')?`<button type="button" class="op-btn" data-action="new-drawing" title="发起单图审签" aria-label="发起单图审签">${icon('file')}</button><button type="button" class="op-btn" data-action="drawing-batch" title="提交图纸包" aria-label="提交图纸包">${icon('upload')}</button>`:''}<button type="button" class="op-btn" data-action="new-personal" title="新建临时任务" aria-label="新建临时任务">${icon('plus')}</button><a href="#projects" class="op-btn" title="进入项目管理" aria-label="进入项目管理">${icon('arrow')}</a></div>`;
  const row=e=>{const contents=`<span class="op-item-dot${e.type==='personal'?' dot-personal':''}"></span><span><b>${esc(e.title)}</b><small>${esc(e.project)}</small></span><em>${esc(e.note)}</em>`;return ['set','drawing'].includes(e.type)?`<button class="op-work-item" data-action="${e.type==='set'?'inbox-set':'drawing'}" data-id="${e.id}">${contents}</button>`:`<a href="${boardLink(e.type,e.id)}">${contents}</a>`;};
  return `<section class="op-inbox" id="overview-tasks">${boardHeading('01 / INBOX','待办任务',controls)}<div class="op-total">${String(entries.length).padStart(2,'0')}<small>项待办</small></div>${entries.length ? `<ul class="op-todos">${entries.map(e=>`<li>${row(e)}</li>`).join('')}</ul>` : '<p class="op-quiet">当前没有需要处理的任务</p>'}</section>`;
}
function deckProjects(){return [...state.projects].sort((a,b)=>Number(a.status==='closed')-Number(b.status==='closed') || byRecent(a,b) || b.id-a.id);}
function deckContents(){
  const projects=deckProjects(), n=projects.length;
  const i=Math.max(0,projects.findIndex(p=>p.id===board.project)), p=projects[i];
  if(!p) return boardHeading('03 / PORTFOLIO','项目卡片')+`<div class="deck-empty"><div class="empty-wallet" aria-hidden="true"><i></i><i></i><i>${icon('folder')}</i></div><p>暂无分配给你的项目</p></div>`;
  board.project=p.id;
  const tasks=state.tasks.filter(t=>t.project_id===p.id);
  const counter=`<div class="op-controls"><span>${i+1} / ${n}</span>${n>1 ? boardButton('flip',-1,'上一项目','chevron','op-prev')+boardButton('flip',1,'下一项目','chevron') : ''}</div>`;
  const count=Math.min(2,n-1);
  const peek=Array.from({length:count},(_,k)=>{const offset=count-k, other=projects[(i+offset)%n]; return `<button type="button" class="op-peek layer-${offset}" data-action="board-project" data-id="${other.id}" title="${esc(other.name)}">${icon('folder')}<span>${esc(other.name)}</span></button>`;}).join('');
  const row=(label,value)=>`<div><dt>${label}</dt><dd>${esc(value)}</dd></div>`;
  const senders=[...new Set(tasks.filter(t=>t.parent_id==null).map(t=>memberName(t.created_by)))];
  const cover=`<div class="deck-cover"><div class="op-card-meta"><span>${icon('folder')} ${esc(p.code)}</span><span>${esc(projectStatus[p.status][0])}</span></div><h3>${esc(p.name)}</h3>${p.description ? `<p class="op-project-desc">${esc(p.description)}</p>` : ''}<div class="op-meter"><label>项目进度 <b>${p.progress || 0}%</b></label><progress max="100" value="${p.progress || 0}"></progress></div></div>`;
  const details=`<div class="deck-pocket"><dl class="op-facts">${row('项目创建人',memberName(p.created_by))}${row('派发人',senders.join('、') || '尚未派工')}${row('截止日期',p.due_at || '未设置')}</dl><h4>模块负责人</h4><dl class="op-facts op-modules">${assignmentGroups(p).map(([title,people])=>row(title,people)).join('') || row('设计任务','待分配')}${row('项目总负责人',memberName(p.reviewer_id))}</dl><a class="op-detail" href="${boardLink('project',p.id)}">项目详情 ${icon('arrow')}</a></div>`;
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
  if(!event.target.closest('#op-deck') || event.ctrlKey || !event.deltaY || state.projects.length<2) return;
  event.preventDefault(); const now=performance.now();
  if(board.wheelAt && now-board.wheelAt<420) return;
  board.wheelAt=now; flipProject(Math.sign(event.deltaY));
},{passive:false});
document.addEventListener('keydown',event=>{
  if(!event.target.closest('#op-deck') || state.projects.length<2 || !['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(event.key)) return;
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
    cells+=`<button type="button" class="op-day${key===boardKey(today)?' today':''}" data-action="board-day" data-id="${key}" aria-pressed="${key===board.day}" aria-label="${key}${dots.map(k=>k==='project'?' 项目截止':k==='personal'?' 临时任务截止':' 任务截止').join('')}">${d}<i>${dots.map(k=>`<b class="dot-${k}"></b>`).join('')}</i></button>`;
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
  if(action==='board-flip') return flipProject(Number(id));
  if(action==='board-project') return flipProject(0,Number(id));
  if(action==='board-month'){const date=board.month || new Date(); board.month=Number(id)?new Date(date.getFullYear(),date.getMonth()+Number(id),1):null; board.day=''; return renderCalendar();}
  if(action==='board-day'){board.day=board.day===id?'':id;return renderCalendar();}
  if(action==='board-share') return shareForm(id);
  if(action==='board-shortcuts') return dialogForm('设置快捷指令',boardShortcuts.map(k=>`<label class="op-option"><input type="checkbox" name="shortcut" value="${k}" ${(state.overview_prefs?.shortcuts || []).includes(k)?'checked':''}>${icon(nav[k][1])}${esc(nav[k][0])}<small>预留模块</small></label>`).join(''),{form:'board-shortcuts',commit:'保存'});
  if(action==='board-dispatch') return openDialog('跨组派工',dispatchTable(state.dispatch_requests),{wide:true});
}
function overview(){
  const date=new Date();
  const dateParts=longDayFormat.formatToParts(date);
  const weekday=dateParts.find(part=>part.type==='weekday')?.value || '';
  const monthDay=dateParts.filter(part=>part.type!=='weekday').map(part=>part.value).join('').trim();
  return `<div id="ops-board"><header class="op-title"><h1>工作概览</h1><time datetime="${boardKey(date)}"><span>${date.getFullYear()} 年 ${esc(monthDay)}</span> <span>${esc(weekday)}</span></time></header><div class="op-grid">${boardInbox()}${clockCard()}<section id="op-deck" tabindex="0" aria-label="项目卡片">${deckContents()}</section><section id="op-calendar">${calendarContents()}</section>${shareCard()}</div>${shortcutBar()}</div>`;
}
