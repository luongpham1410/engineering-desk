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
  folder:'<path d="M20 20H4a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h4l2 2h10a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2Z"/>',
  task:'<rect width="18" height="18" x="3" y="3" rx="2"/><path d="m9 12 2 2 4-4"/>',
  file:'<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8Z"/><path d="M14 2v6h6m-12 6h8m-8 4h8"/>',
  users:'<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2m20 0v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75"/><circle cx="9" cy="7" r="4"/>',
  clock:'<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  contract:'<rect width="14" height="18" x="5" y="3" rx="2"/><path d="M9 8h6m-6 4h6m-6 4h4"/>',
  package:'<path d="m12 2 9 4.5v11L12 22l-9-4.5v-11L12 2Zm0 20V11m9-4.5L12 11 3 6.5m4.5-2.25 9 4.5"/>',
  plus:'<path d="M12 5v14M5 12h14"/>',
  chevron:'<path d="m9 18 6-6-6-6"/>',
  grip:'<circle cx="9" cy="6" r="1.2"/><circle cx="15" cy="6" r="1.2"/><circle cx="9" cy="12" r="1.2"/><circle cx="15" cy="12" r="1.2"/><circle cx="9" cy="18" r="1.2"/><circle cx="15" cy="18" r="1.2"/>',
  down:'<path d="m6 9 6 6 6-6"/>',
  filter:'<path d="M4 6h16M7 12h10M10 18h4"/>',
  minus:'<path d="M5 12h14"/>',
  menu:'<path d="M4 6h16M4 12h16M4 18h16"/>',
  close:'<path d="m6 6 12 12M6 18 18 6"/>',
  trash:'<path d="M4 7h16M9 7V4h6v3m-8 0 1 13h8l1-13M10 11v6m4-6v6"/>',
  comment:'<path d="M20 12a8 8 0 0 1-11.8 7L4 20l1-4.2A8 8 0 1 1 20 12Z"/>',
  clip:'<path d="m20 11.5-8.2 8.2a5 5 0 0 1-7-7l8.5-8.5a3.3 3.3 0 0 1 4.7 4.7l-8.5 8.5a1.7 1.7 0 0 1-2.4-2.4l7.9-7.9"/>',
  image:'<rect width="18" height="18" x="3" y="3" rx="2"/><circle cx="9" cy="9" r="2"/><path d="m21 15-4.6-4.6L5 21"/>',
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
  refresh:'<path d="M20 7v5h-5M4 17v-5h5m10.4-1a7.5 7.5 0 0 0-12.6-4M4.6 13a7.5 7.5 0 0 0 12.6 4"/>',
  undo:'<path d="M9 14 4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11"/>',
  bold:'<path d="M7 5h6a3.5 3.5 0 0 1 0 7H7zM7 12h7a3.5 3.5 0 0 1 0 7H7z"/>',
  italic:'<path d="M19 4h-9M14 20H5M15 4 9 20"/>',
  underline:'<path d="M7 4v7a5 5 0 0 0 10 0V4M5 20h14"/>',
  olist:'<path d="M10 6h11M10 12h11M10 18h11M3.5 4.5H5V8M3.5 8h3M3.5 15a1.4 1.4 0 1 1 2.5 1l-2.5 2.5h3"/>',
  list:'<path d="M8 6h13M8 12h13M8 18h13M3.5 6h.01M3.5 12h.01M3.5 18h.01"/>',
  board:'<rect x="3" y="3" width="5" height="18" rx="1"/><rect x="9.5" y="3" width="5" height="11" rx="1"/><rect x="16" y="3" width="5" height="15" rx="1"/>',
  gantt:'<path d="M3 5h9M7 10h11M5 15h8M11 20h10"/>',
  calendar:'<rect x="3" y="4" width="18" height="17" rx="2"/><path d="M3 9h18M8 2v4m8-4v4"/>',
  home:'<path d="M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1Z"/>',
  more:'<circle cx="5" cy="12" r="1.2"/><circle cx="12" cy="12" r="1.2"/><circle cx="19" cy="12" r="1.2"/>',
  checklist:'<path d="m3 6.5 2 2 3.5-4M3 16.5l2 2 3.5-4M13 7h8M13 17h8"/>',
  table:'<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 10h18M3 15h18M9 4v16"/>',
  sidebar:'<rect x="3" y="4" width="18" height="16" rx="2.5"/><path d="M9 4v16"/>',
  collapse:'<path d="m11 17-5-5 5-5m7 10-5-5 5-5"/>',
  expand:'<path d="M15 4h5v5M20 4l-6 6M9 20H4v-5M4 20l6-6"/>',
  help:'<circle cx="12" cy="12" r="9"/><path d="M9.5 9.5a2.5 2.5 0 1 1 3.6 2.2c-.7.4-1.1 1-1.1 1.8M12 17h.01"/>',
  link:'<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/>',
  user:'<circle cx="12" cy="8" r="4"/><path d="M4.5 20a7.5 7.5 0 0 1 15 0"/>',
  status:'<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="2.6"/>',
  text:'<path d="M5 6h14M12 6v13"/>',
  hash:'<path d="M9 4 7 20M17 4l-2 16M4 9h16M3 15h16"/>',
  bell:'<path d="M6 9a6 6 0 0 1 12 0c0 6 2.5 7.5 2.5 7.5h-17S6 15 6 9Z"/><path d="M10 20a2.2 2.2 0 0 0 4 0"/>',
  chart:'<path d="M4 4v16h16"/><path d="M8 16v-4M12 16V8M16 16v-6"/>',
  book:'<path d="M5 4.5A1.5 1.5 0 0 1 6.500 3H19v15H6.500A1.500 1.500 0 0 0 5 19.500Z"/><path d="M5 19.500A1.500 1.500 0 0 0 6.500 21H19"/><path d="M9 7.500h6M9 11h4"/>'
};
const nav = {
  overview:['首页','home'], plan:['计划','gantt'], tasks:['任务','task'], drawings:['图纸库','file'], projects:['项目','folder'], members:['成员','users'],
  general:['标准图库','book'],
  attendance:['考勤','clock'], contracts:['技术协议','contract'], bom:['BOM','package']
};
// 通用图共享页面的编号，改这里就能换一台/一份共享库
const GENERAL_DRAWINGS = 'TYwqWDIMbXwDktodU1CG6Hk1';
const projectStatus = {active:['进行中','blue'],closed:['已关闭','gray']};
const taskStatus = {pending:['待开始','gray'],progress:['进行中','blue'],done:['已完成','green']};
const drawingStatus = {draft:['草稿','gray'],checking:['待标准化','blue'],reviewing:['待审核','blue'],approving:['待批准','blue'],returned:['已退回','red'],awaiting_stamp:['待盖章','blue'],stamped:['已盖章','green']};
const roles = {developer:['开发者','gray'],owner:['超级管理员','gray'],admin:['一级管理员','gray'],lead:['二级管理员','gray'],member:['成员','gray']};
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
const actions = {created:'创建图纸',submitted:'提交版本',revised:'保存修订文件',checked:'标准化通过',reviewed:'审核通过',approved:'批准通过',returned:'退回修改',cosigned:'会签通过',stamped:'完成盖章',adopted:'并入图纸包'};
const dayFormat = new Intl.DateTimeFormat('zh-CN',{year:'numeric',month:'2-digit',day:'2-digit'});
const timeFormat = new Intl.DateTimeFormat('zh-CN',{year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
const longDayFormat = new Intl.DateTimeFormat('zh-CN',{month:'long',day:'numeric',weekday:'long'});
const filters = {
  overview:{q:'',status:''}, projects:{q:'',status:''}, tasks:{q:'',status:'',project:'',scope:'open'},
  drawings:{q:'',status:'',project:'',scope:'all'}, members:{q:'',status:''},
  // 项目页里的任务与图纸：与全局的任务页、图纸库各用各的筛选条件。
  ptasks:{q:'',status:'',project:'',scope:'all'}, pdrawings:{q:'',status:'',project:'',scope:'all'}
};
const progressSteps = [0,20,40,60,80,100];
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
  // 全站一种日期写法：2026-12-05，需要时刻时写 2026-12-05 14:22。
  const pad = n => String(n).padStart(2,'0');
  const day = `${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}`;
  return `<time datetime="${esc(value)}">${withTime && value.length > 10 ? `${day} ${pad(d.getHours())}:${pad(d.getMinutes())}` : day}</time>`;
}
function size(value){return value >= 1073741824 ? `${(value/1073741824).toFixed(2)} GB` : value >= 1048576 ? `${(value/1048576).toFixed(1)} MB` : value >= 1024 ? `${(value/1024).toFixed(1)} KB` : `${value} B`;}
// 头像的底色按专业分组定：电气、文控、技术、机械、暖通各一种，其余是灰。同一个专业的人一眼看得出来。
const teamHue = [['电气',0],['文控',1],['技术',2],['机械',3],['暖通',4]];
function avatar(m){const hue = teamHue.find(([word])=>String(m.team || '').includes(word))?.[1] ?? 5;return `<span aria-hidden="true" class="avatar ${esc(m.role)}" data-c="${hue}">${esc([...m.name].slice(-2).join('').toUpperCase())}</span>`;}
// 状态标签前面有一个小图形：空心圆＝没开始，扇形＝进行到哪一步，对勾＝完成，叹号＝有问题。角色不是状态，不带图形。
function tag(map, key){const [text,tone] = map[key] || ['未知','gray'];return `<span class="tag ${map === roles ? 'plain' : 'st'} ${tone}" data-k="${esc(key)}">${text}</span>`;}
function btn(text, effect, options={}){
  return `<button type="button" class="button ${options.primary ? 'primary' : ''} ${options.compact ? 'compact' : ''}" data-action="${esc(effect)}"${options.id == null ? '' : ` data-id="${esc(options.id)}"`}${options.project == null ? '' : ` data-project="${esc(options.project)}"`}${options.disabled ? ' disabled' : ''}>${options.icon ? icon(options.icon) : ''}${esc(text)}</button>`;
}
function actionText(text, action, id){return `<button type="button" class="text-button" data-action="${esc(action)}" data-id="${esc(id)}">${esc(text)}</button>`;}
function panelHead(title, sub='', extra=''){
  return `<header class="panel-heading"><div><h2>${esc(title)}</h2>${sub ? `<p>${esc(sub)}</p>` : ''}</div>${extra}</header>`;
}
function pageHead(title, sub='', extra=''){
  // 标题前的图标块：和导航里这一页的图标相同。
  const key = Object.keys(nav).find(name => nav[name][0] === title);
  return `<header class="page-head"><div><h1><span>${esc(title)}</span></h1>${sub ? `<p>${esc(sub)}</p>` : ''}</div>${extra ? `<div class="page-actions">${extra}</div>` : ''}</header>`;
}
function empty(title, text='', extra=''){
  return `<div class="empty">${icon('inbox')}<strong>${esc(title)}</strong>${text ? `<span>${esc(text)}</span>` : ''}${extra}</div>`;
}
// 列名和属性名前面的小图标：按内容的种类（人、日期、状态、编号……），和 Lark 多维表格的列头一样。
const headIcons = {'任务':'text','图纸':'text','图纸包':'text','项目':'folder','所属项目':'folder','成员':'users','负责人':'user','派发人':'user','当前处理人':'user','创建人':'user','截止日期':'calendar','项目截止日期':'calendar','派发时间':'clock','更新时间':'clock','创建时间':'clock','签收':'check','状态':'status','版本':'layers','当前版本':'layers','图纸数':'hash','图纸编号':'hash','项目编号':'hash','在审':'clock'};
function headIcon(label){return headIcons[label] ? icon(headIcons[label]) : '';}
function table(headers, rows, label){
  return `<div class="table-scroll" tabindex="0" role="region" aria-label="${esc(label)}"><table class="table" aria-label="${esc(label)}"><thead><tr>${headers.map(h => typeof h === 'string' ? `<th scope="col">${headIcon(h)}<span>${esc(h)}</span></th>` : `<th scope="col" class="${esc(h[1])}">${headIcon(h[0])}<span>${esc(h[0])}</span></th>`).join('')}</tr></thead><tbody>${rows.join('')}</tbody></table></div>`;
}
function option(value,label,selected=''){return `<option value="${esc(value)}"${String(selected) === String(value) ? ' selected' : ''}>${esc(label)}</option>`;}
function mapOptions(map,current=''){return Object.entries(map).map(([k,v]) => option(k,v[0],current)).join('');}
function peopleOptions(people, selected){return people.map(m => option(m.id,`${m.name} · ${m.team || roles[m.role][0]}`,selected)).join('');}
function activeProjects(){return state.projects.filter(p => p.status !== 'closed');}
function navRoute(){
  let raw = location.hash.slice(1);
  try{raw = decodeURIComponent(raw);}catch{/* 非法编码就按原样 */ }
  let [page,...rest] = raw.split('/');
  if(page === 'members' && !canViewDirectory() || page === 'general' && !canSearchGeneral() && typeof libView!=='function'){
    history.replaceState(null,'',`${location.pathname}${location.search}#overview`);
    page = 'overview';
    rest = [];
  }
  return {page:Object.hasOwn(nav,page) ? page : 'overview', rest};
}
function navPage(){return navRoute().page;}
function matches(query,...values){const words = query.toLocaleLowerCase('zh-CN').trim().split(/\s+/).filter(Boolean);let value = values.join(' ');
  // 英文界面里看到的是译文（专业、状态、示例数据），照着屏幕上的字搜也要搜得到。
  if(window.I18N && I18N.lang()==='en') value += ' '+values.map(v => typeof v==='string' && v ? I18N.t(v) : '').join(' ');
  value = value.toLocaleLowerCase('zh-CN');
  return words.every(word => value.includes(word));
}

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
// 一项图纸现在在等谁：有会签时是多个人，否则就是当前处理人。
function waitingOn(item){return item.pending_assignees?.length ? item.pending_assignees : (item.current_assignee_id == null ? [] : [item.current_assignee_id]);}
function waitingNames(item){const ids = waitingOn(item);return ids.length ? ids.map(id => esc(memberName(id))).join('、') : '—';}
function stagePrimary(item){return item[{checking:'checker_id',reviewing:'reviewer_id',approving:'approver_id'}[item.status]];}
function todoMap(st){
  const map = new Map();
  if(!st?.user) return map;
  for(const r of st.dispatch_requests || []){
    if(r.needs_ack) map.set(`dispatch-rejected:${r.id}`,{kind:'dispatch',item:r});
    else if(r.status==='pending' && [r.approver_id,r.cc_id].includes(st.user.id)) map.set(`dispatch:${r.id}`,{kind:'dispatch',item:r});
  }
  for(const task of st.tasks) if(task.assignee_id === st.user.id && task.status === 'progress') map.set(`task:${task.id}`,{kind:'task',item:task});
  for(const item of st.personal_tasks || []) if(item.status!=='done') map.set(`personal:${item.id}`,{kind:'personal',item});
  for(const drawing of st.drawings) if(!drawing.set_id && waitingOn(drawing).includes(st.user.id)) map.set(`drawing:${drawing.id}`,{kind:'drawing',item:drawing});
  // A package is one review task, not one task per sheet.
  for(const pack of st.sets || []) if(waitingOn(pack).includes(st.user.id)) map.set(`set:${pack.id}`,{kind:'set',item:pack});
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
    box.setAttribute('aria-label','新的待处理提醒');
    box.setAttribute('aria-live','polite');
    document.body.append(box);
  }
  return box;
}
function notifyNew(entries){
  if(typeof flagNew==='function') return flagNew(entries);
  const box = noticesBox();
  for(const {kind,item} of entries.slice(0,3)){
    const card = document.createElement('div');
    card.className = 'notice-card';
    const personal = kind === 'personal', isTask = kind === 'task' || personal;
    if(kind === 'dispatch'){
      const label = item.needs_ack ? '跨组派发已退回' : item.approver_id===state.user.id ? '待审批的跨组派发' : '跨组派发抄送';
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
    card.innerHTML = `<span class="notice-icon ${isTask ? 'blue' : 'amber'}">${icon(symbol)}</span><div class="grow"><strong>${personal ? '新个人任务' : isTask ? '新任务' : isPack ? '新图纸包' : '新图纸'}</strong><p>${esc(isPack ? item.name : item.title)}</p><small>${personal ? '个人任务' : esc(projectName(item.project_id))}${detailLine ? ` · ${detailLine}` : ''}</small></div><button type="button" class="button compact primary" data-action="notice-open" data-kind="${kind}" data-id="${esc(item.id)}">查看</button><button type="button" class="button icon compact" data-action="notice-close" aria-label="关闭提醒">${icon('close')}</button>`;
    box.append(card);
  }
  while(box.children.length > 3) box.firstElementChild.remove();
}
function signature(value){return JSON.stringify([value.projects,value.tasks,value.personal_tasks,value.drawings,value.members,value.org,value.sets,value.dispatch_requests,value.overview_prefs,value.plan_cards,value.plan_blockers,value.plan_milestones,value.plan_flows,value.plan_standard,value.plan_feed]);}
let refreshing = false;
async function refreshData(quiet=true, force=false){
  if(refreshing || !state?.user) return;
  if(quiet && document.hidden && !force) return;
  refreshing = true;
  const previousTop = document.querySelector('.main')?.scrollTop || 0;
  try {
    const next = await api(`state?since=${encodeURIComponent(state.revision || '')}`);
    if(next.unchanged) return;
    if(!state || next.user.id !== state.user.id) return;
    const nextTodos = todoMap(next);
    const fresh = [...nextTodos].filter(([key]) => !todoBaseline.has(key)).map(([,entry]) => entry);
    todoBaseline = nextTodos;
    const changed = signature(next) !== signature(state);
    // Adopt the new snapshot before notifying so project names resolve correctly.
    state = next;
    if(fresh.length) notifyNew(fresh);
    if(typeof notifFresh==='function') notifFresh(fresh);
    if(location.hash.split('/')[0]==='#general' && !canSearchGeneral() && typeof libView!=='function'){render();return;}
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
function scheduleRefresh(){
  // 15s polling is enough for a shop-floor team and survives sleeping laptops.
  window.setInterval(() => refreshData(true), POLL_MS);
  window.addEventListener('focus', () => refreshData(true));
  document.addEventListener('visibilitychange', () => { if(!document.hidden) refreshData(true); });
}
function resetAccountContext(){
  localDesk.tab='dispatch';localDesk.info=null;localDesk.ticket='';localDesk.bridgeState='unknown';localDesk.client=null;localDesk.error='';
  if(typeof resetOverview==='function') resetOverview();
  if(typeof resetViews==='function') resetViews();
  for(const f of Object.values(filters)) Object.assign(f,{q:'',status:''});
  Object.assign(filters.tasks,{project:'',scope:'open'});
  Object.assign(filters.drawings,{project:'',scope:'all'});
  if(location.hash) history.replaceState(null,'',location.pathname+location.search);
}
// 操作结果提示：左下角一条，写明成功还是出错；成功的 4.5 秒后自己收起，出错的多留一会儿，鼠标停在上面时不收。
function showToast(message, error=false){
  clearTimeout(toastTimer);
  toast.innerHTML = `<span class="toast-ico" aria-hidden="true">${icon(error ? 'alert' : 'check')}</span><span class="toast-msg"></span><button type="button" class="toast-x" aria-label="关闭" title="关闭">${icon('close')}</button>`;
  toast.querySelector('.toast-msg').textContent = message;
  toast.classList.toggle('error',error);
  toast.hidden = false;
  // 放进浏览器的顶层，这样弹窗开着的时候提示也在弹窗上面，不会被遮罩盖住。
  try{if(toast.popover!=='manual') toast.popover = 'manual';if(toast.matches(':popover-open')) toast.hidePopover();toast.showPopover();}catch{/* 旧内核没有 popover，就按原来的方式显示 */}
  const hide = () => {toast.hidden = true;try{toast.hidePopover();}catch{/* 同上 */}};
  const arm = () => {clearTimeout(toastTimer);toastTimer = setTimeout(hide,error ? 8000 : 4500);};
  toast.querySelector('.toast-x').onclick = hide;
  toast.onpointerenter = () => clearTimeout(toastTimer);
  toast.onpointerleave = arm;
  arm();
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
  const inner = `${brandMark()}<span>工程协同台<small>项目与图纸工作台</small></span>`;
  return link ? `<a class="brand" href="#overview" title="首页" aria-label="首页">${inner}</a>` : `<div class="brand">${inner}</div>`;
}
function accountList(){
  if(!session.demo || !session.demoUsers?.length) return '';
  return `<div class="account-list">${session.demoUsers.map(m => `<button type="button" class="button" data-action="demo-login" data-id="${esc(m.id)}"${m.id === session.user?.id ? ' disabled' : ''}>${avatar(m)}<span class="grow"><strong>${esc(m.name)}</strong><small class="subline">${esc(m.team || m.username)}</small></span>${tag(roles,m.role)}</button>`).join('')}</div>`;
}
function auth(){
  const form = session.passwordless
    ? `<form data-form="login"><p class="form-error" role="alert" hidden></p><p class="notice">测试阶段不用密码：填账号（例如 <code>serena.chen</code>）或直接填姓名都能进。</p>${field('username','账号或姓名','',{required:true,attrs:'autocomplete="username" maxlength="40"'})}<button type="submit" class="button primary">进入工作台</button></form>`
    : `<form data-form="login"><p class="form-error" role="alert" hidden></p>${field('username','用户名','',{required:true,attrs:'autocomplete="username" maxlength="80"'})}${field('password','密码','',{type:'password',required:true,attrs:'autocomplete="current-password"'})}<button type="submit" class="button primary">登录</button></form>`;
  return `<main class="auth" id="main" tabindex="-1"><section class="auth-card" aria-labelledby="auth-title">${window.I18N ? `<div class="lang-row" style="display:flex;justify-content:flex-end;margin-bottom:-6px"><button type="button" class="button compact" data-lang-switch></button></div>` : ''}${brand()}<h1 id="auth-title">${session.passwordless ? '进入工作台' : '登录工作台'}</h1>${initialError ? `<p class="notice" role="alert">${esc(initialError)}</p>${btn('重新连接','reload',{icon:'refresh'})}` : `${form}${session.demo && session.demoUsers?.length ? `<details open><summary>使用演示身份</summary>${accountList()}</details>` : ''}`}</section></main>`;
}
/* 第五十五版：窄窗口（900px 以下）侧栏收成顶栏左上角的一个按钮。
   指针移到按钮上（或点一下、或用键盘按它）侧栏浮出来盖在内容上面；指针离开按钮和侧栏就收回去。点一下是「钉住」，再点、按 Esc 或点别处收起。
   内容因此总是占满整个窗口的宽度。 */
const sideFly = {open:false,pinned:false,timer:0};
function sideNarrow(){return window.matchMedia('(max-width:899px)').matches;}
function sideFlySet(open,pinned=false){
  clearTimeout(sideFly.timer);
  sideFly.open = Boolean(open);sideFly.pinned = sideFly.open && pinned;
  const shell = document.querySelector('.shell.lk'), toggle = document.querySelector('.lk-lead .lk-toggle');
  shell?.classList.toggle('is-side-open',sideFly.open && sideNarrow());
  if(toggle && sideNarrow()) toggle.setAttribute('aria-expanded',String(sideFly.open));
}
document.addEventListener('pointerover',event=>{
  if(event.pointerType==='touch' || !sideNarrow()) return;
  const inside = event.target.closest?.('.lk-lead .lk-toggle,.lk-side');
  clearTimeout(sideFly.timer);
  if(inside){if(!sideFly.open) sideFly.timer = setTimeout(()=>sideFlySet(true),80);}
  else if(sideFly.open && !sideFly.pinned && !event.target.closest?.('dialog,.menu-list')) sideFly.timer = setTimeout(()=>sideFlySet(false),240);
});
document.documentElement.addEventListener('pointerleave',()=>{if(sideFly.open && !sideFly.pinned){clearTimeout(sideFly.timer);sideFly.timer = setTimeout(()=>sideFlySet(false),240);}});
document.addEventListener('click',event=>{
  if(!sideFly.open || !sideNarrow()) return;
  const target = event.target;
  if(target.closest?.('.lk-side a[href]')) return sideFlySet(false);          // 选了去处就收起，让出页面
  if(!target.closest?.('.lk-side,.lk-lead .lk-toggle,dialog,.menu-list')) sideFlySet(false);
});
document.addEventListener('keydown',event=>{if(event.key==='Escape' && sideFly.open && sideNarrow() && !document.querySelector('dialog[open]')){sideFlySet(false);document.querySelector('.lk-lead .lk-toggle')?.focus({preventScroll:true});}});
window.matchMedia('(max-width:899px)').addEventListener('change',()=>{sideFlySet(false);if(typeof state!=='undefined' && state?.user) render();});
function render(){
  syncAppearance();
  if(!state?.user){ root.innerHTML = auth(); document.title = '登录 · 工程协同台'; return; }
  const page = navPage();
  const user = state.user;
  const previousSide = root.querySelector('.lk-side')?.scrollTop || 0;
  const todoCount = typeof actionCount==='function' ? actionCount() : todoMap(state).size;
  let rail = false;
  try{rail = localStorage.getItem('desk.side') === 'rail';}catch{/* 读不到就按展开处理 */}
  const narrow = sideNarrow();
  if(narrow) rail = false;      // 窄窗口里侧栏是浮出来的整栏，不用图标栏
  const link = name => `<a class="lk-link tone-${name}" href="#${name}" title="${nav[name][0]}"${page === name || (name==='projects' && page==='plan') ? ' aria-current="page"' : ''}>${icon(nav[name][1])}<span>${nav[name][0]}</span>${name === 'overview' && todoCount ? `<b class="nav-badge" aria-label="待我处理 ${todoCount}">${todoCount}</b>` : ''}</a>`;
  let content;
  try { content = page === 'plan' && typeof planPage==='function' ? planPage() : page === 'overview' ? (typeof overview==='function' && state.overview_prefs ? overview() : empty('首页等待后台升级','请在主机重启工作台后台，再刷新此页。','<a href="#projects">进入项目页</a>')) : page === 'projects' && typeof projectCtx==='function' && projectCtx() ? projectPage() : page === 'general' ? generalPage() : page === 'contracts' ? agreementsPage() : ['tasks','drawings'].includes(page) && typeof workPage==='function' ? workPage(page) : ['projects','members','tasks','drawings'].includes(page) ? listPage(page) : extension(page); }
  catch(error){ content=empty('此页面暂时不可用',error.message,'<a href="#overview">返回首页</a>'); }
  const workNav = ['overview','tasks','drawings'];
  const moreNav = [...(canViewDirectory() ? ['members'] : []),...(canSearchGeneral() || typeof libView==='function' ? ['general'] : []),'contracts'];
  // 侧栏「新建」：四个发起动作在任何页面都够得着，页面标题区只留本页的主操作。
  const hasActive = state.projects.some(p => p.status !== 'closed');
  const create = [canRootTask() && hasActive ? ['派发任务','new-task','task'] : null, typeof canProject==='function' && canProject() ? ['新建项目','new-project','folder'] : null, canDraw() && hasActive ? ['上传文件','drawing-batch','upload'] : null, canDraw() && hasActive ? ['新建单张图纸','new-drawing','file'] : null, ['新建个人任务','new-personal','clock']].filter(Boolean);
  // 外壳照 Jira 的排法：顶栏左边是收起按钮和名称，中间是搜索和「新建」，右边是工具和账号；侧栏是页面、项目列表、资料三段。
  // 快捷操作只有这一个按钮：点开是全部新建动作。「连续翻图」没人用，第三十七版从这里去掉了（图纸包和项目里仍然可以翻图）。
  const menuItem = ([text,action,symbol]) => `<button type="button" class="menu-item" role="menuitem" data-action="${action}">${icon(symbol)}<span>${text}</span></button>`;
  const createMenu = `<details class="menu lk-create"><summary class="button primary" title="新建和快捷操作">${icon('plus')}<span>新建</span></summary><div class="menu-list" role="menu">${create.map(menuItem).join('')}</div></details>`;
  root.innerHTML = `<div class="shell lk jr${rail ? ' is-rail' : ''}${narrow && sideFly.open ? ' is-side-open' : ''}"><header class="lk-top">
    <div class="lk-lead"><button type="button" class="lk-toggle" data-action="view-side-toggle" ${narrow ? `aria-label="导航" aria-haspopup="true" aria-expanded="${sideFly.open}"` : `aria-label="收起或展开导航" title="收起或展开导航" aria-pressed="${!rail}"`}>${icon('sidebar')}</button><a class="lk-brand" href="#overview" title="首页"><span class="lk-brand-text"><strong><span>工程协同台</span>${session.demo ? '<em class="lk-demo" title="演示环境：这里是样例数据">演示</em>' : ''}</strong><small><span>国际技术部</span></small></span></a></div>
    <div class="lk-mid"><label class="search lk-find-box">${icon('search')}<input type="search" data-quick-find autocomplete="off" aria-label="搜索项目、任务、图纸" placeholder="搜索"><kbd aria-hidden="true">/</kbd></label>${createMenu}</div>
    <div class="lk-tools">${window.I18N ? `<button type="button" class="button compact" data-lang-switch></button>` : ''}${typeof notifBell==='function' ? notifBell() : ''}<button type="button" class="button icon lk-help" data-action="view-help" aria-label="使用帮助" title="使用帮助" aria-haspopup="dialog">${icon('help')}</button>${typeof wkUndoButton==='function' ? wkUndoButton() : ''}<button type="button" class="button icon" data-action="refresh" aria-label="同步最新数据" title="同步最新数据">${icon('refresh')}</button><button type="button" class="button icon" data-action="settings" aria-label="设置" title="设置" aria-haspopup="dialog">${icon('settings')}</button><button type="button" class="identity" data-action="account" title="当前账号" aria-haspopup="dialog">${avatar(user)}<span><strong>${esc(user.name)}</strong><small>${roles[user.role][0]}</small></span>${icon('down')}</button></div>
  </header><aside class="lk-side">${typeof sideNavHtml==='function' ? sideNavHtml(link,[...workNav,'projects',...moreNav]) : `<nav class="lk-nav" aria-label="主导航">${[...workNav,'projects',...moreNav].map(link).join('')}</nav>`}</aside><main class="main" id="main" tabindex="-1">${content}</main></div>`;
  const side = root.querySelector('.lk-side');
  if(side) side.scrollTop = previousSide;
  const openProject = page === 'projects' && typeof projectCtx==='function' && projectCtx() ? fromId(state.projects,projectCtx()) : null;
  document.title = `${openProject ? openProject.name : nav[page==='plan' ? 'projects' : page][0]} · 工程协同台`;
  if(page === 'projects' && typeof openProjectRoute==='function') openProjectRoute();
  if(page === 'overview' && typeof tickOverviewClock==='function') tickOverviewClock();
  if(page === 'overview' && typeof maybeTour==='function') maybeTour();
  if(typeof notifSync==='function') notifSync();
}
// 顶栏和登录页不放标志（2026-11-28 按使用的人的意见去掉）：只写产品名称和部门。
function brandMark(){return '';}
function searchBar(page, label, statuses, projects=false){
  const f = filters[page];
  if(page==='tasks' && f.scope==='dispatch'){
    const choices = new Map((state.dispatch_requests || []).map(r=>[r.project_id,r.project_name]));
    return `<div class="bar"><div class="bar-left"><label class="search">${icon('search')}<input type="search" data-filter-page="${page}" data-filter="q" value="${esc(f.q)}" aria-label="搜索派发申请" placeholder="搜索任务、项目、人员"></label><select class="filter" data-filter-page="${page}" data-filter="project" aria-label="按项目筛选">${option('','所有项目',f.project)}${[...choices].map(([id,name])=>option(id,name,f.project)).join('')}</select><select class="filter" data-filter-page="${page}" data-filter="status" aria-label="按状态筛选">${option('','全部状态',f.status)}${mapOptions(dispatchStatus,f.status)}</select></div><span class="bar-end" id="${page}-result-count" role="status"></span></div>`;
  }
  return `<div class="bar"><div class="bar-left"><label class="search">${icon('search')}<input type="search" value="${esc(f.q)}" data-filter-page="${page}" data-filter="q" aria-label="${esc(label)}" placeholder="${esc(label)}"></label>${projects ? `<select class="filter" data-filter-page="${page}" data-filter="project" aria-label="按项目筛选">${option('','所有项目',f.project)}${state.projects.map(p => option(p.id,`${p.code} · ${p.name}`,f.project)).join('')}</select>` : ''}${page==='ptasks' ? taskTypeFilter(page) : ''}<select class="filter" data-filter-page="${page}" data-filter="status" aria-label="${page === 'members' ? '按角色筛选' : '按状态筛选'}">${option('',page === 'members' ? '全部角色' : '全部状态',f.status)}${mapOptions(statuses,f.status)}</select></div><span class="bar-end" id="${page}-result-count" role="status" aria-live="polite"></span></div>`;
}
function miniList(items, variant){
  if(!items.length) return empty(variant === 'tasks' ? '暂无待我处理的任务' : '暂无待处理图纸');
  return `<ul class="mini-list">${items.map(item => {
    if(item.kind==='personal') return `<li class="mini-item"><span class="item-icon purple">${icon('task')}</span><div class="grow">${actionText(item.title,'personal',item.id)}<span class="subline">个人任务</span></div></li>`;
    if(item.needs_ack){
      return `<li class="mini-item"><span class="item-icon red">${icon('alert')}</span><div class="grow">${actionText(item.title,'dispatch',item.id)}<span class="subline"><strong class="late">跨组派发已退回</strong> · ${esc(item.project_name)}</span></div></li>`;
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
function countInit(page){queueMicrotask(() => {const count = document.querySelector(`#${page}-result-count`);if(count && (navPage() === page || navPage() === 'overview' && page === 'tasks' || navPage() === 'projects' && page[0] === 'p')) count.textContent = results(page,false).count;});return '';}
function tabs(page){
  const entries = [['open','待我处理'],['mine','我负责的'],['assigned','我派发的'],['all','全部可见'],['dispatch',`跨组派发 (${(state.dispatch_requests || []).filter(r=>r.status==='pending').length})`]];
  return `<div class="tabs" role="group" aria-label="任务视图">${entries.map(([v,t]) => `<button type="button" data-action="scope" data-page="${page}" data-id="${v}" aria-pressed="${filters[page].scope === v}">${t}</button>`).join('')}</div>`;
}
function conversionBanner(){
  const c = state?.conversion || {};
  const active = (c.pending || 0) + (c.running || 0);
  if(!active) return '';
  return `<div class="convert-banner" role="status"><span class="spinner" aria-hidden="true"></span><div class="grow"><strong>正在转换 ${active} 张图纸的预览</strong><span class="subline">已完成 ${c.ready || 0} 张 · 每批 12 张连续转换，完成后图纸详情里即可查阅</span></div><button type="button" class="text-button" data-action="refresh">刷新进度</button></div>`;
}
function listPage(page){
  const setup = {
    projects:['','搜索项目编号、名称',projectStatus,`${state.dispatch_requests?.length ? btn('跨组派发','board-dispatch',{icon:'task'}) : ''}${canRootTask() ? btn('派发任务','new-task',{icon:'plus'}) : ''}${canProject() ? btn('新建项目','new-project',{icon:'plus',primary:true}) : ''}`],
    tasks:['按负责人、项目和状态查看任务。','搜索任务名称、项目、负责人',taskStatus,canRootTask() ? btn('派发任务','new-task',{icon:'plus',primary:true}) : ''],
    drawings:['文件夹上传的图纸按「图纸包」整包审签、整包盖章；单张图纸也在这里。','搜索图纸包名称、图号、名称、项目',drawingStatus,`${isAdmin() ? btn('CAD 引擎','converter-engine',{icon:'refresh'}) : ''}${btn('连续翻图','viewer-list',{icon:'layers'})}${canDraw() ? `${btn('上传图纸包','drawing-batch',{icon:'folder'})}${btn('新建单张图纸','new-drawing',{icon:'plus',primary:true})}` : ''}`],
    members:['','搜索姓名、专业、分组或角色',roles,managesDirectory() ? btn('新增成员','new-member',{icon:'plus',primary:true}) : '']
  }[page];
  const scoped = page === 'tasks' || page === 'drawings';
  const projectTabs = page==='projects' ? localTabs() : page==='members' ? `<div role="group" aria-label="目录视图" class="directory-modes">${['专业分类','组织架构'].map(mode=>`<button type="button" data-action="directory-view" data-id="${mode}" aria-pressed="${directoryView===mode}">${mode}</button>`).join('')}</div>` : '';
  if(page==='projects' && localDesk.tab==='local'){
    return pageHead('项目','',btn('储存位置','local-storage',{icon:'settings'}))+projectTabs+localProjectsPage();
  }
  return `${pageHead(nav[page][0],setup[0],setup[3])}${projectTabs}<section class="panel" aria-label="${nav[page][0]}列表">${scoped ? tabs(page) : ''}${page==='projects' && typeof projectViewSwitch==='function' ? searchBar(page,setup[1],setup[2],scoped).replace('<span class="bar-end"',projectViewSwitch()+'<span class="bar-end"') : searchBar(page,setup[1],setup[2],scoped)}${page === 'drawings' ? conversionBanner() : ''}<div id="results-${page}">${results(page).html}</div></section>${page==='projects' ? personalSection() : ''}${countInit(page)}`;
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
/* 「项目」页的页签（第五十五版）。所有项目的事都在这一页，每个页签回答一个问题：
   全部项目＝有哪些项目（封面卡片，点进去）；进度表＝每个项目每一步哪天做完、谁负责；人员＝每个人手上有哪些步骤；卡点＝哪里卡住了；
   本地项目流程＝桌面客户端里的本地文件夹。以前「计划」是侧栏里另一页，和这一页各列一遍项目。 */
function localTabs(){
  const onPlan = navPage()==='plan' && typeof planView==='function', current = onPlan ? planView() : localDesk.tab==='local' ? 'local' : 'dispatch';
  const blockers = typeof planView==='function' ? (state.plan_blockers || []).length : 0;
  const items = [['dispatch','全部项目','local-tab'],...(typeof planView==='function' ? [['grid','进度表','view-plan-view'],['people','人员','view-plan-view'],['hours','工时','view-plan-view'],['blockers','卡点','view-plan-view']] : []),['local','本地项目流程','local-tab']];
  return `<div class="tabs project-lines" aria-label="项目的看法">${items.map(([id,name,action])=>`<button type="button" data-action="${action}" data-id="${id}" aria-pressed="${current===id}"><span>${name}</span>${id==='blockers' && blockers ? `<b class="pl-n">${blockers}</b>` : ''}</button>`).join('')}</div>`;
}
function localProjectsPage(){
  if(localDesk.bridgeState!=='ready'){scheduleBrowserFallback();return localBridgeMessage();}
  if(!localDesk.info) return empty('正在读取本地项目','',btn('重新读取','local-tab',{id:'local',icon:'refresh'}));
  const folders=localDesk.info.folders;
  const rows=state.projects.filter(p=>folders[p.id] || p.assignments?.length);
  return `<section class="panel">${rows.length ? table(['已派发项目','项目编号','本机状态',['操作','action-col']],rows.map(p=>`<tr><td>${actionText(p.name,'project',p.id)}</td><td class="mono">${esc(p.code)}</td><td>${folders[p.id]?'已建档':'待建档'}</td><td class="action-col">${btn(folders[p.id]?'查看本地项目':'新建本地项目',folders[p.id]?'local-detail':'local-new',{icon:'folder',id:p.id,compact:true})}</td></tr>`),'本地项目') : empty('暂无已派发的项目')}</section>`;
}
function flowMarkup(p){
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
  const tree=id=>`<ol>${(children.get(id)||[]).map(t=>`<li><strong>${esc(t.title)}</strong><div>${person(t.created_by)} <span aria-label="派发给">→</span> ${person(t.assignee_id)}</div><small>${time(t.created_at,true)}</small>${children.has(t.id)?tree(t.id):''}</li>`).join('')}</ol>`;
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
      if(navPage()==='plan'){location.hash = '#projects';if(id!=='local') return;}
      if(id!=='local'){localDesk.info=null;localDesk.error='';localDesk.bridgeState='unknown';}
      render();
      if(id==='local') await loadLocalProjects();
      return;
    }
    if(action==='flow') return openDialog(`${p.name} · 派发记录`,flowMarkup(p),{wide:true});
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
  return `<section class="personal-section" aria-label="我的个人任务"><header><h2>我的个人任务</h2>${btn('新建个人任务','new-personal',{icon:'plus'})}</header>${tasks.length ? `<ul>${tasks.map(t=>`<li>${actionText(t.title,'personal',t.id)}<span>${t.due_at ? time(t.due_at) : '无截止日期'}</span>${tag(taskStatus,t.status)}</li>`).join('')}</ul>` : '<p class="muted">暂无个人任务</p>'}</section>`;
}
function personalForm(t,preset={}){
  if(!Array.isArray(state.personal_tasks)) return showToast('请在主机重启后台后使用个人任务。',true);
  const statuses={pending:taskStatus.pending,progress:taskStatus.progress,done:taskStatus.done};
  const first=!t && ['pending','progress'].includes(preset.status) ? `<input type="hidden" name="status" value="${preset.status}">` : '';
  dialogForm(t?'编辑个人任务':'新建个人任务',field('title','任务名称',t?.title,{required:true,attrs:'maxlength="120"'})+area('description','任务说明',t?.description,{max:2000})+field('due_at','截止日期',t?.due_at ?? preset.due,{type:'date'})+(t?selectField('status','状态',mapOptions(statuses,t.status),true):first),{form:'personal',id:t?.id,commit:t?'保存修改':'新建个人任务'});
}
function extension(page){
  return `${pageHead(nav[page][0])}<section class="extension">${empty('此模块暂未启用','',btn('返回首页','go-overview',{icon:'back'}))}</section>`;
}
/* 通用图检索：把共享版页面整页嵌进来。
   那个服务自己带 X-Frame-Options: DENY，直连会被浏览器拒绝，所以走 /tools 的只读转发。 */
function generalPage(){
  if(typeof generalView==='function') return generalView();
  const src = `/tools/drawings/${GENERAL_DRAWINGS}/`;
  return `${pageHead('标准图库','按图号、名称、规格查通用图。',
    btn('重新加载','general-reload',{icon:'refresh'}))}
  <section class="panel general-panel" aria-label="标准图库">
    <iframe id="generalFrame" src="${src}" title="标准图库" referrerpolicy="no-referrer"></iframe>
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
    return pageHead('技术协议', '按项目开协议，只给自己参与的项目填。') +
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
  return `${pageHead('技术协议', `${project ? `${esc(project.code)} · ${esc(project.name)}` : ''}　选一个协议开始填写；填完可以直接打印或导出 PDF。`,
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
    return `${pageHead('技术协议', '这个协议还没有表单定义。',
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
  return `${pageHead(`技术协议 · ${spec.title}`, `${project ? `${esc(project.code)} · ${esc(project.name)}` : ''}　${esc(spec.note || '')}`,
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
      <p class="ag-hint">附图在导出时各占一页，排在正文后。支持 PNG、JPG，每张不超过 8 MB。</p>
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
  openDialog('打印预览', `<p class="ag-hint">这是协议的正式版式。按 Ctrl+P 打印，或在新窗口打开后另存。</p>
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

function progressBar(p){
  // 进度用数得出来的事实表示：各审签环节的图纸张数、已盖章张数、任务完成数（见 views.js 的 deliveryBar）。
  if(p?.stats && typeof deliveryBar==='function') return deliveryBar(p);
  return '<span class="muted">—</span>';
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
  const bar = total ? `<div class="people-progress" title="已完成全部任务的人数 / 已派发人数"><span>${done} / ${total} 人完成</span><progress value="${done}" max="${total}" aria-label="${total} 位设计人中 ${done} 位已完成全部任务"></progress></div>` : '<span class="muted">尚未派发</span>';
  return `<td class="design-names">${names.length ? esc(names.join('、')) : '<span class="muted">待派发</span>'}</td><td>${bar}</td>`;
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
  return groups.length ? `<dl class="assignment-list">${groups.map(([title,people])=>`<div><dt>${esc(title)}</dt><dd>${esc(people)}</dd></div>`).join('')}</dl>` : '<span class="muted">尚未派发</span>';
}
function projectTable(items,overviewPage=false){
  if(!overviewPage && typeof projectListTable==='function') return projectListTable(items);
  const teams = !overviewPage && canRootTask() ? projectDesignTeams() : null;
  const scoped = state.user.role === 'lead' ? '（可见）' : '';
  const designHeaders = teams ? ['主要设计人'+scoped,'设计人数进度'+scoped] : [];
  const hdr = ['项目 / 编号',...(!overviewPage?['任务与负责人',...designHeaders]:[]),'交付','状态','项目截止日期',['操作','action-col']];
  return table(hdr,items.map(p => `<tr><td class="wrap">${actionText(p.name,'project',p.id)}<span class="subline mono">${esc(p.code)}</span></td>${overviewPage?'':`<td>${assignmentSummary(p)}</td>`}${teams ? designTeamCells(teams.get(p.id)) : ''}<td class="progress-cell">${progressBar(p)}</td><td>${tag(projectStatus,p.status)}</td><td class="nowrap">${p.due_at ? time(p.due_at) : '未设置'}</td><td class="action-col">${actionText('详情','project',p.id)} ${overviewPage?'':actionText('派发记录','local-flow',p.id)}</td></tr>`),'项目列表');
}
// 表格里一行就是一条记录：点行的任何位置都打开它，名称仍是可以用键盘聚焦的按钮。人用头像加姓名表示。
function personCell(id){return typeof who==='function' ? who(id) : esc(memberName(id));}
function taskTable(items,compact=false){
  if(typeof taskTableX==='function') return taskTableX(items,compact);
  const hdr = compact ? ['任务','负责人','截止日期','状态'] : ['任务','项目','负责人','派发人','截止日期','状态'];
  return table(hdr,items.map(t => `<tr class="row-link" data-action="task" data-id="${t.id}"><td class="wrap">${typeof taskKeyHtml==='function' ? taskKeyHtml(t) : ''}${actionText(t.title,'task',t.id)}${t.parent_id != null && !compact && typeof chip==='function' ? ` ${chip('子任务')}` : ''}</td>${compact ? '' : `<td class="wrap">${typeof projectChip==='function' ? projectChip(t.project_id) : esc(projectName(t.project_id))}</td>`}<td>${personCell(t.assignee_id)}</td>${compact ? '' : `<td>${personCell(t.created_by)}</td>`}<td class="nowrap">${isLate(t) && typeof dueLabel==='function' ? dueLabel(t) : time(t.due_at)}</td><td>${(typeof taskTag==='function' ? taskTag(t) : tag(taskStatus,t.status))}</td></tr>`),'任务列表');
}
function versionCell(d){
  const bits = [];
  if(d.version) bits.push(`<span class="mono">V${esc(d.version)}</span>`);
  if(d.file_size) bits.push(`<span class="subline">${size(d.file_size)}</span>`);
  if(d.pdf_state === 'pending' || d.pdf_state === 'running') bits.push('<span class="subline pending">转换中…</span>');
  if(d.pdf_state === 'failed') bits.push('<span class="subline late">预览失败</span>');
  return bits.join('') || '—';
}
function holderCell(e){return typeof holderHtml==='function' && e.status!=='stamped' ? holderHtml(e) : waitingNames(e);}
function packageTable(items){
  return table(['图纸包','项目','图纸数','当前处理人','状态','更新时间'],
    items.map(s => `<tr class="row-link package-row" data-action="package" data-id="${s.id}"><td class="wrap"><div class="row"><span class="type pack" aria-hidden="true">${icon('folder')}</span><div>${actionText(s.name,'package',s.id)}${typeof taskRefChip==='function' ? taskRefChip(s) : ''}</div></div></td><td class="wrap">${typeof projectChip==='function' ? projectChip(s.project_id) : esc(projectName(s.project_id))}</td><td class="nowrap">${s.count} 张${s.stamped_count ? `<span class="subline">已盖 ${s.stamped_count}</span>` : ''}</td><td>${holderCell(s)}</td><td>${tag(drawingStatus,s.status)}</td><td class="nowrap">${time(s.updated_at)}</td></tr>`),'图纸包列表');
}
function drawingTable(items,compact=false){
  const hdr = compact ? ['图纸','版本','当前处理人','状态'] : ['图纸','项目','版本','当前处理人','状态','更新时间'];
  return table(hdr,items.map(d => `<tr class="row-link" data-action="drawing" data-id="${d.id}"><td class="wrap">${actionText(d.title,'drawing',d.id)}${typeof taskRefChip==='function' ? taskRefChip(d) : ''}<span class="subline mono">${esc(d.code)}</span></td>${compact ? '' : `<td class="wrap">${typeof projectChip==='function' ? projectChip(d.project_id) : esc(projectName(d.project_id))}</td>`}<td>${versionCell(d)}</td><td>${holderCell(d)}</td><td>${tag(drawingStatus,d.status)}</td>${compact ? '' : `<td class="nowrap">${time(d.updated_at)}</td>`}</tr>`),'图纸列表');
}
function memberTable(items){
  return table(['姓名 / 账号','角色','小组','直属上级',...(isAdmin() ? [['操作','action-col']] : [])],items.map(m => { const editable = canEditMember(m); return `<tr><td><div class="row">${avatar(m)}<div>${isAdmin() ? actionText(m.name,'member',m.id) : `<strong class="wrap">${esc(m.name)}</strong>`}<span class="subline">${m.pending ? '账号待开通' : esc(m.username)}</span></div></div></td><td>${tag(roles,m.role)}</td><td class="wrap">${esc(m.team || '—')}</td><td class="wrap">${m.manager_id == null ? '—' : esc(memberName(m.manager_id))}</td>${isAdmin() ? `<td class="action-col">${editable ? actionText('编辑','edit-member',m.id) : '<span class="secondary">—</span>'}</td>` : ''}</tr>`; }),'成员列表');
}
function results(page, includeHtml=true){
  const f = filters[page];
  if(typeof viewResults==='function'){const shown = viewResults(page,includeHtml);if(shown) return shown;}
  if(page==='tasks' && f.scope==='dispatch'){
    const items=(state.dispatch_requests || []).filter(r=>(typeof typeMatch!=='function' || typeMatch(r,f.type)) && (!f.status || r.status===f.status) && (!f.project || String(r.project_id)===f.project) && matches(f.q,r.title,r.project_name,memberName(r.assignee_id),memberName(r.requester_id)));
    return {count:`共 ${items.length} 条申请`, html: includeHtml ? dispatchTable(items) : ''};
  }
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
  }else if(page === 'tasks'){
    items = state.tasks.filter(t => (!f.status || t.status === f.status) && (!f.project || String(t.project_id) === f.project) && (f.scope === 'all' || (f.scope === 'mine' && taskMine(t)) || (f.scope === 'open' && taskMine(t) && t.status !== 'done') || (f.scope === 'assigned' && t.created_by === state.user.id)) && matches(f.q,t.title,t.description,projectName(t.project_id),memberName(t.assignee_id),memberName(t.created_by))).sort(byDue);
    renderTable = taskTable;
    none = '暂无任务';
  }else if(page === 'drawings'){
    // 图纸包先列出来：一个包＝一次审核，打开详情即可整包审签、整包盖章。
    const packs = packages().filter(s => (!f.status || s.status === f.status) && (!f.project || String(s.project_id) === f.project) && (f.scope === 'all' || (f.scope === 'loose' ? !s.task_id && !s.plan_card_id : packageMine(s))) && matches(f.q,s.name,projectName(s.project_id))).sort(byRecent);
    items = state.drawings.filter(d => !d.set_id && (!f.status || d.status === f.status) && (!f.project || String(d.project_id) === f.project) && (f.scope === 'all' || (f.scope === 'loose' ? !d.task_id && !d.plan_card_id : drawingMine(d))) && matches(f.q,d.code,d.title,projectName(d.project_id),d.description)).sort(byRecent);
    renderTable = drawingTable;
    none = '暂无图纸';
    total = packs.length + items.length;
    const both = packs.length > 0 && items.length > 0;
    extra = packs.length ? (typeof foldSection==='function' && both ? foldSection('lib-packs','图纸包',packs.length,packageTable(packs)) + foldHead('lib-sheets','单张图纸',items.length) : `${both ? `<p class="list-caption">图纸包 · ${packs.length}</p>` : ''}${packageTable(packs)}${items.length ? '<p class="list-caption">单张图纸 · ' + items.length + '</p>' : ''}`) : '';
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
  const result = results(page);
  const target = document.querySelector(`#results-${page}`);
  const count = document.querySelector(`#${page}-result-count`);
  if(target) target.innerHTML = result.html;
  if(count) count.textContent = result.count;
  if(typeof taskQuickSync==='function') taskQuickSync(page);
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
  if(kind === 'member' && typeof showPerson==='function' && member(id)) return actionText(memberName(id),'view-person',id);
  if(kind === 'member' && canViewDirectory() && state.org?.nodes.some(n => n.id === id)) return actionText(memberName(id),kind,id);
  return esc(kind === 'project' ? projectName(id) : memberName(id));
}
// 详情弹窗的两栏版式（参照 Jira 工作项与 Lark 记录详情）：左栏是内容，右栏是状态、审签记录和各项属性。
function detailLayout(main,side){return `<div class="dl"><div class="dl-main">${main}</div><aside class="dl-side" aria-label="详情">${side}</aside></div>`;}
function sideStatus(tagHtml){return `<p class="dl-status"><span>状态</span>${tagHtml}</p>`;}
function fieldRows(rows){return `<dl class="fr">${rows.map(([key,value]) => `<div><dt>${headIcon(key)}<span>${esc(key)}</span></dt><dd>${value}</dd></div>`).join('')}</dl>`;}
// 审签记录（参照 Lark 审批详情）：每个环节一行，写明处理人、是否完成以及完成时间。
// signatures：图框里已经落了名字的岗位。以前另有一张「标题栏签名」表，和这里说的是同一件事（谁签了、什么时候），合到这里：
// 已通过的环节下面多一行「已签入图框」或「图框里还没有签名」。
function approvalRecord(d,events=[],signatures=null){
  const step = {draft:'draft',returned:'draft',checking:'checking',reviewing:'reviewing',approving:'approving',awaiting_stamp:'awaiting_stamp',stamped:'awaiting_stamp'}[d.status];
  const stages = [['draft','设计',d.author_id,'submitted'],['checking','标准化',d.checker_id,'checked'],['reviewing','审核',d.reviewer_id,'reviewed'],...(d.approver_id == null ? [] : [['approving','批准',d.approver_id,'approved']]),['awaiting_stamp','盖章',d.stamper_id,'stamped']];
  const at = d.status === 'stamped' ? stages.length : stages.findIndex(([status]) => status === step);
  const last = action => (events || []).filter(e => e.action === action && (!e.version || !d.version || e.version === d.version)).pop();
  // 会签人写在岗位负责人下面；自己设计或标准化的图纸不参与会签。
  const extra = project(d.project_id)?.cosigners || {};
  const person = id => { const m = member(id); return id == null ? '<span class="muted">未指定</span>' : `<span class="who">${m ? avatar(m) : ''}<span>${esc(memberName(id))}</span></span>`; };
  return `<ol class="approval" aria-label="审签进度">${stages.map(([status,label,id,action],index) => {
    const phase = index < at ? 'done' : index === at ? 'current' : 'todo';
    // 已完成的环节只写岗位负责人（会签人的通过见审签记录）；未开始的环节列出届时要签的所有人。
    const people = phase === 'current' && d.stage_signers?.length ? d.stage_signers : phase === 'done' ? [id] : [id,...(extra[status] || []).filter(m => m !== id && ![d.author_id,d.checker_id].includes(m))];
    const several = people.length > 1;
    const signed = phase === 'current' ? (d.stage_signed || []) : [];
    const hit = phase === 'done' ? last(action) : null;
    const note = phase === 'done' ? (hit ? time(hit.created_at,true) : '') : phase === 'todo' ? '' : `<span>${d.status === 'returned' ? '已退回' : d.status === 'draft' ? '草稿' : several ? `已签 ${signed.length}/${people.length}` : '进行中'}</span>`;
    const names = people.map(m => `<span class="ap-person">${person(m)}${phase === 'current' && several ? (signed.includes(m) ? '<em class="ap-ok">已签</em>' : '<em class="ap-wait">待签</em>') : ''}</span>`).join('');
    const role = {draft:'design',checking:'check',reviewing:'review',approving:'approve'}[status];
    const inked = signatures && role && phase === 'done' ? (signatures.some(s => s.role === role) ? `<small class="ap-sig">${icon('check')}<span>已签入图框</span></small>` : `<small class="ap-sig is-none"><span>图框里还没有签名</span></small>`) : '';
    return `<li class="${phase}"${phase === 'current' ? ' aria-current="step"' : ''}><strong>${label}</strong><span class="ap-people">${names}</span>${note ? `<small>${note}</small>` : ''}${inked}</li>`;
  }).join('')}</ol>`;
}
function openDialog(title, content, {wide=false, footer='', form='', id=null, projectId=null, version=null, stage=null, back=false}={}){
  const backButton = back ? `<button type="button" class="button icon dialog-back" data-action="dialog-back" aria-label="返回上一级" title="返回上一级">${icon('back')}</button>` : '';
  const heading = `<header class="dialog-head">${backButton}<h2 id="dialog-title" tabindex="-1">${esc(title)}</h2><button type="button" class="button icon" data-action="close" aria-label="关闭" title="关闭"${form ? ' formnovalidate' : ''}>${icon('close')}</button></header>`;
  const body = `<div class="dialog-body">${form ? '<p class="form-error" role="alert" hidden></p>' : ''}${content}</div>`;
  const actions = footer ? `<footer class="dialog-actions">${footer}</footer>` : '';
  cancelClosing();
  const leaving = typeof dialogLeaving==='function' ? dialogLeaving() : null;
  dialog.classList.toggle('wide',wide);
  dialog.classList.remove('viewer-dialog','review-dialog','review-expanded','peek','person-dialog','fp-dialog','fp-flow-dialog');
  dialog.innerHTML = form ? `<form data-form="${form}" data-id="${esc(id)}" data-project="${esc(projectId)}" data-version="${esc(version)}" data-stage="${esc(stage)}">${heading}${body}${actions}</form>` : heading+body+actions;
  if(!dialog.open) dialog.showModal();
  document.body.classList.add('modal-open');
  dialog.scrollTop = 0;
  if(typeof dialogEntered==='function') dialogEntered(leaving,Boolean(form));
  dialog.querySelector('#dialog-title').focus({preventScroll:true});
}
function coChipHtml(id,key){return `<span class="cosign-chip" data-member="${esc(id)}"><span>${esc(memberName(Number(id)))}</span><button type="button" data-cosign-remove aria-label="移除会签人" title="移除会签人">${icon('close')}</button><input type="hidden" name="${esc(key)}" value="${esc(id)}"></span>`;}
function dialogForm(title,content,opts){
  if(opts.form==='project'){
    const p=project(opts.id) || {};
    const people=state.members.filter(m=>m.active!==0);
    const pick=(key,label,list)=>selectField(key,label,option('','待设置')+peopleOptions(list,p[key]));
    const coChip=(id,key)=>`<span class="cosign-chip" data-member="${id}"><span>${esc(memberName(id))}</span><button type="button" data-cosign-remove aria-label="移除会签人" title="移除会签人">${icon('close')}</button><input type="hidden" name="${key}" value="${id}"></span>`;
    const co=(stage,key)=>`<div class="cosign" data-cosign="${key}"><span class="cosign-label" title="${coRule}">会签人</span><span class="cosign-chips">${(p.cosigners?.[stage] || []).map(id=>coChip(id,key)).join('')}</span><select data-cosign-add aria-label="添加会签人">${option('','添加')+peopleOptions(people)}</select></div>`;
    const coRule='本环节所有人通过后才进入下一环节，任何一人可退回；图框签名由岗位负责人签署';
    content+=`<fieldset class="route"><legend>审签路线</legend><ol class="route-steps"><li><b>设计</b><span class="route-fixed">提交人</span></li><li><b>标准化</b><span class="route-fixed">提交时指定</span></li><li><b>审核</b><div class="route-people">${pick('reviewer_id','审核人',people)}${co('reviewing','co_reviewers')}</div></li><li><b>批准</b><div class="route-people">${pick('approver_id','批准人',people.filter(m=>m.role==='owner'))}${co('approving','co_approvers')}</div></li><li><b>盖章</b>${pick('stamper_id','盖章人',people)}</li></ol><p class="route-note">三个岗位须由不同人员担任，批准人须为超级管理员。</p></fieldset>`;
  }
  const footer = `${btn('取消',opts.returnTo || 'close',{id:opts.id})}<button type="submit" class="button primary">${esc(opts.commit || '保存')}</button>`;
  openDialog(title,content,{...opts,footer});
  if(['drawing','drawing-batch'].includes(opts.form)){bindProjectRoute();if(typeof bindTaskLink==='function') bindTaskLink();}
  if(opts.form==='project'){
    // 同一个人在审签路线里只能出现一次：岗位和会签人里已经选中的人，在其余下拉里置灰。
    const form=dialog.querySelector('form'), keys=['reviewer_id','approver_id','stamper_id'];
    const chips=()=>[...form.querySelectorAll('.cosign-chip')].map(chip=>chip.dataset.member);
    const sync=()=>{
      const roles=keys.map(key=>form.elements[key].value).filter(Boolean), extra=chips();
      for(const key of keys){const taken=new Set([...roles.filter(value=>value!==form.elements[key].value),...extra]);for(const o of form.elements[key].options) o.disabled=Boolean(o.value) && taken.has(o.value);}
      const all=new Set([...roles,...extra]);
      for(const add of form.querySelectorAll('[data-cosign-add]')) for(const o of add.options) o.disabled=Boolean(o.value) && all.has(o.value);
    };
    form.addEventListener('change',event=>{
      const add=event.target.closest('[data-cosign-add]');
      if(add && add.value){
        const box=add.closest('.cosign');
        box.querySelector('.cosign-chips').insertAdjacentHTML('beforeend',coChipHtml(add.value,box.dataset.cosign));
        add.value='';
        if(typeof comboLabel==='function' && add.parentElement.classList.contains('combo')) comboLabel(add.parentElement);
      }
      if(add || keys.includes(event.target.name)) sync();
    });
    form.addEventListener('click',event=>{const remove=event.target.closest('[data-cosign-remove]');if(remove){remove.closest('.cosign-chip').remove();sync();}});
    sync();
  }
}
/* ---------- 操作结果弹窗 ---------- */
function resultDialog({tone='success',title,message='',rows=[],primary={label:'知道了',action:'close'},secondary=null}){
  const symbol = tone === 'warn' ? 'alert' : tone === 'success' ? 'check' : 'inbox';
  const actionButton = (item,primaryStyle) => `<button type="button" class="button ${primaryStyle ? 'primary' : ''}" data-action="${esc(item.action || 'close')}"${item.id == null ? '' : ` data-id="${esc(item.id)}"`}>${esc(item.label)}</button>`;
  const visible = rows.filter(row => row[1] != null && row[1] !== '');
  cancelClosing();
  const leaving = typeof dialogLeaving==='function' ? dialogLeaving() : null;
  dialog.classList.remove('wide','peek','person-dialog');
  queueMicrotask(()=>{if(typeof dialogEntered==='function') dialogEntered(leaving,false);});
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
function drawingRevisionResult(id,version,filename){
  const d=fromId(state.drawings,String(id));
  if(!d?.set_id) return drawingUploadResult(id,version,filename,false);
  resultDialog({title:`V${version} 修订文件已保存`,message:'图纸包已退回。改完包里的图纸后，重新提交整包。',
    rows:[['图纸',drawingLabel(d)],['文件',esc(filename)]],primary:{label:'返回图纸包清单',action:'package',id:d.set_id}});
}
function drawingDecisionResult(id,decision,stage){
  const d = fromId(state.drawings,String(id));
  const stageName = {checking:'标准化',reviewing:'审核',approving:'批准'}[stage] || '审签';
  const passed = decision === 'approve';
  const next = d?.current_assignee_id == null ? null : memberName(d.current_assignee_id);
  if(passed && d?.status === stage) return resultDialog({tone:'success',title:`${stageName}会签通过`,message:`还需 <b>${waitingNames(d)}</b> 通过。`,rows:[['图纸',drawingLabel(d)],['版本',`V${d.version}`]],primary:{label:'查看图纸',action:'open-drawing',id:String(id)},secondary:{label:'关闭',action:'close'}});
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
function taskDispatchResult(ids, requestIds=[]){
  const tasks = ids.map(item => fromId(state.tasks,String(item))).filter(Boolean);
  const requests=requestIds.map(id=>fromId(state.dispatch_requests,String(id))).filter(Boolean);
  if(!tasks.length && !requests.length) return closeDialog();
  const issued=tasks.map(t=>[`${memberName(t.assignee_id)} · 已派发`,esc(t.title)]);
  const pending=requests.map(r=>[`${memberName(r.assignee_id)} · 待审批`,`${esc(r.title)}<small class="subline">审批 ${esc(memberName(r.approver_id))} · 抄送 ${esc(memberName(r.cc_id))}</small>`]);
  resultDialog({
    tone:'success',
    title:'派发结果',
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
    rows:p ? [['状态',tag(projectStatus,p.status)],['项目截止日期',p.due_at ? time(p.due_at) : '未设置']] : [],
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
    title:'整包已提交审签',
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
  if(passed && s?.status === stage) return resultDialog({tone:'success',title:`整包${stageName}会签通过`,message:`还需 <b>${waitingNames(s)}</b> 通过。`,rows:[['图纸包',esc(s.name || '')],['图纸数',`${s.count || 0} 张`]],primary:{label:'查看图纸包',action:'package',id:String(id)},secondary:{label:'关闭',action:'close'}});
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
    case 'drawing-revise': return drawingRevisionResult(focusId,result.version,filename);
    case 'drawing-approve': return drawingDecisionResult(focusId,'approve',stage);
    case 'drawing-return': return drawingDecisionResult(focusId,'return',stage);
    case 'drawing-stamp': return drawingStampResult(focusId,Boolean(result.stamped));
    case 'package-submit': return packageSubmitResult(focusId,Number(result.count) || 0);
    case 'package-approve': return packageDecisionResult(focusId,'approve',stage);
    case 'package-return': return packageDecisionResult(focusId,'return',stage);
    case 'task': return typeof taskAssigned==='function' ? taskAssigned(result.ids || [],result.request_ids || [],created ? null : focusId) : taskDispatchResult(result.ids || [],result.request_ids || []);
    case 'personal': closeDialog();return showToast(created?'个人任务已添加':'个人任务已更新');
    case 'dispatch-decision': return showDispatch(focusId);
    case 'dispatch-ack':
      document.querySelector(`#notices [data-kind="dispatch"][data-id="${focusId}"]`)?.closest('.notice-card')?.remove();
      closeDialog();
      return showToast('已知晓，本条已移除');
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
// 项目不再用弹窗展示：打开项目就是进入项目页（任务、图纸、分工三个页签，见 project.js）。
// 点项目先出一个弹窗看概况（project.js 的 projectPeek）；弹窗右上角的展开按钮才进入项目页。
function showProject(p){
  if(typeof projectPeek==='function') return projectPeek(p);
  closeDialog();
  location.hash = `#projects/project/${p.id}`;
}
function projectForm(p){
  // 新建项目走三步的向导（work.js）：选计划模板、填交底日期、定负责人。编辑还是这一张表。
  if(!p && typeof wkProjectWizard==='function' && state.plan_templates) return wkProjectWizard();
  dialogForm(p ? '编辑项目' : '新建项目',`<div class="form-grid">${field('code','项目编号',p?.code,{required:true,attrs:'maxlength="40"'})}${field('name','项目名称',p?.name,{required:true,attrs:'maxlength="120"'})}${selectField('status','状态',mapOptions(projectStatus,p?.status || 'active'),true)}${field('due_at','项目截止日期',p?.due_at,{type:'date'})}${state.plan_templates ? field('kickoff_at','交底日期',p?.kickoff_at,{type:'date'}) : ''}</div>${area('description','项目说明',p?.description)}`,{form:'project',id:p?.id,returnTo:p ? 'project' : '',commit:p ? '保存修改' : '新建项目'});
}
function projectDeleteForm(p){
  dialogForm('删除项目',`<p class="notice">删除后，这个项目的任务、图纸、图纸包和协议数据都会一起清掉，无法恢复。<br>只是收尾的项目，用「编辑项目 → 状态改成已关闭」更稳妥。</p>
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
function showTask(t){
  const descendants = state.tasks.filter(item => item.parent_id === t.id && item.project_id === t.project_id).sort(byDue);
  // 顶部是进度条和下一步的那一个动作（见 project.js 的 taskHeader）；状态不再用下拉框去选。
  const head = typeof taskHeader==='function' ? taskHeader(t,descendants) : `<div class="detail-actions">${t.can_update ? btn('更新状态','task-status',{id:t.id,icon:'edit',primary:true}) : ''}</div>`;
  const finished = descendants.filter(item => item.status === 'done').length;
  // 排法（第三十九版改回来的）：凡是要动手的都在左边主栏，按这件事怎么做的顺序排——
  // 下一步、说明、图纸（交付物：上传、送审都在这里，还没有图纸时是最显眼的一块）、子任务、附件、评论。
  // 这条任务已经拆了子任务的，子任务排在图纸前面（活在下一级手里）。右边资料栏只放看一眼的：进度、项目和人、日期、类型、派发链。
  const docsHtml = typeof taskDocsSection==='function' ? taskDocsSection(t) : '';
  openDialog(t.title,detailLayout(`${head}${description(t.description)}${descendants.length ? '' : docsHtml}${typeof subtaskSection==='function' ? subtaskSection(t,descendants) : descendants.length ? detail(`子任务（${finished}/${descendants.length}）`,taskTable(descendants,true)) : ''}${descendants.length ? docsHtml : ''}${typeof threadSection==='function' ? `${threadSection(t,'files')}${threadSection(t,'talk')}` : ''}`,`${sideStatus(typeof taskTag==='function' ? taskTag(t) : tag(taskStatus,t.status))}${fieldRows([['所属项目',recordLink('project',t.project_id)],['负责人',recordLink('member',t.assignee_id)],['派发人',recordLink('member',t.created_by)],['截止日期',`<span class="${isLate(t) ? 'late' : ''}">${time(t.due_at)}${isLate(t) ? ' · 已逾期' : ''}</span>`],['更新时间',time(t.updated_at,true)]])}${t.parent_id != null ? detail('派发链',taskChain(t)) : ''}`),{wide:true});
  if(typeof taskDialogArrange==='function') taskDialogArrange();
  if(typeof taskNav==='function') taskNav(t);
  if(typeof markDialog==='function') markDialog('task',t.id);
  if(typeof threadMount==='function') threadMount(t.id);
}
const dispatchStatus={pending:['待审批','blue'],approved:['已派发','green'],rejected:['已退回','red'],cancelled:['已撤回','gray']};
function dispatchTable(items){
  if(!items.length) return empty('暂无跨组派发申请');
  return table(['任务 / 项目','负责人','与我相关','状态'],items.map(r=>`<tr><td>${actionText(r.title,'dispatch',r.id)}<small class="subline">${esc(r.project_name)}</small></td><td>${esc(memberName(r.assignee_id))}</td><td>${[r.approver_id===state.user.id?'审批':'',r.cc_id===state.user.id?'抄送':'',r.requester_id===state.user.id?'发起':''].filter(Boolean).join(' / ')}</td><td>${tag(dispatchStatus,r.status)}</td></tr>`),'跨组派发');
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
  const stepState = r.status==='approved' ? 2 : r.status==='pending' ? 1 : -1;
  const steps = [['申请',memberName(r.requester_id),true],['直属上级审批',memberName(r.approver_id),stepState > 1],['派给负责人',memberName(r.assignee_id),stepState > 1]];
  const track = stepState < 0 ? '' : `<ol class="tk-steps dp-steps" aria-label="跨组派发的步骤">${steps.map(([label,name,ok],i)=>`<li class="${ok ? 'is-done' : i===stepState ? 'is-now' : ''}"><i aria-hidden="true">${ok ? icon('check') : ''}</i><b>${label}</b><small><span>${esc(name)}</span></small></li>`).join('')}</ol>`;
  const next = r.status!=='pending' ? '' : `<p class="dp-next">${approve ? `同意后，任务会派给 ${esc(memberName(r.assignee_id))}，${esc(memberName(r.requester_id))} 会收到通知。退回要写明原因。` : cancel ? `${esc(memberName(r.approver_id))} 同意后，任务才会派给 ${esc(memberName(r.assignee_id))}；同意或退回你都会收到通知。` : `等 ${esc(memberName(r.approver_id))} 审批。`}</p>`;
  openDialog('跨组派发申请',track+next+info+(approve?area('note','处理意见（退回时必填）','',{max:1000}):''),{id:r.id,form,footer:btn('关闭','close')+(cancel?decision('cancel','撤回申请'):'')+(approve?decision('reject','退回')+decision('approve','同意派发'):'')+acknowledge});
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
    return `<label class="report-person"><input type="checkbox" name="assignee_ids" value="${m.id}"${route.blocked ? ' disabled' : ''}><span><strong>${esc(m.name)}</strong> <small>${esc(roles[m.role][0])} · ${esc(m.team)}</small>${routing ? `<small class="subline">${esc(routing)}</small>` : ''}</span></label>`;
  }
  return `<fieldset class="field dispatch-roster"><legend>负责人</legend><label class="search roster-search">${icon('search')}<input type="search" data-roster-search aria-label="搜索成员" placeholder="搜索姓名、分组或角色"></label><div class="assignees dispatch-picker">${reportingTree(people,row,state.user.id)}</div></fieldset>`;
}
function taskForm(parent,selectedProject,preset={}){
  if(!state.dispatch_routes || !Array.isArray(state.dispatch_requests)){
    openDialog('派发任务',empty('后台需要重启','请重启工作台后台，然后刷新页面使用分人派发。'),{footer:btn('关闭','close')});
    return;
  }
  const projects = activeProjects();
  const people = state.members.filter(m=>m.active!==0);
  if(!parent && !projects.length){openDialog('派发任务',empty('暂无可用项目',canProject() ? '请先新建项目。' : '',canProject() ? btn('新建项目','new-project',{icon:'plus',primary:true}) : ''));return;}
  if(!people.length){openDialog('派发子任务',empty('暂无可选负责人','当前账号没有可派发任务的成员。'));return;}
  // 版式（参照 Lark 新建任务）：左边自上而下填「要做什么、哪个项目、什么时候交、补充说明」，右边选「谁来做」。
  // 默认一份内容派给所选的每个人；需要每人不同的名称和日期时，再勾「单独填写」。
  const firstStatus = preset.status === 'pending' ? 'pending' : 'progress';
  const ccRole=state.user.role==='lead'?'admin':'owner';
  const ccField=selectField('cc_id','抄送'+roles[ccRole][0],option('','请选择')+peopleOptions(people.filter(m=>m.role===ccRole)));
  const limit = parent?.due_at ? String(parent.due_at).slice(0,10) : '';
  const star = ' <span class="muted" aria-hidden="true">*</span>';
  const head = parent ? `<p class="tf-parent">${icon('task')}<span>父任务</span><b>${esc(parent.title)}</b>${limit ? `<span class="due">截止 ${esc(limit)}</span>` : ''}</p>` : '';
  const main = `${head}<div class="field tf-title"><label for="field-title">任务名称${star}</label><input id="field-title" name="title" type="text" maxlength="160" required autocomplete="off"></div>
    <div class="form-grid">${parent ? '' : selectField('project_id','所属项目',option('','请选择项目',selectedProject)+projects.map(p => option(p.id,`${p.code} · ${p.name}`,selectedProject)).join(''),true)}<div class="field tf-due"><label for="field-due_at">截止日期${star}</label><input id="field-due_at" name="due_at" type="date" value="${esc(preset.due || '')}" required${limit ? ` max="${esc(limit)}"` : ''}>${typeof dueQuick==='function' ? dueQuick(limit) : ''}</div>${taskTypeField(parent?.task_type || preset.type || '')}<fieldset class="field pick2"><legend>派发后</legend><div class="pick2-row"><label><input type="radio" name="status" value="progress"${firstStatus==='progress' ? ' checked' : ''}><span>立即开始</span></label><label><input type="radio" name="status" value="pending"${firstStatus==='pending' ? ' checked' : ''}><span>稍后开始</span></label></div></fieldset></div>
    ${area('description','任务说明')}
    <div data-cc hidden>${ccField}</div>
    <label class="tf-split"><input type="checkbox" data-split><span>为每位负责人单独填写名称和截止日期</span></label><input type="hidden" name="dispatch_mode" value="shared">
    <div class="tf-rows" data-personal hidden></div>`;
  const side = `<div class="tf-picked"><p class="tf-picked-head"><span>负责人${star}</span><b data-count>0</b></p><div class="tf-chips" data-picked></div></div>${dispatchPicker(people)}`;
  dialogForm(parent?'派发子任务':'派发任务',`<div class="tf"><div class="tf-main">${main}</div><aside class="tf-side">${side}</aside></div>`,{form:'task',id:parent?.id,projectId:parent?.project_id,returnTo:parent?'task':'',commit:'派发任务',wide:true});
  const form=dialog.querySelector('form');
  const personal=form.querySelector('[data-personal]'), split=form.querySelector('[data-split]');
  const update=()=>{
    const selected=[...form.querySelectorAll('[name=assignee_ids]:checked')].map(box=>Number(box.value));
    form.querySelector('[data-count]').textContent=selected.length;
    form.querySelector('[data-picked]').innerHTML=selected.length ? selected.map(id=>{
      const route=state.dispatch_routes?.[id] || {};
      return `<span class="tf-chip${route.cross ? ' is-cross' : ''}">${avatar(member(id))}<span>${esc(memberName(id))}</span>${route.cross ? `<small>需 ${esc(memberName(route.approver_id))} 审批</small>` : ''}<button type="button" data-unpick="${id}" aria-label="移除" title="移除">${icon('close')}</button></span>`;
    }).join('') : '<span class="tf-none">在下面勾选</span>';
    const individual=split.checked;
    form.elements.dispatch_mode.value=individual?'individual':'shared';
    for(const name of ['title','due_at']){const input=form.elements[name];input.disabled=individual;input.closest('.field').hidden=individual;}
    const cc=form.querySelector('[data-cc]');
    cc.hidden=!selected.some(id=>state.dispatch_routes?.[id]?.cross && !state.dispatch_routes[id].cc_id);
    form.elements.cc_id.required=!cc.hidden;
    form.elements.cc_id.disabled=cc.hidden;
    personal.hidden=!individual;
    for(const id of selected){
      if(personal.querySelector(`[data-person="${id}"]`)) continue;
      personal.insertAdjacentHTML('beforeend',`<fieldset class="tf-row" data-person="${id}"><legend>${esc(memberName(id))}</legend><input name="title_${id}" type="text" maxlength="160" required aria-label="任务名称" placeholder="任务名称" value="${esc(form.elements.title.value)}"><input name="due_at_${id}" type="date" required aria-label="截止日期" value="${esc(form.elements.due_at.value)}"${limit ? ` max="${esc(limit)}"` : ''}><input type="hidden" name="description_${id}"></fieldset>`);
    }
    for(const group of personal.children) group.hidden=group.disabled=!individual || !selected.includes(Number(group.dataset.person));
    if(selected.length && typeof clearFieldError==='function') clearFieldError(form.querySelector('.dispatch-roster'));
  };
  form.addEventListener('change',event=>{if(event.target.name==='assignee_ids' || event.target.matches('[data-split]')) update();});
  form.addEventListener('click',event=>{
    const remove=event.target.closest('[data-unpick]');
    if(remove){const box=form.querySelector(`[name=assignee_ids][value="${remove.dataset.unpick}"]`);if(box){box.checked=false;update();}}
    const quick=event.target.closest('[data-due-quick]');
    if(quick){form.elements.due_at.value=quick.dataset.dueQuick;form.elements.due_at.dispatchEvent(new Event('input',{bubbles:true}));}
  });
  // 单独填写时，说明仍是同一份：提交前抄到每个人名下。
  form.addEventListener('submit',()=>{for(const copy of form.querySelectorAll('input[type=hidden][name^="description_"]')) copy.value=form.elements.description.value;},true);
  update();
  if(typeof taskFormEnhance==='function') taskFormEnhance(form);
  form.elements.title.focus({preventScroll:true});
}
function taskStatusForm(t){
  dialogForm('更新任务状态',`<p class="description">${esc(t.title)}</p>${selectField('status','新状态',mapOptions(taskStatus,t.status),true)}`,{form:'task-status',id:t.id,returnTo:'task',commit:'更新状态'});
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
function reviewFrame(id,version,page=1){return `<iframe class="markup-frame" title="图纸批注编辑器" allowfullscreen src="/review?id=${Number(id)}&amp;v=${Number(version)}&amp;page=${Number(page)}"></iframe>`;}
function openReviewWindow(id,version,page=1){
  const bridge=window.pywebview?.api;
  if(bridge?.open_review)return bridge.open_review(Number(id),Number(version),Number(page));
  if(bridge){openDialog('图纸查阅',reviewFrame(id,version,page),{wide:true,back:true});detailBack={kind:'drawing',id};dialog.classList.add('review-expanded');return;}
  window.open(`/review?id=${Number(id)}&v=${Number(version)}&page=${Number(page)}`,'_blank','noopener');
}
window.addEventListener('message',e=>{const frame=dialog.querySelector('.markup-frame');if(e.origin===location.origin&&frame&&e.source===frame.contentWindow&&e.data?.deskReview==='expand')dialog.classList.toggle('review-expanded');});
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
    return `<div class="review-loading" role="status"><span class="spinner" aria-hidden="true"></span><span>正在把 DWG 转成 PDF 预览…<br><small>首次转换要启动 CAD，约 10–30 秒，完成后这里自动刷新。</small></span></div>`;
  }
  if(!preview && state === 'failed'){
    const error = phase.error || '';
    const missingKernel = /未找到 CAD 转换运行时|未找到转换内核/.test(error);
    const remedy = missingKernel ? '请管理员配置 CAD 转换内核和运行时，再点「重新转换」。' : '请根据错误信息处理后，再点「重新转换」。';
    return `<div class="review-empty"><strong>原图已上传，PDF 预览生成失败</strong><p>${esc(error)}</p>${originalDownload(d,phase.version || d.version)}<p>${remedy}在线审签和受控盖章需要可用的 PDF。</p></div>`;
  }
  if(!preview){
    return `<div class="review-empty"><strong>此格式暂无在线预览</strong><p>DWG 自动转成 PDF，PDF 直接显示；其他格式请下载原图。</p></div>`;
  }
  const markupReady=typeof d.can_annotate==='boolean';
  if(!review.mode&&markupReady)return `${d.can_stamp&&!d.set_id?btn('盖章定位','review-stamp',{id:d.id,icon:'stamp'}):''}${reviewFrame(d.id,preview.version,review.page)}`;
  const seal = review.mode && !d.has_stamped_pdf ? `<img class="seal-ghost" src="/api/seal.png" alt="待放置的印章" style="--cx:${review.x};--cy:${review.y};--seal:${review.size}">` : '';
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
  return `${markupReady?'':'<p class="notice">当前后台尚未升级，暂为只读预览。重启后台后可使用图形批注。</p>'}${bar}${stampBar}<div class="review-stage"><div class="review-page${review.mode ? ' stamping' : ''}" style="--zoom:${review.zoom}"><img class="page" src="/api/drawings/${encodeURIComponent(d.id)}/versions/${encodeURIComponent(review.version)}/pages/${review.page}?r=${encodeURIComponent(preview.signRev || '')}${d.has_stamped_pdf ? '&amp;controlled=1' : ''}" alt="${esc(d.title)} 第 ${review.page} 页" draggable="false">${seal}</div></div>`;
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
  const body = dialog.querySelector('.dialog-body');
  const current = () => dialog.open && body.isConnected && review.id === id;
  reviewTimer = setTimeout(async () => {
    if(!current()) return;
    try {
      const payload = await api(`drawings/${encodeURIComponent(id)}`);
      if(!current()) return;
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
  const stages = [['draft','设计',d.author_id],['checking','标准化',d.checker_id],['reviewing','审核',d.reviewer_id],...(d.approver_id == null ? [] : [['approving','批准',d.approver_id]]),['awaiting_stamp','盖章',d.stamper_id]];
  const at = d.status === 'stamped' ? stages.length : stages.findIndex(([status]) => status === step);
  return `<ol class="workflow" aria-label="图纸流程">${stages.map(([status,label,id],index) => `<li${index === at ? ' class="current" aria-current="step"' : index < at ? ' class="done"' : ''}><strong>${label}</strong><small>${esc(memberName(id))}</small></li>`).join('')}</ol>`;
}
function drawingEvents(events){
  return events?.length ? `<ol class="timeline">${events.slice().reverse().map(e => `<li><strong>${actions[e.action] || '处理图纸'}</strong> <small class="muted">${e.version ? `V${esc(e.version)} · ` : ''}${esc(memberName(e.actor_id))} · ${time(e.created_at,true)}</small>${description(e.note)}</li>`).join('')}</ol>` : empty('暂无审签记录');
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
function drawingFileField(label){
  return field('file',label,'',{type:'file',required:true,attrs:'accept=".pdf,.dwg,.dxf,.step,.stp,.sldprt,.sldasm,.slddrw"',hint:`PDF、DWG、DXF、STEP/STP 或 SolidWorks 文件，单个最大 ${size(LIMITS.file)}。`});
}
function returnedDrawingForm(d,versions,events){
  const current=versions.find(v=>v.version===d.version);
  const lastReturn=events.filter(e=>e.action==='returned').pop();
  return `<form class="drawing-revision" data-form="drawing-revise" data-id="${d.id}" data-version="${d.version}">
    <h3>更换修订图纸</h3>
    ${lastReturn?.note?`<p class="revision-reason"><b>退回意见</b> ${esc(lastReturn.note)}</p>`:''}
    <p class="subline">当前文件 · V${d.version} · ${esc(current?.filename || d.code)}</p>
    <p class="form-error" role="alert" hidden></p>
    ${drawingFileField('选择修改后的文件')}
    <div class="revision-submit">${field('note','修订说明（选填）','',{attrs:'maxlength="2000"'})}
    <button type="submit" class="button primary">${icon('upload')}${d.set_id?'保存修订文件':'上传并重新送审'}</button></div></form>`;
}
function renderDrawing({drawing:d,events,versions,preview,preview_state,package:pkg,signatures=[],annotations=[],issues=[]}){
  const cached = fromId(state.drawings,String(d.id));
  if(cached) Object.assign(cached,d);
  reviewPayload = {drawing:d,events,versions,preview,preview_state,package:pkg,signatures,annotations,issues};
  syncReview(d,preview,preview_state);
  if(d.set_id) d={...d,can_stamp:false,has_stamped_pdf:d.has_stamped_pdf && pkg?.status==='stamped'};
  const stampedPdf = d.has_stamped_pdf ? `<a class="button" href="/api/drawings/${encodeURIComponent(d.id)}/stamped.pdf" download>${icon('download')}带章 PDF</a>` : '';
  const revising = d.status === 'returned' && d.can_submit;
  const upload = revising ? '' : d.can_submit
    ? btn(d.version ? '提交新版本' : '上传图纸','drawing-submit',{id:d.id,icon:'upload',primary:true})
    : d.can_reupload ? btn('上传新版本','drawing-submit',{id:d.id,icon:'upload'}) : '';
  const retry = preview_state?.state === 'failed' ? btn('重新转换','drawing-reconvert',{id:d.id,icon:'refresh'}) : '';
  const edit = d.can_edit ? btn('改图号/名称','edit-drawing',{id:d.id,icon:'edit'}) : '';
  const pack= pkg && packageOf(pkg.id);
  const controls = `${viewerReturn ? btn('返回连续翻图','viewer-back',{icon:'back'}) : ''}${pkg?btn('图纸包清单','package',{id:pkg.id,icon:'layers'}):''}${upload}${retry}${edit}${d.can_decide ? `${btn('退回修改','drawing-return',{id:d.id})}${btn('审签通过','drawing-approve',{id:d.id,primary:true})}` : ''}${pack?.can_decide?btn('退回整包','review-pack-return',{id:pack.id})+btn('整包审签通过','review-pack-approve',{id:pack.id,primary:true}):''}${pack?.can_stamp?btn('整包盖章','review-pack-stamp',{id:pack.id,icon:'stamp'}):''}${d.can_stamp ? btn('登记盖章','drawing-stamp',{id:d.id,icon:'stamp',primary:true}) : ''}${stampedPdf}`;
  const packageNote = pkg ? `<p class="notice">这张图属于图纸包「${esc(pkg.name)}」，审签与盖章在图纸包里整包完成。</p>` : '';
  openDialog(d.title,detailLayout(`${controls ? `<div class="detail-actions">${controls}</div>` : ''}${packageNote}${description(d.description)}${detail('图纸查阅',reviewHtml(d,preview,preview_state))}${detail('版本与文件',drawingVersions(d,versions))}${detail('审签记录',drawingEvents(events))}`,`<h3 class="dl-title">审签进度</h3>${approvalRecord(d,events,signatures || [])}${fieldRows([['所属项目',recordLink('project',d.project_id)],...(pkg ? [['所属图纸包',actionText(pkg.name,'package',pkg.id)]] : []),...(d.folder ? [['来源目录',esc(d.folder)]] : []),['更新时间',time(d.updated_at,true)],...(d.stamp_reference ? [['盖章凭据',esc(d.stamp_reference)]] : []),...(d.has_stamped_pdf ? [['印章位置',`第 ${Number(d.stamp_page) + 1} 页`]] : [])])}`),{wide:true,back:Boolean(detailBack)});
  const body=dialog.querySelector('.dialog-body'), section=body.querySelector('.detail-section');
  // 顶上一行摘要一直都有：状态、图号、版本、现在在谁手里，右边是能做的操作。右栏就不再重复这几项。
  const actions=body.querySelector('.detail-actions');
  const head=document.createElement('div');head.className='review-summary';
  const holders = d.status==='stamped' ? '' : waitingNames(d);
  head.innerHTML=`<span class="rs-facts">${tag(drawingStatus,d.status)}<b class="mono">${esc(d.code)}</b><span>${d.version ? `V${esc(d.version)}` : '未提交'}</span>${holders ? `<span class="rs-wait"><span>当前处理人</span>${holders}</span>` : ''}</span>`;
  body.prepend(head);if(actions)head.append(actions);
  if(preview || revising){
    dialog.classList.add('review-dialog');
    head.after(section);
    if(revising) head.insertAdjacentHTML('afterend',returnedDrawingForm(d,versions,events));
  }
  bindReview();
  drawingNotes(d,annotations);
  deliveryControls(d,false);
  if(preview_state && (preview_state.state === 'pending' || preview_state.state === 'running')) schedulePreview(d.id);
}
async function asyncDetail(title, load, renderView, retry, id){
  const seq = ++dialogSeq;
  openDialog(title,'<div class="row" role="status"><span class="spinner" aria-hidden="true"></span>正在加载…</div>');
  try {
    const payload = await load();
    if(dialog.open && seq === dialogSeq){renderView(payload);if(id != null && typeof markDialog==='function') markDialog(retry,id);}
  } catch(error){
    if(dialog.open && seq === dialogSeq) openDialog(title,`<p class="form-error" role="alert">${esc(error.message)}</p>${btn('重试',retry,{id,icon:'refresh'})}`);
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
    ? '<p class="notice">原来选的 CAD 已不在这台主机上，现在按自动选择。请重新选一个。</p>'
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
function contextProject(){
  const open = activeProjects();
  const ok = pid => open.some(p=>String(p.id)===String(pid)) ? String(pid) : '';
  const here = typeof projectCtx==='function' && navPage()==='projects' ? projectCtx() : '';
  if(here) return ok(here);
  const filtered = ['tasks','drawings'].includes(navPage()) ? filters[navPage()]?.project : '';
  if(filtered) return ok(filtered);
  return open.length===1 ? String(open[0].id) : '';
}
function drawingForm(selectedProject,selectedTask=''){
  if(typeof setTaskLink==='function') setTaskLink(selectedTask);
  const projects = activeProjects();
  if(!projects.length){openDialog('新建单张图纸',empty('暂无可用项目',canProject() ? '请先新建项目。' : '',canProject() ? btn('新建项目','new-project',{icon:'plus',primary:true}) : ''));return;}
  const reviewers = state.members.filter(m => m.id !== state.user.id);
  if(reviewers.length < 2 || state.members.length === 0){openDialog('新建单张图纸',empty('缺少可选审签人','设计、标准化与审核至少需要三名不同人员。'));return;}
  dialogForm('新建单张图纸',`${selectField('project_id','所属项目',option('','请选择项目',selectedProject)+projects.map(p => option(p.id,`${p.code} · ${p.name}`,selectedProject)).join(''),true)}${typeof taskLinkField==='function' ? taskLinkField() : ''}<div class="form-grid">${field('code','图纸编号','',{required:true,attrs:'maxlength="64"'})}${field('title','图纸名称','',{required:true,attrs:'maxlength="120"'})}</div>${area('description','图纸说明')}${field('file','图纸文件（可以稍后再传）','',{type:'file',attrs:'accept=".pdf,.dwg,.dxf,.step,.stp,.sldprt,.sldasm,.slddrw"',hint:'选了文件就直接送审；不选可以以后再传。'})}<p class="notice">你是设计人。标准化、审核、批准要由不同的人担任，盖章人可以兼任。</p><div class="form-grid">${selectField('checker_id','标准化人',option('','请选择')+peopleOptions(reviewers),true)}${selectField('reviewer_id','审核人',option('','请选择')+peopleOptions(reviewers),true)}${selectField('approver_id','批准人',option('','不设置 · 三级审签')+peopleOptions(reviewers))}${selectField('stamper_id','盖章人',option('','请选择')+peopleOptions(state.members),true)}</div>`,{form:'drawing',commit:'新建单张图纸'});
}
function bindProjectRoute(){
  const form=dialog.querySelector('form'), select=form?.elements.project_id;
  if(!select) return;
  function update(){
    const p=project(Number(select.value));
    for(const key of ['reviewer_id','approver_id','stamper_id']){
      const field=form.elements[key];field.replaceChildren(new Option(p?.[key] ? memberName(p[key]) : p ? '项目未设置' : '先选项目',p?.[key] || ''));
    }
    const hint=form.querySelector('p.notice');if(hint && form.dataset.form==='drawing')hint.textContent='审核、批准与内勤盖章沿用项目岗位。';
    // 标准化人：这个项目里我上一次选的是谁，就先选上，可以改。
    const checker=form.elements.checker_id;
    if(checker && p && (!checker.value || checker.dataset.auto==='1')){
      const mine=[...state.drawings,...(typeof packages==='function' ? packages() : [])].filter(e=>e.project_id===p.id && e.author_id===state.user.id && e.checker_id).sort((x,y)=>String(y.created_at || y.updated_at || '').localeCompare(String(x.created_at || x.updated_at || '')))[0];
      if(mine && [...checker.options].some(o=>o.value===String(mine.checker_id))){checker.value=String(mine.checker_id);checker.dataset.auto='1';}
    }
  }
  select.addEventListener('change',update);update();
}
function drawingSubmit(d){
  const restart = d.can_reupload && !d.can_submit
    ? `<p class="notice" role="alert">当前版本正在审签（${esc(drawingStatus[d.status]?.[0] || '审签中')}）。上传新版本会作废本轮审签，流程从标准化重新开始。</p>`
    : '';
  dialogForm(d.version ? '提交新版本' : '上传图纸',`${restart}${drawingFileField('图纸文件')}${area('note','提交说明','',{max:2000})}`,{form:'drawing-submit',id:d.id,returnTo:'drawing',commit:'上传并提交审签'});
}

// A folder drop can hold hundreds of sheets, so the reviewers are chosen once
function drawingInfoForm(d){
  dialogForm('修改图纸信息',`<div class="form-grid">${field('code','图纸编号',d.code,{required:true,attrs:'maxlength="64"'})}${field('title','图纸名称',d.title,{required:true,attrs:'maxlength="120"'})}</div>${area('description','图纸说明',d.description)}<p class="notice">可以把文件名改成正式图号。已盖章的图纸不能改。</p>`,{form:'drawing-info',id:d.id,returnTo:'drawing',commit:'保存修改'});
}

// 整个文件夹＝一个图纸包：包内所有图纸一起审签、一起盖章。
function drawingBatch(selectedProject,selectedTask=''){
  if(typeof setTaskLink==='function') setTaskLink(selectedTask);
  const projects = activeProjects();
  if(!projects.length){openDialog('上传图纸包',empty('暂无可用项目','请先新建或打开一个进行中的项目。',canProject() ? btn('新建项目','new-project',{icon:'plus',primary:true}) : ''));return;}
  const reviewers = state.members.filter(m => m.id !== state.user.id);
  if(reviewers.length < 2){openDialog('上传图纸包',empty('缺少可选审签人','设计、标准化与审核至少需要三名不同人员。'));return;}
  dialogForm('上传图纸包',`${selectField('project_id','上传到项目',option('','请选择项目',selectedProject)+projects.map(p => option(p.id,`${p.code} · ${p.name}`,selectedProject)).join(''),true)}${typeof taskLinkField==='function' ? taskLinkField() : ''}
    <div class="form-grid">${selectField('checker_id','标准化人',option('','请选择')+peopleOptions(reviewers),true)}${selectField('reviewer_id','审核人',option('','请选择')+peopleOptions(reviewers),true)}${selectField('approver_id','批准人',option('','不设置 · 三级审签')+peopleOptions(reviewers))}${selectField('stamper_id','盖章人',option('','请选择')+peopleOptions(state.members),true)}</div>
    <label class="drop-zone" id="folder-zone"><input type="file" name="files" webkitdirectory directory multiple accept=".dwg,.dxf,.pdf,.step,.stp,.sldprt,.sldasm,.slddrw"><span class="drop-icon" aria-hidden="true">${icon('folder')}</span><strong class="drop-title">选择图纸文件夹</strong><span class="drop-hint">选一个文件夹，里面的图纸整包上传、整包审签</span></label>
    <div id="folder-summary" class="folder-summary" hidden></div>
    <ul class="notice note-list"><li>一个文件夹是<b>一个图纸包</b>，整包一起审签和盖章。</li><li>图号取文件名，上传后可以改；上传完自动送交标准化人。</li><li>同一个文件夹可以再传：没变的跳过，你的图升一个版本。</li></ul>`,{form:'drawing-batch',commit:'开始上传'});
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

  const manifest = files.map(file => ({name:file.name,folder:(file.webkitRelativePath || '').split('/').slice(1,-1).join('/'),size:file.size}));
  const plan = await api('sets/prepare',{method:'POST',body:{project_id,root,checker_id:people.checker_id,files:manifest,task_id:data.get('task_id') || null}});
  const query = new URLSearchParams({project:String(project_id),checker:String(people.checker_id),batch:plan.token,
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
  if(setId && !stopped && touched && !failures.length){
    // 整包提交：一次把整个文件夹送给标准化人，而不是留下 100 张草稿。
    try { submitted = (await api(`sets/${encodeURIComponent(setId)}/submit`,{method:'POST',body:{token:plan.token}})).count; }
    catch(error){ submitError = error.message; }
  }
  batchFailures = failures;
  try { state = await api('state'); todoBaseline = todoMap(state); } catch(error){ /* 结果弹窗照常显示 */ }
  render();
  const pack = setId ? packageOf(setId) : null;
  const rows = [['图纸包',pack ? esc(pack.name) : '—'],['新增图纸',`${tallies.created} 张`],['新增版本',`${tallies.versioned} 张`],['内容未变化',`${tallies.unchanged} 张`],['跳过',`${tallies.skipped} 张`]];
  if(restarted) rows.push(['其中重开审签',`${restarted} 张`]);
  if(submitted) rows.push(['整包已提交',`${submitted} 张待标准化`]);
  if(failures.length) rows.push(['需要你确认',`${failures.length} 个文件`]);
  resultDialog({
    tone: tallies.failed || tallies.skipped || submitError ? 'warn' : 'success',
    title: stopped ? `已停止，处理了 ${index - 1} / ${files.length}` : '图纸包上传完成',
    message: `${stopped ? '后面的文件没有上传。补传后，在图纸包里点「提交审签」。' : submitted ? `整包 ${submitted} 张图纸已提交审签，标准化人签一次就覆盖全包。` : submitError ? `图纸已上传，但整包提交失败：${esc(submitError)}` : touched ? '文件已上传。' : '没有需要更新的文件。'}${queued ? ` ${queued} 张已进入转换队列，转换完成后图纸详情里就能查阅。` : ''}`,
    rows,
    primary: pack ? {label:'查看图纸包',action:'package',id:String(pack.id)} : {label:'查看项目图纸',action:'open-project',id:String(project_id)},
    secondary: failures.length ? {label:'看跳过与失败',action:'batch-failures'} : pack?.task_id && fromId(state.tasks,String(pack.task_id)) ? {label:'回到任务',action:'task',id:String(pack.task_id)} : {label:'关闭',action:'close'}
  });
}
function drawingDecision(d,decision){
  if(reviewPayload?.drawing.id !== d.id) return showDrawing(d);
  d=reviewPayload.drawing;
  const approve = decision === 'approve';
  if(approve && stagePrimary(d) === state.user.id) return openSigning(d,false);
  dialogForm(approve ? '会签通过' : '退回修改',`<p class="notice">${esc(d.title)} · V${esc(d.version)} · ${drawingStatus[d.status][0]}</p>${approve ? '<p class="subline">会签通过记入审签记录，不在图框签名。</p>' : ''}${area('note',approve ? '审签意见' : '退回原因','',{required:!approve,max:2000})}`,{form:`drawing-${decision}`,id:d.id,version:d.version,stage:d.status,returnTo:'drawing',commit:approve ? '确认会签通过' : '退回修改'});
}
function drawingStamp(d){
  if(reviewPayload?.drawing.id !== d.id) return showDrawing(d);
  d=reviewPayload.drawing;
  if(review.id!==d.id || !review.pages || review.version!==d.version){
    return openDialog('待盖章',empty('请先生成当前版本的 PDF，再盖章。'));
  }
  const position = `<input type="hidden" name="page" value="${review.page - 1}"><input type="hidden" name="x" value="${review.x}"><input type="hidden" name="y" value="${review.y}"><input type="hidden" name="size" value="${review.size}"><p class="notice">印章将嵌入第 ${review.page} 页，大小约 ${Math.round(review.size * 100)}% 页宽。</p>`;
  dialogForm('受控盖章',`<p class="description">${esc(d.title)} · V${esc(d.version)}</p>${position}${field('reference','盖章凭据','',{required:true,attrs:'maxlength="120"'})}${area('note','盖章说明','',{max:2000})}`,{form:'drawing-stamp',id:d.id,version:d.version,returnTo:'drawing',commit:'确认盖章'});
}
/* ---------- 图纸包：整包审签、整包盖章 ---------- */
const packageActions = {created:'建立图纸包',submitted:'整包提交审签',checked:'整包标准化通过',reviewed:'整包审核通过',approved:'整包批准通过',returned:'整包退回修改',cosigned:'整包会签通过',restarted:'重新上传，整包重开审签',stamped:'整包盖章完成'};
let stampFailures = [];
function showPackage(s){return asyncDetail(s.name || '图纸包',() => api(`sets/${encodeURIComponent(s.id)}`),renderPackage,'package',s.id);}
function packageEvents(events){
  return events?.length ? `<ol class="timeline">${events.slice().reverse().map(e => `<li><strong>${packageActions[e.action] || '处理图纸包'}</strong> <small class="muted">${esc(memberName(e.actor_id))} · ${time(e.created_at,true)}</small>${description(e.note)}</li>`).join('')}</ol>` : empty('暂无审签记录');
}
let reviewedPackage=null;
function renderPackage({set:s,drawings,events,bundle=null}){
  reviewedPackage={...s};
  const cached = packageOf(s.id);
  if(cached) Object.assign(cached,s);
  const flow = [['设计',s.author_id],['标准化',s.checker_id],['审核',s.reviewer_id],
                ...(s.approver_id == null ? [] : [['批准',s.approver_id]]),['盖章',s.stamper_id]]
    .map(([label,id]) => `${label} ${memberName(id)}`).join(' · ');
  const sealed = s.status==='stamped' && s.count>0 && s.count===s.stamped_count;
  const bundleButton = sealed
    ? `<a class="button" href="/api/sets/${encodeURIComponent(s.id)}/bundle.pdf" download>${icon('download')}整包带章 PDF${bundle ? `（${bundle.pages} 页）` : ''}</a>`
    : '';
  const controls = [
    btn(`连续翻图（${s.count} 张）`,'viewer-package',{id:s.id,icon:'layers'}),
    s.can_submit ? btn(s.status === 'draft' ? '提交审签' : '重新提交审签','package-submit',{id:s.id,icon:'upload',primary:true}) : '',
    s.can_decide ? btn('退回整包','package-return',{id:s.id}) : '',
    s.can_decide ? btn('整包审签通过','package-approve',{id:s.id,primary:true}) : '',
    s.can_stamp ? btn(s.converting_count ? `整包盖章（${s.count} 张）· 转换中` : `整包盖章（${s.count} 张）`,'package-stamp',{id:s.id,icon:'stamp',primary:true,disabled:!!s.converting_count}) : '',
    bundleButton
  ].filter(Boolean).join('');
  const hint = s.can_submit && s.status === 'returned'
    ? '<p class="notice">打开下方需要修改的图纸，分别保存修订文件后，再重新提交整包审签。</p>'
    : s.can_upload && s.status !== 'stamped'
    ? '<p class="notice">要补图或改图，再传一次同一个文件夹：同名文件升版本，整包重新送审。</p>'
    : s.converting_count
      ? `<p class="notice">包内还有 ${s.converting_count} 张正在转换，整包盖章需等待全部 PDF 就绪。</p>`
      : sealed
        ? `<p class="notice">整包带章 PDF 是按图号顺序合并的一份文件，带封面，可直接打印或存档${bundle ? `（${bundle.pages} 页 · ${size(bundle.size)} · ${time(bundle.created_at,true)} 生成）` : '，第一次下载时会现场合并，页数多需要等几秒'}。</p>` : '';
  openDialog(s.name,detailLayout(`${controls ? `<div class="detail-actions">${controls}</div>` : ''}${hint}${detail(`包内图纸（${drawings.length}）`,drawings.length ? drawingTable(drawings,true) : empty('包内暂无图纸'))}${detail('审签记录',packageEvents(events))}`,`${sideStatus(tag(drawingStatus,s.status))}<h3 class="dl-title">审签进度</h3>${approvalRecord(s,events)}${fieldRows([['所属项目',recordLink('project',s.project_id)],...(s.stamped_count ? [['已盖章',`${s.stamped_count} / ${s.count} 张`]] : []),['创建时间',time(s.created_at,true)],['更新时间',time(s.updated_at,true)]])}`),{wide:true});
  deliveryControls(s,true,bundle);
}

function drawingNotes(d,notes){
  const body=dialog.querySelector('.dialog-body');
  if(notes.length){
    const list=document.createElement('ol');
    for(const n of notes){
      const item=document.createElement('li');
      item.textContent=`V${n.version} · 第 ${n.page} 页 · ${memberName(n.actor_id)}：${n.note}`;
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
  dialogForm('提交审签',
    `<p class="notice">${esc(s.name)} · ${s.count} 张图纸</p>
     <p class="subline">整包送交 ${esc(memberName(s.checker_id))} 标准化；标准化人签一次就覆盖全包。</p>
     ${area('note','提交说明','',{max:2000})}`,
    {form:'package-submit',id:s.id,version:s.revision,returnTo:'package',commit:'确认提交'});
}function packageDecision(s,decision){
  if(!reviewedPackage || reviewedPackage.id!==s.id) return showPackage(s);
  s=reviewedPackage;
  const approve = decision === 'approve';
  if(approve && stagePrimary(s) === state.user.id) return openSigning(s,true);
  dialogForm(approve ? '整包会签通过' : '整包退回修改',
    `<p class="notice">${esc(s.name)} · 共 ${s.count} 张图纸 · ${drawingStatus[s.status][0]}</p>
     <p class="subline">一次操作会同时处理包内 ${s.count} 张图纸，不需要逐张点。</p>
     ${area('note',approve ? '审签意见' : '退回原因','',{required:!approve,max:2000})}`,
    {form:`package-${decision}`,id:s.id,stage:s.status,version:s.revision,returnTo:'package',commit:approve ? '确认整包通过' : '整包退回'});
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
    <p class="subline">点一下放章。整包盖在同一个相对位置，不同图幅会差几毫米。</p>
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
    <p class="notice">固定位置在每页右下角的标题栏上。</p>`;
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
  if(reviewedPackage?.id!==s.id) return showPackage(s);
  s=reviewedPackage;
  stampZone.mode = 'corner'; stampZone.x = 0.82; stampZone.y = 0.86;
  dialogForm('整包盖章',
    `<p class="notice">${esc(s.name)} · ${s.count} 张图纸</p>
     <p class="subline">这一包已全部审签通过，${s.count} 张一次盖完，不用逐张打开。</p>${stampFields({setId:s.id})}`,
    {form:'package-stamp',id:s.id,version:s.revision,returnTo:'package',commit:`开始整包盖章`});
  bindStampPicker();
}
function projectStamp(p){
  stampZone.mode = 'corner'; stampZone.x = 0.82; stampZone.y = 0.86;
  const ready = state.drawings.filter(d => !d.set_id && d.project_id === p.id && d.status === 'awaiting_stamp' && d.can_stamp);
  dialogForm('项目整批盖章',
    `<p class="notice">${esc(p.code)} · ${esc(p.name)} · ${ready.length} 张待盖章</p>
     <p class="subline">本项目里等待盖章的图纸一次盖完，还在审签的不受影响。</p>${stampFields({projectId:p.id})}`,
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
      tone: latest.state!=='done' ? 'warn' : 'success',
      title: latest.state!=='done' ? '本次盖章或合并未完成' : scope.setId ? '整包盖章完成' : '项目整批盖章完成',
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
function memberWork(tasks=[],personalTasks=[]){
  const items = [...tasks,...personalTasks].sort((a,b) => Number(!a.due_at)-Number(!b.due_at) || byDue(a,b));
  const linkedTasks = new Set(state.tasks.map(t => t.id));
  const rows = items.map(t => {
    const personal = t.project_id == null;
    const title = !personal && linkedTasks.has(t.id) ? actionText(t.title,'task',t.id) : esc(t.title);
    const source = personal ? '<span class="tag purple">个人任务</span>' : `<span class="tag blue">项目任务</span><span class="subline">${esc(projectName(t.project_id))}</span>`;
    const due = t.due_at ? time(t.due_at) : '无截止日期';
    return `<tr><td class="wrap">${title}${t.description ? `<span class="subline">${esc(t.description)}</span>` : ''}</td><td>${source}</td><td class="${isLate(t) ? 'late' : ''}">${due}${isLate(t) ? '<span class="subline">已逾期</span>' : ''}</td><td>${tag(taskStatus,t.status)}</td></tr>`;
  });
  return detail(`未完成任务（${items.length}）`,rows.length ? table(['任务名称 / 说明','任务类型 / 项目','截止日期','状态'],rows,'成员未完成任务') : empty('暂无未完成任务'));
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
  const profile = kv([['用户名',m.pending ? '待开通（后续补充）' : esc(m.username)],['角色',tag(roles,m.role)],['目录分类',esc(memberCategory(m))],['设计专业',esc(m.discipline || '未登记')],['小组',esc(m.team || '—')],['状态',stateText],['直属上级',m.manager_id == null ? '—' : recordLink('member',m.manager_id)]]);
  if(isDeveloper()) return openDialog(m.name,profile,{footer});
  openDialog(m.name,`${profile}<div data-member-work="${esc(m.id)}">${memberWork(tasks,personal_tasks)}</div>${detail('当前负责项目',rows.length ? table(['项目','进度','状态','未完成任务','未完成图纸'],rows,'当前负责项目') : empty('暂无负责项目'))}${detail(`相关图纸（${drawings?.length || 0}）`,drawings?.length ? drawingTable(drawings,true) : empty('暂无相关图纸'))}`,{wide:true,footer});
}
function memberDeleteForm(m){
  dialogForm('删除成员',`<p class="notice">要删除 <strong>${esc(m.name)}</strong>（${esc(m.username)}）吗？<br>名下还有任务或图纸的，只停用账号，历史签字保留。</p>`,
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
  const html = `<p class="muted"><span>账号 <strong>${esc(m.username)}</strong> 不能改。</span> <span>${hint}</span>${session.passwordless ? ' <span>测试阶段不使用密码，选定账号即可进入。</span>' : ''}</p>
    <div class="form-grid">
      ${field('name','姓名',m.name,{required:true,attrs:'maxlength="40"'})}
      ${field('team','小组',m.team || '',{required:true,attrs:'maxlength="40" list="team-options"',hint:'可以直接改成新名字，等于新建一个分组。'})}${teamOptions}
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
    <span>在手图纸 <b>${node.open_drawings}</b></span>
    <span class="org-projects">项目数 <b>${node.projects}</b></span>
  </div>`;
}
function memberForm(){
  const roleKeys = directoryRoles();
  const roleSelect = selectField('role','角色',roleKeys.map(k => option(k,roles[k][0],'member')).join(''),true) + disciplineField();
  const passwordField = session.passwordless ? '' : field('password','初始密码','',{type:'password',required:true,attrs:'minlength="10" maxlength="128" autocomplete="new-password"',hint:'10–128 个字符。'});
  dialogForm('新增成员',`<div class="form-grid">${field('name','姓名','',{required:true,attrs:'maxlength="40"'})}${field('username','用户名','',{required:true,attrs:'minlength="2" maxlength="32" pattern="[A-Za-z0-9][A-Za-z0-9_.\\-]{1,31}" autocomplete="off" autocapitalize="none"',hint:'2–32 位英文字母、数字、点、下划线或连字符，以字母或数字开头。'})}${passwordField}${field('team','小组','',{required:true,attrs:'maxlength="40"',hint:'比如「Ehouse电气设计一组」，填新名字就是新建一组。'})}${roleSelect}${selectField('manager_id','直属上级',option('','不设置'))}</div>`,{form:'member',commit:'新增成员'});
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
  if(typeof applyAccent==='function') applyAccent();
  document.documentElement.dataset.material='opaque';   // 第五十五版：不再有玻璃质感，所有面都不透明
  document.documentElement.style.setProperty('--glass-alpha',String(.55+.0045*materialLevel));
  document.documentElement.style.setProperty('--card-alpha',String(.47+.0042*materialLevel));
  document.querySelector('meta[name="theme-color"]').content=theme==='dark'?'#0b1220':'#101b2d';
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
  // 从设置里再打开的弹窗（编辑首页、自定义侧栏、换封面……），左上角都有一个「← 设置」，点一下回到设置。
  openDialog('设置',`<fieldset class="appearance-options"><legend>工作台外观</legend>${Object.entries(appearanceModes).map(([k,label])=>`<label><input type="radio" name="appearance" value="${k}" ${k===appearanceMode?'checked':''}><span class="theme-swatch ${k}" aria-hidden="true"></span>${label}</label>`).join('')}</fieldset>${typeof accentPicker==='function' ? accentPicker() : ''}${typeof funSettings==='function' ? funSettings() : ''}${typeof homeSettingsRow==='function' ? homeSettingsRow() : ''}<div class="pet-settings-link"><div><strong>桌宠设置</strong><small>外观、安装与显示大小</small></div>${btn('我的桌宠','pet-library',{icon:'chevron'})}</div>`);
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
  if(typeof sideCustomize==='function') dialog.querySelector('.dialog-body').insertAdjacentHTML('beforeend',`<div class="pet-settings-link"><div><strong>侧栏</strong><small>调整顺序，隐藏或恢复入口</small></div>${btn('自定义侧栏','view-side-custom',{icon:'sidebar'})}</div>`);
  if(typeof homeCoverPref==='function') dialog.querySelector('.dialog-body').insertAdjacentHTML('beforeend',`<div class="pet-settings-link"><div><strong>首页封面</strong><small>${homeCoverHidden() ? '现在是隐藏的' : '显示在首页顶部'}</small></div>${btn('更换封面','view-cover-open',{id:'home',icon:'image'})}</div>`);
  if(window.I18N) dialog.querySelector('.dialog-body').insertAdjacentHTML('beforeend',`<div class="pet-settings-link"><div translate="no"><strong>界面语言 Language</strong><small>中文 / English</small></div><button type="button" class="button" data-lang-switch></button></div>`);
  if(typeof markDialog==='function') markDialog('settings','root');
}
function showAccount(){
  const u = state.user;
  openDialog('当前账号',`${kv([['姓名',esc(u.name)],['用户名',esc(u.username)],['角色',tag(roles,u.role)],['小组',esc(u.team || '—')]])}${session.passwordless ? '<p class="notice">测试阶段不使用密码，选定账号即可进入；上线前会恢复密码登录。</p>' : ''}${session.demo && session.demoUsers?.length ? detail('切换演示身份',accountList()) : ''}`,{footer:`${session.passwordless ? '' : btn('修改密码','change-password',{icon:'edit'})}${btn('退出登录','logout',{icon:'logout'})}`});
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
    openDialog('我的桌宠',`${sizes}<ul class="mini-list skin-list">${cards}</ul>${install}`,{form:'pet-install',footer:btn('关闭','close')});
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
    Object.assign(filters.tasks,{status:'',project:'',who:''});
    render();
    if(navPage() === 'overview') document.getElementById('overview-tasks')?.scrollIntoView({behavior:'smooth',block:'start'});
    return;
  }
  document.querySelectorAll(`[data-action="scope"][data-page="${page}"]`).forEach(button => button.setAttribute('aria-pressed',String(button.dataset.id === scope)));
  updateResults(page);
}
// 弹窗关的时候也有一小段动作（缩一点、淡出，130 毫秒），和打开时对称；动作中又打开了别的弹窗，就取消这次关闭。
let closingTimer = 0;
function cancelClosing(){
  if(closingTimer){clearTimeout(closingTimer);closingTimer = 0;}
  dialog.classList.remove('is-closing');
}
function closeDialog(){
  if(typeof dialogStackClear==='function') dialogStackClear();
  dialogSeq++;
  clearTimeout(reviewTimer);
  review.mode = false;
  detailBack = null;
  if(!dialog.open || closingTimer) return;
  if(window.matchMedia('(prefers-reduced-motion: reduce)').matches) return dialog.close();
  dialog.classList.add('is-closing');
  closingTimer = setTimeout(()=>{closingTimer = 0;dialog.classList.remove('is-closing');if(dialog.open) dialog.close();},130);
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
  const {action,id} = button.dataset;
  // 新建任务、上传图纸的弹窗跟着当前所在的位置走：按钮自己带了项目就用它；没带的（顶栏「新建」、首页快捷入口、图纸库和任务页标题旁的按钮），
  // 在项目页里就是这个项目，在图纸库或任务页里筛了项目就是筛的那个，只参与一个进行中的项目也直接选好。
  const selectedProject = button.dataset.project || (['new-task','new-drawing','drawing-batch'].includes(action) && !id ? contextProject() : undefined);
  if(action.startsWith('local-')) return localAction(button,action.slice(6),id);
  if(action.startsWith('view-')) return typeof viewAction==='function' ? viewAction(button,action.slice(5),id) : undefined;
  if(action.startsWith('board-')){
    if(typeof boardAction==='function') return boardAction(action,id);
    if(action==='board-dispatch') return openDialog('跨组派发',dispatchTable(state.dispatch_requests),{wide:true});
    return showToast('请先重启工作台后台。',true);
  }
  switch(action){
    case 'reload': return init();
    case 'refresh': return refreshData(false);
    case 'go-overview': return go('overview');
    case 'ag-reload': button.disabled=true;await loadAgreement(ag.pid);if(navPage()==='contracts') render();return;
    case 'general-reload': {
      if(typeof generalProbe==='function') return generalProbe();
      const frame = document.querySelector('#generalFrame');
      if (frame) { try { frame.contentWindow.location.reload(); } catch (error) { frame.src = frame.src; } }
      return;
    }
    case 'close': return typeof dismissDialog==='function' ? dismissDialog() : closeDialog();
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
    case 'all-todos': return openDialog('待我处理',miniList(myTodos(),'tasks'),{footer:btn('关闭','close')});
    case 'scope': return changeScope(button.dataset.page || navPage(),id);
    case 'project': return showProject(existing(state.projects,id));
    case 'go-projects': closeDialog(); return go('projects');
    case 'project-progress': {
      const target = existing(state.projects,id);
      const value = Number(button.dataset.value);
      if(!target || target.progress === value) return;
      button.disabled = true;
      try{
        await api(`projects/${target.id}/progress`,{method:'PATCH',body:{progress:value}});
        state = await api('state');
        todoBaseline = todoMap(state);
        render();
        if(dialog.open) showProject(existing(state.projects,String(target.id)));
        showToast(`项目进度已更新为 ${value}%`);
      }catch(error){showToast(error.message,true);}
      finally{button.disabled = false;}
      return;
    }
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
        : showDrawing(existing(state.drawings,id));
    }
    case 'notice-close': return button.closest('.notice-card')?.remove();
    case 'new-project': return projectForm();
    case 'edit-project': return projectForm(existing(state.projects,id));
    case 'delete-project': return projectDeleteForm(existing(state.projects,id));
    case 'delete-member': return memberDeleteForm(existing(state.members,id));
    case 'edit-member': return memberEditForm(existing(state.members,id));
    case 'change-password': return passwordForm();
    case 'task': return showTask(existing(state.tasks,id));
    case 'new-task': return taskForm(id ? existing(state.tasks,id) : null,selectedProject,{status:button.dataset.status,due:button.dataset.due,type:button.dataset.type});
    case 'new-personal': return personalForm(undefined,{due:button.dataset.due,status:button.dataset.status});
    case 'personal': return personalForm(existing(myPersonalTasks(),id));
    case 'task-status': return taskStatusForm(existing(state.tasks,id));
    case 'drawing': return showDrawing(existing(state.drawings,id));
    case 'new-drawing': return drawingForm(selectedProject,button.dataset.task);
    case 'converter-engine': return converterDialog();
    case 'converter-engine-refresh': return converterDialog(true);
    case 'converter-save': return saveConverterEngine(button);
    case 'drawing-batch': return drawingBatch(selectedProject,button.dataset.task);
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
    case 'review-pack-return': case 'review-pack-approve': case 'review-pack-stamp': {
      const payload=await api(`sets/${encodeURIComponent(id)}`);reviewedPackage=payload.set;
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
    case 'dialog-back': return typeof dialogDepth==='function' && dialogDepth() ? dismissDialog() : goBack();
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
  let chained = null, chainedDone = null, chainedError = '';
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
      case 'login':
        body = bodyText('username');
        required(body,'username');
        if(!session.passwordless){
          body.password = data.get('password');
          required(body,'password');
        }
        await api('login',{method,body});
        await syncSession();
        resetAccountContext();
        render();
        document.querySelector('#main')?.focus();
        return;
      case 'project':
        body = bodyText('code','name','description','status','due_at');
        if(data.has('kickoff_at')) body.kickoff_at = String(data.get('kickoff_at') || '');
        if(body.due_at && !state.overview_prefs) throw new Error('设置项目截止日期前，请先重启工作台后台。');
        for(const key of ['reviewer_id','approver_id','stamper_id'])body[key]=Number(data.get(key))||null;
        body.co_reviewers=data.getAll('co_reviewers').map(Number);
        body.co_approvers=data.getAll('co_approvers').map(Number);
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
        if(id){method='PATCH';body.status=data.get('status');}else if(data.get('status')) body.status=data.get('status');
        path=id?`personal-tasks/${endpointId}`:'personal-tasks';break;
      case 'task': {
        const parent = id ? existing(state.tasks,id) : null;
        const assignee_ids = data.getAll('assignee_ids').map(formMemberId).filter(id => id != null);
        if(!assignee_ids.length) throw new Error('请至少选择一位负责人。');
        body = {project_id:formProjectId(parent ? projectId : data.get('project_id')),parent_id:parent?.id ?? null,cc_id:data.get('cc_id'),status:data.get('status'),task_type:data.get('task_type') || ''};
        if(body.status==='pending' && !state.overview_prefs) throw new Error('以待开始状态派发前，请先重启工作台后台。');
        if(data.get('dispatch_mode')==='individual'){
          body.assignments=assignee_ids.map(id=>({assignee_id:id,title:data.get(`title_${id}`),description:data.get(`description_${id}`),due_at:data.get(`due_at_${id}`)}));
        }else Object.assign(body,bodyText('title','description','due_at'),{assignee_ids});
        // 第五十六版：归到哪个计划步骤、参考哪些图纸、带格式的说明。
        if(typeof wkTaskBody==='function') Object.assign(body,wkTaskBody(data));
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
      case 'task-status':
        body = bodyText('status');
        if(body.status==='progress' && data.has('progress')) body.progress=Number(data.get('progress'));
        if(body.progress && !state.overview_prefs) throw new Error('调整任务进度前，请先重启工作台后台。');
        path = `tasks/${endpointId}`;
        method = 'PATCH';
        break;
      case 'board-shortcuts':
      case 'board-share':
        await saveBoardForm(kind,data);
        closeDialog(); render(); return;
      case 'drawing': {
        const checker_id = formMemberId(data.get('checker_id'));
        const reviewer_id = formMemberId(data.get('reviewer_id'));
        const approver_id = formMemberId(data.get('approver_id'));
        const stamper_id = formMemberId(data.get('stamper_id'));
        const distinct = [state.user.id,checker_id,reviewer_id,...(approver_id == null ? [] : [approver_id])];
        if(checker_id == null || reviewer_id == null || stamper_id == null) throw new Error('请选择标准化、审核和盖章人。');
        if(new Set(distinct).size !== distinct.length) throw new Error('设计、标准化、审核和批准须分别由不同人员担任。');
        body = {...bodyText('code','title','description'),project_id:formProjectId(data.get('project_id')),checker_id,reviewer_id,approver_id,stamper_id,task_id:data.get('task_id') || null};
        required(body,'code','title');
        path = 'drawings';
        // 同一个弹窗里选了文件：建好档案后接着把文件传上去并提交审签，不用再开第二个弹窗。
        const first = data.get('file');
        if(first?.name && first.size){
          if(!/\.(pdf|dwg|dxf|step|stp|sldprt|sldasm|slddrw)$/i.test(first.name)) throw new Error('不支持此文件格式。');
          if(first.size > LIMITS.file) throw new Error(`单个文件不能超过 ${size(LIMITS.file)}。`);
          chained = first;
        }
        break;
      }
      case 'drawing-revise':
      case 'drawing-submit': {
        const file = data.get('file');
        if(!file?.name || !file.size) throw new Error('请选择非空文件。');
        if(!/\.(pdf|dwg|dxf|step|stp|sldprt|sldasm|slddrw)$/i.test(file.name)) throw new Error('不支持此文件格式。');
        if(file.size > LIMITS.file) throw new Error(`单个文件不能超过 ${size(LIMITS.file)}。`);
        attachment = file.name;
        priorDrawingStatus = fromId(state.drawings,String(id))?.status || null;
        path = kind==='drawing-revise' ? `drawings/${endpointId}/revise?version=${encodeURIComponent(version)}` : `drawings/${endpointId}/submit`;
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
        if(body.decision==='approve' && typeof form.signaturePayload==='function') Object.assign(body,form.signaturePayload());
        if(body.decision === 'return') required(body,'note');
        path = `drawings/${endpointId}/decision`;
        break;
      case 'package-submit':
        body = {...bodyText('note'),revision:Number(version)};
        path = `sets/${endpointId}/submit`;
        break;
      case 'package-approve':
      case 'package-return':
        // 整包审签：一次签名覆盖包内所有图纸，不再逐张点。
        body = {...bodyText('note'),decision:kind.endsWith('approve') ? 'approve' : 'return',stage,revision:Number(version)};
        if(body.decision==='approve' && typeof form.signaturePayload==='function') Object.assign(body,form.signaturePayload());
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
    if(chained && result?.id){
      const label = submitter ? submitter.textContent : '';
      try{
        const sent = await uploadRaw(`drawings/${encodeURIComponent(result.id)}/submit`,chained,{onProgress:(loaded,total) => {if(submitter) submitter.textContent = `上传中 ${Math.round(loaded / total * 100)}%`;}});
        chainedDone = {id:String(result.id),version:sent.version,name:chained.name};
      }catch(error){chainedError = error.message;}
      finally{if(submitter && label) submitter.textContent = label;}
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
      showToast({project:'项目已保存',task:'任务已派发','task-status':'任务状态已更新',drawing:'图纸已创建','drawing-info':'图纸信息已保存','drawing-submit':'图纸已提交','drawing-approve':'审签已通过','drawing-return':'图纸已退回','drawing-stamp':'盖章已登记','package-submit':'图纸包已提交审签','package-approve':'整包审签已通过','package-return':'整包已退回',member:'成员已新增','member-edit':'成员已更新'}[kind]);
      return;
    }
    if(chainedDone) return drawingUploadResult(chainedDone.id,chainedDone.version,chainedDone.name,false);
    if(chainedError) showToast(`图纸已创建，但文件没有传上去：${chainedError}`,true);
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
    openDialog(fileLink.dataset.title || '图纸预览', `<iframe class="pdf-frame" src="${esc(fileLink.getAttribute('href'))}" title="图纸 PDF 预览"></iframe>`,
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
  if(event.target.tagName === 'SELECT' && event.target.dataset.filter && filters[event.target.dataset.filterPage || navPage()]?.[event.target.dataset.filter] !== event.target.value) handleFilter(event);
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
    dispatch_requests: state.dispatch_requests || [],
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
