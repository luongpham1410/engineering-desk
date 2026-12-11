"use strict";

const root = document.querySelector('#root');
const dialog = document.querySelector('#dialog');
const toast = document.querySelector('#toast');
const icons = {
  // Lucide Settings (ISC). Copyright (c) 2026 Lucide Icons and Contributors.
  // Permission to use, copy, modify, and/or distribute this software for any purpose with or without fee is hereby granted, provided that the above copyright notice and this permission notice appear in all copies.
  settings:'<path d="M9.671 4.136a2.34 2.34 0 0 1 4.659 0 2.34 2.34 0 0 0 3.319 1.915 2.34 2.34 0 0 1 2.33 4.033 2.34 2.34 0 0 0 0 3.831 2.34 2.34 0 0 1-2.33 4.033 2.34 2.34 0 0 0-3.319 1.915 2.34 2.34 0 0 1-4.659 0 2.34 2.34 0 0 0-3.32-1.915 2.34 2.34 0 0 1-2.33-4.033 2.34 2.34 0 0 0 0-3.831A2.34 2.34 0 0 1 6.35 6.051a2.34 2.34 0 0 0 3.319-1.915"/><circle cx="12" cy="12" r="3"/>',
  grid:'<rect x="3" y="3" width="7" height="9" rx="1"/><rect x="14" y="3" width="7" height="5" rx="1"/><rect x="14" y="12" width="7" height="9" rx="1"/><rect x="3" y="16" width="7" height="5" rx="1"/>',
  layers:'<path d="m12 2 10 5-10 5L2 7l10-5Zm10 10-10 5-10-5m20 5-10 5-10-5"/>',
  server:'<rect x="2" y="3" width="20" height="7" rx="2"/><rect x="2" y="14" width="20" height="7" rx="2"/><path d="M6 6.5h.01M6 17.5h.01"/>',
  folder:'<path d="M20 20H4a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h4l2 2h10a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2Z"/>',
  task:'<rect width="18" height="18" x="3" y="3" rx="2"/><path d="m9 12 2 2 4-4"/>',
  calendar:'<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M16 3v4M8 3v4M3 10h18"/>',
  filter:'<path d="M4 7h9m4 0h3M4 17h3m4 0h9"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="17" r="2"/>',
  file:'<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8Z"/><path d="M14 2v6h6m-12 6h8m-8 4h8"/>',
  users:'<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2m20 0v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75"/><circle cx="9" cy="7" r="4"/>',
  clock:'<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  gantt:'<path d="M3 3v18h18M7 7h6m-2 5h7m-4 5h6"/>',
  table:'<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 10h18M9 4v16"/>',
  repeat:'<path d="m17 2 4 4-4 4M3 11V9a3 3 0 0 1 3-3h15M7 22l-4-4 4-4m14-1v2a3 3 0 0 1-3 3H3"/>',
  contract:'<rect width="14" height="18" x="5" y="3" rx="2"/><path d="M9 8h6m-6 4h6m-6 4h4"/>',
  toolbox:'<rect x="3" y="7" width="18" height="14" rx="2"/><path d="M8 7V5a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2M3 12h18m-11-1v3h4v-3"/>',
  package:'<path d="m12 2 9 4.5v11L12 22l-9-4.5v-11L12 2Zm0 20V11m9-4.5L12 11 3 6.5m4.5-2.25 9 4.5"/>',
  plus:'<path d="M12 5v14M5 12h14"/>',
  chevron:'<path d="m9 18 6-6-6-6"/>',
  down:'<path d="m6 9 6 6 6-6"/>',
  menu:'<path d="M4 6h16M4 12h16M4 18h16"/>',
  close:'<path d="m6 6 12 12M6 18 18 6"/>',
  maximize:'<rect x="4" y="4" width="16" height="16" rx="2"/>',
  restore:'<rect x="3" y="8" width="13" height="13" rx="2"/><path d="M8 8V5a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2h-3"/>',
  search:'<circle cx="11" cy="11" r="6"/><path d="m20 20-4.5-4.5"/>',
  arrow:'<path d="M5 12h14m-7-7 7 7-7 7"/>',
  back:'<path d="M19 12H5m7-7-7 7 7 7"/>',
  inbox:'<path d="M22 12h-6l-2 3h-4l-2-3H2m5-7-5 7v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-5-7Z"/>',
  alert:'<circle cx="12" cy="12" r="9"/><path d="M12 8v4m0 4h.01"/>',
  stamp:'<path d="M5 21h14m-2-6H7a3 3 0 0 0-3 3v.5h16V18a3 3 0 0 0-3-3Zm-7 0 1-5a3 3 0 1 1 2 0l1 5"/>',
  download:'<path d="M12 3v12m-4-4 4 4 4-4M5 16v4h14v-4"/>',
  check:'<path d="m4 12.5 5 5L20 6.5"/>',
  upload:'<path d="M12 16V4m-4 4 4-4 4 4M5 16v4h14v-4"/>',
  edit:'<path d="m16 5 3 3m-12 8 3-.5L20 5a2.12 2.12 0 0 0-3-3L6.5 12.5 6 16Zm5 4H4V8"/>',
  logout:'<path d="M10 17l5-5-5-5m5 5H3m11-8h5a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-5"/>',
  refresh:'<path d="M20 7v5h-5M4 17v-5h5m10.4-1a7.5 7.5 0 0 0-12.6-4M4.6 13a7.5 7.5 0 0 0 12.6 4"/>'
};
const nav = {
  overview:['工作概览','grid'], tasks:['任务','task'], projects:['项目管理','folder'], members:['成员目录','users'],
  toolbox:['工具箱','toolbox']
};
const toolboxTools = new Map([
  ['general', {label:'通用图检索', icon:'search', render:generalPage, allowed:canSearchGeneral}],
  ['contracts', {label:'协议', icon:'contract', render:agreementsPage}],
  ['bom', {label:'BOM', icon:'package', render:bomPage}]
]);
// 通用图共享页面的编号，改这里就能换一台/一份共享库
const GENERAL_DRAWINGS = 'TYwqWDIMbXwDktodU1CG6Hk1';
const projectStatus = {active:['进行中','green'],closed:['已关闭','gray']};
const taskStatus = {pending:['待开始','amber'],progress:['进行中','blue'],done:['已完成','green']};
const drawingStatus = {draft:['草稿','gray'],checking:['待标准化','blue'],reviewing:['待审核','blue'],approving:['待批准','blue'],returned:['待修改','red'],awaiting_stamp:['待盖章','amber'],stamped:['已盖章','green']};
const roles = {developer:['开发者','purple'],owner:['超级管理员','purple'],admin:['一级管理员','blue'],lead:['二级管理员','green'],member:['成员','gray']};
const disciplines = ['机械设计','电气设计','暖通设计'];
const memberCategories = [...disciplines,'管理员','待确认'];
let directoryView = '专业分类';
function memberCategory(m){
  if(!m) return '待确认';
  if(Object.hasOwn(m,'category')) return m.category || '待确认';
  if(['developer','owner','admin','lead'].includes(m.role)) return '管理员';
  const matches=disciplines.filter(name=>m.team?.includes(name.slice(0,2)));
  return matches.length===1 ? matches[0] : '待确认';
}
function canSearchGeneral(){return ['机械设计','管理员'].includes(memberCategory(state?.user));}
function disciplineField(value=''){
  if(!Object.hasOwn(state.user,'discipline')) return '<p class="muted">主机后台更新后可设置设计专业。</p>';
  return selectField('discipline','设计专业',option('','待确认',value)+disciplines.map(v => option(v,v,value)).join(''));
}
const actions = {created:'创建图纸',uploaded:'上传草稿',submitted:'提交输出文件',revised:'保存修订文件',checked:'标准化通过',reviewed:'审核通过',approved:'批准通过',returned:'退回修改',stamped:'完成盖章',adopted:'并入图纸包',signature_positioned:'补充设计签名位置'};
const dayFormat = new Intl.DateTimeFormat('zh-CN',{year:'numeric',month:'2-digit',day:'2-digit'});
const timeFormat = new Intl.DateTimeFormat('zh-CN',{year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
const longDayFormat = new Intl.DateTimeFormat('zh-CN',{month:'long',day:'numeric',weekday:'long'});
const filters = {
  overview:{q:'',status:''}, projects:{q:'',status:''}, tasks:{q:'',status:'',project:'',scope:'',due:'',who:''},
  drawings:{q:'',status:'',project:'',scope:'all'}, members:{q:'',status:''}
};
const POLL_MS = 15000;
let session = {user:null,demo:false,demoUsers:[]};
const LIMITS = {file:200*1024*1024,batch:300};
let state = null;
let initialError = '';
let toastTimer;
let dialogSeq = 0;
// Baseline of "things waiting for me" so a refresh only alerts on genuinely new work.
let todoBaseline = new Map();
let pendingRender = false;
let deskProjectListScroll = 0;
let pendingOverviewFocus = '';

function esc(value){
  return String(value ?? '').replace(/[&<>"']/g, char => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
}
function icon(name){
  return `<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">${icons[name] || icons.alert}</svg>`;
}
function member(id){return state?.members.find(m => m.id === id);}
function project(id){return state?.projects.find(p => p.id === id);}
function memberName(id){return member(id)?.name || (id == null ? '未设置' : '不可见成员');}
function projectName(id){return project(id)?.name || '不可见项目';}
function isAdmin(){return ['owner','admin'].includes(state?.user.role);}
function isOwner(){return state?.user.role === 'owner';}
function isDeveloper(){return state?.user.role === 'developer';}
function managesDirectory(){return isDeveloper() || isAdmin();}
function canViewDirectory(){return managesDirectory() || state?.user.role === 'lead';}
function directoryRoles(){return isDeveloper() || isOwner() ? ['admin','lead','member'] : ['lead','member'];}
function canEditMember(m){
  if(!managesDirectory() || !m || m.role === 'developer') return false;
  if(isDeveloper()) return true;
  if(m.role === 'owner') return m.id === state.user.id;
  return m.role !== 'admin' || isOwner() || m.id === state.user.id;
}
function canDeleteMember(m){
  return canEditMember(m) && m.id !== state.user.id && m.role !== 'owner';
}
function canProject(){return isAdmin();}
function canRootTask(){return isAdmin() || state?.user.role === 'lead';}
function canDraw(){return Boolean(state?.user);}
function byRecent(a,b){return String(b.updated_at || b.created_at).localeCompare(String(a.updated_at || a.created_at));}
function byDue(a,b){return String(a.due_at).localeCompare(String(b.due_at));}
function isLate(task){return task.status !== 'done' && Boolean(task.due_at) && String(task.due_at).slice(0,10) < todayDate();}
function todayDate(){const d = new Date();return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;}
function time(value,withTime=false){
  if(!value) return '—';
  const d = new Date(value.length === 10 ? `${value}T00:00` : value);
  if(!Number.isFinite(d.getTime())) return '—';
  const format = withTime && value.length > 10 ? timeFormat : dayFormat;
  return `<time datetime="${esc(value)}">${format.format(d)}</time>`;
}
function size(value){return value >= 1073741824 ? `${(value/1073741824).toFixed(2)} GB` : value >= 1048576 ? `${(value/1048576).toFixed(1)} MB` : value >= 1024 ? `${(value/1024).toFixed(1)} KB` : `${value} B`;}
function avatar(m){return `<span aria-hidden="true" class="avatar ${esc(m.role)}">${esc([...m.name].slice(-2).join('').toUpperCase())}</span>`;}
function tag(map, key){const [text,tone] = map[key] || ['未知','gray'];return `<span class="tag ${tone}">${text}</span>`;}
function btn(text, effect, options={}){
  return `<button type="button" class="button ${options.primary ? 'primary' : ''} ${options.compact ? 'compact' : ''}" data-action="${esc(effect)}"${options.id == null ? '' : ` data-id="${esc(options.id)}"`}${options.project == null ? '' : ` data-project="${esc(options.project)}"`}${options.disabled ? ' disabled' : ''}>${options.icon ? icon(options.icon) : ''}${esc(text)}</button>`;
}
function actionText(text, action, id){return `<button type="button" class="text-button" data-action="${esc(action)}" data-id="${esc(id)}">${esc(text)}</button>`;}
function panelHead(title, sub='', extra=''){
  return `<header class="panel-heading"><div><h2>${esc(title)}</h2>${sub ? `<p>${esc(sub)}</p>` : ''}</div>${extra}</header>`;
}
function pageHead(title, sub='', extra=''){
  return `<header class="page-head"><div><h1>${esc(title)}</h1>${sub ? `<p>${esc(sub)}</p>` : ''}</div>${extra ? `<div class="page-actions">${extra}</div>` : ''}</header>`;
}
function empty(title, text='', extra=''){
  return `<div class="empty">${icon('inbox')}<strong>${esc(title)}</strong>${text ? `<span>${esc(text)}</span>` : ''}${extra}</div>`;
}
function table(headers, rows, label){
  return `<div class="table-scroll" tabindex="0" role="region" aria-label="${esc(label)}"><table class="table" aria-label="${esc(label)}"><thead><tr>${headers.map(h => typeof h === 'string' ? `<th scope="col">${esc(h)}</th>` : `<th scope="col" class="${esc(h[1])}">${esc(h[0])}</th>`).join('')}</tr></thead><tbody>${rows.join('')}</tbody></table></div>`;
}
function option(value,label,selected=''){return `<option value="${esc(value)}"${String(selected) === String(value) ? ' selected' : ''}>${esc(label)}</option>`;}
function mapOptions(map,current=''){return Object.entries(map).map(([k,v]) => option(k,v[0],current)).join('');}
function peopleOptions(people, selected){return people.map(m => option(m.id,`${m.name} · ${m.team || roles[m.role][0]}`,selected)).join('');}
function activeProjects(){return state.projects.filter(p => p.status !== 'closed' && !p.review_only);}
function navRoute(){
  let raw = location.hash.slice(1);
  try{raw = decodeURIComponent(raw);}catch{/* 非法编码就按原样 */ }
  let [page,...rest] = raw.split('/');
  const tool = toolboxTools.get(page);
  if(['drawings','attendance'].includes(page) || page === 'members' && !canViewDirectory() || tool?.allowed && !tool.allowed()){
    history.replaceState(null,'',`${location.pathname}${location.search}#overview`);
    page = 'overview';
    rest = [];
  }
  return {page:Object.hasOwn(nav,page) || toolboxTools.has(page) ? page : 'overview', rest};
}
function navPage(){return navRoute().page;}
function matches(query,...values){const words = query.toLocaleLowerCase('zh-CN').trim().split(/\s+/).filter(Boolean);const value = values.join(' ').toLocaleLowerCase('zh-CN');return words.every(word => value.includes(word));}

async function api(path,{method='GET',body,signal}={}){
  const options = {method,headers:{Accept:'application/json'},credentials:'same-origin',signal};
  if(body !== undefined){
    if(body instanceof FormData) options.body = body;
    else { options.headers['Content-Type'] = 'application/json'; options.body = JSON.stringify(body); }
  }
  let response;
  try { response = await fetch(`/api/${path}`,options); }
  catch(error){ if(error.name === 'AbortError') throw error; throw new Error('无法连接服务，请确认工程协同台正在运行。'); }
  const payload = await response.json().catch(() => null);
  if(!response.ok || !payload){
    const error = new Error(payload?.error || `请求失败（HTTP ${response.status}）`);
    error.status = response.status;
    throw error;
  }
  return payload;
}
// Upload the file body directly: no multipart wrapper to build or re-parse,
// and the browser can report real progress for a 100 MB DWG.
let activeUploads = 0;
function uploadRaw(path,file,{note='',folder='',root='',query='',onProgress,pageTargets}={}){
  activeUploads++;
  return new Promise((resolve,reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST',`/api/${path}${query ? `?${query}` : ''}`);
    xhr.setRequestHeader('X-Filename',encodeURIComponent(file.name));
    xhr.setRequestHeader('X-Note',encodeURIComponent(note));
    if(pageTargets)xhr.setRequestHeader('X-Page-Targets',JSON.stringify(pageTargets));
    if(folder) xhr.setRequestHeader('X-Folder',encodeURIComponent(folder));
    if(root) xhr.setRequestHeader('X-Root',encodeURIComponent(root));
    xhr.setRequestHeader('Content-Type','application/octet-stream');
    xhr.responseType = 'json';
    if(onProgress) xhr.upload.onprogress = event => {if(event.lengthComputable) onProgress(event.loaded,event.total);};
    xhr.onload = () => {
      const payload = xhr.response || (() => {try{return JSON.parse(xhr.responseText);}catch{return null;}})();
      if(xhr.status >= 200 && xhr.status < 300 && payload){resolve(payload);return;}
      const error = new Error(payload?.error || `上传失败（HTTP ${xhr.status}）`);
      error.status = xhr.status;
      reject(error);
    };
    xhr.onerror = () => reject(new Error('无法连接服务，请确认工程协同台正在运行。'));
    xhr.ontimeout = () => reject(new Error('上传超时，请检查网络后重试。'));
    xhr.send(file);
  }).finally(() => { activeUploads--; });
}
async function syncSession(){
  const nextSession = await api('session');
  const nextState = nextSession.user ? await api('state') : null;
  session = nextSession;
  Object.assign(LIMITS,nextSession.limits || {});
  state = nextState;
  todoBaseline = todoMap(nextState);
  pendingRender = false;
  clearNotices();
  initialError = '';
}
// Everything currently waiting on this user: assigned tasks, packages and single sheets.
function todoMap(st){
  const map = new Map();
  if(!st?.user) return map;
  for(const r of st.dispatch_requests || []){
    if(r.needs_ack) map.set(`dispatch-rejected:${r.id}`,{kind:'dispatch',item:r});
    else if(r.status==='pending' && [r.approver_id,r.cc_id].includes(st.user.id)) map.set(`dispatch:${r.id}`,{kind:'dispatch',item:r});
  }
  for(const task of st.tasks) if(task.assignee_id === st.user.id && task.status === 'progress') map.set(`task:${task.id}`,{kind:'task',item:task});
  for(const item of st.personal_tasks || []) if(item.status!=='done') map.set(`personal:${item.id}`,{kind:'personal',item});
  for(const frames of Object.values(st.file_boards || {})) for(const area of frames) for(const f of area.files){
    if(!f.drawing_id && f.handler_id===st.user.id) map.set(`file:${f.id}:${f.version}`,{kind:'file',item:f});
  }
  for(const drawing of st.drawings) if(!drawing.set_id && drawing.current_assignee_id === st.user.id) map.set(`drawing:${drawing.id}`,{kind:'drawing',item:drawing});
  // A package is one review task, not one task per sheet.
  for(const pack of st.sets || []) if(pack.current_assignee_id === st.user.id) map.set(`set:${pack.id}`,{kind:'set',item:pack});
  return map;
}
function clearNotices(){
  document.querySelector('#notices')?.replaceChildren();
}
function noticesBox(){
  let box = document.querySelector('#notices');
  if(!box){
    box = document.createElement('div');
    box.id = 'notices';
    box.className = 'notices';
    box.setAttribute('role','region');
    box.setAttribute('aria-label','新待办提醒');
    box.setAttribute('aria-live','polite');
    document.body.append(box);
  }
  return box;
}
function notifyNew(entries){
  const box = noticesBox();
  for(const {kind,item} of entries.slice(0,3)){
    const card = document.createElement('div');
    card.className = 'notice-card';
    const personal = kind === 'personal', isTask = kind === 'task' || personal;
    if(kind==='file'){
      card.innerHTML=`<span class="notice-icon red">${icon('file')}</span><div class="grow"><strong>${esc(fileCategoryName(item.category))} · ${esc(fileStages[item.stage])}</strong><p>${esc(item.filename)} · ${esc(item.edition)}</p><small>${esc(projectName(item.project_id))} · ${esc(memberName(item.owner_id))}</small></div><button class="button compact" data-file-open="${item.id}" data-pid="${item.project_id}" data-version="${item.version}">查看</button><button class="button icon compact" data-action="notice-close" aria-label="关闭提醒">${icon('close')}</button>`;
      box.append(card);continue;
    }
    if(kind === 'dispatch'){
      const label = item.needs_ack ? '跨组派工已退回' : item.approver_id===state.user.id ? '待审批的跨组派工' : '跨组派工抄送';
      card.innerHTML = `<span class="notice-icon ${item.needs_ack ? 'red' : 'blue'}">${icon(item.needs_ack ? 'alert' : 'task')}</span><div class="grow"><strong>${label}</strong><p>${esc(item.title)}</p><small>${esc(item.project_name)}</small></div><button type="button" class="button compact" data-action="notice-open" data-kind="dispatch" data-id="${item.id}">查看</button><button type="button" class="button icon compact" data-action="notice-close" aria-label="关闭提醒">${icon('close')}</button>`;
      box.append(card);
      continue;
    }
    const isPack = kind === 'set';
    const late = isTask && isLate(item);
    const symbol = isTask ? 'task' : isPack ? 'folder' : 'file';
    const detailLine = personal && !item.due_at ? '' : isTask
      ? `<span class="${late ? 'late' : ''}">${late ? '已逾期 ' : '截止 '}${time(item.due_at)}</span>`
      : isPack ? `${item.count} 张图纸 · ${drawingStatus[item.status]?.[0] || ''}` : (drawingStatus[item.status]?.[0] || '');
    card.innerHTML = `<span class="notice-icon ${isTask ? 'blue' : 'amber'}">${icon(symbol)}</span><div class="grow"><strong>新的${personal ? '临时任务' : isTask ? '任务' : isPack ? '图纸包' : '图纸'}待办</strong><p>${esc(isPack ? item.name : item.title)}</p><small>${personal ? '个人临时任务' : esc(projectName(item.project_id))}${detailLine ? ` · ${detailLine}` : ''}</small></div><button type="button" class="button compact primary" data-action="notice-open" data-kind="${kind}" data-id="${esc(item.id)}">查看</button><button type="button" class="button icon compact" data-action="notice-close" aria-label="关闭提醒">${icon('close')}</button>`;
    if(kind==='drawing')card.querySelector('[data-action="notice-open"]').dataset.version=item.version;
    box.append(card);
  }
  while(box.children.length > 3) box.firstElementChild.remove();
}
function signature(value){return JSON.stringify([value.projects,value.tasks,value.personal_tasks,value.drawings,value.members,value.org,value.sets,value.dispatch_requests,value.file_boards,value.overview_prefs]);}
let refreshing = false;
async function refreshData(quiet=true, force=false){
  if(refreshing || !state?.user) return;
  if(quiet && document.hidden && !force) return;
  refreshing = true;
  const scheduleSequence=scheduleChangeSequence;
  const previousTop = document.querySelector('.main')?.scrollTop || 0;
  try {
    const next = await api(`state?since=${encodeURIComponent(state.revision || '')}`);
    if(scheduleSequence!==scheduleChangeSequence){queueMicrotask(()=>refreshData(true,true));return;}
    if(next.unchanged) return;
    if(!state || next.user.id !== state.user.id) return;
    const nextTodos = todoMap(next);
    const fresh = [...nextTodos].filter(([key]) => !todoBaseline.has(key)).map(([,entry]) => entry);
    todoBaseline = nextTodos;
    const changed = signature(next) !== signature(state);
    // Adopt the new snapshot before notifying so project names resolve correctly.
    state = next;
    syncPlanDates();
    const deadline = dialog.open && dialog.querySelector('[data-wbs-task-deadline]');
    if(deadline){
      const task = fromId(state.tasks, deadline.dataset.wbsTaskDeadline);
      if(task) deadline.innerHTML = taskDeadlineLabel(task);
    }
    if(fresh.length) notifyNew(fresh);
    const currentTool = toolboxTools.get(location.hash.slice(1).split('/')[0]);
    if(currentTool?.allowed && !currentTool.allowed()){render();return;}
    const memberPanel = dialog.open && dialog.querySelector('[data-member-work]');
    if(memberPanel){
      if(changed) pendingRender = true;
      try { await refreshMemberWork(memberPanel); }
      catch(error){
        if(state === next && memberPanel.isConnected && dialog.open) state.revision = '';
        throw error;
      }
      return;
    }
    if(!changed) return;
    // Don't rebuild the page under an open dialog or a half-typed filter.
    if(dialog.open || document.activeElement?.matches('input,textarea,select')){
      pendingRender = true;
      return;
    }
    pendingRender = false;
    render();
    const main = document.querySelector('.main');
    if(main) main.scrollTop = previousTop;
    if(!quiet) showToast('已同步最新项目、任务与图纸');
  } catch(error){
    if(error.status === 401){ await init(); return; }
    if(!quiet) showToast(error.message,true);
  } finally { refreshing = false; }
}
function pageAssets(doc){
  return Array.from(doc.head.querySelectorAll('script[src],link[rel="stylesheet"]'),
    element => element.getAttribute('src') || element.getAttribute('href')).join('\n');
}
const loadedAssets = pageAssets(document);
let pageUpdateReady = false;
let lastUpdateCheck = Date.now();
let checkingUpdate = false;
async function checkPageUpdate(force=false){
  if(checkingUpdate || document.hidden || (!force && Date.now()-lastUpdateCheck < 180000)) return;
  lastUpdateCheck = Date.now();
  checkingUpdate = true;
  try{
    const response = await fetch('./index.html',{cache:'no-store'});
    if(!response.ok) return;
    const remote = new DOMParser().parseFromString(await response.text(),'text/html');
    if(remote.title !== '工程协同台' || !remote.head.querySelector('script[src]')) return;
    pageUpdateReady = loadedAssets !== pageAssets(remote);
    const update = document.querySelector('[data-action="update-page"]');
    if(update) update.hidden = !pageUpdateReady;
  }catch{/* An offline workstation can keep using its current page. */}
  finally {checkingUpdate = false;}
}
function scheduleRefresh(){
  // 15s polling is enough for a shop-floor team and survives sleeping laptops.
  window.setInterval(() => refreshData(true), POLL_MS);
  window.addEventListener('focus', () => refreshData(true));
  document.addEventListener('visibilitychange', () => { if(!document.hidden) refreshData(true); });
  window.setInterval(() => checkPageUpdate(),180000);
  window.addEventListener('focus', () => checkPageUpdate());
}
function resetAccountContext(){
  resetWbs();
  deskProjectListScroll = 0;
  localDesk.tab='dispatch';localDesk.info=null;localDesk.ticket='';localDesk.bridgeState='unknown';localDesk.client=null;localDesk.error='';
  if(typeof resetOverview==='function') resetOverview();
  for(const f of Object.values(filters)) Object.assign(f,{q:'',status:''});
  Object.assign(filters.tasks,{project:'',scope:'',due:'',who:''});
  Object.assign(filters.drawings,{project:'',scope:'all'});
  if(location.hash) history.replaceState(null,'',location.pathname+location.search);
}
function showToast(message, error=false){
  clearTimeout(toastTimer);
  toast.textContent = message;
  toast.classList.toggle('error',error);
  toast.hidden = false;
  toastTimer = setTimeout(() => {toast.hidden = true;},4500);
}
async function init(){
  if(location.protocol === 'file:'){
    root.innerHTML = `<main class="auth" id="main" tabindex="-1"><section class="auth-card"><h1>请用本地地址打开</h1><p class="notice" role="alert">现在是把 index.html 当文件直接打开了，页面连不上数据服务。请先在 <code>F:\\工作\\11.18</code> 运行 <code>python server.py --demo</code>，再在浏览器访问 <a href="http://127.0.0.1:8765/">http://127.0.0.1:8765/</a>。</p></section></main>`;
    document.title = '请用本地地址打开 · 工程协同台';
    return;
  }
  try { await syncSession(); }
  catch(error){ initialError = error.message; }
  render();
}
function stationBrand(){
  const host = ['lan-host','local-host'].includes(session.workstation);
  const label = host ? '服务器主机' : session.workstation === 'client' ? '普通客户端' : '';
  const detail = session.workstation === 'lan-host' ? '局域网共享' : session.workstation === 'local-host' ? '仅本机访问' : label;
  return {label, detail, icon: host ? 'server' : 'layers'};
}
function brand(link=false){
  const station = stationBrand();
  const inner = `<span class="brand-mark">${icon(station.icon)}</span><span>工程协同台<small title="${station.detail}">${station.label || '项目与图纸工作台'}</small></span>`;
  return link ? `<a class="brand" href="#overview" title="回到工作概览" aria-label="回到工作概览">${inner}</a>` : `<div class="brand">${inner}</div>`;
}
function accountList(){
  if(!session.demo || !session.demoUsers?.length) return '';
  return `<div class="account-list">${session.demoUsers.map(m => `<button type="button" class="button" data-action="demo-login" data-id="${esc(m.id)}"${m.id === session.user?.id ? ' disabled' : ''}>${avatar(m)}<span class="grow"><strong>${esc(m.name)}</strong><small class="subline">${esc(m.team || m.username)}</small></span>${tag(roles,m.role)}</button>`).join('')}</div>`;
}
function auth(){
  const form = session.passwordless
    ? `<form data-form="login"><p class="form-error" role="alert" hidden></p><p class="notice">测试阶段不用密码：填账号（例如 <code>serena.chen</code>）或直接填姓名都能进。</p>${field('username','账号或姓名','',{required:true,attrs:'autocomplete="username" maxlength="40"'})}<button type="submit" class="button primary">进入工作台</button></form>`
    : `<form data-form="login"><p class="form-error" role="alert" hidden></p>${field('username','用户名','',{required:true,attrs:'autocomplete="username" maxlength="80"'})}${field('password','密码','',{type:'password',required:true,attrs:'autocomplete="current-password"'})}<button type="submit" class="button primary">登录</button></form>`;
  return `<main class="auth" id="main" tabindex="-1"><section class="auth-card" aria-labelledby="auth-title">${brand()}<h1 id="auth-title">${session.passwordless ? '进入工作台' : '登录工作台'}</h1>${initialError ? `<p class="notice" role="alert">${esc(initialError)}</p>${btn('重新连接','reload',{icon:'refresh'})}` : `${form}${session.demo && session.demoUsers?.length ? `<details open><summary>使用演示身份</summary>${accountList()}</details>` : ''}`}</section></main>`;
}
function render(){
  hideMemberPreview();
  syncAppearance();
  const station = stationBrand();
  const appTitle = station.label ? `工程协同台 · ${station.label}` : '工程协同台';
  if(!state?.user){ root.innerHTML = auth(); document.title = `登录 · ${appTitle}`; return; }
  const {page,rest}=navRoute();
  const inProjectWorkspace=page==='projects' && rest[0]==='detail';
  const currentProject=inProjectWorkspace?fromId(state.projects,rest[1]):null;
  const tool = toolboxTools.get(page);
  const activeNav = tool && !['general','contracts'].includes(page) ? 'toolbox' : page;
  const user = state.user;
  const railScroll = root.querySelector('.desk-rail')?.scrollTop || 0;
  const link = (name,label=nav[name]?.[0]||toolboxTools.get(name).label) => `<a class="nav-link" href="#${name}"${activeNav === name && !inProjectWorkspace ? ' aria-current="page"' : ''}>${icon(nav[name]?.[1]||toolboxTools.get(name).icon)}<span>${label}</span></a>`;
  let content;
  try {
    if(tool) content = `<a class="toolbox-back" href="#toolbox">${icon('back')}工具箱</a>${tool.render()}`;
    else if(page === 'toolbox') content = toolboxPage();
    else if(page === 'tasks') content = deskTaskPage();
    else if(page === 'overview') content = typeof overview==='function' && state.overview_prefs ? overview() : empty('工作概览等待后台升级','请在主机重启工作台后台，再刷新此页。','<a href="#projects">进入项目管理</a>');
    else if(inProjectWorkspace){
      content=currentProject?`<nav class="project-breadcrumb" aria-label="当前位置"><a href="#projects">项目</a>${icon('chevron')}<span>${esc(currentProject.code)}</span></nav><div data-workspace-project="${currentProject.id}"></div>`:empty('项目不可见','', '<a href="#projects">返回项目列表</a>');
    }else if(page==='projects' && canRootTask()) content=rest[0]==='matrix'?wbsMatrix(project(Number(rest[1]))):wbsPortfolio();
    else content = listPage(page);
  }
  catch(error){ content=empty('此页面暂时不可用',error.message,'<a href="#overview">返回工作概览</a>'); }
  const railProjects = deckProjects();
  const projectLinks=railProjects.map(p=>`<a href="${boardLink('detail',p.id)}" title="${esc(p.name)} · ${p.status==='closed'?'已关闭':'进行中'}"${p.id===currentProject?.id?' aria-current="page"':''}><i class="desk-thumb ${deskCover(p)}" aria-hidden="true"></i><span>${esc(p.name)}</span>${p.status==='closed'?'<small>已关闭</small>':''}</a>`).join('');
  const projectList=projectLinks?`<details class="desk-recent" aria-label="全部项目"${currentProject?' open':''}><summary><span>全部项目</span><b>${railProjects.length}</b>${icon('down')}</summary><div class="desk-project-list">${projectLinks}</div></details>`:'';
  const sidebar=`${link('overview','首页')}${link('tasks')}${link('projects','项目')}${projectList}${canViewDirectory()?link('members','成员'):''}${canSearchGeneral()?link('general'):''}${link('contracts','技术协议')}${link('toolbox')}`;
  root.innerHTML = `<div class="shell desk-shell"><header class="topbar"><div class="workspace-bar">
    <div class="desk-brand"><button type="button" class="button icon desk-menu" aria-controls="desk-rail" aria-expanded="false" title="导航" aria-label="导航">${icon('menu')}</button><a class="workspace-id" href="#overview" title="${station.detail}"><span class="workspace-mark" aria-hidden="true">${icon(station.icon)}</span><span><strong>工程协同台</strong><small>国际技术部${station.label?' · '+esc(station.label):''}${session.demo?' · 演示环境':''}</small></span></a></div>
    <button type="button" class="desk-search" data-action="desk-search" aria-label="搜索项目、任务或图纸">${icon('search')}<span>搜索项目、任务或图纸</span></button>
    <div class="workspace-tools"><button type="button" class="button compact" data-action="update-page"${pageUpdateReady?'':' hidden'}>载入新版</button><button type="button" class="button icon" data-action="refresh" aria-label="同步最新数据" title="同步最新数据">${icon('refresh')}</button><button type="button" class="button icon" data-action="settings" aria-label="设置" title="设置" aria-haspopup="dialog">${icon('settings')}</button><button type="button" class="identity" data-action="account" title="当前账号" aria-haspopup="dialog">${avatar(user)}<span><strong>${esc(user.name)}</strong><small>${roles[user.role][0]}</small></span>${icon('down')}</button></div>
  </div></header><aside class="desk-rail" id="desk-rail"><nav class="workspace-nav" aria-label="主导航">${sidebar}</nav></aside><main class="main" id="main" tabindex="-1">${content}</main></div>`;
  const rail=root.querySelector('.desk-rail'), toggle=root.querySelector('.desk-menu');
  rail.scrollTop=railScroll;
  const projectScroller=rail.querySelector('.desk-project-list');
  const rememberProjectScroll=()=>{
    if(projectScroller?.isConnected && projectScroller.clientHeight){
      deskProjectListScroll=projectScroller.scrollTop;
    }
  };
  const restoreProjectScroll=()=>{
    if(projectScroller?.clientHeight) projectScroller.scrollTop=deskProjectListScroll;
  };
  restoreProjectScroll();
  projectScroller?.addEventListener('scroll',rememberProjectScroll);
  projectScroller?.parentElement.addEventListener('toggle',restoreProjectScroll);
  toggle.onclick=()=>{
    const open=rail.classList.toggle('is-open');
    toggle.setAttribute('aria-expanded',String(open));
    if(open) restoreProjectScroll();
  };
  rail.onclick=e=>{
    if(e.target.closest('a,button')){
      rememberProjectScroll();
      closeDeskRail();
    }
  };
  document.title = `${currentProject?.name || tool?.label || nav[page][0]} · ${appTitle}`;
  if(currentProject){
    renderProjectDetail(currentProject,{section:rest[2],workspace:root.querySelector('[data-workspace-project]')});
  }else if(page === 'projects' && !inProjectWorkspace && typeof openProjectRoute==='function') openProjectRoute();
  if(page === 'overview' && typeof tickOverviewClock==='function') tickOverviewClock();
}
function closeDeskRail(){
  const rail=root.querySelector('.desk-rail.is-open');
  if(!rail) return;
  rail.classList.remove('is-open');root.querySelector('.desk-menu')?.setAttribute('aria-expanded','false');
}
document.addEventListener('pointerdown',e=>{if(!e.target.closest('.desk-rail,.desk-menu')) closeDeskRail();});
document.addEventListener('keydown',e=>{if(e.key==='Escape' && root.querySelector('.desk-rail.is-open')){closeDeskRail();root.querySelector('.desk-menu')?.focus();}});
function searchDeskRecords(){
  openDialog('搜索工作台','<div class="field"><label for="desk-query">项目、任务或图纸</label><input id="desk-query" type="search" autocomplete="off"></div><div id="desk-matches" aria-live="polite"></div>');
  const input=dialog.querySelector('#desk-query'), out=dialog.querySelector('#desk-matches');
  const groups=[['项目','project',state.projects],['任务','task',state.tasks],['图纸包','package',packages()],['图纸','drawing',state.drawings]];
  input.oninput=()=>{
    const query=input.value.trim();
    if(!query){out.replaceChildren();return;}
    out.innerHTML=groups.map(([name,action,items])=>{
      const hits=items.filter(i=>matches(query,i.title||i.name,i.code||'',i.project_id?projectName(i.project_id):''));
      return hits.length?`<section><h3>${name} · ${hits.length}</h3>${hits.map(i=>actionText(i.title||i.name,action,i.id)).join('')}</section>`:'';
    }).join('') || empty('没有匹配的结果');
  };
  input.focus();
}
function searchBar(page, label, statuses, projects=false){
  const f = filters[page];
  if(page==='tasks' && f.scope==='dispatch'){
    const choices = new Map((state.dispatch_requests || []).map(r=>[r.project_id,r.project_name]));
    return `<div class="bar"><div class="bar-left"><label class="search">${icon('search')}<input type="search" data-filter-page="${page}" data-filter="q" value="${esc(f.q)}" aria-label="搜索派工申请" placeholder="搜索任务、项目、人员"></label><select class="filter" data-filter-page="${page}" data-filter="project" aria-label="按项目筛选">${option('','所有项目',f.project)}${[...choices].map(([id,name])=>option(id,name,f.project)).join('')}</select><select class="filter" data-filter-page="${page}" data-filter="status" aria-label="按状态筛选">${option('','全部状态',f.status)}${mapOptions(dispatchStatus,f.status)}</select></div><span class="bar-end" id="${page}-result-count" role="status"></span></div>`;
  }
  return `<div class="bar"><div class="bar-left"><label class="search">${icon('search')}<input type="search" value="${esc(f.q)}" data-filter-page="${page}" data-filter="q" aria-label="${esc(label)}" placeholder="${esc(label)}"></label>${projects ? `<select class="filter" data-filter-page="${page}" data-filter="project" aria-label="按项目筛选">${option('','所有项目',f.project)}${state.projects.map(p => option(p.id,`${p.code} · ${p.name}`,f.project)).join('')}</select>` : ''}<select class="filter" data-filter-page="${page}" data-filter="status" aria-label="${page === 'members' ? '按角色筛选' : '按状态筛选'}">${option('',page === 'members' ? '全部角色' : '全部状态',f.status)}${mapOptions(statuses,f.status)}</select></div><span class="bar-end" id="${page}-result-count" role="status" aria-live="polite"></span></div>`;
}
function miniList(items, variant){
  if(!items.length) return empty(variant === 'tasks' ? '暂无待办' : '暂无待处理图纸');
  return `<ul class="mini-list">${items.map(item => {
    if(item.kind==='personal') return `<li class="mini-item"><span class="item-icon purple">${icon('task')}</span><div class="grow">${actionText(item.title,'personal',item.id)}<span class="subline">个人临时任务</span></div></li>`;
    if(item.needs_ack){
      return `<li class="mini-item"><span class="item-icon red">${icon('alert')}</span><div class="grow">${actionText(item.title,'dispatch',item.id)}<span class="subline"><strong class="late">跨组派工已退回</strong> · ${esc(item.project_name)}</span></div></li>`;
    }
    const isTask = variant === 'tasks';
    const isPack = !isTask && item.kind === 'set';
    const action = isTask ? 'task' : isPack ? 'package' : 'drawing';
    const label = isPack ? item.name : item.title;
    const subline = isTask
      ? `${esc(projectName(item.project_id))} · <span class="${isLate(item) ? 'late' : ''}">${isLate(item) ? '逾期 ' : ''}${time(item.due_at)}</span>`
      : `${esc(projectName(item.project_id))} · ${isPack ? `${item.count} 张 · ` : ''}${drawingStatus[item.status][0]}`;
    return `<li class="mini-item"><span class="item-icon ${isTask ? (isLate(item) ? 'red' : 'blue') : 'amber'}">${icon(isTask ? 'task' : isPack ? 'folder' : 'file')}</span><div class="grow">${actionText(label,action,item.id)}<span class="subline">${subline}</span></div></li>`;
  }).join('')}</ul>`;
}
function taskMine(t){return t.assignee_id === state.user.id;}
function drawingMine(d){return d.can_submit || d.can_decide || d.can_stamp;}
// One folder drop = one package:它整包审签、整包盖章，列表与待办里也只占一行。
function packages(){return state?.sets || [];}
function packageOf(id){return packages().find(s => String(s.id) === String(id));}
function packageMine(s){return Boolean(s.can_submit || s.can_decide || s.can_stamp || s.can_upload);}
function packageMembers(id){return state.drawings.filter(d => String(d.set_id) === String(id)).sort((a,b) => String(a.code).localeCompare(String(b.code),'zh-CN'));}
function myOpenTasks(){return state.tasks.filter(t => taskMine(t) && t.status !== 'done').sort(byDue);}
function myTodos(tasks=myOpenTasks()){
  const returns = (state.dispatch_requests || []).filter(r => r.needs_ack)
    .sort((a,b) => String(b.decided_at).localeCompare(String(a.decided_at)) || b.id - a.id);
  return [...returns,...myPersonalTasks().filter(t=>t.status!=='done').map(t=>({...t,kind:'personal'})),...tasks];
}
function countInit(page){queueMicrotask(() => {const count = document.querySelector(`#${page}-result-count`);if(count && (navPage() === page || navPage() === 'overview' && page === 'tasks')) count.textContent = results(page,false).count;});return '';}
function tabs(page){
  const entries = [['open','我的待办'],['mine','我负责的'],['assigned','我派发的'],['all','全部可见'],['dispatch',`跨组派工 (${(state.dispatch_requests || []).filter(r=>r.status==='pending').length})`]];
  return `<div class="tabs" role="group" aria-label="任务视图">${entries.map(([v,t]) => `<button type="button" data-action="scope" data-page="${page}" data-id="${v}" aria-pressed="${filters[page].scope === v}">${t}</button>`).join('')}</div>`;
}
function conversionBanner(){
  const c = state?.conversion || {};
  const active = (c.pending || 0) + (c.running || 0);
  if(!active) return '';
  return `<div class="convert-banner" role="status"><span class="spinner" aria-hidden="true"></span><div class="grow"><strong>正在转换 ${active} 张图纸的预览</strong><span class="subline">已完成 ${c.ready || 0} 张 · 每批 12 张连续转换，完成后图纸详情里即可审阅</span></div><button type="button" class="text-button" data-action="refresh">刷新进度</button></div>`;
}
function listPage(page){
  const setup = {
    projects:['','搜索项目编号、名称',projectStatus,`${state.dispatch_requests?.length ? btn('跨组派工','board-dispatch',{icon:'task'}) : ''}${canRootTask() ? btn('新建任务','new-task',{icon:'plus'}) : ''}${canProject() ? btn('新建项目','new-project',{icon:'plus',primary:true}) : ''}`],
    drawings:['文件夹上传的图纸按「图纸包」整包审签、整包盖章；单张图纸也在这里。','搜索图纸包名称、图号、名称、项目',drawingStatus,`${isAdmin() ? btn('CAD 引擎','converter-engine',{icon:'refresh'}) : ''}${btn('连续翻图','viewer-list',{icon:'layers'})}${canDraw() ? `${btn('文件夹上传','drawing-batch',{icon:'folder'})}${btn('新建图纸','new-drawing',{icon:'plus',primary:true})}` : ''}`],
    members:['','搜索姓名、专业、分组或角色',roles,managesDirectory() ? btn('新增成员','new-member',{icon:'plus',primary:true}) : '']
  }[page];
  const scoped = page === 'drawings';
  const projectTabs = page==='projects' ? localTabs() : page==='members' ? `<div role="group" aria-label="目录视图" class="directory-modes">${['组织架构','专业分类'].map(mode=>`<button type="button" data-action="directory-view" data-id="${mode}" aria-pressed="${directoryView===mode}">${mode}</button>`).join('')}</div>` : '';
  if(page==='projects' && localDesk.tab==='local'){
    return pageHead('项目管理','',btn('储存位置','local-storage',{icon:'settings'}))+projectTabs+localProjectsPage();
  }
  return `${pageHead(nav[page][0],setup[0],setup[3])}${projectTabs}<section class="panel" aria-label="${nav[page][0]}列表">${scoped ? tabs(page) : ''}${searchBar(page,setup[1],setup[2],scoped)}${page === 'drawings' ? conversionBanner() : ''}<div id="results-${page}">${results(page).html}</div></section>${page==='projects' ? personalSection() : ''}${countInit(page)}`;
}
const LOCAL_WORKSPACE_MIN_VERSION = '1.3.8';
const localDesk = {tab:'dispatch',info:null,ticket:'',bridgeState:'unknown',client:null,error:'',probeTimer:0,probeRequest:null};
function localBridgeApi(){return window.pywebview?.api || null;}
function localPageActive(){return navPage()==='projects' && localDesk.tab==='local';}
function versionParts(value){
  const parts=String(value || '').match(/\d+/g);
  return parts ? parts.slice(0,3).map(Number) : [];
}
function compareVersions(a,b){
  const left=versionParts(a), right=versionParts(b);
  if(!left.length || !right.length) return null;
  for(let i=0;i<Math.max(left.length,right.length);i++){
    const diff=(left[i] || 0)-(right[i] || 0);
    if(diff) return diff;
  }
  return 0;
}
function localBridgeMessage(){
  if(localDesk.bridgeState==='browser'){
    return empty('当前为浏览器模式','本地项目文件夹需要从桌面工作台打开。',btn('重新检测','local-tab',{id:'local',icon:'refresh'}));
  }
  if(localDesk.bridgeState==='unsupported'){
    const version=localDesk.client?.shell ? `当前客户端 ${esc(localDesk.client.shell)}。` : '';
    return empty('当前桌面客户端不支持本地项目',`${version}请升级到 ${LOCAL_WORKSPACE_MIN_VERSION} 或以上版本。`,btn('重新检测','local-tab',{id:'local',icon:'refresh'}));
  }
  if(localDesk.bridgeState==='error'){
    return empty('桌面能力连接失败',localDesk.error || '请确认桌面工作台仍在运行。',btn('重新连接','local-tab',{id:'local',icon:'refresh'}));
  }
  return empty('正在连接桌面能力','正在确认本地项目文件夹权限，请稍候。');
}
function scheduleBrowserFallback(){
  if(localDesk.probeTimer || localDesk.bridgeState!=='unknown') return;
  localDesk.probeTimer=window.setTimeout(()=>{
    localDesk.probeTimer=0;
    if(localDesk.bridgeState==='unknown' && !window.pywebview){
      localDesk.bridgeState='browser';
      if(localPageActive()) render();
    }
  },2200);
}
async function probeLocalBridge(){
  const api=localBridgeApi();
  if(!api){
    localDesk.bridgeState=window.pywebview ? 'pending' : 'unknown';
    scheduleBrowserFallback();
    return false;
  }
  if(localDesk.probeRequest) return localDesk.probeRequest;
  localDesk.bridgeState='pending';
  const request=(async()=>{
    try{
      let info=null;
      if(typeof api.client_info==='function') info=await api.client_info();
      const hasWorkspace=Array.isArray(info?.capabilities)
        ? info.capabilities.includes('local_workspace')
        : typeof api.local_workspace==='function';
      const older=info?.shell ? compareVersions(info.shell,LOCAL_WORKSPACE_MIN_VERSION)<0 : false;
      localDesk.client=info || (hasWorkspace ? {shell:'',capabilities:['local_workspace']} : null);
      localDesk.bridgeState=hasWorkspace && !older ? 'ready' : 'unsupported';
      localDesk.error='';
      return localDesk.bridgeState==='ready';
    }catch(error){
      localDesk.bridgeState='error';
      localDesk.error=error?.message || '桌面能力握手失败。';
      return false;
    }
  })();
  localDesk.probeRequest=request;
  try{return await request;}
  finally{if(localDesk.probeRequest===request) localDesk.probeRequest=null;}
}
async function loadLocalProjects(){
  const ready=await probeLocalBridge();
  if(!ready){if(localPageActive()) render();return;}
  try{
    localDesk.info=await localCall('list');
    localDesk.error='';
  }catch(error){
    localDesk.error=error?.message || '本地项目读取失败。';
    localDesk.bridgeState='error';
  }
  if(localPageActive()) render();
}
function localTabs(){
  return `<div class="tabs project-lines" aria-label="项目流程">${[['dispatch','分配派发线'],['local','本地项目流程']].map(([id,name])=>`<button type="button" data-action="local-tab" data-id="${id}" aria-pressed="${localDesk.tab===id}">${name}</button>`).join('')}</div>`;
}
function localProjectsPage(){
  if(localDesk.bridgeState!=='ready'){scheduleBrowserFallback();return localBridgeMessage();}
  if(!localDesk.info) return empty('正在读取本地项目','',btn('重新读取','local-tab',{id:'local',icon:'refresh'}));
  const folders=localDesk.info.folders;
  const rows=state.projects.filter(p=>folders[p.id] || p.assignments?.length);
  return `<section class="panel">${rows.length ? table(['已派发项目','项目编号','本机状态',['操作','action-col']],rows.map(p=>`<tr><td>${actionText(p.name,'project',p.id)}</td><td class="mono">${esc(p.code)}</td><td>${folders[p.id]?'已建档':'待建档'}</td><td class="action-col">${btn(folders[p.id]?'查看本地项目':'新建本地项目',folders[p.id]?'local-detail':'local-new',{icon:'folder',id:p.id,compact:true})}</td></tr>`),'本地项目') : empty('暂无已派发的项目')}</section>`;
}
function flowMarkup(p, fileOwners=[]){
  const list=p.assignment_flow || state.tasks.filter(t=>t.project_id===p.id);
  if(!list.length) return empty('尚无派发记录');
  const person=id=>{
    const m=member(id);
    return m ? `${esc(m.name)} <small>${esc(roles[m.role]?.[0] || '')}</small>` : esc(memberName(id));
  };
  const children=new Map(), ids=new Set(list.map(t=>t.id));
  for(const t of list){
    const parent=ids.has(t.parent_id)?t.parent_id:null;
    if(!children.has(parent)) children.set(parent,[]);
    children.get(parent).push(t);
  }
  const accessible=new Set(fileOwners.map(m=>m.id));
  const tree=id=>`<ol>${(children.get(id)||[]).map(t=>`<li><strong>${esc(t.title)}</strong><div>${person(t.created_by)} <span aria-label="派发给">→</span> ${person(t.assignee_id)} ${accessible.has(t.assignee_id)?btn('人员项目文件','assignee-files',{project:p.id,id:t.assignee_id,icon:'folder',compact:true}):''}</div><small>${time(t.created_at,true)}</small>${children.has(t.id)?tree(t.id):''}</li>`).join('')}</ol>`;
  return `<div class="project-flow">${tree(null)}</div>`;
}
function localContractView(c){
  const grid=(rows,keys)=>rows.length?table(keys,rows.map(row=>`<tr>${keys.map(k=>`<td>${esc(row[k] || '')}</td>`).join('')}</tr>`),'合同明细'):'';
  const cabins=c.components.filter(r=>/舱/.test(r['类别']||''));
  const section=(title,body,expanded=false)=>`<details${expanded?' open':''}><summary>${esc(title)}</summary>${body}</details>`;
  return `<section class="local-contract"><h3>${esc(c.filename)}</h3>${c.warnings.map(w=>`<p class="notice">${esc(w)}</p>`).join('')}
    ${section('合同信息',kv(Object.entries(c.fields).map(([k,v])=>[k,esc(v)||'—'])),true)}
    ${section(`产成品与站点（${c.products.length}）`,grid(c.products,['标识编号','站名','用户产品名称','物料描述','规格型号','订单数量','WBS编号']),true)}
    ${section(`二级舱体与总装明细（${cabins.length}）`,grid(cabins,['类别','物料描述','单元编号','总计数量','相关产成品']))}
    ${section(`全部二级产成品（${c.components.length}）`,grid(c.components,['类别','物料描述','单元编号','总计数量','相关产成品']))}
    ${section(`全部 WBS（${c.wbs.length}）`,c.wbs.map(w=>`<p class="mono">${esc(w)}</p>`).join(''))}
    ${section('合同全文',c.pages.map((s,i)=>`<details><summary>第 ${i+1} 页</summary><pre>${esc(s)}</pre></details>`).join(''))}</section>`;
}
function localInventory(contracts){
  if(!contracts.length) return empty('尚未导入合同信息传递表');
  const allCodes=new Set(), inventory=[];
  for(const contract of contracts){
    contract.wbs.forEach(code=>allCodes.add(code));
    const sources=new Map(contract.products.map(row=>[row['WBS编号'],row]));
    for(const row of contract.products){
      const name=[row['用户产品名称'],row['物料描述']].join(' ').replace(/\s/g,'');
      if(!/舱|车载|变电车|配电车/i.test(name) || /项目附件类/.test(name)) continue;
      inventory.push([contract.fields['ERP订单编号'],row['站名'],row['标识编号'],row['用户产品名称'],row['物料描述'],row['WBS编号']]);
    }
    for(const row of contract.components){
      if(!/舱/.test(row['类别'] || '')) continue;
      const code=row['相关产成品'], product=sources.get(code);
      inventory.push([contract.fields['ERP订单编号'],product?.['站名'],row['单元编号'],row['类别'],row['物料描述'],code]);
    }
  }
  const rows=inventory.map(values=>`<tr>${values.map(v=>`<td>${esc(v || '—')}</td>`).join('')}</tr>`);
  return detail('项目舱体与车载产品',rows.length?table(['ERP 订单','站点','标识 / 单元编号','产品 / 类别','物料描述','关联 WBS'],rows,'项目舱体明细'):empty('未识别到舱体类别，请核对合同产成品明细'))+
    detail(`项目 WBS（${allCodes.size}）`,`<div class="workspace-codes">${[...allCodes].sort().map(code=>`<code>${esc(code)}</code>`).join('')}</div>`);
}
async function localCall(action,id=0,ticket=''){
  const bridge=localBridgeApi()?.local_workspace;
  if(localDesk.bridgeState==='browser') throw Error('请从桌面工作台打开本地项目流程。');
  if(localDesk.bridgeState==='unsupported') throw Error(`当前桌面客户端不支持本地项目，请升级到 ${LOCAL_WORKSPACE_MIN_VERSION} 或以上版本。`);
  if(typeof bridge!=='function'){
    const ready=await probeLocalBridge();
    if(!ready) throw Error(localDesk.error || '桌面能力尚未连接，请稍候再试。');
  }
  const callable=localBridgeApi()?.local_workspace;
  if(typeof callable!=='function') throw Error('桌面能力尚未连接，请稍候再试。');
  const user=state.user.id;
  const result=await callable(action,Number(id),ticket);
  if(state?.user?.id!==user) throw Error('账号已切换。');
  if(!result?.ok) throw Error(result?.message||'本地操作失败。');
  return result;
}
async function localAction(button,action,id){
  const p=project(Number(id));
  button.disabled=true;
  try{
    if(action==='tab'){
      localDesk.tab=id;
      if(id!=='local'){localDesk.info=null;localDesk.error='';localDesk.bridgeState='unknown';}
      render();
      if(id==='local') await loadLocalProjects();
      return;
    }
    if(action==='flow'){
      openDialog(`${p.name} · 分配派发`,flowMarkup(p),{wide:true});
      const tree=dialog.querySelector('.project-flow');
      if(tree){const data=await api(`projects/${p.id}/file-cards/owners`);if(tree.isConnected)tree.outerHTML=flowMarkup(p,data.owners);}
      return;
    }
    if(action==='storage' || action==='choose-root'){
      localDesk.info=await localCall(action==='storage'?'list':'choose-root');
      openDialog('项目储存位置',kv([['新项目保存至',esc(localDesk.info.root)]]),{footer:btn('选择文件夹','local-choose-root',{icon:'folder'})+btn('完成','close')});
      return;
    }
    if(action==='open') return await localCall('open',id);
    const exists=Boolean(localDesk.info?.folders[id]);
    if(action==='new' || action==='preview'){
      localDesk.ticket='';
      const preview=action==='preview'?await localCall('preview',id):null;
      if(preview?.cancelled && exists) return;
      localDesk.ticket=preview?.ticket || '';
      const confirm=btn(exists?'确认导入':'创建项目文件夹','local-save',{id,icon:'folder',primary:true,disabled:exists&&!localDesk.ticket});
      openDialog(`${exists?'导入合同':'新建本地项目'} · ${p.name}`,kv([['派发项目',esc(p.code+' · '+p.name)],['储存位置',esc(localDesk.info.root)]])+(preview?.contract?localContractView(preview.contract):''),{wide:true,footer:btn('选择合同信息传递表','local-preview',{id,icon:'folder'})+confirm});
      return;
    }
    const result=action==='save' ? await localCall(exists?'import':'create',id,localDesk.ticket) : await localCall('detail',id);
    localDesk.ticket='';
    localDesk.info.folders[id]=result.path;
    render();
    openDialog(p.name,kv([['本地项目目录',esc(result.path)]])+localInventory(result.contracts)+result.contracts.map(localContractView).join(''),{wide:true,footer:btn('打开项目文件夹','local-open',{id,icon:'folder'})+btn('导入合同信息传递表','local-preview',{id,icon:'plus'})});
  } finally {if(button.isConnected) button.disabled=false;}
}
function myPersonalTasks(){return state?.personal_tasks || [];}
function personalSection(){
  const tasks=myPersonalTasks();
  return `<section class="personal-section" aria-label="我的临时任务"><header><h2>我的临时任务</h2>${btn('新建临时任务','new-personal',{icon:'plus'})}</header>${tasks.length ? `<ul>${tasks.map(t=>`<li>${actionText(t.title,'personal',t.id)}<span>${t.due_at ? time(t.due_at) : '无截止日期'} · ${Number(t.progress)||0}%</span>${tag(taskStatus,t.status)}</li>`).join('')}</ul>` : '<p class="muted">暂无个人临时任务</p>'}</section>`;
}
function personalForm(t){
  if(!Array.isArray(state.personal_tasks)) return showToast('请在主机重启后台后使用临时任务。',true);
  const statuses={pending:taskStatus.pending,progress:taskStatus.progress,done:taskStatus.done};/* v60: personal tasks can be "not started" */
  const initial = t?.status==='done' ? 100 : t?.progress ?? 0;
  const percent = `<div class="field personal-progress">
    <label for="personal-progress">任务进度</label><output for="personal-progress">${esc(initial)}%</output>
    <input type="range" id="personal-progress" name="progress" min="0" max="100" step="1" value="${esc(initial)}">
  </div>`;
  dialogForm(t?'编辑临时任务':'新建临时任务',field('title','任务名称',t?.title,{required:true,attrs:'maxlength="120"'})+area('description','任务说明',t?.description,{max:2000})+field('due_at','截止日期',t?.due_at,{type:'date'})+(t?selectField('status','状态',mapOptions(statuses,t.status),true):'')+percent,{form:'personal',id:t?.id,commit:t?'保存修改':'创建临时任务'});
  const {status,progress}=dialog.querySelector('form').elements;
  const output=dialog.querySelector('output[for="personal-progress"]');
  const display=()=>{
    output.value=`${progress.value}%`;
    progress.setAttribute('aria-valuetext',output.value);
  };
  display();
  progress.addEventListener('input',display);
  if(status){
    let inProgressValue=t.status==='done'?0:initial;
    progress.disabled=status.value==='done';
    status.addEventListener('change',()=>{
      progress.disabled=status.value==='done';
      if(progress.disabled) inProgressValue=progress.value;
      progress.value=progress.disabled?100:inProgressValue;
      display();
    });
  }
}
function bomPage(){
  return `${pageHead('BOM')}<section class="extension">${empty('此模块暂未启用','',btn('返回工作概览','go-overview',{icon:'back'}))}</section>`;
}
function toolboxPage(){
  const links = [];
  for(const [route, tool] of toolboxTools){
    if(tool.allowed && !tool.allowed()) continue;
    links.push(`<a class="toolbox-link" href="#${esc(route)}"><span class="tool-symbol">${icon(tool.icon)}</span><strong>${esc(tool.label)}</strong>${icon('chevron')}</a>`);
  }
  return `${pageHead('工具箱')}<nav class="toolbox-list" aria-label="可用工具">${links.join('')}</nav>`;
}
/* 通用图检索：把共享版页面整页嵌进来。
   那个服务自己带 X-Frame-Options: DENY，直连会被浏览器拒绝，所以走 /tools 的只读转发。 */
function generalPage(){
  const src = `/tools/drawings/${GENERAL_DRAWINGS}/`;
  return `${pageHead('通用图检索','标准图库的共享检索页，按图号、名称、规格查通用图；图纸预览也在这里打开。',
    btn('重新加载','general-reload',{icon:'refresh'}))}
  <section class="panel general-panel" aria-label="通用图检索">
    <iframe id="generalFrame" src="${src}" title="通用图检索" referrerpolicy="no-referrer"></iframe>
  </section>`;
}

/* ================= 协议：选协议 → 填表 → 打印 =================
   15 种协议共用工作簿里的「首页填写」一张录入表，字段定义在 agreement_forms.py。
   这里按定义渲染成表单：固定的填写项 + 明细表（空行留白），面积和合计由 WPS 算。
   数据仍然按项目隔离，一个人只看得见自己参与的项目。 */
const AG_PID_KEY = 'engineering.agreement.pid';
const ag = {pid:null, kind:'', forms:[], data:{}, values:{}, files:[], loading:false,
            saving:false, pending:false, error:'', at:null};
function agDefaultProject(){
  let saved = null;
  try{saved = Number(localStorage.getItem(AG_PID_KEY));}catch{/* 忽略 */}
  return state.projects.find(p => p.id === saved) || state.projects[0] || null;
}

function agProject(){ return state.projects.find(p => p.id === ag.pid) || state.projects[0] || null; }
function agForm(){ return ag.forms.find(f => f.kind === ag.kind) || null; }
function agVal(coord){
  const value = ag.values[coord];
  if (value == null || value === '') return '';
  if (typeof value === 'number') return Number.isInteger(value) ? String(value) : String(Math.round(value * 100) / 100);
  return String(value);
}

async function loadAgreement(pid){
  if (!pid) return;
  ag.loading = true; ag.error = '';
  try {
    const payload = await api(`agreements/${encodeURIComponent(pid)}`);
    ag.pid = pid;
    try{localStorage.setItem(AG_PID_KEY,String(pid));}catch{/* 隐私模式忽略 */}
    ag.forms = payload.forms || [];
    if(!ag.forms.length) ag.error='当前项目没有可用的协议模板。';
    ag.data = payload.data || {};
    // 项目名称是协议抬头的必填项，留空就先用项目名顶上，省一次手打
    const project = state.projects.find(p => p.id === pid);
    if(project && !ag.data.C2) ag.data.C2 = project.name;
    ag.values = payload.values || {};
    ag.files = payload.files || [];
    ag.at = payload.updated_at || null;
    if (!ag.kind || !ag.forms.some(f => f.kind === ag.kind)) ag.kind = (ag.forms[0] || {}).kind || '';
  } catch (error) {
    ag.error = error.message;
  } finally {
    ag.loading = false;
  }
}

/* ---------- 协议首页：挑一个协议 ---------- */
function agreementsHome(){
  if (!state.projects.length) {
    return pageHead('协议', '按项目开协议，只给自己参与的项目填。') +
      `<section class="panel">${empty('还没有可用的项目', '先建一个项目并把自己排进任务，协议会挂在这个项目下。')}</section>`;
  }
  if (!ag.pid) ag.pid = agDefaultProject()?.id;
  if (ag.pid && !state.projects.some(p => p.id === ag.pid)) ag.pid = agDefaultProject()?.id;
  if (!ag.forms.length && !ag.loading && !ag.error) queueMicrotask(() => loadAgreement(ag.pid).then(() => {if(navPage()==='contracts') render();}));
  const project = agProject();
  const options = state.projects.map(p => option(p.id, `${p.code} · ${p.name}`, ag.pid)).join('');
  const cards = ag.forms.map((spec, index) => {
    const filled = agFilled(spec);
    return `<a class="ag-card" href="#contracts/${encodeURIComponent(spec.kind)}">
      <span class="ag-card-index">${String(index + 1).padStart(2, '0')}</span>
      <span class="ag-card-body"><strong>${esc(spec.title)}</strong>
        <small>${esc(spec.note || '按表单填写，填完可以直接打印。')}</small></span>
      <span class="ag-card-state${filled ? ' done' : ''}">${filled ? '已填' : '待填'}</span>
      ${icon('chevron')}
    </a>`;
  }).join('');
  return `${pageHead('协议', `${project ? `${esc(project.code)} · ${esc(project.name)}` : ''}　选一个协议开始填写；填完可以直接打印或导出 PDF。`,
    `<div class="bar-inline"><select class="filter" data-ag-project aria-label="切换项目">${options}</select></div>`)}
  <section class="panel">
    <div class="bar"><div class="bar-left"><label class="search">${icon('search')}<input type="search" id="agQuery" aria-label="搜索协议" placeholder="搜索协议名称"></label></div>
      <span class="bar-end">${ag.loading ? '正在读取…' : ag.at ? `上次保存 ${esc(ag.at)}` : '还没有填写记录'}</span></div>
    <div class="ag-cards" id="agCards">${cards || (ag.error ? empty('协议暂不可用',ag.error,btn('重试','ag-reload',{icon:'refresh'})) : `<div class="loading"><span class="spinner"></span>正在准备协议表单…</div>`)}</div>
  </section>`;
}

function agFilled(spec){
  // 项目名称、WBS 是抬头公用项，不算「这个协议填过了」
  const check = (cell) => !['C2', 'C3'].includes(cell) && ag.data[cell] != null && ag.data[cell] !== '';
  for (const group of spec.groups || []) {
    if ((group.fields || []).some(field => check(field.cell))) return true;
  }
  for (const table of spec.tables || []) {
    for (let row = table.first; row <= table.last; row += 1) {
      if ((table.columns || []).some(column => check(`${column.cell}${row}`))) return true;
    }
  }
  return false;
}

/* ---------- 协议表单页 ---------- */
function agreementsPage(){
  const {rest} = navRoute();
  const kind = rest[0] || '';
  if (!kind) return agreementsHome();
  if (!state.projects.length) return agreementsHome();
  ag.kind = kind;
  if (!ag.pid) ag.pid = agDefaultProject()?.id;
  if (!ag.forms.length && !ag.loading && !ag.error) queueMicrotask(() => loadAgreement(ag.pid).then(() => {if(navPage()==='contracts') render();}));
  const spec = agForm();
  if (!spec) {
    return `${pageHead('协议', '这个协议还没有表单定义。',
      btn('返回协议列表', 'ag-back', {icon: 'back'}))}
      <section class="panel">${ag.error ? empty('协议暂不可用',ag.error,btn('重试','ag-reload',{icon:'refresh'})) : ag.loading || !ag.forms.length ? `<div class="loading"><span class="spinner"></span>正在准备表单…</div>`
        : empty('找不到这个协议', '可能已经改名，回列表重新选一个。')}</section>`;
  }
  const project = agProject();
  const options = state.projects.map(p => option(p.id, `${p.code} · ${p.name}`, ag.pid)).join('');
  const status = ag.error ? `<span class="late">${esc(ag.error)}</span>`
    : ag.saving ? '正在计算并保存…' : ag.at ? `已保存 ${esc(ag.at)}` : '';
  const toolbar = `<div class="bar ag-bar">
      <div class="bar-left">
        <button type="button" class="button compact" data-action="ag-back">${icon('back')}协议列表</button>
        <select class="filter" data-ag-project aria-label="切换项目">${options}</select>
        <span class="ag-kicker">${icon('contract')}${esc(spec.title)}</span>
      </div>
      <div class="bar-left">
        <button type="button" class="button compact" data-action="ag-save">${icon('check')}保存</button>
        <button type="button" class="button compact primary" data-action="ag-print">${icon('contract')}打印</button>
        <button type="button" class="button compact" data-action="ag-pdf">${icon('download')}下载 PDF</button>
      </div>
    </div>`;
  const groups = (spec.groups || []).map(group => `<section class="ag-group">
      <h3>${esc(group.title)}</h3>
      <div class="ag-grid${group.columns === 3 ? ' cols3' : ''}">${(group.fields || []).map(agField).join('')}</div>
    </section>`).join('');
  const tables = (spec.tables || []).map(agTable).join('');
  const files = spec.files ? agFiles() : '';
  return `${pageHead(`协议 · ${spec.title}`, `${project ? `${esc(project.code)} · ${esc(project.name)}` : ''}　${esc(spec.note || '')}`,
    `<span class="bar-end" id="agStatus">${status}</span>`)}
    <section class="panel ag-panel">${toolbar}
      <form class="ag-form" id="agForm" onsubmit="return false">
        ${groups}${tables}${files}
        <div class="ag-actions">
          <button type="button" class="button" data-action="ag-back">返回协议列表</button>
          <button type="button" class="button primary" data-action="ag-print">${icon('contract')}打印这份协议</button>
        </div>
      </form>
    </section>`;
}

function agField(field){
  const value = ag.data[field.cell] != null ? ag.data[field.cell] : (field.default != null ? field.default : '');
  const label = `<span class="ag-label">${esc(field.label)}${field.required ? ' <b class="ag-req" aria-hidden="true">*</b>' : ''}</span>`;
  const span = field.span === 2 ? ' span2' : '';
  if (field.type === 'select') {
    const options = option('', '请选择', value) + (field.options || []).map(item => option(item, item, value)).join('');
    return `<label class="ag-field${span}">${label}<span class="ag-input"><select data-ag-cell="${field.cell}">${options}</select></span></label>`;
  }
  const numeric = field.type === 'number';
  const unit = field.unit ? `<span class="ag-unit">${esc(field.unit)}</span>` : '';
  return `<label class="ag-field${span}">${label}<span class="ag-input"><input data-ag-cell="${field.cell}"
    ${numeric ? 'inputmode="decimal" data-ag-num="1"' : ''} value="${esc(value)}"
    placeholder="${esc(field.placeholder || (field.unit ? '' : '未填写'))}">${unit}</span></label>`;
}

function agTable(table){
  const head = ['#', ...(table.columns || []).map(column => column.label + (column.unit ? `（${column.unit}）` : '')),
    ...(table.computed || []).map(column => `${column.label}${column.unit ? `（${column.unit}）` : ''}`)];
  const widths = [42, ...(table.columns || []).map(column => column.width || 120),
    ...(table.computed || []).map(() => 110)];
  const cols = `<colgroup>${widths.map(width => `<col style="width:${width}px">`).join('')}</colgroup>`;
  const rows = [];
  for (let row = table.first; row <= table.last; row += 1) {
    const inputs = (table.columns || []).map(column => {
      const coord = `${column.cell}${row}`;
      const value = ag.data[coord] != null ? ag.data[coord] : '';
      if (column.type === 'select') {
        return `<td><select data-ag-cell="${coord}">${option('', '—', value)}${(column.options || []).map(item => option(item, item, value)).join('')}</select></td>`;
      }
      return `<td><input data-ag-cell="${coord}"${column.type === 'number' ? ' inputmode="decimal" data-ag-num="1"' : ''} value="${esc(value)}" placeholder="${column.unit ? esc(column.unit) : ''}"></td>`;
    }).join('');
    const computed = (table.computed || []).map(column => `<td class="ag-calc" data-ag-out="${column.cell}${row}">${esc(agVal(`${column.cell}${row}`))}</td>`).join('');
    rows.push(`<tr><td class="rownum">${row - table.first + 1}</td>${inputs}${computed}</tr>`);
  }
  const total = table.total
    ? `<div class="ag-total">${esc(table.total.label)}<strong data-ag-out="${table.total.cell}">${esc(agVal(table.total.cell))}</strong>${table.total.unit ? `<span class="ag-unit">${esc(table.total.unit)}</span>` : ''}</div>` : '';
  return `<section class="ag-group ag-table-group">
      <h3>${esc(table.title)}</h3>
      <div class="ag-table-wrap"><table class="ag-table">
        ${cols}<thead><tr>${head.map((item, index) => `<th${index === 0 ? ' class="rownum"' : ''}>${esc(item)}</th>`).join('')}</tr></thead>
        <tbody>${rows.join('')}</tbody>
      </table></div>${total}
    </section>`;
}

function agFiles(){
  const list = ag.files.map(item => `<li><span class="grow">${esc(item.name)}<small class="subline">${size(item.size)}</small></span>
      <button type="button" class="text-button" data-action="ag-file-del" data-id="${item.id}">移除</button></li>`).join('');
  return `<section class="ag-group">
      <h3>附图</h3>
      <p class="ag-hint">导出或打印时，附图会接在协议正文后面，单独成页；支持 PNG、JPG，单张不超过 8 MB。</p>
      ${list ? `<ul class="ag-files">${list}</ul>` : ''}
      <label class="button compact ag-upload">${icon('upload')}添加附图
        <input type="file" accept="image/png,image/jpeg,image/webp,image/bmp" multiple hidden id="agFileInput">
      </label>
    </section>`;
}

/* ---------- 保存与计算 ---------- */
let agTimer = null;
function scheduleSave(){
  ag.saving = true;
  paintStatus('正在计算并保存…');
  clearTimeout(agTimer);
  agTimer = setTimeout(saveAgreement, 900);
}

async function saveAgreement(){
  if (!ag.pid) return;
  if (ag.saving === 'busy') { ag.pending = true; return; }
  ag.saving = 'busy';
  try {
    const payload = await api(`agreements/${ag.pid}`, {method: 'PATCH', body: {data: ag.data}});
    ag.values = payload.values || ag.values;
    ag.at = payload.updated_at;
    ag.error = '';
    paintAgValues();
    paintStatus(`已保存 ${ag.at}`);
  } catch (error) {
    ag.error = error.message;
    paintStatus('');
  } finally {
    ag.saving = false;
    if (ag.pending) { ag.pending = false; scheduleSave(); }
  }
}

function paintStatus(text){
  const node = document.querySelector('#agStatus');
  if (!node) return;
  node.innerHTML = ag.error ? `<span class="late">${esc(ag.error)}</span>` : esc(text);
}

function paintAgValues(){
  document.querySelectorAll('[data-ag-out]').forEach(node => {
    node.textContent = agVal(node.dataset.agOut);
  });
}

async function openAgreementPdf(download){
  if (!ag.pid || !ag.kind) return;
  if (ag.saving === 'busy' || ag.saving === true) await saveAgreement();
  const url = `/api/agreements/${ag.pid}/pdf?kind=${encodeURIComponent(ag.kind)}${download ? '&download=1' : ''}`;
  if (download) {
    const link = document.createElement('a');
    link.href = url;
    link.download = '';
    document.body.appendChild(link);
    link.click();
    link.remove();
    showToast('正在生成 PDF，稍等几秒就会下载。');
    return;
  }
  // 打印走内嵌预览：PDF 阅读器自带打印按钮，桌面外壳里也不会被弹窗拦截
  openDialog('打印预览', `<p class="ag-hint">下面是这份协议的正式版式。点 PDF 右上角的打印机图标，或按 Ctrl+P 打印；也可以在「新窗口打开」里另存。</p>
    <iframe class="pdf-frame" src="${url}" title="协议打印预览"></iframe>`,
    {wide:true, footer:`<a class="button" href="${url}" target="_blank" rel="noopener">新窗口打开</a>${btn('关闭','close')}`});
}

async function uploadAgreementFile(file){
  if (!ag.pid || !file) return;
  if (!/\.(png|jpe?g|webp|bmp)$/i.test(file.name)) { showToast('附图只支持 PNG、JPG、WEBP、BMP。', true); return; }
  if (file.size > 8 * 1048576) { showToast('单张附图不能超过 8 MB。', true); return; }
  try {
    const payload = await uploadRaw(`agreements/${ag.pid}/files`, file, {query: `kind=${encodeURIComponent(ag.kind)}`});
    ag.files = payload.files || ag.files;
    render();
  } catch (error) { showToast(error.message, true); }
}

async function deleteAgreementFile(fileId){
  try {
    const payload = await api(`agreements/${ag.pid}/files/${fileId}`, {method: 'DELETE', body: {}});
    ag.files = payload.files || [];
    render();
  } catch (error) { showToast(error.message, true); }
}

function progressBar(p,label=p.progress_basis==='team'?'团队平均进度':'设计进度'){
  const value = Math.max(0,Math.min(100,Number(p.progress) || 0));
  return `<div class="progress" title="${label} ${value}%" aria-label="${label} ${value}%"><span class="progress-track"><span class="progress-fill${value >= 100 ? ' full' : ''}" style="width:${value}%"></span></span><span class="progress-value">${value}%</span></div>`;
}
function projectDesignTeams(){
  const teams = new Map();
  function team(id){
    if(!teams.has(id)) teams.set(id,{leads:new Set(),authors:new Set(),finished:new Map()});
    return teams.get(id);
  }
  for(const task of state.tasks){
    const group = team(task.project_id);
    if(task.parent_id == null) group.leads.add(task.assignee_id);
    group.finished.set(task.assignee_id, group.finished.get(task.assignee_id) !== false && task.status === 'done');
  }
  for(const drawing of state.drawings) team(drawing.project_id).authors.add(drawing.author_id);
  return teams;
}
function designTeamCells(group){
  const ids = group?.leads.size ? group.leads : group?.authors;
  const names = [...(ids || [])].map(memberName).sort((a,b)=>a.localeCompare(b,'zh-CN'));
  const total = group?.finished.size || 0;
  const done = group ? [...group.finished.values()].filter(Boolean).length : 0;
  const bar = total ? `<div class="people-progress" title="已完成全部任务的人数 / 已派工人数"><span>${done} / ${total} 人完成</span><progress value="${done}" max="${total}" aria-label="${total} 位设计人中 ${done} 位已完成全部任务"></progress></div>` : '<span class="muted">尚未派工</span>';
  return `<td class="design-names">${names.length ? esc(names.join('、')) : '<span class="muted">待分配</span>'}</td><td>${bar}</td>`;
}
function projectPersonProgress(p,id,fallback=0){
  const value=p.assignee_progress?.[id] ?? fallback;
  return Math.max(0,Math.min(100,Number(value)||0));
}
const assignmentProgressCategories=[
  ['brief','方案交底',6],['dfmea','DFMEA',6],['cost','项目成本分析',6],['longlead','长周期请购',6],['interface','提资图纸',16],
  ['purchase','预请购',9],['drawings','项目图纸',36],['bom','BOM',9],['output','项目输出',6]
];
const roundedWorkRing='M78 6 H119 A31 31 0 0 1 150 37 V63 A31 31 0 0 1 119 94 H37 A31 31 0 0 1 6 63 V37 A31 31 0 0 1 37 6 Z';
const assignmentRingColors={
  brief:['#9adfd4','#258878'],dfmea:['#a9caff','#597ad4'],cost:['#f5cd88','#b27c22'],
  longlead:['#fcabb5','#ce546a'],interface:['#85d9ed','#187ea5'],
  purchase:['#ffc45b','#e8871e'],
  drawings:['#7db7ff','#3566e8'],
  bom:['#68e0b1','#159b78'],
  output:['#e6a2ff','#9a55d4']
};
function assignmentModuleList(p){
  const groups=new Map();
  for(const task of (p.assignment_flow?.length?p.assignment_flow:state.tasks.filter(t=>t.project_id===p.id))){
    if(!groups.has(task.title))groups.set(task.title,new Map());
    const people=groups.get(task.title);if(!people.has(task.assignee_id))people.set(task.assignee_id,task);
  }
  if(!groups.size) for(const item of p.assignments||[]){if(!groups.has(item.title))groups.set(item.title,new Map());groups.get(item.title).set(item.assignee_id,null);}
  return [...groups].map(([title,people])=>`<div class="module-progress"><dt>${esc(title)}</dt><dd>${[...people].map(([id,task])=>{
    const m=member(id),percent=projectPersonProgress(p,id,task?.progress),name=m?.name||memberName(id);
    return `<span class="module-owner"><span>${esc(name)}${m?.team?`（${esc(m.team)}）`:''}</span><span class="module-meter"><progress max="100" value="${percent}" aria-label="${esc(name)} 项目进度 ${percent}%"></progress><b>${percent}%</b></span></span>`;
  }).join('')}</dd></div>`).join('');
}
function assignmentGroups(p){
  const groups=new Map();
  for(const t of p.assignments || state.tasks.filter(t=>t.project_id===p.id)){
    if(!groups.has(t.title)) groups.set(t.title,new Set());
    const person=member(t.assignee_id);
    groups.get(t.title).add(person?.team ? `${person.name}（${person.team}）` : memberName(t.assignee_id));
  }
  return [...groups].map(([title,people])=>[title,[...people].join('、')]);
}
function assignmentSummary(p){
  const groups=assignmentGroups(p);
  return groups.length ? `<dl class="assignment-list">${groups.map(([title,people])=>`<div><dt>${esc(title)}</dt><dd>${esc(people)}</dd></div>`).join('')}</dl>` : '<span class="muted">尚未派工</span>';
}
function projectTable(items,overviewPage=false){
  if(overviewPage)return table(['项目 / 编号','进度','状态','项目截止日期',['操作','action-col']],items.map(p=>`<tr><td class="wrap">${actionText(p.name,'project',p.id)}<span class="subline mono">${esc(p.code)}</span></td><td>${progressBar(p)}</td><td>${tag(projectStatus,p.status)}</td><td>${p.due_at?time(p.due_at):'未设置'}</td><td class="action-col">${actionText('详情','project',p.id)}</td></tr>`),'项目列表');
  return items.map(p=>{
    return `<section class="dispatch-project" data-board-project="${p.id}" aria-label="${esc(p.name)}">
      <header class="dispatch-project-head"><span class="desk-project-art ${deskCover(p)}" aria-hidden="true"></span><div><p class="mono">${esc(p.code)}</p><h3>${actionText(p.name,'project',p.id)}</h3></div>
      <div class="dispatch-project-facts">${tag(projectStatus,p.status)}<span>截止 <b>${p.due_at?time(p.due_at):'未设置'}</b></span>${progressBar(p)}</div>
      <div class="dispatch-project-actions">${actionText('详情','project',p.id)}${actionText('分配流程','local-flow',p.id)}</div></header>
      <project-stage-progress data-project="${p.id}"></project-stage-progress></section>`;
  }).join('');
}
function taskTable(items,compact=false){
  const hdr = compact ? ['任务','负责人','截止日期','状态',['操作','action-col']] : ['任务 / 项目','负责人','派发人','截止日期','状态',['操作','action-col']];
  return table(hdr,items.map(t => `<tr><td>${actionText(t.title,'task',t.id)}${!compact ? `<span class="subline">${esc(projectName(t.project_id))}${t.parent_id != null ? ' · 子任务' : ''}</span>` : ''}</td><td class="wrap">${esc(memberName(t.assignee_id))}</td>${compact ? '' : `<td class="wrap">${esc(memberName(t.created_by))}</td>`}<td class="${isLate(t) ? 'late' : ''}">${time(t.due_at)}${isLate(t) ? '<span class="subline late">已逾期</span>' : ''}</td><td>${tag(taskStatus,t.status)}</td><td class="action-col">${actionText('详情','task',t.id)}</td></tr>`),'任务列表');
}
function editionName(d){
  return d.edition||(d.status==='stamped'&&d.has_stamped_pdf?'V1.0':`V0.${String(d.version).padStart(2,'0')}`);
}
function versionCell(d){
  const bits = [];
  if(d.version) bits.push(`<span class="mono">${esc(editionName(d))}</span>`);
  if(d.file_size) bits.push(`<span class="subline">${size(d.file_size)}</span>`);
  if(d.pdf_state === 'pending' || d.pdf_state === 'running') bits.push('<span class="subline pending">转换中…</span>');
  if(d.pdf_state === 'failed') bits.push('<span class="subline late">预览失败</span>');
  return bits.join('') || '—';
}
function packageTable(items){
  return table(['图纸包 / 项目','图纸数','当前处理人','状态','更新时间',['操作','action-col']],
    items.map(s => `<tr class="package-row"><td><div class="row"><span class="package-mark" aria-hidden="true">${icon('folder')}</span><div>${actionText(s.name,'package',s.id)}<span class="subline">${esc(projectName(s.project_id))} · ${s.count} 张图纸${s.stamped_count ? ` · 已盖 ${s.stamped_count}` : ''}</span></div></div></td><td>${s.count} 张</td><td class="wrap">${s.current_assignee_id == null ? '—' : esc(memberName(s.current_assignee_id))}</td><td>${tag(drawingStatus,s.status)}</td><td>${time(s.updated_at)}</td><td class="action-col">${actionText('详情','package',s.id)}</td></tr>`),'图纸包列表');
}
function drawingTable(items,compact=false){
  const hdr = compact ? ['编号 / 图纸','版本','状态',['操作','action-col']] : ['编号 / 图纸','项目','版本','当前处理人','状态','更新时间',['操作','action-col']];
  return table(hdr,items.map(d => `<tr><td><span class="mono secondary">${esc(d.code)}</span><br>${actionText(d.title,'drawing',d.id)}</td>${compact ? '' : `<td class="wrap">${esc(projectName(d.project_id))}</td>`}<td>${versionCell(d)}</td>${compact ? '' : `<td class="wrap">${d.current_assignee_id == null ? '—' : esc(memberName(d.current_assignee_id))}</td>`}<td>${tag(drawingStatus,d.status)}</td>${compact ? '' : `<td>${time(d.updated_at)}</td>`}<td class="action-col">${actionText('详情','drawing',d.id)}</td></tr>`),'图纸列表');
}
function memberTable(items){
  return table(['姓名 / 账号','角色','分组','直属上级',...(isAdmin() ? [['操作','action-col']] : [])],items.map(m => { const editable = canEditMember(m); return `<tr><td><div class="row">${avatar(m)}<div>${isAdmin() ? actionText(m.name,'member',m.id) : `<strong class="wrap">${esc(m.name)}</strong>`}<span class="subline">${m.pending ? '账号待开通' : esc(m.username)}</span></div></div></td><td>${tag(roles,m.role)}</td><td class="wrap">${esc(m.team || '—')}</td><td class="wrap">${m.manager_id == null ? '—' : esc(memberName(m.manager_id))}</td>${isAdmin() ? `<td class="action-col">${editable ? actionText('编辑','edit-member',m.id) : '<span class="secondary">—</span>'}</td>` : ''}</tr>`; }),'成员列表');
}
function results(page, includeHtml=true){
  const f = filters[page];
  if(page==='tasks' && f.scope==='dispatch'){
    const items=(state.dispatch_requests || []).filter(r=>(!f.status || r.status===f.status) && (!f.project || String(r.project_id)===f.project) && matches(f.q,r.title,r.project_name,memberName(r.assignee_id),memberName(r.requester_id)));
    return {count:`共 ${items.length} 条申请`, html: includeHtml ? dispatchTable(items) : ''};
  }
  if(page==='tasks')return deskTaskResults(includeHtml);
  if(page === 'members'){
    const nodes = state.org?.nodes || [];
    const hits = nodes.filter(n=>(!f.status || n.role===f.status) && matches(f.q,n.name,n.team,memberCategory(n),n.discipline,roles[n.role][0]));
    return {count:`共 ${hits.length} 人`, html:includeHtml ? orgTreeView(nodes,hits) : ''};
  }
  let items, renderTable, none, extra = '', total = 0;
  if(page === 'projects' || page === 'overview'){
    items = state.projects.filter(p => (!f.status || p.status === f.status) && matches(f.q,p.code,p.name,p.description)).sort(byRecent);
    renderTable = rows => projectTable(page === 'overview' ? rows.slice(0,8) : rows,page === 'overview');
    none = '暂无项目';
  }else if(page === 'drawings'){
    // 图纸包先列出来：一个包＝一次审核，打开详情即可整包审签、整包盖章。
    const packs = packages().filter(s => (!f.status || s.status === f.status) && (!f.project || String(s.project_id) === f.project) && (f.scope === 'all' || packageMine(s)) && matches(f.q,s.name,projectName(s.project_id))).sort(byRecent);
    items = state.drawings.filter(d => !d.set_id && (!f.status || d.status === f.status) && (!f.project || String(d.project_id) === f.project) && (f.scope === 'all' || drawingMine(d)) && matches(f.q,d.code,d.title,projectName(d.project_id),d.description)).sort(byRecent);
    renderTable = drawingTable;
    none = '暂无图纸';
    total = packs.length + items.length;
    const both = packs.length > 0 && items.length > 0;
    extra = packs.length ? `${both ? `<p class="list-caption">图纸包 · ${packs.length}</p>` : ''}${packageTable(packs)}${items.length ? '<p class="list-caption">单张图纸 · ' + items.length + '</p>' : ''}` : '';
  }else{
    items = state.members.filter(m => (!f.status || m.role === f.status) && matches(f.q,m.name,m.username,m.team,roles[m.role][0]));
    renderTable = memberTable;
    none = '暂无成员';
  }
  if(!total) total = items.length;
  const filtered = f.q.trim() || f.status || f.project;
  return {count:page === 'overview' && total > 8 ? `显示前 8 条 · 共 ${total} 条` : `共 ${total} 条`,
          html:includeHtml ? (total ? extra + (items.length ? renderTable(page === 'overview' ? items.slice(0,8) : items) : '') : empty(filtered ? '没有匹配的结果' : none,filtered ? '' : '')) : ''};
}
function updateResults(page=navPage()){
  if(page==='members')hideMemberPreview();
  const result = results(page);
  const target = document.querySelector(`#results-${page}`);
  const count = document.querySelector(`#${page}-result-count`);
  if(target) target.innerHTML = result.html;
  if(count) count.textContent = result.count;
  if(page==='tasks'){
    const badge=root.querySelector('[data-task-filter-count]');
    if(badge)badge.textContent=deskTaskFilterCount();
  }
}

function field(name,label,value='',{type='text',required=false,attrs='',hint=''}={}){
  const id = `field-${name}`;
  return `<div class="field"><label for="${id}">${esc(label)}${required ? ' <span class="muted" aria-hidden="true">*</span>' : ''}</label><input id="${id}" name="${name}" type="${type}" value="${esc(value)}"${required ? ' required' : ''}${hint ? ` aria-describedby="${id}-hint"` : ''} ${attrs}>${hint ? `<small id="${id}-hint">${esc(hint)}</small>` : ''}</div>`;
}
function selectField(name,label,options,required=false){
  return `<div class="field"><label for="field-${name}">${esc(label)}${required ? ' <span class="muted" aria-hidden="true">*</span>' : ''}</label><select id="field-${name}" name="${name}"${required ? ' required' : ''}>${options}</select></div>`;
}
function area(name,label,value='',{required=false,max=4000}={}){
  return `<div class="field"><label for="field-${name}">${esc(label)}${required ? ' <span class="muted" aria-hidden="true">*</span>' : ''}</label><textarea id="field-${name}" name="${name}" maxlength="${max}"${required ? ' required' : ''}>${esc(value)}</textarea></div>`;
}
function kv(rows){return `<dl class="kv">${rows.map(([key,value]) => `<div><dt>${esc(key)}</dt><dd>${value}</dd></div>`).join('')}</dl>`;}
function detail(title,content){return `<section class="detail-section"><h3>${esc(title)}</h3>${content}</section>`;}
function description(text){return text ? `<p class="description">${esc(text)}</p>` : '';}
function recordLink(kind,id){
  if(kind === 'project' && project(id)) return actionText(projectName(id),kind,id);
  if(kind === 'member' && canViewDirectory() && state.org?.nodes.some(n => n.id === id)) return actionText(memberName(id),kind,id);
  return esc(kind === 'project' ? projectName(id) : memberName(id));
}
function openDialog(title, content, {wide=false, footer='', form='', id=null, projectId=null, version=null, stage=null, back=false}={}){
  hideMemberPreview();
  const backButton = back ? `<button type="button" class="button icon dialog-back" data-action="dialog-back" aria-label="返回上一级" title="返回上一级">${icon('back')}</button>` : '';
  const heading = `<header class="dialog-head">${backButton}<h2 id="dialog-title" tabindex="-1">${esc(title)}</h2><button type="button" class="button icon" data-action="close" aria-label="关闭" title="关闭"${form ? ' formnovalidate' : ''}>${icon('close')}</button></header>`;
  const body = `<div class="dialog-body">${form ? '<p class="form-error" role="alert" hidden></p>' : ''}${content}</div>`;
  const actions = footer ? `<footer class="dialog-actions">${footer}</footer>` : '';
  dialog.classList.toggle('wide',wide);
  dialog.classList.remove('viewer-dialog','review-dialog','review-expanded');
  dialog.innerHTML = form ? `<form data-form="${form}" data-id="${esc(id)}" data-project="${esc(projectId)}" data-version="${esc(version)}" data-stage="${esc(stage)}">${heading}${body}${actions}</form>` : heading+body+actions;
  const route=dialog.querySelector('[data-review-route]');
  if(route)updateReviewRoute(route);
  if(!dialog.open) dialog.showModal();
  document.body.classList.add('modal-open');
  dialog.scrollTop = 0;
  dialog.querySelector('#dialog-title').focus({preventScroll:true});
}
function dialogForm(title,content,opts){
  if(opts.form==='project'){
    const p=project(opts.id) || {};
    const people=state.members.filter(m=>m.active!==0);
    content+=`<div class="form-grid">${[['reviewer_id','项目总负责人'],['approver_id','总管理员批准'],['stamper_id','内勤盖章人']].map(([key,label])=>selectField(key,label,option('','待设置')+peopleOptions(key==='approver_id'?people.filter(m=>m.role==='owner'):people,p[key]))).join('')}</div>`;
  }
  const footer = `${btn('取消',opts.returnTo || 'close',{id:opts.id})}<button type="submit" class="button primary">${esc(opts.commit || '保存')}</button>`;
  openDialog(title,content,{...opts,footer});
}
/* ---------- 操作结果弹窗 ---------- */
function resultDialog({tone='success',title,message='',rows=[],primary={label:'知道了',action:'close'},secondary=null}){
  const symbol = tone === 'warn' ? 'alert' : tone === 'success' ? 'check' : 'inbox';
  const actionButton = (item,primaryStyle) => `<button type="button" class="button ${primaryStyle ? 'primary' : ''}" data-action="${esc(item.action || 'close')}"${item.id == null ? '' : ` data-id="${esc(item.id)}"`}>${esc(item.label)}</button>`;
  const visible = rows.filter(row => row[1] != null && row[1] !== '');
  dialog.classList.remove('wide');
  dialog.innerHTML = `<div class="result-card" role="alertdialog" aria-labelledby="dialog-title"><button type="button" class="button icon result-close" data-action="close" aria-label="关闭" title="关闭">${icon('close')}</button><span class="result-icon ${tone}" aria-hidden="true">${icon(symbol)}</span><h2 id="dialog-title" tabindex="-1">${esc(title)}</h2>${message ? `<p class="result-text">${message}</p>` : ''}${visible.length ? `<dl class="result-list">${visible.map(([key,value]) => `<div><dt>${esc(key)}</dt><dd>${value}</dd></div>`).join('')}</dl>` : ''}<div class="result-actions">${secondary ? actionButton(secondary,false) : ''}${actionButton(primary,true)}</div></div>`;
  if(!dialog.open) dialog.showModal();
  document.body.classList.add('modal-open');
  dialog.scrollTop = 0;
  dialog.querySelector('#dialog-title')?.focus({preventScroll:true});
}
function drawingLabel(d){return d ? `${esc(d.code)} · ${esc(d.title)}` : '';}
function drawingDecisionResult(id,decision,stage){
  const d = fromId(state.drawings,String(id));
  const stageName = {checking:'标准化',reviewing:'审核',approving:'批准'}[stage] || '审签';
  const passed = decision === 'approve';
  const next = d?.current_assignee_id == null ? null : memberName(d.current_assignee_id);
  const nextStage = d ? (drawingStatus[d.status]?.[0] || '') : '';
  resultDialog({
    tone: passed ? 'success' : 'warn',
    title: passed ? `${stageName}通过` : '已退回修改',
    message: passed
      ? (next ? `已流转至 <b>${esc(next)}</b>${nextStage ? `（${esc(nextStage)}）` : ''}。` : '本环节已完成。')
      : `已退回 <b>${esc(next || '设计人')}</b>，修改后需重新上传。`,
    rows:[['图纸',drawingLabel(d)],['版本',d ? editionName(d) : '']],
    primary:{label:'查看图纸',action:'open-drawing',id:String(id)},
    secondary:{label:'关闭',action:'close'}
  });
}
function drawingStampResult(id,reference){
  const d = fromId(state.drawings,String(id));
  resultDialog({
    tone:'success',
    title:'受控盖章完成',
    message:`本文件${d?.pdf_pages ? `共 ${Number(d.pdf_pages)} 页，` : '的'}每页均已核验日期章和受控章。可在图纸详情下载带章 PDF。`,
    rows:[['图纸',drawingLabel(d)],['用章流水号',esc(reference)]],
    primary:{label:'查看图纸',action:'open-drawing',id:String(id)},
    secondary:{label:'关闭',action:'close'}
  });
}
function taskDispatchResult(ids, requestIds=[]){
  const tasks = ids.map(item => fromId(state.tasks,String(item))).filter(Boolean);
  const requests=requestIds.map(id=>fromId(state.dispatch_requests,String(id))).filter(Boolean);
  if(!tasks.length && !requests.length) return closeDialog();
  const issued=tasks.map(t=>[`${memberName(t.assignee_id)} · 已派发`,esc(t.title)]);
  const pending=requests.map(r=>[`${memberName(r.assignee_id)} · 待审批`,`${esc(r.title)}<small class="subline">审批 ${esc(memberName(r.approver_id))} · 抄送 ${esc(memberName(r.cc_id))}</small>`]);
  resultDialog({
    tone:'success',
    title:'派工结果',
    message:`已派发 ${tasks.length} 项，待跨组审批 ${requests.length} 项。`,
    rows:[...issued,...pending],
    primary:tasks.length ? {label:'查看任务',action:'open-task',id:String(tasks[0].id)} : {label:'查看申请',action:'dispatch',id:String(requests[0].id)},
    secondary:{label:'关闭',action:'close'}
  });
}
function projectSavedResult(id,created){
  const p = fromId(state.projects,String(id));
  resultDialog({
    tone:'success',
    title: created ? '项目已创建' : '项目已保存',
    message: p ? `<b>${esc(p.code)} · ${esc(p.name)}</b> ${created ? '已建立' : '已更新'}。` : '',
    rows:p ? [['进度',`${Number(p.progress) || 0}%`],['状态',tag(projectStatus,p.status)]] : [],
    primary:{label:'查看项目',action:'open-project',id:String(id)},
    secondary:{label:'关闭',action:'close'}
  });
}
function drawingCreatedResult(id){
  const d = fromId(state.drawings,String(id));
  resultDialog({
    tone:'success',
    title:'图纸已创建',
    message:'档案已建立，下一步上传图纸文件并提交审签。',
    rows:[['图纸',drawingLabel(d)],['审签流程',d ? esc(d.approver_id == null ? '三级审签' : '四级审签') : '']],
    primary:{label:'去上传图纸',action:'drawing-submit',id:String(id)},
    secondary:{label:'稍后再说',action:'close'}
  });
}
function memberCreatedResult(id){
  const m = fromId(state.members,String(id));
  resultDialog({
    tone:'success',
    title:'成员已添加',
    message:m ? `<b>${esc(m.name)}</b> 已加入 ${esc(m.team || '')}，账号 <span class="mono">${esc(m.username)}</span>。` : '',
    rows:m ? [['角色',esc(roles[m.role]?.[0] || '')]] : [],
    primary:{label:'查看成员',action:'member',id:String(id)},
    secondary:{label:'关闭',action:'close'}
  });
}
function packageSubmitResult(id,count){
  const s = packageOf(id);
  resultDialog({
    tone:'success',
    title:'整包已提交审校',
    message:`${count} 张图纸已送交 <b>${esc(memberName(s?.checker_id || s?.reviewer_id))}</b> ${s?.checker_id?'标准化':'审核'}。`,
    rows:[['图纸包',esc(s?.name || '')],['图纸数',`${count} 张`]],
    primary:{label:'查看图纸包',action:'package',id:String(id)},
    secondary:{label:'关闭',action:'close'}
  });
}
function packageDecisionResult(id,decision,stage){
  const s = packageOf(id);
  const stageName = {checking:'标准化',reviewing:'审核',approving:'批准'}[stage] || '审签';
  const passed = decision === 'approve';
  const next = s?.current_assignee_id == null ? null : memberName(s.current_assignee_id);
  resultDialog({
    tone: passed ? 'success' : 'warn',
    title: passed ? `整包${stageName}通过` : '整包已退回',
    message: passed
      ? (next ? `包内 ${s?.count || 0} 张已流转至 <b>${esc(next)}</b>。` : '本环节已完成。')
      : `包内 ${s?.count || 0} 张已退回 <b>${esc(next || '设计人')}</b>，核对修订文件后可重新提交整包。`,
    rows:[['图纸包',esc(s?.name || '')],['图纸数',`${s?.count || 0} 张`]],
    primary:{label:'查看图纸包',action:'package',id:String(id)},
    secondary:{label:'关闭',action:'close'}
  });
}
function showOutcome(kind,info){
  const {focusId,result,stage,created} = info;
  switch(kind){
    case 'drawing-submit': case 'drawing-revise':
      showToast(`${editionName(result)} 已保存，可预览后提交输出文件`);
      return showDrawing(existing(state.drawings,focusId));
    case 'drawing-output':
      showToast('输出文件已送审');return showDrawing(existing(state.drawings,focusId));
    case 'drawing-signature-position': showToast('设计签名位置已补充');return showDrawing(existing(state.drawings,focusId));
    case 'drawing-approve': return drawingDecisionResult(focusId,'approve',stage);
    case 'drawing-return': return drawingDecisionResult(focusId,'return',stage);
    case 'drawing-stamp': return drawingStampResult(focusId,result.reference);
    case 'package-submit': return packageSubmitResult(focusId,Number(result.count) || 0);
    case 'package-approve': return packageDecisionResult(focusId,'approve',stage);
    case 'package-return': return packageDecisionResult(focusId,'return',stage);
    case 'task': return taskDispatchResult(result.ids || [],result.request_ids || []);
    case 'personal': closeDialog();return showToast(created?'临时任务已创建':'临时任务已更新');
    case 'dispatch-decision': return showDispatch(focusId);
    case 'dispatch-ack':
      document.querySelector(`#notices [data-kind="dispatch"][data-id="${focusId}"]`)?.closest('.notice-card')?.remove();
      closeDialog();
      return showToast('已知晓，本条退回已从我的待办移除');
    case 'project': return projectSavedResult(focusId,Boolean(created));
    case 'drawing': return drawingCreatedResult(focusId);
    case 'drawing-info': {
      const d = fromId(state.drawings,focusId);
      return d ? showDrawing(d) : closeDialog();
    }
    case 'member': return memberCreatedResult(focusId);
    default: return closeDialog();
  }
}
function showProject(p,fileOwner=null,initialSection,planOwner=null){
  const wasFiles=dialog.open && dialog.querySelector(`[data-desk-project="${p.id}"] [data-section="files"][aria-pressed="true"]`);
  renderProjectDetail(p,{section:fileOwner!=null||wasFiles?'files':initialSection,fileOwner,planOwner});
}
function renderProjectDetail(p,{section,fileOwner=null,planOwner=null,workspace=null}){
  const ownDesign=state.user.role==='member' && !p.review_only && Object.hasOwn(p.assignee_progress_parts||{},state.user.id);
  if(!['overview','plan','files'].includes(section))section=ownDesign?'plan':'overview';
  const ready = projectStampTargets(p.id);
  const converting = ready.filter(d => d.pdf_state === 'pending' || d.pdf_state === 'running').length;
  const all = state.drawings.filter(d => d.project_id === p.id && d.version > 0);
  const canProduce=p.status!=='closed'&&canDraw()&&p.production_ready?.[state.user.id];
  const actions=p.review_only?'':`${canAssignWbs(p)?btn('派发任务','wbs-dispatch',{icon:'plus',project:p.id,primary:true}):''}${canProduce?btn('文件夹上传','drawing-batch',{icon:'folder',project:p.id}):''}`;
  const more=p.review_only?'':`${canProduce?btn('新建图纸','new-drawing',{icon:'plus',project:p.id}):''}${all.length?btn(`连续翻图（${all.length} 张）`,'viewer-project',{id:p.id,icon:'layers'}):''}${ready.length?btn(`项目批量盖章（${ready.length} 份）${converting?' · 转换中':''}`,'project-stamp',{id:p.id,icon:'stamp',disabled:!!converting}):''}${canProject()?btn('编辑项目','edit-project',{icon:'edit',id:p.id})+btn('删除项目','delete-project',{icon:'close',id:p.id}):''}`;
  const people=designerRows(p), design=deskDesignProgress(p);
  const teamMembers=[...new Set((p.assignments||[]).map(a=>a.assignee_id))].map(member).filter(Boolean);
  const teams=[...new Set(teamMembers.map(m=>m.team).filter(Boolean))];
  const reviewers=[['审核',p.reviewer_id],['批准',p.approver_id],['盖章',p.stamper_id]].filter(([,id])=>id!=null);
  const facts=[['截止日期',p.due_at?time(p.due_at):'未设截止']];
  if(!p.review_only){
    if(teams.length)facts.push(['参与小组',esc(teams.join('、'))]);
    if(teamMembers.length)facts.push(['项目成员',teamMembers.map(m=>`<span class="flow-face" title="${esc(m.name)}">${avatar(m)}${esc(m.name)}</span>`).join('')]);
    if(reviewers.length)facts.push(['审签人',reviewers.map(([label,id])=>`<span class="flow-reviewer">${label} ${esc(memberName(id))}</span>`).join('')]);
  }
  const meta=`<dl class="flow-facts">${facts.map(([key,val])=>`<div><dt>${key}</dt><dd>${val}</dd></div>`).join('')}</dl>`;
  const info=`<details class="flow-project-meta"><summary>项目记录</summary>${kv([['创建人',recordLink('member',p.created_by)],['创建时间',time(p.created_at,true)],['更新时间',time(p.updated_at,true)]])}</details>`;
  const title=workspace?`<h1>${esc(p.name)}</h1>`:`<h3>${esc(p.name)}</h3>`;
  const header=`<div class="desk-project-cover ${deskCover(p)}" aria-hidden="true"></div><div class="flow-project-title">${title}${tag(projectStatus,p.status)}<div class="flow-actions">${actions}${more?`<details><summary class="button compact" aria-label="更多项目操作" title="更多项目操作">•••</summary><div>${more}</div></details>`:''}</div></div>${description(p.description)}${meta}<div class="flow-progress" aria-label="项目进度">${deskProgressRows(design)}<span class="design-phase-label">${design.phase}</span></div>`;
  const sharedBriefUpload=p.phase_manager && p.can_share_brief && !fileFrames(p.id).some(area=>area.editable && (fileOwner==null||area.owner===fileOwner))
    ?`<div class="dispatch-file-area flow-shared-brief" ${fileLocation(p.id,state.user.id,'brief',null)}><strong>共享方案交底</strong>${filePicker('添加方案交底')}</div>`:'';
  const fileBoard=sharedBriefUpload+projectFileBoard(p,fileOwner,workspace?'workspace':'detail');
  const prefix=workspace?'workspace':'desk';
  const tracks=p.wbs?wbsDesignerTracks(p):null;
  const wbsFlow=tracks?wbsProjectFlows(p,tracks):'';
  const projectFlow=deskProjectOverview(p,people,workspace?'workspace-flow':'flow',tracks),projectPlan=deskDesignPlan(p,people,tracks);
  const sections=[['overview','概览',projectFlow+info],['plan','计划',wbsFlow+projectPlan],['files','项目文件',fileBoard||empty('暂无可见的项目文件')]];
  const buttons=sections.map(([key,label])=>`<button type="button" data-section="${key}" aria-controls="${prefix}-section-${key}" aria-pressed="${key===section}">${label}</button>`).join('');
  const content=`<div class="desk-project-view" data-desk-project="${p.id}">${header}<div class="desk-tabs" role="group" aria-label="项目内容">${buttons}</div>${sections.map(([key,,body])=>`<section class="desk-section" id="${prefix}-section-${key}"${key===section?'':' hidden'}>${body}</section>`).join('')}</div>`;
  if(workspace)workspace.innerHTML=content;
  else openDialog(`项目 / ${p.code}`,content,{wide:true});
  const view=(workspace||dialog).querySelector('.desk-project-view');
  const saved=workspace?history.state?.projectPlan:null;
  const previous=saved?.project===p.id && saved?.user===state.user.id?saved:null;
  deskBindProject(view,people,{tracks,owner:previous?.owner??planOwner,flowId:previous?.flowId,initialView:previous?.view??(ownDesign?'flow':'sheet'),onPlanChange:workspace?(owner,view,flowId)=>{
    const current=history.state?.projectPlan;
    if(current?.project===p.id && current.user===state.user.id && current.owner===owner && current.view===view && current.flowId===flowId)return;
    history.replaceState({...history.state,projectPlan:{project:p.id,user:state.user.id,owner,view,flowId}},'');
  }:null});
  view.querySelector('.desk-tabs').onclick=e=>{
    const tab=e.target.closest('button[data-section]');if(!tab)return;
    for(const button of tab.parentElement.querySelectorAll('button')){
      const active=button===tab;
      button.setAttribute('aria-pressed',String(active));
      document.getElementById(button.getAttribute('aria-controls')).hidden=!active;
    }
    if(workspace){
      const hash=boardLink('detail',p.id)+`/${tab.dataset.section}`;
      if(location.hash!==hash)history.replaceState(history.state,'',hash);
    }
  };
}
function projectForm(p){
  dialogForm(p ? '编辑项目' : '新建项目',`<div class="form-grid">${field('code','项目编号',p?.code,{required:true,attrs:'maxlength="40"'})}${field('name','项目名称',p?.name,{required:true,attrs:'maxlength="120"'})}${selectField('status','状态',mapOptions(projectStatus,p?.status || 'active'),true)}${field('due_at','项目截止日期',p?.due_at,{type:'date'})}</div>${area('description','项目说明',p?.description)}`,{form:'project',id:p?.id,returnTo:p ? 'project' : '',commit:p ? '保存修改' : '创建项目'});
}
function projectDeleteForm(p){
  dialogForm('删除项目',`<p class="notice">删除后，这个项目的待办任务、图纸、图纸包和协议数据都会一起清掉，无法恢复。<br>只是收尾的项目，用「编辑项目 → 状态改成已关闭」更稳妥。</p>
    <p class="description">确认无误请输入项目编号 <strong class="mono">${esc(p.code)}</strong>：</p>
    ${field('confirm','项目编号','',{required:true,attrs:'autocomplete="off" maxlength="40"',hint:'必须与上面的编号完全一致。'})}`,
    {form:'project-delete',id:p.id,returnTo:'project',commit:'确认删除'});
}
function taskChain(t){
  const chain = [t];
  const visited = new Set([t.id]);
  let current = t;
  while(current.parent_id != null && !visited.has(current.parent_id)){
    const parent = state.tasks.find(item => item.id === current.parent_id && item.project_id === t.project_id);
    if(!parent){chain.unshift(null);break;}
    chain.unshift(parent);
    visited.add(parent.id);
    current = parent;
  }
  return `<ol class="timeline">${chain.map(item => `<li>${!item ? '<span class="muted">上级任务不可见</span>' : `${t.id === item.id ? `<strong>${esc(item.title)}</strong>` : actionText(item.title,'task',item.id)}<small class="subline">${esc(memberName(item.created_by))} 派发给 ${esc(memberName(item.assignee_id))}</small>`}</li>`).join('')}</ol>`;
}
function taskDeadlineLabel(task){
  const due = task.wbs_due_at ?? task.due_at;
  const late = isLate({...task,due_at:due});
  return `<span class="${late?'late':''}">${time(due)}${late?' · 已逾期':''}</span>`;
}
function showTask(t){
  const descendants = state.tasks.filter(item => item.parent_id === t.id && item.project_id === t.project_id).sort(byDue);
  const controls = t.can_delegate && t.status !== 'done' ? btn('下派子任务','new-task',{id:t.id,project:t.project_id,icon:'plus'}) : '';
  const label = taskDeadlineLabel(t);
  const deadline = t.wbs_due_at == null ? label : `<span data-wbs-task-deadline="${t.id}">${label}</span>`;
  openDialog(t.title,`${kv([['所属项目',recordLink('project',t.project_id)],['状态',tag(taskStatus,t.status)],['负责人',recordLink('member',t.assignee_id)],['派发人',recordLink('member',t.created_by)],['截止日期',deadline],['更新时间',time(t.updated_at,true)]])}${description(t.description)}${controls ? `<div class="detail-actions">${controls}</div>` : ''}${detail('派发链',taskChain(t))}${descendants.length ? detail(`直属子任务（${descendants.length}）`,taskTable(descendants,true)) : ''}`,{wide:true});
  const receipt = document.createElement('p');
  receipt.innerHTML = t.received_at ? `签收时间 ${time(t.received_at,true)}` : '尚未签收';
  dialog.querySelector('.dialog-body').append(receipt);
  if(!t.received_at && t.assignee_id === state.user.id){
    const button = document.createElement('button');
    button.className = 'button';
    button.textContent = '签收任务';
    receipt.append(' ',button);
    button.onclick = async () => {
      button.disabled = true;
      try {
        await api(`tasks/${t.id}/receive`,{method:'POST',body:{}});
        state = await api('state');
        if(button.isConnected && dialog.open) showTask(existing(state.tasks,String(t.id)));
      } catch(error){button.disabled = false;showToast(error.message,true);}
    };
  }
}
const dispatchStatus={pending:['待审批','amber'],approved:['已派发','green'],rejected:['已退回','red'],cancelled:['已撤回','gray']};
function dispatchTable(items){
  if(!items.length) return empty('暂无跨组派工申请');
  return table(['任务 / 项目','负责人','与我相关','状态'],items.map(r=>`<tr><td>${actionText(r.title,'dispatch',r.id)}<small class="subline">${esc(r.project_name)}</small></td><td>${esc(memberName(r.assignee_id))}</td><td>${[r.approver_id===state.user.id?'审批':'',r.cc_id===state.user.id?'抄送':'',r.requester_id===state.user.id?'发起':''].filter(Boolean).join(' / ')}</td><td>${tag(dispatchStatus,r.status)}</td></tr>`),'跨组派工');
}
function showDispatch(id){
  const r=fromId(state.dispatch_requests || [],String(id));
  if(!r) return closeDialog();
  const approve=r.status==='pending' && r.approver_id===state.user.id;
  const cancel=r.status==='pending' && r.requester_id===state.user.id;
  const info=kv([['项目',esc(r.project_name)],['任务',esc(r.title)],['状态',tag(dispatchStatus,r.status)],['负责人',esc(memberName(r.assignee_id))],['派发人',esc(memberName(r.requester_id))],['审批人',esc(memberName(r.approver_id))],['抄送',esc(memberName(r.cc_id))],['截止日期',time(r.due_at)],['申请时间',time(r.created_at,true)]]) + description(r.description) + (r.note?detail('处理意见',description(r.note)):'');
  const decision=(value,label)=>`<button type="submit" class="button${value==='approve'?' primary':''}" value="${value}">${label}</button>`;
  const form = r.needs_ack ? 'dispatch-ack' : approve || cancel ? 'dispatch-decision' : '';
  const acknowledge = r.needs_ack ? '<button type="submit" class="button primary">我已知晓</button>' : '';
  openDialog('跨组派工申请',info+(approve?area('note','处理意见（退回时必填）','',{max:1000}):''),{id:r.id,form,footer:btn('关闭','close')+(cancel?decision('cancel','撤回申请'):'')+(approve?decision('reject','退回')+decision('approve','同意派发'):'')+acknowledge});
}
function reportingTree(nodes, row, priorityManager=null){
  const byId = new Map(nodes.map(n=>[n.id,n]));
  const children = new Map();
  const roots = [];
  for(const n of nodes){
    if(!byId.has(n.manager_id)) roots.push(n);
    if(!children.has(n.manager_id)) children.set(n.manager_id,[]);
    children.get(n.manager_id).push(n);
  }
  const seen = new Set();
  function branch(n){
    if(seen.has(n.id)) return '';
    seen.add(n.id);
    const sub = (children.get(n.id) || []).map(branch).join('');
    return `<li>${row(n)}${sub ? `<ul>${sub}</ul>` : ''}</li>`;
  }
  const wrap = (html,label) => html ? `${label ? `<h3 class="branch-heading">${label}</h3>` : ''}<ul class="report-tree">${html}</ul>` : '';
  const direct = priorityManager == null ? '' : (children.get(priorityManager) || []).map(branch).join('');
  const rest = roots.map(branch).join('') + nodes.filter(n=>!seen.has(n.id)).map(branch).join('');
  return wrap(direct,'直属下级及其成员') + wrap(rest,priorityManager == null ? '' : '其他人员');
}
function dispatchPicker(people){
  function row(m){
    const route = state.dispatch_routes[m.id] || {};
    const routing = route.blocked || (route.cross ? `审批 ${memberName(route.approver_id)} · 抄送 ${route.cc_id ? memberName(route.cc_id) : '待选择'}` : '');
    const discipline=dispatchDiscipline(m);
    return `<label class="report-person" data-dispatch-person data-discipline="${esc(discipline)}"><input type="checkbox" name="assignee_ids" value="${m.id}"${route.blocked ? ' disabled' : ''}><span><strong>${esc(m.name)}</strong> <small>${esc(discipline)} · ${esc(m.team||roles[m.role][0])}</small>${routing ? `<small class="subline">${esc(routing)}</small>` : ''}</span></label>`;
  }
  const filter=`<label class="field dispatch-profession-filter"><span>专业筛选</span><select name="dispatch_discipline_filter">${option('','全部专业')}<option value="电气设计">电气设计</option><option value="机械设计">机械设计</option><option value="暖通设计">暖通设计</option><option value="PIE">PIE</option></select></label>`;
  return `<fieldset class="field dispatch-roster"><legend>负责人</legend>${filter}<div class="assignees dispatch-picker">${reportingTree(people,row,state.user.id)}</div></fieldset>`;
}
function dispatchDiscipline(member){
  if(/PIE/i.test(member.team||''))return 'PIE';
  if(['机械设计','电气设计','暖通设计'].includes(member.discipline))return member.discipline;
  return 'PIE';
}
function taskForm(parent,selectedProject){
  if(!state.dispatch_routes || !Array.isArray(state.dispatch_requests)){
    openDialog('派发任务',empty('后台需要重启','请重启工作台后台，然后刷新页面使用分人派发。'),{footer:btn('关闭','close')});
    return;
  }
  const projects = activeProjects();
  const people = state.members.filter(m=>m.active!==0);
  if(!parent && !projects.length){openDialog('派发任务',empty('暂无可用项目',canProject() ? '请先新建项目。' : '',canProject() ? btn('新建项目','new-project',{icon:'plus',primary:true}) : ''));return;}
  if(!people.length){openDialog('下派子任务',empty('暂无可选负责人','当前账号没有可下派任务的成员。'));return;}
  const selection = `<div class="form-grid">${parent ? `<div class="notice">${esc(projectName(parent.project_id))} · 父任务：${esc(parent.title)}</div>` : selectField('project_id','所属项目',option('','请选择项目',selectedProject)+projects.map(p => option(p.id,`${p.code} · ${p.name}`,selectedProject)).join(''),true)}${selectField('status','初始状态',option('progress','进行中','progress')+option('pending','待开始'),true)}</div>`;
  const inputs=(suffix='')=>field('title'+suffix,'任务名称','',{required:true,attrs:'maxlength="160"'})+field('due_at'+suffix,'截止日期','',{type:'date',required:true,attrs:parent?`max="${esc(parent.due_at)}"`:''})+area('description'+suffix,'任务说明');
  const modes='<fieldset class="dispatch-modes"><legend>派发方式</legend><label><input type="radio" name="dispatch_mode" value="individual" checked> 分别派发</label><label><input type="radio" name="dispatch_mode" value="shared"> 相同任务</label></fieldset>';
  const ccRole=state.user.role==='lead'?'admin':'owner';
  const ccField=selectField('cc_id','抄送'+roles[ccRole][0],option('','请选择')+peopleOptions(people.filter(m=>m.role===ccRole)));
  const taskDetails = `<section class="dispatch-detail">${modes}<div data-cc hidden>${ccField}</div><p class="dispatch-count" aria-live="polite"></p><fieldset class="dispatch-fields" data-shared hidden disabled><legend>共同任务</legend>${inputs()}</fieldset><div data-personal></div></section>`;
  dialogForm(parent?'下派子任务':'派发任务',selection+`<div class="dispatch-layout">${dispatchPicker(people)}${taskDetails}</div>`,{form:'task',id:parent?.id,projectId:parent?.project_id,returnTo:parent?'task':'',commit:'派发任务'});
  const form=dialog.querySelector('form');
  const sizeButton = document.createElement('button');
  sizeButton.type = 'button';
  sizeButton.className = 'button icon dispatch-size';
  function setSize(expanded){
    form.classList.toggle('expanded',expanded);
    sizeButton.title = expanded ? '还原窗口' : '放大窗口';
    sizeButton.setAttribute('aria-label',sizeButton.title);
    sizeButton.setAttribute('aria-pressed',String(expanded));
    sizeButton.innerHTML = icon(expanded ? 'restore' : 'maximize');
  }
  form.querySelector('.dialog-head [data-action="close"]').before(sizeButton);
  sizeButton.onclick = () => setSize(!form.classList.contains('expanded'));
  setSize(false);
  const update=()=>{
    const individual=form.elements.dispatch_mode.value==='individual';
    const selected=[...form.querySelectorAll('[name=assignee_ids]:checked')].map(box=>Number(box.value));
    form.querySelector('.dispatch-count').textContent=selected.length ? `已选 ${selected.length} 位负责人` : '请选择任务负责人';
    form.querySelector('[type=submit]').disabled=!selected.length;
    const shared=form.querySelector('[data-shared]');
    shared.hidden=shared.disabled=individual;
    const cc=form.querySelector('[data-cc]');
    cc.hidden=!selected.some(id=>state.dispatch_routes?.[id]?.cross && !state.dispatch_routes[id].cc_id);
    form.elements.cc_id.required=!cc.hidden;
    form.elements.cc_id.disabled=cc.hidden;
    const personal=form.querySelector('[data-personal]');
    for(const id of selected){
      if(personal.querySelector(`[data-person="${id}"]`)) continue;
      personal.insertAdjacentHTML('beforeend',`<fieldset class="dispatch-fields" data-person="${id}"><legend>${esc(memberName(id))}</legend>${inputs('_'+id)}</fieldset>`);
    }
    for(const group of personal.children) group.hidden=group.disabled=!individual || !selected.includes(Number(group.dataset.person));
  };
  const filterPeople=()=>{
    const selected=form.elements.dispatch_discipline_filter.value;
    for(const person of form.querySelectorAll('[data-dispatch-person]'))
      person.hidden=Boolean(selected&&person.dataset.discipline!==selected);
    const lists=[...form.querySelectorAll('.dispatch-picker li')].reverse();
    for(const item of lists){
      const person=item.querySelector(':scope > [data-dispatch-person]');
      const child=[...item.querySelectorAll(':scope > ul > li')].some(node=>!node.hidden);
      item.hidden=!(person&&!person.hidden)&&!child;
    }
    for(const heading of form.querySelectorAll('.report-tree')){
      const title=heading.previousElementSibling;
      if(title?.classList.contains('branch-heading'))title.hidden=![...heading.children].some(node=>!node.hidden);
    }
  };
  form.addEventListener('change',event=>{if(['dispatch_mode','assignee_ids'].includes(event.target.name)) update();});
  form.addEventListener('change',event=>{if(event.target.name==='dispatch_discipline_filter')filterPeople();});
  filterPeople();
  update();
}
const review = {id:null,version:0,page:1,pages:0,zoom:1,stamped:false};
let reviewTimer = null;
let reviewPayload = null;
function syncReview(d,preview,phase){
  if(review.id !== d.id){
    review.id = d.id; review.zoom = 1; review.page = 1;
  }
  review.version = preview ? preview.version : (phase?.version || d.version || 0);
  review.pages = preview ? preview.pages : 0;
  review.stamped = Boolean(preview?.stamped);
  if(review.stamped && d.stamp_page != null) review.page = d.stamp_page + 1;
  review.page = review.pages ? Math.min(review.pages,Math.max(1,review.page)) : 1;
}
function reviewUrl(d,suffix){return `/api/drawings/${encodeURIComponent(d.id)}/versions/${encodeURIComponent(review.version)}/${suffix}`;}
function reviewFrame(id,version,page=1){return `<iframe class="markup-frame" title="图纸批注编辑器" allowfullscreen src="/review?id=${Number(id)}&amp;v=${Number(version)}&amp;page=${Number(page)}"></iframe>`;}
function openReviewWindow(id,version,page=1){
  const bridge=window.pywebview?.api;
  if(bridge?.open_review)return bridge.open_review(Number(id),Number(version),Number(page));
  if(bridge){openDialog('图纸审阅',reviewFrame(id,version,page),{wide:true,back:true});detailBack={kind:'drawing',id};dialog.classList.add('review-expanded');return;}
  window.open(`/review?id=${Number(id)}&v=${Number(version)}&page=${Number(page)}`,'_blank','noopener');
}
window.addEventListener('message',e=>{
  const frame=dialog.querySelector('.markup-frame');
  if(e.origin!==location.origin||!frame||e.source!==frame.contentWindow)return;
  if(e.data?.deskReview==='expand'){dialog.classList.toggle('review-expanded');return;}
  const original=reviewPayload?.drawing, body=frame.closest('.dialog-body');
  if(e.data?.deskReview!=='selected'||!body?.querySelector('.review-summary')||!original)return;
  const foreign=original.id!==e.data.id;
  body.classList.toggle('foreign-review',foreign);
  body.querySelector('.selected-sheet-actions')?.remove();
  dialog.querySelector('#dialog-title').textContent=foreign?e.data.title:original.title;
  if(foreign){
    const bar=document.createElement('div');bar.className='selected-sheet-actions detail-actions';
    bar.innerHTML=btn('打开这张图纸的详情','open-drawing',{id:e.data.id});body.prepend(bar);
  }
});
function originalDownload(d,version){
  if(!(version > 0)) return '';
  const url = `/api/drawings/${encodeURIComponent(d.id)}/versions/${encodeURIComponent(version)}/file`;
  return `<a class="button compact" href="${url}" download>${icon('download')}下载原图</a>`;
}
function reviewHtml(d,preview,phase){
  return `<div class="drawing-preview-content">${reviewContent(d,preview,phase)}</div>`;
}
function reviewContent(d,preview,phase){
  const state = phase?.state || 'none';
  if(!preview && (state === 'pending' || state === 'running')){
    return `<div class="review-loading" role="status"><span class="spinner" aria-hidden="true"></span><span>正在把 DWG 转成 PDF 预览…<br><small>首次转换需要启动 CAD，约 10–30 秒；可以先去处理别的事，完成后此处会自动刷新。</small></span></div>`;
  }
  if(!preview && state === 'failed'){
    const error = phase.error || '';
    const missingKernel = /未找到 CAD 转换运行时|未找到转换内核/.test(error);
    const remedy = missingKernel ? '请管理员配置 CAD 转换内核和运行时，再点「重新转换」。' : '请根据错误信息处理后，再点「重新转换」。';
    return `<div class="review-empty"><strong>原图已上传，PDF 预览生成失败</strong><p>${esc(error)}</p>${originalDownload(d,phase.version || d.version)}<p>${remedy}在线审签和受控盖章需要可用的 PDF。</p></div>`;
  }
  if(!preview){
    return `<div class="review-empty"><strong>此格式暂无在线预览</strong><p>目前 DWG 会自动转成 PDF、PDF 直接显示；STEP、SolidWorks、DXF 请下载原图查看。</p></div>`;
  }
  const markupReady=typeof d.can_annotate==='boolean';
  if(markupReady)return reviewFrame(d.id,preview.version,review.page);
  const bar = `<div class="review-bar">
    <button type="button" class="button compact" data-action="review-page" data-delta="-1"${review.page <= 1 ? ' disabled' : ''}>上一页</button>
    <span class="page-count">第 ${review.page} / ${review.pages} 页</span>
    <button type="button" class="button compact" data-action="review-page" data-delta="1"${review.page >= review.pages ? ' disabled' : ''}>下一页</button>
    <span class="spacer"></span>
    <button type="button" class="button compact" data-action="review-zoom" data-delta="-0.25"${review.zoom <= 1 ? ' disabled' : ''}>缩小</button>
    <button type="button" class="button compact" data-action="review-zoom" data-delta="0.25"${review.zoom >= 3 ? ' disabled' : ''}>放大</button>
    <button type="button" class="button compact" data-action="review-zoom" data-delta="0">适应宽度</button>
    <a class="button compact" href="${reviewUrl(d,'pdf')}" target="_blank" rel="noopener">新窗口打开 PDF</a>
  </div>`;
  return `<p class="notice">当前后台尚未升级，暂为只读预览。重启后台后可使用图形批注。</p>${bar}<div class="review-stage"><div class="review-page" style="--zoom:${review.zoom}"><img class="page" src="/api/drawings/${encodeURIComponent(d.id)}/versions/${encodeURIComponent(review.version)}/pages/${review.page}?r=${encodeURIComponent(preview.signRev || '')}${d.has_stamped_pdf ? '&amp;controlled=1' : ''}" alt="${esc(d.title)} 第 ${review.page} 页" draggable="false"></div></div>`;
}
function bindReview(){
  const stage = dialog.querySelector('.review-stage');
  if(!stage) return;
  const page = stage.querySelector('.review-page');
  if(page){
    const style = getComputedStyle(stage);
    const width = stage.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
    const height = stage.clientHeight - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom);
    page.style.setProperty('--stage-w', `${Math.max(160, Math.round(width))}px`);
    page.style.setProperty('--stage-h', `${Math.max(120, Math.round(height))}px`);
  }
}
function paintReview(){
  if(!reviewPayload) return;
  const body = dialog.querySelector('.dialog-body');
  const top = body ? body.scrollTop : 0;
  renderDrawing(reviewPayload);
  const next = dialog.querySelector('.dialog-body');
  if(next) next.scrollTop = top;
}
function schedulePreview(id){
  clearTimeout(reviewTimer);
  const expectedVersion=review.version;
  const body = dialog.querySelector('.dialog-body');
  const current = () => dialog.open && body.isConnected && review.id === id;
  reviewTimer = setTimeout(async () => {
    if(!current()) return;
    try {
      const payload = await api(`drawings/${encodeURIComponent(id)}`);
      if(!current()) return;
      if(payload.drawing.version!==expectedVersion){showPinnedVersion(payload.drawing,expectedVersion);return;}
      const form=body.querySelector('form[data-form="drawing-revise"]');
      if(form){
        if(payload.drawing.status !== 'returned' || payload.drawing.version !== Number(form.dataset.version)) return;
        const phase=payload.preview_state;
        if(['pending','running'].includes(phase.state)) return schedulePreview(id);
        syncReview(payload.drawing,payload.preview,phase);
        body.querySelector('.drawing-preview-content').innerHTML=reviewContent(payload.drawing,payload.preview,phase);
        return;
      }
      const top = body ? body.scrollTop : 0;
      renderDrawing(payload);
      const next = dialog.querySelector('.dialog-body');
      if(next) next.scrollTop = top;
    } catch(error){ /* 保持弹窗可用，下次操作会重新拉取 */ }
  },2500);
}
function drawingWorkflow(d){
  const step = {draft:'draft',returned:'draft',checking:'checking',reviewing:'reviewing',approving:'approving',awaiting_stamp:'awaiting_stamp',stamped:'awaiting_stamp'}[d.status];
  const stages = [['draft','设计',d.author_id],...(d.checker_id?[['checking','标准化',d.checker_id]]:[]),['reviewing','审核',d.reviewer_id],...(d.approver_id == null ? [] : [['approving','批准',d.approver_id]]),['awaiting_stamp','盖章',d.stamper_id]];
  return `<ol class="workflow" aria-label="图纸流程">${stages.map(([status,label,id]) => `<li${step === status && d.status !== 'stamped' ? ' class="current" aria-current="step"' : ''}><strong>${label}</strong><small>${esc(memberName(id))}</small></li>`).join('')}</ol>`;
}
function drawingEvents(events){
  return events?.length ? `<ol class="timeline">${events.slice().reverse().map(e => `<li><strong>${actions[e.action] || '处理图纸'}</strong> <small class="muted">${e.edition?`${esc(e.edition)} · `:''}${esc(memberName(e.actor_id))} · ${time(e.created_at,true)}</small>${description(e.note)}</li>`).join('')}</ol>` : empty('暂无流转记录');
}
function versionPreview(d,v){
  if(v.pdf_state === 'ready' && v.has_pdf) return `<a class="text-button" href="/api/drawings/${encodeURIComponent(d.id)}/versions/${encodeURIComponent(v.version)}/pdf" target="_blank" rel="noopener">打开 PDF</a>`;
  if(v.pdf_state === 'pending' || v.pdf_state === 'running') return '<span class="muted">转换中…</span>';
  if(v.pdf_state === 'failed') return `<span class="late" title="${esc(v.pdf_error || '')}">转换失败</span>`;
  return '<span class="muted">—</span>';
}
function drawingVersions(d,versions){
  if(!versions?.length) return empty('暂无已提交版本');
  const rows = versions.slice().sort((a,b) => b.version-a.version).map(v => `<tr><td class="mono">${esc(v.edition||`V${v.version}`)}</td><td class="wrap">${esc(v.filename)}<span class="subline">${size(v.size)}</span></td><td>${esc(memberName(v.submitted_by))}<span class="subline">${time(v.submitted_at,true)}</span></td><td>${versionPreview(d,v)}</td><td class="action-col"><a class="button compact" href="/api/drawings/${encodeURIComponent(d.id)}/versions/${encodeURIComponent(v.version)}/file" download>${icon('download')}原图</a></td></tr>`);
  return table(['版本','文件','提交信息','预览',['操作','action-col']],rows,'图纸版本');
}
function drawingFileField(label){
  return field('file',label,'',{type:'file',required:true,attrs:'accept=".pdf,.dwg,.dxf,.step,.stp,.sldprt,.sldasm,.slddrw"',hint:`PDF、DWG、DXF、STEP/STP 或 SolidWorks 文件，单个最大 ${size(LIMITS.file)}。`});
}
function returnedDrawingForm(d,versions,events){
  const current=versions.find(v=>v.version===d.version);
  const lastReturn=events.filter(e=>e.action==='returned').pop();
  return `<form class="drawing-revision" data-form="drawing-revise" data-id="${d.id}" data-version="${d.version}">
    <h3>更换修订图纸</h3>
    ${lastReturn?.note?`<p class="revision-reason"><b>退回意见</b> ${esc(lastReturn.note)}</p>`:''}
    <p class="subline">当前文件 · ${esc(editionName(d))} · ${esc(current?.filename || d.code)}</p>
    <p class="form-error" role="alert" hidden></p>
    ${drawingFileField('选择修改后的文件')}
    <div class="revision-submit">${field('note','修订说明（选填）','',{attrs:'maxlength="2000"'})}
    <button type="submit" class="button primary">${icon('upload')}保存修订文件并预览</button></div></form>`;
}
function renderDrawing({drawing:d,events,versions,preview,preview_state,package:pkg,signatures=[],signature_repair=false,signature_issues=[],annotations=[],issues=[]}){
  const cached = fromId(state.drawings,String(d.id));
  if(cached) Object.assign(cached,d);
  reviewPayload = {drawing:d,events,versions,preview,preview_state,package:pkg,signatures,annotations,issues};
  syncReview(d,preview,preview_state);
  if(d.set_id) d={...d,can_stamp:false,has_stamped_pdf:d.has_stamped_pdf && pkg?.status==='stamped'};
  const stampedPdf = d.has_stamped_pdf ? `<a class="button" href="/api/drawings/${encodeURIComponent(d.id)}/stamped.pdf" download>${icon('download')}带章 PDF</a>` : '';
  const revising = d.status === 'returned' && d.can_submit && !d.card_file_id;
  const upload = d.card_file_id && d.status==='returned' ? `<button class="button" data-file-open="${d.card_file_id}" data-pid="${d.project_id}">${icon('upload')}在项目卡片中升版</button>` : revising || d.card_file_id ? '' : d.can_submit
    ? btn(d.version ? '更换草稿文件' : '上传图纸','drawing-submit',{id:d.id,icon:'upload',primary:!d.version})
    : d.can_reupload ? btn('上传新版本','drawing-submit',{id:d.id,icon:'upload'}) : '';
  const retry = preview_state?.state === 'failed' ? btn('重新转换','drawing-reconvert',{id:d.id,icon:'refresh'}) : '';
  const edit = d.can_edit ? btn('改图号/名称','edit-drawing',{id:d.id,icon:'edit'}) : '';
  const pack= pkg && packageOf(pkg.id);
  const output = !pkg && d.status==='draft' && d.can_submit && d.version>0 ? btn('提交输出文件','drawing-output',{id:d.id,primary:true}) : pack?.can_submit ? btn('提交整包输出文件','drawing-package-output',{id:pack.id,primary:true}) : '';
  const controls = `${viewerReturn ? btn('返回连续翻图','viewer-back',{icon:'back'}) : ''}${pkg?btn('图纸包清单','package',{id:pkg.id,icon:'layers'}):''}${upload}${output}${retry}${edit}${signature_repair?btn('补充设计签名位置','drawing-signature-position',{id:d.id,icon:'edit'}):''}${d.can_decide ? `${btn('退回修改','drawing-return',{id:d.id})}${btn('审签通过','drawing-approve',{id:d.id,primary:true})}` : ''}${pack?.can_decide?btn('退回整包','review-pack-return',{id:pack.id})+btn('整包审签通过','review-pack-approve',{id:pack.id,primary:true}):''}${pack?.can_stamp?btn('整包盖章','review-pack-stamp',{id:pack.id,icon:'stamp'}):''}${d.can_stamp ? btn('本文件受控盖章','drawing-stamp',{id:d.id,icon:'stamp',primary:true}) : ''}${stampedPdf}`;
  const packageNote = pkg ? `<p class="notice">这张图属于图纸包「${esc(pkg.name)}」，审签与盖章在图纸包里整包完成。</p>` : '';
  // 标题栏签名：审签到谁，谁的名字就落在图框对应的格子里。
  const signatureMap = new Map((signatures || []).map(item => [item.role,item]));
  const signRows = [['design','设计'],...(d.checker_id || signatureMap.has('check')?[['check','标准化']]:[]),['review','审核'],['approve','批准']].map(([role,label]) => {
    const hit = signatureMap.get(role);
    return `<tr><td>${label}</td><td>${hit ? `<strong>${esc(hit.name)}</strong>` : '<span class="muted">未签</span>'}</td><td>${hit ? time(hit.created_at,true) : '—'}</td></tr>`;
  });
  const missingRoles = [...new Set(signature_issues.map(item=>({design:'设计',check:'标准化',review:'审核',approve:'批准'}[item.role]||item.role)))];
  const signNote = signature_issues.length
    ? `当前版本 ${missingRoles.join('、')}签字未落齐；如设计栏未自动识别，设计人员可补充本人签名位置。`
    : signature_repair
      ? '如果图框中的设计签字栏未被自动识别，设计人员可补充本人逐页签名位置。'
    : '审批人选定位置并签字后，可在 PDF 中查看签名。';
  const stampInfo = [];
  if(d.stamp_reference) stampInfo.push([d.stamp_page == null ? '用章流水号' : '盖章凭据',esc(d.stamp_reference)]);
  if(d.has_stamped_pdf) stampInfo.push(['盖章范围',d.stamp_page == null ? '全部图纸页 · 日期章和受控章' : `第 ${Number(d.stamp_page) + 1} 页（历史登记）`]);
  openDialog(d.title,`${kv([['图纸编号',`<span class="mono">${esc(d.code)}</span>`],['所属项目',recordLink('project',d.project_id)],...(pkg ? [['所属图纸包',actionText(pkg.name,'package',pkg.id)]] : []),...(d.folder ? [['来源目录',esc(d.folder)]] : []),['当前状态',tag(drawingStatus,d.status)],['当前版本',d.version ? esc(editionName(d)) : '未提交'],['当前处理人',d.current_assignee_id == null ? '—' : recordLink('member',d.current_assignee_id)],['更新时间',time(d.updated_at,true)],...stampInfo])}${description(d.description)}${controls ? `<div class="detail-actions">${controls}</div>` : ''}${packageNote}${detail('图纸审阅',reviewHtml(d,preview,preview_state))}${detail('标题栏签名',`${table(['签字栏','签名','时间'],signRows,'标题栏签名')}<p class="subline">${signNote}</p>`)}${detail(d.approver_id == null ? '三级审签 · 独立盖章' : '四级审签 · 独立盖章',drawingWorkflow(d))}${detail('版本与文件',drawingVersions(d,versions))}${detail('流转记录',drawingEvents(events))}`,{wide:true,back:Boolean(detailBack)});
  const body=dialog.querySelector('.dialog-body'), section=body.querySelector('.detail-section');
  if(preview || revising){
    dialog.classList.add('review-dialog');
    const actions=body.querySelector('.detail-actions');
    const head=document.createElement('div');head.className='review-summary';head.innerHTML=`${tag(drawingStatus,d.status)} <b>${esc(d.code)}</b> · ${esc(editionName(d))} · ${esc(memberName(d.current_assignee_id))}`;
    body.prepend(head);if(actions)head.append(actions);head.after(section);
    if(revising) head.insertAdjacentHTML('afterend',returnedDrawingForm(d,versions,events));
  }
  bindReview();
  drawingNotes(d,annotations);
  deliveryControls(d,false);
  if(preview_state && (preview_state.state === 'pending' || preview_state.state === 'running')) schedulePreview(d.id);
}
async function asyncDetail(title, load, renderView, retry, id, pinnedVersion=null){
  const seq = ++dialogSeq;
  openDialog(title,'<div class="row" role="status"><span class="spinner" aria-hidden="true"></span>正在加载…</div>');
  try {
    const payload = await load();
    if(dialog.open && seq === dialogSeq) renderView(payload);
  } catch(error){
    const again=pinnedVersion?`<button type="button" class="button" data-card-drawing="${Number(id)}" data-version="${Number(pinnedVersion)}">重试</button>`:btn('重试',retry,{id,icon:'refresh'});
    if(dialog.open && seq === dialogSeq) openDialog(title,`<p class="form-error" role="alert">${esc(error.message)}</p>${again}`);
  }
}
async function converterDialog(refresh=false){
  let info;
  try { info = await api(`converter${refresh ? '?refresh=1' : ''}`); }
  catch(error){ showToast(error.message,true); return; }
  const items = info.engines || [];
  const current = info.auto ? '' : (info.current?.progid || '');
  const option = (value, title, sub) => `<label class="engine-option"><input type="radio" name="engine" value="${esc(value)}"${value === current ? ' checked' : ''}><span><strong>${esc(title)}</strong><span class="subline">${esc(sub)}</span></span></label>`;
  const list = items.length
    ? `<div class="engine-list">${items.map(item => option(item.progid, item.name, item.executable)).join('')}${option('', '自动选择（跟随机房注册顺序）', '本机有多个平台时取第一个可用的，适合只装了一种 CAD 的机器')}</div>`
    : empty('没有检测到可调用的 CAD', '请先在本机安装中望 CAD（机械版或电气版），正常启动一次并完成授权，再点「重新检测」。');
  const note = info.fallback
    ? '<p class="notice">原来保存的 CAD 已不在本机注册表中，当前临时按自动选择出图，请重新选一个。</p>'
    : `<p class="muted">这里决定上传图纸后唤起哪一个 CAD 转 PDF。中望机械与电气共用同一套 COM 注册，只有实际注册的那个平台会出现；换引擎只影响之后上传或重新转换的图纸，已经转好的 PDF 不会自动重做。内核版本 ${esc(info.kernel || '未知')}${info.ready ? '' : ` · 当前不可用：${esc(info.reason || '')}`}。</p>`;
  openDialog('图纸转换引擎', `${note}${list}`, {
    footer: `${btn('重新检测','converter-engine-refresh',{icon:'refresh'})}${btn('关闭','close')}${items.length ? btn('保存','converter-save',{primary:true}) : ''}`
  });
}
async function saveConverterEngine(button){
  const picked = dialog.querySelector('input[name="engine"]:checked');
  if(!picked) return;
  button.disabled = true;
  try{
    const info = await api('converter/engine',{method:'POST',body:{progid:picked.value}});
    await converterDialog();
    showToast(`转换引擎已设为「${info.current?.name || '自动选择'}」，之后上传的图纸按它出图。`);
  }catch(error){ button.disabled = false; showToast(error.message,true); }
}
function drawingForm(selectedProject){
  const projects = activeProjects();
  if(!projects.length){openDialog('新建图纸',empty('暂无可用项目',canProject() ? '请先新建项目。' : '',canProject() ? btn('新建项目','new-project',{icon:'plus',primary:true}) : ''));return;}
  dialogForm('新建图纸',`${selectField('project_id','所属项目',option('','请选择项目',selectedProject)+projects.map(p => option(p.id,`${p.code} · ${p.name}`,selectedProject)).join(''),true)}<div class="form-grid">${field('code','图纸编号','',{required:true,attrs:'maxlength="64"'})}${field('title','图纸名称','',{required:true,attrs:'maxlength="120"'})}</div>${area('description','图纸说明')}`,{form:'drawing',commit:'创建图纸'});
}
function searchableMemberField(name,label,people,required=false){
  const selectId=`field-${name}`;
  return `<div class="route-member-field"><label class="field route-member-search"><span>按姓名筛选</span><input type="search" data-member-search="${name}" aria-controls="${selectId}" placeholder="输入姓名"></label>${selectField(name,label,option('','请选择'+label)+peopleOptions(people),required)}</div>`;
}
function reviewRouteFields(p,signed=true,approval=false){
  const excluded=[state.user.id,...(signed?[p.approver_id,p.stamper_id]:[]),...(approval?[p.approver_id]:[])];
  const people=state.members.filter(m=>m.active!==0 && !excluded.includes(m.id) && !m.pending);
  return `<div data-review-route>${searchableMemberField('reviewer_id','审核人',people,true)}
    <label class="row"><input type="checkbox" name="standardize">启用标准化</label>
    <div data-checker-field hidden>${searchableMemberField('checker_id','标准化审核人',people,true)}</div>
    ${approval?`<p class="notice route-approver">批准人：${esc(memberName(p.approver_id))}（项目设置）</p>`:''}</div>`;
}
function updateReviewRoute(box){
  const {standardize,checker_id:checker,reviewer_id:reviewer}=box.closest('form').elements;
  box.querySelector('[data-checker-field]').hidden=!standardize.checked;
  checker.disabled=!standardize.checked;checker.required=standardize.checked;
  for(const opt of checker.options)opt.disabled=!!reviewer.value && opt.value===reviewer.value;
  if(checker.value===reviewer.value)checker.value='';
}
document.addEventListener('change',event=>{
  const box=event.target.closest('[data-review-route]');
  if(!box)return;
  updateReviewRoute(box);
});
document.addEventListener('input',event=>{
  const search=event.target.closest('[data-member-search]');
  if(!search)return;
  const box=search.closest('[data-review-route]');
  const select=box?.querySelector(`[name="${search.dataset.memberSearch}"]`);
  if(!select)return;
  const options=select.__memberOptions ||= [...select.options].map(item=>({value:item.value,label:item.textContent}));
  const query=search.value.trim().toLocaleLowerCase('zh-CN');
  const filtered=options.filter(item=>!item.value||item.label.toLocaleLowerCase('zh-CN').includes(query));
  select.replaceChildren(...filtered.map(item=>new Option(item.label,item.value)));
  select.value='';
  updateReviewRoute(box);
});
document.addEventListener('keydown',event=>{
  if(event.key==='Enter' && !event.isComposing && event.keyCode!==229 && event.target.matches('[data-member-search]'))event.preventDefault();
});
function reviewRouteData(data){
  const standardize=data.has('standardize'), reviewer_id=formMemberId(data.get('reviewer_id'));
  const checker_id=standardize?formMemberId(data.get('checker_id')):null;
  if(!reviewer_id || (standardize && !checker_id))throw new Error('请选齐本次流程的审签人员。');
  return {standardize,reviewer_id,checker_id};
}
function drawingSubmit(d){
  const restart = d.can_reupload && !d.can_submit
    ? `<p class="notice" role="alert">上传新版会将${d.set_id?'整包':'图纸'}撤回设计草稿。核对预览后请重新选择审签人员。</p>`
    : '';
  dialogForm(d.version ? '上传新版本' : '上传图纸',`${restart}${drawingFileField('图纸文件')}${area('note','版本说明','',{max:2000})}`,{form:'drawing-submit',id:d.id,version:d.version,returnTo:'drawing',commit:'上传并预览'});
}

// A folder drop can hold hundreds of sheets, so the reviewers are chosen once
function drawingInfoForm(d){
  dialogForm('修改图纸信息',`<div class="form-grid">${field('code','图纸编号',d.code,{required:true,attrs:'maxlength="64"'})}${field('title','图纸名称',d.title,{required:true,attrs:'maxlength="120"'})}</div>${area('description','图纸说明',d.description)}<p class="notice">文件夹上传时图号取文件名，可以在这里改成正式图号。已盖章的图纸不可修改。</p>`,{form:'drawing-info',id:d.id,returnTo:'drawing',commit:'保存修改'});
}

// 整个文件夹＝一个图纸包：包内所有图纸一起审校、一起盖章。
function drawingBatch(selectedProject){
  const projects = activeProjects();
  if(!projects.length){openDialog('文件夹上传',empty('暂无可用项目','请先新建或打开一个进行中的项目。',canProject() ? btn('新建项目','new-project',{icon:'plus',primary:true}) : ''));return;}
  dialogForm('文件夹上传',`${selectField('project_id','上传到项目',option('','请选择项目',selectedProject)+projects.map(p => option(p.id,`${p.code} · ${p.name}`,selectedProject)).join(''),true)}
    <label class="drop-zone" id="folder-zone"><input type="file" name="files" webkitdirectory directory multiple accept=".dwg,.dxf,.pdf,.step,.stp,.sldprt,.sldasm,.slddrw"><span class="drop-icon" aria-hidden="true">${icon('folder')}</span><strong class="drop-title">选择图纸文件夹</strong><span class="drop-hint">选一个文件夹，里面的图纸整包上传、整包审校</span></label>
    <div id="folder-summary" class="folder-summary" hidden></div>
    <p class="notice">文件夹将保存为一个图纸包。上传后可逐页预览、对比，再提交整包输出文件。重新上传已送审的文件夹会将整包撤回草稿。</p>`,{form:'drawing-batch',commit:'开始上传'});
  const input = document.querySelector('#folder-zone input');
  if(input) input.addEventListener('change',() => summarizeFolder(input));
}

function batchFiles(input){
  const wanted = /\.(dwg|dxf|pdf|step|stp|sldprt|sldasm|slddrw)$/i;
  return [...(input?.files || [])].filter(file => wanted.test(file.name) && file.size > 0);
}

function summarizeFolder(input){
  const box = document.querySelector('#folder-summary');
  if(!box) return;
  const files = batchFiles(input);
  const total = [...(input.files || [])].length;
  if(!files.length){
    box.hidden = false;
    box.innerHTML = '<p class="late">这个文件夹里没有可上传的图纸文件。</p>';
    return;
  }
  const dwg = files.filter(f => /\.dwg$/i.test(f.name)).length;
  const bytes = files.reduce((sum,f) => sum + f.size, 0);
  const big = files.filter(f => f.size > LIMITS.file).length;
  const root = (files[0].webkitRelativePath || '').split('/')[0] || '';
  box.hidden = false;
  box.innerHTML = `<div class="folder-total"><strong>${esc(root || '所选文件')}</strong><span class="subline">整包 ${files.length} 个图纸文件 · 其中 DWG ${dwg} 张 · 合计 ${size(bytes)}${total > files.length ? ` · 已忽略 ${total - files.length} 个非图纸文件` : ''}</span></div>${big ? `<p class="late">有 ${big} 个文件超过 200 MB，会被跳过。</p>` : ''}<ul class="folder-list">${files.slice(0,6).map(f => `<li><span class="mono">${esc(f.webkitRelativePath || f.name)}</span><span class="muted">${size(f.size)}</span></li>`).join('')}${files.length > 6 ? `<li class="muted">…另有 ${files.length - 6} 个</li>` : ''}</ul>`;
}

// Every file is its own request so one bad sheet cannot sink the batch and the
// bar can advance; the server queues DWG conversion behind a single CAD instance.
const batchState = {stop:false,running:false};
let batchFailures = [];
async function runBatchUpload(form, data){
  const files = batchFiles(form.querySelector('input[name=files]'));
  const project_id = formProjectId(data.get('project_id'));
  if(!files.length) throw new Error('请选择一个包含图纸的文件夹。');
  if(files.length > LIMITS.batch) throw new Error(`一次最多 ${LIMITS.batch} 个文件，当前选中 ${files.length} 个，请分几次上传。`);
  const tooBig = files.filter(f => f.size > LIMITS.file);
  if(tooBig.length) throw new Error(`${tooBig[0].name} 超过 ${size(LIMITS.file)}，请先在 CAD 中清理后单独上传。`);
  // 顶层文件夹名就是包名；子目录仍作为来源目录记在图纸上。
  const root = (files[0].webkitRelativePath || '').split('/')[0] || '';

  const manifest = files.map(file => ({name:file.name,folder:(file.webkitRelativePath || '').split('/').slice(1,-1).join('/'),size:file.size}));
  const plan = await api('sets/prepare',{method:'POST',body:{project_id,root,defer_review:true,files:manifest}});
  const query = new URLSearchParams({project:String(project_id),batch:plan.token}).toString();
  const body = dialog.querySelector('.dialog-body');
  const tallies = {created:0,versioned:0,unchanged:0,skipped:0,failed:0};
  const failures = [];
  let queued = 0;
  let index = 0;
  batchState.stop = false;
  batchState.running = true;
  const paint = current => {
    if(!body) return;
    const percent = Math.round(index / files.length * 100);
    body.innerHTML = `<div class="batch-progress" role="status" aria-live="polite"><div class="row between"><strong>正在上传 ${index} / ${files.length}</strong><span class="mono">${percent}%</span></div><span class="progress-track"><span class="progress-fill" style="width:${percent}%"></span></span><p class="subline">${current ? `当前：${esc(current)}` : '准备中…'}</p><dl class="batch-tally"><div><dt>新建</dt><dd>${tallies.created}</dd></div><div><dt>新版本</dt><dd>${tallies.versioned}</dd></div><div><dt>未变化</dt><dd>${tallies.unchanged}</dd></div><div><dt>跳过</dt><dd>${tallies.skipped}</dd></div><div><dt>失败</dt><dd class="${tallies.failed ? 'late' : ''}">${tallies.failed}</dd></div></dl>${batchState.running ? '<button type="button" class="button" data-action="batch-stop">停止上传</button>' : ''}</div>`;
  };
  paint('');
  for(const file of files){
    if(batchState.stop) break;
    index += 1;
    paint(file.name);
    const parts = (file.webkitRelativePath || '').split('/');
    const folder = parts.length > 2 ? parts.slice(1,-1).join('/') : '';
    try{
      const result = await uploadRaw('drawings/batch',file,{note:String(data.get('note') || ''),folder,root,query});
      tallies[result.action] = (tallies[result.action] || 0) + 1;
      if(['created','versioned'].includes(result.action) && /\.(dwg|pdf)$/i.test(file.name)) queued += 1;
      if(result.action === 'skipped') failures.push({name:file.name,message:result.reason || '已跳过'});
    }catch(error){
      tallies.failed += 1;
      failures.push({name:file.name,message:error.message});
    }
    paint('');
    if(body) body.scrollTop = body.scrollHeight;
  }
  batchState.running = false;
  const stopped = batchState.stop && index < files.length;
  const touched = tallies.created + tallies.versioned + tallies.unchanged;
  batchFailures = failures;
  try { state = await api('state'); todoBaseline = todoMap(state); } catch(error){ /* 结果弹窗照常显示 */ }
  render();
  const pack = packageOf(plan.set_id);
  const first=pack&&!stopped&&!failures.length&&state.drawings.filter(d=>d.set_id===pack.id&&d.version>0).sort(byCode)[0];
  const rows = [['图纸包',pack ? esc(pack.name) : '—'],['新建图纸',`${tallies.created} 张`],['新增版本',`${tallies.versioned} 张`],['内容未变化',`${tallies.unchanged} 张`],['跳过',`${tallies.skipped} 张`]];
  if(failures.length) rows.push(['需要你确认',`${failures.length} 个文件`]);
  resultDialog({
    tone: stopped || failures.length ? 'warn' : 'success',
    title: stopped ? `已停止，处理了 ${index} / ${files.length}` : '文件夹上传完成',
    message: `${stopped || failures.length ? '已接收的文件保存在草稿中。请补齐清单后再提交。' : touched ? '整包已保存为草稿，请预览并核对后提交输出文件。' : '没有需要更新的文件。'}${queued ? ` ${queued} 张图纸正在准备预览。` : ''}`,
    rows,
    primary: first ? {label:'预览图纸',action:'open-drawing',id:first.id} : pack ? {label:'查看图纸包',action:'package',id:String(pack.id)} : {label:'查看项目图纸',action:'open-project',id:String(project_id)},
    secondary: failures.length ? {label:'看跳过与失败',action:'batch-failures'} : first ? {label:'查看图纸包',action:'package',id:pack.id} : {label:'关闭',action:'close'}
  });
}
function drawingDecision(d,decision){
  if(reviewPayload?.drawing.id !== d.id) return showDrawing(d);
  d=reviewPayload.drawing;
  const approve = decision === 'approve';
  if(approve) return openSigning(d,false);
  dialogForm(approve ? '审签通过' : '退回修改',`<p class="notice">${esc(d.title)} · ${esc(editionName(d))} · ${drawingStatus[d.status][0]}</p>${area('note',approve ? '审签意见' : '退回原因','',{required:!approve,max:2000})}`,{form:`drawing-${decision}`,id:d.id,version:d.version,stage:d.status,returnTo:'drawing',commit:approve ? '确认通过' : '退回修改'});
}
function drawingStamp(d){
  if(reviewPayload?.drawing.id !== d.id) return showDrawing(d);
  d=reviewPayload.drawing;
  if(review.id!==d.id || !review.pages || review.version!==d.version){
    return openDialog('待盖章',empty('请先生成当前版本的 PDF，再盖章。'));
  }
  stampDialog('本文件受控盖章',`${d.code} · ${d.title} · ${editionName(d)}`,[{...d,pdf_pages:review.pages}],{form:'drawing-stamp',id:d.id,version:d.version,returnTo:'drawing',commit:'确认逐页盖章'},review.page);
}
/* ---------- 图纸包：整包审签、整包盖章 ---------- */
const packageActions = {created:'建立图纸包',submitted:'整包提交审校',checked:'整包标准化通过',reviewed:'整包审核通过',approved:'整包批准通过',returned:'整包退回修改',restarted:'重新上传图纸包',stamped:'整包盖章完成'};
let stampFailures = [];
function showPackage(s){return asyncDetail(s.name || '图纸包',() => api(`sets/${encodeURIComponent(s.id)}`),renderPackage,'package',s.id);}
function packageEvents(events){
  return events?.length ? `<ol class="timeline">${events.slice().reverse().map(e => `<li><strong>${packageActions[e.action] || '处理图纸包'}</strong> <small class="muted">${esc(memberName(e.actor_id))} · ${time(e.created_at,true)}</small>${description(e.note)}</li>`).join('')}</ol>` : empty('暂无流转记录');
}
let reviewedPackage=null;
function renderPackage({set:s,drawings,events,bundle=null}){
  reviewedPackage={...s,drawings};
  const cached = packageOf(s.id);
  if(cached) Object.assign(cached,s);
  const flow = [['设计',s.author_id],...(s.checker_id?[['标准化',s.checker_id]]:[]),['审核',s.reviewer_id],
                ...(s.approver_id == null ? [] : [['批准',s.approver_id]]),['盖章',s.stamper_id]]
    .map(([label,id]) => `${label} ${memberName(id)}`).join(' · ');
  const sealed = s.status==='stamped' && s.count>0 && s.count===s.stamped_count;
  const bundleButton = sealed
    ? `<a class="button" href="/api/sets/${encodeURIComponent(s.id)}/bundle.pdf" download>${icon('download')}整包带章 PDF${bundle ? `（${bundle.pages} 页）` : ''}</a>`
    : '';
  const controls = [
    btn(`连续翻图（${s.count} 张）`,'viewer-package',{id:s.id,icon:'layers'}),
    s.can_submit ? btn('提交整包输出文件','package-submit',{id:s.id,icon:'upload',primary:true}) : '',
    s.can_decide ? btn('退回整包','package-return',{id:s.id}) : '',
    s.can_decide ? btn('整包审签通过','package-approve',{id:s.id,primary:true}) : '',
    s.can_stamp ? btn(s.converting_count ? `整包盖章（${s.count} 张）· 转换中` : `整包盖章（${s.count} 张）`,'package-stamp',{id:s.id,icon:'stamp',primary:true,disabled:!!s.converting_count}) : '',
    bundleButton
  ].filter(Boolean).join('');
  const hint = s.can_submit && s.status === 'returned'
    ? '<p class="notice">打开下方需要修改的图纸，分别保存修订文件后，再重新提交整包审校。</p>'
    : s.can_upload && s.status !== 'stamped'
    ? '<p class="notice">点图号可预览和对比图纸。补图或改图后，核对整包再提交输出文件。</p>'
    : s.converting_count
      ? `<p class="notice">包内还有 ${s.converting_count} 张正在转换，整包盖章需等待全部 PDF 就绪。</p>`
      : sealed
        ? `<p class="notice">整包带章 PDF 是按图号顺序合并的一份文件，带封面，可直接打印或存档${bundle ? `（${bundle.pages} 页 · ${size(bundle.size)} · ${time(bundle.created_at,true)} 生成）` : '，第一次下载时会现场合并，页数多需要等几秒'}。</p>` : '';
  openDialog(s.name,`${kv([['所属项目',recordLink('project',s.project_id)],['包状态',tag(drawingStatus,s.status)],
    ['图纸数量',`${s.count} 张${s.stamped_count ? ` · 已盖 ${s.stamped_count} 张` : ''}`],
    ['当前处理人',s.current_assignee_id == null ? '—' : recordLink('member',s.current_assignee_id)],
    ['审签流程',esc(flow)],['创建时间',time(s.created_at,true)],['更新时间',time(s.updated_at,true)]])}
    ${controls ? `<div class="detail-actions">${controls}</div>` : ''}${hint}
    ${detail(`包内图纸（${drawings.length}）`,drawings.length ? drawingTable(drawings,true) : empty('包内暂无图纸'))}
    ${detail('流转记录',packageEvents(events))}`,{wide:true});
  deliveryControls(s,true,bundle);
}

function drawingNotes(d,notes){
  const body=dialog.querySelector('.dialog-body');
  if(notes.length){
    const list=document.createElement('ol');
    for(const n of notes){
      const item=document.createElement('li');
      item.textContent=`${editionName(reviewPayload?.versions?.find(v=>v.version===n.version)||n)} · 第 ${n.page} 页 · ${memberName(n.actor_id)}：${n.note}`;
      list.append(item);
    }
    body.append(list);
  }
}

function deliveryControls(obj,isSet,bundle){
  if(obj.stamper_id!==state.user.id)return;
  const base=`${isSet?'sets':'drawings'}/${obj.id}`;
  const token=isSet?{revision:obj.revision}:{version:obj.version};
  const add=(label,fn)=>{const b=document.createElement('button');b.textContent=label;b.className='button compact';dialog.querySelector('.dialog-body').append(b);b.onclick=async()=>{b.disabled=true;try{await fn();}catch(e){showToast(e.message,true);}finally{b.disabled=false;}};};
  const reload=()=>isSet?showPackage(obj):showDrawing(obj);
  if(obj.status==='awaiting_stamp' && (isSet || !obj.set_id)) add('内勤退回',async()=>{
    const note=window.prompt('退回原因');if(!note?.trim())return;
    await api(`${base}/return`,{method:'POST',body:{...token,note}});await reload();
  });
  if(obj.status==='stamped' && (isSet?bundle:obj.has_stamped_pdf)) add('登记打印下发',async()=>{
    const recipient=window.prompt('接收单位或人员');if(!recipient?.trim())return;
    const copies=Number(window.prompt('下发份数','1'));if(!copies)return;
    await api(`${base}/issue`,{method:'POST',body:{...token,recipient,copies,digest:bundle?.sha256}});await reload();
  });
}
/* ---------- 连续翻图：一次打开整包/整项目，向下滑看完全部图纸 ---------- */
const viewer = {items:[], index:0, zoom:1, keysBound:false};
// 从翻图点进详情时不丢位置：详情弹窗会多一个「返回连续翻图」。
let viewerReturn = null;

function byCode(a,b){return String(a.code).localeCompare(String(b.code),'zh-CN',{numeric:true});}

function viewerSheet(d){
  const pages = Number(d.pdf_pages) || 0;
  const ready = d.version > 0 && d.pdf_state === 'ready' && pages > 0;
  const body = ready
    ? Array.from({length:pages},(_,i) => `<img class="viewer-page" loading="lazy" decoding="async"
        src="/api/drawings/${encodeURIComponent(d.id)}/versions/${encodeURIComponent(d.version)}/pages/${i+1}?r=${encodeURIComponent(d.sign_rev || '')}"
        alt="${esc(d.code)} 第 ${i+1} 页" draggable="false">`).join('')
    : `<div class="viewer-missing"><strong>${d.pdf_state === 'failed' ? '预览生成失败' : d.pdf_state === 'pending' || d.pdf_state === 'running' ? '正在转换' : '暂无在线预览'}</strong>
        <span>${d.pdf_state === 'failed' ? '原图已上传。打开详情可查看转换失败原因。' : d.pdf_state === 'pending' || d.pdf_state === 'running' ? '转换完成后刷新本页就能看到。' : 'STEP、SolidWorks、DXF 请下载原图查看。'}</span>${d.pdf_state === 'failed' ? originalDownload(d,d.version) : ''}</div>`;
  return `<section class="viewer-sheet" id="viewer-sheet-${esc(d.id)}" data-drawing="${esc(d.id)}">
    <header class="viewer-sheet-head">
      <div class="grow"><strong class="mono">${esc(d.code)}</strong>
        <span class="subline">${d.title && d.title !== d.code ? `${esc(d.title)} · ` : ''}${d.version?esc(editionName(d)):'—'}${ready ? ` · ${pages} 页` : ''}${d.folder ? ` · ${esc(d.folder)}` : ''}</span></div>
      <div class="viewer-sheet-tags">${tag(drawingStatus,d.status)}<button type="button" class="button compact" data-action="viewer-detail" data-id="${esc(d.id)}">${ready?'审阅与对比':'详情'}</button></div>
    </header>
    <div class="viewer-pages">${body}</div>
  </section>`;
}

function openViewer(items,title,start=0){
  const usable = items.filter(d => d.version > 0);
  if(!usable.length){
    openDialog(title,empty('这里还没有可看的图纸','图纸提交后即可连续翻阅。'));
    return;
  }
  viewer.items = usable;
  viewer.index = Math.min(Math.max(0,start),usable.length - 1);
  viewer.zoom = 1;
  const rail = usable.map((d,i) => `<button type="button" class="viewer-rail-item${i === viewer.index ? ' active' : ''}" data-action="viewer-jump" data-index="${i}">
      <span class="mono">${esc(d.code)}</span><small>${d.pdf_state === 'ready' ? `${Number(d.pdf_pages) || 0} 页 · ` : ''}${(drawingStatus[d.status] || ['', '']) [0]}</small></button>`).join('');
  openDialog(title,`<div class="viewer">
      <div class="viewer-bar">
        <div class="viewer-pos"><strong id="viewer-pos">${viewer.index + 1} / ${usable.length}</strong><span class="subline" id="viewer-current">${esc(usable[viewer.index].code)}</span></div>
        <span class="spacer"></span>
        <button type="button" class="button compact" data-action="viewer-step" data-delta="-1">上一张</button>
        <button type="button" class="button compact" data-action="viewer-step" data-delta="1">下一张</button>
        <button type="button" class="button compact" data-action="viewer-zoom" data-delta="-0.15">缩小</button>
        <button type="button" class="button compact" data-action="viewer-zoom" data-delta="0">适应宽度</button>
        <button type="button" class="button compact" data-action="viewer-zoom" data-delta="0.15">放大</button>
      </div>
      <div class="viewer-main">
        <div class="viewer-stack" id="viewer-stack">${usable.map(viewerSheet).join('')}</div>
        <nav class="viewer-rail" aria-label="图纸清单">${rail}</nav>
      </div>
    </div>`,{wide:true});
  dialog.classList.add('viewer-dialog');
  bindViewer();
  if(viewer.index) viewerGo(viewer.index,false);
}

function bindViewer(){
  const stack = dialog.querySelector('#viewer-stack');
  if(!stack) return;
  const sheets = [...stack.querySelectorAll('.viewer-sheet')];
  const paint = index => {
    viewer.index = index;
    const pos = dialog.querySelector('#viewer-pos');
    const current = dialog.querySelector('#viewer-current');
    if(pos) pos.textContent = `${index + 1} / ${viewer.items.length}`;
    if(current) current.textContent = viewer.items[index].code;
    dialog.querySelectorAll('.viewer-rail-item').forEach((item,i) => item.classList.toggle('active', i === index));
    const active = dialog.querySelector('.viewer-rail-item.active');
    if(active) active.scrollIntoView({block:'nearest'});
  };
  const sync = () => {
    // 用视口中上部做探针：纯按顶部对齐会被容器内边距和粘性标题带偏一张。
    const probe = stack.getBoundingClientRect().top + stack.clientHeight * 0.3;
    let index = 0;
    sheets.forEach((sheet,i) => { if(sheet.getBoundingClientRect().top <= probe) index = i; });
    if(index !== viewer.index) paint(index);
  };
  let frame = 0;
  stack.addEventListener('scroll',() => { if(!frame) frame = requestAnimationFrame(() => { frame = 0; sync(); }); },{passive:true});
  if(!viewer.keysBound){
    viewer.keysBound = true;
    document.addEventListener('keydown',event => {
      if(!dialog.open || !dialog.classList.contains('viewer-dialog')) return;
      if(event.target.closest('input,textarea,select')) return;
      const box = dialog.querySelector('.viewer-stack');
      if(!box) return;
      if(event.key === 'ArrowDown' || event.key === 'PageDown' || event.key === 'j'){ event.preventDefault(); box.scrollBy({top:box.clientHeight * 0.9,behavior:'smooth'}); }
      else if(event.key === 'ArrowUp' || event.key === 'PageUp' || event.key === 'k'){ event.preventDefault(); box.scrollBy({top:-box.clientHeight * 0.9,behavior:'smooth'}); }
      else if(event.key === 'Home'){ event.preventDefault(); box.scrollTo({top:0,behavior:'smooth'}); }
      else if(event.key === 'End'){ event.preventDefault(); box.scrollTo({top:box.scrollHeight,behavior:'smooth'}); }
    });
  }
  paint(viewer.index);
}

function viewerGo(index,smooth=true){
  const stack = dialog.querySelector('#viewer-stack');
  const sheet = stack?.querySelector(`#viewer-sheet-${esc(viewer.items[index]?.id)}`);
  if(sheet) sheet.scrollIntoView({block:'start',behavior:smooth ? 'smooth' : 'auto'});
}

function viewerZoom(delta){
  const stack = dialog.querySelector('#viewer-stack');
  if(!stack) return;
  viewer.zoom = delta === 0 ? 1 : Math.min(2.5,Math.max(0.6,viewer.zoom + delta));
  stack.style.setProperty('--vzoom',viewer.zoom);
  const label = dialog.querySelector('#viewer-zoom-label');
  if(label) label.textContent = `${Math.round(viewer.zoom * 100)}%`;
}

function viewerPackage(id){
  const key = Number(id);
  const s = packageOf(key);
  const items = state.drawings.filter(d => Number(d.set_id) === key).sort(byCode);
  openViewer(items,s?.name || '图纸包');
}
function viewerProject(id){
  const key = Number(id);
  const p = project(key);
  const items = state.drawings.filter(d => Number(d.project_id) === key).sort(byCode);
  openViewer(items,p ? `${p.code} · ${p.name}` : '项目图纸');
}
function viewerList(){
  const f = filters.drawings;
  const items = state.drawings.filter(d => (!f.status || d.status === f.status)
    && (!f.project || String(d.project_id) === f.project)
    && (f.scope === 'all' || drawingMine(d))
    && matches(f.q,d.code,d.title,projectName(d.project_id),d.description)).sort(byCode);
  openViewer(items,'连续翻图');
}

function packageSubmit(s){
  dialogForm('提交审校',
    `<p class="notice">${esc(s.name)} · ${s.count} 张图纸</p>
     ${reviewRouteFields(project(s.project_id))}
     ${area('note','提交说明','',{max:2000})}`,
    {form:'package-submit',id:s.id,version:s.revision,returnTo:'package',commit:'确认提交'});
}function packageDecision(s,decision){
  if(!reviewedPackage || reviewedPackage.id!==s.id) return showPackage(s);
  s=reviewedPackage;
  const approve = decision === 'approve';
  if(approve) return openSigning(s,true);
  dialogForm(approve ? '整包审签通过' : '整包退回修改',
    `<p class="notice">${esc(s.name)} · 共 ${s.count} 张图纸 · ${drawingStatus[s.status][0]}</p>
     <p class="subline">一次操作会同时处理包内 ${s.count} 张图纸，不需要逐张点。</p>
     ${area('note',approve ? '审签意见' : '退回原因','',{required:!approve,max:2000})}`,
    {form:`package-${decision}`,id:s.id,stage:s.status,version:s.revision,returnTo:'package',commit:approve ? '确认整包通过' : '整包退回'});
}
function stampDialog(title,summary,sheets,options,initialPage=1){
  if(!sheets.length)return openDialog(title,empty('当前没有可盖章的图纸页。'));
  if(sheets.some(s=>!(s.pdf_pages>0)))return openDialog(title,empty('部分图纸尚无可用 PDF，请在预览就绪后重新打开。'));
  const pages=sheets.reduce((total,s)=>total+Number(s.pdf_pages),0);
  const modes={configured:'部门默认位置',top_left:'左上角',top_right:'右上角',bottom_left:'左下角',bottom_right:'右下角',custom:'图上选点'};
  const controls=selectField('placement','盖章位置',Object.entries(modes).map(([k,v])=>option(k,v,'configured')).join(''));
  const documents=sheets.length>1?selectField('previewSheet','本次盖章清单 · 选择预览',sheets.map((s,i)=>option(i,`${s.code} · ${s.title} · ${editionName(s)} · ${s.pdf_pages} 页`)).join('')):'';
  dialogForm(title,`<p class="description">${esc(summary)} · 本次盖章 ${sheets.length} 份，共 ${pages} 页</p><div class="form-grid">${controls}${documents}
    ${field('previewPage','预览页码',initialPage,{type:'number',attrs:'min="1" step="1"'})}</div>
    <input type="hidden" name="stampPosition"><p class="subline">所选位置应用到本次全部图纸页。选择四角，或在图上点击双章中心。</p>
    <div class="seal-position-stage"><div class="seal-position-sheet" hidden tabindex="0" role="group" aria-label="图纸盖章位置，可点击或使用方向键微调"><img alt="当前页已审签图纸" draggable="false"><span data-box="date">日期</span><span data-box="seal">受控</span></div></div>
    <p class="subline" data-preview-status role="status"></p><button type="button" class="button compact" data-preview-retry hidden>重新加载预览</button>
    ${area('note','盖章备注（选填）','',{max:2000})}`,{...options,wide:true});
  const form=dialog.querySelector('form'), {placement,previewSheet,previewPage,stampPosition}=form.elements;
  if(options.form==='project-stamp')form.stampVersions=Object.fromEntries(sheets.map(s=>[s.id,s.version]));
  const sheet=form.querySelector('.seal-position-sheet'), status=form.querySelector('[data-preview-status]');
  const retry=form.querySelector('[data-preview-retry]'), submit=form.querySelector('[type="submit"]');
  let layouts=null, center=null, pending;
  function feedback(message,valid){
    status.textContent=message;
    placement.setCustomValidity(valid?'':message);
    submit.disabled=!valid || form.getAttribute('aria-busy')==='true';
  }
  function update(){
    if(!layouts)return;
    const custom=placement.value==='custom', boxes=layouts[placement.value];
    const dx=custom&&center?center.x-.5:0, dy=custom&&center?center.y-.5:0;
    let valid=!!boxes && (!custom || !!center);
    for(const el of sheet.querySelectorAll('[data-box]')){
      el.hidden=!boxes || (custom&&!center);
      if(el.hidden)continue;
      const [x0,y0,x1,y1]=boxes[el.dataset.box];
      if(x0+dx<0 || y0+dy<0 || x1+dx>1 || y1+dy>1)valid=false;
      Object.assign(el.style,{left:`${100*(x0+dx)}%`,top:`${100*(y0+dy)}%`,width:`${100*(x1-x0)}%`,height:`${100*(y1-y0)}%`});
    }
    stampPosition.value=valid?JSON.stringify(custom?center:placement.value):'';
    feedback(valid?(custom?`双章中心距左 ${(center.x*100).toFixed(1)}%，距上 ${(center.y*100).toFixed(1)}%。`:`盖章位置：${modes[placement.value]}`):
      (boxes&&custom&&!center?'请点击图纸选择双章中心。':'双章超出本页范围，请向页内移动或选择其他位置。'),valid);
  }
  async function load(){
    pending?.abort();
    const request=new AbortController();pending=request;
    const drawing=sheets[Number(previewSheet?.value||0)];
    previewPage.max=drawing.pdf_pages;
    const page=previewPage.valueAsNumber;
    sheet.hidden=true;retry.hidden=true;layouts=null;stampPosition.value='';
    if(!Number.isInteger(page)||page<1||page>drawing.pdf_pages)return feedback(`请输入 1 至 ${drawing.pdf_pages} 的页码。`,false);
    feedback('正在载入图纸…',false);
    try{
      const result=await api(`drawings/${drawing.id}/versions/${drawing.version}/stamp-preview/${page}`,{signal:request.signal});
      const image=new Image();image.alt='当前页已审签图纸';image.draggable=false;
      image.src=`data:image/png;base64,${result.image}`;await image.decode();
      if(request!==pending||!form.isConnected)return;
      sheet.querySelector('img').replaceWith(image);layouts=result.layouts;sheet.hidden=false;update();
    }catch(error){
      if(request!==pending||!form.isConnected)return;
      feedback(error.message,false);retry.hidden=false;
    }
  }
  function pick(x,y){
    center={x:Number(Math.min(1,Math.max(0,x)).toFixed(6)),y:Number(Math.min(1,Math.max(0,y)).toFixed(6))};
    placement.value='custom';update();
  }
  sheet.addEventListener('click',event=>{
    const rect=sheet.getBoundingClientRect();pick((event.clientX-rect.left)/rect.width,(event.clientY-rect.top)/rect.height);
  });
  sheet.addEventListener('keydown',event=>{
    const delta={ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1]}[event.key];
    if(!delta)return;
    event.preventDefault();const boxes=layouts?.[placement.value];
    const start=placement.value==='custom'&&center?center:boxes?{
      x:(Math.min(boxes.date[0],boxes.seal[0])+Math.max(boxes.date[2],boxes.seal[2]))/2,
      y:(Math.min(boxes.date[1],boxes.seal[1])+Math.max(boxes.date[3],boxes.seal[3]))/2}: {x:.5,y:.5};
    pick(start.x+delta[0]*.002,start.y+delta[1]*.002);
  });
  placement.addEventListener('change',update);
  previewSheet?.addEventListener('change',()=>{previewPage.value='1';load();});
  previewPage.addEventListener('input',load);retry.addEventListener('click',load);load();
}
function departmentStampPayload(data){
  if(!data.get('stampPosition'))throw new Error('请先确认有效的盖章位置。');
  return {layout:'department-position-v1',position:JSON.parse(data.get('stampPosition')),note:String(data.get('note') || '').trim()};
}
function packageStamp(s){
  if(reviewedPackage?.id!==s.id) return showPackage(s);
  s=reviewedPackage;
  stampDialog('整包盖章',`${s.name} · ${s.count} 张图纸`,s.drawings.filter(d=>d.status==='awaiting_stamp'),
    {form:'package-stamp',id:s.id,version:s.revision,returnTo:'package',commit:`开始整包盖章`});
}
function projectStampTargets(projectId){
  return state.drawings.filter(d=>!d.set_id && d.project_id===projectId && d.status==='awaiting_stamp' && d.can_stamp);
}
function projectStamp(p){
  const ready=projectStampTargets(p.id);
  stampDialog('项目批量盖章',`${p.code} · ${p.name}`,ready,
    {form:'project-stamp',id:p.id,returnTo:'project',commit:`确认盖章 ${ready.length} 份`});
}
function stampProgress(job,label){
  const percent = job.total ? Math.round(job.done / job.total * 100) : 100;
  const running = job.state === 'running' || job.state === 'bundling';
  return `<div class="batch-progress" role="status" aria-live="polite">
    <div class="row between"><strong>${esc(label)}</strong><span class="mono">${percent}%</span></div>
    <span class="progress-track"><span class="progress-fill" style="width:${percent}%"></span></span>
    <p class="subline">已处理 ${job.done} / ${job.total} 张 · 已盖章 ${job.stamped} 张${job.failed.length ? ` · <span class="late">失败 ${job.failed.length} 张</span>` : ''}</p>
    ${running ? `<p class="subline row"><span class="spinner" aria-hidden="true"></span>${job.state === 'bundling' ? '章都盖完了，正在合并整包带章 PDF…' : '正在逐张盖章，请留在这个窗口等它完成。'}</p>` : '<p class="subline">处理完成。</p>'}
  </div>`;
}
function watchStampJob(started, scope){
  const job = started.job;
  openDialog(scope.title || '整包盖章',stampProgress(job,scope.label),{});
  const tick = async () => {
    if(!dialog.open) return;
    let latest;
    try{ latest = await api(`stamp-jobs/${encodeURIComponent(job.id)}`); }
    catch(error){ showToast(error.message,true); return; }
    const box = dialog.querySelector('.dialog-body');
    if(box) box.innerHTML = stampProgress(latest,scope.label);
    if(latest.state === 'running' || latest.state === 'bundling'){ setTimeout(tick,800); return; }
    try{ state = await api('state'); todoBaseline = todoMap(state); render(); }catch(error){ /* 结果照常显示 */ }
    stampFailures = latest.failed;
    const rows = [['范围',esc(scope.label)],['处理图纸',`${latest.done} 张`],['已盖章',`${latest.stamped} 张`]];
    if(latest.stamped && latest.reference) rows.push(['用章流水号',esc(latest.reference)]);
    if(latest.bundle) rows.push(['整包带章 PDF',`<a href="/api/sets/${encodeURIComponent(scope.setId)}/bundle.pdf" download>${esc(latest.bundle.filename)}（${latest.bundle.pages} 页）</a>`]);
    else if(latest.bundle_error) rows.push(['整包带章 PDF',`<span class="late">合并失败：${esc(latest.bundle_error)}</span>`]);
    if(latest.failed.length) rows.push(['需要处理',`${latest.failed.length} 张`]);
    resultDialog({
      tone: latest.state!=='done' ? 'warn' : 'success',
      title: latest.state!=='done' ? '本次盖章或合并未完成' : scope.setId ? '整包盖章完成' : '项目整批盖章完成',
      message: `${latest.stamped ? `${latest.stamped} 张图纸已逐页盖章。` : ''}${latest.bundle ? ' 整包带章 PDF 已生成，可下载打印。' : ''}${latest.bundle_error ? ` 整包 PDF 合并失败：${latest.bundle_error}` : ''}`,
      rows,
      primary: scope.setId ? {label:'查看图纸包',action:'package',id:String(scope.setId)} : {label:'知道了',action:'close'},
      secondary: latest.failed.length ? {label:'看失败清单',action:'stamp-failures'} : {label:'关闭',action:'close'}
    });
  };
  setTimeout(tick,600);
}
async function runPackageStamp(form,data,submitter){
  const id = form.dataset.id;
  const body = departmentStampPayload(data);
  body.revision = Number(form.dataset.version);
  const pack = packageOf(id);
  const label = pack ? pack.name : '项目整批盖章';
  if(submitter){submitter.disabled = true;submitter.textContent = '正在开始…';}
  let started;
  try{ started = await api(`sets/${encodeURIComponent(id)}/stamp`,{method:'POST',body}); }
  finally { if(submitter){submitter.disabled = false;submitter.textContent = '开始整包盖章';} }
  watchStampJob(started,{setId:id,label,title:'整包盖章'});
}
async function runProjectStamp(form,data,submitter){
  const id = form.dataset.id;
  const body = departmentStampPayload(data);
  body.versions=form.stampVersions;
  const p = fromId(state.projects,String(id));
  const label = p ? `${p.code} · ${p.name}` : '项目整批盖章';
  if(submitter){submitter.disabled = true;submitter.textContent = '正在开始…';}
  let started;
  try{ started = await api(`projects/${encodeURIComponent(id)}/stamp`,{method:'POST',body}); }
  finally { if(submitter){submitter.disabled = false;submitter.textContent = '开始盖章';} }
  watchStampJob(started,{setId:null,label,title:'项目整批盖章'});
}
function memberWork(tasks=[],personalTasks=[]){
  const items = [...tasks,...personalTasks].sort((a,b) => Number(!a.due_at)-Number(!b.due_at) || byDue(a,b));
  const linkedTasks = new Set(state.tasks.map(t => t.id));
  const rows = items.map(t => {
    const personal = t.project_id == null;
    const title = !personal && linkedTasks.has(t.id) ? actionText(t.title,'task',t.id) : esc(t.title);
    const source = personal ? '<span class="tag purple">临时任务</span>' : `<span class="tag blue">项目任务</span><span class="subline">${esc(projectName(t.project_id))}</span>`;
    const due = t.due_at ? time(t.due_at) : '无截止日期';
    return `<tr><td class="wrap">${title}${t.description ? `<span class="subline">${esc(t.description)}</span>` : ''}</td><td>${source}</td><td class="${isLate(t) ? 'late' : ''}">${due}${isLate(t) ? '<span class="subline">已逾期</span>' : ''}</td><td class="progress-cell">${progressBar(t,'任务进度')}</td><td>${tag(taskStatus,t.status)}</td></tr>`;
  });
  return detail(`未完成任务（${items.length}）`,rows.length ? table(['任务名称 / 说明','任务类型 / 项目','截止日期','任务进度','状态'],rows,'成员未完成任务') : empty('暂无未完成任务'));
}
async function refreshMemberWork(panel){
  try {
    const result = await api(`members/${encodeURIComponent(panel.dataset.memberWork)}`);
    if(panel.isConnected && dialog.open) panel.innerHTML = memberWork(result.tasks,result.personal_tasks);
  } catch(error){
    if((error.status === 403 || error.status === 404) && panel.isConnected && dialog.open) closeDialog();
    throw error;
  }
}
function renderMember({member:m,projects,tasks,personal_tasks,drawings}){
  const rows = projects?.map(p => `<tr><td><span class="mono secondary">${esc(p.code)}</span><br>${actionText(p.name,'project',p.id)}</td><td class="progress-cell">${progressBar(p)}</td><td>${tag(projectStatus,p.status)}</td><td>${esc(p.open_tasks)}</td><td>${esc(p.open_drawings)}</td></tr>`) || [];
  const stateText = m.active === 0 ? '<span class="tag gray">已停用</span>' : (m.pending ? '<span class="tag amber">账号待开通</span>' : '<span class="tag green">在职</span>');
  const footer = canEditMember(m) ? `${btn('关闭','close')}${btn('编辑成员','edit-member',{id:m.id,icon:'edit'})}${canDeleteMember(m) ? btn('删除成员','delete-member',{id:m.id,icon:'close'}) : ''}` : btn('关闭','close');
  const profile = kv([['用户名',m.pending ? '待开通（后续补充）' : esc(m.username)],['角色',tag(roles,m.role)],['目录分类',esc(memberCategory(m))],['设计专业',esc(m.discipline || '未登记')],['分组',esc(m.team || '—')],['状态',stateText],['直属上级',m.manager_id == null ? '—' : recordLink('member',m.manager_id)]]);
  if(isDeveloper()) return openDialog(m.name,profile,{footer});
  openDialog(m.name,`${profile}<div data-member-work="${esc(m.id)}">${memberWork(tasks,personal_tasks)}</div>${detail('当前负责项目',rows.length ? table(['项目','进度','状态','未完成任务','未完成图纸'],rows,'当前负责项目') : empty('暂无负责项目'))}${detail(`相关图纸（${drawings?.length || 0}）`,drawings?.length ? drawingTable(drawings,true) : empty('暂无相关图纸'))}`,{wide:true,footer});
}
function memberDeleteForm(m){
  dialogForm('删除成员',`<p class="notice">要删除 <strong>${esc(m.name)}</strong>（${esc(m.username)}）吗？<br>名下还有任务或图纸时，只会停用账号并保留历史签字，不会再出现在派发名单里。</p>`,
    {form:'member-delete',id:m.id,commit:'确认删除'});
}
function memberEditForm(m){
  const teams = [...new Set((state.members || []).map(x => x.team).filter(Boolean))].sort();
  const bosses = (state.members || []).filter(x => ['owner','admin','lead'].includes(x.role) && x.active !== 0 && x.id !== m.id);
  const active = m.active === 0 ? '0' : '1';
  const teamOptions = `<datalist id="team-options">${teams.map(t => `<option value="${esc(t)}"></option>`).join('')}</datalist>`;
  const self = m.id === state.user.id;
  const lockRole = self || (m.role === 'owner' && !isDeveloper());
  const roleKeys = directoryRoles();
  if(isDeveloper() && !state.members.some(x => x.role === 'owner' && x.id !== m.id)) roleKeys.unshift('owner');
  const roleField = lockRole
    ? `<div class="field"><label>角色</label><div>${tag(roles,m.role)}</div><small>${m.role === 'owner' ? '超级管理员是唯一的，不能转授也不能降级。' : '不能修改自己的角色。'}</small></div>`
    : selectField('role','角色',roleKeys.map(k => option(k,roles[k][0],m.role)).join(''),true);
  const activeField = self
    ? `<div class="field"><label>账号状态</label><div>${m.pending ? '<span class="tag amber">账号待开通</span>' : '<span class="tag green">在职</span>'}</div><small>不能停用自己的账号。</small></div>`
    : selectField('active','账号状态',option('1','在职',active) + option('0','停用',active));
  const hint = isDeveloper() ? '你可以设置业务角色，超级管理员负责项目批准。' : isOwner()
    ? `你是超级管理员：可以设置一级管理员，也可以调整任何人的分组、直属上级${session.passwordless ? '。' : '和密码。'}`
    : `一级管理员（主任工程师）可以授予二级管理员、调整分组和直属上级；一级管理员本身只能由超级管理员设置${session.passwordless ? '。' : '。'}`;
  const passwordField = session.passwordless ? '' : field('password','重置密码','',{type:'password',attrs:'minlength="10" maxlength="128" autocomplete="new-password"',hint:'不填就不改，10–128 个字符。'});
  const html = `<p class="muted">账号 <strong>${esc(m.username)}</strong> 不能改。${hint}${session.passwordless ? '测试阶段不使用密码，选定账号即可进入。' : ''}</p>
    <div class="form-grid">
      ${field('name','姓名',m.name,{required:true,attrs:'maxlength="40"'})}
      ${field('team','分组',m.team || '',{required:true,attrs:'maxlength="40" list="team-options"',hint:'可以直接改成新名字，等于新建一个分组。'})}${teamOptions}
      ${roleField}
      ${disciplineField(m.discipline)}
      ${selectField('manager_id','直属上级',option('','不设置',m.manager_id ?? '') + peopleOptions(bosses,m.manager_id ?? ''))}
      ${activeField}
      ${passwordField}
    </div>`;
  dialogForm('编辑成员',html,{form:'member-edit',id:m.id,commit:'保存'});
}
function orgTreeView(nodes,hits){
  if(!nodes.length) return empty('暂无可见成员');
  if(!hits.length) return empty('没有匹配的成员');
  const byId = new Map(nodes.map(n=>[n.id,n]));
  const matching = new Set(hits.map(n=>n.id));
  const visible = new Set();
  for(let node of hits){
    while(node && !visible.has(node.id)){
      visible.add(node.id);
      node = byId.get(node.manager_id);
    }
  }
  const row = node => `<div class="org-row${matching.has(node.id) ? '' : ' org-context'}">${avatar(node)}<div class="org-id"><strong>${orgName(node)}</strong><small>${esc(node.team || '未分组')} · ${roles[node.role][0]} · ${esc(node.discipline || memberCategory(node))}${node.active === 0 ? ' · 已停用' : ''}</small></div>${orgStats(node)}</div>`;
  if(directoryView==='专业分类'){
    const filtered = filters.members.q.trim() || filters.members.status;
    return `<div class="discipline-directory">${memberCategories.map((category,index)=>{
      const group=hits.filter(n=>memberCategory(n)===category);
      if(!group.length && (filtered || category==='待确认')) return '';
      return `<section class="discipline-group group-${index}"><h2>${esc(category)}<span>${group.length} 人</span></h2>${group.map(row).join('') || '<p class="op-quiet">暂无成员</p>'}</section>`;
    }).join('')}</div>`;
  }
  return `<div class="directory-branches">${reportingTree(nodes.filter(n=>visible.has(n.id)),row)}</div>`;
}
function orgName(node){
  // 普通成员只能看自己，名字就不做成链接，免得点了报没权限
  return canViewDirectory() ? actionText(node.name,'member',node.id) : esc(node.name);
}
function orgStats(node){
  return `<div class="org-stats">
    <span>未完成 <b>${node.open_tasks}</b>${node.open_personal_tasks ? `（临时 ${node.open_personal_tasks}）` : ''}</span>
    <span>逾期 <b class="${node.late_tasks ? 'late' : ''}">${node.late_tasks}</b></span>
    <span>图纸 <b>${node.open_drawings}</b></span>
    <span class="org-projects">项目 <b>${node.projects}</b></span>
  </div>`;
}

let memberPreview=null;
const previewTrigger='#results-members .org-id [data-action="member"]';
function hideMemberPreview(){
  if(!memberPreview)return;
  clearTimeout(memberPreview.timer);
  memberPreview.request.abort();
  memberPreview.button.removeAttribute('aria-describedby');
  memberPreview.tip.remove();
  memberPreview=null;
}
function positionMemberPreview({button,tip}){
  const rect=button.getBoundingClientRect(), gap=8;
  tip.style.left=`${Math.max(gap,Math.min(rect.left,document.documentElement.clientWidth-tip.offsetWidth-gap))}px`;
  tip.style.top=`${rect.bottom+gap+tip.offsetHeight<=innerHeight?rect.bottom+gap:Math.max(gap,rect.top-tip.offsetHeight-gap)}px`;
}
function showMemberPreview(button){
  if(memberPreview?.button===button)return;
  hideMemberPreview();
  const node=state.org?.nodes.find(n=>String(n.id)===button.dataset.id);
  if(!node || !canViewDirectory() || isDeveloper())return;
  const tip=document.createElement('aside');
  tip.className='member-work-preview';tip.id='member-work-preview';tip.setAttribute('role','tooltip');
  const preview={button,tip,request:new AbortController()};
  memberPreview=preview;
  preview.timer=setTimeout(async()=>{
    if(!button.isConnected)return hideMemberPreview();
    tip.innerHTML=`<strong>${esc(node.name)}的工作量</strong>${orgStats(node)}<div class="preview-tasks"></div>`;
    document.body.append(tip);
    button.setAttribute('aria-describedby',tip.id);
    positionMemberPreview(preview);
    if(!node.open_tasks)return;
    try{
      const work=await api(`members/${node.id}`,{signal:preview.request.signal});
      if(memberPreview!==preview||!button.isConnected)return;
      const tasks=[...work.tasks,...work.personal_tasks].sort((a,b)=>Number(!a.due_at)-Number(!b.due_at)||byDue(a,b)).slice(0,3);
      tip.lastElementChild.innerHTML=tasks.map(t=>`<div><span>${t.project_id==null?'临时 · ':''}${esc(t.title)}</span><b>${Number(t.progress)||0}%</b></div>`).join('');
      positionMemberPreview(preview);
    }catch(error){if(error.name!=='AbortError'&&memberPreview===preview)tip.lastElementChild.textContent='任务明细暂不可用';}
  },200);
}
for(const type of ['pointerover','focusin'])document.addEventListener(type,e=>{
  const button=e.target.closest?.(previewTrigger);
  if(button && e.pointerType!=='touch')showMemberPreview(button);
});
for(const type of ['pointerout','focusout'])document.addEventListener(type,e=>{
  const preview=memberPreview;
  if(preview?.button.contains(e.target)&&!preview.button.contains(e.relatedTarget))hideMemberPreview();
});
window.addEventListener('scroll',()=>{
  if(!memberPreview)return;
  const {button,tip}=memberPreview,rect=button.getBoundingClientRect();
  if(!button.isConnected||rect.bottom<0||rect.top>=innerHeight)hideMemberPreview();
  else if(tip.isConnected)positionMemberPreview(memberPreview);
},true);
window.addEventListener('resize',hideMemberPreview);
document.addEventListener('keydown',e=>{if(e.key==='Escape')hideMemberPreview();});
function memberForm(){
  const roleKeys = directoryRoles();
  const roleSelect = selectField('role','角色',roleKeys.map(k => option(k,roles[k][0],'member')).join(''),true) + disciplineField();
  const passwordField = session.passwordless ? '' : field('password','初始密码','',{type:'password',required:true,attrs:'minlength="10" maxlength="128" autocomplete="new-password"',hint:'10–128 个字符。'});
  dialogForm('新增成员',`<div class="form-grid">${field('name','姓名','',{required:true,attrs:'maxlength="40"'})}${field('username','用户名','',{required:true,attrs:'minlength="2" maxlength="32" pattern="[A-Za-z0-9][A-Za-z0-9_.\\-]{1,31}" autocomplete="off" autocapitalize="none"',hint:'2–32 位英文字母、数字、点、下划线或连字符，以字母或数字开头。'})}${passwordField}${field('team','分组','',{required:true,attrs:'maxlength="40"',hint:'比如「Ehouse电气设计一组」，填新名字就是新建一组。'})}${roleSelect}${selectField('manager_id','直属上级',option('','不设置'))}</div>`,{form:'member',commit:'新增成员'});
  syncManagerOptions(dialog.querySelector('form'));
}
function syncManagerOptions(form){
  const list = form.elements.manager_id;
  const team = form.elements.team.value.trim();
  if(form.elements.discipline) form.elements.discipline.required = form.elements.role.value==='member';
  const selectable = form.elements.role.value === 'member' && team !== '';
  const chosen = list.value;
  const managers = selectable ? state.members.filter(m => m.role === 'lead' && m.team === team) : [];
  list.innerHTML = option('','不设置',chosen)+peopleOptions(managers,chosen);
  list.disabled = !managers.length;
}
const appearanceModes={dark:'深色',light:'浅色',system:'跟随系统'};
const systemDark=window.matchMedia('(prefers-color-scheme: dark)');
function materialLabel(level){return level===0?'通透':level===50?'标准':level===100?'不透明':`${level}%`;}
let appearanceKey, appearanceMode='light', materialLevel=50, lastFrame='';
function syncAppearance(){
  const key=state?.user ? `engineering.appearance.${state.user.id}` : '';
  if(appearanceKey!==key){
    appearanceKey=key; appearanceMode='light';materialLevel=50;
    try{
      const saved=key && localStorage.getItem(key), material=key && localStorage.getItem(key+'.material');
      if(Object.hasOwn(appearanceModes,saved)) appearanceMode=saved;
      if(material && /^\d{1,3}$/.test(material)) materialLevel=Math.min(100,Number(material));
    }catch{/* Session-only on restricted browsers. */}
  }
  const theme=appearanceMode==='system'?(systemDark.matches?'dark':'light'):appearanceMode;
  document.documentElement.dataset.theme=theme;
  document.documentElement.dataset.material=materialLevel===100?'opaque':'glass';
  document.documentElement.style.setProperty('--glass-alpha',String(.55+.0045*materialLevel));
  document.documentElement.style.setProperty('--card-alpha',String(.47+.0042*materialLevel));
  document.querySelector('meta[name="theme-color"]').content=theme==='dark'?'#191a20':'#f6f7f9';
  if(window.pywebview?.api?.window_theme && lastFrame!==theme){
    lastFrame=theme; Promise.resolve(window.pywebview.api.window_theme(theme)).catch(()=>{lastFrame='';});
  }
}
systemDark.addEventListener('change',syncAppearance);
window.addEventListener('pywebviewready',()=>{
  lastFrame='';
  syncAppearance();
  localDesk.bridgeState='pending';
  localDesk.info=null;
  if(localPageActive()) loadLocalProjects();
});
window.addEventListener('storage',e=>{if(e.key===appearanceKey || e.key===appearanceKey+'.material'){appearanceKey=undefined;syncAppearance();if(dialog.querySelector('.appearance-options')) showSettings();}});
function showSettings(){
  openDialog('设置',`<fieldset class="appearance-options"><legend>工作台外观</legend>${Object.entries(appearanceModes).map(([k,label])=>`<label><input type="radio" name="appearance" value="${k}" ${k===appearanceMode?'checked':''}><span class="theme-swatch ${k}" aria-hidden="true"></span>${label}</label>`).join('')}</fieldset><div class="pet-settings-link"><div><strong>桌宠设置</strong><small>外观、安装与显示大小</small></div>${btn('我的桌宠','pet-library',{icon:'chevron'})}</div>`);
  dialog.querySelector('.appearance-options').insertAdjacentHTML('afterend',`<div class="pet-settings-link"><div><strong>首页布局</strong><small>栏目、顺序和显示宽度</small></div>${btn('编辑首页','home-settings',{icon:'settings'})}</div>`);
  dialog.querySelector('.dialog-body').insertAdjacentHTML('beforeend',`<div class="pet-settings-link"><div><strong>个人电子签名</strong><small>${esc(state.user.name)} · 用于图纸审签</small></div>${btn('设置签名','my-signature',{icon:'edit'})}</div>`);
  dialog.querySelector('.appearance-options').onchange=e=>{
    if(!Object.hasOwn(appearanceModes,e.target.value)) return;
    appearanceMode=e.target.value; syncAppearance();
    try{localStorage.setItem(appearanceKey,appearanceMode);}catch{showToast('本次外观已切换，此设备不允许保存设置。',true);}
  };
  dialog.querySelector('.appearance-options').insertAdjacentHTML('afterend',`<div class="material-setting"><label for="material-level">玻璃质感</label><input id="material-level" name="material" type="range" min="0" max="100" value="${materialLevel}" aria-valuetext="${materialLabel(materialLevel)}"><output for="material-level">${materialLabel(materialLevel)}</output></div>`);
  const materialControl=dialog.querySelector('[name=material]');
  materialControl.oninput=()=>{
    materialLevel=materialControl.valueAsNumber;syncAppearance();
    const label=materialLabel(materialLevel);materialControl.setAttribute('aria-valuetext',label);
    dialog.querySelector('.material-setting output').value=label;
  };
  materialControl.onchange=()=>{
    try{localStorage.setItem(appearanceKey+'.material',String(materialLevel));}catch{showToast('当前设备仅保留本次外观设置。');}
  };
  dialog.querySelector('.dialog-body').insertAdjacentHTML('beforeend',`<div class="pet-settings-link"><div><strong>本地项目</strong><small>新建项目的默认储存位置</small></div>${btn('储存位置','local-storage',{icon:'folder'})}</div>`);
}
function showAccount(){
  const u = state.user;
  openDialog('当前账号',`${kv([['姓名',esc(u.name)],['用户名',esc(u.username)],['角色',tag(roles,u.role)],['分组',esc(u.team || '—')]])}${session.passwordless ? '<p class="notice">测试阶段不使用密码，选定账号即可进入；上线前会恢复密码登录。</p>' : ''}${session.demo && session.demoUsers?.length ? detail('切换演示身份',accountList()) : ''}`,{footer:`${session.passwordless ? '' : btn('修改密码','change-password',{icon:'edit'})}${btn('退出登录','logout',{icon:'logout'})}`});
}
function petLibrary(){
  return asyncDetail('我的桌宠',()=>api('pets'),({selected,items})=>{
    const cards = [{slug:'',name:'工作台桌宠'},...items].map(p=>{
      const active = selected === p.slug;
      const art = p.slug ? `<span class="skin-preview" style="background-image:url('/api/pets/${encodeURIComponent(p.slug)}/atlas')"></span>` : '<img class="skin-default" src="/pet-assets/pet-cat.png" alt="">';
      return `<li class="mini-item">${art}<div class="grow"><strong>${esc(p.name)}</strong>${p.author ? `<span class="subline">${esc(p.author)}</span>` : ''}${p.license ? `<small class="subline">${esc(p.license)}</small>` : ''}</div>${btn(active?'使用中':'使用','pet-select',{id:p.slug,disabled:active,compact:true})}</li>`;
    }).join('');
    const install = `<div class="pet-install">${field('source','桌宠 ID 或安装命令','',{attrs:'maxlength="250" placeholder="salary-cat--zuochunjie"'})}<button type="submit" class="button primary">安装到我的桌宠</button></div><div class="detail-actions"><label class="button">从文件夹导入<input type="file" class="pet-folder" webkitdirectory multiple aria-label="导入桌宠文件夹"></label><a class="text-button" href="https://codexpet.top/zh" target="_blank" rel="noopener noreferrer">浏览桌宠目录</a></div>`;
    const sizes=selectField('pet_size','桌宠显示大小',[80,100,125,150].map(n=>option(n,`${n}%`,state.user.pet_size || 100)).join(''));
    openDialog('我的桌宠',`${sizes}<ul class="mini-list skin-list">${cards}</ul>${install}`,{form:'pet-install',footer:btn('返回设置','settings',{icon:'back'})+btn('关闭','close')});
    dialog.querySelector('[name=pet_size]').onchange=async event=>{
      const select=event.target;
      const previous=state.user.pet_size || 100;
      select.disabled=true;
      try{
        const result=await api('pets/size',{method:'POST',body:{size:Number(select.value)}});
        if(select.isConnected) state.user.pet_size=result.size;
        showToast('桌宠显示大小已保存');
      }catch(error){select.value=previous;showToast(error.message,true);}
      finally{select.disabled=false;}
    };
    dialog.querySelector('.pet-folder').onchange = async event=>{
      const input = event.target;
      if(!input.files.length) return;
      const form = input.form;
      input.disabled = true;
      try{
        const files = new Map([...input.files].map(f=>[f.webkitRelativePath.split('/').slice(1).join('/'),f]));
        const manifest = files.get('pet.json');
        if(!manifest || manifest.size > 131072) throw new Error('请选择含有 pet.json 的桌宠文件夹。');
        const meta = JSON.parse(await manifest.text());
        const atlas = files.get(meta.spritesheetPath || 'spritesheet.webp');
        if(!atlas || atlas.size > 16*1024*1024) throw new Error('未找到清单指定的图集，或图集超过 16 MB。');
        const payload = new FormData();
        payload.append('manifest',manifest);payload.append('atlas',atlas);
        if(files.has('submission.json')) payload.append('credit',files.get('submission.json'));
        await api('pets/import',{method:'POST',body:payload});
        if(form.isConnected){showToast('桌宠已导入');await petLibrary();}
      }catch(error){if(form.isConnected) showToast(error.message,true);}
      finally{input.disabled = false;input.value = '';}
    };
  },'pet-library');
}
function passwordForm(){
  dialogForm('修改密码',`<div class="form-grid">${field('current','当前密码','',{type:'password',required:true,attrs:'autocomplete="current-password" maxlength="128"'})}${field('password','新密码','',{type:'password',required:true,attrs:'minlength="10" maxlength="128" autocomplete="new-password"',hint:'10–128 个字符，改完要重新登录。'})}${field('confirm','再输一次新密码','',{type:'password',required:true,attrs:'minlength="10" maxlength="128" autocomplete="new-password"'})}</div>`,{form:'change-password',commit:'确认修改'});
}

function go(page){
  if(location.hash === `#${page}`){render();document.querySelector('#main')?.focus();}
  else location.hash = page;
}
function focusOverviewSection(id){
  if(navPage() !== 'overview'){
    pendingOverviewFocus = id;
    go('overview');
    return;
  }
  document.getElementById(id)?.scrollIntoView({behavior:'smooth',block:'start'});
}
function changeScope(page,scope){
  const switchingDispatch=page==='tasks' && (scope==='dispatch') !== (filters.tasks.scope==='dispatch');
  filters[page].scope = scope;
  if(switchingDispatch){
    Object.assign(filters.tasks,{status:'',project:'',who:'',due:''});
    render();
    if(navPage() === 'overview') document.getElementById('overview-tasks')?.scrollIntoView({behavior:'smooth',block:'start'});
    return;
  }
  document.querySelectorAll(`[data-action="scope"][data-page="${page}"]`).forEach(button => button.setAttribute('aria-pressed',String(button.dataset.id === scope)));
  updateResults(page);
}
function closeDialog(){
  dialogSeq++;
  clearTimeout(reviewTimer);
  detailBack = null;
  if(dialog.open) dialog.close();
}
function fromId(items,id){return items.find(entry => String(entry.id) === id);}
function existing(items,id){const result = fromId(items,id);if(!result) throw new Error('这条记录已不可见，请刷新后重试。');return result;}
// 详情弹窗是从哪儿打开的：图纸包里打开就回包内清单，翻图里打开就回翻图。
let detailBack = null;
function showPinnedVersion(d,version,versions=[]){
  openDialog(`${d.title} · ${editionName(versions.find(v=>v.version===version)||{version})}`,reviewFrame(d.id,version),{wide:true});
  dialog.classList.add('review-dialog');
}
function showDrawing(d,fromViewer=false,expectedVersion=null){
  if(!fromViewer) viewerReturn = null;
  detailBack = fromViewer
    ? (viewerReturn ? {kind:'viewer'} : null)
    : (d?.set_id ? {kind:'package', id:d.set_id} : null);
  const display=payload=>expectedVersion && expectedVersion!==payload.drawing.version
    ? showPinnedVersion(payload.drawing,expectedVersion,payload.versions) : renderDrawing(payload);
  return asyncDetail(d.title,() => api(`drawings/${encodeURIComponent(d.id)}`),display,'drawing',d.id,expectedVersion);
}
function goBack(){
  const back = detailBack;
  if(back?.kind==='drawing')return showDrawing(existing(state.drawings,String(back.id)));
  if(back?.kind === 'viewer' && viewerReturn){
    const saved = viewerReturn;
    viewerReturn = null; detailBack = null;
    return openViewer(saved.items,saved.title,saved.index);
  }
  if(back?.kind === 'package'){
    detailBack = null;
    return showPackage({id:back.id});
  }
  detailBack = null;
  return closeDialog();
}
async function changeAccount(kind,userId,button){
  if(button.disabled) return;
  const controls = [...(dialog.open ? dialog : root).querySelectorAll('button:not([disabled])')];
  controls.forEach(control => control.disabled = true);
  try {
    await api(kind,{method:'POST',body:kind === 'logout' ? {} : {userId}});
    await syncSession();
    resetAccountContext();
    closeDialog();
    render();
    document.querySelector('#main')?.focus();
    showToast(kind === 'logout' ? '已退出登录' : `已切换为 ${session.user.name}`);
  } catch(error){showToast(error.message,true);}
  finally {controls.forEach(control => control.disabled = false);}
}
async function clickAction(button){
  const {action,id,project:selectedProject} = button.dataset;
  if(action.startsWith('home-'))return homeAction(button);
  if(action.startsWith('local-')) return localAction(button,action.slice(6),id);
  if(action.startsWith('board-')){
    if(typeof boardAction==='function') return boardAction(action,id);
    if(action==='board-dispatch') return openDialog('跨组派工',dispatchTable(state.dispatch_requests),{wide:true});
    return showToast('请先重启工作台后台。',true);
  }
  switch(action){
    case 'task-view': case 'task-month': case 'task-clear': case 'task-toggle': return deskTaskAction(button);
    case 'reload': return init();
    case 'refresh': return Promise.all([refreshData(false),checkPageUpdate(true)]);
    case 'desk-search': return searchDeskRecords();
    case 'update-page':
      if(dialog.open || activeUploads || ag.saving || ag.pending || document.querySelector('form[aria-busy="true"]'))
        return showToast('请在当前操作完成后载入新版。');
      return location.reload();
    case 'go-overview': return go('overview');
    case 'ag-pdf': return exportAgreementPdf();
    case 'ag-reload': button.disabled=true;await loadAgreement(ag.pid);if(navPage()==='contracts') render();return;
    case 'general-reload': {
      const frame = document.querySelector('#generalFrame');
      if (frame) { try { frame.contentWindow.location.reload(); } catch (error) { frame.src = frame.src; } }
      return;
    }
    case 'close': return closeDialog();
    case 'account': return showAccount();
    case 'settings': return showSettings();
    case 'my-signature': return editPersonalSignature();
    case 'pet-library': return petLibrary();
    case 'pet-select': {
      button.disabled = true;
      try{
        await api('pets/select',{method:'POST',body:{slug:id}});
        await refreshData(true,true);
        if(button.isConnected){showToast('桌宠已切换');return petLibrary();}
      }finally{button.disabled = false;}
      return;
    }
    case 'logout': return changeAccount('logout',null,button);
    case 'demo-login': return changeAccount('demo-login',session.demoUsers.find(m => String(m.id) === id)?.id,button);
    case 'all-todos': return openDialog('我的待办',miniList(myTodos(),'tasks'),{footer:btn('关闭','close')});
    case 'scope': return changeScope(button.dataset.page || navPage(),id);
    case 'project': return showProject(existing(state.projects,id));
    case 'assignee-files': return showProject(existing(state.projects,selectedProject),Number(id));
    case 'open-drawing': return showDrawing(existing(state.drawings,id));
    case 'open-task': return showTask(existing(state.tasks,id));
    case 'dispatch': return showDispatch(id);
    case 'open-project': return showProject(existing(state.projects,id));
    case 'notice-open': {
      const kind = button.dataset.kind;
      button.closest('.notice-card')?.remove();
      if(kind === 'dispatch') return showDispatch(id);
      if(kind === 'personal') return personalForm(existing(myPersonalTasks(),id));
      return kind === 'task' ? showTask(existing(state.tasks,id))
        : kind === 'set' ? showPackage(existing(packages(),id))
        : showDrawing(existing(state.drawings,id),false,Number(button.dataset.version)||null);
    }
    case 'notice-close': return button.closest('.notice-card')?.remove();
    case 'new-project': return projectForm();
    case 'edit-project': return projectForm(existing(state.projects,id));
    case 'delete-project': return projectDeleteForm(existing(state.projects,id));
    case 'delete-member': return memberDeleteForm(existing(state.members,id));
    case 'edit-member': return memberEditForm(existing(state.members,id));
    case 'change-password': return passwordForm();
    case 'task': return showTask(existing(state.tasks,id));
    case 'wbs-dispatch': {
      const p=project(Number(selectedProject));
      if(!canAssignWbs(p))return;
      wbsUI.ids.clear();
      wbsUI.onlyNew=false;
      closeDialog();
      return go(`projects/matrix/${p.id}`);
    }
    case 'new-task': return taskForm(id ? existing(state.tasks,id) : null,selectedProject);
    case 'new-personal': return personalForm();
    case 'personal': return personalForm(existing(myPersonalTasks(),id));
    case 'drawing': return showDrawing(existing(state.drawings,id),false,Number(button.dataset.version)||null);
    case 'new-drawing': return drawingForm(selectedProject);
    case 'converter-engine': return converterDialog();
    case 'converter-engine-refresh': return converterDialog(true);
    case 'converter-save': return saveConverterEngine(button);
    case 'drawing-batch': return drawingBatch(selectedProject);
    case 'batch-stop': batchState.stop = true; return;
    case 'batch-failures': return openDialog('未入库的文件',`<p class="notice">这些文件没有创建图纸或新版本，需要你确认后单独处理。</p><ul class="failure-list">${batchFailures.map(item => `<li><strong class="wrap">${esc(item.name)}</strong><span class="late">${esc(item.message)}</span></li>`).join('')}</ul>`);
    case 'go-drawings': closeDialog(); return go('projects');
    case 'drawing-reconvert': {
      button.disabled = true;
      try{
        await api(`drawings/${encodeURIComponent(id)}/reconvert`,{method:'POST',body:{}});
        showToast('已重新排入转换队列');
        state = await api('state');
        if(dialog.open) return showDrawing(existing(state.drawings,id));
        render();
      }catch(error){showToast(error.message,true);}
      finally{button.disabled = false;}
      return;
    }
    case 'edit-drawing': return drawingInfoForm(existing(state.drawings,id));
    case 'drawing-submit': return drawingSubmit(existing(state.drawings,id));
    case 'drawing-output': {
      const d=reviewPayload.drawing;
      if(d.id!==Number(id))return showDrawing(existing(state.drawings,id));
      return dialogForm('提交输出文件',`<p class="notice">${esc(d.code)} · ${esc(d.title)} · ${esc(editionName(d))}</p>${reviewRouteFields(project(d.project_id))}`,{form:'drawing-output',id:d.id,version:d.version,returnTo:'drawing',commit:'确认提交'});
    }
    case 'drawing-package-output': {
      const pack=packageOf(id), viewed=reviewPayload?.package;
      if(!pack||viewed?.id!==Number(id))return;
      return packageSubmit({...pack,revision:viewed.revision});
    }
    case 'drawing-return': return drawingDecision(existing(state.drawings,id),'return');
    case 'drawing-signature-position': return openDesignSignaturePositions(existing(state.drawings,id));
    case 'drawing-approve': return drawingDecision(existing(state.drawings,id),'approve');
    case 'drawing-stamp': return drawingStamp(existing(state.drawings,id));
    case 'package': return showPackage(existing(packages(),id));
    case 'review-pack-return': case 'review-pack-approve': case 'review-pack-stamp': {
      const payload=await api(`sets/${encodeURIComponent(id)}`);reviewedPackage={...payload.set,drawings:payload.drawings};
      return button.dataset.action==='review-pack-stamp'?packageStamp(payload.set):packageDecision(payload.set,button.dataset.action==='review-pack-return'?'return':'approve');
    }
    case 'inbox-set': {
      const payload=await api(`sets/${encodeURIComponent(id)}`);
      return payload.drawings.length&&['checking','reviewing','approving'].includes(payload.set.status)?showDrawing(payload.drawings[0]):renderPackage(payload);
    }
    case 'viewer-package': return viewerPackage(id);
    case 'viewer-project': return viewerProject(id);
    case 'viewer-list': return viewerList();
    case 'viewer-step': return viewerGo(Math.min(viewer.items.length - 1,Math.max(0,viewer.index + Number(button.dataset.delta || 0))));
    case 'viewer-jump': return viewerGo(Number(button.dataset.index || 0));
    case 'viewer-zoom': return viewerZoom(Number(button.dataset.delta || 0));
    case 'viewer-detail': {
      // 记住翻到哪一张，详情里可以直接回来
      viewerReturn = {items:viewer.items, index:viewer.index,
                      title:dialog.querySelector('#dialog-title')?.textContent || '连续翻图'};
      return showDrawing(existing(state.drawings,id),true);
    }
    case 'dialog-back': return goBack();
    case 'viewer-back': {
      const back = viewerReturn;
      viewerReturn = null;
      return back ? openViewer(back.items,back.title,back.index) : viewerList();
    }
    case 'package-submit': return packageSubmit(reviewedPackage?.id===Number(id)?reviewedPackage:existing(packages(),id));
    case 'package-approve': return packageDecision(existing(packages(),id),'approve');
    case 'package-return': return packageDecision(existing(packages(),id),'return');
    case 'package-stamp': return packageStamp(existing(packages(),id));
    case 'project-stamp': return projectStamp(existing(state.projects,id));
    case 'stamp-failures': return openDialog('未完成盖章的图纸',`<p class="notice">这些图纸没有盖上章，需要单独处理。</p><ul class="failure-list">${stampFailures.map(item => `<li><strong class="mono">${esc(item.code || ('#' + item.id))}</strong><span class="late">${esc(item.message)}</span></li>`).join('')}</ul>`);
    case 'review-page': {
      if(!reviewPayload || !review.pages) return;
      review.page = Math.min(review.pages,Math.max(1,review.page + Number(button.dataset.delta || 0)));
      return paintReview();
    }
    case 'review-zoom': {
      const delta = Number(button.dataset.delta || 0);
      review.zoom = delta === 0 ? 1 : Math.min(3,Math.max(0.75,review.zoom + delta));
      return paintReview();
    }
    case 'member': {
      const m = existing(state.members,id);
      return asyncDetail(m.name,() => api(`members/${encodeURIComponent(m.id)}`),renderMember,'member',m.id);
    }
    case 'directory-view':
      directoryView = id;
      render();
      document.querySelector('.directory-modes [aria-pressed="true"]')?.focus({preventScroll:true});
      return;
    case 'new-member': return memberForm();
    case 'ag-back': location.hash = 'contracts'; return;
    case 'ag-save':
      await saveAgreement();
      return showToast('协议已保存');
    case 'ag-print': return openAgreementPdf(false);
    case 'ag-pdf': return openAgreementPdf(true);
    case 'ag-file-del': return deleteAgreementFile(Number(id));
  }
}
function fields(data,keys){return Object.fromEntries(keys.map(k => [k,String(data.get(k) || '').trim()]));}
function required(body,...names){if(names.some(name => !body[name])) throw new Error('请填写必填项，不能只输入空格。');}
function formProjectId(id){const p = fromId(state.projects,String(id));if(!p) throw new Error('请选择有效项目。');return p.id;}
function formMemberId(id){return fromId(state.members,String(id))?.id ?? null;}
async function approvalWasCommitted(kind,id,stage){
  const isPackage=kind==='package-approve',collection=isPackage?'sets':'drawings';
  const detail=await api(`${collection}/${encodeURIComponent(id)}`);
  const item=isPackage?detail.set:detail.drawing;
  const action={checking:'checked',reviewing:'reviewed',approving:'approved'}[stage];
  if(!item||!action||item.status===stage)return false;
  const events=detail.events||[];
  let cycleStart=-1;
  for(let i=0;i<events.length;i++){
    const event=events[i];
    if(isPackage ? ['created','restarted','submitted'].includes(event.action)
      : event.action==='submitted'&&Number(event.version)===Number(item.version)) cycleStart=i;
  }
  return events.some((event,index)=>index>cycleStart&&event.action===action
    &&Number(event.actor_id)===Number(state.user.id)
    &&(isPackage||Number(event.version)===Number(item.version)));
}
async function submitForm(form, submitter){
  if(form.getAttribute('aria-busy') === 'true') return;
  const errorBox = form.querySelector('.form-error');
  const data = new FormData(form);
  const {form:kind,id,project:projectId,stage,version} = form.dataset;
  const endpointId = encodeURIComponent(id || '');
  const bodyText = (...keys) => fields(data,keys);
  form.setAttribute('aria-busy','true');
  if(submitter) submitter.disabled = true;
  errorBox.hidden = true;
  let path, method='POST', body, result;
  let upload = null;
  try {
    if(kind === 'drawing-batch') return await runBatchUpload(form,data);
    if(kind === 'package-stamp') return await runPackageStamp(form,data,submitter);
    if(kind === 'project-stamp') return await runProjectStamp(form,data,submitter);
    switch(kind){
      case 'pet-install': {
        const source = String(data.get('source') || '').trim();
        if(!source) throw new Error('请输入桌宠 ID 或安装命令。');
        if(submitter) submitter.textContent = '正在安装…';
        try{await api('pets/install',{method:'POST',body:{source}});}
        finally{if(submitter) submitter.textContent = '安装到我的桌宠';}
        if(form.isConnected){showToast('已安装，请选择使用');return petLibrary();}
        return;
      }
      case 'login': {
        const requestedRoute=/^#(?:tasks|projects(?:\/matrix\/\d+|\/detail\/\d+(?:\/(?:overview|files|plan))?)?)$/.test(location.hash)?location.hash:null;
        body = bodyText('username');
        required(body,'username');
        if(!session.passwordless){
          body.password = data.get('password');
          required(body,'password');
        }
        await api('login',{method,body});
        await syncSession();
        resetAccountContext();
        if(requestedRoute)history.replaceState(null,'',requestedRoute);
        render();
        window.scrollTo(0,0);
        document.querySelector('#main')?.focus({preventScroll:true});
        return;
      }
      case 'project':
        body = bodyText('code','name','description','status','due_at');
        if(body.due_at && !state.overview_prefs) throw new Error('设置项目截止日期前，请先重启工作台后台。');
        for(const key of ['reviewer_id','approver_id','stamper_id'])body[key]=Number(data.get(key))||null;
        required(body,'code','name');
        path = id ? `projects/${endpointId}` : 'projects';
        if(id) method = 'PATCH';
        break;
      case 'project-delete': {
        const confirm = String(data.get('confirm') || '').trim();
        if(!confirm) throw new Error('请输入项目编号确认删除。');
        const payload = await api(`projects/${endpointId}`,{method:'DELETE',body:{confirm}});
        closeDialog();
        state = await api('state');
        if(ag.pid === Number(id)){ ag.pid = null; ag.forms = []; ag.data = {}; }
        render();
        return showToast(`已删除项目「${payload.name}」`);
      }
      case 'member-delete': {
        const payload = await api(`members/${endpointId}`,{method:'DELETE',body:{}});
        closeDialog();
        state = await api('state');
        render();
        return showToast(payload.deleted ? `已删除成员「${payload.name}」` : `「${payload.name}」有历史记录，已停用账号`);
      }
      case 'personal':
        body=bodyText('title','description','due_at');required(body,'title');
        if(id){method='PATCH';body.status=data.get('status');}
        body.progress=body.status==='done'?100:Number(data.get('progress'));
        path=id?`personal-tasks/${endpointId}`:'personal-tasks';break;
      case 'task': {
        const parent = id ? existing(state.tasks,id) : null;
        const assignee_ids = data.getAll('assignee_ids').map(formMemberId).filter(id => id != null);
        if(!assignee_ids.length) throw new Error('请至少选择一位负责人。');
        body = {project_id:formProjectId(parent ? projectId : data.get('project_id')),parent_id:parent?.id ?? null,cc_id:data.get('cc_id'),status:data.get('status')};
        if(body.status==='pending' && !state.overview_prefs) throw new Error('以待开始状态派发前，请先重启工作台后台。');
        if(data.get('dispatch_mode')==='individual'){
          body.assignments=assignee_ids.map(id=>({assignee_id:id,title:data.get(`title_${id}`),description:data.get(`description_${id}`),due_at:data.get(`due_at_${id}`)}));
        }else Object.assign(body,bodyText('title','description','due_at'),{assignee_ids});
        path = 'tasks';
        break;
      }
      case 'dispatch-decision':
        body={decision:submitter?.value,note:String(data.get('note')||'')};
        path=`dispatch-requests/${endpointId}/decision`;
        break;
      case 'dispatch-ack':
        body = {};
        path = `dispatch-requests/${endpointId}/acknowledge`;
        break;
      case 'board-shortcuts':
      case 'board-share':
      case 'board-alarm':
        await saveBoardForm(kind,data);
        closeDialog(); render(); if(kind==='board-alarm')showToast('工作闹钟已预定'); return;
      case 'drawing': {
        body = {...bodyText('code','title','description'),project_id:formProjectId(data.get('project_id')),defer_review:true};
        required(body,'code','title');
        path = 'drawings';
        break;
      }
      case 'drawing-revise':
      case 'drawing-submit': {
        const file = data.get('file');
        if(!file?.name || !file.size) throw new Error('请选择非空文件。');
        if(!/\.(pdf|dwg|dxf|step|stp|sldprt|sldasm|slddrw)$/i.test(file.name)) throw new Error('不支持此文件格式。');
        if(file.size > LIMITS.file) throw new Error(`单个文件不能超过 ${size(LIMITS.file)}。`);
        path = `drawings/${endpointId}/${kind==='drawing-revise'?'revise':'upload'}?version=${encodeURIComponent(version)}`;
        upload = {file,note:String(data.get('note') || '')};
        break;
      }
      case 'drawing-info':
        body = bodyText('code','title','description');
        required(body,'code','title');
        path = `drawings/${endpointId}`;
        method = 'PATCH';
        break;
      case 'drawing-signature-position':
        body = {version:Number(version),...form.signaturePayload()};
        path = `drawings/${endpointId}/signature-positions`;
        break;
      case 'drawing-approve':
      case 'drawing-return':
        body = {...bodyText('note'),decision:kind.endsWith('approve') ? 'approve' : 'return',version:Number(version),stage};
        if(body.decision==='approve') Object.assign(body,form.signaturePayload());
        if(body.decision === 'return') required(body,'note');
        path = `drawings/${endpointId}/decision`;
        break;
      case 'package-submit':
        body = {...bodyText('note'),revision:Number(version),...reviewRouteData(data)};
        path = `sets/${endpointId}/submit`;
        break;
      case 'drawing-output':
        body = {version:Number(version),...reviewRouteData(data)}; path = `drawings/${endpointId}/submit`; break;
      case 'package-approve':
      case 'package-return':
        // 整包审签：一次签名覆盖包内所有图纸，不再逐张点。
        body = {...bodyText('note'),decision:kind.endsWith('approve') ? 'approve' : 'return',stage,revision:Number(version)};
        if(body.decision==='approve') Object.assign(body,form.signaturePayload());
        if(body.decision === 'return') required(body,'note');
        path = `sets/${endpointId}/decision`;
        break;
      case 'drawing-stamp': {
        body = {...departmentStampPayload(data),version:Number(version)};
        path = `drawings/${endpointId}/stamp`;
        break;
      }
      case 'member':
        body = {...bodyText('name','username','role','team','discipline'),manager_id:formMemberId(data.get('manager_id'))};
        required(body,'name','username');
        if(!session.passwordless){
          body.password = data.get('password');
          required(body,'password');
        }
        path = 'members';
        break;
      case 'member-edit': {
        body = {...bodyText('name','team','discipline'),manager_id:formMemberId(data.get('manager_id'))};
        if(data.has('role')) body.role = data.get('role');
        if(data.has('active')) body.active = Number(data.get('active'));
        required(body,'name','team');
        const password = String(data.get('password') || '');
        if(password) body.password = password;
        path = `members/${endpointId}`;
        method = 'PATCH';
        break;
      }
      case 'change-password': {
        body = {current:String(data.get('current') || ''), password:String(data.get('password') || '')};
        required(body,'current','password');
        if(body.password !== String(data.get('confirm') || '')) throw new Error('两次输入的新密码不一致。');
        await api('password',{method:'POST',body});
        await api('logout',{method:'POST',body:{}});
        await syncSession();
        resetAccountContext();
        closeDialog();
        render();
        document.querySelector('#main')?.focus();
        return showToast('密码已修改，请用新密码重新登录。');
      }
    }
    if(upload){
      const label = submitter ? submitter.textContent : '';
      try{
        result = await uploadRaw(path,upload.file,{note:upload.note,onProgress:(loaded,total) => {
          if(submitter) submitter.textContent = `上传中 ${Math.round(loaded / total * 100)}%`;
        }});
      } finally { if(submitter && label) submitter.textContent = label; }
    } else {
      result = await api(path,{method,body});
    }
    const stillHere = form.isConnected && dialog.open;
    try {state = await api('state'); todoBaseline = todoMap(state);}
    catch(error){
      if(stillHere) closeDialog();
      if(['drawing-approve','package-approve'].includes(kind)){
        try{
          if(await approvalWasCommitted(kind,id,stage)){
            showToast(`审签已通过并写入服务器；工作台刷新失败，请点击“同步最新数据”。${error.message}`,true);
            return;
          }
        }catch{/* 保留原有刷新错误，稍后手动同步即可。 */}
      }
      showToast(`操作已保存，刷新工作台失败：${error.message}`,true);
      return;
    }
    render();
    const focusId = id || String(result.id ?? '');
    if(!stillHere || !form.isConnected || !dialog.open){
      showToast({project:'项目已保存',task:'任务已派发','task-status':'任务状态已更新',drawing:'图纸已创建','drawing-info':'图纸信息已保存','drawing-submit':'图纸草稿已保存','drawing-revise':'修订文件已保存','drawing-output':'输出文件已提交','drawing-signature-position':'设计签名位置已补充','drawing-approve':'审签已通过','drawing-return':'图纸已退回','drawing-stamp':'盖章已登记','package-submit':'图纸包已提交审校','package-approve':'整包审签已通过','package-return':'整包已退回',member:'成员已新增','member-edit':'成员已更新'}[kind]);
      return;
    }
    return showOutcome(kind,{focusId,result,stage,created:!id});
  } catch(error){
    if(['drawing-approve','package-approve'].includes(kind)){
      try{
        if(await approvalWasCommitted(kind,id,stage)){
          try{state=await api('state');todoBaseline=todoMap(state);render();}
          catch(refreshError){
            if(form.isConnected&&dialog.open)closeDialog();
            showToast(`审签已通过并写入服务器；工作台刷新失败，请点击“同步最新数据”。${refreshError.message}`,true);
            return;
          }
          if(form.isConnected&&dialog.open)closeDialog();
          showOutcome(kind,{focusId:id,result:{status:'committed'},stage});
          return;
        }
      }catch{/* 若状态核验也失败，仍展示原始提交错误。 */}
    }
    if(!form.isConnected){showToast(error.message,true);return;}
    errorBox.textContent = error.message;
    errorBox.hidden = false;
    errorBox.scrollIntoView({block:'nearest'});
  } finally{
    form.removeAttribute('aria-busy');
    if(submitter) submitter.disabled = false;
  }
}

document.addEventListener('click',async event => {
  const editor=dialog.open&&dialog.querySelector('.markup-frame')?.contentWindow;
  if(editor?.reviewDirty?.() && event.target.closest('button,a')){
    event.preventDefault();if(!await editor.flushReview()||editor.reviewDirty())return;
  }
  const brandLink = event.target.closest('a.brand');
  if(brandLink){
    event.preventDefault();
    closeDialog();
    if(location.hash === '#overview' || !location.hash){render();document.querySelector('#main')?.focus();}
    else location.hash = 'overview';
    return;
  }
  /* 桌面外壳里换个窗口打开 PDF 会跑到系统浏览器去，那边没有登录态；
     所以图纸 PDF 统一在应用内的弹窗里看，下载按钮照旧走浏览器下载。 */
  const fileLink = event.target.closest('a[href^="/api/"]');
  if(fileLink && fileLink.target === '_blank' && !fileLink.hasAttribute('download')){
    event.preventDefault();
    const match=fileLink.pathname.match(/^\/api\/drawings\/(\d+)\/versions\/(\d+)\/pdf$/);
    if(match&&typeof fromId(state.drawings,match[1])?.can_annotate==='boolean')return openReviewWindow(match[1],match[2]);
    openDialog('图纸预览', `<iframe class="pdf-frame" src="${esc(fileLink.getAttribute('href'))}" title="图纸 PDF 预览"></iframe>`,
      {wide:true, footer:`<a class="button" href="${esc(fileLink.getAttribute('href'))}" download>下载这份 PDF</a>${btn('关闭','close')}`});
    return;
  }
  if(fileLink && fileLink.hasAttribute('download') && window.pywebview?.api){
    showToast('正在准备文件，稍后会弹出保存窗口。');
  }
  const button = event.target.closest('[data-action]');
  if(button){
    if(button.closest('form[aria-busy="true"]')) return;
    if(!['drawing','member'].includes(button.dataset.action)) dialogSeq++;
    clickAction(button).catch(error => showToast(error.message,true));
    return;
  }
});
document.addEventListener('submit',event => {
  const form = event.target.closest('form[data-form]');
  if(!form) return;
  event.preventDefault();
  submitForm(form,event.submitter);
});
const handleFilter = event => {
  const target = event.target;
  if(target.form?.dataset.form === 'member' && ['role','team'].includes(target.name)) syncManagerOptions(target.form);
  const key = target.dataset.filter;
  if(!key || !state) return;
  const page = target.dataset.filterPage || navPage();
  filters[page][key] = target.value;
  updateResults(page);
};
document.addEventListener('input',handleFilter);
/* 协议表单：格子改动先记在本地，停手一秒再一起提交算账。 */
document.addEventListener('input',event => {
  const field = event.target.closest('[data-ag-cell]');
  if(!field) return;
  const coord = field.dataset.agCell;
  const value = field.value.trim();
  if(value === '') delete ag.data[coord];
  else ag.data[coord] = value;
  scheduleSave();
});
document.addEventListener('change',event => {
  const field = event.target.closest('[data-ag-cell]');
  if(field){
    const coord = field.dataset.agCell;
    const value = field.value.trim();
    if(value === '') delete ag.data[coord];
    else ag.data[coord] = value;
    scheduleSave();
  }
  if(event.target.matches('[data-ag-project]')){
    ag.pid = Number(event.target.value);
    if(navRoute().rest.length){ loadAgreement(ag.pid).then(() => render()); }
    else { render(); loadAgreement(ag.pid).then(() => render()); }
    return;
  }
  if(event.target.matches('#agFileInput')){
    const file = event.target.files?.[0];
    event.target.value = '';
    if(file) uploadAgreementFile(file);
    return;
  }
  if(event.target.tagName === 'SELECT' && event.target.dataset.filter && filters[navPage()][event.target.dataset.filter] !== event.target.value) handleFilter(event);
});
window.addEventListener('hashchange',() => {
  if(!state) return;
  closeDialog();
  const focusId = navPage() === 'overview' ? pendingOverviewFocus : '';
  pendingOverviewFocus = '';
  render();
  window.scrollTo({top:0,behavior:'instant'});
  document.querySelector('#main')?.focus({preventScroll:true});
  if(focusId) requestAnimationFrame(() => document.getElementById(focusId)?.scrollIntoView({behavior:'smooth',block:'start'}));
});
dialog.addEventListener('cancel',event => {if(dialog.querySelector('form[aria-busy="true"]')||dialog.querySelector('.markup-frame')?.contentWindow?.reviewDirty?.()) event.preventDefault();});
dialog.addEventListener('close',() => {
  if(!dialog.open) document.body.classList.remove('modal-open');
  // A quiet refresh may have landed while the dialog was open; redraw now.
  if(pendingRender && state){pendingRender = false; render();}
});
init();
scheduleRefresh();

// 桌面外壳（托盘 / 桌宠）点“查看”时调用：直接打开对应的任务、图纸包或图纸。
window.focusTodo = function(kind,id){
  if(!state?.user){window.__deskFocus = 'no-user'; return;}
  const key = String(id);
  try{
    if(kind === 'dispatch'){showDispatch(id);window.__deskFocus=`dispatch:${key}`;return;}
    if(kind === 'personal'){personalForm(existing(myPersonalTasks(),key));window.__deskFocus=`personal:${key}`;return;}
    if(kind === 'file'){
      const entry=[...todoMap(state).values()].find(e=>e.kind==='file'&&String(e.item.id)===key);
      if(entry){const f=entry.item;openCardFile(f.project_id,f.id,f.version).catch(err=>showToast(err.message,true));window.__deskFocus=`file:${key}`;return;}
    }
    if(kind === 'task'){
      const task = state.tasks.find(item => String(item.id) === key);
      if(task){ showTask(task); window.__deskFocus = `task:${key}`; return; }
    } else if(kind === 'set'){
      const pack = (typeof packages === 'function' ? packages() : state.sets || []).find(item => String(item.id) === key);
      if(pack){ showPackage(pack); window.__deskFocus = `set:${key}`; return; }
    } else if(kind === 'drawing'){
      const drawing = state.drawings.find(item => String(item.id) === key);
      if(drawing){ showDrawing(drawing); window.__deskFocus = `drawing:${key}`; return; }
    }
  }catch(error){ window.__deskFocus = `error:${error && error.message ? error.message : error}`; }
  window.__deskFocus = `fallback:${kind}:${key}`;
  focusOverviewSection('overview-tasks');
};

// 桌面外壳取状态喂给桌宠：桌宠沿用这里的登录态，不会和主窗各说各话。
window.__deskState = function(){
  if(!state?.user) return 'null';
  return JSON.stringify({
    user: state.user,
    projects: state.projects || [],
    tasks: state.tasks || [],
    personal_tasks: myPersonalTasks(),
    file_reviews: [...todoMap(state).values()].filter(e=>e.kind==='file').map(({item:f})=>({
      id:f.id,project_id:f.project_id,version:f.version,filename:f.filename,stage:f.stage,handler_id:f.handler_id,
    })),
    dispatch_requests: state.dispatch_requests || [],
    overview_prefs: state.overview_prefs || {},
    sets: state.sets || [],
    drawings: state.drawings || [],
  });
};
// 外壳每 8 秒调一次：主窗最小化时页面自己会跳过轮询（document.hidden），
// 但桌宠还等着看有没有新待办，所以由外壳点名要求刷新，忽略隐藏状态。
window.__deskRefresh = function(){
  refreshData(true, true).catch(() => {});
  return '';
};
window.__deskPull = function(){
  return window.__deskState();
};
