"use strict";

const root = document.querySelector('#root');
const dialog = document.querySelector('#dialog');
const toast = document.querySelector('#toast');
const icons = {
  grid:'<rect x="3" y="3" width="7" height="9" rx="1"/><rect x="14" y="3" width="7" height="5" rx="1"/><rect x="14" y="12" width="7" height="9" rx="1"/><rect x="3" y="16" width="7" height="5" rx="1"/>',
  layers:'<path d="m12 2 10 5-10 5L2 7l10-5Zm10 10-10 5-10-5m20 5-10 5-10-5"/>',
  folder:'<path d="M20 20H4a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h4l2 2h10a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2Z"/>',
  task:'<rect width="18" height="18" x="3" y="3" rx="2"/><path d="m9 12 2 2 4-4"/>',
  file:'<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8Z"/><path d="M14 2v6h6m-12 6h8m-8 4h8"/>',
  users:'<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2m20 0v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75"/><circle cx="9" cy="7" r="4"/>',
  clock:'<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  contract:'<rect width="14" height="18" x="5" y="3" rx="2"/><path d="M9 8h6m-6 4h6m-6 4h4"/>',
  package:'<path d="m12 2 9 4.5v11L12 22l-9-4.5v-11L12 2Zm0 20V11m9-4.5L12 11 3 6.5m4.5-2.25 9 4.5"/>',
  plus:'<path d="M12 5v14M5 12h14"/>',
  chevron:'<path d="m9 18 6-6-6-6"/>',
  down:'<path d="m6 9 6 6 6-6"/>',
  menu:'<path d="M4 6h16M4 12h16M4 18h16"/>',
  close:'<path d="m6 6 12 12M6 18 18 6"/>',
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
  overview:['工作概览','grid'], projects:['项目管理','folder'], tasks:['待办任务','task'], drawings:['图纸中心','file'], members:['成员目录','users'],
  attendance:['考勤','clock'], contracts:['协议','contract'], bom:['BOM','package']
};
const projectStatus = {active:['进行中','green'],closed:['已关闭','gray']};
const taskStatus = {pending:['待开始','amber'],progress:['进行中','blue'],done:['已完成','green']};
const drawingStatus = {draft:['草稿','gray'],checking:['待标准化','blue'],reviewing:['待审核','blue'],approving:['待批准','blue'],returned:['待修改','red'],awaiting_stamp:['待盖章','amber'],stamped:['已盖章','green']};
const roles = {admin:['管理员','blue'],lead:['组长','green'],member:['普通成员','gray']};
const actions = {created:'创建图纸',submitted:'提交版本',checked:'标准化通过',reviewed:'审核通过',approved:'批准通过',returned:'退回修改',stamped:'完成盖章',adopted:'并入图纸包'};
const dayFormat = new Intl.DateTimeFormat('zh-CN',{year:'numeric',month:'2-digit',day:'2-digit'});
const timeFormat = new Intl.DateTimeFormat('zh-CN',{year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
const longDayFormat = new Intl.DateTimeFormat('zh-CN',{month:'long',day:'numeric',weekday:'long'});
const filters = {
  overview:{q:'',status:''}, projects:{q:'',status:''}, tasks:{q:'',status:'',project:'',scope:'mine'},
  drawings:{q:'',status:'',project:'',scope:'all'}, members:{q:'',status:''}
};
const progressSteps = [0,20,40,60,80,100];
const POLL_MS = 15000;
let session = {user:null,demo:false,demoUsers:[]};
const LIMITS = {file:200*1024*1024,batch:300};
let state = null;
let initialError = '';
let toastTimer;
let dialogSeq = 0;
let mobileOpen = false;
// Baseline of "things waiting for me" so a refresh only alerts on genuinely new work.
let todoBaseline = new Map();
let pendingRender = false;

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
function isAdmin(){return state?.user.role === 'admin';}
function canProject(){return isAdmin();}
function canRootTask(){return isAdmin();}
function canDraw(){return Boolean(state?.user);}
function byRecent(a,b){return String(b.updated_at || b.created_at).localeCompare(String(a.updated_at || a.created_at));}
function byDue(a,b){return String(a.due_at).localeCompare(String(b.due_at));}
function isLate(task){return task.status !== 'done' && new Date(task.due_at).getTime() < Date.now();}
function time(value,withTime=false){
  const d = new Date(value?.length === 10 ? `${value}T00:00` : value);
  return value && Number.isFinite(d.getTime()) ? `<time datetime="${esc(value)}">${(withTime ? timeFormat : dayFormat).format(d)}</time>` : '—';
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
function activeProjects(){return state.projects.filter(p => p.status !== 'closed');}
function navPage(){const page = location.hash.slice(1);return Object.hasOwn(nav,page) ? page : 'overview';}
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
function uploadRaw(path,file,{note='',folder='',root='',query='',onProgress}={}){
  return new Promise((resolve,reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST',`/api/${path}${query ? `?${query}` : ''}`);
    xhr.setRequestHeader('X-Filename',encodeURIComponent(file.name));
    xhr.setRequestHeader('X-Note',encodeURIComponent(note));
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
  });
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
  for(const task of st.tasks) if(task.assignee_id === st.user.id && task.status !== 'done') map.set(`task:${task.id}`,{kind:'task',item:task});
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
    const isTask = kind === 'task';
    const isPack = kind === 'set';
    const late = isTask && isLate(item);
    const symbol = isTask ? 'task' : isPack ? 'folder' : 'file';
    const detailLine = isTask
      ? `<span class="${late ? 'late' : ''}">${late ? '已逾期 ' : '截止 '}${time(item.due_at,true)}</span>`
      : isPack ? `${item.count} 张图纸 · ${drawingStatus[item.status]?.[0] || ''}` : (drawingStatus[item.status]?.[0] || '');
    card.innerHTML = `<span class="notice-icon ${isTask ? 'blue' : 'amber'}">${icon(symbol)}</span><div class="grow"><strong>新的${isTask ? '任务' : isPack ? '图纸包' : '图纸'}待办</strong><p>${esc(isPack ? item.name : item.title)}</p><small>${esc(projectName(item.project_id))}${detailLine ? ` · ${detailLine}` : ''}</small></div><button type="button" class="button compact primary" data-action="notice-open" data-kind="${kind}" data-id="${esc(item.id)}">查看</button><button type="button" class="button icon compact" data-action="notice-close" aria-label="关闭提醒">${icon('close')}</button>`;
    box.append(card);
  }
  while(box.children.length > 3) box.firstElementChild.remove();
}
function signature(value){return JSON.stringify([value.projects,value.tasks,value.drawings,value.members,value.sets]);}
let refreshing = false;
async function refreshData(quiet=true, force=false){
  if(refreshing || !state?.user) return;
  if(quiet && document.hidden && !force) return;
  refreshing = true;
  const previousTop = document.querySelector('.main')?.scrollTop || 0;
  try {
    const next = await api('state');
    if(!state || next.user.id !== state.user.id) return;
    const nextTodos = todoMap(next);
    const fresh = [...nextTodos].filter(([key]) => !todoBaseline.has(key)).map(([,entry]) => entry);
    todoBaseline = nextTodos;
    const changed = signature(next) !== signature(state);
    // Adopt the new snapshot before notifying so project names resolve correctly.
    state = next;
    if(fresh.length) notifyNew(fresh);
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
function scheduleRefresh(){
  // 15s polling is enough for a shop-floor team and survives sleeping laptops.
  window.setInterval(() => refreshData(true), POLL_MS);
  window.addEventListener('focus', () => refreshData(true));
  document.addEventListener('visibilitychange', () => { if(!document.hidden) refreshData(true); });
  watchChanges();
}
// 实时同步：长轮询 /api/changes，服务器上有人改了数据就马上刷新（失败时退回上面的定时轮询）。
async function watchChanges(){
  let since = -1;
  const refreshSoon = () => { if(refreshing) setTimeout(refreshSoon, 600); else refreshData(true); };
  for(;;){
    try{
      const response = await fetch(`/api/changes?since=${since}`, {cache:'no-store', credentials:'same-origin'});
      if(!response.ok) throw new Error(String(response.status));
      const {version} = await response.json();
      if(since !== -1 && version !== since && state?.user) refreshSoon();
      since = version;
    }catch(error){
      await new Promise(resolve => setTimeout(resolve, 5000));
    }
  }
}
function resetAccountContext(){
  for(const f of Object.values(filters)) Object.assign(f,{q:'',status:''});
  Object.assign(filters.tasks,{project:'',scope:'mine'});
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
function brand(link=false){
  const inner = `<span class="brand-mark">${icon('layers')}</span><span>工程协同台<small>项目与图纸工作台</small></span>`;
  return link ? `<a class="brand" href="#overview" title="回到工作概览" aria-label="回到工作概览">${inner}</a>` : `<div class="brand">${inner}</div>`;
}
function accountList(){
  if(!session.demo || !session.demoUsers?.length) return '';
  return `<div class="account-list">${session.demoUsers.map(m => `<button type="button" class="button" data-action="demo-login" data-id="${esc(m.id)}"${m.id === session.user?.id ? ' disabled' : ''}>${avatar(m)}<span class="grow"><strong>${esc(m.name)}</strong><small class="subline">${esc(m.team || m.username)}</small></span>${tag(roles,m.role)}</button>`).join('')}</div>`;
}
function auth(){
  return `<main class="auth" id="main" tabindex="-1"><section class="auth-card" aria-labelledby="auth-title">${brand()}<h1 id="auth-title">登录工作台</h1>${initialError ? `<p class="notice" role="alert">${esc(initialError)}</p>${btn('重新连接','reload',{icon:'refresh'})}` : `<form data-form="login"><p class="form-error" role="alert" hidden></p>${field('username','用户名','',{required:true,attrs:'autocomplete="username" maxlength="80"'})}${field('password','密码','',{type:'password',required:true,attrs:'autocomplete="current-password"'})}<button type="submit" class="button primary">登录</button></form>${session.demo && session.demoUsers?.length ? `<details open><summary>使用演示身份</summary>${accountList()}</details>` : ''}`}</section></main>`;
}
function render(){
  if(!state?.user){ root.innerHTML = auth(); document.title = '登录 · 工程协同台'; return; }
  const page = navPage();
  const user = state.user;
  const link = (name,preview=false) => `<a class="nav-link" href="#${name}"${page === name ? ' aria-current="page"' : ''}>${icon(nav[name][1])}<span>${nav[name][0]}</span>${preview ? '<span class="muted">预留</span>' : ''}</a>`;
  const content = page === 'overview' ? overview() : ['projects','tasks','drawings','members'].includes(page) ? listPage(page) : extension(page);
  root.innerHTML = `<aside class="sidebar${mobileOpen ? ' open' : ''}" id="sidebar">${brand(true)}<nav aria-label="主导航"><p class="nav-label">协同工作</p>${['overview','projects','tasks','drawings','members'].map(p => link(p)).join('')}<hr><p class="nav-label">预留模块</p>${['attendance','contracts','bom'].map(p => link(p,true)).join('')}</nav><div class="sidebar-footer"><span class="live-dot" aria-hidden="true"></span>${session.demo ? '本机运行 · 演示环境' : '本机运行'}</div></aside><button type="button" class="backdrop${mobileOpen ? ' open' : ''}" aria-label="关闭导航" data-action="mobile-menu" tabindex="-1"></button><div class="shell"><header class="topbar"><div class="row"><button type="button" class="button icon mobile-toggle" aria-label="${mobileOpen ? '关闭导航' : '打开导航'}" aria-controls="sidebar" aria-expanded="${mobileOpen}" data-action="mobile-menu">${icon(mobileOpen ? 'close' : 'menu')}</button><div class="breadcrumb"><span>工程协同</span>${icon('chevron')}<strong>${nav[page][0]}</strong></div></div><div class="row"><button type="button" class="button icon" data-action="refresh" aria-label="同步最新数据" title="同步最新数据">${icon('refresh')}</button><button type="button" class="identity" data-action="account" aria-haspopup="dialog">${avatar(user)}<span><strong>${esc(user.name)}</strong><small>${roles[user.role][0]}</small></span>${icon('down')}</button></div></header><main class="main" id="main" tabindex="-1">${content}</main></div>`;
  document.title = `${nav[page][0]} · 工程协同台`;
}
function searchBar(page, label, statuses, projects=false){
  const f = filters[page];
  return `<div class="bar"><div class="bar-left"><label class="search">${icon('search')}<input type="search" value="${esc(f.q)}" data-filter="q" aria-label="${esc(label)}" placeholder="${esc(label)}"></label>${projects ? `<select class="filter" data-filter="project" aria-label="按项目筛选">${option('','所有项目',f.project)}${state.projects.map(p => option(p.id,`${p.code} · ${p.name}`,f.project)).join('')}</select>` : ''}<select class="filter" data-filter="status" aria-label="${page === 'members' ? '按角色筛选' : '按状态筛选'}">${option('',page === 'members' ? '全部角色' : '全部状态',f.status)}${mapOptions(statuses,f.status)}</select></div><span class="bar-end" id="result-count" role="status" aria-live="polite"></span></div>`;
}
function miniList(items, variant){
  if(!items.length) return empty(variant === 'tasks' ? '暂无未完成任务' : '暂无待处理图纸');
  return `<ul class="mini-list">${items.map(item => {
    const isTask = variant === 'tasks';
    const isPack = !isTask && item.kind === 'set';
    const action = isTask ? 'task' : isPack ? 'package' : 'drawing';
    const label = isPack ? item.name : item.title;
    const subline = isTask
      ? `${esc(projectName(item.project_id))} · <span class="${isLate(item) ? 'late' : ''}">${isLate(item) ? '逾期 ' : ''}${time(item.due_at,true)}</span>`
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
function overview(){
  const mine = state.tasks.filter(t => taskMine(t) && t.status !== 'done').sort(byDue);
  const drawingQueue = [...packages().filter(packageMine).map(s => ({...s,kind:'set'})),
                        ...state.drawings.filter(d => !d.set_id && drawingMine(d))].sort(byRecent);
  const active = state.projects.filter(p => p.status === 'active').length;
  const late = mine.filter(isLate).length;
  const measure = (title,n,subtitle,tone,symbol,target) => `<button type="button" class="stat" data-action="kpi" data-id="${target}"><span class="stat-label">${title}<span class="stat-icon ${tone}">${icon(symbol)}</span></span><span class="stat-number">${n}</span><small>${subtitle}</small></button>`;
  return `${pageHead('工作概览',`${longDayFormat.format(new Date())} · ${state.user.team || roles[state.user.role][0]}`,`${canRootTask() ? btn('派发任务','new-task',{icon:'plus'}) : ''}${canProject() ? btn('新建项目','new-project',{icon:'plus',primary:true}) : canDraw() ? btn('新建图纸','new-drawing',{icon:'plus',primary:true}) : ''}`)}<section class="stats" aria-label="工作指标">${measure('可见项目',state.projects.length,'按当前账号权限统计','blue','folder','projects')}${measure('进行中项目',active,'当前进展正常的项目','green','layers','active')}${measure('我的未完成任务',mine.length,late ? `${late} 项已逾期` : '无逾期任务',late ? 'red' : 'blue','task','tasks')}${measure('我的待处理图纸',drawingQueue.length,'图纸包按包计算','amber','file','drawings')}</section><div class="dashboard-grid"><section class="panel">${panelHead('项目列表','查询当前账号可见项目','<a class="text-button" href="#projects">全部项目 '+icon('arrow')+'</a>')}${searchBar('overview','搜索项目编号、名称',projectStatus)}<div id="results">${results('overview').html}</div></section><div class="dashboard-aside"><section class="panel">${panelHead('我的待办',`${mine.length} 项待完成`,'<button type="button" class="text-button" data-action="kpi" data-id="tasks">查看 '+icon('arrow')+'</button>')}${miniList(mine.slice(0,4),'tasks')}</section><section class="panel">${panelHead('待处理图纸',`${drawingQueue.length} 项待处理`,'<button type="button" class="text-button" data-action="kpi" data-id="drawings">查看 '+icon('arrow')+'</button>')}${miniList(drawingQueue.slice(0,4),'drawings')}</section></div></div>${countInit('overview')}`;
}
function countInit(page){queueMicrotask(() => {const count = document.querySelector('#result-count');if(count && navPage() === page) count.textContent = results(page,false).count;});return '';}
function tabs(page){
  const entries = page === 'tasks' ? [['mine','我负责的'],['open','我的未完成'],['assigned','我派发的'],['all','全部可见']] : [['all','全部图纸'],['mine','待我处理']];
  return `<div class="tabs" role="group" aria-label="视图">${entries.map(([v,t]) => `<button type="button" data-action="scope" data-id="${v}" aria-pressed="${filters[page].scope === v}">${t}</button>`).join('')}</div>`;
}
function conversionBanner(){
  const c = state?.conversion || {};
  const active = (c.pending || 0) + (c.running || 0);
  if(!active) return '';
  return `<div class="convert-banner" role="status"><span class="spinner" aria-hidden="true"></span><div class="grow"><strong>正在转换 ${active} 张图纸的预览</strong><span class="subline">已完成 ${c.ready || 0} 张 · 每批 12 张连续转换，完成后图纸详情里即可审阅</span></div><button type="button" class="text-button" data-action="refresh">刷新进度</button></div>`;
}
function listPage(page){
  const setup = {
    projects:['按项目查看待办和图纸。','搜索项目编号、名称',projectStatus,canProject() ? btn('新建项目','new-project',{icon:'plus',primary:true}) : ''],
    tasks:['按负责人、项目和状态查看任务。','搜索任务名称、项目、负责人',taskStatus,canRootTask() ? btn('派发任务','new-task',{icon:'plus',primary:true}) : ''],
    drawings:['文件夹上传的图纸按「图纸包」整包审签、整包盖章；单张图纸也在这里。','搜索图纸包名称、图号、名称、项目',drawingStatus,`${btn('连续翻图','viewer-list',{icon:'layers'})}${canDraw() ? `${btn('文件夹上传','drawing-batch',{icon:'folder'})}${btn('新建图纸','new-drawing',{icon:'plus',primary:true})}` : ''}`],
    members:['查看成员和团队。','搜索姓名、账号、团队',roles,isAdmin() ? btn('新增成员','new-member',{icon:'plus',primary:true}) : '']
  }[page];
  const scoped = page === 'tasks' || page === 'drawings';
  return `${pageHead(nav[page][0],setup[0],setup[3])}<section class="panel" aria-label="${nav[page][0]}列表">${scoped ? tabs(page) : ''}${searchBar(page,setup[1],setup[2],scoped)}${page === 'drawings' ? conversionBanner() : ''}<div id="results">${results(page).html}</div></section>${countInit(page)}`;
}
function extension(page){
  return `${pageHead(nav[page][0])}<section class="extension">${empty('此模块暂未启用','',btn('返回工作概览','go-overview',{icon:'back'}))}</section>`;
}
function progressBar(p){
  const value = Math.max(0,Math.min(100,Number(p.progress) || 0));
  return `<div class="progress" aria-label="项目进度 ${value}%"><span class="progress-track"><span class="progress-fill${value >= 100 ? ' full' : ''}" style="width:${value}%"></span></span><span class="progress-value">${value}%</span></div>`;
}
function projectTable(items,overviewPage=false){
  const hdr = overviewPage ? ['编号 / 项目','进度','状态',['更新时间','dashboard-date'],['操作','action-col']] : ['项目编号','项目名称','进度','状态','更新时间',['操作','action-col']];
  return table(hdr,items.map(p => `<tr>${overviewPage ? `<td><span class="mono secondary">${esc(p.code)}</span><br>${actionText(p.name,'project',p.id)}</td>` : `<td><span class="mono">${esc(p.code)}</span></td><td>${actionText(p.name,'project',p.id)}</td>`}<td class="progress-cell">${progressBar(p)}</td><td>${tag(projectStatus,p.status)}</td><td${overviewPage ? ' class="dashboard-date"' : ''}>${time(p.updated_at)}</td><td class="action-col">${actionText('详情','project',p.id)}</td></tr>`),'项目列表');
}
function taskTable(items,compact=false){
  const hdr = compact ? ['任务','负责人','截止时间','状态',['操作','action-col']] : ['任务 / 项目','负责人','派发人','截止时间','状态',['操作','action-col']];
  return table(hdr,items.map(t => `<tr><td>${actionText(t.title,'task',t.id)}${!compact ? `<span class="subline">${esc(projectName(t.project_id))}${t.parent_id != null ? ' · 子任务' : ''}</span>` : ''}</td><td class="wrap">${esc(memberName(t.assignee_id))}</td>${compact ? '' : `<td class="wrap">${esc(memberName(t.created_by))}</td>`}<td class="${isLate(t) ? 'late' : ''}">${time(t.due_at,true)}${isLate(t) ? '<span class="subline late">已逾期</span>' : ''}</td><td>${tag(taskStatus,t.status)}</td><td class="action-col">${actionText('详情','task',t.id)}</td></tr>`),'任务列表');
}
function versionCell(d){
  const bits = [];
  if(d.version) bits.push(`<span class="mono">V${esc(d.version)}</span>`);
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
  return table(['姓名 / 账号','角色','团队','直属上级',...(isAdmin() ? [['操作','action-col']] : [])],items.map(m => `<tr><td><div class="row">${avatar(m)}<div>${isAdmin() ? actionText(m.name,'member',m.id) : `<strong class="wrap">${esc(m.name)}</strong>`}<span class="subline">${esc(m.username)}</span></div></div></td><td>${tag(roles,m.role)}</td><td class="wrap">${esc(m.team || '—')}</td><td class="wrap">${m.manager_id == null ? '—' : esc(memberName(m.manager_id))}</td>${isAdmin() ? `<td class="action-col">${actionText('详情','member',m.id)}</td>` : ''}</tr>`),'成员列表');
}
function results(page, includeHtml=true){
  const f = filters[page];
  let items, renderTable, none, extra = '', total = 0;
  if(page === 'projects' || page === 'overview'){
    items = state.projects.filter(p => (!f.status || p.status === f.status) && matches(f.q,p.code,p.name,p.description)).sort(byRecent);
    renderTable = rows => projectTable(page === 'overview' ? rows.slice(0,8) : rows,page === 'overview');
    none = '暂无项目';
  }else if(page === 'tasks'){
    items = state.tasks.filter(t => (!f.status || t.status === f.status) && (!f.project || String(t.project_id) === f.project) && (f.scope === 'all' || (f.scope === 'mine' && taskMine(t)) || (f.scope === 'open' && taskMine(t) && t.status !== 'done') || (f.scope === 'assigned' && t.created_by === state.user.id)) && matches(f.q,t.title,t.description,projectName(t.project_id),memberName(t.assignee_id),memberName(t.created_by))).sort(byDue);
    renderTable = taskTable;
    none = '暂无任务';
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
function updateResults(){
  const page = navPage();
  const result = results(page);
  document.querySelector('#results').innerHTML = result.html;
  document.querySelector('#result-count').textContent = result.count;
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
  if(kind === 'member' && isAdmin() && member(id)) return actionText(memberName(id),kind,id);
  return esc(kind === 'project' ? projectName(id) : memberName(id));
}
function openDialog(title, content, {wide=false, footer='', form='', id=null, projectId=null, version=null, stage=null, back=false}={}){
  const backButton = back ? `<button type="button" class="button icon dialog-back" data-action="dialog-back" aria-label="返回上一级" title="返回上一级">${icon('back')}</button>` : '';
  const heading = `<header class="dialog-head">${backButton}<h2 id="dialog-title" tabindex="-1">${esc(title)}</h2><button type="button" class="button icon" data-action="close" aria-label="关闭" title="关闭"${form ? ' formnovalidate' : ''}>${icon('close')}</button></header>`;
  const body = `<div class="dialog-body">${form ? '<p class="form-error" role="alert" hidden></p>' : ''}${content}</div>`;
  const actions = footer ? `<footer class="dialog-actions">${footer}</footer>` : '';
  dialog.classList.toggle('wide',wide);
  dialog.classList.remove('viewer-dialog');
  dialog.innerHTML = form ? `<form data-form="${form}" data-id="${esc(id)}" data-project="${esc(projectId)}" data-version="${esc(version)}" data-stage="${esc(stage)}">${heading}${body}${actions}</form>` : heading+body+actions;
  if(!dialog.open) dialog.showModal();
  document.body.classList.add('modal-open');
  dialog.scrollTop = 0;
  dialog.querySelector('#dialog-title').focus({preventScroll:true});
}
function dialogForm(title,content,opts){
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
function drawingUploadResult(id,version,filename,restarted){
  const d = fromId(state.drawings,String(id));
  const next = d?.current_assignee_id == null ? null : memberName(d.current_assignee_id);
  resultDialog({
    tone:'success',
    title:`V${version} 上传成功`,
    message:`文件已上传${next ? `，等待 <b>${esc(next)}</b> 标准化` : ''}。${restarted ? '本轮审签已作废，流程从标准化重新开始。' : ''}`,
    rows:[['图纸',drawingLabel(d)],['文件',esc(filename)],['版本',`V${version}`]],
    primary:{label:'查看图纸',action:'open-drawing',id:String(id)},
    secondary:{label:'关闭',action:'close'}
  });
}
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
    rows:[['图纸',drawingLabel(d)],['版本',d ? `V${d.version}` : '']],
    primary:{label:'查看图纸',action:'open-drawing',id:String(id)},
    secondary:{label:'关闭',action:'close'}
  });
}
function drawingStampResult(id,stamped){
  const d = fromId(state.drawings,String(id));
  resultDialog({
    tone:'success',
    title: stamped ? '盖章完成' : '盖章已登记',
    message: stamped ? '电子章已嵌入 PDF，可在图纸详情下载带章文件。' : '该版本没有可嵌入的 PDF，已记录盖章凭据。',
    rows:[['图纸',drawingLabel(d)],['盖章凭据',d?.stamp_reference ? esc(d.stamp_reference) : '']],
    primary:{label:'查看图纸',action:'open-drawing',id:String(id)},
    secondary:{label:'关闭',action:'close'}
  });
}
function taskDispatchResult(ids){
  const tasks = ids.map(item => fromId(state.tasks,String(item))).filter(Boolean);
  if(!tasks.length) return closeDialog();
  const names = [...new Set(tasks.map(task => memberName(task.assignee_id)))];
  resultDialog({
    tone:'success',
    title:'任务已派发',
    message:`已派发给 <b>${esc(names.join('、'))}</b>，共 ${tasks.length} 条。`,
    rows:[['任务',esc(tasks[0].title)],['所属项目',esc(projectName(tasks[0].project_id))],['截止时间',time(tasks[0].due_at,true)]],
    primary:{label:'查看任务',action:'open-task',id:String(tasks[0].id)},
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
    message:`${count} 张图纸已送交 <b>${esc(memberName(s?.checker_id))}</b> 标准化，签一次就覆盖全包。`,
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
      : `包内 ${s?.count || 0} 张已退回 <b>${esc(next || '设计人')}</b>，重新上传后整包从标准化重开。`,
    rows:[['图纸包',esc(s?.name || '')],['图纸数',`${s?.count || 0} 张`]],
    primary:{label:'查看图纸包',action:'package',id:String(id)},
    secondary:{label:'关闭',action:'close'}
  });
}
function showOutcome(kind,info){
  const {focusId,result,filename,stage,priorStatus,created} = info;
  switch(kind){
    case 'drawing-submit': return drawingUploadResult(focusId,result.version,filename,['checking','reviewing','approving'].includes(priorStatus));
    case 'drawing-approve': return drawingDecisionResult(focusId,'approve',stage);
    case 'drawing-return': return drawingDecisionResult(focusId,'return',stage);
    case 'drawing-stamp': return drawingStampResult(focusId,Boolean(result.stamped));
    case 'package-submit': return packageSubmitResult(focusId,Number(result.count) || 0);
    case 'package-approve': return packageDecisionResult(focusId,'approve',stage);
    case 'package-return': return packageDecisionResult(focusId,'return',stage);
    case 'task': return taskDispatchResult(result.ids || [result.id]);
    case 'project': return projectSavedResult(focusId,Boolean(created));
    case 'drawing': return drawingCreatedResult(focusId);
    case 'drawing-info': {
      const d = fromId(state.drawings,focusId);
      return d ? showDrawing(d) : closeDialog();
    }
    case 'member': return memberCreatedResult(focusId);
    case 'task-status': {
      const task = fromId(state.tasks,focusId);
      return task ? showTask(task) : closeDialog();
    }
    default: return closeDialog();
  }
}
function progressPicker(p){
  const value = Number(p.progress) || 0;
  const editable = p.status !== 'closed';
  return `<div class="progress-panel"><div class="progress-panel-head"><strong>项目进度</strong><span class="muted">${editable ? '按 20% 一档更新，项目成员都可直接点击' : '项目已归档，进度不可调整'}</span></div><div class="progress-steps" role="group" aria-label="设置项目进度">${progressSteps.map(v => `<button type="button" class="progress-step${v === value ? ' active' : ''}" data-action="project-progress" data-id="${p.id}" data-value="${v}" aria-pressed="${v === value}"${editable ? '' : ' disabled'}>${v}%</button>`).join('')}</div></div>`;
}
function showProject(p){
  const tasks = state.tasks.filter(t => t.project_id === p.id).sort(byDue);
  const packs = packages().filter(s => s.project_id === p.id).sort(byRecent);
  const drawings = state.drawings.filter(d => d.project_id === p.id && !d.set_id).sort(byRecent);
  const ready = state.drawings.filter(d => d.project_id === p.id && d.status === 'awaiting_stamp' && d.can_stamp);
  const converting = ready.filter(d => d.pdf_state === 'pending' || d.pdf_state === 'running').length;
  const all = state.drawings.filter(d => d.project_id === p.id && d.version > 0);
  const controls = `${canProject() ? btn('编辑项目','edit-project',{icon:'edit',id:p.id}) : ''}${p.status !== 'closed' && canRootTask() ? btn('派发任务','new-task',{icon:'plus',project:p.id}) : ''}${p.status !== 'closed' && canDraw() ? `${btn('文件夹上传','drawing-batch',{icon:'folder',project:p.id})}${btn('新建图纸','new-drawing',{icon:'plus',project:p.id})}` : ''}${all.length ? btn(`连续翻图（${all.length} 张）`,'viewer-project',{id:p.id,icon:'layers'}) : ''}${ready.length ? btn(converting ? `整项目盖章（${ready.length} 张）· 转换中` : `整项目盖章（${ready.length} 张）`,'project-stamp',{id:p.id,icon:'stamp',disabled:!!converting}) : ''}`;
  openDialog(p.name,`${kv([['项目编号',`<span class="mono">${esc(p.code)}</span>`],['状态',tag(projectStatus,p.status)],['进度',progressBar(p)],['创建人',recordLink('member',p.created_by)],['创建时间',time(p.created_at,true)],['更新时间',time(p.updated_at,true)]])}${description(p.description)}${progressPicker(p)}${controls ? `<div class="detail-actions">${controls}</div>` : ''}${detail(`待办任务（${tasks.length}）`,tasks.length ? taskTable(tasks,true) : empty('暂无可见任务'))}${detail(`图纸包（${packs.length}）`,packs.length ? packageTable(packs) : empty('暂无图纸包','文件夹上传的整包图纸会出现在这里。'))}${detail(`单张图纸（${drawings.length}）`,drawings.length ? drawingTable(drawings,true) : empty('暂无可见图纸'))}`,{wide:true});
}
function projectForm(p){
  dialogForm(p ? '编辑项目' : '新建项目',`<div class="form-grid">${field('code','项目编号',p?.code,{required:true,attrs:'maxlength="40"'})}${field('name','项目名称',p?.name,{required:true,attrs:'maxlength="120"'})}${selectField('status','状态',mapOptions(projectStatus,p?.status || 'active'),true)}</div>${area('description','项目说明',p?.description)}`,{form:'project',id:p?.id,returnTo:p ? 'project' : '',commit:p ? '保存修改' : '创建项目'});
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
function showTask(t){
  const descendants = state.tasks.filter(item => item.parent_id === t.id && item.project_id === t.project_id).sort(byDue);
  const controls = `${t.can_update ? btn('更新状态','task-status',{id:t.id,icon:'edit',primary:true}) : ''}${t.can_delegate && t.status !== 'done' ? btn('下派子任务','new-task',{id:t.id,project:t.project_id,icon:'plus'}) : ''}`;
  openDialog(t.title,`${kv([['所属项目',recordLink('project',t.project_id)],['状态',tag(taskStatus,t.status)],['负责人',recordLink('member',t.assignee_id)],['派发人',recordLink('member',t.created_by)],['截止时间',`<span class="${isLate(t) ? 'late' : ''}">${time(t.due_at,true)}${isLate(t) ? ' · 已逾期' : ''}</span>`],['更新时间',time(t.updated_at,true)]])}${description(t.description)}${controls ? `<div class="detail-actions">${controls}</div>` : ''}${detail('派发链',taskChain(t))}${descendants.length ? detail(`直属子任务（${descendants.length}）`,taskTable(descendants,true)) : ''}`,{wide:true});
}
function eligibleAssignees(){
  const order = {lead:0,member:1,admin:2};
  return state.members.slice().sort((a,b) => (order[a.role] - order[b.role]) || (a.id - b.id));
}
function taskForm(parent,selectedProject){
  const projects = activeProjects();
  const people = eligibleAssignees();
  if(!parent && !projects.length){openDialog('派发任务',empty('暂无可用项目',canProject() ? '请先新建项目。' : '',canProject() ? btn('新建项目','new-project',{icon:'plus',primary:true}) : ''));return;}
  if(!people.length){openDialog('下派子任务',empty('暂无可选负责人','当前账号没有可下派任务的成员。'));return;}
  const selection = parent ? `<div class="notice">${esc(projectName(parent.project_id))} · 父任务：${esc(parent.title)}</div>` : selectField('project_id','所属项目',option('','请选择项目',selectedProject)+projects.map(p => option(p.id,`${p.code} · ${p.name}`,selectedProject)).join(''),true);
  const assignees = `<fieldset class="field"><legend>负责人 <span class="muted" aria-hidden="true">*</span></legend><div class="assignees">${people.map(m => `<label><input type="checkbox" name="assignee_ids" value="${esc(m.id)}"><span>${esc(m.name)} <small>· ${esc(m.team || roles[m.role][0])}</small></span></label>`).join('')}</div><small>可选择多人，每人收到一项独立任务；不限本组，可跨专业派发。</small></fieldset>`;
  dialogForm(parent ? '下派子任务' : '派发任务',`${selection}${field('title','任务名称','',{required:true,attrs:'maxlength="160"'})}${area('description','任务说明')}${field('due_at','截止时间','',{type:'datetime-local',required:true,attrs:`step="60"${parent ? ` max="${esc(parent.due_at)}"` : ''}`,hint:parent ? '不得晚于上级任务截止时间。' : ''})}${assignees}`,{form:'task',id:parent?.id,projectId:parent?.project_id,returnTo:parent ? 'task' : '',commit:'派发任务'});
}
function taskStatusForm(t){
  dialogForm('更新任务状态',`<p class="description" style="margin:0 0 12px">${esc(t.title)}</p>${selectField('status','新状态',mapOptions(taskStatus,t.status),true)}`,{form:'task-status',id:t.id,returnTo:'task',commit:'更新状态'});
}
const review = {id:null,version:0,page:1,pages:0,zoom:1,mode:false,x:0.82,y:0.86,size:0.16,stamped:false};
let reviewTimer = null;
let reviewPayload = null;
function syncReview(d,preview,phase){
  if(review.id !== d.id){
    review.id = d.id; review.zoom = 1; review.mode = false;
    review.x = 0.82; review.y = 0.86; review.size = 0.16; review.page = 1;
  }
  review.version = preview ? preview.version : (phase?.version || d.version || 0);
  review.pages = preview ? preview.pages : 0;
  review.stamped = Boolean(preview?.stamped);
  if(!d.can_stamp) review.mode = false;
  if(review.stamped && d.stamp_page != null) review.page = d.stamp_page + 1;
  review.page = review.pages ? Math.min(review.pages,Math.max(1,review.page)) : 1;
}
function reviewUrl(d,suffix){return `/api/drawings/${encodeURIComponent(d.id)}/versions/${encodeURIComponent(review.version)}/${suffix}`;}
function reviewHtml(d,preview,phase){
  const state = phase?.state || 'none';
  if(!preview && (state === 'pending' || state === 'running')){
    return `<div class="review-loading" role="status"><span class="spinner" aria-hidden="true"></span><span>正在把 DWG 转成 PDF 预览…<br><small>首次转换需要启动 CAD，约 10–30 秒；可以先去处理别的事，完成后此处会自动刷新。</small></span></div>`;
  }
  if(!preview && state === 'failed'){
    return `<div class="review-empty"><strong>预览生成失败</strong><p>${esc(phase.error || 'CAD 未能输出 PDF。')}</p><p>原图仍可下载，审签流程不受影响；处理好弹窗或图纸后，点上方「重新转换」即可，不必重新上传。</p></div>`;
  }
  if(!preview){
    return `<div class="review-empty"><strong>此格式暂无在线预览</strong><p>目前 DWG 会自动转成 PDF、PDF 直接显示；STEP、SolidWorks、DXF 请下载原图查看。</p></div>`;
  }
  const fixed = review.stamped && d.stamp_page != null && review.page === d.stamp_page + 1;
  const seal = fixed
    ? `<img class="seal-ghost" src="/api/seal.png" alt="已嵌入的印章" style="--cx:${Number(d.stamp_x)};--cy:${Number(d.stamp_y)};--seal:${Number(d.stamp_size)}">`
    : review.mode ? `<img class="seal-ghost" src="/api/seal.png" alt="待放置的印章" style="--cx:${review.x};--cy:${review.y};--seal:${review.size}">` : '';
  const bar = `<div class="review-bar">
    <button type="button" class="button compact" data-action="review-page" data-delta="-1"${review.page <= 1 ? ' disabled' : ''}>上一页</button>
    <span class="page-count">第 ${review.page} / ${review.pages} 页</span>
    <button type="button" class="button compact" data-action="review-page" data-delta="1"${review.page >= review.pages ? ' disabled' : ''}>下一页</button>
    <span class="spacer"></span>
    <button type="button" class="button compact" data-action="review-zoom" data-delta="-0.25"${review.zoom <= 1 ? ' disabled' : ''}>缩小</button>
    <button type="button" class="button compact" data-action="review-zoom" data-delta="0.25"${review.zoom >= 3 ? ' disabled' : ''}>放大</button>
    <button type="button" class="button compact" data-action="review-zoom" data-delta="0">适应宽度</button>
    <a class="button compact" href="${reviewUrl(d,'pdf')}" target="_blank" rel="noopener">新窗口打开 PDF</a>
    ${d.can_stamp && review.version === d.version ? `<button type="button" class="button compact ${review.mode ? '' : 'primary'}" data-action="review-stamp" data-id="${esc(d.id)}">${review.mode ? '退出盖章定位' : '盖章定位'}</button>` : ''}
  </div>`;
  const stampBar = review.mode && d.can_stamp ? `<div class="review-stampbar">
    <span>在第 ${review.page} 页点击或拖拽放置印章</span>
    <button type="button" class="button compact" data-action="review-resize" data-delta="-0.02">缩小印章</button>
    <span>${Math.round(review.size * 100)}%</span>
    <button type="button" class="button compact" data-action="review-resize" data-delta="0.02">放大印章</button>
    <button type="button" class="button compact" data-action="review-reset">回右下角</button>
    <button type="button" class="button primary compact" data-action="drawing-stamp" data-id="${esc(d.id)}">确认盖章</button>
  </div>` : '';
  return `${bar}${stampBar}<div class="review-stage"><div class="review-page${review.mode ? ' stamping' : ''}" style="--zoom:${review.zoom}"><img class="page" src="/api/drawings/${encodeURIComponent(d.id)}/versions/${encodeURIComponent(review.version)}/pages/${review.page}?r=${encodeURIComponent(preview.signRev || '')}" alt="${esc(d.title)} 第 ${review.page} 页" draggable="false">${seal}</div></div>`;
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
  if(!review.mode || !page) return;
  const place = event => {
    const rect = page.getBoundingClientRect();
    if(!rect.width || !rect.height) return;
    const halfX = review.size / 2;
    const halfY = halfX * rect.width / rect.height;
    const x = Math.min(1 - halfX,Math.max(halfX,(event.clientX - rect.left) / rect.width));
    const y = Math.min(1 - halfY,Math.max(halfY,(event.clientY - rect.top) / rect.height));
    review.x = x; review.y = y;
    const ghost = page.querySelector('.seal-ghost');
    if(ghost){ghost.style.setProperty('--cx',x.toFixed(4));ghost.style.setProperty('--cy',y.toFixed(4));}
  };
  let dragging = false;
  stage.addEventListener('pointerdown',event => {
    if(event.button !== 0) return;
    event.preventDefault(); dragging = true; stage.dataset.drag = '1';
    try{stage.setPointerCapture(event.pointerId);}catch{}
    place(event);
  });
  stage.addEventListener('pointermove',event => {if(dragging) place(event);});
  const stop = event => {dragging = false; delete stage.dataset.drag; try{stage.releasePointerCapture(event.pointerId);}catch{}};
  stage.addEventListener('pointerup',stop);
  stage.addEventListener('pointercancel',stop);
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
  reviewTimer = setTimeout(async () => {
    if(!dialog.open || review.id !== id) return;
    try {
      const payload = await api(`drawings/${encodeURIComponent(id)}`);
      if(!dialog.open || review.id !== id) return;
      const body = dialog.querySelector('.dialog-body');
      const top = body ? body.scrollTop : 0;
      renderDrawing(payload);
      const next = dialog.querySelector('.dialog-body');
      if(next) next.scrollTop = top;
    } catch(error){ /* 保持弹窗可用，下次操作会重新拉取 */ }
  },2500);
}
function drawingWorkflow(d){
  const step = {draft:'draft',returned:'draft',checking:'checking',reviewing:'reviewing',approving:'approving',awaiting_stamp:'awaiting_stamp',stamped:'awaiting_stamp'}[d.status];
  const stages = [['draft','设计',d.author_id],['checking','标准化',d.checker_id],['reviewing','审核',d.reviewer_id],...(d.approver_id == null ? [] : [['approving','批准',d.approver_id]]),['awaiting_stamp','盖章',d.stamper_id]];
  return `<ol class="workflow" aria-label="图纸流程">${stages.map(([status,label,id]) => `<li${step === status && d.status !== 'stamped' ? ' class="current" aria-current="step"' : ''}><strong>${label}</strong><small>${esc(memberName(id))}</small></li>`).join('')}</ol>`;
}
function drawingEvents(events){
  return events?.length ? `<ol class="timeline">${events.slice().reverse().map(e => `<li><strong>${actions[e.action] || '处理图纸'}</strong> <small class="muted">${e.version ? `V${esc(e.version)} · ` : ''}${esc(memberName(e.actor_id))} · ${time(e.created_at,true)}</small>${description(e.note)}</li>`).join('')}</ol>` : empty('暂无流转记录');
}
function versionPreview(d,v){
  if(v.pdf_state === 'ready' && v.has_pdf) return `<a class="text-button" href="/api/drawings/${encodeURIComponent(d.id)}/versions/${encodeURIComponent(v.version)}/pdf" target="_blank" rel="noopener">打开 PDF</a>`;
  if(v.pdf_state === 'pending' || v.pdf_state === 'running') return '<span class="muted">转换中…</span>';
  if(v.pdf_state === 'failed') return `<span class="late" title="${esc(v.pdf_error || '')}">转换失败</span>`;
  return '<span class="muted">—</span>';
}
function drawingVersions(d,versions){
  if(!versions?.length) return empty('暂无已提交版本');
  const rows = versions.slice().sort((a,b) => b.version-a.version).map(v => `<tr><td class="mono">V${esc(v.version)}</td><td class="wrap">${esc(v.filename)}<span class="subline">${size(v.size)}</span></td><td>${esc(memberName(v.submitted_by))}<span class="subline">${time(v.submitted_at,true)}</span></td><td>${versionPreview(d,v)}</td><td class="action-col"><a class="button compact" href="/api/drawings/${encodeURIComponent(d.id)}/versions/${encodeURIComponent(v.version)}/file" download>${icon('download')}原图</a></td></tr>`);
  return table(['版本','文件','提交信息','预览',['操作','action-col']],rows,'图纸版本');
}
function renderDrawing({drawing:d,events,versions,preview,preview_state,package:pkg,signatures=[]}){
  const cached = fromId(state.drawings,d.id);
  if(cached) Object.assign(cached,d);
  reviewPayload = {drawing:d,events,versions,preview,preview_state,package:pkg};
  syncReview(d,preview,preview_state);
  const stampedPdf = d.has_stamped_pdf ? `<a class="button" href="/api/drawings/${encodeURIComponent(d.id)}/stamped.pdf" download>${icon('download')}带章 PDF</a>` : '';
  const upload = d.can_submit
    ? btn(d.version ? '提交新版本' : '上传图纸','drawing-submit',{id:d.id,icon:'upload',primary:true})
    : d.can_reupload ? btn('上传新版本','drawing-submit',{id:d.id,icon:'upload'}) : '';
  const retry = preview_state?.state === 'failed' ? btn('重新转换','drawing-reconvert',{id:d.id,icon:'refresh'}) : '';
  const edit = d.can_edit ? btn('改图号/名称','edit-drawing',{id:d.id,icon:'edit'}) : '';
  const controls = `${viewerReturn ? btn('返回连续翻图','viewer-back',{icon:'back'}) : ''}${upload}${retry}${edit}${d.can_decide ? `${btn('退回修改','drawing-return',{id:d.id})}${btn('审签通过','drawing-approve',{id:d.id,primary:true})}` : ''}${d.can_stamp ? btn('登记盖章','drawing-stamp',{id:d.id,icon:'stamp',primary:true}) : ''}${stampedPdf}`;
  const packageNote = pkg ? `<p class="notice">这张图属于图纸包「${esc(pkg.name)}」，审签与盖章在图纸包里整包完成。</p>` : '';
  // 标题栏签名：审签到谁，谁的名字就落在图框对应的格子里。
  const signatureMap = new Map((signatures || []).map(item => [item.role,item]));
  const signRows = [['design','设计'],['check','标准化'],['review','审核'],['approve','批准']].map(([role,label]) => {
    const hit = signatureMap.get(role);
    return `<tr><td>${label}</td><td>${hit ? `<strong>${esc(hit.name)}</strong>` : '<span class="muted">未签</span>'}</td><td>${hit ? time(hit.created_at,true) : '—'}</td></tr>`;
  });
  const signNote = pkg ? '整包审签时，主任工程师的名字会一次落到包内每张图纸的同一栏。' : '审签通过后名字自动签进标题栏对应格子，预览与下载都是签好名的 PDF。';
  openDialog(d.title,`${kv([['图纸编号',`<span class="mono">${esc(d.code)}</span>`],['所属项目',recordLink('project',d.project_id)],...(pkg ? [['所属图纸包',actionText(pkg.name,'package',pkg.id)]] : []),...(d.folder ? [['来源目录',esc(d.folder)]] : []),['当前状态',tag(drawingStatus,d.status)],['当前版本',d.version ? `V${esc(d.version)}` : '未提交'],['当前处理人',d.current_assignee_id == null ? '—' : recordLink('member',d.current_assignee_id)],['更新时间',time(d.updated_at,true)],...(d.stamp_reference ? [['盖章凭据',esc(d.stamp_reference)]] : []),...(d.has_stamped_pdf ? [['印章位置',`第 ${Number(d.stamp_page) + 1} 页`]] : [])])}${description(d.description)}${controls ? `<div class="detail-actions">${controls}</div>` : ''}${packageNote}${detail('图纸审阅',reviewHtml(d,preview,preview_state))}${detail('标题栏签名',`${table(['签字栏','签名','时间'],signRows,'标题栏签名')}<p class="subline">${signNote}</p>`)}${detail(d.approver_id == null ? '三级审签 · 独立盖章' : '四级审签 · 独立盖章',drawingWorkflow(d))}${detail('版本与文件',drawingVersions(d,versions))}${detail('流转记录',drawingEvents(events))}`,{wide:true,back:Boolean(detailBack)});
  bindReview();
  if(preview_state && (preview_state.state === 'pending' || preview_state.state === 'running')) schedulePreview(d.id);
}
async function asyncDetail(title, load, renderView, retry, id){
  const seq = ++dialogSeq;
  openDialog(title,'<div class="row" role="status"><span class="spinner" aria-hidden="true"></span>正在加载…</div>');
  try {
    const payload = await load();
    if(dialog.open && seq === dialogSeq) renderView(payload);
  } catch(error){
    if(dialog.open && seq === dialogSeq) openDialog(title,`<p class="form-error" role="alert">${esc(error.message)}</p>${btn('重试',retry,{id,icon:'refresh'})}`);
  }
}
function drawingForm(selectedProject){
  const projects = activeProjects();
  if(!projects.length){openDialog('新建图纸',empty('暂无可用项目',canProject() ? '请先新建项目。' : '',canProject() ? btn('新建项目','new-project',{icon:'plus',primary:true}) : ''));return;}
  const reviewers = state.members.filter(m => m.id !== state.user.id);
  if(reviewers.length < 2 || state.members.length === 0){openDialog('新建图纸',empty('缺少可选审签人','设计、标准化与审核至少需要三名不同人员。'));return;}
  dialogForm('新建图纸',`${selectField('project_id','所属项目',option('','请选择项目',selectedProject)+projects.map(p => option(p.id,`${p.code} · ${p.name}`,selectedProject)).join(''),true)}<div class="form-grid">${field('code','图纸编号','',{required:true,attrs:'maxlength="64"'})}${field('title','图纸名称','',{required:true,attrs:'maxlength="120"'})}</div>${area('description','图纸说明')}<p class="notice">当前账号为设计人。设计、标准化、审核、批准须分别由不同人员担任；盖章人可兼任。</p><div class="form-grid">${selectField('checker_id','标准化员',option('','请选择')+peopleOptions(reviewers),true)}${selectField('reviewer_id','审核人',option('','请选择')+peopleOptions(reviewers),true)}${selectField('approver_id','批准人',option('','不设置 · 三级审签')+peopleOptions(reviewers))}${selectField('stamper_id','盖章人',option('','请选择')+peopleOptions(state.members),true)}</div>`,{form:'drawing',commit:'创建图纸'});
}
function drawingSubmit(d){
  const restart = d.can_reupload && !d.can_submit
    ? `<p class="notice" role="alert">当前版本正在审签（${esc(drawingStatus[d.status]?.[0] || '审签中')}）。上传新版本会作废本轮审签，流程从标准化重新开始。</p>`
    : '';
  dialogForm(d.version ? '提交新版本' : '上传图纸',`${restart}${field('file','图纸文件','',{type:'file',required:true,attrs:'accept=".pdf,.dwg,.dxf,.step,.stp,.sldprt,.sldasm,.slddrw"',hint:`PDF、DWG、DXF、STEP/STP 或 SolidWorks 文件，单个最大 ${size(LIMITS.file)}。`})}${area('note','提交说明','',{max:2000})}`,{form:'drawing-submit',id:d.id,returnTo:'drawing',commit:'上传并提交审签'});
}

// A folder drop can hold hundreds of sheets, so the reviewers are chosen once
function drawingInfoForm(d){
  dialogForm('修改图纸信息',`<div class="form-grid">${field('code','图纸编号',d.code,{required:true,attrs:'maxlength="64"'})}${field('title','图纸名称',d.title,{required:true,attrs:'maxlength="120"'})}</div>${area('description','图纸说明',d.description)}<p class="notice">文件夹上传时图号取文件名，可以在这里改成正式图号。已盖章的图纸不可修改。</p>`,{form:'drawing-info',id:d.id,returnTo:'drawing',commit:'保存修改'});
}

// 整个文件夹＝一个图纸包：包内所有图纸一起审校、一起盖章。
function drawingBatch(selectedProject){
  const projects = activeProjects();
  if(!projects.length){openDialog('文件夹上传',empty('暂无可用项目','请先新建或打开一个进行中的项目。',canProject() ? btn('新建项目','new-project',{icon:'plus',primary:true}) : ''));return;}
  const reviewers = state.members.filter(m => m.id !== state.user.id);
  if(reviewers.length < 2){openDialog('文件夹上传',empty('缺少可选审签人','设计、标准化与审核至少需要三名不同人员。'));return;}
  dialogForm('文件夹上传',`${selectField('project_id','上传到项目',option('','请选择项目',selectedProject)+projects.map(p => option(p.id,`${p.code} · ${p.name}`,selectedProject)).join(''),true)}
    <div class="form-grid">${selectField('checker_id','标准化员',option('','请选择')+peopleOptions(reviewers),true)}${selectField('reviewer_id','审核人',option('','请选择')+peopleOptions(reviewers),true)}${selectField('approver_id','批准人',option('','不设置 · 三级审签')+peopleOptions(reviewers))}${selectField('stamper_id','盖章人',option('','请选择')+peopleOptions(state.members),true)}</div>
    <label class="drop-zone" id="folder-zone"><input type="file" name="files" webkitdirectory directory multiple accept=".dwg,.dxf,.pdf,.step,.stp,.sldprt,.sldasm,.slddrw"><span class="drop-icon" aria-hidden="true">${icon('folder')}</span><strong class="drop-title">选择图纸文件夹</strong><span class="drop-hint">选一个文件夹，里面的图纸整包上传、整包审校</span></label>
    <div id="folder-summary" class="folder-summary" hidden></div>
    <p class="notice">选中的文件夹会成为这个项目的<b>一个图纸包</b>：包内所有图纸一起标准化、一起审核、一起盖章，主任工程师只需在包上签一次。图号取文件名，可上传后单独改。上传完成后整包自动送交标准化员，不用再一张张提交。重复上传同一个文件夹是正常用法：内容没变的自动跳过，你自己建立的图自动升版本并整包重开审签，别人的图和已盖章的包不动。</p>`,{form:'drawing-batch',commit:'开始上传'});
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
  const people = {
    checker_id: formMemberId(data.get('checker_id')),
    reviewer_id: formMemberId(data.get('reviewer_id')),
    approver_id: formMemberId(data.get('approver_id')),
    stamper_id: formMemberId(data.get('stamper_id'))
  };
  if(!files.length) throw new Error('请选择一个包含图纸的文件夹。');
  if(people.checker_id == null || people.reviewer_id == null || people.stamper_id == null) throw new Error('请选择标准化、审核和盖章人。');
  const distinct = [state.user.id,people.checker_id,people.reviewer_id,...(people.approver_id == null ? [] : [people.approver_id])];
  if(new Set(distinct).size !== distinct.length) throw new Error('设计、标准化、审核和批准须分别由不同人员担任。');
  if(files.length > LIMITS.batch) throw new Error(`一次最多 ${LIMITS.batch} 个文件，当前选中 ${files.length} 个，请分几次上传。`);
  const tooBig = files.filter(f => f.size > LIMITS.file);
  if(tooBig.length) throw new Error(`${tooBig[0].name} 超过 ${size(LIMITS.file)}，请先在 CAD 中清理后单独上传。`);
  // 顶层文件夹名就是包名；子目录仍作为来源目录记在图纸上。
  const root = (files[0].webkitRelativePath || '').split('/')[0] || '';

  const query = new URLSearchParams({project:String(project_id),checker:String(people.checker_id),
    reviewer:String(people.reviewer_id),approver:String(people.approver_id ?? ''),stamper:String(people.stamper_id)
    }).toString();
  const body = dialog.querySelector('.dialog-body');
  const tallies = {created:0,versioned:0,unchanged:0,skipped:0,failed:0};
  const failures = [];
  let restarted = 0, queued = 0, setId = null, submitError = '';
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
      if(result.restarted) restarted += 1;
      if(result.set_id) setId = result.set_id;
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
  let submitted = 0;
  if(setId && !stopped && touched){
    // 整包提交：一次把整个文件夹送给标准化员，而不是留下 100 张草稿。
    try { submitted = (await api(`sets/${encodeURIComponent(setId)}/submit`,{method:'POST',body:{}})).count; }
    catch(error){ submitError = error.message; }
  }
  batchFailures = failures;
  try { state = await api('state'); todoBaseline = todoMap(state); } catch(error){ /* 结果弹窗照常显示 */ }
  render();
  const pack = setId ? packageOf(setId) : null;
  const rows = [['图纸包',pack ? esc(pack.name) : '—'],['新建图纸',`${tallies.created} 张`],['新增版本',`${tallies.versioned} 张`],['内容未变化',`${tallies.unchanged} 张`],['跳过',`${tallies.skipped} 张`]];
  if(restarted) rows.push(['其中重开审签',`${restarted} 张`]);
  if(submitted) rows.push(['整包已提交',`${submitted} 张待标准化`]);
  if(failures.length) rows.push(['需要你确认',`${failures.length} 个文件`]);
  resultDialog({
    tone: tallies.failed || tallies.skipped || submitError ? 'warn' : 'success',
    title: stopped ? `已停止，处理了 ${index - 1} / ${files.length}` : '文件夹上传完成',
    message: `${stopped ? '后面的文件没有上传；已上传的部分已入库，补完后再在图纸包里点「提交审校」。' : submitted ? `整包 ${submitted} 张图纸已提交审校，标准化员签一次就覆盖全包。` : submitError ? `图纸已上传，但整包提交失败：${esc(submitError)}` : touched ? '文件已上传。' : '没有需要更新的文件。'}${queued ? ` ${queued} 张已进入转换队列，转换完成后图纸详情里就能审阅。` : ''}`,
    rows,
    primary: pack ? {label:'查看图纸包',action:'package',id:String(pack.id)} : {label:'查看图纸',action:'go-drawings'},
    secondary: failures.length ? {label:'看跳过与失败',action:'batch-failures'} : {label:'关闭',action:'close'}
  });
}
function drawingDecision(d,decision){
  const approve = decision === 'approve';
  dialogForm(approve ? '审签通过' : '退回修改',`<p class="notice">${esc(d.title)} · V${esc(d.version)} · ${drawingStatus[d.status][0]}</p>${area('note',approve ? '审签意见' : '退回原因','',{required:!approve,max:2000})}`,{form:`drawing-${decision}`,id:d.id,version:d.version,stage:d.status,returnTo:'drawing',commit:approve ? '确认通过' : '退回修改'});
}
function drawingStamp(d){
  const embed = review.id === d.id && review.pages > 0 && review.version === d.version;
  const position = embed
    ? `<input type="hidden" name="page" value="${review.page - 1}"><input type="hidden" name="x" value="${review.x}"><input type="hidden" name="y" value="${review.y}"><input type="hidden" name="size" value="${review.size}"><p class="notice">印章将嵌入第 ${review.page} 页，大小约 ${Math.round(review.size * 100)}% 页宽。想换位置就关掉本窗口，在审阅区拖拽后重试。</p>`
    : `<p class="notice">此版本没有可嵌入的 PDF，将只登记盖章凭据。</p>`;
  dialogForm('登记盖章',`<p class="description" style="margin:0 0 12px">${esc(d.title)} · V${esc(d.version)}</p>${position}${field('reference','盖章凭据','',{required:true,attrs:'maxlength="120"',hint:'盖章记录编号或其他可追溯凭据。'})}${area('note','盖章说明','',{max:2000})}`,{form:'drawing-stamp',id:d.id,version:d.version,returnTo:'drawing',commit:embed ? '确认盖章' : '确认登记'});
}
/* ---------- 图纸包：整包审签、整包盖章 ---------- */
const packageActions = {created:'建立图纸包',submitted:'整包提交审校',checked:'整包标准化通过',reviewed:'整包审核通过',approved:'整包批准通过',returned:'整包退回修改',restarted:'重新上传，整包重开审签',stamped:'整包盖章完成'};
let stampFailures = [];
function showPackage(s){return asyncDetail(s.name || '图纸包',() => api(`sets/${encodeURIComponent(s.id)}`),renderPackage,'package',s.id);}
function packageEvents(events){
  return events?.length ? `<ol class="timeline">${events.slice().reverse().map(e => `<li><strong>${packageActions[e.action] || '处理图纸包'}</strong> <small class="muted">${esc(memberName(e.actor_id))} · ${time(e.created_at,true)}</small>${description(e.note)}</li>`).join('')}</ol>` : empty('暂无流转记录');
}
function renderPackage({set:s,drawings,events,bundle=null}){
  const cached = packageOf(s.id);
  if(cached) Object.assign(cached,s);
  const flow = [['设计',s.author_id],['标准化',s.checker_id],['审核',s.reviewer_id],
                ...(s.approver_id == null ? [] : [['批准',s.approver_id]]),['盖章',s.stamper_id]]
    .map(([label,id]) => `${label} ${memberName(id)}`).join(' · ');
  const sealed = s.stamped_count > 0;
  const bundleButton = sealed
    ? `<a class="button" href="/api/sets/${encodeURIComponent(s.id)}/bundle.pdf" download>${icon('download')}整包带章 PDF${bundle ? `（${bundle.pages} 页）` : ''}</a>`
    : '';
  const controls = [
    btn(`连续翻图（${s.count} 张）`,'viewer-package',{id:s.id,icon:'layers'}),
    s.can_submit ? btn(s.status === 'draft' ? '提交审校' : '重新提交审校','package-submit',{id:s.id,icon:'upload',primary:true}) : '',
    s.can_decide ? btn('退回整包','package-return',{id:s.id}) : '',
    s.can_decide ? btn('整包审签通过','package-approve',{id:s.id,primary:true}) : '',
    s.can_stamp ? btn(s.converting_count ? `整包盖章（${s.count} 张）· 转换中` : `整包盖章（${s.count} 张）`,'package-stamp',{id:s.id,icon:'stamp',primary:true,disabled:!!s.converting_count}) : '',
    bundleButton
  ].filter(Boolean).join('');
  const hint = s.can_upload && s.status !== 'stamped'
    ? '<p class="notice">要补图或改图，回到图纸列表重新选择同一个文件夹上传即可：同名内容自动升版本，并整包重开审签。</p>'
    : s.converting_count
      ? `<p class="notice">包内还有 ${s.converting_count} 张正在转换，转完才能整包盖章（否则这几张只有凭据、没有章）。转换完成后刷新即可。</p>`
      : sealed
        ? `<p class="notice">整包带章 PDF 是按图号顺序合并的一份文件，带封面，可直接打印或存档${bundle ? `（${bundle.pages} 页 · ${size(bundle.size)} · ${time(bundle.created_at,true)} 生成）` : '，第一次下载时会现场合并，页数多需要等几秒'}。</p>` : '';
  openDialog(s.name,`${kv([['所属项目',recordLink('project',s.project_id)],['包状态',tag(drawingStatus,s.status)],
    ['图纸数量',`${s.count} 张${s.stamped_count ? ` · 已盖 ${s.stamped_count} 张` : ''}`],
    ['当前处理人',s.current_assignee_id == null ? '—' : recordLink('member',s.current_assignee_id)],
    ['审签流程',esc(flow)],['创建时间',time(s.created_at,true)],['更新时间',time(s.updated_at,true)]])}
    ${controls ? `<div class="detail-actions">${controls}</div>` : ''}${hint}
    ${detail(`包内图纸（${drawings.length}）`,drawings.length ? drawingTable(drawings,true) : empty('包内暂无图纸'))}
    ${detail('流转记录',packageEvents(events))}`,{wide:true});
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
        <span>${d.pdf_state === 'failed' ? '在详情里点「重新转换」即可重试，不用重新上传。' : d.pdf_state === 'pending' || d.pdf_state === 'running' ? '转换完成后刷新本页就能看到。' : 'STEP、SolidWorks、DXF 请下载原图查看。'}</span></div>`;
  return `<section class="viewer-sheet" id="viewer-sheet-${esc(d.id)}" data-drawing="${esc(d.id)}">
    <header class="viewer-sheet-head">
      <div class="grow"><strong class="mono">${esc(d.code)}</strong>
        <span class="subline">${d.title && d.title !== d.code ? `${esc(d.title)} · ` : ''}V${esc(d.version || '—')}${ready ? ` · ${pages} 页` : ''}${d.folder ? ` · ${esc(d.folder)}` : ''}</span></div>
      <div class="viewer-sheet-tags">${tag(drawingStatus,d.status)}<button type="button" class="button compact" data-action="viewer-detail" data-id="${esc(d.id)}">详情</button></div>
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
     <p class="subline">整包送交 ${esc(memberName(s.checker_id))} 标准化；标准化员签一次就覆盖全包。</p>
     ${area('note','提交说明','',{max:2000})}`,
    {form:'package-submit',id:s.id,returnTo:'package',commit:'确认提交'});
}function packageDecision(s,decision){
  const approve = decision === 'approve';
  dialogForm(approve ? '整包审签通过' : '整包退回修改',
    `<p class="notice">${esc(s.name)} · 共 ${s.count} 张图纸 · ${drawingStatus[s.status][0]}</p>
     <p class="subline">一次操作会同时处理包内 ${s.count} 张图纸，不需要逐张点。</p>
     ${area('note',approve ? '审签意见' : '退回原因','',{required:!approve,max:2000})}`,
    {form:`package-${decision}`,id:s.id,stage:s.status,returnTo:'package',commit:approve ? '确认整包通过' : '整包退回'});
}
function stampReference(){
  const d = new Date();
  return `电子章-${d.getFullYear()}${String(d.getMonth() + 1).padStart(2,'0')}${String(d.getDate()).padStart(2,'0')}`;
}
// 印章位置：默认右下角（标题栏），也可以自己点一个位置。
const stampZone = {mode:'corner', x:0.82, y:0.86, size:0.18};
function stampPool(scope){
  return state.drawings.filter(d => d.pdf_state === 'ready' && Number(d.pdf_pages) > 0 &&
    (scope.setId ? String(d.set_id) === String(scope.setId) : Number(d.project_id) === Number(scope.projectId)))
    .sort((a,b) => String(a.code).localeCompare(String(b.code),'zh-CN',{numeric:true}));
}
function stampPicker(scope){
  const pick = stampPool(scope)[0];
  if(!pick) return '<p class="notice">这个范围暂时没有可预览的 PDF，印章只能固定在每页右下角。</p>';
  return `<div class="stamp-picker" id="stamp-picker" data-id="${esc(pick.id)}" data-version="${esc(pick.version)}">
    <div class="review-stage stamp-stage"><div class="review-page stamping">
      <img class="page" src="/api/drawings/${encodeURIComponent(pick.id)}/versions/${encodeURIComponent(pick.version)}/pages/1?r=${encodeURIComponent(pick.sign_rev || '')}" alt="盖章位置预览" draggable="false">
      <img class="seal-ghost" src="/api/seal.png" alt="印章预览" style="--cx:${stampZone.x};--cy:${stampZone.y};--seal:${stampZone.size}">
    </div></div>
    <p class="subline">点一下就把章放到那里，整包按同一个相对位置盖。不同图幅（A2/A3）的相对位置一样，纸上会差几毫米。</p>
  </div>`;
}
function stampFields(scope={}){
  const hasPreview = stampPool(scope).length > 0;
  const custom = stampZone.mode === 'custom';
  return `${field('reference','盖章凭据',stampReference(),{required:true,attrs:'maxlength="120"',hint:'会记到每张图纸的盖章记录里。'})}
    <div class="form-grid">${selectField('pages','盖章页码',option('all','每页都盖（推荐）','all')+option('first','只盖第 1 页')+option('last','只盖最后一页'))}${selectField('size','印章大小',option('0.14','小 14% 页宽')+option('0.18','标准 18%','0.18')+option('0.22','大 22%'))}</div>
    <fieldset class="field"><legend>盖章区域</legend>
      <div class="stamp-modes">
        <label class="stamp-mode"><input type="radio" name="zone" value="corner"${custom ? '' : ' checked'}${hasPreview ? '' : ' disabled'}> 固定右下角（标题栏）</label>
        <label class="stamp-mode"><input type="radio" name="zone" value="custom"${custom ? ' checked' : ''}${hasPreview ? '' : ' disabled'}> 自定义位置${hasPreview ? '' : '（暂无可预览图纸）'}</label>
      </div>
    </fieldset>
    <div id="stamp-picker-wrap"${custom ? '' : ' hidden'}>${stampPicker(scope)}</div>
    ${area('note','盖章说明','',{max:2000})}
    <p class="notice">章盖在 PDF 上，签审人的名字已经在同一份文件里；固定位置会落在每页右下角的标题栏上。</p>`;
}
function bindStampPicker(){
  const wrap = dialog.querySelector('#stamp-picker-wrap');
  const radios = [...dialog.querySelectorAll('input[name="zone"]')];
  const size = dialog.querySelector('select[name="size"]');
  if(size){
    stampZone.size = Number(size.value) || stampZone.size;
    size.addEventListener('change',() => {
      stampZone.size = Number(size.value) || stampZone.size;
      const ghost = dialog.querySelector('#stamp-picker .seal-ghost');
      if(ghost) ghost.style.setProperty('--seal',stampZone.size);
    });
  }
  radios.forEach(radio => radio.addEventListener('change',() => {
    stampZone.mode = radios.find(item => item.checked)?.value || 'corner';
    if(wrap) wrap.hidden = stampZone.mode !== 'custom';
  }));
  const picker = dialog.querySelector('#stamp-picker');
  if(!picker) return;
  const stage = picker.querySelector('.review-stage');
  const page = picker.querySelector('.review-page');
  const ghost = picker.querySelector('.seal-ghost');
  const measure = () => {
    if(!stage.clientWidth) return;
    const style = getComputedStyle(stage);
    page.style.setProperty('--stage-w',`${Math.max(180, Math.round(stage.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight)))}px`);
    page.style.setProperty('--stage-h',`${Math.max(140, Math.round(stage.clientHeight - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom)))}px`);
  };
  measure();
  // 刚从隐藏切到显示时尺寸还是 0，等选中自定义位置后再量一次。
  radios.forEach(radio => radio.addEventListener('change',() => { if(!wrap.hidden) setTimeout(measure,0); }));
  const img = picker.querySelector('img.page');
  if(img) img.addEventListener('load',measure,{once:true});
  const place = event => {
    const rect = page.getBoundingClientRect();
    if(!rect.width || !rect.height) return;
    const halfX = stampZone.size / 2;
    const halfY = halfX * rect.width / rect.height;
    stampZone.x = Math.min(1 - halfX,Math.max(halfX,(event.clientX - rect.left) / rect.width));
    stampZone.y = Math.min(1 - halfY,Math.max(halfY,(event.clientY - rect.top) / rect.height));
    if(ghost){
      ghost.style.setProperty('--cx',stampZone.x.toFixed(4));
      ghost.style.setProperty('--cy',stampZone.y.toFixed(4));
    }
  };
  let dragging = false;
  stage.addEventListener('pointerdown',event => {
    if(event.button !== 0 || stampZone.mode !== 'custom') return;
    event.preventDefault(); dragging = true;
    try{stage.setPointerCapture(event.pointerId);}catch{}
    place(event);
  });
  stage.addEventListener('pointermove',event => {if(dragging) place(event);});
  const stop = () => {dragging = false;};
  stage.addEventListener('pointerup',stop);
  stage.addEventListener('pointercancel',stop);
}
function stampZonePayload(){
  return stampZone.mode === 'custom'
    ? {x:Number(stampZone.x.toFixed(4)), y:Number(stampZone.y.toFixed(4))}
    : {x:0.82, y:0.86};
}
function packageStamp(s){
  stampZone.mode = 'corner'; stampZone.x = 0.82; stampZone.y = 0.86;
  dialogForm('整包盖章',
    `<p class="notice">${esc(s.name)} · ${s.count} 张图纸</p>
     <p class="subline">这一包已全部审签通过，${s.count} 张一次盖完，不用逐张打开。</p>${stampFields({setId:s.id})}`,
    {form:'package-stamp',id:s.id,returnTo:'package',commit:`开始整包盖章`});
  bindStampPicker();
}
function projectStamp(p){
  stampZone.mode = 'corner'; stampZone.x = 0.82; stampZone.y = 0.86;
  const ready = state.drawings.filter(d => d.project_id === p.id && d.status === 'awaiting_stamp' && d.can_stamp);
  dialogForm('项目整批盖章',
    `<p class="notice">${esc(p.code)} · ${esc(p.name)} · ${ready.length} 张待盖章</p>
     <p class="subline">本项目里已经审签通过、等待盖章的图纸会一次盖完；还在审签中的不受影响。</p>${stampFields({projectId:p.id})}`,
    {form:'project-stamp',id:p.id,returnTo:'project',commit:`开始盖章 ${ready.length} 张`});
  bindStampPicker();
}
function stampProgress(job,label){
  const percent = job.total ? Math.round(job.done / job.total * 100) : 100;
  const running = job.state === 'running' || job.state === 'bundling';
  return `<div class="batch-progress" role="status" aria-live="polite">
    <div class="row between"><strong>${esc(label)}</strong><span class="mono">${percent}%</span></div>
    <span class="progress-track"><span class="progress-fill" style="width:${percent}%"></span></span>
    <p class="subline">已处理 ${job.done} / ${job.total} 张 · 嵌入印章 ${job.stamped} 张 · 仅登记 ${job.registered} 张${job.failed.length ? ` · <span class="late">失败 ${job.failed.length} 张</span>` : ''}</p>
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
    const rows = [['范围',esc(scope.label)],['处理图纸',`${latest.done} 张`],['嵌入印章',`${latest.stamped} 张`],['仅登记凭据',`${latest.registered} 张`]];
    if(latest.bundle) rows.push(['整包带章 PDF',`<a href="/api/sets/${encodeURIComponent(scope.setId)}/bundle.pdf" download>${esc(latest.bundle.filename)}（${latest.bundle.pages} 页）</a>`]);
    else if(latest.bundle_error) rows.push(['整包带章 PDF',`<span class="late">合并失败：${esc(latest.bundle_error)}</span>`]);
    if(latest.failed.length) rows.push(['需要处理',`${latest.failed.length} 张`]);
    resultDialog({
      tone: latest.failed.length ? 'warn' : 'success',
      title: latest.failed.length ? '盖章完成，有图纸需要处理' : scope.setId ? '整包盖章完成' : '项目整批盖章完成',
      message: `${latest.stamped ? `电子章已嵌入 ${latest.stamped} 张图纸的 PDF，可在图纸详情下载带章文件。` : ''}${latest.registered ? ` ${latest.registered} 张没有可嵌入的 PDF，已登记盖章凭据。` : ''}${latest.bundle ? ' 整包带章 PDF 已生成，打印和存档用这一份。' : ''}${latest.bundle_error ? ` 整包 PDF 合并失败：${latest.bundle_error}` : ''}`,
      rows,
      primary: scope.setId ? {label:'查看图纸包',action:'package',id:String(scope.setId)} : {label:'知道了',action:'close'},
      secondary: latest.failed.length ? {label:'看失败清单',action:'stamp-failures'} : {label:'关闭',action:'close'}
    });
  };
  setTimeout(tick,600);
}
async function runPackageStamp(form,data,submitter){
  const id = form.dataset.id;
  const reference = String(data.get('reference') || '').trim();
  if(!reference) throw new Error('请填写盖章凭据。');
  const body = {reference,note:String(data.get('note') || '').trim(),pages:String(data.get('pages') || 'all'),size:Number(data.get('size') || 0.18),...stampZonePayload()};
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
  const reference = String(data.get('reference') || '').trim();
  if(!reference) throw new Error('请填写盖章凭据。');
  const body = {reference,note:String(data.get('note') || '').trim(),pages:String(data.get('pages') || 'all'),size:Number(data.get('size') || 0.18),...stampZonePayload()};
  const p = fromId(state.projects,String(id));
  const label = p ? `${p.code} · ${p.name}` : '项目整批盖章';
  if(submitter){submitter.disabled = true;submitter.textContent = '正在开始…';}
  let started;
  try{ started = await api(`projects/${encodeURIComponent(id)}/stamp`,{method:'POST',body}); }
  finally { if(submitter){submitter.disabled = false;submitter.textContent = '开始盖章';} }
  watchStampJob(started,{setId:null,label,title:'项目整批盖章'});
}
function renderMember({member:m,projects,tasks,drawings}){
  const rows = projects?.map(p => `<tr><td><span class="mono secondary">${esc(p.code)}</span><br>${actionText(p.name,'project',p.id)}</td><td class="progress-cell">${progressBar(p)}</td><td>${tag(projectStatus,p.status)}</td><td>${esc(p.open_tasks)}</td><td>${esc(p.open_drawings)}</td></tr>`) || [];
  openDialog(m.name,`${kv([['用户名',esc(m.username)],['角色',tag(roles,m.role)],['团队',esc(m.team || '—')],['直属上级',m.manager_id == null ? '—' : recordLink('member',m.manager_id)]])}${detail('当前负责项目',rows.length ? table(['项目','进度','状态','未完成任务','未完成图纸'],rows,'当前负责项目') : empty('暂无负责项目'))}${detail(`相关任务（${tasks?.length || 0}）`,tasks?.length ? taskTable(tasks,true) : empty('暂无相关任务'))}${detail(`相关图纸（${drawings?.length || 0}）`,drawings?.length ? drawingTable(drawings,true) : empty('暂无相关图纸'))}`,{wide:true});
}
function memberForm(){
  dialogForm('新增成员',`<div class="form-grid">${field('name','姓名','',{required:true,attrs:'maxlength="40"'})}${field('username','用户名','',{required:true,attrs:'minlength="2" maxlength="32" pattern="[A-Za-z0-9][A-Za-z0-9_.\\-]{1,31}" autocomplete="off" autocapitalize="none"',hint:'2–32 位英文字母、数字、点、下划线或连字符，以字母或数字开头。'})}${field('password','初始密码','',{type:'password',required:true,attrs:'minlength="10" maxlength="128" autocomplete="new-password"',hint:'10–128 个字符。'})}${field('team','专业或部门','',{required:true,attrs:'maxlength="40"'})}${selectField('role','角色',mapOptions(roles,'member'),true)}${selectField('manager_id','直属组长',option('','不设置'))}</div>`,{form:'member',commit:'新增成员'});
  syncManagerOptions(dialog.querySelector('form'));
}
function syncManagerOptions(form){
  const list = form.elements.manager_id;
  const team = form.elements.team.value.trim();
  const selectable = form.elements.role.value === 'member' && team !== '';
  const chosen = list.value;
  const managers = selectable ? state.members.filter(m => m.role === 'lead' && m.team === team) : [];
  list.innerHTML = option('','不设置',chosen)+peopleOptions(managers,chosen);
  list.disabled = !managers.length;
}
function showAccount(){
  const u = state.user;
  openDialog('当前账号',`${kv([['姓名',esc(u.name)],['用户名',esc(u.username)],['角色',tag(roles,u.role)],['团队',esc(u.team || '—')]])}${session.demo && session.demoUsers?.length ? detail('切换演示身份',accountList()) : ''}`,{footer:btn('退出登录','logout',{icon:'logout'})});
}

function go(page){
  mobileOpen = false;
  if(location.hash === `#${page}`){render();document.querySelector('#main')?.focus();}
  else location.hash = page;
}
function changeScope(page,scope){
  filters[page].scope = scope;
  document.querySelectorAll('[data-action="scope"]').forEach(button => button.setAttribute('aria-pressed',String(button.dataset.id === scope)));
  updateResults();
}
function kpi(target){
  if(target === 'projects' || target === 'active') Object.assign(filters.projects,{q:'',status:target === 'active' ? 'active' : ''});
  if(target === 'tasks') Object.assign(filters.tasks,{q:'',status:'',project:'',scope:'open'});
  if(target === 'drawings') Object.assign(filters.drawings,{q:'',status:'',project:'',scope:'mine'});
  go(target === 'active' ? 'projects' : target);
}
function closeDialog(){
  dialogSeq++;
  clearTimeout(reviewTimer);
  review.mode = false;
  detailBack = null;
  if(dialog.open) dialog.close();
}
function fromId(items,id){return items.find(entry => String(entry.id) === id);}
function existing(items,id){const result = fromId(items,id);if(!result) throw new Error('这条记录已不可见，请刷新后重试。');return result;}
// 详情弹窗是从哪儿打开的：图纸包里打开就回包内清单，翻图里打开就回翻图。
let detailBack = null;
function showDrawing(d,fromViewer=false){
  if(!fromViewer) viewerReturn = null;
  detailBack = fromViewer
    ? (viewerReturn ? {kind:'viewer'} : null)
    : (d?.set_id ? {kind:'package', id:d.set_id} : null);
  return asyncDetail(d.title,() => api(`drawings/${encodeURIComponent(d.id)}`),renderDrawing,'drawing',d.id);
}
function goBack(){
  const back = detailBack;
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
  switch(action){
    case 'reload': return init();
    case 'refresh': return refreshData(false);
    case 'mobile-menu': {
      mobileOpen = !mobileOpen;
      const open = mobileOpen;
      render();
      (open ? document.querySelector('.nav-link[aria-current]') : document.querySelector('.mobile-toggle'))?.focus();
      return;
    }
    case 'go-overview': return go('overview');
    case 'close': return closeDialog();
    case 'account': return showAccount();
    case 'logout': return changeAccount('logout',null,button);
    case 'demo-login': return changeAccount('demo-login',session.demoUsers.find(m => String(m.id) === id)?.id,button);
    case 'kpi': return kpi(id);
    case 'scope': return changeScope(navPage(),id);
    case 'project': return showProject(existing(state.projects,id));
    case 'project-progress': {
      const target = existing(state.projects,id);
      const value = Number(button.dataset.value);
      if(!target || target.progress === value) return;
      button.disabled = true;
      try{
        await api(`projects/${target.id}/progress`,{method:'PATCH',body:{progress:value}});
        state = await api('state');
        todoBaseline = todoMap(state);
        if(dialog.open) showProject(existing(state.projects,String(target.id)));
        else render();
        showToast(`项目进度已更新为 ${value}%`);
      }catch(error){showToast(error.message,true);}
      finally{button.disabled = false;}
      return;
    }
    case 'open-drawing': return showDrawing(existing(state.drawings,id));
    case 'open-task': return showTask(existing(state.tasks,id));
    case 'open-project': return showProject(existing(state.projects,id));
    case 'notice-open': {
      const kind = button.dataset.kind;
      button.closest('.notice-card')?.remove();
      return kind === 'task' ? showTask(existing(state.tasks,id))
        : kind === 'set' ? showPackage(existing(packages(),id))
        : showDrawing(existing(state.drawings,id));
    }
    case 'notice-close': return button.closest('.notice-card')?.remove();
    case 'new-project': return projectForm();
    case 'edit-project': return projectForm(existing(state.projects,id));
    case 'task': return showTask(existing(state.tasks,id));
    case 'new-task': return taskForm(id ? existing(state.tasks,id) : null,selectedProject);
    case 'task-status': return taskStatusForm(existing(state.tasks,id));
    case 'drawing': return showDrawing(existing(state.drawings,id));
    case 'new-drawing': return drawingForm(selectedProject);
    case 'drawing-batch': return drawingBatch(selectedProject);
    case 'batch-stop': batchState.stop = true; return;
    case 'batch-failures': return openDialog('未入库的文件',`<p class="notice">这些文件没有创建图纸或新版本，需要你确认后单独处理。</p><ul class="failure-list">${batchFailures.map(item => `<li><strong class="wrap">${esc(item.name)}</strong><span class="late">${esc(item.message)}</span></li>`).join('')}</ul>`);
    case 'go-drawings': closeDialog(); return go('drawings');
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
    case 'drawing-return': return drawingDecision(existing(state.drawings,id),'return');
    case 'drawing-approve': return drawingDecision(existing(state.drawings,id),'approve');
    case 'drawing-stamp': return drawingStamp(existing(state.drawings,id));
    case 'package': return showPackage(existing(packages(),id));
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
    case 'package-submit': return packageSubmit(existing(packages(),id));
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
    case 'review-stamp': {
      review.mode = !review.mode;
      if(review.mode){review.x = 0.82;review.y = 0.86;}
      return paintReview();
    }
    case 'review-resize': {
      review.size = Math.min(0.6,Math.max(0.04,review.size + Number(button.dataset.delta || 0)));
      return paintReview();
    }
    case 'review-reset': {
      review.x = 0.82; review.y = 0.86; review.size = 0.16;
      return paintReview();
    }
    case 'member': {
      const m = existing(state.members,id);
      return asyncDetail(m.name,() => api(`members/${encodeURIComponent(m.id)}`),renderMember,'member',m.id);
    }
    case 'new-member': return memberForm();
  }
}
function fields(data,keys){return Object.fromEntries(keys.map(k => [k,String(data.get(k) || '').trim()]));}
function required(body,...names){if(names.some(name => !body[name])) throw new Error('请填写必填项，不能只输入空格。');}
function formProjectId(id){const p = fromId(state.projects,String(id));if(!p) throw new Error('请选择有效项目。');return p.id;}
function formMemberId(id){return fromId(state.members,String(id))?.id ?? null;}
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
  let attachment = '', priorDrawingStatus = null, upload = null;
  try {
    if(kind === 'drawing-batch') return await runBatchUpload(form,data);
    if(kind === 'package-stamp') return await runPackageStamp(form,data,submitter);
    if(kind === 'project-stamp') return await runProjectStamp(form,data,submitter);
    switch(kind){
      case 'login':
        body = {...bodyText('username'),password:data.get('password')};
        required(body,'username','password');
        await api('login',{method,body});
        await syncSession();
        resetAccountContext();
        render();
        document.querySelector('#main')?.focus();
        return;
      case 'project':
        body = bodyText('code','name','description','status');
        required(body,'code','name');
        path = id ? `projects/${endpointId}` : 'projects';
        if(id) method = 'PATCH';
        break;
      case 'task': {
        const parent = id ? existing(state.tasks,id) : null;
        const assignee_ids = data.getAll('assignee_ids').map(formMemberId).filter(id => id != null);
        if(!assignee_ids.length) throw new Error('请至少选择一位负责人。');
        body = {...bodyText('title','description','due_at'),project_id:formProjectId(parent ? projectId : data.get('project_id')),parent_id:parent?.id ?? null,assignee_ids};
        required(body,'title','due_at');
        path = 'tasks';
        break;
      }
      case 'task-status':
        body = bodyText('status');
        path = `tasks/${endpointId}`;
        method = 'PATCH';
        break;
      case 'drawing': {
        const checker_id = formMemberId(data.get('checker_id'));
        const reviewer_id = formMemberId(data.get('reviewer_id'));
        const approver_id = formMemberId(data.get('approver_id'));
        const stamper_id = formMemberId(data.get('stamper_id'));
        const distinct = [state.user.id,checker_id,reviewer_id,...(approver_id == null ? [] : [approver_id])];
        if(checker_id == null || reviewer_id == null || stamper_id == null) throw new Error('请选择标准化、审核和盖章人。');
        if(new Set(distinct).size !== distinct.length) throw new Error('设计、标准化、审核和批准须分别由不同人员担任。');
        body = {...bodyText('code','title','description'),project_id:formProjectId(data.get('project_id')),checker_id,reviewer_id,approver_id,stamper_id};
        required(body,'code','title');
        path = 'drawings';
        break;
      }
      case 'drawing-submit': {
        const file = data.get('file');
        if(!file?.name || !file.size) throw new Error('请选择非空文件。');
        if(!/\.(pdf|dwg|dxf|step|stp|sldprt|sldasm|slddrw)$/i.test(file.name)) throw new Error('不支持此文件格式。');
        if(file.size > LIMITS.file) throw new Error(`单个文件不能超过 ${size(LIMITS.file)}。`);
        attachment = file.name;
        priorDrawingStatus = fromId(state.drawings,String(id))?.status || null;
        path = `drawings/${endpointId}/submit`;
        upload = {file,note:String(data.get('note') || '')};
        break;
      }
      case 'drawing-info':
        body = bodyText('code','title','description');
        required(body,'code','title');
        path = `drawings/${endpointId}`;
        method = 'PATCH';
        break;
      case 'drawing-approve':
      case 'drawing-return':
        body = {...bodyText('note'),decision:kind.endsWith('approve') ? 'approve' : 'return',version:Number(version),stage};
        if(body.decision === 'return') required(body,'note');
        path = `drawings/${endpointId}/decision`;
        break;
      case 'package-submit':
        body = {...bodyText('note')};
        path = `sets/${endpointId}/submit`;
        break;
      case 'package-approve':
      case 'package-return':
        // 整包审签：一次签名覆盖包内所有图纸，不再逐张点。
        body = {...bodyText('note'),decision:kind.endsWith('approve') ? 'approve' : 'return',stage};
        if(body.decision === 'return') required(body,'note');
        path = `sets/${endpointId}/decision`;
        break;
      case 'drawing-stamp': {
        body = {...bodyText('reference','note'),version:Number(version)};
        const page = data.get('page');
        if(page !== null && page !== ''){body.page = Number(page);body.x = Number(data.get('x'));body.y = Number(data.get('y'));body.size = Number(data.get('size'));}
        required(body,'reference');
        path = `drawings/${endpointId}/stamp`;
        break;
      }
      case 'member':
        body = {...bodyText('name','username','role','team'),password:data.get('password'),manager_id:formMemberId(data.get('manager_id'))};
        required(body,'name','username','password');
        path = 'members';
        break;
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
      showToast(`操作已保存，刷新工作台失败：${error.message}`,true);
      return;
    }
    render();
    const focusId = id || String(result.id ?? '');
    if(!stillHere || !form.isConnected || !dialog.open){
      showToast({project:'项目已保存',task:'任务已派发','task-status':'任务状态已更新',drawing:'图纸已创建','drawing-info':'图纸信息已保存','drawing-submit':'图纸已提交','drawing-approve':'审签已通过','drawing-return':'图纸已退回','drawing-stamp':'盖章已登记','package-submit':'图纸包已提交审校','package-approve':'整包审签已通过','package-return':'整包已退回',member:'成员已新增'}[kind]);
      return;
    }
    return showOutcome(kind,{focusId,result,filename:attachment,stage,priorStatus:priorDrawingStatus,created:!id});
  } catch(error){
    if(!form.isConnected){showToast(error.message,true);return;}
    errorBox.textContent = error.message;
    errorBox.hidden = false;
    errorBox.scrollIntoView({block:'nearest'});
  } finally{
    form.removeAttribute('aria-busy');
    if(submitter) submitter.disabled = false;
  }
}

document.addEventListener('click',event => {
  const brandLink = event.target.closest('a.brand');
  if(brandLink){
    // 侧边栏标题＝回主页；已经在该页时直接重绘并关闭弹窗。
    event.preventDefault();
    closeDialog();
    mobileOpen = false;
    if(location.hash === '#overview' || !location.hash){render();document.querySelector('#main')?.focus();}
    else location.hash = 'overview';
    return;
  }
  const button = event.target.closest('[data-action]');
  if(button){
    if(button.closest('form[aria-busy="true"]')) return;
    if(!['drawing','member'].includes(button.dataset.action)) dialogSeq++;
    clickAction(button).catch(error => showToast(error.message,true));
    return;
  }
  const selectedNav = event.target.closest('.nav-link[aria-current="page"]');
  if(selectedNav && mobileOpen){event.preventDefault();go(navPage());}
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
  filters[navPage()][key] = event.target.value;
  updateResults();
};
document.addEventListener('input',handleFilter);
document.addEventListener('change',event => {if(event.target.tagName === 'SELECT' && event.target.dataset.filter && filters[navPage()][event.target.dataset.filter] !== event.target.value) handleFilter(event);});
window.addEventListener('hashchange',() => {
  if(!state) return;
  mobileOpen = false;
  closeDialog();
  render();
  document.querySelector('#main')?.focus();
});
document.addEventListener('keydown',event => {if(event.key === 'Escape' && mobileOpen && !dialog.open){mobileOpen = false;render();document.querySelector('.mobile-toggle')?.focus();}});
dialog.addEventListener('cancel',event => {if(dialog.querySelector('form[aria-busy="true"]')) event.preventDefault();});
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
  if(location.hash !== '#tasks') location.hash = '#tasks';
};

// Mac 桌宠在浏览器里打开某条待办：/?focus=task:5 —— 等数据加载好后打开，再把参数从地址栏去掉。
(function focusFromUrl(){
  const want = new URLSearchParams(location.search).get('focus') || '';
  const match = /^(task|set|drawing):(\d+)$/.exec(want);
  if(!match) return;
  history.replaceState(null,'',location.pathname+location.hash);
  let tries = 60;
  const attempt = () => {
    if(state?.user) window.focusTodo(match[1], match[2]);
    else if(tries-- > 0) setTimeout(attempt, 250);
  };
  attempt();
})();

// 桌面外壳取状态喂给桌宠：桌宠沿用这里的登录态，不会和主窗各说各话。
window.__deskState = function(){
  if(!state?.user) return '';
  return JSON.stringify({
    user: state.user,
    members: state.members || [],
    projects: state.projects || [],
    tasks: state.tasks || [],
    sets: state.sets || [],
    drawings: state.drawings || [],
  });
};
// 外壳每 8 秒调一次：主窗最小化时页面自己会跳过轮询（document.hidden），
// 但桌宠还等着看有没有新待办，所以由外壳点名要求刷新，忽略隐藏状态。
window.__deskRefresh = function(){
  refreshData(true, true).then(() => {
    window.__deskCache = window.__deskState ? window.__deskState() : '';
  }).catch(() => {});
  return '';
};
window.__deskPull = function(){
  return window.__deskCache || (window.__deskState ? window.__deskState() : '');
};
