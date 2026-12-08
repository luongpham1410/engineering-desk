/* ---------- 第三十七版：任务类型、各小组的工作、按自己的习惯安排界面 ----------
   这一版把另一份试改稿里的功能接了过来，样式沿用现在的设计：
   · 任务多了一个「类型」：输入、采购申请、图纸、物料清单、输出（一个项目的工作大致按这个顺序走）。
   · 项目进度用百分比：按一级任务平均，有子任务的任务按子任务完成的份数算（后台 task_portions）。
   · 项目概览多了「各小组的工作」：一行一个小组，写出负责人、进度和五种类型各完成了几条。
   · 首页可以直接在页面上编辑：拖动调整顺序，点 − 移除，下面的「可添加」里加回来。
   · 任务页的「显示」面板：看板按状态还是按类型分列、卡片上显示哪些内容。
   · 设置里可以选强调色。默认还是蓝色；逾期红、等待黄、完成绿不跟着变。
   这些个人设置存在账号上（members.overview_prefs 里的 ui），换一台电脑、换成桌面客户端都还在。 */

/* ---------- 个人设置：先改本地，稍后一次存到后台 ---------- */
let uiCache = null, uiCacheFor = null, uiTimer = 0;
function uiAll(){
  const uid = state?.user?.id ?? null;
  if(uiCacheFor!==uid){uiCacheFor = uid;uiCache = null;}
  if(!uiCache){
    const server = state?.overview_prefs?.ui;
    let local = null;
    try{local = JSON.parse(localStorage.getItem(`desk.ui.${uid}`));}catch{/* 读不到就用后台的 */}
    uiCache = (server && Object.keys(server).length ? server : local) || {};
  }
  return uiCache;
}
function uiPref(key){return uiAll()[key];}
function uiPrefSet(key,value){
  const all = {...uiAll()};
  if(value == null) delete all[key];else all[key] = value;
  uiCache = all;
  try{localStorage.setItem(`desk.ui.${state.user.id}`,JSON.stringify(all));}catch{/* 存不了就只靠后台 */}
  clearTimeout(uiTimer);
  uiTimer = setTimeout(()=>{
    api('overview/preferences',{method:'PATCH',body:{ui:all}}).then(prefs=>{if(state) state.overview_prefs = prefs;}).catch(()=>{/* 旧后台不认识这一项：设置仍然留在这台电脑上 */});
  },500);
}

/* ---------- 配色方案（第四十八版，原来只有五种强调色） ----------
   一套配色管四种颜色：主色（按钮、链接、选中）、完成、逾期、等待。
   · 预设十种，都只换主色，状态色用默认的绿、红、黄，所以哪一种都不会把主色认成状态。
   · 自定义：四种颜色各选一个。选什么都行，但写到界面上之前会自动调深或调浅，
     保证字和底色的对比度不低于 4.5（浅色、深色各算一遍），所以不会选出看不清的颜色。
   默认的蓝色方案不往页面里加任何东西。 */
const SCHEME_BASE = {pending:'#6B6E76',progress:'#1868DB',done:'#1F845A',late:'#C9372C'};
/* 预设分两组（第五十九版）。
   · 前十套只换主色：待开始、进行中、已完成、逾期用默认的灰、蓝、绿、红。默认是蓝色。
   · 后十二套是整套配色，五种颜色都换。颜色和顺序照合并进来的那一版原样保留（浅色 T-Good 等）；
     哪种颜色当哪种状态由使用的人在设置里拖动色块来定，所以这里不再替他们重排。 */
const SCHEMES = [['blue','蓝色','#1868DB'],['teal','青色','#0B7285'],['indigo','靛蓝','#4650C8'],['plum','紫红','#9A3B93'],['slate','灰蓝','#44546F'],
  ['ocean','海洋','#0E6BA8'],['violet','紫罗兰','#6D4AD6'],['grape','葡萄','#7E3F98'],['ink','墨色','#2B2F36'],['coffee','咖啡','#7A5230'],
  ['tgoodPastel','浅色 T-Good','#76A52D','#F7EDDC','#F8E5A1','#CFE5B6','#F4C3C1'],
  ['tgood','T-Good','#76A52D','#838A80','#557451','#A5BD73','#525B57'],
  ['beachDay','海滩日','#E76F51','#F4A261','#E9C46A','#2A9D8F','#264653'],
  ['oliveGrove','橄榄','#606C38','#283618','#FEFAE0','#DDA15E','#BC6C25'],
  ['autumnDay','秋日','#003049','#D62828','#F77F00','#FCBF49','#EAE2B7'],
  ['lavenderMist','薰衣草','#22223B','#4A4E69','#9A8C98','#C9ADA7','#F2E9E4'],
  ['softSummer','柔和夏日','#F6BD60','#F7EDE2','#F5CAC3','#84A59D','#F28482'],
  ['coralGold','珊瑚金','#EF476F','#FFD166','#06D6A0','#118AB2','#073B4C'],
  ['meadowGreen','草地','#386641','#6A994E','#A7C957','#F2E8CF','#BC4749'],
  ['neonPop','霓虹','#9B5DE5','#F15BB5','#FEE440','#00BBF9','#00F5D4'],
  ['earthTone','大地','#6F1D1B','#BB9457','#432818','#99582A','#FFE6A7'],
  ['lagoonBlue','泻湖','#05668D','#028090','#00A896','#02C39A','#F0F3BD']];
// 第四十八到五十八版的十一套整套配色（重排过角色的那一批）。列表里不再有它们；账号上存着的照原来的颜色显示。
const SCHEMES_BEFORE = {grass:['#5E8F1F','#838A80','#557451','#3F8F5F','#B5483A'],beach:['#D9603F','#52707A','#C99A2E','#2A9D8F','#B23A2E'],
  olive:['#606C38','#7A7F66','#B8813A','#4F772D','#BC4B25'],autumn:['#003049','#6B7A85','#E07A00','#5A8F3C','#D62828'],
  lavender:['#4A4E69','#9A8C98','#6D5F8D','#5E8C7A','#B5485B'],summer:['#5F8A80','#A8998A','#D9A13B','#6FA08F','#E06C6A'],
  coral:['#118AB2','#56707A','#D9A520','#06A77D','#EF476F'],meadow:['#386641','#8A8F7A','#6A994E','#7FA83A','#BC4749'],
  neon:['#9B5DE5','#6B6E76','#00A7E0','#00B8A0','#E0489B'],earth:['#6F1D1B','#8A7A66','#A67C3D','#6B8F4E','#B5352A'],
  lagoon:['#05668D','#6B7F86','#00A896','#02B38A','#D1495B']};
const SCHEME_ROLES = [['main','主色'],['pending','待开始'],['progress','进行中'],['done','已完成'],['late','逾期']];
const hexRgb = hex => [1,3,5].map(i=>parseInt(hex.slice(i,i+2),16));
const rgbHex = rgb => '#'+rgb.map(v=>Math.max(0,Math.min(255,Math.round(v))).toString(16).padStart(2,'0')).join('').toUpperCase();
const mixHex = (a,b,t) => {const x = hexRgb(a), y = hexRgb(b);return rgbHex(x.map((v,i)=>v*(1-t)+y[i]*t));};
function lumaOf(hex){return hexRgb(hex).map(v=>{const c = v/255;return c <= .03928 ? c/12.92 : ((c+.055)/1.055)**2.4;}).reduce((sum,c,i)=>sum+c*[.2126,.7152,.0722][i],0);}
function contrastOf(a,b){const x = lumaOf(a), y = lumaOf(b);return (Math.max(x,y)+.05)/(Math.min(x,y)+.05);}
// 往黑或往白一点点调，直到和底色的对比度够。
function fitColor(color,against,need=4.5){
  const toward = lumaOf(against) > .4 ? '#000000' : '#FFFFFF';
  let out = color;
  for(let i = 0;i < 24 && contrastOf(out,against) < need;i++) out = mixHex(out,toward,.08);
  return out;
}
function schemeColors([key,label,main,pending,progress,done,late]){
  return {key,label,main,multi:Boolean(pending),pending:pending || SCHEME_BASE.pending,progress:progress || SCHEME_BASE.progress,done:done || SCHEME_BASE.done,late:late || SCHEME_BASE.late};
}
function schemeNow(){
  const saved = uiPref('accent'), ok = v => /^#[0-9a-f]{6}$/i.test(v || '') ? v.toUpperCase() : '';
  if(saved && typeof saved==='object' && ok(saved.main)) return {key:'custom',label:'自定义',multi:true,main:ok(saved.main),pending:ok(saved.pending) || SCHEME_BASE.pending,progress:ok(saved.progress) || ok(saved.main),done:ok(saved.done) || SCHEME_BASE.done,late:ok(saved.late) || SCHEME_BASE.late};
  if(typeof saved==='string' && Object.hasOwn(SCHEMES_BEFORE,saved)) return schemeColors(['custom','自定义',...SCHEMES_BEFORE[saved]]);
  return schemeColors(SCHEMES.find(([key])=>key===saved) || SCHEMES[0]);
}
// 一种颜色算不算「红」：色相在红、橙红、玫红一带，而且不是灰。逾期的颜色只有是红的，才顺带用到报错、删除这些「危险」的地方；
// 不是红的（比如选了米色当逾期），只改任务上的逾期标记，报错和删除还是原来的红。
function reddish(hex){
  const [r,g,b] = hexRgb(hex).map(v=>v/255), max = Math.max(r,g,b), min = Math.min(r,g,b), d = max-min;
  if(d < .18) return false;
  const h = (max===r ? ((g-b)/d+6)%6 : max===g ? (b-r)/d+2 : (r-g)/d+4)*60;
  return h <= 28 || h >= 318;
}
function accentNow(){return schemeNow().key;}
function schemeCss(sc){
  const paper = '#FFFFFF', night = '#1F1F1F';
  const block = dark => {
    const base = dark ? night : paper, ink = c => fitColor(c,base), tint = c => mixHex(c,base,dark ? .78 : .9);
    const main = ink(sc.main), mainTint = tint(sc.main), act = dark ? fitColor(sc.main,'#FFFFFF') : main;
    const hover = mixHex(act,dark ? '#FFFFFF' : '#000000',.18), soft = dark ? mixHex(main,'#FFFFFF',.2) : hover;
    const vars = {'--blue':main,'--blue-hover':soft,'--blue-light':mainTint,'--action':act,'--action-hover':hover,'--focus':main,'--nav-active':mainTint,'--nav-ink':dark ? soft : main,'--step':dark ? hover : main,
      '--bg-1868DB':act,'--fg-1868DB':main,'--ln-1868DB':dark ? hover : main,'--bg-1558BC':hover,'--fg-1558BC':soft,'--bg-144794':hover,'--fg-144794':soft,'--bg-E9F2FE':mainTint,'--ln-E9F2FE':mainTint,'--bg-CFE1FD':mixHex(mainTint,main,.14)};
    if(sc.done!==SCHEME_BASE.done){
      const done = ink(sc.done);
      Object.assign(vars,{'--green':done,'--green-light':tint(sc.done),'--ok':done,'--fg-1F845A':done,'--fg-216E4E':done,'--bg-DCFFF1':tint(sc.done)});
    }
    if(sc.late!==SCHEME_BASE.late && reddish(sc.late)){
      const late = ink(sc.late);
      Object.assign(vars,{'--red':late,'--red-light':tint(sc.late),'--danger':late,'--fg-AE2E24':late,'--fg-C9372C':late,'--fg-E2483D':late,'--bg-FFECEB':tint(sc.late),'--bg-FFF7F6':mixHex(tint(sc.late),base,.5)});
    }
    return Object.entries(vars).map(([key,value])=>`${key}:${value}`).join(';');
  };
  return `:root:root[data-theme=light]{${block(false)}}:root:root[data-theme=dark]{${block(true)}}${sc.multi ? statusCss(sc) : ''}`;
}
// 整套配色里四种状态的颜色用到哪：状态标签和它前面的小图标、任务弹窗里的状态按钮、看板的列、状态条和图例、日历上的一条。
// 标签是浅底深字：底是这种颜色调浅，字是同一种颜色调深到看得清（对比度不低于 4.5）。
function statusCss(sc){
  // 浅色（粉彩）原样当底色，深一些的颜色调浅了再当底色；字是同一种颜色调深到看得清。
  // 线条和小图标（看板列头的圆圈、日历条目的边）太浅就看不见，所以调到和白底至少 2.4 比 1。
  const soft = c => lumaOf(c) > .5 ? c : mixHex(c,'#FFFFFF',.64), ink = c => fitColor(mixHex(c,'#000000',.3),soft(c),4.5), mark = c => fitColor(c,'#FFFFFF',2.4);
  const R = ':root:root[data-theme]', P = mark(sc.pending), G = mark(sc.progress), D = mark(sc.done), L = mark(sc.late), late = sc.late;
  const lozenge = (k,tone,c) => `${R} .tag.st.${tone}[data-k=${k}],${R} .tk-head .st-btn.${tone}{background:${soft(c)};color:${ink(c)}}`;
  return [lozenge('pending','gray',sc.pending),lozenge('progress','blue',sc.progress),lozenge('done','green',sc.done),
    `${R} .tag.st.gray[data-k=pending]::before{border-color:${ink(sc.pending)}}`,
    `${R} .tag.st.blue[data-k=progress]::before{border-color:${ink(sc.progress)};background:conic-gradient(${ink(sc.progress)} 0 50%,transparent 0)}`,
    `${R} .tag.st.green[data-k=done]::before{background-color:${ink(sc.done)}}`,
    `${R} .kb-col[data-drop=pending]>header .st-ico{border-color:${P}}`,
    `${R} .kb-col[data-drop=progress]>header .st-ico{border-color:${G};background:conic-gradient(${G} 0 50%,transparent 0)}`,
    `${R} .kb-col[data-drop=done]>header .st-ico{background-color:${D}}`,
    `${R} .kb-col[data-drop=pending]{background:color-mix(in srgb,${P} 6%,var(--bg-F8F8F8))}`,
    `${R} .kb-col[data-drop=progress]{background:color-mix(in srgb,${G} 10%,var(--bg-F8F8F8))}`,
    `${R} .kb-col[data-drop=done]{background:color-mix(in srgb,${D} 10%,var(--bg-F8F8F8))}`,
    `${R} .kb-col[data-drop=progress]>header b{background:color-mix(in srgb,${G} 22%,transparent);color:var(--fg-292A2E)}`,
    `${R} .kb-col[data-drop=done]>header b{background:color-mix(in srgb,${D} 22%,transparent);color:var(--fg-292A2E)}`,
    `${R} .stbar .plan,${R} .dt-legend .sw.plan{background:${lumaOf(sc.pending) > .5 ? sc.pending : mixHex(sc.pending,'#FFFFFF',.4)}}`,
    `${R} .stbar .run,${R} .dt-legend .sw.run{background:${sc.progress}}`,
    `${R} .stbar .done,${R} .dt-legend .sw.done{background:${sc.done}}`,
    `${R} .cal-item.plan{--fill:${soft(sc.pending)}}`,`${R} .cal-item.run{--fill:${soft(sc.progress)}}`,`${R} .cal-item.done{--fill:${soft(sc.done)}}`,`${R} .cal-item.late{--fill:${soft(late)}}`,
    ...(reddish(late) || late===SCHEME_BASE.late ? [] : [`${R} :is(.wait.stall,.due.late,.al-num.late){background:${soft(late)};color:${ink(late)}}`]),
    `${R} :is(.cal-item,.gt-legend.is-dots i).plan{--edge:${P}}`,`${R} :is(.cal-item,.gt-legend.is-dots i).run{--edge:${G}}`,`${R} :is(.cal-item,.gt-legend.is-dots i).late{--edge:${L}}`,
    `${R} .gt-legend i.plan{background:${soft(sc.pending)}}`,`${R} .gt-legend i.run{background:${soft(sc.progress)}}`,`${R} .gt-legend i.late{background:${soft(late)}}`].join('');
}
function applyAccent(){
  const root = document.documentElement;
  delete root.dataset.accent;
  const sc = state?.user ? schemeNow() : {key:'blue'};
  let style = document.getElementById('scheme-style');
  if(sc.key==='blue'){style?.remove();return;}
  if(!style){style = document.createElement('style');style.id = 'scheme-style';document.head.append(style);}
  const css = schemeCss(sc);
  if(style.textContent!==css) style.textContent = css;
}
/* 设置里的「配色方案」（第五十九版，版式照合并进来的那一版）：
   · 标题旁边一个「配色预设」下拉，每一行是这套配色的五种颜色排成一条，后面是名字。选一套当场生效。
   · 下面五格：主色、待开始、进行中、已完成、逾期。每格一个色块、一个名称、一个六位颜色代码。
     把一个色块拖到另一个上（或者先点一个再点另一个）就交换这两种用途；代码可以直接改。
   · 改过以后点「保存配色」才生效，存成这个账号自己的一套。写到界面上之前仍然会调到看得清。 */
function schemeStrip(c){return `<span class="sc-strip" aria-hidden="true">${SCHEME_ROLES.map(([role])=>`<i style="background:${c[role]}"></i>`).join('')}</span>`;}
function schemeHex(value){
  const hex = typeof value==='string' ? value.trim().replace(/^#/,'') : '';
  return /^[a-f0-9]{6}$/i.test(hex) ? `#${hex.toUpperCase()}` : '';
}
function accentPicker(){
  const now = schemeNow();
  const option = entry => {
    const c = schemeColors(entry);
    return `<button type="button" class="menu-item sc-item" role="menuitemradio" aria-checked="${now.key===c.key}" data-action="view-accent" data-id="${c.key}">${schemeStrip(c)}<span>${c.label}</span>${now.key===c.key ? icon('check') : ''}</button>`;
  };
  const menu = `<details class="menu sc-menu"><summary class="button">配色预设${icon('down')}</summary><div class="menu-list" role="menu"><p class="sc-group">只换主色</p><div class="sc-list">${SCHEMES.filter(e=>e.length < 4).map(option).join('')}</div><p class="sc-group">整套配色，状态也换颜色</p><div class="sc-list">${SCHEMES.filter(e=>e.length >= 4).map(option).join('')}</div></div></details>`;
  const slots = SCHEME_ROLES.map(([role,label],index)=>`<div class="cs-slot" data-cs-slot="${index}"><button type="button" class="cs-swatch" draggable="true" aria-pressed="false" aria-label="${label}" title="拖到另一个色块上，交换这两种用途" style="--swatch:${now[role]}"></button><label><span>${label}</span><input type="text" data-cs-hex value="${now[role]}" placeholder="#123ABC" maxlength="7" autocomplete="off" spellcheck="false" translate="no"></label></div>`).join('');
  return `<section class="accent-options cs" aria-labelledby="cs-title"><div class="cs-head"><h3 id="cs-title">配色方案</h3>${menu}<span class="cs-now">${now.label}</span></div><form class="cs-form" data-cs-form novalidate><p class="ac-hint">拖动色块交换用途，或输入六位十六进制颜色代码。</p><div class="cs-slots">${slots}</div><p class="form-error" data-cs-error role="alert" hidden></p><button type="submit" class="button primary">保存配色</button></form></section>`;
}
function csSet(slot,value){
  const input = slot.querySelector('[data-cs-hex]');
  input.value = value;
  input.removeAttribute('aria-invalid');
  slot.querySelector('.cs-swatch').style.setProperty('--swatch',schemeHex(value) || 'transparent');
}
function csSwap(first,second){
  if(!first || !second || first===second) return;
  const value = first.querySelector('[data-cs-hex]').value;
  csSet(first,second.querySelector('[data-cs-hex]').value);
  csSet(second,value);
}
document.addEventListener('input',event=>{
  const field = event.target.closest?.('[data-cs-hex]');
  if(field) field.closest('[data-cs-slot]').querySelector('.cs-swatch').style.setProperty('--swatch',schemeHex(field.value) || 'transparent');
});
document.addEventListener('click',event=>{
  const swatch = event.target.closest?.('.cs-swatch');
  if(!swatch) return;
  const picked = swatch.closest('.cs-form').querySelector('.cs-swatch[aria-pressed=true]');
  if(picked){
    picked.setAttribute('aria-pressed','false');
    csSwap(picked.closest('[data-cs-slot]'),swatch.closest('[data-cs-slot]'));
  }else swatch.setAttribute('aria-pressed','true');
});
document.addEventListener('dragstart',event=>{
  const swatch = event.target.closest?.('.cs-swatch');
  if(!swatch) return;
  event.dataTransfer.setData('application/x-desk-color-slot',swatch.closest('[data-cs-slot]').dataset.csSlot);
  event.dataTransfer.effectAllowed = 'move';
});
document.addEventListener('dragover',event=>{
  const slot = event.target.closest?.('[data-cs-slot]');
  if(!slot || !event.dataTransfer?.types.includes('application/x-desk-color-slot')) return;
  event.preventDefault();
  event.dataTransfer.dropEffect = 'move';
});
document.addEventListener('drop',event=>{
  const target = event.target.closest?.('[data-cs-slot]');
  const source = event.dataTransfer?.getData('application/x-desk-color-slot');
  if(!target || !/^[0-4]$/.test(source || '')) return;
  event.preventDefault();
  csSwap(target.closest('.cs-form').querySelector(`[data-cs-slot="${source}"]`),target);
});
document.addEventListener('submit',event=>{
  const form = event.target.closest?.('[data-cs-form]');
  if(!form || !state?.user) return;
  event.preventDefault();
  const fields = [...form.querySelectorAll('[data-cs-hex]')], colors = fields.map(field=>schemeHex(field.value));
  fields.forEach((field,index)=>field.setAttribute('aria-invalid',String(!colors[index])));
  const error = form.querySelector('[data-cs-error]'), bad = colors.indexOf('');
  error.hidden = bad < 0;
  if(bad >= 0){
    error.textContent = typeof trw==='function' ? trw('请输入有效的六位十六进制颜色代码，例如 #123ABC。') : '请输入有效的六位十六进制颜色代码，例如 #123ABC。';
    fields[bad].focus();
    return;
  }
  // 和某一套预设一模一样，就存成那套预设的名字；否则存成自己的一套。
  const same = SCHEMES.find(entry=>{const c = schemeColors(entry);return SCHEME_ROLES.every(([role],index)=>c[role].toUpperCase()===colors[index]);});
  uiPrefSet('accent',same ? (same[0]==='blue' ? null : same[0]) : Object.fromEntries(SCHEME_ROLES.map(([role],index)=>[role,colors[index]])));
  if(typeof themeKeep==='function') themeKeep();
  applyAccent();
  form.closest('.accent-options').outerHTML = accentPicker();
  showToast('配色已保存');
});

/* ---------- 任务类型 ---------- */
const TASK_TYPES = [['input','输入'],['purchase_requisition','采购申请'],['drawing','图纸'],['bill_of_materials','物料清单'],['output','输出']];
function taskTypeLabel(key){return TASK_TYPES.find(([id])=>id===key)?.[1] || '未分类';}
function typeChip(t){return t.task_type ? `<span class="chip ty-chip">${taskTypeLabel(t.task_type)}</span>` : '';}
function taskTypeOptions(selected=''){return option('','未分类',selected)+TASK_TYPES.map(([id,label])=>option(id,label,selected)).join('');}
function taskTypeFilter(page){
  const f = filters[page];
  return `<select class="filter" data-filter-page="${page}" data-filter="type" aria-label="按类型筛选">${option('','所有类型',f.type || '')}${TASK_TYPES.map(([id,label])=>option(id,label,f.type || '')).join('')}${option('none','未分类',f.type || '')}</select>`;
}
function typeMatch(t,type){return !type || (type==='none' ? !t.task_type : t.task_type===type);}
function dueMatch(t,due){
  if(!due) return true;
  if(due==='late') return isLate(t);
  if(t.status==='done' || !t.due_at || isLate(t)) return false;
  return dayGap(dayOf(todayDate()),dayOf(t.due_at)) <= 7;
}
// 任务弹窗里的「类型」一行：派发人和管理员直接在下拉里改，改了就保存；其他人只看。
function taskTypeRow(t){
  const list = dialog.querySelector('.fr');
  if(!list || list.querySelector('[data-type-row]') || !('task_type' in t)) return;
  const value = t.can_set_type ? `<select class="ty-select" data-task-type="${t.id}" aria-label="类型">${taskTypeOptions(t.task_type || '')}</select>` : `<span${t.task_type ? '' : ' class="muted"'}>${taskTypeLabel(t.task_type)}</span>`;
  list.insertAdjacentHTML('beforeend',`<div data-type-row><dt><span>类型</span></dt><dd>${value}</dd></div>`);
}
async function taskTypeSave(id,value){
  try{
    await api(`tasks/${encodeURIComponent(id)}`,{method:'PATCH',body:{task_type:value}});
    state = await api('state');
    todoBaseline = todoMap(state);
    refreshViews();
    showToast('类型已修改');
  }catch(error){
    refreshViews();
    showToast(error.message,true);
  }
}
document.addEventListener('change',event=>{
  const select = event.target.closest?.('[data-task-type]');
  if(select) taskTypeSave(select.dataset.taskType,select.value);
});

/* ---------- 进度条和百分比 ---------- */
// 排过设计计划的项目，进度是按步骤比重算出来的设计进度；还没排的沿用按任务算的进度。
function projectPercent(p){
  const planned = typeof planPercentOf==='function' ? planPercentOf(p.id) : null;
  return planned != null ? planned : projectTaskPercent(p);
}
function projectTaskPercent(p){return Number(p.stats?.progress?.percent ?? (p.stats?.tasks ? Math.floor((p.stats.tasks_done || 0)*100/p.stats.tasks) : 0));}
function pctBar(percent,cls=''){return `<span class="pg ${cls}${percent >= 100 ? ' is-full' : ''}" role="img" aria-label="进度 ${percent}%"><i style="width:${Math.max(0,Math.min(100,percent))}%"></i></span>`;}

/* ---------- 首页的项目卡片（精简版）：封面、名称、进度百分比、各小组的进度、截止日期 ----------
   原来卡片上的图纸张数、在审环节和成员头像收到项目页和悬停卡片里，卡片只回答「做到哪了、哪个小组落后」。 */
const TASK_TYPE_SHORT = {input:'输入',purchase_requisition:'采购',drawing:'图纸',bill_of_materials:'BOM',output:'输出'};
// 一个项目里五种任务类型各有几条、完成几条、逾期几条（后台按小组给，这里加起来；team 有值时只算这个小组）。
function typeTotals(p,team=''){
  const out = {};
  for(const t of p.stats?.teams || []){
    if(team && (t.team || '-')!==team) continue;
    for(const [key,c] of Object.entries(t.types || {})){
      const sum = out[key] || (out[key] = {n:0,done:0,late:0});
      sum.n += c.n;sum.done += c.done;sum.late += c.late;
    }
  }
  return out;
}
// 工作流一行五格：输入、采购、图纸、物料、输出，每格一条进度和「完成数/总数」。做完的打勾，有逾期的数字标红，没有任务的写一条短横线。
function workPipe(p){
  const totals = typeTotals(p);
  const step = ([key,label]) => {
    const c = totals[key] || {n:0,done:0,late:0};
    const tone = !c.n ? 'none' : c.done===c.n ? 'done' : c.late ? 'late' : 'open';
    return `<li class="wp-step is-${tone}" title="${label}"><span class="wp-name">${TASK_TYPE_SHORT[key]}</span><span class="wp-bar"><i style="width:${c.n ? Math.round(c.done*100/c.n) : 0}%"></i></span><span class="wp-n">${tone==='done' ? icon('check') : ''}<span>${c.n ? `${c.done}/${c.n}` : '—'}</span></span></li>`;
  };
  return `<ol class="wp" aria-label="各类任务">${TASK_TYPES.map(step).join('')}</ol>`;
}
function projectCard(p){
  const st = p.stats || {}, closed = p.status==='closed', percent = projectPercent(p);
  const mine = state.tasks.filter(t=>t.project_id===p.id && taskMine(t) && t.status!=='done').length;
  // 排过计划的项目，卡片讲计划：走到哪一步、谁负责、哪天到期。没排过的只说一句「尚未排计划」。
  const planned = typeof planStrip==='function' && planReady(p.id), lateSteps = planned ? planLateCount(p.id) : 0, strip = planned ? planStrip(p) : null;
  // 第五十七版：卡片上是六样东西——哪个项目、整体进度（一条，不分阶段）、现在做到哪一步和谁负责、下一个里程碑、逾期几项、哪天截止。
  const mile = !closed && typeof wkMiles==='function' ? wkMiles(p.id).find(m=>!m.done_at) : null;
  const mileRow = mile ? `<span class="pc-mile${mile.due_at < todayDate() ? ' is-late' : ''}" title="下一个里程碑"><i class="xm-d is-${wkMileTone(mile)}" aria-hidden="true"></i><span class="pc-mile-t">${esc(mile.title)}</span><em>${shortDay(mile.due_at)}</em></span>` : '';
  const dueLabel0 = p.due_at && (closed || daysLeft(p.due_at) >= 0) ? '<small>截止</small>' : '';
  return `<li><div class="pc has-cover is-lean${closed ? ' is-closed' : ''}" role="button" tabindex="0" data-action="project" data-id="${p.id}">${coverBox(p,'pc-cover',`${closed ? '<span class="cp-tag">已关闭</span>' : ''}${projectQuick(p)}`)}<span class="pc-head"><span class="pc-titles"><strong class="pc-name" title="${esc(p.name)}">${esc(p.name)}</strong><span class="mono pc-code">${esc(p.code)}</span></span></span>
    <span class="pc-prog" title="${planned ? '设计进度按各步骤的比重计算。' : '项目进度：按一级任务平均，子任务计入'}"><span class="pc-pct"><b>${percent}</b><i>%</i></span>${pctBar(percent,'is-big')}</span>
    ${strip ? strip.now : `<span class="pc-none">${closed ? (st.tasks ? `任务 ${st.tasks_done || 0}/${st.tasks}` : '尚未派发任务') : '尚未排计划'}</span>`}${mileRow}
    <span class="pc-foot">${lateSteps ? `<span class="wait stall">逾期 ${lateSteps} 项</span>` : st.tasks_late ? `<span class="wait stall">${st.tasks_late} 条任务逾期</span>` : ''}${mine ? `<span class="pc-mine">我的任务 <b>${mine}</b></span>` : ''}<span class="pc-due">${dueLabel0}${dueFact(p.due_at,closed)}</span></span></div></li>`;
}

/* ---------- 首页：直接在页面上编辑 ----------
   首页由四块组成：项目、待我处理、等别人处理、截止日历。点「编辑首页」以后：
   · 每一块上面出现一条把手：拖动整块调整顺序（也可以用上移、下移），点 − 移除；
   · 移除的块排在最下面的「可添加」里，点一下加回来；
   · 「完成」退出编辑。改动当场生效、自动保存，不用另外点保存。
   「待我处理」和「等别人处理」挨在一起时并排（一宽一窄），分开时各占一行。 */
const HOME_SECTIONS = [['projects','项目进度'],['work','待我处理'],['waiting','等别人处理'],['calendar','截止日历'],['late','逾期任务'],['week','7 天内到期'],['sent','我派发的任务'],['personal','我的个人任务'],['links','快捷链接']];
const HOME_BASE = ['projects','work','waiting','calendar'];
function homePrefs(){return uiPref('home') || {};}
function homeOpt(key){
  const saved = homePrefs();
  if(key==='tiles') return [3,6,9].includes(saved.tiles) ? saved.tiles : 6;
  if(key==='say') return saved.say!==false;
  return saved[key];
}
function homeWidth(key){const w = homePrefs().width?.[key];return w==='full' || w==='half' ? w : ['work','waiting'].includes(key) ? 'half' : 'full';}
function homeLayout(){
  const all = HOME_SECTIONS.map(([key])=>key), saved = homePrefs();
  // 默认顺序跟着角色走：管项目的人（组长、管理员）先看项目进度，再看要自己处理的事；成员先看自己手上的事，项目排在后面。
  const base = canRootTask() ? ['projects','work','waiting','calendar'] : ['work','waiting','projects','calendar'];
  const kept = (saved.order || []).filter(key=>all.includes(key));
  const order = [...new Set([...kept,...base,...all])];
  const hidden = new Set((saved.hidden || []).filter(key=>all.includes(key)));
  // 后加的五种栏目（逾期任务、7 天内到期……）没被加进来过的，一律算没显示。
  for(const key of all) if(!HOME_BASE.includes(key) && !kept.includes(key)) hidden.add(key);
  return {order,hidden};
}
function homeLayoutSave(change){
  const {order,hidden} = homeLayout(), next = {...homePrefs(),order:[...order],hidden:[...hidden]};
  change(next);
  uiPrefSet('home',next);
  render();
  if(dialog.open && dialog.querySelector('.hs-set:not(.pl-set)')) homeSettings();
}
function homeTaskList(title,list){
  if(!list.length && !board.homeEdit) return '';
  return `<section class="home-panel hm" aria-label="${title}"><header class="home-head"><h2>${title}</h2><span class="home-count">${list.length}</span><a class="text-button home-all" href="#tasks">全部任务</a></header>${list.length ? `<ul class="pk-list hm-list">${list.slice(0,6).map(taskRowHtml).join('')}</ul>` : ''}</section>`;
}
function homeLinks(){
  const links = [['#tasks','任务'],['#projects','项目'],['#drawings','图纸库'],['#general','标准图库'],['#contracts','技术协议']];
  return `<section class="home-panel hm" aria-label="快捷链接"><header class="home-head"><h2>快捷链接</h2></header><div class="hm-links">${links.map(([href,label])=>`<a class="button" href="${href}">${label}</a>`).join('')}</div></section>`;
}
function homeFlow(){
  const {order,hidden} = homeLayout(), editing = Boolean(board.homeEdit), uid = state.user.id;
  const mine = state.tasks.filter(t=>taskMine(t) && t.status!=='done');
  const draw = {projects:homeProjectList,work:homeWork,waiting:homeWaiting,calendar:homeCalendar,
    late:()=>homeTaskList('逾期任务',mine.filter(isLate).sort(byDue)),
    week:()=>homeTaskList('7 天内到期',mine.filter(t=>dueMatch(t,'week')).sort(byDue)),
    sent:()=>homeTaskList('我派发的任务',state.tasks.filter(t=>t.created_by===uid && t.assignee_id!==uid && t.status!=='done').sort(byDue)),
    personal:()=>typeof personalSection==='function' ? personalSection() : '',
    links:homeLinks};
  const label = Object.fromEntries(HOME_SECTIONS);
  const shown = order.filter(key=>!hidden.has(key)).map(key=>[key,draw[key]()]).filter(([,html])=>html || editing);
  if(editing){
    // 编辑时：每一块收成一张不高的卡片（整页一屏看得完），左上角是「移除」，右上角改宽度；整块都能按住拖。
    const spans = homeSpans(shown.map(([key])=>key)), half = key => homeWidth(key)==='half';
    const blocks = shown.map(([key,html],i)=>`<div class="hs hs-${key}" data-home="${key}" style="grid-column:span ${spans[i]}" tabindex="0" aria-label="${label[key]}"><button type="button" class="hs-x" data-action="view-home-hide" data-id="${key}" aria-label="移除" title="移除">${icon('minus')}</button><button type="button" class="hs-size" data-action="view-home-width" data-id="${key}" data-w="${half(key) ? 'full' : 'half'}" title="${half(key) ? '改成占一整行' : '改成占半行'}">${half(key) ? '半行' : '整行'}</button><div class="hs-body" inert>${html || `<div class="hs-empty">${icon('check')}<span><b>${label[key]}</b>：现在没有内容</span></div>`}</div></div>`).join('');
    const rest = order.filter(key=>hidden.has(key));
    const add = rest.length ? `<div class="he-tray"><span class="he-k">可添加</span>${rest.map(key=>`<button type="button" class="he-add" data-action="view-home-show" data-id="${key}">${icon('plus')}<span>${label[key]}</span></button>`).join('')}</div>` : '';
    requestAnimationFrame(editClip);
    return `<div class="he-bar" role="region" aria-label="编辑首页"><span class="he-tip">${icon('grip')}<span>按住一块拖到想放的位置，其他的会让开。</span></span><span class="he-acts"><button type="button" class="button" data-action="view-home-settings">更多选项</button><button type="button" class="button" data-action="view-home-reset">恢复默认</button><button type="button" class="button primary" data-action="view-home-done">完成编辑</button></span></div>${add}<div class="home-flow is-editing">${blocks}</div>`;
  }
  const bar = (key,i) => `<div class="hs-bar"><span class="hs-grip" title="拖动调整顺序">${icon('grip')}<span>拖动</span></span><span class="hs-btns"><button type="button" class="button icon compact hs-up" data-action="view-home-move" data-id="${key}" data-dir="-1" aria-label="上移" title="上移"${i ? '' : ' disabled'}>${icon('down')}</button><button type="button" class="button icon compact" data-action="view-home-move" data-id="${key}" data-dir="1" aria-label="下移" title="下移"${i < shown.length-1 ? '' : ' disabled'}>${icon('down')}</button><button type="button" class="hs-remove" data-action="view-home-hide" data-id="${key}" aria-label="移除${label[key]}" title="移除">−</button></span></div>`;
  // 不在编辑时，每一块的内容直接放在这一层里（不多包一层），原来按「.home-side > .home-panel」写的版式规则照旧生效。
  const block = ([key,html],i,cls) => `<div class="hs hs-${key} ${cls}" data-home="${key}"${editing ? ` draggable="true" aria-label="${label[key]}"` : ''}>${editing ? `${bar(key,i)}<div class="hs-body">${html || `<div class="hs-empty">${icon('check')}<span><b>${label[key]}</b>：现在没有内容</span></div>`}</div>` : html}</div>`;
  let html = '';
  for(let i = 0;i < shown.length;i++){
    const key = shown[i][0], next = shown[i+1]?.[0];
    // 两个「半行」的栏目挨着就并排。待我处理和等别人处理这一对沿用原来的一宽一窄，其他的对半分。
    if(homeWidth(key)==='half' && next && homeWidth(next)==='half'){
      const classic = [key,next].includes('work') && [key,next].includes('waiting');
      const side = k => k==='work' ? 'home-main' : 'home-side';
      html += classic ? `<div class="home-grid${key==='waiting' ? ' is-flip' : ''}">${block(shown[i],i,side(key))}${block(shown[i+1],i+1,side(next))}</div>`
        : `<div class="home-pair">${block(shown[i],i,'')}${block(shown[i+1],i+1,'')}</div>`;
      i++;
    }else if(key==='work' || key==='waiting') html += `<div class="home-grid is-solo">${block(shown[i],i,'home-main')}</div>`;
    else html += block(shown[i],i,'');
  }
  const off = order.filter(key=>hidden.has(key));
  const editBar = editing ? `<div class="he-bar" role="region" aria-label="编辑首页"><span class="he-tip">${icon('grip')}<span>拖动调整顺序，点 − 移除。改动自动保存。</span></span><span class="he-acts"><button type="button" class="button" data-action="view-home-settings">更多选项</button><button type="button" class="button" data-action="view-home-reset">恢复默认</button><button type="button" class="button primary" data-action="view-home-done">完成编辑</button></span></div>` : '';
  const tray = editing && off.length ? `<div class="he-tray"><span class="he-k">可添加</span>${off.map(key=>`<button type="button" class="he-add" data-action="view-home-show" data-id="${key}">${icon('plus')}<span>${label[key]}</span></button>`).join('')}</div>` : '';
  const none = !shown.length && !editing ? `<div class="hs-empty is-all">${icon('settings')}<span>首页上的内容都被移除了。</span><button type="button" class="button" data-action="view-home-edit">编辑首页</button></div>` : '';
  const entry = editing ? '' : `<div class="home-edit"><button type="button" class="text-button" data-action="view-home-edit">${icon('settings')}<span>编辑首页</span></button></div>`;
  return `${editBar}<div class="home-flow${editing ? ' is-editing' : ''}">${html}${none}</div>${tray}${entry}`;
}
/* 设置里的「编辑首页」：和页面上直接拖是同一份设置，这里能改的更多——
   每个栏目显示不显示、排第几、占整行还是半行；项目卡片放几张；问候下面那句话要不要。 */
function homeSettingsRow(){
  return `<div class="pet-settings-link"><div><strong>首页</strong><small>栏目的顺序、宽度和去留，项目卡片的数量</small></div><button type="button" class="button" data-action="view-home-settings">${icon('settings')}<span>编辑首页</span></button></div>`;
}
function homeSettingsHtml(){
  const {order,hidden} = homeLayout(), label = Object.fromEntries(HOME_SECTIONS);
  const rows = order.map((key,i)=>{
    const on = !hidden.has(key), width = homeWidth(key);
    return `<li class="sn-row hs-row${on ? '' : ' is-off'}" data-key="${key}"><span class="sn-grip" aria-hidden="true" title="拖动调整顺序">${icon('grip')}</span><span class="sn-name">${label[key]}</span><span class="seg hs-w" role="group" aria-label="宽度">${[['full','整行'],['half','半行']].map(([value,text])=>`<button type="button" data-action="view-home-width" data-id="${key}" data-w="${value}" aria-pressed="${width===value}">${text}</button>`).join('')}</span><span class="sn-move"><button type="button" class="button icon compact" data-action="view-home-order" data-id="${key}" data-dir="-1" aria-label="上移" title="上移"${i ? '' : ' disabled'}>${icon('down')}</button><button type="button" class="button icon compact" data-action="view-home-order" data-id="${key}" data-dir="1" aria-label="下移" title="下移"${i < order.length-1 ? '' : ' disabled'}>${icon('down')}</button></span><label class="sn-switch"><input type="checkbox" data-home-show="${key}"${on ? ' checked' : ''}><span>显示</span></label></li>`;
  }).join('');
  const tiles = `<div class="seg" role="group" aria-label="项目卡片数量">${[3,6,9].map(n=>`<button type="button" data-action="view-home-tiles" data-id="${n}" aria-pressed="${homeOpt('tiles')===n}">${n} 张</button>`).join('')}</div>`;
  return `<div class="sn hs-set"><p class="sn-hint">两个「半行」的栏目挨着就并排。没有内容的栏目自己会收起来。设置跟着你的账号走。</p><ul class="sn-list">${rows}</ul><div class="hs-opts"><div class="hs-opt"><span>项目卡片</span>${tiles}</div><label class="hs-opt"><span>问候下面的一句话</span><input type="checkbox" data-home-say${homeOpt('say') ? ' checked' : ''}></label></div></div>`;
}
function homeSettings(){
  const open = dialog.open && dialog.querySelector('.hs-set:not(.pl-set)');
  if(open){open.outerHTML = homeSettingsHtml();return;}
  openDialog('编辑首页',homeSettingsHtml(),{footer:`<button type="button" class="button" data-action="view-home-reset">恢复默认</button><button type="button" class="button" data-action="view-home-inplace">在页面上拖动</button>${btn('关闭','close',{primary:true})}`});
  dialog.classList.add('sn-dialog');
  if(typeof markDialog==='function') markDialog('homeset','1');
}
document.addEventListener('change',event=>{
  const show = event.target.closest?.('[data-home-show]');
  if(show) return homeLayoutSave(next=>{next.hidden = show.checked ? next.hidden.filter(key=>key!==show.dataset.homeShow) : [...new Set([...next.hidden,show.dataset.homeShow])];});
  if(event.target.matches?.('[data-home-say]')) return homeLayoutSave(next=>{next.say = event.target.checked;});
  const part = event.target.closest?.('[data-pl-show]');
  if(part) projectLayoutSave(next=>{next.hidden = part.checked ? next.hidden.filter(key=>key!==part.dataset.plShow) : [...new Set([...next.hidden,part.dataset.plShow])];});
});

/* ---------- 项目概览由自己安排 ----------
   八块内容：工作流看板、需要关注、接下来到期，加上「统计」页签里的五张图。默认只有前三块。
   「编辑这一页」里选要哪几块、排什么顺序；可以对所有项目生效，也可以只给这一个项目单独排。 */
const PROJECT_MODULES = [['board','各类任务','各类任务走到哪一步，可以直接派发'],['attn','需要关注','逾期、审签滞留、被退回和未签收'],['next','接下来到期','最近要到期的五条任务'],
  ['ring','任务状态','待开始、进行中、已完成各有多少'],['types','各类任务进度','输入、采购申请、图纸、物料清单、输出各完成多少'],['teams','各小组进度','每个小组完成了多少、逾期几条'],
  ['pipe','图纸审签','每个环节的张数和最久等待的天数'],['burn','任务进度','近 8 周累计派发和累计完成'],['week','每周盖章','近 8 周每周盖章的张数'],['load','人员负荷','每个人手上未完成的任务'],['feed','最近动态','近 30 天的审签动态']];
// 「各类任务」看板和「任务」页的看板是同一件事，列名又和计划的步骤重复，所以不再默认放在概览上；想要的人在「自定义概览」里加回来。
const PROJECT_DEFAULT = ['attn','next'];
const plEdit = {pid:null,scope:'all'};
function projectLayout(p,scope=''){
  const saved = uiPref('project') || {}, own = saved.by?.[p.id];
  const src = (scope==='all' ? null : own) || saved.all || {};
  const all = PROJECT_MODULES.map(([key])=>key), kept = (src.order || []).filter(key=>all.includes(key));
  // 第五十四版新增的「设计计划」：以前排过概览的人，把它放在最前面。
  // 第五十六版：「设计计划」那张卡说的是概览最上面「项目走到哪了」已经说过的事，撤掉。
  const order = [...new Set([...kept,...all])];
  // 存过的设置里没有提到的新内容（后来才加的图表）默认不显示。
  const known = new Set([...(src.order || []),...(src.hidden || [])]);
  const hidden = new Set(src.hidden ? [...src.hidden.filter(key=>all.includes(key)),...all.filter(key=>!known.has(key) && !PROJECT_DEFAULT.includes(key))] : all.filter(key=>!PROJECT_DEFAULT.includes(key)));
  return {order,hidden,own:Boolean(own)};
}
function projectLayoutHtml(p){
  const editing = Boolean(viewState.plEdit) && String(plEdit.pid)===String(p.id);
  const {order,hidden} = projectLayout(p,editing ? plEdit.scope : '');
  const draw = {plan:p=>typeof planDash==='function' ? planDash(p) : '',board:workBoard,attn:dashAttention,next:dashNext,ring:dashTasks,types:dashTypes,teams:dashTeams,pipe:dashPipeline,burn:dashBurn,week:dashWeekly,load:dashLoad,feed:dashFeed};
  if(editing){
    // 就在页面上改（和首页一样）：按住一块拖动换位置，左上角移除；上面一排是还可以添加的内容和图表。
    const info = Object.fromEntries(PROJECT_MODULES.map(([key,label,text])=>[key,{label,text}]));
    const shown = order.filter(key=>!hidden.has(key)), spans = pmSpans(shown), rest = order.filter(key=>hidden.has(key));
    const blocks = shown.map((key,i)=>`<div class="pm pm-${key}" data-pm="${key}" style="grid-column:span ${spans[i]}" tabindex="0" aria-label="${info[key].label}"><button type="button" class="hs-x" data-action="view-pl-toggle" data-id="${key}" aria-label="移除" title="移除">${icon('minus')}</button><div class="hs-body" inert>${draw[key](p) || dashCard('dc-none',info[key].label,'',quiet('chart','现在没有可以显示的内容'))}</div></div>`).join('');
    const scope = `<div class="seg" role="group" aria-label="用在哪些项目">${[['all','所有项目'],['this','只这个项目']].map(([key,text])=>`<button type="button" data-action="view-pl-scope" data-id="${key}" aria-pressed="${plEdit.scope===key}">${text}</button>`).join('')}</div>`;
    const add = rest.length ? `<div class="he-tray"><span class="he-k">可添加</span>${rest.map(key=>`<button type="button" class="he-add" data-action="view-pl-toggle" data-id="${key}" title="${info[key].text}">${icon('plus')}<span>${info[key].label}</span></button>`).join('')}</div>` : '';
    requestAnimationFrame(editClip);
    return `<section class="dash-edit" aria-label="自定义概览"><div class="he-bar" role="region" aria-label="自定义概览"><span class="he-tip">${icon('grip')}<span>按住一块拖到想放的位置，其他的会让开。</span></span><span class="he-acts"><span class="he-scope"><span>用在</span>${scope}</span><button type="button" class="button" data-action="view-pl-reset">恢复默认</button><button type="button" class="button primary" data-action="view-pl-done">完成编辑</button></span></div>${add}<div class="dash is-editing">${blocks || quiet('settings','概览里还没有内容','从上面添加。')}</div></section>`;
  }
  let html = '', row = [];
  // 卡片一行两张。落单的一张（后面是整行的图纸审签、看板，或者已经到头）拉满一行。
  const flush = () => {
    if(!row.length) return;
    const spans = pmSpans(row.map(item=>item.key));
    html += `<div class="dash-grid">${row.map((item,i)=>(spans[i]===12 && item.key!=='pipe' ? item.html.replace('<section class="dc ','<section class="dc is-wide ') : item.html).replace('<section class="dc ',`<section data-pm="${item.key}" class="dc `)).join('')}</div>`;
    row = [];
  };
  for(const key of order){
    if(hidden.has(key)) continue;
    if(key==='board'){flush();html += workBoard(p).replace('<section class="wb"','<section data-pm="board" class="wb"');continue;}
    const part = draw[key](p);
    if(part) row.push({key,html:part});
  }
  flush();
  return `<section class="dash" aria-label="概览">${html || quiet('settings','概览里还没有内容','',`<button type="button" class="button" data-action="view-project-layout" data-id="${p.id}">${icon('plus')}添加内容</button>`)}</section>`;
}
function projectLayoutSave(change){
  const p = fromId(state.projects,String(plEdit.pid));
  if(!p) return;
  const saved = {...(uiPref('project') || {})}, now = projectLayout(p,plEdit.scope), next = {order:[...now.order],hidden:[...now.hidden]};
  change(next);
  if(plEdit.scope==='this') saved.by = {...(saved.by || {}),[p.id]:next};
  else saved.all = next;
  uiPrefSet('project',saved);
  render();
}
// 编辑时每块只露出上面一截；真的被截短的才在底下淡出。
function editClip(){
  for(const body of document.querySelectorAll('.is-editing .hs-body')) body.classList.toggle('is-clipped',body.scrollHeight > body.clientHeight+2);
}

/* ---------- 任务页：常用的筛选直接摆出来，显示方式收在一个面板里 ----------
   · 两个带数量的快捷筛选：逾期、7 天内截止。再点一下取消。
   · 「显示」面板：看板按状态还是按类型分列；卡片上要不要显示项目、类型、编号、子任务、图纸进度。
     截止日期和负责人一直显示，这两项每个人都要看。面板开着的时候改动当场生效，能看到效果。
   · 上次用的视图会记住，下次进来还是它；第一次进来是看板。 */
const CARD_FIELDS = [['project','项目'],['type','类型'],['parent','父任务'],['receipt','签收状态'],['subs','子任务'],['docs','图纸进度'],['key','编号'],['tick','完成按钮'],['own','个人任务标签']];
function tasksPrefs(){
  const saved = uiPref('tasks') || {};
  return {view:saved.view || '',group:saved.group==='type' ? 'type' : 'status',card:{project:true,type:true,parent:true,receipt:true,subs:true,docs:true,key:true,tick:true,own:true,...(saved.card || {})},order:Array.isArray(saved.order) ? saved.order.map(String) : [],
    personal:saved.personal || 'with',tint:saved.tint===true,sections:saved.split!==false,colors:saved.colors || {},cal:{who:false,project:false,type:false,deadlines:true,rest:true,...(saved.cal || {})}};
}
function tasksPrefSet(change){
  const now = tasksPrefs();
  const next = {...now,...change,card:{...now.card,...(change.card || {})},cal:{...now.cal,...(change.cal || {})},colors:{...now.colors,...(change.colors || {})}};
  // 第五十七版：「按项目分段」默认打开。存的时候换一个名字（split），以前存下来的 sections:false 是旧默认值，不算数。
  next.split = next.sections;delete next.sections;
  uiPrefSet('tasks',next);
}
function cardShow(key){return tasksPrefs().card[key]!==false;}
function taskGroup(){return tasksPrefs().group;}
function taskQuick(page){
  const f = viewFilter(page);
  if(page==='tasks' && f.scope==='dispatch') return '';
  const base = (typeof shownTasks==='function' ? shownTasksBase(page) : []);
  const chip = (key,label,cls) => {
    const n = base.filter(t=>dueMatch(t,key)).length;
    return n || f.due===key ? `<button type="button" class="${cls}" data-action="view-tasks-due" data-page="${page}" data-id="${key}" aria-pressed="${f.due===key}"><span>${label}</span><b>${n}</b></button>` : '';
  };
  // 第四十九版：明面上只留「逾期」一个（有逾期才出现）；「7 天内截止」并进筛选面板的截止日期里。
  const chips = chip('late','逾期','is-late');
  return `<div class="chips tq" data-tq="${page}" role="group" aria-label="快捷筛选"${chips ? '' : ' hidden'}>${chips}</div>`;
}
// 范围、搜索、下拉筛选变了以后只重画结果，这两个数量也要跟着变。
function taskQuickSync(page){
  const box = document.querySelector(`.tq[data-tq="${page}"]`);
  if(box) box.outerHTML = taskQuick(page);
  const summary = document.querySelector('.tk-filter>summary');
  if(summary && page==='tasks') summary.innerHTML = taskFilterSummary(page);
}
// 数快捷筛选的数量时，不带「逾期 / 7 天内」这一条本身，否则选中一个另一个就成了 0。
function shownTasksBase(page){
  const f = filters[page], kept = f.due;
  f.due = '';
  try{return shownTasks(page);}finally{f.due = kept;}
}
function taskDisplayMenu(page='tasks'){
  const prefs = tasksPrefs(), view = viewOf(page), isTasks = page==='tasks';
  const main = isTasks ? TASK_MAIN_VIEWS : TASK_PROJECT_VIEWS;
  const toggle = (action,key,label,on) => `<button type="button" class="dp-chip" data-action="${action}" data-id="${key}" aria-pressed="${on}">${icon('check')}<span>${label}</span></button>`;
  const seg = `<div class="seg" role="group" aria-label="看板分列">${[['status','按状态'],['type','按类型']].map(([key,label])=>`<button type="button" data-action="view-tasks-group" data-id="${key}" aria-pressed="${prefs.group===key}">${label}</button>`).join('')}</div>`;
  const fields = CARD_FIELDS.filter(([key])=>isTasks || key!=='project').map(([key,label])=>toggle('view-tasks-card',key,label,prefs.card[key]!==false)).join('');
  // 第五十七版：这里只列还没加到上面一排的视图。点一下就加上去并一直留着；在页签上点 × 移除，它再回到这里。
  const kept = typeof wkKeptViews==='function' ? wkKeptViews(page) : [];
  const rest = VIEWS[page].filter(([key])=>!main.includes(key) && !kept.includes(key) && key!==view);
  const more = rest.length ? `<section><h4>更多视图</h4><div class="dp-chips">${rest.map(([key,label,symbol])=>`<button type="button" class="dp-chip is-view" data-action="view-wx-viewadd" data-page="${page}" data-id="${key}">${icon(symbol)}<span>${label}</span></button>`).join('')}</div><p class="dp-note">加上的视图一直留在上面一排，点它旁边的 × 移除。</p></section>` : '';
  // 面板只摆当前这种看法用得上的选项：看板时是分列和卡片，清单时是怎么分组，日历时是日历上显示什么。
  const boardPart = `<section><h4>看板分列</h4>${seg}${isTasks ? `<div class="dp-chips dp-gap">${toggle('view-tasks-opt','sections','按项目分段',prefs.sections)}${toggle('view-tasks-opt','tint','卡片按项目上色',prefs.tint)}</div>` : ''}</section>
    <section><h4>卡片上显示</h4><div class="dp-chips">${fields}</div><p class="dp-note">截止日期和负责人一直显示。</p></section>`;
  const mode = CHECK_GROUPS.some(([id])=>id===viewState.group) ? viewState.group : 'project';
  const checkPart = `<section><h4>清单分组</h4><div class="seg" role="group" aria-label="分组">${CHECK_GROUPS.map(([id,label])=>`<button type="button" data-action="view-group" data-id="${id}" aria-pressed="${mode===id}">${label}</button>`).join('')}</div></section>`;
  const calPart = `<section><h4>每条上显示</h4><div class="dp-swlist">${dpSwitch('view-tasks-cal','who','负责人',prefs.cal.who)}${dpSwitch('view-tasks-cal','project','项目',prefs.cal.project)}${dpSwitch('view-tasks-cal','type','类型',prefs.cal.type)}</div><p class="dp-note">默认只写任务名称，一格里放得下更多。首页的日历用同一个设置。</p></section>
    <section><h4>还显示</h4><div class="dp-swlist">${dpSwitch('view-tasks-cal','deadlines','项目截止日期',prefs.cal.deadlines)}${dpSwitch('view-tasks-cal','rest','周末',prefs.cal.rest)}</div><p class="dp-note">个人任务在「筛选」里选要不要一起显示。</p></section>`;
  const part = view==='calendar' ? calPart : view==='board' ? boardPart : view==='check' ? checkPart : '';
  return `<details class="menu tk-display"${viewState.displayOpen ? ' open' : ''}><summary class="button" title="这一页怎么分列、分组，卡片和日历上显示什么，还有哪些视图">${icon('settings')}<span>显示选项</span></summary><div class="menu-list dp" role="group" aria-label="显示选项">
    ${part}
    ${more}
    <footer><button type="button" class="text-button" data-action="view-tasks-reset">恢复默认</button></footer></div></details>`;
}
function reopenDisplay(){render();}
// 「筛选」「显示设置」两个面板开着的时候，页面重画以后还开着：记住它们的开合。
document.addEventListener('toggle',event=>{
  const menu = event.target;
  if(menu.matches?.('.tk-display')) viewState.displayOpen = menu.open;
  else if(menu.matches?.('.tk-filter')) viewState.filterOpen = menu.open;
},true);
const TASK_MAIN_VIEWS = ['board','check','calendar'];
const TASK_DUE_RANGES = [['late','已逾期'],['1','明天之前到期'],['7','1 周内到期'],['14','2 周内到期'],['21','3 周内到期'],['month','1 个月内到期']];
function rangeMatch(t,range){
  if(!range) return true;
  if(range==='late') return isLate(t);
  if(t.status==='done' || !t.due_at) return false;
  const gap = dayGap(dayOf(todayDate()),dayOf(t.due_at));
  return gap >= 0 && gap <= (range==='month' ? 31 : Number(range));
}
function taskPersonalMode(){const mode = tasksPrefs().personal;return mode==='hide' || mode==='only' ? mode : 'with';}
function taskFilterCount(page){const f = filters[page];return [f.type,f.status,f.who,f.range,page==='tasks' && f.project,page==='tasks' && taskPersonalMode()!=='with'].filter(Boolean).length;}
function taskFilterSummary(page){const n = taskFilterCount(page);return `${icon('filter')}<span>筛选</span>${n ? `<b class="tk-n">${n}</b>` : ''}`;}
// 筛选都在这一个面板里：项目（任务页）、类型、状态、截止日期、个人任务（任务页）、负责人。工具栏上只有一个按钮，带着已选的个数。
function taskFilterMenu(page){
  const f = filters[page], mode = taskPersonalMode(), isTasks = page==='tasks';
  const projects = isTasks ? `<section><h4>项目</h4><select class="filter" data-filter-page="${page}" data-filter="project" aria-label="按项目筛选">${option('','所有项目',f.project)}${state.projects.map(p=>option(p.id,`${p.code} · ${p.name}`,f.project)).join('')}</select></section>` : '';
  const status = `<select class="filter" data-filter-page="${page}" data-filter="status" aria-label="按状态筛选">${option('','全部状态',f.status)}${Object.entries(taskStatus).map(([key,[label]])=>option(key,label,f.status)).join('')}</select>`;
  const range = `<select class="filter" data-filter-page="${page}" data-filter="range" aria-label="按截止日期筛选">${option('','不限截止日期',f.range || '')}${TASK_DUE_RANGES.map(([key,label])=>option(key,label,f.range || '')).join('')}</select>`;
  const personal = isTasks ? `<section><h4>个人任务</h4><div class="seg" role="group" aria-label="个人任务">${[['with','一起显示'],['hide','不显示'],['only','只看个人任务']].map(([key,label])=>`<button type="button" data-action="view-tasks-personal" data-id="${key}" aria-pressed="${mode===key}">${label}</button>`).join('')}</div></section>` : '';
  const people = typeof peopleFilter==='function' ? peopleFilter(page) : '';
  return `<details class="menu tk-filter"${viewState.filterOpen ? ' open' : ''}><summary class="button" title="按项目、类型、状态、截止日期、负责人筛选">${taskFilterSummary(page)}</summary><div class="menu-list dp" role="group" aria-label="筛选">
    ${projects}
    <section class="dp-two"><div><h4>类型</h4>${taskTypeFilter(page)}</div><div><h4>状态</h4>${status}</div></section>
    <section><h4>截止日期</h4>${range}</section>
    ${personal}
    ${people ? `<section><h4>负责人</h4>${people}</section>` : ''}
    <footer><button type="button" class="text-button" data-action="view-tasks-clear" data-page="${page}">清除筛选</button></footer></div></details>`;
}
/* ---------- 项目颜色、卡片上色、按项目分段、日历上的一条 ---------- */
function cardTinted(){return tasksPrefs().tint;}
function projectColorOf(id){const picked = tasksPrefs().colors[id];return Number.isInteger(picked) && picked >= 0 && picked < 7 ? picked : null;}
// 项目名称旁边的小圆点：给这个项目挑一个颜色，用在任务卡片的项目标签和上色上。只对自己生效。
function projectColorPicker(p){
  const now = projectHue(p.id);
  return `<details class="menu pj-color"><summary title="这个项目在你这里用什么颜色" aria-label="项目颜色"><i style="background:var(--pj-${now})"></i></summary><div class="menu-list pj-swatches" role="group" aria-label="项目颜色">${[0,1,2,3,4,5,6].map(i=>`<button type="button" class="pj-sw" data-action="view-project-color" data-id="${p.id}" data-c="${i}" aria-pressed="${now===i}" aria-label="颜色 ${i+1}" style="background:var(--pj-${i})"></button>`).join('')}<button type="button" class="pj-auto" data-action="view-project-color" data-id="${p.id}" data-c="auto">自动</button></div></details>`;
}
// 看板：打开「按项目分段」时一段一个项目，每段还是三列。只有一个项目时不分段。
function taskBoard(items,page='tasks'){
  if(page!=='tasks' || !tasksPrefs().sections || taskGroup()==='type') return taskBoardOne(items,page);
  const groups = new Map();
  for(const t of items){
    const key = t.personal ? 'personal' : String(t.project_id);
    if(!groups.has(key)) groups.set(key,[]);
    groups.get(key).push(t);
  }
  // 不能派发任务的人，看板上总有「我的个人任务」这一段，新建个人任务的按钮只在这一段里。
  if(!groups.has('personal') && !canAddTask(page) && Array.isArray(state.personal_tasks) && personalInScope(page) && !viewFilter(page).status && !viewFilter(page).q) groups.set('personal',[]);
  if(groups.size < 2) return taskBoardOne(items,page);
  const weight = ([key,list]) => key==='personal' ? -2 : fromId(state.projects,key)?.status==='closed' ? -1 : list.filter(isLate).length*1000+list.filter(t=>t.status!=='done').length;
  // 自己拖过顺序的按拖的来，没拖过的按要紧程度排。
  const saved = tasksPrefs().order, rank = key => {const i = saved.indexOf(String(key));return i < 0 ? 1e6 : i;};
  const sorted = [...groups].sort((a,b)=>rank(a[0])-rank(b[0]) || weight(b)-weight(a));
  // 每一段的开头把项目亮出来：封面、名称、编号、几条任务，右边是这个项目的进度。点名称出项目弹窗。
  const head = (key,list) => {
    const p = key==='personal' ? null : fromId(state.projects,key);
    if(!p) return `<h3 class="kb-pj"><span class="kb-grip" title="拖动调整顺序" aria-hidden="true">${icon('grip')}</span><strong>${key==='personal' ? '我的个人任务' : esc(projectName(Number(key)))}</strong><b>${list.length}</b></h3>`;
    const percent = projectPercent(p);
    return `<h3 class="kb-pj"><span class="kb-grip" title="拖动调整顺序" aria-hidden="true">${icon('grip')}</span><button type="button" class="kb-pjname" data-action="project" data-id="${p.id}" title="${esc(p.name)}">${projectTile(p)}<strong>${esc(p.name)}</strong></button><span class="mono">${esc(p.code)}</span><b>${list.length}</b><span class="kb-pjpct">${pctBar(percent)}<span>${percent}%</span></span></h3>`;
  };
  return `<div class="kb-secs">${sorted.map(([key,list])=>`<section class="kb-sec" data-key="${key}">${head(key,list)}${taskBoardOne(list,page,key==='personal')}</section>`).join('')}</div>`;
}
// 日历上的一条任务：默认只有名称（一格里放得下更多），想看负责人、项目、类型的在「显示设置」里打开。
// 第五十五版：一条不再整条铺色。前面一个状态点（项目截止、个人任务、计划步骤是各自的小图标），名称用正文颜色；
// 负责人是右边的一个小头像，不另起一行；类型和项目打开以后才多一行小字。只有逾期的整条带底色。
function calItem(e){
  const show = tasksPrefs().cal, t = e.action==='task' ? fromId(state.tasks,String(e.id)) : null;
  const whoId = t ? t.assignee_id : e.who, pid = t ? t.project_id : e.pid;
  const m = show.who && whoId != null ? member(whoId) : null;
  const proj = show.project && pid != null ? projectName(pid) : '';
  const kind = !show.type ? '' : t?.task_type ? taskTypeLabel(t.task_type) : ({'view-plan-card':'步骤',project:'项目截止',personal:'个人任务'})[e.action] || '';
  // 计划步骤的名称各个项目都一样（「物料清单」「输出文件夹」），不写项目分不清是哪个的；没打开「项目」那一行时把项目名接在后面。
  const name = e.tail && !proj ? `${e.title} · ${e.tail}` : e.title;
  // 悬停提示是拼起来的一整句，界面是英文时词典对不上，这里先把名称换成英文再拼。
  const tr = s => window.I18N && I18N.lang()==='en' ? I18N.t(String(s)) : s;
  const tip = `${esc(e.tail && !proj ? `${tr(e.title)} · ${tr(e.tail)}` : tr(e.title))}${m ? `｜${esc(m.name)}` : ''}`;
  if(!proj && !kind) return `<button type="button" class="cal-item ${e.tone}" data-action="${e.action}" data-id="${e.id}" title="${tip}">${e.symbol ? icon(e.symbol) : ''}<span class="ci-t">${esc(name)}</span>${m ? `<span class="ci-who">${avatar(m)}</span>` : ''}</button>`;
  // 打开了「项目」或「类型」：一条一张小卡片，一行只写一件事（名称、项目、谁和类型），不再把几样东西挤在一行里各截一半。
  const meta = m || kind ? `<span class="ci-l ci-meta">${m ? `${avatar(m)}<span>${esc(m.name)}</span>` : ''}${kind ? `<span class="ci-kind">${kind}</span>` : ''}</span>` : '';
  return `<button type="button" class="cal-item is-card ${e.tone}" data-action="${e.action}" data-id="${e.id}" title="${tip}"><span class="ci-head">${e.symbol ? icon(e.symbol) : '<i class="ci-dot" aria-hidden="true"></i>'}<span class="ci-t">${esc(name)}</span></span>${proj ? `<span class="ci-l"><span>${esc(proj)}</span></span>` : ''}${meta}</button>`;
}
// 显示选项里的一行开关：左边是名称，右边是开关。整行都能点。
function dpSwitch(action,key,label,on){return `<button type="button" class="dp-sw" role="switch" aria-checked="${Boolean(on)}" data-action="${action}" data-id="${key}"><span>${label}</span><i aria-hidden="true"></i></button>`;}

/* ---------- 这一版的动作 ---------- */
function customAction(button,action,id){
  switch(action){
    case 'accent': {
      const now = schemeNow();
      uiPrefSet('accent',id==='blue' ? null : id==='custom' ? {main:now.main,done:now.done,late:now.late,wait:now.wait} : id);
      if(typeof themeKeep==='function') themeKeep();
      applyAccent();
      const box = button.closest('.accent-options');
      if(box) box.outerHTML = accentPicker();
      return true;
    }
    case 'home-edit': board.homeEdit = true;render();document.querySelector('.he-bar .button.primary')?.focus({preventScroll:true});return true;
    case 'home-done': board.homeEdit = false;render();return true;
    case 'home-reset': uiPrefSet('home',null);render();if(dialog.open && dialog.querySelector('.hs-set')) homeSettings();return true;
    case 'home-hide': homeLayoutSave(next=>{next.hidden = [...new Set([...next.hidden,id])];});return true;
    case 'home-show': homeLayoutSave(next=>{next.hidden = next.hidden.filter(key=>key!==id);});return true;
    case 'home-move':
      homeLayoutSave(next=>{
        const shown = next.order.filter(key=>!next.hidden.includes(key)), at = shown.indexOf(id), swap = shown[at+Number(button.dataset.dir)];
        if(at < 0 || !swap) return;
        const a = next.order.indexOf(id), b = next.order.indexOf(swap);
        [next.order[a],next.order[b]] = [next.order[b],next.order[a]];
      });
      document.querySelector(`.hs[data-home="${id}"] .hs-btns button:not(:disabled)`)?.focus({preventScroll:true});
      return true;
    case 'tasks-due': {
      const page = button.dataset.page || 'tasks';
      filters[page].due = filters[page].due===id ? '' : id;
      render();
      return true;
    }
    case 'tasks-clear': {
      const page = button.dataset.page || 'tasks';
      Object.assign(filters[page],{type:'',status:'',who:'',range:'',...(page==='tasks' ? {project:''} : {})});
      if(page==='tasks' && taskPersonalMode()!=='with') tasksPrefSet({personal:'with'});
      render();
      return true;
    }
    case 'work-team': viewState.wbTeam = viewState.wbTeam===id ? '' : id;render();return true;
    case 'work-done': {
      const open = viewState.wbDone || (viewState.wbDone = new Set());
      if(open.has(id)) open.delete(id);else open.add(id);
      render();
      return true;
    }
    case 'home-cal': {
      const now = homeCalPrefs(), value = button.dataset.v;
      if(id==='weeks') board.week = 0;
      homeLayoutSave(next=>{next.cal = {...now,[id]:value == null ? !now[id] : id==='weeks' ? Number(value) : value};});
      return true;
    }
    case 'tasks-personal': tasksPrefSet({personal:id});render();return true;
    case 'tasks-opt': tasksPrefSet({[id]:!tasksPrefs()[id]});reopenDisplay();return true;
    case 'tasks-cal': tasksPrefSet({cal:{[id]:!tasksPrefs().cal[id]}});reopenDisplay();return true;
    case 'project-color': tasksPrefSet({colors:{[id]:button.dataset.c==='auto' ? null : Number(button.dataset.c)}});render();return true;
    case 'home-settings': board.homeEdit = false;homeSettings();render();return true;
    case 'home-inplace': closeDialog();board.homeEdit = true;render();return true;
    case 'home-width': homeLayoutSave(next=>{next.width = {...(next.width || {}),[id]:button.dataset.w};});return true;
    case 'home-tiles': homeLayoutSave(next=>{next.tiles = Number(id);});return true;
    case 'home-order':
      homeLayoutSave(next=>{
        const at = next.order.indexOf(id), to = at+Number(button.dataset.dir);
        if(at < 0 || to < 0 || to >= next.order.length) return;
        [next.order[at],next.order[to]] = [next.order[to],next.order[at]];
      });
      return true;
    case 'project-layout': {
      const p0 = fromId(state.projects,String(id));
      Object.assign(plEdit,{pid:id,scope:p0 && projectLayout(p0).own ? 'this' : 'all'});
      viewState.plEdit = true;
      render();
      return true;
    }
    case 'pl-done': viewState.plEdit = false;render();return true;
    case 'pl-scope': plEdit.scope = id;render();return true;
    case 'pl-order':
      projectLayoutSave(next=>{
        const shown = next.order.filter(key=>!next.hidden.includes(key)), swap = shown[shown.indexOf(id)+Number(button.dataset.dir)];
        if(!shown.includes(id) || !swap) return;
        const x = next.order.indexOf(id), y = next.order.indexOf(swap);
        [next.order[x],next.order[y]] = [next.order[y],next.order[x]];
      });
      return true;
    case 'pl-toggle':
      projectLayoutSave(next=>{
        if(!next.hidden.includes(id)){next.hidden = [...next.hidden,id];return;}
        next.hidden = next.hidden.filter(key=>key!==id);
        // 新加的排在已显示的最后面。
        next.order = [...next.order.filter(key=>key!==id && !next.hidden.includes(key)),id,...next.order.filter(key=>next.hidden.includes(key))];
      });
      return true;
    case 'pl-reset': {
      const saved = {...(uiPref('project') || {})};
      if(plEdit.scope==='this'){const by = {...(saved.by || {})};delete by[plEdit.pid];saved.by = by;}
      else delete saved.all;
      uiPrefSet('project',saved);
      render();
      return true;
    }
    case 'tasks-group': tasksPrefSet({group:id});reopenDisplay();return true;
    case 'tasks-card': tasksPrefSet({card:{[id]:!cardShow(id)}});reopenDisplay();return true;
    case 'tasks-reset': uiPrefSet('tasks',{view:tasksPrefs().view,colors:tasksPrefs().colors});reopenDisplay();return true;
    default: return false;
  }
}

/* ---------- 第三十八版：项目概览的工作流看板 ----------
   手绘稿上的排法：一个项目的工作从左往右走——输入、采购申请、图纸、物料清单、输出；各小组（电气、机械……）各有负责人。
   · 上面一行是小组：小组名、牵头人、进度。点一个小组，下面的看板只看这个小组的任务，再点一次取消。
   · 看板一列一种任务类型，列头写「完成数 / 总数」。卡片只有名称、状态、截止日期和负责人；做完的收在列底，点开才看。
   · 能派发的人，每一列底下可以直接派发这一类的任务。
   列头的数量是后台按整个项目算的（项目参与人看到同一组数）；卡片只有自己看得到的任务，少了的会写明还有几条。 */
function taskTeam(t){
  let top = t, hops = 0;
  while(top.parent_id != null && hops++ < 20){
    const up = fromId(state.tasks,String(top.parent_id));
    if(!up) break;
    top = up;
  }
  return member(top.assignee_id)?.team || '';
}
function workTeams(p){
  const teams = p.stats?.teams || [];
  if(viewState.wbTeam != null && viewState.wbTeam!=='' && !teams.some(t=>(t.team || '-')===viewState.wbTeam)) viewState.wbTeam = '';
  return teams;
}
// 小组不再单独占一行：是看板标题旁边的一排小按钮（小组名和进度），点一个只看这个小组，下面多一行写牵头人和逾期。
function workStrip(p){
  const teams = workTeams(p);
  if(teams.length < 2) return '';
  const now = viewState.wbTeam || '';
  const chip = t => {
    const key = t.team || '-';
    return `<button type="button" data-action="view-work-team" data-id="${esc(key)}" aria-pressed="${now===key}" title="只看这个小组的任务"><span>${t.team ? esc(t.team) : '未分组'}</span><b>${t.percent}%</b></button>`;
  };
  return `<div class="chips ws" role="group" aria-label="各小组"><button type="button" data-action="view-work-team" data-id="${esc(now)}" aria-pressed="${!now}"${now ? '' : ' disabled'}><span>全部小组</span></button>${teams.map(chip).join('')}</div>`;
}
function workBoard(p){
  const teams = workTeams(p), pick = viewState.wbTeam || '';
  const scope = pick ? teams.filter(t=>(t.team || '-')===pick) : teams;
  const count = key => scope.reduce((sum,t)=>{const c = t.types?.[key];return c ? {n:sum.n+c.n,done:sum.done+c.done,late:sum.late+c.late} : sum;},{n:0,done:0,late:0});
  const mine = state.tasks.filter(t=>t.project_id===p.id && (!pick || (taskTeam(t) || '-')===pick));
  const can = p.status!=='closed' && canRootTask();
  const open = viewState.wbDone || new Set();
  const face = id => member(id) ? `<span class="pc-face" title="${esc(memberName(id))}">${avatar(member(id))}</span>` : '';
  const card = t => {
    const done = t.status==='done', kids = typeof taskKids==='function' ? taskKids(t) : [];
    const subs = kids.length ? `<span class="kb-badge" title="子任务">${icon('checklist')}<span>${kids.filter(k=>k.status==='done').length}/${kids.length}</span></span>` : '';
    return `<li><article class="kb-card wb-card${done ? ' is-done' : ''}" role="button" tabindex="0" data-action="task" data-id="${t.id}"><h4>${esc(t.title)}</h4><footer>${tag(taskStatus,t.status)}<span class="kb-facts">${subs}${done ? '' : dueLabel(t)}${face(t.assignee_id)}</span></footer></article></li>`;
  };
  const column = ([key,label]) => {
    const c = count(key), list = mine.filter(t=>(t.task_type || '')===key).sort((a,b)=>Number(isLate(b))-Number(isLate(a)) || byDue(a,b));
    const todo = list.filter(t=>t.status!=='done'), done = list.filter(t=>t.status==='done');
    const shownDone = open.has(key || 'none');
    const hidden = Math.max(0,c.n-list.length);
    const percent = c.n ? Math.floor(c.done*100/c.n) : 0;
    const body = `${todo.map(card).join('')}${done.length ? `<li class="wb-more"><button type="button" data-action="view-work-done" data-id="${key || 'none'}" aria-expanded="${shownDone}">${icon('chevron')}<span>已完成 ${done.length}</span></button></li>${shownDone ? done.map(card).join('') : ''}` : ''}${hidden ? `<li class="wb-note">另有 ${hidden} 条不在你的可见范围</li>` : ''}`;
    const add = can ? `<button type="button" class="kb-add" data-action="new-task" data-project="${p.id}" data-type="${key}">${icon('plus')}<span>派发任务</span></button>` : '';
    return `<section class="kb-col wb-col${c.n ? '' : ' is-empty'}" aria-label="${label}"><header><span class="kb-name" title="${label}">${label}</span>${c.n ? `<b title="已完成 / 全部">${c.done}/${c.n}</b>` : ''}</header><div class="wb-prog">${pctBar(percent,'wb-bar')}${c.late ? `<span class="wait stall">逾期 ${c.late}</span>` : ''}</div><ul>${body || '<li class="wb-none">还没有这一类任务</li>'}</ul>${add}</section>`;
  };
  const loose = count('').n || mine.some(t=>!t.task_type);
  // 列头用短名（采购、无类型），全名在悬停提示里：六列并排时长名字会被截断。
  const cols = (loose ? [...TASK_TYPES,['','无类型']] : TASK_TYPES).map(([key,label])=>[key,key==='purchase_requisition' ? '采购' : label]);
  const team = pick ? teams.find(t=>(t.team || '-')===pick) : null, lead = team ? member((team.owners || [])[0]) : null;
  const about = team ? `<p class="wb-team"><span>牵头人</span>${lead ? `<span class="ws-lead">${avatar(lead)}<b>${esc(lead.name)}</b></span>` : '<span>—</span>'}<span>进度 <b>${team.percent}%</b></span>${team.late ? `<span class="wait stall">逾期 ${team.late}</span>` : ''}</p>` : '';
  return `<section class="wb" aria-label="各类任务"><header class="wb-head"><h3>各类任务</h3>${workStrip(p)}<button type="button" class="text-button wb-all" data-action="view-ptab" data-id="tasks">全部任务</button></header>${about}<div class="kb wb-kb" style="--wb-cols:${cols.length}">${cols.map(column).join('')}</div></section>`;
}

/* ---------- 第三十八版：任务弹窗分主次 ----------
   进度条（派发、签收、进行中、完成）只是看一眼的，挪到右边资料栏的最上面，竖着排；左边主栏从「下一步做什么」开始。
   右边原来的「状态」一行和左边的状态按钮说的是同一件事，去掉。 */
function taskDialogArrange(){
  const main = dialog.querySelector('.dl-main'), side = dialog.querySelector('.dl-side');
  if(!main || !side) return;
  dialog.classList.add('tk-dialog');
  // 还没签收的任务：下一步是签收，「上传图纸包」先不抢眼（一页只有一个主按钮）。
  dialog.classList.toggle('tk-wait',Boolean(main.querySelector('.tk-head [data-step="receive"]')));
  const steps = main.querySelector('.tk-steps');
  if(steps){steps.classList.add('is-side');side.prepend(steps);}
  side.querySelector('.dl-status')?.remove();
}

/* ---------- 第四十版：首页和项目页各管各的 ----------
   两页以前摆的是同一种项目卡片，新来的人分不清。现在：
   · 首页 = 我今天要做什么。先是待我处理和等别人处理，项目只是一张紧凑的进度清单（一行一个：名称、进度、逾期、截止），
     最多六行，最要紧的在前，点一行出项目弹窗，「全部项目」去项目页。
   · 项目页 = 全部项目。带封面的完整卡片（进度和工作流五格）或者表格，可以搜索、按状态筛选，
     上面一排快捷筛选（有逾期、审签滞留、14 天内截止、有我的任务）从首页挪到了这里。 */
// 首页的项目是一排小卡片：左边封面，右边名称、进度和一行要紧的事（逾期几条、哪天截止）。
// 比项目页的大卡片小得多，也没有工作流五格——首页只要认得出是哪个项目、走到百分之几。
function homeProjectList(){
  const items = state.projects.filter(p=>p.status!=='closed').sort((x,y)=>projectUrgency(y)-projectUrgency(x) || String(x.due_at || '9999').localeCompare(String(y.due_at || '9999')) || byRecent(x,y));
  if(!items.length) return homeProjects();
  const tile = p => {
    const st = p.stats || {}, percent = projectPercent(p);
    const mine = state.tasks.filter(t=>t.project_id===p.id && taskMine(t) && t.status!=='done').length;
    // 和项目卡片一个口径：排过计划的先说计划里逾期几项，没有再说任务。
    const lateSteps = typeof planLateCount==='function' && planReady(p.id) ? planLateCount(p.id) : 0;
    const flag = lateSteps ? `<span class="wait stall">逾期 ${lateSteps} 项</span>` : st.tasks_late ? `<span class="wait stall">${st.tasks_late} 条任务逾期</span>` : mine ? `<span class="pc-mine">我的任务 <b>${mine}</b></span>` : '';
    return `<li><div class="hp-tile" role="button" tabindex="0" data-action="project" data-id="${p.id}" data-hc-project="${p.id}">${coverBox(p,'hp-cv')}<span class="hp-text"><strong class="hp-name" title="${esc(p.name)}">${esc(p.name)}</strong><span class="hp-prog">${pctBar(percent)}<b>${percent}%</b></span><span class="hp-foot"><span class="hp-flag">${flag}</span><span class="hp-due">${dueFact(p.due_at)}</span></span></span></div></li>`;
  };
  const rest = items.length-homeOpt('tiles');
  const all = `<a class="text-button" href="#projects">${rest > 0 ? `全部 ${items.length} 个项目` : '全部项目'}</a>`;
  return `<section class="home-projects hp" id="home-projects" aria-label="项目进度"><header class="home-bar"><h2>项目进度</h2><span class="home-count">${items.length}</span>${all}</header><ul class="hp-grid">${items.slice(0,homeOpt('tiles')).map(tile).join('')}</ul></section>`;
}
function projectListTable(items){
  const options = [['all','全部'],['late','有逾期'],['stall','审签滞留'],['soon','14 天内截止'],['mine','有我的任务']];
  const open = items.filter(p=>p.status!=='closed');
  const flags = new Map(open.map(p=>[p.id,projectFlags(p)]));
  const counts = Object.fromEntries(options.map(([id])=>[id,id==='all' ? items.length : open.filter(p=>flags.get(p.id)[id]).length]));
  if(!counts[board.pfilter]) board.pfilter = 'all';
  const usable = options.filter(([id])=>id==='all' || counts[id]);
  const chips = items.length >= 4 && usable.length > 1 ? `<div class="chips pc-filter pj-chips" role="group" aria-label="筛选项目">${usable.map(([id,label])=>`<button type="button" class="${id==='late' ? 'is-late' : ''}" data-action="view-home-pfilter" data-id="${id}" aria-pressed="${board.pfilter===id}"><span>${label}</span><b>${counts[id]}</b></button>`).join('')}</div>` : '';
  const shown = board.pfilter==='all' ? items : open.filter(p=>flags.get(p.id)[board.pfilter]);
  return `${chips}${projectListBody(shown)}`;
}

/* ---------- 第四十三版：派发任务的表单按「什么事、给谁、什么时候」来排 ----------
   派发的人脑子里是这三件事，表单就只把这三件摆在明面上：
   · 什么事：名称；类型是一排看得见的选项（输入、采购申请、图纸、物料清单、输出），点一下选中，再点一下取消，不用打开下拉。
   · 给谁：名单上面多一行「常用」——最近派得最多的人和直属下级，点一下就选中；要找别人再往下搜、往下勾。
   · 什么时候：截止日期和几个常用的日子。
   不常改的收进「更多选项」：派发后立即开始还是稍后开始、给每位负责人单独填名称和日期。
   最下面的按钮写明派给谁（「派给 袁组长」「派发给 3 人」），按下去之前再看一眼。 */
function taskTypeField(selected=''){
  return `<fieldset class="field tf-type"><legend>类型</legend><div class="tf-types">${TASK_TYPES.map(([id,label])=>`<label class="tf-typ"><input type="radio" name="task_type" value="${id}"${selected===id ? ' checked' : ''}><span>${label}</span></label>`).join('')}</div><p class="tf-typehint">可以不选，之后在任务里再改。</p></fieldset>`;
}
function taskFormEnhance(form){
  const main = form.querySelector('.tf-main'), grid = form.querySelector('.form-grid');
  if(!main || !grid) return;
  form.elements.title.placeholder = '例如：一次系统图';
  // 类型：放在名称下面单独一行；选中的再点一下就取消（回到未分类）。
  const type = form.querySelector('.tf-type');
  if(type){
    form.querySelector('.tf-title')?.after(type);
    const radios = [...type.querySelectorAll('input')], mark = () => radios.forEach(r=>{r.dataset.was = r.checked ? '1' : '';});
    type.addEventListener('click',event=>{
      const radio = event.target.closest('input');
      if(!radio) return;
      if(radio.dataset.was==='1') radio.checked = false;
      mark();
    });
    mark();
  }
  // 不常改的两项收起来；从看板「待开始」一列进来的，已经选了「稍后开始」，就展开给人看到。
  const start = form.querySelector('.pick2'), split = form.querySelector('.tf-split'), rows = form.querySelector('[data-personal]');
  if((start || split) && rows){
    const more = document.createElement('details');
    more.className = 'tf-more';
    more.innerHTML = `<summary>${icon('chevron')}<span>更多选项</span></summary><div class="tf-more-body"></div>`;
    const body = more.querySelector('.tf-more-body');
    if(start) body.append(start);
    if(split) body.append(split);
    rows.before(more);
    if(form.querySelector('[name=status][value=pending]')?.checked) more.open = true;
  }
  // 常用的人：我派得最多的在前，再补上直属下级，最多五个。
  const boxes = new Map([...form.querySelectorAll('[name=assignee_ids]')].filter(box=>!box.disabled).map(box=>[Number(box.value),box]));
  const uid = state.user.id, count = new Map();
  for(const t of state.tasks) if(t.created_by===uid && t.assignee_id!==uid && boxes.has(t.assignee_id)) count.set(t.assignee_id,(count.get(t.assignee_id) || 0)+1);
  const often = [...count].sort((a,b)=>b[1]-a[1]).map(([id])=>id);
  for(const m of state.members) if(m.manager_id===uid && boxes.has(m.id) && !often.includes(m.id)) often.push(m.id);
  const roster = form.querySelector('.dispatch-roster');
  if(often.length && roster) roster.insertAdjacentHTML('beforebegin',`<div class="tf-quick" role="group" aria-label="常用"><span class="tf-quick-k">常用</span>${often.slice(0,5).map(id=>`<button type="button" class="tf-q" data-quick-pick="${id}" aria-pressed="false">${avatar(member(id))}<span>${esc(memberName(id))}</span></button>`).join('')}</div>`);
  form.addEventListener('click',event=>{
    const quick = event.target.closest('[data-quick-pick]');
    if(!quick) return;
    const box = boxes.get(Number(quick.dataset.quickPick));
    if(!box) return;
    box.checked = !box.checked;
    box.dispatchEvent(new Event('change',{bubbles:true}));
  });
  // 按钮上写明派给谁。
  const submit = form.querySelector('.dialog-actions button[type=submit]');
  submit?.closest('.dialog-actions')?.insertAdjacentHTML('afterbegin','<p class="tf-cross" hidden></p>');
  const note = form.querySelector('.tf-cross');
  const sync = () => {
    const picked = [...form.querySelectorAll('[name=assignee_ids]:checked')].map(box=>Number(box.value));
    form.querySelectorAll('[data-quick-pick]').forEach(button=>button.setAttribute('aria-pressed',String(picked.includes(Number(button.dataset.quickPick)))));
    // 跨组的人不是马上派到，要等对方直属上级同意：按钮和旁边的一行字都照实写。
    const cross = picked.filter(id=>state.dispatch_routes?.[id]?.cross).length, direct = picked.length-cross;
    if(submit) submit.textContent = !picked.length ? '派发任务' : !direct ? '提交跨组申请' : cross ? `派发 ${direct} 人，申请 ${cross} 人` : picked.length===1 ? `派给 ${memberName(picked[0])}` : `派发给 ${picked.length} 人`;
    if(note){note.hidden = !cross;note.textContent = cross ? `${cross} 人跨组：对方直属上级同意后，任务才派到。` : '';}
  };
  form.addEventListener('change',sync);
  form.addEventListener('click',event=>{if(event.target.closest('[data-unpick]')) sync();});
  sync();
}

/* ---------- 第四十六版：问候下面的一句人话 ----------
   首页最上面除了「上午好」，再说一句今天的情况：有几件事等着、有没有逾期的；什么都没有就说可以安心画图。
   数字和下面「待我处理」是同一个来源，不另算。 */
function homeSay(){
  if(!homeOpt('say')) return '';
  const waiting = actionItems().all.length;
  const late = state.tasks.filter(t=>taskMine(t) && isLate(t)).length+(typeof myPersonalTasks==='function' ? myPersonalTasks().filter(t=>t.status!=='done' && isLate(t)).length : 0);
  const text = !waiting ? '现在没有等你处理的事，可以安心画图。' : late ? `有 ${waiting} 件事等你处理，其中 ${Math.min(late,waiting)} 件已经逾期。` : `有 ${waiting} 件事等你处理。`;
  return `<p class="home-say">${text}</p>`;
}

/* ---------- 第四十九版：任务工具栏只有一行 ----------
   原来是三行：视图页签、范围和快捷筛选、搜索和下拉。新来的人不知道先看哪。现在一行，从左到右是
   「看谁的（全部、我负责、我派发）· 找（搜索）· 筛（一个按钮，面板里是项目、类型、状态、截止日期、负责人）」，
   右边是「怎么看（看板、清单、日历）· 显示（分列、分组、卡片上的内容、更多视图）」。项目页的任务页签用同一行，少了范围。 */
const TASK_PROJECT_VIEWS = ['list','board'];
function viewSeg(page){
  const view = viewOf(page), main = page==='tasks' ? TASK_MAIN_VIEWS : page==='ptasks' ? TASK_PROJECT_VIEWS : VIEWS[page].map(([key])=>key);
  const list = [...main.map(id=>VIEWS[page].find(([key])=>key===id)),...VIEWS[page].filter(([key])=>!main.includes(key) && key===view)].filter(Boolean);
  return `<div class="seg vw" role="group" aria-label="视图">${list.map(([id,label,symbol])=>`<button type="button" data-action="view-tab" data-page="${page}" data-id="${id}" aria-pressed="${view===id}" title="${label}">${icon(symbol)}<span>${label}</span></button>`).join('')}</div>`;
}
function taskToolbar(page){
  const f = filters[page], isTasks = page==='tasks';
  const scope = isTasks ? `<div class="seg" role="group" aria-label="范围">${viewScopes(page).map(([value,label])=>`<button type="button" data-action="scope" data-page="${page}" data-id="${value}" aria-pressed="${f.scope===value}">${label}</button>`).join('')}</div>` : '';
  if(isTasks && f.scope==='dispatch') return `<div class="vt-left">${scope}${searchBar(page,'',taskStatus,true)}</div>`;
  const search = `<label class="search">${icon('search')}<input type="search" value="${esc(f.q)}" data-filter-page="${page}" data-filter="q" aria-label="搜索任务名称、项目、负责人" placeholder="搜索任务、项目、负责人"></label>`;
  // 左边一组回答「看谁的、找哪条」，右边一组回答「怎么筛、怎么看」。总数：任务页写在页面标题旁边，项目页里写在搜索框后面。
  const count = isTasks ? '' : `<span class="bar-end" id="${page}-result-count" role="status" aria-live="polite"></span>`;
  f.due = '';      // 「逾期」不再单独摆一个按钮：在筛选面板的截止日期里选
  return `<div class="vt-left">${scope}${search}${count}</div><div class="vt-right">${viewSeg(page)}${taskFilterMenu(page)}${taskDisplayMenu(page)}</div>`;
}
// 清单按项目分组时，每组开头带上项目的封面。
function secLead(key){
  const p = fromId(state.projects,String(key).split('#').pop());
  return p ? projectTile(p) : '';
}
/* 概览里可以添加的两张新图：各类任务进度、各小组进度。数是后台按整个项目算的。 */
function dashBars(cls,title,sub,rows){
  const row = r => `<li class="mb-row${r.none ? ' is-none' : ''}"><span class="mb-name" title="${esc(r.name)}">${esc(r.name)}</span>${pctBar(r.percent)}<span class="mb-num">${r.num}</span><span class="mb-flag">${r.late ? `<span class="wait stall">逾期 ${r.late}</span>` : ''}</span></li>`;
  return dashCard(cls,title,sub,`<ul class="mb">${rows.map(row).join('')}</ul>`);
}
function dashTypes(p){
  if(!p.stats?.tasks) return '';
  const totals = typeTotals(p);
  const rows = [...TASK_TYPES,['','未分类']].filter(([key])=>key || totals['']?.n).map(([key,label])=>{
    const c = totals[key] || {n:0,done:0,late:0};
    return {name:label,percent:c.n ? Math.floor(c.done*100/c.n) : 0,num:c.n ? `<b>${c.done}</b>/${c.n}` : '—',late:c.late,none:!c.n};
  });
  return dashBars('dc-bytype','各类任务进度','已完成 / 全部',rows);
}
function dashTeams(p){
  const teams = p.stats?.teams || [];
  if(!teams.length) return '';
  return dashBars('dc-byteam','各小组进度','一级任务平均，子任务计入',teams.map(t=>({name:t.team || '未分组',percent:t.percent,num:`<b>${t.percent}</b>%`,late:t.late})));
}

/* ---------- 第五十版：拖动 ----------
   像手机桌面那样：按住就把东西拿起来，它跟着指针走；别的东西当场让开，松手就落在让出来的位置。
   · 排序：首页的栏目、项目概览的卡片、设置面板里的一行行（侧栏、首页）、项目页的页签。
   · 换列：任务看板的卡片。卡片跟着指针，目标列亮起来并空出一格，松手落进去。
   移动不到 5 像素算点击；拖到窗口上下边缘会自动滚动；按 Esc 放回原处。
   原来用的是浏览器自带的拖放：拖的是一张半透明的截图，要等松手才知道落在哪，只有一条蓝线提示。 */
const lift = {cur:null};
const LIFT_SORTS = [
  {item:'.home-flow.is-editing>.hs',box:'.home-flow.is-editing',key:el=>el.dataset.home,layout:box=>homeRespan(box),
    done:keys=>homeLayoutSave(next=>{next.order = [...keys,...next.order.filter(key=>!keys.includes(key))];})},
  {item:'.dash.is-editing>.pm',box:'.dash.is-editing',key:el=>el.dataset.pm,layout:box=>pmRespan(box),
    done:keys=>projectLayoutSave(next=>{next.order = [...keys,...next.order.filter(key=>!keys.includes(key))];})},
  {item:'.sn-list>.sn-row[data-key]',box:'.sn-list',key:el=>el.dataset.key,
    done:(keys,box)=>box.closest('.hs-set') ? homeLayoutSave(next=>{next.order = keys;}) : sideApply(prefs=>{prefs.order = keys;})},
  {item:'.kb-secs>.kb-sec',box:'.kb-secs',handle:'.kb-pj',key:el=>el.dataset.key,done:keys=>{tasksPrefSet({order:keys});render();}},
  {item:'[data-tabs]>[role=tab]',box:'[data-tabs]',key:el=>el.dataset.id,
    done:(keys,box)=>{try{localStorage.setItem(`desk.tabs.${box.dataset.tabs}`,JSON.stringify(keys));}catch{/* 存不了就只在这一次有效 */}render();}}
];
const LIFT_EASE = 'cubic-bezier(.2,.8,.2,1)';
function liftFind(target){
  const card = target.closest?.('.kb-card[data-drag]');
  if(card) return {card:true,el:card};
  for(const cfg of LIFT_SORTS){
    const item = target.closest?.(cfg.item);
    if(item && (!cfg.handle || target.closest(cfg.handle))) return {cfg,el:item,box:item.closest(cfg.box)};
  }
  return null;
}
function liftItems(d){return [...d.box.querySelectorAll(d.cfg.item)].filter(el=>el.closest(d.cfg.box)===d.box);}
document.addEventListener('pointerdown',event=>{
  if(event.button!==0 || lift.cur || !event.isPrimary) return;
  const hit = liftFind(event.target);
  if(!hit) return;
  // 块里面的按钮、输入框照常用，不从它们开始拖。
  const inner = event.target.closest('button,a,input,select,textarea,label,summary,[contenteditable]');
  if(inner && inner!==hit.el && hit.el.contains(inner) && !(hit.cfg?.grab && inner.matches(hit.cfg.grab))) return;   // grab：这一种可以按着里面的链接拖（侧栏）
  lift.cur = {...hit,x0:event.clientX,y0:event.clientY,x:event.clientX,y:event.clientY,id:event.pointerId,active:false};
});
window.addEventListener('pointermove',event=>{
  const d = lift.cur;
  if(!d || event.pointerId!==d.id) return;
  d.x = event.clientX;d.y = event.clientY;
  if(!d.active){
    if(Math.hypot(d.x-d.x0,d.y-d.y0) < 5) return;
    if(!d.el.isConnected){lift.cur = null;return;}
    liftStart(d);
  }
  event.preventDefault();
  if(!d.raf) d.raf = requestAnimationFrame(()=>{d.raf = 0;liftFrame(d);});
},{passive:false});
window.addEventListener('pointerup',event=>{const d = lift.cur;if(d && event.pointerId===d.id) liftEnd(d,true);});
window.addEventListener('pointercancel',event=>{const d = lift.cur;if(d && event.pointerId===d.id) liftEnd(d,false);});
window.addEventListener('blur',()=>{if(lift.cur) liftEnd(lift.cur,false);});
document.addEventListener('keydown',event=>{
  if(event.key!=='Escape' || !lift.cur?.active) return;
  event.preventDefault();event.stopPropagation();
  liftEnd(lift.cur,false);
},true);
function liftStart(d){
  d.active = true;
  document.body.classList.add('is-lifting');
  getSelection()?.removeAllRanges();
  if(typeof closeHover==='function') closeHover();
  const r = d.el.getBoundingClientRect();
  d.gx = d.x0-r.left;d.gy = d.y0-r.top;d.h = r.height;
  // 长按进来的：版式刚变过，这一块不一定还在指针下面。把它「吸」到指针下，抓的位置落在块里。
  if(d.snap){d.gx = Math.max(24,Math.min(r.width-24,d.gx));d.gy = Math.max(20,Math.min(Math.min(r.height,120)-20,d.gy));}
  if(d.card){
    const ghost = d.el.cloneNode(true);
    ghost.classList.add('kb-ghost');
    ghost.removeAttribute('data-drag');ghost.removeAttribute('data-action');ghost.removeAttribute('tabindex');
    Object.assign(ghost.style,{position:'fixed',left:`${r.left}px`,top:`${r.top}px`,width:`${r.width}px`,height:`${r.height}px`,margin:'0'});
    document.body.append(ghost);
    Object.assign(d,{ghost,from:d.el.closest('.kb-col'),to:null,slot:null});
    d.el.classList.add('is-source');
  }else{
    d.keys0 = liftItems(d).map(d.cfg.key).join('|');
    d.next0 = d.el.nextElementSibling;
    d.tx = 0;d.ty = 0;
    d.el.classList.add('is-lifted');
    d.box.classList.add('is-sorting');
  }
  d.timer = setInterval(()=>liftScroll(d),16);
}
function liftFrame(d){
  if(!d.active) return;
  if(!d.el.isConnected) return liftEnd(d,false);      // 页面中途重画了（比如后台同步）：收手
  if(d.card){
    d.ghost.style.transform = `translate3d(${d.x-d.x0}px,${d.y-d.y0}px,0)`;
    const col = document.elementsFromPoint(d.x,d.y).map(el=>el.closest?.('.kb-col[data-drop]')).find(Boolean) || null;
    const to = col && col!==d.from ? col : null;
    if(to===d.to) return;
    d.to?.classList.remove('over');
    d.slot?.remove();d.slot = null;
    if(to){
      to.classList.add('over');
      const slot = document.createElement('li');
      slot.className = 'kb-slot';slot.style.height = `${d.h}px`;
      const list = to.querySelector('ul');
      list?.prepend(slot);
      if(list) list.scrollTop = 0;
      d.slot = slot;
    }
    d.to = to;
    return;
  }
  const el = d.el, cur = el.getBoundingClientRect();
  const slot = {left:cur.left-d.tx,top:cur.top-d.ty,width:cur.width,height:cur.height};
  d.tx = d.x-d.gx-slot.left;d.ty = d.y-d.gy-slot.top;
  el.style.transform = `translate3d(${d.tx}px,${d.ty}px,0)`;
  if(performance.now() < (d.hold || 0)) return;
  // 指针进了哪一项：往后拖（下、右）时过了它的前缘一段，往前拖时过了它的后缘一段，就和它换位置。
  for(const it of liftItems(d)){
    if(it===el) continue;
    const r = it.getBoundingClientRect();
    if(d.x < r.left || d.x > r.right || d.y < r.top || d.y > r.bottom) continue;
    const sameRow = Math.abs(r.top-slot.top) < Math.min(r.height,slot.height)/2;
    const later = Boolean(el.compareDocumentPosition(it) & Node.DOCUMENT_POSITION_FOLLOWING);
    const depth = sameRow ? (later ? d.x-r.left : r.right-d.x) : (later ? d.y-r.top : r.bottom-d.y);
    if(depth < Math.min((sameRow ? r.width : r.height)/2,64)) return;
    // 刚和它换过：指针要往回走一小段才再换回来，免得在一高一矮两项之间来回跳。
    if(d.last===it){
      const back = sameRow ? d.x-d.sx : d.y-d.sy;
      if(later ? back < 28 : back > -28) return;
    }
    liftSwap(d,it,later);
    return;
  }
}
function liftSwap(d,it,later){
  const el = d.el, others = liftItems(d).filter(x=>x!==el);
  const before = new Map(others.map(x=>[x,x.getBoundingClientRect()]));
  if(later) it.after(el);else it.before(el);
  d.cfg.layout?.(d.box);
  for(const x of others) for(const a of x.getAnimations()) a.cancel();
  el.style.transform = 'none';
  const now = el.getBoundingClientRect();
  d.gx = Math.min(d.gx,now.width-12);d.gy = Math.min(d.gy,now.height-12);
  d.tx = d.x-d.gx-now.left;d.ty = d.y-d.gy-now.top;
  el.style.transform = `translate3d(${d.tx}px,${d.ty}px,0)`;
  for(const x of others){
    const a = before.get(x), b = x.getBoundingClientRect(), dx = a.left-b.left, dy = a.top-b.top;
    if(Math.abs(dx) > .5 || Math.abs(dy) > .5) x.animate([{transform:`translate(${dx}px,${dy}px)`},{transform:'none'}],{duration:260,easing:LIFT_EASE});
  }
  Object.assign(d,{hold:performance.now()+180,sx:d.x,sy:d.y,last:it});
}
// 拖到可滚动区域的上下边缘：自动滚。离边越近滚得越快。
function liftScroll(d){
  if(!d.active || d.card && !d.ghost) return;
  const inDialog = d.el.closest?.('dialog');
  const scroller = inDialog ? (inDialog.querySelector('.dialog-body') || inDialog) : document.scrollingElement;
  const box = inDialog ? scroller.getBoundingClientRect() : {top:48,bottom:innerHeight};
  const edge = 64;
  const step = d.y < box.top+edge ? -Math.ceil((box.top+edge-d.y)/5) : d.y > box.bottom-edge ? Math.ceil((d.y-(box.bottom-edge))/5) : 0;
  if(!step) return;
  const at = scroller.scrollTop;
  scroller.scrollTop = at+Math.max(-18,Math.min(18,step));
  if(scroller.scrollTop!==at) liftFrame(d);
}
function liftEnd(d,commit){
  lift.cur = null;
  if(!d.active) return;
  d.active = false;
  clearInterval(d.timer);
  if(d.raf) cancelAnimationFrame(d.raf);
  document.body.classList.remove('is-lifting');
  // 松手的那一下不算点击。
  const stop = event => {event.stopPropagation();event.preventDefault();};
  window.addEventListener('click',stop,{capture:true,once:true});
  setTimeout(()=>window.removeEventListener('click',stop,true),60);
  const quick = matchMedia('(prefers-reduced-motion:reduce)').matches ? 1 : 200;
  if(d.card){
    const to = commit ? d.to : null, id = d.el.dataset.drag;
    const clean = () => {
      d.ghost.remove();d.slot?.remove();d.to?.classList.remove('over');
      d.el.classList.remove('is-source');
      if(to) moveTask(id,to.dataset.drop);
    };
    const goal = (to && d.slot ? d.slot : d.el).getBoundingClientRect();
    const end = `translate3d(${goal.left-parseFloat(d.ghost.style.left)}px,${goal.top-parseFloat(d.ghost.style.top)}px,0)`;
    liftAfter(d.ghost.animate([{transform:d.ghost.style.transform || 'none'},{transform:end}],{duration:quick,easing:LIFT_EASE,fill:'forwards'}),quick,clean);
    return;
  }
  const el = d.el;
  if(!el.isConnected) return;
  const seen = el.getBoundingClientRect();
  if(!commit){
    if(d.next0 && d.next0.isConnected) d.next0.before(el);else d.box.append(el);
    d.cfg.layout?.(d.box);
  }
  el.style.transform = 'none';
  const rest = el.getBoundingClientRect();
  const settle = () => {
    el.style.transform = '';
    el.classList.remove('is-lifted');
    d.box.classList.remove('is-sorting');
    const keys = liftItems(d).map(d.cfg.key);
    if(commit && keys.join('|')!==d.keys0) d.cfg.done(keys,d.box);
  };
  liftAfter(el.animate([{transform:`translate3d(${seen.left-rest.left}px,${seen.top-rest.top}px,0)`},{transform:'none'}],{duration:quick,easing:LIFT_EASE}),quick,settle);
}
// 动画放完再收尾。窗口在后台时动画不走，所以另外定一个时间，到点也收尾，只收一次。
function liftAfter(animation,ms,then){
  let done = false;
  const once = () => {if(done) return;done = true;try{animation.cancel();}catch{/* 已经结束 */}then();};
  animation.finished.then(once,once);
  setTimeout(once,ms+80);
}

/* 首页编辑时的版式：六列的栅格，每块占几列按顺序算（和平时的排法一样：两个半行挨着就并排，待我处理和等别人处理是一宽一窄）。
   拖动中每换一次位置就重算一遍，所以看到的就是松手以后的样子。 */
function homeSpans(keys){
  const out = [];
  for(let i = 0;i < keys.length;i++){
    const key = keys[i], next = keys[i+1];
    if(homeWidth(key)==='half' && next && homeWidth(next)==='half'){
      const classic = [key,next].includes('work') && [key,next].includes('waiting');
      out.push(classic ? (key==='work' ? 4 : 2) : 3,classic ? (next==='work' ? 4 : 2) : 3);
      i++;
    }else out.push(6);
  }
  return out;
}
function homeRespan(box){
  const items = [...box.querySelectorAll(':scope>.hs')], spans = homeSpans(items.map(el=>el.dataset.home));
  items.forEach((el,i)=>{el.style.gridColumn = `span ${spans[i]}`;});
}
/* 项目概览编辑时的版式：十二列。看板和图纸审签占整行，其他一行两张；落单的一张拉满（任务环形图除外）。 */
function pmSpans(keys){
  const out = keys.map(key=>key==='board' || key==='pipe' ? 12 : 6);
  let half = null;
  const widen = i => {if(keys[i]!=='ring') out[i] = 12;};
  keys.forEach((key,i)=>{
    if(out[i]===12){if(half != null) widen(half);half = null;}
    else if(half == null) half = i;
    else half = null;
  });
  if(half != null) widen(half);
  return out;
}
function pmRespan(box){
  const items = [...box.querySelectorAll(':scope>.pm')], spans = pmSpans(items.map(el=>el.dataset.pm));
  items.forEach((el,i)=>{el.style.gridColumn = `span ${spans[i]}`;});
}
// 键盘：焦点在一块上，方向键把它往前、往后挪一位。
document.addEventListener('keydown',event=>{
  if(!['ArrowUp','ArrowLeft','ArrowDown','ArrowRight'].includes(event.key)) return;
  const block = event.target.matches?.('.home-flow.is-editing>.hs, .dash.is-editing>.pm') ? event.target : null;
  if(!block) return;
  event.preventDefault();
  const dir = ['ArrowUp','ArrowLeft'].includes(event.key) ? -1 : 1, home = block.matches('.hs');
  const key = home ? block.dataset.home : block.dataset.pm, items = [...block.parentElement.children].filter(el=>el.matches(home ? '.hs' : '.pm'));
  const keys = items.map(el=>home ? el.dataset.home : el.dataset.pm), at = keys.indexOf(key), to = at+dir;
  if(to < 0 || to >= keys.length) return;
  [keys[at],keys[to]] = [keys[to],keys[at]];
  (home ? homeLayoutSave : projectLayoutSave)(next=>{next.order = [...keys,...next.order.filter(k=>!keys.includes(k))];});
  document.querySelector(home ? `.home-flow.is-editing>.hs[data-home="${key}"]` : `.dash.is-editing>.pm[data-pm="${key}"]`)?.focus({preventScroll:true});
});

/* ---------- 第五十二版：项目里的图纸按专业看 ----------
   一列一个专业（小组）：机械、电气、暖通……图纸归到作者所在的小组。列头是「已盖章 / 全部」的张数和一条进度，
   有等了三天以上的写出最久的天数。卡片和「环节」看板是同一种，多一个环节的标签；还在审的排在前面，等得久的在最上面。
   这是项目里图纸页签默认的看法。 */
function drawingTeam(e){return member(e.author_id)?.team || '';}
function drawingFuncBoard(items,page){
  if(!items.length) return empty('暂无图纸');
  const groups = new Map();
  for(const e of items){
    const key = drawingTeam(e);
    if(!groups.has(key)) groups.set(key,[]);
    groups.get(key).push(e);
  }
  const sheets = e => e.pack ? (e.count || 0) : 1, sealed = e => e.pack ? (e.stamped_count || 0) : Number(e.status==='stamped');
  const order = [...groups].sort((a,b)=>Number(a[0]==='')-Number(b[0]==='') || a[0].localeCompare(b[0],'zh-CN'));
  const column = ([team,list]) => {
    const all = list.reduce((n,e)=>n+sheets(e),0), done = list.reduce((n,e)=>n+sealed(e),0);
    const longest = Math.max(0,...list.filter(inFlight).map(waitDays));
    const sorted = [...list].sort((a,b)=>Number(inFlight(b))-Number(inFlight(a)) || byWait(a,b));
    return `<section class="kb-col fn-col" aria-label="${esc(team || '未分组')}"><header><span class="kb-name" title="${esc(team || '未分组')}">${team ? esc(team) : '未分组'}</span><b title="已盖章 / 全部（张）">${done}/${all}</b>${longest >= STALL_DAYS ? `<span class="col-max stall" title="这个专业里等得最久的图纸">${icon('alert')}<span>${longest} 天</span></span>` : ''}</header><div class="wb-prog">${pctBar(all ? Math.floor(done*100/all) : 0,'wb-bar')}</div><ul>${sorted.map(e=>unitCard(e,inProject(page),true)).join('')}</ul></section>`;
  };
  return `<div class="kb kb-func" data-board="drawings">${order.map(column).join('')}</div>`;
}
// 以前记住的是「环节」看板的人，第一次改成按专业看（只改这一次，之后自己选什么就记什么）。
try{
  if(!localStorage.getItem('desk.views.func')){
    const saved = JSON.parse(localStorage.getItem('desk.views') || '{}');
    saved.pdrawings = 'func';
    localStorage.setItem('desk.views',JSON.stringify(saved));
    localStorage.setItem('desk.views.func','1');
    if(typeof viewState==='object') viewState.pdrawings = 'func';
  }
}catch{/* 存不了就用这一次的默认 */}

/* ---------- 第五十二版：按住不放就能排 ----------
   像手机桌面：在首页或项目概览上按住一块约半秒，页面进入编辑状态，这一块已经在手里了，直接拖到想放的位置松手。
   不用先找「编辑首页」。按住的时候这一块会轻轻缩一下，表示快要拿起来了；移动超过几像素或松手就不算长按。 */
const press = {timer:0,el:null};
function pressCancel(){
  clearTimeout(press.timer);
  press.timer = 0;
  press.el?.classList.remove('is-pressing');
  press.el = null;
}
document.addEventListener('pointerdown',event=>{
  pressCancel();
  if(event.button!==0 || !event.isPrimary || lift.cur || dialog.open) return;
  const home = event.target.closest?.('.home-flow:not(.is-editing) .hs[data-home]');
  const part = home ? null : event.target.closest?.('.dash:not(.is-editing) [data-pm]');
  const el = home || part;
  if(!el || event.target.closest('input,textarea,select,[contenteditable],summary,.menu-list')) return;
  Object.assign(press,{el,kind:home ? 'home' : 'pm',key:home ? el.dataset.home : el.dataset.pm,x:event.clientX,y:event.clientY,id:event.pointerId});
  el.classList.add('is-pressing');
  press.timer = setTimeout(pressFire,520);
},true);
window.addEventListener('pointermove',event=>{
  if(!press.timer) return;
  if(Math.hypot(event.clientX-press.x,event.clientY-press.y) > 6) pressCancel();
},true);
for(const type of ['pointerup','pointercancel','blur']) window.addEventListener(type,()=>{if(press.timer) pressCancel();},true);
window.addEventListener('scroll',()=>{if(press.timer) pressCancel();},true);
function pressFire(){
  const {kind,key,x,y,id} = press;
  pressCancel();
  if(kind==='home') board.homeEdit = true;
  else{
    const pid = typeof projectCtx==='function' ? projectCtx() : null, p0 = pid && fromId(state.projects,String(pid));
    if(!p0) return;
    Object.assign(plEdit,{pid,scope:projectLayout(p0).own ? 'this' : 'all'});
    viewState.plEdit = true;
  }
  // 松手的那一下不要当成点击（否则会打开按住的那一行）。
  const stop = event => {event.stopPropagation();event.preventDefault();};
  window.addEventListener('click',stop,{capture:true,once:true});
  window.addEventListener('pointerdown',()=>window.removeEventListener('click',stop,true),{capture:true,once:true});
  getSelection()?.removeAllRanges();
  render();
  const el = document.querySelector(kind==='home' ? `.home-flow.is-editing>.hs[data-home="${key}"]` : `.dash.is-editing>.pm[data-pm="${key}"]`);
  if(!el) return;
  // 这一块滚到指针附近，然后直接拿起来。
  const r = el.getBoundingClientRect();
  if(y < r.top || y > r.bottom) window.scrollBy(0,r.top-y+40);
  const hit = liftFind(el);
  if(!hit) return;
  lift.cur = {...hit,x0:x,y0:y,x,y,id,active:false,snap:true};
  liftStart(lift.cur);
  liftFrame(lift.cur);
}

/* ---------- 第五十二版：首页日历的显示选项 ----------
   改版里首页的日历是把整个任务页搬了进来（四种视图、全部筛选）。我们没有照搬：首页和任务页放同一个东西，新来的人分不清；
   而且首页会变得很长。保留「首页的日历可以自己定」这件事，做成这一栏自己的几个选项，默认还是最简单的两周。 */
function homeCalPrefs(){
  const c = homePrefs().cal || {};
  return {weeks:[2,4,6].includes(c.weeks) ? c.weeks : 2,scope:c.scope==='mine' ? 'mine' : 'all',personal:c.personal!==false,deadlines:c.deadlines!==false,rest:c.rest!==false,steps:c.steps!==false};
}
function homeCalMenu(){
  const o = homeCalPrefs(), cal = tasksPrefs().cal;
  // 第五十五版：一种写法到底。选一个的用分段按钮，开或关的用开关，每项一行：左边名称，右边控件。
  const seg = (key,label,list,now) => `<div class="dp-row"><span>${label}</span><div class="seg" role="group" aria-label="${label}">${list.map(([value,text])=>`<button type="button" data-action="view-home-cal" data-id="${key}" data-v="${value}" aria-pressed="${String(now)===String(value)}">${text}</button>`).join('')}</div></div>`;
  const steps = typeof planScope==='function' && Array.isArray(state.plan_cards);
  return `<details class="menu hw-display"${board.calMenu ? ' open' : ''}><summary class="button compact" title="日历显示几周、显示谁的任务、每条上写什么">${icon('settings')}<span>显示选项</span></summary><div class="menu-list dp dp-rows" role="group" aria-label="日历显示选项">
    <section>${seg('weeks','显示几周',[[2,'2 周'],[4,'4 周'],[6,'6 周']],o.weeks)}${seg('scope','谁的任务',[['all','全部'],['mine','我负责']],o.scope)}</section>
    <section><h4>还显示</h4>${steps ? dpSwitch('view-home-cal','steps','计划步骤',o.steps) : ''}${dpSwitch('view-home-cal','deadlines','项目截止日期',o.deadlines)}${dpSwitch('view-home-cal','personal','个人任务',o.personal)}${dpSwitch('view-home-cal','rest','周末',o.rest)}</section>
    <section><h4>每条上显示</h4>${dpSwitch('view-tasks-cal','who','负责人',cal.who)}${dpSwitch('view-tasks-cal','project','项目',cal.project)}${dpSwitch('view-tasks-cal','type','类型',cal.type)}</section></div></details>`;
}
document.addEventListener('toggle',event=>{if(event.target.matches?.('.hw-display')) board.calMenu = event.target.open;},true);

/* 下拉面板开在按钮下面；下面放不下（按钮靠近窗口底部）就改成往上开，免得下半截落到窗口外面点不到。 */
document.addEventListener('toggle',event=>{
  const menu = event.target;
  if(!menu.matches?.('details.menu')) return;
  menu.classList.remove('drop-up');
  if(!menu.open) return;
  const list = menu.querySelector(':scope>.menu-list'), box = menu.querySelector(':scope>summary')?.getBoundingClientRect();
  if(!list || !box) return;
  const need = list.getBoundingClientRect().height+12, below = innerHeight-box.bottom, above = box.top-56;
  if(need > below && above > below) menu.classList.add('drop-up');
  menuFit(menu);
},true);
/* 面板左右也不能伸出窗口：按钮靠近窗口边时，面板整体往回挪，挪到刚好全部露出来。 */
function menuFit(menu){
  const list = menu.querySelector(':scope>.menu-list');
  if(!list) return;
  list.style.translate = '';
  if(!menu.open) return;
  const r = list.getBoundingClientRect(), edge = document.documentElement.clientWidth, pad = 8;
  const dx = r.right > edge-pad ? Math.max(pad-r.left,edge-pad-r.right) : r.left < pad ? pad-r.left : 0;
  if(dx) list.style.translate = `${Math.round(dx)}px 0`;
}
addEventListener('resize',()=>document.querySelectorAll('details.menu[open]').forEach(menuFit));
