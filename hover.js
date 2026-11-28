/* ---------- 悬停卡片 ----------
   鼠标停在一个人、一个项目或侧栏的一个入口上，旁边出一张小卡片，先给最常要看的几个数和两三个去处，
   不用点进去再退回来。卡片可以把鼠标移上去点；移开、按 Esc、滚动或点别处就收起。
   · 人：职位、小组，未完成 / 逾期 / 在手图纸三个数，最近到期的一件事。
   · 项目：封面、状态、截止，任务和图纸的进度，直接进任务页、图纸页或派发任务。
   · 图纸：第一页的缩略图、图号、版本、走到哪一步、在谁手里、等了几天、挂在哪个任务下，不用打开就知道是不是要找的那张。
   · 侧栏入口：只在侧栏收成一列图标时才有（名称、我的任务、等我处理的图纸、项目列表）；侧栏展开时入口的名称就在眼前，不弹。
   哪些不弹（第三十版删掉的）：每一行都有的项目标签；已经把这个人的数写在旁边的成员名单、负荷表、成员页；图纸行里名称和图标以外的地方。
   触屏没有悬停，这一层不出现，原来的点击照旧。键盘用户按 Tab 到侧栏图标上同样会出卡片。 */
const hov = {el:null,anchor:null,key:'',open:0,close:0};
const HOVER_FINE = window.matchMedia('(hover:hover) and (pointer:fine)');
function hovRail(){return Boolean(document.querySelector('.shell.lk.is-rail')) && innerWidth >= 900;}
function hovClose(){
  clearTimeout(hov.open);clearTimeout(hov.close);
  hov.el?.remove();
  hov.anchor?.classList.remove('is-hovercard');
  Object.assign(hov,{el:null,anchor:null,key:''});
}
// 这个元素有没有卡片：返回 {kind,id,delay,side}。
function hovKind(target){
  const nav = target.closest('.lk-side a.lk-link');
  if(nav){
    if(nav.classList.contains('lk-proj')) return {el:nav,kind:'project',id:nav.dataset.project,delay:hovRail() ? 180 : 520,side:'right'};
    const name = (nav.getAttribute('href') || '').slice(1);
    if(nav.classList.contains('lk-all') || !name) return null;
    // 侧栏展开时，入口的名称就写在那里，点一下就到，不再弹卡片；收成一列图标时才用卡片补上名称和内容。
    return hovRail() ? {el:nav,kind:'nav',id:name,delay:180,side:'right'} : null;
  }
  // 人：要停稳了才出（0.6 秒）。成员名单、人员负荷表、成员页里这个人的数已经写在旁边，不再出卡片。
  const person = target.closest('.who.is-link[data-id], .pc-face.is-link[data-id]');
  if(person && !person.closest('.hc, .org-row, .al-person, .person-dialog')) return {el:person,kind:'person',id:person.dataset.id,delay:600,side:'bottom'};
  const project = target.closest('[data-hc-project]');
  if(project && !project.closest('.hc')) return {el:project,kind:'project',id:project.dataset.hcProject,delay:600,side:'bottom'};
  // 图纸：只有鼠标停在名称或图标上才出缩略图，停在这一行的其他地方不出，免得扫一眼列表时一路弹。
  const sheet = target.closest('[data-action="drawing"][data-id]');
  if(sheet && target.closest('.pq-title, .ht-title, .type, .ty, h4, .text-button, .kb-id') && !sheet.closest('.hc, .dialog-actions, .menu-list, .wk-row') && fromId(state.drawings,sheet.dataset.id)) return {el:sheet,kind:'drawing',id:sheet.dataset.id,delay:650,side:'bottom'};
  return null;
}
function hovStat(label,value,tone='',sub=''){return `<div class="${tone}"><dt>${label}</dt><dd>${value}</dd>${sub}</div>`;}
function hovPerson(id){
  const m = member(Number(id));
  if(!m) return '';
  const d = personData(m.id), next = d.tasks.filter(t=>t.status!=='done' && t.due_at).sort((x,y)=>Number(isLate(y))-Number(isLate(x)) || byDue(x,y))[0];
  return `<div class="hc-person"><div class="hc-top">${avatar(m)}<div class="hc-id"><strong>${esc(m.name)}</strong><span>${esc(roles[m.role]?.[0] || '')}${m.team ? ` · ${esc(m.team)}` : ''}</span></div></div>
    <dl class="hc-stats">${hovStat('未完成',d.open)}${hovStat('逾期',d.late,d.late ? 'late' : '')}${hovStat('在手图纸',d.held.length)}</dl>
    ${next ? `<button type="button" class="hc-next" data-action="task" data-id="${next.id}"><span class="hc-k">最近到期</span><span class="hc-t">${esc(next.title)}</span>${dueLabel(next)}</button>` : ''}
    <div class="hc-actions"><button type="button" class="button compact" data-action="view-person" data-id="${m.id}">${icon('user')}成员页</button><button type="button" class="button compact" data-action="view-person-tasks" data-id="${m.id}">${icon('task')}任务</button></div></div>`;
}
function hovProject(id){
  const p = fromId(state.projects,String(id));
  if(!p) return '';
  const st = p.stats || {}, counts = sheetCounts(p), total = SHEET_ORDER.reduce((sum,key)=>sum+counts[key],0);
  const flight = counts.checking+counts.reviewing+counts.approving+counts.awaiting_stamp;
  const mine = state.tasks.filter(t=>t.project_id===p.id && taskMine(t) && t.status!=='done').length;
  const active = p.status!=='closed';
  const jump = (tab,label,symbol) => `<button type="button" class="button compact" data-action="view-project-jump" data-id="${p.id}" data-tab="${tab}">${icon(symbol)}${label}</button>`;
  return `<div class="hc-project">${coverBox(p,'hc-cover')}<div class="hc-body"><div class="hc-id"><strong>${esc(p.name)}</strong><span><span class="mono">${esc(p.code)}</span>${tag(projectStatus,p.status)}</span></div>
    <dl class="hc-stats">${hovStat('任务',`${st.tasks_done || 0}<i>/${st.tasks || 0}</i>`,'',st.tasks_late ? `<span class="wait stall">逾期 ${st.tasks_late}</span>` : '<span class="hc-sub">已完成 / 全部</span>')}${hovStat('图纸',`${counts.stamped}<i>/${total}</i>`,'',flight ? `<span class="hc-sub">在审 ${flight}</span>` : '<span class="hc-sub">已盖章 / 全部</span>')}</dl>
    <p class="hc-line"><span>${dueFact(p.due_at,!active)}</span>${mine ? `<span class="pc-mine">我的任务 <b>${mine}</b></span>` : ''}</p>
    <div class="hc-actions">${jump('dash','概览','chart')}${jump('tasks','任务','task')}${jump('drawings','图纸','file')}${active && canRootTask() ? `<button type="button" class="button compact" data-action="new-task" data-project="${p.id}">${icon('plus')}派发任务</button>` : ''}</div></div></div>`;
}
function hovDrawing(id){
  const d = fromId(state.drawings,String(id));
  if(!d) return '';
  const pages = Number(d.pdf_pages) || 0, ready = d.version > 0 && d.pdf_state==='ready' && pages > 0;
  const holders = holdersOf(d).filter(x=>x != null).map(memberName).join('、');
  const none = !d.version ? '还没有上传图纸' : d.pdf_state==='pending' || d.pdf_state==='running' ? '正在转换' : d.pdf_state==='failed' ? '预览生成失败' : '暂无在线预览';
  const sheet = ready ? `<span class="hc-sheet"><img src="/api/drawings/${encodeURIComponent(d.id)}/versions/${encodeURIComponent(d.version)}/pages/1?r=${encodeURIComponent(d.sign_rev || '')}" alt="" decoding="async">${pages > 1 ? `<span class="cp-tag">共 ${pages} 页</span>` : ''}</span>` : `<span class="hc-sheet is-none">${icon('file')}<span>${none}</span></span>`;
  return `<div class="hc-doc">${sheet}<div class="hc-body"><div class="hc-id"><strong>${esc(d.title)}</strong><span><span class="mono">${esc(d.code)}</span>${d.version ? chip(`V${d.version}`) : ''}${tag(drawingStatus,d.status)}</span></div>
    ${inFlight(d) ? `<p class="hc-line"><span class="ht-sub">${FLOW_LABEL[d.status]} · ${esc(holders || '—')}</span>${waitChip(d)}</p>` : ''}
    ${d.task_title ? `<p class="hc-line hc-task"><span class="hc-k">任务</span><span class="hc-t">${esc(d.task_title)}</span></p>` : ''}
    <p class="hc-line hc-task"><span class="hc-k">项目</span><span class="hc-t">${esc(projectName(d.project_id))}</span></p></div></div>`;
}
const HOV_NAV_NOTE = {members:'成员名单、小组和汇报关系。',general:'部门标准、模板和通用图检索。',contracts:'技术协议的条款和附件。'};
function hovNav(name){
  const head = (title,note='') => `<div class="hc-head"><strong>${title}</strong>${note ? `<span>${note}</span>` : ''}</div>`;
  const more = (href,text) => `<a class="hc-more" href="${href}">${text}</a>`;
  if(name==='tasks' || name==='overview'){
    const open = myOpenTasks().sort((x,y)=>Number(isLate(y))-Number(isLate(x)) || String(x.due_at || '9999').localeCompare(String(y.due_at || '9999')));
    const late = open.filter(isLate).length;
    const rows = open.slice(0,4).map(t=>`<li><button type="button" class="hc-row" data-action="task" data-id="${t.id}"><i class="ty${t.parent_id != null ? ' sub' : ''}" aria-hidden="true"></i><span class="hc-t">${esc(t.title)}</span>${dueLabel(t)}</button></li>`).join('');
    const held = flowUnits().filter(e=>inFlight(e) && holdersOf(e).includes(state.user.id)).length;
    if(name==='overview') return `${head(nav.overview[0])}<dl class="hc-stats">${hovStat('未完成',open.length)}${hovStat('逾期',late,late ? 'late' : '')}${hovStat('待我审签',held)}</dl>`;
    return `${head(nav.tasks[0],`我的未完成 ${open.length}${late ? ` · 逾期 ${late}` : ''}`)}${rows ? `<ul class="hc-list">${rows}</ul>` : '<p class="hc-none">没有派给我的未完成任务</p>'}${more('#tasks','打开任务页')}`;
  }
  if(name==='drawings'){
    const held = flowUnits().filter(e=>inFlight(e) && holdersOf(e).includes(state.user.id)).sort(byWait);
    const rows = held.slice(0,4).map(e=>`<li><button type="button" class="hc-row" data-action="${e.pack ? 'package' : 'drawing'}" data-id="${e.id}"><i class="ty ${e.pack ? 'pack' : 'sheet'}" aria-hidden="true"></i><span class="hc-t">${esc(e.title)}</span>${waitChip(e)}</button></li>`).join('');
    return `${head(nav.drawings[0],`等我处理 ${held.length}`)}${rows ? `<ul class="hc-list">${rows}</ul>` : '<p class="hc-none">没有等我处理的图纸</p>'}${more('#drawings','打开图纸库')}`;
  }
  if(name==='projects'){
    const open = state.projects.filter(p=>p.status!=='closed');
    const rank = p => typeof projectUrgency==='function' ? projectUrgency(p) : 0;
    const list = [...open].sort((x,y)=>rank(y)-rank(x) || String(x.due_at || '9999').localeCompare(String(y.due_at || '9999'))).slice(0,7);
    const rows = list.map(p=>`<li><a class="hc-row" href="#projects/project/${p.id}">${projectTile(p,'sm')}<span class="hc-t">${esc(p.name)}</span>${p.stats?.tasks_late ? `<span class="wait stall">逾期 ${p.stats.tasks_late}</span>` : ''}</a></li>`).join('');
    return `${head(nav.projects[0],`进行中 ${open.length}`)}${rows ? `<ul class="hc-list">${rows}</ul>` : '<p class="hc-none">暂无项目</p>'}${open.length > list.length ? more('#projects',`全部 ${open.length} 个项目`) : ''}`;
  }
  return nav[name] ? head(nav[name][0],HOV_NAV_NOTE[name] || '') : '';
}
function hovShow(found){
  const html = found.kind==='person' ? hovPerson(found.id) : found.kind==='project' ? hovProject(found.id) : found.kind==='drawing' ? hovDrawing(found.id) : hovNav(found.id);
  if(!html || !found.el.isConnected) return;
  hovClose();
  // 接管原来的小提示：卡片出来了，就不要再出一个只写着名称的提示。
  if(typeof tip!=='undefined'){clearTimeout(tip.timer);tip.el?.remove();tip.el = null;}
  const el = document.createElement('div');
  el.className = `hc hc-${found.kind}${found.side==='right' ? ' at-right' : ''}`;
  el.setAttribute('popover','manual');
  el.innerHTML = html;
  // 弹窗开着的时候卡片要放进弹窗里，不然会被弹窗挡住，也点不到。
  (found.el.closest('dialog[open]') || document.body).append(el);
  try{el.showPopover();}catch{/* 旧浏览器没有 popover：按普通的固定定位显示 */}
  const box = found.el.getBoundingClientRect(), w = el.offsetWidth, h = el.offsetHeight;
  let left, top;
  if(found.side==='right'){
    const side = document.querySelector('.lk-side')?.getBoundingClientRect();
    left = (side ? side.right : box.right)+6;
    top = Math.max(56,Math.min(innerHeight-h-8,box.top-6));
  }else{
    left = Math.max(8,Math.min(innerWidth-w-8,box.left));
    top = box.bottom+6;
    if(top+h > innerHeight-8) top = Math.max(8,box.top-h-6);
  }
  el.style.left = `${Math.round(left)}px`;
  el.style.top = `${Math.round(top)}px`;
  found.el.classList.add('is-hovercard');
  Object.assign(hov,{el,anchor:found.el,key:`${found.kind}:${found.id}`});
}
function hovOver(target,instant=false){
  if(hov.el && !hov.anchor?.isConnected) hovClose();        // 页面重画过，原来那个位置已经不在了
  if(hov.el?.contains(target)){clearTimeout(hov.close);return;}
  const found = target.closest ? hovKind(target) : null;
  if(found && found.el===hov.anchor){clearTimeout(hov.close);return;}
  clearTimeout(hov.open);
  if(found) hov.open = setTimeout(()=>hovShow(found),instant ? 0 : hov.el ? 90 : found.delay);
  if(hov.el){clearTimeout(hov.close);hov.close = setTimeout(hovClose,found ? 200 : 180);}
}
document.addEventListener('mouseover',event=>{if(HOVER_FINE.matches) hovOver(event.target);});
document.addEventListener('mouseleave',()=>{clearTimeout(hov.open);if(hov.el) hov.close = setTimeout(hovClose,180);});
// 键盘：Tab 到侧栏入口上也出卡片；焦点离开卡片和入口就收起。
document.addEventListener('focusin',event=>{
  if(hov.el?.contains(event.target)) return;
  const found = event.target.matches?.(':focus-visible') && event.target.closest?.('.lk-side') ? hovKind(event.target) : null;
  if(found && hovRail()) hovShow(found);
  else if(hov.el && event.target.closest?.('a, button, input, select, textarea, [tabindex="0"]')) hovClose();
});
document.addEventListener('keydown',event=>{if(event.key==='Escape' && hov.el) hovClose();},true);
document.addEventListener('mousedown',event=>{if(hov.el && !hov.el.contains(event.target)) hovClose();},true);
document.addEventListener('click',event=>{if(hov.el?.contains(event.target)) setTimeout(hovClose,0);});
document.addEventListener('scroll',event=>{if(hov.el && !hov.el.contains(event.target)) hovClose();},{capture:true,passive:true});
window.addEventListener('hashchange',hovClose);
window.addEventListener('resize',hovClose);

function hoverAction(button,action,id){
  if(action!=='project-jump') return false;
  const tab = ['dash','tasks','drawings','people'].includes(button.dataset.tab) ? button.dataset.tab : 'dash';
  viewState.ptab = tab;
  if(dialog.open) closeDialog();
  if(location.hash===`#projects/project/${id}`) render();
  else location.hash = `#projects/project/${id}`;
  return true;
}
