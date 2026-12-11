/* Engineering Desk, version 60. Account preferences and the colour scheme engine,
   taken unchanged from version 59 (custom.js). Loaded before fun.js, theme.js and v60.js. */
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
