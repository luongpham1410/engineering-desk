/* ---------- 项目封面 ----------
   项目用一张图来认，不用图标。三种来源：
   · 没选过：按项目名里的行业词挑一张（光伏、储能、变电……），没有行业词就按编号在图样里轮着来，所以每个项目一建出来就有图。
   · 图库：covers.css 里那 21 张画出来的图，随包带着，办公网不通外网也能用。
   · 上传：自己的现场照片或效果图。浏览器先缩到 1600 像素宽以内再传，存在数据库里。
   管理员和建这个项目的人可以换（服务器按同一条规则再判一次）。
   首页顶上也有一条封面，只是这台电脑上的个人喜好，存在浏览器里，可以换可以收起。 */
const COVER_GALLERY = [
  ['solar','场景','光伏电站'],['storage','场景','储能舱'],['substation','场景','输电线路'],['wind','场景','风电场'],['factory','场景','厂区'],['city','场景','城市夜景'],
  ['desert','场景','沙丘'],['coast','场景','海岸'],['mountains','场景','群山'],
  ['blueprint','图样','平面图'],['contour','图样','等高线'],['circuit','图样','线路板'],['iso','图样','方块'],['mesh','图样','渐变'],
  ['blue','纯色','蓝'],['teal','纯色','青'],['green','纯色','绿'],['violet','纯色','紫'],['rose','纯色','玫红'],['amber','纯色','橙'],['slate','纯色','灰蓝'],
];
const COVER_KEYS = new Set(COVER_GALLERY.map(e=>e[0]));
const COVER_SUBJECT = [['光伏','solar'],['储能','storage'],['变电','substation'],['升压','substation'],['输电','substation'],['风电','wind'],['数据中心','city'],['配电','circuit'],['电气','circuit'],['电力','circuit'],['检测','blueprint'],['工站','factory']];
const COVER_ROTATE = ['blueprint','contour','mountains','coast','iso','mesh','factory','desert'];
function coverAuto(p){
  return COVER_SUBJECT.find(([word])=>String(p.name).includes(word))?.[1] || COVER_ROTATE[Number(p.id) % COVER_ROTATE.length];
}
function coverOf(p){
  const chosen = String(p.cover || '');
  if(chosen==='upload') return {key:'upload',cls:'',style:` style="background-image:url(/api/projects/${Number(p.id)}/cover?v=${Number(p.cover_rev) || 0});background-position:center ${Number(p.cover_pos ?? 50)}%"`};
  const key = chosen.startsWith('g:') && COVER_KEYS.has(chosen.slice(2)) ? chosen.slice(2) : coverAuto(p);
  return {key,cls:` cv-${key}`,style:''};
}
// 一块封面：cls 决定大小（pj-cv 小方块、pc-cover 卡片顶、pp-cover 项目页横幅……），图由 coverOf 决定。
function coverBox(p,cls,inner=''){
  const c = coverOf(p);
  return `<span class="cv ${cls}${c.cls}"${c.style}${inner ? '' : ' aria-hidden="true"'}>${inner}</span>`;
}
function canCover(p){return Boolean(p) && (isAdmin() || p.created_by===state.user.id);}
function coverLabel(p){
  const chosen = String(p.cover || '');
  if(chosen==='upload') return '自己上传的图片';
  const entry = COVER_GALLERY.find(e=>e[0]===coverOf(p).key);
  return chosen ? `图库 · ${entry[2]}` : `自动 · ${entry[2]}`;
}

/* ---------- 首页封面（个人喜好，存在这台电脑的浏览器里） ---------- */
function homeCoverPref(){
  // 第五十版：以前封面上有一个「隐藏」按钮，一点就没了，而且很难找回来。那次留下的「隐藏」不再算数，封面回来。
  try{
    const saved = localStorage.getItem('desk.homeCover') || '';
    if(saved==='off'){localStorage.removeItem('desk.homeCover');return '';}
    return saved;
  }catch{return '';}
}
// 要不要封面现在记在账号的首页设置里（编辑首页、设置、换封面的弹窗里都能改），是一个明确的开关。
function homeCoverHidden(){return typeof homePrefs==='function' && homePrefs().cover===false;}
function homeCoverKey(){
  const pref = homeCoverPref();
  if(COVER_KEYS.has(pref)) return pref;
  const hour = new Date().getHours();
  return hour >= 5 && hour < 11 ? 'wind' : hour < 16 ? 'coast' : hour < 19 ? 'solar' : 'city';
}
function homeCover(inner=''){
  if(homeCoverHidden()) return '';
  return `<header class="home-hello home-cover cv cv-${homeCoverKey()}"><div class="home-cover-text">${inner}</div><span class="cv-tools"><button type="button" class="cv-btn" data-action="view-home-edit">${icon('settings')}<span>编辑首页</span></button><button type="button" class="cv-btn" data-action="view-cover-open" data-id="home">${icon('image')}<span>更换封面</span></button></span></header>`;
}
function homeCoverAdd(){
  return homeCoverHidden() ? `<button type="button" class="text-button home-addcover" data-action="view-cover-show">${icon('image')}<span>添加封面</span></button>` : '';
}

/* ---------- 选封面 ---------- */
function coverPickerHtml(target){
  const home = target==='home', p = home ? null : fromId(state.projects,String(target));
  const chosen = home ? (COVER_KEYS.has(homeCoverPref()) ? `g:${homeCoverPref()}` : '') : String(p.cover || '');
  const hidden = home && homeCoverHidden();
  const now = home ? `<div class="cp-now cv cv-${homeCoverKey()}${hidden ? ' is-off' : ''}"><span class="cp-tag">${hidden ? '现在是隐藏的' : chosen ? `图库 · ${COVER_GALLERY.find(e=>e[0]===homeCoverKey())[2]}` : '自动 · 跟着一天里的时间换'}</span></div>` : coverBox(p,'cp-now',`<span class="cp-tag">${coverLabel(p)}</span>`);
  const groups = ['场景','图样','纯色'].map(group=>`<section class="cp-group"><h3>${group}</h3><div class="cp-grid${group==='纯色' ? ' is-plain' : ''}">${COVER_GALLERY.filter(e=>e[1]===group).map(([key,,label])=>`<button type="button" class="cp-item" data-action="view-cover-pick" data-id="${esc(target)}" data-key="${key}" aria-pressed="${chosen===`g:${key}`}" aria-label="${label}" title="${label}"><span class="cv cv-${key}"></span></button>`).join('')}</div></section>`).join('');
  const upload = home ? '' : `<label class="button cp-upload">${icon('upload')}<span>上传图片</span><input type="file" class="sr-only" data-cover-file="${p.id}" accept="image/jpeg,image/png,image/webp"></label>`;
  const reset = `${chosen || hidden ? `<button type="button" class="button" data-action="view-cover-reset" data-id="${esc(target)}">${home ? '跟着时间自动换' : '恢复自动选图'}</button>` : ''}${home ? (hidden ? `<button type="button" class="button primary" data-action="view-cover-show">显示封面</button>` : `<button type="button" class="button" data-action="view-cover-hide">隐藏封面</button>`) : ''}`;
  const pos = !home && chosen==='upload' ? `<label class="cp-pos"><span>上下位置</span><input type="range" min="0" max="100" step="5" value="${Number(p.cover_pos ?? 50)}" data-cover-pos="${p.id}" aria-label="封面图片的上下位置"></label>` : '';
  const hint = home ? '首页封面只在这台电脑上生效，别人看不到。' : '上传的图片会先缩小再保存。';
  return `<div class="cp" data-cover-target="${esc(target)}">${now}<div class="cp-bar">${upload}${reset}${pos}</div><p class="cp-hint">${hint}</p>${groups}</div>`;
}
function coverPicker(target){
  const home = target==='home', p = home ? null : fromId(state.projects,String(target));
  if(!home && !p) return showToast('这个项目已不可见。',true);
  if(!home && !canCover(p)) return showToast('只有管理员或建这个项目的人可以更换封面。',true);
  openDialog(home ? '首页封面' : '项目封面',coverPickerHtml(target),{footer:btn('关闭','close',{primary:true})});
  dialog.classList.add('cover-dialog');
  if(typeof markDialog==='function') markDialog('cover',target);
}
function coverRefresh(target){
  render();
  const box = dialog.open && dialog.querySelector(`.cp[data-cover-target="${CSS.escape(String(target))}"]`);
  if(!box) return;
  const top = dialog.querySelector('.dialog-body')?.scrollTop || 0;
  box.outerHTML = coverPickerHtml(target);
  const body = dialog.querySelector('.dialog-body');
  if(body) body.scrollTop = top;
}
async function coverSave(pid,body,done){
  const p = fromId(state.projects,String(pid));
  if(!p) return;
  const box = dialog.querySelector('.cp');
  box?.classList.add('is-busy');
  try{
    const out = await api(`projects/${encodeURIComponent(pid)}/cover`,{method:'POST',body});
    Object.assign(p,{cover:out.cover,cover_rev:out.cover_rev,cover_pos:out.cover_pos});
    coverRefresh(pid);
    if(done) showToast(done);
  }catch(error){
    box?.classList.remove('is-busy');
    showToast(error.message,true);
  }
}
function homeCoverSet(value){
  try{if(value) localStorage.setItem('desk.homeCover',value);else localStorage.removeItem('desk.homeCover');}catch{/* 存不了就只在这一次有效 */}
  // 选了一张封面，就是要显示它。
  if(homeCoverHidden()) homeLayoutSave(next=>{delete next.cover;});
  coverRefresh('home');
}
// 把选中的图片缩到 1600×900 以内，转成 JPEG；透明底的 PNG 垫一层白。超过上限就再降一点质量。
async function coverShrink(file){
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1,1600/bitmap.width,900/bitmap.height);
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1,Math.round(bitmap.width*scale));
  canvas.height = Math.max(1,Math.round(bitmap.height*scale));
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0,0,canvas.width,canvas.height);
  ctx.drawImage(bitmap,0,0,canvas.width,canvas.height);
  bitmap.close?.();
  for(const quality of [.86,.76,.64,.5]){
    const url = canvas.toDataURL('image/jpeg',quality);
    if(url.length < 1500000) return url;
  }
  throw new Error('这张图片缩小后还是太大，请换一张。');
}
async function coverUpload(input){
  const file = input.files?.[0], pid = input.dataset.coverFile;
  input.value = '';
  if(!file) return;
  if(!['image/jpeg','image/png','image/webp'].includes(file.type)) return showToast('封面只支持 JPEG、PNG 或 WebP 图片。',true);
  let image;
  try{image = await coverShrink(file);}
  catch(error){return showToast(error.message==='这张图片缩小后还是太大，请换一张。' ? error.message : '这张图片打不开，请换一张。',true);}
  coverSave(pid,{image,pos:50},'封面已更换。');
}
document.addEventListener('change',event=>{
  if(event.target.matches?.('[data-cover-file]')) coverUpload(event.target);
  else if(event.target.matches?.('[data-cover-pos]')) coverSave(event.target.dataset.coverPos,{pos:Number(event.target.value)});
});
// 拖位置的时候先在预览上跟着动，松手才保存。
document.addEventListener('input',event=>{
  if(!event.target.matches?.('[data-cover-pos]')) return;
  const now = dialog.querySelector('.cp-now');
  if(now) now.style.backgroundPosition = `center ${Number(event.target.value)}%`;
});
function coverAction(button,action,id){
  switch(action){
    case 'cover-open': coverPicker(id);return true;
    case 'cover-pick':
      if(id==='home') homeCoverSet(button.dataset.key);
      else coverSave(id,{gallery:button.dataset.key});
      return true;
    case 'cover-reset':
      if(id==='home') homeCoverSet('');
      else coverSave(id,{reset:true},'已恢复自动选图。');
      return true;
    case 'cover-hide': homeLayoutSave(next=>{next.cover = false;});if(dialog.open && dialog.querySelector('.cp-now')) coverPicker('home');return true;
    case 'cover-show': homeLayoutSave(next=>{delete next.cover;});if(dialog.open && dialog.querySelector('.cp-now')) coverPicker('home');return true;
    default: return false;
  }
}
