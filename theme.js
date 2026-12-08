'use strict';
/* ============================================================================
   第五十九版：主题。在 fun.js 之后加载。

   主题 = 一张铺在整个工作台后面的背景图 + 跟这张图相配的底色 + 一套配色。
   设置里它是单独的一栏，和「界面风格」并排，不再套在一个「默认 / 风格 / 主题」的开关里面。

   · 三套现成的：竹林、霓虹、海底。还可以自己上传一张图存成主题。
   · 选了主题，配色换成这个主题的五种颜色；原来的配色记下来，取消主题时换回去。
     选了主题以后又自己改过配色的，取消主题时不动它（那是特意选的）。
   · 主题和界面风格只能用一个：主题自己管底色和边线，风格也管这些，两样叠在一起谁也不像谁。
     选主题时风格回到「标准」，选风格时主题取消。
   · 选了哪个主题存在账号上（换一台电脑还在）；自己上传的图太大，只存在这台电脑上，
     所以换一台电脑看到的是没有主题。

   来源：合并进来的那一版（views.js 的 WORKSPACE_THEMES 一段）。那一版把主题、风格、默认做成三选一的
   复选框，选中一个才露出它的卡片；这里按要求拆成两栏。面不透明，没有玻璃质感。
   ============================================================================ */

const THEMES = [['panda','竹林',['#762A34','#9EAD8B','#466646','#779858','#CD6262']],
  ['cyberpunk','霓虹',['#DC267F','#805BCE','#0BB6D8','#26C98A','#FF623D']],
  ['underwater','海底',['#14577D','#F4E3A1','#2DA9D2','#A54920','#FF8034']]];
const THEME_ROLES = ['main','pending','progress','done','late'];

// 自己上传的主题：只在这台电脑上。{id:{name,image,hue,colors}}
function themeOwn(){
  try{
    const saved = JSON.parse(localStorage.getItem(`desk.themes.${state.user.id}`));
    return saved && typeof saved==='object' ? Object.fromEntries(Object.entries(saved).filter(([,t])=>themeImageOk(t?.image))) : {};
  }catch{return {};}
}
function themeOwnSave(all){
  try{localStorage.setItem(`desk.themes.${state.user.id}`,JSON.stringify(all));return true;}catch{return false;}
}
function themeImageOk(image){return /^data:image\/jpeg;base64,[a-z0-9+/=]+$/i.test(image || '');}
function themePref(){const saved = uiPref('theme');return saved && typeof saved==='object' ? saved : {};}
// 现在用的主题：{id,label,colors,image?,hue?}；没有就是 null。
function themeNow(){
  if(!state?.user) return null;
  const id = themePref().id;
  const built = THEMES.find(([key])=>key===id);
  if(built) return {id,label:built[1],colors:built[2]};
  const own = id && themeOwn()[id];
  return own ? {id,label:own.name,colors:own.colors,image:own.image,hue:own.hue,own:true} : null;
}
function themePalette(colors){return Object.fromEntries(THEME_ROLES.map((role,index)=>[role,colors[index]]));}
function applyTheme(){
  const root = document.documentElement, theme = themeNow();
  if(theme) root.dataset.workspaceTheme = theme.own ? 'custom' : theme.id;else delete root.dataset.workspaceTheme;
  if(theme?.image){
    root.style.setProperty('--custom-wallpaper',`url("${theme.image}")`);
    root.style.setProperty('--custom-theme-hue',String(Number(theme.hue) || 220));
  }else{
    root.style.removeProperty('--custom-wallpaper');
    root.style.removeProperty('--custom-theme-hue');
  }
}
// 每次画页面时强调色和风格是一起套上去的，主题跟着。
if(typeof applyAccent==='function'){
  const accentBeforeTheme = applyAccent;
  applyAccent = function(){accentBeforeTheme();applyTheme();};
}
// 选了主题以后自己改了配色：取消主题时不再换回原来的。
function themeKeep(){
  const pref = themePref();
  if(pref.id && 'back' in pref) uiPrefSet('theme',{id:pref.id});
}
function themeChoose(id){
  const pref = themePref(), built = THEMES.find(([key])=>key===id), own = !built && id ? themeOwn()[id] : null;
  if(!built && !own){
    // 取消主题：配色换回选主题之前的那一套。
    if('back' in pref) uiPrefSet('accent',pref.back);
    uiPrefSet('theme',null);
  }else{
    const back = 'back' in pref || !pref.id ? ('back' in pref ? pref.back : (uiPref('accent') ?? null)) : undefined;
    uiPrefSet('accent',themePalette(built ? built[2] : own.colors));
    uiPrefSet('theme',back===undefined ? {id} : {id,back});
    if(uiPref('skin')) uiPrefSet('skin',null);
  }
  applyAccent();
}

/* ---------- 设置里的那一栏 ---------- */
function themeSettings(){
  const now = themePref().id || '', own = themeOwn();
  const card = (id,label,preview,extra='') => `<div class="thm-card"><button type="button" class="fx-skin" data-action="view-thm-pick" data-id="${esc(id || 'none')}" aria-pressed="${now===id || (!id && !themeNow())}">${preview}<span${extra ? ' translate="no"' : ''}>${esc(label)}</span></button>${extra}</div>`;
  const tools = id => `<button type="button" class="thm-tool thm-rename" data-action="view-thm-rename" data-id="${esc(id)}" title="重命名主题" aria-label="重命名主题">${icon('edit')}</button><button type="button" class="thm-tool thm-delete" data-action="view-thm-delete" data-id="${esc(id)}" title="删除主题" aria-label="删除主题">${icon('close')}</button>`;
  const cards = [card('','无','<span class="fx-prev is-std" aria-hidden="true"></span>'),
    ...THEMES.map(([id,label])=>card(id,label,`<span class="thm-prev is-${id}" aria-hidden="true"></span>`)),
    ...Object.entries(own).map(([id,t])=>card(id,t.name || '自定义主题',`<img class="thm-prev" src="${esc(t.image)}" alt="">`,tools(id)))].join('');
  return `<fieldset class="fx-set thm"><legend>主题</legend><p class="ac-hint thm-hint">主题带一张背景图和一套配色，使用标准风格。</p><div class="fx-skins thm-cards" role="group" aria-label="主题">${cards}<button type="button" class="fx-skin thm-new" data-action="view-thm-new"><span class="thm-prev" aria-hidden="true">${icon('plus')}</span><span>新建主题</span></button></div><div class="thm-make" hidden><label class="thm-file">背景图片<input type="file" data-thm-image accept="image/jpeg,image/png,image/webp"></label><img data-thm-preview hidden alt="背景预览"><p class="ac-hint" data-thm-status role="status" hidden></p><label>主题名称<input type="text" data-thm-name maxlength="60"></label><label class="fx-opt thm-take"><input type="checkbox" data-thm-colors checked><span>配色取自这张图</span></label><p class="ac-hint">图片只保存在这台电脑上。</p><div class="thm-acts"><button type="button" class="button primary" data-action="view-thm-save" disabled>保存主题</button><button type="button" class="button" data-action="view-thm-cancel">取消</button></div></div></fieldset>`;
}
function themeRefresh(){
  const all = dialog.open && dialog.querySelector('.fx-all');
  if(all) all.outerHTML = funSettings();
  const colours = dialog.open && dialog.querySelector('.accent-options');
  if(colours) colours.outerHTML = accentPicker();
}

// 从图里取颜色：缩到 48×48，按色相分 24 格统计，最多的一格定底色的色相，再挑几种隔得开的色相当配色。
async function themeSample(file){
  const bitmap = await createImageBitmap(file);
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 48;
  const context = canvas.getContext('2d',{willReadFrequently:true});
  context.drawImage(bitmap,0,0,48,48);
  bitmap.close?.();
  const pixels = context.getImageData(0,0,48,48).data, hues = Array.from({length:24},()=>0);
  for(let i = 0;i < pixels.length;i += 4){
    const r = pixels[i], g = pixels[i+1], b = pixels[i+2], high = Math.max(r,g,b), low = Math.min(r,g,b), spread = high-low;
    if(spread < 16 || pixels[i+3] < 128) continue;
    const sector = high===r ? (g-b)/spread : high===g ? 2+(b-r)/spread : 4+(r-g)/spread;
    hues[Math.floor(((sector*60+360)%360)/15)] += Math.sqrt(spread);
  }
  const top = hues.indexOf(Math.max(...hues)), hue = hues[top] ? top*15+7.5 : 220;
  const apart = [hue];
  for(const pick of hues.map((weight,index)=>({weight,hue:index*15+7.5})).sort((a,b)=>b.weight-a.weight)){
    if(pick.weight && apart.every(h=>Math.abs((pick.hue-h+540)%360-180) >= 42)) apart.push(pick.hue);
  }
  const hex = (h,s,l) => {
    const a = s*Math.min(l,1-l);
    return '#'+[0,8,4].map(n=>{const k = (n+h/30)%12;return Math.round((l-a*Math.max(-1,Math.min(k-3,9-k,1)))*255).toString(16).padStart(2,'0');}).join('').toUpperCase();
  };
  // 主色取图里最多的色相；待开始是不抢眼的灰调；逾期固定在红橙一带，不管图是什么颜色，逾期都认得出来。
  return {hue,colors:[hex(hue,.65,.4),hex(apart[1] ?? hue+55,.16,.55),hex(apart[2] ?? hue+115,.6,.45),hex(140,.45,.38),hex(6,.68,.5)]};
}
const themeDrafts = new WeakMap();
document.addEventListener('change',async event=>{
  const input = event.target.closest?.('[data-thm-image]'), file = input?.files?.[0];
  if(!file || !state?.user) return;
  const box = input.closest('.thm-make'), preview = box.querySelector('[data-thm-preview]'), status = box.querySelector('[data-thm-status]'), save = box.querySelector('[data-action="view-thm-save"]');
  const draft = {owner:state.user.id};
  themeDrafts.set(box,draft);
  preview.hidden = true;
  status.hidden = false;
  status.textContent = '正在读取背景图片…';
  save.disabled = true;
  try{
    if(!['image/jpeg','image/png','image/webp'].includes(file.type)) throw new Error('type');
    const [image,sample] = await Promise.all([coverShrink(file),themeSample(file)]);
    if(themeDrafts.get(box)!==draft) return;
    if(!themeImageOk(image)) throw new Error('image');
    Object.assign(draft,{image,...sample});
    const name = box.querySelector('[data-thm-name]');
    if(!name.value.trim()) name.value = file.name.replace(/\.[^.]+$/,'').slice(0,60);
    preview.src = image;
    preview.hidden = false;
    status.hidden = true;
    save.disabled = false;
  }catch{
    if(themeDrafts.get(box)===draft) status.textContent = '读不了这张图片。请选择 JPEG、PNG 或 WebP 图片。';
  }
});

function themeAction(button,action,id){
  switch(action){
    case 'thm-pick':
      themeChoose(id==='none' ? '' : id);
      themeRefresh();
      dialog.querySelector('.thm-cards [aria-pressed=true]')?.focus();
      return true;
    case 'thm-new': {
      const box = button.closest('.thm').querySelector('.thm-make');
      box.hidden = false;
      box.querySelector('[data-thm-image]').click();
      return true;
    }
    case 'thm-cancel':
      themeRefresh();
      return true;
    case 'thm-save': {
      const box = button.closest('.thm-make'), draft = themeDrafts.get(box);
      if(!draft?.image || draft.owner!==state.user.id) return true;
      const field = box.querySelector('[data-thm-name]'), name = field.value.trim();
      if(!name){showToast('请输入主题名称。',true);field.focus();return true;}
      const now = schemeNow(), id = 'own-'+Date.now().toString(36);
      const colors = box.querySelector('[data-thm-colors]').checked ? draft.colors : THEME_ROLES.map(role=>now[role]);
      if(!themeOwnSave({...themeOwn(),[id]:{name,image:draft.image,hue:draft.hue,colors}})){showToast('这台电脑存不下这张图片。请换一张小一些的。',true);return true;}
      themeChoose(id);
      themeRefresh();
      showToast('主题已保存');
      return true;
    }
    case 'thm-rename': {
      // 名称就在卡片上改：回车或点到别处保存，Esc 放弃。
      const theme = themeOwn()[id], card = button.closest('.thm-card');
      if(!theme || card.querySelector('.thm-name-in')) return true;
      const input = document.createElement('input');
      input.className = 'thm-name-in';
      input.maxLength = 60;
      input.value = theme.name || '';
      input.setAttribute('aria-label','主题名称');
      card.append(input);
      input.focus();
      input.select();
      let closed = false;
      const done = save => {
        if(closed) return;
        closed = true;
        const name = input.value.trim();
        if(save && name && name!==theme.name) themeOwnSave({...themeOwn(),[id]:{...theme,name}});
        themeRefresh();
      };
      input.addEventListener('keydown',event=>{
        if(event.key==='Enter'){event.preventDefault();done(true);}
        else if(event.key==='Escape'){event.preventDefault();event.stopPropagation();done(false);}
      });
      input.addEventListener('blur',()=>done(true));
      return true;
    }
    case 'thm-delete': {
      const all = themeOwn();
      delete all[id];
      themeOwnSave(all);
      if(themePref().id===id) themeChoose('');
      themeRefresh();
      return true;
    }
    default: return false;
  }
}
if(typeof funAction==='function'){
  const funActionBeforeTheme = funAction;
  funAction = function(button,action,id){
    if(themeAction(button,action,id)) return true;
    // 选了「标准」以外的风格：主题取消（两样只能用一个）。
    if(action==='fx-skin' && id!=='std' && themePref().id) themeChoose('');
    const done = funActionBeforeTheme(button,action,id);
    if(action==='fx-skin') themeRefresh();
    return done;
  };
}
